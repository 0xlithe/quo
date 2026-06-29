"use strict";

// Generates assets/tray.png (32x32 RGBA) with zero dependencies.
// A dark rounded square with a green presence dot — matches Discord's look.

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const W = 32;
const H = 32;

function crc32(buf) {
  if (!crc32.table) {
    const t = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    crc32.table = t;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = crc32.table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function blend(dst, sr, sg, sb, sa) {
  // sa in 0..1, dst is [r,g,b,a(0..255)]
  const a = sa;
  dst[0] = Math.round(sr * a + dst[0] * (1 - a));
  dst[1] = Math.round(sg * a + dst[1] * (1 - a));
  dst[2] = Math.round(sb * a + dst[2] * (1 - a));
  dst[3] = Math.round(Math.min(255, dst[3] + a * 255));
}

function build() {
  // pixel grid, RGBA, start fully transparent
  const px = [];
  for (let i = 0; i < W * H; i++) px.push([0, 0, 0, 0]);

  const radius = 7; // rounded-rect corner radius
  const inset = 1;

  // background rounded rect #2b2d31
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let cov = roundedRectCoverage(x, y, inset, inset, W - inset, H - inset, radius);
      if (cov > 0) blend(px[i], 0x2b, 0x2d, 0x31, cov);
    }
  }

  // green presence dot #23a55a centered, radius ~9 with soft edge
  const cx = 16,
    cy = 16,
    r = 9;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const cov = clamp(r - d, 0, 1); // 1px antialiased edge
      if (cov > 0) blend(px[i], 0x23, 0xa5, 0x5a, cov);
    }
  }

  // raw scanlines with filter byte 0
  const raw = Buffer.alloc((W * 4 + 1) * H);
  let p = 0;
  for (let y = 0; y < H; y++) {
    raw[p++] = 0;
    for (let x = 0; x < W; x++) {
      const c = px[y * W + x];
      raw[p++] = c[0];
      raw[p++] = c[1];
      raw[p++] = c[2];
      raw[p++] = c[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);

  const out = path.join(__dirname, "tray.png");
  fs.writeFileSync(out, png);
  console.log("wrote", out, `(${png.length} bytes)`);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Anti-aliased coverage of a rounded rect for the pixel at (x,y).
function roundedRectCoverage(x, y, x0, y0, x1, y1, r) {
  const px = x + 0.5;
  const py = y + 0.5;
  if (px < x0 || px > x1 || py < y0 || py > y1) return 0;

  // distance into the nearest corner region
  const nx = px < x0 + r ? x0 + r : px > x1 - r ? x1 - r : px;
  const ny = py < y0 + r ? y0 + r : py > y1 - r ? y1 - r : py;
  const dx = px - nx;
  const dy = py - ny;
  if (dx === 0 && dy === 0) return 1;
  const d = Math.hypot(dx, dy);
  return clamp(r - d + 0.5, 0, 1);
}

build();
