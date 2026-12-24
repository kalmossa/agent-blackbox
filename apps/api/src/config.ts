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
  /** Pour une mission, personne n'est devant un terminal : on laisse plus de temps. Doit rester sous le délai de l'exécuteur. */
  MISSION_APPROVAL_TIMEOUT_MS: z.coerce.number().default(270_000),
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
  /** Modèle de l'agent enquêteur. Vide : l'enquête est désactivée, rien n'est jamais envoyé. */
  INVESTIGATOR_MODEL: z.string().default(''),
  /** Vide : l'API de Claude, payante. Sinon un serveur compatible, comme Ollama (http://127.0.0.1:11434). */
  INVESTIGATOR_URL: z.union([z.literal(''), z.url()]).default(''),
  /** Taille de lecture, en jetons, à partir de laquelle l'enquêteur doit conclure. */
  INVESTIGATOR_CONTEXT: z.coerce.number().int().positive().default(100_000),
  ANTHROPIC_API_KEY: z.string().default(''),
}).refine((c) => !c.INVESTIGATOR_MODEL || c.INVESTIGATOR_URL || c.ANTHROPIC_API_KEY, {
  message: 'L’enquêteur demande ANTHROPIC_API_KEY (Claude) ou INVESTIGATOR_URL (modèle local).',
});

export type Config = z.infer<typeof schema>;

export function loadConfig(): Config {
  // Fonctionne depuis src/ comme depuis dist/. Les variables déjà définies gagnent.
  const envFile = new URL('../../../.env', import.meta.url);
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return schema.parse(process.env);
}
