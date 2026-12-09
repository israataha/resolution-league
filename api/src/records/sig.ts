/**
 * The small part of @atproto/space the credential chain needs, on Web Crypto only:
 * a P-256 did:key for the credential to be bound to, and the RFC 9421 signature
 * that goes with every request made with a credential (same bytes as
 * `createSpaceSigHeaders` in @atproto/space).
 */

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58btc(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i]!;
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j]! << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  return '1'.repeat(zeros) + digits.reverse().map((d) => B58[d]).join('');
}

export function base64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** did:key for a raw uncompressed P-256 public key (65 bytes, 0x04 || x || y). */
export function p256DidKey(rawPublicKey: Uint8Array): string {
  if (rawPublicKey.length !== 65 || rawPublicKey[0] !== 4) throw new Error('expected an uncompressed P-256 public key');
  const compressed = new Uint8Array(33);
  compressed[0] = rawPublicKey[64]! & 1 ? 3 : 2;
  compressed.set(rawPublicKey.subarray(1, 33), 1);
  // multicodec p256-pub (0x1200) as a varint, then the key
  const prefixed = new Uint8Array([0x80, 0x24, ...compressed]);
  return 'did:key:z' + base58btc(prefixed);
}

/** A key a space credential is bound to. The private half never leaves Web Crypto. */
export interface CredentialKey {
  /** P-256 did:key, sent as `credentialKey`. */
  did: string;
  /** ECDSA P-256 / SHA-256, 64-byte r||s. */
  sign(data: Uint8Array): Promise<Uint8Array>;
}

export async function generateCredentialKey(): Promise<CredentialKey> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
  return {
    did: p256DidKey(raw),
    async sign(data) {
      return new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, data as BufferSource));
    },
  };
}

const COMPONENTS = '("authorization" "atproto-space-audience")';
const PARAMS = `${COMPONENTS};tag="atproto-space-credential"`;

/** The RFC 9421 signature base for a credential use. Exported so tests can check it byte for byte. */
export function signatureBase(authorization: string, audience: string): string {
  return [`"authorization": ${authorization.trim()}`, `"atproto-space-audience": ${audience.trim()}`, `"@signature-params": ${PARAMS}`].join('\n');
}

/** Headers for a request made with a space credential, presented to `audience` (the repo owner, or the authority for host methods). */
export async function createSpaceSigHeaders(opts: { authorization: string; audience: string; key: CredentialKey }): Promise<Record<string, string>> {
  const sig = await opts.key.sign(new TextEncoder().encode(signatureBase(opts.authorization, opts.audience)));
  return {
    authorization: opts.authorization,
    'atproto-space-audience': opts.audience,
    'signature-input': `sig=${PARAMS}`,
    signature: `sig=:${base64(sig)}:`,
  };
}
