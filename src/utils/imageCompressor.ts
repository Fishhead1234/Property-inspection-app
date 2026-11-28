export interface CompressionOptions {
  maxWidth?: number; // Default 1280px
  quality?: number; // Default 0.7
  maxSizeBytes?: number; // Default 200KB (200 * 1024)
  mimeType?: 'image/webp' | 'image/jpeg';
}

export interface CompressedImageResult {
  id: string;
  blob: Blob;
  mimeType: 'image/webp' | 'image/jpeg';
  extension: 'webp' | 'jpg';
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
  takenAt: string;
}

const DEFAULT_OPTIONS: Required<CompressionOptions> = {
  maxWidth: 1280,
  quality: 0.7,
  maxSizeBytes: 200 * 1024, // 200 KB target
  mimeType: 'image/webp'
};

/**
 * Format bytes into human readable string (KB / MB)
 */
export function formatBytes(bytes: number, decimals: number = 1): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function drawToCanvas(
  img: HTMLImageElement,
  width: number,
  height: number,
  fillWhiteBackground: boolean
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire canvas 2D rendering context');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (fillWhiteBackground) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
  }

  ctx.drawImage(img, 0, 0, width, height);
  return canvas;
}

/**
 * Compresses an image file client-side using HTML5 Canvas into a binary Blob.
 * - Max width/dimension: 1280px
 * - Format: WebP (with automatic JPEG fallback) at 0.7 quality
 * - Adaptive quality/scale pass to stay under 200KB
 */
export async function compressImageToBlob(
  file: File,
  customOptions?: CompressionOptions
): Promise<CompressedImageResult> {
  const options: Required<CompressionOptions> = { ...DEFAULT_OPTIONS, ...customOptions };
  const originalSize = file.size;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Failed to decode image "${file.name}" for compression`));
    };

    image.src = objectUrl;
  });

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  // Scale down proportionally so max dimension (including width) never exceeds maxWidth (1280px)
  const maxDim = options.maxWidth;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.max(1, Math.round((height * maxDim) / width));
      width = maxDim;
    } else {
      width = Math.max(1, Math.round((width * maxDim) / height));
      height = maxDim;
    }
  }

  let targetMime: 'image/webp' | 'image/jpeg' = options.mimeType;
  let canvas = drawToCanvas(img, width, height, targetMime === 'image/jpeg');

  // Probe preferred mimeType; fall back to JPEG if WebP encoding isn't supported by this browser
  let quality = options.quality;
  let blob = await canvasToBlob(canvas, targetMime, quality);

  if (!blob || (targetMime === 'image/webp' && blob.type !== 'image/webp')) {
    targetMime = 'image/jpeg';
    canvas = drawToCanvas(img, width, height, true);
    blob = await canvasToBlob(canvas, targetMime, quality);
  }

  if (!blob) {
    throw new Error('Browser failed to encode compressed image');
  }

  // Adaptive quality reduction to hit the < 200KB target
  const minQuality = 0.35;
  while (blob.size > options.maxSizeBytes && quality > minQuality) {
    quality = Math.max(minQuality, Number((quality - 0.1).toFixed(2)));
    const nextBlob = await canvasToBlob(canvas, targetMime, quality);
    if (!nextBlob) break;
    blob = nextBlob;
  }

  // If still over 200KB at minimum quality, scale dimensions down slightly until under target
  let scaleAttempts = 0;
  while (blob.size > options.maxSizeBytes && scaleAttempts < 3 && width > 640 && height > 640) {
    width = Math.max(1, Math.round(width * 0.85));
    height = Math.max(1, Math.round(height * 0.85));
    canvas = drawToCanvas(img, width, height, targetMime === 'image/jpeg');
    const nextBlob = await canvasToBlob(canvas, targetMime, quality);
    if (!nextBlob) break;
    blob = nextBlob;
    scaleAttempts++;
  }

  const extension: 'webp' | 'jpg' = targetMime === 'image/webp' ? 'webp' : 'jpg';

  return {
    id: 'photo_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    blob,
    mimeType: targetMime,
    extension,
    originalSize,
    compressedSize: blob.size,
    width,
    height,
    takenAt: new Date().toISOString()
  };
}
