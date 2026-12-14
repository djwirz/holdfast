// The page is served elsewhere (ADR 0009): a browser that asks the API for a page route is
// sent to the same place on APP_ORIGIN. The API's own paths are never redirected.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type TestDb, freshDb } from './support/db.ts';
import { ORIGIN, type TestApp, testApp } from './support/http.ts';

let testDb: TestDb;
let t: TestApp;

beforeAll(async () => {
  testDb = await freshDb();
  t = await testApp(testDb.db);
});

afterAll(async () => {
  await t.close();
  await testDb.close();
});

const html = { accept: 'text/html,application/xhtml+xml', host: 'api.example' };

describe('page routes on the API', () => {
  it('sends a browser to the same path and query on the UI', async () => {
    for (const url of ['/', '/auctions/00000000-0000-4000-8000-000000000000', '/?signin=denied']) {
      for (const method of ['GET', 'HEAD'] as const) {
        const res = await t.app.inject({ method, url, headers: html });
        expect(res.statusCode, `${method} ${url}`).toBe(302);
        expect(res.headers['location']).toBe(`${ORIGIN}${url}`);
      }
    }
  });

  it('never leaves the UI origin, whatever the path looks like', async () => {
    for (const url of ['//evil.example/x', '/\\evil.example', '/@evil.example']) {
      const res = await t.app.inject({ url, headers: html });
      const location = res.headers['location'];
      expect(typeof location, url).toBe('string');
      expect(new URL(location as string).origin, url).toBe(ORIGIN);
    }
  });

  it('keeps API paths as they are, even for a browser', async () => {
    for (const url of ['/api', '/api/nope', '/api?x=1']) {
      const res = await t.app.inject({ url, headers: html });
      expect(res.statusCode, url).toBe(404);
      expect(res.json()).toEqual({ error: 'not_found', message: 'not found' });
    }
    expect((await t.app.inject({ url: '/api/config', headers: html })).statusCode).toBe(200);
  });

  it('404s a request that is not a browser asking for a page', async () => {
    const res = await t.app.inject({ url: '/assets/missing.js', headers: { accept: '*/*' } });
    expect(res.statusCode).toBe(404);
  });

  it('404s instead of looping when APP_ORIGIN is the API itself', async () => {
    const res = await t.app.inject({
      url: '/',
      headers: { ...html, host: new URL(ORIGIN).host },
    });
    expect(res.statusCode).toBe(404);
  });
});
