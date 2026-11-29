import React, { useRef, useState, useEffect } from 'react';
import { RotateCcw, Check, PenTool, Lock, Unlock } from 'lucide-react';

interface Props {
  initialSignature?: string;
  signerName: string;
  onSave: (signatureData: string) => void;
  title: string;
  disabled?: boolean;
  signedTimestamp?: string | null;
  onUnlock?: () => void;
}

export const SignaturePad: React.FC<Props> = ({
  initialSignature,
  signerName,
  onSave,
  title,
  disabled = false,
  signedTimestamp,
  onUnlock
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(Boolean(initialSignature));
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    setHasDrawn(Boolean(initialSignature));
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Adjust canvas resolution for retina displays
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0F172A';

    // If initial signature exists, render it
    if (initialSignature) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.drawImage(img, 0, 0, rect.width, rect.height);
      };
      img.src = initialSignature;
    }
  }, [initialSignature]);

  const getPos = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();

    if ('touches' in e && e.touches.length > 0) {
      return {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top
      };
    } else if ('clientX' in e) {
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
    }
    return { x: 0, y: 0 };
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.preventDefault();
    setIsDrawing(true);
    setHasDrawn(true);
    setSavedSuccess(false);

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getPos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (disabled || !isDrawing) return;
    e.preventDefault();

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (disabled || !isDrawing) return;
    e.preventDefault();
    setIsDrawing(false);

    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    onSave(dataUrl);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2000);
  };

  const clearCanvas = () => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
    onSave('');
  };

  return (
    <div className={`signature-card ${disabled ? 'signature-card-locked' : ''}`}>
      <div className="signature-header">
        <div className="flex-center gap-sm">
          {disabled ? (
            <Lock size={15} className="text-emerald-400" />
          ) : (
            <PenTool size={16} className="text-accent" />
          )}
          <span className="signature-title">{title}</span>
        </div>
        <span className="signature-signer">{signerName}</span>
      </div>

      <div className="canvas-wrapper">
        <canvas
          ref={canvasRef}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
          onTouchStart={startDrawing}
          onTouchMove={draw}
          onTouchEnd={stopDrawing}
          className="signature-canvas"
          style={{ pointerEvents: disabled ? 'none' : 'auto' }}
        />
        {!hasDrawn && (
          <div className="canvas-placeholder">
            <span>{disabled ? 'Locked (no signature)' : 'Sign with finger or stylus here'}</span>
          </div>
        )}
      </div>

      <div className="signature-actions">
        {!disabled ? (
          <button
            type="button"
            onClick={clearCanvas}
            className="btn-secondary btn-sm flex-center gap-xs"
          >
            <RotateCcw size={13} />
            <span>Clear</span>
          </button>
        ) : (
          <div className="flex-between w-full gap-xs flex-wrap">
            <span className="text-xs text-emerald-400 font-semibold flex-center gap-xs">
              <Lock size={12} />
              <span>
                Locked{signedTimestamp ? ` • ${new Date(signedTimestamp).toUTCString()}` : ''}
              </span>
            </span>
            {onUnlock && (
              <button
                type="button"
                onClick={onUnlock}
                className="btn-secondary btn-sm flex-center gap-xs"
                title="Unlock report to edit or re-sign"
              >
                <Unlock size={12} />
                <span>Unlock to Edit</span>
              </button>
            )}
          </div>
        )}

        {!disabled && savedSuccess && (
          <span className="text-success text-xs font-semibold flex-center gap-xs">
            <Check size={14} /> Saved
          </span>
        )}
      </div>
    </div>
  );
};
