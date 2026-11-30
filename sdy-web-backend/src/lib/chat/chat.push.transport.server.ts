// RFC 8292 authentication; legacy empty signals remain supported.
import { SupportPushError } from "./chat.push-errors.server.ts";
import { encryptSupportPush, type SupportPushPayload } from "./chat.push-encryption.server.ts";
export function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decode(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

export function validPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.hash &&
      (["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(
        url.hostname,
      ) ||
        url.hostname === "notify.windows.com" ||
        url.hostname.endsWith(".notify.windows.com"))
    );
  } catch {
    return false;
  }
}

function env(name: string): string | undefined {
  const globals = globalThis as unknown as Record<string, unknown>;
  const bindings = globals["__env__"] as Record<string, string> | undefined;
  const value =
    bindings?.[name] ||
    (typeof process !== "undefined" ? process.env[name] : undefined) ||
    globals[name];
  return typeof value === "string" ? value.trim() : undefined;
}

export function getSupportPushConfig() {
  const publicKey = env("SUPPORT_PUSH_PUBLIC_KEY");
  const privateKey = env("SUPPORT_PUSH_PRIVATE_KEY");
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: "https://wovbotz.com" };
}

export async function sendPushSignal(endpoint: string): Promise<number> {
  return (await sendPushRequest(endpoint)).status;
}

export async function sendPushRequest(
  endpoint: string,
  payload?: SupportPushPayload,
): Promise<{ status: number; retryAfterMs: number | null }> {
  if (!validPushEndpoint(endpoint)) throw new SupportPushError("ENDPOINT_INVALID");
  const config = getSupportPushConfig();
  if (!config) throw new SupportPushError("CONFIG_MISSING");
  if (!/^[A-Za-z0-9_-]{87}$/.test(config.publicKey))
    throw new SupportPushError("PUBLIC_KEY_FORMAT");
  if (!/^[A-Za-z0-9_-]{43}$/.test(config.privateKey))
    throw new SupportPushError("PRIVATE_KEY_FORMAT");
  const raw = decode(config.publicKey);
  if (raw.length !== 65 || raw[0] !== 4) throw new SupportPushError("PUBLIC_KEY_FORMAT");
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        x: base64url(raw.slice(1, 33)),
        y: base64url(raw.slice(33)),
        d: config.privateKey,
      },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
  } catch {
    throw new SupportPushError("SIGNING_FAILED");
  }
  const encode = (value: object) => base64url(new TextEncoder().encode(JSON.stringify(value)));
  const token = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 3600,
    sub: config.subject,
  })}`;
  let signature: ArrayBuffer;
  try {
    signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      new TextEncoder().encode(token),
    );
    const publicKey = await crypto.subtle.importKey(
      "raw",
      raw,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    if (
      !(await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        publicKey,
        signature,
        new TextEncoder().encode(token),
      ))
    ) {
      throw new SupportPushError("KEY_PAIR_MISMATCH");
    }
  } catch (error) {
    if (error instanceof SupportPushError) throw error;
    throw new SupportPushError("SIGNING_FAILED");
  }
  let body: Uint8Array<ArrayBuffer> | undefined;
  if (payload) {
    try {
      body = await encryptSupportPush(payload);
    } catch {
      throw new SupportPushError("REQUEST_FAILED");
    }
  }
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      ...(body ? { body } : {}),
      // Workers rejects redirect: "error". Manual returns 3xx without forwarding credentials.
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
      headers: {
        Authorization: `vapid t=${token}.${base64url(new Uint8Array(signature))}, k=${config.publicKey}`,
        TTL: "86400",
        Urgency: "high",
        ...(body
          ? { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream" }
          : {}),
      },
    });
  } catch (error) {
    const name = error && typeof error === "object" && "name" in error ? error.name : null;
    throw new SupportPushError(
      name === "TimeoutError" || name === "AbortError" ? "REQUEST_TIMEOUT" : "REQUEST_FAILED",
    );
  }
  // The provider status is authoritative even if draining its body fails.
  try {
    await response.body?.cancel();
  } catch {
    /* no payload needs reading */
  }
  const retryAfter = response.headers?.get("Retry-After");
  let retryAfterMs: number | null = null;
  if (retryAfter) {
    const value = /^\d+$/.test(retryAfter.trim())
      ? Number(retryAfter) * 1000
      : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(value)) retryAfterMs = Math.min(3600000, Math.max(0, value));
  }
  return { status: response.status, retryAfterMs };
}
