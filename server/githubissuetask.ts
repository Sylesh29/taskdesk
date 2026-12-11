// The running half of "a labelled GitHub issue starts a task" (the rules: githubissues.ts): asks GitHub with the
// person's own `gh` login, starts the task in the folder they picked, and looks again every few minutes.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { personHome, insideHome } from './authz.ts';
import type { Ctx } from './ctx.ts';
import { cleanEnv } from './env.ts';
import { issuePrompt, poll, type Deps, type Issue, type Watch } from './githubissues.ts';
import { defaultProvider } from './modelready.ts';
import { getPerson, isMultiplayer } from './people.ts';
import { getProvider } from './providers.ts';
import { modelFor } from './routes/accounts.ts';
import { origin } from './routes/tasks.ts';
import { runAs } from './runas.ts';
import { send } from './runner.ts';
import { asPerson, userName } from './settings.ts';
import { createTask } from './store.ts';

const EVERY = 5 * 60_000;
const GH_TIMEOUT = 30_000;

/** Why a task of this person cannot start in this folder, or null. Also the check of a new repository (routes/setup.ts). */
export function folderProblem(person: string | null, cwd: string): string | null {
  // A person who left, or a server that became a shared one: nobody's task.
  if (isMultiplayer() !== (person !== null)) return 'This repository belongs to nobody on this server any more. Remove it and add it again.';
  const who = person === null ? null : getPerson(person);
  if (person !== null && !who) return 'This repository belongs to nobody on this server any more. Remove it and add it again.';
  if (!path.isAbsolute(cwd)) return 'Write the whole path of the folder, like ~/projects/name.';
  if (who && !insideHome(who, cwd)) return 'Pick a folder in your home folder.';
  try {
    return fs.statSync(cwd).isDirectory() ? null : 'This is not a folder.';
  } catch {
    return 'This folder does not exist, or Taskdesk cannot read it.';
  }
}

/** Runs `gh` as the person (multiplayer: as their Linux user); its output, or null when it failed. */
function gh(person: string | null, args: string[]): Promise<string | null> {
  const who = person === null ? undefined : getPerson(person);
  if (person !== null && !who) return Promise.resolve(null);
  return new Promise((resolve) => {
    if (who) {
      const child = runAs(who, 'pty', ['-c', 'exec gh "$@" 2>/dev/null', 'taskdesk-issues', ...args], { cwd: personHome(who), unit: `td-gi-${randomUUID().replace(/-/g, '').slice(0, 12)}` });
      let out = '';
      child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d));
      child.stderr?.resume();
      const timer = setTimeout(() => (child.kill(), resolve(null)), GH_TIMEOUT);
      child.once('error', () => (clearTimeout(timer), resolve(null)));
      child.once('close', (code) => (clearTimeout(timer), resolve(code === 0 ? out : null)));
      return;
    }
    // The issues' texts together can be larger than execFile's 1 MB.
    execFile('gh', args, { env: cleanEnv(), timeout: GH_TIMEOUT, maxBuffer: 16 * 1024 * 1024 }, (err, out) => resolve(err ? null : String(out)));
  });
}

/** The task of one issue: the person's own, with their default model. */
const start = (w: Watch, issue: Issue, by: string) =>
  asPerson(w.person, async () => {
    const ctx: Ctx = { person: w.person, actor: { kind: 'system' } };
    const use = defaultProvider(w.person);
    const model = await modelFor(getProvider(use.provider), use.model);
    if (model === null) throw new Error(`pick a model for ${getProvider(use.provider).name} first.`);
    const prompt = issuePrompt(w, issue, by, userName(w.person) || 'the person');
    const title = `#${issue.number} ${issue.title.replace(/\s+/g, ' ').trim()}`.slice(0, 90);
    const task = createTask({ prompt, cwd: w.cwd, provider: use.provider, model, title, place: 'mac', ...origin(ctx) });
    // A Taskdesk line, not the person's message: the issue's text must never count as their words.
    void send(task.id, prompt, 'continue', 'system', undefined, { person: w.person });
  });

const deps: Deps = { gh, problem: (w) => folderProblem(w.person, w.cwd), start };

let looking = false;
/** Looks at every repository now; one look at a time. */
export async function lookAtIssues(): Promise<void> {
  if (looking) return;
  looking = true;
  try {
    await poll(deps);
  } catch (e) {
    console.error(`[github-issues] ${(e as Error).message}`);
  } finally {
    looking = false;
  }
}

/** The timer. With no repository set up, a look only reads the (missing) file. */
export function startGithubIssues(): void {
  setTimeout(() => void lookAtIssues(), 30_000).unref();
  setInterval(() => void lookAtIssues(), EVERY).unref();
}
