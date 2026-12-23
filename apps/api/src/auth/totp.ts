import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

const PERIOD_S = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const newSecret = () => randomBytes(20);
export const stepAt = (now = Date.now()) => Math.floor(now / 1000 / PERIOD_S);

/** RFC 4648, le format attendu par les applications d'authentification. */
export function base32(bytes: Buffer): string {
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) ?? []).map((five) => ALPHABET[parseInt(five.padEnd(5, '0'), 2)]).join('');
}

/** RFC 6238 : HMAC-SHA1 du numéro de la période de 30 s, réduit à 6 chiffres. */
export function codeFor(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const number = mac.readUInt32BE(mac.at(-1)! & 0xf) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
}

/** Période du code, ou rien s'il est faux. Une période de décalage est tolérée : les horloges diffèrent. */
export function matchingStep(secret: Buffer, code: string, now = Date.now()): number | undefined {
  const current = stepAt(now);
  return [current, current - 1, current + 1].find((step) => codeFor(secret, step) === code);
}

export const totpUri = (secret: Buffer, name: string) => {
  const issuer = encodeURIComponent('Boîte noire');
  return `otpauth://totp/${issuer}:${encodeURIComponent(name)}?secret=${base32(secret)}&issuer=${issuer}`;
};

/** Le serveur doit pouvoir relire ce secret : on le chiffre, avec une clé qui n'est pas dans la base. */
const keyOf = (passphrase: string) => createHash('sha256').update(passphrase).digest();

export function seal(secret: Buffer, passphrase: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyOf(passphrase), iv);
  const data = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function open(sealed: string, passphrase: string): Buffer {
  const raw = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', keyOf(passphrase), raw.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
}
