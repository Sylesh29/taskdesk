// The tour's agent connection: pick a model account and connect it right here, without leaving the tour.
// Claude (sign in in the browser), Codex or Google Antigravity (sign in), OpenRouter (an API key) or a local model (Ollama, LM Studio).
// Sign-in opens in the browser. The terminal is an alternative, and keys go straight to the key store.
import { CopySignInLink } from './CopySignInLink.tsx';
import { useEffect, useRef, useState } from 'react';
import { api, type ProviderKind, type ProviderStatus } from './api.ts';
import { KIND_INFO } from './dialogs.tsx';
import { Logo } from './Logo.tsx';
import { TerminalPane, type TermSpec } from './Terminal.tsx';
import { TourSignIn } from './TourSignIn.tsx';
import { reserveLoginTab, type BrowserProvider } from './tourSignIn.ts';
import { AddAccount } from './Team.tsx';
import { InstallList } from './TourInstall.tsx';
import { useT, useTN } from './i18n.ts';
import { Button, Card } from './ui.tsx';
import { buttonClass } from './ui/classes.ts';
import { Button as UiButton } from './components/ui/button.tsx';
import { Input } from './components/ui/input.tsx';
import { TourMore } from './TourChoice.tsx';

/** Sent by the tour on Enter while the list of models is open. */
export const TOUR_MODEL_NEXT = 'tour-model-next';

type Pick = 'claude' | 'codex' | 'antigravity' | 'openrouter' | 'local';
// English (the keys); translated where they show.
const CHOICES: { id: Pick; label: string; note: string; kind: ProviderKind }[] = [
  // i18n-ignore
  { id: 'claude', label: 'Claude', note: 'Your Claude plan (Pro or Max): sign in in the browser.', kind: 'claude' },
  // i18n-ignore
  { id: 'antigravity', label: 'Google Antigravity', note: 'Your Google AI plan (Gemini): sign in with Google.', kind: 'antigravity' },
  // i18n-ignore
  { id: 'codex', label: 'OpenAI Codex', note: 'Your ChatGPT plan: sign in in the browser.', kind: 'codex' },
  // i18n-ignore
  { id: 'openrouter', label: 'OpenRouter', note: 'Sign in or use an API key. Models are billed per use.', kind: 'openrouter' },
  // i18n-ignore
  { id: 'local', label: 'Local model', note: 'Ollama or LM Studio on this computer. No account.', kind: 'ollama' },
];

const INSTALL_LINKS = {
  codex: 'https://learn.chatgpt.com/docs/cli',
  antigravity: 'https://antigravity.google/docs/cli/tutorial/',
};

/** The provider of this kind, added with its defaults when it is not there yet. */
async function ensure(kind: ProviderKind): Promise<ProviderStatus> {
  const { providers } = await api.providers();
  const have = providers.find((p) => p.kind === kind);
  if (have) return have;
  const info = KIND_INFO.find((k) => k.kind === kind);
  return api.addProvider({ kind, baseUrl: info?.baseUrl || undefined, key: info?.key });
}

/** `admin`: on a shared server, may add a Claude account here (Claude's sign-in page and its code, like ⇧A). */
export function ConnectModel({ server, shared, admin = false, claudeInstalled, onKeys, onBack, onConnected }: { server: boolean; shared: boolean; admin?: boolean; claudeInstalled: boolean; onKeys: (on: boolean) => void; onBack: () => void; onConnected: () => void }) {
  // `sel`: the card marked on the list (Claude to start with); `pick`: the one that was confirmed with Next and now shows its sign-in.
  const tr = useT();
  const tn = useTN();
  const [sel, setSel] = useState<Pick>('claude');
  const [pick, setPick] = useState<Pick | null>(null);
  const [key, setKey] = useState('');
  const [term, setTerm] = useState<TermSpec | null>(null);
  const [login, setLogin] = useState<{ provider: Exclude<BrowserProvider, 'github'>; spec: TermSpec; tab: Window | null } | null>(null);
  const [showTerminal, setShowTerminal] = useState(false);
  const [keyForm, setKeyForm] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [missingEngine, setMissingEngine] = useState<Exclude<BrowserProvider, 'github'> | null>(null);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState<ProviderStatus | null>(null);
  const [teamClaude, setTeamClaude] = useState(false);
  const [openRouterUrl, setOpenRouterUrl] = useState<string | null>(null);
  const cancelLogin = useRef<(() => void) | null>(null);
  const canAuthorizeOpenRouter = !server || window.location.protocol === 'https:';

  useEffect(() => onKeys(!!pick), [pick, onKeys]);

  const reset = () => {
    cancelLogin.current?.();
    login?.tab?.close();
    setLogin(null);
    setTerm(null);
    setKey('');
    setKeyForm(false);
    setShowTerminal(false);
    setMissingEngine(null);
    setTeamClaude(false);
    setOpenRouterUrl(null);
    setLocal(null);
    setNote(null);
  };
  const choose = (c: Pick) => {
    reset();
    setPick(c);
  };

  // Enter on the list is Next (the tour's key handler sends it here while a card is marked).
  useEffect(() => {
    if (pick) return;
    const go = () => choose(sel);
    window.addEventListener(TOUR_MODEL_NEXT, go);
    return () => window.removeEventListener(TOUR_MODEL_NEXT, go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick, sel]);

  useEffect(() => {
    if (pick !== 'local' || !local) return;
    const t = setInterval(() => {
      api.providers()
        .then(({ providers }) => setLocal(providers.find((p) => p.id === local.id) ?? local))
        .catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [pick, local]);

  const begin = async (
    provider: Exclude<BrowserProvider, 'github'>,
    method: 'subscription' | 'console' | 'sso' = 'subscription',
    terminal = false,
  ) => {
    if (busy) return;
    reset();
    const tab = terminal ? null : reserveLoginTab();
    const label = tr('{name}: sign in', { name: tr(CHOICES.find((c) => c.id === provider)?.label ?? '') });
    setShowTerminal(terminal);
    setBusy(true);
    setLogin({ provider, spec: { id: '', label }, tab });
    try {
      let result: { terminalId: string };
      if (provider === 'claude') {
        result = await api.loginAccount('', method);
      } else {
        const configured = await ensure(provider);
        if (!configured.loginCommand && /not installed/i.test(configured.status)) throw new Error(configured.status);
        result = await api.providerLogin(configured.id);
      }
      setLogin({ provider, spec: { id: result.terminalId, label }, tab });
    } catch (e) {
      tab?.close();
      setLogin(null);
      const message = (e as Error).message;
      if (!server && /not installed|not found|missing.*(?:cli|binary)/i.test(message)) setMissingEngine(provider);
      else setNote(message);
    } finally {
      setBusy(false);
    }
  };

  const authorizeOpenRouter = async () => {
    if (busy) return;
    const tab = reserveLoginTab();
    setBusy(true);
    setNote(null);
    try {
      const result = await api.authorizeOpenRouter((await ensure('openrouter')).id);
      setOpenRouterUrl(result.url);
      if (tab && !tab.closed) tab.location.href = result.url;
      else if (navigator.userAgent.includes('Electron')) window.open(result.url, '_blank', 'noopener');
    } catch (e) {
      tab?.close();
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveKey = async (kind: 'openrouter' | 'codex') => {
    if (busy || !key.trim()) return;
    setBusy(true);
    setNote(null);
    try {
      const p = await ensure(kind);
      const st = await api.setProviderKey(p.id, key.trim());
      setNote(st.ready ? tr('Key saved. Checking your connection…') : st.status);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setKey('');
      setBusy(false);
    }
  };

  const connectLocal = async (provider: 'ollama' | 'lmstudio') => {
    setBusy(true);
    setNote(null);
    try {
      setLocal(await ensure(provider));
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const chooseAnother = () => {
    reset();
    setPick(null);
  };

  const enterKeyInTerminal = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api.providerKey((await ensure('openrouter')).id);
      setTerm({ id: r.terminalId, label: tr('OpenRouter: enter your key') });
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!pick)
    return (
      <>
        <div className="tm-grid" role="radiogroup" aria-label={tr("Model")}>
          {CHOICES.map((c, i) => (
            <Card key={c.id} role="radio" aria-checked={sel === c.id} selected={sel === c.id} className={`tm-card ${sel === c.id ? 'sel' : ''}`} onClick={() => setSel(c.id)}>
              <Logo kind={c.kind} size={22} />
              <span className="tm-text">
                <b>
                  {tr(c.label)}
                  {i === 0 && <span className="tm-rec">{tr('Recommended')}</span>}
                </b>
                <span>{tr(c.note)}</span>
              </span>
              <span className="tm-radio" aria-hidden />
            </Card>
          ))}
        </div>
        <div className="tour-foot">
          <Button variant="ghost" onClick={onBack} kbd="←">
            {tr('Back')}</Button>
          <Button variant="primary" onClick={() => choose(sel)} kbd="↵">
            {tr('Next##step')}</Button>
        </div>
      </>
    );

  const c = CHOICES.find((x) => x.id === pick)!;
  // Only Claude needs Claude Code: without it, OpenRouter and local models run on Taskdesk's own agent loop.
  const needsInstall = missingEngine ?? (pick === 'claude' && !claudeInstalled ? 'claude' : null);
  // A sign-in runs the provider's CLI: never before it is installed (it could only fail, "Login did not finish").
  const signInBlocked = !server && !!needsInstall;
  return (
    <div className="tm-step">
      <div className="tm-head">
        <Logo kind={c.kind} size={18} />
        <b>{tr(c.label)}</b>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => chooseAnother()}>
          {tr('Other choice')}
        </Button>
      </div>

      {pick === 'claude' && server && (
        shared && admin ? (
          teamClaude ? <AddAccount openBrowser onDone={(m) => { setNote(m); onConnected(); }} onCancel={() => setTeamClaude(false)} /> : (
            <Button variant="primary" onClick={() => setTeamClaude(true)}>{tr('Sign in with Claude')}</Button>
          )
        ) : <p className="tm-note">{tr('A Claude account on this server is added by an admin. Every other provider you can connect here.')}</p>
      )}

      {needsInstall && !server && (
        <>
          {needsInstall === 'claude' ? (
            <>
              <p className="tm-note">{tr('Claude Code is not on this computer yet. Install it first; the sign-in opens once it is there.')}</p>
              <InstallList only={['claude']} onReady={onConnected} />
            </>
          ) : (
            <>
              <p className="tm-note">{tr('Install {name} on this computer, then return here to sign in.', { name: tr(c.label) })}</p>
              <UiButton asChild variant="outline" size="sm" className={buttonClass("outline", "sm")}>
                <a href={INSTALL_LINKS[needsInstall]} target="_blank" rel="noreferrer" data-here="">{tr('Installation instructions')}</a>
              </UiButton>
            </>
          )}
        </>
      )}

      {((pick === 'claude' && !server) || pick === 'codex' || pick === 'antigravity') && (
        <>
          {!login && !keyForm && (
            <div className="tm-actions">
              <Button variant="primary" disabled={busy || signInBlocked} title={signInBlocked ? tr('Install Claude Code first') : undefined} onClick={() => void begin(pick)}>
                {pick === 'claude' ? tr('Open claude.com') : pick === 'codex' ? tr('Sign in with ChatGPT') : tr('Sign in with Google')}
              </Button>
            </div>
          )}
          {pick === 'codex' && server && !keyForm && (
            // A server signs in to Codex with a device code (`codex login --device-auth`), which ChatGPT refuses until
            // the person allows it once in their ChatGPT security settings.
            <p className="tm-note">
              {tn('First allow device code sign-in once: ChatGPT › Settings › Security › "Enable device code sign-in for Codex" ({link}). Without it, ChatGPT stops at the code.', {
                link: <a href="https://chatgpt.com/#settings/Security" target="_blank" rel="noreferrer" data-here="">{tr('open it')}</a>,
              })}
            </p>
          )}
          {login && (
            <TourSignIn
              provider={login.provider}
              spec={login.spec}
              tab={login.tab}
              terminal={showTerminal}
              // Claude and Codex already open the local computer's browser from their login commands.
              openAutomatically={server || login.provider === 'antigravity' || !navigator.userAgent.includes('Electron')}
              cancel={cancelLogin}
              onConnected={onConnected}
              onRetry={reset}
            />
          )}
          <TourMore summary={tr('Other ways to sign in')}>
            <div className="tm-actions">
              {pick === 'claude' && (
                <>
                  <Button size="sm" disabled={busy || signInBlocked} onClick={() => void begin('claude', 'console')}>{tr('Anthropic Console')}</Button>
                  <Button size="sm" disabled={busy || signInBlocked} onClick={() => void begin('claude', 'sso')}>{tr('Single sign-on')}</Button>
                </>
              )}
              {pick === 'codex' && (!server || shared) && (
                <Button size="sm" disabled={busy} onClick={() => { reset(); setKeyForm(true); }}>{tr('Use an API key')}</Button>
              )}
              <Button size="sm" disabled={busy || showTerminal || signInBlocked} onClick={() => login ? setShowTerminal(true) : void begin(pick, 'subscription', true)}>
                {tr('Use a terminal')}
              </Button>
            </div>
          </TourMore>
        </>
      )}

      {pick === 'openrouter' && canAuthorizeOpenRouter && (
        <div className="tm-actions">
          {openRouterUrl ? (
            <UiButton asChild variant="default" className={buttonClass("primary")}>
              <a href={openRouterUrl} target="_blank" rel="noreferrer" data-here="">{tr('Open sign-in page')}</a>
            </UiButton>
          ) : (
            <Button variant="primary" disabled={busy} onClick={() => void authorizeOpenRouter()}>{tr('Sign in with OpenRouter')}</Button>
          )}
          {openRouterUrl && <CopySignInLink key={openRouterUrl} url={openRouterUrl} />}
          {openRouterUrl && <Button size="sm" disabled={busy} onClick={() => void authorizeOpenRouter()}>{tr('Start again')}</Button>}
        </div>
      )}

      {pick === 'openrouter' && (
        <TourMore key={String(canAuthorizeOpenRouter)} defaultOpen={!canAuthorizeOpenRouter} summary={canAuthorizeOpenRouter ? tr('Other ways to sign in') : tr('Connect an API key')}>
          <div className="tm-actions">
            <UiButton asChild variant="outline" size="sm" className={buttonClass("outline", "sm")}>
              <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer" data-here="">{tr('Get an API key')}</a>
            </UiButton>
            {server && !shared && <Button size="sm" disabled={busy || !!term} onClick={enterKeyInTerminal}>{tr('Use a terminal')}</Button>}
          </div>
          {(!server || shared) && (
            <form className="tm-row" onSubmit={(e) => { e.preventDefault(); void saveKey('openrouter'); }}>
              <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} aria-label={tr('API key')} placeholder={tr('OpenRouter API key')} spellCheck={false} autoComplete="off" />
              <Button type="submit" disabled={busy || !key.trim()}>{tr('Save key')}</Button>
            </form>
          )}
        </TourMore>
      )}

      {pick === 'codex' && keyForm && (
        <form className="tm-row" onSubmit={(e) => { e.preventDefault(); void saveKey('codex'); }}>
          <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} aria-label={tr('API key')} placeholder={tr('OpenAI API key')} spellCheck={false} autoComplete="off" />
          <Button type="submit" disabled={busy || !key.trim()}>{tr('Save key')}</Button>
        </form>
      )}

      {pick === 'local' && (
        <>
          <p className="tm-note">{tr('Start Ollama or LM Studio and load a model before connecting.')}</p>
          <div className="tm-actions">
            <Button disabled={busy} onClick={() => void connectLocal('ollama')}>{tr('Connect Ollama')}</Button>
            <Button disabled={busy} onClick={() => void connectLocal('lmstudio')}>{tr('Connect LM Studio')}</Button>
          </div>
          {local && <p className="tm-note" role="status">{local.status}</p>}
        </>
      )}

      {term && <div className="tm-term"><TerminalPane key={term.id} spec={term} onClose={() => setTerm(null)} /></div>}
      {note && <p className="tm-note" role="status">{note}</p>}
    </div>
  );
}
