import { useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

/**
 * Aviso de temporada (diciembre 2026): los pedidos nuevos ya no llegan al 24 de
 * diciembre y producción cierra del 27 de diciembre al 10 de enero.
 * Sale una vez por sesión del navegador al entrar a /create y deja de mostrarse
 * solo a partir del 11 de enero de 2027 (hora de Colombia), sin tener que quitarlo.
 */
const NOTICE_ENDS_AT = new Date('2027-01-11T00:00:00-05:00').getTime();
const SEEN_KEY = 'holidayNotice2026Seen';

function shouldShow(): boolean {
  if (Date.now() >= NOTICE_ENDS_AT) return false;
  try {
    return sessionStorage.getItem(SEEN_KEY) !== '1';
  } catch {
    return true;
  }
}

export default function HolidayNoticeModal({ disabled = false }: { disabled?: boolean }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(shouldShow);

  if (!open || disabled) return null;

  const close = () => {
    try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* modo privado */ }
    setOpen(false);
  };

  return (
    <div className="fixed inset-0 overflow-y-auto overscroll-contain max-sm:pb-24 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center px-4 py-4">
      <div role="dialog" aria-modal="true" aria-labelledby="holiday-notice-title" className="my-auto bg-white rounded-3xl w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-200 p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="bg-amber-100 p-2.5 rounded-full">
            <CalendarClock className="w-5 h-5 text-amber-700" />
          </div>
          <h2 id="holiday-notice-title" className="text-lg font-bold text-gray-900">{t('holidayNotice.title')}</h2>
        </div>

        <ul className="space-y-3 text-sm text-gray-700 leading-relaxed">
          <li className="rounded-2xl bg-amber-50 border border-amber-200 p-3">
            <span className="font-semibold text-gray-900">{t('holidayNotice.christmasLead')}</span>{' '}
            {t('holidayNotice.christmasBody')}
          </li>
          <li className="rounded-2xl bg-gray-50 border border-gray-200 p-3">
            <span className="font-semibold text-gray-900">{t('holidayNotice.closedLead')}</span>{' '}
            {t('holidayNotice.closedBody')}
          </li>
        </ul>

        <p className="mt-4 text-sm text-gray-500">{t('holidayNotice.thanks')}</p>

        <button
          onClick={close}
          autoFocus
          className="mt-5 w-full bg-black text-white py-3 rounded-xl font-semibold hover:bg-gray-800 transition-colors"
        >
          {t('holidayNotice.ok')}
        </button>
      </div>
    </div>
  );
}
