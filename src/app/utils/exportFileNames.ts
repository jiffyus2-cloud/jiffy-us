/**
 * Prefijo de los archivos que se descargan al exportar un pedido:
 * `<iniciales>_<tipo>_<fecha>`, p. ej. `JoPe_ALB_20261103`.
 *  - iniciales: 2 primeras letras del nombre + 2 primeras del apellido del cliente.
 *  - tipo: ALB para álbumes, YC para calendarios.
 *  - fecha: última edición del producto (o la de creación si no hay), en formato AAAAMMDD.
 */

export type ExportProductCode = 'ALB' | 'YC';

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** Quita tildes y todo lo que no sea letra, para que el nombre sirva en un archivo. */
const cleanWord = (word: string): string =>
  word.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z]/g, '');

export const getClientInitials = (fullName?: string | null): string => {
  const words = String(fullName || '').trim().split(/\s+/).map(cleanWord).filter(Boolean);
  if (words.length === 0) return 'XX';
  const first = capitalize(words[0].slice(0, 2));
  if (words.length === 1) return first;
  return first + capitalize(words[words.length - 1].slice(0, 2));
};

const pad = (n: number): string => String(n).padStart(2, '0');

export const formatExportDate = (iso?: string | null): string => {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return 'sinfecha';
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
};

export const buildExportPrefix = (params: {
  clientName?: string | null;
  productCode: ExportProductCode;
  lastEditedAt?: string | null;
}): string =>
  [getClientInitials(params.clientName), params.productCode, formatExportDate(params.lastEditedAt)].join('_');

export type AlbumPdfPart = 'cover' | 'inner';

const ALBUM_PDF_PART_LABEL: Record<AlbumPdfPart, string> = {
  cover: 'carátula',
  inner: 'páginas internas',
};

/** Quita los caracteres que Windows/macOS no aceptan en un nombre de archivo y junta espacios. */
const cleanForFileName = (s: string): string =>
  s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();

/** Lugar del pedido dentro de una compra de varios productos (`index` empieza en 0). */
export type PurchasePosition = { index: number; count: number };

/** Sufijo de las compras múltiples: el pedido «Compra 1/4» termina en `_1-4` («/» no vale en un archivo). */
const purchaseSuffix = (purchase?: PurchasePosition | null): string =>
  purchase && purchase.count > 1 && Number.isInteger(purchase.index) ? `_${purchase.index + 1}-${purchase.count}` : '';

/**
 * Nombre de los PDF de impresión de un álbum:
 * `Esteban Carbonell - carátula - álbum 30x30.pdf`
 * `Esteban Carbonell - páginas internas - álbum 30x30.pdf`
 * En una compra de varios productos: `Esteban Carbonell - carátula - álbum 30x30_1-4.pdf`
 */
export const buildAlbumPdfFileName = (params: {
  clientName?: string | null;
  part: AlbumPdfPart;
  widthCm: number;
  heightCm: number;
  purchase?: PurchasePosition | null;
}): string => {
  const name = cleanForFileName(String(params.clientName || '')) || 'Sin nombre';
  return `${name} - ${ALBUM_PDF_PART_LABEL[params.part]} - álbum ${params.widthCm}x${params.heightCm}${purchaseSuffix(params.purchase)}.pdf`;
};

/** Medida en cm con "_" como separador decimal: 12.5 → "12_5". */
const formatCm = (n: number): string => String(n).replace('.', '_');

/**
 * Nombre del PDF de impresión de un calendario:
 * `Esteban Carbonell - calendario de escritorio 12_5x17_5.pdf`
 * `Esteban Carbonell - calendario de pared 30x22.pdf`
 * En una compra de varios productos: `Esteban Carbonell - calendario de pared 30x22_1-4.pdf`
 */
export const buildCalendarPdfFileName = (params: {
  clientName?: string | null;
  calendarType: 'desk' | 'wall';
  widthCm: number;
  heightCm: number;
  purchase?: PurchasePosition | null;
}): string => {
  const name = cleanForFileName(String(params.clientName || '')) || 'Sin nombre';
  const kind = params.calendarType === 'wall' ? 'pared' : 'escritorio';
  return `${name} - calendario de ${kind} ${formatCm(params.widthCm)}x${formatCm(params.heightCm)}${purchaseSuffix(params.purchase)}.pdf`;
};
