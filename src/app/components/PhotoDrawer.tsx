import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Grid3x3, Images, Plus, X } from 'lucide-react';
import PhotoThumb from './PhotoThumb';
import { useLanguage } from '../context/LanguageContext';

/** Recorrido mínimo del puntero para que deje de ser un toque y pase a arrastre. */
const DRAG_THRESHOLD = 6;
/** Desde aquí la columna usa miniaturas más pequeñas: con cientos de fotos hay que ver más a la vez. */
const COMPACT_FROM = 40;
/** Desde aquí la tira del móvil ofrece «Ver todas» (cuadrícula). */
const GRID_FROM = 9;

/** Qué hay debajo del puntero: un marco de la página abierta, o nada. */
function slotAt(x: number, y: number, pageIndex: number): number | null {
  const el = document.elementFromPoint(x, y)?.closest('[data-photo-slot]') as HTMLElement | null;
  if (!el || Number(el.dataset.pageIndex) !== pageIndex) return null;
  const slot = Number(el.dataset.photoIndex);
  return Number.isInteger(slot) && slot >= 0 ? slot : null;
}

const SIDE_QUERY = '(min-width: 1024px)';

/** En pantallas anchas el cajón va al lado de la página; en las demás, debajo. */
export function useDrawerPlacement(): 'side' | 'bottom' {
  const [side, setSide] = useState(() => window.matchMedia(SIDE_QUERY).matches);
  useEffect(() => {
    const mql = window.matchMedia(SIDE_QUERY);
    const onChange = () => setSide(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return side ? 'side' : 'bottom';
}

interface PhotoDrawerProps {
  photos: string[];
  /** Página abierta en el editor: solo sus marcos reciben fotos. */
  pageIndex: number;
  open: boolean;
  onToggle: () => void;
  /** `side`: columna junto a la página (computador). `bottom`: tira bajo la página (móvil). */
  placement: 'side' | 'bottom';
  /** Hay un marco esperando foto: la próxima que se toque va ahí. */
  awaitingSlot: boolean;
  /** Se está arrastrando una foto de la página por encima del cajón. */
  isDropTarget: boolean;
  brokenUrls: Set<string>;
  /** Marco bajo la foto que se arrastra (para resaltarlo), o `null`. */
  onHoverSlot: (slotIndex: number | null) => void;
  onDropOnSlot: (drawerIndex: number, slotIndex: number) => void;
  /** Tocar (o pulsar Intro sobre) una foto: colocarla en el marco que toque. */
  onPick: (drawerIndex: number) => void;
  onRemove: (drawerIndex: number) => void;
  onAdd: () => void;
  addDisabled?: boolean;
  /** Dónde iba el usuario en el cajón: lo guarda el editor para no volver al principio en cada página. */
  scrollMemory: React.MutableRefObject<{ top: number; left: number; showAll: boolean }>;
  onPhotoError?: (url: string) => void;
}

/**
 * Cajón del lienzo en blanco: las fotos cargadas que aún no están en ninguna
 * página. Se arrastran a un marco o se tocan para colocarlas en el siguiente libre.
 *
 * En pantallas táctiles el cajón también se desplaza con el dedo: `touch-action`
 * deja al navegador el eje del cajón y el otro (hacia la página) es el arrastre.
 */
export default function PhotoDrawer({
  photos, pageIndex, open, onToggle, placement, awaitingSlot, isDropTarget, brokenUrls,
  onHoverSlot, onDropOnSlot, onPick, onRemove, onAdd, addDisabled, scrollMemory, onPhotoError,
}: PhotoDrawerProps) {
  const { t } = useLanguage();
  const side = placement === 'side';
  const [showAll, setShowAll] = useState(() => scrollMemory.current.showAll);
  const canShowAll = !side && photos.length >= GRID_FROM;
  /** La lista baja en vez de ir de lado: columna del computador o cuadrícula del móvil. */
  const vertical = side || (showAll && canShowAll);
  const [drag, setDrag] = useState<{ index: number; url: string } | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  /** El clic que el navegador lanza al soltar un arrastre no es un toque. */
  const skipClickRef = useRef(false);
  const stopDragRef = useRef<(() => void) | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Los manejadores del arrastre viven en `document`: leen siempre lo último.
  const latest = useRef({ pageIndex, onHoverSlot, onDropOnSlot });
  latest.current = { pageIndex, onHoverSlot, onDropOnSlot };

  // Si el cajón se cierra o cambia de sitio a mitad de un arrastre, no dejar nada colgado.
  useEffect(() => () => stopDragRef.current?.(), []);

  useEffect(() => { scrollMemory.current.showAll = showAll; }, [showAll, scrollMemory]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (vertical) el.scrollTop = scrollMemory.current.top;
    else el.scrollLeft = scrollMemory.current.left;
  }, [vertical, open, scrollMemory]);

  // En la tira horizontal, la rueda del ratón la recorre (passive:false para no mover la ventana).
  useEffect(() => {
    const el = listRef.current;
    if (!el || vertical) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [vertical, open, photos.length === 0]);

  const moveGhost = () => {
    const el = ghostRef.current;
    if (el) el.style.transform = `translate(${pointerRef.current.x}px, ${pointerRef.current.y}px) translate(-50%, -60%)`;
  };
  useLayoutEffect(moveGhost, [drag]);

  const startDrag = (index: number, e: React.PointerEvent) => {
    skipClickRef.current = false;
    if (e.button !== 0 || !e.isPrimary) return;
    stopDragRef.current?.();
    const { pointerId, clientX: startX, clientY: startY } = e;
    let active = false;

    const stop = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', stop);
      stopDragRef.current = null;
      if (active) {
        latest.current.onHoverSlot(null);
        setDrag(null);
        // El clic del arrastre llega justo después; sin esto, el siguiente Intro del teclado se ignoraba.
        window.setTimeout(() => { skipClickRef.current = false; }, 0);
      }
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
        active = true;
        skipClickRef.current = true;
        setDrag({ index, url: photos[index] });
      }
      pointerRef.current = { x: ev.clientX, y: ev.clientY };
      moveGhost();
      latest.current.onHoverSlot(slotAt(ev.clientX, ev.clientY, latest.current.pageIndex));
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const slot = active ? slotAt(ev.clientX, ev.clientY, latest.current.pageIndex) : null;
      // Primero se sueltan los listeners: si colocar la foto falla, no quedan vivos.
      stop();
      if (slot !== null) latest.current.onDropOnSlot(index, slot);
    };
    stopDragRef.current = stop;
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', stop);
  };

  const ToggleIcon = side ? (open ? ChevronRight : ChevronLeft) : (open ? ChevronDown : ChevronUp);

  // Columna plegada: una pestaña vertical.
  if (side && !open) {
    return (
      <button
        type="button"
        data-drawer-zone
        onClick={onToggle}
        aria-expanded={false}
        aria-label={t('organizer.drawerOpen')}
        className={`h-full w-12 rounded-2xl border-2 flex flex-col items-center justify-center gap-2 transition-colors ${isDropTarget ? 'border-black bg-gray-200' : 'border-gray-200 bg-gray-50 hover:border-black'}`}
      >
        <ToggleIcon className="w-4 h-4" />
        <Images className="w-5 h-5" />
        <span className="text-xs font-bold tabular-nums">{photos.length}</span>
      </button>
    );
  }

  return (
    <section
      data-drawer-zone
      aria-label={t('organizer.drawerTitle')}
      className={`min-w-0 flex flex-col rounded-2xl border-2 transition-colors ${side ? 'h-full' : ''} ${isDropTarget ? 'border-black bg-gray-200' : 'border-gray-200 bg-gray-50'}`}
    >
      <div className="flex items-center gap-2 px-3 py-1.5">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex-1 min-w-0 flex items-center gap-2 py-1 text-left">
          <Images className="w-4 h-4 shrink-0" />
          <span className="text-sm font-bold truncate">{t('organizer.drawerTitle')}</span>
          <span className="shrink-0 rounded-full bg-black text-white text-[11px] font-bold tabular-nums px-2 py-0.5">{photos.length}</span>
          <ToggleIcon className="w-4 h-4 shrink-0 text-gray-500" />
        </button>
        <button
          type="button"
          onClick={onAdd}
          disabled={addDisabled}
          className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-full border-2 border-gray-300 bg-white text-xs font-bold hover:border-black transition-colors disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" /> {t('organizer.drawerAdd')}
        </button>
      </div>

      {open && (
        <>
          <div className="flex items-center gap-2 px-3 pb-1.5">
            <p className={`flex-1 min-w-0 text-[11px] leading-snug ${awaitingSlot ? 'font-bold text-black' : 'text-gray-500'}`}>
              {isDropTarget ? t('organizer.drawerDropHere')
                : photos.length === 0 ? t('organizer.drawerEmpty')
                : awaitingSlot ? t('organizer.drawerPickForSlot')
                : vertical && !side ? t('organizer.drawerHintTap')
                : t('organizer.drawerHint')}
            </p>
            {canShowAll && (
              <button
                type="button"
                onClick={() => setShowAll(v => !v)}
                aria-pressed={showAll}
                className={`shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full border-2 text-xs font-bold transition-colors ${showAll ? 'border-black bg-black text-white' : 'border-gray-300 bg-white hover:border-black'}`}
              >
                <Grid3x3 className="w-3.5 h-3.5" /> {t('organizer.drawerShowAll')}
              </button>
            )}
          </div>
          {photos.length > 0 && (
            <div
              ref={listRef}
              onScroll={e => {
                if (vertical) scrollMemory.current.top = e.currentTarget.scrollTop;
                else scrollMemory.current.left = e.currentTarget.scrollLeft;
              }}
              className={side
                ? `flex-1 min-h-0 overflow-y-auto overscroll-contain grid auto-rows-min gap-2 px-3 pb-3 ${photos.length >= COMPACT_FROM ? 'grid-cols-3' : 'grid-cols-2'}`
                : vertical
                ? 'max-h-[38vh] overflow-y-auto overscroll-contain grid grid-cols-4 auto-rows-min gap-2 px-3 pb-2'
                : 'overflow-x-auto overscroll-contain flex gap-2 px-3 pb-2'}
            >
              {photos.map((url, i) => (
                <div
                  key={`${url}-${i}`}
                  className={`relative shrink-0 ${vertical ? 'aspect-square' : 'w-20 h-20'} ${drag?.index === i ? 'opacity-30' : ''}`}
                >
                  <button
                    type="button"
                    data-drawer-photo={i}
                    onPointerDown={e => startDrag(i, e)}
                    onClick={() => { if (!skipClickRef.current) onPick(i); skipClickRef.current = false; }}
                    onDragStart={e => e.preventDefault()}
                    onContextMenu={e => e.preventDefault()}
                    aria-label={t('organizer.drawerPlacePhoto', { number: i + 1 })}
                    style={{ touchAction: vertical ? 'pan-y' : 'pan-x', WebkitTouchCallout: 'none' }}
                    className="w-full h-full select-none rounded-lg overflow-hidden bg-gray-200 cursor-grab active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-black"
                  >
                    <PhotoThumb src={url} className="w-full h-full object-cover pointer-events-none" onError={() => onPhotoError?.(url)} />
                  </button>
                  {brokenUrls.has(url) && (
                    <span className="pointer-events-none absolute inset-0 rounded-lg bg-orange-100/90 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-orange-700">
                      <AlertCircle className="w-4 h-4" /> {t('organizer.drawerPhotoBroken')}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemove(i)}
                    aria-label={t('organizer.drawerRemovePhoto', { number: i + 1 })}
                    className="absolute top-0.5 right-0.5 p-1 rounded-full bg-black/60 text-white hover:bg-black"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* La foto que se lleva en la mano. Va en body: el backdrop-blur del modal descoloca lo fixed. */}
      {drag && createPortal(
        <div ref={ghostRef} className="fixed left-0 top-0 z-[190] pointer-events-none w-24 h-24 rounded-lg overflow-hidden shadow-2xl ring-2 ring-white" aria-hidden>
          <PhotoThumb src={drag.url} className="w-full h-full object-cover" />
        </div>,
        document.body,
      )}
    </section>
  );
}
