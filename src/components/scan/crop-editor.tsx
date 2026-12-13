'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import {
  PanResponder,
  StyleSheet,
  Text,
  View,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native';

import { ActionButton, lightColors, themedStyles } from '@/components/mvp-ui';
import type { CropRect, SourceImage } from '@/lib/scanner/device';

type Handle = 'tl' | 'tr' | 'bl' | 'br' | 'move';
const CORNERS = ['tl', 'tr', 'bl', 'br'] as const;

const MAX_HEIGHT = 460;
/** Touch area of each corner. Big on purpose: fingers are imprecise. */
const HANDLE = 48;
/**
 * Space around the image so corner handles never stick out of their parent: on Android,
 * the part of a view outside its parent's bounds doesn't receive touches.
 */
const PAD = HANDLE / 2;
/** Smallest crop, in image pixels. */
const MIN_SIZE = 80;

function fullRect(image: SourceImage): CropRect {
  return { originX: 0, originY: 0, width: image.width, height: image.height };
}

function adjust(start: CropRect, handle: Handle, dx: number, dy: number, image: SourceImage): CropRect {
  let left = start.originX;
  let top = start.originY;
  let right = start.originX + start.width;
  let bottom = start.originY + start.height;
  if (handle === 'move') {
    const x = Math.min(Math.max(0, left + dx), image.width - start.width);
    const y = Math.min(Math.max(0, top + dy), image.height - start.height);
    return { ...start, originX: x, originY: y };
  }
  if (handle === 'tl' || handle === 'bl') left = Math.min(Math.max(0, left + dx), right - MIN_SIZE);
  if (handle === 'tr' || handle === 'br') right = Math.max(Math.min(image.width, right + dx), left + MIN_SIZE);
  if (handle === 'tl' || handle === 'tr') top = Math.min(Math.max(0, top + dy), bottom - MIN_SIZE);
  if (handle === 'bl' || handle === 'br') bottom = Math.max(Math.min(image.height, bottom + dy), top + MIN_SIZE);
  return { originX: left, originY: top, width: right - left, height: bottom - top };
}

type GestureInput = {
  crop: CropRect;
  image: SourceImage;
  scale: number;
  onChange: (crop: CropRect) => void;
};

/**
 * Pan handlers created once per editor. They keep the latest crop/image/scale internally
 * (updated through `sync` after each render), so a drag never works with stale values and
 * React never recreates the responders mid-gesture.
 */
function createCropGesture() {
  let input: GestureInput | null = null;
  let dragStart: CropRect | null = null;

  const make = (handle: Handle): GestureResponderHandlers =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Don't let the page's ScrollView take over mid-drag.
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => {
        dragStart = input?.crop ?? null;
      },
      onPanResponderMove: (_, gesture) => {
        if (!input || !dragStart || !input.scale) return;
        // Always relative to where this drag began, never to the last move.
        const next = adjust(dragStart, handle, gesture.dx / input.scale, gesture.dy / input.scale, input.image);
        input = { ...input, crop: next };
        input.onChange(next);
      },
      onPanResponderRelease: () => {
        dragStart = null;
      },
      onPanResponderTerminate: () => {
        dragStart = null;
      },
    }).panHandlers;

  return {
    handlers: { move: make('move'), tl: make('tl'), tr: make('tr'), bl: make('bl'), br: make('br') },
    sync(next: GestureInput) {
      input = next;
    },
  };
}

function scaleFor(image: SourceImage, boxWidth: number) {
  const usable = boxWidth - PAD * 2;
  return usable > 0 ? Math.min(usable / image.width, MAX_HEIGHT / image.height) : 0;
}

/**
 * Stage 2 of the reader: the student frames just the timetable (and its legend) and fixes the
 * rotation. Cutting the page title, room maps and menus out is the single biggest accuracy win.
 */
export function CropEditor({
  image,
  busy,
  onRotate,
  onConfirm,
}: {
  image: SourceImage;
  busy: boolean;
  onRotate: () => void;
  onConfirm: (crop: CropRect) => void;
}) {
  const [boxWidth, setBoxWidth] = useState(0);
  const [crop, setCrop] = useState<CropRect>(() => fullRect(image));
  const [imageUri, setImageUri] = useState(image.uri);

  const [gesture] = useState(createCropGesture);

  // A new image (rotated, another PDF page) starts uncropped.
  if (imageUri !== image.uri) {
    setImageUri(image.uri);
    setCrop(fullRect(image));
  }

  const scale = scaleFor(image, boxWidth);

  useEffect(() => {
    gesture.sync({ crop, image, scale, onChange: setCrop });
  }, [gesture, crop, image, scale]);

  const { handlers } = gesture;
  const shownWidth = image.width * scale;
  const shownHeight = image.height * scale;
  const left = crop.originX * scale;
  const top = crop.originY * scale;
  const width = crop.width * scale;
  const height = crop.height * scale;
  const isFull =
    crop.originX === 0 && crop.originY === 0 && crop.width === image.width && crop.height === image.height;

  function resetCrop() {
    setCrop(fullRect(image));
  }

  return (
    <View style={styles.container}>
      <Text style={styles.hint}>
        Arraste os cantos para deixar só a grade (e a legenda, se houver). Arraste o meio para
        mover o recorte.
      </Text>
      <View
        style={styles.stage}
        onLayout={(event: LayoutChangeEvent) => setBoxWidth(event.nativeEvent.layout.width)}>
        {scale ? (
          <View style={{ width: shownWidth + PAD * 2, height: shownHeight + PAD * 2, padding: PAD }}>
            <View style={{ width: shownWidth, height: shownHeight }}>
              <Image
                source={{ uri: image.uri }}
                style={StyleSheet.absoluteFill}
                contentFit="fill"
                accessibilityLabel="Imagem da grade"
              />
              {/* Dim everything outside the crop. */}
              <View pointerEvents="none" style={[styles.shade, { left: 0, top: 0, right: 0, height: top }]} />
              <View
                pointerEvents="none"
                style={[styles.shade, { left: 0, top: top + height, right: 0, bottom: 0 }]}
              />
              <View pointerEvents="none" style={[styles.shade, { left: 0, top, width: left, height }]} />
              <View
                pointerEvents="none"
                style={[styles.shade, { left: left + width, top, right: 0, height }]}
              />
              <View
                {...handlers.move}
                accessibilityLabel="Área recortada. Arraste para mover."
                style={[styles.frame, { left, top, width, height }]}
              />
            </View>

            {/* Corners live in the padded layer, so they are always fully touchable. */}
            {CORNERS.map((corner) => (
              <View
                key={corner}
                {...handlers[corner]}
                accessibilityLabel="Canto do recorte. Arraste para redimensionar."
                style={[
                  styles.handle,
                  {
                    left: PAD + (corner === 'tl' || corner === 'bl' ? left : left + width) - HANDLE / 2,
                    top: PAD + (corner === 'tl' || corner === 'tr' ? top : top + height) - HANDLE / 2,
                  },
                ]}>
                <View pointerEvents="none" style={styles.handleDot} />
              </View>
            ))}
          </View>
        ) : null}
      </View>

      <View style={styles.row}>
        <View style={styles.flex}>
          <ActionButton label="Girar 90°" variant="secondary" disabled={busy} onPress={onRotate} />
        </View>
        <View style={styles.flex}>
          <ActionButton
            label="Tela inteira"
            variant="secondary"
            disabled={busy || isFull}
            onPress={resetCrop}
          />
        </View>
      </View>
      <ActionButton
        label={busy ? 'Preparando…' : 'Ler esta área'}
        disabled={busy}
        onPress={() => onConfirm(crop)}
      />
    </View>
  );
}

const styles = themedStyles(() => ({
  container: {
    gap: 12,
  },
  hint: {
    color: lightColors.muted,
    fontSize: 14,
    lineHeight: 21,
  },
  stage: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 200,
    borderRadius: 12,
    backgroundColor: lightColors.navy,
    overflow: 'hidden',
  },
  shade: {
    position: 'absolute',
    backgroundColor: 'rgba(15, 46, 64, 0.6)',
  },
  frame: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: lightColors.cyan,
  },
  handle: {
    position: 'absolute',
    width: HANDLE,
    height: HANDLE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 3,
    borderColor: lightColors.surface,
    backgroundColor: lightColors.cyan,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  flex: {
    flex: 1,
  },
}));
