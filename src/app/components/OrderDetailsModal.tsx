import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Package, Calendar as CalendarIcon, CreditCard, BookOpen, Layers, CheckCircle2, Clock, Image as ImageIcon, Pencil, AlertTriangle, Loader2, Truck, Store } from 'lucide-react';
import { collectOrderPhotos, findBrokenPhotos, describePhotoLocations, isLocalPhotoUrl, getOrderPhotoKind, type PhotoRef } from '../utils/photoHealth';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Badge } from './ui/badge';
import CoverPreview from './CoverPreview';
import ImageCropper from './ImageCropper';
import { CalendarMonthSheet, getCalendarMonths, getCalendarSlotPhoto, normalizeCalendarDesign, normalizeCalendarType, useCalendarHolidays } from './calendar/CalendarTemplate';
import { getHolidayCountryName, DEFAULT_HOLIDAY_COUNTRY } from '../utils/holidays';
import { getAlbumPageSlots } from '../utils/albumPageData';
import { AlbumFillerPage, AlbumPageFrame, AlbumPageSlots } from './AlbumPageRender';
import { getPageAspectRatio } from '../utils/pageLayouts';
import { describeOrderShipping, orderCopies } from '../utils/orderPaymentSummary';
import OrderFirebaseInfoPanel from './OrderFirebaseInfoPanel';
import { useSlotReview } from '../hooks/useSlotReview';
import { describeSlotFindings, type SlotFinding } from '../utils/slotBackground';

// Importación de la imagen blanca local
import justWhiteImg from '../../assets/justwhite.png';
import { useLanguage } from '../context/LanguageContext';

// --- START: Refactored Interfaces and Helpers ---
interface Order {
  id: string;
  createdAt: string;
  status: string;
  total: number;
  shippingAddress?: any;
  billingAddress?: any;
  coverData?: any;
  product?: any;
  customization?: any;
  pages?: any[];
  pageLayouts?: any;
  pageLayoutVariants?: any;
  textBoxSlots?: any;
  photoCrops?: any;
  photos?: string[] | string[][];
  items?: any[];
}

interface OrderDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: Order | null;
  hideAddressInfo?: boolean;
  onGoToEdit?: () => void;
  /** Solo el panel del dueño: muestra el panel plegado con las rutas de Firestore/Storage. */
  showFirebaseInfo?: boolean;
  /** Solo panel: remarca los marcos que dejan ver el fondo. */
  reviewSlots?: boolean;
}

// --- Album Viewer ---
const mapSizeToCoverSize = (size: string): '20x20' | '30x30' | '21x28' | '28x21' => {
  if (!size) return '20x20';
  if (size.includes('20x20')) return '20x20';
  if (size.includes('30x30')) return '30x30';
  if (size.includes('21x28')) return '21x28';
  if (size.includes('28x21')) return '28x21';
  return '20x20';
};

// Cuánto hay que mantener oprimida una página para verla en grande, y cuánto se
// puede mover el dedo antes de que cuente como scroll en vez de como pulsación.
const LONG_PRESS_MS = 400;
const LONG_PRESS_MOVE_TOLERANCE_PX = 10;

/**
 * Mantener oprimida una página la muestra ampliada mientras dure la pulsación;
 * al soltar se cierra. Pensado sobre todo para el móvil, donde en la cuadrícula
 * del visor cada página queda demasiado pequeña para revisarla.
 */
const useLongPressPeek = () => {
  const [peekIndex, setPeekIndex] = useState<number | null>(null);
  const pressRef = useRef<{ timer: number; x: number; y: number } | null>(null);

  const cancelPress = () => {
    if (pressRef.current) {
      window.clearTimeout(pressRef.current.timer);
      pressRef.current = null;
    }
  };

  useEffect(() => cancelPress, []);

  useEffect(() => {
    if (peekIndex === null) return;
    const close = () => setPeekIndex(null);
    // Con la página abierta, bloquear el scroll evita que el navegador cancele
    // la pulsación (pointercancel) y nos quedemos sin el pointerup que la cierra.
    const blockScroll = (e: TouchEvent) => e.preventDefault();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('pointerup', close);
    window.addEventListener('touchend', close);
    window.addEventListener('touchmove', blockScroll, { passive: false });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerup', close);
      window.removeEventListener('touchend', close);
      window.removeEventListener('touchmove', blockScroll);
      window.removeEventListener('keydown', onKey);
    };
  }, [peekIndex]);

  const bind = (index: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      cancelPress();
      pressRef.current = {
        x: e.clientX,
        y: e.clientY,
        timer: window.setTimeout(() => {
          pressRef.current = null;
          setPeekIndex(index);
        }, LONG_PRESS_MS),
      };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const press = pressRef.current;
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > LONG_PRESS_MOVE_TOLERANCE_PX) cancelPress();
    },
    onPointerUp: cancelPress,
    onPointerLeave: cancelPress,
    onPointerCancel: cancelPress,
    // Sin esto el móvil abre su menú de "guardar imagen" o selecciona texto.
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
    className: 'select-none cursor-zoom-in [-webkit-touch-callout:none]',
  });

  return { peekIndex, closePeek: () => setPeekIndex(null), bind };
};

/** Remarca un marco que deja ver el fondo, sin tapar la foto ni los gestos. */
const SlotReviewMark: React.FC<{ findings: SlotFinding[]; pageIndex: number; slotIndex: number }> = ({ findings, pageIndex, slotIndex }) => {
  if (!findings.some(f => f.pageIndex === pageIndex && f.slotIndex === slotIndex)) return null;
  return (
    <div data-testid="slot-review-mark" className="absolute inset-0 z-20 pointer-events-none border-[3px] border-amber-500">
      <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-amber-500 text-white text-xs font-black leading-none flex items-center justify-center">!</span>
    </div>
  );
};

const AlbumViewer: React.FC<{ order: Order; findings: SlotFinding[] }> = ({ order, findings }) => {
  const size = order.customization?.size || '';
  const { peekIndex, closePeek, bind } = useLongPressPeek();
  const pageAspect = getPageAspectRatio(size);

  const coverImageFixed = (() => {
    const img = order.coverData?.image;
    if (!img || typeof img !== 'string' || img === 'uploaded') return '';
    if (img.includes('justwhite')) return justWhiteImg;
    return img;
  })();

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-2 text-gray-900 font-bold border-b pb-4">
        <Layers className="w-5 h-5 text-primary" />
        <h4>Diseño del Álbum</h4>
      </div>
      <p className="-mt-4 text-xs text-gray-400 text-center">Mantén oprimida una página para verla en grande</p>

      <div className="max-w-md mx-auto">
        <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-4 text-center">Portada</p>
        <div className="relative">
        <CoverPreview
          coverSize={mapSizeToCoverSize(order.customization?.size)}
          coverType={order.customization?.coverType || order.customization?.material || 'Papel'} 
          coverImage={coverImageFixed}
          coverTitle={order.coverData?.title || ''}
          coverSubtitle={order.coverData?.subtitle || ''}
          coverYear={order.coverData?.year || ''}
          spineText={order.coverData?.spineText || order.customization?.coverContent?.spineText || order.coverData?.title || ''}
          pageCount={order.pages?.length}
          selectedLayout={order.coverData?.layout || 1}
          coverCrop={order.coverData?.crop}
          typographyColor={order.customization?.coverContent?.typographyColor || order.customization?.typographyColor || '#000000'}
        />
        <SlotReviewMark findings={findings} pageIndex={-1} slotIndex={0} />
        </div>
      </div>

      {/* Mismo emparejado que el editor: la página 1 va junto al interior de la
          portada, y de ahí en adelante las páginas van de a pares (2-3, 4-5...). */}
      <div className="grid grid-cols-2 gap-x-2 sm:gap-x-3 md:gap-x-4 gap-y-12 sm:gap-y-16 mt-12">
        <div className="space-y-4">
          <p className="text-xs font-bold text-gray-400 uppercase tracking-widest text-center">Interior Portada</p>
          <AlbumFillerPage size={size} kind="innerCover" />
        </div>

        {order.pages?.map((_pageObj, pageIndex) => (
          <div key={pageIndex} className="space-y-4">
            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest text-center">Página {pageIndex + 1}</p>
            <AlbumPageFrame size={size} {...bind(pageIndex)}>
              <AlbumPageSlots
                slots={getAlbumPageSlots(order, pageIndex, size)}
                renderOverlay={slot => <SlotReviewMark findings={findings} pageIndex={pageIndex} slotIndex={slot} />}
              />
            </AlbumPageFrame>
          </div>
        ))}

        {order.pages && order.pages.length % 2 !== 0 && (
          <div className="space-y-4">
            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest text-center">Página en Blanco</p>
            <AlbumFillerPage size={size} kind="blank" />
          </div>
        )}

        <div className="space-y-4">
          <p className="text-xs font-bold text-gray-400 uppercase tracking-widest text-center">Interior Contraportada</p>
          <AlbumFillerPage size={size} kind="innerBackCover" />
        </div>

      </div>

      {/* En un portal: el modal anima con transform y eso rompería el `fixed`. */}
      {peekIndex !== null && createPortal(
        <div
          className="fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3 p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150 select-none"
          onClick={closePeek}
        >
          <p className="text-xs font-bold text-white/80 uppercase tracking-widest">Página {peekIndex + 1}</p>
          <AlbumPageFrame
            size={size}
            className="shadow-2xl border-0 animate-in zoom-in-90 duration-150"
            style={{ width: `min(94vw, calc(82vh * ${pageAspect}))` }}
          >
            <AlbumPageSlots
              slots={getAlbumPageSlots(order, peekIndex, size)}
              renderOverlay={slot => <SlotReviewMark findings={findings} pageIndex={peekIndex} slotIndex={slot} />}
            />
          </AlbumPageFrame>
        </div>,
        document.body,
      )}
    </div>
  );
};

const CalendarViewer: React.FC<{ order: Order; findings: SlotFinding[] }> = ({ order, findings }) => {
  const c = order.customization || {};
  const type = normalizeCalendarType(c.type);
  const year = c.year || new Date().getFullYear();
  const startMonth = c.startMonth || 1;
  const imagesPerMonth = c.imagesPerMonth === 4 ? 4 : 1;
  const months = getCalendarMonths(startMonth, year);
  const holidayCountry = c.holidayCountry || DEFAULT_HOLIDAY_COUNTRY;
  const holidays = useCalendarHolidays(holidayCountry, year, startMonth);

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-2 text-gray-900 font-bold border-b pb-4">
        <CalendarIcon className="w-5 h-5 text-primary" />
        <h4>Meses del Calendario ({months[0].name} {months[0].year} – {months[11].name} {months[11].year})</h4>
        <span className="ml-auto text-xs font-medium text-gray-500">Festivos: {getHolidayCountryName(holidayCountry)}</span>
      </div>
      <div className={`grid grid-cols-1 gap-8 ${type === 'desk' ? 'sm:grid-cols-2 md:grid-cols-3' : 'md:grid-cols-2'}`}>
        {months.map((month, position) => (
          <div key={position} className="space-y-4">
            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest text-center">{month.name} {month.year}</p>
            <div className="bg-white shadow-sm border-2 border-gray-100 overflow-hidden mx-auto w-full max-w-md">
              <CalendarMonthSheet
                type={type}
                design={normalizeCalendarDesign(c.type, c.design)}
                position={position}
                year={year}
                startMonth={startMonth}
                imagesPerMonth={imagesPerMonth}
                holidays={holidays}
                renderPhoto={(pos, slot) => {
                  const { src, crop } = getCalendarSlotPhoto(order, pos, slot, imagesPerMonth);
                  const mark = <SlotReviewMark findings={findings} pageIndex={pos} slotIndex={slot} />;
                  if (!src) {
                    return (
                      <>
                      <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-gray-300">
                        <ImageIcon className="w-8 h-8" />
                        <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Sin Imagen</span>
                      </div>
                      {mark}
                      </>
                    );
                  }
                  return <><ImageCropper src={src} position={crop || { x: 50, y: 50, zoom: 1 }} alt={`Foto para ${month.name}`} />{mark}</>;
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// --- Main Modal Component ---
const OrderDetailsModal: React.FC<OrderDetailsModalProps> = ({ isOpen, onClose, order, hideAddressInfo = false, onGoToEdit, showFirebaseInfo = false, reviewSlots = false }) => {
  const { t } = useLanguage();
  const slotReview = useSlotReview(order, { enabled: isOpen && reviewSlots });
  useEffect(() => {
    if (!isOpen || !order) return;
    const allImageUrls: string[] = (order.pages || [])
      .flatMap((page: any) => page?.images || [])
      .filter(Boolean);
    allImageUrls.forEach(url => {
      const img = new Image();
      img.src = url;
    });
  }, [isOpen, order]);

  // Fotos guardadas que no cargan: antes solo se veía "No se cargó" en el marco,
  // perdido entre decenas de páginas. Se comprueban todas y se avisa arriba.
  const [brokenPhotos, setBrokenPhotos] = useState<PhotoRef[] | null>(null);
  useEffect(() => {
    setBrokenPhotos(null);
    if (!isOpen || !order) return;
    let cancelled = false;
    const kind = getOrderPhotoKind(order);
    const refs = collectOrderPhotos(order, kind)
      .filter(r => !isLocalPhotoUrl(r.url) && !r.url.includes('justwhite'));
    findBrokenPhotos(refs).then(broken => { if (!cancelled) setBrokenPhotos(broken); });
    return () => { cancelled = true; };
  }, [isOpen, order]);

  if (!isOpen || !order) return null;

  const formatDate = (dateString: string) => {
    try {
      return format(new Date(dateString), "d 'de' MMMM, yyyy 'a las' HH:mm", { locale: es });
    } catch (e) {
      return 'Fecha no disponible';
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'mock_paid':
      case 'paid':
        return (
          <Badge className="bg-green-100 text-green-800 hover:bg-green-200 border-none px-3 py-1 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            Pagado / En Producción
          </Badge>
        );
      default:
        return (
          <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-200 border-none px-3 py-1 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {status}
          </Badge>
        );
    }
  };

  const productString = String(order.product?.type || order.product?.id || order.product?.name || (order as any).productType || '').toLowerCase();
  const copies = orderCopies(order);
  const shippingInfo = describeOrderShipping(order);
  const isPickup = shippingInfo.method === 'pickup';
  const isCalendar = productString.includes('calendar') || productString.includes('calendario') || order.customization?.year !== undefined;
  const isAlbum = productString.includes('album') || productString.includes('photobook');

  // --- LÓGICA DE EXTRACCIÓN DE IMAGEN PRINCIPAL (Para miniatura) ---
  let displayImage = order.coverData?.image;
  let ProductIcon = isCalendar ? CalendarIcon : BookOpen;

  if (isCalendar) {
    const januaryPage = order.pages?.[0];
    if (januaryPage) {
      if (Array.isArray(januaryPage.images) && januaryPage.images.length > 0) {
        displayImage = januaryPage.images[0];
      } else if (januaryPage.image) {
        displayImage = januaryPage.image;
      }
    }
    if (!displayImage && order.photos && order.photos.length > 0) {
      const firstPhoto = order.photos[0];
      if (Array.isArray(firstPhoto) && firstPhoto.length > 0) {
        displayImage = firstPhoto[0];
      } else if (typeof firstPhoto === 'string') {
        displayImage = firstPhoto as string;
      }
    }
  } else if (isAlbum) {
    // Si es Tela, buscar la primera foto interna para mostrarla
    const isTela = order.customization?.coverType === 'Tela' || order.customization?.material === 'Tela';
    if (isTela || !displayImage || (typeof displayImage === 'string' && (displayImage.includes('justwhite') || displayImage === 'uploaded'))) {
      let firstInnerPhoto = null;
      if (order.pages && order.pages.length > 0) {
        for (const page of order.pages) {
          const imgs = Array.isArray(page) ? page : page.images;
          if (imgs && imgs.length > 0) {
            const validImg = imgs.find((img: any) => typeof img === 'string' && img.trim() !== '');
            if (validImg) {
              firstInnerPhoto = validImg;
              break;
            }
          }
        }
      }
      if (!firstInnerPhoto && order.photos && order.photos.length > 0) {
        for (const page of order.photos) {
          if (Array.isArray(page)) {
            const validImg = page.find((img: any) => typeof img === 'string' && img.trim() !== '');
            if (validImg) {
              firstInnerPhoto = validImg;
              break;
            }
          } else if (typeof page === 'string' && page.trim() !== '') {
            firstInnerPhoto = page;
            break;
          }
        }
      }
      if (firstInnerPhoto) {
        displayImage = firstInnerPhoto;
      }
    }
  }

  if (!displayImage) {
    displayImage = order.product?.image;
  }

  if (displayImage && typeof displayImage === 'string' && displayImage.includes('justwhite')) {
    displayImage = justWhiteImg;
  }

  const titleText = (isCalendar && !order.coverData?.title) 
    ? `Calendario ${order.customization?.year || ''}` 
    : (order.coverData?.title || order.product?.name || 'Pedido Personalizado');

  let formatText = 'N/A';
  if (isCalendar) {
    formatText = order.customization?.type === 'wall' ? 'De Pared' : order.customization?.type === 'desk' ? (order.customization?.design === 'label' ? 'De Escritorio (Etiqueta)' : 'De Escritorio') : (order.customization?.orientation || 'Escritorio');
  } else if (isAlbum) {
    formatText = order.customization?.size || 'N/A';
  } else {
    formatText = order.customization?.size || order.customization?.format || 'Standard';
  }

  let extraText = 'N/A';
  if (isCalendar) {
    extraText = order.customization?.year ? `Año ${order.customization.year}` : 'N/A';
  } else {
    extraText = order.customization?.paper || order.customization?.material || 'N/A';
  }

  // Tipo de portada del álbum: los pedidos viejos guardan 'Tela' en material en vez de coverType.
  const isTelaCover = order.customization?.coverType === 'Tela' || order.customization?.material === 'Tela';

  let elementsText = 'N/A';
  if (isCalendar) {
    elementsText = '12 Meses';
  } else if (isAlbum) {
    elementsText = order.pages ? `${order.pages.length} Páginas` : 'N/A';
  } else if (order.photos?.length) {
    elementsText = `${order.photos.length} Fotos`;
  }

  const renderPagesPreview = () => {
    if (isAlbum) return <AlbumViewer order={order} findings={slotReview.findings} />;
    if (isCalendar) return <CalendarViewer order={order} findings={slotReview.findings} />;
    if (order.pages && Array.isArray(order.pages)) return <AlbumViewer order={order} findings={slotReview.findings} />;

    return (
      <div className="text-center py-10 text-gray-500">
        <p>{t('orderView.noPreview')}</p>
        <p className="text-xs mt-2 opacity-50">Tipo detectado: {productString || 'Desconocido'}</p>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[100] flex items-center justify-center p-4 bg-white/90 backdrop-blur-sm animate-in fade-in duration-200" onClick={onClose}>
      <div 
        className="my-auto bg-gray-50/30 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[min(90vh,100%)] overflow-hidden flex flex-col animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 border-b border-gray-100 flex items-center justify-between bg-white sticky top-0 z-10">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-gray-900 text-white rounded-[3%] shadow-lg">
              <Package className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-xl font-bold text-gray-900">Detalles del Pedido</h2>
                {getStatusBadge(order.status)}
              </div>
              {isAlbum && order.coverData?.title && (
                <p className="text-sm text-gray-500 mt-0.5 font-medium">{order.coverData.title}</p>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-400 hover:text-gray-600"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 space-y-8">
          {brokenPhotos === null ? (
            <p className="text-xs text-gray-400 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('orderView.checkingPhotos')}
            </p>
          ) : brokenPhotos.length > 0 && (
            <div className="flex items-start gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-900 text-sm">
                  {t('orderView.brokenPhotosTitle', { count: brokenPhotos.length })}
                </p>
                <p className="text-sm text-amber-800 mt-0.5">
                  {t('orderView.brokenPhotosDesc', { where: describePhotoLocations(brokenPhotos, getOrderPhotoKind(order)) })}
                </p>
              </div>
            </div>
          )}
          {(slotReview.findings.length > 0 || slotReview.unknown > 0) && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3" data-testid="slot-review-notice">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-sm text-amber-800 space-y-0.5">
                {slotReview.findings.length > 0 && (
                  <>
                    <p className="font-bold text-amber-900">Se ve el fondo en {slotReview.findings.length} {slotReview.findings.length === 1 ? 'marco' : 'marcos'}</p>
                    {describeSlotFindings(slotReview.findings, order).map(line => <p key={line}>{line}.</p>)}
                    <p>Están remarcados abajo. Revisa si es un error o si el cliente lo quiso así.</p>
                  </>
                )}
                {slotReview.unknown > 0 && (
                  <p>{slotReview.unknown === 1 ? '1 foto no se pudo medir' : `${slotReview.unknown} fotos no se pudieron medir`} para saber si llena su marco.</p>
                )}
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="md:col-span-1">
              <div className="aspect-square rounded-[3%] overflow-hidden shadow-inner bg-white border border-gray-100 p-2">
                {displayImage && displayImage !== justWhiteImg ? (
                  <img src={displayImage} alt="Producto" className="w-full h-full object-cover rounded-[2%]" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-300">
                    <ProductIcon className="w-16 h-16" />
                  </div>
                )}
              </div>
            </div>
            
            <div className="md:col-span-2 space-y-6">
              <div>
                <h3 className="text-2xl font-bold text-gray-900 leading-tight">
                  {titleText}
                </h3>
                {order.coverData?.subtitle && !isCalendar && (
                  <p className="text-lg text-gray-600 mt-1">{order.coverData.subtitle}</p>
                )}
                <div className="flex items-center text-gray-500 mt-3 text-sm font-medium">
                  <CalendarIcon className="w-4 h-4 mr-2" />
                  Realizado el {formatDate(order.createdAt)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm">
                  <p className="text-[10px] uppercase tracking-wider text-gray-400 font-bold mb-2">Configuración</p>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500 font-medium">Formato:</span>
                      <span className="font-bold text-gray-900">{formatText}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500 font-medium">Extra:</span>
                      <span className="font-bold text-gray-900">{extraText}</span>
                    </div>
                    {isAlbum && (
                      <div className="flex items-center justify-between text-sm" data-testid="order-cover-type">
                        <span className="text-gray-500 font-medium">Portada:</span>
                        {isTelaCover ? (
                          <span className="font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">Tela</span>
                        ) : (
                          <span className="font-bold text-gray-900">Papel</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                
                <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm">
                  <p className="text-[10px] uppercase tracking-wider text-gray-400 font-bold mb-2">Contenido</p>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500 font-medium">Elementos:</span>
                      <span className="font-bold text-gray-900 capitalize">
                        {elementsText}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500 font-medium">Tipo:</span>
                      <span className="font-bold text-gray-900 capitalize">{order.product?.type || 'Producto'}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm" data-testid="order-copies">
                      <span className="text-gray-500 font-medium">Copias:</span>
                      <span className={`font-bold ${copies > 1 ? 'text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5' : 'text-gray-900'}`}>
                        {copies > 1 ? `${copies} copias iguales` : '1'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {!hideAddressInfo && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-gray-900 font-bold">
                  {isPickup ? <Store className="w-5 h-5 text-primary" /> : <Truck className="w-5 h-5 text-primary" />}
                  <h4>Envío</h4>
                </div>
                <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm space-y-1 text-sm text-gray-700" data-testid="order-shipping">
                  <div className="pb-3 mb-3 border-b border-gray-100">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 text-base">{shippingInfo.title}</p>
                        {shippingInfo.place && <p className="text-gray-500 font-medium">{shippingInfo.place}</p>}
                      </div>
                      <span className="shrink-0 font-bold text-gray-900 text-base">{shippingInfo.cost}</span>
                    </div>
                    {shippingInfo.note && <p className="mt-1 text-xs text-gray-500">{shippingInfo.note}</p>}
                  </div>
                  <p className="font-bold text-gray-900 text-base mb-1">{order.shippingAddress?.name}</p>
                  {/* En una recogida la dirección guardada repite el punto, que ya sale arriba. */}
                  {!(isPickup && shippingInfo.place) && (
                    <>
                      <p className="font-medium text-gray-600">{order.shippingAddress?.address}</p>
                      {order.shippingAddress?.addressExtra && (
                        <p className="font-medium text-gray-600">{order.shippingAddress.addressExtra}</p>
                      )}
                      <p className="font-medium text-gray-600">{[order.shippingAddress?.city, order.shippingAddress?.department, order.shippingAddress?.zipCode].filter(Boolean).join(', ')}</p>
                    </>
                  )}
                  <div className="pt-2 mt-2 border-t border-gray-50 space-y-0.5">
                    <p className="text-gray-400 font-medium italic">{order.shippingAddress?.email}</p>
                    {order.shippingAddress?.phone && (
                      <p className="text-gray-500 font-medium">{order.shippingAddress.phone}</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center gap-2 text-gray-900 font-bold">
                  <CreditCard className="w-5 h-5 text-primary" />
                  <h4>Datos de Facturación</h4>
                </div>
                <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm space-y-1 text-sm text-gray-700">
                  <p className="font-bold text-gray-900 text-base mb-1">{order.billingAddress?.name}</p>
                  <p className="font-medium text-gray-600">{order.billingAddress?.address}</p>
                  <p className="font-medium text-gray-600">{order.billingAddress?.city}, {order.billingAddress?.zipCode}</p>
                  <div className="pt-2 mt-2 border-t border-gray-50">
                    <p className="text-gray-400 font-medium italic">{order.billingAddress?.email}</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="pt-8 bg-white rounded-2xl p-6 border border-gray-100 shadow-sm">
            {renderPagesPreview()}
          </div>

          {showFirebaseInfo && <OrderFirebaseInfoPanel order={order} />}
        </div>

        <div className="p-6 border-t border-gray-100 bg-white flex items-center justify-between gap-4">
          {onGoToEdit ? (
            <button
              onClick={onGoToEdit}
              className="flex items-center gap-2 px-6 py-3 border border-gray-300 hover:border-black text-gray-700 hover:text-black rounded-xl text-sm font-bold transition-all active:scale-95"
            >
              <Pencil className="w-4 h-4" />
              Volver a editar
            </button>
          ) : <div />}
          <button
            onClick={onClose}
            className="px-8 py-3 bg-gray-900 hover:bg-black text-white rounded-xl text-sm font-bold transition-all shadow-md hover:shadow-xl active:scale-95"
          >
            Cerrar Visor
          </button>
        </div>
      </div>
    </div>
  );
};

export default OrderDetailsModal;