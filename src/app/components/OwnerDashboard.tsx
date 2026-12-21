import React, { useState, useEffect, useRef, useMemo } from 'react';
import { collection, getDocs, Timestamp, doc, deleteDoc, setDoc, query, orderBy, limit, addDoc } from 'firebase/firestore';
// Importamos la lógica de Autenticación de Firebase
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth';
import { useNavigate } from 'react-router';
import { db } from '../../lib/firebase';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Header } from './navigation/Header';
import { AlertCircle, Lock, LogOut, Download, Eye, Search, Loader2, Trash2, Settings as SettingsIcon, ShoppingBag, Tag, Save, Plus, Star, ChevronLeft, ChevronRight, Package, Zap, Users, FileText, Images, Sparkles, Ticket, Pencil, X, CalendarDays, HardDrive, Mail, Undo2, Bug } from 'lucide-react';
import ConnectionsSection from './ConnectionsSection';
import SystemImagesSection from './SystemImagesSection';
import SystemTextsSection from './SystemTextsSection';
import DiscountCodesSection from './DiscountCodesSection';
import UsersSection from './UsersSection';
import StorageManagementSection from './StorageManagementSection';
import DebugSection from './DebugSection';
import EmailCampaignsSection from './EmailCampaignsSection';
import OrderEmailAutomationsSection from './OrderEmailAutomationsSection';
import { notifyOrderStatusChange } from '../../services/massEmailApi';
import { updateOrderStatus, returnOrderToPaid, OrderNotInProductionError, ASSISTABLE_DRAFT_STATUSES, isLegacyOrder } from '../../services/orderService';
import OrderDetailsModal from './OrderDetailsModal';
import OrderPaidSummary from './OrderPaidSummary';
import OrderCopiesBadge from './OrderCopiesBadge';
import { describeOrderPayment, formatPaymentLine, orderCopies } from '../utils/orderPaymentSummary';
import { reverseNequiPayment } from '../../services/nequiApi';
import * as XLSX from 'xlsx';

// --- DEPENDENCIAS PARA GENERAR EL PDF DE ALTA RESOLUCIÓN ---
import jsPDF from 'jspdf';
import * as htmlToImage from 'html-to-image';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import CoverPreview from './CoverPreview'; 
import { CalendarTemplatePage, CALENDAR_SPECS, normalizeCalendarDesign, normalizeCalendarType, getCalendarPrintPages, getCalendarSlotPhoto, loadCalendarFonts, getCalendarFontEmbedCSS, getCalendarYears, type CalendarPageSpec } from './calendar/CalendarTemplate';
import { getHolidaysForCountry, type Holiday } from '../utils/holidays';
import {
  assessDevice, initialProfileFor, profileForAttempt, SAFE_PROFILE, IncompleteRenderError,
  preloadImagesStrict, waitForRenderReadyStrict, captureVerifiedJpeg, releaseCanvases,
  drawCroppedImage, canvasLooksAllocated, yieldToBrowser, sleep,
  type CaptureProfile, type DeviceAssessment,
} from '../utils/pdfCapture';
import { collectOrderPhotos, findBrokenPhotos, describePhotoLocations, isLocalPhotoUrl, getOrderPhotoKind } from '../utils/photoHealth';
import { getAlbumPageSlots, getPageImages } from '../utils/albumPageData';
import { getInnerPageSizeCm } from '../utils/pageLayouts';
import { getSpineWidthCm, SPINE_FONT_CM, SPINE_TEXT_TOP_CM, SPINE_FONT_FAMILY, SPINE_FONT_WEIGHT } from '../utils/albumSpine';
import { loadCoverFonts } from '../utils/coverFonts';
import { AlbumPageSlots } from './AlbumPageRender';
import justWhiteImg from '../../assets/justwhite.png';
// Logo incrustado (sin petición de red): ver utils/printLogo.ts
import { PRINT_LOGO_DATA_URL as jiffyLogo } from '../utils/printLogo';

// Logo de la contraportada como fracción del lado corto del panel. Medido sobre el
// álbum 20x20 impreso de referencia (panel 19×20 cm → lado corto 19 cm) y escalado
// igual en los demás tamaños.
const BACK_LOGO_WIDTH_RATIO  = 4.4  / 19; // ancho del logo JIFFY.
const BACK_HANDLE_FONT_RATIO = 0.38 / 19; // @jiffy.photos (~11pt en 20x20)
const BACK_LOGO_GAP_RATIO    = 0.25 / 19; // logo ↔ @jiffy.photos
const BACK_LOGO_BOTTOM_RATIO = 0.8  / 19; // borde inferior del panel → pie del @jiffy.photos

// --- CONTEXTO DE LA TIENDA ---
import { useStoreConfig, StoreConfig } from '../context/StoreConfigContext';
import { pickStoreConfig } from '../utils/storeConfigState';
import { buildAlbumPdfFileName, buildCalendarPdfFileName, buildExportPrefix } from '../utils/exportFileNames';
import { findPaidDuplicateDrafts } from '../utils/paidDuplicateDrafts';
import { isArchivedDelivery, deliveredAtMs, DELIVERED_VISIBLE_DAYS } from '../utils/deliveredArchive';

interface ConfigHistoryEntry {
  id: string;
  config: StoreConfig;
  savedAt: Timestamp;
  savedBy: string;
}

interface Order {
  id: string;
  createdAt: string;
  updatedAt?: string;
  status: string;
  total: number;
  shippingAddress?: { email?: string; name?: string; address?: string; city?: string; zipCode?: string; };
  billingAddress?: { email?: string; name?: string; address?: string; city?: string; zipCode?: string; };
  coverData?: {
    image?: string; title?: string; subtitle?: string; year?: string; layout?: number | string; spineText?: string;
    crop?: { x?: number; y?: number; zoom?: number; };
  };
  customization?: any;
  pages?: any[];
  [key: string]: any;
}

/** Título de la carátula (nombre del álbum). Los calendarios guardan el nombre del producto. */
const getAlbumTitle = (order: Order): string =>
  String(order.coverData?.title || order.customization?.coverContent?.coverTitle || '').trim();

/** Prefijo de los archivos exportados: iniciales del cliente, ALB/YC y fecha de la última edición. */
const getExportPrefix = (order: Order): string =>
  buildExportPrefix({
    clientName: order.shippingAddress?.name || order.customerName || order.billingAddress?.name,
    productCode: getDimensions(order).isCalendar ? 'YC' : 'ALB',
    lastEditedAt: order.updatedAt || order.createdAt,
  });

/** Nombre de los PDF de impresión del álbum: `Esteban Carbonell - carátula - álbum 30x30.pdf`. */
const getAlbumPdfName = (order: Order, part: 'cover' | 'inner'): string => {
  const { wCm, hCm } = getDimensions(order);
  return buildAlbumPdfFileName({
    clientName: order.shippingAddress?.name || order.customerName || order.billingAddress?.name,
    part,
    widthCm: wCm,
    heightCm: hCm,
    purchase: order.paymentSummary?.group,
  });
};

/** Nombre del PDF de impresión del calendario: `Esteban Carbonell - calendario de escritorio 12_5x17_5.pdf`. */
const getCalendarPdfName = (order: Order): string => {
  const { wCm, hCm } = getDimensions(order);
  return buildCalendarPdfFileName({
    clientName: order.shippingAddress?.name || order.customerName || order.billingAddress?.name,
    calendarType: normalizeCalendarType(order.customization?.type),
    widthCm: wCm,
    heightCm: hCm,
    purchase: order.paymentSummary?.group,
  });
};

const formatDateTime = (iso?: string): string =>
  iso ? format(new Date(iso), "d MMM yyyy, HH:mm", { locale: es }) : '—';

// ============================================================================
// FUNCIONES HELPERS DE DIMENSIONES Y LAYOUT
// ============================================================================
const getDimensions = (order: Order) => {
  const productString = String(order.product?.type || order.product?.id || order.product?.name || order.productType || '').toLowerCase();
  const isCalendar = productString.includes('calendar') || productString.includes('calendario') || order.customization?.year !== undefined;
  const isAlbum = productString.includes('album') || productString.includes('photobook');
  const sizeStr = order.customization?.size || '20x20';
  const orientation = order.customization?.orientation || 'vertical';
  
  const isVert = sizeStr.toLowerCase().includes('vertical') || (isCalendar && orientation === 'vertical');
  const isHoriz = sizeStr.toLowerCase().includes('horizontal') || (isCalendar && orientation === 'horizontal');
  
  let wCm = 20;
  let hCm = 20;
  let coverSizeProp = '20x20';

  if (isCalendar) {
    // Tamaño de las plantillas 2027: escritorio 12,5 x 17,5 cm, pared 30 x 22 cm.
    ({ wCm, hCm } = CALENDAR_SPECS[normalizeCalendarType(order.customization?.type)]);
    coverSizeProp = `${wCm}x${hCm}`;
  } else if (isVert) {
    wCm = 21; hCm = 28; coverSizeProp = '28x21'; 
  } else if (isHoriz) {
    wCm = 28; hCm = 21; coverSizeProp = '21x28'; 
  } else {
    const match = sizeStr.match(/(\d+)\s*x\s*(\d+)/i);
    if (match) {
      wCm = parseInt(match[1], 10);
      hCm = parseInt(match[2], 10);
      coverSizeProp = `${wCm}x${hCm}`;
    }
  }
  return { wCm, hCm, coverSizeProp, pxWidth: Math.round((wCm / 2.54) * 300), pxHeight: Math.round((hCm / 2.54) * 300), isCalendar, isAlbum };
}

// ============================================================================
// RENDERIZADOR CANVAS NATIVO
// ============================================================================
// `scale` es el sobremuestreo respecto a los 300 ppp finales: 2 en equipos con
// recursos y 1 (la resolución exacta de salida) en el modo cuidadoso.
const CanvasCropper: React.FC<{ src: string, crop: any, scale?: number }> = ({ src, crop, scale = 2 }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    canvas.removeAttribute('data-ready');

    const rect = canvas.getBoundingClientRect();
    const destWidth = Math.round(rect.width * scale);
    const destHeight = Math.round(rect.height * scale);
    if (destWidth === 0 || destHeight === 0) {
      canvas.setAttribute('data-ready', 'error');
      return;
    }
    canvas.width = destWidth;
    canvas.height = destHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      canvas.setAttribute('data-ready', 'error');
      return;
    }

    const drawOnCanvas = async (imgEl: HTMLImageElement) => {
      // Safari puede disparar `load` antes de tener la imagen decodificada y
      // dibujarla así deja el lienzo en blanco: se fuerza la decodificación.
      try { await imgEl.decode(); } catch { /* si falla, naturalWidth lo delata abajo */ }
      if (cancelled) return;
      if (imgEl.naturalWidth === 0 || imgEl.naturalHeight === 0) {
        canvas.setAttribute('data-ready', 'error');
        return;
      }
      try {
        drawCroppedImage(ctx, imgEl, destWidth, destHeight, crop);
      } catch {
        canvas.setAttribute('data-ready', 'error');
        return;
      }
      // Sin memoria, el navegador entrega un lienzo vacío sin avisar.
      canvas.setAttribute('data-ready', canvasLooksAllocated(canvas) ? 'true' : 'error');
    };

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => { void drawOnCanvas(img); };
    img.onerror = () => {
      if (cancelled) return;
      // No reintentar sin crossOrigin: eso "mancharía" (taint) el canvas y
      // rompería la captura de html-to-image de forma silenciosa más adelante.
      canvas.setAttribute('data-ready', 'error');
    };
    img.src = src;

    return () => {
      cancelled = true;
      img.onload = null;
      img.onerror = null;
    };
  }, [src, crop, scale]);

  return <canvas data-canvas-cropper ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />;
};

// ============================================================================
// COMPONENTES AUXILIARES PARA RENDERIZAR LAS PÁGINAS INTERNAS EN EL PDF
// ============================================================================
// La página impresa se arma con los mismos marcos y el mismo contenido que el
// editor y el visor del pedido (`AlbumPageSlots`); lo único propio de aquí es
// que la foto se dibuja con `CanvasCropper`, porque html-to-image no captura
// bien el `ImageCropper` de pantalla.
const AlbumPagePrintView: React.FC<{customization: any, pageIndex: number, order: any, preloadedMap?: Record<string, string>, cropperScale?: number}> = ({customization, pageIndex, order, preloadedMap, cropperScale}) => {
  const size = customization?.size || '';
  const slots = getAlbumPageSlots(order, pageIndex, size);

  return (
    <div className="w-full h-full bg-white">
      <AlbumPageSlots
        slots={slots}
        renderPhoto={(photo, crop) => (
          <div className="absolute inset-0 w-full h-full pointer-events-none">
            <CanvasCropper src={preloadedMap?.[photo] || photo} crop={crop} scale={cropperScale} />
          </div>
        )}
      />
    </div>
  );
};

// Página de calendario para el PDF: la plantilla compartida con las fotos
// dibujadas por `CanvasCropper` (la hoja de foto de pared va girada 180°).
const CalendarPrintPage: React.FC<{ order: any, page: CalendarPageSpec, holidays: Holiday[], preloadedMap?: Record<string, string>, cropperScale?: number }> = ({ order, page, holidays, preloadedMap, cropperScale }) => {
  const c = order.customization || {};
  const imagesPerMonth = c.imagesPerMonth === 4 ? 4 : 1;
  return (
    <CalendarTemplatePage
      type={normalizeCalendarType(c.type)}
      design={normalizeCalendarDesign(c.type, c.design)}
      page={page}
      year={c.year || new Date().getFullYear()}
      startMonth={c.startMonth || 1}
      imagesPerMonth={imagesPerMonth}
      logoSrc={jiffyLogo}
      holidays={holidays}
      rotateWallPhoto
      renderPhoto={(position, slot) => {
        const { src, crop } = getCalendarSlotPhoto(order, position, slot, imagesPerMonth);
        if (!src) return null;
        return (
          <div className="absolute inset-0 w-full h-full pointer-events-none">
            <CanvasCropper src={preloadedMap?.[src] || src} crop={crop} scale={cropperScale} />
          </div>
        );
      }}
    />
  );
};

/** URLs de las fotos que aparecen en una página de calendario (para pre-cargarlas). */
const getCalendarPageImages = (order: any, page: CalendarPageSpec): string[] => {
  if (page.kind !== 'month' && page.kind !== 'photo') return [];
  const imagesPerMonth = order.customization?.imagesPerMonth === 4 ? 4 : 1;
  return Array.from({ length: imagesPerMonth }, (_, slot) => getCalendarSlotPhoto(order, page.position, slot, imagesPerMonth).src).filter(Boolean);
};

// ============================================================================
// RENDER + CAPTURA VERIFICADA DE UNA PÁGINA, CON REINTENTOS
// ============================================================================
// Cada página se pinta en un contenedor nuevo, se espera a que TODAS sus fotos
// estén dibujadas y se comprueba en la captura que ninguna salió en blanco
// (ver utils/pdfCapture.ts). Si algo falla se libera la memoria y se reintenta
// con un perfil más lento y ligero; si tras MAX_PAGE_ATTEMPTS sigue fallando,
// se lanza un error y ese PDF no se entrega: nunca un PDF con huecos.
const MAX_PAGE_ATTEMPTS = 5;

/** Estado compartido por todos los PDF de una misma descarga. */
interface PdfJob {
  device: DeviceAssessment;
  /** Perfil vigente: pasa a "cuidadoso" en cuanto una página falla y ya no vuelve. */
  profile: CaptureProfile;
  onNote: (note: string | null) => void;
}

const careModeNote = (device: DeviceAssessment) =>
  `Modo cuidadoso${device.reasons.length ? ` (${device.reasons.join(', ')})` : ''}: tardará más, pero el PDF saldrá completo. Mantén esta pestaña abierta.`;

const createPdfJob = (onNote: (note: string | null) => void): PdfJob => {
  const device = assessDevice();
  const profile = initialProfileFor(device);
  onNote(profile.name === 'safe' ? careModeNote(device) : null);
  return { device, profile, onNote };
};

interface PageRenderSpec {
  /** Para mensajes: "la página 3 del interior". */
  label: string;
  widthPx: number;
  heightPx: number;
  imageUrls: string[];
  /** `dataUrl` cuando la foto la pinta un <img> que html-to-image debe incrustar. */
  preloadAs: 'objectUrl' | 'dataUrl';
  expectedPhotos?: number;
  fontEmbedCSS?: string;
  build: (preloadedMap: Record<string, string>, profile: CaptureProfile) => React.ReactNode;
}

async function renderVerifiedPage(job: PdfJob, spec: PageRenderSpec): Promise<Uint8Array> {
  let lastReason = '';
  for (let attempt = 0; attempt < MAX_PAGE_ATTEMPTS; attempt++) {
    const profile = profileForAttempt(job.profile, attempt, job.device);
    if (attempt > 0) {
      job.onNote(`Reintentando ${spec.label} en modo cuidadoso (intento ${attempt + 1} de ${MAX_PAGE_ATTEMPTS})…`);
      await sleep(profile.pauseBetweenPagesMs);
    }

    const preloaded = await preloadImagesStrict(spec.imageUrls, spec.preloadAs, profile.name === 'safe');
    const container = document.createElement('div');
    container.style.cssText = `position:fixed;top:0;left:-99999px;width:${spec.widthPx}px;height:${spec.heightPx}px;pointer-events:none;`;
    document.body.appendChild(container);
    const root: Root = createRoot(container);

    try {
      // flushSync: el DOM queda montado ya, así el recuento de fotos es fiable.
      flushSync(() => {
        root.render(
          <div style={{ width: spec.widthPx, height: spec.heightPx, position: 'relative', overflow: 'hidden', backgroundColor: '#FFFFFF' }}>
            {spec.build(preloaded.map, profile)}
          </div>
        );
      });
      await waitForRenderReadyStrict(container, profile, spec.expectedPhotos);
      const node = container.firstChild as HTMLElement;
      const { bytes } = await captureVerifiedJpeg(
        htmlToImage.toCanvas as any, node, spec.widthPx, spec.heightPx, profile,
        { quality: 0.95, fontEmbedCSS: spec.fontEmbedCSS },
      );
      if (attempt > 0) job.onNote(careModeNote(job.device));
      return bytes;
    } catch (err) {
      lastReason = err instanceof Error ? err.message : String(err);
      console.warn(`[PDF] ${spec.label}: intento ${attempt + 1} de ${MAX_PAGE_ATTEMPTS} fallido —`, lastReason);
      // A partir de aquí todo el trabajo sigue en modo cuidadoso.
      job.profile = { ...SAFE_PROFILE, warmupCapture: job.device.isSafari };
    } finally {
      releaseCanvases(container);
      root.unmount();
      container.remove();
      preloaded.release();
      // Respiro para que el navegador libere memoria y pinte el progreso.
      await yieldToBrowser(profile.pauseBetweenPagesMs);
    }
  }
  throw new IncompleteRenderError(`No se pudo generar ${spec.label} completa tras ${MAX_PAGE_ATTEMPTS} intentos (${lastReason}).`);
}

/** El pedido tiene fotos guardadas que no cargan: el PDF saldría con huecos. */
class MissingPhotosError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingPhotosError';
  }
}

/**
 * Antes de pintar una sola página, comprueba que todas las fotos de ese PDF
 * carguen (en modo CORS, como las carga el PDF). Si alguna no carga se cancela
 * de inmediato diciendo cuáles son, en vez de reintentar página a página para
 * acabar fallando igual.
 */
async function assertOrderPhotosLoad(order: Order, job: PdfJob, part: 'cover' | 'inner' | 'all'): Promise<void> {
  const kind = getOrderPhotoKind(order);
  const refs = collectOrderPhotos(order, kind)
    .filter(r => !isLocalPhotoUrl(r.url) && !r.url.includes('justwhite'))
    .filter(r => part === 'all' || (part === 'cover' ? r.pageIndex < 0 : r.pageIndex >= 0));
  if (refs.length === 0) return;
  const total = new Set(refs.map(r => r.url)).size;
  job.onNote(`Comprobando que las ${total} fotos carguen…`);
  const broken = await findBrokenPhotos(refs, {
    crossOrigin: true,
    // Un error pasajero de Storage no debe cancelar el PDF: antes bastaban dos
    // fallos en menos de un segundo para dar la foto por rota.
    attempts: 4,
    onProgress: (done, all) => job.onNote(`Comprobando que las fotos carguen… ${done}/${all}`),
  });
  job.onNote(job.profile.name === 'safe' ? careModeNote(job.device) : null);
  if (broken.length > 0) {
    throw new MissingPhotosError(
      `${broken.length} foto(s) no cargan (${describePhotoLocations(broken, kind)}). El PDF saldría con huecos, así que no se generó: reemplázalas (modo asistencia o pidiéndoselo al cliente) y vuelve a intentarlo.`
    );
  }
}

/** Motivo legible de un PDF que no se entregó. */
const pdfFailureReason = (err: unknown): string => {
  const msg = err instanceof Error ? err.message : String(err);
  return err instanceof IncompleteRenderError
    ? `${msg} Para no entregar un PDF con huecos se canceló. Cierra otras pestañas o programas y vuelve a intentarlo.`
    : msg;
};

/**
 * Fuentes incrustadas para html-to-image. Cada archivo ya se reintenta por su
 * cuenta (utils/fontEmbed.ts); aquí se dan además varias rondas con esperas
 * largas, porque un corte de red de unos segundos tumbaba el PDF de portada
 * (el primero en pedirlas) y al repetir la descarga poco después salía bien.
 */
async function getFontEmbedCSSWithRetry(job?: PdfJob): Promise<string | undefined> {
  const ROUNDS = 4;
  for (let i = 0; i < ROUNDS; i++) {
    if (i > 0) {
      job?.onNote(`Reintentando la descarga de las fuentes del diseño (intento ${i + 1} de ${ROUNDS})…`);
      await sleep(2000 * i);
    }
    const css = await getCalendarFontEmbedCSS();
    if (css) {
      if (i > 0) job?.onNote(job.profile.name === 'safe' ? careModeNote(job.device) : null);
      return css;
    }
  }
  throw new IncompleteRenderError('no se pudieron descargar las fuentes del diseño tras varios intentos (revisa la conexión)');
}


// ============================================================================
// MAIN COMPONENT: OWNER DASHBOARD
// ============================================================================
const OwnerDashboard: React.FC = () => {
  const navigate = useNavigate();

  // 1. Estados de Autenticación actualizados a Firebase Auth
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [activeTab, setActiveTab] = useState<'orders' | 'custom-albums' | 'settings' | 'discounts' | 'images' | 'texts' | 'users' | 'connections' | 'storage' | 'emails' | 'debug'>('orders');
  const [emailsView, setEmailsView] = useState<'campaigns' | 'automatic'>('campaigns');

  const [orders, setOrders] = useState<Order[]>([]);
  const [filteredOrders, setFilteredOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Filtros propios de la tabla "Pendientes de Pago / Borradores". Son
  // independientes del buscador general de la pestaña, que también afecta al Kanban.
  const [draftSearch, setDraftSearch] = useState('');
  const [draftClient, setDraftClient] = useState('all');
  const [draftDateField, setDraftDateField] = useState<'createdAt' | 'updatedAt'>('createdAt');
  const [draftDateFrom, setDraftDateFrom] = useState('');
  const [draftDateTo, setDraftDateTo] = useState('');
  const hasDraftFilters = !!(draftSearch || draftClient !== 'all' || draftDateFrom || draftDateTo);
  const clearDraftFilters = () => {
    setDraftSearch('');
    setDraftClient('all');
    setDraftDateFrom('');
    setDraftDateTo('');
  };

  // Entregados antiguos: fuera del Kanban, en la zona «Archivados» (plegada).
  const [showArchived, setShowArchived] = useState(false);

  // Borradores que el cliente ya pagó como otro pedido: se ocultan por defecto.
  const [showPaidDuplicates, setShowPaidDuplicates] = useState(false);
  const [isDeletingPaidDuplicates, setIsDeletingPaidDuplicates] = useState(false);
  const paidDuplicates = useMemo(() => findPaidDuplicateDrafts(orders), [orders]);

  /**
   * Borra SOLO los documentos de los borradores sobrantes. Sus fotos en Storage no
   * se tocan: el pedido pagado las está usando, y la gestión de almacenamiento ya
   * trata como viva una carpeta que otro pedido referencia.
   */
  const handleDeletePaidDuplicates = async () => {
    const ids = Array.from(paidDuplicates.keys());
    if (ids.length === 0) return;
    if (!window.confirm(
      `Se eliminarán ${ids.length} borrador(es) que el cliente ya pagó como otro pedido.\n\n` +
      'Los pedidos pagados y sus fotos no se tocan. ¿Continuar?'
    )) return;
    setIsDeletingPaidDuplicates(true);
    const deleted: string[] = [];
    try {
      for (const id of ids) {
        await deleteDoc(doc(db, 'orders', id));
        deleted.push(id);
      }
    } catch (error) {
      console.error('Error eliminando borradores ya pagados: ', error);
      alert(`Se eliminaron ${deleted.length} de ${ids.length}. Inténtalo de nuevo para el resto.`);
    } finally {
      setOrders(prev => prev.filter(o => !deleted.includes(o.id)));
      setIsDeletingPaidDuplicates(false);
    }
  };

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{ orderId: string | null; progress: number }>({ orderId: null, progress: 0 });
  const [downloadType, setDownloadType] = useState<'pdfs' | 'images' | null>(null);
  const [isTabHidden, setIsTabHidden] = useState(false);
  // Aviso bajo la barra de progreso (modo cuidadoso, reintentos).
  const [downloadNote, setDownloadNote] = useState<string | null>(null);

  // --- Detectar cambio de pestaña durante la descarga ---
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        setIsTabHidden(true);
      } else {
        setIsTabHidden(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // --- CONTEXTO GLOBAL DE LA TIENDA ---
  const storeConfig = useStoreConfig();
  const [localConfig, setLocalConfig] = useState<StoreConfig>(() => pickStoreConfig(storeConfig));
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null);
  const hasSeededConfig = useRef(false);
  const lastRemoteConfigRef = useRef<StoreConfig>(pickStoreConfig(storeConfig));
  const [remoteConfigChangedElsewhere, setRemoteConfigChangedElsewhere] = useState(false);

  const [historyEntries, setHistoryEntries] = useState<ConfigHistoryEntry[]>([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  // 2. Comprobar sesión activa automáticamente con Firebase
  useEffect(() => {
    const auth = getAuth();
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setIsAuthenticated(!!user);
      setIsAuthChecking(false);
      setCurrentUserEmail(user?.email ?? null);
    });
    return () => unsubscribe();
  }, []);

  // Sembramos localConfig UNA sola vez, en la transición de "no cargado" a "cargado".
  // Antes esto se ejecutaba en cada cambio de storeConfig, lo que podía pisar
  // silenciosamente ediciones sin guardar (o, peor, sembrar defaultConfig si el
  // guardado ocurría antes de que Firestore respondiera). Ver PR: fix reseteo de precios.
  useEffect(() => {
    if (!storeConfig.configLoaded) return;

    const remote = pickStoreConfig(storeConfig);

    if (!hasSeededConfig.current) {
      setLocalConfig(remote);
      hasSeededConfig.current = true;
      lastRemoteConfigRef.current = remote;
      return;
    }

    // Ya sembrado antes: si llega un cambio remoto (otra sesión guardó algo),
    // no pisamos silenciosamente las ediciones locales — solo avisamos. Se
    // comparan solo los datos: las banderas del contexto cambian solas y
    // dispararían el aviso sin que nadie haya tocado nada.
    if (JSON.stringify(remote) !== JSON.stringify(lastRemoteConfigRef.current)) {
      lastRemoteConfigRef.current = remote;
      setRemoteConfigChangedElsewhere(true);
    }
  }, [storeConfig]);

  const fetchConfigHistory = async () => {
    setIsHistoryLoading(true);
    try {
      const historyQuery = query(
        collection(db, 'settings', 'store_config', 'history'),
        orderBy('savedAt', 'desc'),
        limit(20)
      );
      const snapshot = await getDocs(historyQuery);
      setHistoryEntries(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as ConfigHistoryEntry)));
    } catch (error) {
      console.error('Error al cargar el historial de configuración:', error);
    } finally {
      setIsHistoryLoading(false);
    }
  };

  const toggleHistory = () => {
    const next = !showHistory;
    setShowHistory(next);
    if (next) fetchConfigHistory();
  };

  // Guarda la config actual (previa a un guardado/restauración) como respaldo,
  // y poda entradas viejas para no acumular historial indefinidamente.
  const backupCurrentConfig = async (configToBackup: StoreConfig) => {
    try {
      await addDoc(collection(db, 'settings', 'store_config', 'history'), {
        config: configToBackup,
        savedAt: Timestamp.now(),
        savedBy: currentUserEmail || 'desconocido',
      });

      const pruneQuery = query(
        collection(db, 'settings', 'store_config', 'history'),
        orderBy('savedAt', 'desc'),
        limit(25)
      );
      const snapshot = await getDocs(pruneQuery);
      const excess = snapshot.docs.slice(20);
      await Promise.all(excess.map(d => deleteDoc(d.ref)));
    } catch (error) {
      // El respaldo es "best effort": si falla, no debe bloquear el guardado principal.
      console.error('Error al respaldar la configuración anterior:', error);
    }
  };

  const handleSaveConfig = async () => {
    if (!storeConfig.configLoaded) {
      alert('La configuración aún se está cargando. Espera un momento e intenta de nuevo.');
      return;
    }
    setIsSavingConfig(true);
    try {
      await backupCurrentConfig(pickStoreConfig(storeConfig));
      // Sin merge: el documento ES el estado actual de la tienda. Con merge, una
      // promoción borrada o una clave retirada sobrevivía dentro del documento.
      await setDoc(doc(db, 'settings', 'store_config'), pickStoreConfig(localConfig));
      setRemoteConfigChangedElsewhere(false);
      if (showHistory) fetchConfigHistory();
      alert('¡Configuración guardada exitosamente! Los cambios ya están en vivo en toda la tienda.');
    } catch (error) {
      console.error("Error saving config:", error);
      alert('Error al guardar la configuración.');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleRestoreHistory = async (entry: ConfigHistoryEntry) => {
    if (!storeConfig.configLoaded) {
      alert('La configuración aún se está cargando. Espera un momento e intenta de nuevo.');
      return;
    }
    if (!window.confirm('¿Restaurar la configuración a esta versión anterior? Esto reemplazará los valores actuales de precios y promociones.')) return;
    setIsSavingConfig(true);
    try {
      await backupCurrentConfig(pickStoreConfig(storeConfig));
      const restored = pickStoreConfig(entry.config);
      await setDoc(doc(db, 'settings', 'store_config'), restored);
      setLocalConfig(restored);
      lastRemoteConfigRef.current = restored;
      setRemoteConfigChangedElsewhere(false);
      fetchConfigHistory();
      alert('Configuración restaurada exitosamente.');
    } catch (error) {
      console.error('Error al restaurar la configuración:', error);
      alert('No se pudo restaurar la configuración.');
    } finally {
      setIsSavingConfig(false);
    }
  };

  // 3. Nuevo manejo de Login con Firebase Auth
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    try {
      const auth = getAuth();
      await signInWithEmailAndPassword(auth, emailInput, passwordInput);
      setAuthError(null);
    } catch (error) {
      setAuthError('Correo o contraseña incorrectos, o no tienes permisos.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  // 4. Nuevo manejo de Logout
  const handleLogout = async () => {
    const auth = getAuth();
    await signOut(auth);
  };

  /**
   * Abre el borrador de un cliente en el editor (modo asistencia) para
   * destrabarlo o corregir un diseño que quedó mal por un error. El editor lee
   * `adminEditOrder` del state y guarda con el uid del cliente, no con el del admin.
   */
  const handleAssistDraft = (order: Order) => {
    navigate('/create', { state: { adminEditOrder: order.id } });
  };

  /**
   * Abre un pedido de la columna "Pagado" en el editor (mismo modo asistencia).
   * El editor bloquea el número de páginas —es lo que se cobró— y guarda sin
   * cambiar el estado del pedido.
   */
  const handleEditPaidOrder = (order: Order) => {
    navigate('/create', { state: { adminEditOrder: order.id } });
  };

  const handleDeleteOrder = async (orderId: string) => {
    if (!window.confirm('¿Estás seguro de que quieres eliminar este pedido? Esta acción no se puede deshacer.')) return;
    try {
      await deleteDoc(doc(db, 'orders', orderId));
      setOrders(prevOrders => prevOrders.filter(order => order.id !== orderId));
    } catch (error) {
      console.error("Error deleting order: ", error);
      alert('No se pudo eliminar el pedido. Por favor, inténtalo de nuevo.');
    }
  };

  const fetchOrders = async () => {
    try {
      setIsLoading(true);
      setFetchError(null);
      const ordersCollection = collection(db, 'orders');
      const orderSnapshot = await getDocs(ordersCollection);
      const ordersList = orderSnapshot.docs.map(doc => {
        const data = doc.data();
        const normalizeDate = (dateVal: any) => {
          if (dateVal instanceof Timestamp) return dateVal.toDate().toISOString();
          if (dateVal && typeof dateVal === 'object' && dateVal.seconds) return new Date(dateVal.seconds * 1000).toISOString();
          return dateVal;
        };
        return { id: doc.id, ...data, createdAt: normalizeDate(data.createdAt), updatedAt: normalizeDate(data.updatedAt) } as Order;
      });

      const sortedOrders = ordersList.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
      setOrders(sortedOrders);
      setFilteredOrders(sortedOrders);
    } catch (err: any) {
      console.error('Error fetching orders from Firestore:', err);
      const isPermission = err?.code === 'permission-denied' || err?.message?.includes('permission');
      setFetchError(
        isPermission
          ? 'Acceso denegado. Asegúrate de estar autenticado como administrador (jiffyus2@gmail.com).'
          : `No se pudieron cargar los pedidos desde Firestore. (${err?.code ?? err?.message ?? 'error desconocido'})`
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated) return;
    fetchOrders();
  }, [isAuthenticated]);

  useEffect(() => {
    let result = orders;
    if (searchTerm) {
      const lowSearch = searchTerm.toLowerCase();
      result = result.filter(order => order.id.toLowerCase().includes(lowSearch) || (order.shippingAddress?.email?.toLowerCase().includes(lowSearch)) || (order.shippingAddress?.name?.toLowerCase().includes(lowSearch)));
    }
    if (statusFilter !== 'all') result = result.filter(order => order.status === statusFilter);
    setFilteredOrders(result);
  }, [searchTerm, statusFilter, orders]);

  const handleViewDetails = (order: Order) => {
    setSelectedOrder(order);
    setIsModalOpen(true);
  };

  const handleUpdateOrderStatus = async (orderId: string, newStatus: string) => {
    try {
      await updateOrderStatus(orderId, newStatus, orders.find(o => o.id === orderId)?.status);
      // Correo automático del nuevo estado (si está activado). No bloquea ni falla el cambio.
      void notifyOrderStatusChange(orderId);
      const now = new Date().toISOString();
      setOrders(prev => prev.map(o => o.id === orderId
        ? { ...o, status: newStatus, updatedAt: now, ...(newStatus === 'entregado' ? { deliveredAt: now } : {}) }
        : o));
    } catch (error) {
      console.error('Error updating order status:', error);
      alert('No se pudo actualizar el estado del pedido.');
    }
  };

  // Devolver de «En Producción» a «Pagado» (p. ej. para corregir el álbum). No avisa
  // al cliente: el correo de «Pagado» confirma un cobro y aquí no hay ninguno nuevo.
  const [returningOrderId, setReturningOrderId] = useState<string | null>(null);
  const handleReturnToPaid = async (order: Order) => {
    const ok = window.confirm(
      `¿Devolver el pedido #${order.id.slice(0, 8)} de ${order.shippingAddress?.name || order.customerName || 'este cliente'} a "Pagado"?\n\n` +
      'El álbum se podrá volver a editar. Si ya descargaste los PDF, descárgalos de nuevo antes de imprimir. ' +
      'Al cliente no se le envía ningún correo.'
    );
    if (!ok) return;
    setReturningOrderId(order.id);
    try {
      const status = await returnOrderToPaid(order.id);
      const now = new Date().toISOString();
      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status, updatedAt: now } : o));
    } catch (error) {
      console.error('Error devolviendo el pedido a Pagado:', error);
      if (error instanceof OrderNotInProductionError) {
        alert('Este pedido ya no está en producción. Se actualizará la lista.');
        void fetchOrders();
      } else {
        alert('No se pudo devolver el pedido a "Pagado".');
      }
    } finally {
      setReturningOrderId(null);
    }
  };

  // Reversión de pagos Nequi: devuelve la plata al cliente. Solo pedidos en "Pagado".
  const [reversingOrderId, setReversingOrderId] = useState<string | null>(null);
  const handleReverseNequi = async (order: Order) => {
    // Compra de varios productos: un solo cobro Nequi, así que se devuelve entero.
    const group = (order as any).checkoutGroup;
    const groupIds: string[] = Array.isArray(group?.orderIds) && group.orderIds.length > 1 ? group.orderIds : [order.id];
    const isGroup = groupIds.length > 1;
    const amount = isGroup ? Number(group.total || 0) : Number(order.total || 0);
    const ok = window.confirm(
      `¿Devolver el pago Nequi de $${amount.toLocaleString('es-CO')} COP a ${order.shippingAddress?.name || 'este cliente'}?\n\n` +
      (isGroup
        ? `Este pedido se pagó junto con otros ${groupIds.length - 1} en una sola compra: se devuelve la compra entera y los ${groupIds.length} pedidos vuelven a "Pendiente de pago". `
        : 'Nequi le devuelve la plata al cliente y el pedido vuelve a "Pendiente de pago". ') +
      'Esta acción no se puede deshacer.'
    );
    if (!ok) return;
    setReversingOrderId(order.id);
    try {
      await reverseNequiPayment(order.id);
      const now = new Date().toISOString();
      setOrders(prev => prev.map(o => groupIds.includes(o.id)
        ? { ...o, status: 'pending_payment', nequiState: 'reversed', updatedAt: now }
        : o));
      alert('Pago Nequi reversado: el dinero vuelve al cliente.');
    } catch (error: any) {
      console.error('Error reversando pago Nequi:', error);
      alert(error?.message || 'No se pudo reversar el pago de Nequi.');
    } finally {
      setReversingOrderId(null);
    }
  };

  // ==========================================================================
  // GENERADORES DE PDF SEPARADOS (PORTADA A DOBLE PÁGINA E INTERIORES)
  // ==========================================================================

  const generateCoverPDF = async (order: Order, onProgress: (p: number) => void, job: PdfJob): Promise<Blob> => {
    return new Promise(async (resolve, reject) => {
      try {
        await assertOrderPhotosLoad(order, job, 'cover');
        const { wCm, hCm, coverSizeProp, pxWidth, pxHeight } = getDimensions(order);

        // VALIDACIÓN DE TELA: Si es Tela, el PDF no debe tener lomo ni contraportada
        const isTela = order.customization?.coverType === 'Tela' || order.customization?.material === 'Tela';

        // ── Dimensiones del lienzo (canvas) ──────────────────────────────────
        // Papel: lienzos fijos por tamaño con márgenes centrados
        // Tela:  sólo la portada, sin cambios
        // 20x20 (guías del taller): portada y contraportada de 19×20, callejón 1 cm
        // Lomo: grosor según el número de páginas (albumSpine.ts; Tela no lleva lomo)
        const is20x20  = !isTela && coverSizeProp === '20x20';
        const cmToPx   = (cm: number) => Math.round((cm / 2.54) * 300);
        const panelWCm = is20x20 ? 19 : wCm;          // ancho real de portada/contraportada
        const spineCm  = isTela ? 0 : getSpineWidthCm(order.pages?.length);
        const gapCm    = isTela ? 0 : 1; // 1 cm entre caratula↔lomo y lomo↔contraportada
        const panelPxW = cmToPx(panelWCm);
        const backSideCm = Math.min(panelWCm, hCm); // lado corto de la contraportada

        let canvasWCm: number;
        let canvasHCm: number;
        if (isTela) {
          canvasWCm = wCm;
          canvasHCm = hCm;
        } else if (coverSizeProp === '20x20') {
          canvasWCm = 50; canvasHCm = 25;
        } else {
          // 30x30 | 21x28 (Horizontal) | 28x21 (Vertical)
          canvasWCm = 70; canvasHCm = 33;
        }

        const totalWCm     = canvasWCm;
        const totalHCm     = canvasHCm;
        const totalPxWidth  = Math.round((totalWCm  / 2.54) * 300);
        const totalPxHeight = Math.round((totalHCm  / 2.54) * 300);
        const spinePxWidth  = isTela ? 0 : cmToPx(spineCm);
        const pxGap         = isTela ? 0 : cmToPx(gapCm);
        // Texto del lomo: 11pt en todos los grosores, arrancando a 1,5 cm del tope
        const spineFontPx   = cmToPx(SPINE_FONT_CM);
        const spineTopPx    = cmToPx(SPINE_TEXT_TOP_CM);

        // Contenido total (horizontal): contraportada + gap + lomo + gap + portada
        const contentPxW = isTela ? pxWidth : (panelPxW * 2) + spinePxWidth + (pxGap * 2);
        const marginXPx  = isTela ? 0 : Math.round((totalPxWidth  - contentPxW) / 2);
        const marginYPx  = isTela ? 0 : Math.round((totalPxHeight - pxHeight)   / 2);

        const pdf = new jsPDF({
          orientation: isTela && wCm <= hCm ? 'portrait' : 'landscape',
          unit: 'cm',
          format: [totalWCm, totalHCm],
        });

        // Open Sans (lomo) y Nunito Sans (portada) son fuentes web: cargarlas y
        // pasarlas incrustadas a html-to-image
        await loadCoverFonts();
        const fontEmbedCSS = await getFontEmbedCSSWithRetry(job);

        let coverImageForPdf = order.coverData?.image || '';
        if (typeof coverImageForPdf === 'string' && coverImageForPdf.includes('justwhite')) {
          coverImageForPdf = justWhiteImg;
        }

        const textColor = order.customization?.coverContent?.typographyColor || order.customization?.typographyColor || '#000000';
        const spineText = order.coverData?.spineText || order.customization?.coverContent?.spineText || order.coverData?.title || '';

        const coverUrls = coverImageForPdf && !coverImageForPdf.startsWith('data:') ? [coverImageForPdf] : [];
        const coverBytes = await renderVerifiedPage(job, {
          label: 'la portada',
          widthPx: totalPxWidth,
          heightPx: totalPxHeight,
          imageUrls: coverUrls,
          // La portada pinta la foto con un <img> (ImageCropper): html-to-image
          // necesita poder incrustarla, por eso va como Data URL.
          preloadAs: 'dataUrl',
          fontEmbedCSS,
          build: (preloadedMap) => {
            const resolvedCoverImage = preloadedMap[coverImageForPdf] || coverImageForPdf;
            return (
              <div style={{ width: totalPxWidth, height: totalPxHeight, backgroundColor: '#FFFFFF', position: 'relative' }}>
                {/* Contenido centrado en el lienzo */}
                <div style={{
                  position: 'absolute',
                  left: marginXPx,
                  top:  marginYPx,
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                }}>
                  {!isTela && (
                    <>
                      {/* Contraportada */}
                      <div style={{ width: panelPxW, height: pxHeight, position: 'relative', backgroundColor: '#FFFFFF' }}>
                        <div style={{ position: 'absolute', bottom: cmToPx(backSideCm * BACK_LOGO_BOTTOM_RATIO), left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: cmToPx(backSideCm * BACK_LOGO_GAP_RATIO) }}>
                          <img src={jiffyLogo} alt="logo de la contraportada" style={{ width: cmToPx(backSideCm * BACK_LOGO_WIDTH_RATIO), height: 'auto', filter: textColor === '#000000' ? 'none' : 'brightness(0) invert(1)' }} />
                          <span style={{ fontSize: cmToPx(backSideCm * BACK_HANDLE_FONT_RATIO), lineHeight: 1, fontWeight: 'normal', color: textColor, fontFamily: 'sans-serif' }}>@jiffy.photos</span>
                        </div>
                      </div>

                      {/* Gap 1 cm: contraportada → lomo */}
                      <div style={{ width: pxGap, height: pxHeight, backgroundColor: '#FFFFFF' }} />

                      {/* Lomo: texto centrado en su ancho (left 50% + translateY(-50%) antes de rotar) */}
                      <div style={{ width: spinePxWidth, height: pxHeight, position: 'relative', backgroundColor: '#FFFFFF' }}>
                        <div style={{ position: 'absolute', top: spineTopPx, left: '50%' }}>
                          <span style={{
                            display: 'block',
                            transform: 'rotate(90deg) translateY(-50%)',
                            transformOrigin: 'top left',
                            whiteSpace: 'nowrap',
                            fontSize: `${spineFontPx}px`,
                            lineHeight: 1,
                            fontFamily: SPINE_FONT_FAMILY,
                            fontWeight: SPINE_FONT_WEIGHT,
                            letterSpacing: 0,
                            color: textColor,
                          }}>
                            {spineText}
                          </span>
                        </div>
                      </div>

                      {/* Gap 1 cm: lomo → portada */}
                      <div style={{ width: pxGap, height: pxHeight, backgroundColor: '#FFFFFF' }} />
                    </>
                  )}

                  {/* Portada */}
                  <div style={{ width: panelPxW, height: pxHeight, position: 'relative' }}>
                    <CoverPreview
                      coverSize={coverSizeProp as any}
                      coverType={isTela ? 'Tela' : 'Papel'}
                      coverImage={resolvedCoverImage}
                      coverTitle={order.coverData?.title || ''}
                      coverSubtitle={order.coverData?.subtitle || ''}
                      coverYear={order.coverData?.year || ''}
                      selectedLayout={Number(order.coverData?.layout) || 1}
                      coverCrop={{ x: order.coverData?.crop?.x ?? 50, y: order.coverData?.crop?.y ?? 50, zoom: order.coverData?.crop?.zoom ?? 1 }}
                      typographyColor={textColor}
                      hideSpine={true}
                      forPdf={true}
                      printAspectRatio={is20x20 ? `${panelWCm} / ${hCm}` : undefined}
                    />
                  </div>
                </div>
              </div>
            );
          },
        });

        pdf.addImage(coverBytes, 'JPEG', 0, 0, totalWCm, totalHCm);

        // ── Cm-space layout for cut lines ─────────────────────────────────────
        const contentWCm = isTela ? wCm : (panelWCm * 2) + spineCm + (gapCm * 2);
        const marginXCm  = isTela ? 0 : (totalWCm - contentWCm) / 2;
        const marginYCm  = isTela ? 0 : (totalHCm - hCm) / 2;

        // ── Segunda página: líneas de corte (vectores, sin JPEG) ──────────────
        pdf.addPage();
        pdf.setDrawColor(220, 30, 30);
        pdf.setLineWidth(0.02);

        if (isTela) {
          pdf.rect(0, 0, wCm, hCm, 'S');
        } else {
          const w = panelWCm;
          pdf.rect(marginXCm,                               marginYCm, w,       hCm, 'S'); // contraportada
          pdf.rect(marginXCm + w,                           marginYCm, gapCm,   hCm, 'S'); // callejón 1
          pdf.rect(marginXCm + w + gapCm,                   marginYCm, spineCm, hCm, 'S'); // lomo
          pdf.rect(marginXCm + w + gapCm + spineCm,         marginYCm, gapCm,   hCm, 'S'); // callejón 2
          pdf.rect(marginXCm + w + gapCm + spineCm + gapCm, marginYCm, w,       hCm, 'S'); // portada
        }

        onProgress(100);
        resolve(pdf.output('blob'));
      } catch (err) {
        reject(err);
      }
    });
  };

  const generateInnerPagesPDF = async (order: Order, onProgress: (p: number) => void, job: PdfJob): Promise<Blob> => {
    await assertOrderPhotosLoad(order, job, 'inner');
    const pages = order.pages || [];
    const size = order.customization?.size || '';
    // El interior va 1 cm más pequeño que el álbum en cada lado (19x19, 29x29,
    // 20x27, 27x20): no se usa getDimensions, que es la medida de la carátula.
    const { wCm, hCm } = getInnerPageSizeCm(size);
    const pxWidth = Math.round((wCm / 2.54) * 300);
    const pxHeight = Math.round((hCm / 2.54) * 300);

    const pdf = new jsPDF({ orientation: wCm > hCm ? 'landscape' : 'portrait', unit: 'cm', format: [wCm, hCm] });

    for (let i = 0; i < pages.length; i++) {
      const pageBytes = await renderVerifiedPage(job, {
        label: `la página ${i + 1} del interior`,
        widthPx: pxWidth,
        heightPx: pxHeight,
        imageUrls: getPageImages(pages[i]).filter(Boolean) as string[],
        preloadAs: 'objectUrl',
        expectedPhotos: getAlbumPageSlots(order, i, size).filter(slot => slot.photo).length,
        build: (preloadedMap, profile) => (
          <AlbumPagePrintView key={i} customization={order.customization} pageIndex={i} order={order} preloadedMap={preloadedMap} cropperScale={profile.cropperScale} />
        ),
      });
      if (i > 0) pdf.addPage();
      pdf.addImage(pageBytes, 'JPEG', 0, 0, wCm, hCm);
      onProgress(Math.round(((i + 1) / pages.length) * 100));
    }

    onProgress(100);
    return pdf.output('blob');
  };

  const generateCalendarPDF = async (order: Order, onProgress: (p: number) => void, job: PdfJob): Promise<Blob> => {
    await assertOrderPhotosLoad(order, job, 'all');
    const { wCm, hCm, pxWidth, pxHeight } = getDimensions(order);
    const pages = getCalendarPrintPages(
      normalizeCalendarType(order.customization?.type),
      normalizeCalendarDesign(order.customization?.type, order.customization?.design),
    );

    const pdf = new jsPDF({ orientation: wCm > hCm ? 'landscape' : 'portrait', unit: 'cm', format: [wCm, hCm] });
    // Las plantillas usan fuentes web: se cargan y se incrustan una sola vez para todas las páginas.
    await loadCalendarFonts();
    const fontEmbedCSS = await getFontEmbedCSSWithRetry(job);
    // Festivos del país que eligió el cliente (Colombia en pedidos anteriores a la opción).
    const c = order.customization || {};
    const holidays = await getHolidaysForCountry(
      c.holidayCountry,
      getCalendarYears(c.year || new Date().getFullYear(), c.startMonth || 1),
    );

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const pageBytes = await renderVerifiedPage(job, {
        label: `la hoja ${i + 1} del calendario`,
        widthPx: pxWidth,
        heightPx: pxHeight,
        imageUrls: getCalendarPageImages(order, page),
        preloadAs: 'objectUrl',
        fontEmbedCSS,
        build: (preloadedMap, profile) => (
          <CalendarPrintPage key={i} order={order} page={page} holidays={holidays} preloadedMap={preloadedMap} cropperScale={profile.cropperScale} />
        ),
      });
      if (i > 0) pdf.addPage();
      pdf.addImage(pageBytes, 'JPEG', 0, 0, wCm, hCm);
      onProgress(Math.round(((i + 1) / pages.length) * 100));
    }

    onProgress(100);
    return pdf.output('blob');
  };

  // ==========================================================================

  const handleDownloadZIP = async (order: Order) => {
    if (downloadProgress.orderId) return;
    setDownloadProgress({ orderId: order.id, progress: 0 });
    try {
      const zip = new JSZip();
      const folder = zip.folder(`pedido_${order.id}`);
      if (!folder) throw new Error("No se pudo crear la carpeta en el ZIP.");

      const { isCalendar, isAlbum } = getDimensions(order);
      const isTela = order.customization?.coverType === 'Tela' || order.customization?.material === 'Tela';

      folder.file('datos_pedido.json', JSON.stringify(order, null, 2));

      const wb = XLSX.utils.book_new();
      
      const resumenData = [{
        'ID del Pedido': order.id, 'Fecha': new Date(order.createdAt).toLocaleString('es-ES'),
        'Estado': order.status === 'paid' || order.status === 'mock_paid' ? 'Pagado' : order.status,
        'Total Pagado ($)': order.total?.toFixed(2), 'Lo pagado': describeOrderPayment(order).lines.map(formatPaymentLine).join(' | '), 'Nombre del Cliente': order.shippingAddress?.name || 'N/A',
        'Email': order.shippingAddress?.email || 'N/A', 'Dirección de Envío': order.shippingAddress?.address || 'N/A',
        'Ciudad': order.shippingAddress?.city || 'N/A', 'Código Postal': order.shippingAddress?.zipCode || 'N/A'
      }];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumenData), "Resumen General");

      const configData = [{
        'Tipo de Producto': order.product?.name || order.product?.type || 'N/A',
        'Copias': orderCopies(order),
        'Formato/Tamaño': order.customization?.size || order.customization?.orientation || 'N/A',
        'Tipo de Portada': isAlbum ? (isTela ? 'Tela' : 'Papel') : 'N/A',
        'Papel/Material': order.customization?.paper || order.customization?.material || 'N/A',
        'Título de Portada': order.coverData?.title || 'N/A', 'Subtítulo': order.coverData?.subtitle || 'N/A',
        'Año': order.coverData?.year || 'N/A', 'Layout Portada': order.coverData?.layout || 'N/A',
        'Texto Lomo': !isTela ? (order.coverData?.spineText || order.customization?.coverContent?.spineText || order.coverData?.title || 'N/A') : 'N/A (Tela)'
      }];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(configData), "Configuración");

      let detallesData: any[] = [];
      if (order.pages && Array.isArray(order.pages)) {
        detallesData = order.pages.map((page, i) => ({
          'Página Número': (page.pageIndex !== undefined ? page.pageIndex : i) + 1,
          'Layout (Filas/Cols)': page.layout || 'N/A', 'Cantidad de Fotos': Array.isArray(page.images) ? page.images.length : 0,
          'Textos Incluidos': page.texts && Object.keys(page.texts).length > 0 ? Object.values(page.texts).map((t: any) => `"${t.text}" (${t.fontFamily} ${t.fontSize}px)`).join(' | ') : 'Sin textos'
        }));
      }
      if (detallesData.length > 0) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detallesData), "Detalles del Diseño");

      const imagenesData: any[] = [];
      if (!isCalendar && order.coverData?.image) {
        imagenesData.push({
          'Ubicación': 'Portada', 'Nombre de Archivo en ZIP': 'portada.jpg',
          'Zoom (Escala)': order.coverData.crop?.zoom?.toFixed(2) || '1.00', 'Posición X (%)': order.coverData.crop?.x?.toFixed(2) || '50.00',
          'Posición Y (%)': order.coverData.crop?.y?.toFixed(2) || '50.00', 'URL Original': typeof order.coverData.image === 'string' && order.coverData.image.includes('justwhite') ? 'Imagen Blanca (Color Sólido)' : order.coverData.image
        });
      }
      if (order.pages && Array.isArray(order.pages)) {
        order.pages.forEach((page, pageIndex) => {
          if (page.images && Array.isArray(page.images)) {
            page.images.forEach((imgUrl: any, imgIndex: number) => {
              const crop = page.crops?.[imgIndex] || order.photoCrops?.[`${pageIndex}-${imgIndex}`] || { x: 50, y: 50, zoom: 1 };
              imagenesData.push({
                'Ubicación': `Página ${pageIndex + 1}`, 'Nombre de Archivo en ZIP': `pagina_${String(pageIndex + 1).padStart(2, '0')}_foto_${imgIndex + 1}.jpg`,
                'Zoom (Escala)': crop.zoom?.toFixed(2) || '1.00', 'Posición X (%)': crop.x?.toFixed(2) || '50.00', 'Posición Y (%)': crop.y?.toFixed(2) || '50.00', 'URL Original': typeof imgUrl === 'string' ? imgUrl : 'N/A'
              });
            });
          }
        });
      }
      if (imagenesData.length > 0) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(imagenesData), "Reporte de Imágenes");
      
      const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      folder.file(`${getExportPrefix(order)}_resumen_pedido_${order.id}.xlsx`, excelBuffer);

      const imgFolder = folder.folder('imagenes');
      if (!imgFolder) throw new Error("No se pudo crear la subcarpeta de imágenes.");

      const fetchImageAsBlob = async (url: string) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Error al descargar la imagen: ${url}`);
        return res.blob();
      };

      const imagePromises: Promise<void>[] = [];
      if (!isCalendar && order.coverData?.image) {
        let coverUrl = order.coverData.image;
        if (typeof coverUrl === 'string' && coverUrl.includes('justwhite')) coverUrl = justWhiteImg;
        imagePromises.push(fetchImageAsBlob(coverUrl).then(blob => { imgFolder.file('portada.jpg', blob); }).catch(e => console.error(`Error descargando portada:`, e)));
      }
      if (order.pages && Array.isArray(order.pages)) {
        order.pages.forEach((page, pageIndex) => {
          if (page.images && Array.isArray(page.images) && page.images.length > 0) {
            page.images.forEach((imgUrl: any, imgIndex: number) => {
              if (typeof imgUrl === 'string' && imgUrl.startsWith('http')) {
                imagePromises.push(fetchImageAsBlob(imgUrl).then(blob => { imgFolder.file(`pagina_${String(pageIndex + 1).padStart(2, '0')}_foto_${imgIndex + 1}.jpg`, blob); }).catch(e => console.error(`Error descargando pág ${pageIndex + 1}, foto ${imgIndex + 1}:`, e)));
              }
            });
          }
        });
      }
      await Promise.all(imagePromises);

      const job = createPdfJob(setDownloadNote);
      if (isCalendar) {
        try {
          const pdfBlob = await generateCalendarPDF(order, (progress) => { setDownloadProgress({ orderId: order.id, progress }); }, job);
          folder.file(getCalendarPdfName(order), pdfBlob);
        } catch (pdfError) {
          console.error("Error al generar PDF de calendario:", pdfError);
          alert(`Advertencia: el PDF del calendario NO se incluyó porque no se pudo generar completo.\n\n${pdfFailureReason(pdfError)}\n\nEl resto del ZIP se descargará normalmente.`);
        }
      } else if (isAlbum) {
        const pdfErrors: string[] = [];

        // PDF 1: Portada — independiente del interior
        try {
          const coverBlob = await generateCoverPDF(order, (progress) => { setDownloadProgress({ orderId: order.id, progress: Math.round(progress * 0.3) }); }, job);
          folder.file(getAlbumPdfName(order, 'cover'), coverBlob);
        } catch (coverError) {
          console.error("Error al generar PDF de portada:", coverError);
          pdfErrors.push(`portada — ${pdfFailureReason(coverError)}`);
        }

        // PDF 2: Interior — se intenta siempre, independientemente del resultado de la portada
        try {
          const innerBlob = await generateInnerPagesPDF(order, (progress) => { setDownloadProgress({ orderId: order.id, progress: 30 + Math.round(progress * 0.7) }); }, job);
          folder.file(getAlbumPdfName(order, 'inner'), innerBlob);
        } catch (innerError) {
          console.error("Error al generar PDF de páginas interiores:", innerError);
          pdfErrors.push(`páginas interiores — ${pdfFailureReason(innerError)}`);
        }

        if (pdfErrors.length > 0) {
          alert(`Advertencia: estos PDF NO se incluyeron porque no se pudieron generar completos:\n\n• ${pdfErrors.join('\n• ')}\n\nLos demás archivos se incluirán en el ZIP normalmente.`);
        }
      }
      
      const content = await zip.generateAsync({ type: 'blob' });
      saveAs(content, `${getExportPrefix(order)}_pedido_${order.id}.zip`);
      setDownloadNote(null);
      setTimeout(() => { setDownloadProgress({ orderId: null, progress: 0 }); }, 2000);
    } catch (error: any) {
      console.error("Error al descargar el ZIP:", error);
      alert("Hubo un problema al empaquetar el pedido: " + (error.message || 'Error desconocido'));
      setDownloadNote(null);
      setDownloadProgress({ orderId: null, progress: 0 });
    }
  };

  const handleDownloadPDFs = async (order: Order) => {
    if (downloadProgress.orderId) return;
    setDownloadProgress({ orderId: order.id, progress: 0 });
    setDownloadType('pdfs');
    try {
      const zip = new JSZip();
      const folder = zip.folder(`pdfs_${order.id}`);
      if (!folder) throw new Error("No se pudo crear la carpeta en el ZIP.");

      const { isCalendar, isAlbum } = getDimensions(order);

      const job = createPdfJob(setDownloadNote);
      let pdfCount = 0;
      if (isCalendar) {
        try {
          const pdfBlob = await generateCalendarPDF(order, (progress) => { setDownloadProgress({ orderId: order.id, progress }); }, job);
          folder.file(getCalendarPdfName(order), pdfBlob);
          pdfCount++;
        } catch (pdfError) {
          console.error("Error al generar PDF de calendario:", pdfError);
          alert(`No se pudo generar el PDF del calendario completo, así que no se descargó.\n\n${pdfFailureReason(pdfError)}`);
          setDownloadNote(null);
          setDownloadProgress({ orderId: null, progress: 0 });
          setDownloadType(null);
          return;
        }
      } else if (isAlbum) {
        const pdfErrors: string[] = [];
        try {
          const coverBlob = await generateCoverPDF(order, (progress) => { setDownloadProgress({ orderId: order.id, progress: Math.round(progress * 0.3) }); }, job);
          folder.file(getAlbumPdfName(order, 'cover'), coverBlob);
          pdfCount++;
        } catch (coverError) {
          console.error("Error al generar PDF de portada:", coverError);
          pdfErrors.push(`portada — ${pdfFailureReason(coverError)}`);
        }
        try {
          const innerBlob = await generateInnerPagesPDF(order, (progress) => { setDownloadProgress({ orderId: order.id, progress: 30 + Math.round(progress * 0.7) }); }, job);
          folder.file(getAlbumPdfName(order, 'inner'), innerBlob);
          pdfCount++;
        } catch (innerError) {
          console.error("Error al generar PDF de páginas interiores:", innerError);
          pdfErrors.push(`páginas interiores — ${pdfFailureReason(innerError)}`);
        }
        if (pdfErrors.length > 0) {
          alert(`Advertencia: estos PDF NO se incluyeron porque no se pudieron generar completos:\n\n• ${pdfErrors.join('\n• ')}`);
        }
      }

      // Ningún PDF salió completo: no descargar un ZIP vacío.
      if (pdfCount === 0) {
        setDownloadNote(null);
        setDownloadProgress({ orderId: null, progress: 0 });
        setDownloadType(null);
        return;
      }

      const content = await zip.generateAsync({ type: 'blob' });
      saveAs(content, `${getExportPrefix(order)}_pdfs_pedido_${order.id}.zip`);
      setDownloadNote(null);
      setTimeout(() => { setDownloadProgress({ orderId: null, progress: 0 }); setDownloadType(null); }, 2000);
    } catch (error: any) {
      console.error("Error al descargar PDFs:", error);
      alert("Hubo un problema al generar los PDFs: " + (error.message || 'Error desconocido'));
      setDownloadNote(null);
      setDownloadProgress({ orderId: null, progress: 0 });
      setDownloadType(null);
    }
  };

  const handleDownloadImagesExcel = async (order: Order) => {
    if (downloadProgress.orderId) return;
    setDownloadProgress({ orderId: order.id, progress: 0 });
    setDownloadType('images');
    try {
      const zip = new JSZip();
      const folder = zip.folder(`imagenes_${order.id}`);
      if (!folder) throw new Error("No se pudo crear la carpeta en el ZIP.");

      const { isCalendar, isAlbum } = getDimensions(order);
      const isTela = order.customization?.coverType === 'Tela' || order.customization?.material === 'Tela';

      // Excel
      const wb = XLSX.utils.book_new();
      const resumenData = [{
        'ID del Pedido': order.id, 'Fecha': new Date(order.createdAt).toLocaleString('es-ES'),
        'Estado': order.status === 'paid' || order.status === 'mock_paid' ? 'Pagado' : order.status,
        'Total Pagado ($)': order.total?.toFixed(2), 'Lo pagado': describeOrderPayment(order).lines.map(formatPaymentLine).join(' | '), 'Nombre del Cliente': order.shippingAddress?.name || 'N/A',
        'Email': order.shippingAddress?.email || 'N/A', 'Dirección de Envío': order.shippingAddress?.address || 'N/A',
        'Ciudad': order.shippingAddress?.city || 'N/A', 'Código Postal': order.shippingAddress?.zipCode || 'N/A'
      }];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumenData), "Resumen General");
      const configData = [{
        'Tipo de Producto': order.product?.name || order.product?.type || 'N/A',
        'Copias': orderCopies(order),
        'Formato/Tamaño': order.customization?.size || order.customization?.orientation || 'N/A',
        'Tipo de Portada': isAlbum ? (isTela ? 'Tela' : 'Papel') : 'N/A',
        'Papel/Material': order.customization?.paper || order.customization?.material || 'N/A',
        'Título de Portada': order.coverData?.title || 'N/A', 'Subtítulo': order.coverData?.subtitle || 'N/A',
        'Año': order.coverData?.year || 'N/A', 'Layout Portada': order.coverData?.layout || 'N/A',
        'Texto Lomo': !isTela ? (order.coverData?.spineText || order.customization?.coverContent?.spineText || order.coverData?.title || 'N/A') : 'N/A (Tela)'
      }];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(configData), "Configuración");
      let detallesData: any[] = [];
      if (order.pages && Array.isArray(order.pages)) {
        detallesData = order.pages.map((page, i) => ({
          'Página Número': (page.pageIndex !== undefined ? page.pageIndex : i) + 1,
          'Layout (Filas/Cols)': page.layout || 'N/A', 'Cantidad de Fotos': Array.isArray(page.images) ? page.images.length : 0,
          'Textos Incluidos': page.texts && Object.keys(page.texts).length > 0 ? Object.values(page.texts).map((t: any) => `"${t.text}" (${t.fontFamily} ${t.fontSize}px)`).join(' | ') : 'Sin textos'
        }));
      }
      if (detallesData.length > 0) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detallesData), "Detalles del Diseño");
      const imagenesData: any[] = [];
      if (!isCalendar && order.coverData?.image) {
        imagenesData.push({
          'Ubicación': 'Portada', 'Nombre de Archivo en ZIP': 'portada.jpg',
          'Zoom (Escala)': order.coverData.crop?.zoom?.toFixed(2) || '1.00', 'Posición X (%)': order.coverData.crop?.x?.toFixed(2) || '50.00',
          'Posición Y (%)': order.coverData.crop?.y?.toFixed(2) || '50.00', 'URL Original': typeof order.coverData.image === 'string' && order.coverData.image.includes('justwhite') ? 'Imagen Blanca (Color Sólido)' : order.coverData.image
        });
      }
      if (order.pages && Array.isArray(order.pages)) {
        order.pages.forEach((page, pageIndex) => {
          if (page.images && Array.isArray(page.images)) {
            page.images.forEach((imgUrl: any, imgIndex: number) => {
              const crop = page.crops?.[imgIndex] || order.photoCrops?.[`${pageIndex}-${imgIndex}`] || { x: 50, y: 50, zoom: 1 };
              imagenesData.push({
                'Ubicación': `Página ${pageIndex + 1}`, 'Nombre de Archivo en ZIP': `pagina_${String(pageIndex + 1).padStart(2, '0')}_foto_${imgIndex + 1}.jpg`,
                'Zoom (Escala)': crop.zoom?.toFixed(2) || '1.00', 'Posición X (%)': crop.x?.toFixed(2) || '50.00', 'Posición Y (%)': crop.y?.toFixed(2) || '50.00', 'URL Original': typeof imgUrl === 'string' ? imgUrl : 'N/A'
              });
            });
          }
        });
      }
      if (imagenesData.length > 0) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(imagenesData), "Reporte de Imágenes");
      const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      folder.file(`${getExportPrefix(order)}_resumen_pedido_${order.id}.xlsx`, excelBuffer);

      // Imágenes
      const imgFolder = folder.folder('imagenes');
      if (!imgFolder) throw new Error("No se pudo crear la subcarpeta de imágenes.");
      const fetchImageAsBlob = async (url: string) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Error al descargar la imagen: ${url}`);
        return res.blob();
      };
      const imagePromises: Promise<void>[] = [];
      if (!isCalendar && order.coverData?.image) {
        let coverUrl = order.coverData.image;
        if (typeof coverUrl === 'string' && coverUrl.includes('justwhite')) coverUrl = justWhiteImg;
        imagePromises.push(fetchImageAsBlob(coverUrl).then(blob => { imgFolder.file('portada.jpg', blob); }).catch(e => console.error('Error descargando portada:', e)));
      }
      if (order.pages && Array.isArray(order.pages)) {
        order.pages.forEach((page, pageIndex) => {
          if (page.images && Array.isArray(page.images) && page.images.length > 0) {
            page.images.forEach((imgUrl: any, imgIndex: number) => {
              if (typeof imgUrl === 'string' && imgUrl.startsWith('http')) {
                imagePromises.push(fetchImageAsBlob(imgUrl).then(blob => { imgFolder.file(`pagina_${String(pageIndex + 1).padStart(2, '0')}_foto_${imgIndex + 1}.jpg`, blob); }).catch(e => console.error(`Error descargando pág ${pageIndex + 1}, foto ${imgIndex + 1}:`, e)));
              }
            });
          }
        });
      }
      const total = imagePromises.length;
      let done = 0;
      await Promise.all(imagePromises.map(p => p.then(() => { done++; setDownloadProgress({ orderId: order.id, progress: Math.round((done / Math.max(total, 1)) * 100) }); })));

      const content = await zip.generateAsync({ type: 'blob' });
      saveAs(content, `${getExportPrefix(order)}_imagenes_pedido_${order.id}.zip`);
      setTimeout(() => { setDownloadProgress({ orderId: null, progress: 0 }); setDownloadType(null); }, 2000);
    } catch (error: any) {
      console.error("Error al descargar imágenes/Excel:", error);
      alert("Hubo un problema al empaquetar: " + (error.message || 'Error desconocido'));
      setDownloadProgress({ orderId: null, progress: 0 });
      setDownloadType(null);
    }
  };

  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 className="w-10 h-10 animate-spin text-gray-400" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50">
        <div className="p-8 bg-white rounded-2xl shadow-xl w-full max-w-sm border border-gray-200">
          <div className="flex flex-col items-center mb-6">
            <div className="p-3 bg-gray-900 text-white rounded-full mb-3"><Lock className="w-6 h-6" /></div>
            <h1 className="text-2xl font-bold text-center text-gray-900">Acceso Administrador</h1>
          </div>
          <form onSubmit={handleLogin}>
            <div className="mb-4 space-y-3">
              <input type="email" value={emailInput} onChange={(e) => setEmailInput(e.target.value)} className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-black transition-all font-medium" placeholder="Correo electrónico" required />
              <input type="password" value={passwordInput} onChange={(e) => setPasswordInput(e.target.value)} className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-black transition-all font-medium" placeholder="Contraseña" required />
            </div>
            {authError && <p className="text-red-500 text-sm text-center mb-4">{authError}</p>}
            <button type="submit" disabled={isLoggingIn} className="w-full bg-gray-900 text-white py-3 rounded-xl hover:bg-black transition-colors font-bold text-lg flex justify-center items-center gap-2">
              {isLoggingIn ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Acceder al Panel'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Header />
      <main className="flex-1 container mx-auto py-8 px-4 max-w-7xl">
        <header className="flex flex-col md:flex-row md:items-center justify-between mb-8 gap-4">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">Panel de Administración</h1>
            <p className="text-gray-500 mt-1">Gestión integral de pedidos y configuración de la tienda.</p>
          </div>
          <button onClick={handleLogout} className="flex items-center justify-center gap-2 px-4 py-2 bg-white border border-gray-200 text-gray-600 rounded-xl hover:bg-red-50 hover:text-red-600 hover:border-red-100 transition-all font-medium self-start md:self-auto">
            <LogOut className="w-4 h-4" /> Cerrar Sesión
          </button>
        </header>

        {/* flex-wrap: con la pestaña de imágenes ya son seis, y sin envolver se
            estrujaban unas a otras en pantallas medianas. */}
        <div className="flex flex-wrap gap-2 mb-6 border-b border-gray-200 pb-px">
          <button onClick={() => setActiveTab('orders')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'orders' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><ShoppingBag className="w-4 h-4" /> Pedidos Recibidos</button>
          <button onClick={() => setActiveTab('custom-albums')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'custom-albums' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><Sparkles className="w-4 h-4" /> Álbumes Personalizados</button>
          <button onClick={() => setActiveTab('settings')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'settings' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><SettingsIcon className="w-4 h-4" /> Ajustes de Tienda</button>
          <button onClick={() => setActiveTab('discounts')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'discounts' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><Ticket className="w-4 h-4" /> Códigos de Descuento</button>
          <button onClick={() => setActiveTab('images')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'images' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><Images className="w-4 h-4" /> Imágenes de la Tienda</button>
          <button onClick={() => setActiveTab('texts')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'texts' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><FileText className="w-4 h-4" /> Textos de la Tienda</button>
          <button onClick={() => setActiveTab('users')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'users' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><Users className="w-4 h-4" /> Usuarios</button>
          <button onClick={() => setActiveTab('emails')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'emails' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><Mail className="w-4 h-4" /> Correos</button>
          <button onClick={() => setActiveTab('connections')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'connections' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><Zap className="w-4 h-4" /> Conexiones</button>
          <button onClick={() => setActiveTab('storage')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'storage' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><HardDrive className="w-4 h-4" /> Gestión de Almacenamiento</button>
          <button onClick={() => setActiveTab('debug')} className={`px-6 py-3 font-bold text-sm rounded-t-xl transition-all flex items-center gap-2 ${activeTab === 'debug' ? 'bg-white border-t border-l border-r border-gray-200 text-black translate-y-px' : 'text-gray-500 hover:text-black hover:bg-gray-100'}`}><Bug className="w-4 h-4" /> Debug</button>
        </div>

        {activeTab === 'orders' && (() => {
          const KANBAN_COLUMNS = [
            { id: 'pagado', label: 'Pagado', statuses: ['paid', 'mock_paid'], headerBg: 'bg-green-500', badgeBg: 'bg-green-100 text-green-800', nextStatus: 'en_produccion', nextLabel: 'Poner en Producción' },
            { id: 'en_produccion', label: 'En Producción', statuses: ['en_produccion'], headerBg: 'bg-blue-500', badgeBg: 'bg-blue-100 text-blue-800', nextStatus: 'enviado', nextLabel: 'Marcar Enviado' },
            { id: 'enviado', label: 'Enviado', statuses: ['enviado'], headerBg: 'bg-purple-500', badgeBg: 'bg-purple-100 text-purple-800', nextStatus: 'entregado', nextLabel: 'Marcar Entregado' },
            { id: 'entregado', label: 'Entregado', statuses: ['entregado'], headerBg: 'bg-gray-400', badgeBg: 'bg-gray-100 text-gray-700', nextStatus: null, nextLabel: null },
          ];

          const searchLow = searchTerm.toLowerCase();
          const matchesSearch = (order: Order) =>
            !searchTerm ||
            order.id.toLowerCase().includes(searchLow) ||
            (order.shippingAddress?.email || '').toLowerCase().includes(searchLow) ||
            (order.shippingAddress?.name || '').toLowerCase().includes(searchLow);

          // Los más recientes primero. Si la búsqueda general encuentra algo aquí, se
          // despliega solo: si no, un pedido archivado "desaparecería" del buscador.
          const archivedOrders = orders
            .filter(o => isArchivedDelivery(o) && matchesSearch(o))
            .sort((a, b) => deliveredAtMs(b) - deliveredAtMs(a));
          const archivedOpen = showArchived || (!!searchTerm && archivedOrders.length > 0);

          const allDrafts = orders.filter(o =>
            ASSISTABLE_DRAFT_STATUSES.includes(o.status) &&
            matchesSearch(o) &&
            (showPaidDuplicates || !paidDuplicates.has(o.id))
          );

          // Clave estable por cliente: correo si lo hay, si no el nombre.
          const clientKey = (o: Order) =>
            (o.shippingAddress?.email || o.customerEmail || o.shippingAddress?.name || o.customerName || '').toLowerCase();
          const clientLabel = (o: Order) => {
            const name = o.shippingAddress?.name || o.customerName;
            const email = o.shippingAddress?.email || o.customerEmail;
            return name && email ? `${name} (${email})` : name || email || 'Sin nombre';
          };
          const draftClients = Array.from(
            allDrafts.reduce((acc, o) => {
              const key = clientKey(o);
              if (key && !acc.has(key)) acc.set(key, clientLabel(o));
              return acc;
            }, new Map<string, string>())
          ).sort((a, b) => a[1].localeCompare(b[1], 'es'));

          // Los <input type="date"> dan 'YYYY-MM-DD'; se interpretan como día completo local.
          const fromMs = draftDateFrom ? new Date(`${draftDateFrom}T00:00:00`).getTime() : null;
          const toMs = draftDateTo ? new Date(`${draftDateTo}T23:59:59.999`).getTime() : null;
          const draftSearchLow = draftSearch.trim().toLowerCase();

          const pendingOrders = allDrafts.filter(o => {
            if (draftSearchLow) {
              const haystack = [
                o.id, getAlbumTitle(o),
                o.shippingAddress?.name, o.customerName,
                o.shippingAddress?.email, o.customerEmail,
              ].filter(Boolean).join(' ').toLowerCase();
              if (!haystack.includes(draftSearchLow)) return false;
            }
            if (draftClient !== 'all' && clientKey(o) !== draftClient) return false;
            if (fromMs !== null || toMs !== null) {
              const raw = o[draftDateField];
              if (!raw) return false; // sin "última edición" no puede caer en el rango
              const ms = new Date(raw).getTime();
              if (Number.isNaN(ms)) return false;
              if (fromMs !== null && ms < fromMs) return false;
              if (toMs !== null && ms > toMs) return false;
            }
            return true;
          });

          const formatCOP = (amount: number) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(amount || 0);

          return (
            <>
              {/* Barra de búsqueda */}
              <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 mb-6">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                  <input type="text" placeholder="Buscar por ID, Email o Nombre..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="w-full pl-10 pr-4 py-2 bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-black transition-all" />
                </div>
              </div>

              {isLoading ? (
                <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-gray-100 shadow-sm">
                  <div className="w-12 h-12 border-4 border-gray-100 border-t-black rounded-full animate-spin mb-4" />
                  <p className="text-gray-500 font-medium text-lg">Cargando base de datos...</p>
                </div>
              ) : fetchError ? (
                <div className="text-center py-20 bg-red-50 rounded-2xl border-2 border-dashed border-red-200 text-red-700">
                  <AlertCircle className="mx-auto h-12 w-12 mb-4" />
                  <h3 className="text-lg font-bold">Error de Conexión</h3>
                  <p className="mt-1 opacity-80 text-sm max-w-md mx-auto">{fetchError}</p>
                  <button
                    onClick={fetchOrders}
                    className="mt-4 px-5 py-2 bg-red-600 text-white text-sm font-semibold rounded-xl hover:bg-red-700 transition-colors"
                  >
                    Reintentar
                  </button>
                </div>
              ) : (
                <>
                  {/* KANBAN */}
                  {/* Las 4 columnas se reparten el ancho disponible: 4 por fila desde 1100 px, 2 o 1 en pantallas angostas, en vez de cortarse a la derecha. */}
                  <div className="grid grid-cols-1 min-[640px]:grid-cols-2 min-[1100px]:grid-cols-4 gap-4 pb-4 items-start">
                    {KANBAN_COLUMNS.map(col => {
                      const colOrders = orders.filter(o =>
                        col.statuses.includes(o.status) && matchesSearch(o) && !isArchivedDelivery(o)
                      );
                      return (
                        <div key={col.id} className="min-w-0 flex flex-col rounded-2xl overflow-hidden border border-gray-100 shadow-sm">
                          {/* Header */}
                          <div className={`${col.headerBg} px-4 py-3 flex items-center justify-between`}>
                            <span className="text-white font-bold text-sm">{col.label}</span>
                            <span className="bg-white/20 text-white text-xs font-bold px-2 py-0.5 rounded-full">{colOrders.length}</span>
                          </div>
                          {/* Cards */}
                          <div className="bg-gray-50 min-h-[200px] p-3 space-y-3 flex-1">
                            {colOrders.length === 0 ? (
                              <div className="flex flex-col items-center justify-center py-10 text-gray-300">
                                <Package className="w-8 h-8 mb-2" />
                                <span className="text-xs">Sin pedidos</span>
                              </div>
                            ) : colOrders.map(order => (
                              <div key={order.id} className="bg-white rounded-xl border border-gray-100 p-3 shadow-sm hover:shadow-md transition-shadow">
                                {/* ID + fecha */}
                                <div className="flex items-start justify-between mb-2">
                                  <span className="text-xs font-mono font-bold text-gray-700">#{order.id.slice(0, 8)}</span>
                                  <span className="text-[10px] text-gray-400">{format(new Date(order.createdAt), "d MMM yyyy", { locale: es })}</span>
                                </div>
                                {/* Cliente */}
                                <p className="text-sm font-semibold text-gray-900 truncate leading-none mb-0.5">{order.shippingAddress?.name || order.customerName || 'Sin nombre'}</p>
                                <p className="text-xs text-gray-400 truncate mb-2">{order.shippingAddress?.email || order.customerEmail || '—'}</p>
                                {/* Álbum + fechas */}
                                {getAlbumTitle(order) && (
                                  <p className="text-xs font-medium text-gray-700 truncate mb-1" title={getAlbumTitle(order)}>📖 {getAlbumTitle(order)}</p>
                                )}
                                <p className="text-[10px] text-gray-400 mb-2">Creado {formatDateTime(order.createdAt)} · Editado {formatDateTime(order.updatedAt)}</p>
                                {/* Lo pagado: producto, tamaño, cantidad, envío, descuentos y total */}
                                <OrderPaidSummary order={order} className="mb-3" />
                                {/* Acciones */}
                                <div className="flex items-center gap-1.5">
                                  <button onClick={() => handleViewDetails(order)} className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors" title="Ver detalles"><Eye className="w-4 h-4" /></button>
                                  {col.id === 'pagado' && (
                                    <button onClick={() => handleEditPaidOrder(order)} className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors" title="Editar álbum (sin cambiar el número de páginas)" aria-label="Editar álbum"><Pencil className="w-4 h-4" /></button>
                                  )}
                                  {downloadProgress.orderId === order.id ? (
                                    <div className="flex-1 flex items-center gap-1.5">
                                      <div className="flex-1 bg-gray-200 rounded-full h-1.5">
                                        <div className="bg-emerald-500 h-1.5 rounded-full transition-all" style={{ width: `${downloadProgress.progress}%` }} />
                                      </div>
                                      <span className="text-[10px] font-mono text-emerald-600">{downloadProgress.progress}%</span>
                                    </div>
                                  ) : (
                                    <>
                                      <button onClick={() => handleDownloadPDFs(order)} disabled={downloadProgress.orderId !== null} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors disabled:opacity-50" title="Descargar PDFs de impresión"><FileText className="w-4 h-4" /></button>
                                      <button onClick={() => handleDownloadImagesExcel(order)} disabled={downloadProgress.orderId !== null} className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors disabled:opacity-50" title="Descargar imágenes y Excel"><Images className="w-4 h-4" /></button>
                                    </>
                                  )}
                                  {col.nextStatus && (
                                    <button
                                      onClick={() => handleUpdateOrderStatus(order.id, col.nextStatus!)}
                                      className="flex-1 flex items-center justify-center gap-1 py-1.5 px-2 bg-gray-900 hover:bg-black text-white text-xs font-bold rounded-lg transition-colors"
                                      title={col.nextLabel!}
                                    >
                                      {col.nextLabel} <ChevronRight className="w-3 h-3" />
                                    </button>
                                  )}
                                  {(order.status === 'pending_payment' || order.status === 'draft') && (
                                    <button onClick={() => handleDeleteOrder(order.id)} className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors" title="Eliminar"><Trash2 className="w-4 h-4" /></button>
                                  )}
                                  {order.status === 'paid' && order.paymentMethod === 'nequi' && order.nequiState === 'paid' && (
                                    <button
                                      onClick={() => handleReverseNequi(order)}
                                      disabled={reversingOrderId !== null}
                                      className="p-1.5 text-orange-600 hover:bg-orange-50 rounded-lg transition-colors disabled:opacity-50"
                                      title="Devolver pago Nequi"
                                      aria-label="Devolver pago Nequi"
                                    >
                                      {reversingOrderId === order.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Undo2 className="w-4 h-4" />}
                                    </button>
                                  )}
                                </div>
                                {col.id === 'en_produccion' && (
                                  <button
                                    onClick={() => handleReturnToPaid(order)}
                                    disabled={returningOrderId !== null}
                                    className="mt-2 w-full flex items-center justify-center gap-1 py-1.5 px-2 text-xs font-bold text-green-700 bg-green-50 hover:bg-green-100 rounded-lg transition-colors disabled:opacity-50"
                                  >
                                    {returningOrderId === order.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <ChevronLeft className="w-3 h-3" />} Devolver a Pagado
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Archivados: entregados hace más de DELIVERED_VISIBLE_DAYS días */}
                  {archivedOrders.length > 0 && (
                    <div className="mt-6" data-testid="archived-orders">
                      <button
                        onClick={() => setShowArchived(v => !v)}
                        className="w-full flex items-center justify-between px-4 py-3 bg-white rounded-2xl border border-gray-100 shadow-sm hover:bg-gray-50 transition-colors"
                      >
                        <span className="flex items-center gap-2 text-sm font-bold text-gray-500 uppercase tracking-wider">
                          <Package className="w-4 h-4" /> Archivados
                          <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-xs normal-case tracking-normal">{archivedOrders.length}</span>
                          <span className="hidden md:inline text-xs font-normal normal-case tracking-normal text-gray-400">Entregados hace más de {DELIVERED_VISIBLE_DAYS} días</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-gray-400 transition-transform ${archivedOpen ? 'rotate-90' : ''}`} />
                      </button>
                      {archivedOpen && (
                        <div className="mt-3 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto">
                          <table className="min-w-full divide-y divide-gray-100">
                            <thead>
                              <tr className="bg-gray-50/50">
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-400 uppercase">Álbum</th>
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-400 uppercase">Cliente</th>
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-400 uppercase">Creado</th>
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-400 uppercase">Entregado</th>
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-400 uppercase">Lo pagado</th>
                                <th className="px-4 py-3 text-center text-xs font-bold text-gray-400 uppercase">Acciones</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                              {archivedOrders.map(order => (
                                <tr key={order.id} className="hover:bg-gray-50/50 transition-colors">
                                  <td className="px-4 py-3 max-w-[220px]">
                                    <p className="text-sm font-semibold text-gray-900 truncate" title={getAlbumTitle(order) || undefined}>{getAlbumTitle(order) || <span className="text-gray-400 font-normal">Sin título</span>}</p>
                                    <p className="text-xs font-mono text-gray-400">#{order.id.slice(0, 8)}</p>
                                  </td>
                                  <td className="px-4 py-3">
                                    <p className="text-sm font-semibold text-gray-900">{order.shippingAddress?.name || order.customerName || 'Sin nombre'}</p>
                                    <p className="text-xs text-gray-400">{order.shippingAddress?.email || order.customerEmail || '—'}</p>
                                  </td>
                                  <td className="px-4 py-3 whitespace-nowrap"><span className="text-xs text-gray-600">{formatDateTime(order.createdAt)}</span></td>
                                  <td className="px-4 py-3 whitespace-nowrap"><span className="text-xs text-gray-600">{formatDateTime(new Date(deliveredAtMs(order)).toISOString())}</span></td>
                                  <td className="px-4 py-3 min-w-[260px]"><OrderPaidSummary order={order} /></td>
                                  <td className="px-4 py-3 text-center">
                                    <div className="flex items-center justify-center gap-2">
                                      <button onClick={() => handleViewDetails(order)} className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors" title="Ver detalles"><Eye className="w-4 h-4" /></button>
                                      {downloadProgress.orderId === order.id ? (
                                        <span className="text-[10px] font-mono text-emerald-600">{downloadProgress.progress}%</span>
                                      ) : (
                                        <>
                                          <button onClick={() => handleDownloadPDFs(order)} disabled={downloadProgress.orderId !== null} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors disabled:opacity-50" title="Descargar PDFs de impresión"><FileText className="w-4 h-4" /></button>
                                          <button onClick={() => handleDownloadImagesExcel(order)} disabled={downloadProgress.orderId !== null} className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors disabled:opacity-50" title="Descargar imágenes y Excel"><Images className="w-4 h-4" /></button>
                                        </>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Borradores que ya se pagaron como otro pedido */}
                  {paidDuplicates.size > 0 && (
                    <div className="mt-6 flex flex-col md:flex-row md:items-center gap-3 p-4 rounded-2xl border border-amber-200 bg-amber-50 text-amber-900" data-testid="paid-duplicates-notice">
                      <AlertCircle className="w-5 h-5 shrink-0 text-amber-600" />
                      <p className="text-sm flex-1">
                        <span className="font-bold">{paidDuplicates.size} borrador(es) ya se pagaron como otro pedido.</span>{' '}
                        El cliente pagó una copia y el original se quedó como borrador.{' '}
                        {showPaidDuplicates ? 'Aparecen abajo marcados como «Ya pagado».' : 'Se ocultan de la lista de borradores.'}
                      </p>
                      <div className="flex gap-2 shrink-0">
                        <button
                          onClick={() => setShowPaidDuplicates(v => !v)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-amber-300 bg-white hover:bg-amber-100 transition-colors"
                        >
                          {showPaidDuplicates ? 'Ocultar' : 'Ver'}
                        </button>
                        <button
                          onClick={handleDeletePaidDuplicates}
                          disabled={isDeletingPaidDuplicates}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 transition-colors disabled:opacity-50"
                        >
                          {isDeletingPaidDuplicates ? 'Eliminando…' : `Eliminar ${paidDuplicates.size}`}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Pedidos pendientes de pago (fuera del Kanban) */}
                  {allDrafts.length > 0 && (
                    <div className="mt-6">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wider">
                          Pendientes de Pago / Borradores
                          <span className="ml-2 px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-xs normal-case tracking-normal">
                            {hasDraftFilters ? `${pendingOrders.length} de ${allDrafts.length}` : allDrafts.length}
                          </span>
                        </h3>
                        {hasDraftFilters && (
                          <button onClick={clearDraftFilters} className="flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-black transition-colors">
                            <X className="w-3.5 h-3.5" /> Limpiar filtros
                          </button>
                        )}
                      </div>

                      {/* Buscador y filtros de borradores */}
                      <div className="bg-white p-3 rounded-2xl shadow-sm border border-gray-100 mb-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-[2fr_1.5fr_auto_1fr_1fr] gap-2 items-center" data-testid="draft-filters">
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                          <input
                            type="text"
                            placeholder="Buscar borrador: álbum, ID, cliente o correo…"
                            value={draftSearch}
                            onChange={(e) => setDraftSearch(e.target.value)}
                            className="w-full pl-9 pr-3 py-2 text-sm bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-black transition-all"
                          />
                        </div>
                        <select
                          value={draftClient}
                          onChange={(e) => setDraftClient(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-black transition-all"
                          title="Filtrar por cliente"
                        >
                          <option value="all">Todos los clientes ({draftClients.length})</option>
                          {draftClients.map(([key, label]) => (
                            <option key={key} value={key}>{label}</option>
                          ))}
                        </select>
                        <select
                          value={draftDateField}
                          onChange={(e) => setDraftDateField(e.target.value as 'createdAt' | 'updatedAt')}
                          className="w-full px-3 py-2 text-sm bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-black transition-all"
                          title="Qué fecha se filtra"
                        >
                          <option value="createdAt">Fecha de creación</option>
                          <option value="updatedAt">Última edición</option>
                        </select>
                        <label className="relative flex items-center">
                          <CalendarDays className="absolute left-3 w-4 h-4 text-gray-400 pointer-events-none" />
                          <input
                            type="date"
                            value={draftDateFrom}
                            max={draftDateTo || undefined}
                            onChange={(e) => setDraftDateFrom(e.target.value)}
                            className="w-full pl-9 pr-2 py-2 text-sm bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-black transition-all"
                            title="Desde"
                            aria-label="Desde"
                          />
                        </label>
                        <label className="relative flex items-center">
                          <CalendarDays className="absolute left-3 w-4 h-4 text-gray-400 pointer-events-none" />
                          <input
                            type="date"
                            value={draftDateTo}
                            min={draftDateFrom || undefined}
                            onChange={(e) => setDraftDateTo(e.target.value)}
                            className="w-full pl-9 pr-2 py-2 text-sm bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-black transition-all"
                            title="Hasta"
                            aria-label="Hasta"
                          />
                        </label>
                      </div>

                      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                        <table className="min-w-full divide-y divide-gray-100">
                          <thead>
                            <tr className="bg-gray-50/50">
                              <th className="px-4 py-3 text-left text-xs font-bold text-gray-400 uppercase">Álbum</th>
                              <th className="px-4 py-3 text-left text-xs font-bold text-gray-400 uppercase">Cliente</th>
                              <th className="px-4 py-3 text-left text-xs font-bold text-gray-400 uppercase">Estado</th>
                              <th className="px-4 py-3 text-left text-xs font-bold text-gray-400 uppercase">Creado</th>
                              <th className="px-4 py-3 text-left text-xs font-bold text-gray-400 uppercase">Última edición</th>
                              <th className="px-4 py-3 text-right text-xs font-bold text-gray-400 uppercase">Monto</th>
                              <th className="px-4 py-3 text-center text-xs font-bold text-gray-400 uppercase">Acciones</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {pendingOrders.length === 0 && (
                              <tr>
                                <td colSpan={7} className="px-4 py-10 text-center text-sm text-gray-400">
                                  Ningún borrador coincide con los filtros.
                                  <button onClick={clearDraftFilters} className="ml-2 font-semibold text-gray-600 underline underline-offset-2 hover:text-black">Limpiar filtros</button>
                                </td>
                              </tr>
                            )}
                            {pendingOrders.map(order => (
                              <tr key={order.id} className="hover:bg-gray-50/50 transition-colors">
                                <td className="px-4 py-3 max-w-[220px]">
                                  <p className="text-sm font-semibold text-gray-900 truncate" title={getAlbumTitle(order) || undefined}>{getAlbumTitle(order) || <span className="text-gray-400 font-normal">Sin título</span>}</p>
                                  <p className="text-xs font-mono text-gray-400">#{order.id.slice(0, 8)}</p>
                                </td>
                                <td className="px-4 py-3">
                                  <p className="text-sm font-semibold text-gray-900">{order.shippingAddress?.name || order.customerName || 'Sin nombre'}</p>
                                  <p className="text-xs text-gray-400">{order.shippingAddress?.email || order.customerEmail || '—'}</p>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="px-2 py-1 text-xs font-bold rounded-full bg-yellow-100 text-yellow-700">{order.status === 'pending_payment' ? 'Pendiente de Pago' : 'Borrador'}</span>
                                    {isLegacyOrder(order) && (
                                      <span className="px-2 py-1 text-[10px] font-bold rounded-full bg-gray-100 text-gray-500 border border-gray-200" title="Creado antes del cambio de sistema (2026-09-18)">Sistema anterior</span>
                                    )}
                                    {paidDuplicates.has(order.id) && (
                                      <span className="px-2 py-1 text-[10px] font-bold rounded-full bg-green-100 text-green-800 border border-green-200" title="El cliente pagó una copia de este borrador">
                                        Ya pagado · #{paidDuplicates.get(order.id)!.id.slice(0, 8)}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <span className="text-xs text-gray-600">{formatDateTime(order.createdAt)}</span>
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <span className="text-xs text-gray-600">{formatDateTime(order.updatedAt)}</span>
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <span className="text-sm font-bold text-gray-900">{formatCOP(order.total)}</span>
                                  <OrderCopiesBadge order={order} className="ml-1.5" />
                                </td>
                                <td className="px-4 py-3 text-center">
                                  <div className="flex items-center justify-center gap-2">
                                    <button onClick={() => handleViewDetails(order)} className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors" title="Ver detalles"><Eye className="w-4 h-4" /></button>
                                    <button onClick={() => handleAssistDraft(order)} className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors" title="Abrir en el editor para asistir al cliente"><Pencil className="w-4 h-4" /></button>
                                    {downloadProgress.orderId === order.id ? (
                                      <div className="flex items-center gap-1 px-1">
                                        <div className="w-12 bg-gray-200 rounded-full h-1.5">
                                          <div className="bg-emerald-500 h-1.5 rounded-full transition-all" style={{ width: `${downloadProgress.progress}%` }} />
                                        </div>
                                        <span className="text-[10px] font-mono text-emerald-600">{downloadProgress.progress}%</span>
                                      </div>
                                    ) : (
                                      <>
                                        <button onClick={() => handleDownloadPDFs(order)} disabled={downloadProgress.orderId !== null} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors disabled:opacity-50" title="Descargar PDFs de impresión"><FileText className="w-4 h-4" /></button>
                                        <button onClick={() => handleDownloadImagesExcel(order)} disabled={downloadProgress.orderId !== null} className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors disabled:opacity-50" title="Descargar imágenes y Excel"><Images className="w-4 h-4" /></button>
                                      </>
                                    )}
                                    <button onClick={() => handleDeleteOrder(order.id)} className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors"><Trash2 className="w-4 h-4" /></button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          );
        })()}

        {/* VISTA 1.5: ÁLBUMES PERSONALIZADOS */}
        {activeTab === 'custom-albums' && (() => {
          const customAlbumOrders = orders.filter(o => o.productType === 'custom-album');
          const SIZE_LABELS: Record<string, string> = {
            customAlbum20x20: '20x20 cm',
            customAlbum30x30: '30x30 cm',
            customAlbumRect: 'Rectangular',
          };

          return (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              {customAlbumOrders.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-gray-300">
                  <Sparkles className="w-10 h-10 mb-3" />
                  <span className="text-sm text-gray-400">Aún no hay solicitudes de álbum personalizado</span>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">
                        <th className="px-4 py-3">Código</th>
                        <th className="px-4 py-3">Cliente</th>
                        <th className="px-4 py-3">Tamaño</th>
                        <th className="px-4 py-3">Fecha</th>
                        <th className="px-4 py-3">Estado</th>
                        <th className="px-4 py-3 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customAlbumOrders.map(order => (
                        <tr key={order.id} className="border-b border-gray-50 hover:bg-gray-50">
                          <td className="px-4 py-3 font-mono font-bold text-gray-700">#{order.id.slice(0, 8).toUpperCase()}</td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-gray-800">{order.customerName || 'Sin nombre'}</div>
                            <div className="text-xs text-gray-400">{order.customerEmail || 'Sin email'}</div>
                          </td>
                          <td className="px-4 py-3 text-gray-600">{SIZE_LABELS[order.customAlbumSize] || '—'}</td>
                          <td className="px-4 py-3 text-gray-500">{order.createdAt ? format(new Date(order.createdAt), 'PPP', { locale: es }) : '—'}</td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-1 rounded-full text-xs font-bold ${order.status === 'custom_pendiente' ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'}`}>
                              {order.status === 'custom_pendiente' ? 'Pendiente de contacto' : 'Contactado'}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-2">
                              {order.status === 'custom_pendiente' && (
                                <button
                                  onClick={() => handleUpdateOrderStatus(order.id, 'custom_contactado')}
                                  className="px-3 py-1.5 bg-black text-white rounded-lg text-xs font-bold hover:bg-gray-800 transition-colors"
                                >
                                  Marcar contactado
                                </button>
                              )}
                              <button onClick={() => handleDeleteOrder(order.id)} className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors" title="Eliminar"><Trash2 className="w-4 h-4" /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}

        {/* VISTA 2: AJUSTES DE TIENDA */}
        {activeTab === 'settings' && (
          <div className="space-y-4">
            {!storeConfig.configLoaded && !storeConfig.configError && (
              <div className="flex items-center gap-2 px-4 py-3 bg-blue-50 border border-blue-200 rounded-xl text-blue-700 text-sm font-medium">
                <Loader2 className="w-4 h-4 animate-spin" />
                Cargando configuración actual desde el servidor...
              </div>
            )}
            {storeConfig.configError && (
              <div className="flex items-center gap-2 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm font-medium">
                <AlertCircle className="w-4 h-4" />
                No se pudo cargar la configuración ({storeConfig.configError}). Verifica tu conexión antes de intentar guardar.
              </div>
            )}
            {storeConfig.configLoaded && !storeConfig.configExists && (
              <div className="flex items-start gap-2 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-sm font-medium">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>
                  Todavía no hay ninguna configuración guardada: la tienda está usando los valores
                  iniciales del sistema. En cuanto guardes, estos valores quedarán fijados y dejarán
                  de depender del código.
                </span>
              </div>
            )}
            {remoteConfigChangedElsewhere && (
              <div className="flex items-center justify-between gap-2 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-sm font-medium">
                <span>La configuración cambió en otra sesión. Si recargas la página verás los cambios más recientes (perderás tus ediciones no guardadas).</span>
                <button onClick={() => window.location.reload()} className="whitespace-nowrap px-3 py-1 bg-amber-600 text-white rounded-lg text-xs font-bold hover:bg-amber-700 transition-colors">
                  Recargar
                </button>
              </div>
            )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

            {/* COLUMNA IZQUIERDA: Descuentos y Promociones */}
            <div className="space-y-8">
              {/* Descuento Global (Para el Checkout) */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 md:p-8">
                <div className="flex items-center gap-3 mb-6 border-b border-gray-100 pb-4">
                  <Tag className="w-6 h-6 text-indigo-500" />
                  <h2 className="text-xl font-bold text-gray-900">Descuento Global (Checkout)</h2>
                </div>
                
                <div className="space-y-6">
                  <label className="flex items-center gap-3 p-4 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50 transition-colors">
                    <input 
                      type="checkbox" 
                      checked={localConfig.discounts.active}
                      onChange={(e) => setLocalConfig({...localConfig, discounts: {...localConfig.discounts, active: e.target.checked}})}
                      className="w-5 h-5 text-black border-gray-300 rounded focus:ring-black"
                    />
                    <div>
                      <span className="font-bold text-gray-900 block">Activar Descuento General</span>
                      <span className="text-sm text-gray-500">Se aplicará matemáticamente a todos los pedidos al momento de pagar.</span>
                    </div>
                  </label>

                  <div className={`space-y-4 transition-opacity ${!localConfig.discounts.active ? 'opacity-50 pointer-events-none' : 'opacity-100'}`}>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">Porcentaje de Descuento (%)</label>
                      <input 
                        type="number" min="0" max="100"
                        value={localConfig.discounts.percentage}
                        onChange={(e) => setLocalConfig({...localConfig, discounts: {...localConfig.discounts, percentage: parseFloat(e.target.value)}})}
                        className="w-full px-4 py-2 border-2 border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none"
                      />
                    </div>
                  </div>

                  {/* Promoción 3.º a mitad de precio (independiente del % general) */}
                  <label className="flex items-center gap-3 p-4 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50 transition-colors">
                    <input
                      type="checkbox"
                      data-testid="toggle-third-item-half-off"
                      checked={!!localConfig.discounts.thirdItemHalfOff}
                      onChange={(e) => setLocalConfig({...localConfig, discounts: {...localConfig.discounts, thirdItemHalfOff: e.target.checked}})}
                      className="w-5 h-5 text-black border-gray-300 rounded focus:ring-black"
                    />
                    <div>
                      <span className="font-bold text-gray-900 block">Lleva 3: el 3.º a mitad de precio</span>
                      <span className="text-sm text-gray-500">Por cada 3 productos del carrito (las copias cuentan), el de menor precio sale al 50 %. Se suma al descuento general y a los códigos.</span>
                    </div>
                  </label>
                </div>
              </div>

              {/* Recuadros del Landing Page */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 md:p-8">
                <div className="flex items-center justify-between mb-6 border-b border-gray-100 pb-4">
                  <div className="flex items-center gap-3">
                    <Star className="w-6 h-6 text-amber-500" />
                    <h2 className="text-xl font-bold text-gray-900">Avisos del Landing Page</h2>
                  </div>
                  <button 
                    onClick={() => {
                      const newPromo = { id: Date.now().toString(), title: 'Nuevo Aviso', desc: 'Descripción...', icon: 'Tag', colorTheme: 'blue', active: true };
                      setLocalConfig({ ...localConfig, promotions: [...(localConfig.promotions || []), newPromo] });
                    }} 
                    className="flex items-center gap-1 px-3 py-1.5 bg-gray-900 text-white rounded-lg text-xs font-bold hover:bg-black transition-colors"
                  >
                    <Plus className="w-4 h-4" /> Añadir Aviso
                  </button>
                </div>

                <div className="space-y-4 max-h-[500px] overflow-y-auto pr-2">
                  {(!localConfig.promotions || localConfig.promotions.length === 0) && (
                    <p className="text-sm text-gray-500 italic text-center py-4">No hay avisos configurados. La sección no se mostrará en el inicio.</p>
                  )}
                  {(localConfig.promotions || []).map((promo) => (
                    <div key={promo.id} className={`p-4 border-2 rounded-xl transition-all ${promo.active ? 'border-gray-200 bg-white' : 'border-gray-100 bg-gray-50 opacity-70'}`}>
                      <div className="flex items-center justify-between mb-4">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={promo.active} 
                            onChange={(e) => setLocalConfig({
                              ...localConfig, 
                              promotions: localConfig.promotions.map(p => p.id === promo.id ? { ...p, active: e.target.checked } : p)
                            })} 
                            className="w-4 h-4 rounded text-black focus:ring-black" 
                          />
                          <span className="font-bold text-sm">Mostrar Aviso</span>
                        </label>
                        <button 
                          onClick={() => setLocalConfig({
                            ...localConfig, 
                            promotions: localConfig.promotions.filter(p => p.id !== promo.id)
                          })} 
                          className="text-red-500 hover:bg-red-50 p-1.5 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-500 uppercase">Título</label>
                          <input type="text" value={promo.title} onChange={(e) => setLocalConfig({...localConfig, promotions: localConfig.promotions.map(p => p.id === promo.id ? { ...p, title: e.target.value } : p)})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-black outline-none" />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-500 uppercase">Descripción</label>
                          <input type="text" value={promo.desc} onChange={(e) => setLocalConfig({...localConfig, promotions: localConfig.promotions.map(p => p.id === promo.id ? { ...p, desc: e.target.value } : p)})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-black outline-none" />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-500 uppercase">Ícono</label>
                          <select value={promo.icon} onChange={(e) => setLocalConfig({...localConfig, promotions: localConfig.promotions.map(p => p.id === promo.id ? { ...p, icon: e.target.value } : p)})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-black outline-none bg-white">
                            <option value="Tag">Etiqueta (Descuento)</option>
                            <option value="Truck">Camión (Envío)</option>
                            <option value="Gift">Regalo (Sorpresa)</option>
                            <option value="Star">Estrella (Destacado)</option>
                            <option value="ShoppingBag">Bolsa (Compra)</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-500 uppercase">Color</label>
                          <select value={promo.colorTheme} onChange={(e) => setLocalConfig({...localConfig, promotions: localConfig.promotions.map(p => p.id === promo.id ? { ...p, colorTheme: e.target.value } : p)})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-black outline-none bg-white">
                            <option value="blue">Azul</option>
                            <option value="green">Verde</option>
                            <option value="purple">Morado</option>
                            <option value="amber">Amarillo</option>
                            <option value="rose">Rosa</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* COLUMNA DERECHA: Tabla de Precios Base */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 md:p-8">
              <div className="flex items-center gap-3 mb-6 border-b border-gray-100 pb-4">
                <SettingsIcon className="w-6 h-6 text-gray-500" />
                <h2 className="text-xl font-bold text-gray-900">Tabla de Precios Base (COP)</h2>
              </div>
              
              <div className="space-y-4 max-h-[700px] overflow-y-auto pr-2">
                <h3 className="text-sm font-bold text-gray-400 uppercase tracking-widest mt-4">Álbumes Base (40 págs)</h3>
                {/* Encabezados de columna */}
                <div className="grid grid-cols-3 gap-2 mb-1">
                  <div className="text-xs font-bold text-gray-400 uppercase">Tamaño</div>
                  <div className="text-xs font-bold text-blue-500 uppercase text-center">Papel</div>
                  <div className="text-xs font-bold text-amber-600 uppercase text-center">Tela</div>
                </div>
                {/* Fila 20x20 */}
                <div className="grid grid-cols-3 gap-2 items-center">
                  <label className="text-xs font-bold text-gray-700">20x20 cm</label>
                  <input type="number" value={localConfig.prices.album20x20} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, album20x20: parseInt(e.target.value)}})} className="w-full px-2 py-2 border-2 border-blue-200 rounded-lg text-sm" />
                  <input type="number" value={localConfig.prices.albumTela20x20} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, albumTela20x20: parseInt(e.target.value)}})} className="w-full px-2 py-2 border-2 border-amber-200 rounded-lg text-sm" />
                </div>
                {/* Fila 30x30 */}
                <div className="grid grid-cols-3 gap-2 items-center">
                  <label className="text-xs font-bold text-gray-700">30x30 cm</label>
                  <input type="number" value={localConfig.prices.album30x30} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, album30x30: parseInt(e.target.value)}})} className="w-full px-2 py-2 border-2 border-blue-200 rounded-lg text-sm" />
                  <input type="number" value={localConfig.prices.albumTela30x30} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, albumTela30x30: parseInt(e.target.value)}})} className="w-full px-2 py-2 border-2 border-amber-200 rounded-lg text-sm" />
                </div>
                {/* Fila 28x21 */}
                <div className="grid grid-cols-3 gap-2 items-center">
                  <label className="text-xs font-bold text-gray-700">28x21 / 21x28</label>
                  <input type="number" value={localConfig.prices.albumRect} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, albumRect: parseInt(e.target.value)}})} className="w-full px-2 py-2 border-2 border-blue-200 rounded-lg text-sm" />
                  <input type="number" value={localConfig.prices.albumTelaRect} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, albumTelaRect: parseInt(e.target.value)}})} className="w-full px-2 py-2 border-2 border-amber-200 rounded-lg text-sm" />
                </div>

                <h3 className="text-sm font-bold text-gray-400 uppercase tracking-widest mt-4">Página Extra de Álbum</h3>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">20x20</label>
                    <input type="number" value={localConfig.prices.albumExtra20x20} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, albumExtra20x20: parseInt(e.target.value)}})} className="w-full px-2 py-2 border-2 border-gray-200 rounded-lg text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">30x30</label>
                    <input type="number" value={localConfig.prices.albumExtra30x30} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, albumExtra30x30: parseInt(e.target.value)}})} className="w-full px-2 py-2 border-2 border-gray-200 rounded-lg text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">28x21</label>
                    <input type="number" value={localConfig.prices.albumExtraRect} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, albumExtraRect: parseInt(e.target.value)}})} className="w-full px-2 py-2 border-2 border-gray-200 rounded-lg text-xs" />
                  </div>
                </div>

                <h3 className="text-sm font-bold text-gray-400 uppercase tracking-widest mt-4">Otros Productos</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">Calendario Pared</label>
                    <input type="number" value={localConfig.prices.calendarWall} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, calendarWall: parseInt(e.target.value)}})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">Calendario Escritorio</label>
                    <input type="number" value={localConfig.prices.calendarDesk} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, calendarDesk: parseInt(e.target.value)}})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm" />
                  </div>
                </div>

                <h3 className="text-sm font-bold text-gray-400 uppercase tracking-widest mt-4">Álbum Personalizado (precios mock)</h3>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">20x20 cm</label>
                    <input type="number" value={localConfig.prices.customAlbum20x20} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, customAlbum20x20: parseInt(e.target.value)}})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">30x30 cm</label>
                    <input type="number" value={localConfig.prices.customAlbum30x30} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, customAlbum30x30: parseInt(e.target.value)}})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">Rectangular</label>
                    <input type="number" value={localConfig.prices.customAlbumRect} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, customAlbumRect: parseInt(e.target.value)}})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm" />
                  </div>
                </div>

                <h3 className="text-sm font-bold text-gray-400 uppercase tracking-widest mt-4">Costos de Envío (COP)</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">Cali</label>
                    <input type="number" value={localConfig.prices.shippingCali} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, shippingCali: parseInt(e.target.value)}})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">Resto de Colombia</label>
                    <input type="number" value={localConfig.prices.shippingNational} onChange={(e) => setLocalConfig({...localConfig, prices: {...localConfig.prices, shippingNational: parseInt(e.target.value)}})} className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm" />
                  </div>
                </div>
              </div>

              {/* Historial de configuración / Respaldos */}
              <div className="mt-8 pt-6 border-t border-gray-100">
                <button
                  onClick={toggleHistory}
                  className="flex items-center gap-2 text-sm font-bold text-gray-600 hover:text-black transition-colors"
                >
                  <ChevronRight className={`w-4 h-4 transition-transform ${showHistory ? 'rotate-90' : ''}`} />
                  Historial de cambios
                </button>
                {showHistory && (
                  <div className="mt-4 space-y-2 max-h-72 overflow-y-auto pr-2">
                    {isHistoryLoading && (
                      <div className="flex items-center gap-2 text-sm text-gray-500">
                        <Loader2 className="w-4 h-4 animate-spin" /> Cargando historial...
                      </div>
                    )}
                    {!isHistoryLoading && historyEntries.length === 0 && (
                      <p className="text-sm text-gray-400">Todavía no hay versiones anteriores guardadas.</p>
                    )}
                    {!isHistoryLoading && historyEntries.map((entry) => (
                      <div key={entry.id} className="flex items-center justify-between gap-3 p-3 border border-gray-200 rounded-xl text-sm">
                        <div>
                          <span className="font-bold text-gray-800 block">
                            {entry.savedAt?.toDate ? format(entry.savedAt.toDate(), "d MMM yyyy, HH:mm", { locale: es }) : '—'}
                          </span>
                          <span className="text-xs text-gray-400">{entry.savedBy}</span>
                        </div>
                        <button
                          onClick={() => handleRestoreHistory(entry)}
                          disabled={isSavingConfig || !storeConfig.configLoaded}
                          className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-bold transition-colors disabled:opacity-50"
                        >
                          Restaurar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Botón de Guardado Flotante */}
              <div className="mt-8 pt-6 border-t border-gray-100 flex justify-end">
                <button
                  onClick={handleSaveConfig}
                  disabled={isSavingConfig || !storeConfig.configLoaded}
                  className="flex items-center gap-2 px-8 py-3 bg-black hover:bg-gray-800 text-white font-bold rounded-xl shadow-lg transition-all disabled:opacity-50"
                >
                  {isSavingConfig ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
                  Guardar Configuración
                </button>
              </div>
            </div>
          </div>
          </div>
        )}

        {activeTab === 'discounts' && (
          <DiscountCodesSection adminEmail={currentUserEmail} />
        )}

        {activeTab === 'images' && (
          <SystemImagesSection adminEmail={currentUserEmail} />
        )}

        {activeTab === 'texts' && (
          <SystemTextsSection adminEmail={currentUserEmail} />
        )}

        {activeTab === 'users' && (
          <UsersSection />
        )}

        {activeTab === 'emails' && (
          <div className="space-y-6">
            <div className="flex gap-1 p-1 bg-gray-100 rounded-xl w-fit">
              {([['campaigns', 'Campañas'], ['automatic', 'Automáticos de pedido']] as const).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setEmailsView(id)}
                  className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${emailsView === id ? 'bg-white text-black shadow-sm' : 'text-gray-500 hover:text-black'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {emailsView === 'campaigns'
              ? <EmailCampaignsSection adminEmail={currentUserEmail ?? undefined} />
              : <OrderEmailAutomationsSection adminEmail={currentUserEmail ?? undefined} />}
          </div>
        )}

        {activeTab === 'storage' && (
          <StorageManagementSection adminEmail={currentUserEmail} />
        )}

        {activeTab === 'debug' && <DebugSection />}

        {activeTab === 'connections' && (
          <ConnectionsSection />
        )}
      </main>

      {/* Indicador flotante de descarga — visible en cualquier pestaña */}
      {downloadProgress.orderId && (
        <div className={`fixed bottom-6 right-6 z-50 bg-white shadow-2xl rounded-2xl px-5 py-4 flex flex-col gap-3 min-w-[280px] transition-all duration-300 ${isTabHidden ? 'border-2 border-amber-400' : 'border border-gray-200'}`}>
          <div className="flex items-center gap-3">
            <Loader2 className={`w-5 h-5 animate-spin shrink-0 ${isTabHidden ? 'text-amber-500' : 'text-emerald-500'}`} />
            <div className="flex-1 min-w-0">
              <p className={`text-xs font-black uppercase tracking-widest mb-1.5 ${isTabHidden ? 'text-amber-600' : 'text-gray-500'}`}>
                {isTabHidden ? '⚠ Generación pausada' : downloadType === 'images' ? 'Descargando imágenes…' : 'Generando PDFs…'}
              </p>
              <div className="w-full bg-gray-100 rounded-full h-2">
                <div
                  className={`h-2 rounded-full transition-all duration-300 ${isTabHidden ? 'bg-amber-400' : 'bg-emerald-500'}`}
                  style={{ width: `${downloadProgress.progress}%` }}
                />
              </div>
            </div>
            <span className={`text-sm font-black tabular-nums shrink-0 ${isTabHidden ? 'text-amber-600' : 'text-emerald-600'}`}>
              {downloadProgress.progress}%
            </span>
          </div>
          {downloadNote && !isTabHidden && (
            <p className="text-[11px] text-sky-800 bg-sky-50 rounded-xl px-3 py-2 leading-snug max-w-[320px]">
              {downloadNote}
            </p>
          )}
          {isTabHidden && (
            <p className="text-[11px] text-amber-700 bg-amber-50 rounded-xl px-3 py-2 leading-snug">
              El navegador pausa la generación en pestañas inactivas. <strong>Vuelve a esta pestaña</strong> para que continúe.
            </p>
          )}
        </div>
      )}

      <OrderDetailsModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} order={selectedOrder} showFirebaseInfo />
      <footer className="py-6 text-center text-gray-400 text-xs border-t border-gray-100 bg-white">
        © {new Date().getFullYear()} Photo Album Creator - Panel de Control Seguro
      </footer>
    </div>
  );
};

export default OwnerDashboard;