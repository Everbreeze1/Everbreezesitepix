import { describe, expect, it } from "vitest";
import { readLevel } from "../apps/mobile/src/lib/camera-level";

const G = 9.81;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Gravity for a phone rolled clockwise by `roll`, its camera tipped down by `pitch`. */
function gravity(roll: number, pitch = 0, sign = 1): [number, number, number] {
  const inPlane = G * Math.cos(rad(pitch)) * sign;
  return [-Math.sin(rad(roll)) * inPlane, Math.cos(rad(roll)) * inPlane, G * Math.sin(rad(pitch))];
}

describe("camera level", () => {
  // One platform's sign convention and the other's.
  for (const sign of [1, -1]) {
    describe(`gravity sign ${sign}`, () => {
      it("is level when upright, upside down and sideways", () => {
        for (const roll of [0, 90, 180, 270]) {
          const reading = readLevel(...gravity(roll, 0, sign));
          expect(reading.angle).toBeCloseTo(0);
          expect(reading.level).toBe(true);
        }
      });

      it("turns the bar against the roll, smoothly through level", () => {
        for (const base of [0, 90, 270]) {
          for (const tilt of [-30, -5, -1, 1, 5, 30]) {
            const reading = readLevel(...gravity(base + tilt, 0, sign));
            expect(reading.angle).toBeCloseTo(-tilt);
            expect(reading.level).toBe(Math.abs(tilt) < 2);
          }
        }
      });

      it("still reads roll with the camera pointed down at the floor", () => {
        expect(readLevel(...gravity(12, 60, sign)).angle).toBeCloseTo(-12);
        expect(readLevel(...gravity(0, 60, sign)).level).toBe(true);
      });
    });
  }

  it("holds still when lying almost flat, green only when truly flat", () => {
    expect(readLevel(...gravity(40, 85))).toEqual({ angle: 0, level: false, flat: true });
    expect(readLevel(...gravity(40, 89))).toEqual({ angle: 0, level: true, flat: true });
  });

  it("does not claim level before the first reading", () => {
    expect(readLevel(0, 0, 0).level).toBe(false);
  });
});
