import type { Finding, Investigation, MissionCheck } from './api';

const OUTPUT = 1_200;

type Problems = { check?: MissionCheck | null; findings?: Finding[]; investigation?: Investigation | undefined };

/** Écrit la consigne de correction à partir de ce que les contrôles ont trouvé. La personne la relit avant de l'envoyer. */
export function correction({ check, findings = [], investigation }: Problems): string {
  const parts: string[] = [];
  if (check && !check.ok && !check.failedBefore) parts.push(`« ${check.command} » échoue :\n${check.output.slice(-OUTPUT)}`);
  const wrong = investigation?.report?.statements.filter((s) => s.relation === 'contradicts') ?? [];
  if (wrong.length) parts.push(`Ce que tu as annoncé est contredit par ce que tu as fait :\n${wrong.map((s) => `- ${s.text}`).join('\n')}`);
  if (findings.length) parts.push(`À revoir :\n${findings.map((f) => `- ${f.title}. ${f.detail}`).join('\n')}`);
  return parts.length ? `${parts.join('\n\n')}\n\nCorrige, puis vérifie ton travail.` : '';
}
