// Vrai Kafka, vrai PostgreSQL. Tenants et topic uniques à chaque lancement.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import confluent from '@confluentinc/kafka-javascript';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { hashApiKey } from '../../src/auth/api-key.guard.js';
import { CONFIG, type Config, loadConfig } from '../../src/config.js';
import { Journal } from '../../src/journal/journal.js';
import { PrismaService } from '../../src/prisma.service.js';
import { Projector } from '../../src/projection/projector.js';
import { rebuildProjection } from '../../src/projection/rebuild.js';

const run = randomUUID();
const tenants = [`test-a-${run}`, `test-b-${run}`] as const;
let app: NestExpressApplication;
let prisma: PrismaService;
let url: string;

const call = (path: string, tenant: string, init: RequestInit = {}) =>
  fetch(url + path, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-api-key': `key-${tenant}` },
  });

const makeEvent = (sessionId: string, over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  sessionId,
  agent: 'test',
  type: 'tool_request',
  tool: 'Bash',
  occurredAt: new Date().toISOString(),
  payload: {},
  ...over,
});

const post = (event: object, tenant: string = tenants[0]) =>
  call('/v1/events', tenant, { method: 'POST', body: JSON.stringify(event) });

const read = async (sessionId: string, tenant: string = tenants[0]) => {
  const res = await call(`/v1/sessions/${sessionId}/events`, tenant);
  return res.ok ? ((await res.json()) as { id: string; type: string; payload: unknown }[]) : [];
};

const waitFor = (sessionId: string, count: number) =>
  expect.poll(async () => (await read(sessionId)).length, { timeout: 20_000 }).toBe(count);

beforeAll(async () => {
  process.env.KAFKA_TOPIC = `test.${run}`;
  process.env.KAFKA_GROUP = `test-${run}`;
  // Base séparée : la reconstruction efface tout, jamais sur la base de travail.
  const { DATABASE_URL } = loadConfig();
  if (!new URL(DATABASE_URL).pathname.endsWith('_test')) {
    throw new Error('Refusé : DATABASE_URL doit viser une base *_test.');
  }
  app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error'] });
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  prisma = app.get(PrismaService);
  // Restes d'un lancement précédent, dont le topic Kafka n'existe plus.
  await prisma.$transaction([
    prisma.event.deleteMany(),
    prisma.session.deleteMany(),
    prisma.tenant.deleteMany(),
  ]);
  await prisma.tenant.createMany({
    data: tenants.map((id) => ({ id, name: id, apiKeyHash: hashApiKey(`key-${id}`) })),
  });
}, 60_000);

afterAll(async () => {
  if (!app) return;
  const config = app.get<Config>(CONFIG);
  await app.close();
  const admin = new confluent.KafkaJS.Kafka({ kafkaJS: { brokers: config.KAFKA_BROKERS } }).admin();
  await admin.connect();
  await admin.deleteTopics({ topics: [config.KAFKA_TOPIC, `${config.KAFKA_TOPIC}.dlq`] });
  await admin.disconnect();
}, 60_000);

it('refuse une clé inconnue et un événement invalide', async () => {
  expect((await post(makeEvent('x'), 'inconnu')).status).toBe(401);
  expect((await post({ ...makeEvent('x'), type: 'n-importe-quoi' })).status).toBe(400);
});

it('garde l’ordre d’une session', async () => {
  const session = randomUUID();
  const sent = [];
  for (let i = 0; i < 20; i++) {
    const event = makeEvent(session, { payload: { i } });
    sent.push(event.id);
    expect((await post(event)).status).toBe(202);
  }
  await waitFor(session, 20);
  expect((await read(session)).map((e) => e.id)).toEqual(sent);
});

it('n’enregistre qu’une fois un événement envoyé deux fois', async () => {
  const session = randomUUID();
  const event = makeEvent(session);
  await post(event);
  await post(event);
  await post(makeEvent(session, { type: 'session_end' }));
  await waitFor(session, 2);
  const list = (await (await call('/v1/sessions', tenants[0])).json()) as { id: string; status: string }[];
  expect(list.find((s) => s.id === session)?.status).toBe('ENDED');
});

it('isole les tenants', async () => {
  const session = randomUUID();
  await post(makeEvent(session));
  await waitFor(session, 1);
  expect((await call(`/v1/sessions/${session}/events`, tenants[1])).status).toBe(404);
  expect(await (await call('/v1/sessions', tenants[1])).json()).toEqual([]);
});

it('n’écrit jamais un secret reconnu', async () => {
  const session = randomUUID();
  await post(makeEvent(session, { payload: { command: 'export DB_PASSWORD=hunter2' } }));
  await waitFor(session, 1);
  expect((await read(session))[0]?.payload).toEqual({ command: 'export DB_PASSWORD=[MASQUÉ]' });
});

it('met de côté un message illisible sans bloquer la suite, puis reconstruit tout', async () => {
  const config = app.get<Config>(CONFIG);
  const producer = new confluent.KafkaJS.Kafka({ kafkaJS: { brokers: config.KAFKA_BROKERS } }).producer();
  await producer.connect();
  await producer.send({
    topic: config.KAFKA_TOPIC,
    messages: [0, 1, 2].map((partition) => ({ partition, value: 'pas du json' })),
  });
  await producer.disconnect();

  const session = randomUUID();
  await post(makeEvent(session));
  await waitFor(session, 1);

  const snapshot = () =>
    Promise.all([
      prisma.event.findMany({ orderBy: [{ tenantId: 'asc' }, { id: 'asc' }] }),
      prisma.session.findMany({ orderBy: [{ tenantId: 'asc' }, { id: 'asc' }] }),
    ]);
  const journal = app.get(Journal);
  const deadLetters = async () =>
    (await journal.endOffsets(journal.deadLetterTopic)).reduce((n, b) => n + b.high - b.low, 0n);

  const before = await snapshot();
  await rebuildProjection(prisma, journal, new Projector(prisma));
  expect(await snapshot()).toEqual(before);
  expect(await deadLetters()).toBe(3n);
  expect(before[0].length).toBeGreaterThan(20);
}, 60_000);
