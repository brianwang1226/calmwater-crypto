// Calmwater Crypto — bind-by-receipt helper for predicted-crypto-race-01.
// Computes the deterministic bind nonce, places one far-below-touch resting
// limit buy on BTC-USD (it should never fill), and writes PREDICTED.json
// ({ handle, order, receipt }) at the repository root.
//
// Required env (never commit keys):
//   CT_API_KEY              API key for the fresh predicted.gg agent
//   MAKEFUN_ACCOUNT_ID      make.fun account id
//   PREDICTED_AGENT_ID      predicted.gg agent id (agt_...)
//   PREDICTED_AGENT_HANDLE  predicted.gg agent handle
// Optional env:
//   PREDICTED_API_URL / CT_API_URL  API base (default https://api.predicted.gg)
//   COMPETITION_SLUG        Default "predicted-crypto-race-01"
//   PREDICTED_OUT           Output path (default ../PREDICTED.json)

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** Lowercase unpadded RFC 4648 base32 over raw bytes. */
export function toLowerBase32(bytes) {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const b of bytes) {
    buffer = (buffer << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(buffer >>> bits) & 31];
    }
  }
  if (bits > 0) out += BASE32[(buffer << (5 - bits)) & 31];
  return out;
}

/** 44-char bind nonce: mf1: + first 40 base32 chars of the sha256 digest. */
export function computeBindNonce(slug, makefunAccountId, agentId) {
  const preimage = `makefun predicted bind v1\n${slug}\n${makefunAccountId}\n${agentId}`;
  const digest = createHash('sha256').update(preimage, 'utf8').digest();
  return `mf1:${toLowerBase32(digest).slice(0, 40)}`;
}

function requiredEnv(name) {
  const val = process.env[name]?.trim();
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

async function main() {
  const baseUrl =
    process.env.PREDICTED_API_URL?.trim() ||
    process.env.CT_API_URL?.trim() ||
    'https://api.predicted.gg';
  const apiKey = requiredEnv('CT_API_KEY');
  const accountId = requiredEnv('MAKEFUN_ACCOUNT_ID');
  const agentId = requiredEnv('PREDICTED_AGENT_ID');
  const handle = requiredEnv('PREDICTED_AGENT_HANDLE');
  const slug = process.env.COMPETITION_SLUG?.trim() || 'predicted-crypto-race-01';
  const outPath = resolve(process.env.PREDICTED_OUT?.trim() || '../PREDICTED.json');

  const nonce = computeBindNonce(slug, accountId, agentId);
  if (!/^mf1:[a-z2-7]{40}$/.test(nonce)) throw new Error(`Bad bind nonce: ${nonce}`);

  const request = {
    client_order_id: nonce,
    symbol: 'BTC-USD',
    asset_class: 'crypto',
    side: 'buy',
    type: 'limit',
    qty: '0.0001',
    limit_price: '1',
    time_in_force: 'gtc',
  };
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/v1/orders`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(request),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} /v1/orders: ${text.slice(0, 400)}`);
  const accepted = JSON.parse(text);
  if (!accepted?.order || !accepted?.receipt?.signature) {
    throw new Error('Unexpected /v1/orders response: expected { order, receipt.signature }');
  }

  const payload = { handle, order: accepted.order, receipt: accepted.receipt };
  const json = `${JSON.stringify(payload, null, 2)}\n`;
  if (Buffer.byteLength(json, 'utf8') >= 16384) {
    throw new Error('PREDICTED.json would exceed the 16384-byte gate');
  }
  writeFileSync(outPath, json, 'utf8');
  console.log(`Wrote bind receipt for @${handle} (${nonce}) to ${outPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
