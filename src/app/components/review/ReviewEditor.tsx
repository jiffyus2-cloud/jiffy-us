import React, { useState } from 'react';
import { AlertTriangle, ArrowLeft, ImageOff, Loader2, RotateCcw, ShieldCheck } from 'lucide-react';
import AlbumCustomization from '../AlbumCustomization';
import PhotoOrganizer from '../PhotoOrganizer';
import CalendarOrganizer from '../CalendarOrganizer';
import StageMover from './StageMover';
import { BASE_ALBUM, BASE_CALENDAR } from '../../types/products';
import { detectProductType, buildDesignDataFromOrder, restoreAlbumCover } from '../../utils/orderDesign';
import { collectDesignPhotos, describePhotoLocations, findBrokenPhotos } from '../../utils/photoHealth';
import { reviewCustomer, reviewStatusLabel, reviewTitle, toIsoDate } from '../../utils/orderReview';
import { storagePhotoQuickStatus } from '../../../services/orderService';

/**
 * Abre el diseño de un pedido en los mismos componentes del editor, SIN ninguna
 * forma de guardarlo. No reutiliza Creator a propósito: allí hay autoguardado y
 * varias rutas que escriben el pedido. Aquí los cambios del diseño viven solo en
 * memoria; lo único que se guarda es la etapa (StageMover).
 */
interface ReviewEditorProps {
  order: any;
  onBack: () => void;
  onOrderChange: (order: any) => void;
}

const formatDate = (value: any): string => {
  const date = new Date(toIsoDate(value));
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
};

const ReviewEditor: React.FC<ReviewEditorProps> = ({ order, onBack, onOrderChange }) => {
  // Cambiar la versión vuelve a montar el diseño tal como está en el pedido.
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [brokenUrls, setBrokenUrls] = useState<string[]>([]);
  const kind = detectProductType(order) === 'calendar' ? 'calendar' : 'album';

  const checkPhotos = async () => {
    setNotice(null);
    setChecking('Comprobando…');
    try {
      const design = buildDesignDataFromOrder(order, kind);
      const cover = kind === 'album' ? design.coverData?.image : null;
      // Las portadas sin foto guardan una imagen de la propia app (ruta relativa).
      const refs = collectDesignPhotos(design.photos, cover, kind).filter(r => /^https?:/.test(r.url));
      const broken = await findBrokenPhotos(refs, {
        quickCheck: storagePhotoQuickStatus,
        onProgress: (done, total) => setChecking(`${done} de ${total}…`),
      });
      setBrokenUrls(Array.from(new Set(broken.map(r => r.url))));
      setNotice(refs.length === 0
        ? 'Este pedido no tiene fotos guardadas en la nube.'
        : broken.length === 0
        ? `Las ${refs.length} fotos guardadas del pedido cargan bien.`
        : `${broken.length} de ${refs.length} fotos no cargan: ${describePhotoLocations(broken, kind)}.`);
    } catch (e) {
      console.error('[Revisión] No se pudieron comprobar las fotos', e);
      setNotice('No se pudieron comprobar las fotos. Revisa la conexión e inténtalo de nuevo.');
    } finally {
      setChecking(null);
    }
  };

  const facts: [string, string][] = [
    ['Pedido', String(order.id).slice(0, 8).toUpperCase()],
    ['Estado', reviewStatusLabel(order.status)],
    ['Cliente', reviewCustomer(order)],
    ['Creado', formatDate(order.createdAt)],
    ['Última actualización', formatDate(order.updatedAt)],
  ];
  if (order.deliveredAt) facts.push(['Entregado', formatDate(order.deliveredAt)]);

  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-50 h-16 bg-indigo-950 text-white px-4 flex items-center gap-3">
        <button onClick={onBack} aria-label="Volver a los pedidos" className="flex items-center gap-1.5 text-sm font-semibold hover:text-indigo-200 shrink-0">
          <ArrowLeft className="w-4 h-4" /> <span className="hidden sm:inline">Pedidos</span>
        </button>
        <ShieldCheck className="w-5 h-5 text-indigo-300 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold truncate">Revisión · {reviewTitle(order)}</p>
          <p className="text-xs text-indigo-200 truncate">Los cambios en el diseño no se guardan</p>
        </div>
        <button
          onClick={checkPhotos}
          disabled={checking !== null}
          aria-label="Comprobar fotos"
          title="Comprobar que todas las fotos siguen guardadas"
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-60 shrink-0"
        >
          {checking ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageOff className="w-4 h-4" />}
          <span className="hidden sm:inline">{checking || 'Comprobar fotos'}</span>
        </button>
        <button
          onClick={() => { setVersion(v => v + 1); setNotice('Diseño restablecido: ves el pedido tal como está guardado.'); }}
          aria-label="Restablecer"
          title="Volver al diseño guardado"
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-white/10 hover:bg-white/20 shrink-0"
        >
          <RotateCcw className="w-4 h-4" /> <span className="hidden sm:inline">Restablecer</span>
        </button>
      </header>

      <dl className="max-w-6xl mx-auto px-4 py-4 flex flex-wrap gap-x-8 gap-y-2 text-sm border-b border-gray-100">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-gray-500">{label}</dt>
            <dd className="font-semibold text-gray-900 break-words">{value}</dd>
          </div>
        ))}
      </dl>

      <StageMover order={order} onMoved={onOrderChange} />

      {notice && (
        <div role="status" className="max-w-6xl mx-auto px-4 pt-4">
          <div className="flex items-start gap-3 p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-sm text-indigo-900">
            <p className="flex-1">{notice}</p>
            <button onClick={() => setNotice(null)} className="font-semibold underline underline-offset-2">Cerrar</button>
          </div>
        </div>
      )}

      <ReviewDesign
        key={version}
        order={order}
        kind={kind}
        brokenUrls={brokenUrls}
        onFinish={() => setNotice('Estás en modo de revisión: el diseño del pedido no se ha modificado.')}
      />
    </div>
  );
};

interface ReviewDesignProps {
  order: any;
  kind: 'album' | 'calendar';
  brokenUrls: string[];
  onFinish: () => void;
}

const ReviewDesign: React.FC<ReviewDesignProps> = ({ order, kind, brokenUrls, onFinish }) => {
  // Copia propia, tomada una vez: el editor nunca toca el pedido cargado, y mover
  // el pedido de etapa no recarga el diseño que se está mirando.
  const [design] = useState(() => structuredClone(buildDesignDataFromOrder(order, kind)));
  const [tab, setTab] = useState<'photos' | 'cover'>('photos');
  const [customization, setCustomization] = useState<any>(() =>
    kind === 'album' ? restoreAlbumCover(design.customization, design.coverData) : design.customization);
  const [photos, setPhotos] = useState<any[]>(design.photos);
  const [photoCrops, setPhotoCrops] = useState<Record<string, any>>(design.photoCrops);
  const [textBoxSlots, setTextBoxSlots] = useState<Record<number, Record<number, any>>>(design.textBoxSlots);
  const [pageLayouts, setPageLayouts] = useState<Record<number, any>>(design.pageLayouts);
  const [pageLayoutVariants, setPageLayoutVariants] = useState<Record<number, number>>(design.pageLayoutVariants);

  const [photoDrawer, setPhotoDrawer] = useState<string[] | null>(design.photoDrawer);

  const finish = () => { onFinish(); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  if (!customization) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-10">
        <p className="flex items-center gap-2 text-sm text-amber-800">
          <AlertTriangle className="w-5 h-5 shrink-0" /> Este pedido no tiene un diseño guardado que se pueda abrir.
        </p>
      </div>
    );
  }

  if (kind === 'calendar') {
    return (
      <CalendarOrganizer
        calendar={order.product || BASE_CALENDAR}
        customization={customization}
        photos={photos}
        onPhotosChange={setPhotos}
        photoCrops={photoCrops}
        onPhotoCropsChange={setPhotoCrops}
        onComplete={finish}
      />
    );
  }

  return (
    <>
      <nav className="max-w-6xl mx-auto px-4 pt-4 flex gap-2">
        {([['photos', 'Páginas'], ['cover', 'Portada']] as const).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            aria-pressed={tab === id}
            className={`px-4 py-2 text-sm font-bold rounded-lg transition-colors ${tab === id ? 'bg-black text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === 'cover' ? (
        <AlbumCustomization
          album={order.product || BASE_ALBUM}
          initialData={customization}
          onDraftChange={setCustomization}
          onCustomizationComplete={options => { setCustomization(options); setTab('photos'); }}
        />
      ) : (
        <PhotoOrganizer
          album={order.product || BASE_ALBUM}
          customization={customization}
          photos={photos}
          onPhotosChange={setPhotos}
          photoDrawer={photoDrawer}
          onPhotoDrawerChange={setPhotoDrawer}
          photoCrops={photoCrops}
          onPhotoCropsChange={setPhotoCrops}
          textBoxSlots={textBoxSlots}
          onTextBoxSlotsChange={setTextBoxSlots}
          pageLayouts={pageLayouts}
          onPageLayoutsChange={setPageLayouts}
          pageLayoutVariants={pageLayoutVariants}
          onPageLayoutVariantsChange={setPageLayoutVariants}
          onComplete={finish}
          pagesLocked
          initialFileSignatures={design.fileSignatures}
          failedUploadUrls={brokenUrls}
        />
      )}
    </>
  );
};

export default ReviewEditor;
