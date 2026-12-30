import { useState, useRef, useEffect, useCallback, useMemo, Fragment } from 'react';
import { convertPhotoFile, PHOTO_ACCEPT, PHOTO_EXT_ACCEPT } from '../utils/imageUtils';
import { currentCloudPlatform } from '../utils/deviceCloud';
import { isGooglePhotosEnabled } from '../utils/googlePhotosPicker';
import { usePhotoSource } from '../hooks/usePhotoSource';
import {
  savePendingPhotos,
  loadPendingPhotos,
  clearPendingPhotos,
  purgeExpiredPendingPhotos,
  findPendingPhotoBySignature,
} from '../utils/photoStore';
import { registerPhotoSignature, signatureForUrl } from '../utils/uploadLedger';
import { onPhotoLoaded, reloadFailedPhotos } from '../utils/photoReload';
import {
  fromPropsToAlbumState,
  fromAlbumStateToProps,
  swapPhotosOnPage as albumSwapPhotosOnPage,
  swapPages as albumSwapPages,
  movePagesToIndex as albumMovePagesToIndex,
  insertBlankPages as albumInsertBlankPages,
  movePhotoToPage as albumMovePhotoToPage,
  movePhotosToPage as albumMovePhotosToPage,
  photoRoomOnPage,
  swapPhotosBetweenPages as albumSwapPhotosBetweenPages,
  rippleShift as albumRippleShift,
  pullShift as albumPullShift,
  deleteOverflow as albumDeleteOverflow,
  moveOverflowToPage as albumMoveOverflowToPage,
  deletePages as albumDeletePages,
  compactPage as albumCompactPage,
  occupiedSlotCount,
  analyzeConfigChange,
  distributePhotosAcrossPages,
  redistributeAlbum,
  migrateAlbumToConfig,
  replacePhotoUrl,
  appendPhotosAsNewPages,
  appendPageBounds,
  suggestAppendPages,
  canAppendPhotos,
  emptySlotIndexes,
  fillEmptySlots,
  type AlbumState,
  type AlbumConfig,
  type AlbumOpResult,
  type AlbumWarning,
  type DistributableItem,
} from '../utils/albumStateUtils';
import {
  FONT_SIZES,
  getMaxCharsForFontSize,
  getEffectiveFontSize,
  clampTextForMode,
  textFitsForMode,
  MAX_SHRINK_CHARS,
  MIN_FONT_SIZE,
  measureTextFill,
  type TextOverflowMode,
} from '../utils/textOverflowUtils';
import { normalizeMarks, MARK_BOLD, MARK_ITALIC } from '../utils/textMarks';
import { StyledTextEditor, StyledTextRuns, type StyledTextEditorHandle } from './StyledTextEditor';
import { RichText } from './ui/RichText';
import {
  Upload, X, Plus, Trash2,
  Image as ImageIcon, Grid3x3, Edit3, HelpCircle,
  Layers, Type, ALargeSmall, Settings, Pencil, Crop as CropIcon,
  AlertCircle, Loader2, Cloud, AlignLeft, AlignCenter, AlignRight, AlignJustify, Shuffle, Bold, Italic,
  ArrowLeftRight, Info, ListChecks, Check, ChevronLeft, ChevronRight, LayoutGrid,
} from 'lucide-react';
import {
  getAllowedPhotosPerPage,
  getPageSlots,
  getPageVariants,
  getSelectedVariantId,
  getPageAspectRatioCss,
  type PageVariantId,
} from '../utils/pageLayouts';
import { getAlbumPageSlots, getPageSlotCount } from '../utils/albumPageData';
import { AlbumFillerPage, AlbumPageFrame, AlbumPageSlots } from './AlbumPageRender';
import { sortPhotosBySelection } from '../utils/photoOrdering';
import {
  variantForAlbumSize,
  checkFeasibility,
  nearestFeasiblePages,
  maxPhotosFor,
  buildDistributionPlan,
  recommendPageCount,
  nonCorePagesOf,
  VARIANT_SIZES,
  type FeasibilityResult,
} from '../utils/pageDistribution';
import { Album } from '../types/products';
import { useLanguage } from '../context/LanguageContext';
import { useStoreConfig } from '../context/StoreConfigContext';
import { getAlbumPrice } from '../utils/albumPricing';
import type { CustomizationOptions } from './AlbumCustomization';
import PreviewImageCropper from './PreviewImageCropper';
import CropModal from './CropModal';
import PageCropWorkspace, { type PageEditMode } from './PageCropWorkspace';
import PhotoThumb from './PhotoThumb';
import PhotoDrawer, { useDrawerPlacement } from './PhotoDrawer';
import OrganizeModePicker, { type OrganizeMode } from './OrganizeModePicker';
import { createBlankAlbum, drawerSignature, photosDropped, placeFromDrawer, returnToDrawer, type DrawerResult } from '../utils/photoDrawer';
import { useFileDrop } from '../hooks/useFileDrop';
import { Switch } from './ui/switch';
import { PageRangeSlider } from './ui/page-range-slider';
import { RecommendationCard, PlanComposition, PagePriceSummary } from './PagePlanPanels';

// --- NUEVA IMAGEN DE JIFFY ---
import { useSystemImage } from '../context/SystemImagesContext';
import StoreImage from './ui/StoreImage';
import iosAnimVideo from '../../assets/Anim_IOS.mp4';

// ============================================================================
// COMPONENTE DE CARGA PERSONALIZADO (JiffyLoader)
// ============================================================================
interface JiffyLoaderProps {
  t?: (key: string) => string;
}

// El tiempo estimado que se mostraba aquí medía la latencia de la llamada a
// 1clic.ai (≈1 s por foto). El orden y el reparto ya son locales y tardan un
// instante, así que no hay nada que estimar.
const JiffyLoader: React.FC<JiffyLoaderProps> = ({ t }) => {
  return (
    <div className="w-full py-16 flex flex-col items-center justify-center gap-10 bg-gray-50 rounded-none border border-gray-200 shadow-inner">
      <div className="relative w-24 h-24 flex items-center justify-center">
        <div
          className="absolute w-12 h-14 animate-spin-right-t1"
          style={{ top: '20%', left: '-8%', transform: 'translate(50%, 50%)', transformOrigin: '50% 50%', animationDelay: '0ms' }}
        >
          <svg viewBox="0 0 256 292" className="w-full h-full drop-shadow-md">
            <path fill="#fcd3ba" d="M0,0 L0,292 L256,146  Z" />
          </svg>
        </div>

        <div
          className="absolute w-12 h-14 animate-spin-left-t2"
          style={{ top: '0%', left: '0%', transform: 'translate(50%, 50%)', transformOrigin: '50% 50%', animationDelay: '0ms' }}
        >
          <svg viewBox="0 0 256 292" className="w-full h-full drop-shadow-lg">
            <path fill="#ff7300" d="M256,0 L0,146 L256,292 Z" />
          </svg>
        </div>
      </div>

      <div className="text-center animate-pulse px-6 py-3 bg-white rounded-lg border border-gray-200 shadow-sm mx-4">
        <p className="text-xl font-bold text-gray-900">
          {t ? t('organizer.preparingAlbum') : ''}
        </p>
        <p className="text-sm text-gray-500 mt-1">
          {t ? t('organizer.preparingAlbumDesc') : ''}
        </p>
      </div>

      <style>{`
        @keyframes spinRightT1 {
          0% { opacity: 0.1; transform: translate(50%, 50%) rotate(180deg) scale(0.5); }
          50% { opacity: 1; transform: translate(50%, 50%) rotate(0deg) scale(0.75); }
          100% { opacity: 0.1; transform: translate(50%, 50%) rotate(-180deg) scale(0.5); }
        }
        @keyframes spinLeftT2 {
          0% { opacity: 0.1; transform: translate(50%, 50%) rotate(-180deg) scale(0.8); }
          50% { opacity: 1; transform: translate(50%, 50%) rotate(0deg) scale(1.1); }
          100% { opacity: 0.1; transform: translate(50%, 50%) rotate(180deg) scale(0.8); }
        }
        .animate-spin-right-t1 { animation: spinRightT1 2s cubic-bezier(0.4, 0, 0.2, 1) infinite; }
        .animate-spin-left-t2 { animation: spinLeftT2 2s cubic-bezier(0.4, 0, 0.2, 1) infinite; }
      `}</style>
    </div>
  );
};

interface PhotoOrganizerProps {
  album: Album;
  customization: CustomizationOptions;
  photos: string[][];
  onPhotosChange: (photos: string[][]) => void;
  /** Lienzo en blanco: fotos cargadas y sin colocar. `null` = álbum de reparto automático. */
  photoDrawer?: string[] | null;
  onPhotoDrawerChange?: (drawer: string[] | null) => void;
  photoCrops: Record<string, { x: number; y: number; zoom: number }>;
  onPhotoCropsChange: (crops: Record<string, { x: number; y: number; zoom: number }>) => void;
  textBoxSlots: Record<number, Record<number, any>>;
  onTextBoxSlotsChange: (slots: Record<number, Record<number, any>>) => void;
  pageLayouts: Record<number, PageVariantId>;
  onPageLayoutsChange: (layouts: Record<number, PageVariantId>) => void;
  pageLayoutVariants: Record<number, number>;
  onPageLayoutVariantsChange: (variants: Record<number, number>) => void;
  onComplete?: () => void;
  pagesLocked?: boolean;
  initialFileSignatures?: string[][];
  isSaving?: boolean;
  /** URLs cuya subida a Storage falló: se marcan como rotas para que el usuario las reemplace. */
  failedUploadUrls?: string[];
  /** Foto local → URL de Storage ya subida: respaldo si la local deja de abrir. */
  uploadedUrlMap?: Record<string, string>;
  /** Modo del editor de página (Diseño / Encuadrar). Lo guarda Creator para que
   *  dure todo el álbum (aunque se salga de este paso) y vuelva a Diseño solo al
   *  abrir otro álbum. Sin estas props, el modo vive en este componente. */
  pageEditMode?: PageEditMode;
  onPageEditModeChange?: (mode: PageEditMode) => void;
}

type Step = 'upload' | 'pages' | 'editor';

/** Tope duro de páginas de un álbum. */
const ALBUM_MAX_PAGES = 250;

const AlbumEditorPhotoSlot: React.FC<{
  photo: string | null;
  textBox: any;
  crop: { x: number; y: number; zoom: number };
  pageIndex: number;
  photoIndex: number;
  photoCount: number;
  editingPageIndex: number | null;
  isDragging: boolean;
  isDragTarget: boolean;
  onDragStart: (pageIndex: number, photoIndex: number, e: React.PointerEvent) => void;
  handleRemovePhotoFromPage: (pageIndex: number, photoIndex: number) => void;
  setEditingTextSlot: (slot: { pageIndex: number, photoIndex: number } | null) => void;
  handleRemoveTextBox: (pageIndex: number, photoIndex: number) => void;
  handleAddPhotoToPage: (pageIndex: number, file: File, targetPhotoIndex?: number) => void;
  /** Elegir el origen (dispositivo / Google Fotos); `device` abre el selector de archivos. */
  onPickPhoto?: (pageIndex: number, photoIndex: number, device: () => void) => void;
  handleAddTextBox: (pageIndex: number, photoIndex: number) => void;
  onOpenCropModal: (pageIndex: number, photoIndex: number, aspect: number) => void;
  onPhotoError?: (url: string) => void;
  onPhotoRetry?: (url: string, pageIndex: number, photoIndex: number) => void;
  t: (key: string) => string;
  /** Proporción ancho/alto real del marco, para saber cuánto texto cabe. */
  textAspect?: number;
  /** Dentro del editor de página: el texto se arrastra desde todo el marco y
   *  se borra soltándolo en la zona roja (sin botón de caneca). */
  inPageEditor?: boolean;
}> = ({
  textAspect = 1, inPageEditor = false,
  photo, textBox, crop, pageIndex, photoIndex, photoCount, editingPageIndex,
  isDragging, isDragTarget, onDragStart,
  handleRemovePhotoFromPage, setEditingTextSlot,
  handleRemoveTextBox, handleAddPhotoToPage, onPickPhoto, handleAddTextBox, onOpenCropModal,
  onPhotoError, onPhotoRetry, t
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const isCompact = photoCount >= 6;
  const isEditing = editingPageIndex === pageIndex;

  return (
    <div
      data-photo-slot
      data-page-index={pageIndex}
      data-photo-index={photoIndex}
      className={`relative group/photo rounded-none bg-white flex items-center justify-center transition-opacity h-full ${isEditing ? 'z-10' : ''} ${isDragging ? 'opacity-40 ring-2 ring-dashed ring-gray-400' : ''} ${isDragTarget ? 'ring-2 ring-black' : ''}`}
    >
      {photo ? (
        <>
          {/* Contenido de la foto — drag directo sobre la imagen */}
          <div
            ref={containerRef}
            className={`w-full h-full relative ${isEditing ? 'cursor-grab active:cursor-grabbing' : ''}`}
            onPointerDown={isEditing ? e => onDragStart(pageIndex, photoIndex, e) : undefined}
            style={isEditing ? { touchAction: 'none', userSelect: 'none' } : undefined}
          >
            <PreviewImageCropper
              src={photo}
              position={crop || { x: 50, y: 50, zoom: 1 }}
              onError={onPhotoError}
              onRetry={onPhotoRetry ? (url) => onPhotoRetry(url, pageIndex, photoIndex) : undefined}
            />
          </div>

          {/* Botones de edición */}
          {isEditing && (
            <div className={`absolute z-20 pointer-events-none ${
              isCompact
                ? 'top-1 right-1 flex flex-col items-end gap-1'
                : 'bottom-1 sm:top-1 sm:bottom-auto left-0 right-0 sm:left-auto sm:right-1 flex flex-wrap justify-center sm:justify-end items-center sm:items-start gap-1.5 sm:gap-1 px-1 sm:px-0'
            }`}>
              {/* Botones de acción */}
              <div className={`flex pointer-events-auto shrink-0 ${isCompact ? 'flex-col gap-1' : 'gap-1'}`}>
                <button
                  onClick={() => {
                    const aspect = containerRef.current ? containerRef.current.offsetWidth / containerRef.current.offsetHeight : 1;
                    onOpenCropModal(pageIndex, photoIndex, aspect);
                  }}
                  className="p-2 sm:p-1.5 bg-blue-500 text-white hover:bg-blue-600 shadow-sm rounded-full"
                  title="Ajustar Recorte"
                >
                  <CropIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
                <button onClick={() => handleRemovePhotoFromPage(pageIndex, photoIndex)} className="p-2 sm:p-1.5 bg-red-500 text-white hover:bg-red-600 shadow-sm rounded-full" title="Eliminar"><Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" /></button>
              </div>
            </div>
          )}
        </>
      ) : textBox ? (
        <div
          className="w-full h-full flex flex-col items-center justify-center bg-white relative"
          onPointerDown={isEditing && inPageEditor ? e => onDragStart(pageIndex, photoIndex, e) : undefined}
          style={{ containerType: 'inline-size', ...(isEditing && inPageEditor ? { touchAction: 'none', userSelect: 'none', cursor: 'move' } : {}) }}
        >
          <div
            onPointerDown={isEditing && !inPageEditor ? e => onDragStart(pageIndex, photoIndex, e) : undefined}
            style={{
              width: '90%',
              fontSize: `${getEffectiveFontSize(textBox.fontSize || 24, textBox.text || '', textBox.overflowMode || 'limit', { aspect: textAspect, fontFamily: textBox.fontFamily, marks: textBox.marks }) * 0.25}cqi`,
              fontFamily: textBox.fontFamily,
              color: textBox.color,
              textAlign: textBox.textAlign || 'center',
              wordBreak: 'break-word',
              whiteSpace: 'pre-wrap',
              lineHeight: '1.3',
              ...(isEditing && !inPageEditor ? { touchAction: 'none', userSelect: 'none', cursor: 'grab' } : {})
            }}
          >
            {textBox.text ? <StyledTextRuns text={textBox.text} marks={textBox.marks} /> : t('organizer.addText') + '...'}
          </div>
          {isEditing && (
            <div className="absolute z-20 pointer-events-none bottom-1 sm:top-1 sm:bottom-auto left-0 right-0 sm:left-auto sm:right-1 flex flex-wrap justify-center sm:justify-end items-center sm:items-start gap-1.5 sm:gap-1 px-1 sm:px-0">
              {/* Grupo de acciones */}
              <div className="flex gap-1 pointer-events-auto shrink-0" onPointerDown={e => e.stopPropagation()}>
                <button onClick={() => setEditingTextSlot({ pageIndex, photoIndex })} className="p-2 sm:p-1.5 bg-white text-black hover:bg-gray-100 shadow-md rounded-full" title="Editar Texto"><Edit3 className="w-4 h-4 sm:w-3.5 sm:h-3.5" /></button>
                {!inPageEditor && <button onClick={() => handleRemoveTextBox(pageIndex, photoIndex)} className="p-2 sm:p-1.5 bg-red-500 text-white hover:bg-red-600 shadow-md rounded-full" title="Eliminar"><Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" /></button>}
              </div>
            </div>
          )}
        </div>
      ) : (
        isEditing && (
          <div className="flex flex-col gap-1 sm:gap-2 p-1 items-center justify-center w-full h-full">
            <button onClick={() => { const device = () => { const input = document.createElement('input'); input.type = 'file'; input.accept = PHOTO_ACCEPT; input.onchange = (e: any) => { const file = e.target.files?.[0]; if (file) handleAddPhotoToPage(pageIndex, file, photoIndex); }; input.click(); }; if (onPickPhoto) onPickPhoto(pageIndex, photoIndex, device); else device(); }} className="flex flex-col items-center gap-0.5 sm:gap-1 text-gray-400 hover:text-black transition-colors">
              <div className="p-1.5 sm:p-2 bg-gray-200 group-hover:bg-gray-300 rounded-full"><ImageIcon className="w-4 h-4 sm:w-5 sm:h-5" /></div>
              <span className="text-[8px] sm:text-[10px] font-bold uppercase leading-none">{t('organizer.addPhoto')}</span>
            </button>
            <div className="h-px bg-gray-200 w-6 sm:w-10 mx-auto" />
            <button onClick={() => handleAddTextBox(pageIndex, photoIndex)} className="flex flex-col items-center gap-0.5 sm:gap-1 text-gray-400 hover:text-black transition-colors">
              <div className="p-1.5 sm:p-2 bg-gray-200 group-hover:bg-gray-300 rounded-full"><Type className="w-4 h-4 sm:w-5 sm:h-5" /></div>
              <span className="text-[8px] sm:text-[10px] font-bold uppercase leading-none">{t('organizer.addText')}</span>
            </button>
          </div>
        )
      )}
    </div>
  );
};

export default function PhotoOrganizer({
  album, customization = {} as CustomizationOptions, photos = [], onPhotosChange, photoDrawer = null, onPhotoDrawerChange, photoCrops = {},
  onPhotoCropsChange, textBoxSlots = {}, onTextBoxSlotsChange, pageLayouts = {},
  onPageLayoutsChange, pageLayoutVariants = {}, onPageLayoutVariantsChange, onComplete, pagesLocked = false,
  initialFileSignatures, isSaving = false, failedUploadUrls, uploadedUrlMap,
  pageEditMode: pageEditModeProp, onPageEditModeChange,
}: PhotoOrganizerProps) {
  const { t } = useLanguage();
  const storeConfig = useStoreConfig();
  // Sustituible desde el panel de administración; por defecto, el asset original.
  const jiffy2Img = useSystemImage('organizer.upload.mascot');

  const safePhotos = photos || [];
  const sizeStr = customization?.size || 'Cuadrado 20x20 cm';

  // La página extra cuesta lo mismo en tela y en papel; solo depende del tamaño.
  const extraPagePrice = getAlbumPrice(storeConfig.prices, sizeStr, false).extraPage;
  
  // ── Lienzo en blanco ────────────────────────────────────────────────────────
  /** Cómo quiere armar el álbum, antes de crearlo. Ya creado, manda `photoDrawer`. */
  const [organizeMode, setOrganizeMode] = useState<OrganizeMode>('auto');
  const isManualAlbum = photoDrawer !== null;
  const drawerPhotos = photoDrawer ?? [];
  const drawerRef = useRef(drawerPhotos);
  drawerRef.current = drawerPhotos;
  const setDrawer = (next: string[]) => {
    drawerRef.current = next;
    onPhotoDrawerChange?.(next);
  };
  const drawerPlacement = useDrawerPlacement();
  const [drawerOpen, setDrawerOpen] = useState(true);
  /** Marco vacío que se tocó: la próxima foto elegida en el cajón va ahí. */
  const [drawerTargetSlot, setDrawerTargetSlot] = useState<number | null>(null);
  /** Marco bajo la foto que se arrastra desde el cajón. */
  const [drawerHoverSlot, setDrawerHoverSlot] = useState<number | null>(null);
  const drawerInputRef = useRef<HTMLInputElement>(null);
  /** Posición del cajón entre página y página: con cientos de fotos no hay que volver a buscar. */
  const drawerScrollRef = useRef({ top: 0, left: 0, showAll: false });
  /** Aviso al terminar con fotos todavía en el cajón. */
  const [leftoverConfirm, setLeftoverConfirm] = useState(false);

  const [step, setStep] = useState<Step>(safePhotos.length > 0 ? 'editor' : 'upload');
  const [uploadedPhotos, setUploadedPhotos] = useState<string[]>([]);
  // `order` es la posición con la que el selector entregó el archivo: el orden en
  // que el usuario fue tocando las fotos en el carrete. Es lo que decide en qué
  // orden entran al álbum (ver sortPhotosBySelection). Puede faltar en fotos
  // recuperadas de una copia antigua de IndexedDB; esas caen a orden por nombre.
  const [pendingFilesData, setPendingFilesData] = useState<{id: string, url: string, order?: number, metadata: any}[]>([]);
  const [numPages, setNumPages] = useState<number | string>(40);
  const [editingPageIndex, setEditingPageIndex] = useState<number | null>(null);
  
  const [advancedSettingsModal, setAdvancedSettingsModal] = useState<number | null>(null);
  // Editor de página: arrastrar una foto la cambia de lugar («arrange», Diseño)
  // o mueve su encuadre y zoom («crop», Encuadrar). Empieza en Diseño al abrir
  // un álbum y recuerda el último modo mientras se siga en ese álbum.
  const [pageEditModeLocal, setPageEditModeLocal] = useState<PageEditMode>('arrange');
  const pageEditMode = pageEditModeProp ?? pageEditModeLocal;
  const setPageEditMode = (m: PageEditMode) => {
    setPageEditModeLocal(m);
    onPageEditModeChange?.(m);
  };
  const [cropModalData, setCropModalData] = useState<{ pageIndex: number, photoIndex: number, aspectRatio: number } | null>(null);
  const [isPreparingAlbum, setIsPreparingAlbum] = useState(false);
  const [editingTextSlot, setEditingTextSlot] = useState<{ pageIndex: number, photoIndex: number } | null>(null);
  // Editor de la caja de texto abierta: sus botones de negrilla/itálica actúan
  // sobre la selección y se iluminan según el estilo que tenga.
  const textEditorRef = useRef<StyledTextEditorHandle>(null);
  const [activeTextMark, setActiveTextMark] = useState(0);
  
  const [layoutChangeModal, setLayoutChangeModal] = useState<{
    type: 'decrease' | 'increase';
    pageIndex: number;
    newVariant: number;
    overflowCount: number;
  } | null>(null);
  const [selectedTargetPage, setSelectedTargetPage] = useState<number>(0);

  const [deletePageConfirm, setDeletePageConfirm] = useState<{
    pageIndex: number;
    photoCount: number;
    // Páginas vecinas que pueden eliminarse para mantener el número par
    // (anterior y/o siguiente; en los extremos solo hay una). Vacío si no hace falta compañera.
    companionOptions: { index: number; photoCount: number }[];
    selectedCompanion: number | null;
  } | null>(null);

  // Confirmación de borrado de un slot (foto o caja de texto). Mismo patrón que
  // deletePageConfirm: el handler abre el modal, el execute* hace la mutación.
  const [deleteSlotConfirm, setDeleteSlotConfirm] = useState<
    | { kind: 'photo'; pageIndex: number; photoIndex: number; url: string }
    | { kind: 'text'; pageIndex: number; photoIndex: number; text: string }
    | { kind: 'drawer'; drawerIndex: number; url: string }
    | null
  >(null);

  // NUEVO ESTADO PARA EL MODAL DE PÁGINAS VACÍAS
  const [emptyPagesModalData, setEmptyPagesModalData] = useState<{
    indices: number[];
    isOdd: boolean;
    totalCurrent: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const retryInputRef = useRef<HTMLInputElement>(null);
  const retryTargetRef = useRef<{ pageIndex: number; photoIndex: number } | null>(null);
  const [brokenPhotoUrls, setBrokenPhotoUrls] = useState<Set<string>>(new Set());
  const [showBrokenBanner, setShowBrokenBanner] = useState(false);
  // Mapa URL → clave de archivo, para trasladar firmas desde processUpload hasta handleFinalizeSetup
  const pendingFileKeysRef = useRef<Map<string, string>>(new Map());
  // Mapa clave de archivo → info de baja resolución, para aplicarla cuando se crea la URL definitiva
  const pendingLowResRef = useRef<Map<string, {width: number, height: number}>>(new Map());
  // Para detectar cancelación del picker de iOS vía recuperación de foco
  const pickerFocusHandlerRef = useRef<(() => void) | null>(null);
  const pickerFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Posición dentro de la copia de IndexedDB, para restaurar la selección en orden
  const pendingOrderRef = useRef(0);
  // Fotos recuperadas de la copia al montar; se avisa al usuario en la pantalla de subida
  const [recoveredSelection, setRecoveredSelection] = useState<number | null>(null);
  // URLs que fallaron al pintar y esperan un intento de recuperación desde IndexedDB
  const brokenQueueRef = useRef<Set<string>>(new Set());
  /** Fotos marcadas como rotas por no pintarse (no por fallar su subida): si luego cargan, se desmarcan. */
  const loadFailedRef = useRef<Set<string>>(new Set());
  /** Veces que cada foto se rehízo desde su copia: si la copia tampoco abre, no repetir sin fin. */
  const recoveryCountRef = useRef<Map<string, number>>(new Map());
  const brokenFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isValidating, setIsValidating] = useState(false);
  const [lowResInfo, setLowResInfo] = useState<Record<string, {width: number, height: number}>>({});
  // Detalle del aviso discreto de baja resolución en «Ajustes de la página»:
  // plegado por defecto, solo se despliega si el usuario lo pide.
  const [showLowResDetails, setShowLowResDetails] = useState(false);
  // Cada página abre con el aviso plegado.
  useEffect(() => { setShowLowResDetails(false); }, [advancedSettingsModal]);
  // «Ajustes de la página»: fotos marcadas para enviarlas juntas a otra página.
  // null = modo normal (arrastrar una foto). Se reinicia al cambiar de página.
  const [photoMultiSelect, setPhotoMultiSelect] = useState<number[] | null>(null);
  useEffect(() => { setPhotoMultiSelect(null); setDrawerTargetSlot(null); }, [advancedSettingsModal]);

  const [showPickerWarning, setShowPickerWarning] = useState(false);
  const [pickerWarningAccepted, setPickerWarningAccepted] = useState(false);
  const [conversionProgress, setConversionProgress] = useState<{ done: number; total: number } | null>(null);
  const [isTransferringFiles, setIsTransferringFiles] = useState(false);
  // Origen de las fotos (dispositivo o Google Fotos), igual en todas las subidas.
  const photoSource = usePhotoSource();
  const cloudPlatform = useState(currentCloudPlatform)[0];

  // Debug mode: activar con 5 taps en el área inferior de la pantalla de subida,
  // o con ?debug=1 en la URL. Se guarda en localStorage para sobrevivir recargas y PWA.
  const [debugMode, setDebugMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      new URLSearchParams(window.location.search).get('debug') === '1' ||
      localStorage.getItem('debugMode') === '1'
    );
  });
  const [debugTapCount, setDebugTapCount] = useState(0);
  const debugTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [debugFileReport, setDebugFileReport] = useState<{
    total: number;
    heicCount: number;
    jpegCount: number;
    otherCount: number;
    convertedCount: number;
    files: Array<{ name: string; originalType: string; size: number; wasHeic: boolean; wasConverted: boolean }>;
  } | null>(null);

  const handleDebugTap = () => {
    if (debugTapTimerRef.current) clearTimeout(debugTapTimerRef.current);
    setDebugTapCount(prev => {
      const next = prev + 1;
      if (next >= 5) {
        const newMode = !debugMode;
        if (newMode) { localStorage.setItem('debugMode', '1'); }
        else { localStorage.removeItem('debugMode'); }
        setDebugMode(newMode);
        if (!newMode) setDebugFileReport(null);
        return 0;
      }
      debugTapTimerRef.current = setTimeout(() => setDebugTapCount(0), 3000);
      return next;
    });
  };

  const dragStateRef = useRef<{ pageIndex: number; fromIndex: number; toIndex: number | null; overTrash: boolean; overDrawer?: boolean } | null>(null);
  const [dragVisual, setDragVisual] = useState<{ pageIndex: number; fromIndex: number; toIndex: number | null; overTrash: boolean; overDrawer?: boolean } | null>(null);
  // targetPage: segundo paso, elegir con qué foto de esa página intercambiar.
  // photoIndexes: envío de varias fotos a la vez (sin paso de intercambio).
  const [sendPhotoPicker, setSendPhotoPicker] = useState<{ pageIndex: number; photoIndex: number; targetPage?: number; photoIndexes?: number[] } | null>(null);
  const sendPhotoPickerScrollRef = useRef<HTMLDivElement>(null);
  const sendPhotoPickerItemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [reorderTargetPage, setReorderTargetPage] = useState<number | null>(null);
  // Mover páginas (una o varias a la vez). null = fuera del modo de mover.
  // Dos fases: primero se marcan/desmarcan páginas; con `reorderMultiTargeting` se
  // toca la página destino (reorderTargetPage) y se elige antes o después de ella.
  const [reorderMultiPages, setReorderMultiPages] = useState<number[] | null>(null);
  const [reorderMultiTargeting, setReorderMultiTargeting] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  // Modal de "reorganizar el album entero". `confirmed` es la casilla de
  // seguridad: sin marcarla no se puede lanzar una operacion destructiva.
  // `reverse` reparte las fotos al revés (Z → A) en vez del orden actual.
  const [redistributeModal, setRedistributeModal] = useState<{ pages: number; confirmed: boolean; reverse: boolean } | null>(null);
  // ── Cargas masivas desde el editor ──────────────────────────────────────────
  // "Añadir fotos": el lote ya procesado (URLs creadas, duplicados resueltos)
  // espera en este modal a que el usuario elija cuántas páginas nuevas ocupa.
  // Las fotos van SIEMPRE a páginas nuevas al final; lo que ya está no se toca.
  const [appendModal, setAppendModal] = useState<{
    items: DistributableItem[];
    pages: number;
    min: number;
    max: number;
  } | null>(null);
  const appendInputRef = useRef<HTMLInputElement>(null);
  // "Rellenar huecos": la página cuyos slots vacíos se van a llenar de un solo lote.
  const fillInputRef = useRef<HTMLInputElement>(null);
  const fillTargetRef = useRef<number | null>(null);
  // Progreso del lote que se está procesando desde el editor (HEIC, duplicados,
  // resolución). Separado de `conversionProgress`, que pinta la pantalla del paso
  // de carga inicial y no existe en el editor.
  const [editorBatchProgress, setEditorBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Firmas de archivo para detección de duplicados (misma forma 2D que photos)
  const [fileSignatures, setFileSignatures] = useState<string[][]>(() => initialFileSignatures ?? []);
  const [duplicateModal, setDuplicateModal] = useState<{
    file: File;
    previewUrl: string;
    onConfirm: () => void;
    onCancel: () => void;
  } | null>(null);
  const getFileKey = (file: File) => `${file.name}|${file.size}|${file.lastModified}`;
  /**
   * Claves ya subidas en esta sesión. `fileSignatures` no se rellena hasta
   * handleFinalizeSetup, así que sin esto los duplicados entre lotes distintos
   * de una misma selección pasaban desapercibidos.
   */
  const sessionKeysRef = useRef<Set<string>>(new Set());
  /** Archivos que no se pudieron procesar; se muestran al usuario en vez de descartarse en silencio. */
  const [skippedFiles, setSkippedFiles] = useState<string[]>([]);
  /** Avisos devueltos por las operaciones de albumStateUtils (antes eran alert() bloqueantes). */
  const [albumWarning, setAlbumWarning] = useState<string | null>(null);

  /** Avisos del cajón: salen a menudo y tapan los controles, así que se cierran solos. */
  const notifyDrawer = (text: string) => {
    setAlbumWarning(text);
    window.setTimeout(() => setAlbumWarning(cur => (cur === text ? null : cur)), 6000);
  };
  // Aviso del paso 'pages' cuando la combinación de fotos y páginas no tiene
  // reparto exacto (regla 1 de pageDistribution).
  const [setupError, setSetupError] = useState<string | null>(null);
  const [sizeMigrationModal, setSizeMigrationModal] = useState<{
    pagesAffected: number[];
    photosAtRisk: number;
    estimatedNewPages: number;
  } | null>(null);

  // Fotos cuya subida a Storage falló: se pintan como rotas y el usuario puede reemplazarlas.
  useEffect(() => {
    if (!failedUploadUrls || failedUploadUrls.length === 0) return;
    setBrokenPhotoUrls(prev => {
      const next = new Set(prev);
      failedUploadUrls.forEach(url => next.add(url));
      return next;
    });
    setShowBrokenBanner(true);
  }, [failedUploadUrls]);

  // ── RECUPERAR LA SELECCIÓN TRAS UNA RECARGA ────────────────────────────────
  // iOS descarta la pestaña sin avisar (memoria, Fototeca/Files abiertos encima,
  // PWA en segundo plano) y al volver todas las `blob:` están muertas: el
  // contador aparecía en cero y había que elegir las fotos otra vez. Los bytes
  // siguen en IndexedDB, así que se rehacen las URLs desde esa copia.
  useEffect(() => {
    void purgeExpiredPendingPhotos();
    if (safePhotos.length > 0) return;                    // el álbum ya está montado: manda lo que venga por props
    if ((initialFileSignatures?.length ?? 0) > 0) return; // se está retomando un pedido guardado
    let cancelled = false;
    (async () => {
      const stored = await loadPendingPhotos();
      if (cancelled || stored.length === 0) return;
      const restored: { id: string; url: string; order?: number; metadata: { name: string; size: number; type: string; lastModified: number } }[] = [];
      for (const row of stored) {
        try {
          const url = URL.createObjectURL(row.blob);
          if (!url) continue;
          restored.push({
            id: row.id,
            url,
            // Copias guardadas antes de que existiera `order` no lo traen: se deja
            // sin definir para que el orden salga del nombre del archivo.
            order: Number.isFinite(row.order) ? row.order : undefined,
            metadata: { name: row.name, size: row.size, type: row.type, lastModified: row.lastModified },
          });
          pendingFileKeysRef.current.set(url, row.signature);
          registerPhotoSignature(url, row.signature);
          sessionKeysRef.current.add(row.signature);
        } catch {
          // un blob ilegible no debe impedir recuperar los demás
        }
      }
      if (cancelled || restored.length === 0) return;
      // El contador sigue DESPUÉS del mayor orden recuperado, no en `stored.length`:
      // si alguna fila venía sin orden, esa cuenta se quedaría corta y el siguiente
      // archivo añadido pisaría la posición de una foto ya recuperada.
      pendingOrderRef.current = stored.reduce(
        (max, row) => (Number.isFinite(row.order) ? Math.max(max, row.order + 1) : max),
        stored.length
      );
      setPendingFilesData(restored);
      setUploadedPhotos(restored.map(f => f.url));
      setRecoveredSelection(restored.length);
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Vacía la selección y su copia en disco: «Quitar todas» y «Descartar» comparten esto. */
  const clearSelection = () => {
    pendingFilesData.forEach(f => { try { URL.revokeObjectURL(f.url); } catch { /* ya revocada */ } });
    setUploadedPhotos([]);
    setPendingFilesData([]);
    sessionKeysRef.current.clear();
    pendingFileKeysRef.current.clear();
    pendingOrderRef.current = 0;
    setRecoveredSelection(null);
    void clearPendingPhotos();
  };

  // Reemplazar fotos que no cargaron: una concreta (target) o todas en orden.
  const openRetryPhotos = (target: { pageIndex: number; photoIndex: number } | null) => {
    photoSource.choose({
      device: () => {
        retryTargetRef.current = target;
        retryInputRef.current?.click();
      },
      onFiles: files => replaceBrokenWithFiles(target, files),
      maxItems: target ? 1 : undefined,
    });
  };
  const openRetryRef = useRef(openRetryPhotos);
  openRetryRef.current = openRetryPhotos;

  const handlePhotoRetry = useCallback((url: string, pageIndex: number, photoIndex: number) => {
    openRetryRef.current({ pageIndex, photoIndex });
  }, []);

  const handleRetryFileSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    event.target.value = '';
    const target = retryTargetRef.current;
    retryTargetRef.current = null;
    await replaceBrokenWithFiles(target, Array.from(files));
  };

  const replaceBrokenWithFiles = async (
    target: { pageIndex: number; photoIndex: number } | null,
    files: File[],
  ) => {
    if (target) {
      await handleSpecificFileSelection(target.pageIndex, files[0], target.photoIndex);
    } else {
      // Retry masivo: reemplazar todos los slots rotos en orden
      const brokenSlots: { pageIndex: number; photoIndex: number; url: string }[] = [];
      photos.forEach((pagePhotos, pi) => {
        pagePhotos.forEach((url, fi) => {
          if (url && brokenPhotoUrls.has(url)) brokenSlots.push({ pageIndex: pi, photoIndex: fi, url });
        });
      });
      const filesToUse = Array.from(files);
      for (let i = 0; i < Math.min(filesToUse.length, brokenSlots.length); i++) {
        await handleSpecificFileSelection(brokenSlots[i].pageIndex, filesToUse[i], brokenSlots[i].photoIndex);
      }
    }
    setBrokenPhotoUrls(new Set());
    setShowBrokenBanner(false);
  };

  const isHorizontal = sizeStr.includes('Horizontal');
  const isVertical = sizeStr.includes('Vertical');
  const allowedPhotosPerPage = getAllowedPhotosPerPage(sizeStr);

  // El estado del editor leído como lo lee el visor del pedido y el PDF: los
  // tres sacan sus marcos de getAlbumPageSlots, así que no pueden divergir.
  const albumPageSource = { pages: safePhotos, pageLayouts, pageLayoutVariants, textBoxSlots, photoCrops };

  const getNextAllowed = (count: number) => {
    for (const opt of allowedPhotosPerPage) {
      if (opt >= count) return opt;
    }
    return allowedPhotosPerPage[allowedPhotosPerPage.length - 1];
  };

  /**
   * Cuántos slots pintar en una página. Nunca menos que el número de fotos que
   * realmente tiene: antes se pintaban exactamente `variant` slots, así que una
   * variante desactualizada (p. ej. al cambiar el tamaño del álbum de Cuadrado,
   * que admite 9, a Horizontal, que admite 6) hacía DESAPARECER de la vista las
   * fotos en los índices sobrantes, sin ningún aviso.
   */
  const getRenderSlotCount = (pageIndex: number, pagePhotos: string[]) =>
    getPageSlotCount(pagePhotos.length, pageLayoutVariants[pageIndex], sizeStr);

  // Máximo de páginas que justifican las fotos subidas (mínimo 1 foto por página).
  // Es el tope de la barra del selector, dinámico según cuántas fotos haya.
  // Se redondea a par HACIA ABAJO: con 45 fotos el tope es 44, no 46 — 46
  // páginas con 45 fotos dejaría una sin foto, que la regla 1 rechaza. Antes
  // se redondeaba hacia arriba y el propio tope de la barra era infactible.
  // (Antes se podía pasar de aquí sumando páginas en blanco desde este paso; se
  // quitó porque confundía. Las páginas en blanco se añaden ya en el editor.)
  const getMaxPhotoPages = (photoCount: number) => {
    const baseMax = Math.max(40, photoCount);
    return Math.min(ALBUM_MAX_PAGES, baseMax - (baseMax % 2));
  };

  // ── Factibilidad del reparto (regla 1 de pageDistribution) ──────────────────
  // Qué variante de reparto toca según el formato: A horizontal, B cuadrado,
  // C vertical. Los tamaños de página salen del mismo pliego que allowedPhotosPerPage.
  const distributionVariant = variantForAlbumSize(sizeStr);

  /**
   * Mínimo de páginas en las que caben `photoCount` fotos: la primera cantidad
   * par, desde 40, que tenga reparto exacto. Casi siempre es ceil(N / tamaño
   * mayor) redondeado a par; el bucle solo avanza cuando ese valor cae en un
   * hueco de la regla 1 (359 fotos cuadradas: 40 páginas no, 42 sí).
   * Es el suelo de la barra del selector, igual que getMaxPhotoPages es el techo.
   */
  const getMinPhotoPages = (photoCount: number) => {
    if (photoCount < 40) return 40; // por debajo del mínimo de fotos no hay nada que calcular
    const sizes = VARIANT_SIZES[distributionVariant];
    const big = sizes[sizes.length - 1];
    let g = Math.max(40, Math.ceil(photoCount / big));
    if (g % 2 !== 0) g += 1;
    while (
      g < ALBUM_MAX_PAGES &&
      !checkFeasibility(photoCount, g, distributionVariant, { maxPages: ALBUM_MAX_PAGES }).feasible
    ) g += 2;
    return Math.min(g, ALBUM_MAX_PAGES);
  };

  /** ¿Se pueden repartir `photoCount` fotos en exactamente `total` páginas? */
  const feasibilityFor = (photoCount: number, total: number) => ({
    photoPages: total,
    result: checkFeasibility(photoCount, total, distributionVariant, { maxPages: ALBUM_MAX_PAGES }),
  });

  /**
   * El aviso que ve el usuario cuando su combinación no tiene reparto exacto.
   * Nunca se redondea por él: se le dice qué falla y qué números sí funcionan.
   */
  const feasibilityMessage = (
    photoCount: number, photoPages: number, result: FeasibilityResult
  ): string => {
    const sizes = VARIANT_SIZES[distributionVariant];
    const big = sizes[sizes.length - 1];

    switch (result.reason) {
      case 'too_few_photos':
        return t('organizer.feasTooFewPhotos', { photos: photoCount, pages: photoPages, maxPages: result.maxPages ?? '', missing: photoPages - photoCount });
      case 'too_many_photos':
        return t('organizer.feasTooManyPhotos', { photos: photoCount, pages: photoPages, perPage: big, minPages: result.minPages ?? '' });
      case 'photos_out_of_range':
        return photoCount < 40
          ? t('organizer.feasMinPhotos', { photos: photoCount })
          : t('organizer.feasMaxPhotos', { max: maxPhotosFor(distributionVariant), photos: photoCount });
      case 'pages_out_of_range':
        return t('organizer.feasPagesRange', { max: ALBUM_MAX_PAGES });
      case 'unreachable_combination': {
        const near = nearestFeasiblePages(photoCount, photoPages, distributionVariant, {
          maxPages: ALBUM_MAX_PAGES, step: 2,
        });
        const opciones = [near.below, near.above].filter((p): p is number => p !== null);
        const sugerencia = opciones.length > 0
          ? ` Prueba con ${opciones.join(' o ')} páginas.`
          : '';
        return t('organizer.feasUnreachable', { photos: photoCount, pages: photoPages, sizes: sizes.join(', ') }) + sugerencia;
      }
      default:
        return '';
    }
  };

  // Al cambiar cuántas fotos hay, el número de páginas se reencaja en el rango
  // que esas fotos permiten: el suelo sube con muchas fotos (1000 cuadradas no
  // caben en 40 páginas) y el techo es una foto por página.
  useEffect(() => {
    if (uploadedPhotos.length > 0) {
      const maxP = getMaxPhotoPages(uploadedPhotos.length);
      const minP = getMinPhotoPages(uploadedPhotos.length);
      if (typeof numPages === 'number') {
        let newNum = numPages;
        if (newNum < minP) newNum = minP;
        if (newNum > maxP) newNum = maxP;
        if (newNum % 2 !== 0) newNum = Math.min(newNum + 1, maxP);
        setNumPages(newNum);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadedPhotos.length]);

  // Cantidad de páginas recomendada para las fotos subidas (paso 'pages'). Solo
  // depende de cuántas fotos hay y del formato, así que se calcula una vez por
  // combinación y no en cada movimiento de la barra.
  const pageRecommendation = useMemo(
    () => uploadedPhotos.length >= 40
      ? recommendPageCount(uploadedPhotos.length, distributionVariant, { maxPages: ALBUM_MAX_PAGES })
      : null,
    [uploadedPhotos.length, distributionVariant]
  );

  // Plan de reparto de la cantidad elegida, para enseñar cómo quedará el álbum.
  // Memoizado por número de páginas: al arrastrar la barra se repiten mucho.
  const planForPages = useMemo(() => {
    const cache = new Map<number, ReturnType<typeof buildDistributionPlan>>();
    return (pages: number) => {
      if (!cache.has(pages)) {
        cache.set(pages, buildDistributionPlan(uploadedPhotos.length, pages, distributionVariant, { maxPages: ALBUM_MAX_PAGES }));
      }
      return cache.get(pages)!;
    };
  }, [uploadedPhotos.length, distributionVariant]);

  // Al abrir el selector de página destino, centra el scroll en la página de origen
  // para que el usuario no tenga que buscarla manualmente si está lejos del inicio.
  useEffect(() => {
    if (!sendPhotoPicker) return;
    const container = sendPhotoPickerScrollRef.current;
    const item = sendPhotoPickerItemRefs.current[sendPhotoPicker.pageIndex];
    if (container && item) {
      const containerHeight = container.clientHeight;
      const itemTop = item.offsetTop;
      const itemHeight = item.offsetHeight;
      const scrollPosition = itemTop - (containerHeight / 2) + (itemHeight / 2);
      container.scrollTo({ top: Math.max(0, scrollPosition), behavior: 'auto' });
    }
  }, [sendPhotoPicker]);

  const checkImageDimensions = (file: File): Promise<{file: File, url: string, isLowRes: boolean, width: number, height: number}> => {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const minDim = Math.min(img.width, img.height);
        URL.revokeObjectURL(url);
        resolve({ file, url: '', isLowRes: minDim < 1080, width: img.width, height: img.height });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve({ file, url: '', isLowRes: false, width: 0, height: 0 });
      };
      img.src = url;
    });
  };


  const checkDimensionsInBackground = async (files: File[]) => {
    const BATCH_SIZE = 5;
    for (let i = 0; i < files.length; i += BATCH_SIZE) {
      const batch = files.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(batch.map(checkImageDimensions));
      // En la carga inicial los archivos ya se registraron (acceptFiles) antes de
      // medirlos, así que la marca se aplica directamente a su URL; dejarla solo
      // en pendingLowResRef hacía que nunca llegara a la foto.
      const urlByKey = new Map<string, string>();
      pendingFileKeysRef.current.forEach((key, url) => urlByKey.set(key, url));
      const found: Record<string, {width: number, height: number}> = {};
      results.filter(r => r.isLowRes).forEach(r => {
        const key = getFileKey(r.file);
        const info = { width: r.width, height: r.height };
        const url = urlByKey.get(key);
        if (url) found[url] = info;
        else pendingLowResRef.current.set(key, info);
      });
      if (Object.keys(found).length > 0) setLowResInfo(prev => ({ ...prev, ...found }));
      await new Promise<void>(r => setTimeout(r, 100));
    }
  };

  const cleanupPickerFocusListener = () => {
    if (pickerFocusHandlerRef.current) {
      window.removeEventListener('focus', pickerFocusHandlerRef.current);
      pickerFocusHandlerRef.current = null;
    }
    if (pickerFocusTimerRef.current) {
      clearTimeout(pickerFocusTimerRef.current);
      pickerFocusTimerRef.current = null;
    }
  };

  const handleFileSelection = (event: React.ChangeEvent<HTMLInputElement>) => {
    // Ocultar overlay de "transferring" en cuanto iOS nos entrega los archivos
    cleanupPickerFocusListener();
    setIsTransferringFiles(false);

    const files = event.target.files;
    if (!files || files.length === 0) return;
    const filesArray = Array.from(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
    ingestInitialFiles(filesArray);
  };

  // Carga inicial: la usan el selector de archivos y la importación de Google Fotos.
  const ingestInitialFiles = (filesArray: File[]) => {
    // Mostrar progreso SIEMPRE, para todo tipo de archivo.
    // Esto previene el congelamiento al procesar las fotos en lotes de 5
    // en lugar de crear todos los ObjectURLs y renderizar todas las imágenes a la vez.
    setConversionProgress({ done: 0, total: filesArray.length });

    const BATCH_SIZE = 5;
    const allProcessed: File[] = [];
    const debugFiles: Array<{ name: string; originalType: string; size: number; wasHeic: boolean; wasConverted: boolean }> = [];

    (async () => {
      for (let i = 0; i < filesArray.length; i += BATCH_SIZE) {
        const batch = filesArray.slice(i, i + BATCH_SIZE);

        // Convertir HEIC si iOS lo entregó sin convertir (edge case en algunos dispositivos)
        const processedBatch = await Promise.all(batch.map(convertPhotoFile));
        allProcessed.push(...processedBatch);

        // Capturar info de debug por lote (solo cuando debugMode está activo)
        if (debugMode) {
          processedBatch.forEach((processed, idx) => {
            const original = batch[idx];
            const isHeic = /\.(heic|heif)$/i.test(original.name) ||
                           original.type.includes('heic') || original.type.includes('heif');
            debugFiles.push({
              name: original.name,
              originalType: original.type || '(vacío)',
              size: original.size,
              wasHeic: isHeic,
              wasConverted: processed !== original, // distinta referencia → canvas lo convirtió
            });
          });
        }

        // Subir este lote: crea ObjectURLs y añade al estado → React renderiza solo 5 imágenes.
        // El await es imprescindible: si este lote abre el modal de duplicados, el
        // siguiente no debe pisarlo (ver askDuplicateDecision).
        await processUpload(processedBatch);

        setConversionProgress({ done: Math.min(i + BATCH_SIZE, filesArray.length), total: filesArray.length });
        // Ceder control al navegador para renderizar el lote y liberar memoria (GC de iOS)
        await new Promise<void>(r => setTimeout(r, 80));
      }

      setConversionProgress(null);
      checkDimensionsInBackground(allProcessed);

      // Publicar reporte de debug
      if (debugMode && debugFiles.length > 0) {
        const heicCount = debugFiles.filter(f => f.wasHeic).length;
        const convertedCount = debugFiles.filter(f => f.wasConverted).length;
        const jpegCount = debugFiles.filter(f =>
          f.originalType.includes('jpeg') || f.originalType.includes('jpg')
        ).length;
        setDebugFileReport({
          total: debugFiles.length,
          heicCount,
          jpegCount,
          otherCount: debugFiles.length - heicCount - jpegCount,
          convertedCount,
          files: debugFiles,
        });
        console.group('%c[DEBUG iOS HEIC]', 'color: #facc15; font-weight: bold; font-size: 14px');
        console.log(`Total: ${debugFiles.length} | HEIC: ${heicCount} | JPEG: ${jpegCount} | Otros: ${debugFiles.length - heicCount - jpegCount} | Convertidos por app: ${convertedCount}`);
        console.log(heicCount > 0 ? '✅ Fix v4 FUNCIONÓ — iOS entregó HEIC directamente' : '❌ Fix v4 sin efecto — iOS convirtió todo a JPEG antes de entregar');
        console.table(debugFiles);
        console.groupEnd();
      }
    })();
  };


  /**
   * Muestra el modal de duplicados y espera la decisión del usuario.
   *
   * Antes la subida real vivía dentro de los callbacks de `setDuplicateModal`, y
   * como los lotes de 5 archivos no esperaban ninguna respuesta, un segundo lote
   * con duplicados reemplazaba el objeto del modal y se perdían los callbacks del
   * lote anterior: todas sus fotos (también las NO duplicadas) desaparecían sin
   * ningún aviso.
   */
  const askDuplicateDecision = (file: File): Promise<'use' | 'skip'> =>
    new Promise(resolve => {
      let previewUrl = '';
      try {
        previewUrl = URL.createObjectURL(file);
      } catch {
        resolve('use');
        return;
      }
      const finish = (decision: 'use' | 'skip') => {
        URL.revokeObjectURL(previewUrl);
        setDuplicateModal(null);
        resolve(decision);
      };
      setDuplicateModal({
        file,
        previewUrl,
        onConfirm: () => finish('use'),
        onCancel: () => finish('skip'),
      });
    });

  /**
   * Separa los archivos que ya están en el álbum (o en esta sesión) y pregunta
   * una sola vez por lote si se usan igualmente. Devuelve los que siguen adelante.
   */
  const resolveDuplicates = async (finalFiles: File[]): Promise<File[]> => {
    // Firmas ya presentes en el álbum + las subidas en esta misma sesión
    // (fileSignatures no se rellena hasta handleFinalizeSetup).
    const existingKeys = new Set([
      ...fileSignatures.flat().filter(Boolean),
      ...drawerRef.current.map(drawerSignature).filter(Boolean),
      ...sessionKeysRef.current,
    ]);

    const duplicates: File[] = [];
    const unique: File[] = [];
    for (const file of finalFiles) {
      if (existingKeys.has(getFileKey(file))) duplicates.push(file);
      else unique.push(file);
    }

    if (duplicates.length === 0) return unique;
    const decision = await askDuplicateDecision(duplicates[0]);
    return decision === 'use' ? [...unique, ...duplicates] : unique;
  };

  type AcceptedFile = {
    file: File;
    data: { id: string; url: string; order: number; metadata: { name: string; size: number; type: string; lastModified: number } };
  };

  /**
   * Crea la URL de cada archivo y lo registra (clave de sesión, URL→clave,
   * info de baja resolución). Es la parte común de la carga inicial y de las
   * cargas desde el editor; NO toca `uploadedPhotos`, que solo existe en el
   * paso de carga.
   */
  const acceptFiles = (files: File[]): AcceptedFile[] => {
    // Se guarda el par archivo↔registro: antes la info de baja resolución se
    // cruzaba por índice contra `files`, así que un solo archivo descartado
    // desplazaba el resto y la marca acababa en la foto equivocada.
    const accepted: AcceptedFile[] = [];
    const skipped: string[] = [];
    for (const file of files) {
      let url: string;
      try {
        url = URL.createObjectURL(file);
        if (!url) { skipped.push(file.name); continue; }
      } catch {
        skipped.push(file.name);
        continue;
      }
      sessionKeysRef.current.add(getFileKey(file));
      accepted.push({
        file,
        data: {
          id: Math.random().toString(36).substring(2, 11),
          url,
          // Se reserva aquí, en el mismo recorrido en que se acepta el archivo, para
          // que la posición del estado y la de la copia en disco sean la misma.
          order: pendingOrderRef.current++,
          metadata: { name: file.name, size: file.size, type: file.type, lastModified: file.lastModified }
        },
      });
    }
    if (skipped.length > 0) setSkippedFiles(prev => [...prev, ...skipped]);
    if (accepted.length === 0) return accepted;
    // Registrar URL→clave para que handleFinalizeSetup pueda construir fileSignatures
    accepted.forEach(({ file, data }) => {
      pendingFileKeysRef.current.set(data.url, getFileKey(file));
      registerPhotoSignature(data.url, getFileKey(file));
    });
    // Transferir info de baja resolución (clave→info) a la URL nueva definitiva
    const newLowResInfo: Record<string, {width: number, height: number}> = {};
    accepted.forEach(({ file, data }) => {
      const fk = getFileKey(file);
      if (pendingLowResRef.current.has(fk)) {
        newLowResInfo[data.url] = pendingLowResRef.current.get(fk)!;
        pendingLowResRef.current.delete(fk);
      }
    });
    if (Object.keys(newLowResInfo).length > 0) {
      setLowResInfo(prev => ({ ...prev, ...newLowResInfo }));
    }
    return accepted;
  };

  /** Copia en disco: si iOS descarta la pestaña, la selección se recupera al volver. */
  const persistAccepted = (accepted: AcceptedFile[]) =>
    savePendingPhotos(accepted.map(({ file, data }) => ({
      id: data.id,
      blob: file,
      name: data.metadata.name,
      size: data.metadata.size,
      type: data.metadata.type,
      lastModified: data.metadata.lastModified,
      signature: getFileKey(file),
      order: data.order,
    })));

  const processUpload = async (finalFiles: File[]) => {
    if (finalFiles.length === 0) return;
    const files = await resolveDuplicates(finalFiles);
    const accepted = acceptFiles(files);
    if (accepted.length === 0) return;
    const newFilesData = accepted.map(a => a.data);
    setPendingFilesData(prev => [...prev, ...newFilesData]);
    setUploadedPhotos(prev => [...prev, ...newFilesData.map(f => f.url)]);
    await persistAccepted(accepted);
  };

  /**
   * Lote elegido desde el editor (añadir al final o rellenar huecos): convierte
   * HEIC, comprueba la resolución, resuelve duplicados y registra cada archivo,
   * en tandas de 5 como la carga inicial para no congelar el hilo. Devuelve las
   * fotos listas para colocar, en el orden en que el usuario las eligió.
   *
   * La resolución se comprueba ANTES de crear la URL (como en la subida de una
   * foto suelta) para que la marca de baja resolución llegue a la foto.
   */
  const ingestEditorFiles = async (filesArray: File[]): Promise<AcceptedFile[]> => {
    const BATCH_SIZE = 5;
    const all: AcceptedFile[] = [];
    setEditorBatchProgress({ done: 0, total: filesArray.length });
    try {
      for (let i = 0; i < filesArray.length; i += BATCH_SIZE) {
        const batch = filesArray.slice(i, i + BATCH_SIZE);
        const converted = await Promise.all(batch.map(convertPhotoFile));
        const dims = await Promise.all(converted.map(checkImageDimensions));
        dims.filter(r => r.isLowRes).forEach(r => {
          pendingLowResRef.current.set(getFileKey(r.file), { width: r.width, height: r.height });
        });
        // El await es imprescindible: si esta tanda abre el modal de duplicados,
        // la siguiente no debe pisarlo (ver askDuplicateDecision).
        const files = await resolveDuplicates(converted);
        const accepted = acceptFiles(files);
        all.push(...accepted);
        if (accepted.length > 0) await persistAccepted(accepted);
        setEditorBatchProgress({ done: Math.min(i + BATCH_SIZE, filesArray.length), total: filesArray.length });
        await new Promise<void>(r => setTimeout(r, 80));
      }
    } finally {
      setEditorBatchProgress(null);
    }
    return all;
  };

  /** Foto lista para el reparto: URL + firma, en el orden de selección del usuario. */
  const toDistributable = (accepted: AcceptedFile[]): DistributableItem[] =>
    sortPhotosBySelection(
      accepted.map(a => ({ url: a.data.url, name: a.data.metadata.name, order: a.data.order }))
    ).map(f => ({ photo: f.url, signature: pendingFileKeysRef.current.get(f.url) ?? '' }));

  /**
   * Deshace la aceptación de un lote que al final no se colocó (el usuario
   * canceló el modal o no había sitio): libera las URLs y borra las claves de
   * sesión para que esas mismas fotos se puedan volver a elegir sin que salten
   * como duplicadas.
   */
  const discardItems = (items: DistributableItem[]) => {
    for (const item of items) {
      try { URL.revokeObjectURL(item.photo); } catch { /* ya revocada */ }
      pendingFileKeysRef.current.delete(item.photo);
      if (item.signature) sessionKeysRef.current.delete(item.signature);
      setLowResInfo(prev => {
        if (!(item.photo in prev)) return prev;
        const next = { ...prev };
        delete next[item.photo];
        return next;
      });
    }
  };

  // ── AÑADIR FOTOS AL FINAL (páginas nuevas) ──────────────────────────────────
  // Tras la carga inicial el usuario puede traer otro lote grande. Va entero a
  // páginas nuevas después de la última, repartido con las mismas reglas que la
  // primera carga; ninguna página existente cambia.
  const handleAppendFileSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    const filesArray = Array.from(files);
    event.target.value = '';
    await appendFiles(filesArray);
  };

  const openAppendPhotos = () => photoSource.choose({
    device: () => appendInputRef.current?.click(),
    onFiles: appendFiles,
  });

  const appendFiles = async (filesArray: File[]) => {
    const accepted = await ingestEditorFiles(filesArray);
    if (accepted.length === 0) return;
    const items = toDistributable(accepted);

    const state = currentAlbumState();
    const bounds = appendPageBounds(state, items.length, albumConfig);
    const suggested = bounds ? suggestAppendPages(state, items.length, albumConfig) : null;
    if (!bounds || suggested === null) {
      discardItems(items);
      setAlbumWarning(
        state.length >= ALBUM_MAX_PAGES - 1
          ? t('organizer.appendAlbumFull', { max: ALBUM_MAX_PAGES })
          : t('organizer.appendNoRoom', { photos: items.length, free: ALBUM_MAX_PAGES - state.length })
      );
      return;
    }
    setAppendModal({ items, pages: suggested, min: bounds.min, max: bounds.max });
  };

  const cancelAppend = () => {
    if (!appendModal) return;
    discardItems(appendModal.items);
    setAppendModal(null);
  };

  const executeAppend = () => {
    if (!appendModal || pagesLocked) return;
    const { items, pages } = appendModal;
    const state = currentAlbumState();
    const next = appendPhotosAsNewPages(state, items, pages, albumConfig);
    if (!next) {
      // Regla 1: el botón ya va deshabilitado si no hay reparto exacto; segundo cinturón.
      setAlbumWarning(
        t('organizer.appendUnreachable', { photos: items.length, pages, sizes: allowedPhotosPerPage.join(', ') })
      );
      return;
    }

    const firstNew = state.length;
    applyAlbumState(next);
    setNumPages(next.length);
    setAppendModal(null);
    setAlbumWarning(
      t('organizer.appendDone', { photos: items.length, pages, from: firstNew + 1, to: next.length })
    );
    // Llevar al usuario a la primera página nueva: si el álbum es largo, queda
    // muy abajo y no vería que pasó nada.
    setTimeout(() => {
      document.getElementById(`album-page-${firstNew}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  };

  // ── RELLENAR LOS HUECOS DE UNA PÁGINA DE UN SOLO LOTE ───────────────────────
  // Una página con diseño de 6 y 3 huecos recibe 3 fotos de una vez, en orden
  // de hueco, sin tocar las que ya tiene ni su diseño.
  const openFillEmptySlots = (pageIndex: number) => {
    const page = currentAlbumState()[pageIndex];
    const empty = page ? emptySlotIndexes(page, albumConfig).length : 0;
    photoSource.choose({
      device: () => {
        fillTargetRef.current = pageIndex;
        fillInputRef.current?.click();
      },
      onFiles: files => fillPageWithFiles(pageIndex, files),
      maxItems: empty > 0 ? empty : undefined,
    });
  };

  const handleFillFileSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    const pageIndex = fillTargetRef.current;
    fillTargetRef.current = null;
    if (!files || files.length === 0 || pageIndex === null) return;
    const filesArray = Array.from(files);
    event.target.value = '';
    await fillPageWithFiles(pageIndex, filesArray);
  };

  const fillPageWithFiles = async (pageIndex: number, filesArray: File[]) => {
    const before = currentAlbumState();
    const page = before[pageIndex];
    if (!page) return;
    const emptyCount = emptySlotIndexes(page, albumConfig).length;
    if (emptyCount === 0) {
      setAlbumWarning(t('organizer.fillNoEmpty', { page: pageIndex + 1 }));
      return;
    }

    // Solo se procesan las que caben: subir 50 archivos para 3 huecos sería
    // trabajo perdido, y las sobrantes se avisan en vez de descartarse en silencio.
    const usable = filesArray.slice(0, emptyCount);
    const extra = filesArray.length - usable.length;

    const accepted = await ingestEditorFiles(usable);
    if (accepted.length === 0) return;
    const items = toDistributable(accepted);

    // El estado se relee DESPUÉS de procesar: el modal de duplicados puede haber
    // tardado y el usuario no ha podido tocar nada mientras, pero la fuente de
    // verdad es siempre la más reciente.
    const result = fillEmptySlots(currentAlbumState(), pageIndex, items, albumConfig);
    if (result.leftover.length > 0) discardItems(result.leftover);
    if (result.filled === 0) {
      setAlbumWarning(t('organizer.fillNoEmpty', { page: pageIndex + 1 }));
      return;
    }
    applyAlbumState(result.state);

    const leftOut = extra + result.leftover.length;
    setAlbumWarning(
      t('organizer.fillDone', { photos: result.filled, page: pageIndex + 1 }) +
      (leftOut > 0 ? ' ' + t('organizer.fillLeftOut', { photos: leftOut, slots: emptyCount }) : '')
    );
  };

  // ── CAJÓN (LIENZO EN BLANCO) ────────────────────────────────────────────────
  // Toda foto nueva entra al cajón y solo sale de él cuando el cliente la pone en
  // una página. Las reglas viven en utils/photoDrawer; aquí se aplican.
  const applyDrawerResult = ({ state, drawer }: DrawerResult) => {
    applyAlbumState(state);
    setDrawer(drawer);
  };

  /** Aplica un cambio que puede quitar fotos del álbum: en modo manual vuelven al cajón. */
  const applyKeepingPhotos = (next: AlbumState): number => {
    const dropped = isManualAlbum ? photosDropped(currentAlbumState(), next) : [];
    applyAlbumState(next);
    if (dropped.length > 0) setDrawer([...dropped, ...drawerRef.current]);
    return dropped.length;
  };

  const addFilesToDrawer = async (filesArray: File[]) => {
    const accepted = await ingestEditorFiles(filesArray);
    if (accepted.length === 0) return;
    setDrawer([...drawerRef.current, ...toDistributable(accepted).map(item => item.photo)]);
    setDrawerOpen(true);
    notifyDrawer(t('organizer.drawerAdded', { photos: accepted.length }));
  };

  const openAddToDrawer = () => photoSource.choose({
    device: () => drawerInputRef.current?.click(),
    onFiles: addFilesToDrawer,
  });

  const handleDrawerFileSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const filesArray = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (filesArray.length > 0) await addFilesToDrawer(filesArray);
  };

  /** «Añadir foto» en un marco vacío: se elige del cajón, no del dispositivo. */
  const pickSlotFromDrawer = (_pageIndex: number, photoIndex: number) => {
    setDrawerTargetSlot(photoIndex);
    setDrawerOpen(true);
    if (drawerRef.current.length === 0) openAddToDrawer();
  };

  const placeDrawerPhoto = (drawerIndex: number, pageIndex: number, slotIndex: number) => {
    const result = placeFromDrawer(currentAlbumState(), drawerRef.current, drawerIndex, pageIndex, slotIndex);
    setDrawerTargetSlot(null);
    if (!result) {
      notifyDrawer(t('organizer.drawerSlotHasText'));
      return;
    }
    applyDrawerResult(result);
  };

  /** Tocar una foto del cajón: al marco que se había tocado o, si no, al primero vacío. */
  const pickDrawerPhoto = (drawerIndex: number, pageIndex: number) => {
    const page = currentAlbumState()[pageIndex];
    const slot = drawerTargetSlot ?? (page ? emptySlotIndexes(page, albumConfig)[0] : undefined);
    if (slot === undefined) {
      notifyDrawer(t('organizer.drawerPageFull'));
      return;
    }
    placeDrawerPhoto(drawerIndex, pageIndex, slot);
  };

  const sendPhotoToDrawer = (pageIndex: number, photoIndex: number) => {
    const result = returnToDrawer(currentAlbumState(), drawerRef.current, pageIndex, photoIndex);
    if (result) applyDrawerResult(result);
  };

  /** Quita una foto del cajón para siempre; se puede volver a cargar sin que salga como repetida. */
  const executeRemoveFromDrawer = (drawerIndex: number) => {
    const url = drawerRef.current[drawerIndex];
    setDrawer(drawerRef.current.filter((_, i) => i !== drawerIndex));
    if (url) {
      sessionKeysRef.current.delete(drawerSignature(url));
      setBrokenPhotoUrls(prev => {
        if (!prev.has(url)) return prev;
        const next = new Set(prev);
        next.delete(url);
        return next;
      });
    }
    setDeleteSlotConfirm(null);
  };

  // Foto suelta en un hueco concreto de una página.
  const pickSlotPhoto = (pageIndex: number, photoIndex: number, device: () => void) => photoSource.choose({
    device,
    maxItems: 1,
    onFiles: files => handleSpecificFileSelection(pageIndex, files[0], photoIndex),
  });

  const handleSpecificFileSelection = async (pageIndex: number, original: File, targetPhotoIndex?: number) => {
    setIsValidating(true);
    // Igual que en la carga masiva: HEIC/RAW → JPEG y video (.MOV) → su primer fotograma.
    const file = await convertPhotoFile(original);
    const result = await checkImageDimensions(file);
    if (result.isLowRes) {
      pendingLowResRef.current.set(getFileKey(file), { width: result.width, height: result.height });
    }
    setIsValidating(false);
    await processSpecificUpload(pageIndex, file, targetPhotoIndex);
  };

  const processSpecificUpload = async (pageIndex: number, file: File, targetPhotoIndex?: number) => {
    const key = getFileKey(file);
    const existingKeys = new Set([
      ...fileSignatures.flat().filter(Boolean),
      ...drawerRef.current.map(drawerSignature).filter(Boolean),
      ...sessionKeysRef.current,
    ]);

    const doUpload = () => {
      const newPhotos = [...photos];
      const pagePhotos = [...newPhotos[pageIndex]];
      const maxAllowed = allowedPhotosPerPage[allowedPhotosPerPage.length - 1];
      let slotIndex: number;
      let newUrl: string;
      try {
        newUrl = URL.createObjectURL(file);
        if (!newUrl) { setSkippedFiles(prev => [...prev, file.name]); return; }
      } catch {
        setSkippedFiles(prev => [...prev, file.name]);
        return;
      }
      sessionKeysRef.current.add(key);
      registerPhotoSignature(newUrl, key);

      if (targetPhotoIndex !== undefined && targetPhotoIndex >= 0) {
        while (pagePhotos.length <= targetPhotoIndex) pagePhotos.push('');
        pagePhotos[targetPhotoIndex] = newUrl;
        slotIndex = targetPhotoIndex;
      } else {
        const firstEmpty = pagePhotos.findIndex(p => !p || p.trim() === '');
        if (firstEmpty !== -1) {
          pagePhotos[firstEmpty] = newUrl;
          slotIndex = firstEmpty;
        } else {
          if (pagePhotos.length >= maxAllowed) {
            URL.revokeObjectURL(newUrl);
            alert(t('organizer.pageMaxPhotos', { max: maxAllowed }));
            return;
          }
          pagePhotos.push(newUrl);
          slotIndex = pagePhotos.length - 1;
        }
      }

      // Aplicar info de baja resolución a la URL recién creada
      const lrKey = getFileKey(file);
      if (pendingLowResRef.current.has(lrKey)) {
        const info = pendingLowResRef.current.get(lrKey)!;
        pendingLowResRef.current.delete(lrKey);
        setLowResInfo(prev => ({ ...prev, [newUrl]: info }));
      }

      newPhotos[pageIndex] = pagePhotos;

      // Actualizar firmas
      const newSigs = [...fileSignatures];
      while (newSigs.length <= pageIndex) newSigs.push([]);
      const pageSigs = [...(newSigs[pageIndex] || [])];
      while (pageSigs.length <= slotIndex) pageSigs.push('');
      pageSigs[slotIndex] = key;
      newSigs[pageIndex] = pageSigs;
      setFileSignatures(newSigs);

      const currentVariant = pageLayoutVariants[pageIndex] || getNextAllowed(pagePhotos.length);
      const neededVariant = getNextAllowed(pagePhotos.length);
      if (currentVariant < neededVariant) {
        onPageLayoutVariantsChange({ ...pageLayoutVariants, [pageIndex]: neededVariant });
      }

      // Limpiar URL rota reemplazada del set de errores
      const replacedUrl = photos[pageIndex]?.[slotIndex];
      if (replacedUrl) {
        setBrokenPhotoUrls(prev => {
          if (!prev.has(replacedUrl)) return prev;
          const next = new Set(prev);
          next.delete(replacedUrl);
          if (next.size === 0) setShowBrokenBanner(false);
          return next;
        });
      }

      onPhotosChange(newPhotos);

      // Copia en disco, igual que en la subida masiva.
      void savePendingPhotos([{
        id: Math.random().toString(36).substring(2, 11),
        blob: file,
        name: file.name,
        size: file.size,
        type: file.type,
        lastModified: file.lastModified,
        signature: key,
        order: pendingOrderRef.current++,
      }]);
    };

    if (existingKeys.has(key)) {
      const decision = await askDuplicateDecision(file);
      if (decision === 'use') doUpload();
    } else {
      doUpload();
    }
  };

  /**
   * Pasa al paso "¿Cuántas páginas?" con la cantidad recomendada ya elegida.
   * Se recalcula cada vez que se entra: si el usuario vuelve atrás y cambia las
   * fotos, la recomendación anterior ya no vale.
   */
  const goToPagesStep = () => {
    // En el lienzo en blanco las páginas no dependen de las fotos: se parte del mínimo.
    setNumPages(organizeMode === 'manual' ? 40 : pageRecommendation?.pages ?? getMinPhotoPages(uploadedPhotos.length));
    setSetupError(null);
    setStep('pages');
  };

  /** Lienzo en blanco: páginas vacías y todas las fotos al cajón, en el orden elegido. */
  const createManualAlbum = (pages: number) => {
    const ordered = sortPhotosBySelection(
      pendingFilesData.map(f => ({ url: f.url, name: f.metadata?.name ?? '', order: f.order }))
    );
    applyDrawerResult({ state: createBlankAlbum(pages), drawer: ordered.map(f => f.url) });
    pendingFileKeysRef.current.clear();
    setNumPages(pages);
    setDrawerOpen(true);
    setStep('editor');
    window.scrollTo({ top: 0 });
  };

  /**
   * Ordena la selección y pasa al editor.
   *
   * El orden lo decidía 1clic.ai: se le mandaban los metadatos de cada archivo y
   * devolvía una secuencia. Ese módulo quedó obsoleto y el orden ahora sale del
   * propio usuario — el orden en que fue tocando las fotos en el carrete, con el
   * nombre del archivo como respaldo (ver sortPhotosBySelection).
   *
   * El reparto en páginas no cambia: sigue siendo distributePhotosAcrossPages,
   * que es a quien llega esta lista ya ordenada.
   */
  const orderAndDistribute = () => {
    const total = typeof numPages === 'number' ? numPages : 40;
    const { photoPages, result } = feasibilityFor(pendingFilesData.length, total);
    if (!result.feasible) {
      // Regla 1: no se aproxima ni se redondea. Se avisa y no se avanza.
      setSetupError(feasibilityMessage(pendingFilesData.length, photoPages, result));
      return;
    }
    setSetupError(null);
    setIsPreparingAlbum(true);
    // Un tick antes de trabajar para que el loader llegue a pintarse: ordenar y
    // repartir varios cientos de fotos bloquea el hilo un momento.
    setTimeout(() => {
      try {
        const ordered = sortPhotosBySelection(
          pendingFilesData.map(f => ({ url: f.url, name: f.metadata?.name ?? '', order: f.order }))
        );
        if (!handleFinalizeSetup(ordered.map(f => f.url))) {
          setSetupError(feasibilityMessage(ordered.length, photoPages, result));
        }
      } finally {
        setIsPreparingAlbum(false);
      }
    }, 50);
  };

  /**
   * Reparte las fotos ya ordenadas y pasa al editor.
   *
   * Devuelve false si la combinación de fotos y páginas no tiene reparto exacto
   * (regla 1 de pageDistribution). En ese caso NO se toca nada: el usuario se
   * queda en el paso de páginas con el aviso de `pagesFeasibility` delante. El
   * botón ya está deshabilitado en ese caso; esto es el segundo cinturón.
   */
  const handleFinalizeSetup = (sortedPhotos: string[]): boolean => {
    const maxP = getMaxPhotoPages(sortedPhotos.length);
    let safeVal = typeof numPages === 'number' ? numPages : 40;

    safeVal = Math.min(Math.max(safeVal, getMinPhotoPages(sortedPhotos.length)), maxP);
    if (safeVal % 2 !== 0) safeVal = Math.min(safeVal + 1, maxP);

    // El reparto vive en albumStateUtils para que "reorganizar" desde el editor
    // (executeRedistribute) produzca exactamente el mismo resultado que esta
    // primera carga, en vez de tener dos algoritmos que se van separando.
    const distributed = distributePhotosAcrossPages(
      sortedPhotos.map(url => ({ photo: url, signature: pendingFileKeysRef.current.get(url) ?? '' })),
      safeVal,
      albumConfig
    );
    if (!distributed) return false;

    const { photos: newPhotos, fileSignatures: newSigs } = fromAlbumStateToProps(distributed);

    setNumPages(safeVal);
    setFileSignatures(newSigs);
    pendingFileKeysRef.current.clear(); // consumido, limpiar para el siguiente lote

    onPhotosChange(newPhotos);
    setStep('editor');
    return true;
  };

  // ── REORGANIZAR EL ÁLBUM ENTERO ─────────────────────────────────────────────
  // Vuelve a repartir todas las fotos desde cero, igual que en la carga inicial
  // (mismo `distributePhotosAcrossPages`). Es destructivo: se pierden recortes,
  // cajas de texto, diseños de página y el orden manual, así que la operación
  // vive detrás de un modal con casilla de confirmación.
  const openRedistributeModal = () => {
    if (pagesLocked) return;
    let start = Math.min(Math.max(safePhotos.length, 40), ALBUM_MAX_PAGES);
    if (start % 2 !== 0) start = Math.min(start + 1, ALBUM_MAX_PAGES);
    setRedistributeModal({ pages: start, confirmed: false, reverse: false });
  };

  const executeRedistribute = () => {
    // Doble cinturón: aunque el botón esté deshabilitado sin la casilla marcada,
    // no se toca el álbum si llega aquí sin confirmar o con las páginas bloqueadas.
    if (!redistributeModal || !redistributeModal.confirmed || pagesLocked) return;
    const totalPages = redistributeModal.pages;
    const photoCount = safePhotos.flat().filter(p => p && p.trim() !== '').length;

    // Regla 1 antes de tocar nada: si esas fotos no caben exactamente en esas
    // páginas, el álbum se queda como está y se explica por qué.
    const redistributed = redistributeAlbum(currentAlbumState(), totalPages, albumConfig, { reverse: redistributeModal.reverse });
    if (!redistributed) {
      // Aquí no hay páginas en blanco reservadas: se reparte sobre el álbum entero.
      const result = checkFeasibility(photoCount, totalPages, distributionVariant, { maxPages: ALBUM_MAX_PAGES });
      setRedistributeModal(null);
      setAlbumWarning(feasibilityMessage(photoCount, totalPages, result));
      return;
    }

    // Cerrar cualquier panel abierto: sus índices apuntan al álbum anterior.
    exitReorderMode();
    setEditingPageIndex(null);
    setAdvancedSettingsModal(null);
    setCropModalData(null);
    setEditingTextSlot(null);

    applyAlbumState(redistributed);
    setNumPages(totalPages);
    setRedistributeModal(null);
    setAlbumWarning(t(redistributeModal.reverse ? 'organizer.redistributedReverse' : 'organizer.redistributed', { photos: photoCount, pages: totalPages }));
  };

  const handleAddPage = (index: number) => {
    if (pagesLocked) return;
    if (photos.length >= 249) {
      alert('Límite máximo de 250 páginas alcanzado.');
      return;
    }
    // Routed through the AlbumState abstraction: each PageState carries its own
    // crops/texts keyed by local photoIndex, so splicing pages into the array
    // keeps them correctly associated automatically — no manual reindexing of
    // photoCrops/textBoxSlots keys required (unlike a raw photos.splice would).
    applyAlbumState(albumInsertBlankPages(currentAlbumState(), index, 2));
    setNumPages(photos.length + 2);
  };

  const handleDeletePage = (index: number) => {
    if (pagesLocked) return;
    if (photos.length <= 40) {
      alert(t('organizer.minPagesReached') || 'Minimum of 40 pages required.');
      return;
    }
    const countPhotos = (i: number) => (photos[i] || []).filter(p => p && p.trim() !== '').length;
    const photoCount = countPhotos(index);
    const willDeleteCompanion = photos.length > 41;
    const companionOptions = willDeleteCompanion
      ? [index - 1, index + 1]
          .filter(i => i >= 0 && i < photos.length)
          .map(i => ({ index: i, photoCount: countPhotos(i) }))
      : [];
    // Con una sola opción (páginas de los extremos) queda elegida; con dos, decide el usuario.
    const selectedCompanion = companionOptions.length === 1 ? companionOptions[0].index : null;
    setDeletePageConfirm({ pageIndex: index, photoCount, companionOptions, selectedCompanion });
  };

  const executeDeletePage = (index: number, companionIndex: number | null) => {
    // El usuario ya confirmó viendo el número de fotos de la página y de la compañera
    // que eligió, de ahí allowPhotoDeletion. El reindexado de crops/textos/layouts lo hace
    // deletePages de forma atómica (antes eran ~40 líneas manuales aquí).
    const indices = companionIndex !== null ? [index, companionIndex] : [index];
    const result = albumDeletePages(currentAlbumState(), indices, { allowPhotoDeletion: true });

    applyKeepingPhotos(result.state);
    setNumPages(result.state.length);
    setEditingPageIndex(null);
    setAdvancedSettingsModal(null);
    setDeletePageConfirm(null);
  };

  const handleMovePage = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= photos.length) return;
    applyAlbumState(albumSwapPages(currentAlbumState(), index, targetIndex));
    setEditingPageIndex(targetIndex);
  };

  const exitReorderMode = () => {
    setReorderTargetPage(null);
    setReorderMultiPages(null);
    setReorderMultiTargeting(false);
  };

  // Entra al modo de mover páginas, con `initial` ya marcadas.
  const startMultiReorder = (initial: number[] = []) => {
    setReorderMultiPages(initial);
    setReorderTargetPage(null);
    setReorderMultiTargeting(false);
  };

  const toggleMultiReorderPage = (pageIndex: number) => {
    setReorderMultiPages(prev => {
      const cur = prev ?? [];
      return cur.includes(pageIndex) ? cur.filter(i => i !== pageIndex) : [...cur, pageIndex];
    });
  };

  const handleMovePagesNextTo = (target: number, position: 'before' | 'after') => {
    if (!reorderMultiPages || reorderMultiPages.length === 0) return;
    applyAlbumState(albumMovePagesToIndex(currentAlbumState(), reorderMultiPages, target, position));
    exitReorderMode();
  };

  const handlePageLongPress = (pageIndex: number, e: React.PointerEvent) => {
    const startX = e.clientX;
    const startY = e.clientY;

    const cancel = () => {
      if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; }
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', cancel);
      document.removeEventListener('pointercancel', cancel);
    };

    const onMove = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) > 10 || Math.abs(ev.clientY - startY) > 10) cancel();
    };

    longPressTimerRef.current = setTimeout(() => {
      cancel();
      if (navigator.vibrate) navigator.vibrate(60);
      startMultiReorder([pageIndex]);
    }, 200);

    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', cancel);
    document.addEventListener('pointercancel', cancel);
  };

  // Abre la confirmación. El borrado real vive en executeRemovePhotoFromPage.
  const handleRemovePhotoFromPage = (pageIndex: number, photoIndex: number) => {
    setDeleteSlotConfirm({
      kind: 'photo',
      pageIndex,
      photoIndex,
      url: photos[pageIndex]?.[photoIndex] || '',
    });
  };

  const executeRemovePhotoFromPage = (pageIndex: number, photoIndex: number) => {
    if (isManualAlbum) {
      sendPhotoToDrawer(pageIndex, photoIndex);
      setDeleteSlotConfirm(null);
      return;
    }
    const newPhotos = [...photos];
    const pagePhotos = [...newPhotos[pageIndex]];
    pagePhotos[photoIndex] = '';

    while (pagePhotos.length > 0 && (!pagePhotos[pagePhotos.length - 1] || pagePhotos[pagePhotos.length - 1].trim() === '')) {
      pagePhotos.pop();
    }

    newPhotos[pageIndex] = pagePhotos;
    onPhotosChange(newPhotos);

    // Limpiar la firma del slot eliminado para permitir re-subida sin falso positivo
    const newSigs = [...fileSignatures];
    if (newSigs[pageIndex]) {
      const pageSigs = [...newSigs[pageIndex]];
      pageSigs[photoIndex] = '';
      newSigs[pageIndex] = pageSigs;
      setFileSignatures(newSigs);
    }

    const newCropsRemove = { ...photoCrops };
    delete newCropsRemove[`${pageIndex}-${photoIndex}`];
    onPhotoCropsChange(newCropsRemove);

    const newTextsRemove = { ...textBoxSlots };
    if (newTextsRemove[pageIndex]) {
      const pageTexts = { ...newTextsRemove[pageIndex] };
      delete pageTexts[photoIndex];
      if (Object.keys(pageTexts).length === 0) delete newTextsRemove[pageIndex];
      else newTextsRemove[pageIndex] = pageTexts;
      onTextBoxSlotsChange(newTextsRemove);
    }

    setDeleteSlotConfirm(null);
  };

  const handleMovePhotoWithinPage = (pageIndex: number, photoIndex: number, direction: 'left' | 'right') => {
    if (direction === 'left' && photoIndex === 0) return;
    const currentVariant = pageLayoutVariants[pageIndex] || getNextAllowed(photos[pageIndex].length);
    if (direction === 'right' && photoIndex >= currentVariant - 1) return;

    const newPhotos = [...photos];
    const pagePhotos = [...newPhotos[pageIndex]];
    const targetIndex = direction === 'left' ? photoIndex - 1 : photoIndex + 1;
    
    while (pagePhotos.length <= Math.max(photoIndex, targetIndex)) {
      pagePhotos.push('');
    }
    
    [pagePhotos[photoIndex], pagePhotos[targetIndex]] = [pagePhotos[targetIndex], pagePhotos[photoIndex]];
    
    while (pagePhotos.length > 0 && (!pagePhotos[pagePhotos.length - 1] || pagePhotos[pagePhotos.length - 1].trim() === '')) {
      pagePhotos.pop();
    }
    newPhotos[pageIndex] = pagePhotos;
    onPhotosChange(newPhotos);

    const currentCrop = photoCrops[`${pageIndex}-${photoIndex}`];
    const targetCrop = photoCrops[`${pageIndex}-${targetIndex}`];
    const newCrops = { ...photoCrops };
    if (currentCrop) newCrops[`${pageIndex}-${targetIndex}`] = currentCrop;
    else delete newCrops[`${pageIndex}-${targetIndex}`];
    if (targetCrop) newCrops[`${pageIndex}-${photoIndex}`] = targetCrop;
    else delete newCrops[`${pageIndex}-${photoIndex}`];
    onPhotoCropsChange(newCrops);

    const currentText = textBoxSlots[pageIndex]?.[photoIndex];
    const targetText = textBoxSlots[pageIndex]?.[targetIndex];
    const newTexts = { ...textBoxSlots };
    if (!newTexts[pageIndex]) newTexts[pageIndex] = {};
    
    if (currentText) newTexts[pageIndex][targetIndex] = currentText;
    else delete newTexts[pageIndex][targetIndex];
    
    if (targetText) newTexts[pageIndex][photoIndex] = targetText;
    else delete newTexts[pageIndex][photoIndex];
    
    if (Object.keys(newTexts[pageIndex]).length === 0) delete newTexts[pageIndex];
    onTextBoxSlotsChange(newTexts);
  };

  const handleSwapPhotosOnPage = (pageIndex: number, fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    applyAlbumState(albumSwapPhotosOnPage(currentAlbumState(), pageIndex, fromIndex, toIndex));
  };

  // Moves a single photo (with its crop) to a different page, chosen via the
  // thumbnail picker opened after dropping on the "send to another page" zone.
  // Wrapped in try/catch: an uncaught exception here (e.g. stale indices if the
  // album changed between drag-start and picking a target) must never crash
  // the render tree and leave the whole editor unresponsive.
  const handleSendPhotoToPage = (pageIndex: number, photoIndex: number, targetPage: number) => {
    try {
      const result = albumMovePhotoToPage(currentAlbumState(), pageIndex, photoIndex, targetPage, albumConfig);
      if (!result.success) {
        alert(t('organizer.sendNoRoom', { page: targetPage + 1 }));
        return;
      }
      applyAlbumState(result.state);
    } catch (err) {
      console.error('handleSendPhotoToPage failed:', err);
      alert(t('organizer.sendFailed'));
    } finally {
      setSendPhotoPicker(null);
    }
  };

  // Envía varias fotos marcadas a otra página. Todo o nada: si no caben todas,
  // no se mueve ninguna y se avisa cuántas caben.
  const handleSendPhotosToPage = (pageIndex: number, photoIndexes: number[], targetPage: number) => {
    try {
      const result = albumMovePhotosToPage(currentAlbumState(), pageIndex, photoIndexes, targetPage, albumConfig);
      if (!result.success) {
        alert(
          result.room > 0
            ? `En la página ${targetPage + 1} solo caben ${result.room} foto(s) más. Elige otra página o marca menos fotos.`
            : t('organizer.sendNoRoom', { page: targetPage + 1 })
        );
        return;
      }
      applyAlbumState(result.state);
      setPhotoMultiSelect(null);
    } catch (err) {
      console.error('handleSendPhotosToPage failed:', err);
      alert(t('organizer.sendFailed'));
    } finally {
      setSendPhotoPicker(null);
    }
  };

  // Intercambia la foto con un hueco concreto de otra página. Funciona aunque la
  // página destino esté llena (ninguna página cambia su número de huecos).
  const handleSwapPhotoWithPage = (pageIndex: number, photoIndex: number, targetPage: number, targetIndex: number) => {
    try {
      applyAlbumState(albumSwapPhotosBetweenPages(currentAlbumState(), pageIndex, photoIndex, targetPage, targetIndex));
    } catch (err) {
      console.error('handleSwapPhotoWithPage failed:', err);
      alert(t('organizer.sendFailed'));
    } finally {
      setSendPhotoPicker(null);
    }
  };

  const handleDragStart = useCallback((pageIndex: number, photoIndex: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragStateRef.current = { pageIndex, fromIndex: photoIndex, toIndex: null, overTrash: false };
    setDragVisual({ pageIndex, fromIndex: photoIndex, toIndex: null, overTrash: false });

    const onMove = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      // Cajón del lienzo en blanco: soltar ahí una foto la devuelve.
      const overDrawer = !!photos[pageIndex]?.[photoIndex] && !!el?.closest('[data-drawer-zone]');
      if (dragStateRef.current && !!dragStateRef.current.overDrawer !== overDrawer) {
        dragStateRef.current.overDrawer = overDrawer;
        setDragVisual(prev => prev ? { ...prev, overDrawer } : null);
      }
      if (overDrawer) {
        if (dragStateRef.current) { dragStateRef.current.toIndex = null; dragStateRef.current.overTrash = false; }
        setDragVisual(prev => prev && (prev.toIndex !== null || prev.overTrash) ? { ...prev, toIndex: null, overTrash: false } : prev);
        return;
      }
      // Caneca del editor de página (modo Diseño): soltar ahí borra la foto.
      const trashZone = el?.closest('[data-trash-zone]');
      if (trashZone) {
        if (dragStateRef.current) { dragStateRef.current.toIndex = null; dragStateRef.current.overTrash = true; }
        setDragVisual(prev => prev ? { ...prev, toIndex: null, overTrash: true } : null);
        return;
      }
      const slot = el?.closest('[data-photo-slot]') as HTMLElement | null;
      if (slot) {
        const pIdx = parseInt(slot.dataset.pageIndex ?? '-1');
        const phIdx = parseInt(slot.dataset.photoIndex ?? '-1');
        if (pIdx === pageIndex && phIdx !== -1) {
          if (dragStateRef.current) { dragStateRef.current.toIndex = phIdx; dragStateRef.current.overTrash = false; }
          setDragVisual(prev => prev ? { ...prev, toIndex: phIdx, overTrash: false } : null);
        }
      } else if (dragStateRef.current?.overTrash) {
        // Pointer left the trash zone without entering a slot — clear the flag.
        dragStateRef.current.overTrash = false;
        setDragVisual(prev => prev ? { ...prev, overTrash: false } : null);
      }
    };

    const onUp = () => {
      // The cleanup in `finally` must always run, even if the swap/send action
      // below throws — otherwise these document-level listeners leak forever
      // and silently swallow every future pointer interaction in the app
      // (this is what caused the freeze reported after the previous attempt).
      try {
        const state = dragStateRef.current;
        if (state?.overDrawer) {
          sendPhotoToDrawer(state.pageIndex, state.fromIndex);
        } else if (state?.overTrash) {
          // Pide confirmación con el modal de siempre antes de borrar (foto o texto).
          if (photos[state.pageIndex]?.[state.fromIndex]) handleRemovePhotoFromPage(state.pageIndex, state.fromIndex);
          else if (textBoxSlots[state.pageIndex]?.[state.fromIndex]) handleRemoveTextBox(state.pageIndex, state.fromIndex);
        } else if (state && state.toIndex !== null && state.toIndex !== state.fromIndex) {
          handleSwapPhotosOnPage(state.pageIndex, state.fromIndex, state.toIndex);
        }
      } finally {
        dragStateRef.current = null;
        setDragVisual(null);
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      }
    };

    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, photoCrops, textBoxSlots]);

  const handleAddTextBox = (pageIndex: number, photoIndex: number) => {
    const newSlots = { ...textBoxSlots };
    if (!newSlots[pageIndex]) newSlots[pageIndex] = {};
    newSlots[pageIndex][photoIndex] = { text: '', fontSize: 24, fontFamily: 'Arial', color: '#000000', overflowMode: 'limit', textAlign: 'center' };
    onTextBoxSlotsChange(newSlots);
    setEditingTextSlot({ pageIndex, photoIndex });
  };

  const handleRemoveTextBox = (pageIndex: number, photoIndex: number) => {
    const text = textBoxSlots[pageIndex]?.[photoIndex]?.text || '';
    // Una caja recién creada y vacía no tiene nada que perder: se borra directo.
    if (!text.trim()) {
      executeRemoveTextBox(pageIndex, photoIndex);
      return;
    }
    setDeleteSlotConfirm({ kind: 'text', pageIndex, photoIndex, text });
  };

  const executeRemoveTextBox = (pageIndex: number, photoIndex: number) => {
    const newSlots = { ...textBoxSlots };
    if (newSlots[pageIndex]) {
      delete newSlots[pageIndex][photoIndex];
      if (Object.keys(newSlots[pageIndex]).length === 0) delete newSlots[pageIndex];
    }
    onTextBoxSlotsChange(newSlots);
    setDeleteSlotConfirm(null);
  };

  /** Proporción ancho/alto real del marco `photoIndex` de la página `pageIndex`. */
  const getTextSlotAspect = (pageIndex: number, photoIndex: number): number =>
    getAlbumPageSlots(albumPageSource, pageIndex, sizeStr)[photoIndex]?.aspect ?? 1;

  const updateTextBox = (pageIndex: number, photoIndex: number, updates: any) => {
    const newSlots = { ...textBoxSlots };
    if (newSlots[pageIndex] && newSlots[pageIndex][photoIndex]) {
      const merged = { ...newSlots[pageIndex][photoIndex], ...updates };
      // Al subir la letra o volver a 'limit', lo que ya no cabe en el marco se
      // recorta (escribir ya lo frena el editor). Solo en esos cambios: cambiar
      // color o alineación nunca le quita texto a una caja vieja.
      if (typeof merged.text === 'string' && ('fontSize' in updates || 'overflowMode' in updates || 'fontFamily' in updates)) {
        merged.text = clampTextForMode(merged.text, merged.fontSize || 24, merged.overflowMode || 'limit', {
          aspect: getTextSlotAspect(pageIndex, photoIndex),
          fontFamily: merged.fontFamily,
          marks: merged.marks,
        });
      }
      // Los estilos por carácter siguen al texto: si se recortó, se recortan con él.
      if (typeof merged.text === 'string') merged.marks = normalizeMarks(merged.text, merged.marks);
      newSlots[pageIndex][photoIndex] = merged;
      onTextBoxSlotsChange(newSlots);
    }
  };

  // ── Unified album-state helpers ──────────────────────────────────────────────

  const albumConfig: AlbumConfig = { allowedPhotosPerPage, maxPages: 250 };

  // Espejo de las props leído por currentAlbumState(). Antes se leían las closures,
  // y un useCallback con deps incompletas (handleDragStart no incluía pageLayouts,
  // pageLayoutVariants ni fileSignatures) podía revertir la variante a un valor viejo
  // y más pequeño al soltar una foto.
  const propsRef = useRef({ photos, photoCrops, textBoxSlots, pageLayouts, pageLayoutVariants, fileSignatures });
  useEffect(() => {
    propsRef.current = { photos, photoCrops, textBoxSlots, pageLayouts, pageLayoutVariants, fileSignatures };
  });

  const currentAlbumState = (): AlbumState => {
    const p = propsRef.current;
    return fromPropsToAlbumState(
      p.photos, p.photoCrops, p.textBoxSlots, p.pageLayouts, p.pageLayoutVariants, p.fileSignatures
    );
  };

  /** Traduce los avisos de albumStateUtils a un mensaje para el banner. */
  const reportWarnings = (warnings: AlbumWarning[]) => {
    for (const w of warnings) {
      if (w.code === 'max_pages_reached') {
        setAlbumWarning(
          t('organizer.warnMaxPages', { photos: w.unplacedPhotos, max: albumConfig.maxPages })
        );
        return;
      }
      if (w.code === 'refused_photo_deletion') {
        setAlbumWarning(
          t('organizer.warnRefusedDeletion', { pages: w.pages.map(p => p + 1).join(', ') })
        );
        return;
      }
      if (w.code === 'photos_moved' && w.count > 0) {
        setAlbumWarning(t('organizer.warnMoved', { photos: w.count, page: w.toPage + 1 }));
        return;
      }
      if (w.code === 'photos_deleted' && w.count > 0) {
        setAlbumWarning(`Se eliminaron ${w.count} foto(s).`);
        return;
      }
    }
  };

  /** Aplica un AlbumOpResult: primero el estado, luego el aviso si lo hubo. */
  const applyOpResult = (result: AlbumOpResult) => {
    applyAlbumState(result.state);
    reportWarnings(result.warnings);
  };

  // Fires all 6 onChange callbacks in one React 18 auto-batched update so the
  // parent never reads a partially-updated state between callbacks.
  const applyAlbumState = useCallback((newState: AlbumState) => {
    const p = fromAlbumStateToProps(newState);
    onPhotosChange(p.photos);
    onPhotoCropsChange(p.photoCrops);
    onTextBoxSlotsChange(p.textBoxSlots);
    onPageLayoutsChange(p.pageLayouts);
    onPageLayoutVariantsChange(p.pageLayoutVariants);
    setFileSignatures(p.fileSignatures);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onPhotosChange, onPhotoCropsChange, onTextBoxSlotsChange, onPageLayoutsChange, onPageLayoutVariantsChange]);

  // ── End unified helpers ──────────────────────────────────────────────────────

  // Al reducir el layout, la página origen se compacta ANTES de repartir el
  // excedente: así el `splice(newVariant)` de estas operaciones corta sobre un
  // array denso y mueve/borra las fotos reales del final, no las que quedaban
  // detrás de un hueco. Es composición pura (compactPage no muta), así que no
  // hay estado intermedio ni riesgo de leer un propsRef desactualizado cuando
  // la acción llega desde el modal en un click posterior.
  const compactedStateFor = (pageIndex: number): AlbumState =>
    albumCompactPage(currentAlbumState(), pageIndex);

  const applyRippleShift = (startIndex: number, newVariant: number) => {
    applyOpResult(albumRippleShift(compactedStateFor(startIndex), startIndex, newVariant, albumConfig, setNumPages));
  };

  const applyPullShift = (startIndex: number, newVariant: number) => {
    applyAlbumState(albumPullShift(currentAlbumState(), startIndex, newVariant, albumConfig));
  };

  const applyIncreaseVariantOnly = (pageIndex: number, newVariant: number) => {
    onPageLayoutVariantsChange({ ...pageLayoutVariants, [pageIndex]: newVariant });
  };

  /**
   * Una foto que no pinta suele ser una `blob:` muerta: iOS descartó la pestaña
   * y la URL ya no resuelve, aunque los bytes sigan en la copia de IndexedDB.
   * Los fallos se juntan 200 ms y se resuelven en UNA sola actualización del
   * álbum: al volver al editor fallan decenas de imágenes a la vez y aplicarlas
   * de una en una haría que cada recuperación pisara a la anterior.
   */
  const recoverBrokenPhotos = async () => {
    const urls = Array.from(brokenQueueRef.current);
    brokenQueueRef.current.clear();
    if (urls.length === 0) return;

    const pending = new Set(urls);
    const signatureByUrl = new Map<string, string>();
    const p = propsRef.current;
    p.photos.forEach((page, i) => {
      page.forEach((url, j) => {
        if (url && pending.has(url) && !signatureByUrl.has(url)) {
          signatureByUrl.set(url, p.fileSignatures[i]?.[j] ?? '');
        }
      });
    });

    let state = currentAlbumState();
    let drawer = drawerRef.current;
    const stillBroken: string[] = [];
    const recoveredPairs: [string, string][] = [];

    for (const url of urls) {
      const signature = signatureForUrl(url) || signatureByUrl.get(url) || '';
      const tries = recoveryCountRef.current.get(signature) ?? 0;
      const stored = signature && tries < 2 ? await findPendingPhotoBySignature(signature) : null;
      if (!stored) {
        // Sin copia en el dispositivo, pero ya subida: se usa la de la nube.
        const remote = uploadedUrlMap?.[url];
        if (remote && remote !== url) {
          state = replacePhotoUrl(state, url, remote);
          drawer = drawer.map(u => (u === url ? remote : u));
          recoveredPairs.push([url, remote]);
        } else {
          stillBroken.push(url);
        }
        continue;
      }
      recoveryCountRef.current.set(signature, tries + 1);
      let newUrl: string;
      try {
        newUrl = URL.createObjectURL(stored.blob);
        registerPhotoSignature(newUrl, signature);
      } catch {
        stillBroken.push(url);
        continue;
      }
      state = replacePhotoUrl(state, url, newUrl);
      drawer = drawer.map(u => (u === url ? newUrl : u));
      recoveredPairs.push([url, newUrl]);
    }

    if (recoveredPairs.length > 0) {
      applyAlbumState(state);
      if (isManualAlbum) setDrawer(drawer);
      // La info de baja resolución va indexada por URL: se traslada a la nueva.
      setLowResInfo(prev => {
        const moved: Record<string, {width: number, height: number}> = {};
        recoveredPairs.forEach(([oldUrl, newUrl]) => { if (prev[oldUrl]) moved[newUrl] = prev[oldUrl]; });
        return Object.keys(moved).length > 0 ? { ...prev, ...moved } : prev;
      });
      setAlbumWarning(t('organizer.recovered', { photos: recoveredPairs.length }));
    }
    if (stillBroken.length > 0) {
      stillBroken.forEach(url => loadFailedRef.current.add(url));
      setBrokenPhotoUrls(prev => {
        const next = new Set(prev);
        stillBroken.forEach(url => next.add(url));
        return next;
      });
      setShowBrokenBanner(true);
    }
  };

  // handlePhotoError se pasa a los hijos con dependencias vacías (no debe recrearse
  // en cada render), así que la recuperación se llama a través de un ref siempre al día.
  const recoverBrokenPhotosRef = useRef(recoverBrokenPhotos);
  useEffect(() => { recoverBrokenPhotosRef.current = recoverBrokenPhotos; });

  const handlePhotoError = useCallback((url: string) => {
    brokenQueueRef.current.add(url);
    if (brokenFlushTimerRef.current) clearTimeout(brokenFlushTimerRef.current);
    brokenFlushTimerRef.current = setTimeout(() => { void recoverBrokenPhotosRef.current(); }, 200);
  }, []);

  useEffect(() => () => {
    if (brokenFlushTimerRef.current) clearTimeout(brokenFlushTimerRef.current);
  }, []);

  // Una foto que había fallado terminó cargando (volvió la red): ya no está rota.
  useEffect(() => onPhotoLoaded(url => {
    if (!loadFailedRef.current.delete(url)) return;
    setBrokenPhotoUrls(prev => {
      const next = new Set(prev);
      next.delete(url);
      return next;
    });
  }), []);

  // Cierra los huecos de la página y fija la nueva variante en una sola
  // actualización: el excedente cabía entero una vez reacomodado.
  const applyCompactAndSetVariant = (pageIndex: number, newVariant: number) => {
    const compacted = compactedStateFor(pageIndex);
    applyAlbumState(compacted.map((p, i) => (i === pageIndex ? { ...p, variant: newVariant } : p)));
  };

  // Treated as a bounded ripple: cascade stops naturally when no more overflow.
  const applyIncreaseNextPageVariant = (pageIndex: number, newVariant: number) => {
    applyOpResult(albumRippleShift(compactedStateFor(pageIndex), pageIndex, newVariant, albumConfig, setNumPages));
  };

  const applyDeleteOverflow = (pageIndex: number, newVariant: number) => {
    const result = albumDeleteOverflow(compactedStateFor(pageIndex), pageIndex, newVariant);
    if (!isManualAlbum) { applyOpResult(result); return; }
    const returned = applyKeepingPhotos(result.state);
    if (returned > 0) notifyDrawer(t('organizer.drawerReturned', { photos: returned }));
  };

  const applyMoveToSpecificPage = (pageIndex: number, newVariant: number, targetPage: number) => {
    applyOpResult(albumMoveOverflowToPage(compactedStateFor(pageIndex), pageIndex, newVariant, targetPage, albumConfig, setNumPages));
  };

  // ── Cambio de tamaño del álbum (B5) ──────────────────────────────────────────
  // Al pasar a un formato con menos fotos por página (Cuadrado admitía 9 y
  // Horizontal/Vertical 6 hasta noviembre de 2026; hoy los tres llegan a 9),
  // las fotos sobrantes de cada página quedaban fuera del render sin aviso
  // ninguno. Ahora se detecta y se ofrece redistribuirlas.
  const prevMaxAllowedRef = useRef(allowedPhotosPerPage[allowedPhotosPerPage.length - 1]);
  useEffect(() => {
    const max = allowedPhotosPerPage[allowedPhotosPerPage.length - 1];
    if (max >= prevMaxAllowedRef.current) {
      prevMaxAllowedRef.current = max;
      return;
    }
    const impact = analyzeConfigChange(currentAlbumState(), albumConfig);
    if (impact.photosAtRisk > 0) {
      setSizeMigrationModal(impact);
    } else {
      prevMaxAllowedRef.current = max;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedPhotosPerPage.join(',')]);

  // ── Variantes guardadas que el formato ya no admite ──────────────────────────
  // Un álbum puede traer un conteo que su formato no maqueta: páginas de 5 del
  // reparto "a ojo" anterior, o un conteo que dejó de existir en el pliego (en
  // vertical no hubo página de 4 hasta septiembre de 2026). El editor ya las
  // pinta con la variante siguiente vía getRenderSlotCount; si no se guarda ese
  // ajuste, el PDF de impresión sigue leyendo el conteo viejo y sale una página
  // distinta a la que se aprobó. Aquí se normaliza el estado guardado.
  // Las variantes por encima del máximo del formato no se tocan aquí: de esas se
  // ocupa el modal de migración de arriba, que además reparte las fotos.
  useEffect(() => {
    const max = allowedPhotosPerPage[allowedPhotosPerPage.length - 1];
    const normalized: Record<number, number> = {};
    let changed = false;
    for (const [key, variant] of Object.entries(pageLayoutVariants)) {
      if (variant > max || allowedPhotosPerPage.includes(variant)) {
        normalized[Number(key)] = variant;
        continue;
      }
      normalized[Number(key)] = getNextAllowed(variant);
      changed = true;
    }
    if (changed) onPageLayoutVariantsChange(normalized);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedPhotosPerPage.join(','), pageLayoutVariants]);

  const applySizeMigration = () => {
    const result = migrateAlbumToConfig(currentAlbumState(), albumConfig, setNumPages);
    if (result.warnings.some(w => w.code === 'max_pages_reached')) {
      reportWarnings(result.warnings);
      return;
    }
    applyAlbumState(result.state);
    prevMaxAllowedRef.current = allowedPhotosPerPage[allowedPhotosPerPage.length - 1];
    setSizeMigrationModal(null);
  };

  const handleVariantSelect = (opt: number) => {
    if (advancedSettingsModal === null) return;
    const pageIndex = advancedSettingsModal;
    const currentLen = photos[pageIndex].length;
    // Los huecos intermedios (un `''` de una foto borrada) no son excedente: al
    // reducir se cierran y la página se reacomoda. Por eso lo que manda aquí es
    // el número de slots OCUPADOS, no la longitud cruda del array.
    const occupied = occupiedSlotCount(currentAlbumState()[pageIndex]);

    // Lienzo en blanco: cambiar el diseño nunca trae ni empuja fotos de otras
    // páginas. Lo que no quepa vuelve al cajón.
    if (isManualAlbum) {
      const page = currentAlbumState()[pageIndex];
      const span = Math.max(page.photos.length, ...Object.keys(page.texts).map(i => Number(i) + 1));
      if (opt >= span) { applyIncreaseVariantOnly(pageIndex, opt); return; }
      if (opt >= occupied) { applyCompactAndSetVariant(pageIndex, opt); return; }
      const compacted = compactedStateFor(pageIndex)[pageIndex];
      // Un texto no tiene cajón al que volver: con textos de por medio, que decida el cliente.
      if (!Object.keys(compacted.texts).some(i => Number(i) >= opt)) { applyDeleteOverflow(pageIndex, opt); return; }
    }

    if (opt > currentLen) {
        let totalAhead = 0;
        for(let i = pageIndex + 1; i < photos.length; i++) totalAhead += photos[i].length;

        if (totalAhead > 0) {
            setLayoutChangeModal({ type: 'increase', pageIndex, newVariant: opt, overflowCount: 0 });
        } else {
            applyIncreaseVariantOnly(pageIndex, opt);
        }
    } else if (opt >= occupied) {
        // Cabe todo una vez cerrados los huecos: no hay nada que repartir.
        applyCompactAndSetVariant(pageIndex, opt);
    } else {
        const maxForNext = allowedPhotosPerPage[allowedPhotosPerPage.length - 1];
        const nextPageLen = photos[pageIndex + 1]?.length || 0;
        const overflowCount = occupied - opt;

        const isNextPageFull = (nextPageLen + overflowCount > maxForNext);

        if (isNextPageFull && pageIndex < photos.length - 1) {
            applyRippleShift(pageIndex, opt);
        } else {
            setSelectedTargetPage(pageIndex + 1 < photos.length ? pageIndex + 1 : 0);
            setLayoutChangeModal({ type: 'decrease', pageIndex, newVariant: opt, overflowCount });
        }
    }
  };

  // ==========================================================================
  // LÓGICA DE DETECCIÓN Y ELIMINACIÓN DE PÁGINAS VACÍAS
  // ==========================================================================
  const handleComplete = (opts?: { ignoreDrawer?: boolean }) => {
    if (isSaving) return;
    if (isManualAlbum) {
      if (!safePhotos.flat().some(p => p && p.trim() !== '')) {
        notifyDrawer(t('organizer.drawerNothingPlaced'));
        return;
      }
      if (drawerPhotos.length > 0 && !opts?.ignoreDrawer) {
        setLeftoverConfirm(true);
        return;
      }
    }
    const emptyPageIndices = safePhotos.reduce((acc, pagePhotos, index) => {
      // Verificamos si al menos una foto existe y no es un string vacío
      const hasPhotos = pagePhotos.some(p => p && p.trim() !== '');
      const hasText = textBoxSlots[index] && Object.keys(textBoxSlots[index]).length > 0;
      if (!hasPhotos && !hasText) acc.push(index);
      return acc;
    }, [] as number[]);

    if (emptyPageIndices.length > 0) {
      setEmptyPagesModalData({
        indices: emptyPageIndices,
        isOdd: emptyPageIndices.length % 2 !== 0,
        totalCurrent: safePhotos.length
      });
      return;
    }
    if (onComplete) onComplete();
  };

  /**
   * Con un número impar de páginas vacías hay que sacrificar una página más para
   * que el álbum mantenga un número par. `findCompanionPage` elige cuál, dando
   * prioridad absoluta a las páginas SIN contenido.
   *
   * Antes, la rama `delete-companion` empujaba directamente la página compañera
   * —que por construcción tiene fotos— y, si no encontraba ningún bloque suelto,
   * caía en `indicesToDelete.push(lastEmpty - 1)`: una página elegida a ciegas,
   * sin comprobar si estaba vacía y sin avisar. Ocurría en el último clic antes
   * del checkout.
   */
  const pageHasContent = (idx: number) => {
    const p = photos[idx] || [];
    return p.some(ph => ph && ph.trim() !== '') ||
           (textBoxSlots[idx] && Object.keys(textBoxSlots[idx]).length > 0);
  };

  const findCompanionPage = (emptyIndices: number[]): number | null => {
    const alreadySelected = new Set(emptyIndices);
    const blocks = new Map<number, number[]>();
    emptyIndices.forEach(idx => {
      const block = Math.floor(idx / 2);
      if (!blocks.has(block)) blocks.set(block, []);
      blocks.get(block)!.push(idx);
    });

    // 1º) Compañeras que también están vacías (borrado indoloro).
    for (const pages of blocks.values()) {
      if (pages.length !== 1) continue;
      const companion = pages[0] % 2 === 0 ? pages[0] + 1 : pages[0] - 1;
      if (companion >= 0 && companion < photos.length &&
          !alreadySelected.has(companion) && !pageHasContent(companion)) {
        return companion;
      }
    }
    // 2º) Compañera con contenido: válida, pero el botón lo dice explícitamente.
    for (const pages of blocks.values()) {
      if (pages.length !== 1) continue;
      const companion = pages[0] % 2 === 0 ? pages[0] + 1 : pages[0] - 1;
      if (companion >= 0 && companion < photos.length && !alreadySelected.has(companion)) {
        return companion;
      }
    }
    // Sin candidato: la opción se deshabilita en la UI (nada de elegir a ciegas).
    return null;
  };

  const executeDeleteEmptyPages = (strategy: 'even' | 'delete-companion' | 'keep-one-blank') => {
    if (!emptyPagesModalData) return;
    let indicesToDelete = [...emptyPagesModalData.indices];
    let allowPhotoDeletion = false;

    if (strategy === 'delete-companion') {
      const companion = findCompanionPage(indicesToDelete);
      if (companion === null) {
        setAlbumWarning(t('organizer.noCompanionPage'));
        return;
      }
      indicesToDelete.push(companion);
      // El usuario aceptó explícitamente en el botón que esa página tiene contenido.
      allowPhotoDeletion = pageHasContent(companion);
    } else if (strategy === 'keep-one-blank') {
      indicesToDelete.pop();
    }

    if (photos.length - indicesToDelete.length < 40) {
      setAlbumWarning(t('organizer.wouldGoBelowMin'));
      return;
    }

    const result = albumDeletePages(currentAlbumState(), indicesToDelete, { allowPhotoDeletion });
    if (result.warnings.some(w => w.code === 'refused_photo_deletion')) {
      reportWarnings(result.warnings);
      return;
    }

    applyKeepingPhotos(result.state);
    setNumPages(result.state.length);
    setEmptyPagesModalData(null);
  };

  const currentEditingText = editingTextSlot ? textBoxSlots[editingTextSlot.pageIndex]?.[editingTextSlot.photoIndex] : null;
  // Forma real del marco que se edita: lo que cabe y la vista previa salen de ella.
  const editingTextAspect = editingTextSlot ? getTextSlotAspect(editingTextSlot.pageIndex, editingTextSlot.photoIndex) : 1;
  const editingOverflowMode: TextOverflowMode = currentEditingText?.overflowMode || 'limit';
  const editingTextShape = { aspect: editingTextAspect, fontFamily: currentEditingText?.fontFamily, marks: currentEditingText?.marks };

  const renderDuplicateModal = () => {
    if (!duplicateModal) return null;
    return (
      <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[210] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="my-auto bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 sm:p-8 animate-in zoom-in-95 duration-200 text-center">
          <div className="w-16 h-16 bg-amber-100 text-amber-500 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h3 className="text-xl font-bold text-gray-900 mb-2">Foto repetida</h3>
          <p className="text-sm text-gray-500 mb-4">
            <RichText text={t('organizer.duplicateDesc', { name: duplicateModal.file.name })} />
          </p>
          <div className="w-full aspect-square bg-gray-100 rounded-xl overflow-hidden mb-6">
            <img
              src={duplicateModal.previewUrl}
              className="w-full h-full object-contain"
              alt="Foto duplicada"
            />
          </div>
          <div className="flex gap-3">
            <button
              onClick={duplicateModal.onCancel}
              className="flex-1 py-3 bg-white border-2 border-gray-200 text-gray-700 font-bold rounded-xl hover:bg-gray-50 transition-all"
            >
              Elegir otra
            </button>
            <button
              onClick={duplicateModal.onConfirm}
              className="flex-1 py-3 bg-black text-white font-bold rounded-xl hover:bg-gray-800 transition-all"
            >
              Usar de todos modos
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Editor de página 2.0: escribe de una vez los recortes que cambiaron en la
  // página. Lee los recortes por ref porque el lienzo puede guardar al
  // desmontarse (cerrar / cambiar de página), con un render ya viejo.
  const photoCropsRef = useRef(photoCrops);
  photoCropsRef.current = photoCrops;
  const commitPageCrops = (pageIndex: number, updates: Record<number, { x: number; y: number; zoom: number; rotation: number }>) => {
    const next = { ...photoCropsRef.current };
    for (const [photoIndex, crop] of Object.entries(updates)) next[`${pageIndex}-${photoIndex}`] = crop;
    photoCropsRef.current = next;
    onPhotoCropsChange(next);
  };

  /** Pasar a otra página sin cerrar el editor. */
  const goToEditorPage = (target: number) => {
    if (target < 0 || target >= safePhotos.length) return;
    setSendPhotoPicker(null);
    setAdvancedSettingsModal(target);
    setEditingPageIndex(target);
  };

  const renderAdvancedSettingsModal = () => {
    if (advancedSettingsModal === null) return null;
    const pageIndex = advancedSettingsModal;
    if (!photos || !photos[pageIndex]) return null;

    const pagePhotos = photos[pageIndex];
    const currentVariant = getRenderSlotCount(pageIndex, pagePhotos);
    const currentLayout = pageLayouts[pageIndex] || 'grid';
    const currentVariants = getPageVariants(currentVariant, sizeStr);
    const currentVariantId = getSelectedVariantId(currentVariant, currentLayout, sizeStr);

    const modalSlots = getAlbumPageSlots(albumPageSource, pageIndex, sizeStr);
    const lowResSlots = modalSlots.flatMap((slot, photoIndex) =>
      slot.photo && lowResInfo[slot.photo]
        ? [{ photo: slot.photo, photoIndex, ...lowResInfo[slot.photo] }]
        : []
    );
    const lowResNumberBySlot = new Map(lowResSlots.map((s, n) => [s.photoIndex, n + 1]));
    const pageHasPhotos = modalSlots.some(s => s.photo);
    const emptySlotCount = emptySlotIndexes(
      { photos: pagePhotos, crops: {}, texts: textBoxSlots[pageIndex] ?? {}, variant: pageLayoutVariants[pageIndex], signatures: [] },
      albumConfig
    ).length;

    const drawerPanel = isManualAlbum ? (
      <PhotoDrawer
        key={drawerPlacement}
        photos={drawerPhotos}
        pageIndex={pageIndex}
        open={drawerOpen}
        onToggle={() => setDrawerOpen(v => !v)}
        placement={drawerPlacement}
        awaitingSlot={drawerTargetSlot !== null}
        isDropTarget={!!dragVisual?.overDrawer}
        brokenUrls={brokenPhotoUrls}
        onHoverSlot={setDrawerHoverSlot}
        onDropOnSlot={(drawerIndex, slotIndex) => placeDrawerPhoto(drawerIndex, pageIndex, slotIndex)}
        onPick={drawerIndex => pickDrawerPhoto(drawerIndex, pageIndex)}
        onRemove={drawerIndex => setDeleteSlotConfirm({ kind: 'drawer', drawerIndex, url: drawerPhotos[drawerIndex] })}
        onAdd={openAddToDrawer}
        addDisabled={!!editorBatchProgress}
        scrollMemory={drawerScrollRef}
        onPhotoError={handlePhotoError}
      />
    ) : null;
    const drawerAtSide = isManualAlbum && drawerPlacement === 'side';

    return (
      <>
      <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
        <div data-crop-fit-root className={`my-auto bg-white rounded-3xl shadow-2xl ${drawerAtSide ? 'max-w-6xl' : 'max-w-4xl'} w-full max-h-[min(97vh,100%)] overflow-y-auto flex flex-col animate-in zoom-in-95 duration-200`}>
          {/* Cabecera: página actual y paso a la anterior / siguiente sin cerrar */}
          <div className="sticky top-0 z-40 bg-white/95 backdrop-blur flex items-center justify-between gap-2 px-3 sm:px-6 py-2.5 sm:py-3 border-b border-gray-100">
            <div className="flex items-center gap-1 sm:gap-2 min-w-0">
              <button
                type="button"
                onClick={() => goToEditorPage(pageIndex - 1)}
                disabled={pageIndex === 0}
                className="p-2 rounded-full hover:bg-gray-100 transition-colors disabled:opacity-30 disabled:pointer-events-none"
                aria-label="Página anterior"
                title="Página anterior"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <h3 className="text-base sm:text-xl font-bold flex items-center gap-2 min-w-0">
                <Settings className="w-5 h-5 shrink-0 hidden sm:block" />
                <span className="truncate">Página {pageIndex + 1}</span>
                <span className="text-xs sm:text-sm font-medium text-gray-400 shrink-0">de {safePhotos.length}</span>
              </h3>
              <button
                type="button"
                onClick={() => goToEditorPage(pageIndex + 1)}
                disabled={pageIndex >= safePhotos.length - 1}
                className="p-2 rounded-full hover:bg-gray-100 transition-colors disabled:opacity-30 disabled:pointer-events-none"
                aria-label="Página siguiente"
                title="Página siguiente"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
            <button onClick={() => { setAdvancedSettingsModal(null); setEditingPageIndex(null); }} className="p-2 hover:bg-gray-100 rounded-full transition-colors" aria-label="Cerrar">
              <X className="w-5 h-5 sm:w-6 sm:h-6"/>
            </button>
          </div>

          <div className={`flex ${drawerAtSide ? 'flex-row' : 'flex-col'} gap-3 sm:gap-5 p-3 sm:p-5`}>
            {/* ÁREA DE EDICIÓN: la página grande, todas las fotos se encuadran a la vez */}
            <div className="flex-1 min-w-0 flex flex-col items-center">
              <PageCropWorkspace
                key={pageIndex}
                size={sizeStr}
                pageIndex={pageIndex}
                slots={modalSlots}
                interactive={photoMultiSelect === null}
                onCommitCrops={updates => commitPageCrops(pageIndex, updates)}
                mode={pageHasPhotos ? pageEditMode : 'arrange'}
                onReorderDragStart={(idx, e) => handleDragStart(pageIndex, idx, e)}
                dragFromIndex={dragVisual?.pageIndex === pageIndex ? dragVisual.fromIndex : null}
                dragToIndex={dragVisual?.pageIndex === pageIndex ? dragVisual.toIndex : drawerHoverSlot}
                dragOverTrash={dragVisual?.pageIndex === pageIndex && dragVisual.overTrash}
                onPhotoError={handlePhotoError}
                onPhotoRetry={(url, idx) => handlePhotoRetry(url, pageIndex, idx)}
                renderNonPhotoSlot={(slot, photoIndex) => (
                  <AlbumEditorPhotoSlot
                    photo={slot.photo} textBox={slot.text} crop={slot.crop} textAspect={slot.aspect}
                    inPageEditor
                    pageIndex={pageIndex} photoIndex={photoIndex}
                    photoCount={currentVariant}
                    editingPageIndex={pageIndex}
                    isDragging={dragVisual?.pageIndex === pageIndex && dragVisual?.fromIndex === photoIndex}
                    isDragTarget={(dragVisual?.pageIndex === pageIndex && dragVisual?.toIndex === photoIndex && dragVisual?.fromIndex !== photoIndex)
                      || (!slot.text && (drawerHoverSlot === photoIndex || (drawerHoverSlot === null && drawerTargetSlot === photoIndex)))}
                    onDragStart={handleDragStart}
                    handleRemovePhotoFromPage={handleRemovePhotoFromPage}
                    setEditingTextSlot={setEditingTextSlot}
                    handleRemoveTextBox={handleRemoveTextBox}
                    handleAddPhotoToPage={handleSpecificFileSelection} onPickPhoto={isManualAlbum ? pickSlotFromDrawer : pickSlotPhoto}
                    handleAddTextBox={handleAddTextBox}
                    onOpenCropModal={(pIdx, idx, aspect) => setCropModalData({ pageIndex: pIdx, photoIndex: idx, aspectRatio: aspect })}
                    onPhotoError={handlePhotoError}
                    onPhotoRetry={handlePhotoRetry}
                    t={t}
                  />
                )}
                belowCanvas={
                  photoMultiSelect === null ? (
                    pageHasPhotos ? (
                      /* Qué hace arrastrar una foto y qué opciones se ven debajo:
                         «Diseño» (cambiarla de lugar; elementos, estilo, enviar)
                         o «Encuadrar» (mover su encuadre y zoom). */
                      <div className="flex justify-center">
                        <div className="inline-flex rounded-xl bg-gray-100 p-1" role="group" aria-label="Modo de edición de la página">
                          <button
                            type="button"
                            onClick={() => setPageEditMode('arrange')}
                            aria-pressed={pageEditMode === 'arrange'}
                            className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-bold transition-colors ${pageEditMode === 'arrange' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                            title="Arrastra una foto sobre otra para cambiarlas de lugar; elige elementos y estilo de la página"
                          >
                            <LayoutGrid className="w-4 h-4" /> Diseño
                          </button>
                          <button
                            type="button"
                            onClick={() => setPageEditMode('crop')}
                            aria-pressed={pageEditMode === 'crop'}
                            className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-bold transition-colors ${pageEditMode === 'crop' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                            title="Arrastra una foto para mover su encuadre; pellizca o usa la rueda para el zoom"
                          >
                            <CropIcon className="w-4 h-4" /> Encuadrar
                          </button>
                        </div>
                      </div>
                    ) : null
                  ) : (
                    <div className="w-full max-w-md mx-auto flex flex-col gap-2 rounded-xl bg-black text-white p-3">
                      <p className="text-xs font-bold">
                        {photoMultiSelect.length === 0
                          ? 'Toca las fotos que quieres enviar a otra página'
                          : `☑ ${photoMultiSelect.length} foto${photoMultiSelect.length === 1 ? '' : 's'} marcada${photoMultiSelect.length === 1 ? '' : 's'}`}
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setSendPhotoPicker({ pageIndex, photoIndex: photoMultiSelect[0], photoIndexes: [...photoMultiSelect] })}
                          disabled={photoMultiSelect.length === 0}
                          className="flex-1 py-2 rounded-lg bg-white text-black text-xs font-bold hover:bg-gray-200 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                        >
                          Enviar a otra página →
                        </button>
                        <button
                          type="button"
                          onClick={() => setPhotoMultiSelect(null)}
                          className="px-3 py-2 rounded-lg border border-white/60 text-xs font-bold hover:bg-white/10 transition-colors"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )
                }
                designBar={
                  <>
                    {/* Izquierda: cuántos elementos y, debajo, las acciones
                        (rellenar huecos, enviar fotos a otra página). Derecha: el
                        estilo, dibujado (el nombre queda al pasar el ratón). Así
                        la barra mide lo mismo que la de encuadre y la página no
                        cambia de tamaño al pasar de un modo al otro. Si no caben
                        juntos, el estilo baja a otra línea. */}
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                      <div className="min-w-0 flex flex-col gap-2">
                        <div className="shrink-0">
                          <label className="block text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1">Elementos</label>
                          <div className="flex flex-nowrap gap-1 w-max">
                            {allowedPhotosPerPage.map(opt => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => handleVariantSelect(opt)}
                                aria-pressed={currentVariant === opt}
                                title={`${opt} ${opt === 1 ? 'elemento' : 'elementos'} en la página`}
                                className={`w-8 h-8 flex items-center justify-center rounded-lg border-2 text-xs font-bold transition-colors ${currentVariant === opt ? 'border-black bg-black text-white shadow-sm' : 'border-gray-200 bg-gray-50 text-gray-600 hover:border-black'}`}
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                        </div>
                      {/* Acciones: rellenar los huecos vacíos de una vez (un diseño de
                          6 con 3 vacíos pide 3 fotos juntas, en vez de hueco por
                          hueco) y enviar fotos a otra página (marcando 1 o varias). */}
                      {((emptySlotCount > 0 && !isManualAlbum) || (pageHasPhotos && safePhotos.length > 1)) && (
                        <div className="flex flex-wrap items-center gap-2">
                          {emptySlotCount > 0 && !isManualAlbum && (
                            <button
                              type="button"
                              onClick={() => openFillEmptySlots(pageIndex)}
                              disabled={!!editorBatchProgress}
                              title={t('organizer.emptySlotsDesc', { count: emptySlotCount }).replace(/\*\*/g, '')}
                              className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black text-white text-xs font-bold hover:bg-gray-800 transition-colors disabled:opacity-50"
                            >
                              <ImageIcon className="w-4 h-4" />
                              Rellenar {emptySlotCount === 1 ? 'el hueco' : `los ${emptySlotCount} huecos`}
                            </button>
                          )}
                          {pageHasPhotos && safePhotos.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setPhotoMultiSelect([])}
                              className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1 rounded-full border-2 border-gray-200 text-xs font-bold text-gray-600 hover:border-black hover:text-black transition-colors"
                            >
                              <ListChecks className="w-4 h-4" />
                              Enviar fotos a otra página
                            </button>
                          )}
                        </div>
                      )}
                      </div>

                      {/* El pliego define varias páginas distintas para un mismo
                          número de fotos —con 1 foto hay hasta cuatro—, así que la
                          elección se muestra dibujada. */}
                      {currentVariants.length > 1 && (
                        <div className="ml-auto min-w-0 flex flex-col items-end">
                          <label className="block text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1 text-right">Estilo</label>
                          <div className="flex flex-wrap justify-end gap-1">
                            {currentVariants.map(variant => {
                              const isCurrent = variant.id === currentVariantId;
                              return (
                                <button
                                  key={variant.id}
                                  type="button"
                                  onClick={() => onPageLayoutsChange({ ...pageLayouts, [pageIndex]: variant.id })}
                                  className={`p-1 rounded-lg border-2 transition-colors ${isCurrent ? 'border-black bg-gray-50 shadow-sm' : 'border-gray-200 bg-white hover:border-black'}`}
                                  aria-pressed={isCurrent}
                                  aria-label={variant.label}
                                  title={variant.label}
                                >
                                  <span
                                    className="relative block bg-white border border-gray-200"
                                    style={{ width: '2.25rem', aspectRatio: getPageAspectRatioCss(sizeStr) }}
                                  >
                                    {/* Borde blanco: las calles del pliego son de ~1 %,
                                        que a este tamaño no llega a medio píxel, y los
                                        marcos contiguos se fundían en un solo bloque. */}
                                    {variant.slots.map((rect, i) => (
                                      <span
                                        key={i}
                                        className={`absolute border border-white ${isCurrent ? 'bg-black' : 'bg-gray-300'}`}
                                        style={{ left: `${rect.x}%`, top: `${rect.y}%`, width: `${rect.w}%`, height: `${rect.h}%` }}
                                      />
                                    ))}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                    <p className="mt-1.5 px-1 text-[10px] leading-snug text-gray-400 truncate">
                      {pageHasPhotos ? 'Arrastra una foto sobre otra para cambiarlas de lugar' : 'Toca un marco vacío para añadir una foto o un texto'}
                    </p>
                  </>
                }
                renderSlotExtras={(slot, photoIndex) => (
                  <>
                    {/* Modo «varias fotos»: cada foto se marca/desmarca al tocarla. */}
                    {photoMultiSelect !== null && slot.photo && (() => {
                      const marked = photoMultiSelect.includes(photoIndex);
                      return (
                        <button
                          type="button"
                          onClick={() => setPhotoMultiSelect(prev => {
                            const cur = prev ?? [];
                            return cur.includes(photoIndex) ? cur.filter(i => i !== photoIndex) : [...cur, photoIndex];
                          })}
                          aria-label={`${marked ? 'Desmarcar' : 'Marcar'} foto ${photoIndex + 1}`}
                          aria-pressed={marked}
                          className={`absolute inset-0 z-30 flex items-start justify-end p-1.5 transition-colors ${
                            marked ? 'bg-black/25 ring-4 ring-inset ring-black' : 'bg-white/30 hover:bg-white/10'
                          }`}
                        >
                          <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shadow ${
                            marked ? 'bg-black border-white text-white' : 'bg-white/90 border-gray-400'
                          }`}>
                            {marked && <Check className="w-3.5 h-3.5" />}
                          </span>
                        </button>
                      );
                    })()}
                    {/* Número gris sobre la foto, solo con el detalle desplegado,
                        para saber a cuál se refiere cada línea de la lista. */}
                    {showLowResDetails && lowResNumberBySlot.has(photoIndex) && (
                      <span className="pointer-events-none absolute top-1 left-1 z-10 w-4 h-4 rounded-full bg-gray-500/90 text-white text-[9px] font-bold flex items-center justify-center">
                        {lowResNumberBySlot.get(photoIndex)}
                      </span>
                    )}
                  </>
                )}
              />

              {/* Aviso de baja resolución: una línea gris discreta. Antes era
                  un «!» morado sobre cada foto con un modal grande, y la gente
                  lo leía como un error grave. Ahora solo se ve aquí, y cuáles
                  son solo se dice si el usuario hace clic. */}
              {lowResSlots.length > 0 && (
                <div className="mt-3 w-full max-w-md text-center">
                  <button
                    type="button"
                    onClick={() => setShowLowResDetails(v => !v)}
                    aria-expanded={showLowResDetails}
                    className="inline-flex items-center gap-1 text-[11px] text-gray-400 hover:text-gray-600 underline-offset-2 hover:underline transition-colors"
                  >
                    <Info className="w-3 h-3 shrink-0" />
                    Imágenes con baja resolución detectadas
                  </button>
                  {showLowResDetails && (
                    <div className="mt-2 text-left text-[11px] text-gray-500 bg-white border border-gray-200 rounded-lg p-2.5">
                      <p className="mb-2 text-gray-400">
                        Miden menos de 1080 px por el lado corto; al imprimirse podrían verse algo menos nítidas.
                      </p>
                      <ul className="space-y-1.5">
                        {lowResSlots.map(({ photo, photoIndex, width, height }, n) => (
                          <li key={`${photoIndex}-${photo}`} className="flex items-center gap-2">
                            <span className="w-4 h-4 shrink-0 rounded-full bg-gray-500 text-white text-[9px] font-bold flex items-center justify-center">{n + 1}</span>
                            <PhotoThumb src={photo} className="w-8 h-8 rounded object-cover bg-gray-100 shrink-0" />
                            <span className="text-gray-500">{width}×{height} px</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Absoluto dentro de su columna: así el alto lo pone la página, no
                las fotos del cajón (PageCropWorkspace mide esta ventana). */}
            {drawerAtSide && (
              <div className={`relative shrink-0 ${drawerOpen ? 'w-80' : 'w-12'}`}>
                <div className="absolute inset-0">{drawerPanel}</div>
              </div>
            )}
          </div>

          {/* Pie: siempre a mano */}
          <div className="sticky bottom-0 z-40 bg-white/95 backdrop-blur border-t border-gray-100 px-3 sm:px-6 py-3 flex flex-col items-stretch sm:items-end gap-2">
            {!drawerAtSide && drawerPanel && <div className="w-full min-w-0">{drawerPanel}</div>}
            <button onClick={() => { setAdvancedSettingsModal(null); setEditingPageIndex(null); }} className="px-8 py-2.5 sm:py-3 bg-black text-white rounded-lg font-bold hover:bg-gray-800 transition-colors w-full sm:w-auto shadow-md text-sm">Guardar y Cerrar</button>
          </div>
        </div>
      </div>

      {sendPhotoPicker && sendPhotoPicker.pageIndex === pageIndex && (() => {
        // Agrupa las páginas exactamente como el grid principal: la página 1 va
        // sola, y de ahí en adelante van de a pares (2-3, 4-5, 6-7...), para que
        // el usuario reconozca de inmediato la misma disposición que ve al editar.
        const groups: number[][] = [];
        if (safePhotos.length > 0) groups.push([0]);
        for (let i = 1; i < safePhotos.length; i += 2) {
          groups.push(i + 1 < safePhotos.length ? [i, i + 1] : [i]);
        }
        sendPhotoPickerItemRefs.current = [];
        // Envío de varias: las páginas donde no caben todas salen deshabilitadas.
        const multiIdxs = sendPhotoPicker.photoIndexes;
        const pickerState = multiIdxs ? currentAlbumState() : null;

        const renderPageOption = (idx: number) => {
          const pgPhotos = safePhotos[idx] || [];
          const noRoom = !!multiIdxs && idx !== sendPhotoPicker.pageIndex
            && photoRoomOnPage(pickerState!, idx, albumConfig) < multiIdxs.length;
          const isSource = idx === sendPhotoPicker.pageIndex || noRoom;
          const variant = getPageSlotCount(pgPhotos.length, pageLayoutVariants[idx], sizeStr);
          const layout = pageLayouts[idx] || 'grid';
          const slots = Array.from({ length: variant }, (_, i) => !!(pgPhotos[i] && pgPhotos[i].trim() !== ''));
          const slotRects = getPageSlots(variant, layout, sizeStr);

          return (
            <button
              key={idx}
              disabled={isSource}
              onClick={() => (multiIdxs
                ? handleSendPhotosToPage(sendPhotoPicker.pageIndex, multiIdxs, idx)
                : setSendPhotoPicker({ ...sendPhotoPicker, targetPage: idx }))}
              title={noRoom ? 'No caben todas las fotos marcadas' : undefined}
              className={`relative flex flex-col items-center gap-1 group ${isSource ? 'opacity-30 cursor-not-allowed' : ''}`}
            >
              <div
                className={`w-full rounded-lg border-2 overflow-hidden bg-gray-50 transition-all ${isSource ? 'border-gray-200' : 'border-gray-200 group-hover:border-black'}`}
                style={{ aspectRatio: getPageAspectRatioCss(sizeStr) }}
              >
                <div className="relative w-full h-full">
                  {slots.map((hasPhoto, slotIdx) => {
                    const rect = slotRects[slotIdx];
                    if (!rect) return null;
                    return (
                      <div
                        key={slotIdx}
                        className={`absolute rounded-sm ${hasPhoto ? 'bg-gray-300' : 'border border-dashed border-gray-200'}`}
                        style={{ left: `${rect.x}%`, top: `${rect.y}%`, width: `${rect.w}%`, height: `${rect.h}%` }}
                      />
                    );
                  })}
                </div>
              </div>
              <span className={`text-[10px] font-bold ${isSource ? 'text-gray-300' : 'text-gray-500 group-hover:text-black'}`}>
                Pág. {idx + 1}{noRoom && ' · sin espacio'}
              </span>
            </button>
          );
        };

        if (sendPhotoPicker.targetPage !== undefined) {
          const { pageIndex: fromPage, photoIndex: fromPhoto, targetPage } = sendPhotoPicker;
          const movingPhoto = safePhotos[fromPage]?.[fromPhoto] || '';
          const targetSlots = getAlbumPageSlots(albumPageSource, targetPage, sizeStr);
          // "Agregar" solo si la página destino tiene sitio (hueco libre o puede crecer).
          const canAdd = albumMovePhotoToPage(currentAlbumState(), fromPage, fromPhoto, targetPage, albumConfig).success;
          return (
            <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[130] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
              <div className="my-auto bg-white rounded-3xl shadow-2xl max-w-lg w-full p-4 sm:p-6 max-h-[min(90vh,100%)] overflow-y-auto flex flex-col gap-4 animate-in zoom-in-95 duration-200">
                <div className="flex justify-between items-center border-b border-gray-100 pb-3">
                  <h3 className="text-lg sm:text-xl font-bold">{t('organizer.swapTitle', { page: targetPage + 1 })}</h3>
                  <button onClick={() => setSendPhotoPicker(null)} className="p-2 hover:bg-gray-100 rounded-full transition-colors">
                    <X className="w-5 h-5"/>
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  {movingPhoto && <PhotoThumb src={movingPhoto} className="w-14 h-14 rounded-lg object-cover border-2 border-black shrink-0" />}
                  <p className="text-sm text-gray-600"><RichText text={t('organizer.swapDesc')} /></p>
                </div>
                <AlbumPageFrame size={sizeStr} className="mx-auto w-full max-w-xs border-gray-200 shadow-sm">
                  <AlbumPageSlots
                    slots={targetSlots}
                    renderSlot={(slot, slotIdx) => {
                      const isText = !slot.photo && !!slot.text;
                      return (
                        <button
                          type="button"
                          disabled={isText}
                          onClick={() => handleSwapPhotoWithPage(fromPage, fromPhoto, targetPage, slotIdx)}
                          aria-label={slot.photo ? `Intercambiar con la foto ${slotIdx + 1}` : `Poner en el hueco ${slotIdx + 1}`}
                          className="group relative w-full h-full overflow-hidden bg-gray-100 disabled:cursor-not-allowed"
                        >
                          {slot.photo ? (
                            <PhotoThumb src={slot.photo} className="w-full h-full object-cover" />
                          ) : (
                            <span className="w-full h-full flex items-center justify-center text-[10px] font-bold text-gray-400 border border-dashed border-gray-300">
                              {isText ? 'Texto' : 'Vacío'}
                            </span>
                          )}
                          {!isText && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/50 transition-colors">
                              <ArrowLeftRight className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                            </span>
                          )}
                        </button>
                      );
                    }}
                  />
                </AlbumPageFrame>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={() => setSendPhotoPicker({ pageIndex: fromPage, photoIndex: fromPhoto })}
                    className="flex-1 py-2.5 rounded-lg border-2 border-gray-200 text-sm font-bold text-gray-700 hover:border-black transition-colors"
                  >
                    ← Elegir otra página
                  </button>
                  {canAdd && (
                    <button
                      onClick={() => handleSendPhotoToPage(fromPage, fromPhoto, targetPage)}
                      className="flex-1 py-2.5 rounded-lg bg-black text-white text-sm font-bold hover:bg-gray-800 transition-colors"
                    >
                      {t('organizer.swapAddInstead')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        }

        return (
          <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[130] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="my-auto bg-white rounded-3xl shadow-2xl max-w-2xl w-full p-4 sm:p-6 max-h-[min(85vh,100%)] flex flex-col animate-in zoom-in-95 duration-200">
              <div className="flex justify-between items-center mb-4 border-b border-gray-100 pb-3">
                <h3 className="text-lg sm:text-xl font-bold">
                  {multiIdxs && multiIdxs.length > 1 ? `Enviar ${multiIdxs.length} fotos a la página...` : 'Enviar foto a la página...'}
                </h3>
                <button onClick={() => setSendPhotoPicker(null)} className="p-2 hover:bg-gray-100 rounded-full transition-colors">
                  <X className="w-5 h-5"/>
                </button>
              </div>
              <div ref={sendPhotoPickerScrollRef} className="overflow-y-auto flex flex-col gap-3">
                {groups.map((group, groupIdx) => (
                  <div key={groupIdx} className={`flex gap-3 ${group.length === 1 ? '' : 'p-2 rounded-xl bg-gray-50 border border-gray-100'}`}>
                    {group.map(idx => (
                      <div key={idx} ref={(el) => { sendPhotoPickerItemRefs.current[idx] = el; }} className="w-20 sm:w-24 shrink-0">
                        {renderPageOption(idx)}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}
      </>
    );
  };

  useFileDrop(step === 'upload' && !isValidating && !conversionProgress && !photoSource.busy ? ingestInitialFiles : null);

  if (step === 'upload') {
    // El reparto automático necesita al menos una foto por página; en el lienzo en
    // blanco se puede empezar con pocas y cargar más al cajón después.
    const minUpload = organizeMode === 'manual' ? 1 : 40;
    return (
      <div className="w-full max-w-4xl mx-auto px-4 pt-4 pb-12">
        {photoSource.ui}
        {renderDuplicateModal()}

        {/* MODAL AVISO ANTES DE ABRIR CARRETE */}
        {showPickerWarning && (
          <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[250] bg-black/60 flex items-center justify-center p-4">
            <div className="my-auto bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl flex flex-col gap-4">
              <h3 className="text-xl font-bold text-center">Antes de subir tus fotos</h3>

              {/* Video explicativo iOS */}
              <div className="rounded-xl overflow-hidden border border-amber-300">
                <video
                  src={iosAnimVideo}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  className="w-full block"
                />
              </div>

              <p className="text-gray-600 text-sm text-center">
                {t('organizer.pickerDesc')}
              </p>

              <label className="flex items-start gap-3 cursor-pointer p-3 bg-gray-50 rounded-lg border border-gray-200">
                <input
                  type="checkbox"
                  className="mt-0.5 w-5 h-5 accent-black cursor-pointer shrink-0"
                  checked={pickerWarningAccepted}
                  onChange={e => setPickerWarningAccepted(e.target.checked)}
                />
                <span className="text-sm font-medium text-gray-800">
                  {t('organizer.pickerAccept')}
                </span>
              </label>
              <div className="flex gap-3">
                <button
                  onClick={() => { setShowPickerWarning(false); setPickerWarningAccepted(false); }}
                  className="flex-1 py-3 border-2 border-gray-200 rounded-xl text-gray-600 font-medium"
                >
                  Cancelar
                </button>
                <button
                  disabled={!pickerWarningAccepted}
                  onClick={() => {
                    setShowPickerWarning(false);
                    setPickerWarningAccepted(false);
                    // Activar pantalla de espera ANTES de abrir el picker.
                    // Así cuando iOS termina su procesamiento interno y el picker se cierra,
                    // el usuario ya ve el spinner animado (no una pantalla congelada).
                    setIsTransferringFiles(true);

                    // Detectar si el usuario cancela el picker sin seleccionar fotos.
                    // Cuando el picker se cierra (sea por selección o por cancelación),
                    // la ventana recupera el foco. Si 1s después isTransferringFiles sigue
                    // activo, ningún archivo fue entregado → resetear la pantalla de carga.
                    const handleFocus = () => {
                      pickerFocusTimerRef.current = setTimeout(() => {
                        setIsTransferringFiles(false);
                        pickerFocusHandlerRef.current = null;
                        pickerFocusTimerRef.current = null;
                      }, 1000);
                    };
                    pickerFocusHandlerRef.current = handleFocus;
                    window.addEventListener('focus', handleFocus, { once: true });

                    fileInputRef.current?.click();
                  }}
                  className={`flex-1 py-3 rounded-xl font-bold text-white transition-all ${
                    pickerWarningAccepted ? 'bg-black hover:bg-gray-800' : 'bg-gray-300 cursor-not-allowed'
                  }`}
                >
                  Seleccionar fotos
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PANTALLA DE ESPERA MIENTRAS iOS TRANSFIERE LAS FOTOS */}
        {/* Se muestra desde que el usuario pulsa confirmar hasta que JS recibe los archivos */}
        {isTransferringFiles && (
          <div className="fixed inset-0 z-[200] bg-white flex flex-col items-center justify-center gap-6 p-8">
            <Loader2 className="w-16 h-16 text-black animate-spin" />
            <div className="text-center">
              <p className="text-2xl font-bold">Cargando fotos del carrete...</p>
              <p className="text-gray-500 mt-2">Esto puede tardar unos segundos</p>
            </div>

            {/* AVISO: el menú del sistema (iOS/Android) se abre ENCIMA de esta pantalla.
                Muchos usuarios no lo notan, creen que la app está cargando y no eligen nada. */}
            <div className="w-full max-w-xs bg-amber-50 border-2 border-amber-300 rounded-xl px-4 py-3 text-center">
              <p className="text-base font-bold text-amber-900">
                {t('organizer.transferMenuHint')}
              </p>
            </div>

            <p className="text-sm text-gray-400 text-center max-w-xs">
              {t('organizer.transferWait')}
            </p>
            <button
              onClick={() => {
                cleanupPickerFocusListener();
                setIsTransferringFiles(false);
              }}
              className="mt-2 px-6 py-2 border border-gray-300 rounded-xl text-gray-500 text-sm"
            >
              Cancelar
            </button>
          </div>
        )}

        {/* PANTALLA DE PROGRESO AL PROCESAR LAS FOTOS EN LOTES */}
        {conversionProgress && (
          <div className="fixed inset-0 z-[200] bg-white flex flex-col items-center justify-center gap-6 p-8">
            <Loader2 className="w-16 h-16 text-black animate-spin" />
            <div className="text-center">
              <p className="text-2xl font-bold">Preparando tus fotos</p>
              <p className="text-gray-500 mt-2">
                Convirtiendo foto {conversionProgress.done} de {conversionProgress.total}
              </p>
            </div>
            <div className="w-full max-w-xs bg-gray-200 rounded-full h-2">
              <div
                className="bg-black h-2 rounded-full transition-all duration-300"
                style={{ width: `${(conversionProgress.done / conversionProgress.total) * 100}%` }}
              />
            </div>
            <p className="text-sm text-gray-400 text-center max-w-xs">
              Por favor espera sin cerrar la app
            </p>
          </div>
        )}

        {/* ── PANEL DE DEBUG (?debug=1) ── */}
        {debugMode && debugFileReport && (
          <div className="fixed inset-x-0 bottom-0 z-[300] bg-gray-900 text-white text-xs font-mono p-4 max-h-[60vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <span className="text-yellow-400 font-bold text-sm">🔍 DEBUG iOS — Tipos entregados por el carrete</span>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => { localStorage.removeItem('debugMode'); setDebugMode(false); setDebugFileReport(null); }}
                  className="text-xs text-red-400 hover:text-red-300 underline"
                >
                  Desactivar
                </button>
                <button onClick={() => setDebugFileReport(null)} className="text-gray-400 hover:text-white text-lg leading-none px-1">✕</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <div className={`p-2 rounded ${debugFileReport.heicCount > 0 ? 'bg-green-800' : 'bg-red-800'}`}>
                <div className="text-lg font-bold">{debugFileReport.heicCount}</div>
                <div className="text-gray-300">HEIC/HEIF entregados</div>
                <div className="text-xs mt-0.5">{debugFileReport.heicCount > 0 ? '✅ iOS entregó HEIC directo' : '❌ iOS convirtió a JPEG'}</div>
              </div>
              <div className="p-2 rounded bg-gray-700">
                <div className="text-lg font-bold">{debugFileReport.jpegCount}</div>
                <div className="text-gray-300">JPEG entregados</div>
                <div className="text-xs mt-0.5">{debugFileReport.convertedCount} convertidos por la app</div>
              </div>
            </div>
            <div className={`p-2 rounded mb-3 text-sm font-bold ${debugFileReport.heicCount > 0 ? 'bg-green-700' : 'bg-red-700'}`}>
              {debugFileReport.heicCount > 0
                ? `✅ Fix v4 FUNCIONÓ — iOS entregó ${debugFileReport.heicCount} de ${debugFileReport.total} archivos en HEIC`
                : `❌ Fix v4 sin efecto — iOS convirtió ${debugFileReport.total} archivos a JPEG antes de entregar`}
            </div>
            <div className="space-y-0.5">
              <div className="flex gap-2 py-0.5 text-gray-500 border-b border-gray-600 mb-1">
                <span className="w-6">#</span>
                <span className="flex-1">Nombre</span>
                <span className="w-32 text-right">MIME type</span>
                <span className="w-16 text-right">Tamaño</span>
                <span className="w-8 text-center">Conv.</span>
              </div>
              {debugFileReport.files.slice(0, 30).map((f, i) => (
                <div key={i} className={`flex gap-2 py-0.5 border-b border-gray-800 ${f.wasHeic ? 'text-green-400' : 'text-gray-300'}`}>
                  <span className="w-6 text-gray-500">{i + 1}</span>
                  <span className="flex-1 truncate">{f.name}</span>
                  <span className="w-32 text-right">{f.originalType}</span>
                  <span className="w-16 text-right text-gray-500">{(f.size / 1024).toFixed(0)} KB</span>
                  <span className="w-8 text-center">{f.wasConverted ? '🔄' : '—'}</span>
                </div>
              ))}
              {debugFileReport.files.length > 30 && (
                <div className="text-gray-500 pt-1 text-center">… y {debugFileReport.files.length - 30} archivos más — ver consola del navegador</div>
              )}
            </div>
          </div>
        )}

        {recoveredSelection !== null && (
          <div className="mb-6 flex items-start gap-3 bg-green-50 border-2 border-green-300 rounded-xl px-4 py-3">
            <ImageIcon className="w-5 h-5 text-green-700 shrink-0 mt-0.5" />
            <div className="flex-1 text-sm">
              <p className="font-bold text-green-900">
                Recuperamos {recoveredSelection} foto(s) que ya habías elegido
              </p>
              <p className="text-green-800 mt-0.5">
                {t('organizer.recoveredDesc')}
              </p>
            </div>
            <button onClick={clearSelection} className="text-green-800 underline font-medium shrink-0">
              Descartar
            </button>
          </div>
        )}

        <OrganizeModePicker value={organizeMode} onChange={setOrganizeMode} />

        <div className="bg-white border-2 border-gray-300 rounded-lg p-12">
          {isValidating ? (
            <div className="w-full py-16 flex flex-col items-center justify-center gap-4">
              <Loader2 className="w-16 h-16 text-gray-400 animate-spin" />
              <p className="text-xl font-bold">Verificando calidad de imágenes...</p>
              <p className="text-sm text-gray-500">{t('photos.checkingQualityDesc')}</p>
              <p className="text-xs md:text-sm text-amber-600 font-bold mt-2 bg-amber-50 px-3 py-1.5 rounded-full animate-pulse border border-amber-200">
                {t('organizer.dontCloseTab')}
              </p>
            </div>
          ) : (
            <>
              <button onClick={() => setShowPickerWarning(true)} className="w-full aspect-[3/4] px-6 border-2 border-dashed border-black rounded-lg hover:bg-gray-50 transition-all flex flex-col items-center justify-center gap-3 group animate-pulse-border">
                <StoreImage src={jiffy2Img} alt="Jiffy Upload" wrapperClassName="relative w-28 h-28" logoClassName="w-2/3" className="w-full h-full object-contain opacity-90 group-hover:opacity-100 transition-opacity" />
                <div className="text-center flex flex-col items-center gap-3 w-full">
                  <p className="text-sm text-gray-500">{t('organizer.uploadTimeHint')}</p>
                  <span className="inline-flex items-center justify-center gap-2 bg-black text-white text-base font-semibold px-6 py-3 rounded-full shadow-lg group-hover:bg-gray-800 transition-colors w-full max-w-xs">
                    <Upload className="w-5 h-5 shrink-0" />
                    Toca aquí para seleccionar fotos
                  </span>
                </div>
              </button>

              {/* Ayuda: dónde está la nube de fotos en ESTE dispositivo */}
              <div className="mt-4 flex items-start gap-3 bg-sky-50 border border-sky-200 rounded-xl px-4 py-3 text-sm text-sky-900">
                <Cloud className="w-5 h-5 shrink-0 mt-0.5 text-sky-700" />
                <p>
                  <RichText text={t(
                    cloudPlatform === 'ios' ? 'organizer.cloudHint.ios'
                    : cloudPlatform === 'samsung' ? 'organizer.cloudHint.samsung'
                    : cloudPlatform === 'android' ? 'organizer.cloudHint.android'
                    : cloudPlatform === 'mac' ? 'organizer.cloudHint.mac'
                    : 'organizer.cloudHint.desktop'
                  )} />
                </p>
              </div>

              {isGooglePhotosEnabled() && (
                <button
                  onClick={() => void photoSource.importFromGoogle({ onFiles: ingestInitialFiles })}
                  disabled={photoSource.busy || !!conversionProgress}
                  className="mt-4 w-full inline-flex items-center justify-center gap-2 border-2 border-gray-300 bg-white text-gray-800 font-semibold px-6 py-3 rounded-full hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  <ImageIcon className="w-5 h-5 shrink-0" />
                  Importar desde Google Fotos
                </button>
              )}

            </>
          )}
          <input ref={fileInputRef} type="file" multiple accept={PHOTO_EXT_ACCEPT} onChange={handleFileSelection} className="hidden" disabled={isValidating || !!conversionProgress} />
          <input ref={retryInputRef} type="file" multiple accept={PHOTO_ACCEPT} onChange={handleRetryFileSelection} className="hidden" />

          <div className="mt-8 flex flex-col gap-4">
            {uploadedPhotos.length > 0 && (
              <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
                <span className="font-medium">{uploadedPhotos.length} {t('organizer.photosSelected')}</span>
                <button onClick={clearSelection} className="text-red-500 hover:text-red-700 font-medium">{t('organizer.clearAll')}</button>
              </div>
            )}
            <button disabled={uploadedPhotos.length < minUpload || isValidating || !!conversionProgress} onClick={goToPagesStep} className={`w-full py-4 rounded-lg text-lg font-medium transition-all shadow-md ${uploadedPhotos.length >= minUpload && !isValidating && !conversionProgress ? 'bg-black text-white hover:bg-gray-800' : 'bg-gray-200 text-gray-400 cursor-not-allowed'}`}>
              {uploadedPhotos.length >= minUpload
                ? t('organizer.continueToPages')
                : organizeMode === 'manual' ? t('organizer.manualMinPhotos') : t('organizer.minPhotosWarning', { count: uploadedPhotos.length })}
            </button>
          </div>
        </div>

        {/* Zona de activación de debug — 5 taps activan/desactivan el modo debug */}
        <div
          className="w-full h-8 mt-1 flex items-center justify-center cursor-default select-none"
          onClick={handleDebugTap}
        >
          {debugTapCount >= 2 && debugTapCount < 5 && (
            <span className="text-xs text-gray-300">{5 - debugTapCount} taps más para debug</span>
          )}
          {debugMode && (
            <span className="text-xs text-yellow-500 font-mono">🔍 debug activo</span>
          )}
        </div>
      </div>
    );
  }

  if (step === 'pages') {
    // Rango de la barra: lo que dan de sí las fotos subidas por ambos lados.
    // Suelo: las páginas mínimas en que caben (40, o más si hay muchas fotos).
    // Techo: una foto por página.
    // Lienzo en blanco: las páginas no dependen de las fotos, vale todo el rango.
    const isManualSetup = organizeMode === 'manual';
    const minPhotoP = isManualSetup ? 40 : getMinPhotoPages(uploadedPhotos.length);
    const maxPhotoP = isManualSetup ? ALBUM_MAX_PAGES : getMaxPhotoPages(uploadedPhotos.length);
    // El número de páginas siempre es par y está entre minPhotoP y maxPhotoP.
    const clampPages = (v: number) => {
      let val = Math.min(Math.max(Number.isFinite(v) ? v : minPhotoP, minPhotoP), maxPhotoP);
      if (val % 2 !== 0) val = Math.min(val + 1, maxPhotoP);
      return val;
    };
    const currentPages = typeof numPages === 'number' ? numPages : minPhotoP;
    // Mientras se teclea el total puede ser impar o salirse; la barra no.
    const sliderPages = clampPages(currentPages);

    // REGLA 1: la combinación fotos ↔ páginas o tiene reparto exacto o no lo
    // tiene. Se comprueba en cada render para que el aviso siga al usuario
    // mientras mueve la barra, en vez de saltarle al pulsar "Crear Álbum".
    const feasibility = feasibilityFor(uploadedPhotos.length, currentPages);
    const canBuild = isManualSetup || feasibility.result.feasible;
    // `setupError` solo se rellena si el reparto falla habiendo pasado la
    // comprobación — no debería ocurrir, pero se pinta en vez de tragárselo.
    const blockingMessage = canBuild
      ? setupError
      : feasibilityMessage(uploadedPhotos.length, feasibility.photoPages, feasibility.result);

    const stepPages = (delta: 2 | -2) => {
      const next = currentPages + delta;
      if (next < minPhotoP || next > maxPhotoP) return;
      setNumPages(next);
    };

    // Recomendación del sistema y reparto de lo que hay elegido ahora mismo.
    const rec = isManualSetup ? null : pageRecommendation;
    const recIsSelected = rec !== null && currentPages === rec.pages;
    const applyRecommendation = () => {
      if (rec) setNumPages(rec.pages);
    };
    const currentPlan = canBuild && !isManualSetup ? planForPages(currentPages) : null;
    const recDescription = rec && nonCorePagesOf(rec.plan.counts) === 0 && rec.plan.repeatedPairs === 0
      ? t('organizer.recommendDesc')
      : t('organizer.recommendDescFallback');

    const roundStepBtn = 'w-11 h-11 shrink-0 rounded-full border-2 border-gray-300 text-2xl font-bold leading-none flex items-center justify-center hover:border-black transition-colors disabled:opacity-30 disabled:hover:border-gray-300 disabled:cursor-not-allowed';

    return (
      <div className="w-full max-w-3xl mx-auto px-4 pt-4 pb-12">
        {renderDuplicateModal()}

        {!isPreparingAlbum && (
          <div className="text-center mb-8"><h2 className="text-3xl mb-2">{t('organizer.howManyPages')}</h2><p className="text-gray-600">{isManualSetup ? t('organizer.manualPagesDesc', { photos: uploadedPhotos.length }) : t('organizer.distributeDesc')}</p></div>
        )}
        {isPreparingAlbum ? (
          <div className="bg-white border-2 border-gray-200 rounded-xl p-12">
            <JiffyLoader t={t} />
          </div>
        ) : (
          <div className="space-y-5">
            {rec && (
              <RecommendationCard
                photos={uploadedPhotos.length}
                pages={rec.pages}
                counts={rec.plan.counts}
                description={recDescription}
                selected={recIsSelected}
                onApply={applyRecommendation}
              />
            )}

            <div className="bg-white border-2 border-gray-200 rounded-xl p-5 sm:p-8 space-y-7">
              {/* ── Cantidad elegida ─────────────────────────────────────── */}
              <section className="space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-4">
                  <label htmlFor="num-pages-input" className="text-xl font-medium">{t('organizer.numPages')}</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Quitar 2 páginas"
                      disabled={currentPages <= minPhotoP}
                      onClick={() => stepPages(-2)}
                      className={roundStepBtn}
                    >
                      −
                    </button>
                    <input
                      id="num-pages-input"
                      type="number"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      min={minPhotoP}
                      max={maxPhotoP}
                      step={2}
                      value={numPages}
                      onChange={(e) => setNumPages(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                      onBlur={() => {
                        const val = clampPages(currentPages);
                        setNumPages(val);
                      }}
                      className="w-24 text-2xl font-bold border-2 border-gray-300 rounded-lg px-2 py-1 focus:border-black outline-none text-center"
                    />
                    <button
                      type="button"
                      aria-label="Añadir 2 páginas"
                      disabled={currentPages >= maxPhotoP}
                      onClick={() => stepPages(2)}
                      className={roundStepBtn}
                    >
                      +
                    </button>
                  </div>
                </div>

                {maxPhotoP > minPhotoP ? (
                  <div>
                    <PageRangeSlider
                      min={minPhotoP}
                      max={maxPhotoP}
                      step={2}
                      value={sliderPages}
                      onChange={(value) => setNumPages(value)}
                      markerValue={rec?.pages}
                    />
                    <div className="relative flex justify-between items-center text-xs text-gray-400 font-medium mt-1 px-0.5">
                      <span>Mín. {minPhotoP}</span>
                      {/* Bajo la marca de la barra (misma geometría: px-3.5 de la pista).
                          Cerca de los extremos o en pantallas estrechas se taparía con
                          Mín./Máx., así que ahí basta la marca de la barra. */}
                      {rec && (() => {
                        const ratio = (rec.pages - minPhotoP) / (maxPhotoP - minPhotoP);
                        if (ratio < 0.15 || ratio > 0.85) return null;
                        return (
                          <span
                            className="hidden sm:block absolute top-0 -translate-x-1/2 whitespace-nowrap text-gray-600"
                            style={{ left: `calc(0.875rem + (100% - 1.75rem) * ${ratio})` }}
                          >
                            Recomendado
                          </span>
                        );
                      })()}
                      <span>Máx. {maxPhotoP}</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-gray-600">
                    <RichText text={t('organizer.photosGiveForPages', { photos: uploadedPhotos.length, pages: maxPhotoP })} />
                  </p>
                )}
              </section>

              {/* ── Cómo quedará el reparto ─────────────────────────────── */}
              {currentPlan && (
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold text-gray-900">
                    Así se repartirán tus {uploadedPhotos.length} fotos
                  </h3>
                  <PlanComposition counts={currentPlan.counts} />
                </section>
              )}

              {/* REGLA 1: la combinación no tiene reparto exacto. No se
                  redondea ni se aproxima por el usuario: se le dice qué
                  falla y con qué números sí funciona. */}
              {blockingMessage && (
                <div
                  role="alert"
                  data-testid="feasibility-error"
                  className="flex items-start gap-2 bg-red-50 border-2 border-red-300 rounded-lg px-4 py-3"
                >
                  <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                  <p className="text-sm text-red-700">
                    <strong className="block mb-0.5">Esta combinación no se puede repartir</strong>
                    {blockingMessage}
                  </p>
                </div>
              )}

              {/* ── Precio: incluidas y adicionales (información fija, no un aviso) ── */}
              <PagePriceSummary totalPages={currentPages} extraPagePrice={extraPagePrice} />
            </div>

            <div className="flex gap-4">
              <button onClick={() => setStep('upload')} className="flex-1 py-4 border-2 border-gray-300 rounded-lg hover:border-black transition-all text-lg">{t('step.back')}</button>
              <button
                onClick={() => (isManualSetup ? createManualAlbum(clampPages(currentPages)) : orderAndDistribute())}
                disabled={!canBuild}
                title={blockingMessage ?? undefined}
                className="flex-[2] py-4 bg-black text-white rounded-lg hover:bg-gray-800 transition-all text-lg px-12 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-black"
              >
                {t('organizer.createAlbum')}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Comprobaciones para saber qué opciones mostrar en el modal de vacías
  const canDeleteEven = emptyPagesModalData && !emptyPagesModalData.isOdd && (emptyPagesModalData.totalCurrent - emptyPagesModalData.indices.length >= 40);
  const canKeepOneBlank = emptyPagesModalData && emptyPagesModalData.isOdd && (emptyPagesModalData.totalCurrent - (emptyPagesModalData.indices.length - 1) >= 40);
  // La compañera se resuelve aquí para poder nombrarla en el botón. Si no hay
  // candidata, la opción no se ofrece (antes se elegía una página al azar).
  const companionCandidate = emptyPagesModalData && emptyPagesModalData.isOdd
    ? findCompanionPage(emptyPagesModalData.indices)
    : null;
  const companionPhotoCount = companionCandidate !== null
    ? (photos[companionCandidate] || []).filter(p => p && p.trim() !== '').length
    : 0;
  const canDeleteCompanion = emptyPagesModalData && emptyPagesModalData.isOdd
    && companionCandidate !== null
    && (emptyPagesModalData.totalCurrent - (emptyPagesModalData.indices.length + 1) >= 40);

  return (
    <div className="w-full max-w-5xl mx-auto px-4 pt-4 pb-12">
      {photoSource.ui}

      {/* CAPA DE CARGA PARA SUBIDA DE 1 FOTO ESPECÍFICA */}
      {isValidating && step === 'editor' && (
        <div className="fixed inset-0 z-[150] bg-white/50 backdrop-blur-sm flex flex-col items-center justify-center">
           <Loader2 className="w-16 h-16 text-gray-900 animate-spin mb-4" />
           <p className="text-xl font-bold">Verificando calidad de la imagen...</p>
        </div>
      )}

      {renderDuplicateModal()}
      {renderAdvancedSettingsModal()}

      {/* SELECTORES DE ARCHIVOS DE LAS CARGAS MASIVAS DESDE EL EDITOR */}
      <input ref={appendInputRef} type="file" multiple accept={PHOTO_EXT_ACCEPT} onChange={handleAppendFileSelection} className="hidden" />
      <input ref={drawerInputRef} type="file" multiple accept={PHOTO_EXT_ACCEPT} onChange={handleDrawerFileSelection} className="hidden" />
      <input ref={fillInputRef} type="file" multiple accept={PHOTO_EXT_ACCEPT} onChange={handleFillFileSelection} className="hidden" />

      {/* PROGRESO DEL LOTE QUE SE ESTÁ PROCESANDO DESDE EL EDITOR */}
      {editorBatchProgress && (
        <div className="fixed inset-0 z-[200] bg-white/90 backdrop-blur-sm flex flex-col items-center justify-center gap-6 p-8">
          <Loader2 className="w-16 h-16 text-black animate-spin" />
          <div className="text-center">
            <p className="text-2xl font-bold">Preparando tus fotos</p>
            <p className="text-gray-500 mt-2">
              Foto {editorBatchProgress.done} de {editorBatchProgress.total}
            </p>
          </div>
          <div className="w-full max-w-xs bg-gray-200 rounded-full h-2">
            <div
              className="bg-black h-2 rounded-full transition-all duration-300"
              style={{ width: `${(editorBatchProgress.done / editorBatchProgress.total) * 100}%` }}
            />
          </div>
          <p className="text-sm text-gray-400 text-center max-w-xs">Por favor espera sin cerrar la app</p>
        </div>
      )}

      {/* MODAL: AÑADIR FOTOS EN PÁGINAS NUEVAS AL FINAL */}
      {appendModal && (() => {
        const { items, pages, min, max } = appendModal;
        const firstNew = safePhotos.length + 1;
        const feasible = canAppendPhotos(currentAlbumState(), items.length, pages, albumConfig);
        const setPages = (v: number) => {
          let val = Math.min(Math.max(Number.isFinite(v) ? v : min, min), max);
          if (val % 2 !== 0) val = Math.min(val + 1, max);
          setAppendModal(m => (m ? { ...m, pages: val } : m));
        };

        return (
          <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[220] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="mt-auto sm:my-auto bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 sm:p-8 max-h-[min(90vh,100%)] overflow-y-auto animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
              <div className="flex items-start gap-4 mb-5">
                <div className="w-12 h-12 bg-black text-white rounded-full flex items-center justify-center shrink-0">
                  <Upload className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-gray-900">Añadir {items.length} foto(s) al final</h3>
                  <p className="text-sm text-gray-500">
                    {t('organizer.appendDesc', { page: safePhotos.length })}
                  </p>
                </div>
              </div>

              <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 mb-5">
                <ul className="text-[13px] text-green-800 space-y-1.5 list-disc pl-5">
                  <li><RichText text={t('organizer.appendKeep')} /></li>
                  <li><RichText text={t('organizer.appendRules')} /></li>
                </ul>
              </div>

              {/* SELECTOR DE PÁGINAS NUEVAS: mismo control que en la creación del álbum */}
              <div className="mb-5">
                <div className="flex justify-between items-center mb-3">
                  <label className="font-medium">Páginas nuevas</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Quitar 2 páginas"
                      disabled={pages <= min}
                      onClick={() => setPages(pages - 2)}
                      className="w-10 h-10 shrink-0 rounded-full border-2 border-gray-300 text-xl font-bold leading-none flex items-center justify-center hover:border-black transition-colors disabled:opacity-30 disabled:hover:border-gray-300 disabled:cursor-not-allowed"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={min}
                      max={max}
                      step={2}
                      value={pages}
                      onChange={(e) => setPages(parseInt(e.target.value, 10))}
                      className="w-20 text-xl font-bold border-2 border-gray-300 rounded px-2 py-1 focus:border-black outline-none text-center"
                    />
                    <button
                      type="button"
                      aria-label="Añadir 2 páginas"
                      disabled={pages >= max}
                      onClick={() => setPages(pages + 2)}
                      className="w-10 h-10 shrink-0 rounded-full border-2 border-gray-300 text-xl font-bold leading-none flex items-center justify-center hover:border-black transition-colors disabled:opacity-30 disabled:hover:border-gray-300 disabled:cursor-not-allowed"
                    >
                      +
                    </button>
                  </div>
                </div>

                {max > min && (
                  <>
                    <div className="flex justify-between text-xs text-gray-400 font-medium mb-1 px-0.5">
                      <span>Mín. {min}</span>
                      <span>Máx. {max}</span>
                    </div>
                    <PageRangeSlider min={min} max={max} step={2} value={pages} onChange={setPages} />
                  </>
                )}

                <p className="text-xs text-gray-500 mt-3">
                  <RichText text={t('organizer.appendResult', { from: safePhotos.length, to: safePhotos.length + pages, first: firstNew })} />
                </p>
                {safePhotos.length + pages > 40 && (
                  <p className="text-xs text-fuchsia-700 mt-1">
                    {t('organizer.appendExtraPrice', { price: `$${extraPagePrice.toLocaleString('es-CO')} COP` })}
                  </p>
                )}
                {!feasible && (
                  <div className="mt-2 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    <AlertCircle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                    <p className="text-xs text-amber-700">
                      {t('organizer.appendUnreachable', { photos: items.length, pages, sizes: allowedPhotosPerPage.join(', ') })}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex gap-3">
                <button
                  onClick={cancelAppend}
                  className="flex-1 px-4 py-3 rounded-xl border-2 border-gray-200 text-sm font-bold text-gray-600 hover:border-gray-400 transition-all"
                >
                  Cancelar
                </button>
                <button
                  onClick={executeAppend}
                  disabled={!feasible}
                  className="flex-1 px-4 py-3 rounded-xl bg-black text-white text-sm font-bold hover:bg-gray-800 transition-all disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed"
                >
                  Añadir en {pages} páginas
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* AVISOS DE OPERACIONES SOBRE EL ÁLBUM (antes eran alert() bloqueantes) */}
      {albumWarning && (
        <div className="fixed bottom-20 left-0 right-0 z-[125] flex justify-center px-4">
          <div className="bg-white border border-amber-300 rounded-2xl shadow-lg px-4 py-3 flex items-center gap-3 max-w-md w-full">
            <div className="w-8 h-8 bg-amber-100 rounded-full flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4 text-amber-500" />
            </div>
            <p className="text-sm text-gray-700 flex-1">{albumWarning}</p>
            <button
              onClick={() => setAlbumWarning(null)}
              className="text-xs font-bold text-gray-500 hover:text-black shrink-0"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* ARCHIVOS QUE NO SE PUDIERON PROCESAR (antes se descartaban en silencio) */}
      {skippedFiles.length > 0 && (
        <div className="fixed bottom-36 left-0 right-0 z-[125] flex justify-center px-4">
          <div className="bg-white border border-red-300 rounded-2xl shadow-lg px-4 py-3 flex items-center gap-3 max-w-md w-full">
            <div className="w-8 h-8 bg-red-100 rounded-full flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4 text-red-500" />
            </div>
            <p className="text-sm text-gray-700 flex-1">
              {t('organizer.skippedFiles', { count: skippedFiles.length, files: skippedFiles.slice(0, 3).join(', ') })}
              {skippedFiles.length > 3 ? '…' : ''}
            </p>
            <button
              onClick={() => setSkippedFiles([])}
              className="text-xs font-bold text-gray-500 hover:text-black shrink-0"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* CAMBIO DE TAMAÑO DEL ÁLBUM: fotos que ya no cabrían por página */}
      {sizeMigrationModal && (
        <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[210] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="my-auto bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 sm:p-8">
            <div className="flex items-center gap-4 mb-4">
              <div className="w-12 h-12 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold text-gray-900">El formato cambió</h3>
            </div>
            <p className="text-gray-600 text-sm mb-2">
              <RichText text={t('organizer.formatChangedMax', { size: sizeStr, max: allowedPhotosPerPage[allowedPhotosPerPage.length - 1] })} />
            </p>
            <p className="text-gray-600 text-sm mb-6">
              <RichText text={t('organizer.formatChangedAtRisk', { photos: sizeMigrationModal.photosAtRisk, pages: sizeMigrationModal.pagesAffected.length })} />
            </p>
            <div className="space-y-3">
              <button
                onClick={applySizeMigration}
                className="w-full px-4 py-3 rounded-xl bg-black text-white font-semibold hover:bg-gray-800 transition-all text-sm"
              >
                Redistribuir automáticamente
                {sizeMigrationModal.estimatedNewPages > 0
                  ? ` (+${sizeMigrationModal.estimatedNewPages} páginas)`
                  : ''}
              </button>
              <p className="text-[11px] text-gray-400 text-center leading-tight">
                {t('organizer.formatKeepHint')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* BANNER: FOTOS QUE NO SE CARGARON CORRECTAMENTE */}
      {showBrokenBanner && brokenPhotoUrls.size > 0 && step === 'editor' && (
        <div className="fixed bottom-20 left-0 right-0 z-[120] flex justify-center px-4 pointer-events-none">
          <div className="bg-white border border-orange-300 rounded-2xl shadow-lg px-4 py-3 flex items-center gap-3 max-w-sm w-full pointer-events-auto">
            <div className="w-8 h-8 bg-orange-100 rounded-full flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4 text-orange-500" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-gray-900 leading-tight">
                {brokenPhotoUrls.size === 1 ? '1 foto no se cargó' : `${brokenPhotoUrls.size} fotos no se cargaron`}
              </p>
              <p className="text-xs text-gray-500 leading-tight mt-0.5">Reintenta o reemplaza las que tienen ⚠️</p>
            </div>
            <button
              onClick={reloadFailedPhotos}
              className="shrink-0 bg-orange-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg active:bg-orange-600"
            >
              Reintentar
            </button>
            <button
              onClick={() => openRetryPhotos(null)}
              className="shrink-0 text-gray-700 text-xs font-semibold py-1.5"
            >
              Reemplazar
            </button>
            <button onClick={() => setShowBrokenBanner(false)} className="shrink-0 text-gray-400 p-1">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* AL TERMINAR: QUEDAN FOTOS EN EL CAJÓN */}
      {leftoverConfirm && (
        <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[200] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div role="alertdialog" aria-labelledby="leftover-title" className="my-auto bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 sm:p-8">
            <h3 id="leftover-title" className="text-xl font-bold text-gray-900 mb-3">{t('organizer.drawerLeftoverTitle')}</h3>
            <p className="text-gray-600 text-sm mb-4"><RichText text={t('organizer.drawerLeftoverDesc', { photos: drawerPhotos.length })} /></p>
            <div className="flex gap-2 mb-6 overflow-hidden">
              {drawerPhotos.slice(0, 5).map((url, i) => (
                <PhotoThumb key={`${url}-${i}`} src={url} className="w-14 h-14 rounded-lg object-cover bg-gray-100 shrink-0" />
              ))}
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={() => setLeftoverConfirm(false)}
                className="flex-1 px-4 py-3 rounded-xl bg-black text-white text-sm font-bold hover:bg-gray-800 transition-colors"
              >
                {t('organizer.drawerLeftoverBack')}
              </button>
              <button
                onClick={() => { setLeftoverConfirm(false); handleComplete({ ignoreDrawer: true }); }}
                className="flex-1 px-4 py-3 rounded-xl border-2 border-gray-200 text-sm font-bold text-gray-600 hover:border-black transition-colors"
              >
                {t('organizer.drawerLeftoverContinue')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL INTELIGENTE DE PÁGINAS VACÍAS */}
      {emptyPagesModalData && (
        <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[200] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="my-auto bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 sm:p-8">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold text-gray-900">Páginas Vacías Detectadas</h3>
            </div>
            
            <p className="text-gray-600 text-sm mb-6">
              <RichText text={t('organizer.emptyPagesDesc', { count: emptyPagesModalData.indices.length, pages: emptyPagesModalData.indices.map(i => i+1).join(', ') })} />
            </p>

            <div className="space-y-3">
              <button
                onClick={() => { setEmptyPagesModalData(null); if(onComplete && !isSaving) onComplete(); }}
                disabled={isSaving}
                className="w-full text-left px-4 py-3 rounded-xl border-2 border-gray-200 hover:border-black font-medium transition-all text-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Continuar y dejarlas en blanco (Hoja blanca)
              </button>

              {/* Si al borrar cualquier cosa bajamos de 40, bloqueamos la eliminación */}
              {(!canDeleteEven && !canKeepOneBlank && !canDeleteCompanion) ? (
                <div className="p-3 bg-red-50 text-red-600 rounded-xl text-xs font-medium border border-red-100">
                  {t('organizer.emptyPagesCantDelete')}
                </div>
              ) : (
                <>
                  {!emptyPagesModalData.isOdd ? (
                    <button 
                      onClick={() => executeDeleteEmptyPages('even')}
                      className="w-full text-left px-4 py-3 rounded-xl border-2 border-red-100 hover:border-red-500 hover:bg-red-50 font-medium transition-all text-sm text-red-600"
                    >
                      Eliminar las {emptyPagesModalData.indices.length} páginas vacías
                    </button>
                  ) : (
                    <div className="space-y-3 border-t border-gray-100 pt-3">
                      <p className="text-xs text-gray-500 font-bold uppercase">Opciones de Eliminación (Cantidad Impar)</p>
                      <p className="text-[11px] text-gray-400 leading-tight">{t('organizer.emptyPagesOddDesc')}</p>
                      
                      {canKeepOneBlank && (
                        <button 
                          onClick={() => executeDeleteEmptyPages('keep-one-blank')}
                          className="w-full text-left px-4 py-3 rounded-xl border-2 border-red-100 hover:border-red-500 hover:bg-red-50 font-medium transition-all text-sm text-red-600"
                        >
                          Eliminar {emptyPagesModalData.indices.length - 1} y dejar 1 en blanco al final
                        </button>
                      )}
                      
                      {canDeleteCompanion && (
                        <button 
                          onClick={() => executeDeleteEmptyPages('delete-companion')}
                          className="w-full text-left px-4 py-3 rounded-xl border-2 border-red-100 hover:border-red-500 hover:bg-red-50 font-medium transition-all text-sm text-red-600"
                        >
                          Eliminar {emptyPagesModalData.indices.length + 1}, incluida la página {companionCandidate! + 1}
                          {companionPhotoCount > 0
                            ? ` (¡tiene ${companionPhotoCount} foto${companionPhotoCount === 1 ? '' : 's'}!)`
                            : ' (está vacía)'}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="mt-6 flex justify-end">
               <button onClick={() => setEmptyPagesModalData(null)} className="px-4 py-2 text-sm font-bold text-gray-500 hover:text-black">Volver a editar</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMACIÓN DE ELIMINACIÓN DE PÁGINA */}
      {deletePageConfirm && (
        <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[200] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="my-auto bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 sm:p-8 animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-4 mb-5">
              <div className="w-12 h-12 bg-red-100 text-red-600 rounded-full flex items-center justify-center shrink-0">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-gray-900">Eliminar página {deletePageConfirm.pageIndex + 1}</h3>
                <p className="text-sm text-gray-500">Esta acción no se puede deshacer</p>
              </div>
            </div>

            <div className="space-y-3 mb-6">
              <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                <p className="text-xs font-bold text-red-500 uppercase tracking-widest mb-1">Página {deletePageConfirm.pageIndex + 1}</p>
                <p className="text-sm text-red-700">
                  {deletePageConfirm.photoCount > 0
                    ? <RichText text={isManualAlbum
                        ? t('organizer.drawerPagePhotosReturn', { count: deletePageConfirm.photoCount })
                        : t('organizer.deletePageHasPhotos', { count: deletePageConfirm.photoCount })} />
                    : 'Página vacía — sin fotos.'}
                </p>
              </div>

              {deletePageConfirm.companionOptions.length === 1 && (() => {
                const opt = deletePageConfirm.companionOptions[0];
                return (
                  <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                    <p className="text-xs font-bold text-red-500 uppercase tracking-widest mb-1">Página {opt.index + 1} (compañera)</p>
                    <p className="text-sm text-red-700">
                      {t('organizer.companionAlsoDeleted')}{' '}
                      {opt.photoCount > 0
                        ? <RichText text={isManualAlbum ? t('organizer.drawerPagePhotosReturn', { count: opt.photoCount }) : t('organizer.companionPhotosLost', { count: opt.photoCount })} />
                        : 'No tiene fotos.'}
                    </p>
                  </div>
                );
              })()}

              {deletePageConfirm.companionOptions.length > 1 && (
                <div role="radiogroup" aria-label="Página compañera a eliminar" className="space-y-2">
                  <p className="text-sm text-gray-600">{t('organizer.chooseCompanion')}</p>
                  {deletePageConfirm.companionOptions.map(opt => {
                    const selected = deletePageConfirm.selectedCompanion === opt.index;
                    const isPrev = opt.index < deletePageConfirm.pageIndex;
                    return (
                      <button
                        key={opt.index}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setDeletePageConfirm(prev => prev && { ...prev, selectedCompanion: opt.index })}
                        className={`w-full text-left rounded-xl px-4 py-3 border-2 transition-all flex items-start gap-3 ${
                          selected ? 'bg-red-50 border-red-400' : 'bg-white border-gray-200 hover:border-gray-400'
                        }`}
                      >
                        <span className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${selected ? 'border-red-600' : 'border-gray-300'}`}>
                          {selected && <span className="w-2 h-2 rounded-full bg-red-600" />}
                        </span>
                        <span>
                          <span className={`block text-xs font-bold uppercase tracking-widest mb-1 ${selected ? 'text-red-500' : 'text-gray-500'}`}>
                            Página {opt.index + 1} ({isPrev ? 'anterior' : 'siguiente'})
                          </span>
                          <span className={`block text-sm ${selected ? 'text-red-700' : 'text-gray-600'}`}>
                            {opt.photoCount > 0
                              ? <RichText text={isManualAlbum ? t('organizer.drawerPagePhotosReturn', { count: opt.photoCount }) : t('organizer.companionPhotosLost', { count: opt.photoCount })} />
                              : 'No tiene fotos.'}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setDeletePageConfirm(null)}
                className="flex-1 px-4 py-2.5 rounded-xl border-2 border-gray-200 text-sm font-bold text-gray-600 hover:border-gray-400 transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={() => executeDeletePage(deletePageConfirm.pageIndex, deletePageConfirm.selectedCompanion)}
                disabled={deletePageConfirm.companionOptions.length > 0 && deletePageConfirm.selectedCompanion === null}
                className="flex-1 px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Eliminar página
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMACIÓN DE ELIMINACIÓN DE FOTO / TEXTO */}
      {deleteSlotConfirm && (
        <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[200] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="my-auto bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 sm:p-8 animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-4 mb-5">
              <div className="w-12 h-12 bg-red-100 text-red-600 rounded-full flex items-center justify-center shrink-0">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-gray-900">
                  {deleteSlotConfirm.kind === 'text' ? 'Eliminar texto'
                    : deleteSlotConfirm.kind === 'drawer' ? t('organizer.drawerRemoveTitle')
                    : isManualAlbum ? t('organizer.drawerReturnTitle')
                    : 'Eliminar foto'}
                </h3>
                {!(isManualAlbum && deleteSlotConfirm.kind === 'photo') && (
                  <p className="text-sm text-gray-500">Esta acción no se puede deshacer</p>
                )}
              </div>
            </div>

            <div className="mb-6">
              {deleteSlotConfirm.kind !== 'text' ? (
                <>
                  <p className="text-sm text-gray-500 mb-3">
                    {deleteSlotConfirm.kind === 'drawer' ? t('organizer.drawerRemoveDesc')
                      : isManualAlbum ? t('organizer.drawerReturnDesc', { page: deleteSlotConfirm.pageIndex + 1 })
                      : `Se quitará de la página ${deleteSlotConfirm.pageIndex + 1}. Podrás volver a subirla después.`}
                  </p>
                  {deleteSlotConfirm.url && (
                    <div className="w-full aspect-square bg-gray-100 rounded-xl overflow-hidden flex items-center justify-center">
                      <PhotoThumb src={deleteSlotConfirm.url} className="w-full h-full object-contain" alt="Foto a eliminar" />
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="text-sm text-gray-500 mb-3">
                    Se borrará este texto de la página {deleteSlotConfirm.pageIndex + 1}:
                  </p>
                  <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                    <p className="text-sm text-red-700 break-words">
                      «{deleteSlotConfirm.text.slice(0, 120)}{deleteSlotConfirm.text.length > 120 ? '…' : ''}»
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setDeleteSlotConfirm(null)}
                className="flex-1 px-4 py-2.5 rounded-xl border-2 border-gray-200 text-sm font-bold text-gray-600 hover:border-gray-400 transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  const target = deleteSlotConfirm;
                  if (target.kind === 'drawer') executeRemoveFromDrawer(target.drawerIndex);
                  else if (target.kind === 'photo') executeRemovePhotoFromPage(target.pageIndex, target.photoIndex);
                  else executeRemoveTextBox(target.pageIndex, target.photoIndex);
                }}
                className="flex-1 px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 transition-all"
              >
                {deleteSlotConfirm.kind === 'text' ? 'Eliminar texto' : isManualAlbum ? t('organizer.drawerRemoveAction') : 'Eliminar foto'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE REORGANIZACIÓN COMPLETA DEL ÁLBUM */}
      {redistributeModal && (() => {
        const totalPhotos = safePhotos.flat().filter(p => p && p.trim() !== '').length;
        const cropCount = Object.keys(photoCrops || {}).length;
        const textCount = Object.values(textBoxSlots || {}).reduce(
          (n, slots) => n + Object.keys(slots || {}).length, 0
        );
        const pages = redistributeModal.pages;
        // Mismo rango que el paso inicial: aquí no hay páginas en blanco a
        // propósito, así que el total se acota a lo que las fotos permiten.
        const minPhotoP = getMinPhotoPages(totalPhotos);
        const maxPhotoP = getMaxPhotoPages(totalPhotos);
        const emptyPages = Math.max(0, pages - totalPhotos);
        const setPages = (v: number) => {
          let val = Math.min(Math.max(Number.isFinite(v) ? v : minPhotoP, minPhotoP), maxPhotoP);
          if (val % 2 !== 0) val = Math.min(val + 1, maxPhotoP);
          setRedistributeModal(m => (m ? { ...m, pages: val } : m));
        };

        return (
          <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[220] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="mt-auto sm:my-auto bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 sm:p-8 max-h-[min(90vh,100%)] overflow-y-auto animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
              <div className="flex items-start gap-4 mb-5">
                <div className="w-12 h-12 bg-red-100 text-red-600 rounded-full flex items-center justify-center shrink-0">
                  <Shuffle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-gray-900">Reorganizar el álbum</h3>
                  <p className="text-sm text-gray-500">
                    {t('organizer.redistributeDesc', { photos: totalPhotos })}
                  </p>
                </div>
              </div>

              {/* AVISO DE SEGURIDAD: qué se pierde exactamente */}
              <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-5">
                <p className="text-sm font-bold text-red-800 mb-2 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  Esto reinicia todo el orden actual
                </p>
                <ul className="text-[13px] text-red-700 space-y-1.5 list-disc pl-5">
                  <li><RichText text={t('organizer.redistributeWarnOrder')} /></li>
                  <li>
                    {cropCount > 0 || textCount > 0 ? (
                      <RichText text={t('organizer.redistributeWarnCounts', { crops: cropCount, texts: textCount })} />
                    ) : (
                      <>{t('organizer.redistributeWarnAll')}</>
                    )}
                  </li>
                  <li>{t('organizer.redistributeWarnLayouts')}</li>
                  <li><RichText text={t('organizer.redistributeWarnUndo', { photos: totalPhotos })} /></li>
                </ul>
              </div>

              {/* SELECTOR DE PÁGINAS: mismo control que en la creación del álbum */}
              <div className="mb-5">
                <div className="flex justify-between items-center mb-3">
                  <label className="font-medium">Páginas del álbum</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Quitar 2 páginas"
                      disabled={pages <= minPhotoP}
                      onClick={() => setPages(pages - 2)}
                      className="w-10 h-10 shrink-0 rounded-full border-2 border-gray-300 text-xl font-bold leading-none flex items-center justify-center hover:border-black transition-colors disabled:opacity-30 disabled:hover:border-gray-300 disabled:cursor-not-allowed"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={minPhotoP}
                      max={maxPhotoP}
                      step={2}
                      value={pages}
                      onChange={(e) => setPages(parseInt(e.target.value, 10))}
                      className="w-20 text-xl font-bold border-2 border-gray-300 rounded px-2 py-1 focus:border-black outline-none text-center"
                    />
                    <button
                      type="button"
                      aria-label="Añadir 2 páginas"
                      disabled={pages >= maxPhotoP}
                      onClick={() => setPages(pages + 2)}
                      className="w-10 h-10 shrink-0 rounded-full border-2 border-gray-300 text-xl font-bold leading-none flex items-center justify-center hover:border-black transition-colors disabled:opacity-30 disabled:hover:border-gray-300 disabled:cursor-not-allowed"
                    >
                      +
                    </button>
                  </div>
                </div>

                {maxPhotoP > minPhotoP && (
                  <>
                    <div className="flex justify-between text-xs text-gray-400 font-medium mb-1 px-0.5">
                      <span>Mín. {minPhotoP}</span>
                      <span>Máx. {maxPhotoP} con foto</span>
                    </div>
                    <PageRangeSlider
                      min={minPhotoP}
                      max={maxPhotoP}
                      step={2}
                      value={Math.min(Math.max(pages, minPhotoP), maxPhotoP)}
                      onChange={setPages}
                    />
                  </>
                )}

                <p className="text-xs text-gray-500 mt-3">
                  <RichText text={t('organizer.redistributeRules', { photos: totalPhotos, pages })} />
                </p>
                {emptyPages > 0 && (
                  <div className="mt-2 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    <AlertCircle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                    <p className="text-xs text-amber-700">
                      Hay más páginas que fotos: <strong>{emptyPages} quedarán vacías</strong> y tendrás que rellenarlas o eliminarlas después.
                    </p>
                  </div>
                )}
              </div>

              {/* ORDEN: el actual (A → Z) o invertido (Z → A) */}
              <div className="mb-5">
                <label className="font-medium block mb-2">Orden de las fotos</label>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { reverse: false, title: 'A → Z', hint: 'De la primera a la última' },
                    { reverse: true, title: 'Z → A', hint: 'Invertido: la última primero' },
                  ] as const).map(opt => (
                    <button
                      key={opt.title}
                      type="button"
                      aria-pressed={redistributeModal.reverse === opt.reverse}
                      onClick={() => setRedistributeModal(m => (m ? { ...m, reverse: opt.reverse } : m))}
                      className={`px-3 py-2.5 rounded-xl border-2 text-left transition-all ${redistributeModal.reverse === opt.reverse ? 'border-black bg-black text-white' : 'border-gray-200 text-gray-700 hover:border-gray-400'}`}
                    >
                      <span className="block text-sm font-bold">{opt.title}</span>
                      <span className={`block text-[11px] ${redistributeModal.reverse === opt.reverse ? 'text-white/70' : 'text-gray-500'}`}>{opt.hint}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* CONFIRMACIÓN EXPLÍCITA */}
              <label className="flex items-start gap-3 mb-5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={redistributeModal.confirmed}
                  onChange={(e) => setRedistributeModal(m => (m ? { ...m, confirmed: e.target.checked } : m))}
                  className="mt-0.5 w-5 h-5 shrink-0 accent-red-600 cursor-pointer"
                />
                <span className="text-sm text-gray-700">
                  {t('organizer.redistributeConfirm')}
                </span>
              </label>

              <div className="flex gap-3">
                <button
                  onClick={() => setRedistributeModal(null)}
                  className="flex-1 px-4 py-3 rounded-xl border-2 border-gray-200 text-sm font-bold text-gray-600 hover:border-gray-400 transition-all"
                >
                  Cancelar
                </button>
                <button
                  onClick={executeRedistribute}
                  disabled={!redistributeModal.confirmed}
                  className="flex-1 px-4 py-3 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 transition-all disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed"
                >
                  Reorganizar {pages} páginas
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL DE AYUDA */}
      {showHelpModal && (
        <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[300] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="mt-auto sm:my-auto bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 sm:p-8 animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-bold">Cómo organizar tu álbum</h3>
              <button onClick={() => setShowHelpModal(false)} className="p-1.5 hover:bg-gray-100 rounded-full transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-5 text-sm text-gray-700">
              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-full bg-black text-white flex items-center justify-center flex-shrink-0 text-base">↕</div>
                <div>
                  <p className="font-bold text-black mb-1">Reordenar páginas</p>
                  <p><RichText text={t('organizer.helpReorderDesc')} /></p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-full bg-black text-white flex items-center justify-center flex-shrink-0">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-bold text-black mb-1">Editar fotos de una página</p>
                  <p><RichText text={t('organizer.helpEditDesc')} /></p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-full bg-black text-white flex items-center justify-center flex-shrink-0 text-base">⇄</div>
                <div>
                  <p className="font-bold text-black mb-1">Mover fotos dentro de una página</p>
                  <p><RichText text={t('organizer.helpMoveDesc')} /></p>
                </div>
              </div>
            </div>

            <button
              onClick={() => setShowHelpModal(false)}
              className="mt-6 w-full py-3 bg-black text-white rounded-xl font-bold hover:bg-gray-800 transition-colors"
            >
              Entendido
            </button>
          </div>
        </div>
      )}

      {/* MODAL DE CONFLICTOS DE LAYOUT */}
      {layoutChangeModal && (
        <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[200] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="my-auto bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 sm:p-8 animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-gray-900">
                  {layoutChangeModal.type === 'decrease' ? 'Ajuste de Espacio' : 'Espacio Disponible'}
                </h3>
              </div>
            </div>

            {layoutChangeModal.type === 'decrease' ? (
              <div className="space-y-4">
                <p className="text-gray-600 text-sm">
                  <RichText text={t('organizer.layoutDecreaseDesc', { count: layoutChangeModal.overflowCount })} />
                </p>
                <div className="space-y-3">
                  <button onClick={() => { applyRippleShift(layoutChangeModal.pageIndex, layoutChangeModal.newVariant); setLayoutChangeModal(null); }} className="w-full text-left px-4 py-3 rounded-xl border-2 border-gray-200 hover:border-black font-medium transition-all text-sm">
                    Desplazar todas las fotos en cascada (Recomendado)
                  </button>
                  {layoutChangeModal.pageIndex < photos.length - 1 && (
                    <button onClick={() => { applyIncreaseNextPageVariant(layoutChangeModal.pageIndex, layoutChangeModal.newVariant); setLayoutChangeModal(null); }} className="w-full text-left px-4 py-3 rounded-xl border-2 border-gray-200 hover:border-black font-medium transition-all text-sm">
                      Aumentar el layout de la pág. siguiente en {layoutChangeModal.overflowCount}
                    </button>
                  )}
                  <button onClick={() => { applyDeleteOverflow(layoutChangeModal.pageIndex, layoutChangeModal.newVariant); setLayoutChangeModal(null); }} className="w-full text-left px-4 py-3 rounded-xl border-2 border-red-100 hover:border-red-500 hover:bg-red-50 font-medium transition-all text-sm text-red-600">
                    Eliminar la(s) foto(s) sobrante(s)
                  </button>
                  
                  <div className="pt-2 flex items-center gap-2">
                    <select value={selectedTargetPage} onChange={(e) => setSelectedTargetPage(Number(e.target.value))} className="flex-1 px-3 py-2 border-2 border-gray-200 rounded-xl focus:border-black outline-none text-sm">
                      {photos.map((_, i) => (
                         <option key={i} value={i}>Página {i + 1}</option>
                      ))}
                    </select>
                    <button onClick={() => { applyMoveToSpecificPage(layoutChangeModal.pageIndex, layoutChangeModal.newVariant, selectedTargetPage); setLayoutChangeModal(null); }} className="px-4 py-2 bg-black text-white rounded-xl font-bold text-sm hover:bg-gray-800">
                      Enviar a pág
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                <p className="text-gray-600 text-sm">
                  {t('organizer.layoutIncreaseDesc')}
                </p>
                <div className="space-y-3">
                  <button onClick={() => { applyPullShift(layoutChangeModal.pageIndex, layoutChangeModal.newVariant); setLayoutChangeModal(null); }} className="w-full text-left px-4 py-3 rounded-xl border-2 border-gray-200 hover:border-black font-medium transition-all text-sm">
                    Sí, reorganizar fotos
                  </button>
                  <button onClick={() => { applyIncreaseVariantOnly(layoutChangeModal.pageIndex, layoutChangeModal.newVariant); setLayoutChangeModal(null); }} className="w-full text-left px-4 py-3 rounded-xl border-2 border-gray-200 hover:border-black font-medium transition-all text-sm">
                    No, dejar espacios vacíos
                  </button>
                </div>
              </div>
            )}
            
            <div className="mt-6 flex justify-end">
               <button onClick={() => setLayoutChangeModal(null)} className="px-4 py-2 text-sm font-bold text-gray-500 hover:text-black">Cancelar</button>
            </div>
          </div>
        </div>
      )}

      <div className="relative flex flex-col mb-8 sticky top-20 bg-white/95 backdrop-blur-sm z-40 py-2 sm:py-4 border-b -mx-4 px-4 sm:mx-0 sm:px-0">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold">{album.name} Editor</h2>
            <p className="text-sm text-gray-500">{safePhotos.length} {t('organizer.pages')} • {isManualAlbum
              ? t('organizer.drawerCounts', { placed: safePhotos.flat().filter(p => p && p.trim() !== '').length, waiting: drawerPhotos.length })
              : `${safePhotos.flat().length} ${t('step.photos')}`}</p>
            <p className="text-[10px] text-gray-400 mt-0.5">{t('organizer.longPressHint')}</p>
          </div>
          <div className="flex items-center gap-2">
            {(isManualAlbum || !pagesLocked) && (
              <button
                onClick={isManualAlbum ? openAddToDrawer : openAppendPhotos}
                disabled={!!editorBatchProgress}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-full border-2 border-black bg-black text-white hover:bg-gray-800 transition-all text-xs font-bold disabled:opacity-50"
                title={isManualAlbum ? t('organizer.drawerAddTitle') : 'Añadir más fotos: van a páginas nuevas al final, sin tocar las que ya tienes'}
              >
                <Upload className="w-4 h-4" />
                <span className="hidden sm:inline">Añadir fotos</span>
              </button>
            )}
            {!pagesLocked && !isManualAlbum && safePhotos.flat().some(p => p && p.trim() !== '') && (
              <button
                onClick={openRedistributeModal}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-full border-2 border-gray-200 hover:border-black text-gray-500 hover:text-black transition-all text-xs font-bold"
                title="Reorganizar el álbum: repartir de nuevo todas las fotos y elegir cuántas páginas"
              >
                <Shuffle className="w-4 h-4" />
                <span className="hidden sm:inline">Reorganizar</span>
              </button>
            )}
            {safePhotos.length > 2 && (
              <button
                onClick={() => (reorderMultiPages !== null ? exitReorderMode() : startMultiReorder([]))}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-full border-2 transition-all text-xs font-bold ${
                  reorderMultiPages !== null
                    ? 'border-black bg-black text-white'
                    : 'border-gray-200 hover:border-black text-gray-500 hover:text-black'
                }`}
                title="Mover varias páginas: márcalas y elige dónde ponerlas"
              >
                <ListChecks className="w-4 h-4" />
                <span className="hidden sm:inline">Mover páginas</span>
              </button>
            )}
            <button
              onClick={() => setShowHelpModal(true)}
              className="p-2 rounded-full border-2 border-gray-200 hover:border-black text-gray-400 hover:text-black transition-all"
              title="Ayuda"
            >
              <HelpCircle className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* Banner de modo reordenamiento — superpuesto (absolute) para no alterar la altura
            del header sticky; si empujara el layout, el scroll saltaría al activar el modo. */}
        {reorderMultiPages !== null && (
          <div className="absolute left-4 right-4 sm:left-0 sm:right-0 top-full mt-2 flex items-center justify-between bg-black text-white rounded-lg px-3 py-2 text-xs font-bold shadow-inner z-50">
            <span>
              {reorderMultiTargeting
                ? `Toca la página junto a la que quieres poner ${reorderMultiPages.length === 1 ? 'la página' : `las ${reorderMultiPages.length} páginas`}`
                : reorderMultiPages.length === 0
                ? 'Toca las páginas que quieres mover'
                : `☑ ${reorderMultiPages.length} página${reorderMultiPages.length === 1 ? '' : 's'} seleccionada${reorderMultiPages.length === 1 ? '' : 's'} — toca para marcar o desmarcar`}
            </span>
            <div className="flex items-center gap-2 ml-3 flex-shrink-0">
              {/* Eliminar página: solo con una marcada (el borrado elige su compañera aparte). */}
              {!reorderMultiTargeting && !pagesLocked && reorderMultiPages.length === 1 && (
                <button
                  onClick={() => { const idx = reorderMultiPages[0]; exitReorderMode(); handleDeletePage(idx); }}
                  className="p-1 rounded-full bg-red-600 text-white hover:bg-red-700 transition-colors"
                  title={`Eliminar página ${reorderMultiPages[0] + 1}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              {reorderMultiTargeting ? (
                <button
                  onClick={() => { setReorderMultiTargeting(false); setReorderTargetPage(null); }}
                  className="px-2.5 py-1 rounded-full border border-white/60 hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  ← Volver
                </button>
              ) : (
                <button
                  onClick={() => setReorderMultiTargeting(true)}
                  disabled={reorderMultiPages.length === 0 || reorderMultiPages.length >= safePhotos.length}
                  className="px-2.5 py-1 rounded-full bg-white text-black hover:bg-gray-200 transition-colors whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none"
                >
                  Mover →
                </button>
              )}
              <button onClick={exitReorderMode} className="p-0.5 hover:bg-white/20 rounded-full transition-colors" title="Cancelar">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-2 sm:gap-x-3 md:gap-x-4 gap-y-12 sm:gap-y-16">
        
        {/* CUADRO 1: Interior de la Portada Principal */}
        <div className="relative group flex flex-col">
          <div className="flex items-center justify-between mb-4 h-10 md:h-12">
            <span className="text-sm font-bold uppercase tracking-widest text-gray-400">Interior Portada</span>
          </div>
          <AlbumFillerPage size={sizeStr} kind="innerCover" className="transition-all mt-auto" />
        </div>

        {/* CUADROS INTERMEDIOS: Páginas reales del usuario */}
        {safePhotos.map((pagePhotos, pageIndex) => {
          const isMulti = reorderMultiPages !== null;
          const isReorderMode = isMulti;
          const isSelected = isMulti && reorderMultiPages!.includes(pageIndex);
          const isTarget = reorderTargetPage === pageIndex;
          // Al marcar varias, todas las páginas responden al toque (marcar/desmarcar);
          // al elegir destino, solo las no marcadas.
          const isMultiPicking = isMulti && !reorderMultiTargeting;
          // Página 1 (pageIndex 0) siempre se empareja con el cuadro "Reverso" en la
          // fila 1; de ahí en adelante las páginas van de a pares (2-3, 4-5, 6-7...).
          // El botón de insertar (col-span-2) solo puede caer justo después de
          // completar una fila/pareja, nunca en medio — por eso la condición es
          // pageIndex par (después de 1, 3, 5...) y no hay botón antes de Página 1.
          const isSpreadBoundary = pageIndex % 2 === 0 && pageIndex < safePhotos.length - 1;

          return (
            <Fragment key={pageIndex}>
            <div
              id={`album-page-${pageIndex}`}
              className={`relative flex flex-col transition-all duration-200 ${isReorderMode && !isSelected && !isTarget ? (isMultiPicking ? 'opacity-70' : 'opacity-50') : ''}`}
            >
              {/* Capa de toque para marcar/desmarcar (modo varias páginas) */}
              {isMultiPicking && (
                <button
                  onClick={() => toggleMultiReorderPage(pageIndex)}
                  className="absolute inset-0 z-20 w-full h-full cursor-pointer rounded-sm"
                  aria-label={`${isSelected ? 'Desmarcar' : 'Marcar'} página ${pageIndex + 1}`}
                  aria-pressed={isSelected}
                />
              )}
              {/* Capa de toque para seleccionar destino (modo reordenamiento, páginas no seleccionadas) */}
              {isReorderMode && !isMultiPicking && !isSelected && reorderTargetPage === null && (
                <button
                  onClick={() => setReorderTargetPage(pageIndex)}
                  className="absolute inset-0 z-20 w-full h-full cursor-pointer rounded-sm"
                  aria-label={`Seleccionar página ${pageIndex + 1} como destino`}
                />
              )}

              {/* Header de la página */}
              <div className="flex items-center justify-between mb-4 h-10 md:h-12">
                <span className={`text-sm font-bold uppercase tracking-widest ${isSelected ? 'text-black' : 'text-gray-400'}`}>
                  Página {pageIndex + 1}                </span>
                {isMulti ? (
                  <span
                    className={`w-7 h-7 rounded-full border-2 flex items-center justify-center transition-colors ${
                      isSelected ? 'bg-black border-black text-white' : 'bg-white border-gray-300'
                    }`}
                    aria-hidden
                  >
                    {isSelected && <Check className="w-4 h-4" />}
                  </span>
                ) : !isReorderMode ? (
                  <button
                    onClick={() => setAdvancedSettingsModal(pageIndex)}
                    className="flex items-center gap-1.5 px-3 md:px-4 py-1.5 md:py-2 rounded-full border-2 bg-white text-black border-gray-200 hover:border-black transition-all"
                  >
                    <Pencil className="w-3.5 h-3.5 md:w-4 md:h-4" />
                    <span className="text-xs md:text-sm font-bold uppercase tracking-tight hidden sm:inline">
                      {t('organizer.pageSettings') || 'Ajustes'}
                    </span>
                  </button>
                ) : null}
              </div>

              {/* Thumbnail de la página con overlay de acciones */}
              <div className="relative mt-auto">
                <AlbumPageFrame
                  size={sizeStr}
                  className={`transition-all flex flex-col items-center justify-center ${
                    isSelected
                      ? 'border-black ring-4 ring-black/15'
                      : isTarget
                      ? 'border-black ring-2 ring-black/30'
                      : 'border-gray-100'
                  }`}
                  style={{ userSelect: 'none' }}
                  onPointerDown={!isReorderMode ? e => handlePageLongPress(pageIndex, e) : undefined}
                >
                  {(() => {
                    const slots = getAlbumPageSlots(albumPageSource, pageIndex, sizeStr);
                    return (
                      <AlbumPageSlots
                        slots={slots}
                        renderSlot={(slot, photoIndex) => (
                          <>
                            <AlbumEditorPhotoSlot
                              photo={slot.photo} textBox={slot.text} crop={slot.crop} textAspect={slot.aspect}
                              pageIndex={pageIndex} photoIndex={photoIndex}
                              photoCount={slots.length}
                              editingPageIndex={null}
                              isDragging={false}
                              isDragTarget={false}
                              onDragStart={handleDragStart}
                              handleRemovePhotoFromPage={handleRemovePhotoFromPage} setEditingTextSlot={setEditingTextSlot} handleRemoveTextBox={handleRemoveTextBox} handleAddPhotoToPage={handleSpecificFileSelection} onPickPhoto={pickSlotPhoto} handleAddTextBox={handleAddTextBox}
                              onOpenCropModal={(pIdx, idx, aspect) => setCropModalData({ pageIndex: pIdx, photoIndex: idx, aspectRatio: aspect })}
                              onPhotoError={handlePhotoError}
                              onPhotoRetry={handlePhotoRetry}
                              t={t}
                            />
                          </>
                        )}
                      />
                    );
                  })()}
                </AlbumPageFrame>

                {/* Lienzo en blanco: una página vacía invita a diseñarla */}
                {isManualAlbum && !isReorderMode && !pageHasContent(pageIndex) && (
                  <button
                    type="button"
                    onPointerDown={e => handlePageLongPress(pageIndex, e)}
                    onClick={() => setAdvancedSettingsModal(pageIndex)}
                    className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 p-2 text-gray-400 hover:text-black transition-colors"
                    aria-label={t('organizer.drawerDesignPage', { page: pageIndex + 1 })}
                  >
                    <Plus className="w-6 h-6" />
                    <span className="text-[11px] sm:text-xs font-bold text-center">{t('organizer.drawerDesignHint')}</span>
                  </button>
                )}

                {/* Overlay de acciones al seleccionar página destino */}
                {isTarget && isMulti && reorderMultiTargeting && (
                  <div className="absolute inset-0 bg-black/65 flex flex-col items-center justify-center gap-2.5 z-10 p-3">
                    <button
                      onClick={() => handleMovePagesNextTo(pageIndex, 'before')}
                      className="w-full py-3 bg-white text-black font-bold rounded-xl text-sm hover:bg-gray-100 transition-colors"
                    >
                      ← Poner antes de esta
                    </button>
                    <button
                      onClick={() => handleMovePagesNextTo(pageIndex, 'after')}
                      className="w-full py-3 bg-white text-black font-bold rounded-xl text-sm hover:bg-gray-100 transition-colors"
                    >
                      Poner después de esta →
                    </button>
                    <button
                      onClick={() => setReorderTargetPage(null)}
                      className="text-white/60 text-xs mt-1 hover:text-white/90 transition-colors"
                    >
                      ← Elegir otra página
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Insertar páginas en blanco entre este spread y el siguiente.
                Se mantiene montado (solo deshabilitado) durante el modo de
                reordenamiento para no encoger el grid y saltar el scroll. */}
            {isSpreadBoundary && !pagesLocked && (
              <button
                onClick={() => handleAddPage(pageIndex)}
                disabled={isReorderMode}
                className="col-span-2 flex items-center justify-center gap-2 py-3 text-gray-300 hover:text-black border-2 border-dashed border-transparent hover:border-gray-300 rounded-xl transition-all disabled:opacity-30 disabled:pointer-events-none"
                title="Insertar 2 páginas en blanco aquí"
              >
                <Plus className="w-4 h-4" />
                <span className="text-xs font-bold uppercase tracking-widest">Insertar páginas aquí</span>
              </button>
            )}
            </Fragment>
          );
        })}

        {/* PÁGINA EN BLANCO */}
        {safePhotos.length % 2 !== 0 && (
          <div className="relative group flex flex-col">
            <div className="flex items-center justify-between mb-4 h-10 md:h-12">
              <span className="text-sm font-bold uppercase tracking-widest text-gray-400">Página en Blanco</span>
            </div>
            <AlbumFillerPage size={sizeStr} kind="blank" className="transition-all mt-auto" />
          </div>
        )}

        {/* CUADRO FINAL: Interior de la Contraportada */}
        <div className="relative group flex flex-col">
          <div className="flex items-center justify-between mb-4 h-10 md:h-12">
            <span className="text-sm font-bold uppercase tracking-widest text-gray-400">Interior Contraportada</span>
          </div>
          <AlbumFillerPage size={sizeStr} kind="innerBackCover" className="transition-all mt-auto" />
        </div>

      </div>

      <div className="mt-12 flex justify-center">
        <button
          onClick={() => handleComplete()}
          disabled={isSaving}
          className="px-8 py-3 bg-black text-white rounded-full hover:bg-gray-800 transition-all shadow-lg font-medium text-base disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('organizer.complete')}
        </button>
      </div>

      <div className="mt-20 text-center pb-20">
        {pagesLocked ? (
          <div className="inline-flex items-center gap-3 px-6 py-4 bg-amber-50 border border-amber-200 rounded-2xl text-amber-700">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <span className="text-sm font-medium">{t('creator.pagesLockedBanner')}</span>
          </div>
        ) : (
          <button onClick={() => handleAddPage(safePhotos.length - 1)} className="inline-flex items-center gap-3 px-8 py-4 bg-white border-2 border-dashed border-gray-300 rounded-2xl hover:border-black hover:bg-gray-50 transition-all text-gray-500 hover:text-black"><Layers className="w-6 h-6" /><span className="text-lg font-medium">{t('organizer.addPageEnd') || 'Añadir páginas'} (+2)</span></button>
        )}
      </div>

      {cropModalData !== null && (
        <CropModal
          isOpen={true}
          onClose={() => setCropModalData(null)}
          imageSrc={photos[cropModalData.pageIndex]?.[cropModalData.photoIndex] || ''}
          currentCrop={photoCrops[`${cropModalData.pageIndex}-${cropModalData.photoIndex}`]}
          aspectRatio={cropModalData.aspectRatio}
          title={`Ajustar Foto de Página`}
          onSave={(newCrop) => {
            onPhotoCropsChange({
              ...photoCrops,
              [`${cropModalData.pageIndex}-${cropModalData.photoIndex}`]: newCrop
            });
          }}
        />
      )}

      {editingTextSlot && currentEditingText && (() => {
        const pIdx = editingTextSlot.pageIndex;
        const tIdx = editingTextSlot.photoIndex;
        const fontSize = currentEditingText.fontSize || 24;
        const textValue = currentEditingText.text || '';
        const isShrink = editingOverflowMode === 'shrink';
        // Cuánto del alto útil del marco ocupa el texto, medido de verdad. En
        // 'shrink' cuenta con la letra mínima, que es hasta donde se puede bajar.
        const fill = measureTextFill(textValue, isShrink ? Math.min(fontSize, MIN_FONT_SIZE) : fontSize, editingTextShape);
        const fillPct = fill === null ? null : Math.min(100, Math.round(fill * 100));
        const close = () => setEditingTextSlot(null);
        const labelCls = 'text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-1.5 flex items-center gap-1.5';
        const selectCls = 'w-full px-3 py-2.5 md:py-2 text-sm border-2 border-gray-100 rounded-xl focus:outline-none focus:border-black bg-white cursor-pointer';
        const toolBtn = (active: boolean) =>
          `flex-1 md:flex-none md:w-9 h-11 md:h-9 rounded-lg border-2 flex items-center justify-center transition-all ${active ? 'border-black bg-black text-white' : 'border-gray-100 text-gray-500 hover:border-gray-300 hover:text-black'}`;
        return (
          <div
            className="fixed inset-0 overflow-y-auto bg-black/60 backdrop-blur-sm flex items-center justify-center z-[120] p-3 sm:p-6"
            onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('organizer.editText')}
              className="bg-white rounded-2xl w-full max-w-md md:max-w-5xl max-h-full md:max-h-[min(92vh,820px)] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
            >
              {/* Cabecera */}
              <div className="flex items-center justify-between gap-3 px-4 md:px-6 py-3 border-b border-gray-100 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Type className="w-5 h-5 md:w-4 md:h-4 shrink-0" />
                  <h4 className="text-lg md:text-base font-bold truncate">{t('organizer.editText')}</h4>
                </div>
                <button onClick={close} aria-label="Cerrar" className="p-2 md:p-1.5 -mr-1 hover:bg-gray-100 rounded-full transition-colors">
                  <X className="w-5 h-5 md:w-4 md:h-4" />
                </button>
              </div>

              {/* Cuerpo: en móvil una columna con scroll; en PC el marco a la
                  izquierda, grande, y los controles a la derecha. */}
              <div className="flex-1 min-h-0 overflow-y-auto md:overflow-hidden md:grid md:grid-cols-[minmax(0,1fr)_320px]">
                <div className="bg-gray-50 px-4 py-4 md:p-8 flex flex-col items-center justify-center gap-2 md:overflow-y-auto">
                  {/* El área de edición tiene la forma del marco real y la letra va
                      en cqi sobre su ancho, igual que en la página: lo que se ve
                      aquí es lo que se imprime. */}
                  <div
                    className="bg-white shadow-sm ring-1 ring-gray-200 focus-within:ring-2 focus-within:ring-black flex items-center justify-center cursor-text transition-shadow [--editor-h:min(34vh,300px)] md:[--editor-h:min(60vh,520px)]"
                    style={{
                      containerType: 'inline-size',
                      aspectRatio: String(editingTextAspect),
                      width: `min(100%, calc(var(--editor-h) * ${editingTextAspect}))`,
                    }}
                    onMouseDown={(e) => {
                      // Clic en el margen del marco: escribir sigue al final.
                      if (e.target === e.currentTarget) {
                        e.preventDefault();
                        textEditorRef.current?.focusEnd();
                      }
                    }}
                    data-text-editor-box
                  >
                    <StyledTextEditor
                      key={`${pIdx}-${tIdx}`}
                      ref={textEditorRef}
                      text={textValue}
                      marks={currentEditingText.marks}
                      onChange={(text, marks) => updateTextBox(pIdx, tIdx, { text, marks })}
                      onActiveMarkChange={setActiveTextMark}
                      placeholder="Escribe tu texto aquí..."
                      maxLength={MAX_SHRINK_CHARS}
                      fits={(text, marks) => textFitsForMode(text, fontSize, editingOverflowMode, { ...editingTextShape, marks })}
                      style={{
                        fontSize: `${getEffectiveFontSize(fontSize, textValue, editingOverflowMode, editingTextShape) * 0.25}cqi`,
                        fontFamily: currentEditingText.fontFamily,
                        color: currentEditingText.color,
                        textAlign: currentEditingText.textAlign || 'center',
                        lineHeight: '1.3'
                      }}
                      autoFocus
                    />
                  </div>
                  {/* Cuánto queda: así nadie cree que hay sitio cuando ya no lo hay. */}
                  <div className="w-full max-w-xs" data-text-fill>
                    {fillPct !== null ? (
                      <>
                        <div className="h-1 rounded-full bg-gray-200 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${fillPct >= 97 ? 'bg-red-500' : fillPct >= 85 ? 'bg-amber-500' : 'bg-black'}`}
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                        <p className={`text-[11px] mt-1 text-center ${fillPct >= 97 ? 'text-red-600 font-medium' : 'text-gray-500'}`}>
                          {fillPct >= 97 ? t('organizer.boxFull') : t('organizer.spaceUsed', { percent: fillPct })}
                        </p>
                      </>
                    ) : !isShrink ? (
                      <p className="text-[11px] text-gray-500 text-center">{t('organizer.maxCharsHint', { count: getMaxCharsForFontSize(fontSize, editingTextShape) })}</p>
                    ) : null}
                    <p className="hidden md:block text-[11px] text-gray-400 text-center mt-0.5">{t('organizer.previewHint')}</p>
                  </div>
                </div>

                <div className="px-4 py-4 md:px-5 md:py-5 space-y-4 md:border-l md:border-gray-100 md:overflow-y-auto">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelCls}><ALargeSmall className="w-3.5 h-3.5" /> {t('organizer.size')}</label>
                      <select value={currentEditingText.fontSize} onChange={(e) => updateTextBox(pIdx, tIdx, { fontSize: parseInt(e.target.value) })} className={selectCls}>{FONT_SIZES.map(size => <option key={size} value={size}>{size}px</option>)}</select>
                    </div>
                    <div>
                      <label className={labelCls}>{t('organizer.font')}</label>
                      <select value={currentEditingText.fontFamily} onChange={(e) => updateTextBox(pIdx, tIdx, { fontFamily: e.target.value })} className={selectCls}><option value="Arial">Sans Serif</option><option value="Georgia">Serif</option><option value="Courier New">Monospace</option><option value="'Playfair Display', serif">Elegant</option><option value="'Dancing Script', cursive">Handwritten</option></select>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-gray-600">{isShrink ? t('organizer.overflowShrink') : t('organizer.overflowLimit')}</span>
                    <Switch
                      checked={isShrink}
                      onCheckedChange={(checked: boolean) => updateTextBox(pIdx, tIdx, { overflowMode: (checked ? 'shrink' : 'limit') as TextOverflowMode })}
                      title={t('organizer.overflowMode')}
                    />
                  </div>

                  <div>
                    <label className={labelCls}>{t('organizer.textAlign')} · {t('organizer.textStyle')}</label>
                    <div className="flex flex-wrap md:flex-nowrap items-center gap-2 md:gap-1.5">
                      <div className="flex gap-2 md:gap-1.5 flex-[4] md:flex-none">
                        {([
                          { value: 'left', Icon: AlignLeft },
                          { value: 'center', Icon: AlignCenter },
                          { value: 'right', Icon: AlignRight },
                          { value: 'justify', Icon: AlignJustify },
                        ] as const).map(({ value, Icon }) => (
                          <button
                            key={value}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => updateTextBox(pIdx, tIdx, { textAlign: value })}
                            title={t(`organizer.align.${value}`)}
                            aria-pressed={(currentEditingText.textAlign || 'center') === value}
                            className={toolBtn((currentEditingText.textAlign || 'center') === value)}
                          >
                            <Icon className="w-4 h-4" />
                          </button>
                        ))}
                      </div>
                      <span className="hidden md:block w-px h-6 bg-gray-200 mx-1" />
                      <div className="flex gap-2 md:gap-1.5 flex-[2] md:flex-none">
                        {([
                          { key: 'bold', bit: MARK_BOLD, Icon: Bold },
                          { key: 'italic', bit: MARK_ITALIC, Icon: Italic },
                        ] as const).map(({ key, bit, Icon }) => (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={!!(activeTextMark & bit)}
                            // Sin robar el foco al editor: así la selección sigue viva.
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => textEditorRef.current?.toggle(bit)}
                            title={t(`organizer.style.${key}`)}
                            className={toolBtn(!!(activeTextMark & bit))}
                          >
                            <Icon className="w-4 h-4" />
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-1.5">{t('organizer.styleHint')}</p>
                  </div>

                  <div>
                    <label className={labelCls}>{t('organizer.color')}</label>
                    {(() => {
                      const presets = ['#000000', '#EF4444', '#3B82F6', '#10B981'];
                      const current = (currentEditingText.color || '#000000').toUpperCase();
                      const isCustom = !presets.includes(current);
                      const dot = 'w-9 h-9 md:w-7 md:h-7 rounded-full transition-shadow';
                      const selected = 'ring-2 ring-offset-2 ring-black';
                      return (
                        <div className="flex flex-wrap items-center gap-3 md:gap-2.5 p-1">
                          {presets.map(color => (
                            <button key={color} type="button" aria-label={color} aria-pressed={current === color} onMouseDown={(e) => e.preventDefault()} onClick={() => updateTextBox(pIdx, tIdx, { color })} className={`${dot} border border-black/10 ${current === color ? selected : 'hover:ring-2 hover:ring-offset-2 hover:ring-gray-300'}`} style={{ backgroundColor: color }} />
                          ))}
                          {/* Color personalizado: el selector nativo del sistema, tapado por
                              un círculo. Un "+" discreto mientras no se use; el color elegido después. */}
                          <label
                            title={t('organizer.customColor')}
                            className={`${dot} relative cursor-pointer flex items-center justify-center ${isCustom ? selected : 'border-2 border-dashed border-gray-300 text-gray-400 hover:border-gray-500 hover:text-gray-600'}`}
                            style={isCustom ? { backgroundColor: current } : undefined}
                          >
                            {!isCustom && <Plus className="w-4 h-4 md:w-3.5 md:h-3.5" />}
                            <input
                              type="color"
                              aria-label={t('organizer.customColor')}
                              value={/^#[0-9A-F]{6}$/.test(current) ? current.toLowerCase() : '#000000'}
                              onChange={(e) => updateTextBox(pIdx, tIdx, { color: e.target.value.toUpperCase() })}
                              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer appearance-none border-0 p-0"
                            />
                          </label>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {/* Pie: siempre visible, también con el teclado del móvil abierto. */}
              <div className="shrink-0 border-t border-gray-100 px-4 md:px-6 py-3 flex justify-end">
                <button onClick={close} className="w-full md:w-auto md:px-8 py-3 md:py-2.5 bg-black text-white rounded-xl hover:bg-gray-800 transition-all font-bold text-base md:text-sm shadow-lg shadow-black/10">{t('organizer.saveChanges')}</button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}