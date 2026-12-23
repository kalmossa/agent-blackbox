import 'reflect-metadata';
import { loadConfig } from '../config.js';
import { Journal } from '../journal/journal.js';
import { PrismaService } from '../prisma.service.js';
import { Projector } from '../projection/projector.js';
import { rebuildProjection } from '../projection/rebuild.js';
import { Live } from '../stream/live.js';

const config = loadConfig();
const prisma = new PrismaService(config);
const journal = new Journal(config);
await journal.onModuleInit();
try {
  // Deux écritures en parallèle mélangeraient l'ordre de la chaîne d'empreintes.
  if ((await journal.activeMembers(config.KAFKA_GROUP)) > 0) {
    throw new Error("Refusé : l'API tourne encore. Arrête-la avant de reconstruire.");
  }
  const count = await rebuildProjection(prisma, journal, new Projector(prisma, new Live()));
  console.log(`Projection reconstruite : ${count} événements.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await journal.onModuleDestroy();
  await prisma.$disconnect();
}
