import { webcrypto } from "node:crypto";

export function serverSecret(name: string): string {
  const global = globalThis as unknown as Record<string, unknown>;
  const bindings = global["__env__"] as Record<string, unknown> | undefined;
  const value =
    (typeof process !== "undefined" ? process.env[name] : undefined) ??
    bindings?.[name] ??
    global[name];
  if (typeof value !== "string" || !value) throw new Error("Custom bot secret unavailable");
  return value;
}
const subtle = webcrypto.subtle;
async function encryptionKey() {
  const bytes = Buffer.from(serverSecret("XXXIBGDRGN_KEY_ENCRYPTION_SECRET"), "base64");
  if (bytes.length !== 32) throw new Error("Invalid encryption secret");
  return subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const aad = new TextEncoder().encode("xxxibgdrgn:api-key:v1");
export async function encryptApiKey(key: string): Promise<string> {
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    await encryptionKey(),
    new TextEncoder().encode(key),
  );
  return `v1.${Buffer.from(iv).toString("base64")}.${Buffer.from(ciphertext).toString("base64")}`;
}
export async function decryptApiKey(value: string): Promise<string> {
  const [version, iv, ciphertext, extra] = value.split(".");
  if (version !== "v1" || !iv || !ciphertext || extra) throw new Error("Invalid encrypted key");
  const plaintext = await subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(iv, "base64"), additionalData: aad },
    await encryptionKey(),
    Buffer.from(ciphertext, "base64"),
  );
  return new TextDecoder().decode(plaintext);
}
export async function signClanTicket(playerId: string, nonce: string, clanId: string) {
  const now = Date.now();
  const payload = JSON.stringify({
    version: 2,
    kid: "xxxibgdrgn-v2",
    aud: "xxxibgdrgn",
    clanId,
    playerId,
    nonce,
    issuedAt: now,
    expiresAt: now + 24 * 3600000,
  });
  const pem = serverSecret("XXXIBGDRGN_SIGNING_PRIVATE_KEY").replace(/\\n/g, "\n");
  const bytes = Buffer.from(pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, ""), "base64");
  const key = await subtle.importKey(
    "pkcs8",
    bytes,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(payload),
  );
  return { payload, signature: Buffer.from(signature).toString("base64") };
}
