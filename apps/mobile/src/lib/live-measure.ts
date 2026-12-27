import type { ComponentType, Ref } from "react";
import type { ViewProps } from "react-native";
import { requireNativeView, requireOptionalNativeModule } from "expo";
import {
  decodeMillimetres,
  type MeasuredLine,
  type MeasuredPhoto,
} from "@/components/annotator/depth";

/**
 * The live Measure camera (`modules/everlumen-measure`): a ruler on the live
 * picture, using the iPhone's depth sensor.
 *
 * Optional, because a JavaScript update can land on an installed build made
 * before the native half existed, and Android has none.
 */

export type LiveMeasureState = {
  /** What the camera can do right now; the words for each are in `LiveMeasureBar`. */
  state: "starting" | "moving" | "dim" | "ready" | "tooFar" | "noReading" | "failed";
  /** A first point is down and waiting for the second. */
  pending: boolean;
  /** Finished measurements on the picture. */
  count: number;
};

export const START_STATE: LiveMeasureState = { state: "starting", pending: false, count: 0 };

export type MeasuredShot = {
  uri: string;
  width: number;
  height: number;
  lines: MeasuredLine[];
  /** Measurements with an end outside the picture, which could not be drawn. */
  missed: number;
  depth?: {
    cols: number;
    rows: number;
    fx: number;
    fy: number;
    cx: number;
    cy: number;
    data: string;
  };
};

export type LiveMeasureHandle = {
  addPoint(): Promise<void>;
  undo(): Promise<void>;
  capture(): Promise<MeasuredShot>;
};

type LiveMeasureProps = ViewProps & {
  ref?: Ref<LiveMeasureHandle>;
  active: boolean;
  onMeasureState: (event: { nativeEvent: LiveMeasureState }) => void;
};

const native = requireOptionalNativeModule<{ isSupported(): boolean }>("EverlumenMeasure");

export const LiveMeasureView: ComponentType<LiveMeasureProps> | null = native
  ? requireNativeView<LiveMeasureProps>("EverlumenMeasure")
  : null;

let supported: boolean | null = null;

/** This build has the live ruler and this phone has the sensor for it. */
export function supportsLiveMeasure(): boolean {
  supported ??= native?.isSupported() ?? false;
  return supported;
}

export function readMeasuredShot(shot: MeasuredShot): MeasuredPhoto {
  if (!shot.depth) return { lines: shot.lines, depth: null };
  const { data, ...grid } = shot.depth;
  return {
    lines: shot.lines,
    depth: { ...grid, width: shot.width, height: shot.height, mm: decodeMillimetres(data) },
  };
}
