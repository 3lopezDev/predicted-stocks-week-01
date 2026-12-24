import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const source = process.env.PREDICTED_SOURCE ?? '/bot/PREDICTED.json';
const destination = process.env.PREDICTED_OUTPUT ?? '/output/PREDICTED.json';
const bytes = await readFile(source);

if (bytes.length < 2 || bytes.length > 16_384) {
  throw new Error(`PREDICTED.json has an invalid size: ${bytes.length}`);
}

const binding = JSON.parse(bytes.toString('utf8')) as {
  handle?: unknown;
  order?: { client_order_id?: unknown; asset_class?: unknown };
  receipt?: { agent_id?: unknown; signature?: unknown };
};

if (typeof binding.handle !== 'string' || binding.handle.length === 0) {
  throw new Error('The binding must name its predicted.gg handle');
}
if (typeof binding.receipt?.agent_id !== 'string' || typeof binding.receipt.signature !== 'string') {
  throw new Error('The binding must contain an agent id and signed receipt');
}
if (binding.order?.asset_class !== 'crypto') {
  throw new Error('The non-filling bind order must belong to the crypto asset class');
}
if (typeof binding.order.client_order_id !== 'string' || !/^mf1:[a-z2-7]{40}$/.test(binding.order.client_order_id)) {
  throw new Error('The bind nonce does not have the required format');
}

await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, bytes, { flag: 'w' });
console.log(`Copied the verified ${bytes.length}-byte binding receipt.`);
