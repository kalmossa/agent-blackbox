import tracer from 'dd-trace';

/** Début de chaque question restée sans réponse. */
const waiting = new Set<{ since: number }>();

/** Âge, en secondes, de la plus vieille question sans réponse. 0 si personne n'attend. */
export const oldestWait = (now = Date.now()) =>
  Math.round(Math.max(0, ...[...waiting].map(({ since }) => now - since)) / 1000);

// Pendant l'attente, pas seulement après : sinon aucune alerte ne pourrait prévenir à temps.
setInterval(() => tracer.dogstatsd.gauge('blackbox.approval.oldest_wait_s', oldestWait()), 5_000).unref();

/**
 * Chiffres propres au métier, envoyés à l'agent Datadog. Sans Datadog, ces appels ne font rien.
 * Jamais de commande, de nom ni de chemin en étiquette : Datadog est un service extérieur.
 */
export const metrics = {
  events: (count: number) => tracer.dogstatsd.increment('blackbox.events', count),
  decision: (decision: string) => tracer.dogstatsd.increment('blackbox.decisions', 1, { decision }),
  /** Temps pendant lequel un agent a attendu une personne. */
  approvalWait: async <T>(answer: () => Promise<T>): Promise<T> => {
    const question = { since: Date.now() };
    waiting.add(question);
    try {
      return await answer();
    } finally {
      waiting.delete(question);
      tracer.dogstatsd.distribution('blackbox.approval.wait_ms', Date.now() - question.since);
    }
  },
  finding: (detector: string) => tracer.dogstatsd.increment('blackbox.findings', 1, { detector }),
  mcp: (tool: string) => tracer.dogstatsd.increment('blackbox.mcp.calls', 1, { tool }),
  mission: (status: string) => tracer.dogstatsd.increment('blackbox.missions', 1, { status }),
  investigation: (status: string) => tracer.dogstatsd.increment('blackbox.investigations', 1, { status }),
};
