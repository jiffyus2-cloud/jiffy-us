import { useBlocker } from 'react-router';
import { useLanguage } from '../context/LanguageContext';

interface LeaveEditorPromptProps {
  /** ¿Hay un diseño abierto que no se debe abandonar sin querer? Se consulta en el momento. */
  isEditing: () => boolean;
  /** Los cambios quedan en el dispositivo aunque salga. */
  keepsCopy: boolean;
}

/**
 * «Atrás» del navegador en pleno diseño: el botón lateral del ratón, Alt+← o
 * deslizar dos dedos en el panel táctil (fácil de hacer sin querer al mover una
 * foto) sacaban al cliente del editor sin aviso, y al volver lo encontraba
 * vacío: «se reinició solo». Los botones propios de la app no pasan por aquí.
 */
export default function LeaveEditorPrompt({ isEditing, keepsCopy }: LeaveEditorPromptProps) {
  const { t } = useLanguage();
  const blocker = useBlocker(({ historyAction }) => historyAction === 'POP' && isEditing());
  if (blocker.state !== 'blocked') return null;

  return (
    <div className="fixed inset-0 overflow-y-auto max-sm:pb-24 z-[300] flex items-center justify-center p-4 bg-black/60">
      <div role="alertdialog" aria-modal="true" data-testid="leave-editor" className="my-auto bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 sm:p-8 text-center">
        <h2 className="text-xl font-bold text-gray-900">{t('creator.leaveTitle')}</h2>
        <p className="text-sm text-gray-600 mt-3">{t(keepsCopy ? 'creator.leaveKept' : 'creator.leaveLost')}</p>
        <div className="flex flex-col gap-2 mt-6">
          <button autoFocus onClick={() => blocker.reset()} className="w-full py-3 bg-black text-white font-bold rounded-xl hover:bg-gray-800 transition-colors">
            {t('creator.resumeContinue')}
          </button>
          <button onClick={() => blocker.proceed()} className="w-full py-3 text-gray-600 font-semibold rounded-xl hover:bg-gray-100 transition-colors">
            {t('creator.leaveConfirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
