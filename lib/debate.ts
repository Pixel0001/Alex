// Logică pură a dezbaterii (fără acces la baza de date) – folosită de server și de client.

export type Team = "pro" | "contra";
export type StoredPhase = "ready" | "running" | "paused";
export type Phase = StoredPhase | "finished";

/** Documentul salvat în baza de date (un singur document pentru toată dezbaterea). */
export interface DebateDoc {
  phase: StoredPhase;
  durationMs: number; // durata standard a rundei
  remainingMs: number; // folosit în "ready" și "paused"
  endsAt: number | null; // epoch ms, folosit în "running"
  votesPro: number;
  votesContra: number;
  round: number; // crește la "Rundă nouă" – invalidează voturile anterioare
  version: number; // concurență optimistă pentru acțiunile organizatorului
}

/** Ce primește browserul la fiecare interogare. */
export interface Snapshot {
  phase: Phase;
  durationMs: number;
  remainingMs: number; // la "running" e valoarea de la momentul serverNow
  endsAt: number | null;
  serverNow: number;
  round: number;
  voted: Team | null; // pentru acest browser, în runda curentă
  votes: { pro: number; contra: number } | null; // doar după final sau cu cheie
  role: Role | null; // rolul cheii trimise de browser (dacă e validă)
}

export type Role = "admin" | "score";

export type AdminAction =
  | { type: "start" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "reset_timer" }
  | { type: "new_round" }
  | { type: "set_duration"; seconds: number }
  | { type: "adjust"; seconds: number };

export const DEFAULT_DURATION_MS = 120_000;
export const MIN_DURATION_S = 10;
export const MAX_DURATION_S = 3600;

export function newDoc(): DebateDoc {
  return {
    phase: "ready",
    durationMs: DEFAULT_DURATION_MS,
    remainingMs: DEFAULT_DURATION_MS,
    endsAt: null,
    votesPro: 0,
    votesContra: 0,
    round: 1,
    version: 0,
  };
}

export function effectivePhase(doc: DebateDoc, now: number): Phase {
  if (doc.phase === "running" && (doc.endsAt ?? 0) <= now) return "finished";
  return doc.phase;
}

export function remainingAt(doc: DebateDoc, now: number): number {
  if (doc.phase === "running") return Math.max(0, (doc.endsAt ?? 0) - now);
  return Math.max(0, doc.remainingMs);
}

export type Patch = Partial<Omit<DebateDoc, "version">>;
export type ActionResult = { ok: true; patch: Patch } | { ok: false; error: string };

const fail = (error: string): ActionResult => ({ ok: false, error });

/** Transformă o acțiune a organizatorului într-o modificare a documentului. */
export function applyAction(doc: DebateDoc, action: AdminAction, now: number): ActionResult {
  const phase = effectivePhase(doc, now);

  switch (action.type) {
    case "start":
      if (phase !== "ready") return fail("Cronometrul poate fi pornit doar când e resetat.");
      return { ok: true, patch: { phase: "running", endsAt: now + doc.remainingMs } };

    case "pause":
      if (phase !== "running") return fail("Cronometrul nu rulează.");
      return {
        ok: true,
        patch: { phase: "paused", remainingMs: remainingAt(doc, now), endsAt: null },
      };

    case "resume":
      if (phase !== "paused") return fail("Cronometrul nu este în pauză.");
      if (doc.remainingMs <= 0) return fail("Nu mai este timp rămas.");
      return { ok: true, patch: { phase: "running", endsAt: now + doc.remainingMs } };

    case "reset_timer":
      return {
        ok: true,
        patch: { phase: "ready", remainingMs: doc.durationMs, endsAt: null },
      };

    case "new_round":
      return {
        ok: true,
        patch: {
          phase: "ready",
          remainingMs: doc.durationMs,
          endsAt: null,
          votesPro: 0,
          votesContra: 0,
          round: doc.round + 1,
        },
      };

    case "set_duration": {
      const s = Math.round(action.seconds);
      if (!Number.isFinite(s) || s < MIN_DURATION_S || s > MAX_DURATION_S) {
        return fail(`Durata trebuie să fie între ${MIN_DURATION_S} secunde și ${MAX_DURATION_S / 60} minute.`);
      }
      const durationMs = s * 1000;
      return {
        ok: true,
        patch: phase === "ready" ? { durationMs, remainingMs: durationMs } : { durationMs },
      };
    }

    case "adjust": {
      const delta = Math.round(action.seconds) * 1000;
      if (!Number.isFinite(delta) || delta === 0) return fail("Valoare invalidă.");
      const maxMs = MAX_DURATION_S * 1000;
      if (phase === "running") {
        const next = Math.min(maxMs, Math.max(1000, remainingAt(doc, now) + delta));
        return { ok: true, patch: { endsAt: now + next } };
      }
      if (phase === "paused") {
        const next = Math.min(maxMs, Math.max(1000, doc.remainingMs + delta));
        return { ok: true, patch: { remainingMs: next } };
      }
      return fail("Timpul se ajustează doar cât cronometrul rulează sau e în pauză.");
    }
  }
}

export function toSnapshot(
  doc: DebateDoc,
  now: number,
  voted: Team | null,
  role: Role | null,
): Snapshot {
  const phase = effectivePhase(doc, now);
  return {
    phase,
    durationMs: doc.durationMs,
    remainingMs: phase === "finished" ? 0 : remainingAt(doc, now),
    endsAt: doc.phase === "running" ? doc.endsAt : null,
    serverNow: now,
    round: doc.round,
    voted,
    votes:
      role !== null || phase === "finished"
        ? { pro: doc.votesPro, contra: doc.votesContra }
        : null,
    role,
  };
}
