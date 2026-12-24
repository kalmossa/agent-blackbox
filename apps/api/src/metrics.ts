import tracer from 'dd-trace';

/**
 * Chiffres propres au métier, envoyés à l'agent Datadog. Sans Datadog, ces appels ne font rien.
 * Jamais de commande, de nom ni de chemin en étiquette : Datadog est un service extérieur.
 */
export const metrics = {
  events: (count: number) => tracer.dogstatsd.increment('blackbox.events', count),
  decision: (decision: string) => tracer.dogstatsd.increment('blackbox.decisions', 1, { decision }),
  /** Temps pendant lequel un agent a attendu une personne. */
  approvalWait: (ms: number) => tracer.dogstatsd.distribution('blackbox.approval.wait_ms', ms),
  finding: (detector: string) => tracer.dogstatsd.increment('blackbox.findings', 1, { detector }),
  mcp: (tool: string) => tracer.dogstatsd.increment('blackbox.mcp.calls', 1, { tool }),
  mission: (status: string) => tracer.dogstatsd.increment('blackbox.missions', 1, { status }),
  investigation: (status: string) => tracer.dogstatsd.increment('blackbox.investigations', 1, { status }),
};
