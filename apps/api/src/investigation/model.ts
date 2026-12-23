import Anthropic from '@anthropic-ai/sdk';
import type { Config } from '../config.js';
import type { CallModel } from './agent.js';

type ModelConfig = Pick<Config, 'INVESTIGATOR_MODEL' | 'INVESTIGATOR_URL' | 'ANTHROPIC_API_KEY'>;

const MAX_TOKENS = 16_000;
/** Un modèle local qui se perd dans ses pensées doit être coupé plus tôt. */
const LOCAL_MAX_TOKENS = 4_000;

/** Claude par défaut, ou tout serveur qui parle le même langage : Ollama, par exemple, gratuit et sans rien envoyer. */
export function createModel(config: ModelConfig, signal?: AbortSignal): CallModel {
  const { INVESTIGATOR_MODEL: model, INVESTIGATOR_URL: baseURL, ANTHROPIC_API_KEY: apiKey } = config;
  const client = new Anthropic(baseURL ? { baseURL, apiKey: 'local' } : { apiKey });
  return ({ system, tools, messages }) =>
    client.beta.messages.create(
      {
        model,
        system,
        tools,
        messages,
        max_tokens: baseURL ? LOCAL_MAX_TOKENS : MAX_TOKENS,
        thinking: { type: 'adaptive' },
        ...(!baseURL && {
          output_config: { effort: 'medium' as const },
          cache_control: { type: 'ephemeral' as const },
          // Une session peut parler de sécurité : si le modèle décline à tort, un autre prend le relais.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default' as const,
        }),
      },
      { signal },
    );
}
