// Complète le .env local avec des secrets aléatoires. Ne remplace jamais une valeur existante.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const target = new URL('../.env', import.meta.url);
const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
const known = parseEnv(current);
const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
const password = known.POSTGRES_PASSWORD ?? randomBytes(18).toString('hex');

const missing = Object.entries(parseEnv(example))
  .filter(([key]) => !(key in known))
  .map(([key, value]) => {
    const secret = key.endsWith('_KEY') ? `bb_${randomBytes(24).toString('hex')}` : password;
    return `${key}=${value.replace('change-me', secret)}`;
  });

if (missing.length === 0) {
  console.log('.env déjà complet.');
} else {
  const separator = current && !current.endsWith('\n') ? '\n' : '';
  writeFileSync(target, `${current}${separator}${missing.join('\n')}\n`, { mode: 0o600 });
  console.log(`.env : ${missing.length} valeurs ajoutées.`);
}
