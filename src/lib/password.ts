import crypto from 'crypto';
import { promisify } from 'util';

// Password hashing for app users and back-office admins.
// Format: salted scrypt, "saltHex:hashHex" (16-byte salt, 64-byte hash).

const scrypt = promisify(crypto.scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

const HASHED = /^[0-9a-f]{32}:[0-9a-f]{128}$/;

export function isHashed(stored: string | null | undefined): boolean {
  return !!stored && HASHED.test(stored);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

async function verifyHash(password: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  // Compare digests so unequal lengths don't short-circuit.
  const ah = crypto.createHash('sha256').update(a).digest();
  const bh = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ah, bh) && a.length === b.length;
}

/**
 * Check a password against what's stored. Accounts created before hashing still
 * hold plaintext: those still verify, and `needsRehash` tells the caller to
 * replace the stored value with a hash now that the password is known.
 */
export async function checkPassword(
  password: string,
  stored: string | null | undefined,
): Promise<{ ok: boolean; needsRehash: boolean }> {
  if (!password || !stored) return { ok: false, needsRehash: false };
  if (isHashed(stored)) return { ok: await verifyHash(password, stored), needsRehash: false };
  const ok = timingSafeEqualStr(password, stored);
  return { ok, needsRehash: ok };
}
