import 'reflect-metadata';
import { loadConfig } from '../config.js';
import { Journal } from '../journal/journal.js';
import { PrismaService } from '../prisma.service.js';
import { Projector } from '../projection/projector.js';
import { rebuildProjection } from '../projection/rebuild.js';

const config = loadConfig();
const prisma = new PrismaService(config);
const journal = new Journal(config);
await journal.onModuleInit();
try {
  const count = await rebuildProjection(prisma, journal, new Projector(prisma));
  console.log(`Projection reconstruite : ${count} événements.`);
} finally {
  await journal.onModuleDestroy();
  await prisma.$disconnect();
}
