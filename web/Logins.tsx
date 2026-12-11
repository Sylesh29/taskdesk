// ⇧L (multiplayer): Connectors, my logins and keys on the server, from any device, grouped by how each connector signs
// in (the same groups and words as the iPhone's Settings → Connectors). Every connector with its state (a login that broke,
// e.g. a renewal the service refused, shows here with the service's reason) and every stored key by service and
// name, when it was stored and its last check. Never a value: "Replace" sends a new one straight into my key store.
// "Sign in again" opens the provider's sign-in; it comes back to /oauth/cb/… and then to /?connectorLogin=….
// The one connector page (as on the iPhone): also search and add a connector (/), remove one (× twice), add a key by
// name (Y), delete one of my own keys. The other keys fold by service; a group with a broken key opens by itself.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type KitSearchHit, type LoginConnector, type LoginGroup, type LoginSecret, type LoginsPage } from './api.ts';
import { ago } from './md.tsx';
import { I } from './icons.tsx';
import { CloseButton, Surface, keyAway } from './surface.tsx';
import { RowMenu, rowMenuOpen, type Item } from './RowMenu.tsx';
import { ConnectorCatalog, type KeyAsk, type RowNote } from './ConnectorCatalog.tsx';
import { CATALOG, byAgent, connectedAs, newName as addedName, type CatalogEntry } from './connectorCatalog.ts';
import { isTyping, inOverlay } from './typing.ts';
import { Notice, Dot, Badge, Button, IconButton, Kbd } from "./ui.tsx";
import { Input } from "./components/ui/input.tsx";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./components/ui/collapsible.tsx";
import { t, uiLocale, useT } from './i18n.ts';

const STATE_TEXT: Record<LoginConnector['state'], string> = { ok: 'OK', error: 'Sign-in broken', expired: 'Sign-in expired', 'needs-login': 'Not signed in' };
const label = (s: Pick<LoginSecret, 'service' | 'name'>) => (s.service === 'taskdesk' ? s.name : `${s.service} / ${s.name}`);
const keyOf = (s: Pick<LoginSecret, 'service' | 'name'>) => `${s.service}/${s.name}`;
const when = (iso?: string) => (iso ? ago(Date.parse(iso)) : '');
/** My own key store (the kit's): keys I can add and delete here by name. */
const OWN = 'taskdesk';
const GATEWAY_KEY = 'TASKDESK_KIT_GATEWAY_TOKEN';
const serviceTitle = (service: string) => (service === OWN ? t('Your keys') : service);

/** The groups in their order, each with one line of what it is (the iPhone says the same). */
const GROUPS: { id: LoginGroup; title: string; about: string }[] = [
  { id: 'login', title: 'Browser logins', about: 'You signed in once in the browser; the server renews the login by itself. When one breaks: Sign in again.' }, // i18n-ignore: translated at render
  { id: 'key', title: 'API keys', about: 'Sign in with a key you made at the service. When it expires or was revoked: Replace, with a new one from the service.' }, // i18n-ignore: translated at render
  { id: 'account', title: 'Google and Microsoft accounts', about: "The connector keeps the account's sign-in on the server. When it runs out, an agent signs in again and sends you the link." }, // i18n-ignore: translated at render
  { id: 'protected', title: 'Protected', about: 'Private accounts. Their sign-in stays on your phone; every task asks you there first, with your fingerprint or face (phone app: Settings → Protected).' }, // i18n-ignore: translated at render
  { id: 'server', title: 'Without sign-in', about: 'Run on the server and need no login.' }, // i18n-ignore: translated at render
];
const groupOf = (c: LoginConnector): LoginGroup => c.group ?? (c.kind === 'login' ? 'login' : c.kind === 'key' ? 'key' : 'server');
const keyName = (id: string) => id.replace(/^taskdesk\//, '');
/** A key a connector needs that is not stored yet: Replace stores it under that name. */
const missingSecret = (id: string): LoginSecret => {
  const i = id.indexOf('/');
  return { service: id.slice(0, i), name: id.slice(i + 1) };
};

function connectorSub(c: LoginConnector, secrets: LoginSecret[]): string {
  if (c.state === 'error') return c.error ? c.error.replace(/^[^:]*: /, '') : t('The last renewal failed');
  if (c.state === 'expired') return t('The token ran out and cannot renew itself');
  // A Google account signed in for at most N days (kit max-age): the server forgot the sign-in.
  if (c.state === 'needs-login' && c.maxAgeDays && c.expiresAt && Date.parse(c.expiresAt) <= Date.now()) return `${c.email ? `${c.email} · ` : ''}${t('sign-in ended after {n} days', { n: c.maxAgeDays })}`;
  if (c.state === 'needs-login') return t('No login on the server yet');
  switch (groupOf(c)) {
    case 'login':
      return c.refreshedAt ? t('Renews itself · renewed {when}', { when: when(c.refreshedAt) }) : t('Logged in · renews itself');
    case 'key':
      return (c.keys ?? []).length
        ? (c.keys ?? [])
            .map((k) => {
              const s = secrets.find((x) => keyOf(x) === k);
              if (!s) return `${keyName(k)}: ${t('missing')}`;
              return s.check && s.check.ok !== null ? `${keyName(k)} · ${s.check.ok ? t('works') : t('FAILED')} ${when(s.check.at)}` : keyName(k);
            })
            .join(', ')
        : t('Uses a key');
    case 'account':
      return `${c.email ?? t('Account on the server')}${c.expiresAt ? ` · ${t('signed in until {date}', { date: new Date(c.expiresAt).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' }) })}` : ''}`;
    case 'protected':
      return `${c.email ? `${c.email} · ` : ''}${t('sign-in on your phone')}`;
    default:
      return c.kind === 'open' ? t('Works without a sign-in · Sign in is optional (menu)') : t('Runs on the server');
  }
}

/** The channel a sign-in window reports back on when it comes home (/?connectorLogin=…, App.tsx), then it closes. */
export const SIGNIN_CHANNEL = 'taskdesk-connector-login';
export const SIGNIN_POPUP = 'connectorPopup';
/** Is this page the sign-in window of `name`? Its mark (name and time) counts 15 minutes; a window closed by hand
 *  leaves one, and a later full-page sign-in must not take it for the window. */
export function popupFor(mark: string | null, name: string, now = Date.now()): boolean {
  try {
    const m = JSON.parse(mark ?? '') as { name?: string; at?: number };
    return m.name === name && typeof m.at === 'number' && now - m.at < 15 * 60_000;
  } catch {
    return false;
  }
}

/**
 * A small window for a sign-in, opened right at the click (browsers block one opened after a wait); the address
 * follows once the server has it. Null in the desktop app (it opens other sites in the default browser) or when blocked: then the
 * sign-in takes the whole page, as before.
 */
function openSignInWindow(): Window | null {
  if ((window as Window & { taskdeskApp?: unknown }).taskdeskApp) return null;
  const w = window.open('', 'td-connector-signin', 'popup,width=520,height=720');
  if (!w) return null;
  // No way back to this tab: the provider's page (from the connector's own metadata) must not be able to send it
  // elsewhere. The window reports back on SIGNIN_CHANNEL, not through the opener.
  w.opener = null;
  try {
    w.document.title = t('Signing in…');
    w.document.body.style.font = '14px system-ui, sans-serif';
    w.document.body.style.padding = '24px';
    w.document.body.textContent = t('Opening the sign-in…');
  } catch {
    // another origin already: fine
  }
  return w;
}

type SigninDone = { name?: string; ok?: boolean; error?: string };
/** The desktop app's loopback listener for a sign-in (electron/preload.cjs), when this page runs in it. */
type DesktopOAuth = {
  oauthCallbackStart?: (name: string) => Promise<{ redirect: string } | null>;
  oauthCallbackExpect?: (authorizeUrl: string) => Promise<boolean>;
  oauthCallbackCancel?: () => Promise<void>;
  onOAuthCallbackDone?: (cb: (r: SigninDone) => void) => () => void;
};
/** A connector added but not signed in yet that can sign in here: the catalog shows Connect (not Connected) for it,
 *  and Connect only starts its sign-in. */
const waitsForSignIn = (c: LoginConnector) => c.state === 'needs-login' && c.canLogin;
const desktopOAuth = () => (window as Window & { taskdeskApp?: DesktopOAuth }).taskdeskApp;

function secretSub(s: LoginSecret): string {
  const stored = s.updatedAt ? t('Stored {when}', { when: when(s.updatedAt) }) : t('Stored');
  if (s.checkable === false) return `${stored} · ${t('no check known for this kind of key')}`;
  if (!s.check) return `${stored} · ${t('not checked yet')}`;
  const c = s.check.ok === true ? t('works') : s.check.ok === false ? t('FAILED') : t('not checked');
  return `${stored} · ${t('check {when}', { when: when(s.check.at) })}: ${c}${s.check.detail && s.check.ok !== true ? ` (${s.check.detail})` : ''}`;
}

export function Logins({
  onClose,
  notice,
  onFolders,
  onAgent,
}: {
  onClose: () => void;
  notice?: { ok: boolean; text: string } | null;
  onFolders?: () => void;
  /** Hands a service to a new Taskdesk task that connects it (a key, an own OAuth app, an account, or a failed try). */
  onAgent?: (e: CatalogEntry, failed?: string) => Promise<void>;
}) {
  const tr = useT();
  const [data, setData] = useState<LoginsPage | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState(notice ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const valueRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<KitSearchHit[] | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [newName, setNewName] = useState('');
  const [newValue, setNewValue] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [keyAsk, setKeyAsk] = useState<(KeyAsk & { name: string }) | null>(null);
  const [rowNote, setRowNote] = useState<RowNote | null>(null);
  const newRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    setError('');
    api.logins().then(setData).catch((e) => setError((e as Error).message));
  }, []);
  useEffect(load, [load]);

  const run = async (id: string, p: () => Promise<void>) => {
    setBusy(id);
    setError('');
    try {
      await p();
    } catch (e) {
      if (!(e as { quiet?: boolean }).quiet) setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  // The catalog's search box: Enter searches every connector, or adds a pasted URL.
  const searchAll = (text: string) => {
    setQ(text);
    if (/^https?:\/\//i.test(text)) return void add(text);
    void run('search', () => api.kitSearch(text).then((r) => setHits(r.results)));
  };
  const add = (input: string) =>
    run(`add:${input}`, async () => {
      await api.kitAdd(input);
      setHits(null);
      setQ('');
      setData(await api.logins());
      setNote({ ok: true, text: tr('Added. Your sessions get it from their next turn; a key or sign-in it needs shows in its row.') });
    });
  // One click on a service of the list: the kit adds it, then what it still needs follows at once: the key field
  // (one key after the other) or the browser sign-in (it comes back here).
  const afterAdd = async (e: CatalogEntry, name: string, popup?: Window | null) => {
    const kc = (await api.kitConnectors()).connectors.find((c) => c.name === name);
    setData(await api.logins());
    // A key goes into the hidden field; a missing program (e.g. "uvx (…)") is only named.
    const key = kc?.waitsFor?.find((w) => /^[A-Z][A-Z0-9_]*$/.test(w));
    if (key) return (popup?.close(), setKeyAsk({ entry: e.id, key, name }));
    setKeyAsk(null);
    if (kc?.waitsFor?.length) {
      popup?.close();
      return setRowNote({ entry: e.id, ok: false, text: tr('{name} waits for: {what}.', { name: e.title, what: kc.waitsFor.join(', ') }), agent: agentFor(e, `it waits for ${kc.waitsFor.join(', ')}`) });
    }
    if (kc?.kind === 'login' && !kc.signedIn) return signIn(name, popup, e.id);
    popup?.close();
    setRowNote({ entry: e.id, ok: true, text: tr('{name} is connected. Your sessions get it from their next turn.', { name: e.title }) });
  };
  // A Connect that needs more than a click (a key, an own OAuth app, an account), or one that failed here: a task does it.
  const agentFor = (e: CatalogEntry, failed?: string) =>
    onAgent ? () => (setRowNote(null), void run(e.id, () => onAgent(e, failed))) : undefined;
  const connect = (e: CatalogEntry) => {
    setRowNote(null);
    if (onAgent && byAgent(e)) return void run(e.id, () => onAgent(e));
    const popup = e.how === 'login' ? openSignInWindow() : null;
    void run(e.id, async () => {
      try {
        // Added before but never signed in (the list shows Connect again): only the sign-in, no second add.
        const waiting = (data?.connectors ?? []).find((c) => waitsForSignIn(c) && connectedAs(e, [c.name]) === c.name);
        if (waiting) return void (await signIn(waiting.name, popup, e.id));
        const before = (data?.connectors ?? []).map((c) => c.name);
        const r = await api.kitAdd(e.add, e.id);
        const after = r.connectors.map((c) => c.name);
        const name = after.includes(e.id) ? e.id : (addedName(before, after) ?? connectedAs(e, after));
        if (!name) throw new Error(tr('{name} was added, but its name is not clear; it shows in the list below.', { name: e.title }));
        await afterAdd(e, name, popup);
      } catch (err) {
        popup?.close();
        const text = (err as Error).message || tr('It did not connect.');
        setRowNote({ entry: e.id, ok: false, text, agent: agentFor(e, text) });
        throw Object.assign(new Error(''), { quiet: true });
      }
    });
  };
  const saveCatalogKey = (value: string) => {
    const ask = keyAsk;
    if (!ask) return;
    const e = { id: ask.entry } as CatalogEntry;
    void run(ask.entry, async () => {
      await api.setKey(ask.key, value);
      const full = CATALOG.find((x) => x.id === e.id) ?? e;
      await afterAdd(full, ask.name);
    });
  };

  // Twice: the first click asks (the row says so), the second removes.
  const remove = (name: string) => {
    setRemoving(null);
    void run(`remove:${name}`, async () => {
      await api.kitRemove(name);
      setData(await api.logins());
      setNote({ ok: true, text: tr('{name} removed.', { name }) });
    });
  };
  const deleteKey = (s: LoginSecret) => {
    const id = `key:${keyOf(s)}`;
    setRemoving(null);
    void run(id, async () => {
      await api.deleteKey(s.name);
      setData(await api.logins());
      setNote({ ok: true, text: tr('{name} deleted.', { name: s.name }) });
    });
  };
  const saveNew = () => {
    const name = newName.trim();
    if (!name || !newValue) return;
    void run('new', async () => {
      await api.setKey(name, newValue);
      setNewName('');
      setNewValue('');
      setData(await api.logins());
      setNote({ ok: true, text: tr('{name} saved. Connectors that waited for it are set up now.', { name }) });
    });
  };
  // A failed sign-in shows in its row (the page's error line is far above a long list: the click looked dead).
  const [rowError, setRowError] = useState<{ name: string; text: string } | null>(null);
  // The sign-in in a small window when there is one (it reports back on SIGNIN_CHANNEL and closes), else the whole
  // page goes there and comes back to /?connectorLogin=<name> (App opens Connectors again for it).
  // In the desktop app on a server's Taskdesk network the browser cannot open the server's name: the app listens on
  // 127.0.0.1 for the provider's answer itself (electron/oauthcallback.cjs) and reports on onOAuthCallbackDone.
  const signIn = async (name: string, popup?: Window | null, entry?: string) => {
    const app = desktopOAuth();
    const local = app?.oauthCallbackStart ? await app.oauthCallbackStart(name).catch(() => null) : null;
    let r: { url: string; expiresAt?: string; loopback?: boolean };
    try {
      r = await api.loginAgain(name, local?.redirect);
    } catch (e) {
      if (local) void app?.oauthCallbackCancel?.().catch(() => {});
      throw e;
    }
    // The server took its public name (or a Google account's own page): no answer comes to the listener, the old way.
    if (local && !r.loopback) void app?.oauthCallbackCancel?.().catch(() => {});
    if (local && r.loopback) {
      await app?.oauthCallbackExpect?.(r.url);
      popup?.close();
      const text = tr('Sign in in your browser; Taskdesk hears back by itself when you are done.');
      if (entry) setRowNote({ entry, ok: true, text });
      else setNote({ ok: true, text: `${name}: ${text}` });
      window.open(r.url, '_blank', 'noopener');
      return;
    }
    try {
      if (popup && !popup.closed) {
        localStorage.setItem(SIGNIN_POPUP, JSON.stringify({ name, at: Date.now() }));
        localStorage.removeItem('loginsReturn');
        popup.location.href = r.url;
        const text = tr('Sign in in the window that opened; it closes by itself when you are done.');
        if (entry) setRowNote({ entry, ok: true, text });
        else setNote({ ok: true, text: `${name}: ${text}` });
        return;
      }
      localStorage.setItem('loginsReturn', name);
      localStorage.removeItem(SIGNIN_POPUP);
    } catch {
      // storage blocked: it comes back to ⇧M instead
    }
    window.location.assign(r.url);
  };
  const loginAgain = (name: string) => {
    const popup = openSignInWindow();
    return run(`login:${name}`, () =>
      signIn(name, popup).then(
        () => setRowError(null),
        (e: Error) => {
          popup?.close();
          setRowError({ name, text: e.message.startsWith(`${name}: `) ? e.message.slice(name.length + 2) : e.message });
          throw Object.assign(new Error(''), { quiet: true });
        },
      ),
    );
  };
  // A sign-in window (or the desktop app's own listener) came home: say how it went, in the row of the service when
  // it was a Connect.
  useEffect(() => {
    const done = (data: SigninDone | null | undefined) => {
      const { name, ok, error: err } = data ?? {};
      if (!name) return;
      const entry = CATALOG.find((x) => x.id === name) ?? CATALOG.find((x) => connectedAs(x, [name]) === name);
      const text = ok ? tr('{name} is connected. Your sessions get it from their next turn.', { name: entry?.title ?? name }) : tr('The sign-in did not finish: {why}.', { why: err || tr('no answer') });
      if (entry) setRowNote({ entry: entry.id, ok: !!ok, text, ...(ok ? {} : { agent: agentFor(entry, text) }) });
      if (!ok) setRowError({ name, text: err || tr('The sign-in did not finish.') });
      setNote({ ok: !!ok, text: ok ? tr('{name}: signed in. Your sessions use it from their next turn.', { name }) : `${name}: ${err || tr('the sign-in did not finish.')}` });
      load();
    };
    const ch = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(SIGNIN_CHANNEL) : null;
    if (ch) ch.onmessage = (m: MessageEvent<SigninDone>) => done(m.data);
    const off = desktopOAuth()?.onOAuthCallbackDone?.(done);
    return () => {
      ch?.close();
      off?.();
    };
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  // A real check, not only "the connector answers": the gateway's MCP handshake (for a browser login it reaches the
  // service with the token), then one request to the service with each key the connector uses, where a check is known.
  const checkConnector = (c: LoginConnector) =>
    run(`check:${c.name}`, async () => {
      const r = await api.checkLogin({ connector: c.name });
      let page = r;
      if (!r.result.ok) {
        setData(page);
        return setNote({ ok: false, text: `${c.name}: ${r.result.error ?? tr('the check failed')}` });
      }
      const keys = (c.keys ?? []).map((k) => page.secrets.find((x) => keyOf(x) === k)).filter((x): x is LoginSecret => !!x);
      const results: string[] = [];
      let ok = true;
      for (const s of keys) {
        // A key without a known check (an OAuth client id, a webhook secret) says nothing; leave it out.
        if (s.checkable === false) continue;
        const k = await api.checkLogin({ service: s.service, name: s.name });
        page = k;
        if (k.result.ok === false) ok = false;
        results.push((k.result.detail || (k.result.ok ? tr('{name} works', { name: s.name }) : tr('{name} not checked', { name: s.name }))).replace(/ accepted it$/, ' accepted the key').replace(/ refused it /, ' refused the key '));
      }
      setData(page);
      const g = groupOf(c);
      const what = results.length
        ? results.join('; ')
        : g === 'login'
          ? tr('the service accepted the sign-in')
          : g === 'account'
            ? tr('it starts; the account itself is only reached when an agent uses it')
            : keys.length
              ? tr('it starts; there is no check for its key')
              : tr('it starts');
      setNote({ ok, text: `${c.name}: ${what}.` });
    });
  const checkSecret = (s: LoginSecret) =>
    run(`check:${keyOf(s)}`, () =>
      api.checkLogin({ service: s.service, name: s.name }).then((r) => {
        setData(r);
        setNote({ ok: r.result.ok !== false, text: `${label(s)}: ${r.result.detail || (r.result.ok ? tr('works') : tr('no check known'))}` });
      }),
    );
  const replace = (s: LoginSecret) => {
    if (!value) return;
    void run(`replace:${keyOf(s)}`, () =>
      api.replaceSecret(s.service, s.name, value).then((r) => {
        setData(r);
        setValue('');
        setReplacing(null);
        const c = r.result;
        setNote({ ok: c?.ok !== false, text: c?.ok === true ? tr('{name} replaced and checked: works.', { name: label(s) }) : c?.ok === false ? tr('{name} replaced, but the check failed: {why}', { name: label(s), why: String(c.detail) }) : tr('{name} replaced.', { name: label(s) }) });
      }),
    );
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (keyAway() || inOverlay(e)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (rowMenuOpen()) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const t = document.activeElement as HTMLElement | null;
        if (replacing) setReplacing(null);
        else if (removing) setRemoving(null);
        else if (t && t.tagName === 'INPUT') t.blur();
        else onClose();
        return;
      }
      if (isTyping(e)) return;
      const key = (fn: () => void) => (e.preventDefault(), e.stopImmediatePropagation(), fn());
      if (e.key === 'r') key(load);
      else if (e.key === '/') key(() => searchRef.current?.focus());
      else if (e.key === 'y') key(() => newRef.current?.focus());
      else if (e.key === 'f' && onFolders) key(onFolders);
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [replacing, removing, onClose, load, onFolders]);

  // What the sidebar's "A connector needs you" counts (the server's broken list): on top, out of its own group.
  const brokenSecrets = new Set((data?.broken ?? []).filter((b) => b.kind === 'secret').map((b) => b.id.slice('secret:'.length)));
  const brokenNames = new Set((data?.broken ?? []).filter((b) => b.kind === 'connector').map((b) => b.name));
  const needsRows = (data?.connectors ?? []).filter((c) => brokenNames.has(c.name) || (c.keys ?? []).some((k) => brokenSecrets.has(k)));
  const needsYou = new Set(needsRows.map((c) => c.name));
  // Failed keys no connector row shows (a connector's own key is fixed in its row).
  const brokenKeys = (data?.secrets ?? []).filter((x) => brokenSecrets.has(keyOf(x)) && !needsRows.some((c) => c.keys?.includes(keyOf(x))));
  // Keys an "API keys" connector shows already are not listed again.
  const shownKeys = new Set((data?.connectors ?? []).filter((c) => groupOf(c) === 'key').flatMap((c) => c.keys ?? []));
  const otherKeys = (data?.secrets ?? []).filter((s) => !shownKeys.has(keyOf(s)) && !brokenKeys.includes(s));
  // By service, my own keys first, then A–Z; each group folds, one with a broken key is open.
  const services = [...new Set(otherKeys.map((s) => s.service))].sort((a, b) => Number(b === OWN) - Number(a === OWN) || a.localeCompare(b));
  const isOpen = (svc: string, bad: number) => open.has(svc) !== (bad > 0);
  const toggle = (svc: string) => setOpen((o) => {
    const n = new Set(o);
    if (n.has(svc)) n.delete(svc);
    else n.add(svc);
    return n;
  });
  const keyForm = (s: LoginSecret) => (
    <div className="mrow-form team-keyform">
      <Input
        ref={valueRef}
        className="plain"
        type="password"
        value={value}
        autoFocus
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), replace(s))}
        placeholder={tr('New value for {name}', { name: label(s) })}
        autoComplete="off"
        aria-label={tr('New value for {name}', { name: label(s) })}
      />
      <Button variant="ghost" size="sm" onClick={() => setReplacing(null)}>
        {tr('Cancel')}
      </Button>
      <Button variant="primary" size="sm" busy={busy === `replace:${keyOf(s)}`} disabled={!value || !!busy} onClick={() => replace(s)}>
        {busy === `replace:${keyOf(s)}` ? tr('Saving…') : tr('Save')} <Kbd>↵</Kbd>
      </Button>
    </div>
  );

  // One connector's row: its state, the one fix when it is broken, and the menu.
  const connectorRow = (page: LoginsPage, c: LoginConnector) => {
    const keys = c.keys ?? [];
    const g = { id: groupOf(c) };
    const bad = c.state !== 'ok' || page.broken.some((b) => b.id === `connector:${c.name}`) || keys.some((k) => brokenSecrets.has(k));
    const formFor = keys.find((k) => replacing === k);
    const keyLabel = (k: string) => (keys.length > 1 ? tr('Replace {name}', { name: keyName(k) }) : page.secrets.some((x) => keyOf(x) === k) ? tr('Replace key') : tr('Add key'));
    // Never signed in on the server: "Sign in", not "again" (a Google sign-in that ran out was there before).
    const signInLabel = c.kind === 'open' || (c.state === 'needs-login' && !(c.maxAgeDays && c.expiresAt)) ? tr('Sign in') : tr('Sign in again');
    // The one fix, right in the row, only when it is broken; the menu then leaves it out (no second button).
    const loginFix = bad && c.canLogin;
    const items: Item[] = [
      ...(g.id !== 'protected' ? [{ label: tr('Check'), run: () => void checkConnector(c) }] : []),
      ...(g.id === 'key' ? keys.map((k) => ({ label: keyLabel(k), run: () => (setReplacing(k), setValue('')) })) : []),
      ...(c.canLogin && !loginFix ? [{ label: signInLabel, run: () => void loginAgain(c.name) }] : []),
      { label: tr('Remove'), danger: true, confirm: tr('Click again to remove'), run: () => remove(c.name) },
    ];
    const fix = bad && (loginFix ? (
      <Button variant="primary" size="sm" busy={busy === `login:${c.name}`} disabled={!!busy} onClick={() => void loginAgain(c.name)} tip={tr("Opens the provider's sign-in; it comes back here")}>
        {busy === `login:${c.name}` ? tr('Opening…') : signInLabel}
      </Button>
    ) : g.id === 'key' && keys[0] ? (
      <Button variant="primary" size="sm" disabled={!!busy} onClick={() => (setReplacing(keys[0]), setValue(''))} tip={tr('A new key from the service; it is checked right away')}>
        {keyLabel(keys[0])}
      </Button>
    ) : null);
    const sub = connectorSub(c, page.secrets) + (c.errorAt ? ` · ${when(c.errorAt)}` : '');
    return (
      <div className="mrow" key={c.name}>
        <div className="mrow-main">
          <Dot tone={g.id === 'protected' ? 'ok' : bad ? 'bad' : 'ok'} />
          <span className="mrow-name">{c.name}</span>
          {c.state !== 'ok' && <Badge tone="bad">{tr(STATE_TEXT[c.state])}</Badge>}
          <span className="mrow-usage logins-desc" title={c.error ?? sub}>
            {busy === `check:${c.name}` ? <span className="td-shimmer-text">{tr('Checking…')}</span> : sub}
          </span>
          {!formFor && fix}
          <RowMenu label={c.name} items={items} />
        </div>
        {rowError?.name === c.name && <Notice tone="danger" inline>{rowError.text.charAt(0).toUpperCase() + rowError.text.slice(1)}</Notice>}
        {formFor && keyForm(page.secrets.find((x) => keyOf(x) === formFor) ?? missingSecret(formFor))}
      </div>
    );
  };

  return (
    <Surface onClose={() => !busy && onClose()} className="team-dialog logins-dialog">
      <div className="mpage-head">
        <h2>{tr('Connectors')}</h2>
        <span className="mrow-fill" />
        <Button variant="ghost" size="sm" onClick={load} tip={tr('Read again · R')}>
          <I.refresh /> {tr('Refresh')}
        </Button>
        {onFolders && (
          <Button variant="ghost" size="sm" onClick={onFolders} tip={tr('Which connectors the sessions in a folder get · F')}>
            {tr('Per folder')}
          </Button>
        )}
      </div>
      {hits && (
        <div className="mgroup">
          <div className="mgroup-head logins-found">
            <span>{tr('Found for “{q}”', { q: q.trim() })}</span>
            <IconButton size="sm" tip={tr('Close · esc')} label={tr('Close the results')} onClick={() => setHits(null)}>
              <I.close />
            </IconButton>
          </div>
          {hits.length === 0 && <div className="mrow muted">{tr("Nothing found. A connector's URL works too.")}</div>}
          {hits.slice(0, 8).map((h) => {
            const have = (data?.connectors ?? []).some((c) => c.name === h.id);
            return (
              <div className="mrow" key={h.id}>
                <div className="mrow-main">
                  <span className="mrow-name">{h.title || h.id}</span>
                  {h.trust && <Badge>{h.trust}</Badge>}
                  <span className="mrow-usage logins-desc" title={h.description}>
                    {h.description}
                  </span>
                  <Button size="sm" busy={busy === `add:${h.id}`} disabled={have || !!busy} onClick={() => void add(h.id)}>
                    {have ? tr('Added') : busy === `add:${h.id}` ? tr('Adding…') : <><I.plus /> {tr('Add')}</>}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {note && <Notice inline tone={note.ok ? 'neutral' : 'danger'}>{note.text}</Notice>}
      {error && <Notice tone="danger" inline>{error}</Notice>}
      {busy === 'search' && <div className="mrow muted">{tr('Searching all connectors…')}</div>}
      {data?.available && (needsRows.length > 0 || brokenKeys.length > 0) && (
        <div className="mgroup logins-needs" aria-label={tr('Needs you')}>
          <div className="mgroup-head" data-tip={tr("What does not work now: the sidebar's “A connector needs you” means these")}>
            {tr('Needs you')}
          </div>
          {needsRows.map((c) => connectorRow(data, c))}
          {brokenKeys.map((s) => {
            const k = keyOf(s);
            return (
              <div className="mrow" key={k}>
                <div className="mrow-main">
                  <Dot tone="bad" />
                  <span className="mrow-name mono">{label(s)}</span>
                  <span className="mrow-usage logins-desc" title={s.check?.detail ?? secretSub(s)}>
                    {secretSub(s)}
                  </span>
                  {replacing !== k && (
                    <Button variant="primary" size="sm" disabled={!!busy} onClick={() => (setReplacing(k), setValue(''))}>
                      {tr('Replace')}
                    </Button>
                  )}
                </div>
                {replacing === k && keyForm(s)}
              </div>
            );
          })}
        </div>
      )}
      {data?.available && (
        <ConnectorCatalog
          onSearchAll={searchAll}
          searchRef={searchRef}
          connected={data.connectors.filter((c) => !waitsForSignIn(c)).map((c) => c.name)}
          busy={busy && !busy.includes(':') && busy !== 'search' && busy !== 'new' ? busy : null}
          onConnect={(e) => void connect(e)}
          keyAsk={keyAsk}
          onKey={saveCatalogKey}
          onKeyCancel={() => setKeyAsk(null)}
          rowNote={rowNote}
        />
      )}
      {data && !data.available && (
        <div className="mgroup">
          <div className="mrow muted" data-tip={tr('Connectors are per person on a shared server')}>
            {tr("This Taskdesk uses the computer's own sign-ins.")}
          </div>
        </div>
      )}

      {/* Nothing to list after a failed load: no empty group headings. */}
      {(data ? data.available : !error) && (
        <>
          {!data && !error && (
            <div className="mgroup">
              <div className="mrow skel">
                <span className="skel-line w40" />
              </div>
            </div>
          )}
          {data &&
            GROUPS.map((g) => {
              const rows = data.connectors.filter((c) => groupOf(c) === g.id && !needsYou.has(c.name));
              if (!rows.length) return null;
              return (
                <div className="mgroup" key={g.id}>
                  <div className="mgroup-head" data-tip={tr(g.about)}>
                    {tr(g.title)}
                  </div>
                  {rows.map((c) => connectorRow(data, c))}
                </div>
              );
            })}

          <div className="mgroup">
            <div className="mgroup-head" data-tip={tr("Keys your agents use in scripts and deploys, not through a connector. They read one from Taskdesk's key store on the server by its name. Only names show; a new value goes straight into that key store")}>
              {tr('Other keys')}
            </div>
            {data && otherKeys.length === 0 && <div className="mrow muted">{tr('No other keys stored.')}</div>}
            {services.map((svc) => {
              const rows = otherKeys.filter((s) => s.service === svc);
              const bad = rows.filter((s) => brokenSecrets.has(keyOf(s))).length;
              const shown = isOpen(svc, bad);
              return (
                <Collapsible key={svc} className="mrow logins-group" open={shown} onOpenChange={() => toggle(svc)}>
                  <CollapsibleTrigger className="mrow-main logins-group-head">
                    <span className={`logins-caret${shown ? ' open' : ''}`}>
                      <I.chevron />
                    </span>
                    <span className={`mrow-name${svc === OWN ? '' : ' mono'}`}>{serviceTitle(svc)}</span>
                    {bad > 0 && <Badge tone="bad">{tr('{n} failed', { n: bad })}</Badge>}
                    <span className="mrow-fill" />
                    <span className="mrow-usage">{rows.length}</span>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                  {rows.map((s) => {
                      const k = keyOf(s);
                      const failed = brokenSecrets.has(k);
                      const mine = s.service === OWN && s.name !== GATEWAY_KEY;
                      const items: Item[] =
                        s.name === GATEWAY_KEY
                          ? []
                          : [
                              ...(s.checkable !== false ? [{ label: tr('Check'), run: () => void checkSecret(s) }] : []),
                              { label: tr('Replace'), run: () => (setReplacing(k), setValue('')) },
                              ...(mine ? [{ label: tr('Delete'), danger: true, confirm: tr('Click again to delete'), run: () => deleteKey(s) }] : []),
                            ];
                      const sub = s.name === GATEWAY_KEY ? tr('The key your computer uses to reach your connectors on the server · set up from your computer') : secretSub(s);
                      return (
                        <div className="logins-key" key={k}>
                          <div className="mrow-main">
                            <Dot tone={failed ? 'bad' : s.check?.ok === true ? 'ok' : 'wait'} />
                            <span className="mrow-name mono">{s.name}</span>
                            <span className="mrow-usage logins-desc" title={s.check?.detail ?? sub}>
                              {busy === `check:${k}` ? <span className="td-shimmer-text">{tr('Checking…')}</span> : sub}
                            </span>
                            {failed && replacing !== k && (
                              <Button variant="primary" size="sm" disabled={!!busy} onClick={() => (setReplacing(k), setValue(''))}>
                                {tr('Replace')}
                              </Button>
                            )}
                            <RowMenu label={s.name} items={items} />
                          </div>
                          {replacing === k && keyForm(s)}
                        </div>
                      );
                    })}
                  </CollapsibleContent>
                </Collapsible>
              );
            })}
            <div className="mrow team-keyform logins-new">
              <Input
                ref={newRef}
                value={newName}
                onChange={(e) => setNewName(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))}
                placeholder="NEW_KEY_NAME" // i18n-ignore
                spellCheck={false}
                aria-label={tr('Name of a new key')}
                data-tip={tr('Add a key · Y')}
              />
              <Input type="password" value={newValue} onChange={(e) => setNewValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), saveNew())} placeholder={tr('Value')} autoComplete="off" aria-label={tr('Value of the new key')} />
              <Button busy={busy === 'new'} size="sm" disabled={!newName.trim() || !newValue || !!busy} onClick={saveNew}>
                {busy === 'new' ? tr('Saving…') : tr('Add key')} <Kbd>↵</Kbd>
              </Button>
            </div>
          </div>
        </>
      )}
      <div className="dialog-bar">
        <span className="composer-hint">
          <span className="hint-item"><Kbd>/</Kbd> {tr('search')}</span>
          <span className="hint-item"><Kbd>Y</Kbd> {tr('key')}</span>
          <span className="hint-item"><Kbd>R</Kbd> {tr('refresh')}</span>
          {onFolders && <span className="hint-item"><Kbd>F</Kbd> {tr('per folder')}</span>}
        </span>
        <CloseButton onClose={onClose} />
      </div>
    </Surface>
  );
}
