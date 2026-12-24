import { clamp } from './strategy.mjs';

export const defaultRiskConfig = Object.freeze({
  maxDailyLoss: 0.0035,
  maxDrawdown: 0.05,
  maxPositionWeight: 0.32,
  maxOrderWeight: 0.18,
  minimumOrderNotional: 12,
});

export class RiskController {
  constructor({ config = {}, startingEquity = 100_000 } = {}) {
    this.config = { ...defaultRiskConfig, ...config };
    this.startingEquity = startingEquity;
    this.peakEquity = startingEquity;
    this.dayKey = null;
    this.dayStartEquity = startingEquity;
    this.halted = false;
  }

  beginDay(dayKey, equity) {
    if (this.dayKey !== dayKey) {
      const firstEvaluation = this.dayKey === null;
      this.dayKey = dayKey;
      this.dayStartEquity = firstEvaluation ? this.startingEquity : equity;
      this.halted = false;
    }
  }

  evaluate(equity, dayKey = this.dayKey) {
    this.beginDay(dayKey, equity);
    this.peakEquity = Math.max(this.peakEquity, equity);
    const dailyReturn = equity / this.dayStartEquity - 1;
    const drawdown = 1 - equity / this.peakEquity;
    const dailyLossBreached = dailyReturn <= -this.config.maxDailyLoss;
    const drawdownBreached = drawdown >= this.config.maxDrawdown;
    if (dailyLossBreached || drawdownBreached) this.halted = true;
    return {
      equity,
      dailyReturn,
      drawdown,
      dailyLossBreached,
      drawdownBreached,
      halted: this.halted,
      scale: this.halted ? 0 : Math.min(
        clamp(1 - Math.max(0, -dailyReturn) / this.config.maxDailyLoss, 0, 1),
        clamp(1 - drawdown / this.config.maxDrawdown, 0, 1),
      ),
    };
  }

  positionNotional(targetWeight, equity) {
    return Math.min(
      equity * Math.max(0, targetWeight),
      equity * this.config.maxPositionWeight,
    );
  }

  capOrderNotional(notional, equity) {
    return Math.min(notional, equity * this.config.maxOrderWeight);
  }
}
