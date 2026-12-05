// A small PNG writer for what the browser's canvas cannot write: 16-bit greyscale (a height map that does not step
// when it displaces), and 8-bit RGBA whose alpha is data rather than transparency (Unity's smoothness): a canvas
// stores its pixels premultiplied by alpha, so a pixel with alpha 0 loses its colour, and one with little alpha loses
// most of its precision. Written from the W3C PNG specification (second edition, 2003: the signature, IHDR, IDAT
// holding the zlib stream of the filtered rows, IEND; each chunk's CRC-32 over its type and data; the Paeth filter,
// section 9.4) with no library: the zlib stream comes from the platform's CompressionStream('deflate'), in browsers
// and in Node alike. Pure apart from that; tested in test/png.test.ts.

// CRC-32 as the PNG and zip specifications define it (polynomial 0xedb88320, reflected).
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(d: Uint8Array, seed = 0): number { let c = ~seed >>> 0; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** An image to write: `channels` 1 (grey), 2 (grey and alpha), 3 (RGB) or 4 (RGBA), `depth` 8 or 16 bits a sample,
 * rows top first, samples interleaved; 16-bit samples in a Uint16Array (0..65535). */
export interface PngImage { width: number; height: number; channels: 1 | 2 | 3 | 4; depth: 8 | 16; data: Uint8Array | Uint16Array }

const COLOUR_TYPE = { 1: 0, 2: 4, 3: 2, 4: 6 } as const;

/** The zlib (RFC 1950) stream of `bytes`. */
export async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The PNG file for `img`. */
export async function encodePng(img: PngImage): Promise<Uint8Array> {
  const { width: w, height: h, channels, depth } = img;
  if (img.data.length !== w * h * channels) throw new Error(`PNG data is ${img.data.length} samples, not ${w * h * channels}`);
  const bpp = (channels * depth) / 8, stride = w * bpp;
  // (the samples as bytes, 16-bit ones big-endian as PNG stores them)
  let raw: Uint8Array;
  if (depth === 16) {
    raw = new Uint8Array(w * h * channels * 2);
    const d = img.data;
    for (let i = 0; i < d.length; i++) { raw[2 * i] = d[i] >>> 8; raw[2 * i + 1] = d[i] & 255; }
  } else raw = img.data instanceof Uint8Array ? img.data : Uint8Array.from(img.data);
  // (every row Paeth-filtered: the difference from a predictor chosen from left, up and up-left, which suits smooth
  // maps; filter type 4 in the row's first byte)
  const rows = new Uint8Array(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const o = y * (stride + 1), r = y * stride;
    rows[o] = 4;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? raw[r + x - bpp] : 0, b = y ? raw[r - stride + x] : 0, c = x >= bpp && y ? raw[r - stride + x - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      rows[o + 1 + x] = (raw[r + x] - pred) & 255;
    }
  }
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h);
  ihdr[8] = depth; ihdr[9] = COLOUR_TYPE[channels]; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', await deflate(rows)), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// (a chunk: its length, type, data and the CRC of type and data)
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
