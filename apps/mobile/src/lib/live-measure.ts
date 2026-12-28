import { useEffect, useState, type ComponentType, type Ref } from "react";
import { Platform, type ViewProps } from "react-native";
import { requireNativeView, requireOptionalNativeModule } from "expo";
import {
  decodeMillimetres,
  type MeasuredLine,
  type MeasuredPhoto,
} from "@/components/annotator/depth";

/**
 * The live Measure camera (`modules/everlumen-measure`): a ruler on the live
 * picture. iPhones use their depth sensor. Android phones have none, so Google's
 * ARCore works distance out from the camera and every size is an estimate.
 *
 * Optional, because a JavaScript update can land on an installed build made
 * before the native half existed.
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
  /** The lengths are estimates (Android). */
  estimate?: boolean;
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

const native = requireOptionalNativeModule<{
  isSupported(): boolean;
  /** Android only: ARCore cannot answer at once. */
  checkSupport?(): Promise<"yes" | "maybe" | "no">;
}>("EverlumenMeasure");

/** Sizes on this phone are estimates, and say so. */
export const MEASURE_IS_ESTIMATE = Platform.OS === "android";

export const LiveMeasureView: ComponentType<LiveMeasureProps> | null = native
  ? requireNativeView<LiveMeasureProps>("EverlumenMeasure")
  : null;

let supported: boolean | null = null;

/**
 * This build has the live ruler and this phone can use it. On Android it is
 * false until `useLiveMeasure` has heard back from ARCore.
 */
export function supportsLiveMeasure(): boolean {
  supported ??= native?.isSupported() ?? false;
  return supported;
}

let checking: Promise<boolean> | null = null;

/** `supportsLiveMeasure`, for a screen: asks ARCore on Android and redraws. */
export function useLiveMeasure(): boolean {
  const [ready, setReady] = useState(supportsLiveMeasure);
  useEffect(() => {
    if (!MEASURE_IS_ESTIMATE || !native?.checkSupport) return;
    let cancelled = false;
    // "maybe" can measure once Google's part is installed, which opening
    // Measure asks for.
    checking ??= native.checkSupport().then(
      (answer) => answer !== "no",
      () => false,
    );
    void checking.then((can) => {
      supported = can;
      if (!cancelled) setReady(can);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return ready;
}

export function readMeasuredShot(shot: MeasuredShot): MeasuredPhoto {
  const { estimate } = shot;
  if (!shot.depth) return { lines: shot.lines, depth: null, estimate };
  const { data, ...grid } = shot.depth;
  return {
    lines: shot.lines,
    estimate,
    depth: {
      ...grid,
      width: shot.width,
      height: shot.height,
      mm: decodeMillimetres(data),
      estimate,
    },
  };
}
