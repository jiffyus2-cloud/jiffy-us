import { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { ChevronLeft, Home, ShoppingBag, Settings, Image as ImageIcon, ShoppingCart, Loader2, Upload, BookMarked, Check, Sparkles, AlertTriangle, RefreshCw, LifeBuoy, Signal } from 'lucide-react';
import ProductSelection, { ProductType } from './ProductSelection';
import AlbumCustomization, { CustomizationOptions } from './AlbumCustomization';
import PhotoOrganizer from './PhotoOrganizer';
import type { PageEditMode } from './PageCropWorkspace';
import CalendarCustomization, { CalendarCustomizationOptions } from './CalendarCustomization';
import CalendarOrganizer from './CalendarOrganizer';
import DraftPromptModal from './DraftPromptModal';
import HolidayNoticeModal from './HolidayNoticeModal';
import CustomAlbumInfo, { CustomAlbumSize } from './CustomAlbumInfo';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../../hooks/useAuth';
import { useCart } from '../context/CartContext';
import { useStoragePolicy } from '../../hooks/useStoragePolicy';
import { Album, Calendar, CustomAlbumProduct, BASE_ALBUM, BASE_CALENDAR, BASE_CUSTOM_ALBUM } from '../types/products';
import { lookupUploaded, recordUploaded, signatureForUrl, purgeExpiredUploads, getReservedOrderId, setReservedOrderId, clearReservedOrderId } from '../utils/uploadLedger';
import { createDraftOrder, getOrder, getUserSavedDrafts, deleteSavedDraft, updateOrderDesign, createCustomAlbumOrder, PhotoUploadError, PhotoLossError, PageCountChangedError, ASSISTABLE_DRAFT_STATUSES, PAID_EDITABLE_STATUSES, newOrderId, storageUrlExists, storagePhotoQuickStatus, type UploadHooks, type UploadCount } from '../../services/orderService';
import { buildWhatsAppUrl } from '../config/contact';
import type { PageVariantId } from '../utils/pageLayouts';
import { collectDesignPhotos, findBrokenPhotos, describePhotoLocations, isLocalPhotoUrl, type PhotoRef } from '../utils/photoHealth';
import { getDraft, putDraft, deleteDraft } from '../utils/draftDb';
import { saveEditSession, loadEditSession, clearEditSession, reviveEditSession, decideResume, assistSessionUid, canResumeAssist, autosaveDelay, markEditing, unmarkEditing, wasReloadedWhileEditing, type EditSession } from '../utils/editSession';
import ResumeEditingBanner from './ResumeEditingBanner';
import LeaveEditorPrompt from './LeaveEditorPrompt';
import { useFileDrop } from '../hooks/useFileDrop';
import { createSaveQueue, withTimeout, isDefinitelyOffline, SaveTimeoutError, SaveCancelledError, type SaveTaskContext, type EnqueueOptions } from '../utils/saveQueue';

/** Tiempo máximo sin avance (ninguna foto subida) antes de abandonar un guardado. */
const SAVE_IDLE_TIMEOUT_MS = 2 * 60 * 1000;
/** Consulta del tope de borradores antes de crear uno nuevo. */
const DRAFT_LIMIT_CHECK_TIMEOUT_MS = 20 * 1000;

const GUEST_DRAFT_KEY = 'pending_checkout';
/** Cada cuánto, como mucho, se anota la sesión de edición en el dispositivo. */
const SESSION_WRITE_DELAY_MS = 800;
/** Consultar el pedido al recuperar la sesión; sin respuesta manda la copia local. */
const RESUME_CHECK_TIMEOUT_MS = 8 * 1000;

// Una sola cola para toda la app, no una por montaje: si el cliente sale del
// editor con un guardado en curso y vuelve a entrar, los dos escribirían el
// mismo pedido a la vez y el más viejo podía quedar encima.
const saveQueue = createSaveQueue({ idleTimeoutMs: SAVE_IDLE_TIMEOUT_MS });

type Step = 'product' | 'customization' | 'organize' | 'checkout' | 'custom-album-info';

/**
 * Modo asistencia: el dueño de la tienda abrió desde el panel el borrador de un
 * cliente. Todo lo que se guarde va con el uid del CLIENTE (así `userId` del
 * pedido y la carpeta de Storage siguen siendo suyos) y sin pisar su
 * nombre/correo con los del administrador.
 */
interface AdminEditContext {
  orderId: string;
  userId: string;
  status: string;
  customerName?: string;
  customerEmail?: string;
  /** Pedido ya pagado: se edita sin cambiar el número de páginas ni el estado. */
  paid?: boolean;
}

const detectProductType = (order: any): ProductType => {
  const productTypeStr = String(order.productType || order.product?.type || order.product?.id || order.product?.name || '').toLowerCase();
  return productTypeStr.includes('calendar') || productTypeStr.includes('calendario') ? 'calendar' : 'album';
};

export default function Creator() {
  const { t } = useLanguage();
  const { user, userData, isLoading: authLoading } = useAuth();
  const { addItem: addToCart } = useCart();
  // Tope de borradores simultáneos: lo fija el dueño en settings/storage_policy.
  const storagePolicy = useStoragePolicy();
  const navigate = useNavigate();
  const location = useLocation();
  const [currentStep, setCurrentStep] = useState<Step>('product');
  const [isSaving, setIsSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  /** «34 de 120 fotos» en el modal de guardado; `null` si no hay fotos que subir. */
  const [uploadCount, setUploadCount] = useState<UploadCount | null>(null);
  /** Reintento automático en curso (1, 2…) tras cortarse la conexión; 0 si no. */
  const [uploadRetry, setUploadRetry] = useState(0);
  const resetUploadUi = () => { setUploadProgress(0); setUploadCount(null); setUploadRetry(0); };
  const showUploadProgress = (progress: number, count?: UploadCount) => {
    setUploadProgress(progress);
    if (count) setUploadCount(count);
  };
  /** «página 34 de 250 (102 de 734 fotos)» en álbumes; «102 de 734 fotos» en lo demás. */
  const uploadCountText = (c: UploadCount) =>
    c.pagesTotal
      ? t('creator.uploadPageCount', { page: c.pagesDone ?? 0, pages: c.pagesTotal, done: c.done, total: c.total })
      : t('creator.uploadCount', { done: c.done, total: c.total });

  const savingMessages = [
    'Estamos preparando tu álbum ✨',
    'Tus recuerdos están casi listos 📸',
    'Optimizando la calidad de tus fotos 🖼️',
    'Guardando cada detalle con cuidado 💛',
    'Ya casi terminamos, un momento más...',
  ];
  const [savingMsgIndex, setSavingMsgIndex] = useState(0);
  useEffect(() => {
    if (!isSaving) return;
    setSavingMsgIndex(0);
    const interval = setInterval(() => {
      setSavingMsgIndex(prev => (prev + 1) % savingMessages.length);
    }, 2500);
    return () => clearInterval(interval);
  }, [isSaving]);
  const [resumingOrderId, setResumingOrderId] = useState<string | null>(null);
  const [editingPaidOrderId, setEditingPaidOrderId] = useState<string | null>(null);
  const [isPageCountLocked, setIsPageCountLocked] = useState(false);
  const [adminEdit, setAdminEdit] = useState<AdminEditContext | null>(null);
  // Los guardados corren dentro de la cola y leen de aquí, no de la closure.
  const adminEditRef = useRef<AdminEditContext | null>(null);
  const [adminEditError, setAdminEditError] = useState<string | null>(null);

  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const activeDraftIdRef = useRef<string | null>(null);
  const updateActiveDraftId = (id: string | null) => {
    activeDraftIdRef.current = id;
    setActiveDraftId(id);
  };
  const [savedDrafts, setSavedDrafts] = useState<any[]>([]);
  const [showDraftPrompt, setShowDraftPrompt] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  /** El clic está esperando a que termine un guardado anterior (p. ej. un autoguardado). */
  const [waitingPreviousSave, setWaitingPreviousSave] = useState(false);
  const [draftSaveSuccess, setDraftSaveSuccess] = useState(false);
  const [showDraftHint, setShowDraftHint] = useState(false);
  const [autoSaveBanner, setAutoSaveBanner] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);

  /**
   * Equivalencias `blob:`/`data:` → URL de Firebase Storage descubiertas en guardados
   * anteriores de esta sesión. Evita resubir lo ya subido y, sobre todo, permite guardar
   * aunque la `blob:` original haya muerto (pestaña descartada por iOS, PWA en segundo plano).
   */
  const [uploadedUrlMap, setUploadedUrlMap] = useState<Record<string, string>>({});
  /** Fotos que no se pudieron subir tras los reintentos; bloquea el avance a checkout. */
  const [uploadFailure, setUploadFailure] = useState<{ urls: string[]; count: number; unreadable: number } | null>(null);
  /**
   * Fotos ya guardadas que no cargan (archivo borrado o dañado). El guardado sí
   * se hace, para no perder trabajo, pero se avisa y no se pasa al pago: esas
   * fotos saldrían en blanco en el álbum impreso.
   */
  const [brokenPhotosWarning, setBrokenPhotosWarning] = useState<{ refs: PhotoRef[]; kind: 'album' | 'calendar'; context: 'saved' | 'checkout' | 'admin' } | null>(null);
  /** URLs señaladas en el editor para que el usuario las reemplace una a una. */
  const [failedUploadUrls, setFailedUploadUrls] = useState<string[]>([]);

  const [selectedCustomAlbum, setSelectedCustomAlbum] = useState<CustomAlbumProduct | null>(null);
  const [isSubmittingCustomAlbum, setIsSubmittingCustomAlbum] = useState(false);

  // EFECTO PARA LLEVAR EL SCROLL SIEMPRE ARRIBA AL CAMBIAR DE PASO
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentStep]);

  useEffect(() => {
    if (currentStep === 'customization' && user && !adminEditRef.current) {
      const seen = localStorage.getItem('jiffy_draft_hint_seen');
      if (!seen) setShowDraftHint(true);
    }
  }, [currentStep, user]);

  const checkSavedDrafts = async (opts?: { ignoreLocalSession?: boolean }) => {
      if (!user) return;
      if (selectedProduct && !freshStartRef.current) return;
      if (location.state?.fromCheckout) return;
      // Viene del carrito a crear OTRO producto: ofrecerle retomar borradores
      // (entre ellos, los que ya están en el carrito) solo confunde.
      if (location.state?.fromCart) return;
      if (location.state?.editPaidOrder) return;
      if (location.state?.adminEditOrder) return;
      // Ya viene a retomar un borrador concreto: preguntarle cuál quiere sobra.
      if (location.state?.resumeSavedDraft) return;
      // Viene de la descripción de un producto a crear ESE producto: solo se le
      // ofrecen los borradores de ese producto. El Álbum Personalizado no tiene
      // borradores que retomar.
      const startProduct = location.state?.startProduct as ProductType | undefined;
      if (startProduct === 'custom-album') return;
      // Hay una edición sin terminar en este dispositivo: se retoma o se ofrece
      // esa primero, que es más nueva que cualquier borrador del servidor.
      if (!opts?.ignoreLocalSession && await getLocalSession(user.uid)) return;
      try {
        const allDrafts = await getUserSavedDrafts(user.uid);
        const drafts = startProduct
          ? allDrafts.filter(d => detectProductType(d) === startProduct)
          : allDrafts;
        // La consulta es asíncrona y compite con la restauración del diseño: si
        // mientras tanto ya se cargó uno (o ya tiene id), el aviso aparecería ENCIMA
        // y cerrarlo dejaba el diseño cargado sin su id → el siguiente guardado
        // creaba un pedido nuevo y el borrador original quedaba huérfano tras pagar.
        // La excepción es el editor recién abierto por `startProduct`: está vacío,
        // así que ofrecer retomar un borrador encima no pierde nada.
        if (activeDraftIdRef.current) return;
        if (designRef.current.selectedProduct && !freshStartRef.current) return;
        if (drafts.length > 0) {
          setSavedDrafts(drafts);
          setShowDraftPrompt(true);
        }
      } catch (e) {
        console.error('Error checking saved drafts', e);
      }
  };
  useEffect(() => { void checkSavedDrafts(); }, [user]);

  // ───────────────────────────────────────────────────────────────────────────
  // Cola de guardado
  //
  // Las escrituras del pedido se ejecutan ESTRICTAMENTE en serie. El esquema
  // anterior ("single-flight") solo esperaba la promesa en curso, así que dos
  // llamadas que esperaban la misma promesa reanudaban a la vez y lanzaban dos
  // createDraftOrder en paralelo sobre el mismo documento; como cada uno sube N
  // imágenes y tarda distinto, el que salió con datos más viejos podía escribir
  // el último y borrar las fotos añadidas entre medias.
  //
  // Cada guardado corre con un vigilante (utils/saveQueue): si pasa
  // SAVE_IDLE_TIMEOUT_MS sin avanzar, se abandona con SaveTimeoutError y la cola
  // sigue. Antes, un autoguardado colgado (sin red) dejaba detrás, esperando para
  // siempre, al clic en "Guardar borrador", y el botón no paraba de cargar.
  // ───────────────────────────────────────────────────────────────────────────
  const enqueueSave = <T,>(
    task: (ctx: SaveTaskContext) => Promise<T>,
    opts?: EnqueueOptions<T>
  ): Promise<T> => saveQueue.enqueue(task, opts);

  /**
   * Espejo del estado de diseño, refrescado en cada render. Los guardados leen de aquí
   * en el momento en que se ejecutan (ya dentro de la cola), no de la closure congelada
   * en el momento en que se encolaron.
   */
  const designRef = useRef<any>({});

  const buildDesignData = (overrides?: {
    photos?: string[][] | string[];
    textBoxSlots?: Record<number, Record<number, any>>;
    customization?: any;
  }) => {
    const d = designRef.current;
    const product = d.selectedProduct as ProductType | null;

    const activeCustomization = overrides?.customization ?? (
      product === 'album' ? d.customization
      : product === 'calendar' ? d.calendarCustomization
      : null
    );

    const activeProduct = product === 'album' ? d.selectedAlbum
                        : product === 'calendar' ? d.selectedCalendar
                        : null;

    const activePhotos = overrides?.photos ?? (
      product === 'album' ? d.photos
      : product === 'calendar' ? d.calendarPhotos
      : []
    );

    const activePhotoCrops = product === 'album' ? d.photoCrops
                           : product === 'calendar' ? d.calendarPhotoCrops
                           : {};

    let coverData: any = { image: '', title: activeProduct?.name || '' };
    if (product === 'album' && (activeCustomization as any)?.coverContent) {
      const content = (activeCustomization as any).coverContent;
      coverData = {
        image: content.coverImage || '',
        title: content.coverTitle || '',
        subtitle: content.coverSubtitle || '',
        year: content.coverYear || '',
        layout: content.selectedLayout || 1,
        crop: content.coverCrop || { x: 50, y: 50, zoom: 1 },
      };
    }

    return {
      activeProduct,
      designData: {
        photos: activePhotos,
        pageLayouts: d.pageLayouts,
        pageLayoutVariants: d.pageLayoutVariants,
        textBoxSlots: overrides?.textBoxSlots ?? d.textBoxSlots,
        customization: activeCustomization,
        coverData,
        photoCrops: activePhotoCrops,
        uploadedUrlMap: d.uploadedUrlMap,
      },
    };
  };

  const currentUserInfo = () => ({
    name: userData?.name || user?.displayName || undefined,
    email: user?.email || undefined,
  });

  /**
   * Guardado por tandas: cada foto se anota en cuanto sube (memoria + IndexedDB,
   * por carpeta del pedido), y el siguiente intento la reutiliza. Las URLs
   * recordadas de una sesión anterior se comprueban antes contra Storage.
   */
  const uploadLedgerHooks: UploadHooks = {
    lookup: (folderPath, source) => lookupUploaded(folderPath, source, { verify: storageUrlExists }),
    onUploaded: recordUploaded,
  };

  /** Cortes de red que merece la pena reintentar solos: lo subido no se repite. */
  const isRetryableSaveError = (e: unknown) =>
    e instanceof SaveTimeoutError ||
    (e instanceof PhotoUploadError && e.failures.length > 0 && e.failures.every(f => f.reason === 'upload'));

  /** Reintentos automáticos de un guardado explícito antes de mostrar el error. */
  const SAVE_AUTO_RETRIES = 2;

  /**
   * Guarda el borrador. El `designData` se construye DENTRO de la tarea encolada,
   * de modo que siempre refleja el estado más reciente y no una copia congelada.
   * Si la conexión se corta, reintenta solo (salvo autoguardados) y continúa
   * desde la última foto subida.
   */
  const persistDraft = async (opts?: {
    status?: 'draft' | 'saved_draft';
    onProgress?: (progress: number, count?: UploadCount) => void;
    overrides?: Parameters<typeof buildDesignData>[0];
    coalescable?: boolean;
    allowShrink?: boolean;
    onStart?: () => void;
    /** Se llama antes de cada reintento automático (1, 2…). */
    onRetry?: (attempt: number) => void;
    /** Por defecto reintentan los guardados explícitos, no los autoguardados. */
    autoRetry?: boolean;
    /**
     * Si el diseño en pantalla ya está entero en el servidor (lo dejó ahí un
     * autoguardado), no se vuelve a guardar: «Finalizar» sigue al instante.
     */
    skipIfSaved?: boolean;
  }): Promise<string | null> => {
    const maxRetries = (opts?.autoRetry ?? !opts?.coalescable) ? SAVE_AUTO_RETRIES : 0;
    for (let attempt = 0; ; attempt++) {
      try {
        return await persistDraftOnce(opts);
      } catch (e) {
        if (attempt >= maxRetries || !isRetryableSaveError(e) || isDefinitelyOffline()) throw e;
        console.warn(`[Creator] Guardado interrumpido; reintento ${attempt + 1}/${maxRetries}`, e);
        opts?.onRetry?.(attempt + 1);
        await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
      }
    }
  };

  const persistDraftOnce = (opts?: Parameters<typeof persistDraft>[0]): Promise<string | null> =>
    enqueueSave<string | null>(
      async ({ signal, heartbeat }) => {
        const { activeProduct, designData } = buildDesignData(opts?.overrides);
        if (!activeProduct) return activeDraftIdRef.current;

        // Se mira DENTRO de la cola: si había un autoguardado en curso, ya terminó
        // y su versión cuenta. Cualquier cambio posterior (o un guardado fallido)
        // deja hasUnsavedWork() en true y se guarda normal.
        const savedId = activeDraftIdRef.current;
        if (opts?.skipIfSaved && savedId && !hasUnsavedWork()) return savedId;

        // En modo asistencia el pedido sigue siendo del cliente: su uid decide la
        // carpeta de Storage y no se le sobrescribe el nombre/correo con los del admin.
        const assist = adminEditRef.current;
        const ownerUid = assist?.userId ?? user!.uid;
        const version = designVersionRef.current;
        let existingId = activeDraftIdRef.current || resumingOrderId || undefined;
        // La sesión recuperada pudo alcanzar a crear su pedido justo antes del
        // corte: sin esta consulta se guardaría un segundo borrador igual.
        if (!existingId && !assist && resumedReservedIdRef.current) {
          const prior = await getOrder(resumedReservedIdRef.current).catch(() => null) as any;
          if (prior && ASSISTABLE_DRAFT_STATUSES.includes(prior.status)) existingId = prior.id;
          resumedReservedIdRef.current = null;
        }

        // Pedido nuevo: se reserva su id (y su carpeta) hasta que exista de verdad,
        // para que un primer guardado cortado no obligue a subirlo todo otra vez.
        let reservedOrderId: string | undefined;
        if (!existingId && !assist) {
          reservedOrderId = getReservedOrderId(ownerUid) || newOrderId();
          setReservedOrderId(ownerUid, reservedOrderId);
        }
        void purgeExpiredUploads();

        const result = await createDraftOrder(
          ownerUid,
          designData,
          activeProduct,
          // Cada foto (y cada trozo subido) cuenta como avance para el vigilante.
          (progress, count) => { heartbeat(); opts?.onProgress?.(progress, count); },
          existingId,
          designRef.current.selectedProduct || undefined,
          opts?.status ?? 'saved_draft',
          assist ? undefined : currentUserInfo(),
          opts?.allowShrink ?? false,
          signal,
          { reservedOrderId, hooks: uploadLedgerHooks }
        );

        if (reservedOrderId) clearReservedOrderId(ownerUid);
        updateActiveDraftId(result.orderId);
        if (Object.keys(result.uploadedUrlMap).length > 0) {
          setUploadedUrlMap(prev => ({ ...prev, ...result.uploadedUrlMap }));
        }
        setFailedUploadUrls([]);
        markServerSaved(version, result.uploadedUrlMap);
        return result.orderId;
      },
      // null = "no se guardó" (coalescado). Así el llamante no muestra el banner
      // de éxito por un guardado que en realidad nunca ocurrió.
      { coalescable: opts?.coalescable, onSkip: () => null, onStart: opts?.onStart }
    );

  /**
   * Traduce los errores tipados del servicio a algo accionable para el usuario.
   * Devuelve `true` si el error ya fue manejado aquí.
   */
  const handleSaveError = (e: unknown, opts?: { onConfirmShrink?: () => void }): boolean => {
    if (e instanceof SaveTimeoutError || e instanceof SaveCancelledError) {
      setAutoSaveBanner({
        text: isDefinitelyOffline() ? t('creator.saveOffline') : t('creator.saveTimeout'),
        tone: 'error',
      });
      return true;
    }
    if (e instanceof PhotoUploadError) {
      setUploadFailure({
        urls: e.failures.map(f => f.sourceUrl),
        count: e.failures.length,
        unreadable: e.failures.filter(f => f.reason === 'unreadable').length,
      });
      return true;
    }
    if (e instanceof PageCountChangedError) {
      setAutoSaveBanner({
        text: t('creator.pageCountLockedError', { before: e.before, after: e.after }),
        tone: 'error',
      });
      return true;
    }
    if (e instanceof PhotoLossError) {
      // Dejar el pedido en CERO fotos nunca es intencional y no admite override:
      // no tiene sentido ofrecer un "continuar" que volvería a fallar.
      if (e.after === 0) {
        setAutoSaveBanner({
          text: t('creator.photoLossZero', { count: e.before }),
          tone: 'error',
        });
        return true;
      }
      if (opts?.onConfirmShrink) {
        const ok = window.confirm(t('creator.photoLossConfirm', { before: e.before, after: e.after }));
        if (ok) opts.onConfirmShrink();
      } else {
        setAutoSaveBanner({
          text: t('creator.photoLossAutoSave'),
          tone: 'error',
        });
      }
      return true;
    }
    return false;
  };

  /**
   * Comprueba que las fotos YA GUARDADAS del diseño (URLs de Storage) carguen de
   * verdad. Las locales nuevas se comprueban al subirlas (orderService). Lo ya
   * comprobado en la sesión no se vuelve a descargar.
   */
  const auditSavedPhotos = async (
    overrides?: Parameters<typeof buildDesignData>[0],
    onProgress?: () => void,
  ): Promise<{ refs: PhotoRef[]; kind: 'album' | 'calendar' }> => {
    const kind = designRef.current.selectedProduct === 'calendar' ? 'calendar' : 'album';
    try {
      const { designData } = buildDesignData(overrides);
      const refs = collectDesignPhotos(designData.photos as any[], designData.coverData?.image, kind)
        .filter(r => !isLocalPhotoUrl(r.url));
      // Lo que subió este editor ya se comprobó (se decodificó) antes de subirlo, y
      // lo demás se mira por metadatos: solo lo dudoso (HEIC, enlaces de fuera)
      // se descarga entero. Antes se descargaba TODO a tamaño completo antes de
      // guardar y terminar un álbum ya guardado tardaba minutos.
      const trusted = new Set(Object.values(designData.uploadedUrlMap || {}) as string[]);
      return {
        refs: await findBrokenPhotos(refs, { onProgress, trusted, quickCheck: storagePhotoQuickStatus }),
        kind,
      };
    } catch (e) {
      // La comprobación nunca debe impedir guardar.
      console.warn('[Creator] No se pudo comprobar las fotos guardadas', e);
      return { refs: [], kind };
    }
  };

  const handleCheckoutRedirect = async (finalData?: {
    photos?: string[][] | string[], 
    textBoxSlots?: Record<number, Record<number, any>> 
  }) => {
    const overrides = {
      photos: finalData?.photos,
      textBoxSlots: finalData?.textBoxSlots,
    };

    setIsSaving(true);
    resetUploadUi();

    const attempt = async (allowShrink: boolean): Promise<void> => {
      const { activeProduct, designData } = buildDesignData(overrides);

      if (!user) {
        const draftData = {
          designData,
          product: activeProduct,
          productType: designRef.current.selectedProduct,
        };
        await putDraft(GUEST_DRAFT_KEY, draftData);
        navigate('/login', { state: { from: location.pathname } });
        return;
      }

      // La comprobación de fotos y el guardado van a la vez: antes el guardado
      // esperaba a que terminara la comprobación.
      const [audit, orderId] = await Promise.all([
        auditSavedPhotos(overrides),
        persistDraft({
          status: 'saved_draft',
          onProgress: showUploadProgress,
          onRetry: setUploadRetry,
          overrides,
          allowShrink,
          skipIfSaved: !finalData?.photos && !finalData?.textBoxSlots,
        }),
      ]);

      // Con fotos que no cargan no se pasa al pago: se imprimirían en blanco.
      if (audit.refs.length > 0) {
        setBrokenPhotosWarning({ ...audit, context: 'checkout' });
        return;
      }

      finishedRef.current = true; // guardado y camino al pago: ya no hay nada que recuperar
      setResumingOrderId(null);
      // El diseño terminado va al carrito; desde ahí se paga solo o junto con
      // otros productos. Si el carrito está lleno se sigue al pago de este solo.
      if (orderId && await addToCart(orderId)) {
        navigate('/carrito');
        return;
      }
      navigate('/checkout', {
        state: {
          orderId,
          product: activeProduct,
          productType: designRef.current.selectedProduct,
        },
      });
    };

    try {
      await attempt(false);
    } catch (error) {
      const handled = handleSaveError(error, {
        onConfirmShrink: () => {
          attempt(true).catch(e => {
            console.error('Error al guardar el diseño (reintento):', e);
            if (!handleSaveError(e)) alert(t('error.processingImages'));
          });
        },
      });
      if (!handled) {
        console.error('Error al guardar el diseño:', error);
        alert(t('error.processingImages'));
      }
    } finally {
      setIsSaving(false);
    }
  };

  /**
   * Modo asistencia: "Confirmar organización" no debe arrastrar al admin al
   * checkout del cliente. Guarda el borrador tal cual y vuelve al panel; el
   * cliente lo retoma después desde su propia cuenta.
   */
  const handleAdminSaveAndReturn = async (finalData?: { photos?: string[][] | string[] }) => {
    setIsSaving(true);
    resetUploadUi();

    const attempt = async (allowShrink: boolean) => {
      const [audit] = await Promise.all([
        auditSavedPhotos({ photos: finalData?.photos }),
        persistDraft({
          status: 'saved_draft',
          onProgress: showUploadProgress,
          onRetry: setUploadRetry,
          overrides: { photos: finalData?.photos },
          allowShrink,
          skipIfSaved: !finalData?.photos,
        }),
      ]);
      if (audit.refs.length > 0) {
        setBrokenPhotosWarning({ ...audit, context: 'admin' });
        return;
      }
      navigate('/owner-dashboard');
    };

    try {
      await attempt(false);
    } catch (error) {
      const handled = handleSaveError(error, {
        onConfirmShrink: () => {
          attempt(true).catch(e => {
            console.error('Error al guardar en modo asistencia (reintento):', e);
            if (!handleSaveError(e)) alert(t('error.savingDraft'));
          });
        },
      });
      if (!handled) {
        console.error('Error al guardar en modo asistencia:', error);
        alert(t('error.savingDraft'));
      }
    } finally {
      setIsSaving(false);
    }
  };

  const [selectedProduct, setSelectedProduct] = useState<ProductType | null>(null);
  // Modo del editor de página (Diseño / Encuadrar): empieza en Diseño al
  // iniciar o abrir un álbum y se recuerda mientras se siga en ese álbum.
  const [pageEditMode, setPageEditMode] = useState<PageEditMode>('arrange');
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [selectedCalendar, setSelectedCalendar] = useState<Calendar | null>(null);
  
  const [customization, setCustomization] = useState<CustomizationOptions | null>(null);
  const [calendarCustomization, setCalendarCustomization] = useState<CalendarCustomizationOptions | null>(null);
  
  const [photos, setPhotos] = useState<string[][]>([]);
  const [fileSignatures, setFileSignatures] = useState<string[][]>([]);
  const [photoCrops, setPhotoCrops] = useState<Record<string, { x: number, y: number, zoom: number }>>({});
  const [calendarPhotos, setCalendarPhotos] = useState<string[]>([]);
  const [calendarPhotoCrops, setCalendarPhotoCrops] = useState<Record<number, { x: number, y: number, zoom: number }>>({});
  const [textBoxSlots, setTextBoxSlots] = useState<Record<number, Record<number, any>>>({});  
  const [pageLayouts, setPageLayouts] = useState<Record<number, PageVariantId>>({});
  const [pageLayoutVariants, setPageLayoutVariants] = useState<Record<number, number>>({});
  const progressRef = useRef<HTMLDivElement>(null);
  const stepRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Sin array de dependencias a propósito: designRef debe reflejar el último render.
  useEffect(() => {
    designRef.current = {
      selectedProduct, selectedAlbum, selectedCalendar,
      customization, calendarCustomization,
      photos, photoCrops, textBoxSlots, pageLayouts, pageLayoutVariants,
      calendarPhotos, calendarPhotoCrops,
      uploadedUrlMap,
      currentStep, editingPaidOrderId, uid: user?.uid ?? null,
    };
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Sesión de edición en el dispositivo (utils/editSession)
  //
  // El autoguardado al servidor tarda lo que tarde en subir las fotos. Mientras
  // tanto, cada cambio queda anotado aquí en menos de un segundo, para que una
  // recarga o una pestaña descartada por el navegador no se lleve el trabajo.
  // ───────────────────────────────────────────────────────────────────────────
  const sessionIdRef = useRef(Math.random().toString(36).slice(2));
  /** Versión del diseño en pantalla y última versión que llegó al servidor. */
  const designVersionRef = useRef(0);
  const savedVersionRef = useRef(0);
  const serverSavedAtRef = useRef<number | null>(null);
  /** El próximo cambio es la carga de un diseño ya guardado, no una edición. */
  const cleanLoadRef = useRef(false);
  const finishedRef = useRef(false);
  const mountedRef = useRef(true);
  const resumedReservedIdRef = useRef<string | null>(null);
  /** Portada a medio hacer: vive en AlbumCustomization hasta pulsar «Continuar». */
  const coverDraftRef = useRef<CustomizationOptions | null>(null);
  const sessionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasUnsavedWork = () => designVersionRef.current !== savedVersionRef.current;

  /** Dueño de la sesión en el dispositivo; la asistencia del equipo va aparte. */
  const sessionUid = () => {
    const uid = designRef.current.uid;
    return uid && adminEditRef.current ? assistSessionUid(uid) : uid;
  };

  const writeEditSession = () => {
    if (sessionTimerRef.current) { clearTimeout(sessionTimerRef.current); sessionTimerRef.current = null; }
    const d = designRef.current;
    const isCalendar = d.selectedProduct === 'calendar';
    const uid = sessionUid();
    if (!d.uid || !uid || finishedRef.current) return;
    if (d.selectedProduct !== 'album' && !isCalendar) return;
    if (d.currentStep !== 'customization' && d.currentStep !== 'organize') return;
    const custom = isCalendar
      ? d.calendarCustomization
      : (d.currentStep === 'customization' ? coverDraftRef.current : null) ?? d.customization;
    if (!custom) return; // recién elegido el producto: aún no hay nada que perder

    setLocalSession(null); // lo que se ofrecía retomar queda reemplazado por esto
    const orderId = activeDraftIdRef.current || resumingOrderId;
    void saveEditSession({
      id: sessionIdRef.current,
      uid,
      productType: d.selectedProduct,
      product: isCalendar ? d.selectedCalendar : d.selectedAlbum,
      step: d.currentStep,
      orderId: d.editingPaidOrderId ? null : orderId,
      paidOrderId: d.editingPaidOrderId,
      design: {
        photos: isCalendar ? d.calendarPhotos : d.photos,
        photoCrops: isCalendar ? d.calendarPhotoCrops : d.photoCrops,
        textBoxSlots: d.textBoxSlots,
        pageLayouts: d.pageLayouts,
        pageLayoutVariants: d.pageLayoutVariants,
        customization: custom,
      },
      uploadedUrlMap: d.uploadedUrlMap,
      dirty: hasUnsavedWork(),
      scrollY: d.currentStep === 'organize' ? Math.round(window.scrollY) : 0,
      serverSavedAt: serverSavedAtRef.current,
      reservedOrderId: orderId || d.editingPaidOrderId ? null : getReservedOrderId(d.uid) ?? resumedReservedIdRef.current,
    });
    markEditing(location.key, sessionIdRef.current);
  };
  const writeEditSessionRef = useRef(writeEditSession);
  useEffect(() => { writeEditSessionRef.current = writeEditSession; });

  const scheduleEditSession = () => {
    if (sessionTimerRef.current) return;
    sessionTimerRef.current = setTimeout(() => writeEditSessionRef.current(), SESSION_WRITE_DELAY_MS);
  };

  /** Un guardado con la versión `version` del diseño llegó al servidor. */
  const markServerSaved = (version: number, newUrls: Record<string, string>) => {
    savedVersionRef.current = Math.max(savedVersionRef.current, version);
    serverSavedAtRef.current = Date.now();
    if (mountedRef.current) {
      scheduleEditSession();
      return;
    }
    // El cliente ya salió del editor y el guardado terminó después.
    const uid = sessionUid();
    if (uid && !hasUnsavedWork()) void clearEditSession(uid, sessionIdRef.current);
    else designRef.current.uploadedUrlMap = { ...designRef.current.uploadedUrlMap, ...newUrls };
  };

  useEffect(() => {
    if (!selectedProduct) return;
    designVersionRef.current++;
    if (cleanLoadRef.current) {
      cleanLoadRef.current = false;
      savedVersionRef.current = designVersionRef.current;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, photoCrops, textBoxSlots, pageLayouts, pageLayoutVariants, customization, calendarPhotos, calendarPhotoCrops, calendarCustomization]);

  useEffect(() => {
    if (selectedProduct) scheduleEditSession();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, photoCrops, textBoxSlots, pageLayouts, pageLayoutVariants, customization, calendarPhotos, calendarPhotoCrops, calendarCustomization, currentStep, activeDraftId, uploadedUrlMap]);

  useEffect(() => {
    mountedRef.current = true;
    // Al pasar a segundo plano el navegador puede descartar la pestaña sin más aviso.
    const flush = () => { if (sessionTimerRef.current) writeEditSessionRef.current(); };
    const onHidden = () => { if (document.visibilityState === 'hidden') flush(); };
    // Recargar o cerrar a mano con cambios sin subir: que el navegador pregunte.
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      flush();
      const d = designRef.current;
      const photoCount = (d.selectedProduct === 'calendar' ? d.calendarPhotos : d.photos)?.length ?? 0;
      if (finishedRef.current || d.currentStep !== 'organize' || photoCount === 0 || !hasUnsavedWork()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', onBeforeUnload);
      // Salida normal del editor (no una recarga: ahí este código no corre).
      mountedRef.current = false;
      // La asistencia solo se retoma tras una recarga: salir del pedido la cierra.
      const uid = sessionUid();
      if (uid && (finishedRef.current || adminEditRef.current || !hasUnsavedWork())) {
        if (sessionTimerRef.current) clearTimeout(sessionTimerRef.current);
        void clearEditSession(uid, sessionIdRef.current);
      } else {
        flush();
      }
      unmarkEditing();
    };
  }, []);

  // Fotos soltadas fuera de una zona que las reciba: que Chrome no las abra.
  useFileDrop(null);

  // «Tirar para recargar» y el gesto lateral de «atrás» se disparan sin querer
  // al arrastrar fotos o subir hasta el principio del álbum (ver theme.css).
  useEffect(() => {
    if (currentStep === 'product') return;
    document.documentElement.classList.add('jiffy-editing');
    return () => document.documentElement.classList.remove('jiffy-editing');
  }, [currentStep]);

  /** Hay algo hecho en pantalla: fotos colocadas o una portada empezada. */
  const isEditingNow = () => {
    const d = designRef.current;
    if (finishedRef.current) return false;
    if (d.currentStep === 'customization') return !!coverDraftRef.current || (d.photos?.length ?? 0) > 0;
    return d.currentStep === 'organize' && ((d.selectedProduct === 'calendar' ? d.calendarPhotos : d.photos)?.length ?? 0) > 0;
  };

  /** Edición sin terminar encontrada en el dispositivo, para ofrecer retomarla. */
  const [localSession, setLocalSession] = useState<EditSession | null>(null);
  const localLookupRef = useRef<{ uid: string; found: Promise<EditSession | null> } | null>(null);
  const getLocalSession = (uid: string) => {
    if (localLookupRef.current?.uid !== uid) localLookupRef.current = { uid, found: loadEditSession(uid) };
    return localLookupRef.current.found;
  };
  const localHandledRef = useRef(false);
  const resumingLocalRef = useRef<Promise<boolean> | null>(null);

  const restoreLocalDesign = async (session: EditSession) => {
    const { design, uploadedUrlMap: urlMap } = await reviveEditSession(session);
    const fileSignatures = session.productType === 'album'
      ? (design.photos as string[][]).map(page => page.map(url => signatureForUrl(url) ?? (isLocalPhotoUrl(url) ? '' : url)))
      : [];
    restoreDesignToState({ ...design, fileSignatures, uploadedUrlMap: urlMap }, session.product, session.productType);
    cleanLoadRef.current = !session.dirty;
  };
  const showSessionRecovered = (scrollY = 0) => {
    // El cambio de paso sube al principio: esperar a que el álbum esté pintado.
    if (scrollY > 0) setTimeout(() => window.scrollTo({ top: scrollY, behavior: 'auto' }), 300);
    setAutoSaveBanner({ text: t('creator.sessionRecovered'), tone: 'ok' });
    setTimeout(() => setAutoSaveBanner(null), 5000);
  };

  /** Vuelve a abrir el editor tal como estaba. `false` si esa sesión ya no vale. */
  const resumeLocalSession = async (session: EditSession): Promise<boolean> => {
    const orderId = session.paidOrderId || session.orderId;
    let order: any = null;
    if (orderId) {
      try {
        order = (await withTimeout(getOrder(orderId), RESUME_CHECK_TIMEOUT_MS)) ?? 'missing';
      } catch (e: any) {
        // Las reglas responden permission-denied al leer un pedido que no existe.
        order = e?.code === 'permission-denied' ? 'missing' : null;
      }
    }
    const decision = decideResume(session, order, session.paidOrderId ? PAID_EDITABLE_STATUSES : ASSISTABLE_DRAFT_STATUSES);
    if (decision === 'drop') {
      await clearEditSession(session.uid, session.id);
      return false;
    }

    if (decision === 'server') {
      restoreDesignToState(buildDesignDataFromOrder(order, session.productType), order.product, session.productType);
    } else {
      await restoreLocalDesign(session);
    }
    setCurrentStep(session.step);
    serverSavedAtRef.current = session.serverSavedAt;
    if (session.paidOrderId) {
      setEditingPaidOrderId(session.paidOrderId);
      setIsPageCountLocked(true);
    } else if (session.orderId && order !== 'missing') {
      updateActiveDraftId(session.orderId);
    } else {
      resumedReservedIdRef.current = session.reservedOrderId;
    }
    setLocalSession(null);
    setShowDraftPrompt(false);
    showSessionRecovered(session.scrollY);
    return true;
  };
  const startLocalResume = (session: EditSession) => {
    const run = resumeLocalSession(session).catch(e => {
      console.error('No se pudo recuperar la edición guardada en el dispositivo', e);
      return false;
    });
    resumingLocalRef.current = run;
    return run;
  };

  useEffect(() => {
    const apiKey = import.meta.env.VITE_1CLIC_API_KEY;

    if (!apiKey || currentStep !== 'organize') {
      const existing = document.querySelector('script[src="https://www.1clic.ai/badge.js"]');
      if (existing) existing.remove();
      const badge = document.getElementById('oneclic-badge') || document.querySelector('[id*="1clic"]');
      if (badge) badge.remove();
      return;
    }

    const script = document.createElement('script');
    script.src = "https://www.1clic.ai/badge.js";
    script.setAttribute('data-agent', "53893e5c-cc14-4432-b98b-88e8782b2f8b");
    script.setAttribute('data-key', apiKey);
    script.async = true;
    document.body.appendChild(script);

    return () => {
      if (document.body.contains(script)) {
        document.body.removeChild(script);
      }
      const badge = document.getElementById('oneclic-badge') || document.querySelector('[id*="1clic"]');
      if (badge) badge.remove();
    };
  }, [currentStep]);

  const buildDesignDataFromOrder = (order: any, detectedType: ProductType) => {
    const photos = detectedType === 'album'
      ? (order.pages?.map((p: any) => p.images || []) || [])
      : (order.photos || []);

    // Reconstruir photoCrops desde pages[i].crops (fuente de verdad) con fallback al campo raíz
    let photoCrops: Record<string, any> = {};
    if (detectedType === 'album' && order.pages?.length) {
      order.pages.forEach((page: any, i: number) => {
        const crops = page.crops || {};
        Object.keys(crops).forEach(j => {
          photoCrops[`${i}-${j}`] = crops[Number(j)];
        });
      });
    } else {
      photoCrops = order.photoCrops || {};
    }
    // Completar con el campo raíz si alguna clave falta
    const rootCrops = order.photoCrops || {};
    Object.keys(rootCrops).forEach(k => {
      if (!photoCrops[k]) photoCrops[k] = rootCrops[k];
    });

    // Construir fileSignatures placeholder desde pages para habilitar detección de duplicados
    const fileSignatures = detectedType === 'album'
      ? (order.pages?.map((p: any) => (p.images || []).map((url: string) => url || '')) || [])
      : [];

    return {
      photos,
      photoCrops,
      fileSignatures,
      textBoxSlots: order.textBoxSlots || {},
      pageLayouts: order.pageLayouts || {},
      pageLayoutVariants: order.pageLayoutVariants || {},
      customization: order.customization,
      coverData: order.coverData,
    };
  };

  const restoreDesignToState = (designData: any, product: any, productType: ProductType) => {
    setPageEditMode('arrange'); // otro álbum: el editor de página vuelve a Diseño
    freshStartRef.current = false;
    cleanLoadRef.current = true;
    setSelectedProduct(productType);
    setCurrentStep('customization');
    // El borrador de invitado (IndexedDB) viaja con las equivalencias blob: → Storage
    // ya descubiertas: sin ellas, al volver del login las blob: muertas fallarían al subir.
    setUploadedUrlMap(designData.uploadedUrlMap || {});
    setUploadFailure(null);
    setBrokenPhotosWarning(null);
    setFailedUploadUrls([]);

    if (productType === 'album') {
      setSelectedAlbum(product);
      let albumCustomization = designData.customization;
      if (
        albumCustomization?.coverContent?.coverImage === 'uploaded' &&
        designData.coverData?.image &&
        designData.coverData.image !== 'uploaded'
      ) {
        albumCustomization = {
          ...albumCustomization,
          coverContent: {
            ...albumCustomization.coverContent,
            coverImage: designData.coverData.image,
          },
        };
      }
      setCustomization(albumCustomization);
      setPhotos(designData.photos);
      setPhotoCrops(designData.photoCrops || {});
      setFileSignatures(designData.fileSignatures || (designData.photos || []).map((page: string[]) => (page || []).map(() => '')));
      setTextBoxSlots(designData.textBoxSlots || {});
      setPageLayouts(designData.pageLayouts || {});
      setPageLayoutVariants(designData.pageLayoutVariants || {});
    } else if (productType === 'calendar') {
      setSelectedCalendar(product);
      setCalendarCustomization(designData.customization);
      setCalendarPhotos(designData.photos || []);
      setCalendarPhotoCrops(designData.photoCrops || {});
    }
  };

  // `startProduct` se aplica UNA vez: sigue en location.state, y si el usuario
  // vuelve a "Elige tu producto" (selectedProduct = null) el efecto de abajo lo
  // reaplicaría y no podría salir del producto preseleccionado.
  const startProductConsumedRef = useRef(false);
  // El editor lo abrió `startProduct` y aún no se ha restaurado ningún diseño.
  const freshStartRef = useRef(false);
  const applyStartProduct = (product: ProductType) => {
    if (startProductConsumedRef.current) return;
    startProductConsumedRef.current = true;
    freshStartRef.current = true;
    handleSelectProduct(product);
  };

  useEffect(() => {
    let cancelled = false;
    const restoreState = async () => {
      const state = location.state as any;

      // Hasta saber quién es no se restaura nada: si el borrador del servidor se
      // cargara antes, taparía la copia del dispositivo, que puede ser más nueva.
      if (authLoading && !user) return;

      // Lo primero: ¿quedó una edición a medias en este dispositivo?
      if (resumingLocalRef.current && await resumingLocalRef.current) return;
      if (user && !selectedProduct && !state?.adminEditOrder && !localHandledRef.current) {
        const session = await getLocalSession(user.uid);
        if (cancelled) return; // sigue la ejecución más reciente de este efecto
        localHandledRef.current = true;
        if (session) {
          const wanted = state?.resumeSavedDraft || state?.editPaidOrder || (state?.fromCheckout && state?.orderId) || null;
          const isWanted = wanted !== null && wanted === (session.paidOrderId || session.orderId);
          if (state?.resumeLocal || isWanted || wasReloadedWhileEditing(location.key, session.id)) {
            if (await startLocalResume(session)) return;
            void checkSavedDrafts({ ignoreLocalSession: true });
          } else if (wanted === null) {
            setLocalSession(session);
          }
        }
      }

      if (state?.adminEditOrder && !selectedProduct) {
        // Esperar a que Firebase resuelva la sesión: sin ella la lectura fallaría
        // por permisos aunque el admin sí esté logueado.
        if (!user) return;
        try {
          const order = await getOrder(state.adminEditOrder) as any;
          if (!order) {
            setAdminEditError(t('creator.assistNotFound'));
            return;
          }
          const isPaid = PAID_EDITABLE_STATUSES.includes(order.status);
          if (!ASSISTABLE_DRAFT_STATUSES.includes(order.status) && !isPaid) {
            setAdminEditError(t('creator.assistWrongStatus', { status: order.status }));
            return;
          }
          if (!order.userId) {
            setAdminEditError(t('creator.assistNoOwner'));
            return;
          }

          const ctx: AdminEditContext = {
            orderId: order.id,
            userId: order.userId,
            status: order.status,
            customerName: order.shippingAddress?.name || order.customerName || undefined,
            customerEmail: order.shippingAddress?.email || order.customerEmail || undefined,
            paid: isPaid,
          };
          // El ref va ANTES de restaurar: los efectos que disparan los setState de
          // abajo (pista de borrador, autoguardado) ya tienen que verlo.
          adminEditRef.current = ctx;
          setAdminEdit(ctx);

          const detectedType = detectProductType(order);
          // Si la página se recargó a mitad de la asistencia, lo último está aquí y
          // no en el servidor (un pedido pagado ni siquiera se autoguarda).
          const local = await loadEditSession(assistSessionUid(user.uid));
          if (cancelled) return;
          if (canResumeAssist(local, order) && wasReloadedWhileEditing(location.key, local.id)) {
            await restoreLocalDesign(local);
            setCurrentStep(local.step);
            serverSavedAtRef.current = local.serverSavedAt;
            showSessionRecovered(local.scrollY);
          } else {
            restoreDesignToState(buildDesignDataFromOrder(order, detectedType), order.product, detectedType);
            serverSavedAtRef.current = Date.parse(order.updatedAt) || null;
          }
          if (isPaid) {
            // Mismo camino que cuando el cliente edita su pedido pagado: sin
            // autoguardado (que lo volvería borrador) y con páginas bloqueadas.
            setEditingPaidOrderId(order.id);
            setIsPageCountLocked(true);
          } else {
            updateActiveDraftId(order.id);
          }
        } catch (e) {
          console.error('Error abriendo el borrador en modo asistencia', e);
          setAdminEditError(t('creator.assistLoadError'));
        }
        return;
      }

      if (state?.resumeSavedDraft && !selectedProduct) {
        try {
          const order = await getOrder(state.resumeSavedDraft) as any;
          if (order && order.status === 'saved_draft') {
            const productTypeStr = String(order.productType || order.product?.type || order.product?.id || order.product?.name || '').toLowerCase();
            let detectedType: ProductType = 'album';
            if (productTypeStr.includes('calendar') || productTypeStr.includes('calendario')) detectedType = 'calendar';

            restoreDesignToState(buildDesignDataFromOrder(order, detectedType), order.product, detectedType);
            updateActiveDraftId(state.resumeSavedDraft);
          }
        } catch (e) {
          console.error('Error restaurando saved draft', e);
        }
        return;
      }

      if (state?.editPaidOrder && !selectedProduct) {
        try {
          const order = await getOrder(state.editPaidOrder) as any;
          if (order && (order.status === 'paid' || order.status === 'mock_paid')) {
            const productTypeStr = String(order.productType || order.product?.type || order.product?.id || order.product?.name || '').toLowerCase();
            let detectedType: ProductType = 'album';
            if (productTypeStr.includes('calendar') || productTypeStr.includes('calendario')) detectedType = 'calendar';

            restoreDesignToState(buildDesignDataFromOrder(order, detectedType), order.product, detectedType);
            setEditingPaidOrderId(state.editPaidOrder);
            setIsPageCountLocked(true);
          }
        } catch (e) {
          console.error('Error restaurando orden pagada para edición', e);
        }
        return;
      }

      if (state?.fromCheckout && state?.orderId && !selectedProduct) {
        try {
          const order = await getOrder(state.orderId) as any;
          if (order) {
            const productTypeStr = String(order.productType || order.product?.type || order.product?.id || order.product?.name || '').toLowerCase();
            let detectedType: ProductType = 'album';
            if (productTypeStr.includes('calendar') || productTypeStr.includes('calendario')) detectedType = 'calendar';

            restoreDesignToState(buildDesignDataFromOrder(order, detectedType), order.product, detectedType);
            setResumingOrderId(state.orderId);
            updateActiveDraftId(state.orderId);
          }
        } catch (e) {
          console.error('Error al restaurar orden desde checkout', e);
        }
        return;
      }

      if (state?.designData && !selectedProduct) {
        restoreDesignToState(state.designData, state.product, state.productType);
        cleanLoadRef.current = false; // diseñado sin sesión: todavía no está en el servidor
      }
      else if (user && !selectedProduct) {
        try {
          const draft = await getDraft(GUEST_DRAFT_KEY);
          if (draft) {
            restoreDesignToState(draft.designData, draft.product, draft.productType);
            cleanLoadRef.current = false;
            await deleteDraft(GUEST_DRAFT_KEY);
          } else if (state?.startProduct) {
            applyStartProduct(state.startProduct);
          }
        } catch (e) {
          console.error("Error al cargar el borrador de IndexedDB", e);
        }
      }
      // Sin sesión, esperar a que Firebase la resuelva: al recargar /create, `user`
      // es null un instante y mandaría al login a quien sí había iniciado sesión.
      else if (state?.startProduct && !selectedProduct && !authLoading) {
        applyStartProduct(state.startProduct);
      }
    };

    restoreState();
    return () => { cancelled = true; };
  }, [location.state, selectedProduct, user, authLoading]);

  const handleSaveDraft = async () => {
    if (!user) return;
    if (currentStep === 'product' || currentStep === 'checkout') return;
    if (isSavingDraft) return;

    // Sin red, Firestore no rechaza la escritura: se queda esperando a que vuelva.
    if (isDefinitelyOffline()) {
      setAutoSaveBanner({ text: t('creator.saveOffline'), tone: 'error' });
      return;
    }

    // Si se confirma "guardar con menos fotos", el reintento sigue después de este
    // `finally`: el spinner lo apaga el propio reintento.
    let handedOffToRetry = false;
    setIsSavingDraft(true);
    resetUploadUi();
    try {
      // El tope de borradores solo aplica al crear uno nuevo; al actualizar (y en
      // modo asistencia siempre se actualiza el del cliente) no hay que consultarlo.
      const isUpdatingExisting = activeDraftIdRef.current !== null;
      if (!isUpdatingExisting) {
        const currentDrafts = await withTimeout(getUserSavedDrafts(user.uid), DRAFT_LIMIT_CHECK_TIMEOUT_MS);
        if (currentDrafts.length >= storagePolicy.maxDraftsPerUser) {
          alert(t('draft.limitReached', { max: storagePolicy.maxDraftsPerUser }));
          return;
        }
      }

      const attempt = async (allowShrink: boolean) => {
        const audit = await auditSavedPhotos();
        // Si hay un guardado anterior en curso (un autoguardado), este espera
        // detrás: decirlo en el botón en vez de un "Guardando…" sin explicación.
        if (saveQueue.isBusy()) setWaitingPreviousSave(true);
        const newDraftId = await persistDraft({
          status: 'saved_draft',
          allowShrink,
          onStart: () => setWaitingPreviousSave(false),
          // Un borrador con cientos de fotos nuevas tarda minutos: sin avance el
          // botón parecía congelado en «Guardando…».
          onProgress: showUploadProgress,
          onRetry: setUploadRetry,
        });
        if (audit.refs.length > 0) setBrokenPhotosWarning({ ...audit, context: 'saved' });

        setSavedDrafts(prev => {
          const exists = prev.find(d => d.id === newDraftId);
          if (exists) {
            return prev.map(d => d.id === newDraftId ? { ...d, updatedAt: new Date().toISOString() } : d);
          }
          return [...prev, { id: newDraftId, updatedAt: new Date().toISOString() }];
        });

        setDraftSaveSuccess(true);
        setTimeout(() => setDraftSaveSuccess(false), 2500);
      };

      try {
        await attempt(false);
      } catch (e) {
        setWaitingPreviousSave(false);
        const handled = handleSaveError(e, {
          onConfirmShrink: () => {
            handedOffToRetry = true;
            attempt(true)
              .catch(err => {
                console.error('Error saving draft (reintento)', err);
                if (!handleSaveError(err)) alert(t('error.savingDraft'));
              })
              .finally(() => {
                setWaitingPreviousSave(false);
                setIsSavingDraft(false);
              });
          },
        });
        if (!handled) {
          console.error('Error saving draft', e);
          alert(t('error.savingDraft'));
        }
      }
    } catch (e) {
      console.error('Error saving draft', e);
      if (!handleSaveError(e)) alert(t('error.savingDraft'));
    } finally {
      if (!handedOffToRetry) {
        setWaitingPreviousSave(false);
        setIsSavingDraft(false);
      }
    }
  };

  const handleSavePaidOrderChanges = async (opts?: {
    overrides?: Parameters<typeof buildDesignData>[0];
    /** Modo asistencia: al confirmar, volver al panel tras guardar. */
    returnToDashboard?: boolean;
  }) => {
    if (!user || !editingPaidOrderId) return;
    if (isSavingDraft) return;
    if (isDefinitelyOffline()) {
      setAutoSaveBanner({ text: t('creator.saveOffline'), tone: 'error' });
      return;
    }
    let handedOffToRetry = false;
    setIsSavingDraft(true);
    resetUploadUi();
    const attempt = (allowShrink: boolean) => {
      if (saveQueue.isBusy()) setWaitingPreviousSave(true);
      return enqueueSave(async ({ signal, heartbeat }) => {
        const audit = await auditSavedPhotos(opts?.overrides, heartbeat);
        if (audit.refs.length > 0) setBrokenPhotosWarning({ ...audit, context: 'saved' });
        const version = designVersionRef.current;
        const { designData } = buildDesignData(opts?.overrides);
        // En modo asistencia el pedido es del cliente: su uid decide la carpeta.
        const ownerUid = adminEditRef.current?.userId ?? user.uid;
        const result = await updateOrderDesign(
          editingPaidOrderId, ownerUid, designData,
          (progress, count) => { heartbeat(); showUploadProgress(progress, count); },
          allowShrink, signal, uploadLedgerHooks
        );
        if (Object.keys(result.uploadedUrlMap).length > 0) {
          setUploadedUrlMap(prev => ({ ...prev, ...result.uploadedUrlMap }));
        }
        markServerSaved(version, result.uploadedUrlMap);
        setDraftSaveSuccess(true);
        setTimeout(() => setDraftSaveSuccess(false), 2500);
        if (opts?.returnToDashboard && audit.refs.length === 0) navigate('/owner-dashboard');
      }, { onStart: () => setWaitingPreviousSave(false) });
    };

    const done = () => {
      setWaitingPreviousSave(false);
      setIsSavingDraft(false);
      resetUploadUi();
    };

    try {
      await attempt(false);
    } catch (e) {
      setWaitingPreviousSave(false);
      const handled = handleSaveError(e, {
        onConfirmShrink: () => {
          handedOffToRetry = true;
          attempt(true)
            .catch(err => {
              console.error('Error saving paid order changes (reintento)', err);
              if (!handleSaveError(err)) alert(t('error.savingDraft'));
            })
            .finally(done);
        },
      });
      if (!handled) {
        console.error('Error saving paid order changes', e);
        alert(t('error.savingDraft'));
      }
    } finally {
      if (!handedOffToRetry) done();
    }
  };

  const handleContinueDraft = (draft: any) => {
    setShowDraftPrompt(false);

    const productTypeStr = String(draft.productType || draft.product?.type || draft.product?.id || draft.product?.name || '').toLowerCase();
    let detectedType: ProductType = 'album';
    if (productTypeStr.includes('calendar') || productTypeStr.includes('calendario')) detectedType = 'calendar';

    restoreDesignToState(buildDesignDataFromOrder(draft, detectedType), draft.product, detectedType);
    updateActiveDraftId(draft.id);
  };

  const handleStartNew = () => {
    setShowDraftPrompt(false);
    // Si ya hay un diseño cargado en el editor, olvidar su id NO lo vacía: solo
    // haría que el próximo guardado lo duplique como pedido nuevo. Cerrar el aviso
    // deja el diseño (y su id) tal cual.
    if (designRef.current.selectedProduct) return;
    updateActiveDraftId(null);
  };

  const handleDismissDraftHint = () => {
    setShowDraftHint(false);
    localStorage.setItem('jiffy_draft_hint_seen', '1');
  };

  const handleDeleteDraftFromModal = async (draftId: string) => {
    try {
      await deleteSavedDraft(draftId);
      const updated = savedDrafts.filter(d => d.id !== draftId);
      setSavedDrafts(updated);
      if (updated.length === 0) setShowDraftPrompt(false);
      if (activeDraftIdRef.current === draftId) updateActiveDraftId(null);
    } catch (e) {
      console.error('Error deleting draft', e);
    }
  };

  const handleSelectProduct = (product: ProductType) => {
    setPageEditMode('arrange'); // álbum nuevo: el editor de página empieza en Diseño
    if (!user) {
      // `from` como objeto: LoginForm/RegisterForm solo reenvían el estado así;
      // con un texto, tras iniciar sesión volvía a "Elige tu producto".
      navigate('/login', { state: { from: { pathname: location.pathname, state: { startProduct: product } } } });
      return;
    }
    setSelectedProduct(product);
    if (product === 'album') setSelectedAlbum(BASE_ALBUM);
    if (product === 'calendar') setSelectedCalendar(BASE_CALENDAR);
    if (product === 'custom-album') {
      setSelectedCustomAlbum(BASE_CUSTOM_ALBUM);
      setCurrentStep('custom-album-info');
      return;
    }
    setCurrentStep('customization');
  };

  const handleConfirmCustomAlbum = async (size: CustomAlbumSize) => {
    if (!user) {
      navigate('/login', { state: { from: { pathname: location.pathname, state: { startProduct: 'custom-album' } } } });
      return;
    }
    setIsSubmittingCustomAlbum(true);
    try {
      const userInfo = { name: userData?.name || user.displayName || undefined, email: user.email || undefined };
      const orderId = await createCustomAlbumOrder(user.uid, size, userInfo);
      const code = orderId.slice(0, 8).toUpperCase();
      const message = t('dashboard.customAlbumWhatsApp', { code });
      window.open(buildWhatsAppUrl(message), '_blank', 'noopener,noreferrer');
      navigate('/dashboard');
    } catch (e) {
      console.error('Error creando orden de álbum personalizado', e);
    } finally {
      setIsSubmittingCustomAlbum(false);
    }
  };

  /**
   * Autoguardado. Nunca usa `allowShrink`: un guardado automático jamás debe poder
   * reducir el diseño. Si algo falla, el usuario se entera — antes solo iba a consola
   * mientras la UI podía llegar a mostrar el banner de éxito.
   */
  const autoSaveDraftSilently = async (
    customizationOverride?: any,
    opts?: { silentUi?: boolean }
  ) => {
    if (!user) return;
    if (!designRef.current.selectedProduct) return;
    if (uploadFailure) return; // hay fotos sin subir: no insistir en bucle
    // Sin red el guardado se quedaría colgado en la cola: dejar los cambios como
    // pendientes para el próximo intento (temporizador o al ocultar la pestaña).
    if (isDefinitelyOffline()) {
      hasUnsavedChangesRef.current = true;
      return;
    }

    if (!opts?.silentUi) {
      resetUploadUi();
      setIsSaving(true);
    }
    try {
      const saved = await persistDraft({
        status: 'saved_draft',
        overrides: customizationOverride ? { customization: customizationOverride } : undefined,
        coalescable: true,
        // Con el modal visible la barra debe moverse: antes este guardado no
        // pasaba progreso y se quedaba en 0 % durante toda la subida.
        onProgress: opts?.silentUi ? undefined : showUploadProgress,
        // Con el modal delante el usuario está esperando: mejor reintentar solo.
        autoRetry: !opts?.silentUi,
        onRetry: opts?.silentUi ? undefined : setUploadRetry,
      });
      if (saved) {
        setAutoSaveBanner({ text: 'Borrador guardado automáticamente', tone: 'ok' });
        setTimeout(() => setAutoSaveBanner(null), 3500);
      }
    } catch (e) {
      console.error('Auto-save silencioso falló:', e);
      if (!handleSaveError(e)) {
        setAutoSaveBanner({
          text: t('creator.autoSaveFailed'),
          tone: 'error',
        });
      }
    } finally {
      if (!opts?.silentUi) setIsSaving(false);
    }
  };

  // ── C2: autoguardado periódico y al ocultar la pestaña ─────────────────────
  // El editor solo se guardaba al pulsar un botón; una pestaña descartada por iOS
  // (PWA en segundo plano) se llevaba consigo todas las blob: URLs.
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasUnsavedChangesRef = useRef(false);
  /** Primer cambio aún sin autoguardar (ver autosaveDelay). */
  const firstPendingChangeRef = useRef<number | null>(null);

  useEffect(() => {
    if (currentStep !== 'organize' || !user) return;
    if (editingPaidOrderId) return; // los pedidos pagados solo se guardan explícitamente
    // El calendario tampoco se guardaba solo: únicamente se miraban las fotos del álbum.
    if (selectedProduct === 'calendar' ? !calendarPhotos.some(Boolean) : photos.length === 0) return;

    hasUnsavedChangesRef.current = true;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    const now = Date.now();
    firstPendingChangeRef.current ??= now;
    autoSaveTimerRef.current = setTimeout(() => {
      hasUnsavedChangesRef.current = false;
      firstPendingChangeRef.current = null;
      autoSaveDraftSilently(undefined, { silentUi: true });
    }, autosaveDelay(firstPendingChangeRef.current, now));

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [photos, pageLayouts, pageLayoutVariants, textBoxSlots, photoCrops, calendarPhotos, calendarPhotoCrops, currentStep, user, editingPaidOrderId]);

  useEffect(() => {
    // `visibilitychange` es más fiable que `beforeunload` en iOS/PWA.
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      if (!hasUnsavedChangesRef.current) return;
      if (currentStep !== 'organize' || !user || editingPaidOrderId) return;
      hasUnsavedChangesRef.current = false;
      firstPendingChangeRef.current = null;
      autoSaveDraftSilently(undefined, { silentUi: true });
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [currentStep, user, editingPaidOrderId]);

  const handleCustomizationComplete = (options: CustomizationOptions) => {
    coverDraftRef.current = null;
    setCustomization(options);
    setCurrentStep('organize');
    // Un pedido pagado solo se guarda explícitamente: el autoguardado crearía un
    // borrador aparte (o lo volvería borrador).
    if (!editingPaidOrderId) autoSaveDraftSilently(options);
  };

  const handleCalendarCustomizationComplete = (options: CalendarCustomizationOptions) => {
    setCalendarCustomization(options);
    setCurrentStep('organize');
  };

  const handleCalendarPhotosComplete = (uploadedPhotos: string[]) => {
    setCalendarPhotos(uploadedPhotos);
    if (editingPaidOrderId) {
      handleSavePaidOrderChanges({ overrides: { photos: uploadedPhotos }, returnToDashboard: !!adminEditRef.current });
      return;
    }
    if (adminEditRef.current) {
      handleAdminSaveAndReturn({ photos: uploadedPhotos });
      return;
    }
    handleCheckoutRedirect({ photos: uploadedPhotos });
  };

  const handleBack = () => {
    if (currentStep === 'custom-album-info') {
      setCurrentStep('product');
      setSelectedProduct(null);
      setSelectedCustomAlbum(null);
    } else if (currentStep === 'customization') {
      if (adminEdit) {
        // Elegir otro producto no tiene sentido sobre el borrador de un cliente.
        navigate('/owner-dashboard');
        return;
      }
      setCurrentStep('product');
      setSelectedProduct(null);
      setSelectedAlbum(null);
      setSelectedCalendar(null);
    } else if (currentStep === 'organize') {
      setCurrentStep('customization');
      // No limpiamos el estado para preservar los datos del cover al retroceder
    } else if (currentStep === 'checkout') {
      setCurrentStep('organize');
      setPhotos([]);
      setCalendarPhotos([]);
      setPhotoCrops({});
    }
  };

  const getProgressSteps = () => {
    if (selectedProduct === 'custom-album') {
      return [
        { id: 'product', label: t('step.product'), active: true },
        { id: 'custom-album-info', label: 'Información', active: currentStep === 'custom-album-info' },
      ];
    }

    const commonSteps = [
      { id: 'product', label: t('step.product'), active: true },
      { id: 'customization', label: t('step.customize'), active: currentStep === 'customization' || currentStep === 'organize' || currentStep === 'checkout' },
      { id: 'organize', label: t('step.photos'), active: currentStep === 'organize' || currentStep === 'checkout' },
      { id: 'checkout', label: t('step.checkout'), active: currentStep === 'checkout' },
    ];

    if (selectedProduct) return commonSteps;
    
    return [
      { id: 'product', label: t('step.product'), active: true },
    ];
  };

  const progressSteps = getProgressSteps();
  const activeStepIndex = progressSteps.findIndex(step => step.id === currentStep);

  useEffect(() => {
    if (progressRef.current && stepRefs.current[activeStepIndex]) {
      const stepElement = stepRefs.current[activeStepIndex];
      if (stepElement) {
        const containerWidth = progressRef.current.offsetWidth;
        const stepLeft = stepElement.offsetLeft;
        const stepWidth = stepElement.offsetWidth;
        const scrollPosition = stepLeft - (containerWidth / 2) + (stepWidth / 2);
        
        progressRef.current.scrollTo({
          left: scrollPosition,
          behavior: 'smooth'
        });
      }
    }
  }, [currentStep, activeStepIndex]);

  const renderProductSelection = () => (
    <ProductSelection
      onSelectProduct={handleSelectProduct}
    />
  );

  const renderCustomAlbumInfo = () => (
    <CustomAlbumInfo
      onConfirm={handleConfirmCustomAlbum}
      onBack={handleBack}
      isSubmitting={isSubmittingCustomAlbum}
    />
  );

  const handleCoverDraft = (options: CustomizationOptions) => {
    coverDraftRef.current = options;
    scheduleEditSession();
  };

  const renderCustomization = () => {
    if (selectedProduct === 'album' && selectedAlbum) {
      return (
        <AlbumCustomization
          album={selectedAlbum}
          onCustomizationComplete={handleCustomizationComplete}
          initialData={customization}
          onDraftChange={handleCoverDraft}
        />
      );
    } else if (selectedProduct === 'calendar' && selectedCalendar) {
      return (
        <CalendarCustomization 
          calendar={selectedCalendar}
          onCustomizationComplete={handleCalendarCustomizationComplete}
        />
      );
    }
    return null;
  };

  const renderOrganizer = () => {
    if (selectedProduct === 'album' && customization) {
      return (
        <PhotoOrganizer
          album={selectedAlbum!}
          customization={customization}
          photos={photos}
          onPhotosChange={setPhotos}
          photoCrops={photoCrops}
          onPhotoCropsChange={setPhotoCrops}
          textBoxSlots={textBoxSlots}
          onTextBoxSlotsChange={setTextBoxSlots}
          pageEditMode={pageEditMode}
          onPageEditModeChange={setPageEditMode}
          pageLayouts={pageLayouts}
          onPageLayoutsChange={setPageLayouts}
          pageLayoutVariants={pageLayoutVariants}
          onPageLayoutVariantsChange={setPageLayoutVariants}
          onComplete={() => editingPaidOrderId ? handleSavePaidOrderChanges({ returnToDashboard: !!adminEdit }) : adminEdit ? handleAdminSaveAndReturn() : handleCheckoutRedirect()}
          pagesLocked={isPageCountLocked}
          initialFileSignatures={fileSignatures.length > 0 ? fileSignatures : undefined}
          isSaving={isSaving}
          failedUploadUrls={failedUploadUrls}
          uploadedUrlMap={uploadedUrlMap}
        />
      );
    } else if (selectedProduct === 'calendar' && calendarCustomization) {
      const AnyCalendarOrganizer = CalendarOrganizer as any;
      return (
        <AnyCalendarOrganizer
          calendar={selectedCalendar!}
          customization={calendarCustomization}
          photos={calendarPhotos}
          onPhotosChange={setCalendarPhotos}
          photoCrops={calendarPhotoCrops}
          onPhotoCropsChange={setCalendarPhotoCrops}
          onComplete={handleCalendarPhotosComplete}
          isSaving={isSaving}
        />
      );
    }
    return null;
  };

  // getActiveProduct / getActiveCustomization / getActivePhotos vivían aquí y se
  // duplicaban en cada ruta de guardado. Ahora esa selección la hace buildDesignData
  // leyendo designRef, para que ningún guardado use una copia congelada del estado.

  return (
    <div className="min-h-screen bg-white">
      <div className="sticky top-0 z-50 bg-white border-b border-gray-200">
        <div className="max-w-6xl auto px-4 py-3 flex items-center justify-between">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-2 text-gray-600 hover:text-black transition-colors"
          >
            <Home className="w-5 h-5" />
            <span className="hidden md:inline">{t('nav.home')}</span>
          </button>
          
          {currentStep !== 'product' && (
            <div className="text-sm text-gray-500">
              {t('step.step')} {activeStepIndex + 1} {t('step.of')} {progressSteps.length}
            </div>
          )}

          {user && currentStep !== 'product' && currentStep !== 'checkout' && currentStep !== 'custom-album-info' && (
            <div className="relative">
              <button
                onClick={editingPaidOrderId ? () => handleSavePaidOrderChanges() : handleSaveDraft}
                disabled={isSavingDraft}
                className={`flex items-center gap-2 px-3 py-1.5 text-sm font-medium border rounded-lg transition-all disabled:opacity-50 ${
                  editingPaidOrderId || adminEdit
                    ? 'border-black bg-black text-white hover:bg-gray-800'
                    : showDraftHint
                    ? 'border-black bg-black text-white hover:text-white ring-4 ring-black/20 animate-pulse'
                    : 'text-gray-600 hover:text-black border-gray-200 hover:border-gray-400'
                }`}
              >
                {isSavingDraft ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : draftSaveSuccess ? (
                  <Check className="w-4 h-4 text-green-500" />
                ) : (
                  <BookMarked className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">
                  {isSavingDraft
                    ? (waitingPreviousSave
                        ? t('creator.waitingPreviousSave')
                        : uploadCount && uploadCount.total > 0
                        ? `${t('common.saving')} ${uploadCountText(uploadCount)}`
                        : t('common.saving'))
                    : draftSaveSuccess
                    ? (editingPaidOrderId || adminEdit ? t('creator.changesSaved') : t('draft.saved'))
                    : (editingPaidOrderId || adminEdit ? t('creator.saveChanges') : t('draft.saveDraft'))}
                </span>
              </button>

              {showDraftHint && (
                <div className="absolute right-0 top-full mt-3 w-72 bg-gray-900 text-white rounded-2xl shadow-2xl p-4 z-[60] animate-in fade-in slide-in-from-top-2 duration-200">
                  {/* Arrow pointing up-right */}
                  <div className="absolute -top-2 right-4 w-4 h-4 bg-gray-900 rotate-45 rounded-sm" />
                  <div className="flex items-start gap-3">
                    <div className="bg-white/10 p-2 rounded-xl flex-shrink-0 mt-0.5">
                      <BookMarked className="w-4 h-4 text-white" />
                    </div>
                    <div className="flex-1">
                      <p className="font-bold text-sm leading-snug">{t('draft.hintTitle')}</p>
                      <p className="text-xs text-gray-300 mt-1 leading-relaxed">{t('draft.hintBody')}</p>
                    </div>
                  </div>
                  <button
                    onClick={handleDismissDraftHint}
                    className="mt-3 w-full py-2 bg-white text-gray-900 text-sm font-bold rounded-xl hover:bg-gray-100 transition-colors"
                  >
                    {t('draft.hintDismiss')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {adminEdit && (
        <div className="bg-amber-50 border-b border-amber-200" data-testid="assist-banner">
          <div className="max-w-6xl mx-auto px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-amber-900">
            <LifeBuoy className="w-4 h-4 shrink-0" />
            <span>
              <strong>{t('creator.assistMode')}</strong>
              {' — '}
              {t(adminEdit.paid ? 'creator.assistEditingPaid' : 'creator.assistEditing', {
                id: adminEdit.orderId.slice(0, 8).toUpperCase(),
                customer: adminEdit.customerName || adminEdit.customerEmail || adminEdit.userId,
              })}
            </span>
            <button
              onClick={() => navigate('/owner-dashboard')}
              className="ml-auto font-semibold underline underline-offset-2 hover:text-amber-700"
            >
              {t('creator.assistBack')}
            </button>
          </div>
        </div>
      )}

      {adminEditError && (
        <div className="max-w-6xl mx-auto px-4 pt-6">
          <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-2xl text-red-800">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold">{t('creator.assistMode')}</p>
              <p className="text-sm mt-0.5">{adminEditError}</p>
              <button
                onClick={() => navigate('/owner-dashboard')}
                className="mt-3 px-4 py-2 bg-red-600 text-white text-sm font-semibold rounded-xl hover:bg-red-700 transition-colors"
              >
                {t('creator.assistBack')}
              </button>
            </div>
          </div>
        </div>
      )}

      {currentStep !== 'product' && (
        <div className="bg-white border-b border-gray-200">
          <div className="max-w-6xl mx-auto px-4 py-4">
            <div 
              ref={progressRef}
              className="flex items-center gap-4 overflow-x-auto hide-scrollbar"
              style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
            >
              {progressSteps.map((step, index) => {
                const getStepIcon = () => {
                  switch(step.id) {
                    case 'product': return <ShoppingBag className="w-5 h-5" />;
                    case 'customization': return <Settings className="w-5 h-5" />;
                    case 'organize': return <ImageIcon className="w-5 h-5" />;
                    case 'checkout': return <ShoppingCart className="w-5 h-5" />;
                    case 'custom-album-info': return <Sparkles className="w-5 h-5" />;
                    default: return null;
                  }
                };

                return (
                  <div 
                  key={step.id}
                  ref={(el) => { stepRefs.current[index] = el; }}
                  className="flex items-center gap-4 flex-shrink-0"
                >
                  <div className="flex items-center gap-2">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                      step.active 
                        ? 'bg-black text-white' 
                        : 'bg-gray-200 text-gray-500'
                    }`}>
                      {getStepIcon()}
                    </div>
                    <span className={`text-sm font-medium whitespace-nowrap ${
                      step.active ? 'text-black' : 'text-gray-400'
                    }`}>
                      {step.label}
                    </span>
                  </div>
                  {index < progressSteps.length - 1 && (
                    <div className={`w-12 h-0.5 ${
                      progressSteps[index + 1].active ? 'bg-black' : 'bg-gray-200'
                    }`} />
                  )}
                </div>
              )})}
            </div>
          </div>
        </div>
      )}

      {currentStep !== 'product' && (
        <div className="max-w-6xl mx-auto px-4 pt-6"> {/* Espacio ajustado, sin margen inferior extra */}
          <button
            onClick={handleBack}
            className="flex items-center gap-1 text-gray-500 hover:text-black font-semibold transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
            <span>{t('step.back')}</span>
          </button>
        </div>
      )}

      {currentStep === 'product' && renderProductSelection()}
      {currentStep === 'custom-album-info' && renderCustomAlbumInfo()}
      {currentStep === 'customization' && renderCustomization()}
      {currentStep === 'organize' && renderOrganizer()}

      {isSaving && (
        <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[100] bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center px-4 py-4">
          <div className="my-auto bg-white p-8 rounded-3xl max-w-md w-full flex flex-col items-center gap-6 shadow-2xl animate-in zoom-in-95 duration-300">
            
            <div className="bg-gray-50 p-4 rounded-full">
              <Upload className="w-8 h-8 text-black animate-bounce" />
            </div>
            
            <div className="text-center w-full">
              <h3 className="text-2xl font-black text-gray-900 mb-2">{t('creator.savingTitle')}</h3>
              <p className="text-gray-500 text-sm mb-6 transition-all duration-500 min-h-[20px]">
                {savingMessages[savingMsgIndex]}
              </p>
              
              <div className="w-full bg-gray-100 rounded-full h-3 mb-3 overflow-hidden shadow-inner">
                <div 
                  className="bg-black h-full rounded-full transition-all duration-300 ease-out"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
              
              <div className="flex justify-between w-full text-xs font-bold text-gray-400 uppercase tracking-widest">
                <span>
                  {uploadCount && uploadCount.total > 0
                    ? uploadCountText(uploadCount)
                    : t('creator.uploading')}
                </span>
                <span>{uploadProgress}%</span>
              </div>

              {uploadRetry > 0 && (
                <div className="mt-4 flex items-start gap-2 rounded-xl bg-blue-50 border border-blue-200 px-3 py-2.5 text-left">
                  <RefreshCw className="w-4 h-4 text-blue-600 shrink-0 mt-0.5 animate-spin" />
                  <p className="text-xs text-blue-800 leading-snug">{t('creator.uploadRetrying')}</p>
                </div>
              )}

              {/* Safari (iPhone) no informa si la conexión es wifi o datos, así
                  que el aviso se muestra siempre. */}
              <div className="mt-5 flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-left">
                <Signal className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-800 leading-snug">{t('creator.mobileDataNotice')}</p>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Aviso de fin de año (se apaga solo el 11 de enero de 2027). No sale al
          editar un pedido desde el panel del dueño. */}
      <HolidayNoticeModal disabled={!!location.state?.adminEditOrder || !!adminEdit} />

      <DraftPromptModal
        isOpen={showDraftPrompt}
        drafts={savedDrafts}
        onContinue={handleContinueDraft}
        onStartNew={handleStartNew}
        onDeleteDraft={handleDeleteDraftFromModal}
      />

      <LeaveEditorPrompt isEditing={isEditingNow} keepsCopy={!!user && !adminEdit} />

      {localSession && !customization && !calendarCustomization && (
        <ResumeEditingBanner
          productType={localSession.productType}
          onResume={() => { void startLocalResume(localSession).then(ok => { if (!ok) setLocalSession(null); }); }}
          onDismiss={() => { setLocalSession(null); void checkSavedDrafts({ ignoreLocalSession: true }); }}
        />
      )}

      {showDraftHint && (
        <div
          className="fixed inset-0 z-[40] bg-black/40 backdrop-blur-[1px]"
          onClick={handleDismissDraftHint}
        />
      )}

      {autoSaveBanner && (
        <div
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[110] flex items-center gap-2 px-5 py-3 rounded-xl shadow-xl text-sm font-medium ${
            autoSaveBanner.tone === 'error'
              ? 'bg-red-600 text-white'
              : 'bg-gray-900 text-white pointer-events-none'
          }`}
        >
          {autoSaveBanner.tone === 'error' ? (
            <>
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{autoSaveBanner.text}</span>
              <button
                onClick={() => setAutoSaveBanner(null)}
                className="ml-2 underline underline-offset-2 shrink-0"
              >
                Entendido
              </button>
            </>
          ) : (
            <>
              <Check className="w-4 h-4 text-green-400 shrink-0" />
              <span>{autoSaveBanner.text}</span>
            </>
          )}
        </div>
      )}

      {/*
        Fotos que no se pudieron subir. El guardado se abortó ENTERO, así que el
        documento anterior sigue intacto y el diseño sigue completo en memoria:
        el mensaje debe dejar claro que no se perdió nada.
      */}
      {uploadFailure && (
        <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[120] bg-black/50 flex items-center justify-center p-4">
          <div className="my-auto bg-white rounded-2xl shadow-2xl max-w-md w-full p-6">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h3 className="font-bold text-lg text-gray-900">
                  No pudimos subir {uploadFailure.count} foto{uploadFailure.count === 1 ? '' : 's'}
                </h3>
                <p className="text-sm text-gray-600 mt-1">
                  {t('creator.uploadFailedDesc')}
                </p>
                {uploadFailure.unreadable > 0 && (
                  <p className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 mt-2">
                    {t('creator.unreadablePhotosDesc', { count: uploadFailure.unreadable })}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              {/* Reintentar no arregla una foto ilegible: solo reemplazarla. */}
              {uploadFailure.unreadable < uploadFailure.count && <button
                onClick={() => {
                  setUploadFailure(null);
                  if (editingPaidOrderId) handleSavePaidOrderChanges({ returnToDashboard: !!adminEdit });
                  else if (adminEdit) handleAdminSaveAndReturn();
                  else handleCheckoutRedirect();
                }}
                className="flex-1 flex items-center justify-center gap-2 bg-black text-white font-semibold py-3 rounded-xl hover:bg-gray-800 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                Reintentar
              </button>}
              <button
                onClick={() => {
                  setFailedUploadUrls(uploadFailure.urls);
                  setUploadFailure(null);
                }}
                className="flex-1 border-2 border-gray-200 text-gray-700 font-semibold py-3 rounded-xl hover:bg-gray-50 transition-colors"
              >
                Ver fotos afectadas
              </button>
            </div>
          </div>
        </div>
      )}

      {/*
        Fotos ya guardadas que no cargan: el borrador se guardó, pero se avisa
        dónde están para reemplazarlas antes de imprimir.
      */}
      {brokenPhotosWarning && (
        <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[120] bg-black/50 flex items-center justify-center p-4">
          <div className="my-auto bg-white rounded-2xl shadow-2xl max-w-md w-full p-6">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="font-bold text-lg text-gray-900">
                  {t('creator.brokenPhotosTitle', { count: brokenPhotosWarning.refs.length })}
                </h3>
                <p className="text-sm text-gray-600 mt-1">
                  {t('creator.brokenPhotosWhere', { where: describePhotoLocations(brokenPhotosWarning.refs, brokenPhotosWarning.kind) })}
                </p>
                <p className="text-sm text-gray-600 mt-2">
                  {t(brokenPhotosWarning.context === 'checkout' ? 'creator.brokenPhotosCheckout'
                    : brokenPhotosWarning.context === 'admin' ? 'creator.brokenPhotosAdmin'
                    : 'creator.brokenPhotosSaved')}
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                onClick={() => {
                  setFailedUploadUrls(Array.from(new Set(brokenPhotosWarning.refs.map(r => r.url))));
                  setBrokenPhotosWarning(null);
                }}
                className="flex-1 bg-black text-white font-semibold py-3 rounded-xl hover:bg-gray-800 transition-colors"
              >
                Ver fotos afectadas
              </button>
              {brokenPhotosWarning.context === 'admin' && (
                <button
                  onClick={() => { setBrokenPhotosWarning(null); navigate('/owner-dashboard'); }}
                  className="flex-1 border-2 border-gray-200 text-gray-700 font-semibold py-3 rounded-xl hover:bg-gray-50 transition-colors"
                >
                  Volver al panel
                </button>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}