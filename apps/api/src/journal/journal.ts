import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import confluent from '@confluentinc/kafka-javascript';
import type { z } from 'zod';
import { CONFIG, type Config } from '../config.js';
import { type JournalEvent, journalEventSchema } from '../events/event.schema.js';

const { Kafka, logLevel } = confluent.KafkaJS;

export type Position = { partition: number; offset: bigint };
type Handler<T> = (value: T, position: Position) => Promise<void>;
type ConsumeOptions = {
  groupId: string;
  /** Appelé après chaque message, y compris les illisibles. */
  onPosition?: (position: Position) => void;
  /** Faux pendant une relecture : les messages illisibles ont déjà été mis de côté. */
  deadLetter?: boolean;
};
type JournalConfig = Pick<Config, 'KAFKA_BROKERS' | 'KAFKA_TOPIC' | 'KAFKA_FINDINGS_TOPIC'>;

const PARTITIONS = 3;

/** Le journal Kafka : source de vérité, en ajout seul. */
@Injectable()
export class Journal implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(Journal.name);
  private readonly kafka;
  private readonly producer;
  private readonly consumers: { disconnect(): Promise<void> }[] = [];
  readonly topic: string;
  readonly findingsTopic: string;
  readonly deadLetterTopic: string;

  constructor(@Inject(CONFIG) config: JournalConfig) {
    this.topic = config.KAFKA_TOPIC;
    this.findingsTopic = config.KAFKA_FINDINGS_TOPIC;
    this.deadLetterTopic = `${this.topic}.dlq`;
    this.kafka = new Kafka({
      kafkaJS: { clientId: 'blackbox', brokers: config.KAFKA_BROKERS, logLevel: logLevel.ERROR },
    });
    this.producer = this.kafka.producer({ kafkaJS: { idempotent: true, acks: -1 } });
  }

  async onModuleInit() {
    const admin = this.kafka.admin();
    await admin.connect();
    try {
      // retention -1 : on ne perd jamais l'historique, donc on peut tout rejouer.
      const configEntries = [{ name: 'retention.ms', value: '-1' }];
      const topic = (name: string, numPartitions: number) => ({
        topic: name,
        numPartitions,
        replicationFactor: 1,
        configEntries,
      });
      await admin.createTopics({
        topics: [
          topic(this.topic, PARTITIONS),
          topic(this.findingsTopic, PARTITIONS),
          topic(this.deadLetterTopic, 1),
        ],
      });
    } finally {
      await admin.disconnect();
    }
    await this.producer.connect();
  }

  async onModuleDestroy() {
    await Promise.allSettled(this.consumers.map((c) => c.disconnect()));
    await this.producer.disconnect();
  }

  /** Même session = même clé = même partition : l'ordre d'une session est garanti. */
  async append(events: JournalEvent[]) {
    await this.producer.send({
      topic: this.topic,
      messages: events.map((event) => ({
        key: `${event.tenantId}:${event.sessionId}`,
        value: JSON.stringify(event),
      })),
    });
  }

  consumeEvents(handler: Handler<JournalEvent>, options: ConsumeOptions) {
    return this.consume(this.topic, journalEventSchema, handler, options);
  }

  async consume<T extends z.ZodType>(
    topic: string,
    schema: T,
    handler: Handler<z.infer<T>>,
    { groupId, onPosition, deadLetter = true }: ConsumeOptions,
  ) {
    const consumer = this.kafka.consumer({ kafkaJS: { groupId, fromBeginning: true } });
    this.consumers.push(consumer);
    await consumer.connect();
    await consumer.subscribe({ topics: [topic] });
    await consumer.run({
      eachMessage: async ({ partition, message }) => {
        const position = { partition, offset: BigInt(message.offset) };
        const parsed = schema.safeParse(parseJson(message.value));
        if (parsed.success) {
          // Une erreur ici (base coupée) remonte : Kafka redonnera le même message.
          await handler(parsed.data, position);
        } else if (deadLetter) {
          // Message illisible : le réessayer bloquerait la partition, on le met de côté.
          await this.producer.send({
            topic: this.deadLetterTopic,
            messages: [{ key: message.key ?? null, value: message.value }],
          });
          this.log.warn(`Message mis de côté (${topic}, partition ${partition}, offset ${message.offset})`);
        }
        onPosition?.(position);
      },
    });
  }

  /** Bornes par partition, pour savoir quand une relecture est complète. */
  async endOffsets(topic = this.topic): Promise<{ partition: number; low: bigint; high: bigint }[]> {
    const admin = this.kafka.admin();
    await admin.connect();
    try {
      const offsets = await admin.fetchTopicOffsets(topic);
      return offsets.map((o) => ({ partition: o.partition, low: BigInt(o.low), high: BigInt(o.high) }));
    } finally {
      await admin.disconnect();
    }
  }

  /** Nombre de consommateurs actifs d'un groupe. */
  async activeMembers(groupId: string): Promise<number> {
    const admin = this.kafka.admin();
    await admin.connect();
    try {
      const { groups } = await admin.describeGroups([groupId]);
      return groups[0]?.members.length ?? 0;
    } finally {
      await admin.disconnect();
    }
  }
}

function parseJson(value: Buffer | null | undefined): unknown {
  try {
    return JSON.parse(String(value));
  } catch {
    return undefined;
  }
}
