const DEFAULT_HEADERS = {
  accept: 'application/json',
  'user-agent': 'AtlasSessionMomentum/1.0',
};

async function chart(symbol, interval, range, includePrePost = false, fetchImplementation = fetch) {
  const url = new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`);
  url.searchParams.set('interval', interval);
  url.searchParams.set('range', range);
  url.searchParams.set('includePrePost', String(includePrePost));
  url.searchParams.set('events', 'div,splits');
  const response = await fetchImplementation(url, { headers: DEFAULT_HEADERS, signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`Yahoo chart request failed for ${symbol}: HTTP ${response.status}`);
  const result = (await response.json()).chart?.result?.[0];
  if (!result?.timestamp?.length) throw new Error(`Yahoo chart returned no bars for ${symbol}`);
  return result;
}

export async function fetchDailyBars(symbol, { range = '1y', fetchImplementation = fetch, now = Date.now() } = {}) {
  const result = await chart(symbol, '1d', range, false, fetchImplementation);
  const quote = result.indicators.quote[0];
  const bars = result.timestamp.map((time, index) => ({
    time: time * 1000,
    open: quote.open[index],
    high: quote.high[index],
    low: quote.low[index],
    close: quote.close[index],
    volume: quote.volume[index],
  })).filter((bar) => Number.isFinite(bar.close) && bar.close > 0);

  const newYorkDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now));
  if (bars.length) {
    const lastNewYorkDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(bars.at(-1).time));
    if (lastNewYorkDate === newYorkDate) bars.pop();
  }
  return bars;
}

export async function fetchLiveQuote(symbol, { fetchImplementation = fetch, now = Date.now() } = {}) {
  const result = await chart(symbol, '1m', '1d', true, fetchImplementation);
  const quote = result.indicators.quote[0];
  const candidates = result.timestamp.map((time, index) => ({
    time: time * 1000,
    close: quote.close[index],
  })).filter((bar) => Number.isFinite(bar.close) && bar.close > 0);
  if (!candidates.length) throw new Error(`No live quote is available for ${symbol}`);
  const latest = candidates.at(-1);
  return {
    symbol,
    price: latest.close,
    observedAt: latest.time,
    ageMs: Math.max(0, now - latest.time),
    previousClose: Number(result.meta?.previousClose),
    exchangeTimezone: result.meta?.exchangeTimezoneName ?? 'America/New_York',
  };
}

export function isFreshQuote(quote, maximumAgeMs = 180_000, now = Date.now()) {
  return Boolean(quote) && Number.isFinite(quote.price) && quote.price > 0 && now - quote.observedAt <= maximumAgeMs;
}
