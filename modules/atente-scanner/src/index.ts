import { requireOptionalNativeModule } from 'expo';

export type ScanRect = { left: number; top: number; right: number; bottom: number };
export type ScanElement = { text: string; frame: ScanRect; confidence?: number };
export type ScanLine = ScanElement & { angle?: number; elements: ScanElement[] };
export type ScanBlock = { text: string; frame: ScanRect; lines: ScanLine[] };
/** A straight line found in the image. `pos` is y for horizontal lines, x for vertical ones. */
export type RulingSegment = { pos: number; start: number; end: number };

export type ImageAnalysis = {
  /** Size of the preprocessed image; every frame and ruling is in this coordinate space. */
  width: number;
  height: number;
  inverted: boolean;
  blocks: ScanBlock[];
  rulings: { horizontal: RulingSegment[]; vertical: RulingSegment[] };
};

export type RenderedPdf = {
  pageCount: number;
  pages: { uri: string; width: number; height: number }[];
};

type AtenteScannerNative = {
  isDocumentScannerAvailable: boolean;
  analyzeImage(uri: string, options: { enhance: boolean }): Promise<ImageAnalysis>;
  renderPdf(uri: string, maxPages: number): Promise<RenderedPdf>;
  scanDocument(): Promise<string | null>;
};

/** Null in Expo Go, on web and in native builds made before this module existed. */
const native = requireOptionalNativeModule<AtenteScannerNative>('AtenteScanner');

export const isScannerAvailable = native !== null;
export const isDocumentScannerAvailable = native?.isDocumentScannerAvailable ?? false;

function requireNative() {
  if (!native) throw new Error('Leitura no aparelho indisponível neste build. Gere um novo build nativo.');
  return native;
}

export function analyzeImage(uri: string, options: { enhance?: boolean } = {}) {
  return requireNative().analyzeImage(uri, { enhance: options.enhance ?? true });
}

export function renderPdf(uri: string, maxPages = 5) {
  return requireNative().renderPdf(uri, maxPages);
}

/** Opens Google's document scanner (Android). Resolves the scanned image URI, or null if cancelled. */
export function scanDocument() {
  return requireNative().scanDocument();
}
