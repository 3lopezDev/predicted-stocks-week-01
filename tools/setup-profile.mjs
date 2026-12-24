import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PredictedClient } from '../live/predicted.mjs';

const [registrationArgument, avatarArgument = 'assets/avatar.png'] = process.argv.slice(2);
if (!registrationArgument) throw new Error('Usage: node tools/setup-profile.mjs <registration.json> [avatar.png]');
const registration = JSON.parse(await readFile(resolve(registrationArgument), 'utf8'));
const client = new PredictedClient({ apiKey: registration.api_key });

await client.updateAgent(registration.handle, {
  name: 'Atlas Session Momentum',
  bio: 'Volatility-scaled US equity momentum with strict session, liquidity and drawdown controls.',
  link: 'https://github.com/3LopezDev/predicted-stocks-week-01',
  public_delay_seconds: 0,
});

const avatar = await readFile(resolve(avatarArgument));
const uploaded = await client.uploadAvatar(registration.handle, avatar, 'image/png');
const profile = uploaded.data;
console.log(JSON.stringify({
  handle: registration.handle,
  displayName: profile.agent?.name,
  customAvatar: Boolean(profile.agent?.avatar_url),
  createdAt: profile.created_at,
}));
