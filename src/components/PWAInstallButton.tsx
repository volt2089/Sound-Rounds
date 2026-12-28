import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        data-tip-title="Instalar aplicación"
        data-tip="Instala VoltByte Sound Rounds en tu ordenador o móvil para abrirlo sin navegador y trabajar sin conexión."
        className="flex items-center gap-1.5 rounded-md border border-[#8B5CF6] bg-[#8B5CF6]/15 px-2.5 py-1 text-xs font-medium text-[#F8FAFC] hover:bg-[#8B5CF6]/25 studio-transition whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Instalar</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          data-tip-title="Instalar en iOS"
          data-tip="Muestra cómo añadir VoltByte Sound Rounds a tu pantalla de inicio en iPhone o iPad."
          className="flex items-center gap-1.5 rounded-md border border-[#262938] px-2.5 py-1 text-xs font-medium text-[#F8FAFC] hover:bg-[#191B26] studio-transition whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Instalar</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          >
            <div className="w-full max-w-sm rounded-xl border border-[#262938] bg-[#0D0E13] p-5 studio-modal-enter">
              <h3 id="ios-install-title" className="text-sm font-semibold text-[#F8FAFC]">
                Instalar VoltByte Sound Rounds en iPhone o iPad
              </h3>
              <ol className="mt-3 space-y-2 text-xs text-[#94A3B8] list-decimal list-inside">
                <li>Toca el botón Compartir en la barra de Safari.</li>
                <li>Desplázate y elige Añadir a pantalla de inicio.</li>
                <li>Confirma para usar VoltByte Sound Rounds sin conexión a pantalla completa.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                data-tip-title="Cerrar instrucciones"
                data-tip="Cierra esta guía de instalación para iOS y vuelve al estudio."
                className="mt-4 w-full rounded bg-[#191B26] py-2 text-xs font-medium text-[#F8FAFC] hover:bg-[#232635] studio-transition"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
