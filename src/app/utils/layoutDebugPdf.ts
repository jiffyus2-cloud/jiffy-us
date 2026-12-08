// ============================================================================
// PDF de revisión de layouts
// ============================================================================
// Herramienta de la pestaña Debug del panel: un PDF con TODAS las páginas
// internas de todos los tamaños, cada una a su medida real de impresión, para
// revisar de un vistazo cómo salen las medidas sin tener que armar un pedido.
//
// Se dibuja en vectores con la misma fuente de verdad que la impresión
// (`getInnerPageSizeCm` para la hoja y `getPageSlots` para los marcos), así que
// lo que se mide aquí es exactamente lo que el PDF del interior usa. Cada marco
// lleva su número y su medida en cm, y los bordes de la hoja una regla en cm.
// ============================================================================

import jsPDF from 'jspdf';
import {
  getAllowedPhotosPerPage,
  getInnerPageSizeCm,
  getPageVariants,
  type SlotRect,
} from './pageLayouts';

/** Los cuatro tamaños del catálogo, con la cadena que guarda `customization.size`. */
export const LAYOUT_DEBUG_SIZES = [
  { size: 'Cuadrado 20x20 cm', label: 'Cuadrado 20x20' },
  { size: 'Cuadrado 30x30 cm', label: 'Cuadrado 30x30' },
  { size: 'Vertical 28x21 cm', label: 'Vertical' },
  { size: 'Horizontal 21x28 cm', label: 'Horizontal' },
] as const;

export interface LayoutDebugPage {
  sizeLabel: string;
  wCm: number;
  hCm: number;
  photos: number;
  variantId: string;
  variantLabel: string;
  slots: SlotRect[];
}

/** Todas las páginas que se pueden imprimir, en el orden en que salen en el PDF. */
export function listLayoutDebugPages(): LayoutDebugPage[] {
  const pages: LayoutDebugPage[] = [];
  for (const { size, label } of LAYOUT_DEBUG_SIZES) {
    const { wCm, hCm } = getInnerPageSizeCm(size);
    for (const photos of getAllowedPhotosPerPage(size)) {
      for (const variant of getPageVariants(photos, size)) {
        pages.push({
          sizeLabel: label, wCm, hCm, photos,
          variantId: variant.id, variantLabel: variant.label, slots: variant.slots,
        });
      }
    }
  }
  return pages;
}

const fmt = (cm: number) => cm.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');

function drawRuler(pdf: jsPDF, wCm: number, hCm: number) {
  pdf.setDrawColor(150);
  pdf.setLineWidth(0.01);
  pdf.setFontSize(4);
  pdf.setTextColor(150);
  for (let x = 1; x < wCm; x++) {
    const len = x % 5 === 0 ? 0.4 : 0.2;
    pdf.line(x, 0, x, len);
    pdf.line(x, hCm, x, hCm - len);
    if (x % 5 === 0) pdf.text(String(x), x, 0.6, { align: 'center' });
  }
  for (let y = 1; y < hCm; y++) {
    const len = y % 5 === 0 ? 0.4 : 0.2;
    pdf.line(0, y, len, y);
    pdf.line(wCm, y, wCm - len, y);
    if (y % 5 === 0) pdf.text(String(y), 0.5, y + 0.05, { baseline: 'middle' });
  }
}

function drawPage(pdf: jsPDF, page: LayoutDebugPage, index: number, total: number) {
  const { wCm, hCm } = page;

  page.slots.forEach((s, i) => {
    const x = (s.x / 100) * wCm;
    const y = (s.y / 100) * hCm;
    const w = (s.w / 100) * wCm;
    const h = (s.h / 100) * hCm;
    pdf.setFillColor(i % 2 === 0 ? 214 : 196, i % 2 === 0 ? 228 : 216, 247);
    pdf.setDrawColor(40, 80, 160);
    pdf.setLineWidth(0.03);
    pdf.rect(x, y, w, h, 'FD');

    pdf.setTextColor(30, 50, 110);
    pdf.setFontSize(Math.max(6, Math.min(16, Math.min(w, h) * 4)));
    pdf.text(String(i + 1), x + w / 2, y + h / 2 - 0.15, { align: 'center', baseline: 'bottom' });
    pdf.setFontSize(Math.max(4.5, Math.min(9, Math.min(w, h) * 2)));
    pdf.text(`${fmt(w)} × ${fmt(h)} cm`, x + w / 2, y + h / 2 + 0.1, { align: 'center', baseline: 'top' });
    pdf.setFontSize(4.5);
    pdf.text(`x ${fmt(x)}  y ${fmt(y)}`, x + w / 2, y + h / 2 + 0.55, { align: 'center', baseline: 'top' });
  });

  // Borde de corte de la hoja.
  pdf.setDrawColor(220, 30, 30);
  pdf.setLineWidth(0.02);
  pdf.rect(0, 0, wCm, hCm, 'S');

  drawRuler(pdf, wCm, hCm);

  // Ficha de la página, abajo a la izquierda (encima de la regla).
  pdf.setTextColor(200, 20, 20);
  pdf.setFontSize(7);
  pdf.text(
    `${page.sizeLabel} · hoja ${fmt(wCm)} × ${fmt(hCm)} cm · ${page.photos} foto${page.photos === 1 ? '' : 's'} · ${page.variantLabel} (${page.variantId}) · ${index + 1}/${total}`,
    0.7, hCm - 0.5,
  );
}

/** Arma el PDF completo: una hoja por layout, cada una a su medida real. */
export function buildLayoutDebugPdf(): jsPDF {
  const pages = listLayoutDebugPages();
  const first = pages[0];
  const pdf = new jsPDF({
    orientation: first.wCm > first.hCm ? 'landscape' : 'portrait',
    unit: 'cm',
    format: [first.wCm, first.hCm],
  });
  pages.forEach((page, i) => {
    if (i > 0) pdf.addPage([page.wCm, page.hCm], page.wCm > page.hCm ? 'landscape' : 'portrait');
    drawPage(pdf, page, i, pages.length);
  });
  return pdf;
}
