import { realisedVolatility } from './metric.mjs';

export const defaultConfig = Object.freeze({
  fastDays: 5,
  slowDays: 15,
  baselineDays: 60,
  targetVolatility: 0.2,
  maxWeight: 0.55,
  maxGrossWeight: 0.5,
  minScore: 0.25,
});

export function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function ratio(current, previous) {
  return previous > 0 ? current / previous - 1 : 0;
}

function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function assessSeries(bars, overrides = {}) {
  const config = { ...defaultConfig, ...overrides };
  const needed = Math.max(config.baselineDays + 1, config.slowDays + 2);
  if (!Array.isArray(bars) || bars.length < needed) {
    return { weight: 0, score: 0, annualVolatility: null, reason: 'insufficient_history' };
  }

  const clean = bars.slice(-needed).filter((bar) => Number.isFinite(bar?.close) && bar.close > 0);
  if (clean.length < needed) return { weight: 0, score: 0, annualVolatility: null, reason: 'invalid_history' };

  const close = clean.at(-1).close;
  const fastReturn = ratio(close, clean.at(-(config.fastDays + 1)).close);
  const slowReturn = ratio(close, clean.at(-(config.slowDays + 1)).close);
  const dailyReturns = clean.slice(-(config.slowDays + 1)).slice(1).map((bar, index, recent) => {
    const offset = clean.length - recent.length + index;
    return ratio(bar.close, clean[offset - 1].close);
  });
  const annualVolatility = clamp(realisedVolatility(dailyReturns) * Math.sqrt(252), 0.05, 0.8);
  const fastScore = fastReturn / (annualVolatility * Math.sqrt(config.fastDays / 252));
  const slowScore = slowReturn / (annualVolatility * Math.sqrt(config.slowDays / 252));
  const score = 0.35 * fastScore + 0.65 * slowScore;
  const slowAverage = average(clean.slice(-config.slowDays).map((bar) => bar.close));
  const baselineAverage = average(clean.slice(-config.baselineDays).map((bar) => bar.close));

  if (score <= config.minScore || close < slowAverage * 0.98) {
    return { weight: 0, score, annualVolatility, reason: 'cash_filter', fastReturn, slowReturn };
  }

  const conviction = clamp((score - config.minScore) / 1.25, 0, 1);
  const volatilityBudget = Math.min(config.maxWeight, config.targetVolatility / annualVolatility);
  const baselineMultiplier = close >= baselineAverage ? 1 : 0.55;
  const weight = clamp(volatilityBudget * (0.25 + 0.75 * conviction) * baselineMultiplier, 0, config.maxWeight);
  return { weight, score, annualVolatility, reason: 'risk_scaled_momentum', fastReturn, slowReturn };
}

export function targetWeights(seriesBySymbol, overrides = {}) {
  const config = { ...defaultConfig, ...overrides };
  const assessments = Object.fromEntries(
    Object.entries(seriesBySymbol).map(([symbol, bars]) => [symbol, assessSeries(bars, config)]),
  );
  const gross = Object.values(assessments).reduce((sum, item) => sum + item.weight, 0);
  const scale = gross > config.maxGrossWeight ? config.maxGrossWeight / gross : 1;
  const weights = Object.fromEntries(Object.entries(assessments).map(([symbol, item]) => [
    symbol,
    Number((item.weight * scale).toFixed(6)),
  ]));
  return { weights, assessments, gross: Object.values(weights).reduce((sum, value) => sum + Math.abs(value), 0) };
}
