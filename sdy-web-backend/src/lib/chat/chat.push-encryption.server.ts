/** RFC 8291 / RFC 8188 single-record aes128gcm, server-only WebCrypto. */
export interface SupportPushPayload {
  publicKey: string;
  authSecret: string;
  data: Uint8Array;
}

function decodeKey(value: string, length: number): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid push key");
  const bytes = Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
  if (bytes.length !== length) throw new Error("Invalid push key");
  return bytes;
}

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

async function hkdf(
  ikm: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bits: number,
) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bits),
  );
}

export async function encryptSupportPush(
  payload: SupportPushPayload,
): Promise<Uint8Array<ArrayBuffer>> {
  // 4096-byte service limit includes the 86-byte header, delimiter and GCM tag.
  if (payload.data.length > 3993) throw new Error("Push payload too large");
  const receiver = decodeKey(payload.publicKey, 65);
  if (receiver[0] !== 4) throw new Error("Invalid push key");
  const auth = decodeKey(payload.authSecret, 16);
  const publicKey = await crypto.subtle.importKey(
    "raw",
    receiver,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sender = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", sender.publicKey));
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: publicKey }, sender.privateKey, 256),
  );
  const encode = (value: string) => new TextEncoder().encode(value);
  const ikm = await hkdf(
    shared,
    auth,
    join(encode("WebPush: info\0"), receiver, senderPublic),
    256,
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(ikm, salt, encode("Content-Encoding: nonce\0"), 96);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      key,
      join(payload.data, new Uint8Array([2])),
    ),
  );
  const header = new Uint8Array(21);
  header.set(salt);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = senderPublic.length;
  return join(header, senderPublic, encrypted);
}
