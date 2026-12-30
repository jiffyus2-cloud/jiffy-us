import { useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

/**
 * Aviso cuando no se puede cargar una parte de la página que va bajo demanda
 * (conversor HEIC, festivos): casi siempre porque se publicó otra versión con
 * esta pestaña abierta. Vite lo anuncia con `vite:preloadError`.
 *
 * NUNCA recarga ni ofrece un botón para hacerlo: el cliente puede tener fotos
 * sin guardar. Solo explica qué hacer.
 */
export default function ChunkMissingNotice() {
  const { t } = useLanguage();
  const [reason, setReason] = useState<'update' | 'offline' | null>(null);

  useEffect(() => {
    // Sin preventDefault: quien pidió el trozo debe seguir recibiendo el error.
    const onError = () => setReason(navigator.onLine ? 'update' : 'offline');
    window.addEventListener('vite:preloadError', onError);
    return () => window.removeEventListener('vite:preloadError', onError);
  }, []);

  if (!reason) return null;
  const Icon = reason === 'offline' ? WifiOff : RefreshCw;
  return (
    // Arriba y sobre los modales: abajo lo taparía el aviso de «Instalar la app».
    <div
      role="alert"
      data-testid="chunk-missing"
      className="fixed top-20 left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-[28rem] z-[350] bg-white border border-gray-200 rounded-2xl shadow-2xl p-4"
    >
      <div className="flex items-start gap-3">
        <Icon className="w-5 h-5 shrink-0 mt-0.5 text-gray-700" />
        <div className="flex-1 min-w-0">
          <p className="font-bold text-gray-900 text-sm">
            {t(reason === 'offline' ? 'app.chunkOfflineTitle' : 'app.chunkUpdateTitle')}
          </p>
          <p className="text-xs text-gray-600 mt-1">
            {t(reason === 'offline' ? 'app.chunkOfflineDesc' : 'app.chunkUpdateDesc')}
          </p>
          <button
            onClick={() => setReason(null)}
            className="mt-3 px-4 py-2 bg-black text-white text-sm font-bold rounded-xl hover:bg-gray-800 transition-colors"
          >
            {t('app.chunkDismiss')}
          </button>
        </div>
      </div>
    </div>
  );
}
