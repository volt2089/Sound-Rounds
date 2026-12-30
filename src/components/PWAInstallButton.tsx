import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showMobileGuide, setShowMobileGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Instalar aplicación VoltByte Sound Rounds"
        data-tip-title="Instalar aplicación"
        data-tip="Instala VoltByte Sound Rounds en tu ordenador o móvil para abrirlo sin navegador y trabajar sin conexión."
        className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1.5 rounded-md border border-[#8B5CF6] bg-[#8B5CF6]/15 px-2.5 py-1 text-xs font-medium text-[#F8FAFC] hover:bg-[#8B5CF6]/25 studio-transition whitespace-nowrap shrink-0"
      >
        <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Instalar</span>
      </button>
    );
  }

  if (isIOS || isAndroid) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowMobileGuide(true)}
          aria-label={isIOS ? 'Cómo instalar en iPhone o iPad' : 'Cómo instalar en Android'}
          data-tip-title={isIOS ? 'Instalar en iOS' : 'Instalar en Android'}
          data-tip={
            isIOS
              ? 'Muestra cómo añadir VoltByte Sound Rounds a tu pantalla de inicio en iPhone o iPad.'
              : 'Muestra cómo instalar VoltByte Sound Rounds como aplicación en tu teléfono Android.'
          }
          className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1.5 rounded-md border border-[#262938] px-2.5 py-1 text-xs font-medium text-[#F8FAFC] hover:bg-[#191B26] studio-transition whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Instalar</span>
        </button>

        {showMobileGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          >
            <div className="w-full max-w-sm rounded-xl border border-[#262938] bg-[#0D0E13] p-5 studio-modal-enter">
              <h3 id="mobile-install-title" className="text-sm font-semibold text-[#F8FAFC]">
                {isIOS
                  ? 'Instalar VoltByte Sound Rounds en iPhone o iPad'
                  : 'Instalar VoltByte Sound Rounds en Android'}
              </h3>
              {isIOS ? (
                <ol className="mt-3 space-y-2 text-xs text-[#94A3B8] list-decimal list-inside">
                  <li>Abre esta página en Safari (en iOS es el navegador requerido para PWA).</li>
                  <li>Toca el botón Compartir (cuadro con flecha hacia arriba).</li>
                  <li>Desplázate y elige Añadir a pantalla de inicio.</li>
                  <li>Pulsa Añadir para abrirlo a pantalla completa y sin conexión.</li>
                </ol>
              ) : (
                <ol className="mt-3 space-y-2 text-xs text-[#94A3B8] list-decimal list-inside">
                  <li>Abre esta página en Google Chrome o Microsoft Edge mediante HTTPS.</li>
                  <li>Toca el menú ⋮ en la esquina superior derecha.</li>
                  <li>Selecciona Instalar aplicación o Añadir a pantalla de inicio.</li>
                  <li>Confirma para usarlo a pantalla completa con soporte sin conexión.</li>
                </ol>
              )}
              <button
                type="button"
                onClick={() => setShowMobileGuide(false)}
                data-tip-title="Cerrar instrucciones"
                data-tip="Cierra esta guía de instalación móvil y vuelve al estudio."
                className="mt-4 min-h-[44px] w-full rounded bg-[#191B26] py-2 text-xs font-medium text-[#F8FAFC] hover:bg-[#232635] studio-transition"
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
