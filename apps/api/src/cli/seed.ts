import 'reflect-metadata';
import { hashToken } from '../auth/auth.service.js';
import { loadConfig } from '../config.js';
import { PrismaService } from '../prisma.service.js';

const prisma = new PrismaService(loadConfig());
const { BLACKBOX_API_KEY, BLACKBOX_RUNNER_KEY } = process.env;
if (!BLACKBOX_API_KEY) throw new Error('Clé manquante dans .env : lance npm run setup');

const tenantId = 'local';
await prisma.$transaction([
  prisma.tenant.upsert({ where: { id: tenantId }, update: {}, create: { id: tenantId, name: 'Poste local' } }),
  prisma.apiKey.deleteMany({ where: { tenantId, access: { in: ['SENSOR', 'RUNNER'] } } }),
  prisma.apiKey.create({ data: { hash: hashToken(BLACKBOX_API_KEY), tenantId } }),
  // Facultative : sans elle, la boîte noire enregistre mais ne confie rien.
  ...(BLACKBOX_RUNNER_KEY
    ? [prisma.apiKey.create({ data: { hash: hashToken(BLACKBOX_RUNNER_KEY), tenantId, name: 'exécuteur', access: 'RUNNER' } })]
    : []),
]);
await prisma.$disconnect();
console.log('Tenant « local » prêt.');
