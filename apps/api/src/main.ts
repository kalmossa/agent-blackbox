import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { CONFIG, type Config } from './config.js';
import { configureHttp } from './http.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  bodyParser: false,
  // En production, une ligne JSON par message : les outils de suivi la lisent sans la deviner.
  logger: new ConsoleLogger({ json: process.env.LOG_JSON === 'true' }),
});
app.enableShutdownHooks();
const config = app.get<Config>(CONFIG);
configureHttp(app, config);
await app.listen(config.API_PORT, config.API_HOST);
