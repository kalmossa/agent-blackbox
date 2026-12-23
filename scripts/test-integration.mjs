// Crée la base de test si besoin, applique les migrations, lance les tests d'intégration.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
const url = new URL(process.env.DATABASE_URL);
if (!url.pathname.endsWith('_test')) url.pathname += '_test';
const env = { ...process.env, DATABASE_URL: url.href };
// `migrate deploy` crée la base si elle n'existe pas.
execSync('npm run db:migrate -w api', { stdio: 'inherit', env });
execSync('npm run test:integration -w api', { stdio: 'inherit', env });
