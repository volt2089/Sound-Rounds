import React from 'react';
import { X } from 'lucide-react';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: 'Espacio', action: 'Reproducir o pausar el proyecto' },
  { keys: 'Enter', action: 'Detener y volver al segundo 00:00.00' },
  { keys: 'L', action: 'Activar o desactivar bucle' },
  { keys: 'S', action: 'Dividir el clip seleccionado en el cursor' },
  { keys: 'Ctrl / Cmd + Z', action: 'Deshacer último cambio' },
  { keys: 'Ctrl / Cmd + Y', action: 'Rehacer cambio' },
  { keys: 'Supr / Retroceso', action: 'Eliminar clip seleccionado' },
  { keys: 'Doble clic en deslizador', action: 'Restablecer control a su valor base' },
  { keys: 'Mantener ratón 2 s', action: 'Ver descripción detallada de cualquier botón' },
];

export const HelpModal: React.FC<HelpModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vb-help-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[#262938] bg-[#0D0E13] p-5 shadow-2xl studio-modal-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#1D1F2C] pb-3">
          <h2 id="vb-help-title" className="text-base font-semibold text-[#F8FAFC]">
            Guía rápida de VoltByte Sound Rounds
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ayuda"
            data-tip-title="Cerrar guía rápida"
            data-tip="Cierra esta ventana de ayuda y atajos de teclado."
            className="rounded p-1 text-[#94A3B8] hover:bg-[#191B26] hover:text-[#F8FAFC] studio-transition"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs text-[#94A3B8]">
          <p className="leading-relaxed">
            VoltByte Sound Rounds reúne seis motores profesionales sin límite de pistas: Espacio 3D con
            acústica física HRTF, Mezclador Visual con desenmascaramiento IPC, EQ Espectral de 24
            bandas con EQ Sketch, Suite de Masterización con Master Rebalance y Editor de Tono y
            Tiempo polifónico (DNA).
          </p>

          <div>
            <h3 className="text-[11px] font-semibold text-[#F8FAFC] mb-2">Atajos de teclado</h3>
            <div className="divide-y divide-[#171924] rounded border border-[#1E2130] bg-[#07070A]">
              {SHORTCUTS.map((item) => (
                <div
                  key={item.keys}
                  className="flex items-center justify-between gap-4 px-3 py-2"
                >
                  <span className="text-[#CBD5E1]">{item.action}</span>
                  <kbd className="rounded border border-[#262938] bg-[#13141C] px-2 py-0.5 font-mono text-[10.5px] text-[#A78BFA] whitespace-nowrap shrink-0">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded border border-[#1E2130] bg-[#07070A] p-3 leading-relaxed">
            <p className="font-medium text-[#F8FAFC]">Exportación WAV con movimientos 3D</p>
            <p className="mt-1">
              Usa el botón <strong className="text-[#F8FAFC]">Exportar audio</strong> en la barra
              superior para renderizar tu mezcla offline en Binaural, Estéreo, 5.1, 7.1, Atmos
              7.1.4/9.1.6 o Ambisonics (Orden 1–3) conservando todas las trayectorias y
              automatizaciones.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
