import { describe, expect, it } from "vitest";
import {
  fitPhotoText,
  photoTextHeight,
  photoTextSize,
  photoTextWidth,
  unwrapPhotoText,
} from "../packages/shared/src/photo-text";

const photo = { w: 3024, h: 4032 };
const size = photoTextSize(photo);

function expectOnPhoto(t: { text: string; size: number; pos: { x: number; y: number } }) {
  expect(t.pos.x).toBeGreaterThanOrEqual(0);
  expect(t.pos.y).toBeGreaterThanOrEqual(0);
  expect(t.pos.x + photoTextWidth(t.text, t.size)).toBeLessThanOrEqual(photo.w);
  expect(t.pos.y + photoTextHeight(t.text, t.size)).toBeLessThanOrEqual(photo.h);
}

describe("text on a photo", () => {
  it("is the same size on an upright and a sideways photo", () => {
    expect(size).toBe(151);
    expect(photoTextSize({ w: photo.h, h: photo.w })).toBe(size);
  });

  it("leaves a short label where it was put", () => {
    const pos = { x: 400, y: 900 };
    expect(fitPhotoText({ text: "This is the height", size, pos }, photo)).toEqual({
      text: "This is the height",
      size,
      pos,
    });
  });

  it("moves a label placed near an edge back onto the photo", () => {
    const t = fitPhotoText({ text: "This is the height", size, pos: { x: 2900, y: 4000 } }, photo);
    expect(t).toMatchObject({ text: "This is the height", size });
    expectOnPhoto(t);
  });

  it("wraps a long note at full size, and unwraps it for editing", () => {
    const note = "Replace the cracked drain pan and seal both duct joints before the inspection";
    const t = fitPhotoText({ text: note, size, pos: { x: 400, y: 900 } }, photo);
    expect(t.size).toBe(size);
    expect(t.text.split("\n").length).toBeGreaterThan(1);
    expect(unwrapPhotoText(t.text)).toBe(note);
    expectOnPhoto(t);
  });

  it("shrinks only for what cannot wrap", () => {
    const word = "SN".repeat(20);
    const t = fitPhotoText({ text: word, size, pos: { x: 0, y: 0 } }, photo);
    expect(t.text).toBe(word);
    expect(t.size).toBeLessThan(size);
    expectOnPhoto(t);
    const essay = fitPhotoText({ text: "word ".repeat(400), size, pos: { x: 0, y: 0 } }, photo);
    expectOnPhoto(essay);
  });
});
