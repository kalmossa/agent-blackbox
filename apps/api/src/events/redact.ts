const MASK = '[MASQUÉ]';
const MAX_STRING = 8_000;
const MAX_DEPTH = 12;

const SECRET_KEY = /^(.*[_-])?(password|passwd|secret|token|api[_-]?key|authorization|cookie|private[_-]?key)$/i;

const SECRET_VALUES: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASK],
  [/\b(sk|pk|rk|whsec|bb)[-_][A-Za-z0-9_-]{16,}/g, MASK],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/g, MASK],
  [/\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{30,}/g, MASK],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, MASK],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${MASK}`],
  [/([a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:)[^\s@/]+@/gi, `$1${MASK}@`],
  // Lignes de type .env : DB_PASSWORD=..., "api_key": "..."
  [
    /((?:[A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_KEY))["']?\s*[=:]\s*)("[^"\n]*"|'[^'\n]*'|[^\s"',;]+)/gi,
    `$1${MASK}`,
  ],
];

/** Pour un texte long qui doit rester entier, comme un diff. */
export function maskSecrets(value: string): string {
  // PostgreSQL refuse le caractère nul et les demi-paires Unicode dans un champ JSON.
  let out = value.replaceAll('\0', '').toWellFormed();
  for (const [pattern, replacement] of SECRET_VALUES) out = out.replace(pattern, replacement);
  return out;
}

function cleanString(value: string): string {
  const out = maskSecrets(value);
  return out.length > MAX_STRING
    ? `${out.slice(0, MAX_STRING).toWellFormed()}… [${out.length - MAX_STRING} caractères coupés]`
    : out;
}

/**
 * Appliqué AVANT l'écriture dans Kafka : le journal est immuable, un secret
 * qui y entre ne peut plus en sortir. Filet de sécurité, pas une garantie :
 * un secret sans forme reconnaissable passe.
 */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return cleanString(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[trop profond]';
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [
      key,
      SECRET_KEY.test(key) && v !== null && typeof v !== 'number' && typeof v !== 'boolean'
        ? MASK
        : redact(v, depth + 1),
    ]),
  );
}
