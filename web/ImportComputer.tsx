// Import from your computer (server only; server/computerimport.ts is the design): what the paired computer has
// (Claude, connectors and keys, memory, CLAUDE.md, git, GitHub, a password export file), a tick box each, then one
// import. The same list in the welcome tour (a screen after the agent connection) and in Settings › Import from your
// computer. Keys: S scans again, L looks for a password export (on a Mac only then: macOS asks for Downloads, Desktop
// and Documents, and the row says so before), 1–9 tick a part, ⌘↵ imports. The person's own click only (the server
// refuses agents).
import { keyAway } from "./surface.tsx";
import { Button } from "./ui/parts.tsx";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api, type ImportComputerState, type ImportPart, type ImportPartId, type ImportResult, type ImportScan } from "./api.ts";
import { SetGroup, SetRow } from "./Settings.tsx";
import { CopyBtn } from "./Chat.tsx";
import { ago } from "./md.tsx";
import { firstTicks, partKeys } from "./importcomputer.ts";
import { Notice, Badge, Select, Kbd, SkeletonRows } from "./ui.tsx";
import { Checkbox } from "./components/ui/checkbox.tsx";
import { Label } from "./components/ui/label.tsx";
import { useT } from "./i18n.ts";
import { inOverlay } from "./typing.ts";

export type ImportOpen = "accounts" | "github" | "passwords" | "mac";
export type ImportControls = { ticked: number; busy: boolean; results: ImportResult[] | null; run: () => void };

const stateWord = { done: "Done", skipped: "Skipped", failed: "Failed" } as const;
const stateBadge = { done: "ok", skipped: "neutral", failed: "bad" } as const;

export function ImportComputer({
  onOpen,
  bindKeys,
  serverHost,
  onControls,
}: {
  /** Opens a step of this server (an account, GitHub's sign-in, passwords, Your computer); none in the tour. */
  onOpen?: (what: ImportOpen) => void;
  /** The tour owns the keys: it hands them on through this. Without it the list listens itself. */
  bindKeys?: (fn: ((e: KeyboardEvent) => boolean) | null) => void;
  /** This server's address for the `taskdesk export-to` fallback. */
  serverHost: string;
  /** The tour: it draws the one primary button (web/importcomputer.ts `tourButton`) and needs the state and the import.
   *  With it the list is compact (one line per part, no inner bar) and ⌘↵ belongs to the tour. */
  onControls?: (c: ImportControls) => void;
}) {
  const tr = useT();
  const [state, setState] = useState<ImportComputerState | null>(null);
  const [scan, setScan] = useState<ImportScan | null>(null);
  const [ticks, setTicks] = useState<Set<ImportPartId>>(new Set());
  const [pw, setPw] = useState<{ path: string; vault: string }>({ path: "", vault: "" });
  const [busy, setBusy] = useState<"scan" | "run" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<ImportResult[] | null>(null);

  const take = useCallback((s: ImportScan) => {
    setScan(s);
    setTicks(firstTicks(s.parts));
    const p = s.parts.find((x) => x.id === "passwords");
    setPw({ path: p?.files?.[0]?.path ?? "", vault: p?.vaults?.[0]?.slug ?? "" });
  }, []);

  const [looking, setLooking] = useState(false);
  /** `passwords`: also look for a password export in Downloads, Desktop and Documents (on a Mac macOS asks for each). */
  const doScan = useCallback((passwords = false) => {
    setBusy("scan");
    setLooking(passwords);
    setError(null);
    setResults(null);
    api
      .importComputerScan(state?.computer?.id, passwords)
      .then(take)
      .catch((e) => setError((e as Error).message))
      .finally(() => setBusy(null));
  }, [state, take]);

  useEffect(() => {
    let live = true;
    api
      .importComputer()
      .then((s) => {
        if (!live) return;
        setState(s);
        if (s.scan) take(s.scan);
        else if (s.computer?.online) {
          // A connected computer: read it at once (names and counts only).
          setBusy("scan");
          api
            .importComputerScan(s.computer.id)
            .then((r) => live && take(r))
            .catch((e) => live && setError((e as Error).message))
            .finally(() => live && setBusy(null));
        }
      })
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [take]);

  const run = useCallback(() => {
    if (!scan || !ticks.size || busy) return;
    const parts = [...ticks];
    setBusy("run");
    setError(null);
    api
      .importComputerRun(parts, ticks.has("passwords") ? pw : undefined, scan.computer.id)
      .then((r) => setResults(r.results))
      .catch((e) => setError((e as Error).message))
      .finally(() => setBusy(null));
  }, [scan, ticks, pw, busy]);
  const ready = !!state?.computer?.online && !!scan;
  useEffect(() => {
    onControls?.({ ticked: ready ? ticks.size : 0, busy: !!busy, results, run });
  }, [onControls, ready, ticks, busy, results, run]);
  const compact = !!onControls;

  const toggle = useCallback((id: ImportPartId) => setTicks((t) => {
    const n = new Set(t);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  }), []);

  const keys = scan ? partKeys(scan.parts) : {};
  const lookPart = scan?.parts.find((p) => p.look);
  // The keys, as one function: the tour calls it, else a window listener does.
  const onKey = useRef<(e: KeyboardEvent) => boolean>(() => false);
  onKey.current = (e: KeyboardEvent) => {
    if ((e.target instanceof Element && e.target.closest("input, textarea, select")) || inOverlay(e)) return false;
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !onControls) {
      run();
      return true;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
    if (e.key.toLowerCase() === "s" && state?.computer?.online && !busy) {
      doScan();
      return true;
    }
    if (e.key.toLowerCase() === "l" && lookPart && state?.computer?.online && !busy && !results) {
      doScan(true);
      return true;
    }
    const id = (Object.keys(keys) as ImportPartId[]).find((k) => keys[k] === e.key);
    if (id && !results) {
      toggle(id);
      return true;
    }
    return false;
  };
  useEffect(() => {
    const fn = (e: KeyboardEvent) => onKey.current(e);
    if (bindKeys) {
      bindKeys(fn);
      return () => bindKeys(null);
    }
    const on = (e: KeyboardEvent) => {
      if (keyAway()) return;
      if (fn(e)) e.preventDefault();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [bindKeys]);

  const computer = state?.computer ?? null;
  const fallback = `taskdesk export-to ${serverHost}`;

  if (!state && !error) return <SkeletonRows rows={3} label={tr("Checking…")} />;

  if (!computer || !computer.online) {
    return (
      <>
        {error && <Notice tone="danger" inline>{error}</Notice>}
        <SetGroup title={computer ? tr("{name} is not connected", { name: computer.name }) : tr("No computer is connected yet")}>
          <SetRow label={tr("Connect your computer")} sub={computer ? tr("Open the desktop app on it with this server set. The list shows here once it is connected.") : tr("Open the Taskdesk desktop app on your computer (Mac, Windows or Linux) with this server set, then trust it here once.")}>
            {onOpen && (
              <Button size="sm" tip={tr("Settings › Your computer · ⇧D")} onClick={() => onOpen("mac")}>
                {tr("Your computer ›")}
              </Button>
            )}
          </SetRow>
          <SetRow label={tr("Or from a terminal on your computer")} sub={<>{tr("Copies connectors, keys, memory, skills and rules over SSH:")} <code>{fallback}</code></>}>
            <CopyBtn text={fallback} tip={tr("Copy the command")} />
          </SetRow>
        </SetGroup>
      </>
    );
  }

  const ticked = scan ? scan.parts.filter((p) => ticks.has(p.id)) : [];
  const pwPart = scan?.parts.find((p) => p.id === "passwords");
  const resultOf = (id: ImportPartId) => results?.find((r) => r.id === id);

  return (
    <>
      {error && <Notice tone="danger" inline>{error}</Notice>}
      <SetGroup
        title={tr("On {name}", { name: computer.name })}
        note={scan && !compact ? tr("Read {when}: names and counts only. Keys go only into this server's key store.", { when: ago(scan.at) }) : undefined}
        actions={
          <Button busy={busy === "scan"} size="sm" disabled={!!busy} tip={tr("Read your computer again · S")} onClick={() => doScan()}>
            {busy === "scan" ? tr("Reading…") : scan ? tr("Scan again") : tr("Scan")} <Kbd>S</Kbd>
          </Button>
        }
      >
        {!scan && busy === "scan" && <div className="mrow muted">{tr("Reading what is on {name}…", { name: computer.name })}</div>}
        {scan?.parts.map((p) => {
          const r = resultOf(p.id);
          return (
            <Fragment key={p.id}>
            <SetRow label={tr(p.title)} sub={r ? tr(r.detail) : p.why ? `${tr(p.detail)} · ${tr(p.why)}` : tr(p.detail)} tip={compact ? (r ? tr(r.detail) : tr(p.detail)) : undefined}>
              {r ? (
                <Badge tone={stateBadge[r.state]}>{tr(stateWord[r.state])}</Badge>
              ) : results && p.importable ? (
                <Badge>{tr("Not ticked")}</Badge>
              ) : p.importable ? (
                <span className="import-tick" data-tip={tr("Import it · {key}", { key: keys[p.id] ?? "" })}>
                  <Label htmlFor={`import-${p.id}`} className="import-tick-key">
                    <Kbd>{keys[p.id]}</Kbd>
                  </Label>
                  <Checkbox id={`import-${p.id}`} checked={ticks.has(p.id)} disabled={!!busy} onCheckedChange={() => toggle(p.id)} aria-label={tr("Import {name}", { name: tr(p.title) })} />
                </span>
              ) : p.look && !results ? (
                <Button busy={busy === "scan" && looking} size="sm" disabled={!!busy} tip={tr("Look in Downloads, Desktop and Documents · L")} onClick={() => doScan(true)}>
                  {busy === "scan" && looking ? tr("Looking…") : p.look === "again" ? tr("Look again") : tr("Look for an export file")} <Kbd>L</Kbd>
                </Button>
              ) : p.here ? (
                <Badge tone="ok">{tr("Ready here")}</Badge>
              ) : p.guide && onOpen ? (
                <Button size="sm" onClick={() => onOpen(p.guide!.open)}>
                  {tr(p.guide.label)} ›
                </Button>
              ) : p.guide ? (
                <Badge>{tr("Later in the setup")}</Badge>
              ) : (
                <Badge>{tr("Nothing to import")}</Badge>
              )}
            </SetRow>
            {p.runs && !r && (
              <div className="mrow import-runs" data-tip={tr("Local connectors that are not a tested recipe: these programs start on this server, as you, when an agent uses them")}>
                <span className="muted">{tr("Runs here:")}</span>
                {p.runs.map((x) => (
                  <code key={x}>{x}</code>
                ))}
              </div>
            )}
            </Fragment>
          );
        })}
        {pwPart?.importable && ticks.has("passwords") && !results && (
          <SetRow label={tr("Which file, into which vault")}>
            <Select value={pw.path} onChange={(path) => setPw((v) => ({ ...v, path }))} ariaLabel={tr("Export file")} options={(pwPart.files ?? []).map((f) => ({ value: f.path, label: f.name }))} />
            <Select value={pw.vault} onChange={(vault) => setPw((v) => ({ ...v, vault }))} ariaLabel={tr("Vault")} options={(pwPart.vaults ?? []).map((v) => ({ value: v.slug, label: v.name }))} />
          </SetRow>
        )}
      </SetGroup>
      {scan && !results && !compact && (
        <div className="import-bar">
          <span className="muted">{ticked.length ? tr("{n} ticked", { n: ticked.length }) : tr("Tick what to import")}</span>
          <Button busy={busy === "run"} variant="primary" disabled={!ticked.length || !!busy} tip={tr("Import the ticked parts · ⌘↵")} onClick={run}>
            {busy === "run" ? tr("Importing…") : tr("Import")} <Kbd>⌘↵</Kbd>
          </Button>
        </div>
      )}
      {results && !compact && (
        <div className="import-bar">
          <span className="muted">
            {tr("{done} imported · {skipped} skipped · {failed} failed", { done: results.filter((r) => r.state === "done").length, skipped: results.filter((r) => r.state === "skipped").length, failed: results.filter((r) => r.state === "failed").length })}
          </span>
          <Button size="sm" onClick={() => setResults(null)}>
            {tr("Back to the list")}
          </Button>
        </div>
      )}
    </>
  );
}
