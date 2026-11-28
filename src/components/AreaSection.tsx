import React, { useState, useRef } from 'react';
import type { InspectionArea, ConditionRating, RoomItem, InspectionPhoto } from '../types/inspection';
import { PhotoManager } from './PhotoManager';
import { compressAndUploadPhoto } from '../services/photoUploadService';
import {
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  MinusCircle,
  Camera,
  Columns2,
  Maximize2,
  X,
  Loader2,
  Lock
} from 'lucide-react';

interface Props {
  area: InspectionArea;
  index: number;
  reportId?: string;
  linkedMoveInArea?: InspectionArea;
  linkedMoveInDate?: string;
  isLocked?: boolean;
  onUpdate: (updatedArea: InspectionArea) => void;
  onDelete?: () => void;
}

function findMatchingMoveInItem(
  moveInArea: InspectionArea | undefined,
  item: RoomItem,
  itemIndex: number
): RoomItem | undefined {
  if (!moveInArea || !moveInArea.items) return undefined;
  const normalizedName = item.name.trim().toLowerCase();
  const byName = moveInArea.items.find(
    (mi) => mi.name.trim().toLowerCase() === normalizedName
  );
  if (byName) return byName;
  return moveInArea.items[itemIndex];
}

function conditionLabel(cond: ConditionRating): string {
  switch (cond) {
    case 'clean':
      return 'Clean';
    case 'fair':
      return 'Fair Wear';
    case 'damaged':
      return 'Damaged';
    default:
      return 'N/A';
  }
}

export const AreaSection: React.FC<Props> = ({
  area,
  index,
  reportId,
  linkedMoveInArea,
  linkedMoveInDate,
  isLocked = false,
  onUpdate,
  onDelete
}) => {
  const [isOpen, setIsOpen] = useState(index === 0);
  const [newItemName, setNewItemName] = useState('');
  const [showAddItem, setShowAddItem] = useState(false);
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [activePhotoItemId, setActivePhotoItemId] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<{ photo: InspectionPhoto; title: string } | null>(null);
  const itemFileInputRef = useRef<HTMLInputElement>(null);

  const isCompareMode = Boolean(linkedMoveInArea);

  const handleRatingChange = (overallCondition: ConditionRating) => {
    if (isLocked) return;
    onUpdate({ ...area, overallCondition });
  };

  const handleItemRating = (itemId: string, condition: ConditionRating) => {
    if (isLocked) return;
    const updatedItems = area.items.map((item) =>
      item.id === itemId ? { ...item, condition } : item
    );
    onUpdate({ ...area, items: updatedItems });
  };

  const handleItemComment = (itemId: string, comment: string) => {
    if (isLocked) return;
    const updatedItems = area.items.map((item) =>
      item.id === itemId ? { ...item, comment } : item
    );
    onUpdate({ ...area, items: updatedItems });
  };

  const triggerItemPhotoUpload = (itemId: string) => {
    if (isLocked || uploadingItemId) return;
    setActivePhotoItemId(itemId);
    itemFileInputRef.current?.click();
  };

  const handleItemPhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetItemId = activePhotoItemId;
    if (e.target) e.target.value = '';
    if (!file || !targetItemId || isLocked) return;

    setUploadingItemId(targetItemId);
    try {
      const uploaded = await compressAndUploadPhoto(file, { reportId });
      const itemPhoto: InspectionPhoto = {
        ...uploaded,
        itemId: targetItemId
      };
      const updatedItems = area.items.map((item) =>
        item.id === targetItemId ? { ...item, photo: itemPhoto } : item
      );
      onUpdate({ ...area, items: updatedItems });
    } catch (err) {
      console.error('Item photo upload error:', err);
      const msg = err instanceof Error ? err.message : 'Please try again.';
      alert(`Error uploading item photo to Cloudflare R2: ${msg}`);
    } finally {
      setUploadingItemId(null);
      setActivePhotoItemId(null);
    }
  };

  const handleDeleteItemPhoto = (itemId: string) => {
    if (isLocked) return;
    if (!confirm('Remove this item photo?')) return;
    const updatedItems = area.items.map((item) => {
      if (item.id !== itemId) return item;
      const { photo: _removed, ...rest } = item;
      return rest;
    });
    onUpdate({ ...area, items: updatedItems });
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked || !newItemName.trim()) return;
    const newItem: RoomItem = {
      id: 'custom_item_' + Date.now(),
      name: newItemName.trim(),
      condition: 'clean',
      comment: ''
    };
    onUpdate({ ...area, items: [...area.items, newItem] });
    setNewItemName('');
    setShowAddItem(false);
  };

  const handleDeleteItem = (itemId: string) => {
    if (isLocked) return;
    onUpdate({ ...area, items: area.items.filter((i) => i.id !== itemId) });
  };

  const itemPhotoCount = area.items.filter((i) => Boolean(i.photo)).length;
  const photosCount = (area.photos?.length || 0) + itemPhotoCount;
  const issuesCount = area.items.filter((i) => i.condition === 'damaged' || i.condition === 'fair').length;

  return (
    <div className={`area-card ${area.overallCondition}`}>
      {/* Hidden input for per-item photo capture / upload */}
      <input
        ref={itemFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleItemPhotoSelected}
        className="hidden"
      />

      {/* Area Summary Header */}
      <div className="area-header" onClick={() => setIsOpen(!isOpen)}>
        <div className="area-title-group">
          <span className="area-index-badge">{index + 1}</span>
          <div>
            <h3 className="area-title">{area.name}</h3>
            <div className="area-meta-row">
              <span className={`condition-pill ${area.overallCondition}`}>
                {area.overallCondition === 'clean' && '✓ Clean / Good'}
                {area.overallCondition === 'fair' && '▲ Fair / Minor Wear'}
                {area.overallCondition === 'damaged' && '✕ Action Required'}
                {area.overallCondition === 'na' && '— Not Applicable'}
              </span>
              <span className="text-muted text-xs">• {area.items.length} checks</span>
              <span className="text-muted text-xs">• {photosCount} photos</span>
              {isCompareMode && (
                <span className="comparison-mode-pill">
                  <Columns2 size={11} />
                  <span>Move-In Linked</span>
                </span>
              )}
              {issuesCount > 0 && (
                <span className="badge-warning text-xs">
                  {issuesCount} item{issuesCount > 1 ? 's' : ''} flagged
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex-center gap-xs">
          {isLocked && <Lock size={14} className="text-emerald-400" />}
          <button
            type="button"
            className="btn-icon-subtle"
            aria-label={isOpen ? 'Collapse area' : 'Expand area'}
          >
            {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>
      </div>

      {/* Accordion Content */}
      {isOpen && (
        <div className="area-body">
          {/* Overall Area Condition Selector */}
          <div className="overall-selector-box">
            <span className="selector-label">Overall Area Condition:</span>
            <div className="rating-toggle-group">
              <button
                type="button"
                disabled={isLocked}
                onClick={() => handleRatingChange('clean')}
                className={`rating-btn clean ${area.overallCondition === 'clean' ? 'active' : ''}`}
              >
                <CheckCircle2 size={14} />
                <span>Clean</span>
              </button>
              <button
                type="button"
                disabled={isLocked}
                onClick={() => handleRatingChange('fair')}
                className={`rating-btn fair ${area.overallCondition === 'fair' ? 'active' : ''}`}
              >
                <AlertTriangle size={14} />
                <span>Fair Wear</span>
              </button>
              <button
                type="button"
                disabled={isLocked}
                onClick={() => handleRatingChange('damaged')}
                className={`rating-btn damaged ${area.overallCondition === 'damaged' ? 'active' : ''}`}
              >
                <XCircle size={14} />
                <span>Damaged</span>
              </button>
              <button
                type="button"
                disabled={isLocked}
                onClick={() => handleRatingChange('na')}
                className={`rating-btn na ${area.overallCondition === 'na' ? 'active' : ''}`}
              >
                <MinusCircle size={14} />
                <span>N/A</span>
              </button>
            </div>
          </div>

          {/* Fixtures & Items Checklist (Side-by-Side when Move-Out is linked to Move-In) */}
          <div className="items-checklist-card">
            <div className="flex-between mb-sm">
              <span className="text-xs font-bold uppercase tracking-wider text-muted flex-center gap-xs">
                {isCompareMode && <Columns2 size={13} className="text-sky-400" />}
                <span>
                  {isCompareMode
                    ? 'Move-In vs Move-Out Item Comparison'
                    : 'Room Fixtures & Condition Checks'}
                </span>
              </span>
              {!isLocked && (
                <button
                  type="button"
                  onClick={() => setShowAddItem(!showAddItem)}
                  className="btn-link text-xs flex-center gap-xs"
                >
                  <Plus size={13} />
                  <span>Add Item</span>
                </button>
              )}
            </div>

            {!isLocked && showAddItem && (
              <form onSubmit={handleAddItem} className="add-item-form mb-sm">
                <input
                  type="text"
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  placeholder="e.g. Walls, Flooring, Appliances, Fixtures"
                  className="input-text text-xs flex-1"
                  autoFocus
                />
                <button type="submit" className="btn-primary btn-sm">Add</button>
                <button type="button" onClick={() => setShowAddItem(false)} className="btn-secondary btn-sm">Cancel</button>
              </form>
            )}

            <div className="items-list">
              {area.items.map((item, itemIdx) => {
                const moveInItem = findMatchingMoveInItem(linkedMoveInArea, item, itemIdx);
                const isUploadingThis = uploadingItemId === item.id;

                if (isCompareMode) {
                  return (
                    <div key={item.id} className="comparison-item-card">
                      <div className="comparison-item-header">
                        <span className="item-name">{item.name}</span>
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            className="btn-icon-subtle text-muted hover:text-danger"
                            title="Remove check item"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>

                      <div className="comparison-split-grid">
                        {/* LEFT: Original Move-In Baseline */}
                        <div className="comparison-pane move-in-pane">
                          <div className="comparison-pane-header">
                            <span className="comparison-badge move-in">
                              MOVE-IN {linkedMoveInDate ? `• ${linkedMoveInDate}` : ''}
                            </span>
                            {moveInItem && (
                              <span className={`micro-pill ${moveInItem.condition} active`}>
                                {conditionLabel(moveInItem.condition)}
                              </span>
                            )}
                          </div>

                          <div className="comparison-photo-slot">
                            {moveInItem?.photo?.dataUrl ? (
                              <div className="comparison-photo-preview">
                                <img
                                  src={moveInItem.photo.dataUrl}
                                  alt={`Move-In: ${item.name}`}
                                  className="comparison-photo-img"
                                  onClick={() =>
                                    setLightboxPhoto({
                                      photo: moveInItem.photo!,
                                      title: `Move-In Baseline • ${area.name} — ${item.name}`
                                    })
                                  }
                                />
                                <button
                                  type="button"
                                  className="btn-icon-blur comparison-zoom-btn"
                                  title="Inspect Move-In photo"
                                  onClick={() =>
                                    setLightboxPhoto({
                                      photo: moveInItem.photo!,
                                      title: `Move-In Baseline • ${area.name} — ${item.name}`
                                    })
                                  }
                                >
                                  <Maximize2 size={12} />
                                </button>
                              </div>
                            ) : (
                              <div className="comparison-photo-empty">
                                <Camera size={16} className="text-muted" />
                                <span>No Move-In photo</span>
                              </div>
                            )}
                          </div>

                          <p className="comparison-baseline-note">
                            {moveInItem?.comment
                              ? `"${moveInItem.comment}"`
                              : 'No Move-In note recorded'}
                          </p>
                        </div>

                        {/* RIGHT: New Move-Out Current */}
                        <div className="comparison-pane move-out-pane">
                          <div className="comparison-pane-header">
                            <span className="comparison-badge move-out">MOVE-OUT NOW</span>
                            <div className="item-pills">
                              <button
                                type="button"
                                disabled={isLocked}
                                onClick={() => handleItemRating(item.id, 'clean')}
                                className={`micro-pill clean ${item.condition === 'clean' ? 'active' : ''}`}
                              >
                                Clean
                              </button>
                              <button
                                type="button"
                                disabled={isLocked}
                                onClick={() => handleItemRating(item.id, 'fair')}
                                className={`micro-pill fair ${item.condition === 'fair' ? 'active' : ''}`}
                              >
                                Fair
                              </button>
                              <button
                                type="button"
                                disabled={isLocked}
                                onClick={() => handleItemRating(item.id, 'damaged')}
                                className={`micro-pill damaged ${item.condition === 'damaged' ? 'active' : ''}`}
                              >
                                Damaged
                              </button>
                            </div>
                          </div>

                          <div className="comparison-photo-slot">
                            {isUploadingThis ? (
                              <div className="comparison-photo-empty">
                                <Loader2 size={18} className="animate-spin text-accent" />
                                <span>Compressing &amp; uploading...</span>
                              </div>
                            ) : item.photo?.dataUrl ? (
                              <div className="comparison-photo-preview">
                                <img
                                  src={item.photo.dataUrl}
                                  alt={`Move-Out: ${item.name}`}
                                  className="comparison-photo-img"
                                  onClick={() =>
                                    setLightboxPhoto({
                                      photo: item.photo!,
                                      title: `Move-Out • ${area.name} — ${item.name}`
                                    })
                                  }
                                />
                                <div className="comparison-photo-actions">
                                  <button
                                    type="button"
                                    className="btn-icon-blur"
                                    title="Inspect Move-Out photo"
                                    onClick={() =>
                                      setLightboxPhoto({
                                        photo: item.photo!,
                                        title: `Move-Out • ${area.name} — ${item.name}`
                                      })
                                    }
                                  >
                                    <Maximize2 size={12} />
                                  </button>
                                  {!isLocked && (
                                    <>
                                      <button
                                        type="button"
                                        className="btn-icon-blur"
                                        title="Replace Move-Out photo"
                                        onClick={() => triggerItemPhotoUpload(item.id)}
                                      >
                                        <Camera size={12} />
                                      </button>
                                      <button
                                        type="button"
                                        className="btn-icon-blur text-danger"
                                        title="Remove Move-Out photo"
                                        onClick={() => handleDeleteItemPhoto(item.id)}
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isLocked}
                                onClick={() => triggerItemPhotoUpload(item.id)}
                                className="comparison-photo-upload-btn"
                              >
                                <Camera size={16} className="text-accent" />
                                <span>{isLocked ? 'No Move-Out photo' : 'Add Move-Out Photo'}</span>
                              </button>
                            )}
                          </div>

                          <input
                            type="text"
                            disabled={isLocked}
                            value={item.comment}
                            onChange={(e) => handleItemComment(item.id, e.target.value)}
                            placeholder={
                              isLocked
                                ? 'Locked'
                                : item.condition !== 'clean'
                                ? 'Describe change/damage vs Move-In...'
                                : 'Move-Out note (optional)...'
                            }
                            className={`item-comment-input ${item.condition !== 'clean' ? 'highlight' : ''}`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                }

                // Standard Mode (Move-In / Routine / Pre-Purchase) with per-item photo support
                return (
                  <div key={item.id} className="item-row">
                    <div className="item-main">
                      <span className="item-name">{item.name}</span>

                      {/* Micro Rating Pills */}
                      <div className="item-pills">
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => handleItemRating(item.id, 'clean')}
                          className={`micro-pill clean ${item.condition === 'clean' ? 'active' : ''}`}
                          title="Clean / Good"
                        >
                          Clean
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => handleItemRating(item.id, 'fair')}
                          className={`micro-pill fair ${item.condition === 'fair' ? 'active' : ''}`}
                          title="Fair / Minor Wear"
                        >
                          Fair
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => handleItemRating(item.id, 'damaged')}
                          className={`micro-pill damaged ${item.condition === 'damaged' ? 'active' : ''}`}
                          title="Action Required"
                        >
                          Damaged
                        </button>
                      </div>
                    </div>

                    {/* Comment + Quick Item Photo Slot */}
                    <div className="item-comment-row">
                      <input
                        type="text"
                        disabled={isLocked}
                        value={item.comment}
                        onChange={(e) => handleItemComment(item.id, e.target.value)}
                        placeholder={
                          isLocked
                            ? 'Locked'
                            : item.condition !== 'clean'
                            ? "Describe defect/wear (e.g. 'Scuff mark near skirting', 'Latch stiff')"
                            : 'Optional note...'
                        }
                        className={`item-comment-input ${item.condition !== 'clean' ? 'highlight' : ''}`}
                      />

                      {isUploadingThis ? (
                        <span className="item-photo-chip uploading">
                          <Loader2 size={12} className="animate-spin" />
                        </span>
                      ) : item.photo?.dataUrl ? (
                        <div className="item-photo-thumb-wrap">
                          <img
                            src={item.photo.dataUrl}
                            alt={item.name}
                            className="item-photo-mini-thumb"
                            onClick={() =>
                              setLightboxPhoto({
                                photo: item.photo!,
                                title: `${area.name} — ${item.name}`
                              })
                            }
                          />
                          {!isLocked && (
                            <button
                              type="button"
                              onClick={() => handleDeleteItemPhoto(item.id)}
                              className="item-photo-mini-del"
                              title="Remove item photo"
                            >
                              <X size={10} />
                            </button>
                          )}
                        </div>
                      ) : !isLocked ? (
                        <button
                          type="button"
                          onClick={() => triggerItemPhotoUpload(item.id)}
                          className="item-photo-chip"
                          title={`Attach baseline photo for ${item.name}`}
                        >
                          <Camera size={12} />
                          <span className="hidden sm:inline">Photo</span>
                        </button>
                      ) : null}

                      {!isLocked && (
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          className="btn-icon-subtle text-muted hover:text-danger"
                          title="Remove check item"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Area General Notes */}
          <div className="area-notes-card">
            <label className="text-xs font-bold text-muted uppercase tracking-wider block mb-xs">
              Area Observations &amp; Inspector Comments
            </label>
            {isCompareMode && linkedMoveInArea?.notes && (
              <p className="comparison-area-baseline-note mb-xs">
                <strong>Move-In Note ({linkedMoveInDate || 'Baseline'}):</strong> {linkedMoveInArea.notes}
              </p>
            )}
            <textarea
              disabled={isLocked}
              value={area.notes}
              onChange={(e) => onUpdate({ ...area, notes: e.target.value })}
              placeholder={
                isLocked
                  ? 'Report is locked and read-only.'
                  : `General condition notes for ${area.name} (e.g., 'Freshly painted, carpet professionally steam cleaned')...`
              }
              rows={2}
              className="textarea-input"
            />
          </div>

          {/* Move-In Room-Level Photos Reference Strip when in Compare Mode */}
          {isCompareMode && linkedMoveInArea && linkedMoveInArea.photos.length > 0 && (
            <div className="move-in-room-ref-card">
              <div className="flex-between mb-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-sky-400">
                  Move-In Room Photos Reference ({linkedMoveInArea.photos.length})
                </span>
                {linkedMoveInDate && (
                  <span className="text-xs text-muted">{linkedMoveInDate}</span>
                )}
              </div>
              <div className="move-in-ref-strip">
                {linkedMoveInArea.photos.map((p) => (
                  <div
                    key={p.id}
                    className="move-in-ref-thumb"
                    onClick={() =>
                      setLightboxPhoto({
                        photo: p,
                        title: `Move-In Room Photo • ${area.name}`
                      })
                    }
                  >
                    <img src={p.dataUrl} alt={p.caption || area.name} />
                    {p.caption && <span className="move-in-ref-cap">{p.caption}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Evidence Photos Manager */}
          <PhotoManager
            photos={area.photos}
            areaName={area.name}
            reportId={reportId}
            readOnly={isLocked}
            onChange={(photos) => onUpdate({ ...area, photos })}
          />

          {/* Delete Area Option */}
          {onDelete && !isLocked && (
            <div className="delete-area-row">
              <button
                type="button"
                onClick={onDelete}
                className="btn-danger-outline btn-sm flex-center gap-xs"
              >
                <Trash2 size={13} />
                <span>Remove this Area</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Item / Move-In Lightbox Modal */}
      {lightboxPhoto && (
        <div className="lightbox-backdrop" onClick={() => setLightboxPhoto(null)}>
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-header">
              <div>
                <h3 className="lightbox-title">{lightboxPhoto.title}</h3>
                <p className="lightbox-subtitle">
                  Captured {new Date(lightboxPhoto.photo.takenAt).toUTCString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="btn-icon-circle"
              >
                <X size={18} />
              </button>
            </div>
            <div className="lightbox-image-container">
              <img
                src={lightboxPhoto.photo.dataUrl}
                alt={lightboxPhoto.title}
                className="lightbox-full-img"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
