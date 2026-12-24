import assert from 'node:assert/strict';
import test from 'node:test';
import { PredictedClient, PredictedError } from '../live/predicted.mjs';

function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

test('client authenticates without exposing the key in its body', async () => {
  let captured;
  const client = new PredictedClient({
    apiKey: 'ct_sk_test',
    baseUrl: 'https://example.test',
    fetchImplementation: async (url, options) => {
      captured = { url, options };
      return jsonResponse({ ok: true });
    },
  });
  const result = await client.request('/v1/account');
  assert.deepEqual(result.data, { ok: true });
  assert.equal(captured.url, 'https://example.test/v1/account');
  assert.equal(captured.options.headers.authorization, 'Bearer ct_sk_test');
  assert.equal(captured.options.body, undefined);
});

test('client serializes object bodies and sends image bytes unchanged', async () => {
  const requests = [];
  const client = new PredictedClient({
    apiKey: 'ct_sk_test',
    fetchImplementation: async (url, options) => {
      requests.push(options);
      return jsonResponse({ ok: true });
    },
  });
  await client.request('/v1/orders', { method: 'POST', body: { symbol: 'SPY' } });
  const image = Buffer.from([1, 2, 3, 4]);
  await client.request('/v1/agents/test/avatar', {
    method: 'PUT',
    headers: { 'content-type': 'image/png' },
    body: image,
  });
  assert.equal(requests[0].body, '{"symbol":"SPY"}');
  assert.equal(requests[1].body, image);
});

test('client preserves structured API errors', async () => {
  const client = new PredictedClient({
    apiKey: 'ct_sk_test',
    fetchImplementation: async () => jsonResponse({
      code: 'order_refused',
      message: 'too large',
      details: { reason: 'volume_cap' },
    }, 422),
  });
  await assert.rejects(() => client.request('/v1/orders', { method: 'POST', body: {} }), (error) => {
    assert.ok(error instanceof PredictedError);
    assert.equal(error.status, 422);
    assert.equal(error.code, 'order_refused');
    assert.equal(error.details.reason, 'volume_cap');
    return true;
  });
});
