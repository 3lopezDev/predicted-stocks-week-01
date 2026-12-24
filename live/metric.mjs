export function mppmGamma10(returns, riskFreeReturns = returns.map(() => 0)) {
  if (!Array.isArray(returns) || returns.length === 0 || returns.length !== riskFreeReturns.length) {
    throw new Error('MPPM needs equally sized, non-empty return series');
  }

  let powerMean = 0;
  for (let index = 0; index < returns.length; index += 1) {
    const gross = 1 + returns[index];
    const baseline = 1 + riskFreeReturns[index];
    if (!(gross > 0) || !(baseline > 0)) return -100;
    powerMean += (gross / baseline) ** -9;
  }
  powerMean /= returns.length;
  const score = -(252 / 9) * Math.log(powerMean);
  return score === 0 ? 0 : score;
}

export function performance(returns, riskFreeReturns = returns.map(() => 0)) {
  let equity = 1;
  let peak = 1;
  let maxDrawdown = 0;
  for (const dailyReturn of returns) {
    equity *= 1 + dailyReturn;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, 1 - equity / peak);
  }
  return {
    days: returns.length,
    mppm: mppmGamma10(returns, riskFreeReturns),
    totalReturn: equity - 1,
    maxDrawdown,
  };
}

export function realisedVolatility(returns) {
  if (returns.length < 2) return 0;
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance);
}
