// Crée le .env local avec des secrets aléatoires. Ne touche jamais à un .env existant.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = new URL('../.env', import.meta.url);
if (existsSync(target)) {
  console.log('.env existe déjà, rien à faire.');
} else {
  const password = randomBytes(18).toString('hex');
  const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  const env = example
    .replace(/^#.*\n/, '')
    .replace('BLACKBOX_API_KEY=change-me', `BLACKBOX_API_KEY=bb_${randomBytes(24).toString('hex')}`)
    .replaceAll('change-me', password);
  writeFileSync(target, env, { mode: 0o600 });
  console.log('.env créé.');
}
