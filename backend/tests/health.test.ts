import request from 'supertest';
import { describe, it, expect } from 'vitest';
import { app } from '../src/app';

describe('Health & Foundation Smoke Tests', () => {
  it('GET /health returns 200 ok', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      service: 'workforce-mobile-api',
    });
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('returns 404 JSON error for unknown routes', async () => {
    const res = await request(app).get('/api/v1/non-existent');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      status: 'error',
      statusCode: 404,
    });
  });

  it('rejects disallowed CORS origins', async () => {
    const res = await request(app)
      .get('/health')
      .set('Origin', 'https://evil-untrusted-origin.example');

    expect(res.status).toBe(500);
  });
});
