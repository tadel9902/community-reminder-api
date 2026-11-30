import { z } from "zod";

const ticketSchema = z.object({
  p: z.string().uuid(),
  v: z.string().regex(/^[a-f0-9]{64}$/),
  d: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  e: z.number().int(),
});
export const visitDay = (now = Date.now()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

async function key() {
  const globals = globalThis as unknown as Record<string, unknown>;
  const env = globals["__env__"] as Record<string, unknown> | undefined;
  const secret =
    (typeof process !== "undefined" ? process.env["SUPABASE_SERVICE_ROLE_KEY"] : undefined) ??
    globals["SUPABASE_SERVICE_ROLE_KEY"] ??
    env?.["SUPABASE_SERVICE_ROLE_KEY"];
  if (typeof secret !== "string" || !secret) throw new Error("Visit service unavailable");
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
export async function visitHash(value: string) {
  const bytes = await crypto.subtle.sign(
    "HMAC",
    await key(),
    new TextEncoder().encode(`profile-visits:${value}`),
  );
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function signVisit(playerId: string, identity: string, now = Date.now()) {
  const d = visitDay(now);
  const payload = { p: playerId, v: await visitHash(`${d}:${identity}`), d, e: now + 10 * 60_000 };
  const body = btoa(JSON.stringify(payload))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const bytes = await crypto.subtle.sign(
    "HMAC",
    await key(),
    new TextEncoder().encode(`ticket:${body}`),
  );
  return `${body}.${Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
export async function verifyVisit(ticket: string, now = Date.now()) {
  const [body, signature, extra] = ticket.split(".");
  if (!body || extra || !signature || !/^[a-f0-9]{64}$/.test(signature))
    throw new Error("Invalid visit");
  const bytes = Uint8Array.from(signature.match(/../g)!, (h) => parseInt(h, 16));
  const valid = await crypto.subtle.verify(
    "HMAC",
    await key(),
    bytes,
    new TextEncoder().encode(`ticket:${body}`),
  );
  if (!valid) throw new Error("Invalid visit");
  const data = ticketSchema.parse(JSON.parse(atob(body.replaceAll("-", "+").replaceAll("_", "/"))));
  if (data.e <= now || data.e > now + 10 * 60_000 || data.d !== visitDay(now))
    throw new Error("Expired visit");
  return data;
}
