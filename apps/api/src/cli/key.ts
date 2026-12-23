import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { AuditService } from '../audit/audit.service.js';
import { hashToken } from '../auth/auth.service.js';
import { loadConfig } from '../config.js';
import { PrismaService } from '../prisma.service.js';

const USAGE = `Usage : npm run key -- add <nom>      crée une clé de lecture pour un agent (MCP)
        npm run key -- remove <nom>   la supprime, effet immédiat
        npm run key -- list`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { tenant: { type: 'string', default: 'local' } },
});
const [command, name] = positionals;
const { tenant: tenantId } = values;
const config = loadConfig();
const prisma = new PrismaService(config);
const audit = new AuditService(prisma);
try {
  if (command === 'add' && name) {
    const key = `bbr_${randomBytes(24).toString('hex')}`;
    await prisma.apiKey.create({ data: { hash: hashToken(key), tenantId, name, access: 'MCP' } });
    await audit.write(tenantId, 'ligne de commande', 'account', `clé de lecture créée : ${name}`);
    console.log(`Clé de lecture « ${name} », affichée une seule fois :\n\n${key}\n`);
  } else if (command === 'remove' && name) {
    const { count } = await prisma.apiKey.deleteMany({ where: { tenantId, name, access: 'MCP' } });
    if (!count) throw new Error('Cette clé n’existe pas.');
    await audit.write(tenantId, 'ligne de commande', 'account', `clé de lecture supprimée : ${name}`);
    console.log(`Clé « ${name} » supprimée.`);
  } else if (command === 'list') {
    const keys = await prisma.apiKey.findMany({ where: { tenantId, access: 'MCP' }, orderBy: { name: 'asc' } });
    const used = (at: Date | null) => (at ? `utilisée le ${at.toLocaleString('fr-FR')}` : 'jamais utilisée');
    console.log(keys.map((k) => `${k.name}, ${used(k.lastUsedAt)}`).join('\n') || 'Aucune clé de lecture.');
  } else {
    throw new Error(USAGE);
  }
} catch (error) {
  const known: Record<string, string> = {
    P2002: 'Ce nom est déjà pris.',
    P2003: 'Base pas encore préparée : lance npm run db:seed.',
  };
  const { code } = error as { code?: string };
  console.error((code && known[code]) ?? (error instanceof Error ? error.message : error));
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
