import React, { useState } from 'react';
import { FileDown, Loader2, Ruler } from 'lucide-react';
import { saveAs } from 'file-saver';
import { buildLayoutDebugPdf, listLayoutDebugPages, LAYOUT_DEBUG_SIZES } from '../utils/layoutDebugPdf';
import { getInnerPageSizeCm } from '../utils/pageLayouts';

/**
 * Pestaña "Debug" del panel del dueño: herramientas internas de revisión que
 * no tocan pedidos ni datos. Por ahora, el PDF con todos los layouts de las
 * páginas internas a su medida real.
 */
const DebugSection: React.FC = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const totalPages = listLayoutDebugPages().length;

  const handleDownload = async () => {
    setBusy(true);
    setError(null);
    try {
      // Cede un frame para que se pinte el spinner antes de generar.
      await new Promise(r => setTimeout(r, 0));
      const blob = buildLayoutDebugPdf().output('blob');
      saveAs(blob, `layouts_paginas_internas_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
      <div className="flex items-start gap-3">
        <Ruler className="w-6 h-6 text-gray-700 mt-0.5" />
        <div>
          <h2 className="text-lg font-bold">Layouts de páginas internas</h2>
          <p className="text-sm text-gray-600 mt-1">
            Descarga un PDF con todos los layouts de todos los tamaños ({totalPages} hojas), cada hoja a su
            medida real de impresión. Cada marco lleva su número, su medida y su posición en cm, y los bordes
            una regla en cm para comprobar las medidas al imprimir o en el visor de PDF.
          </p>
          <ul className="text-xs text-gray-500 mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {LAYOUT_DEBUG_SIZES.map(({ size, label }) => {
              const { wCm, hCm } = getInnerPageSizeCm(size);
              return <li key={size}><span className="font-semibold text-gray-700">{label}:</span> {wCm} × {hCm} cm</li>;
            })}
          </ul>
        </div>
      </div>
      <button
        onClick={handleDownload}
        disabled={busy}
        className="flex items-center gap-2 px-5 py-2.5 bg-black text-white rounded-xl font-bold text-sm hover:bg-gray-800 disabled:opacity-50"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
        Descargar PDF de layouts
      </button>
      {error && <p className="text-sm text-red-600">No se pudo generar el PDF: {error}</p>}
    </div>
  );
};

export default DebugSection;
