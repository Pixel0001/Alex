import { roleForKey } from "@/lib/auth";
import type { AdminAction } from "@/lib/debate";
import { json } from "@/lib/http";
import { getStore } from "@/lib/store";

const SIMPLE = ["start", "pause", "resume", "reset_timer", "new_round"];

function parseAction(body: unknown): AdminAction | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { type?: unknown; seconds?: unknown };
  if (typeof b.type !== "string") return null;
  if (SIMPLE.includes(b.type)) return { type: b.type } as AdminAction;
  if ((b.type === "set_duration" || b.type === "adjust") && typeof b.seconds === "number") {
    return { type: b.type, seconds: b.seconds };
  }
  return null;
}

export async function POST(request: Request) {
  if (roleForKey(request.headers.get("x-key")) !== "admin") {
    return json({ error: "Acces interzis." }, 403);
  }
  const action = parseAction(await request.json().catch(() => null));
  if (!action) return json({ error: "Acțiune invalidă." }, 400);

  try {
    const result = await getStore().act(action, Date.now());
    if (!result.ok) return json({ error: result.error }, 409);
    return json({ ok: true });
  } catch (error) {
    console.error("POST /api/admin", error);
    return json({ error: "Baza de date nu răspunde." }, 503);
  }
}
