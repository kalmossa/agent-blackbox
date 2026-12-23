import 'reflect-metadata';
import { hashApiKey } from '../auth/api-key.guard.js';
import { loadConfig } from '../config.js';
import { PrismaService } from '../prisma.service.js';

const prisma = new PrismaService(loadConfig());
const { BLACKBOX_API_KEY, BLACKBOX_OPERATOR_KEY } = process.env;
if (!BLACKBOX_API_KEY || !BLACKBOX_OPERATOR_KEY) {
  throw new Error('Clés manquantes dans .env : lance npm run setup');
}

const tenantId = 'local';
await prisma.$transaction([
  prisma.tenant.upsert({ where: { id: tenantId }, update: {}, create: { id: tenantId, name: 'Poste local' } }),
  prisma.apiKey.deleteMany({ where: { tenantId } }),
  prisma.apiKey.createMany({
    data: [
      { hash: hashApiKey(BLACKBOX_API_KEY), role: 'SENSOR', tenantId },
      { hash: hashApiKey(BLACKBOX_OPERATOR_KEY), role: 'OPERATOR', tenantId },
    ],
  }),
]);
await prisma.$disconnect();
console.log('Tenant « local » prêt.');
