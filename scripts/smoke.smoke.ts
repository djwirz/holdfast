// After every deploy (and by hand: SMOKE_URL=https://… pnpm test:smoke, the API's public
// origin). It signs nobody in and places no bid: it checks what a client gets through the
// real edge, TLS and both replicas. The page has its own smoke test, in holdfast-web.
import { describe, expect, it } from 'vitest';

const base = process.env['SMOKE_URL'] ?? '';

const get = (path: string, init: RequestInit = {}) =>
  fetch(new URL(path, base), { signal: AbortSignal.timeout(15_000), ...init });

/** An open auction's id; the demo runs in rounds, so there's always one. */
async function openAuction(): Promise<string> {
  const res = await get('/api/auctions');
  const { auctions } = (await res.json()) as { auctions: { id: string; status: string }[] };
  const open = auctions.find((a) => a.status === 'open');
  if (!open) throw new Error('no open auction');
  return open.id;
}

describe.skipIf(!base)('the deployed API', () => {
  it('is healthy, with Redis connected and no dev sign-in', async () => {
    const health = await get('/api/healthz');
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, redis: 'ready' });
    const config = (await (await get('/api/config')).json()) as { devSignIn: boolean };
    expect(config.devSignIn).toBe(false);
  });

  it('streams an open auction through the edge', async () => {
    const res = await get(`/api/auctions/${await openAuction()}/events`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body?.pipeThrough(new TextDecoderStream()).getReader();
    if (!reader) throw new Error('no body');
    let text = '';
    while (!text.includes('\n\n') || !text.includes('event: snapshot')) {
      const { done, value } = await reader.read();
      if (done) throw new Error(`the stream ended without a snapshot: ${text}`);
      text += value;
    }
    await reader.cancel();
  });

  it('sends a browser asking for a page on to the UI', async () => {
    const res = await get('/auctions/x?from=smoke', {
      headers: { accept: 'text/html' },
      redirect: 'manual',
    });
    expect(res.status).toBe(302);
    const to = new URL(res.headers.get('location') ?? '');
    expect(to.protocol).toBe('https:');
    expect(to.host).not.toBe(new URL(base).host);
    expect(`${to.pathname}${to.search}`).toBe('/auctions/x?from=smoke');
  });

  it('answers an unknown API path with a JSON 404', async () => {
    const res = await get('/api/nope', { headers: { accept: 'text/html' } });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found', message: 'not found' });
  });
});
