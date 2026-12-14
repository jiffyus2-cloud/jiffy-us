// ============================================================================
// Editor de página 2.0 — encuadre de todas las fotos a la vez
// ============================================================================
// Antes cada foto se encuadraba sola en CropModal, sin ver las demás, y cuadrar
// la alineación de varias fotos de una misma página era a ciegas. Aquí la
// página entera se muestra grande y cada foto se encuadra en su sitio:
//
//   · arrastrar una foto la mueve dentro de su marco; rueda o pellizco = zoom
//   · flechas del teclado afinan (Mayús = pasos grandes), + / − hacen zoom
//   · «Mover todas juntas» aplica el mismo gesto a todas las fotos de la página
//   · «Guías» dibuja una cuadrícula sobre toda la página para alinear
//   · deshacer, igualar zoom, centrar todas, y el editor detallado de siempre
//
// Mientras dura un gesto los cambios viven en un borrador local y solo se
// escriben en el álbum al soltar (o tras una pausa de la rueda / el teclado):
// así no se re-renderiza el organizador completo en cada píxel.
// ============================================================================

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize, ZoomIn, ZoomOut, RefreshCcw, RotateCcw, RotateCw, AlignCenterHorizontal, AlignCenterVertical,
  Link2, Grid3x3, Undo2, Trash2, Focus, Equal,
} from 'lucide-react';
import PreviewImageCropper from './PreviewImageCropper';
import { AlbumPageFrame } from './AlbumPageRender';
import type { AlbumPageSlot } from '../utils/albumPageData';
import { getInnerPageSizeCm } from '../utils/pageLayouts';
import {
  type Crop, type CropGeometry, MAX_ZOOM, DEFAULT_EDIT_CROP,
  normalizeCrop, panCrop, setCropZoom, scaleCropZoom, nudgeCrop, roundCrop, cropsEqual, minZoomFor, isValidGeometry,
} from '../utils/cropGestures';

type CropMap = Record<number, Required<Crop>>;

export type PageEditMode = 'arrange' | 'crop';

export interface PageCropWorkspaceProps {
  size: string;
  pageIndex: number;
  slots: AlbumPageSlot[];
  /** false en el modo «varias fotos»: los toques marcan fotos, no encuadran. */
  interactive: boolean;
  /**
   * Qué hace arrastrar una foto: `arrange` la cambia de lugar con otra (el
   * arrastre de siempre); `crop` mueve su encuadre y su zoom.
   */
  mode: PageEditMode;
  /** Escribe en el álbum los recortes cambiados (índice de foto → recorte). */
  onCommitCrops: (updates: Record<number, Required<Crop>>) => void;
  /** Arrastre para cambiar la foto de lugar (modo `arrange`). */
  onReorderDragStart: (photoIndex: number, e: React.PointerEvent) => void;
  dragFromIndex: number | null;
  dragToIndex: number | null;
  /** El arrastre está sobre la caneca (resaltarla). */
  dragOverTrash?: boolean;
  onPhotoError?: (url: string) => void;
  onPhotoRetry?: (url: string, photoIndex: number) => void;
  /** Marcos sin foto (texto o vacío): los pinta el organizador como antes. */
  renderNonPhotoSlot: (slot: AlbumPageSlot, index: number) => React.ReactNode;
  /** Capas extra encima de cada marco (marcado múltiple, número de baja resolución). */
  renderSlotExtras?: (slot: AlbumPageSlot, index: number) => React.ReactNode;
  /** Va justo debajo de la página, antes de la barra (p. ej. la zona para enviar a otra página). */
  belowCanvas?: React.ReactNode;
  /**
   * Opciones del modo «Diseño» (elementos, estilo, enviar fotos…): ocupan el
   * sitio de la barra de encuadre cuando el modo es `arrange`.
   */
  designBar?: React.ReactNode;
}

const COMMIT_DELAY_MS = 350;
const HISTORY_LIMIT = 50;
const WHEEL_SENSITIVITY = 0.0018;
const ZOOM_STEP = 1.15;
/** Alto mínimo de la página en pantalla: por debajo, mejor desplazarse. */
const MIN_CANVAS_H = 220;

type Gesture =
  | { kind: 'pan'; targets: number[]; start: CropMap; geoms: Record<number, CropGeometry>; startX: number; startY: number }
  | { kind: 'pinch'; targets: number[]; start: CropMap; geoms: Record<number, CropGeometry>; startDist: number };

const iconBase =
  'inline-flex items-center justify-center w-8 h-8 shrink-0 rounded-lg transition-colors disabled:opacity-35 disabled:pointer-events-none';
const iconBtn = `${iconBase} text-gray-700 hover:bg-gray-100`;
const iconBtnOn = `${iconBase} bg-black text-white hover:bg-gray-800`;
const textBtn =
  'inline-flex items-center gap-1 h-8 px-1.5 rounded-lg text-[11px] whitespace-nowrap font-semibold text-gray-700 hover:bg-gray-100 transition-colors disabled:opacity-35 disabled:pointer-events-none';

export default function PageCropWorkspace({
  size, pageIndex, slots, interactive, mode, onCommitCrops,
  onReorderDragStart, dragFromIndex, dragToIndex, dragOverTrash = false, onPhotoError, onPhotoRetry,
  renderNonPhotoSlot, renderSlotExtras, belowCanvas, designBar,
}: PageCropWorkspaceProps) {
  const photoIndexes = useMemo(
    () => slots.flatMap((s, i) => (s.photo ? [i] : [])),
    [slots],
  );
  const photoKey = slots.map(s => s.photo ?? '').join('|');

  const [selected, setSelected] = useState<number | null>(photoIndexes[0] ?? null);
  const [linked, setLinked] = useState(false);
  const [showGuides, setShowGuides] = useState(false);
  const [gesturing, setGesturing] = useState(false);
  const [draft, setDraft] = useState<CropMap>({});
  const [history, setHistory] = useState<CropMap[]>([]);
  const [selMinZoom, setSelMinZoom] = useState(0.2);

  // Si la foto marcada desaparece (se borró, cambió el diseño), marcar otra.
  useEffect(() => {
    if (selected === null || !slots[selected]?.photo) setSelected(photoIndexes[0] ?? null);
  }, [photoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const committedCrop = useCallback((i: number) => normalizeCrop(slots[i]?.crop), [slots]);
  const displayCrop = (i: number) => draft[i] ?? committedCrop(i);

  // Refs espejo para los manejadores de puntero/rueda (sin closures obsoletas).
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const linkedRef = useRef(linked);
  linkedRef.current = linked;
  // Encuadrar solo en el modo «crop» (y fuera del marcado de varias fotos).
  const cropping = interactive && mode === 'crop';
  const interactiveRef = useRef(cropping);
  interactiveRef.current = cropping;
  const photoIndexesRef = useRef(photoIndexes);
  photoIndexesRef.current = photoIndexes;
  const onCommitRef = useRef(onCommitCrops);
  onCommitRef.current = onCommitCrops;

  const slotEls = useRef(new Map<number, HTMLDivElement>());
  const canvasRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<Gesture | null>(null);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const currentCrop = (i: number): Required<Crop> =>
    draftRef.current[i] ?? normalizeCrop(slotsRef.current[i]?.crop);

  /** Marco en pantalla + tamaño natural de la foto ya cargada en él. */
  const getGeom = (i: number): CropGeometry | null => {
    const el = slotEls.current.get(i);
    const img = el?.querySelector('img');
    if (!el || !img) return null;
    const g = { frameW: el.offsetWidth, frameH: el.offsetHeight, imgW: img.naturalWidth, imgH: img.naturalHeight };
    return isValidGeometry(g) ? g : null;
  };

  const targetsFor = (i: number | null): number[] =>
    linkedRef.current ? photoIndexesRef.current : i !== null ? [i] : [];

  // ── Guardar ───────────────────────────────────────────────────────────────
  const commitWith = useCallback((extra: CropMap) => {
    if (commitTimer.current) { clearTimeout(commitTimer.current); commitTimer.current = null; }
    const merged: CropMap = { ...draftRef.current, ...extra };
    const changes: Record<number, Required<Crop>> = {};
    for (const [k, crop] of Object.entries(merged)) {
      const i = Number(k);
      if (!cropsEqual(crop, slotsRef.current[i]?.crop)) changes[i] = roundCrop(crop);
    }
    if (Object.keys(changes).length > 0) {
      const before: CropMap = {};
      for (const i of photoIndexesRef.current) before[i] = normalizeCrop(slotsRef.current[i]?.crop);
      setHistory(h => [...h.slice(-(HISTORY_LIMIT - 1)), before]);
      onCommitRef.current(changes);
    }
    draftRef.current = {};
    setDraft({});
  }, []);

  const commitNow = useCallback(() => commitWith({}), [commitWith]);

  const scheduleCommit = () => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = setTimeout(() => commitWith({}), COMMIT_DELAY_MS);
  };

  const updateDraft = (next: CropMap) => {
    draftRef.current = { ...draftRef.current, ...next };
    setDraft(draftRef.current);
  };

  // Al salir (cerrar el editor, cambiar de página) no perder lo último.
  useEffect(() => () => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    if (Object.keys(draftRef.current).length > 0) {
      const changes: Record<number, Required<Crop>> = {};
      for (const [k, crop] of Object.entries(draftRef.current)) {
        if (!cropsEqual(crop, slotsRef.current[Number(k)]?.crop)) changes[Number(k)] = roundCrop(crop);
      }
      if (Object.keys(changes).length > 0) onCommitRef.current(changes);
    }
  }, []);

  const hasDraft = Object.keys(draft).length > 0;

  const undo = () => {
    // Un ajuste aún sin guardar (pausa de la rueda/teclado) se deshace soltándolo.
    if (Object.keys(draftRef.current).length > 0) {
      if (commitTimer.current) { clearTimeout(commitTimer.current); commitTimer.current = null; }
      draftRef.current = {};
      setDraft({});
      return;
    }
    const prev = history[history.length - 1];
    if (!prev) return;
    const changes: Record<number, Required<Crop>> = {};
    for (const [k, crop] of Object.entries(prev)) changes[Number(k)] = roundCrop(crop);
    onCommitRef.current(changes);
    setHistory(h => h.slice(0, -1));
  };

  // ── Zoom mínimo de la foto marcada (cuando su imagen ya cargó) ─────────────
  useEffect(() => {
    let raf = 0;
    let tries = 0;
    const tick = () => {
      const g = selected !== null ? getGeom(selected) : null;
      if (g) setSelMinZoom(minZoomFor(g));
      else if (tries++ < 180) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [selected, photoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Tamaño de la página en pantalla: tan grande como quepa a lo alto ───────
  const { wCm, hCm } = getInnerPageSizeCm(size);
  const pageAspect = wCm / hCm;
  const [canvasW, setCanvasW] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    // La ventana que contiene el editor (marcada con data-crop-fit-root): la
    // página toma el alto que dejan libre la cabecera, el menú de diseño, la
    // zona de envío, la barra y el pie, para que todo quepa sin desplazarse.
    const root = el.closest('[data-crop-fit-root]') as HTMLElement | null;
    const compute = () => {
      const availW = el.clientWidth;
      let maxH = Math.max(MIN_CANVAS_H, window.innerHeight - 450);
      if (root) {
        const box = root.parentElement;
        let boxInner = window.innerHeight;
        if (box) {
          const cs = getComputedStyle(box);
          boxInner = box.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
        }
        const avail = Math.min(window.innerHeight * 0.97, boxInner);
        const canvasH = canvasRef.current?.offsetHeight ?? 0;
        const others = root.scrollHeight - canvasH; // todo lo que no es la página
        const fit = Math.floor(avail - others - 2);
        // Si ni encogiendo la página cabe todo (p. ej. con el menú de diseño
        // abierto en el móvil), no encogerla: mejor desplazarse.
        maxH = fit >= MIN_CANVAS_H ? fit : Infinity;
      }
      return Math.floor(Math.min(availW, maxH * pageAspect, 760));
    };
    // El ancho se pone directo en el DOM y se vuelve a medir en el acto: lo que
    // rodea a la página depende de su tamaño, así que se itera hasta que quede
    // quieto ANTES de pintar (si se esperaba al render de React, se veía un
    // cuadro con un ancho y el siguiente con otro: el «salto» al abrir).
    // Crecer 1–2 px no vale la pena y era lo que hacía oscilar N ↔ N+1 sin fin
    // (la imagen «vibraba»): solo se crece si es por más que eso.
    let lastW: number | null = null;
    const apply = (w: number) => {
      lastW = w;
      if (canvasRef.current) canvasRef.current.style.width = `${w}px`;
    };
    const settles = (from: number, to: number) => to === from || (to > from && to - from <= 2);
    const update = () => {
      let w = compute();
      if (lastW !== null && settles(lastW, w)) return;
      for (let k = 0; k < 4; k++) {
        apply(w);
        const next = compute();
        if (settles(w, next)) break;
        w = next;
      }
      const final = lastW;
      setCanvasW(prev => (prev === final ? prev : final));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    // Si cambia lo de alrededor (se abre el menú de diseño, el modo «varias
    // fotos»…), volver a medir.
    if (root) Array.from(root.children).forEach(c => ro.observe(c));
    window.addEventListener('resize', update);
    return () => { ro.disconnect(); window.removeEventListener('resize', update); };
  }, [pageAspect]);

  // ── Gestos: arrastrar / pellizcar ─────────────────────────────────────────
  const startGestureFromPointers = (targets: number[]) => {
    const start: CropMap = {};
    const geoms: Record<number, CropGeometry> = {};
    for (const t of targets) {
      const g = getGeom(t);
      if (!g) continue;
      geoms[t] = g;
      start[t] = currentCrop(t);
    }
    const pts = Array.from(pointers.current.values());
    if (pts.length >= 2) {
      gestureRef.current = {
        kind: 'pinch', targets, start, geoms,
        startDist: Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
      };
    } else if (pts.length === 1) {
      gestureRef.current = { kind: 'pan', targets, start, geoms, startX: pts[0].x, startY: pts[0].y };
    } else {
      gestureRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!interactive) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-crop-tool]')) return; // botones sobre la foto
    const slotEl = target.closest('[data-crop-slot]') as HTMLElement | null;

    // Modo «ordenar»: arrastrar la foto la cambia de lugar con otra.
    if (mode === 'arrange') {
      if (!slotEl) return;
      const i = Number(slotEl.dataset.cropSlot);
      setSelected(i);
      selectedRef.current = i;
      onReorderDragStart(i, e);
      return;
    }

    // Un puntero «primario» nuevo (ratón, o el primer dedo) significa que no
    // queda ningún otro apoyado: si alguno quedó colgado (se soltó fuera, el
    // navegador no avisó), se olvida en vez de bloquear los arrastres siguientes.
    if (e.isPrimary && pointers.current.size > 0) {
      if (Object.keys(draftRef.current).length > 0) commitNow();
      pointers.current.clear();
      gestureRef.current = null;
    }

    if (pointers.current.size === 0) {
      if (!slotEl) return;
      const i = Number(slotEl.dataset.cropSlot);
      setSelected(i);
      selectedRef.current = i;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      startGestureFromPointers(targetsFor(i));
      setGesturing(true);
    } else if (gestureRef.current) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      startGestureFromPointers(gestureRef.current.targets);
    } else {
      return;
    }
    e.preventDefault();
    canvasRef.current?.focus({ preventScroll: true });
    try { canvasRef.current?.setPointerCapture(e.pointerId); } catch { /* no crítico */ }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gestureRef.current;
    if (!g) return;
    const next: CropMap = {};
    if (g.kind === 'pan') {
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      for (const t of Object.keys(g.start).map(Number)) next[t] = panCrop(g.start[t], dx, dy, g.geoms[t]);
    } else {
      const pts = Array.from(pointers.current.values());
      if (pts.length < 2) return;
      const ratio = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) / g.startDist;
      for (const t of Object.keys(g.start).map(Number)) next[t] = scaleCropZoom(g.start[t], ratio, g.geoms[t]);
    }
    updateDraft(next);
  };

  const endPointer = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (pointers.current.size > 0 && g) {
      // Volver a anclar al dedo que queda para que la foto no salte.
      startGestureFromPointers(g.targets);
      return;
    }
    gestureRef.current = null;
    setGesturing(false);
    commitNow();
  };

  // ── Rueda del ratón = zoom (necesita passive:false para no desplazar) ──────
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!interactiveRef.current) return;
      const slotEl = (e.target as HTMLElement).closest('[data-crop-slot]') as HTMLElement | null;
      if (!slotEl) return;
      e.preventDefault();
      const i = Number(slotEl.dataset.cropSlot);
      setSelected(i);
      selectedRef.current = i;
      const factor = Math.exp(-e.deltaY * WHEEL_SENSITIVITY);
      const next: CropMap = {};
      for (const t of targetsFor(i)) next[t] = scaleCropZoom(currentCrop(t), factor, getGeom(t));
      updateDraft(next);
      scheduleCommit();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }); // se re-engancha cada render: usa refs, es barato

  // ── Teclado: flechas afinan, + / − zoom ───────────────────────────────────
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!cropping || selected === null) return;
    const step = e.shiftKey ? 5 : 0.5;
    let fn: ((c: Required<Crop>, g: CropGeometry | null) => Required<Crop>) | null = null;
    switch (e.key) {
      case 'ArrowLeft': fn = c => nudgeCrop(c, step, 0); break;   // la foto va a la izquierda
      case 'ArrowRight': fn = c => nudgeCrop(c, -step, 0); break;
      case 'ArrowUp': fn = c => nudgeCrop(c, 0, step); break;
      case 'ArrowDown': fn = c => nudgeCrop(c, 0, -step); break;
      case '+': case '=': fn = (c, g) => scaleCropZoom(c, 1.05, g); break;
      case '-': case '_': fn = (c, g) => scaleCropZoom(c, 1 / 1.05, g); break;
      default: return;
    }
    e.preventDefault();
    const next: CropMap = {};
    for (const t of targetsFor(selected)) next[t] = fn(currentCrop(t), getGeom(t));
    updateDraft(next);
    scheduleCommit();
  };

  // ── Acciones de la barra ──────────────────────────────────────────────────
  const applyNow = (fn: (c: Required<Crop>, g: CropGeometry | null, i: number) => Required<Crop>, targets = targetsFor(selected)) => {
    const next: CropMap = {};
    for (const t of targets) next[t] = fn(currentCrop(t), getGeom(t), t);
    commitWith(next);
  };

  const selCrop = selected !== null ? displayCrop(selected) : null;

  // ── Slider de zoom: escala logarítmica (cada tramo del recorrido es el mismo
  // «salto» de zoom). Mientras se arrastra va como borrador; al soltar se
  // guarda una sola entrada de deshacer. Con «Todas juntas» las demás fotos
  // se escalan en la misma proporción, igual que con la rueda o el pellizco.
  const sliderMin = Math.log(Math.min(selMinZoom, 1));
  const sliderMax = Math.log(MAX_ZOOM);
  const slideZoom = (logZ: number) => {
    if (selected === null) return;
    const base = currentCrop(selected);
    const target = setCropZoom(base, Math.exp(logZ), getGeom(selected));
    const ratio = target.zoom / base.zoom;
    const next: CropMap = {};
    for (const t of targetsFor(selected)) {
      next[t] = t === selected ? target : scaleCropZoom(currentCrop(t), ratio, getGeom(t));
    }
    updateDraft(next);
    scheduleCommit();
  };

  // ── Slider de rotación: −180° a 180°, se «imanta» a 0° y ±90° cerca de ellos.
  // Mueve todas las fotos afectadas el mismo número de grados.
  const normDeg = (r: number) => { const n = ((r + 180) % 360 + 360) % 360 - 180; return n === -180 ? 180 : n; };
  const slideRotation = (deg: number) => {
    if (selected === null) return;
    let target = deg;
    for (const snap of [-180, -90, 0, 90, 180]) if (Math.abs(deg - snap) <= 2) target = snap;
    const delta = target - normDeg(currentCrop(selected).rotation);
    if (delta === 0) return;
    const next: CropMap = {};
    for (const t of targetsFor(selected)) { const c = currentCrop(t); next[t] = { ...c, rotation: c.rotation + delta }; }
    updateDraft(next);
    scheduleCommit();
  };

  const selIsModified = selected !== null && targetsFor(selected).some(t => !cropsEqual(displayCrop(t), DEFAULT_EDIT_CROP));

  const hasPhotos = photoIndexes.length > 0;
  const multi = photoIndexes.length > 1;
  const noSel = selected === null;

  // ── Barra: si las acciones de la derecha no caben junto a los iconos y bajan
  // de línea, «Restablecer» queda solo con su icono. Se decide con el ancho que
  // ocuparían CON la palabra (guardado al medirla), para no oscilar: al quitarla
  // el bloque se estrecha y podría volver a caber.
  const toolRowRef = useRef<HTMLDivElement>(null);
  const toolIconsRef = useRef<HTMLDivElement>(null);
  const toolActionsRef = useRef<HTMLDivElement>(null);
  const resetLabelWidths = useRef<Record<string, number>>({});
  const [compactActions, setCompactActions] = useState(false);
  const resetLabel = linked && multi ? 'Restablecer todas' : 'Restablecer';
  useLayoutEffect(() => {
    const row = toolRowRef.current;
    const icons = toolIconsRef.current;
    const actions = toolActionsRef.current;
    if (!row || !icons || !actions) return;
    const check = () => {
      const labelEl = actions.querySelector('[data-reset-label]') as HTMLElement | null;
      if (labelEl) resetLabelWidths.current[resetLabel] = labelEl.offsetWidth;
      const kids = Array.from(actions.children) as HTMLElement[];
      let actionsW = kids.reduce((w, k) => w + k.offsetWidth, 0) + Math.max(0, kids.length - 1) * 2;
      if (!labelEl) actionsW += (resetLabelWidths.current[resetLabel] ?? 70) + 4;
      const fits = icons.offsetWidth + 8 + actionsW <= row.clientWidth;
      setCompactActions(prev => (prev === !fits ? prev : !fits));
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(row);
    return () => ro.disconnect();
  }, [hasPhotos, multi, resetLabel, compactActions]);

  return (
    <div className="w-full flex flex-col gap-2">
      {/* ── LIENZO: la página grande, cada foto se encuadra en su sitio ── */}
      <div ref={measureRef} className="w-full flex justify-center">
        <div
          ref={canvasRef}
          tabIndex={0}
          data-page-crop-canvas={pageIndex}
          aria-label={`Página ${pageIndex + 1}: arrastra cada foto para encuadrarla`}
          className="relative outline-none focus-visible:ring-2 focus-visible:ring-black/30 rounded-sm"
          style={{ width: canvasW ? `${canvasW}px` : '100%' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onKeyDown={handleKeyDown}
        >
          <AlbumPageFrame size={size} className="shadow-lg border-gray-200 relative">
            <div className="relative w-full h-full">
              {slots.map((slot, i) => {
                const isSel = interactive && selected === i;
                const inScope = cropping && (linked ? !!slot.photo : isSel);
                const isDragging = dragFromIndex === i;
                const isDragTarget = dragToIndex === i && dragFromIndex !== i;
                return (
                  <div
                    key={i}
                    className="absolute"
                    style={{ left: `${slot.rect.x}%`, top: `${slot.rect.y}%`, width: `${slot.rect.w}%`, height: `${slot.rect.h}%` }}
                  >
                    {slot.photo ? (
                      <div
                        ref={el => { if (el) slotEls.current.set(i, el); else slotEls.current.delete(i); }}
                        data-photo-slot
                        data-page-index={pageIndex}
                        data-photo-index={i}
                        data-crop-slot={i}
                        className={`relative w-full h-full bg-white transition-opacity ${isDragging ? 'opacity-40' : ''} ${cropping ? 'crop-gap-blink' : ''}`}
                        style={interactive ? { touchAction: 'none', userSelect: 'none', cursor: mode === 'arrange' ? 'move' : gesturing && isSel ? 'grabbing' : 'grab' } : undefined}
                      >
                        <PreviewImageCropper
                          src={slot.photo}
                          position={displayCrop(i)}
                          onError={onPhotoError}
                          onRetry={onPhotoRetry ? url => onPhotoRetry(url, i) : undefined}
                        />
                        {/* Marco de selección (por dentro, para no tapar la foto vecina) */}
                        <div
                          className={`pointer-events-none absolute inset-0 z-10 transition-shadow ${
                            isDragTarget ? 'shadow-[inset_0_0_0_3px_#000]'
                              : isSel ? 'shadow-[inset_0_0_0_3px_#2563eb]'
                              : inScope ? 'shadow-[inset_0_0_0_2px_rgba(37,99,235,0.6)]'
                              : ''
                          }`}
                        />
                      </div>
                    ) : (
                      renderNonPhotoSlot(slot, i)
                    )}
                    {renderSlotExtras?.(slot, i)}
                  </div>
                );
              })}
            </div>

            {/* Guías sobre TODA la página: lo que permite cuadrar fotos vecinas */}
            {(showGuides || gesturing) && hasPhotos && (
              <div className="pointer-events-none absolute inset-0 z-[25]" aria-hidden>
                {[1, 2, 3, 4, 5].map(n => (
                  <React.Fragment key={n}>
                    <div
                      className={`absolute left-0 right-0 border-t ${n === 3 ? 'border-blue-500/70' : 'border-white/70'}`}
                      style={{ top: `${(n * 100) / 6}%`, boxShadow: '0 0 0 0.5px rgba(0,0,0,0.25)' }}
                    />
                    <div
                      className={`absolute top-0 bottom-0 border-l ${n === 3 ? 'border-blue-500/70' : 'border-white/70'}`}
                      style={{ left: `${(n * 100) / 6}%`, boxShadow: '0 0 0 0.5px rgba(0,0,0,0.25)' }}
                    />
                  </React.Fragment>
                ))}
              </div>
            )}
          </AlbumPageFrame>
        </div>
      </div>

      {/* Lo que va pegado a la página (el selector Diseño / Encuadrar…) */}
      {belowCanvas}

      {/* ── BARRA CONTEXTUAL ── Las dos barras (Diseño y Encuadrar) ocupan la
          misma celda y solo se ve la del modo activo: el hueco mide siempre lo
          que la más alta, así la página no cambia de tamaño al pasar de un modo
          al otro. La oculta queda invisible: ni se ve, ni se toca, ni se lee. */}
      {interactive && (designBar || hasPhotos) && (
      <div className="w-full max-w-xl mx-auto grid grid-cols-1 [&>*]:col-start-1 [&>*]:row-start-1 [&>*]:min-w-0">
      {designBar && (
        <div
          className={`rounded-xl border border-gray-200 bg-white px-3 py-2 shadow-sm ${mode === 'arrange' ? '' : 'invisible [&_*]:!transition-none'}`}
          aria-hidden={mode !== 'arrange'}
        >
          {designBar}
        </div>
      )}

      {/* Encuadrar: el fondo blanco del marco (lo que la foto NO cubre) titila
          en azul suave para que se vean las zonas expuestas. Solo se ve
          donde la foto deja hueco; respeta «reducir movimiento». */}
      {cropping && (
        <style>{`
          @keyframes cropGapBlink { 0%, 100% { background-color: #ffffff; } 50% { background-color: #bfdbfe; } }
          .crop-gap-blink, .crop-gap-blink [data-image-cropper] { animation: cropGapBlink 1.6s ease-in-out infinite; }
          @media (prefers-reduced-motion: reduce) {
            .crop-gap-blink, .crop-gap-blink [data-image-cropper] { animation: none; background-color: #dbeafe; }
          }
        `}</style>
      )}

      {/* Caneca: SOLO mientras se arrastra una foto o un texto en el modo Diseño aparece
          (fundido) encima de la barra; soltar ahí la borra, con el modal de
          confirmación de siempre. Sin arrastre no se ve ni recibe el puntero. */}
      {mode === 'arrange' && (() => {
        const draggingItem = dragFromIndex !== null && !!(slots[dragFromIndex]?.photo || slots[dragFromIndex]?.text);
        return (
          <div
            data-trash-zone={draggingItem ? 'true' : undefined}
            aria-hidden={!draggingItem}
            className={`relative z-10 flex items-center justify-center gap-2 rounded-xl border-2 border-dashed text-xs font-bold uppercase tracking-wide transition-[opacity,background-color,color,border-color] duration-200 ${
              draggingItem ? 'opacity-100' : 'opacity-0 pointer-events-none'
            } ${
              dragOverTrash ? 'border-red-600 bg-red-500 text-white' : 'border-red-300 bg-red-50 text-red-500'
            }`}
          >
            <Trash2 className={`w-6 h-6 transition-transform duration-200 ${dragOverTrash ? 'scale-125' : ''}`} />
            {dragOverTrash ? 'Suelta para eliminar' : 'Arrastra aquí para eliminar'}
          </div>
        );
      })()}

      {hasPhotos && (
        <div
          className={`rounded-xl border border-gray-200 bg-white px-2 py-1.5 shadow-sm ${cropping ? '' : 'invisible [&_*]:!transition-none'}`}
          aria-hidden={!cropping}
        >
          {/* Fila 1: a qué fotos se aplica + deshacer / guías */}
          <div className="flex items-center gap-1">
            {multi ? (
              <div className="inline-flex rounded-lg bg-gray-100 p-0.5 text-[11px] font-bold" role="group" aria-label="A qué fotos se aplica el ajuste">
                <button
                  type="button"
                  onClick={() => setLinked(false)}
                  aria-pressed={!linked}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${!linked ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                  title="Los ajustes se aplican solo a la foto marcada"
                >
                  {selected !== null ? `Foto ${photoIndexes.indexOf(selected) + 1}/${photoIndexes.length}` : 'Una foto'}
                </button>
                <button
                  type="button"
                  onClick={() => setLinked(true)}
                  aria-pressed={linked}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${linked ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                  title="El mismo arrastre, zoom y giro se aplica a todas las fotos de la página"
                >
                  <Link2 className="w-3.5 h-3.5" /> Todas juntas
                </button>
              </div>
            ) : (
              <span className="px-1.5 text-[11px] font-bold uppercase tracking-widest text-gray-500">Encuadre</span>
            )}
            <span className="flex-1" />
            <button
              type="button"
              onClick={undo}
              disabled={history.length === 0 && !hasDraft}
              className={iconBtn}
              title="Deshacer el último ajuste de encuadre"
              aria-label="Deshacer"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowGuides(v => !v)}
              aria-pressed={showGuides}
              className={showGuides ? iconBtnOn : iconBtn}
              title="Guías: cuadrícula sobre toda la página para alinear las fotos"
              aria-label="Guías"
            >
              <Grid3x3 className="w-4 h-4" />
            </button>
          </div>

          {/* Fila 2: a la izquierda los iconos (zoom, giro, centrado); a la
              derecha restablecer y las acciones sobre toda la página. Si no
              caben en una línea, el bloque de la derecha baja entero a la
              siguiente, alineado a la derecha: nunca se solapan. */}
          <div ref={toolRowRef} className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div ref={toolIconsRef} className="flex items-center gap-0.5">
              <button
                type="button"
                disabled={noSel || (selCrop !== null && selCrop.zoom <= selMinZoom + 0.001)}
                onClick={() => applyNow((c, g) => scaleCropZoom(c, 1 / ZOOM_STEP, g))}
                className={iconBtn}
                title="Alejar (menos zoom)"
                aria-label="Alejar"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={noSel || (selCrop !== null && selCrop.zoom >= MAX_ZOOM - 0.001)}
                onClick={() => applyNow((c, g) => scaleCropZoom(c, ZOOM_STEP, g))}
                className={iconBtn}
                title="Acercar (más zoom)"
                aria-label="Acercar"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={noSel}
                onClick={() => applyNow((c, g) => ({ ...setCropZoom(c, g ? minZoomFor(g) : c.zoom, g), x: 50, y: 50 }))}
                className={iconBtn}
                title="Foto completa y centrada (puede dejar partes en blanco)"
                aria-label="Foto completa"
              >
                <Maximize className="w-4 h-4" />
              </button>
              <span className="mx-0.5 h-5 w-px bg-gray-200" aria-hidden />
              <button type="button" disabled={noSel} onClick={() => applyNow(c => ({ ...c, rotation: c.rotation - 90 }))} className={iconBtn} title="Rotar 90º a la izquierda" aria-label="Rotar 90º a la izquierda">
                <RotateCcw className="w-4 h-4" />
              </button>
              <button type="button" disabled={noSel} onClick={() => applyNow(c => ({ ...c, rotation: c.rotation + 90 }))} className={iconBtn} title="Rotar 90º a la derecha" aria-label="Rotar 90º a la derecha">
                <RotateCw className="w-4 h-4" />
              </button>
              <span className="mx-0.5 h-5 w-px bg-gray-200" aria-hidden />
              <button type="button" disabled={noSel} onClick={() => applyNow(c => ({ ...c, x: 50 }))} className={iconBtn} title="Centrar horizontalmente" aria-label="Centrar horizontalmente">
                <AlignCenterVertical className="w-4 h-4" />
              </button>
              <button type="button" disabled={noSel} onClick={() => applyNow(c => ({ ...c, y: 50 }))} className={iconBtn} title="Centrar verticalmente" aria-label="Centrar verticalmente">
                <AlignCenterHorizontal className="w-4 h-4" />
              </button>
            </div>
            <div ref={toolActionsRef} className="ml-auto flex flex-wrap items-center justify-end gap-0.5">
              <button
                type="button"
                disabled={noSel || !selIsModified}
                onClick={() => applyNow(() => ({ ...DEFAULT_EDIT_CROP }))}
                className={textBtn}
                aria-label={resetLabel}
                title={linked && multi
                  ? 'Devolver todas las fotos a su posición original: centradas, sin zoom ni giro'
                  : 'Devolver la foto a su posición original: centrada, sin zoom ni giro'}
              >
                <RefreshCcw className="w-3.5 h-3.5" />
                {!compactActions && <span data-reset-label>{resetLabel}</span>}
              </button>
              {multi && (
                <>
                  <span className="mx-0.5 h-5 w-px bg-gray-200" aria-hidden />
                  <button
                    type="button"
                    disabled={noSel}
                    onClick={() => {
                      if (selected === null) return;
                      const z = currentCrop(selected).zoom;
                      applyNow((c, g) => setCropZoom(c, z, g), photoIndexes);
                    }}
                    className={textBtn}
                    title="Dar a todas las fotos el mismo zoom que la foto marcada"
                  >
                    <Equal className="w-3.5 h-3.5" /> Igualar zoom
                  </button>
                  <button
                    type="button"
                    onClick={() => applyNow(c => ({ ...c, x: 50, y: 50 }), photoIndexes)}
                    className={textBtn}
                    title="Centrar todas las fotos de la página"
                  >
                    <Focus className="w-3.5 h-3.5" /> Centrar todas
                  </button>
                </>
              )}
            </div>
          </div>
          {/* Fila 3: slider de zoom */}
          <div className="mt-1 flex items-center gap-2 px-1">
            <ZoomOut className="w-3.5 h-3.5 shrink-0 text-gray-400" aria-hidden />
            <input
              type="range"
              min={sliderMin}
              max={sliderMax}
              step={0.001}
              value={selCrop ? Math.log(Math.max(selCrop.zoom, Math.exp(sliderMin))) : 0}
              disabled={noSel}
              onChange={e => slideZoom(Number(e.target.value))}
              onPointerUp={commitNow}
              onKeyUp={commitNow}
              onBlur={commitNow}
              className="flex-1 min-w-0 h-1.5 cursor-pointer accent-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Zoom"
              aria-valuetext={selCrop ? `${Math.round(selCrop.zoom * 100)} %` : undefined}
            />
            <ZoomIn className="w-3.5 h-3.5 shrink-0 text-gray-400" aria-hidden />
            <span className="w-10 shrink-0 text-right text-[11px] font-bold tabular-nums text-gray-600">
              {selCrop ? `${Math.round(selCrop.zoom * 100)}%` : '—'}
            </span>
          </div>
          {/* Fila 4: slider de rotación */}
          <div className="mt-1 flex items-center gap-2 px-1">
            <RotateCcw className="w-3.5 h-3.5 shrink-0 text-gray-400" aria-hidden />
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={selCrop ? Math.round(normDeg(selCrop.rotation)) : 0}
              disabled={noSel}
              onChange={e => slideRotation(Number(e.target.value))}
              onPointerUp={commitNow}
              onKeyUp={commitNow}
              onBlur={commitNow}
              className="flex-1 min-w-0 h-1.5 cursor-pointer accent-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Rotación"
              aria-valuetext={selCrop ? `${Math.round(normDeg(selCrop.rotation))} grados` : undefined}
            />
            <RotateCw className="w-3.5 h-3.5 shrink-0 text-gray-400" aria-hidden />
            <span className="w-10 shrink-0 text-right text-[11px] font-bold tabular-nums text-gray-600">
              {selCrop ? `${Math.round(normDeg(selCrop.rotation))}°` : '—'}
            </span>
          </div>
          <p className="mt-0.5 px-1 text-[10px] leading-snug text-gray-400 truncate">
            Arrastra para encuadrar · pellizca o usa la rueda para el zoom · flechas para afinar
          </p>
        </div>
      )}
      </div>
      )}
    </div>
  );
}
