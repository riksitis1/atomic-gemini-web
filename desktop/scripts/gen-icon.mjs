import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(width, height, rgba) {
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
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function distSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2));
  const dx = px - (ax + t * vx);
  const dy = py - (ay + t * vy);
  return Math.hypot(dx, dy);
}

function renderForgeIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.43;
  const corner = size * 0.14;
  const strokeW = size * 0.055;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      // Rounded-box SDF
      const qx = Math.abs(px - cx) - (r - corner);
      const qy = Math.abs(py - cy) - (r - corner);
      const sdf = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner;

      const idx = (y * size + x) * 4;
      if (sdf > 1) {
        buf[idx + 3] = 0;
        continue;
      }

      const aa = Math.max(0, Math.min(1, 0.5 - sdf));
      const t = ((px / size) + (py / size)) * 0.5;
      let R = Math.round(14 + t * 14);
      let G = Math.round(18 + t * 18);
      let B = Math.round(30 + t * 28);

      // Subtle glowing border
      if (sdf > -size * 0.025) {
        R = Math.round(R * 0.4 + 56 * 0.6);
        G = Math.round(G * 0.4 + 189 * 0.6);
        B = Math.round(B * 0.4 + 248 * 0.6);
      }

      // Draw "< / >" code glyph in cyan -> indigo gradient
      const dLeft1 = distSegment(px, py, size * 0.36, size * 0.34, size * 0.22, size * 0.50);
      const dLeft2 = distSegment(px, py, size * 0.22, size * 0.50, size * 0.36, size * 0.66);
      const dSlash = distSegment(px, py, size * 0.55, size * 0.30, size * 0.45, size * 0.70);
      const dRight1 = distSegment(px, py, size * 0.64, size * 0.34, size * 0.78, size * 0.50);
      const dRight2 = distSegment(px, py, size * 0.78, size * 0.50, size * 0.64, size * 0.66);

      const dGlyph = Math.min(dLeft1, dLeft2, dSlash, dRight1, dRight2);
      if (dGlyph < strokeW * 0.55) {
        const gAlpha = Math.max(0, Math.min(1, (strokeW * 0.55 - dGlyph) * 1.2));
        const gx = px / size;
        const gR = Math.round(56 + gx * (129 - 56));
        const gG = Math.round(189 + gx * (140 - 189));
        const gB = Math.round(248);
        R = Math.round(R * (1 - gAlpha) + gR * gAlpha);
        G = Math.round(G * (1 - gAlpha) + gG * gAlpha);
        B = Math.round(B * (1 - gAlpha) + gB * gAlpha);
      }

      buf[idx] = R;
      buf[idx + 1] = G;
      buf[idx + 2] = B;
      buf[idx + 3] = Math.round(aa * 255);
    }
  }
  return encodePng(size, size, buf);
}

function buildIco(pngBuffers, sizes) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(pngBuffers.length, 4);

  let offset = 6 + pngBuffers.length * 16;
  const entries = [];
  for (let i = 0; i < pngBuffers.length; i++) {
    const s = sizes[i];
    const png = pngBuffers[i];
    const entry = Buffer.alloc(16);
    entry[0] = s >= 256 ? 0 : s;
    entry[1] = s >= 256 ? 0 : s;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...entries, ...pngBuffers]);
}

const outDir = path.resolve(process.cwd(), 'build');
fs.mkdirSync(outDir, { recursive: true });

const sizes = [256, 64, 48, 32, 16];
const pngs = sizes.map((s) => renderForgeIcon(s));

fs.writeFileSync(path.join(outDir, 'icon.png'), pngs[0]);
fs.writeFileSync(path.join(outDir, 'icon.ico'), buildIco(pngs, sizes));
console.log('Generated build/icon.png and build/icon.ico');
