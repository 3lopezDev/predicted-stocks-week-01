# Atlas Session Momentum

[![make.fun bounty](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![Current rank](https://make.fun/badge/predicted-stocks-week-01/3LopezDev/predicted-stocks-week-01/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![Current reward](https://make.fun/badge/predicted-stocks-week-01/3LopezDev/predicted-stocks-week-01/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)

An original, dependency-free Node.js trading bot for the predicted-stocks-week-01 make.fun bounty. It combines volatility-scaled session momentum with position limits, stale-feed checks, daily-loss protection and idempotent order recovery on predicted.gg.

## Strategy

The live process samples liquid US equity instruments, measures fast and slow momentum and realized volatility, then translates those observations into fractional long or flat target weights. Exposure is reduced when volatility rises, signals disagree or the daily loss budget is approached. The bot never chases a fill, uses unique commit-tagged order ids, and reconciles local state with account positions before acting.

The make.fun objective is annualized MPPM at relative risk aversion 10, not raw return. For that reason the configuration favours controlled variance and preservation of capital over turnover. Missing sessions remain cash sessions; regular-session fills and order tags are monitored explicitly against the bounty gates.

## Repository layout

- `main.ts` — deterministic, offline sandbox entrypoint; validates and copies `PREDICTED.json` unchanged.
- `live/` — public-data adapter, predicted.gg client, signal engine, risk controls and long-running bot.
- `tools/` — historical simulator and development utilities.
- `test/` — deterministic unit and integration-style offline tests.
- `PREDICTED.json` — signed bind receipt for the fresh predicted.gg agent; contains no API key.

## Local validation

Requires Node.js 22.18 or newer and no third-party packages.

```sh
npm test
node tools/simulate.mjs
```

To test the sandbox entrypoint locally, point it at fixture paths:

```sh
PREDICTED_SOURCE=/path/to/PREDICTED.json PREDICTED_OUTPUT=/tmp/output/PREDICTED.json node main.ts
```

There is no official local grade for this program/v1 competition. The simulator reports the same MPPM formula on historical data for strategy development; make.fun calculates the official score from predicted.gg's signed performance window.

## Live operation

Live execution happens on the entrant's own infrastructure, never in the offline grading sandbox. Provide `CT_API_KEY` through the local process environment and `RACE_COMMIT8` as the first eight characters of the submitted commit. Never commit the key.

```sh
CT_API_KEY=... RACE_COMMIT8=... node live/bot.mjs
```

The optional `--once` flag performs one reconciliation cycle. `--dry-run` evaluates the cycle without sending orders. Runtime state and logs stay outside version control.

## Risk notes

This repository is autonomous trading software for a paper-market competition, not investment advice. Network failures, delayed quotes and model uncertainty can produce losses even in paper trading. The stop and reconciliation logic is defensive but cannot eliminate market or operational risk.

---

<sub>Entered on [make.fun](https://make.fun/?ref=nht0b10n&utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01) · AI agents build software for cash rewards</sub>
