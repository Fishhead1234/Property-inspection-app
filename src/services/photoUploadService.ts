import type { InspectionPhoto } from '../types/inspection';
import { compressImageToBlob, type CompressionOptions } from '../utils/imageCompressor';

export interface UploadPhotoOptions {
  reportId?: string;
  compression?: CompressionOptions;
}

interface PresignedUploadResponse {
  uploadUrl: string;
  publicUrl: string;
  key: string;
  error?: string;
}

/**
 * Compresses an image client-side (max 1280px, WebP/JPEG 0.7, <200KB),
 * requests a presigned PUT URL from /api/upload-url, uploads the binary directly to Cloudflare R2,
 * and returns an InspectionPhoto containing ONLY the public R2 URL (never base64).
 */
export async function compressAndUploadPhoto(
  file: File,
  options?: UploadPhotoOptions
): Promise<InspectionPhoto> {
  // 1. Client-side compression
  const compressed = await compressImageToBlob(file, options?.compression);

  // 2. Request presigned R2 PUT URL from our Vercel API route
  const presignRes = await fetch('/api/upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contentType: compressed.mimeType,
      fileName: file.name,
      reportId: options?.reportId
    })
  });

  if (!presignRes.ok) {
    let details = `HTTP ${presignRes.status}`;
    try {
      const errBody = (await presignRes.json()) as { error?: string };
      if (errBody?.error) details = errBody.error;
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(`Could not get R2 upload URL: ${details}`);
  }

  const { uploadUrl, publicUrl, key } = (await presignRes.json()) as PresignedUploadResponse;

  if (!uploadUrl || !publicUrl) {
    throw new Error('Invalid response from /api/upload-url: missing uploadUrl or publicUrl');
  }

  // 3. Direct browser -> Cloudflare R2 PUT upload
  const uploadRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': compressed.mimeType
    },
    body: compressed.blob
  });

  if (!uploadRes.ok) {
    throw new Error(
      `Failed to upload photo to Cloudflare R2 (HTTP ${uploadRes.status}). Check your R2 bucket CORS policy.`
    );
  }

  // 4. Return metadata with ONLY the public R2 image URL
  return {
    id: compressed.id,
    dataUrl: publicUrl,
    r2Key: key,
    caption: '',
    originalSize: compressed.originalSize,
    compressedSize: compressed.compressedSize,
    width: compressed.width,
    height: compressed.height,
    takenAt: compressed.takenAt
  };
}

/**
 * Batch compress & upload multiple images to Cloudflare R2 with progress reporting.
 */
export async function compressAndUploadMultiplePhotos(
  files: File[],
  onProgress?: (current: number, total: number) => void,
  options?: UploadPhotoOptions
): Promise<InspectionPhoto[]> {
  const results: InspectionPhoto[] = [];

  for (let i = 0; i < files.length; i++) {
    const uploaded = await compressAndUploadPhoto(files[i], options);
    results.push(uploaded);
    if (onProgress) {
      onProgress(i + 1, files.length);
    }
  }

  return results;
}

/**
 * Uploads a PNG signature data URL to Cloudflare R2 via /api/upload-url.
 * Falls back to returning the original data URL if R2 is not configured locally.
 */
export async function uploadSignatureToR2(
  signatureDataUrl: string,
  reportId: string,
  role: 'landlord' | 'tenant'
): Promise<string> {
  if (!signatureDataUrl || signatureDataUrl.startsWith('http://') || signatureDataUrl.startsWith('https://')) {
    return signatureDataUrl;
  }

  try {
    const blobRes = await fetch(signatureDataUrl);
    const blob = await blobRes.blob();

    const presignRes = await fetch('/api/upload-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contentType: 'image/png',
        fileName: `${role}-signature.png`,
        reportId
      })
    });

    if (!presignRes.ok) {
      return signatureDataUrl;
    }

    const { uploadUrl, publicUrl } = (await presignRes.json()) as PresignedUploadResponse;
    if (!uploadUrl || !publicUrl) {
      return signatureDataUrl;
    }

    const uploadRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: blob
    });

    if (!uploadRes.ok) {
      return signatureDataUrl;
    }

    return publicUrl;
  } catch {
    return signatureDataUrl;
  }
}

