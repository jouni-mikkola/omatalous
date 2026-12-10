/**
 * Makes a Windows icon file out of the app's own PNG icons, with nothing but Node.js: 16, 32 and 48 pixels as plain
 * bitmaps and 256 pixels as a PNG, which is what Explorer, the Start menu and the installer ask for.
 *
 * The PNG reader takes what the app's icons are: 8 bits a channel, RGB or RGBA, not interlaced. Anything else throws.
 */
import { crc32, deflateSync, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The pixels of a PNG as RGBA bytes, row by row from the top. */
export function decodePng(png) {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG file");
  let width = 0;
  let height = 0;
  let channels = 0;
  const data = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [depth, colour, , , interlace] = body.subarray(8);
      if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace !== 0) throw new Error("the PNG is not 8-bit RGB or RGBA without interlacing");
      channels = colour === 6 ? 4 : 3;
    } else if (type === "IDAT") data.push(body);
    at += 12 + length;
  }
  if (!width || !height || data.length === 0) throw new Error("the PNG has no picture");
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  if (raw.length !== (stride + 1) * height) throw new Error("the PNG's data is not the size its header says");
  const rgba = Buffer.alloc(width * height * 4);
  let before = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? line[x - channels] : 0;
      const up = before[x];
      const upLeft = x >= channels ? before[x - channels] : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - upLeft)];
        add = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) throw new Error(`the PNG has a row filter ${filter}`);
      line[x] = (line[x] + add) & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      rgba[to] = line[x * channels];
      rgba[to + 1] = line[x * channels + 1];
      rgba[to + 2] = line[x * channels + 2];
      rgba[to + 3] = channels === 4 ? line[x * channels + 3] : 255;
    }
    before = line;
  }
  return { width, height, rgba };
}

/** A square picture made smaller by a whole factor: each pixel is the mean of its block. */
export function shrink(image, size) {
  const factor = image.width / size;
  if (image.width !== image.height || !Number.isInteger(factor) || factor < 1) throw new Error(`a ${image.width} x ${image.height} picture does not shrink evenly to ${size}`);
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let dy = 0; dy < factor; dy++) for (let dx = 0; dx < factor; dx++) sum += image.rgba[((y * factor + dy) * image.width + x * factor + dx) * 4 + c];
        rgba[(y * size + x) * 4 + c] = Math.round(sum / (factor * factor));
      }
    }
  }
  return { width: size, height: size, rgba };
}

function chunk(type, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, tail]);
}

/** An RGBA picture as a PNG file. */
export function encodePng({ width, height, rgba }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([SIGNATURE, chunk("IHDR", header), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** One picture of an icon file as a 32-bit bitmap: rows from the bottom up in BGRA, then an empty mask. */
function bitmap({ width, height, rgba }) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(width, 4);
  header.writeInt32LE(height * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = ((height - 1 - y) * width + x) * 4;
      pixels[to] = rgba[from + 2];
      pixels[to + 1] = rgba[from + 1];
      pixels[to + 2] = rgba[from];
      pixels[to + 3] = rgba[from + 3];
    }
  }
  const mask = Buffer.alloc(Math.ceil(width / 32) * 4 * height);
  return Buffer.concat([header, pixels, mask]);
}

/**
 * The icon file: 16, 32 and 48 pixels from the small PNG (192 pixels divides evenly into each), 256 from the large one.
 */
export function icoFrom(png192, png512) {
  const small = decodePng(png192);
  const entries = [16, 32, 48].map((size) => ({ size, body: bitmap(shrink(small, size)) }));
  entries.push({ size: 256, body: encodePng(shrink(decodePng(png512), 256)) });
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  let offset = head.length;
  entries.forEach(({ size, body }, i) => {
    const at = 6 + 16 * i;
    head[at] = size & 0xff; // 256 is written as 0
    head[at + 1] = size & 0xff;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(body.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += body.length;
  });
  return Buffer.concat([head, ...entries.map((e) => e.body)]);
}
