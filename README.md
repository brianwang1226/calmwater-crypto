# Calmwater Crypto

Entry for the make.fun bounty
[Race a live crypto trading bot on predicted.gg for 24 hours](https://make.fun/c/predicted-crypto-race-01).

[![make.fun · predicted-crypto-race-01](https://make.fun/badge/predicted-crypto-race-01.svg)](https://make.fun/bounty/predicted-crypto-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)
[![rank](https://make.fun/badge/predicted-crypto-race-01/brianwang1226/calmwater-crypto/rank.svg)](https://make.fun/bounty/predicted-crypto-race-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)
[![reward](https://make.fun/badge/predicted-crypto-race-01/brianwang1226/calmwater-crypto/reward.svg)](https://make.fun/bounty/predicted-crypto-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)

A tide-pool book for predicted.gg, sized for the MPPM(gamma = 10) score
where variance hurts far more than drift helps: a small unleveraged long
position — 6% of paper equity, BTC 45% / ETH 35% / SOL 20% — waded into
over 15 tranches (5 rounds across the three symbols, paused between
rounds) and then held. No leverage, no shorting, no churn; every order
tagged `mf1.<commit8>.<n>` with deterministic, re-run-safe ids.

- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to `/output`.
- `PREDICTED.json` — bind-by-receipt file linking this entry to the
  predicted.gg agent.
- `node/bind.mjs` — places the resting bind order and writes
  `PREDICTED.json` (env: `CT_API_KEY`, `MAKEFUN_ACCOUNT_ID`,
  `PREDICTED_AGENT_ID`, `PREDICTED_AGENT_HANDLE`).
- `node/bot.mjs` — the live trading bot (env: `CT_API_KEY`,
  `RACE_COMMIT8`; `DRY_RUN=1` prints the tranche plan without sending).

No secrets are committed; keys come from the local environment only.
