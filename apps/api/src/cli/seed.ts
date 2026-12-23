import 'reflect-metadata';
import { hashApiKey } from '../auth/api-key.guard.js';
import { loadConfig } from '../config.js';
import { PrismaService } from '../prisma.service.js';

const prisma = new PrismaService(loadConfig());
const key = process.env.BLACKBOX_API_KEY;
if (!key) throw new Error('BLACKBOX_API_KEY manquante : lance npm run setup');

const apiKeyHash = hashApiKey(key);
await prisma.tenant.upsert({
  where: { id: 'local' },
  update: { apiKeyHash },
  create: { id: 'local', name: 'Poste local', apiKeyHash },
});
await prisma.$disconnect();
console.log('Tenant « local » prêt.');
