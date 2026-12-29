import { describe, expect, it, vi } from 'vitest';
import { HealthService } from './health.service.js';

const works = () => vi.fn().mockResolvedValue('ok');
const fails = () => vi.fn().mockRejectedValue(new Error('connection refused'));

describe('HealthService', () => {
  it('reports ok when PostgreSQL and Redis both answer', async () => {
    const service = new HealthService({ query: works() }, { ping: works() });
    expect(await service.check()).toEqual({ status: 'ok', postgres: 'up', redis: 'up' });
  });

  it('names the service that is down', async () => {
    const service = new HealthService({ query: works() }, { ping: fails() });
    expect(await service.check()).toEqual({ status: 'degraded', postgres: 'up', redis: 'down' });
  });
});
