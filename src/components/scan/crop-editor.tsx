import { Image } from 'expo-image';
import { useState } from 'react';
import { PanResponder, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { ActionButton, colors } from '@/components/mvp-ui';
import type { CropRect, SourceImage } from '@/lib/scanner/device';

type Handle = 'tl' | 'tr' | 'bl' | 'br' | 'move';

const MAX_HEIGHT = 460;
const HANDLE = 32;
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
  /** Crop when the current drag began; gestures report movement relative to it. */
  const [dragStart, setDragStart] = useState<CropRect | null>(null);

  // A new image (rotated, another PDF page) starts uncropped.
  if (imageUri !== image.uri) {
    setImageUri(image.uri);
    setCrop(fullRect(image));
  }

  const scale = boxWidth ? Math.min(boxWidth / image.width, MAX_HEIGHT / image.height) : 0;
  const shownWidth = image.width * scale;
  const shownHeight = image.height * scale;

  function responder(handle: Handle) {
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => setDragStart(crop),
      onPanResponderMove: (_, gesture) => {
        if (!scale) return;
        setCrop(adjust(dragStart ?? crop, handle, gesture.dx / scale, gesture.dy / scale, image));
      },
      onPanResponderRelease: () => setDragStart(null),
      onPanResponderTerminate: () => setDragStart(null),
    });
  }

  const left = crop.originX * scale;
  const top = crop.originY * scale;
  const width = crop.width * scale;
  const height = crop.height * scale;
  const isFull =
    crop.originX === 0 && crop.originY === 0 && crop.width === image.width && crop.height === image.height;

  return (
    <View style={styles.container}>
      <Text style={styles.hint}>
        Arraste os cantos para deixar só a grade (e a legenda, se houver). Tire títulos, menus e
        outras tabelas.
      </Text>
      <View
        style={styles.stage}
        onLayout={(event: LayoutChangeEvent) => setBoxWidth(event.nativeEvent.layout.width)}>
        {scale ? (
          <View style={{ width: shownWidth, height: shownHeight }}>
            <Image
              source={{ uri: image.uri }}
              style={StyleSheet.absoluteFill}
              contentFit="fill"
              accessibilityLabel="Imagem da grade"
            />
            {/* Dim everything outside the crop. */}
            <View style={[styles.shade, { left: 0, top: 0, right: 0, height: top }]} />
            <View style={[styles.shade, { left: 0, top: top + height, right: 0, bottom: 0 }]} />
            <View style={[styles.shade, { left: 0, top, width: left, height }]} />
            <View style={[styles.shade, { left: left + width, top, right: 0, height }]} />

            <View
              {...responder('move').panHandlers}
              accessibilityLabel="Área recortada. Arraste para mover."
              style={[styles.frame, { left, top, width, height }]}
            />
            {(['tl', 'tr', 'bl', 'br'] as const).map((handle) => (
              <View
                key={handle}
                {...responder(handle).panHandlers}
                hitSlop={12}
                accessibilityLabel="Canto do recorte"
                style={[
                  styles.handle,
                  {
                    left: (handle === 'tl' || handle === 'bl' ? left : left + width) - HANDLE / 2,
                    top: (handle === 'tl' || handle === 'tr' ? top : top + height) - HANDLE / 2,
                  },
                ]}>
                <View style={styles.handleDot} />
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
            onPress={() => setCrop(fullRect(image))}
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

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  hint: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
  },
  stage: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 200,
    borderRadius: 12,
    backgroundColor: colors.navy,
    overflow: 'hidden',
    paddingVertical: 8,
  },
  shade: {
    position: 'absolute',
    backgroundColor: 'rgba(15, 46, 64, 0.6)',
  },
  frame: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: colors.cyan,
  },
  handle: {
    position: 'absolute',
    width: HANDLE,
    height: HANDLE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 3,
    borderColor: colors.surface,
    backgroundColor: colors.cyan,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  flex: {
    flex: 1,
  },
});
