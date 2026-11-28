import { jsPDF } from 'jspdf';
import type { InspectionReport } from '../types/inspection';

/**
 * Loads an image from a public R2 URL (or legacy dataUrl) and converts it to a
 * JPEG data URL so jsPDF can embed WebP/remote photos reliably.
 */
async function loadPhotoForPdf(src: string): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith('data:image/jpeg') || src.startsWith('data:image/png')) {
    return src;
  }

  try {
    let objectUrl: string | null = null;
    let imgSrc = src;

    if (src.startsWith('http://') || src.startsWith('https://')) {
      const response = await fetch(src, { mode: 'cors' });
      if (!response.ok) return null;
      const blob = await response.blob();
      objectUrl = URL.createObjectURL(blob);
      imgSrc = objectUrl;
    }

    return await new Promise<string | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width || 800;
          canvas.height = img.naturalHeight || img.height || 600;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        } catch {
          resolve(null);
        } finally {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        resolve(null);
      };
      img.src = imgSrc;
    });
  } catch {
    return null;
  }
}

/**
 * Generates an executive A4 PDF Inspection Report directly in the client browser.
 * Capped to standard A4 (210 x 297 mm) with clean typography, page breaks, photo appendix,
 * and signature blocks.
 */
export async function generateA4PDF(
  report: InspectionReport,
  linkedMoveInReport?: InspectionReport | null
): Promise<Blob> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let currentY = margin;
  const generatedAtUtc = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const lockedAtUtc = report.signedAt
    ? new Date(report.signedAt).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
    : null;

  const primaryColor = [15, 23, 42]; // Slate 900 #0F172A
  const accentColor = [2, 132, 199]; // Sky 600 #0284C7
  const borderColor = [226, 232, 240]; // Slate 200 #E2E8F0
  const textMuted = [100, 116, 139]; // Slate 500 #64748B

  const checkPageBreak = (neededHeight: number) => {
    if (currentY + neededHeight > pageHeight - margin - 10) {
      doc.addPage();
      currentY = margin + 12; // Leave room for running header
      renderRunningHeader();
    }
  };

  const renderRunningHeader = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
    doc.text(report.propertyAddress || 'Property Inspection Report', margin, margin);
    const dateFormatted = new Date(report.inspectionDate).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
    doc.text(dateFormatted, pageWidth - margin, margin, { align: 'right' });
    doc.setDrawColor(borderColor[0], borderColor[1], borderColor[2]);
    doc.setLineWidth(0.3);
    doc.line(margin, margin + 2, pageWidth - margin, margin + 2);
  };

  // ==========================================
  // PAGE 1: COVER & EXECUTIVE SUMMARY
  // ==========================================

  // Header Banner
  doc.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.rect(margin, currentY, contentWidth, 26, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text('PROPERTY CONDITION REPORT', margin + 8, currentY + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(224, 242, 254);
  const typeLabel = report.inspectionType.toUpperCase().replace('-', ' ') + ' INSPECTION';
  doc.text(`${typeLabel} • ${report.inspectorCompany || 'InspectNow Official'}`, margin + 8, currentY + 19);

  if (report.isLocked && lockedAtUtc) {
    doc.setFillColor(16, 185, 129);
    doc.roundedRect(margin + contentWidth - 54, currentY + 5, 48, 15, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text('LOCKED & VERIFIED', margin + contentWidth - 30, currentY + 11, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.text(lockedAtUtc, margin + contentWidth - 30, currentY + 16.5, { align: 'center' });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`Generated: ${generatedAtUtc}`, margin + contentWidth - 6, currentY + 19, { align: 'right' });
  }

  currentY += 32;

  // Property Details Card
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(borderColor[0], borderColor[1], borderColor[2]);
  doc.roundedRect(margin, currentY, contentWidth, 48, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text('1. PROPERTY & INSPECTION DETAILS', margin + 6, currentY + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);

  // Left Column
  doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
  doc.text('Property Address:', margin + 6, currentY + 17);
  doc.text('Inspection Date:', margin + 6, currentY + 25);
  doc.text('Tenant / Client:', margin + 6, currentY + 33);
  doc.text('Landlord / Agency:', margin + 6, currentY + 41);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text(report.propertyAddress || 'N/A', margin + 38, currentY + 17);
  doc.text(report.inspectionDate || 'N/A', margin + 38, currentY + 25);
  doc.text(report.tenantName || 'N/A', margin + 38, currentY + 33);
  doc.text(report.landlordName || 'N/A', margin + 38, currentY + 41);

  // Right Column
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
  doc.text('Lead Inspector:', margin + 105, currentY + 17);
  doc.text('Inspector Phone:', margin + 105, currentY + 25);
  doc.text('Inspector Email:', margin + 105, currentY + 33);

  const isRoutine = report.inspectionType === 'routine';
  if (!isRoutine) {
    doc.text('Keys Handover:', margin + 105, currentY + 41);
  } else {
    doc.text('Inspection Nature:', margin + 105, currentY + 41);
  }

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text(report.inspectorName || 'N/A', margin + 135, currentY + 17);
  doc.text(report.inspectorPhone || 'N/A', margin + 135, currentY + 25);
  doc.text(report.inspectorEmail || 'N/A', margin + 135, currentY + 33);

  if (!isRoutine) {
    doc.text(`${report.keysHandover?.keysProvided || 0} Keys / ${report.keysHandover?.remotesProvided || 0} Remotes`, margin + 135, currentY + 41);
  } else {
    doc.text('Periodic Tenancy Routine', margin + 135, currentY + 41);
  }

  currentY += 54;

  // Executive Summary Box
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, currentY, contentWidth, 28, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text('2. EXECUTIVE SUMMARY & OVERALL CONDITION', margin + 6, currentY + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const summaryText = report.generalSummary || 'All inspected areas were recorded in detail with photos and condition ratings below.';
  const splitSummary = doc.splitTextToSize(summaryText, contentWidth - 12);
  doc.text(splitSummary, margin + 6, currentY + 14);

  currentY += 34;

  // Summary Metrics Pills
  const cleanCount = report.areas.filter(a => a.overallCondition === 'clean').length;
  const fairCount = report.areas.filter(a => a.overallCondition === 'fair').length;
  const damagedCount = report.areas.filter(a => a.overallCondition === 'damaged').length;
  const totalPhotos = report.areas.reduce(
    (acc, a) => acc + (a.photos?.length || 0) + (a.items?.filter((i) => Boolean(i.photo)).length || 0),
    0
  );

  const pillWidth = (contentWidth - 9) / 4;
  const renderStatPill = (x: number, label: string, val: string, bg: number[], textColor: number[]) => {
    doc.setFillColor(bg[0], bg[1], bg[2]);
    doc.roundedRect(x, currentY, pillWidth, 16, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(textColor[0], textColor[1], textColor[2]);
    doc.text(val, x + pillWidth / 2, currentY + 7.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(label, x + pillWidth / 2, currentY + 12.5, { align: 'center' });
  };

  renderStatPill(margin, 'Clean / Undamaged', `${cleanCount}`, [220, 252, 231], [22, 101, 52]);
  renderStatPill(margin + pillWidth + 3, 'Fair / Minor Wear', `${fairCount}`, [254, 243, 199], [146, 64, 14]);
  renderStatPill(margin + (pillWidth + 3) * 2, 'Action / Damaged', `${damagedCount}`, [254, 226, 226], [153, 27, 27]);
  renderStatPill(margin + (pillWidth + 3) * 3, 'Evidence Photos', `${totalPhotos}`, [224, 242, 254], [7, 89, 133]);

  currentY += 22;

  // Area Quick Index Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text('3. INSPECTED AREAS OVERVIEW', margin, currentY + 4);
  currentY += 8;

  // Table header
  doc.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.rect(margin, currentY, contentWidth, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('Area / Room', margin + 4, currentY + 4.8);
  doc.text('Condition Rating', margin + 80, currentY + 4.8);
  doc.text('Checklist Items', margin + 120, currentY + 4.8);
  doc.text('Photos', margin + 160, currentY + 4.8);
  currentY += 7;

  report.areas.forEach((area, idx) => {
    checkPageBreak(8);
    const isEven = idx % 2 === 0;
    doc.setFillColor(isEven ? 255 : 248, isEven ? 255 : 250, isEven ? 255 : 252);
    doc.rect(margin, currentY, contentWidth, 6.5, 'F');
    doc.setDrawColor(borderColor[0], borderColor[1], borderColor[2]);
    doc.line(margin, currentY + 6.5, margin + contentWidth, currentY + 6.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.text(area.name, margin + 4, currentY + 4.5);

    // Condition pill badge
    let badgeText = 'CLEAN';
    let badgeBg = [220, 252, 231];
    let badgeColor = [22, 101, 52];
    if (area.overallCondition === 'fair') {
      badgeText = 'FAIR WEAR';
      badgeBg = [254, 243, 199];
      badgeColor = [146, 64, 14];
    } else if (area.overallCondition === 'damaged') {
      badgeText = 'DAMAGED';
      badgeBg = [254, 226, 226];
      badgeColor = [153, 27, 27];
    }

    doc.setFillColor(badgeBg[0], badgeBg[1], badgeBg[2]);
    doc.roundedRect(margin + 80, currentY + 1.2, 22, 4.2, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(badgeColor[0], badgeColor[1], badgeColor[2]);
    doc.text(badgeText, margin + 91, currentY + 4.2, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
    doc.text(`${area.items?.length || 0} fixtures`, margin + 120, currentY + 4.5);
    doc.text(`${area.photos?.length || 0} photos`, margin + 160, currentY + 4.5);

    currentY += 6.5;
  });

  // ==========================================
  // PAGE 2+: DETAILED ROOM CHECKLISTS
  // ==========================================
  doc.addPage();
  currentY = margin + 12;
  renderRunningHeader();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text('4. DETAILED FIXTURE & ROOM CHECKLISTS', margin, currentY);
  currentY += 8;

  report.areas.forEach((area) => {
    checkPageBreak(25);

    // Area Header
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(margin, currentY, contentWidth, 8, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.text(`Area: ${area.name}`, margin + 4, currentY + 5.5);

    // Rating text on right
    doc.setFontSize(8);
    const condStr = `Condition: ${area.overallCondition.toUpperCase()}`;
    doc.text(condStr, pageWidth - margin - 4, currentY + 5.5, { align: 'right' });
    currentY += 10;

    // Items table
    if (area.items && area.items.length > 0) {
      area.items.forEach((item, itemIdx) => {
        checkPageBreak(7);
        const isAlt = itemIdx % 2 === 1;
        if (isAlt) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin + 4, currentY, contentWidth - 8, 6, 'F');
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
        doc.text(`• ${item.name}`, margin + 6, currentY + 4.2);

        // Condition
        let tag = 'Clean';
        doc.setTextColor(22, 101, 52);
        if (item.condition === 'fair') {
          tag = 'Fair';
          doc.setTextColor(146, 64, 14);
        } else if (item.condition === 'damaged') {
          tag = 'Damaged';
          doc.setTextColor(153, 27, 27);
        } else if (item.condition === 'na') {
          tag = 'N/A';
          doc.setTextColor(100, 116, 139);
        }
        doc.setFont('helvetica', 'bold');
        doc.text(tag, margin + 90, currentY + 4.2);

        // Comment
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
        const comment = item.comment ? item.comment : 'No defect noted';
        const truncatedComment = comment.length > 45 ? comment.substring(0, 42) + '...' : comment;
        doc.text(truncatedComment, margin + 115, currentY + 4.2);

        currentY += 6;
      });
    }

    if (area.notes && area.notes.trim().length > 0) {
      checkPageBreak(8);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
      doc.text(`Notes: ${area.notes}`, margin + 6, currentY + 4);
      currentY += 6;
    }

    currentY += 4;
  });

  // ==========================================
  // SIDE-BY-SIDE MOVE-IN VS MOVE-OUT COMPARISON (IF LINKED)
  // ==========================================
  if (report.inspectionType === 'move-out' && linkedMoveInReport) {
    interface ComparisonRow {
      areaName: string;
      itemName: string;
      moveInCondition: string;
      moveInComment: string;
      moveInPhotoUrl?: string;
      moveInTakenAt?: string;
      moveOutCondition: string;
      moveOutComment: string;
      moveOutPhotoUrl?: string;
      moveOutTakenAt?: string;
    }

    const comparisonRows: ComparisonRow[] = [];
    report.areas.forEach((area, areaIdx) => {
      const moveInArea =
        linkedMoveInReport.areas.find(
          (a) => a.name.trim().toLowerCase() === area.name.trim().toLowerCase()
        ) || linkedMoveInReport.areas[areaIdx];

      area.items.forEach((item, itemIdx) => {
        const moveInItem =
          moveInArea?.items.find(
            (mi) => mi.name.trim().toLowerCase() === item.name.trim().toLowerCase()
          ) || moveInArea?.items[itemIdx];

        if (item.photo?.dataUrl || moveInItem?.photo?.dataUrl || item.condition !== moveInItem?.condition) {
          comparisonRows.push({
            areaName: area.name,
            itemName: item.name,
            moveInCondition: (moveInItem?.condition || 'clean').toUpperCase(),
            moveInComment: moveInItem?.comment || 'No Move-In note',
            moveInPhotoUrl: moveInItem?.photo?.dataUrl,
            moveInTakenAt: moveInItem?.photo?.takenAt,
            moveOutCondition: item.condition.toUpperCase(),
            moveOutComment: item.comment || 'No Move-Out note',
            moveOutPhotoUrl: item.photo?.dataUrl,
            moveOutTakenAt: item.photo?.takenAt
          });
        }
      });
    });

    if (comparisonRows.length > 0) {
      const resolvedMoveIn = await Promise.all(
        comparisonRows.map((row) => (row.moveInPhotoUrl ? loadPhotoForPdf(row.moveInPhotoUrl) : Promise.resolve(null)))
      );
      const resolvedMoveOut = await Promise.all(
        comparisonRows.map((row) => (row.moveOutPhotoUrl ? loadPhotoForPdf(row.moveOutPhotoUrl) : Promise.resolve(null)))
      );

      doc.addPage();
      currentY = margin + 12;
      renderRunningHeader();

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
      doc.text('MOVE-IN vs MOVE-OUT SIDE-BY-SIDE COMPARISON', margin, currentY);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
      doc.text(
        `Move-In Baseline: ${linkedMoveInReport.inspectionDate}  |  Move-Out Inspection: ${report.inspectionDate}`,
        margin,
        currentY + 4.5
      );
      currentY += 10;

      const colW = (contentWidth - 6) / 2;
      const boxImgH = 44;
      const rowCardH = boxImgH + 22;

      comparisonRows.forEach((row, idx) => {
        checkPageBreak(rowCardH + 6);

        // Item banner
        doc.setFillColor(241, 245, 249);
        doc.roundedRect(margin, currentY, contentWidth, 6.5, 1, 1, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
        doc.text(`${row.areaName} — ${row.itemName}`, margin + 3, currentY + 4.5);
        currentY += 7.5;

        const drawSide = (
          x: number,
          label: string,
          cond: string,
          comment: string,
          imgData: string | null,
          takenAt: string | undefined,
          headerRgb: number[]
        ) => {
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(borderColor[0], borderColor[1], borderColor[2]);
          doc.roundedRect(x, currentY, colW, rowCardH - 7.5, 1.5, 1.5, 'FD');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7);
          doc.setTextColor(headerRgb[0], headerRgb[1], headerRgb[2]);
          doc.text(`${label} (${cond})`, x + 2.5, currentY + 4.5);

          if (takenAt) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6);
            doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
            const utc = new Date(takenAt).toISOString().replace('T', ' ').slice(0, 16) + 'Z';
            doc.text(utc, x + colW - 2.5, currentY + 4.5, { align: 'right' });
          }

          if (imgData) {
            try {
              doc.addImage(imgData, 'JPEG', x + 2.5, currentY + 6.5, colW - 5, boxImgH - 4);
            } catch {
              doc.setFillColor(226, 232, 240);
              doc.rect(x + 2.5, currentY + 6.5, colW - 5, boxImgH - 4, 'F');
            }
          } else {
            doc.setFillColor(241, 245, 249);
            doc.rect(x + 2.5, currentY + 6.5, colW - 5, boxImgH - 4, 'F');
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(7);
            doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
            doc.text('No photo captured', x + colW / 2, currentY + 26, { align: 'center' });
          }

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.8);
          doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
          const noteLines = doc.splitTextToSize(comment, colW - 5).slice(0, 2);
          doc.text(noteLines, x + 2.5, currentY + boxImgH + 6);
        };

        drawSide(
          margin,
          'MOVE-IN',
          row.moveInCondition,
          row.moveInComment,
          resolvedMoveIn[idx],
          row.moveInTakenAt,
          [2, 132, 199]
        );
        drawSide(
          margin + colW + 6,
          'MOVE-OUT',
          row.moveOutCondition,
          row.moveOutComment,
          resolvedMoveOut[idx],
          row.moveOutTakenAt,
          [217, 119, 6]
        );

        currentY += rowCardH - 4;
      });
    }
  }

  // ==========================================
  // PHOTO APPENDIX PAGES
  // ==========================================
  // Collect all room-level AND item-level photos with area names
  const allPhotosWithArea: Array<{ areaName: string; photo: typeof report.areas[0]['photos'][0] }> = [];
  report.areas.forEach(area => {
    if (area.items && area.items.length > 0) {
      area.items.forEach(item => {
        if (item.photo && item.photo.dataUrl) {
          allPhotosWithArea.push({
            areaName: `${area.name} • ${item.name}`,
            photo: {
              ...item.photo,
              caption: item.photo.caption || item.comment || `${item.name} (${item.condition})`
            }
          });
        }
      });
    }
    if (area.photos && area.photos.length > 0) {
      area.photos.forEach(photo => {
        allPhotosWithArea.push({ areaName: area.name, photo });
      });
    }
  });

  if (allPhotosWithArea.length > 0) {
    // Pre-fetch and convert all R2 / WebP photo URLs to JPEG data URLs for jsPDF
    const resolvedPhotoDataUrls = await Promise.all(
      allPhotosWithArea.map((entry) => loadPhotoForPdf(entry.photo.dataUrl))
    );

    doc.addPage();
    currentY = margin + 12;
    renderRunningHeader();

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.text('5. HIGH-RESOLUTION PHOTO EVIDENCE APPENDIX', margin, currentY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
    doc.text(`Total Evidence Photos: ${allPhotosWithArea.length} (Optimized for clarity & compact file size)`, margin, currentY + 4.5);
    currentY += 10;

    const photoColWidth = (contentWidth - 6) / 2; // ~88mm wide
    const maxImgH = 60; // 60mm tall photo display slot
    const cardHeight = maxImgH + 18; // Includes caption & metadata

    for (let i = 0; i < allPhotosWithArea.length; i += 2) {
      checkPageBreak(cardHeight + 4);

      const renderSinglePhotoCard = (
        item: typeof allPhotosWithArea[0],
        resolvedDataUrl: string | null,
        x: number
      ) => {
        // Card frame
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(borderColor[0], borderColor[1], borderColor[2]);
        doc.roundedRect(x, currentY, photoColWidth, cardHeight, 1.5, 1.5, 'FD');

        const maxImgW = photoColWidth - 4;

        // Clean neutral background for the photo frame
        doc.setFillColor(241, 245, 249);
        doc.roundedRect(x + 2, currentY + 2, maxImgW, maxImgH, 1, 1, 'F');

        // Calculate TRUE proportional aspect ratio to prevent squishing/stretching
        const origW = item.photo.width || 4;
        const origH = item.photo.height || 3;
        const imgAspect = origW / origH;
        const boxAspect = maxImgW / maxImgH;

        let renderW = maxImgW;
        let renderH = maxImgH;
        let renderX = x + 2;
        let renderY = currentY + 2;

        if (imgAspect > boxAspect) {
          // Wider than box (e.g. 16:9 landscape): fit to width, center vertically
          renderW = maxImgW;
          renderH = maxImgW / imgAspect;
          renderX = x + 2;
          renderY = currentY + 2 + (maxImgH - renderH) / 2;
        } else {
          // Taller than box (e.g. 3:4 portrait on mobile): fit to height, center horizontally
          renderH = maxImgH;
          renderW = maxImgH * imgAspect;
          renderX = x + 2 + (maxImgW - renderW) / 2;
          renderY = currentY + 2;
        }

        // Draw Image with exact original proportions
        try {
          if (!resolvedDataUrl) throw new Error('Photo could not be loaded');
          doc.addImage(resolvedDataUrl, 'JPEG', renderX, renderY, renderW, renderH);
        } catch (e) {
          doc.setFillColor(226, 232, 240);
          doc.rect(x + 2, currentY + 2, maxImgW, maxImgH, 'F');
          doc.setFontSize(8);
          doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
          doc.text('Photo Evidence', x + photoColWidth / 2, currentY + maxImgH / 2, { align: 'center' });
        }

        // Area & Caption Box
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
        doc.text(item.areaName, x + 3, currentY + maxImgH + 6);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
        const caption = item.photo.caption || 'Inspection photographic record';
        const splitCap = doc.splitTextToSize(caption, photoColWidth - 6);
        doc.text(splitCap, x + 3, currentY + maxImgH + 10.5);

        // Date and size tag
        const sizeKb = Math.round(item.photo.compressedSize / 1024);
        doc.setFontSize(6.5);
        doc.setTextColor(accentColor[0], accentColor[1], accentColor[2]);
        doc.text(`${new Date(item.photo.takenAt).toLocaleDateString()} • ${sizeKb} KB`, x + photoColWidth - 3, currentY + maxImgH + 6, { align: 'right' });
      };

      // Photo 1 (Left column)
      renderSinglePhotoCard(allPhotosWithArea[i], resolvedPhotoDataUrls[i], margin);

      // Photo 2 (Right column if exists)
      if (i + 1 < allPhotosWithArea.length) {
        renderSinglePhotoCard(
          allPhotosWithArea[i + 1],
          resolvedPhotoDataUrls[i + 1],
          margin + photoColWidth + 6
        );
      }

      currentY += cardHeight + 6;
    }
  }

  // ==========================================
  // FINAL PAGE: SIGNATURES & DECLARATIONS
  // ==========================================
  checkPageBreak(75);
  if (currentY > pageHeight - margin - 85) {
    doc.addPage();
    currentY = margin + 12;
    renderRunningHeader();
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text('6. DECLARATIONS & DIGITAL SIGNATURES', margin, currentY);
  currentY += 6;

  // Declaration text
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
  const declText =
    'By signing below, the inspector certifies that this property inspection was performed objectively and reflects the true condition of the premises on the date indicated. The tenant acknowledges receipt of this report and evidence photos.';
  doc.text(doc.splitTextToSize(declText, contentWidth), margin, currentY);
  currentY += 10;

  // Pre-load dual-party signatures (supports both Cloudflare R2 URLs and PNG data URLs)
  const landlordSigSrc = report.landlordSignatureUrl || report.signatures?.inspector?.signatureData || '';
  const tenantSigSrc = report.tenantSignatureUrl || report.signatures?.tenant?.signatureData || '';
  const [resolvedLandlordSig, resolvedTenantSig] = await Promise.all([
    landlordSigSrc ? loadPhotoForPdf(landlordSigSrc) : Promise.resolve(null),
    tenantSigSrc ? loadPhotoForPdf(tenantSigSrc) : Promise.resolve(null)
  ]);

  const sigBoxWidth = (contentWidth - 8) / 2;
  const sigBoxHeight = 46;

  // Landlord / Agent Signature Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(borderColor[0], borderColor[1], borderColor[2]);
  doc.roundedRect(margin, currentY, sigBoxWidth, sigBoxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text('Landlord / Agent Sign-Off', margin + 4, currentY + 6);

  if (resolvedLandlordSig) {
    try {
      doc.addImage(resolvedLandlordSig, 'JPEG', margin + 6, currentY + 8, sigBoxWidth - 12, 22);
    } catch {
      doc.text('(Digitally signed on file)', margin + 6, currentY + 20);
    }
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
    doc.text('(Signature pending)', margin + 6, currentY + 22);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text(`Name: ${report.signatures?.inspector?.name || report.inspectorName || 'Landlord / Agent'}`, margin + 4, currentY + 36);
  doc.text(`Date: ${report.signatures?.inspector?.date || report.inspectionDate}`, margin + 4, currentY + 41);

  // Tenant / Client Signature Box
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin + sigBoxWidth + 8, currentY, sigBoxWidth, sigBoxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text('Tenant Acknowledgement', margin + sigBoxWidth + 12, currentY + 6);

  if (resolvedTenantSig) {
    try {
      doc.addImage(resolvedTenantSig, 'JPEG', margin + sigBoxWidth + 14, currentY + 8, sigBoxWidth - 12, 22);
    } catch {
      doc.text('(Digitally signed on file)', margin + sigBoxWidth + 14, currentY + 20);
    }
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
    doc.text('(Tenant acknowledgement pending)', margin + sigBoxWidth + 14, currentY + 22);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text(`Name: ${report.signatures?.tenant?.name || report.tenantName || 'Tenant'}`, margin + sigBoxWidth + 12, currentY + 36);
  doc.text(`Date: ${report.signatures?.tenant?.date || report.inspectionDate}`, margin + sigBoxWidth + 12, currentY + 41);

  if (report.isLocked && lockedAtUtc) {
    currentY += sigBoxHeight + 6;
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(16, 185, 129);
    doc.roundedRect(margin, currentY, contentWidth, 10, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(6, 95, 70);
    doc.text(
      `CONDITION LOCKER SEALED • Dual-Party Signed & Read-Only Locked at ${lockedAtUtc}`,
      margin + contentWidth / 2,
      currentY + 6.2,
      { align: 'center' }
    );
  }

  // ==========================================
  // FOOTER: PAGE NUMBERS ON ALL PAGES
  // ==========================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(textMuted[0], textMuted[1], textMuted[2]);
    doc.setDrawColor(borderColor[0], borderColor[1], borderColor[2]);
    doc.setLineWidth(0.3);
    doc.line(margin, pageHeight - margin - 2, pageWidth - margin, pageHeight - margin - 2);

    doc.text('InspectNow Certified Inspection Report • Generated with Smart Compression', margin, pageHeight - margin + 2);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - margin + 2, { align: 'right' });
  }

  return doc.output('blob');
}

/**
 * Convenience helper to trigger a direct browser file download for the generated A4 PDF
 */
export async function downloadA4PDF(
  report: InspectionReport,
  linkedMoveInReport?: InspectionReport | null
): Promise<void> {
  const blob = await generateA4PDF(report, linkedMoveInReport);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const cleanAddress = (report.propertyAddress || 'Inspection_Report').replace(/[^a-zA-Z0-9]/g, '_');
  const fileName = `${cleanAddress}_${report.inspectionType}_${report.inspectionDate}.pdf`;
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 1-tap Share / Download: uses Web Share API with the PDF file on supported mobile/desktop browsers,
 * and falls back seamlessly to a direct browser download.
 */
export async function shareOrDownloadA4PDF(
  report: InspectionReport,
  linkedMoveInReport?: InspectionReport | null
): Promise<'shared' | 'downloaded'> {
  const blob = await generateA4PDF(report, linkedMoveInReport);
  const cleanAddress = (report.propertyAddress || 'Inspection_Report').replace(/[^a-zA-Z0-9]/g, '_');
  const fileName = `${cleanAddress}_${report.inspectionType}_${report.inspectionDate}.pdf`;
  const pdfFile = new File([blob], fileName, { type: 'application/pdf' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({
        title: `${report.propertyAddress || 'Property'} Inspection Report`,
        text: `Timestamped ${report.inspectionType.toUpperCase()} Property Condition Report (${report.inspectionDate})`,
        files: [pdfFile]
      });
      return 'shared';
    } catch (err) {
      // If user canceled native share sheet, don't force download
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
