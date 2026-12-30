import { Hand, Sparkles } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export type OrganizeMode = 'auto' | 'manual';

/** Antes de cargar las fotos: reparto automático o páginas en blanco para armarlas a mano. */
export default function OrganizeModePicker({ value, onChange }: { value: OrganizeMode; onChange: (mode: OrganizeMode) => void }) {
  const { t } = useLanguage();
  const options = [
    { mode: 'auto' as const, Icon: Sparkles, title: t('organizer.modeAuto'), desc: t('organizer.modeAutoDesc') },
    { mode: 'manual' as const, Icon: Hand, title: t('organizer.modeManual'), desc: t('organizer.modeManualDesc') },
  ];

  return (
    <fieldset className="mb-6">
      <legend className="mb-3 text-lg font-bold">{t('organizer.modeQuestion')}</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {options.map(({ mode, Icon, title, desc }) => (
          <label
            key={mode}
            className={`flex items-start gap-3 p-4 rounded-xl border-2 cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-black has-[:focus-visible]:ring-offset-2 ${
              value === mode ? 'border-black bg-gray-50' : 'border-gray-200 bg-white hover:border-gray-400'
            }`}
          >
            <input type="radio" name="organize-mode" value={mode} checked={value === mode} onChange={() => onChange(mode)} className="mt-1 w-4 h-4 shrink-0 accent-black" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 font-bold"><Icon className="w-4 h-4 shrink-0" /> {title}</span>
              <span className="block mt-1 text-sm text-gray-600">{desc}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
