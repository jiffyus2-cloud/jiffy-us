import { useEffect } from 'react';
import { Navigate, isRouteErrorResponse, useRouteError } from 'react-router';
import { useLanguage } from '../context/LanguageContext';

/**
 * Un error al pintar desmontaba toda la app y dejaba una pantalla técnica en
 * inglés. El diseño sigue en el dispositivo (utils/editSession): al volver a
 * abrir la página el editor lo recupera. La recarga la decide el cliente.
 */
export default function RouteCrash() {
  const { t } = useLanguage();
  const error = useRouteError();
  // Una dirección que no existe también llega aquí: no es un fallo, al inicio.
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  useEffect(() => {
    if (!notFound) console.error('[App] Error al pintar la página:', error);
  }, [error, notFound]);

  if (notFound) return <Navigate to="/" replace />;

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
      <div className="max-w-md w-full bg-white rounded-3xl shadow-xl p-8 text-center">
        <h1 className="text-xl font-bold text-gray-900">{t('creator.crashTitle')}</h1>
        <p className="text-sm text-gray-600 mt-3">{t('creator.crashDesc')}</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-6 px-6 py-3 bg-black text-white font-bold rounded-xl hover:bg-gray-800 transition-colors"
        >
          {t('creator.crashReload')}
        </button>
      </div>
    </div>
  );
}
