import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import { collection, getDocs } from 'firebase/firestore';
import { Lock, Search, ShieldCheck } from 'lucide-react';
import { db } from '../../../lib/firebase';
import { useAuth } from '../../../hooks/useAuth';
import { getOrder } from '../../../services/orderService';
import { isOwnerEmail } from '../../config/admin';
import { filterReviewOrders, reviewCustomer, reviewStatusLabel, reviewTitle, toIsoDate } from '../../utils/orderReview';
import ReviewEditor from './ReviewEditor';
import ReviewGate from './ReviewGate';

/**
 * Modo de revisión (garantías): abre cualquier pedido en el editor, en cualquier
 * estado y sin poder cambiar el diseño; sí permite moverlo de etapa. Ruta huérfana a propósito: no la enlaza nada.
 *
 * Dos capas: la sesión del dueño (es la que da permiso de lectura en las reglas)
 * y una contraseña propia. El desbloqueo vive solo en memoria: al recargar o
 * salir de la página se vuelve a pedir.
 */
export const ORDER_REVIEW_PATH = '/revision';
const PAGE_SIZE = 50;

const OrderReviewPage: React.FC = () => {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  const [unlockedUid, setUnlockedUid] = useState<string | null>(null);

  // Mientras inicia sesión `isLoading` también es true: con usuario ya resuelto no se desmonta nada.
  if (isLoading && !user) return <p className="p-6 text-sm text-gray-500">Cargando sesión…</p>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  // A cualquier otra cuenta no se le dice ni que la página existe.
  if (!isOwnerEmail(user.email)) return <Navigate to="/" replace />;
  if (unlockedUid !== user.uid) return <ReviewGate onUnlock={() => setUnlockedUid(user.uid)} />;
  return <ReviewOrders onLock={() => setUnlockedUid(null)} />;
};

const ReviewOrders: React.FC<{ onLock: () => void }> = ({ onLock }) => {
  const [orders, setOrders] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [opening, setOpening] = useState<string | null>(null);
  const [selected, setSelected] = useState<any | null>(null);

  useEffect(() => {
    let cancelled = false;
    getDocs(collection(db, 'orders'))
      .then(snap => {
        if (cancelled) return;
        const dateOf = (o: any) => toIsoDate(o.updatedAt || o.createdAt);
        setOrders(snap.docs
          .map(d => ({ ...d.data(), id: d.id }))
          .sort((a, b) => dateOf(b).localeCompare(dateOf(a))));
      })
      .catch(e => {
        console.error('[Revisión] No se pudieron cargar los pedidos', e);
        if (!cancelled) setError('No se pudieron cargar los pedidos. Recarga la página.');
      });
    return () => { cancelled = true; };
  }, []);

  const found = useMemo(() => filterReviewOrders(orders || [], search, status), [orders, search, status]);
  const statuses = useMemo(
    () => Array.from(new Set(filterReviewOrders(orders || [], '', 'all').map(o => String(o.status)))).sort(),
    [orders],
  );

  const open = async (id: string) => {
    setOpening(id);
    setError(null);
    try {
      // La lista puede llevar rato abierta: se revisa la versión actual del pedido.
      const order = await getOrder(id);
      if (!order) throw new Error('El pedido ya no existe');
      setSelected(order);
      window.scrollTo(0, 0);
    } catch (e) {
      console.error('[Revisión] No se pudo abrir el pedido', e);
      setError('No se pudo abrir el pedido. Puede que ya no exista.');
    } finally {
      setOpening(null);
    }
  };

  if (selected) {
    return (
      <ReviewEditor
        key={selected.id}
        order={selected}
        onBack={() => setSelected(null)}
        onOrderChange={order => {
          setSelected(order);
          setOrders(prev => prev && prev.map(o => (o.id === order.id ? order : o)));
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-gray-100">
      <header className="bg-indigo-950 text-white">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-indigo-300 shrink-0" />
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold leading-tight">Revisión de pedidos</h1>
            <p className="text-xs text-indigo-200">Mira el diseño de cualquier pedido y muévelo de etapa</p>
          </div>
          <button onClick={onLock} className="flex items-center gap-1.5 px-3 py-2 text-sm font-bold rounded-lg bg-white/10 hover:bg-white/20">
            <Lock className="w-4 h-4" /> Bloquear
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <label className="relative flex-1">
            <span className="sr-only">Buscar pedido</span>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="search"
              value={search}
              onChange={e => { setSearch(e.target.value); setLimit(PAGE_SIZE); }}
              placeholder="Código, cliente, correo, teléfono o título"
              className="w-full pl-9 pr-3 py-2.5 bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </label>
          <select
            aria-label="Estado"
            value={status}
            onChange={e => { setStatus(e.target.value); setLimit(PAGE_SIZE); }}
            className="px-3 py-2.5 bg-white border border-gray-300 rounded-lg"
          >
            <option value="all">Todos los estados</option>
            {statuses.map(s => <option key={s} value={s}>{reviewStatusLabel(s)}</option>)}
          </select>
        </div>

        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {!orders && !error && <p className="text-sm text-gray-500">Cargando pedidos…</p>}
        {orders && <p className="text-sm text-gray-600">{found.length} {found.length === 1 ? 'pedido' : 'pedidos'}</p>}
        {found.length > 0 && (
          <ul className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden">
            {found.slice(0, limit).map(order => (
              <li key={order.id}>
                <button
                  onClick={() => open(order.id)}
                  disabled={opening !== null}
                  className="w-full text-left px-4 py-3 flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-1 hover:bg-indigo-50 disabled:opacity-60"
                >
                  <span className="font-mono text-xs text-gray-500 w-20 shrink-0">{String(order.id).slice(0, 8).toUpperCase()}</span>
                  <span className="flex-1 min-w-0 basis-48">
                    <span className="block font-semibold text-gray-900 truncate">{reviewTitle(order)}</span>
                    <span className="block text-sm text-gray-500 truncate">{reviewCustomer(order)}</span>
                  </span>
                  <span className="text-xs text-gray-500 shrink-0">{toIsoDate(order.updatedAt || order.createdAt).slice(0, 10)}</span>
                  <span className="text-xs font-bold text-indigo-800 bg-indigo-50 px-2 py-1 rounded-full shrink-0">
                    {opening === order.id ? 'Abriendo…' : reviewStatusLabel(order.status)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {found.length > limit && (
          <button onClick={() => setLimit(l => l + PAGE_SIZE)} className="w-full py-2.5 text-sm font-bold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50">
            Ver más
          </button>
        )}
      </main>
    </div>
  );
};

export default OrderReviewPage;
