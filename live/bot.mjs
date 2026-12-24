import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PredictedClient, PredictedError } from './predicted.mjs';
import { fetchDailyBars, fetchLiveQuote, isFreshQuote } from './market-data.mjs';
import { targetWeights } from './strategy.mjs';
import { RiskController } from './risk.mjs';
import { bootstrapAdjustment, marketableLimit, nextOrderNumber, orderId, planAdjustments } from './order-planner.mjs';

const argumentsList = process.argv.slice(2);
const hasFlag = (name) => argumentsList.includes(name);
const option = (name, fallback = null) => {
  const index = argumentsList.indexOf(name);
  return index >= 0 && argumentsList[index + 1] ? argumentsList[index + 1] : fallback;
};

const dryRun = hasFlag('--dry-run');
const once = hasFlag('--once');
const commit8 = (process.env.RACE_COMMIT8 ?? '').toLowerCase();
if (!/^[0-9a-f]{8}$/.test(commit8)) {
  throw new Error('RACE_COMMIT8 must contain the first eight hexadecimal characters of the submitted commit');
}

const runtimeDirectory = resolve(option('--runtime-dir', 'runtime'));
const statePath = resolve(runtimeDirectory, 'state.json');
const keyFile = option('--key-file');
const binding = JSON.parse(await readFile(resolve(option('--binding', 'PREDICTED.json')), 'utf8'));
const apiKey = process.env.CT_API_KEY ?? (keyFile ? JSON.parse(await readFile(resolve(keyFile), 'utf8')).api_key : null);
if (!apiKey) throw new Error('Set CT_API_KEY or pass --key-file with the agent registration JSON');
const client = new PredictedClient({ apiKey });
const symbols = ['SPY', 'QQQ'];

await mkdir(runtimeDirectory, { recursive: true });
let state = { bootstrapPhase: 0, bootstrapQuantity: 0, bootstrapOrderId: null, nextOrderNumber: 1, lastOrderAt: null, completed: false };
try { state = { ...state, ...JSON.parse(await readFile(statePath, 'utf8')) }; } catch {}

async function saveState() {
  await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

function log(event, details = {}) {
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...details }));
}

async function listOrders() {
  const orders = [];
  let before;
  do {
    const query = new URLSearchParams({ status: 'all', limit: '500' });
    if (before) query.set('before', String(before));
    const page = await client.request(`/v1/orders?${query}`);
    const items = page.data?.items ?? [];
    orders.push(...items);
    before = page.data?.has_more ? items.at(-1)?.seq : null;
  } while (before);
  return orders;
}

function positionMap(positionItems) {
  return Object.fromEntries(positionItems.map((position) => [position.symbol, position]));
}

function orderIsFilled(order) {
  return order?.status === 'filled' || Number(order?.filled_qty) > 0;
}

async function placeStockOrder(adjustment) {
  const limitPrice = marketableLimit(adjustment.limitPrice, adjustment.side);
  const body = {
    client_order_id: orderId(commit8, state.nextOrderNumber),
    symbol: adjustment.symbol,
    asset_class: 'stock',
    side: adjustment.side,
    qty: String(adjustment.quantity),
    type: 'limit',
    limit_price: String(limitPrice),
    time_in_force: 'day',
    extended_hours: false,
  };
  if (dryRun) {
    log('order_dry_run', { symbol: body.symbol, side: body.side, qty: body.qty, limitPrice: body.limit_price });
    return { dryRun: true, order: body };
  }
  try {
    const accepted = await client.placeOrder(body);
    state.nextOrderNumber += 1;
    state.lastOrderAt = new Date().toISOString();
    await saveState();
    log('order_submitted', {
      symbol: body.symbol,
      side: body.side,
      qty: body.qty,
      limitPrice: body.limit_price,
      orderStatus: accepted.order?.status,
    });
    return accepted;
  } catch (error) {
    const recovered = await client.orderByClientId(body.client_order_id).catch(() => null);
    if (recovered) {
      log('order_recovered', { symbol: body.symbol, orderStatus: recovered.status });
      return { order: recovered };
    }
    throw error;
  }
}

async function cancelStaleOrders(orders) {
  const now = Date.now();
  for (const order of orders) {
    if (!['accepted', 'partially_filled'].includes(order.status)) continue;
    if (order.asset_class !== 'stock') continue;
    const age = now - Date.parse(order.accepted_at);
    if (age < 90_000) continue;
    try {
      await client.cancelOrder(order.id);
      log('order_cancelled', { symbol: order.symbol, reason: 'stale' });
    } catch (error) {
      log('cancel_failed', { symbol: order.symbol, code: error.code });
    }
  }
}

let riskController = null;

async function cycle() {
  const clock = await client.clock();
  const stockSession = clock.classes?.find((item) => item.asset_class === 'stock');
  const account = await client.account();
  const positions = await client.positions();
  const orders = await listOrders();
  const stockOrders = orders.filter((order) => order.asset_class === 'stock');
  const filledStockOrders = stockOrders.filter(orderIsFilled);

  state.nextOrderNumber = Math.max(state.nextOrderNumber ?? 1, nextOrderNumber(commit8, orders));
  await saveState();

  log('cycle', {
    session: stockSession?.session,
    equity: account.equity,
    cash: account.cash,
    positions: positions.items?.length ?? 0,
    filledStockOrders: filledStockOrders.length,
    orders: stockOrders.length,
  });

  if (stockSession?.session !== 'regular' || !stockSession.takes_limit_orders) return;
  await cancelStaleOrders(orders);

  const quotes = {};
  for (const symbol of symbols) {
    try {
      const quote = await fetchLiveQuote(symbol);
      if (isFreshQuote(quote, 1_200_000)) quotes[symbol] = quote;
    } catch (error) {
      log('quote_failed', { symbol, message: error.message });
    }
  }
  if (Object.keys(quotes).length !== symbols.length) {
    log('cycle_skipped', { reason: 'stale_or_missing_quotes' });
    return;
  }

  const prices = Object.fromEntries(Object.entries(quotes).map(([symbol, quote]) => [symbol, quote.price]));
  const histories = Object.fromEntries(await Promise.all(symbols.map(async (symbol) => [
    symbol,
    await fetchDailyBars(symbol, { range: '1y' }),
  ])));
  const signal = targetWeights(histories);
  if (!riskController) riskController = new RiskController({ startingEquity: Number(account.starting_cash) });
  const risk = riskController;
  const riskState = risk.evaluate(Number(account.equity), new Date().toISOString().slice(0, 10));
  const scaledWeights = Object.fromEntries(Object.entries(signal.weights).map(([symbol, weight]) => [
    symbol,
    weight * riskState.scale,
  ]));
  const positionItems = positionMap(positions.items ?? []);
  log('signal', {
    weights: scaledWeights,
    score: Object.fromEntries(Object.entries(signal.assessments).map(([symbol, item]) => [symbol, Number(item.score.toFixed(4))])),
    riskScale: riskState.scale,
    halted: riskState.halted,
  });

  if (filledStockOrders.length < 10) {
    if (state.bootstrapPhase === 0 && state.bootstrapQuantity === 0) {
      state.bootstrapQuantity = Number((25 / prices.SPY).toFixed(9));
      await saveState();
    }
    if (state.bootstrapOrderId) {
      const previous = orders.find((order) => order.client_order_id === state.bootstrapOrderId);
      if (previous && orderIsFilled(previous)) {
        state.bootstrapPhase = (state.bootstrapPhase + 1) % 2;
        state.bootstrapOrderId = null;
        await saveState();
      } else if (previous && ['cancelled', 'rejected', 'expired'].includes(previous.status)) {
        state.bootstrapOrderId = null;
        await saveState();
      }
    }
    const openBootstrap = stockOrders.find((order) => order.status === 'accepted' || order.status === 'partially_filled');
    if (!openBootstrap && !state.bootstrapOrderId) {
      const adjustment = bootstrapAdjustment({
        phase: state.bootstrapPhase,
        quantity: state.bootstrapQuantity,
        price: prices.SPY,
      });
      if (adjustment) {
        const result = await placeStockOrder(adjustment);
        if (result.order?.status === 'filled') {
          state.bootstrapPhase = (state.bootstrapPhase + 1) % 2;
          state.bootstrapOrderId = null;
        } else if (result.order?.client_order_id) {
          state.bootstrapOrderId = result.order.client_order_id;
        }
        await saveState();
      }
    }
    return;
  }

  const adjustments = planAdjustments({
    positions: positionItems,
    targetWeights: scaledWeights,
    equity: Number(account.equity),
    prices,
    risk,
  });
  for (const adjustment of adjustments) {
    const capped = { ...adjustment, notional: risk.capOrderNotional(adjustment.notional, Number(account.equity)) };
    if (capped.notional < 12) continue;
    await placeStockOrder(capped);
    break;
  }
}

let failures = 0;
while (true) {
  try {
    await cycle();
    failures = 0;
  } catch (error) {
    failures += 1;
    const code = error instanceof PredictedError ? error.code : 'unexpected_error';
    log('cycle_failed', { code, message: error.message, consecutiveFailures: failures });
    if (failures >= 8) throw error;
  }
  if (once) break;
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 30_000));
}
