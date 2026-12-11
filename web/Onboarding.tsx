// The welcome tour. In the desktop app on its own computer it starts with "Where should your agents live?"
// (web/TourWhere.tsx): self-hosted (set a server up right in the tour, or join one), Taskdesk Cloud (coming soon), or,
// behind a warning, only this computer. This computer: "Install what Taskdesk needs" (Claude Code, the GitHub CLI, on a
// Mac Cua Driver), the model sign-in, computer use (Mac, yes recommended). On a server (after the join): the model
// (required), GitHub (skippable), what the person's computer has to bring along, computer use, then three short cards
// (tasks; cards and Needs you; the phone) and the note that Nightly care is on. Then the app opens on the setup task:
// an agent sets up the rest with the person, its checklist on the right (SetupRail).
// From ⌘K › Welcome tour: optional computer permissions, then the three cards and tips. (No shortcut practice.)
import { Button } from "./ui/parts.tsx";
import { Kbd, Shimmer } from './ui.tsx';
import { Input } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type InstallItem, type InstallStatus, type OnboardingState, type SetupInfo } from './api.ts';
import { I } from './icons.tsx';
import { isMultiplayer } from './team.ts';
import { ConnectModel, TOUR_MODEL_NEXT } from './TourModel.tsx';
import { InstallList } from './TourInstall.tsx';
import { AllowMac, canAllowMac } from './AllowMac.tsx';
import { accessShown } from './tourcua.ts';
import { forgetScreen, keepScreen, resumeScreen } from './tourresume.ts';
import { ImportComputer, type ImportControls } from './ImportComputer.tsx';
import { tourButton } from './importcomputer.ts';
import { isTyping } from './typing.ts';
import { Mascot } from './Mascot.tsx';
import { WhereFlow, setupApp } from './TourWhere.tsx';
import { TourChoice } from './TourChoice.tsx';
import { ConnectGithub } from './TourGithub.tsx';
import { nameGuess } from './tourname.ts';
import { t, useT, useTN } from './i18n.ts';

const inElectron = navigator.userAgent.includes('Electron');

type Screen = 'where' | 'hello' | 'install' | 'model' | 'github' | 'import' | 'computer' | 'access' | 'intro' | 'ready';
// The first start on a computer is the AI setup only (server/onboarding.ts TOUR_STEPS): install what Taskdesk needs,
// the model, and computer use where the Mac app can show its permissions (Mac, Electron): first the question whether
// agents may use apps on this computer ('computer', yes recommended); only a yes shows the permissions ('access').
const MAC: Screen[] = canAllowMac() ? ['computer', 'access'] : [];
/** The tour's install step: Cua Driver comes only with the yes to computer use, never before it. */
const TOUR_INSTALL: InstallItem['id'][] = ['claude', 'gh', 'clt'];
const FIRST_RUN: Screen[] = ['hello', 'install', 'model', ...MAC];
/** On a server (server/onboarding.ts SERVER_STEPS): no install step (its admin installs what it needs); the model,
 *  GitHub, what the person's computer has to bring along (connectors, keys, memory, rules; this app's own screen),
 *  computer use on the person's Mac, and the three short cards. */
const SERVER_RUN: Screen[] = ['hello', 'model', 'github', 'import', ...MAC, 'intro'];
/** Every screen a first start may show, to resume on after a restart (whether it is a server is known only later). */
const ANY_FIRST: Screen[] = [...FIRST_RUN, ...SERVER_RUN.filter((x) => !FIRST_RUN.includes(x))];
/** The answers of the "Let agents use apps on this computer?" screen: yes first, recommended and preselected. */
const COMPUTER: { on: boolean; key: string; title: string; about: string; rec?: boolean }[] = [
  // i18n-ignore (English keys, translated where they show)
  { on: true, key: '1', rec: true, title: 'Yes, let agents use apps', about: 'Agents can also finish work in desktop apps, not only on websites. They click and type in the background with Cua Driver, so you keep your mouse and keyboard. The next screen turns on the two macOS permissions it needs.' },
  // i18n-ignore (English keys, translated where they show)
  { on: false, key: '2', title: 'Not now', about: 'Agents use their own browser and tools. You can turn it on any time in Settings › Features.' },
];
/** The yes where this computer's service cannot set Cua Driver up (the desktop app on a server): no permissions screen follows. */
// i18n-ignore (English key, translated where it shows)
const COMPUTER_YES_LATER = 'Agents can also finish work in desktop apps, not only on websites. They click and type in the background with Cua Driver, so you keep your mouse and keyboard. The setup chat installs it on this computer with you and turns on what it needs.';
/** The three short cards after a server's setup (and in ⌘K › Welcome tour). The last one also says Nightly care is on. */
const INTRO: { title: string; text: string; icon: 'plus' | 'tray' | 'phone' }[] = [
  // i18n-ignore (English keys, translated where they show)
  { icon: 'plus', title: 'A task is an agent at work', text: 'Write what you want, like you would to a colleague. Each task is its own agent that works in the background until it is done or needs you. C starts one.' },
  // i18n-ignore (English keys, translated where they show)
  { icon: 'tray', title: 'Cards bring you what needs you', text: 'When an agent has a question or is done, its task moves to Needs you with a card: pick an answer with 1 to 9, or write your own. Everything else keeps working.' },
  // i18n-ignore (English keys, translated where they show)
  { icon: 'phone', title: 'Your phone too', text: 'The phone app shows the same tasks and cards and tells you when one needs you. The setup chat helps you pair it.' },
];
const TOUR: Screen[] = [...MAC, 'intro', 'ready'];
/** The "About you" screen ('hello') answers two of the server's steps: the name ('hello') and how Taskdesk is used ('use'). */
const withUse = (steps: Screen[]): string[] => steps.flatMap((s) => (s === 'hello' ? ['hello', 'use'] : [s]));
/** How the person uses Taskdesk: everyday work, software development, or both (keys 1 and 2). */
const USES: { id: 'everyday' | 'dev'; key: string; title: string; about: string }[] = [
  // i18n-ignore (English keys, translated where they show)
  { id: 'everyday', key: '1', title: 'Everyday work', about: 'Research, email, documents and planning.' },
  // i18n-ignore (English keys, translated where they show)
  { id: 'dev', key: '2', title: 'Software development', about: 'Repositories, branches and the terminal. Turns on the developer view; Settings › Features can change it.' },
];
/** The macOS desktop app: the tour's "About you" step adds the login item (start at login), and macOS shows a notice. */
const desktop = () => (window as Window & { taskdeskApp?: { startAtLogin?: () => Promise<boolean> } }).taskdeskApp;
const onMac = /Mac/.test(navigator.platform || navigator.userAgent);
/** What comes after the tour: the setup task (first start), a new task, or the app as it is. */
export type TourEnd = 'agent' | 'task' | 'none';

export function Onboarding({
  onFinish,
  firstRun = false,
}: {
  /** `task`: the setup task an outside agent already started when it finished the tour. */
  onFinish: (then: TourEnd, task?: string) => void;
  firstRun?: boolean;
}) {
  // The steps the server's tour knows (server/onboarding.ts). The 'where' screen is this desktop app's own, not one of them.
  const tr = useT();
  const tn = useTN();
  const [setup, setSetup] = useState<SetupInfo | null>(null);
  // On a server the first run has the import screen after the model (not a server step, this app's own).
  const STEPS = useMemo(() => (firstRun ? (setup?.mode === 'server' ? SERVER_RUN : FIRST_RUN) : TOUR), [firstRun, setup?.mode]);
  // First start in the desktop app on its own computer (not a server, not the private window): ask first where agents
  // run, so someone who just set up a server pastes its code at once instead of going through this computer's setup.
  const askWhere = firstRun && !!setupApp()?.joinServer && setup?.mode !== 'server' && !setup?.private;
  // "About you": the name and how Taskdesk is used. Everyday work only: no GitHub screen (the setup session leaves it for later).
  const [who, setWho] = useState<string | null>(null);
  const [uses, setUses] = useState<{ everyday: boolean; dev: boolean }>({ everyday: false, dev: false });
  const everydayOnly = uses.everyday && !uses.dev;
  const SCREENS = useMemo<Screen[]>(() => {
    const list = everydayOnly ? STEPS.filter((s) => s !== 'github') : STEPS;
    return askWhere ? ['where', ...list] : list;
  }, [askWhere, STEPS, everydayOnly]);
  // First start: go on where the tour was before a restart (macOS reopens the app after some permissions).
  // The import screen is only known once the setup info is in, so resume against the list that has it.
  const store = typeof localStorage === 'undefined' ? null : localStorage;
  // The desktop app's first start opens on the 'where' question, unless a restart resumes a later screen.
  const [screen, setScreen] = useState<Screen>(() => (firstRun ? resumeScreen<Screen>(askWhere ? ['where', ...ANY_FIRST] : ANY_FIRST, store, ['where']) : (askWhere ? 'where' : STEPS[0])));
  useEffect(() => {
    if (firstRun) keepScreen(screen, store);
  }, [firstRun, screen, store]);
  // The import screen's own keys (S, 1–9, ⌘↵): every key passes the tour first.
  const importKeys = useRef<((e: KeyboardEvent) => boolean) | null>(null);
  const bindImportKeys = useCallback((fn: ((e: KeyboardEvent) => boolean) | null) => void (importKeys.current = fn), []);
  // The import screen's one primary button: "Import and continue" while parts are ticked, else "Continue".
  const [importCtl, setImportCtl] = useState<ImportControls | null>(null);
  // The 'where' screen's warning "Only on this computer?" (its small link, and the tour's Skip there).
  const [warn, setWarn] = useState(false);
  // The GitHub screen: the login once signed in; true while its sign-in terminal has the keys.
  const [ghLogin, setGhLogin] = useState<string | null>(null);
  const [ghKeys, setGhKeys] = useState(false);
  // The three short cards: which one shows.
  const [card, setCard] = useState(0);
  // The tour's state on the server (server/onboarding.ts, first start only): an outside agent can do or skip a step
  // there (POST /api/onboarding), and the open tour follows it. `remote` false: an older server without it (local storage only).
  const remote = useRef<boolean | null>(null);
  const last = useRef<OnboardingState | null>(null);
  // The server's mark of the screen shown, as it was when the screen opened: only a new mark by an agent moves the tour.
  const base = useRef<{ screen: Screen; mark: string } | null>(null);
  // The screen is gone from this tour (the 'where' screen, once it turned out to be a server's tour): on to the
  // server's first open step, else the first screen.
  useEffect(() => {
    if (SCREENS.includes(screen)) return;
    const at = last.current?.current;
    setScreen(at && (SCREENS as string[]).includes(at) ? (at as Screen) : SCREENS[0]);
  }, [SCREENS, screen]);
  const markOf = (st: OnboardingState | null, s: Screen) => {
    const m = st?.steps.find((x) => x.id === s);
    return m ? `${m.state}:${m.at ?? ''}` : '';
  };
  useEffect(() => {
    base.current = { screen, mark: markOf(last.current, screen) };
  }, [screen]);
  /** Records the person's done or skip on the server (the step's effect runs there too; it is the same as the app's). */
  const record = useCallback((step: Screen, action: 'done' | 'skip', value?: unknown) => {
    // 'import' is this app's own screen, not a step of the server's tour.
    if (!firstRun || remote.current === false || step === 'ready' || step === 'import' || step === 'where') return;
    void api
      .onboardingStep(step, action, value)
      .then((st) => {
        last.current = st;
        if (base.current?.screen === step) base.current = { screen: step, mark: markOf(st, step) };
      })
      .catch(() => {});
  }, [firstRun]);
  // A model choice is open on the agent connection: its fields and terminal own the keys.
  const [connecting, setConnecting] = useState(false);
  // The install step: everything there (Continue), or what it still installs.
  const [inst, setInst] = useState<InstallStatus | null>(null);
  const installReady = !!inst?.ready;
  // The answer of the 'computer' screen (null: not picked yet; Enter takes the preselected yes). No: no permissions screen.
  const [cu, setCu] = useState<boolean | null>(null);
  const server = setup?.mode === 'server';
  // Whether this computer's service can set Cua Driver up ('none': the desktop app on a server, whose service is not a
  // Mac). Without it the permissions screen is left out (accessShown in tourcua.ts): it could only say Cua Driver is
  // not here. From the mode, not GET /api/mac-permissions: Cua Driver is not run before the yes (its status check
  // makes macOS attribute app access to Taskdesk, and that notice came in the middle of the tour).
  const cuaHere = server ? ('none' as const) : null;
  // Server-wide setup (/etc/taskdesk/env) is the admin's; an older server without caps: as before.
  const admin = setup?.caps?.admin !== false;

  const load = useCallback(() => {
    api
      .setup()
      .then((s) => setSetup(s))
      .catch(() => {});
  }, []);
  useEffect(load, [load]);
  // On the agent connection: check again every few seconds, so the tour goes on once a model is connected.
  useEffect(() => {
    if (screen !== 'model') return;
    load();
    const t = setInterval(load, 3000);
    window.addEventListener('focus', load);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', load);
    };
  }, [screen, load]);
  const ready = modelReady(setup);

  const finish = useCallback(
    (then: TourEnd) => {
      // Instant: the tour ends at once; the settings save in the background.
      forgetScreen(store);
      if (firstRun) void desktop()?.startAtLogin?.().catch(() => {});
      onFinish(then);
      void api.saveSettings({ onboarded: true }).catch(() => {});
      // The server's tour ends too; the app starts the setup task itself (onFinish), so the server starts none.
      if (firstRun && remote.current !== false) void api.onboardingFinish('none').catch(() => {});
    },
    [onFinish, store, firstRun],
  );
  // Open the setup task only when a connected model can run it. A fresh check first: the person may have signed in
  // after the model screen (a terminal, another window, an agent), and the setup task must not be left out then.
  const ending = useRef(false);
  const end = useCallback(() => {
    if (!firstRun) return finish('none');
    if (ending.current) return;
    ending.current = true;
    api
      .setup()
      .then((s) => finish(modelReady(s) ? 'agent' : 'none'))
      .catch(() => finish(ready ? 'agent' : 'none'))
      .finally(() => void (ending.current = false));
  }, [finish, firstRun, ready]);

  // On to the next screen (the permissions screen is left out after a no to computer use).
  const go = useCallback(() => {
    const i = SCREENS.indexOf(screen);
    const to = SCREENS[i + 1] === 'access' && !accessShown(cu, cuaHere) ? i + 2 : i + 1;
    if (to > SCREENS.length - 1) return end();
    setScreen(SCREENS[to]);
  }, [SCREENS, screen, end, cu, cuaHere]);
  const next = useCallback(() => {
    if (screen === 'hello') {
      const name = (who ?? nameGuess(setup?.name)).trim();
      if (name) record('hello', 'done', name);
      else record('hello', 'skip');
      // 'use' is the server's own step on this screen (no screen of its own here).
      if (firstRun && remote.current !== false) void api.onboardingStep('use', uses.everyday || uses.dev ? 'done' : 'skip', uses.everyday || uses.dev ? uses : undefined).catch(() => {});
      void desktop()?.startAtLogin?.().catch(() => {});
      return go();
    }
    if (screen === 'install' && installReady) record('install', 'done');
    else if (screen === 'model' && ready) record('model', 'done');
    else if (screen === 'github') record('github', ghLogin ? 'done' : 'skip');
    else if (screen === 'access' || screen === 'intro') record(screen, 'done');
    go();
  }, [screen, installReady, ready, ghLogin, record, go, who, setup?.name, uses, firstRun]);
  // Skip on every screen: nothing of the screen is saved; the server marks it skipped (model: Later on the checklist).
  const skip = useCallback(() => {
    record(screen, 'skip');
    go();
  }, [screen, record, go]);
  // Computer use or not: saved at once (Settings › Features › Computer use), then on; a no skips the permissions.
  const pickComputer = useCallback(
    (on: boolean) => {
      setCu(on);
      // "Not now" is this screen's skip: the server turns computer use off and declines its checklist item, the same as here.
      record('computer', on ? 'done' : 'skip', on ? 'on' : undefined);
      const i = SCREENS.indexOf(screen);
      const leaveOut = SCREENS[i + 1] === 'access' && !accessShown(on, cuaHere);
      // A yes with the permissions screen next only answers the question: nothing is installed or turned on yet. That
      // screen's Install, Allow or Next turns computer use on (the server's 'access' step); its Skip leaves it off and the
      // checklist item Later, so no Cua Driver, no daemon and no macOS prompt (#1373). A no, or a yes without that screen
      // (the desktop app on a server), is saved at once.
      if (!on || SCREENS[i + 1] !== 'access' || leaveOut) void api.saveSettings({ features: { computerUse: on } }).catch(() => {});
      // The setup checklist follows: a no declines its computer-use item, so its agent does not ask again.
      void api.setupItem('cua', on ? 'unskip' : 'decline').catch(() => {});
      // A yes without Cua Driver here (the desktop app on a server): the permissions step is skipped, not left open.
      if (on && leaveOut) record('access', 'skip');
      const to = leaveOut ? i + 2 : i + 1;
      if (to > SCREENS.length - 1) return end();
      setScreen(SCREENS[to]);
    },
    [SCREENS, screen, end, record, cuaHere],
  );

  // First start: the server's tour. It knows this app's screens, the tour starts on its first open step, and every 3 s
  // it checks again: a step an outside agent did or skipped moves the tour on, and a tour the agent finished closes.
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const close = useRef(onFinish);
  close.current = onFinish;
  const endRef = useRef(end);
  endRef.current = end;
  useEffect(() => {
    if (!firstRun) return;
    let gone = false;
    const apply = (st: OnboardingState, start: boolean) => {
      last.current = st;
      if (st.finished) {
        forgetScreen(store);
        close.current(st.then === 'agent' && st.task ? 'agent' : 'none', st.task);
        return;
      }
      const cur = screenRef.current;
      const at = (st.current && (STEPS as string[]).includes(st.current) ? st.current : null) as Screen | null;
      if (start) {
        // Resumed on a screen the server knows that someone already did or skipped: on to the server's next step. A
        // screen only this app has ('where', 'import', computer use, which a server does not keep) stays as it is.
        const own = st.steps.find((x) => x.id === cur);
        if (at && own && own.state !== 'open') setScreen(at);
        return;
      }
      const m = st.steps.find((x) => x.id === cur);
      if (!m || m.state === 'open' || base.current?.screen !== cur || base.current.mark === markOf(st, cur)) return;
      // Someone else (an agent, another window) did or skipped the screen shown: on to the first open step, or the end.
      if (cur === 'computer') setCu(m.state === 'done' && m.value === 'on');
      if (at) setScreen(at);
      else if (!st.steps.some((x) => x.state === 'open')) endRef.current();
    };
    api
      .onboardingSteps(withUse(STEPS))
      .then((st) => {
        remote.current = true;
        if (!gone) apply(st, true);
      })
      .catch(() => {
        remote.current = false;
      });
    const t = setInterval(() => {
      if (remote.current !== true) return;
      api
        .onboarding()
        .then((st) => !gone && apply(st, false))
        .catch(() => {});
    }, 3000);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [firstRun, STEPS, store]);
  // "Use this computer anyway": on to the server's first open step (a restart may have done some), else the next screen.
  const here = useCallback(() => {
    setWarn(false);
    const at = last.current?.current;
    if (at && (STEPS as string[]).includes(at)) setScreen(at as Screen);
    else go();
  }, [go, STEPS]);
  const back = useCallback(() => {
    setScreen((s) => {
      const i = SCREENS.indexOf(s);
      const to = SCREENS[i - 1] === 'access' && !accessShown(cu, cuaHere) ? i - 2 : i - 1;
      return SCREENS[Math.max(0, to)];
    });
  }, [SCREENS, cu, cuaHere]);
  const importBtn = tourButton({ ticked: importCtl?.ticked ?? 0, busy: importCtl?.busy ?? false, results: importCtl?.results ?? null });
  const importPrimary = useCallback(() => {
    if (importBtn.action === 'import') importCtl?.run();
    else if (importBtn.action === 'next') next();
  }, [importBtn.action, importCtl, next]);

  // Every key belongs to the tour while it is open: nothing reaches the app behind it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen === 'model' && connecting && !ready) return;
      e.stopPropagation();
      if (screen === 'import' && importKeys.current?.(e)) {
        e.preventDefault();
        return;
      }
      if (screen === 'import' && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        importPrimary();
        return;
      }
      // The 'where' screens (web/TourWhere.tsx) have their own keys, Esc and Enter too.
      if (screen === 'where') return;
      // The GitHub sign-in's terminal has the keys while it is open.
      if (screen === 'github' && ghKeys) return;
      // The name field has the focus on this screen, so 1 and 2 (the keys the cards show) also pick while it does: a
      // first name has no digits, and before, the key only typed into the name and nothing could be picked by key.
      const inName = e.target instanceof HTMLInputElement && !!e.target.closest('.tour-field');
      if (screen === 'hello' && (inName || !isTyping(e)) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const u = USES.find((x) => x.key === e.key);
        if (u) {
          e.preventDefault();
          setUses((v) => ({ ...v, [u.id]: !v[u.id] }));
          return;
        }
      }
      if (screen === 'computer' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const c = COMPUTER.find((x) => x.key === e.key);
        if (c) {
          e.preventDefault();
          pickComputer(c.on);
          return;
        }
        // Enter takes the marked answer: yes unless the person marked "Not now" before (Back).
        if (e.key === 'Enter') {
          e.preventDefault();
          pickComputer(cu ?? true);
          return;
        }
      }
      // The three cards: ↵ and → the next one (the last goes on), ← the one before (the first goes back).
      if (screen === 'intro' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === 'Enter' || e.key === 'ArrowRight') {
          e.preventDefault();
          if (card < INTRO.length - 1) setCard(card + 1);
          else next();
          return;
        }
        if ((e.key === 'ArrowLeft' || e.key === 'Backspace') && card > 0) {
          e.preventDefault();
          setCard(card - 1);
          return;
        }
      }
      const typing = isTyping(e);
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (screen === 'model' && !ready) {
          // The list of models: Enter is its Next.
          if (!connecting) window.dispatchEvent(new Event(TOUR_MODEL_NEXT));
          return;
        }
        // The install list takes Enter itself while something is missing (it installs); Continue once it is all there.
        if (screen === 'install' && !installReady) return;
        if (screen !== 'ready') next();
        return;
      }
      if (typing) return;
      if (e.key === 'ArrowLeft' || e.key === 'Backspace') {
        e.preventDefault();
        back();
      } else if (((screen === 'install' && !installReady) || screen === 'access' || (screen === 'github' && !ghLogin) || (screen === 'model' && !ready && !connecting && !server)) && e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        skip();
      } else if (screen === 'ready' && e.key.toLowerCase() === 'c' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        finish('task');
      } else if (e.key === 'Escape') {
        // Esc skips the rest of the tour (on the last screen: "look around first").
        e.preventDefault();
        end();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [screen, ready, connecting, installReady, next, back, finish, end, cu, pickComputer, skip, importPrimary, ghKeys, ghLogin, card, server, setUses]);

  // Never a placeholder such as a new server's "Admin" (#1282): only a name that reads like the person's.
  const first = nameGuess(setup?.name);
  const mascotLine = sayFor(screen, { installReady, ready, first, afterWhere: askWhere });

  return (
    <div className="tour">
      <div className="drag-strip" />
      <div className="tour-top">
        <span className="tour-brand">
          <svg className="tour-logo" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="14" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeDasharray="60.9 27.0" transform="rotate(-112 24 24)" /><circle cx="11.1" cy="18.5" r="4.5" fill="var(--live)" /></svg> Taskdesk
        </span>
        <span className="tour-dots" aria-label={tr('Step {n} of {total}', { n: SCREENS.indexOf(screen) + 1, total: SCREENS.length })}>
          {SCREENS.map((s) => (
            <span key={s} className={`tour-dot ${s === screen ? 'on' : SCREENS.indexOf(s) < SCREENS.indexOf(screen) ? 'done' : ''}`} />
          ))}
        </span>
        {/* On the 'where' screen skipping means this computer: the same warning as its small link. */}
        <Button variant="ghost" size="sm" kbd="esc" className="tour-skip" onClick={screen === 'where' ? () => setWarn(true) : end} tip={tr('Skip the tour (esc)')}>
          {tr('Skip tour')}
        </Button>
      </div>

      <div className="tour-body" key={screen}>
        {screen === 'where' && setup && <WhereFlow onHere={here} warn={warn} setWarn={setWarn} />}

        {screen === 'hello' && (
          <section className="tour-card">
            <Mascot say={mascotLine} />
            <p className="tour-eyebrow">{tr('About you')}</p>
            <h1>{tr('Hi! What should your agents call you?')}</h1>
            <div className="tour-field">
              <Label htmlFor="tour-name">{tr('Your first name')}</Label>
              <Input id="tour-name" autoFocus value={who ?? nameGuess(setup?.name)} onChange={(e) => setWho(e.target.value)} placeholder={tr('First name')} autoComplete="given-name" spellCheck={false} maxLength={40} />
            </div>
            <p className="tour-lede">{tr('And what will you use Taskdesk for? Pick one or both; the setup then suggests what fits.')}</p>
            <div className="tour-uses" role="group" aria-label={tr('What will you use Taskdesk for?')}>
              {USES.map((u) => (
                <TourChoice key={u.id} multi on={uses[u.id]} k={u.key} title={tr(u.title)} onPick={() => setUses((v) => ({ ...v, [u.id]: !v[u.id] }))}>
                  {tr(u.about)}
                </TourChoice>
              ))}
            </div>
            {onMac && inElectron && !askWhere && <p className="tour-note">{tr('When you continue, macOS shows a notice that Taskdesk can run in the background. That is expected: it keeps your agents working while the window is closed.')}</p>}
            <Footer onNext={next} onBack={askWhere ? back : undefined} />
          </section>
        )}

        {/* Only once the setup info is in: on a server the install step goes away (no flash, no /api/install call). */}
        {screen === 'install' && setup && setup.mode !== 'server' && (
          <section className="tour-card">
            <Mascot say={mascotLine} />
            <p className="tour-eyebrow">{tr('This computer')}</p>
            <h1>{installReady ? tr('Everything Taskdesk needs is here.') : tr('Install what Taskdesk needs.')}</h1>
            <p className="tour-lede">
              {installReady
                ? tr('Next you connect the model your agents think with.')
                : tr('Agents need a few free tools on this computer. Taskdesk installs them for you, one after the other. You can watch here; nothing else on this computer changes.')}
            </p>
            {/* Cua Driver is not here: only the yes to computer use installs it (pickComputer, the permissions screen). */}
            <InstallList only={TOUR_INSTALL} onStatus={setInst} enterStarts />
            {installReady ? (
              <Footer onNext={next} onBack={back} />
            ) : (
              <div className="tour-foot">
                <Button variant="ghost" kbd="←" onClick={back}>
                  {tr('Back')}
                </Button>
                <Button variant="ghost" kbd="S" onClick={skip} tip={tr('Skip: install later; the model step offers Claude Code alone (S)')}>
                  {tr('Skip')}
                </Button>
              </div>
            )}
          </section>
        )}

        {screen === 'computer' && (
          <section className="tour-card">
            <Mascot say={mascotLine} />
            <p className="tour-eyebrow">{tr('Computer use')}</p>
            <h1>{tr('Let agents use apps on this computer?')}</h1>
            <p className="tour-lede">{tr('With it, agents finish more on their own: they can work in desktop apps too, in the background, while you keep using this computer. We recommend it.')}</p>
            <div className="tour-uses stack" role="radiogroup" aria-label={tr('Let agents use apps on this computer?')}>
              {COMPUTER.map((c) => (
                <TourChoice key={c.key} on={(cu ?? true) === c.on} k={c.key} title={tr(c.title)} badge={c.rec && <span className="tm-rec">{tr('Recommended')}</span>} onPick={() => pickComputer(c.on)}>
                  {tr(c.on && !accessShown(true, cuaHere) ? COMPUTER_YES_LATER : c.about)}
                </TourChoice>
              ))}
            </div>
            <Footer onNext={() => pickComputer(cu ?? true)} onBack={back} label={(cu ?? true) ? tr('Yes, continue') : tr('Continue')} />
          </section>
        )}

        {screen === 'access' && (
          <section className="tour-card">
            <Mascot say={mascotLine} />
            <p className="tour-eyebrow">{tr('Computer use')}</p>
            <h1>{tr('Allow computer use on this computer.')}</h1>
            <p className="tour-lede">
              {tr('macOS asks for two permissions for Cua Driver, the helper agents use for apps. Press Allow: a window walks you through both, and the tick turns on by itself.')}
            </p>
            <AllowMac only="computer" />
            <Footer onNext={next} onBack={back} onSkip={skip} skipTip={tr('Skip: not now. Turn it on later in Settings › Features (S)')} />
          </section>
        )}

        {screen === 'model' && (
          <section className="tour-card">
            <Mascot say={mascotLine} />
            <p className="tour-eyebrow">{tr('Agent connection')}</p>
            <h1>{ready ? tr('Your agents can think.') : tr('Connect the model your agents use.')}</h1>
            <p className="tour-lede">
              {ready
                ? tr('That is the one thing Taskdesk needs. Then an agent sets up the rest with you: your apps and the phone.')
                : tr('Each task is an agent session. Pick the account it thinks with and connect it right here. The agent then sets up the rest with you.')}
            </p>
            {!setup ? (
              <Shimmer>{tr('Checking…')}</Shimmer>
            ) : (
              ready && (
                <ul className="tour-checks">
                  {(setup.models?.which ?? [setup.login?.email ?? 'Claude']).map((m) => (
                    <Check key={m} ok label={m} detail={m === 'Claude' && setup.login ? [setup.login.email, setup.login.plan].filter(Boolean).join(' · ') : tr('Ready')} fix="" />
                  ))}
                </ul>
              )
            )}
            {setup && !ready && <ConnectModel server={server} shared={isMultiplayer()} admin={admin} claudeInstalled={!!setup.claude} onKeys={setConnecting} onBack={back} onConnected={load} />}
            {ready ? (
              <Footer onNext={next} onBack={back} />
            ) : (
              <div className="tour-foot">
                {connecting ? <Button variant="ghost" onClick={back}>{tr('Back')}</Button> : <span />}
                {/* On a server the model is required: its agents run nowhere else. */}
                {!server && (
                  <Button variant="ghost" kbd="S" onClick={skip} tip={tr('Connect later: it stays on the setup checklist (S)')}>
                    {tr('Connect later')}
                  </Button>
                )}
              </div>
            )}
          </section>
        )}

        {screen === 'import' && (
          <section className="tour-card">
            <Mascot say={mascotLine} />
            <p className="tour-eyebrow">{tr('Your computer')}</p>
            <h1>{tr('Bring your setup along.')}</h1>
            <p className="tour-lede">{tr('Connectors, keys, memory and rules from your computer, so agents here work as they do there. Logins are not copied. Later: Settings › Your computer.')}</p>
            <div className="import-list">
              <ImportComputer bindKeys={bindImportKeys} serverHost={location.hostname} onControls={setImportCtl} />
            </div>
            <div className="tour-foot">
              <Button variant="ghost" onClick={back} kbd="←">
                {tr('Back')}</Button>
              <Button variant="primary" disabled={importBtn.action === 'wait'} onClick={importPrimary}>
                {importBtn.label} {importBtn.keys && <Kbd>{importBtn.keys}</Kbd>}
              </Button>
            </div>
          </section>
        )}

        {screen === 'github' && (
          <section className="tour-card">
            <Mascot say={mascotLine} />
            <p className="tour-eyebrow">{tr('GitHub · optional')}</p>
            <h1>{ghLogin ? tr('GitHub is connected.') : tr('Sign in to GitHub.')}</h1>
            <p className="tour-lede">{tr('Agents report bugs as issues for you, and code only in the repositories you pick. You can do it later too: it stays on the setup checklist.')}</p>
            <ConnectGithub onKeys={setGhKeys} onLogin={setGhLogin} />
            {ghLogin ? <Footer onNext={next} onBack={back} /> : <Footer onNext={next} onBack={back} label={tr('Skip for now')} skipKey="S" />}
          </section>
        )}

        {screen === 'intro' && (
          <section className="tour-card">
            <Mascot say={mascotLine} />
            <p className="tour-eyebrow">{tr('How it works · {n} of {total}', { n: card + 1, total: INTRO.length })}</p>
            <div className="tw-intro" key={card}>
              <span className="tw-intro-icon">{(() => { const Glyph = I[INTRO[card].icon]; return <Glyph />; })()}</span>
              <h1>{tr(INTRO[card].title)}</h1>
              <p className="tour-lede">{tr(INTRO[card].text)}</p>
            </div>
            {card === INTRO.length - 1 && firstRun && <p className="tour-note">{tr('Nightly care is on: every night an agent checks that Taskdesk runs well and fixes what it can. Settings › Care can pause it.')}</p>}
            <Footer onNext={() => (card < INTRO.length - 1 ? setCard(card + 1) : next())} onBack={card > 0 ? () => setCard(card - 1) : SCREENS.indexOf(screen) > 0 ? back : undefined} label={card < INTRO.length - 1 ? tr('Next##step') : firstRun ? tr('Open Taskdesk') : tr('Continue')} />
          </section>
        )}

        {screen === 'ready' && (
          <section className="tour-card">
            <Mascot say={mascotLine} />
            <p className="tour-eyebrow">{tr('You’re ready')}</p>
            <h1>{first ? tr('Nice work, {name}. Now a real one.', { name: first }) : tr('Nice work. Now a real one.')}</h1>
            <p className="tour-lede">{tr('A few things that help in the first days:')}</p>
            <ul className="tour-tips">
              <li>
                <b>{tr('Write tasks like you would to a colleague.')}</b> {tr('What you want, where, and how you know it is done. The agent asks if something is unclear.')}
              </li>
              {server ? (
                <li>
                  {tn("{b1} on the server and show you screenshots and videos. {b2} shows your AI account and your connectors; {key} shows each account's usage.", { b1: <b>{tr('Agents test in headless browsers')}</b>, b2: <b>{tr('Bottom left')}</b>, key: <Kbd>⇧A</Kbd> })}
                </li>
              ) : (
                <>
                  <li>
                    {inElectron && setup?.chrome !== false
                      ? tn('{b} shows your AI account, the Chrome profile and your connectors. {key} shows the usage that is left.', { b: <b>{tr('Bottom left')}</b>, key: <Kbd>⇧A</Kbd> })
                      : tn('{b} shows your AI account and your connectors. {key} shows the usage that is left.', { b: <b>{tr('Bottom left')}</b>, key: <Kbd>⇧A</Kbd> })}
                  </li>
                </>
              )}
              <li>
                <b>{tr('Forgot a key?')}</b> {tn('{help} lists all of them, {palette} finds every command, also this tour again.', { help: <Kbd>?</Kbd>, palette: <Kbd>⌘K</Kbd> })}
              </li>
            </ul>
            <div className="tour-cta">
              <Button variant="primary" size="lg" onClick={() => finish('task')} kbd="C">
                <I.plus /> {tr('Start your first task')}</Button>
              <Button variant="ghost" onClick={() => finish('none')} kbd="esc">
                {tr('Look around first')}</Button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}


/** The mascot's line on each screen: a friendly nudge, never something the screen does not say itself. */
function sayFor(screen: Screen, s: { installReady: boolean; ready: boolean; first: string; afterWhere?: boolean }): string {
  switch (screen) {
    case 'where':
      return t('Hi! I’ll walk you through. First: where should your agents live?');
    case 'hello':
      // After the 'where' screen the greeting has been said already.
      return s.afterWhere ? t('Now a little about you.') : t('Hi! First, a little about you.');
    case 'github':
      return t('Optional: GitHub lets agents file issues and code for you.');
    case 'intro':
      return t('Three quick cards, then you’re in.');
    case 'install':
      return s.installReady ? t('All here. On we go!') : t('I fetch the tools for you. Sit back, it takes a minute.');
    case 'model':
      return s.ready ? t('Your agents can think now. Nice!') : t('Now the brain your agents think with.');
    case 'import':
      return t('Bring your setup along, so agents feel at home here.');
    case 'computer':
      return t('Say yes, and agents can use apps for you too.');
    case 'access':
      return t('Two quick permissions, then agents can use apps.');
    case 'ready':
      return s.first ? t('You’re set, {name}. Give your agents a real task!', { name: s.first }) : t('You’re set. Give your agents a real task!');
    default:
      return '';
  }
}

/** Is a model ready to run agents (the setup info of GET /api/setup)? */
const modelReady = (s: SetupInfo | null) => !!s && (s.models ? s.models.ready : s.claude && !!s.login);

function Footer({ onNext, onBack, onSkip, skipKey = 'S', skipTip, label, backKey = '←', busy = false }: { onNext: () => void; onBack?: () => void; onSkip?: () => void; skipKey?: string; skipTip?: string; label?: string; backKey?: string; busy?: boolean }) {
  const tr = useT();
  return (
    <div className="tour-foot">
      {onBack ? (
        <Button variant="ghost" kbd={backKey} onClick={onBack}>
          {tr('Back')}
        </Button>
      ) : (
        <span />
      )}
      <span className="tour-foot-right">
        {onSkip && (
          <Button variant="ghost" kbd={skipKey} onClick={onSkip} tip={skipTip ?? tr('Skip this step ({key})', { key: skipKey })}>
            {tr('Skip')}
          </Button>
        )}
        <Button variant="primary" kbd="↵" onClick={onNext} disabled={busy}>
          {label ?? tr('Continue')}
        </Button>
      </span>
    </div>
  );
}

function Check({ ok, warn, label, detail, fix }: { ok: boolean; warn?: boolean; label: string; detail: string; fix: string }) {
  const cls = ok ? 'ok' : warn ? 'warn' : 'bad';
  return (
    <li className={`tour-check ${cls}`}>
      <span className="tour-check-mark">{ok ? <I.check /> : warn ? '·' : '!'}</span>
      <span className="tour-check-text">
        <b>{label}</b>
        <span>{detail}</span>
        {!ok && <span className="tour-fix">{fix}</span>}
      </span>
    </li>
  );
}
