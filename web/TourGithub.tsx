// The tour's optional GitHub step (first start on a server, after the model; the one GitHub sign-in of the tour): the same device-code sign-in as the setup
// checklist's GitHub item (`POST /api/github/login`, a terminal in the card). Two levels, through Taskdesk's GitHub App
// (`taskdesk github login`, kit/lib/github.mjs): the sign-in alone is enough for bug reports (the app is installed on
// Taskdesk's own repository, so agents open issues there as the person); coding is the optional second level: the
// login only reaches the person's repositories they pick on GitHub (R, "Pick repositories", after the sign-in). Skippable: "Skip for now" marks the item Later on the checklist. A working `gh` login ticks
// the item by itself (the checklist's own check, server/routes/setup.ts); the step checks again every 3 s.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { DEFAULT_APP, installUrl } from '../kit/lib/githubapp.mjs';
import { I } from './icons.tsx';
import { StarTick } from './StarPrompt.tsx';
import type { TermSpec } from './Terminal.tsx';
import { TourSignIn } from './TourSignIn.tsx';
import { TourMore } from './TourChoice.tsx';
import { Button, Shimmer } from './ui.tsx';
import { reserveLoginTab } from './tourSignIn.ts';
import { useT } from './i18n.ts';

/** GitHub's page to install Taskdesk's GitHub App and pick the repositories (or change them later). A person's own app
 *  (Settings › GitHub) has its own page: `GET /api/github/app` `installUrl`. */
export const GITHUB_REPOS_URL = installUrl(DEFAULT_APP);

/** `onKeys`: true while the terminal has the keys (the tour's own keys rest). `onLogin`: the GitHub login once known. */
export function ConnectGithub({ onKeys, onLogin }: { onKeys: (on: boolean) => void; onLogin: (login: string | null) => void }) {
  const tr = useT();
  const [reposUrl, setReposUrl] = useState(GITHUB_REPOS_URL);
  useEffect(() => void api.githubApp().then((a) => setReposUrl(a.installUrl)).catch(() => {}), []);
  const openRepos = () => window.open(reposUrl, '_blank', 'noopener');
  const [login, setLogin] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [term, setTerm] = useState<TermSpec | null>(null);
  const [tab, setTab] = useState<Window | null>(null);
  const [showTerminal, setShowTerminal] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [star, setStar] = useState(true);

  useEffect(() => onKeys(showTerminal && !!term && !login), [showTerminal, term, login, onKeys]);
  useEffect(() => onLogin(login), [login, onLogin]);

  // The checklist's GitHub item: done (and its detail, the login) once `gh` is signed in.
  const look = useCallback(() => {
    void api.setupItems()
      .then((c) => {
        const gh = c.items.find((i) => i.id === 'github');
        setLogin(gh?.state === 'done' ? gh.detail || tr('Signed in') : null);
        setChecked(true);
      })
      .catch(() => setChecked(true));
  }, [tr]);
  useEffect(() => {
    look();
    const t = setInterval(look, 3000);
    return () => clearInterval(t);
  }, [look]);

  // R picks the repositories once signed in.
  useEffect(() => {
    if (!login) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'r' || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      e.preventDefault();
      openRepos();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [login, reposUrl]);

  // G signs in, like the button (the tour's own keys still go to Back, Skip and Continue).
  useEffect(() => {
    if (term || login || !checked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'g' || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      e.preventDefault();
      signIn();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const signIn = (terminal = false) => {
    setNote(null);
    const nextTab = terminal ? null : reserveLoginTab();
    setTab(nextTab);
    setShowTerminal(terminal);
    setTerm({ id: '', label: tr('GitHub: sign in') });
    api.githubLogin(star, false)
      .then((r) => setTerm({ id: r.terminalId, label: tr('GitHub: sign in') }))
      .catch((e) => {
        nextTab?.close();
        setTerm(null);
        setNote((e as Error).message);
      });
  };

  const reset = () => {
    cancel.current?.();
    tab?.close();
    setTab(null);
    setTerm(null);
    setShowTerminal(false);
  };

  if (!checked) return <Shimmer>{tr('Checking…')}</Shimmer>;
  if (login)
    return (
      <ul className="tour-checks">
        <li className="tour-check ok">
          <span className="tour-check-mark">
            <I.check />
          </span>
          <span className="tour-check-text">
            <b>{tr('Bug reports')}</b>
            <span>{tr('Signed in as {login}: agents open issues for you.', { login })}</span>
          </span>
        </li>
        <li className="tour-check warn">
          <span className="tour-check-mark">
            <I.check />
          </span>
          <span className="tour-check-text">
            <b>{tr('Coding · optional')}</b>
            <span>{tr('Agents work only in the repositories you pick. Change them any time on GitHub.')}</span>
          </span>
          <Button className="tour-check-act" kbd="R" onClick={openRepos} tip={tr('Pick the repositories agents may code in (R)')}>
            {tr('Pick repositories')}
          </Button>
        </li>
      </ul>
    );
  return (
    <div className="tm-step">
      {!term ? (
        <div className="tm-actions">
          <Button variant="primary" kbd="G" onClick={() => signIn()} tip={tr('Sign in to GitHub (G)')}>
            {tr('Sign in to GitHub')}
          </Button>
        </div>
      ) : (
        <TourSignIn provider="github" spec={term} tab={tab} terminal={showTerminal} cancel={cancel} onConnected={look} onRetry={reset} />
      )}
      {!term && <StarTick on={star} onChange={setStar} />}
      <TourMore summary={tr('Other ways to sign in')}>
        <Button size="sm" disabled={showTerminal} onClick={() => (term ? setShowTerminal(true) : signIn(true))}>
          {tr('Use a terminal')}
        </Button>
      </TourMore>
      {note && <p className="tm-note">{note}</p>}
    </div>
  );
}
