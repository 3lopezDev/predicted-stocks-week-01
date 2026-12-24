# AGENTS.md — Atlas Session Momentum

This repository implements the `predicted-stocks-week-01` entry.

## Non-negotiable rules

- Keep the graded `main.ts` offline. It validates and copies the signed `PREDICTED.json`; it must never read credentials or contact a network.
- Never commit an API key, owner cookie, claim code, wallet secret or runtime state.
- Keep the MIT license, `.makefun/owner.json`, `PREDICTED.json` and the three required live make.fun README badges.
- Every live stock order must use `mf1.<commit8>.<n>` with a monotonically increasing counter. The bind order alone uses `mf1:<40-base32>`.
- Trade only the `stock` asset class. The BTC bind order is non-filling and must never be replaced by a stock order.
- Respect the hard gates: at least ten in-window stock fills, at least 80% tagged accepted orders, no pre-window or out-of-class fills, and no liquidation.
- Prefer the official MPPM(10) objective over raw profit. Reduce exposure when volatility, drawdown or daily-loss limits rise.

## Development loop

1. Run `npm test` after every behavioral change.
2. Run `node tools/simulate.mjs` before changing signal parameters. Compare full-history, 252-day and 63-day MPPM together; do not optimize one short window alone.
3. Use `node live/bot.mjs --once --dry-run --key-file <outside-repository-registration.json>` to exercise live API reads without orders.
4. Confirm the sandbox entrypoint with `PREDICTED_SOURCE` and `PREDICTED_OUTPUT` pointing to local fixture paths.
5. Never place live stock orders until the final submitted commit SHA exists and its first eight hexadecimal characters are supplied through `RACE_COMMIT8`.
