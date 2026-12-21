import React, { useEffect, useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { REVIEW_PASSWORD_MIN } from '../../utils/reviewKey';
import {
  checkReviewPassword, createReviewPassword, getReviewAccessConfig, type ReviewAccessConfig,
} from '../../../services/reviewAccessService';

/** Pide la contraseña del modo de revisión (o la crea la primera vez). */
const ReviewGate: React.FC<{ onUnlock: () => void }> = ({ onUnlock }) => {
  /** `undefined` mientras se consulta; `null` si aún no hay contraseña. */
  const [config, setConfig] = useState<ReviewAccessConfig | null | undefined>(undefined);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getReviewAccessConfig()
      .then(found => { if (!cancelled) setConfig(found); })
      .catch(e => {
        console.error('[Revisión] No se pudo leer el acceso', e);
        if (!cancelled) setError('No se pudo comprobar el acceso. Recarga la página; si sigue igual, faltan por publicar las reglas de Firestore.');
      });
    return () => { cancelled = true; };
  }, []);

  const isNew = config === null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || config === undefined) return;
    setError(null);
    if (isNew && password.length < REVIEW_PASSWORD_MIN) {
      setError(`Usa al menos ${REVIEW_PASSWORD_MIN} caracteres.`);
      return;
    }
    if (isNew && password !== repeat) {
      setError('Las dos contraseñas no coinciden.');
      return;
    }
    setBusy(true);
    try {
      if (config === null) {
        await createReviewPassword(password);
        onUnlock();
      } else if (await checkReviewPassword(password, config)) {
        onUnlock();
      } else {
        setPassword('');
        setError('Contraseña incorrecta.');
      }
    } catch (err) {
      console.error('[Revisión] Error de acceso', err);
      setError(isNew
        ? 'No se pudo crear la contraseña. Recarga la página: puede que ya exista una.'
        : 'No se pudo comprobar la contraseña. Revisa la conexión e inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const inputClass = 'mt-1 w-full px-3 py-2.5 border border-gray-300 rounded-lg text-base focus:outline-none focus:ring-2 focus:ring-indigo-600';

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-3">
          <KeyRound className="w-6 h-6 text-indigo-700 shrink-0" />
          <h1 className="text-lg font-bold text-gray-900">{isNew ? 'Crea la contraseña de revisión' : 'Revisión de pedidos'}</h1>
        </div>
        {isNew && (
          <p className="text-sm text-gray-600">
            Usa una distinta de la contraseña de la cuenta y guárdala bien: no se puede recuperar desde la app.
          </p>
        )}
        {config !== undefined && (
          <>
            <label className="block text-sm font-semibold text-gray-700">
              Contraseña
              <input
                type="password"
                autoFocus
                required
                autoComplete={isNew ? 'new-password' : 'off'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                className={inputClass}
              />
            </label>
            {isNew && (
              <label className="block text-sm font-semibold text-gray-700">
                Repite la contraseña
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={repeat}
                  onChange={e => setRepeat(e.target.value)}
                  className={inputClass}
                />
              </label>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 py-2.5 bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white font-bold rounded-lg"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              {isNew ? 'Crear y entrar' : 'Entrar'}
            </button>
          </>
        )}
        {config === undefined && !error && <p className="text-sm text-gray-500">Comprobando acceso…</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </form>
    </div>
  );
};

export default ReviewGate;
