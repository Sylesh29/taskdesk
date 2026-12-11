// Settings › GitHub: the one GitHub sign-in of the person's agents (git, gh and the github connector) and which GitHub
// App it goes through: Taskdesk Agents by default, or the person's own app for self-hosting (slug + client ID, device
// flow on, no secret; `GET`/`POST /api/github/app`, kit/lib/github.mjs; docs/github-app.md). The slug and client ID are
// checked with the kit's own rule (kit/lib/githubapp.mjs) before they go out. Another app signs the person out of
// GitHub, so the page says so and offers the sign-in again.
import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { api, type GithubAppState, type GithubIssueRepo } from "./api.ts";
import { appProblem } from "../kit/lib/githubapp.mjs";
import { tildify } from "./md.tsx";
import { SetGroup, SetRow, SetTitle } from "./Settings.tsx";
import { Button, Notice } from "./ui.tsx";
import { Input } from "./components/ui/input.tsx";
import { useT } from "./i18n.ts";

/** Where self-hosters read how to register their own app. */
export const GITHUB_APP_DOCS = "https://github.com/taskdeskdev/taskdesk/blob/master/docs/github-app.md";

export function GithubSettings({ onSignIn, flash }: { onSignIn: () => void; flash: (m: string) => void }) {
  const tr = useT();
  const [app, setApp] = useState<GithubAppState | null>(null);
  const [login, setLogin] = useState<string | null>(null);
  const [slug, setSlug] = useState("");
  const [clientId, setClientId] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  const load = useCallback(() => {
    api.githubApp().then((a) => {
      setApp(a);
      if (a.own) {
        setSlug((s) => s || a.slug);
        setClientId((c) => c || a.clientId);
      }
    }).catch((e) => setErr((e as Error).message));
    api.setupItems().then((c) => {
      const gh = c.items.find((i) => i.id === "github");
      setLogin(gh?.state === "done" ? gh.detail || tr("Signed in") : null);
    }).catch(() => {});
  }, [tr]);
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const save = async (next: { slug: string; clientId: string } | null) => {
    const bad = next && appProblem(next);
    if (bad) return setErr(tr(bad));
    setErr(null);
    setBusy(true);
    try {
      const r = await api.setGithubApp(next);
      setApp(r);
      if (!next) {
        setSlug("");
        setClientId("");
      }
      setSignedOut(!!r.signedOut);
      if (r.signedOut) setLogin(null);
      flash(r.own ? tr("Uses your GitHub App {slug} now", { slug: r.slug }) : tr("Uses Taskdesk Agents now"));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const typed = { slug: slug.trim(), clientId: clientId.trim() };
  const unchanged = !!app && app.own && typed.slug === app.slug && typed.clientId === app.clientId;

  return (
    <>
      <SetTitle title="GitHub" sub={tr("One sign-in for your agents: git, gh and the github connector reach only the repositories you pick.")} />
      {signedOut && (
        <Notice tone="warn" action={<Button size="sm" variant="primary" onClick={onSignIn}>{tr("Sign in to GitHub")}</Button>}>
          {tr("The old GitHub sign-in belonged to the other app and is gone. Sign in again.")}
        </Notice>
      )}
      <SetGroup>
        <SetRow label={tr("Signed in")}>
          {login ? (
            <span className="muted">{tr("Signed in as {login}", { login })}</span>
          ) : (
            <Button size="sm" onClick={onSignIn}>
              {tr("Sign in to GitHub")}
            </Button>
          )}
        </SetRow>
        <SetRow label={tr("GitHub App")} tip={tr("The app your GitHub sign-in goes through. Its token reaches only the repositories you install it on.")}>
          <span className="muted">{app ? (app.own ? tr("{slug} (your own)", { slug: app.slug }) : "Taskdesk Agents") : <span className="td-shimmer-text">{tr("Checking…")}</span>}</span>{/* i18n-ignore: the app's name */}
        </SetRow>
        <SetRow label={tr("Repositories")} tip={tr("Pick the repositories agents may code in, on GitHub")}>
          <Button size="sm" disabled={!app} onClick={() => app && window.open(app.installUrl, "_blank", "noopener")}>
            {tr("Pick repositories")}
          </Button>
        </SetRow>
      </SetGroup>
      <IssueTasks flash={flash} />
      <SetGroup
        title={tr("Use your own GitHub App")}
        note={tr("For a server you run yourself: register a GitHub App of your own with device flow on (no secret needed) and the same permissions as Taskdesk Agents. Whoever owns an app can see where it is installed, so with Taskdesk Agents the Taskdesk team can; with your own app nobody else can. Changing the app signs you out of GitHub. Bug reports as GitHub issues need Taskdesk Agents; with your own app, send them privately.")}
        actions={
          <Button size="sm" variant="ghost" onClick={() => window.open(GITHUB_APP_DOCS, "_blank", "noopener")}>
            {tr("How to set one up")}
          </Button>
        }
      >
        <SetRow label={tr("App slug")} tip={tr("The last part of github.com/apps/<slug>")}>
          <Input
            className="set-input mono"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !unchanged && void save(typed)}
            placeholder="my-taskdesk-agents"
            aria-label={tr("App slug")}
            data-testid="gh-app-slug"
          />
        </SetRow>
        <SetRow label={tr("Client ID")} tip={tr("On the app's settings page on GitHub: starts with Iv1. or Iv23 (not the app ID number)")}>
          <Input
            className="set-input mono"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !unchanged && void save(typed)}
            placeholder="Iv23li…" // i18n-ignore
            aria-label={tr("Client ID")}
            data-testid="gh-app-client-id"
          />
          <Button busy={busy} size="sm" variant="primary" kbd="↵" disabled={busy || unchanged || !typed.slug || !typed.clientId} onClick={() => void save(typed)} tip={tr("Use this app (↵)")}>
            {busy ? tr("Saving…") : tr("Use this app")}
          </Button>
        </SetRow>
        {app?.own && (
          <SetRow label={tr("Back to Taskdesk Agents")}>
            <Button size="sm" disabled={busy} onClick={() => void save(null)}>
              {tr("Use Taskdesk Agents")}
            </Button>
          </SetRow>
        )}
        {err && (
          <div className="mrow">
            <Notice tone="danger" inline>{err}</Notice>
          </div>
        )}
      </SetGroup>
    </>
  );
}

/** The repositories whose labelled issues start tasks (server/githubissues.ts; docs/github-issues.md). */
function IssueTasks({ flash }: { flash: (m: string) => void }) {
  const tr = useT();
  const [repos, setRepos] = useState<GithubIssueRepo[]>([]);
  const [repo, setRepo] = useState("");
  const [label, setLabel] = useState("taskdesk"); // i18n-ignore: a label on GitHub
  const [cwd, setCwd] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const load = () => void api.githubIssues().then((r) => setRepos(r.repos)).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const change = async (run: () => Promise<{ repos: GithubIssueRepo[] }>, done: () => void) => {
    setErr(null);
    setBusy(true);
    try {
      setRepos((await run()).repos);
      done();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const typed = { repo: repo.trim(), label: label.trim(), cwd: cwd.trim() };
  const ready = !busy && !!typed.repo && !!typed.label && !!typed.cwd;
  const add = () =>
    void change(
      () => api.addGithubIssues(typed),
      () => {
        flash(tr("Issues with the label “{label}” start a task in {folder}", { label: typed.label, folder: typed.cwd }));
        setRepo("");
        setCwd("");
      },
    );
  const remove = (r: GithubIssueRepo) => void change(() => api.removeGithubIssues(r.id), () => flash(tr("No issue of {repo} starts a task any more", { repo: r.repo })));
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && ready) add();
  };
  const field = { className: "set-input", type: "text", autoComplete: "off", spellCheck: false, onKeyDown };

  return (
    <SetGroup
      title={tr("Tasks from GitHub issues")}
      note={tr("A label on an issue starts a task in the folder you pick. Only a label by someone with write access to the repository counts, and only one added from now on. Taskdesk looks every 5 minutes, with your GitHub sign-in.")}
    >
      {repos.map((r) => (
        <SetRow key={r.id} label={r.repo} sub={r.note ?? tr("Issues with the label “{label}” start a task in {folder}", { label: r.label, folder: tildify(r.cwd) })}>
          <Button size="sm" disabled={busy} onClick={() => remove(r)} tip={tr("Remove {repo}", { repo: r.repo })}>
            {tr("Remove")}
          </Button>
        </SetRow>
      ))}
      <SetRow label={tr("Repository")}>
        <Input {...field} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" aria-label={tr("Repository")} data-testid="gh-issues-repo" />{/* i18n-ignore: GitHub's form */}
      </SetRow>
      <SetRow label={tr("Label")}>
        <Input {...field} value={label} onChange={(e) => setLabel(e.target.value)} aria-label={tr("Label")} data-testid="gh-issues-label" />
      </SetRow>
      <SetRow label={tr("Folder")} tip={tr("Where the tasks work: your copy of the repository")}>
        <Input {...field} value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="~/projects/name" aria-label={tr("Folder")} data-testid="gh-issues-folder" />{/* i18n-ignore: a path */}
        <Button size="sm" variant="primary" kbd="↵" disabled={!ready} onClick={add} tip={tr("Add repository (↵)")}>
          {tr("Add repository")}
        </Button>
      </SetRow>
      {err && (
        <div className="mrow">
          <Notice tone="danger" inline>{err}</Notice>
        </div>
      )}
    </SetGroup>
  );
}
