import { cookies } from "next/headers";
import type { Team } from "./debate";

export const VOTE_COOKIE = "asachi_vote";
const NO_STORE = { "Cache-Control": "no-store" };

export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: NO_STORE });
}

/** Cookie-ul reține "<rundă>:<echipă>" – un vot per browser per rundă. */
export async function readVoted(round: number): Promise<Team | null> {
  const raw = (await cookies()).get(VOTE_COOKIE)?.value ?? "";
  const [r, team] = raw.split(":");
  if (Number(r) === round && (team === "pro" || team === "contra")) return team;
  return null;
}

export async function writeVoted(round: number, team: Team) {
  (await cookies()).set(VOTE_COOKIE, `${round}:${team}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
}

/** Motiv scurt, fără date sensibile, pentru erorile de bază de date (detaliile complete rămân în log-urile serverului). */
export function dbFailure(error: unknown): string {
  const text = `${(error as Error)?.name ?? ""} ${(error as Error)?.message ?? ""}`;
  let reason = "cauză necunoscută, vezi log-urile serverului";
  if (/DATABASE_URL/.test(text)) reason = "DATABASE_URL lipsește pe server";
  else if (/auth|SCRAM|credential|P1000|P1013/i.test(text)) reason = "user/parolă MongoDB greșite";
  else if (/Server selection|Can't reach|P1001|P1002|ReplicaSet|timed out|ENOTFOUND|ECONNREFUSED|ssl|tls/i.test(text))
    reason = "Atlas nu permite conexiunea (Network Access / IP)";
  else if (/query engine|binary|Prisma Client could not locate|rhel|libssl/i.test(text))
    reason = "motorul Prisma lipsește de pe server";
  console.error("[db]", error);
  return reason;
}
