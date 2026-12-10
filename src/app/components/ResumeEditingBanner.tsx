import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { History } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../../hooks/useAuth';
import { loadEditSession, type EditSession, type SessionProduct } from '../utils/editSession';

interface ResumeEditingBannerProps {
  productType: SessionProduct;
  onResume: () => void;
  onDismiss: () => void;
}

/** «Tienes un álbum sin terminar»: ofrece retomar la edición guardada en el dispositivo. */
export default function ResumeEditingBanner({ productType, onResume, onDismiss }: ResumeEditingBannerProps) {
  const { t } = useLanguage();
  return (
    // Arriba: abajo lo taparían el aviso de «Instalar la app» y el botón de soporte.
    <div
      role="status"
      data-testid="resume-editing"
      className="fixed top-20 left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-[28rem] z-[90] bg-white border border-gray-200 rounded-2xl shadow-2xl p-4"
    >
      <div className="flex items-start gap-3">
        <History className="w-5 h-5 shrink-0 mt-0.5 text-gray-700" />
        <div className="flex-1 min-w-0">
          <p className="font-bold text-gray-900 text-sm">
            {t(productType === 'calendar' ? 'creator.resumeCalendarTitle' : 'creator.resumeAlbumTitle')}
          </p>
          <p className="text-xs text-gray-500 mt-1">{t('creator.resumeDesc')}</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button onClick={onResume} className="px-4 py-2 bg-black text-white text-sm font-bold rounded-xl hover:bg-gray-800 transition-colors">
              {t('creator.resumeContinue')}
            </button>
            <button onClick={onDismiss} className="px-4 py-2 text-gray-600 text-sm font-semibold rounded-xl hover:bg-gray-100 transition-colors">
              {t('creator.resumeLater')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const DISMISSED_KEY = 'jiffy_resume_dismissed';

/**
 * El aviso fuera del editor. En la app instalada (PWA), cuando iOS cierra la
 * página por memoria la vuelve a abrir en el inicio, no en /create: sin esto el
 * cliente creía haber perdido el álbum.
 */
export function ResumeEditingPrompt() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [session, setSession] = useState<EditSession | null>(null);
  const uid = user?.uid;
  const shown = pathname === '/' || pathname === '/dashboard';

  useEffect(() => {
    setSession(null);
    if (!uid || !shown) return;
    let cancelled = false;
    void loadEditSession(uid).then(found => {
      if (cancelled || !found) return;
      let dismissed: string | null = null;
      try { dismissed = sessionStorage.getItem(DISMISSED_KEY); } catch { /* se muestra */ }
      if (dismissed !== found.id) setSession(found);
    });
    return () => { cancelled = true; };
  }, [uid, shown, pathname]);

  if (!session) return null;
  return (
    <ResumeEditingBanner
      productType={session.productType}
      onResume={() => navigate('/create', { state: { resumeLocal: true } })}
      onDismiss={() => {
        try { sessionStorage.setItem(DISMISSED_KEY, session.id); } catch { /* solo por ahora */ }
        setSession(null);
      }}
    />
  );
}
