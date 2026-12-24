import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';

const output = resolve(process.argv[2] ?? 'assets/avatar.png');
const size = 256;
const raw = Buffer.alloc((size * 4 + 1) * size);

function setPixel(x, y, red, green, blue) {
  const offset = y * (size * 4 + 1) + 1 + x * 4;
  raw[offset] = red;
  raw[offset + 1] = green;
  raw[offset + 2] = blue;
  raw[offset + 3] = 255;
}

for (let y = 0; y < size; y += 1) {
  for (let x = 0; x < size; x += 1) {
    const glow = Math.max(0, 1 - Math.hypot(x - 156, y - 94) / 250);
    setPixel(x, y, Math.round(7 + 10 * glow), Math.round(19 + 38 * glow), Math.round(35 + 55 * glow));
  }
}

function circle(cx, cy, radius, colour) {
  for (let y = Math.max(0, cy - radius); y <= Math.min(size - 1, cy + radius); y += 1) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(size - 1, cx + radius); x += 1) {
      if (Math.hypot(x - cx, y - cy) <= radius) setPixel(x, y, ...colour);
    }
  }
}

function line(x0, y0, x1, y1, width, colour) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let step = 0; step <= steps; step += 1) {
    const x = Math.round(x0 + (x1 - x0) * step / steps);
    const y = Math.round(y0 + (y1 - y0) * step / steps);
    circle(x, y, width, colour);
  }
}

circle(128, 128, 104, [16, 45, 68]);
circle(128, 128, 94, [9, 27, 48]);
const points = [[55, 168], [84, 141], [111, 153], [143, 105], [172, 122], [205, 69]];
for (let index = 1; index < points.length; index += 1) {
  line(...points[index - 1], ...points[index], 4, [55, 214, 174]);
}
for (const [x, y] of points) circle(x, y, 7, [244, 176, 65]);
line(55, 194, 205, 194, 1, [69, 100, 119]);

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}

const header = Buffer.alloc(13);
header.writeUInt32BE(size, 0);
header.writeUInt32BE(size, 4);
header[8] = 8;
header[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, png, { flag: 'wx' });
console.log(`Created original ${size}x${size} avatar: ${output} (${png.length} bytes)`);
