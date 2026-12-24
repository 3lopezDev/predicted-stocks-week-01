import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAdjustment, marketableLimit, nextOrderNumber, orderId, planAdjustments, roundQuantity } from '../live/order-planner.mjs';
import { RiskController } from '../live/risk.mjs';

test('order numbers are monotonic and commit-scoped', () => {
  const orders = [
    { client_order_id: 'mf1.abcdef12.4' },
    { client_order_id: 'mf1.abcdef12.19' },
    { client_order_id: 'mf1.99999999.100' },
  ];
  assert.equal(nextOrderNumber('abcdef12', orders), 20);
  assert.equal(orderId('abcdef12', 20), 'mf1.abcdef12.20');
});

test('quantities respect the venue increment', () => {
  assert.equal(roundQuantity(0.1234567894), 0.123456789);
});

test('adjustments buy and sell only the target difference', () => {
  const risk = new RiskController({ startingEquity: 100_000 });
  const adjustments = planAdjustments({
    positions: { SPY: { qty: 1 } },
    targetWeights: { SPY: 0.1 },
    equity: 100_000,
    prices: { SPY: 500 },
    risk,
  });
  assert.equal(adjustments.length, 1);
  assert.equal(adjustments[0].side, 'buy');
  assert.ok(Math.abs(adjustments[0].quantity - 19) < 0.000001);
});

test('bootstrap alternates sides at a stable quantity', () => {
  const buy = bootstrapAdjustment({ phase: 0, quantity: 0.034, price: 735 });
  const sell = bootstrapAdjustment({ phase: 1, quantity: 0.034, price: 735 });
  assert.equal(buy.side, 'buy');
  assert.equal(sell.side, 'sell');
  assert.equal(buy.notional, sell.notional);
});

test('marketable limits cross the estimated touch', () => {
  assert.ok(marketableLimit(100, 'buy') > 100);
  assert.ok(marketableLimit(100, 'sell') < 100);
  assert.equal(marketableLimit(100, 'buy'), 100.5);
  assert.equal(marketableLimit(100, 'sell'), 99.5);
});

test('risk controller halts on daily-loss and drawdown limits', () => {
  const risk = new RiskController({ startingEquity: 100_000, maxDailyLoss: 0.0035, maxDrawdown: 0.05 });
  assert.equal(risk.evaluate(99_600, '2026-12-24').halted, true);
  const drawdownRisk = new RiskController({ startingEquity: 100_000, maxDailyLoss: 0.1, maxDrawdown: 0.05 });
  drawdownRisk.evaluate(101_000, '2026-12-24');
  assert.equal(drawdownRisk.evaluate(95_000, '2026-12-24').halted, true);
});
