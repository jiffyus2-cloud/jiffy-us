import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, Clock, FileText, Images, Loader2, RotateCcw, X } from 'lucide-react';
import { downloadQueue, isActiveDownload, useDownloadQueue, type DownloadItem, type DownloadType } from '../utils/downloadQueue';

const TYPES: Record<DownloadType, { icon: typeof FileText; name: string; title: string; color: string }> = {
  pdfs: { icon: FileText, name: 'PDFs', title: 'Descargar PDFs de impresión', color: 'text-blue-600 hover:bg-blue-50' },
  images: { icon: Images, name: 'Imágenes y Excel', title: 'Descargar imágenes y Excel', color: 'text-emerald-600 hover:bg-emerald-50' },
};

/** Botones de descarga de un pedido: añaden a la cola y muestran en qué va. */
export const OrderDownloadButtons: React.FC<{ orderId: string; onDownload: (type: DownloadType) => void }> = ({ orderId, onDownload }) => {
  const items = useDownloadQueue();
  const pending = items.filter(i => i.status === 'pending');
  return (
    <>
      {(Object.keys(TYPES) as DownloadType[]).map(type => {
        const { icon: Icon, name, title, color } = TYPES[type];
        const item = items.find(i => i.orderId === orderId && i.type === type && isActiveDownload(i) && !i.cancelling);
        if (item?.status === 'running') {
          return (
            <span key={type} className="flex items-center gap-1 p-1.5 text-[10px] font-mono text-emerald-600" title={`${name}: en curso`}>
              <Loader2 className="w-4 h-4 animate-spin" /> {item.progress}%
            </span>
          );
        }
        if (item) {
          const position = pending.indexOf(item) + 1;
          return (
            <button
              key={type}
              onClick={() => downloadQueue.cancel(item.id)}
              className="flex items-center gap-0.5 p-1.5 text-[10px] font-bold text-amber-600 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors"
              title={`${name}: en cola, puesto ${position}. Clic para quitar de la cola`}
              aria-label={`Quitar de la cola: ${name}`}
            >
              <Clock className="w-4 h-4" /> {position}
            </button>
          );
        }
        return (
          <button key={type} onClick={() => onDownload(type)} className={`p-1.5 rounded-lg transition-colors ${color}`} title={title} aria-label={title}>
            <Icon className="w-4 h-4" />
          </button>
        );
      })}
    </>
  );
};

const QueueRow: React.FC<{ item: DownloadItem; paused: boolean }> = ({ item, paused }) => {
  const running = item.status === 'running';
  return (
    <li className="py-2.5">
      <div className="flex items-center gap-2.5">
        {running && <Loader2 className={`w-4 h-4 shrink-0 animate-spin ${paused ? 'text-amber-500' : 'text-emerald-500'}`} />}
        {item.status === 'pending' && <Clock className="w-4 h-4 shrink-0 text-gray-400" />}
        {item.status === 'done' && (item.problem
          ? <AlertCircle className="w-4 h-4 shrink-0 text-amber-500" />
          : <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />)}
        {item.status === 'error' && <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900 truncate" title={item.label}>{item.label}</p>
          <p className="text-[11px] text-gray-500">
            {TYPES[item.type].name}
            {item.cancelling ? ' · Cancelando…'
              : item.status === 'pending' ? ' · En espera'
              : item.status === 'done' ? (item.problem ? ' · Descargado incompleto' : ' · Descargado')
              : item.status === 'error' ? ' · No se descargó' : ''}
          </p>
        </div>
        {running && !item.cancelling && (
          <span className={`text-sm font-black tabular-nums shrink-0 ${paused ? 'text-amber-600' : 'text-emerald-600'}`}>{item.progress}%</span>
        )}
        {isActiveDownload(item) ? (
          !item.cancelling && (
            <button onClick={() => downloadQueue.cancel(item.id)} className="p-1 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors" title={running ? 'Cancelar' : 'Quitar de la cola'} aria-label={`${running ? 'Cancelar' : 'Quitar de la cola'}: ${item.label}`}>
              <X className="w-4 h-4" />
            </button>
          )
        ) : item.problem && (
          <button onClick={() => downloadQueue.enqueue(item)} className="p-1 text-gray-500 hover:text-black hover:bg-gray-100 rounded-lg transition-colors" title="Volver a intentar" aria-label={`Volver a intentar: ${item.label}`}>
            <RotateCcw className="w-4 h-4" />
          </button>
        )}
      </div>
      {running && !item.cancelling && (
        <div className="w-full bg-gray-100 rounded-full h-1.5 mt-2">
          <div className={`h-1.5 rounded-full transition-all duration-300 ${paused ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${item.progress}%` }} />
        </div>
      )}
      {item.note && !paused && (
        <p className="mt-2 text-[11px] text-sky-800 bg-sky-50 rounded-xl px-3 py-2 leading-snug">{item.note}</p>
      )}
      {item.problem && (
        <p className={`mt-2 text-[11px] rounded-xl px-3 py-2 leading-snug whitespace-pre-line break-words ${item.status === 'error' ? 'text-red-800 bg-red-50' : 'text-amber-800 bg-amber-50'}`}>{item.problem}</p>
      )}
    </li>
  );
};

/** Panel flotante con la cola; visible en cualquier pestaña del panel. */
export const DownloadQueuePanel: React.FC = () => {
  const items = useDownloadQueue();
  const [collapsed, setCollapsed] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(document.hidden);

  useEffect(() => {
    const onChange = () => setIsTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  if (items.length === 0) return null;

  const active = items.filter(isActiveDownload).length;
  const failed = items.filter(i => i.problem).length;
  const paused = isTabHidden && active > 0;
  const title = paused ? '⚠ Generación pausada'
    : active > 0 ? `Descargas · ${active} por terminar`
    : failed > 0 ? `Descargas · ${failed} con problemas` : 'Descargas terminadas';

  return (
    <section aria-label="Cola de descargas" className={`fixed bottom-6 right-6 z-50 w-[340px] max-w-[calc(100vw-3rem)] bg-white shadow-2xl rounded-2xl ${paused ? 'border-2 border-amber-400' : 'border border-gray-200'}`}>
      <div className="flex items-center gap-2 px-4 py-3">
        <h2 className={`flex-1 text-xs font-black uppercase tracking-widest ${paused ? 'text-amber-600' : 'text-gray-500'}`}>{title}</h2>
        <button onClick={() => setCollapsed(v => !v)} className="p-1 text-gray-400 hover:text-black rounded-lg" aria-expanded={!collapsed} aria-label={collapsed ? 'Mostrar la cola' : 'Ocultar la cola'}>
          <ChevronDown className={`w-4 h-4 transition-transform ${collapsed ? 'rotate-180' : ''}`} />
        </button>
        {active === 0 && (
          <button onClick={downloadQueue.clearFinished} className="p-1 text-gray-400 hover:text-black rounded-lg" aria-label="Cerrar">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {!collapsed && (
        <>
          <ul className="px-4 max-h-[45vh] overflow-y-auto divide-y divide-gray-100 border-t border-gray-100">
            {items.map(item => <QueueRow key={item.id} item={item} paused={paused} />)}
          </ul>
          {active > 0 && (
            <div className="px-4 py-3 border-t border-gray-100 space-y-2">
              <p className={`text-[11px] leading-snug ${paused ? 'text-amber-700' : 'text-gray-500'}`}>
                {paused
                  ? <>El navegador pausa la generación en pestañas inactivas. <strong>Vuelve a esta pestaña</strong> para que continúe.</>
                  : <>Mantén esta pestaña abierta y a la vista.{items.length > 1 && ' Si el navegador pregunta, permite descargar varios archivos.'}</>}
              </p>
              <div className="flex gap-4 text-xs font-semibold">
                <button onClick={downloadQueue.cancelAll} className="text-red-600 hover:underline">Cancelar todo</button>
                {items.length > active && <button onClick={downloadQueue.clearFinished} className="text-gray-600 hover:underline">Quitar terminadas</button>}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
