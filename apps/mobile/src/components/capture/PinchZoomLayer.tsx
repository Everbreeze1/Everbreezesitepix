import { useMemo, useRef } from "react";
import { PanResponder, StyleSheet, View } from "react-native";
import { pinchSpread, zoomForPinch } from "@/lib/pinch-zoom";

/**
 * Pinch to zoom, over a live camera and under its buttons.
 *
 * Only two fingers are claimed, so a single tap is never swallowed. The
 * camera itself stays a plain `CameraView`; the owner passes `zoom` to it.
 */
export function PinchZoomLayer({
  zoom,
  onZoom,
}: {
  zoom: number;
  onZoom: (zoom: number) => void;
}) {
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const onZoomRef = useRef(onZoom);
  onZoomRef.current = onZoom;
  const start = useRef<{ spread: number; zoom: number } | null>(null);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (event) => event.nativeEvent.touches.length === 2,
        onMoveShouldSetPanResponder: (event) => event.nativeEvent.touches.length === 2,
        onPanResponderMove: (event) => {
          const spread = pinchSpread(event.nativeEvent.touches);
          if (spread === null) {
            // A finger lifted: the next pinch starts from where this one ended.
            start.current = null;
            return;
          }
          if (!start.current) {
            start.current = { spread, zoom: zoomRef.current };
            return;
          }
          onZoomRef.current(zoomForPinch(start.current.zoom, start.current.spread, spread));
        },
        onPanResponderRelease: () => {
          start.current = null;
        },
        onPanResponderTerminate: () => {
          start.current = null;
        },
      }),
    [],
  );

  return <View style={StyleSheet.absoluteFill} {...responder.panHandlers} />;
}
