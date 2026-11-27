import { connection } from "next/server";
import { roleForKey } from "@/lib/auth";
import { toSnapshot } from "@/lib/debate";
import { json, readVoted } from "@/lib/http";
import { getStore } from "@/lib/store";

// Interogat de toți elevii/profesorii la fiecare 1–2 secunde.
export async function GET(request: Request) {
  await connection(); // întotdeauna la momentul cererii, niciodată prerandat
  try {
    const now = Date.now();
    const role = roleForKey(request.headers.get("x-key"));
    const doc = await getStore().load();
    const voted = await readVoted(doc.round);
    return json(toSnapshot(doc, now, voted, role));
  } catch (error) {
    console.error("GET /api/state", error);
    return json({ error: "Baza de date nu răspunde." }, 503);
  }
}
