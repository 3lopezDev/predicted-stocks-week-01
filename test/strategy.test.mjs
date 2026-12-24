import assert from 'node:assert/strict';
import test from 'node:test';
import { mppmGamma10, performance, realisedVolatility } from '../live/metric.mjs';
import { assessSeries, defaultConfig, targetWeights } from '../live/strategy.mjs';

function barsFromReturns(returns) {
  let close = 100;
  return returns.map((dailyReturn, index) => {
    close *= 1 + dailyReturn;
    return { time: index * 86_400_000, close };
  });
}

test('MPPM is zero for a cash-matched return series', () => {
  assert.equal(mppmGamma10([0.001, -0.002, 0.003], [0.001, -0.002, 0.003]), 0);
  assert.equal(mppmGamma10([0, 0, 0]), 0);
});

test('MPPM applies the official annualisation and variance penalty', () => {
  const value = mppmGamma10([0.01]);
  assert.ok(Math.abs(value + 28 * Math.log(1.01 ** -9)) < 1e-12);
  assert.ok(mppmGamma10([0.02, -0.01]) < mppmGamma10([0.005, 0.005]));
  assert.equal(mppmGamma10([-1]), -100);
});

test('performance tracks compounding and peak-to-trough drawdown', () => {
  const result = performance([0.1, -0.2, 0.05]);
  assert.ok(Math.abs(result.totalReturn - (1.1 * 0.8 * 1.05 - 1)) < 1e-12);
  assert.ok(Math.abs(result.maxDrawdown - 0.2) < 1e-12);
});

test('realised volatility uses sample standard deviation', () => {
  assert.ok(realisedVolatility([0.01, -0.01, 0.01]) > 0);
  assert.equal(realisedVolatility([0.01]), 0);
});

test('insufficient and malformed history stay safely in cash', () => {
  assert.equal(assessSeries([]).weight, 0);
  assert.equal(assessSeries([{ close: 100 }]).reason, 'insufficient_history');
  assert.equal(assessSeries(Array.from({ length: 65 }, () => ({ close: null }))).weight, 0);
});

test('rising history receives capped long exposure', () => {
  const result = assessSeries(barsFromReturns(Array.from({ length: 70 }, () => 0.002)));
  assert.ok(result.weight > 0);
  assert.ok(result.weight <= defaultConfig.maxWeight);
  assert.equal(result.reason, 'risk_scaled_momentum');
});

test('falling history is filtered into cash', () => {
  const result = assessSeries(barsFromReturns(Array.from({ length: 70 }, () => -0.002)));
  assert.equal(result.weight, 0);
  assert.equal(result.reason, 'cash_filter');
});

test('portfolio gross exposure respects its ceiling', () => {
  const bars = barsFromReturns(Array.from({ length: 70 }, () => 0.002));
  const result = targetWeights({ SPY: bars, QQQ: bars }, { maxGrossWeight: 0.4 });
  assert.ok(result.gross <= 0.400001);
  assert.ok(Object.values(result.weights).every((weight) => weight >= 0));
});
