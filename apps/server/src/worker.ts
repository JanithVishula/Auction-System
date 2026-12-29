import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { HealthService } from './health/health.service.js';
import { WorkerModule } from './worker.module.js';

// The worker has no web address. It will run the auction clock and background jobs.
// Its Redis connection keeps the process running.
const app = await NestFactory.createApplicationContext(WorkerModule);
app.enableShutdownHooks();

const { postgres, redis } = await app.get(HealthService).check();
new Logger('Worker').log(`Ready (PostgreSQL ${postgres}, Redis ${redis})`);
