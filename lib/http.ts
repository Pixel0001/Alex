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
