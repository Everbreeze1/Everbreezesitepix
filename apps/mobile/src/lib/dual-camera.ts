import type { ComponentType, Ref } from "react";
import type { ViewProps } from "react-native";
import type { CameraView } from "expo-camera";
import { requireNativeView, requireOptionalNativeModule } from "expo";

/**
 * Both cameras at once (`modules/everlumen-dual-camera`): the back camera with
 * the front one in a small window over it, recorded as one video.
 *
 * Optional, because a JavaScript update can land on an installed build made
 * before the native half existed, and Android has none.
 */

/** What the walkthrough recorder asks of a camera, whichever one is in use. */
export type RecorderCamera = Pick<CameraView, "recordAsync" | "stopRecording" | "takePictureAsync">;

type DualCameraProps = ViewProps & {
  ref?: Ref<RecorderCamera>;
  /** 0 is no zoom, 1 the most. Only the back camera zooms. */
  zoom: number;
  /** Where the small window's top left corner goes. */
  insetTop: number;
  insetLeft: number;
  /** Both cameras are showing a picture. */
  onCameraReady: () => void;
  onMountError: (event: { nativeEvent: { message: string } }) => void;
};

const native = requireOptionalNativeModule<{ isSupported(): boolean }>("EverlumenDualCamera");

export const DualCameraView: ComponentType<DualCameraProps> | null = native
  ? requireNativeView<DualCameraProps>("EverlumenDualCamera")
  : null;

let supported: boolean | null = null;

/** This build has the two-camera recorder and this phone can run both cameras. */
export function supportsDualCamera(): boolean {
  supported ??= native?.isSupported() ?? false;
  return supported;
}
