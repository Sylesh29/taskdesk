// The desktop app's first screen on its own computer: "Where should your agents live?" (web/Onboarding.tsx shows it
// before the AI setup). Self-hosted (preselected) or Taskdesk Cloud (coming soon); "only on this computer" is a small
// grey link behind a warning. Self-hosted goes on to "Set up your server": set one up now, right here in the tour
// (the provider picker, then the server's install live), or join a server that exists (its join code).
// The setup itself is the desktop app's (electron/main.cjs through preload: serverSetupStart, onServerSetup,
// serverSetupJoin, serverSetupForget): the same token, watcher (electron/setupwatch.cjs) and join as the setup page,
// with the providers' steps from electron/setupclaim.cjs (CREATE, createSteps) and, first on the provider screen, one
// prompt for any coding agent (anyPrompt: a server the person has, or a new one at any provider).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Dialog, Skeleton } from './ui.tsx';
import { I } from './icons.tsx';
import { Input } from './components/ui/input.tsx';
import { Label } from './components/ui/label.tsx';
import { Mascot } from './Mascot.tsx';
import { TourChoice } from './TourChoice.tsx';
import { isTyping } from './typing.ts';
import { serverText, useT, useTN } from './i18n.ts';
import { pastedJoin } from './joinpaste.ts';
import { ProviderLogo } from './providerlogos.tsx';
import { helpPrompt } from './setupprompt.ts';

/** Where Taskdesk Cloud will be announced (a plain link for now). */
export const CLOUD_URL = 'https://taskdesk.dev/cloud';

type Step = { id: string; label: string; status: 'pending' | 'running' | 'done' | 'failed'; text: string };
export type SetupView = {
  phase: string;
  title: string;
  body: string;
  steps: Step[];
  server: { ip: string; meshHost: string; provider: string; providerName: string };
  log: string[];
  join: { code: string; until: number; host: string } | null;
  checks: { tcp?: string; udp?: string; due: boolean };
  fix: { name: string; text: string; ports: string } | null;
  at: number;
  error: string;
};
export type SetupProvider = { id: string; name: string; where: string; url: string; kind: 'cloud' | 'bash' | 'line'; more?: boolean; steps: string[]; userData: string; prompt: string };
export type SetupModel = { active: boolean; saved: boolean; cloud?: string; bash?: string; view?: SetupView; joining?: boolean; trusted?: boolean; providers?: SetupProvider[]; prompt?: string };
export type SetupApp = {
  joinServer?: (code: string) => Promise<{ ok: boolean; error?: string }>;
  serverSetupStart?: () => Promise<SetupModel>;
  serverSetupState?: () => Promise<SetupModel | null>;
  onServerSetup?: (cb: (m: SetupModel) => void) => () => void;
  serverSetupJoin?: () => Promise<boolean>;
  serverSetupForget?: () => Promise<boolean>;
};
const inElectron = typeof navigator !== 'undefined' && navigator.userAgent.includes('Electron');
const onMac = inElectron && /Mac/.test(navigator.platform || navigator.userAgent);
export const setupApp = (): SetupApp | undefined => (inElectron ? (window as Window & { taskdeskApp?: SetupApp }).taskdeskApp : undefined);

type Part = 'pick' | 'server' | 'provider' | 'watch';
const plain = (e: KeyboardEvent) => !e.metaKey && !e.ctrlKey && !e.altKey;
const copy = (text: string) => navigator.clipboard?.writeText(text).catch(() => {});
const ENDED = ['joined', 'gone', 'tampered', 'expired', 'noreport'];

/**
 * `warn`/`setWarn`: the "Only on this computer?" dialog (the tour's Skip opens it too). `onHere`: this computer after
 * all, the tour goes on as before.
 */
export function WhereFlow({ onHere, warn, setWarn }: { onHere: () => void; warn: boolean; setWarn: (on: boolean) => void }) {
  const tr = useT();
  const tn = useTN();
  const [part, setPart] = useState<Part>('pick');
  // "Set up your server": set one up now (default) or join one.
  const [opt, setOpt] = useState<'new' | 'join'>('new');
  const [code, setCode] = useState('');
  const [joinErr, setJoinErr] = useState('');
  const [joining, setJoining] = useState(false);
  const [model, setModel] = useState<SetupModel | null>(null);
  const [prov, setProv] = useState('digitalocean');
  const [more, setMore] = useState(false);
  const [flash, setFlash] = useState('');
  // Which copy button just copied ('prompt', 'data', 'help'): its label says Copied for a moment.
  const [copied, setCopied] = useState('');
  const [showData, setShowData] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [watchSince, setWatchSince] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const app = setupApp();
  const canSetUp = !!app?.serverSetupStart;

  // The setup the desktop app watches: every change comes over IPC; one that is already running opens the waiting screen.
  useEffect(() => {
    if (!app?.onServerSetup) return;
    const off = app.onServerSetup((m) => setModel(m));
    void app.serverSetupState?.().then((m) => m && setModel(m)).catch(() => {});
    return off;
  }, [app]);
  useEffect(() => {
    if (part !== 'watch') return;
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, [part]);

  const say = (t: string) => {
    setFlash(t);
    window.setTimeout(() => setFlash((x) => (x === t ? '' : x)), 2400);
  };
  const didCopy = (key: string) => {
    setCopied(key);
    window.setTimeout(() => setCopied((x) => (x === key ? '' : x)), 2000);
  };
  const providers = model?.providers ?? [];
  const p = providers.find((x) => x.id === prov) ?? providers[0];
  const shown = useMemo(() => providers.filter((x) => !x.more || more || x.id === prov), [providers, more, prov]);

  const startSetup = useCallback(() => {
    setPart('provider');
    if (!model?.active) void app?.serverSetupStart?.().then(setModel).catch((e: unknown) => say(String((e as Error)?.message || e)));
  }, [app, model?.active]);
  const toWatch = useCallback(() => {
    setPart('watch');
    setWatchSince(Date.now());
  }, []);
  const pickServer = useCallback(() => {
    setWarn(false);
    setPart('server');
  }, [setWarn]);
  // Set one up now: a setup that already runs (a restart of the app, Back) goes straight to its waiting screen.
  const serverNext = useCallback(() => {
    if (opt === 'join') return;
    // A setup this computer already watches (or kept across a restart of the app): back to its waiting screen.
    if (model?.saved) {
      if (!model.active) void app?.serverSetupStart?.().then(setModel).catch(() => {});
      return toWatch();
    }
    startSetup();
  }, [opt, model, app, startSetup, toWatch]);

  const openProvider = useCallback(() => {
    if (!p) return;
    void copy(p.userData);
    if (p.url) window.open(p.url, '_blank', 'noopener');
    const what = p.kind === 'line' ? tr('The line is on your clipboard.') : p.kind === 'bash' ? tr('The script is on your clipboard.') : tr('The user data is on your clipboard.');
    say(p.url ? `${what} ${tr('{name} opened in your browser.', { name: p.name })}` : what);
  }, [p, tr]);
  const copyAgain = useCallback(() => {
    if (!p) return;
    void copy(p.userData);
    didCopy('data');
  }, [p]);
  // The prompt for any agent (a server the person has, or a new one anywhere); an older app sends only the provider's.
  const anyPrompt = model?.prompt || p?.prompt || '';
  const copyPrompt = useCallback(() => {
    if (!anyPrompt) return;
    void copy(anyPrompt);
    didCopy('prompt');
    say(tr('The prompt is on your clipboard. Paste it into Claude Code, Codex or another coding agent, then watch the install here.'));
  }, [anyPrompt, tr]);

  const joinNow = useCallback(() => {
    const c = code.trim();
    if (!c || !app?.joinServer || joining) return;
    setJoining(true);
    setJoinErr('');
    app
      .joinServer(c)
      .then((r) => {
        if (!r.ok) setJoinErr(r.error || tr('That did not work. Copy the join code again.'));
      })
      .catch((e: unknown) => setJoinErr(String((e as Error)?.message || e)))
      .finally(() => setJoining(false));
  }, [app, code, joining, tr]);

  const v = model?.view;
  const ended = !!v && ENDED.includes(v.phase);
  const help = ended ? '' : helpPrompt(v);
  const copyHelp = useCallback(() => {
    if (!help) return;
    void copy(help);
    didCopy('help');
    say(tr('Copied: paste it into Claude Code or Codex.'));
  }, [help, tr]);
  const startOver = useCallback(() => {
    void app?.serverSetupForget?.().then(() => {
      setModel(null);
      setPart('server');
    });
  }, [app]);
  const back = useCallback(() => {
    if (part === 'watch') setPart('provider');
    else if (part === 'provider') setPart('server');
    else if (part === 'server') setPart('pick');
  }, [part]);

  // A join code pasted anywhere on these screens: on to Join with it.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const pasted = pastedJoin(e.clipboardData?.getData('text'), part);
      if (!pasted) return;
      // Always ours, also in the join field: the browser's own paste would put the code in a second time after ours.
      e.preventDefault();
      setPart('server');
      setOpt('join');
      setCode(pasted);
      setJoinErr('');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [part]);

  // The keys of these screens (Onboarding passes every key of the 'where' screen on to here).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (warn) {
        // The warning's default is the server: ↵ and esc both. "Use this computer anyway" needs a deliberate click
        // (or ↵ on it once Tab moved there).
        if ((e.key === 'Enter' && !(document.activeElement as HTMLElement | null)?.dataset?.anyway) || e.key === 'Escape') {
          e.preventDefault();
          pickServer();
        }
        return;
      }
      if (isTyping(e)) {
        if (e.key === 'Escape') {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur();
          if (part === 'server' && opt === 'join') setOpt('new');
        }
        return;
      }
      if (!plain(e)) return;
      const k = e.key.toLowerCase();
      const act = (fn: () => void) => {
        e.preventDefault();
        fn();
      };
      if ((e.key === 'Escape' || e.key === 'ArrowLeft' || e.key === 'Backspace') && part !== 'pick') return act(back);
      if (part === 'pick') {
        if (e.key === '1' || e.key === 'Enter') return act(pickServer);
        if (e.key === '2') return act(() => window.open(CLOUD_URL, '_blank', 'noopener'));
        if (k === 'h' || e.key === 'Escape') return act(() => setWarn(true));
      } else if (part === 'server') {
        if (e.key === '1') return act(() => setOpt('new'));
        if (e.key === '2') return act(() => setOpt('join'));
        if (e.key === 'Enter') return act(opt === 'join' ? joinNow : serverNext);
      } else if (part === 'provider') {
        const i = shown.findIndex((x) => x.id === prov);
        if (e.key === 'ArrowDown' || k === 'j') return act(() => shown[i + 1] && setProv(shown[i + 1].id));
        if (e.key === 'ArrowUp' || k === 'k') return act(() => shown[i - 1] && setProv(shown[i - 1].id));
        if (/^[1-9]$/.test(e.key) && shown[Number(e.key) - 1]) return act(() => setProv(shown[Number(e.key) - 1].id));
        if (k === 'm') return act(() => setMore((x) => !x));
        if (k === 'o') return act(openProvider);
        if (k === 'c') return act(copyAgain);
        if (k === 'a') return act(copyPrompt);
        if (e.key === 'Enter' && p) return act(toWatch);
      } else if (part === 'watch') {
        if (e.key === 'Enter' && v?.join && !model?.joining) return act(() => void app?.serverSetupJoin?.());
        if (k === 'a' && help) return act(copyHelp);
        if (k === 'c' && showData) return act(copyAgain);
        if (k === 'u') return act(() => setShowData((x) => !x));
        if (k === 'l') return act(() => setShowLog((x) => !x));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [warn, part, opt, prov, shown, p, v, model?.joining, app, back, pickServer, setWarn, joinNow, serverNext, openProvider, copyAgain, copyPrompt, toWatch, help, copyHelp, showData]);

  const quiet = part === 'watch' && (!v || v.phase === 'waiting') && now - watchSince > 5 * 60_000;

  return (
    <>
      {part === 'pick' && (
        <section className="tour-card tw-wide">
          <Mascot say={tr('Hi! I’ll walk you through. First: where should your agents live?')} />
          <p className="tour-eyebrow">{tr('Welcome')}</p>
          <h1>{tr('Where should your agents live?')}</h1>
          <p className="tour-lede">{tr('On a server they keep working while this computer sleeps, and you answer them from your phone too.')}</p>
          <div className="tw-cards" role="radiogroup" aria-label={tr('Where should your agents live?')}>
            <TourChoice on k="1" title={tr('Self-hosted')} icon={<I.server />} onPick={pickServer}>
              {tr('Your own small server at a provider you pick. We guide every step.')}
              <span className="tw-facts">
                <span>{tr('About 15 minutes')}</span>
                <span>{tr('You pay the provider directly')}</span>
                <span>{tr('Your data on your own server')}</span>
              </span>
            </TourChoice>
            {/* i18n-ignore (a product name) */}
            <TourChoice on={false} disabled k="2" title="Taskdesk Cloud" icon={<I.globe />} badge={<Badge tone="outline" className="tw-soon">{tr('Coming soon')}</Badge>} onPick={() => window.open(CLOUD_URL, '_blank', 'noopener')}>
              {tr('We run the server for you. Pay by card, nothing to set up.')}
              <span className="tw-cta">{tr('Tell me when ready')}</span>
            </TourChoice>
          </div>
          {/* The app's service starts with the app, so macOS has shown its background notice by now (its Login Items). */}
          {onMac && <p className="tour-note">{tr('macOS may show a notice that Taskdesk can run in the background. That is expected: it keeps your agents working while the window is closed.')}</p>}
          <div className="tour-foot">
            <Button variant="ghost" size="sm" className="tw-local" kbd="H" onClick={() => setWarn(true)} tip={tr('Agents run only while this computer is on (H)')}>
              {tr('Not recommended: only use Taskdesk on this computer for now')}
            </Button>
            <Button variant="primary" kbd="↵" onClick={pickServer}>
              {tr('Continue')}
            </Button>
          </div>
        </section>
      )}

      {part === 'server' && (
        <section className="tour-card">
          <Mascot say={opt === 'join' ? tr('Paste the code your server gave you.') : tr('Let’s make your server. I’ll show each click.')} />
          <p className="tour-eyebrow">{tr('Self-hosted')}</p>
          <h1>{tr('Set up your server')}</h1>
          <p className="tour-lede">{tr('Any Ubuntu 24.04 machine with a cloud provider. You paste one block into it, Taskdesk follows the install and joins it by itself. No SSH needed.')}</p>
          <div className="tour-uses stack" role="radiogroup" aria-label={tr('Set up your server')}>
            <TourChoice on={opt === 'new'} k="1" title={tr('Set one up now')} onPick={() => setOpt('new')}>
              {tr('Pick a provider, create the machine, and watch it install right here.')}
            </TourChoice>
            <TourChoice on={opt === 'join'} k="2" title={tr('I already have a Taskdesk server')} onPick={() => setOpt('join')}>
              {tr('Paste its join code. Taskdesk opens on it; its own setup goes on there.')}
            </TourChoice>
          </div>
          {opt === 'join' && (
            <form
              className="tour-join"
              onSubmit={(e) => {
                e.preventDefault();
                joinNow();
              }}
            >
              <div className="tour-field">
                <Label htmlFor="tour-join-code">{tr('Your server’s join code')}</Label>
                <Input
                  id="tour-join-code"
                  autoFocus
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setJoinErr('');
                  }}
                  placeholder="taskdesk://join?…"
                  spellCheck={false}
                  autoComplete="off"
                  disabled={joining}
                />
              </div>
              {joinErr && <p className="tm-note err">{joinErr}</p>}
              <p className="tour-note">{tn('The server’s setup showed it at the end (also in the SSH login message). Lost it? Run {cmd} on the server, or make one in its Settings › Taskdesk network. On a tailnet its https address works too.', { cmd: <code>sudo taskdesk-join</code> })}</p>
            </form>
          )}
          {opt === 'new' && !canSetUp && <p className="tour-note">{tr('This version of the desktop app sets servers up on its own page: File › Set Up a New Server….')}</p>}
          <div className="tour-foot">
            <Button variant="ghost" kbd="←" onClick={back}>
              {tr('Back')}
            </Button>
            {opt === 'join' ? (
              <Button busy={joining} variant="primary" kbd="↵" disabled={!code.trim() || joining} onClick={joinNow}>
                {joining ? tr('Joining…') : tr('Join')}
              </Button>
            ) : (
              <Button variant="primary" kbd="↵" disabled={!canSetUp} onClick={serverNext}>
                {model?.saved ? tr('Back to your server') : tr('Continue')}
              </Button>
            )}
          </div>
        </section>
      )}

      {part === 'provider' && (
        <section className="tour-card tw-wide">
          <Mascot say={tr('Got a coding agent? Hand it one prompt. Or pick your provider and I show each click.')} />
          <p className="tour-eyebrow">{tr('Set up your server')}</p>
          <h1>{tr('Where should your server run?')}</h1>
          {!p ? (
            <p className="muted">{tr('Preparing your setup…')}</p>
          ) : (
            <>
              <div className="tw-agent tw-agent-top">
                <span className="tw-agent-icon" aria-hidden>
                  <I.terminal />
                </span>
                <div className="tw-agent-text">
                  <b>{tr('Let your coding agent set it up')}</b>
                  <span>{tr('For a server you already have or a new one at any provider. Paste the prompt into Claude Code, Codex or another coding agent. It asks before anything costs money; you watch the install here.')}</span>
                </div>
                <Button variant="primary" kbd="A" onClick={copyPrompt} tip={tr('Copy the prompt for your coding agent (A)')}>
                  {copied === 'prompt' ? tr('Copied') : tr('Copy prompt')}
                </Button>
              </div>
              <p className="tw-or">
                <span>{tr('or do it yourself')}</span>
              </p>
              <div className="tw-prov">
                <div className="tw-prov-list" role="radiogroup" aria-label={tr('Provider')}>
                  {shown.map((x, i) => (
                    <TourChoice key={x.id} on={x.id === prov} k={i < 9 ? String(i + 1) : undefined} title={x.name} icon={<ProviderLogo id={x.id} />} className="tw-prov-item" onPick={() => setProv(x.id)}>
                      {x.where}
                    </TourChoice>
                  ))}
                  <Button variant="ghost" size="sm" kbd="M" onClick={() => setMore((x) => !x)} aria-expanded={more} tip={tr('Show every provider (M)')}>
                    {more ? tr('Fewer providers') : tr('More providers')}
                  </Button>
                </div>
                <div className="tw-prov-steps">
                  <div className="tw-prov-head">
                    <ProviderLogo id={p.id} />
                    <b>{p.name}</b>
                    <Button variant="primary" size="sm" kbd="O" onClick={openProvider} tip={p.url ? tr('Copy the user data and open {name} in your browser (O)', { name: p.name }) : tr('Copy the user data (O)')}>
                      {p.url ? tr('Open {name}', { name: p.name }) : tr('Copy the user data')}
                    </Button>
                  </div>
                  <ol className="tw-steps">
                    {p.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                  <div className="tw-paste">
                    <div className="tw-paste-head">
                      <b>{p.kind === 'line' ? tr('The line to paste') : p.kind === 'bash' ? tr('The script to paste') : tr('The user data to paste')}</b>
                      <Button size="sm" kbd="C" onClick={copyAgain} tip={tr('Copy it again (C)')}>
                        {copied === 'data' ? tr('Copied') : tr('Copy')}
                      </Button>
                    </div>
                    <pre className="tw-paste-code">{p.userData}</pre>
                  </div>
                </div>
              </div>
            </>
          )}
          {flash && <p className="tour-note tw-flash" role="status">{flash}</p>}
          <div className="tour-foot">
            <Button variant="ghost" kbd="←" onClick={back}>
              {tr('Back')}
            </Button>
            <Button variant="primary" kbd="↵" disabled={!p} onClick={toWatch} tip={tr('Once your agent or you created the server (↵)')}>
              {tr('Watch the install')}
            </Button>
          </div>
        </section>
      )}

      {part === 'watch' && (
        <section className="tour-card">
          <Mascot say={v?.phase === 'ready' ? tr('Your server is ready. Joining it now!') : v?.phase === 'failed' ? tr('Something went wrong. Let’s look at the log.') : tr('Your server installs itself. Grab a coffee, I’ll watch.')} />
          <p className="tour-eyebrow">{tr('Your server')}</p>
          <h1>{v?.title ? serverText(v.title) : tr('Waiting for your server')}</h1>
          {v?.body && <p className="tour-lede">{serverText(v.body)}</p>}
          {v?.error && !v.fix && v.phase !== 'failed' && !ended && (
            <div className="tw-box bad">
              <span className="tw-box-err">{v.error}</span>
              <HelpButton on={copied === 'help'} onClick={copyHelp} />
            </div>
          )}
          {v?.error && (v.fix || v.phase === 'failed' || ended) && <p className="tm-note err">{v.error}</p>}
          {v && v.steps.length > 0 && (
            <ul className="tour-checks tw-watch">
              {v.steps.map((s) => (
                <li key={s.id} className={`tour-check tw-${s.status}`}>
                  <span className="tour-check-mark">{s.status === 'done' ? <I.check /> : s.status === 'running' ? <Skeleton shape="circle" /> : s.status === 'failed' ? '!' : ''}</span>
                  <span className="tour-check-text">
                    <b>{serverText(s.label)}</b>
                    {s.id === 'start' && v.server.ip ? (
                      <span>
                        {v.server.ip}
                        {v.server.provider !== 'other' ? ` · ${v.server.providerName}` : ''}
                      </span>
                    ) : (
                      s.text && s.status !== 'pending' && <span>{s.text}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {v && (v.checks.due || v.checks.tcp) && !ended && (
            <div className={`tw-box ${v.fix ? 'bad' : ''}`}>
              <b>{tr('Reachable from the internet')}</b>
              <span className="tw-ports">
                <span className={`tw-port ${v.checks.tcp ?? ''}`}>443/tcp</span>{/* i18n-ignore */}
                <span className={`tw-port ${v.checks.udp ?? ''}`}>3478/udp</span>{/* i18n-ignore */}
              </span>
              {v.fix && (
                <span>
                  {tr('Open {ports} in the firewall in front of the server ({name}): {text}', { ports: v.fix.ports, name: v.fix.name, text: v.fix.text })}
                </span>
              )}
              {v.fix && <HelpButton on={copied === 'help'} onClick={copyHelp} />}
            </div>
          )}
          {v?.phase === 'failed' && v.log.length > 0 && (
            <div className="tw-box bad">
              <b>{tr('What the server logged')}</b>
              <pre className="ti-log">{v.log.join('\n')}</pre>
              <HelpButton on={copied === 'help'} onClick={copyHelp} />
            </div>
          )}
          {v?.join && !model?.joining && (
            <div className="tw-row">
              <Button variant="primary" kbd="↵" onClick={() => void app?.serverSetupJoin?.()}>
                {tr('Join {host}', { host: v.join.host })}
              </Button>
            </div>
          )}
          {model?.joining && <p className="tour-note">{tr('Joining… Taskdesk asks once, then opens on your server.')}</p>}
          {!ended && v?.phase !== 'failed' && (
            <p className={`tour-note ${quiet ? 'tw-quiet' : ''}`}>
              {tr('Nothing after 5 minutes?')}{' '}
              <Button variant="ghost" size="sm" kbd="U" onClick={() => setShowData((x) => !x)}>
                {tr('Show the user data again')}
              </Button>
              ·
              <Button variant="ghost" size="sm" kbd="L" onClick={() => setShowLog((x) => !x)} disabled={!v?.log.length}>
                {tr('What the server logged')}
              </Button>
            </p>
          )}
          {showData && p && (
            <div className="tw-box">
              <b>{p.kind === 'line' ? tr('The line for {name}', { name: p.name }) : p.kind === 'bash' ? tr('The script for {name}', { name: p.name }) : tr('The user data for {name}', { name: p.name })}</b>
              <pre className="ti-log">{p.userData}</pre>
              <Button size="sm" kbd="C" onClick={copyAgain}>
                {copied === 'data' ? tr('Copied') : tr('Copy')}
              </Button>
            </div>
          )}
          {showLog && v && v.log.length > 0 && v.phase !== 'failed' && <pre className="ti-log">{v.log.join('\n')}</pre>}
          {flash && <p className="tour-note tw-flash" role="status">{flash}</p>}
          <div className="tour-foot">
            <Button variant="ghost" kbd="←" onClick={back}>
              {tr('Back')}
            </Button>
            {(ended || v?.phase === 'failed') && (
              <Button variant="ghost" onClick={startOver} tip={tr('Forget this setup on this computer; a server you made keeps running at the provider')}>
                {tr('Start over')}
              </Button>
            )}
          </div>
        </section>
      )}

      {warn && (
        <Dialog onClose={pickServer} className="tw-warn" aria-label={tr('Only on this computer?')}>
          <h2>{tr('Only on this computer?')}</h2>
          <ul className="tw-warn-list">
            <li>{tr('Agents stop when this computer sleeps, its lid closes or it loses Wi-Fi.')}</li>
            <li>{tr('No phone app: you cannot answer your agents on the go.')}</li>
            <li>{tr('Agents use this computer’s memory and battery.')}</li>
            <li>{tr('No team, and no scheduled Bots while it is off.')}</li>
          </ul>
          <p className="dialog-lede">{tr('Your tasks are not lost when you move later: once you join a server they stay on this computer as private sessions (Window › Private Sessions).')}</p>
          <div className="dialog-bar">
            <Button data-anyway="1" onClick={onHere}>
              {tr('Use this computer anyway')}
            </Button>
            <Button variant="primary" kbd="↵" autoFocus onClick={pickServer}>
              {tr('Set up a server instead')}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** "Copy for my agent" next to a problem on the watch screen (A): the failed step's log or what to open, as a prompt. */
function HelpButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  const tr = useT();
  return (
    <Button size="sm" kbd="A" onClick={onClick} tip={tr('Copy the problem as a prompt for Claude Code or Codex (A)')}>
      {on ? tr('Copied') : tr('Copy for my agent')}
    </Button>
  );
}
