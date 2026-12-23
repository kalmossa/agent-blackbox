import { existsSync } from 'node:fs';
import { z } from 'zod';

export const CONFIG = Symbol('CONFIG');

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  KAFKA_BROKERS: z.string().min(1).transform((s) => s.split(',')),
  KAFKA_TOPIC: z.string().default('agent.events'),
  KAFKA_FINDINGS_TOPIC: z.string().default('agent.findings'),
  KAFKA_GROUP: z.string().default('projector'),
  /** Temps laissé à une personne pour valider. Doit rester sous le délai du capteur. */
  APPROVAL_TIMEOUT_MS: z.coerce.number().default(55_000),
  API_PORT: z.coerce.number().default(4100),
  API_HOST: z.string().default('127.0.0.1'),
  /** Chiffre les secrets de double authentification. La perdre oblige chacun à la réactiver. */
  TOTP_KEY: z.string().min(16, 'lance npm run setup'),
  /** Sans double authentification, un opérateur ne peut que lire. */
  REQUIRE_TOTP: z.stringbool().default(false),
  /** Nombre de proxys devant l'API : sans lui, toutes les requêtes semblent venir du proxy. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /** À activer derrière HTTPS : le cookie de connexion ne part alors jamais en clair. */
  COOKIE_SECURE: z.stringbool().default(false),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(): Config {
  // Fonctionne depuis src/ comme depuis dist/. Les variables déjà définies gagnent.
  const envFile = new URL('../../../.env', import.meta.url);
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return schema.parse(process.env);
}
