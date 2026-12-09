// Stages 1–3 on the phone: get the image (camera, gallery, PDF), apply the user's crop/rotation,
// run on-device OCR and hand the result to the pure pipeline. Nothing is uploaded.

import {
  analyzeImage,
  isDocumentScannerAvailable,
  isScannerAvailable,
  renderPdf,
  scanDocument,
  type ImageAnalysis,
} from 'atente-scanner';
import * as DocumentPicker from 'expo-document-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { readTimetable } from './pipeline';
import type { OcrLine, PageScan, ScanOutcome } from './types';

export { isDocumentScannerAvailable, isScannerAvailable };

export type SourceImage = { uri: string; width: number; height: number };
export type CropRect = { originX: number; originY: number; width: number; height: number };

const MAX_PDF_PAGES = 5;

async function measure(uri: string): Promise<SourceImage> {
  const ref = await ImageManipulator.manipulate(uri).renderAsync();
  return { uri, width: ref.width, height: ref.height };
}

// ---------- stage 1: acquisition ----------

export async function pickFromGallery(): Promise<SourceImage | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  const asset = result.canceled ? null : result.assets[0];
  return asset ? { uri: asset.uri, width: asset.width, height: asset.height } : null;
}

/**
 * Android: Google's document scanner (finds the page edges, fixes perspective and cleans up).
 * Elsewhere: the plain camera. Throws with a user-facing message when permission is denied.
 */
export async function captureWithCamera(): Promise<SourceImage | null> {
  if (isDocumentScannerAvailable) {
    const uri = await scanDocument();
    return uri ? measure(uri) : null;
  }
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Permita o uso da câmera nas configurações para fotografar sua grade.');
  }
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  const asset = result.canceled ? null : result.assets[0];
  return asset ? { uri: asset.uri, width: asset.width, height: asset.height } : null;
}

/** Renders up to MAX_PDF_PAGES pages as images. */
export async function pickPdf(): Promise<{ pages: SourceImage[]; pageCount: number } | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    copyToCacheDirectory: true,
  });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  const rendered = await renderPdf(asset.uri, MAX_PDF_PAGES);
  if (!rendered.pages.length) throw new Error('Esse PDF não tem páginas que dê para ler.');
  return rendered;
}

// ---------- stage 2: preprocessing chosen by the user ----------

export async function rotateImage(image: SourceImage, degrees = 90): Promise<SourceImage> {
  const ref = await ImageManipulator.manipulate(image.uri).rotate(degrees).renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

export async function cropImage(image: SourceImage, crop: CropRect): Promise<SourceImage> {
  const rect = {
    originX: Math.max(0, Math.round(crop.originX)),
    originY: Math.max(0, Math.round(crop.originY)),
    width: Math.round(Math.min(crop.width, image.width - crop.originX)),
    height: Math.round(Math.min(crop.height, image.height - crop.originY)),
  };
  if (rect.originX === 0 && rect.originY === 0 && rect.width >= image.width && rect.height >= image.height) {
    return image;
  }
  const ref = await ImageManipulator.manipulate(image.uri).crop(rect).renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

// ---------- stage 3: OCR + stages 4–6 ----------

function toPageScan(analysis: ImageAnalysis): PageScan {
  const lines: OcrLine[] = analysis.blocks.flatMap((block) => block.lines);
  return { width: analysis.width, height: analysis.height, lines, rulings: analysis.rulings };
}

export async function readOnDevice(image: SourceImage): Promise<ScanOutcome> {
  const analysis = await analyzeImage(image.uri, { enhance: true });
  const scan = toPageScan(analysis);
  const outcome = readTimetable(scan);
  if (__DEV__) {
    console.log(
      `[scanner] ${outcome.stats.lines} linhas, ${outcome.stats.rulings} linhas de tabela ` +
        `(usadas: ${outcome.stats.usedRulings}), layout=${outcome.layout}, aulas=${outcome.classes.length}`,
    );
    // Full OCR dump to tune the parser with real prints (dev builds only; stays on this machine).
    console.log(`[scanner:dump] ${JSON.stringify(scan)}`);
  }
  return outcome;
}

/** Only for the opt-in AI reader: a JPEG small enough to upload. */
export async function toUploadableBase64(image: SourceImage) {
  const context = ImageManipulator.manipulate(image.uri);
  if (image.width > 2000) context.resize({ width: 2000 });
  const ref = await context.renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
  if (!saved.base64) throw new Error('Não foi possível preparar a imagem.');
  return { base64: saved.base64, mimeType: 'image/jpeg' };
}
