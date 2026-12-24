import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { performance } from '../live/metric.mjs';
import { defaultConfig, targetWeights } from '../live/strategy.mjs';

const symbols = ['SPY', 'QQQ'];
const cacheDirectory = resolve(process.env.MAKEFUN_CACHE ?? `${process.env.TEMP}/opencode/atlas-market-cache`);
const annualRiskFreeRate = 0.037;
const dailyRiskFreeRate = (1 + annualRiskFreeRate) ** (1 / 252) - 1;
const proportionalCost = 0.0004;

async function history(symbol) {
  await mkdir(cacheDirectory, { recursive: true });
  const cache = resolve(cacheDirectory, `${symbol}-1d-10y.json`);
  try {
    const saved = JSON.parse(await readFile(cache, 'utf8'));
    if (Date.now() - saved.fetchedAt < 60 * 60 * 1000) return saved.bars;
  } catch {}

  const endpoint = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=10y&includePrePost=false`;
  const response = await fetch(endpoint, { headers: { 'user-agent': 'AtlasSessionMomentum/1.0' } });
  if (!response.ok) throw new Error(`History request failed for ${symbol}: HTTP ${response.status}`);
  const result = (await response.json()).chart.result[0];
  const quote = result.indicators.quote[0];
  const bars = result.timestamp.map((time, index) => ({
    time: time * 1000,
    close: quote.close[index],
  })).filter((bar) => Number.isFinite(bar.close));
  await writeFile(cache, JSON.stringify({ fetchedAt: Date.now(), bars }));
  return bars;
}

function alignedHistories(histories) {
  const sharedTimes = [...histories[symbols[0]].keys()];
  return sharedTimes
    .map((time) => ({ time, timestamp: histories[symbols[0]].get(time).time }))
    .slice(61);
}

function backtest(histories, slicesByDate, dates, config) {
  const returns = [];
  const riskFree = [];
  let previousWeights = Object.fromEntries(symbols.map((symbol) => [symbol, 0]));

  for (let index = 0; index < dates.length - 1; index += 1) {
    const current = dates[index];
    const next = dates[index + 1];
    const { weights } = targetWeights(slicesByDate[index], config);
    const daily = dailyRiskFreeRate;
    const turnover = symbols.reduce((sum, symbol) => sum + Math.abs(weights[symbol] - previousWeights[symbol]), 0);
    let dailyReturn = dailyRiskFreeRate - turnover * proportionalCost;
    for (const symbol of symbols) {
      const assetReturn = histories[symbol].get(next.time).close / histories[symbol].get(current.time).close - 1;
      dailyReturn += weights[symbol] * (assetReturn - dailyRiskFreeRate);
    }
    returns.push(dailyReturn);
    riskFree.push(daily);
    previousWeights = weights;
  }
  return { returns, riskFree };
}

const rawHistories = Object.fromEntries(await Promise.all(symbols.map(async (symbol) => [symbol, await history(symbol)])));
const histories = Object.fromEntries(symbols.map((symbol) => [symbol, new Map(
  rawHistories[symbol].map((bar) => [new Date(bar.time).toISOString().slice(0, 10), bar]),
)]));

const candidates = [];
for (const fastDays of [3, 5, 10]) {
  for (const slowDays of [15, 20, 40, 60]) {
    for (const targetVolatility of [0.06, 0.1, 0.14, 0.2]) {
      for (const maxGrossWeight of [0.5, 0.85, 1.2]) {
        for (const minScore of [0, 0.1, 0.25]) {
          candidates.push({ ...defaultConfig, fastDays, slowDays, targetVolatility, maxGrossWeight, minScore });
        }
      }
    }
  }
}

const dates = alignedHistories(histories);
const slicesByDate = dates.map((current) => Object.fromEntries(symbols.map((symbol) => [
  symbol,
  rawHistories[symbol].filter((bar) => bar.time <= current.timestamp).slice(-61),
])));

const results = candidates.map((config) => {
  const { returns, riskFree } = backtest(histories, slicesByDate, dates, config);
  const full = performance(returns, riskFree);
  const recent = performance(returns.slice(-252), riskFree.slice(-252));
  const latest = performance(returns.slice(-63), riskFree.slice(-63));
  return { config, full, recent, latest, robustScore: Math.min(full.mppm, recent.mppm, latest.mppm) };
});
results.sort((left, right) => right.robustScore - left.robustScore);

console.log(`Simulated ${results.length} configurations across ${results[0].full.days} sessions.`);
console.log('Ranking by the worst MPPM over the full, 252-day and 63-day windows; costs = 4 bps per unit turnover.');
for (const result of results.slice(0, 12)) {
  console.log(JSON.stringify({
    config: result.config,
    full: result.full,
    recent252: result.recent,
    recent63: result.latest,
    robustScore: result.robustScore,
  }));
}

const seriesNow = Object.fromEntries(symbols.map((symbol) => [symbol, rawHistories[symbol]]));
console.log('Default target now:', JSON.stringify(targetWeights(seriesNow, defaultConfig)));
console.log('Best robust target now:', JSON.stringify(targetWeights(seriesNow, results[0].config)));
