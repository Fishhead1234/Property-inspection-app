import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import {
  fetchPublicPropertyForOpenHouse,
  submitOpenHouseLead,
  INTEREST_LEVELS,
  type InterestLevel,
  type PublicPropertyPreview,
  type OpenHouseLead
} from '../services/openHouseService';
import { formatBytes } from '../utils/imageCompressor';
import {
  Home,
  CheckCircle2,
  FileDown,
  Mail,
  Phone,
  User,
  Sparkles,
  ExternalLink,
  RotateCcw,
  X,
  Loader2,
  ShieldCheck,
  FileText
} from 'lucide-react';

interface Props {
  propertyId: string;
  initialProperty?: PublicPropertyPreview;
  kioskMode?: boolean;
  onExitKiosk?: () => void;
  onLeadSubmitted?: (lead: OpenHouseLead) => void;
}

export const OpenHouseVisitorPage: React.FC<Props> = ({
  propertyId,
  initialProperty,
  kioskMode = false,
  onExitKiosk,
  onLeadSubmitted
}) => {
  const [property, setProperty] = useState<PublicPropertyPreview | null>(initialProperty || null);
  const [isLoading, setIsLoading] = useState(!initialProperty);
  const [notFound, setNotFound] = useState(false);

  // Visitor form state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [interestLevel, setInterestLevel] = useState<InterestLevel>('Pre-approved');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Post-submit unlock state
  const [unlocked, setUnlocked] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [kioskCountdown, setKioskCountdown] = useState(5);
  const [packQrUrl, setPackQrUrl] = useState<string>('');

  const primaryPackLink =
    property?.propertyPackUrl || property?.propertyPackFiles?.[0]?.url || '';

  useEffect(() => {
    if (!unlocked || !primaryPackLink) return;
    QRCode.toDataURL(primaryPackLink, {
      width: 240,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' }
    })
      .then((qr) => setPackQrUrl(qr))
      .catch(() => setPackQrUrl(''));
  }, [unlocked, primaryPackLink]);

  useEffect(() => {
    if (initialProperty) {
      setProperty(initialProperty);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    fetchPublicPropertyForOpenHouse(propertyId)
      .then((res) => {
        if (cancelled) return;
        if (res) {
          setProperty(res);
          setNotFound(false);
        } else {
          setNotFound(true);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [propertyId, initialProperty]);

  const resetForm = () => {
    setFullName('');
    setEmail('');
    setPhone('');
    setInterestLevel('Pre-approved');
    setNotes('');
    setSubmitError(null);
    setUnlocked(false);
    setEmailSent(false);
    setKioskCountdown(5);
  };

  // Auto-reset 5 seconds after submission in iPad Kiosk Mode
  useEffect(() => {
    if (!kioskMode || !unlocked) return;

    setKioskCountdown(5);
    const interval = setInterval(() => {
      setKioskCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          resetForm();
          return 5;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [kioskMode, unlocked]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!property) return;
    if (!fullName.trim() || !email.trim()) {
      setSubmitError('Please enter your name and email address.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const result = await submitOpenHouseLead({
        property,
        fullName,
        email,
        phone,
        interestLevel,
        notes
      });
      setEmailSent(result.emailSent);
      setUnlocked(true);
      if (onLeadSubmitted) {
        onLeadSubmitted(result.lead);
      }
    } catch (err) {
      console.error('Open house sign-in error:', err);
      setSubmitError('Could not complete sign-in. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className={`open-house-shell ${kioskMode ? 'kiosk-overlay' : ''}`}>
        <div className="open-house-card text-center py-xl">
          <Loader2 size={32} className="animate-spin text-accent mx-auto mb-sm" />
          <p className="text-sm text-slate-300">Loading Open House details...</p>
        </div>
      </div>
    );
  }

  if (notFound || !property) {
    return (
      <div className={`open-house-shell ${kioskMode ? 'kiosk-overlay' : ''}`}>
        <div className="open-house-card text-center py-xl">
          <Home size={36} className="text-muted mx-auto mb-sm" />
          <h2 className="text-lg font-bold text-white mb-xs">Open House Not Found</h2>
          <p className="text-xs text-slate-300 max-w-sm mx-auto">
            This property link may have expired or hasn&apos;t been synced to the cloud yet.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`open-house-shell ${kioskMode ? 'kiosk-overlay' : ''}`}>
      {kioskMode && onExitKiosk && (
        <button
          type="button"
          onClick={onExitKiosk}
          className="kiosk-exit-btn"
          title="Exit iPad Kiosk Mode"
        >
          <X size={16} />
          <span>Exit Kiosk</span>
        </button>
      )}

      <div className="open-house-card">
        {/* Cover Photo & Property Address Banner */}
        <div className="open-house-hero">
          {property.coverPhotoUrl ? (
            <img
              src={property.coverPhotoUrl}
              alt={property.propertyAddress}
              className="open-house-cover-img"
            />
          ) : (
            <div className="open-house-cover-placeholder">
              <Home size={42} className="text-sky-400" />
            </div>
          )}
          <div className="open-house-hero-overlay">
            <span className="open-house-live-badge">
              <Sparkles size={11} /> OPEN HOUSE SIGN-IN
            </span>
            <h1 className="open-house-address">{property.propertyAddress}</h1>
            <p className="open-house-agent-sub">
              Hosted by {property.agentName} • {property.agentCompany}
            </p>
          </div>
        </div>

        {unlocked ? (
          /* Value-Exchange Unlock Screen */
          <div className="open-house-unlock-body">
            <div className="unlock-check-circle">
              <CheckCircle2 size={38} className="text-emerald-400" />
            </div>
            <h2 className="text-xl font-bold text-white mb-xs">
              Welcome, {fullName.split(' ')[0]}!
            </h2>
            <p className="text-sm text-slate-300 mb-md">
              Thank you for signing in. Your Property Pack is now unlocked below.
            </p>

            {primaryPackLink || (property.propertyPackFiles && property.propertyPackFiles.length > 0) ? (
              <div className="unlock-pack-box">
                {primaryPackLink && (
                  <a
                    href={primaryPackLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-hero-primary w-full flex-center gap-xs"
                  >
                    <FileDown size={18} />
                    <span>View / Download Property Pack</span>
                    <ExternalLink size={14} />
                  </a>
                )}

                {property.propertyPackFiles && property.propertyPackFiles.length > 0 && (
                  <div className="mt-sm space-y-xs text-left">
                    {property.propertyPackFiles.map((file) => (
                      <a
                        key={file.id}
                        href={file.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="pack-file-download-row"
                      >
                        <div className="flex items-center gap-xs min-w-0">
                          <FileText size={14} className="text-sky-400 shrink-0" />
                          <span className="truncate text-xs font-semibold text-white">
                            {file.name}
                          </span>
                        </div>
                        <span className="text-[11px] text-sky-300 shrink-0">
                          {formatBytes(file.size)} ↗
                        </span>
                      </a>
                    ))}
                  </div>
                )}

                {packQrUrl && (
                  <div className="mt-md pt-sm border-t border-slate-700/60">
                    <p className="text-[11px] text-slate-300 mb-xs font-semibold">
                      Scan QR with your phone to download instantly:
                    </p>
                    <img
                      src={packQrUrl}
                      alt="Property Pack Download QR Code"
                      className="w-32 h-32 mx-auto rounded-lg bg-white p-1.5"
                    />
                  </div>
                )}

                <p className="text-xs text-emerald-300 mt-sm flex-center gap-xs">
                  <Mail size={13} />
                  <span>
                    {emailSent
                      ? `Property Pack link has also been emailed to ${email}`
                      : `Direct link & QR ready above for ${email}`}
                  </span>
                </p>
              </div>
            ) : (
              <div className="unlock-pack-box">
                <p className="text-xs text-slate-300">
                  Your details have been registered with {property.agentName}. They will follow up
                  shortly with the full property disclosures.
                </p>
              </div>
            )}

            {kioskMode ? (
              <div className="kiosk-reset-box mt-md">
                <p className="text-xs text-sky-300 font-semibold mb-xs">
                  iPad Kiosk resetting for next visitor in {kioskCountdown}s...
                </p>
                <div className="progress-bar-bg mb-sm">
                  <div
                    className="progress-bar-fill"
                    style={{ width: `${(kioskCountdown / 5) * 100}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={resetForm}
                  className="btn-secondary btn-sm flex-center gap-xs mx-auto"
                >
                  <RotateCcw size={13} />
                  <span>Ready for Next Visitor Now</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={resetForm}
                className="btn-secondary btn-sm mt-md"
              >
                Sign In Another Visitor
              </button>
            )}
          </div>
        ) : (
          /* Mobile-First Zero-Login Sign-In Form */
          <form onSubmit={handleSubmit} className="open-house-form">
            <div className="mb-md">
              <h2 className="text-base font-bold text-white mb-2xs">
                Sign In for Instant Property Pack Access
              </h2>
              <p className="text-xs text-slate-400">
                Enter your details to immediately unlock floor plans, disclosures, and property info.
              </p>
            </div>

            {submitError && (
              <div className="text-xs text-red-300 bg-red-950/60 border border-red-800/50 rounded-lg p-sm mb-md">
                {submitError}
              </div>
            )}

            <div className="space-y-sm mb-md">
              <div>
                <label className="input-label flex items-center gap-1">
                  <User size={12} /> Full Name *
                </label>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Jordan Taylor"
                />
              </div>

              <div>
                <label className="input-label flex items-center gap-1">
                  <Mail size={12} /> Email Address *
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. jordan@example.com"
                />
              </div>

              <div>
                <label className="input-label flex items-center gap-1">
                  <Phone size={12} /> Mobile Phone
                </label>
                <input
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 021 555 0192"
                />
              </div>

              <div>
                <label className="input-label">Your Buying Stage *</label>
                <div className="interest-pill-grid">
                  {INTEREST_LEVELS.map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setInterestLevel(level)}
                      className={`interest-pill-btn ${interestLevel === level ? 'active' : ''}`}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="input-label">Questions / Notes (Optional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Interested in settlement flexibility, school zones..."
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-hero-primary w-full flex-center gap-xs"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Unlocking Property Pack...</span>
                </>
              ) : (
                <>
                  <FileDown size={18} />
                  <span>Sign In &amp; Unlock Property Pack</span>
                </>
              )}
            </button>

            <p className="text-[11px] text-slate-500 text-center mt-sm flex-center gap-1">
              <ShieldCheck size={12} /> Your details are shared only with {property.agentCompany}.
            </p>
          </form>
        )}
      </div>
    </div>
  );
};

export default OpenHouseVisitorPage;

