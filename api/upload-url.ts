import type { VercelRequest, VercelResponse } from '@vercel/node';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import crypto from 'node:crypto';

const ALLOWED_CONTENT_TYPES: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/avif': 'avif',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'text/plain': 'txt'
};

interface UploadUrlRequestBody {
  contentType?: string;
  reportId?: string;
  fileName?: string;
}

function getEnvVar(name: string): string {
  return (process.env[name] || '').trim();
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const accountId = getEnvVar('R2_ACCOUNT_ID');
  const accessKeyId = getEnvVar('R2_ACCESS_KEY_ID');
  const secretAccessKey = getEnvVar('R2_SECRET_ACCESS_KEY');
  const bucketName = getEnvVar('R2_BUCKET_NAME');
  const publicUrlBase = getEnvVar('R2_PUBLIC_URL').replace(/\/+$/, '');

  const missing: string[] = [];
  if (!accountId) missing.push('R2_ACCOUNT_ID');
  if (!accessKeyId) missing.push('R2_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
  if (!bucketName) missing.push('R2_BUCKET_NAME');
  if (!publicUrlBase) missing.push('R2_PUBLIC_URL');

  if (missing.length > 0) {
    return res.status(500).json({
      error: `Cloudflare R2 is not configured on the server. Missing environment variables: ${missing.join(', ')}`
    });
  }

  const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}) as UploadUrlRequestBody;
  const contentType = (body.contentType || 'image/webp').toLowerCase().trim();
  const ext = ALLOWED_CONTENT_TYPES[contentType];

  if (!ext) {
    return res.status(400).json({
      error: `Unsupported contentType "${contentType}". Allowed types: ${Object.keys(ALLOWED_CONTENT_TYPES).join(', ')}`
    });
  }

  const safeReportId = (body.reportId || 'general')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64) || 'general';

  const uniqueId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const key = `inspections/${safeReportId}/${uniqueId}.${ext}`;

  try {
    const r2Client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey
      }
    });

    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable'
    });

    const uploadUrl = await getSignedUrl(r2Client, command, { expiresIn: 300 });
    const publicUrl = `${publicUrlBase}/${key}`;

    return res.status(200).json({
      uploadUrl,
      publicUrl,
      key
    });
  } catch (err: unknown) {
    console.error('Failed to generate R2 presigned upload URL:', err);
    const message = err instanceof Error ? err.message : 'Failed to generate presigned URL';
    return res.status(500).json({ error: message });
  }
}

