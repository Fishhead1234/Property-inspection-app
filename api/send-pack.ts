import type { VercelRequest, VercelResponse } from '@vercel/node';

interface PackFileLink {
  name: string;
  url: string;
}

interface SendPackBody {
  visitorName?: string;
  visitorEmail?: string;
  propertyAddress?: string;
  propertyPackUrl?: string;
  propertyPackFiles?: PackFileLink[];
  agentName?: string;
  agentCompany?: string;
  agentEmail?: string;
  agentPhone?: string;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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

  const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}) as SendPackBody;
  const visitorEmail = (body.visitorEmail || '').trim();
  const visitorName = (body.visitorName || 'Valued Visitor').trim();
  const propertyAddress = (body.propertyAddress || 'Open House Property').trim();
  const propertyPackUrl = (body.propertyPackUrl || '').trim();
  const propertyPackFiles = Array.isArray(body.propertyPackFiles)
    ? body.propertyPackFiles.filter((f) => f && f.url)
    : [];

  if (!visitorEmail || !visitorEmail.includes('@')) {
    return res.status(400).json({ error: 'A valid visitorEmail is required.' });
  }

  const primaryUrl = propertyPackUrl || propertyPackFiles[0]?.url || '';
  if (!primaryUrl) {
    return res.status(200).json({
      sent: false,
      skipped: true,
      message: 'No propertyPackUrl or files configured for this property; email skipped.'
    });
  }

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const fromEmail = (process.env.RESEND_FROM_EMAIL || 'InspectNow <onboarding@resend.dev>').trim();

  // If Resend API key is not configured or still placeholder, succeed gracefully so visitor UX never breaks
  if (!resendApiKey || resendApiKey.includes('your_resend_api_key')) {
    return res.status(200).json({
      sent: false,
      skipped: true,
      message: 'RESEND_API_KEY is not configured yet. Visitor can still access the Property Pack directly on screen.'
    });
  }

  const safeName = escapeHtml(visitorName);
  const safeAddress = escapeHtml(propertyAddress);
  const safePackUrl = escapeHtml(primaryUrl);
  const safeAgent = escapeHtml(body.agentName || 'Property Agent');
  const safeCompany = escapeHtml(body.agentCompany || 'InspectNow');
  const safePhone = escapeHtml(body.agentPhone || '');

  const filesListHtml =
    propertyPackFiles.length > 0
      ? `
        <div style="margin: 20px 0; padding: 14px 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px;">
          <p style="margin: 0 0 10px; font-size: 13px; font-weight: 700; color: #0f172a;">Included Property Documents:</p>
          <ul style="margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.8;">
            ${propertyPackFiles
              .map(
                (f) =>
                  `<li><a href="${escapeHtml(f.url)}" target="_blank" rel="noopener noreferrer" style="color: #0284c7; font-weight: 600;">${escapeHtml(f.name || 'Property Document')}</a></li>`
              )
              .join('')}
          </ul>
        </div>
      `
      : '';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #0f172a;">
      <div style="background: #0f172a; color: #ffffff; padding: 20px 24px; border-radius: 12px 12px 0 0;">
        <p style="margin: 0; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: #38bdf8;">Open House Property Pack</p>
        <h1 style="margin: 6px 0 0; font-size: 20px;">${safeAddress}</h1>
      </div>
      <div style="border: 1px solid #e2e8f0; border-top: none; border-radius: 0 0 12px 12px; padding: 24px; background: #ffffff;">
        <p style="margin-top: 0; font-size: 15px;">Hi ${safeName},</p>
        <p style="font-size: 14px; line-height: 1.6; color: #334155;">
          Thank you for visiting the open house at <strong>${safeAddress}</strong>! As promised, here is your instant access link to the Property Pack (floor plans, disclosures, and property details):
        </p>
        <div style="text-align: center; margin: 24px 0;">
          <a href="${safePackUrl}" target="_blank" rel="noopener noreferrer"
             style="display: inline-block; background: #0284c7; color: #ffffff; text-decoration: none; font-weight: 700; padding: 14px 28px; border-radius: 10px; font-size: 15px;">
            View / Download Property Pack
          </a>
        </div>
        ${filesListHtml}
        <p style="font-size: 12px; color: #64748b; word-break: break-all;">
          Direct link: <a href="${safePackUrl}" style="color: #0284c7;">${safePackUrl}</a>
        </p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
        <p style="margin: 0; font-size: 13px; color: #475569;">
          <strong>${safeAgent}</strong> • ${safeCompany}${safePhone ? ` • ${safePhone}` : ''}
        </p>
      </div>
    </div>
  `;

  try {
    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [visitorEmail],
        reply_to: body.agentEmail || undefined,
        subject: `Property Pack: ${propertyAddress}`,
        html
      })
    });

    const data = (await resendRes.json().catch(() => ({}))) as { id?: string; message?: string };

    if (!resendRes.ok) {
      console.error('Resend API error:', data);
      return res.status(502).json({
        sent: false,
        error: data.message || `Resend returned HTTP ${resendRes.status}`
      });
    }

    return res.status(200).json({ sent: true, id: data.id || null });
  } catch (err: unknown) {
    console.error('Exception sending Property Pack email:', err);
    const msg = err instanceof Error ? err.message : 'Failed to send email';
    return res.status(500).json({ sent: false, error: msg });
  }
}

