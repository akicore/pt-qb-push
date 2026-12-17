/**
 * 纯 Node 生成清晰抗锯齿 PNG 图标（16 / 32 / 48 / 128），无需外部原生图像处理依赖。
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const ICONS_DIR = path.join(ROOT, "public", "icons");
fs.mkdirSync(ICONS_DIR, { recursive: true });

// CRC32 table for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4; // 4x4 SSAA for super crisp edges

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0,
        gAcc = 0,
        bAcc = 0,
        aAcc = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = ((x + (sx + 0.5) / samples) / size) * 2 - 1; // [-1, 1]
          const v = ((y + (sy + 0.5) / samples) / size) * 2 - 1;

          // Rounded square badge
          const dBg = sdRoundedBox(u, v, 0.92, 0.92, 0.36);
          if (dBg > 0) continue;

          // Diagonal blue -> indigo gradient
          const t = Math.max(0, Math.min(1, (u + v + 2) / 4));
          let r = 37 + (79 - 37) * t;
          let g = 99 + (70 - 99) * t;
          let b = 235 + (229 - 235) * t;

          // Subtle top-left highlight
          const gloss = Math.max(0, 1 - Math.hypot(u + 0.45, v + 0.55) * 1.1) * 28;
          r = Math.min(255, r + gloss);
          g = Math.min(255, g + gloss);
          b = Math.min(255, b + gloss);

          // Crisp white download-push icon (shaft + chevron + tray bar)
          const stroke = 0.115;
          const dShaft = sdSegment(u, v, 0, -0.46, 0, 0.16) - stroke;
          const dLeft = sdSegment(u, v, -0.34, -0.08, 0, 0.24) - stroke;
          const dRight = sdSegment(u, v, 0.34, -0.08, 0, 0.24) - stroke;
          const dTray = sdSegment(u, v, -0.44, 0.52, 0.44, 0.52) - stroke * 0.95;

          const dGlyph = Math.min(dShaft, dLeft, dRight, dTray);
          if (dGlyph < 0) {
            r = 255;
            g = 255;
            b = 255;
          }

          rAcc += r;
          gAcc += g;
          bAcc += b;
          aAcc += 255;
        }
      }

      const n = samples * samples;
      const idx = (y * size + x) * 4;
      if (aAcc > 0) {
        rgba[idx] = Math.round(rAcc / (aAcc / 255));
        rgba[idx + 1] = Math.round(gAcc / (aAcc / 255));
        rgba[idx + 2] = Math.round(bAcc / (aAcc / 255));
        rgba[idx + 3] = Math.round(aAcc / n);
      }
    }
  }

  return encodePNG(size, size, rgba);
}

for (const size of [16, 32, 48, 128]) {
  const outPath = path.join(ICONS_DIR, `${size}.png`);
  fs.writeFileSync(outPath, renderIcon(size));
  console.log(`[icons] Generated ${path.relative(ROOT, outPath)}`);
}
