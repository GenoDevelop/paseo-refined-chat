import { useReducedMotion } from "./reduced-motion";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  SafeAreaView,
  Text,
  Pressable,
  Image,
  Modal,
  Platform,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import type { ViewStyle } from "react-native";
import { Glyph } from "./glyph";
import { unselectable } from "./selection";

interface ImageViewerProps {
  visible: boolean;
  uri: string;
  /** Names the picture for a screen reader and for the line under it. */
  label: string;
  /** Size and weight, drawn under the label when known. */
  details?: string;
  /** The picture's own pixels, when known. */
  width?: number | null;
  height?: number | null;
  onClose(): void;
}

/** Room left around the picture so it never touches the edge of the window. */
const MARGIN = 24;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 16;
const STEP = 1.25;
/** A press that moved less than this is a click, not the start of a drag. */
const DRAG_SLOP = 4;
/** Two taps this close in time and place are a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP = 32;
/** A double tap on a fitted picture zooms to at least this much. */
const DOUBLE_TAP_ZOOM = 2;

const web = Platform.OS === "web";

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * An image over a dimmed page.
 *
 * It opens at its own size, or smaller when the window cannot hold it, and never
 * larger: a 32 px icon is not blown up to the window. The wheel zooms around the
 * pointer, a drag moves the picture, and the buttons do the same without a
 * mouse. A double tap toggles between fit and zoomed in. Esc, the close button and a press on the backdrop close it.
 */
export function ImageViewer({
  visible,
  uri,
  label,
  details,
  width,
  height,
  onClose,
}: ImageViewerProps) {
  const reduced = useReducedMotion();
  const window = useWindowDimensions();
  const [stage, setStage] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const viewport = stage ?? { x: 0, y: 0, width: window.width, height: window.height };
  const centerX = viewport.x + viewport.width / 2;
  const centerY = viewport.y + viewport.height / 2;
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{
    x: number;
    y: number;
    from: { x: number; y: number };
    moved: boolean;
  } | null>(null);

  // The last tap that did not move, for telling a double tap.
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null);
  // Set when a second finger touched during this gesture: it is never a tap.
  const multiTouch = useRef(false);

  // Where a two-finger gesture began: how far apart the fingers were, the zoom
  // and offset then, and the point between them.
  const pinch = useRef<{
    distance: number;
    zoom: number;
    middle: { x: number; y: number };
    offset: { x: number; y: number };
  } | null>(null);

  const [intrinsic, setIntrinsic] = useState<{ uri: string; width: number; height: number } | null>(
    null,
  );
  const supplied = !!width && width > 0 && !!height && height > 0;
  useEffect(() => {
    if (!visible || supplied) return;
    let cancelled = false;
    Image.getSize(
      uri,
      (w, h) => {
        if (!cancelled && w > 0 && h > 0) setIntrinsic({ uri, width: w, height: h });
      },
      () => {
        /* Keep the fitted preview when the image cannot be decoded. */
      },
    );
    return () => {
      cancelled = true;
    };
  }, [visible, uri, supplied]);
  const decoded = intrinsic?.uri === uri ? intrinsic : null;
  const naturalWidth = supplied ? width! : (decoded?.width ?? 0);
  const naturalHeight = supplied ? height! : (decoded?.height ?? 0);
  const known = naturalWidth > 0 && naturalHeight > 0;
  const roomWidth = Math.max(viewport.width - MARGIN * 2, 1);
  const roomHeight = Math.max(viewport.height - MARGIN * 2, 1);
  // Scale at which the picture fits the window; never above its own size.
  const fit = known ? Math.min(1, roomWidth / naturalWidth, roomHeight / naturalHeight) : 1;

  useEffect(() => {
    if (visible) {
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    }
  }, [visible, uri]);

  const zoomTo = useCallback(
    (next: number, around?: { x: number; y: number }) => {
      const target = clamp(next, MIN_ZOOM, MAX_ZOOM);
      setOffset((current) => {
        if (!around) return target === 1 ? { x: 0, y: 0 } : current;
        const ratio = target / zoom;
        return {
          x: around.x - (around.x - current.x) * ratio,
          y: around.y - (around.y - current.y) * ratio,
        };
      });
      setZoom(target);
    },
    [zoom],
  );

  const shownWidth = known ? naturalWidth * fit * zoom : undefined;
  const shownHeight = known ? naturalHeight * fit * zoom : undefined;
  const percent = Math.round(fit * zoom * 100);

  // The wheel is a web event; a phone zooms with the buttons below.
  const wheelProps = web
    ? ({
        onWheel: (event: { deltaY: number; clientX: number; clientY: number }) => {
          zoomTo(zoom * Math.exp(-event.deltaY * 0.0015), {
            x: event.clientX - centerX,
            y: event.clientY - centerY,
          });
        },
      } as object)
    : {};

  const picture: ViewStyle =
    shownWidth !== undefined && shownHeight !== undefined
      ? {
          width: shownWidth,
          height: shownHeight,
          transform: [{ translateX: offset.x }, { translateY: offset.y }],
        }
      : { width: "100%", height: "100%" };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduced ? "none" : "fade"}
      onRequestClose={onClose}
    >
      <SafeAreaView style={{ flex: 1 }}>
        <View
          style={styles.backdrop}
          {...wheelProps}
          onLayout={({ nativeEvent: { layout } }) => {
            if (layout.width > 0 && layout.height > 0) setStage(layout);
          }}
        >
          <Pressable
            accessibilityLabel="Close the full size image"
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />

          <View
            style={[
              picture,
              web ? ({ cursor: zoom > 1 ? "grab" : "default" } as unknown as ViewStyle) : null,
            ]}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            // A second finger must not hand the gesture to whatever sits behind.
            onResponderTerminationRequest={() => false}
            onResponderGrant={(event) => {
              multiTouch.current = false;
              drag.current = {
                x: event.nativeEvent.pageX,
                y: event.nativeEvent.pageY,
                from: offset,
                moved: false,
              };
            }}
            onResponderMove={(event) => {
              const touches = event.nativeEvent.touches;
              if (touches.length >= 2) {
                // Two fingers: the picture follows them. The point under the
                // fingers' midpoint when they landed stays under it as they spread
                // or close, so a pinch zooms where the reader is looking, and
                // moving both fingers together moves the picture.
                const [a, b] = [touches[0]!, touches[1]!];
                const distance = Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
                const middle = {
                  x: (a.pageX + b.pageX) / 2 - centerX,
                  y: (a.pageY + b.pageY) / 2 - centerY,
                };
                const start = pinch.current ?? { distance, zoom, middle, offset };
                pinch.current = start;
                multiTouch.current = true;
                drag.current = null;
                if (start.distance < 1) return;
                const target = clamp(start.zoom * (distance / start.distance), MIN_ZOOM, MAX_ZOOM);
                const ratio = target / start.zoom;
                setZoom(target);
                setOffset({
                  x: middle.x - (start.middle.x - start.offset.x) * ratio,
                  y: middle.y - (start.middle.y - start.offset.y) * ratio,
                });
                return;
              }

              // Back to one finger after a pinch: begin a fresh drag from here, so
              // the picture does not jump to where the first finger first landed.
              pinch.current = null;
              const point = touches[0] ?? event.nativeEvent;
              const start =
                drag.current ??
                (drag.current = { x: point.pageX, y: point.pageY, from: offset, moved: false });
              const dx = point.pageX - start.x;
              const dy = point.pageY - start.y;
              if (Math.abs(dx) + Math.abs(dy) > DRAG_SLOP) start.moved = true;
              if (start.moved) setOffset({ x: start.from.x + dx, y: start.from.y + dy });
            }}
            onResponderRelease={() => {
              const tap = drag.current;
              drag.current = null;
              pinch.current = null;
              if (!tap || tap.moved || multiTouch.current) {
                lastTap.current = null;
                return;
              }
              const now = Date.now();
              const before = lastTap.current;
              if (
                before &&
                now - before.at <= DOUBLE_TAP_MS &&
                Math.hypot(tap.x - before.x, tap.y - before.y) <= DOUBLE_TAP_SLOP
              ) {
                lastTap.current = null;
                // Zoomed in or out of fit: back to fit. At fit: in, around the tap.
                if (Math.abs(zoom - 1) > 0.01) zoomTo(1);
                else
                  zoomTo(Math.max(DOUBLE_TAP_ZOOM, 1 / fit), {
                    x: tap.x - centerX,
                    y: tap.y - centerY,
                  });
                return;
              }
              lastTap.current = { at: now, x: tap.x, y: tap.y };
            }}
          >
            <Image
              source={{ uri }}
              style={styles.fill}
              resizeMode="contain"
              accessibilityLabel={label}
            />
          </View>

          <View style={styles.bar} pointerEvents="box-none">
            <View style={styles.controls}>
              <Control label="Zoom out" onPress={() => zoomTo(zoom / STEP)}>
                <Text style={styles.glyphText}>−</Text>
              </Control>
              <Text style={[styles.percent, unselectable]}>{known ? `${percent}%` : "fit"}</Text>
              <Control label="Zoom in" onPress={() => zoomTo(zoom * STEP)}>
                <Text style={styles.glyphText}>+</Text>
              </Control>
              {known ? (
                <>
                  <Control label="Actual size" onPress={() => zoomTo(1 / fit)}>
                    <Text style={styles.wordText}>1:1</Text>
                  </Control>
                  <Control label="Fit to window" onPress={() => zoomTo(1)}>
                    <Text style={styles.wordText}>Fit</Text>
                  </Control>
                </>
              ) : null}
            </View>
            <Text style={[styles.captionText, unselectable]} numberOfLines={1}>
              {details ? `${label} · ${details}` : label}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            style={styles.close}
          >
            <Glyph name="X" size={16} color="#ffffff" />
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function Control({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress(): void;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.control}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.88)",
    overflow: "hidden",
  },
  fill: { width: "100%", height: "100%" },
  close: {
    position: "absolute",
    top: 16,
    right: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  bar: {
    position: "absolute",
    bottom: 14,
    left: 24,
    right: 24,
    alignItems: "center",
    gap: 6,
  },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
  },
  control: {
    minWidth: 30,
    height: 28,
    paddingHorizontal: 6,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.1)",
  },
  glyphText: { color: "#ffffff", fontSize: 16, lineHeight: 18 },
  wordText: { color: "#ffffff", fontSize: 11, fontWeight: "600" },
  percent: {
    minWidth: 46,
    textAlign: "center",
    color: "rgba(255, 255, 255, 0.85)",
    fontSize: 11,
  },
  captionText: {
    color: "rgba(255, 255, 255, 0.85)",
    fontSize: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    overflow: "hidden",
    maxWidth: "100%",
  },
});
