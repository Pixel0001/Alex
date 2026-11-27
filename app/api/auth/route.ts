import { roleForKey } from "@/lib/auth";
import { json } from "@/lib/http";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const role = roleForKey(typeof body?.key === "string" ? body.key : "");
  if (!role) return json({ error: "Cheie incorectă." }, 401);
  return json({ role });
}
