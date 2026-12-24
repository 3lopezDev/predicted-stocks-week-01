import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchDailyBars, fetchLiveQuote, isFreshQuote } from '../live/market-data.mjs';

function chartResponse({ timestamp, close, previousClose }) {
  return new Response(JSON.stringify({
    chart: {
      result: [{
        timestamp,
        meta: { previousClose, exchangeTimezoneName: 'America/New_York' },
        indicators: { quote: [{ open: close, high: close, low: close, close, volume: close.map(() => 100) }] },
      }],
    },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}

test('daily signals exclude the unfinished current New York session', async () => {
  const previous = Date.parse('2026-12-23T20:00:00Z');
  const current = Date.parse('2026-12-24T15:00:00Z');
  const bars = await fetchDailyBars('SPY', {
    range: '1y',
    now: current,
    fetchImplementation: async () => chartResponse({
      timestamp: [previous / 1000, current / 1000],
      close: [700, 710],
      previousClose: 700,
    }),
  });
  assert.equal(bars.length, 1);
  assert.equal(bars[0].close, 700);
});

test('live quote exposes age and freshness', async () => {
  const observed = Date.parse('2026-12-24T15:00:00Z');
  const quote = await fetchLiveQuote('SPY', {
    now: observed + 30_000,
    fetchImplementation: async () => chartResponse({
      timestamp: [observed / 1000],
      close: [710.25],
      previousClose: 700,
    }),
  });
  assert.equal(quote.price, 710.25);
  assert.equal(quote.ageMs, 30_000);
  assert.equal(isFreshQuote(quote, 60_000, observed + 30_000), true);
  assert.equal(isFreshQuote(quote, 10_000, observed + 30_000), false);
});
