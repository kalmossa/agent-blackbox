import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { CONFIG, type Config } from './config.js';
import { configureHttp } from './http.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
app.enableShutdownHooks();
const config = app.get<Config>(CONFIG);
configureHttp(app, config);
await app.listen(config.API_PORT, config.API_HOST);
