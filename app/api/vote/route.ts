import { json, readVoted, writeVoted } from "@/lib/http";
import { getStore } from "@/lib/store";

export async function POST(request: Request) {
  let body: { team?: unknown; round?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Cerere invalidă." }, 400);
  }
  const { team, round } = body;
  if ((team !== "pro" && team !== "contra") || typeof round !== "number") {
    return json({ error: "Cerere invalidă." }, 400);
  }

  try {
    if (await readVoted(round)) {
      return json({ error: "Ai votat deja în această rundă." }, 409);
    }
    const result = await getStore().vote(team, round, Date.now());
    if (result === "closed") return json({ error: "Votarea nu este deschisă." }, 409);
    if (result === "stale") return json({ error: "Runda s-a schimbat. Reîncarcă pagina." }, 409);
    await writeVoted(round, team);
    return json({ ok: true });
  } catch (error) {
    console.error("POST /api/vote", error);
    return json({ error: "Nu am putut înregistra votul." }, 503);
  }
}
