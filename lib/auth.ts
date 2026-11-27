import { createHash, timingSafeEqual } from "node:crypto";
import type { Role } from "./debate";

// Cheile trăiesc DOAR pe server (variabile de mediu), nu mai sunt în codul trimis elevilor.
// În dezvoltare locală există valorile vechi ca rezervă; în producție, fără variabile cheile sunt dezactivate.
const isDev = process.env.NODE_ENV !== "production";
const ADMIN_KEY = process.env.ADMIN_KEY ?? (isDev ? "C2a1b3" : "");
const SCORE_KEY = process.env.SCORE_KEY ?? (isDev ? "scor" : "");

function same(a: string, b: string): boolean {
  if (!a || !b) return false;
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function roleForKey(key: string | null | undefined): Role | null {
  const k = (key ?? "").trim();
  if (same(k, ADMIN_KEY)) return "admin";
  if (same(k, SCORE_KEY)) return "score";
  return null;
}
