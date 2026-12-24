export function nextOrderNumber(commit8, orders) {
  const prefix = `mf1.${commit8}.`;
  let largest = 0;
  for (const order of orders ?? []) {
    const clientOrderId = order?.client_order_id ?? '';
    if (!clientOrderId.startsWith(prefix)) continue;
    const number = Number.parseInt(clientOrderId.slice(prefix.length), 10);
    if (Number.isSafeInteger(number) && number > largest) largest = number;
  }
  return largest + 1;
}

export function orderId(commit8, number) {
  return `mf1.${commit8}.${number}`;
}

export function roundQuantity(quantity, increment = 0.000000001) {
  const rounded = Math.round(quantity / increment) * increment;
  return Number(rounded.toFixed(12));
}

export function planAdjustments({ positions, targetWeights, equity, prices, risk, minimumNotional = 12 }) {
  const adjustments = [];
  for (const [symbol, targetWeight] of Object.entries(targetWeights)) {
    const price = Number(prices[symbol]);
    const currentQuantity = Number(positions[symbol]?.qty ?? 0);
    if (!Number.isFinite(price) || price <= 0) continue;
    const desiredNotional = risk.positionNotional(targetWeight, equity);
    const desiredQuantity = roundQuantity(desiredNotional / price);
    const deltaQuantity = roundQuantity(desiredQuantity - currentQuantity);
    const notional = Math.abs(deltaQuantity * price);
    if (Math.abs(deltaQuantity) <= 0 || notional < minimumNotional) continue;
    adjustments.push({
      symbol,
      side: deltaQuantity > 0 ? 'buy' : 'sell',
      quantity: Math.abs(deltaQuantity),
      limitPrice: Number(price.toFixed(2)),
      notional,
      desiredQuantity,
    });
  }
  return adjustments.sort((left, right) => right.notional - left.notional);
}

export function bootstrapAdjustment({ phase, quantity, price, minimumNotional = 12 }) {
  const notional = quantity * price;
  if (notional < minimumNotional) return null;
  return {
    symbol: 'SPY',
    side: phase % 2 === 0 ? 'buy' : 'sell',
    quantity,
    limitPrice: Number(price.toFixed(2)),
    notional,
  };
}

// A public quote can be a few minutes old. The venue still fills at the touch,
// so a wide protective limit buys fill certainty without paying the limit price.
export function marketableLimit(price, side) {
  const offset = side === 'buy' ? 0.005 : -0.005;
  return Number((price * (1 + offset)).toFixed(2));
}
