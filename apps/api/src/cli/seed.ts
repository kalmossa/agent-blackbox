import 'reflect-metadata';
import { hashToken } from '../auth/auth.service.js';
import { loadConfig } from '../config.js';
import { PrismaService } from '../prisma.service.js';

const prisma = new PrismaService(loadConfig());
const { BLACKBOX_API_KEY } = process.env;
if (!BLACKBOX_API_KEY) throw new Error('Clé manquante dans .env : lance npm run setup');

const tenantId = 'local';
await prisma.$transaction([
  prisma.tenant.upsert({ where: { id: tenantId }, update: {}, create: { id: tenantId, name: 'Poste local' } }),
  prisma.apiKey.deleteMany({ where: { tenantId, access: 'SENSOR' } }),
  prisma.apiKey.create({ data: { hash: hashToken(BLACKBOX_API_KEY), tenantId } }),
]);
await prisma.$disconnect();
console.log('Tenant « local » prêt.');
