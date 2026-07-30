/**
 * crypto.js — Browser-side Ed25519 key generation.
 * Uses the Web Crypto API (supported in modern Chrome/Firefox/Safari).
 */

/**
 * Generate an Ed25519 key pair and return hex strings.
 * @returns {Promise<{public_key: string, private_key: string}>}
 */
export async function generateKeypairHex() {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify']
  );

  const publicRaw = await crypto.subtle.exportKey('raw', keyPair.publicKey);
  const privateRaw = await crypto.subtle.exportKey('raw', keyPair.privateKey);

  const toHex = (buf) =>
    Array.from(new Uint8Array(buf))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');

  return {
    public_key: toHex(publicRaw),
    private_key: toHex(privateRaw),
  };
}

/**
 * Validate a hex key string.
 */
export function isValidKey(hex) {
  return typeof hex === 'string' && hex.length === 64 && /^[0-9a-fA-F]+$/.test(hex);
}
