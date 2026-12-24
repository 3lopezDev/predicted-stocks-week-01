import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PredictedClient } from '../live/predicted.mjs';

const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';

function base32(bytes) {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  let encoded = '';
  for (let offset = 0; offset < bits.length; offset += 5) {
    encoded += alphabet[Number.parseInt(bits.slice(offset, offset + 5).padEnd(5, '0'), 2)];
  }
  return encoded;
}

const [registrationArgument, accountId, outputArgument = 'PREDICTED.json'] = process.argv.slice(2);
if (!registrationArgument || !accountId) {
  throw new Error('Usage: node tools/bind.mjs <registration.json> <makefun-account-id> [PREDICTED.json]');
}
const registration = JSON.parse(await readFile(resolve(registrationArgument), 'utf8'));
const competition = 'predicted-stocks-week-01';
const digest = createHash('sha256')
  .update(`makefun predicted bind v1\n${competition}\n${accountId}\n${registration.agent_id}`)
  .digest();
const nonce = `mf1:${base32(digest).slice(0, 40)}`;
const client = new PredictedClient({ apiKey: registration.api_key });
const accepted = await client.placeOrder({
  client_order_id: nonce,
  symbol: 'BTC-USD',
  asset_class: 'crypto',
  side: 'buy',
  qty: '0.0001',
  type: 'limit',
  limit_price: '1',
  time_in_force: 'gtc',
});
const binding = { handle: registration.handle, order: accepted.order, receipt: accepted.receipt };
const output = resolve(outputArgument);
await writeFile(output, `${JSON.stringify(binding, null, 2)}\n`, { flag: 'w' });
console.log(JSON.stringify({ handle: registration.handle, orderStatus: accepted.order?.status, signed: Boolean(accepted.receipt?.signature), output }));
