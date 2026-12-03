// Generates placeholder app icons as real PNG files with zero dependencies
// (raw pixel buffer -> zlib deflate -> hand-assembled PNG chunks). PNG
// encoder adapted from the workout PWA; the mark is a progress ring.
// Swap for real artwork later; regenerate with `npm run icons`.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(__dirname, '..', 'icons');

// Mirrors dark-theme tokens in css/tokens.css (a Node script can't read CSS
// variables). Keep in sync: BG = --bg, FG = --accent, TRACK = --border.
const BG = [0x0f, 0x17, 0x2a];
const FG = [0x38, 0xbd, 0xf8];
const TRACK = [0x33, 0x41, 0x55];

const ARC_FRACTION = 0.7; // how much of the ring is "filled"
const SUPERSAMPLE = 4;    // 4x4 samples per pixel for smooth edges

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

// Colour of one sample point: background, ring track, or filled arc.
function sampleColor(x, y, cx, cy, outerR, innerR) {
  const dx = x - cx;
  const dy = y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 > outerR * outerR || d2 < innerR * innerR) return BG;
  // Angle from 12 o'clock, clockwise (screen y points down).
  let a = Math.atan2(dx, -dy);
  if (a < 0) a += Math.PI * 2;
  return a <= ARC_FRACTION * Math.PI * 2 ? FG : TRACK;
}

// Opaque, full-bleed square (iOS and Android apply their own corner mask).
// `padFrac` insets the mark; maskable icons use more to stay in the safe zone.
function drawRing(size, padFrac) {
  const pixels = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const outerR = (size * (1 - padFrac * 2)) / 2;
  const innerR = outerR * 0.74;
  const n = SUPERSAMPLE;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < n; sy++) {
        for (let sx = 0; sx < n; sx++) {
          const [cr, cg, cb] = sampleColor(x + (sx + 0.5) / n, y + (sy + 0.5) / n, cx, cy, outerR, innerR);
          r += cr; g += cg; b += cb;
        }
      }
      const idx = (y * size + x) * 4;
      const samples = n * n;
      pixels[idx] = Math.round(r / samples);
      pixels[idx + 1] = Math.round(g / samples);
      pixels[idx + 2] = Math.round(b / samples);
      pixels[idx + 3] = 255;
    }
  }
  return pixels;
}

function encodePNG(size, pixels) {
  // Raw scanlines need a filter-type byte (0 = none) prepended per row.
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function generate(name, size, padFrac) {
  const png = encodePNG(size, drawRing(size, padFrac));
  writeFileSync(join(OUT_DIR, name), png);
  console.log(`wrote icons/${name} (${size}x${size}, ${png.length} bytes)`);
}

mkdirSync(OUT_DIR, { recursive: true });
// iOS Home Screen icon: opaque, no transparency, iOS rounds the corners.
generate('apple-touch-icon-180.png', 180, 0.16);
generate('icon-192.png', 192, 0.14);
generate('icon-512.png', 512, 0.14);
// Maskable: the OS may crop to a circle of 80% diameter, so keep the
// mark inside the inner safe zone.
generate('icon-maskable-512.png', 512, 0.24);
