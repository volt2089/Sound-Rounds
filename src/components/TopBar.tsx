import React from 'react';
import {
  Play,
  Pause,
  Square,
  Repeat,
  Undo2,
  Redo2,
  Headphones,
  HelpCircle,
  RotateCcw,
  Download,
} from 'lucide-react';
import { formatTimecode } from '../audio/dspMath';
import { PWAInstallButton } from './PWAInstallButton';
import { VoltByteLogo } from './VoltByteLogo';

interface TopBarProps {
  isPlaying: boolean;
  loopEnabled: boolean;
  currentTime: number;
  canUndo: boolean;
  canRedo: boolean;
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onPlayLRTest: () => void;
  onLoadDemo: () => void;
  onOpenExport: () => void;
  onOpenHelp: () => void;
  lrTesting: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  isPlaying,
  loopEnabled,
  currentTime,
  canUndo,
  canRedo,
  onTogglePlay,
  onStop,
  onToggleLoop,
  onUndo,
  onRedo,
  onPlayLRTest,
  onLoadDemo,
  onOpenExport,
  onOpenHelp,
  lrTesting,
}) => {
  return (
    <header className="pt-safe flex min-h-[54px] sm:min-h-0 sm:h-11 shrink-0 items-center justify-between gap-1 sm:gap-3 border-b border-[#1D1F2C] bg-[#0A0B10] px-2 sm:px-3.5 select-none overflow-hidden">
      {/* Zone 1: VoltByte Sound Rounds Brand Mark */}
      <div
        className="flex items-center shrink-0"
        data-tip-title="VoltByte Sound Rounds"
        data-tip="Estación de audio espacial 3D, mezcla inteligente, ecualización espectral, masterización y afinación polifónica."
      >
        <VoltByteLogo className="h-5 sm:h-6" />
      </div>

      {/* Zone 2: Minimalist Studio Transport & History */}
      <div className="flex items-center gap-1 sm:gap-2 min-w-0">
        <div
          role="group"
          aria-label="Transporte de reproducción"
          className="flex items-center gap-0.5 rounded-md bg-[#12131B] p-0.5 border border-[#222533]"
        >
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pausar reproducción' : 'Iniciar reproducción'}
            data-tip-title={isPlaying ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'}
            data-tip="Inicia o pausa la reproducción de todas las pistas con posicionamiento 3D, reflexiones, reverb y automatizaciones."
            className={`flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1.5 rounded px-2 sm:px-2.5 py-1 text-xs font-medium studio-transition whitespace-nowrap shrink-0 ${
              isPlaying
                ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                : 'text-[#F8FAFC] hover:bg-[#1D202E]'
            }`}
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 sm:w-3.5 sm:h-3.5 fill-current" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4 sm:w-3.5 sm:h-3.5 fill-current" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{isPlaying ? 'Pausa' : 'Reproducir'}</span>
          </button>

          <button
            type="button"
            onClick={onStop}
            aria-label="Detener reproducción y volver al inicio"
            data-tip-title="Detener (Enter)"
            data-tip="Detiene el audio y devuelve el cursor de reproducción al segundo 00:00.00."
            className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center rounded px-2 py-1 text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1D202E] studio-transition"
          >
            <Square className="w-4 h-4 sm:w-3.5 sm:h-3.5 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleLoop}
            aria-pressed={loopEnabled}
            aria-label="Alternar bucle"
            data-tip-title="Bucle continuo (L)"
            data-tip="Repite automáticamente el tramo marcado en la línea de tiempo para afinar mezclas y trayectorias 3D."
            className={`flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center rounded px-2 py-1 studio-transition ${
              loopEnabled
                ? 'bg-[#8B5CF6]/20 text-[#A78BFA]'
                : 'text-[#64748B] hover:text-[#F8FAFC] hover:bg-[#1D202E]'
            }`}
          >
            <Repeat className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Timecode readout */}
        <div
          aria-label="Tiempo actual de reproducción"
          data-testid="orbita-timecode"
          data-tip-title="Código de tiempo"
          data-tip="Muestra la posición exacta del cursor en minutos, segundos y centésimas."
          className="hidden sm:block rounded-md border border-[#1E2130] bg-[#07070A] px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-[#F8FAFC] whitespace-nowrap shrink-0"
        >
          {formatTimecode(currentTime)}
        </div>

        {/* Undo / Redo */}
        <div className="hidden md:flex items-center gap-0.5 border-l border-[#1D1F2C] pl-2">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Deshacer"
            data-tip-title="Deshacer (Ctrl+Z)"
            data-tip="Revierte la última edición de posición, volumen, clip o ecualización."
            className="rounded p-1.5 text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#161822] disabled:opacity-30 disabled:pointer-events-none studio-transition"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Rehacer"
            data-tip-title="Rehacer (Ctrl+Y)"
            data-tip="Vuelve a aplicar un cambio que acabas de deshacer."
            className="rounded p-1.5 text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#161822] disabled:opacity-30 disabled:pointer-events-none studio-transition"
          >
            <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Stereo Left/Right Verification Test */}
        <button
          type="button"
          onClick={onPlayLRTest}
          data-tip-title="Probar Izquierda / Derecha"
          data-tip="Reproduce un tono de prueba a la izquierda (-90°) y luego a la derecha (+90°) para verificar tus auriculares o altavoces."
          className={`hidden xl:flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium studio-transition whitespace-nowrap shrink-0 ${
            lrTesting
              ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
              : 'border-[#222533] bg-[#12131B] text-[#CBD5E1] hover:text-[#F8FAFC] hover:border-[#34384E]'
          }`}
        >
          <Headphones className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{lrTesting ? 'Probando I → D' : 'Probar I / D'}</span>
        </button>
      </div>

      {/* Zone 3: Export Audio CTA, Demo, Help & PWA */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          data-testid="open-export-btn"
          aria-label="Exportar audio con movimientos 3D"
          data-tip-title="Exportar audio con movimientos 3D"
          data-tip="Renderiza y descarga tu proyecto en WAV (Binaural, Estéreo, 5.1, 7.1, Atmos o Ambisonics) conservando todos los movimientos y automatizaciones."
          className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1 sm:gap-1.5 rounded-md bg-[#F8FAFC] px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#07070A] hover:bg-white studio-transition whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Exportar audio</span>
        </button>

        <button
          type="button"
          onClick={onLoadDemo}
          data-tip-title="Restaurar proyecto de ejemplo"
          data-tip="Carga las 4 pistas de demostración con sonidos sintetizados y posiciones espaciales listas para escuchar."
          className="hidden sm:flex items-center gap-1.5 rounded-md border border-[#222533] bg-[#12131B] px-2.5 py-1 text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] hover:border-[#34384E] studio-transition whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Ejemplo</span>
        </button>

        <button
          type="button"
          onClick={onOpenHelp}
          aria-label="Abrir ayuda y atajos de teclado"
          data-tip-title="Ayuda y atajos (?)"
          data-tip="Abre la guía rápida de VoltByte Sound Rounds y la lista de atajos de teclado."
          className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1 rounded-md border border-[#222533] bg-[#12131B] px-2 py-1 text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] hover:border-[#34384E] studio-transition whitespace-nowrap shrink-0"
        >
          <HelpCircle className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Ayuda</span>
        </button>

        <PWAInstallButton />
      </div>
    </header>
  );
};
