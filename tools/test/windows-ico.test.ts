import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodePng, encodePng, icoFrom, shrink } from "../windows/ico.mjs";

const icon = (name: string) => readFileSync(join(import.meta.dirname, "../../apps/web/public/icons", name));

describe("the Windows icon file", () => {
  it("holds 16, 32, 48 and 256 pixels of the app's own icon", () => {
    const ico: Buffer = icoFrom(icon("icon-192.png"), icon("icon-512.png"));
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 4]);
    const entries = [0, 1, 2, 3].map((i) => {
      const at = 6 + 16 * i;
      return { size: ico[at] || 256, bits: ico.readUInt16LE(at + 6), length: ico.readUInt32LE(at + 8), offset: ico.readUInt32LE(at + 12) };
    });
    expect(entries.map((e) => e.size)).toEqual([16, 32, 48, 256]);
    expect(entries.every((e) => e.bits === 32)).toBe(true);
    // the pictures lie one after another to the end of the file
    expect(entries[0]?.offset).toBe(6 + 16 * 4);
    for (let i = 1; i < entries.length; i++) expect(entries[i]?.offset).toBe((entries[i - 1]?.offset ?? 0) + (entries[i - 1]?.length ?? 0));
    const last = entries[3] ?? { offset: 0, length: 0 };
    expect(last.offset + last.length).toBe(ico.length);
    // a bitmap of twice the height (picture and mask), and a PNG that reads back as 256 pixels
    const small = entries[0] ?? { offset: 0 };
    expect([ico.readUInt32LE(small.offset), ico.readInt32LE(small.offset + 4), ico.readInt32LE(small.offset + 8)]).toEqual([40, 16, 32]);
    const large = decodePng(ico.subarray(last.offset));
    expect([large.width, large.height]).toEqual([256, 256]);
    // the corner of the icon keeps its colour through the shrinking
    const source = decodePng(icon("icon-512.png"));
    expect([...large.rgba.subarray(0, 4)]).toEqual([...source.rgba.subarray(0, 4)]);
  });

  it("reads back what it wrote, and shrinks by the mean of each block", () => {
    const rgba = Buffer.from([0, 0, 0, 255, 100, 0, 0, 255, 0, 200, 0, 255, 100, 200, 40, 255]);
    const back = decodePng(encodePng({ width: 2, height: 2, rgba }));
    expect([...back.rgba]).toEqual([...rgba]);
    expect([...shrink(back, 1).rgba]).toEqual([50, 100, 10, 255]);
    expect(() => shrink({ width: 192, height: 192, rgba: Buffer.alloc(0) }, 100)).toThrow(/does not shrink evenly/);
    expect(() => decodePng(Buffer.from("not a picture"))).toThrow(/not a PNG/);
  });
});
