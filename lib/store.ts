import { PrismaClient, type Debate } from "@/generated/prisma/client";
import {
  applyAction,
  effectivePhase,
  newDoc,
  type AdminAction,
  type DebateDoc,
  type Patch,
  type StoredPhase,
  type Team,
} from "./debate";

// Stocare: MongoDB prin Prisma dacă există DATABASE_URL, altfel memorie locală
// (doar pentru dezvoltare – în memorie datele nu se împart între instanțe și se pierd la repornire).

const DOC_ID = "debate";

export type VoteResult = "ok" | "closed" | "stale";
export type ActionOutcome = { ok: true } | { ok: false; error: string };

interface Store {
  load(): Promise<DebateDoc>;
  vote(team: Team, round: number, now: number): Promise<VoteResult>;
  act(action: AdminAction, now: number): Promise<ActionOutcome>;
}

const globalState = globalThis as unknown as {
  _debatePrisma?: PrismaClient;
  _debateReady?: Promise<void>;
  _debateMemory?: DebateDoc;
};

/* ----------------------- MongoDB (Prisma) ----------------------- */

function toDoc(row: Debate): DebateDoc {
  return {
    phase: row.phase as StoredPhase,
    durationMs: row.durationMs,
    remainingMs: row.remainingMs,
    endsAt: row.endsAt ? row.endsAt.getTime() : null,
    votesPro: row.votesPro,
    votesContra: row.votesContra,
    round: row.round,
    version: row.version,
  };
}

function toData(patch: Patch) {
  const { endsAt, ...rest } = patch;
  return {
    ...rest,
    ...(endsAt === undefined ? {} : { endsAt: endsAt === null ? null : new Date(endsAt) }),
  };
}

function prismaStore(): Store {
  const prisma = (globalState._debatePrisma ??= new PrismaClient());

  // Creează documentul inițial dacă lipsește (nu modifică unul existent).
  const ready = () =>
    (globalState._debateReady ??= prisma.debate
      .upsert({
        where: { id: DOC_ID },
        create: { id: DOC_ID, ...newDoc(), endsAt: null },
        update: {},
      })
      .then(() => undefined)
      .catch((err) => {
        globalState._debateReady = undefined; // permite reîncercarea
        throw err;
      }));

  const load = async (): Promise<DebateDoc> => {
    await ready();
    return toDoc(await prisma.debate.findUniqueOrThrow({ where: { id: DOC_ID } }));
  };

  return {
    load,

    async vote(team, round, now) {
      await ready();
      // Un singur update atomic: votul intră doar dacă runda e aceeași și timpul nu a expirat.
      const res = await prisma.debate.updateMany({
        where: { id: DOC_ID, phase: "running", round, endsAt: { gt: new Date(now) } },
        data: team === "pro" ? { votesPro: { increment: 1 } } : { votesContra: { increment: 1 } },
      });
      if (res.count === 1) return "ok";
      const doc = await load();
      return doc.round !== round ? "stale" : "closed";
    },

    async act(action, now) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const doc = await load();
        const result = applyAction(doc, action, now);
        if (!result.ok) return result;
        // Concurență optimistă: se aplică doar dacă nimeni n-a schimbat între timp documentul.
        // Voturile nu ating "version", deci se pot adăuga oricând fără conflict.
        const res = await prisma.debate.updateMany({
          where: { id: DOC_ID, version: doc.version },
          data: { ...toData(result.patch), version: { increment: 1 } },
        });
        if (res.count === 1) return { ok: true };
      }
      return { ok: false, error: "Prea multe modificări simultane. Încearcă din nou." };
    },
  };
}

/* ----------------------- Memorie (doar dev) ----------------------- */

function memoryStore(): Store {
  const get = () => (globalState._debateMemory ??= newDoc());
  return {
    async load() {
      return { ...get() };
    },
    async vote(team, round, now) {
      const doc = get();
      if (doc.round !== round) return "stale";
      if (effectivePhase(doc, now) !== "running") return "closed";
      if (team === "pro") doc.votesPro += 1;
      else doc.votesContra += 1;
      return "ok";
    },
    async act(action, now) {
      const doc = get();
      const result = applyAction(doc, action, now);
      if (!result.ok) return result;
      Object.assign(doc, result.patch);
      doc.version += 1;
      return { ok: true };
    },
  };
}

let store: Store | undefined;
export function getStore(): Store {
  if (!store) {
    if (!process.env.DATABASE_URL && process.env.NODE_ENV === "production") {
      throw new Error("DATABASE_URL nu este setat.");
    }
    store = process.env.DATABASE_URL ? prismaStore() : memoryStore();
  }
  return store;
}
