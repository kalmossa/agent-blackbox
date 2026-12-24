// Copie de vraies missions pour la démo en ligne : node scripts/demo-missions.mjs <nom>=<identifiant>…
// Les noms attendus sont dans demo-data.mjs. Rien de ce poste ne doit y rester : chemins, noms, comptes.
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { PrismaService } from '../apps/api/dist/prisma.service.js';
import { MISSIONS } from '../runner/config.mjs';

const TARGET = new URL('./demo-missions.json', import.meta.url);
process.loadEnvFile(new URL('../.env', import.meta.url));
const prisma = new PrismaService({ DATABASE_URL: process.env.DATABASE_URL });

const slashes = (path) => path.replaceAll('\\', '/');
/** Remplace le dossier de la copie, écrit avec l'un ou l'autre des séparateurs. */
function clean(value, id, project) {
  if (typeof value === 'string') {
    const root = `${slashes(MISSIONS)}/${id}/${project}`;
    return value.replaceAll(root.replaceAll('/', '\\'), '/projets/boutique').replaceAll(root, '/projets/boutique');
  }
  if (Array.isArray(value)) return value.map((v) => clean(v, id, project));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v, id, project)]));
  return value;
}

const missions = {};
for (const [key, id] of process.argv.slice(2).map((arg) => arg.split('='))) {
  const mission = await prisma.mission.findUniqueOrThrow({ where: { id } });
  const { tenantId, project } = mission;
  const [session, rows, inquiry] = await Promise.all([
    prisma.session.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id } } }),
    prisma.event.findMany({ where: { tenantId, sessionId: id }, orderBy: { offset: 'asc' } }),
    prisma.investigation.findFirst({ where: { tenantId, sessionId: id, status: 'DONE' }, orderBy: { createdAt: 'desc' } }),
  ]);
  const names = new Set([mission.requestedBy, mission.decidedBy, ...rows.map((r) => r.payload.decidedBy)]);
  const ids = new Map(rows.map((r, i) => [r.id, `mission-${key}-${i + 1}`]));
  const scrub = (value) => {
    let text = JSON.stringify(clean(JSON.parse(JSON.stringify(value)), id, project));
    for (const [from, to] of ids) text = text.replaceAll(from, to);
    for (const name of names) if (name && name !== 'policy' && name !== 'timeout') text = text.replaceAll(name, 'visiteur');
    return JSON.parse(text);
  };
  const { instruction, answer, diff, files, check, createdAt, startedAt, finishedAt } = mission;
  missions[key] = scrub({
    instruction, answer, diff, files, check, createdAt, startedAt, finishedAt,
    events: rows.map((r) => ({ agent: session.agent, cwd: session.cwd, type: r.type, tool: r.tool, toolUseId: r.toolUseId, occurredAt: r.occurredAt, payload: r.payload })),
    investigation: inquiry && { report: inquiry.report, trail: inquiry.trail, model: inquiry.model, inputTokens: inquiry.inputTokens, outputTokens: inquiry.outputTokens },
  });
}
await prisma.$disconnect();

const text = JSON.stringify(missions, null, 1);
for (const secret of [slashes(homedir()), homedir().replaceAll('\\', '\\\\'), userInfo().username, hostname()]) {
  if (text.toLowerCase().includes(secret.toLowerCase())) throw new Error('Une trace de ce poste reste dans les missions : rien n’est écrit.');
}
writeFileSync(TARGET, `${text}\n`);
console.log(Object.entries(missions).map(([key, m]) => `${key} : ${m.events.length} événements${m.investigation ? ', enquête' : ''}`).join('\n'));
