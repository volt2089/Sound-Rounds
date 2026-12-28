import React from 'react';
import { Power } from 'lucide-react';
import { AudioChannel, ReflectionsState, WallDistances, WallKey } from '../types/orbita';
import { clamp, computeEffectivePosition } from '../audio/dspMath';
import {
  MAX_FILTER_HZ,
  MIN_FILTER_HZ,
  WALL_KEYS,
  WALL_LABELS,
  computeImageSources,
  formatFreqHz,
  freqToSliderPos,
  sliderPosToFreq,
} from '../audio/acoustics';

interface ReflectionsPanelProps {
  reflections: ReflectionsState;
  selectedChannel: AudioChannel | null;
  onUpdateReflections: (patch: Partial<ReflectionsState>, recordHistory?: boolean) => void;
}

const DEFAULT_WALLS: WallDistances = {
  left: 4.5,
  right: 4.5,
  front: 5.0,
  back: 5.0,
  ceiling: 3.4,
  floor: 1.8,
};

const ROOM_PRESETS: { label: string; walls: WallDistances }[] = [
  {
    label: 'Cabina',
    walls: { left: 1.6, right: 1.6, front: 1.8, back: 1.8, ceiling: 2.3, floor: 1.4 },
  },
  {
    label: 'Estudio',
    walls: { left: 4.5, right: 4.5, front: 5.0, back: 5.0, ceiling: 3.4, floor: 1.8 },
  },
  {
    label: 'Sala',
    walls: { left: 9.5, right: 9.5, front: 12.0, back: 11.0, ceiling: 6.5, floor: 2.0 },
  },
  {
    label: 'Sin paredes',
    walls: { left: 0, right: 0, front: 0, back: 0, ceiling: 0, floor: 0 },
  },
];

export const ReflectionsPanel: React.FC<ReflectionsPanelProps> = ({
  reflections,
  selectedChannel,
  onUpdateReflections,
}) => {
  const activeWallsCount = WALL_KEYS.filter((k) => reflections.walls[k] > 0.001).length;

  const updateWall = (wall: WallKey, meters: number, recordHistory = false) => {
    const safe = Number(clamp(Number.isFinite(meters) ? meters : 0, 0, 30).toFixed(1));
    onUpdateReflections({ walls: { ...reflections.walls, [wall]: safe } }, recordHistory);
  };

  // Real-time Image-Source diagnostic summary for selected channel
  const activeTaps = selectedChannel
    ? computeImageSources(computeEffectivePosition(selectedChannel.position), reflections.walls).filter(
        (t) => t.active,
      )
    : [];

  const minDelayMs =
    activeTaps.length > 0 ? Math.min(...activeTaps.map((t) => t.delaySec)) * 1000 : 0;
  const maxDelayMs =
    activeTaps.length > 0 ? Math.max(...activeTaps.map((t) => t.delaySec)) * 1000 : 0;

  return (
    <div className="space-y-2.5">
      {/* Header & Power Toggle */}
      <div className="flex items-center justify-between gap-2 border-b border-[#202633] pb-1.5">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-[#F1F5FA] leading-tight">
            Reflexiones tempranas
          </h3>
          <span className="text-[10px] font-mono tabular-nums text-[#7C889E]">
            Fuentes imagen · {activeWallsCount}/6 paredes
          </span>
        </div>

        <button
          type="button"
          aria-pressed={reflections.enabled}
          onClick={() => onUpdateReflections({ enabled: !reflections.enabled }, true)}
          data-tip-title="Reflexiones tempranas"
          data-tip="Activa o desactiva los rebotes acústicos físicos contra las 6 paredes virtuales."
          className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold studio-transition shrink-0 ${
            reflections.enabled
              ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
              : 'border-[#262938] bg-[#13141C] text-[#94A3B8] hover:text-[#F8FAFC]'
          }`}
        >
          <Power className="w-3 h-3" aria-hidden="true" />
          <span>{reflections.enabled ? 'Activo' : 'Inactivo'}</span>
        </button>
      </div>

      {/* Quick Enclosure Presets */}
      <div className="grid grid-cols-4 gap-1">
        {ROOM_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => onUpdateReflections({ walls: preset.walls }, true)}
            data-tip-title={`Recinto: ${preset.label}`}
            data-tip="Configura instantáneamente las distancias de las 6 paredes según este entorno acústico."
            className="rounded border border-[#222533] bg-[#12131B] py-0.5 text-[10px] font-medium text-[#CBD5E1] hover:border-[#8B5CF6] hover:text-[#F8FAFC] studio-transition whitespace-nowrap"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* 6 Wall Distances (0 = sin pared, max 30 m) */}
      <div
        className={`space-y-1.5 ${reflections.enabled ? '' : 'opacity-50'}`}
      >
        <div className="flex items-center justify-between text-[10px] text-[#8F9BB0]">
          <span className="font-medium text-[#D5DCE8]">Distancia a paredes (m)</span>
          <span className="font-mono text-[9px] text-[#6F7C92]">0 = sin pared</span>
        </div>

        <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
          {WALL_KEYS.map((wall) => {
            const dist = reflections.walls[wall];
            const isOpen = dist <= 0.001;
            return (
              <div
                key={wall}
                className="rounded border border-[#202736] bg-[#0D1016] px-2 py-1.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <label
                    htmlFor={`refl-wall-${wall}`}
                    onDoubleClick={() => updateWall(wall, DEFAULT_WALLS[wall], true)}
                    className="text-[#9BA6BA] cursor-pointer truncate"
                    title={`Pared ${WALL_LABELS[wall]} (doble clic: ${DEFAULT_WALLS[wall]} m)`}
                  >
                    {WALL_LABELS[wall]}
                  </label>
                  <input
                    aria-label={`Distancia pared ${WALL_LABELS[wall]} en metros`}
                    type="number"
                    min={0}
                    max={30}
                    step={0.1}
                    value={dist}
                    onChange={(e) => updateWall(wall, parseFloat(e.target.value), true)}
                    className={`w-12 rounded border bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums ${
                      isOpen
                        ? 'border-[#252D3B] text-[#6E7A90]'
                        : 'border-[#2A3446] text-[#E6EAF2]'
                    }`}
                  />
                </div>
                <input
                  id={`refl-wall-${wall}`}
                  type="range"
                  min={0}
                  max={30}
                  step={0.1}
                  value={dist}
                  onDoubleClick={() => updateWall(wall, DEFAULT_WALLS[wall], true)}
                  onChange={(e) => updateWall(wall, parseFloat(e.target.value), false)}
                  className="studio-slider w-full"
                />
                <div className="flex items-center justify-between text-[9px] font-mono tabular-nums text-[#6F7C92]">
                  <span>{isOpen ? 'Sin pared' : `${dist.toFixed(1)} m`}</span>
                  {!isOpen && (
                    <button
                      type="button"
                      onClick={() => updateWall(wall, 0, true)}
                      aria-label={`Desactivar pared ${WALL_LABELS[wall]}`}
                      data-tip-title={`Quitar pared ${WALL_LABELS[wall]}`}
                      data-tip="Fija esta pared a 0 m para eliminar el rebote acústico en esa dirección (campo libre)."
                      className="text-[#7C889E] hover:text-[#E69B3A]"
                    >
                      Quitar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Image-Source Arrival Readout */}
      <div className="flex items-center justify-between rounded border border-[#1E2532] bg-[#0D1016] px-2.5 py-1 text-[10px] font-mono tabular-nums text-[#8F9BB0]">
        <span>
          {selectedChannel ? selectedChannel.name : 'Escena'}
        </span>
        <span className="text-[#B8C4D9]">
          {reflections.enabled && activeTaps.length > 0
            ? `${minDelayMs.toFixed(1)}–${maxDelayMs.toFixed(1)} ms`
            : 'Campo libre'}
        </span>
      </div>

      {/* Return Gain (-96 to +24 dB) */}
      <div className={`space-y-1 pt-1.5 border-t border-[#202633] ${reflections.enabled ? '' : 'opacity-50'}`}>
        <div className="flex items-center justify-between text-[10px]">
          <label
            htmlFor="refl-gain"
            onDoubleClick={() => onUpdateReflections({ gainDb: -6 }, true)}
            className="text-[#9BA6BA] cursor-pointer"
            title="Doble clic restablece a -6.0 dB"
          >
            Ganancia (dB)
          </label>
          <input
            aria-label="Ganancia de reflexiones en dB"
            type="number"
            min={-96}
            max={24}
            step={0.5}
            value={reflections.gainDb}
            onChange={(e) =>
              onUpdateReflections(
                { gainDb: clamp(parseFloat(e.target.value) || 0, -96, 24) },
                true,
              )
            }
            className="w-14 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
          />
        </div>
        <input
          id="refl-gain"
          type="range"
          min={-96}
          max={24}
          step={0.5}
          value={reflections.gainDb}
          onDoubleClick={() => onUpdateReflections({ gainDb: -6 }, true)}
          onChange={(e) => onUpdateReflections({ gainDb: parseFloat(e.target.value) }, false)}
          className="studio-slider w-full"
        />
      </div>

      {/* High-Pass & Low-Pass Filters (20 Hz to 20 kHz) */}
      <div className={`grid grid-cols-2 gap-2 pt-1.5 border-t border-[#202633] ${reflections.enabled ? '' : 'opacity-50'}`}>
        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <label
              htmlFor="refl-hpf"
              onDoubleClick={() => onUpdateReflections({ highPassHz: 120 }, true)}
              className="text-[#9BA6BA] cursor-pointer truncate"
              title="Pasa altos 20 Hz – 20 kHz (doble clic: 120 Hz)"
            >
              Pasa altos
            </label>
            <input
              aria-label="Filtro pasa altos de reflexiones en Hz"
              type="number"
              min={MIN_FILTER_HZ}
              max={MAX_FILTER_HZ}
              step={10}
              value={reflections.highPassHz}
              onChange={(e) =>
                onUpdateReflections(
                  {
                    highPassHz: clamp(
                      parseFloat(e.target.value) || MIN_FILTER_HZ,
                      MIN_FILTER_HZ,
                      MAX_FILTER_HZ,
                    ),
                  },
                  true,
                )
              }
              className="w-14 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
            />
          </div>
          <input
            id="refl-hpf"
            type="range"
            min={0}
            max={1}
            step={0.005}
            value={freqToSliderPos(reflections.highPassHz)}
            onDoubleClick={() => onUpdateReflections({ highPassHz: 120 }, true)}
            onChange={(e) =>
              onUpdateReflections(
                { highPassHz: sliderPosToFreq(parseFloat(e.target.value)) },
                false,
              )
            }
            className="studio-slider w-full"
          />
          <span className="block text-[9px] font-mono tabular-nums text-[#6F7C92]">
            {formatFreqHz(reflections.highPassHz)}
          </span>
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <label
              htmlFor="refl-lpf"
              onDoubleClick={() => onUpdateReflections({ lowPassHz: 9500 }, true)}
              className="text-[#9BA6BA] cursor-pointer truncate"
              title="Pasa bajos 20 Hz – 20 kHz (doble clic: 9.5 kHz)"
            >
              Pasa bajos
            </label>
            <input
              aria-label="Filtro pasa bajos de reflexiones en Hz"
              type="number"
              min={MIN_FILTER_HZ}
              max={MAX_FILTER_HZ}
              step={50}
              value={reflections.lowPassHz}
              onChange={(e) =>
                onUpdateReflections(
                  {
                    lowPassHz: clamp(
                      parseFloat(e.target.value) || MAX_FILTER_HZ,
                      MIN_FILTER_HZ,
                      MAX_FILTER_HZ,
                    ),
                  },
                  true,
                )
              }
              className="w-14 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
            />
          </div>
          <input
            id="refl-lpf"
            type="range"
            min={0}
            max={1}
            step={0.005}
            value={freqToSliderPos(reflections.lowPassHz)}
            onDoubleClick={() => onUpdateReflections({ lowPassHz: 9500 }, true)}
            onChange={(e) =>
              onUpdateReflections(
                { lowPassHz: sliderPosToFreq(parseFloat(e.target.value)) },
                false,
              )
            }
            className="studio-slider w-full"
          />
          <span className="block text-[9px] font-mono tabular-nums text-[#6F7C92]">
            {formatFreqHz(reflections.lowPassHz)}
          </span>
        </div>
      </div>
    </div>
  );
};
