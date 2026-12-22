// Calmwater Crypto — live bot for predicted-crypto-race-01 (Node 22+, stdlib only).
//
// Strategy: a "tide-pool" book sized for MPPM(gamma = 10), where variance is
// punished far more than raw return is rewarded. We hold a small unleveraged
// long book — 6% of paper equity in total, split BTC 45% / ETH 35% / SOL 20%
// — and wade in over 15 equal tranches (5 rounds across the 3 symbols) with
// a pause between rounds, so no single print decides the entry price. Then we
// simply hold: no leverage, no shorting, no churn. A 6% book can lose at most
// a sliver of equity in a bad day, which keeps both drawdown and the gamma=10
// variance penalty tiny while still participating if crypto drifts up.
//
// Every race order carries client_order_id "mf1.<commit8>.<n>" with a
// deterministic counter, so re-running the bot reuses the same ids and the
// venue can deduplicate instead of double-filling (idempotent re-runs).
//
// Required env (never commit keys):
//   CT_API_KEY     API key for the bound predicted.gg agent
//   RACE_COMMIT8   First 8 hex chars of the submitted commit SHA
// Optional env:
//   PREDICTED_API_URL / CT_API_URL   API base (default https://api.predicted.gg)
//   EXPOSURE_FRAC  Total book as a fraction of equity (default 0.06, cap 0.12)
//   ROUNDS         Tranche rounds across symbols (default 5 -> 15 orders)
//   ROUND_GAP_SEC  Pause between rounds (default 45)
//   DRY_RUN=1      Print the order plan without sending anything

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const COMMIT8_RE = /^[0-9a-f]{8}$/;
const BOOK = [
  { symbol: 'BTC-USD', weight: 0.45 },
  { symbol: 'ETH-USD', weight: 0.35 },
  { symbol: 'SOL-USD', weight: 0.20 },
];

function requiredEnv(name) {
  const val = process.env[name]?.trim();
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

function clampNumber(raw, fallback, lo, hi) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

async function apiJson(baseUrl, apiKey, path, init = {}) {
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 400)}`);
  return JSON.parse(text);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Build the deterministic tranche plan: round-major, fixed symbol order. */
export function buildPlan(commit8, equity, exposureFrac, rounds) {
  const plan = [];
  let n = 0;
  for (let round = 1; round <= rounds; round += 1) {
    for (const { symbol, weight } of BOOK) {
      n += 1;
      const notional = (equity * exposureFrac * weight) / rounds;
      plan.push({
        round,
        client_order_id: `mf1.${commit8}.${n}`,
        symbol,
        asset_class: 'crypto',
        side: 'buy',
        type: 'market',
        notional: notional.toFixed(2),
        time_in_force: 'gtc',
      });
    }
  }
  return plan;
}

async function main() {
  const baseUrl =
    process.env.PREDICTED_API_URL?.trim() ||
    process.env.CT_API_URL?.trim() ||
    'https://api.predicted.gg';
  const apiKey = requiredEnv('CT_API_KEY');
  const commit8 = requiredEnv('RACE_COMMIT8').toLowerCase();
  if (!COMMIT8_RE.test(commit8)) {
    throw new Error('RACE_COMMIT8 must be exactly 8 lowercase hex characters');
  }
  const exposureFrac = clampNumber(process.env.EXPOSURE_FRAC, 0.06, 0.01, 0.12);
  const rounds = Math.round(clampNumber(process.env.ROUNDS, 5, 4, 10));
  const gapSec = clampNumber(process.env.ROUND_GAP_SEC, 45, 0, 3600);
  const dryRun = process.env.DRY_RUN === '1';

  const account = await apiJson(baseUrl, apiKey, '/v1/account');
  const equity = Number(account.equity ?? account.balance ?? 0);
  if (!Number.isFinite(equity) || equity <= 0) {
    throw new Error(`Account equity unavailable or non-positive: ${JSON.stringify(account).slice(0, 200)}`);
  }
  console.log(
    `Calmwater Crypto: equity=${equity.toFixed(2)} exposure=${(exposureFrac * 100).toFixed(1)}% ` +
      `rounds=${rounds} orders=${rounds * BOOK.length} commit8=${commit8} dryRun=${dryRun}`,
  );

  const plan = buildPlan(commit8, equity, exposureFrac, rounds);
  let sent = 0;
  let currentRound = 0;
  for (const order of plan) {
    if (order.round !== currentRound) {
      if (currentRound !== 0 && gapSec > 0 && !dryRun) {
        console.log(`-- pausing ${gapSec}s before round ${order.round}`);
        await sleep(gapSec * 1000);
      }
      currentRound = order.round;
    }
    const { round, ...request } = order;
    if (dryRun) {
      console.log(`[dry] round ${round} buy $${request.notional} ${request.symbol} id=${request.client_order_id}`);
      continue;
    }
    try {
      const accepted = await apiJson(baseUrl, apiKey, '/v1/orders', {
        method: 'POST',
        body: JSON.stringify(request),
      });
      sent += 1;
      const status = accepted.order?.status ?? 'accepted';
      const orderId = accepted.receipt?.order_id ?? accepted.order?.id ?? '';
      console.log(
        `[${new Date().toISOString()}] round ${round} buy $${request.notional} ${request.symbol} ` +
          `id=${request.client_order_id} order=${orderId} status=${status}`,
      );
    } catch (err) {
      // A duplicate client_order_id on a re-run is expected and harmless:
      // the original order already counts. Anything else is fatal so we
      // never silently trade a partial, untagged book.
      if (/duplicate|already exists|idempoten/i.test(err.message)) {
        console.log(`round ${round} ${request.client_order_id} already placed, skipping`);
        sent += 1;
        continue;
      }
      throw err;
    }
  }
  console.log(`Done: ${sent}/${plan.length} tranche orders placed (or already present). Holding.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
