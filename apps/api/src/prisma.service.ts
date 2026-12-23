import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { CONFIG, type Config } from './config.js';
import { PrismaClient } from './generated/prisma/client.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor(@Inject(CONFIG) config: Pick<Config, 'DATABASE_URL'>) {
    super({ adapter: new PrismaPg({ connectionString: config.DATABASE_URL }) });
  }

  // Après onModuleDestroy : le consommateur Kafka doit finir ses écritures avant.
  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
