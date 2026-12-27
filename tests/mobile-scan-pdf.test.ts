import { describe, expect, it } from "vitest";
import { jpegsToPdfBytes } from "../apps/mobile/src/components/scan-pdf-bytes";

/** The least of a JPEG the PDF writer reads: a start marker and a frame header. */
function jpeg(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x03,
    0x00,
    0x00,
  ]);
}

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

describe("scan PDF", () => {
  it("puts each scanned page on its own page, in order", () => {
    const pdf = text(jpegsToPdfBytes([jpeg(1700, 2200), jpeg(2200, 1700)]));
    expect(pdf).toContain("/Kids [3 0 R 6 0 R] /Count 2");
    expect(pdf.indexOf("/Width 1700 /Height 2200")).toBeGreaterThan(0);
    expect(pdf.indexOf("/Width 2200 /Height 1700")).toBeGreaterThan(
      pdf.indexOf("/Width 1700 /Height 2200"),
    );
  });

  it("points every cross-reference entry at its object", () => {
    for (const count of [1, 3]) {
      const pdf = text(jpegsToPdfBytes(Array.from({ length: count }, () => jpeg(800, 1000))));
      const start = Number(/startxref\n(\d+)/.exec(pdf)![1]);
      const entries = pdf.slice(start).match(/^\d{10} 00000 n /gm)!;
      expect(entries).toHaveLength(2 + count * 3);
      entries.forEach((entry, i) => {
        const offset = Number(entry.slice(0, 10));
        expect(pdf.slice(offset).startsWith(`${i + 1} 0 obj\n`)).toBe(true);
      });
    }
  });

  it("refuses an empty document", () => {
    expect(() => jpegsToPdfBytes([])).toThrow();
  });
});
