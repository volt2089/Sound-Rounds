import React from 'react';
import { Headphones, AlertTriangle, RotateCcw, Link2, Unlink2 } from 'lucide-react';
import {
  AudioChannel,
  ChannelPosition,
  HeadRotation,
  MasterState,
  ModuleTab,
  ReflectionsState,
  ReverbState,
  ZoomRangeMeters,
} from '../types/orbita';
import {
  azimuthToPan,
  cartesianToPolar,
  clamp,
  computeOcclusionParams,
  formatDb,
  polarToCartesian,
} from '../audio/dspMath';
import { LiveMeter } from './LiveMeter';
import { CartesianPad } from './CartesianPad';
import { ReflectionsPanel } from './ReflectionsPanel';
import { ReverbPanel } from './ReverbPanel';

interface ModulesRackProps {
  activeTab: ModuleTab;
  onChangeTab: (tab: ModuleTab) => void;
  selectedChannel: AudioChannel | null;
  reflections: ReflectionsState;
  reverb: ReverbState;
  master: MasterState;
  headRotation: HeadRotation;
  zoomRange: ZoomRangeMeters;
  isPlaying: boolean;
  lrTesting: boolean;
  maxOutputChannels: number;
  onUpdateChannel: (id: string, patch: Partial<AudioChannel>, recordHistory?: boolean) => void;
  onUpdateReflections: (patch: Partial<ReflectionsState>, recordHistory?: boolean) => void;
  onUpdateReverb: (patch: Partial<ReverbState>, recordHistory?: boolean) => void;
  onToggleFavoriteRoom: (roomId: string) => void;
  onUpdateMaster: (patch: Partial<MasterState>, recordHistory?: boolean) => void;
  onUpdateHeadRotation: (patch: Partial<HeadRotation>, recordHistory?: boolean) => void;
  onPlayLRTest: () => void;
}

const TABS: { id: ModuleTab; label: string }[] = [
  { id: 'position', label: 'Posición' },
  { id: 'reflections', label: 'Reflexiones' },
  { id: 'reverb', label: 'Reverb' },
  { id: 'master', label: 'Maestro' },
];

export const ModulesRack: React.FC<ModulesRackProps> = ({
  activeTab,
  onChangeTab,
  selectedChannel,
  reflections,
  reverb,
  master,
  headRotation,
  zoomRange,
  isPlaying,
  lrTesting,
  maxOutputChannels,
  onUpdateChannel,
  onUpdateReflections,
  onUpdateReverb,
  onToggleFavoriteRoom,
  onUpdateMaster,
  onUpdateHeadRotation,
  onPlayLRTest,
}) => {
  const updatePosition = (patch: Partial<ChannelPosition>, recordHistory = false) => {
    if (!selectedChannel) return;
    onUpdateChannel(
      selectedChannel.id,
      { position: { ...selectedChannel.position, ...patch } },
      recordHistory,
    );
  };

  const updatePolar = (
    patch: Partial<{ azimuth: number; elevation: number; distance: number }>,
    recordHistory = false,
  ) => {
    if (!selectedChannel) return;
    const nextAz = clamp(patch.azimuth ?? selectedChannel.position.azimuth, -180, 180);
    const nextEl = clamp(patch.elevation ?? selectedChannel.position.elevation, -90, 90);
    const nextDist = clamp(patch.distance ?? selectedChannel.position.distance, 0.1, 30);
    const cart = polarToCartesian(nextAz, nextEl, nextDist);

    onUpdateChannel(
      selectedChannel.id,
      {
        pan: azimuthToPan(nextAz),
        position: {
          ...selectedChannel.position,
          azimuth: nextAz,
          elevation: nextEl,
          distance: nextDist,
          x: cart.x,
          y: cart.y,
          z: cart.z,
        },
      },
      recordHistory,
    );
  };

  const updateCartesian = (
    patch: Partial<{ x: number; y: number; z: number }>,
    recordHistory = false,
  ) => {
    if (!selectedChannel) return;
    const nextX = clamp(patch.x ?? selectedChannel.position.x, -30, 30);
    const nextY = clamp(patch.y ?? selectedChannel.position.y, -30, 30);
    const nextZ = clamp(patch.z ?? selectedChannel.position.z, -30, 30);
    const polar = cartesianToPolar(nextX, nextY, nextZ);

    onUpdateChannel(
      selectedChannel.id,
      {
        pan: azimuthToPan(polar.azimuth),
        position: {
          ...selectedChannel.position,
          x: nextX,
          y: nextY,
          z: nextZ,
          azimuth: polar.azimuth,
          elevation: polar.elevation,
          distance: polar.distance,
        },
      },
      recordHistory,
    );
  };

  const isBinaural = master.outputMode === 'binaural';
  const multichannelSelected =
    master.outputMode !== 'binaural' && master.outputMode !== 'stereo';

  const occlusionInfo = selectedChannel
    ? computeOcclusionParams(selectedChannel.position.occlusion)
    : null;

  return (
    <aside
      aria-label="Módulos de procesamiento"
      className="flex flex-col w-full lg:w-[316px] shrink-0 h-full min-h-0 border-l border-[#1D1F2C] bg-[#0D0E13] select-none"
    >
      {/* 4-Module Segmented Navigation */}
      <div
        role="tablist"
        aria-label="Módulos de audio espacial"
        className="grid grid-cols-4 gap-0.5 border-b border-[#1D1F2C] bg-[#090A0F] p-1.5 shrink-0"
      >
        {TABS.map((tab) => {
          const tips: Record<ModuleTab, string> = {
            position: 'Coloca la pista en 3D (polar o X/Y/Z), ajusta oclusión, anchura estéreo y rotación de cabeza.',
            reflections: 'Configura las 6 paredes virtuales para calcular reflexiones tempranas físicas.',
            reverb: 'Elige entre 46 salas acústicas generadas en tu dispositivo con filtros pasa altos y bajos.',
            master: 'Controla el formato de salida espacial, claridad binaural, limitador y medidores.',
          };
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => onChangeTab(tab.id)}
              data-tip-title={`Módulo ${tab.label}`}
              data-tip={tips[tab.id]}
              className={`rounded py-1.5 text-[11px] font-medium studio-transition whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-[#1D2030] text-[#F8FAFC]'
                  : 'text-[#64748B] hover:text-[#CBD5E1]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Module Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
        {activeTab === 'position' && (
          <>
            {!selectedChannel ? (
              <p className="text-xs text-[#64748B]">
                Selecciona una pista a la izquierda para ajustar su posición espacial 3D.
              </p>
            ) : (
              <div className="space-y-2">
                {/* Channel Header & Polar/Cartesian Switch */}
                <div className="flex items-center justify-between gap-2 border-b border-[#1C1E2A] pb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      style={{ backgroundColor: selectedChannel.color }}
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                    />
                    <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                      {selectedChannel.name}
                    </span>
                  </div>

                  <div className="flex items-center rounded bg-[#07070A] p-0.5 border border-[#1E2130] shrink-0">
                    <button
                      type="button"
                      onClick={() => updatePosition({ mode: 'polar' })}
                      data-tip-title="Coordenadas polares"
                      data-tip="Controla la fuente mediante ángulo horizontal (Azimut), altura (Elevación) y distancia en metros."
                      className={`px-2 py-0.5 text-[10px] font-medium rounded-sm ${
                        selectedChannel.position.mode === 'polar'
                          ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                          : 'text-[#64748B] hover:text-[#F8FAFC]'
                      }`}
                    >
                      Polar
                    </button>
                    <button
                      type="button"
                      onClick={() => updatePosition({ mode: 'cartesian' })}
                      data-tip-title="Coordenadas cartesianas X·Y·Z"
                      data-tip="Controla la fuente mediante un pad 2D y valores exactos en metros sobre los ejes X, Y y Z."
                      className={`px-2 py-0.5 text-[10px] font-medium rounded-sm ${
                        selectedChannel.position.mode === 'cartesian'
                          ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                          : 'text-[#64748B] hover:text-[#F8FAFC]'
                      }`}
                    >
                      X·Y·Z
                    </button>
                  </div>
                </div>

                {/* Quick 3D Instant Positioning Grid (Upper + Lower Hemispheres) */}
                <div className="grid grid-cols-4 gap-1">
                  {[
                    {
                      label: 'Izq',
                      az: -90,
                      el: 0,
                      tip: 'Coloca la pista completamente a la izquierda (-90°, altura 0°).',
                    },
                    {
                      label: 'Frente',
                      az: 0,
                      el: 0,
                      tip: 'Sitúa la pista justo frente al oyente (0°, altura 0°).',
                    },
                    {
                      label: 'Der',
                      az: 90,
                      el: 0,
                      tip: 'Coloca la pista completamente a la derecha (+90°, altura 0°).',
                    },
                    {
                      label: 'Atrás',
                      az: 180,
                      el: 0,
                      tip: 'Coloca la pista detrás de la cabeza (180°, altura 0°).',
                    },
                    {
                      label: 'Arriba',
                      az: 0,
                      el: 65,
                      tip: 'Eleva la pista por encima de la cabeza (+65° en el hemisferio superior).',
                    },
                    {
                      label: 'Abajo',
                      az: 0,
                      el: -75,
                      tip: 'Sitúa la pista directamente debajo del oyente (-75° en el hemisferio inferior).',
                    },
                    {
                      label: 'Frente ab.',
                      az: 0,
                      el: -40,
                      tip: 'Coloca la pista al frente y por debajo de la cabeza (Azimut 0°, Elevación -40°).',
                    },
                    {
                      label: 'Atrás ab.',
                      az: 180,
                      el: -40,
                      tip: 'Coloca la pista detrás y por debajo de la cabeza (Azimut 180°, Elevación -40°).',
                    },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => updatePolar({ azimuth: preset.az, elevation: preset.el }, true)}
                      data-tip-title={`Posición rápida: ${preset.label}`}
                      data-tip={preset.tip}
                      className="rounded border border-[#222533] bg-[#12131B] py-0.5 text-[9.5px] font-medium text-[#CBD5E1] hover:border-[#8B5CF6] hover:text-[#F8FAFC] studio-transition whitespace-nowrap"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {/* Primary Coordinate Input (Polar OR Cartesian Pad + XYZ) */}
                {selectedChannel.position.mode === 'polar' ? (
                  <div className="space-y-1.5">
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between text-[10px]">
                        <label
                          htmlFor="pos-az"
                          onDoubleClick={() => updatePolar({ azimuth: 0 }, true)}
                          className="text-[#9BA6BA] cursor-pointer"
                          title="Doble clic restablece a 0°"
                        >
                          Azimut (°)
                        </label>
                        <input
                          aria-label="Valor numérico de azimut en grados"
                          type="number"
                          min={-180}
                          max={180}
                          step={1}
                          value={selectedChannel.position.azimuth}
                          onChange={(e) =>
                            updatePolar({ azimuth: parseFloat(e.target.value) }, true)
                          }
                          className="w-16 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
                        />
                      </div>
                      <input
                        id="pos-az"
                        type="range"
                        min={-180}
                        max={180}
                        step={1}
                        value={selectedChannel.position.azimuth}
                        onDoubleClick={() => updatePolar({ azimuth: 0 }, true)}
                        onChange={(e) => updatePolar({ azimuth: parseFloat(e.target.value) })}
                        className="studio-slider w-full"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between text-[10px]">
                          <label
                            htmlFor="pos-el"
                            onDoubleClick={() => updatePolar({ elevation: 0 }, true)}
                            className="text-[#9BA6BA] cursor-pointer"
                            title="Doble clic restablece a 0°"
                          >
                            Elevación (°)
                          </label>
                          <input
                            aria-label="Valor numérico de elevación en grados"
                            type="number"
                            min={-90}
                            max={90}
                            step={1}
                            value={selectedChannel.position.elevation}
                            onChange={(e) =>
                              updatePolar({ elevation: parseFloat(e.target.value) }, true)
                            }
                            className="w-12 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
                          />
                        </div>
                        <input
                          id="pos-el"
                          type="range"
                          min={-90}
                          max={90}
                          step={1}
                          value={selectedChannel.position.elevation}
                          onDoubleClick={() => updatePolar({ elevation: 0 }, true)}
                          onChange={(e) => updatePolar({ elevation: parseFloat(e.target.value) })}
                          className="studio-slider w-full"
                        />
                      </div>

                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between text-[10px]">
                          <label
                            htmlFor="pos-dist"
                            onDoubleClick={() => updatePolar({ distance: 2.5 }, true)}
                            className="text-[#9BA6BA] cursor-pointer"
                            title="Doble clic restablece a 2.5 m"
                          >
                            Distancia (m)
                          </label>
                          <input
                            aria-label="Valor numérico de distancia en metros"
                            type="number"
                            min={0.1}
                            max={30}
                            step={0.1}
                            value={selectedChannel.position.distance}
                            onChange={(e) =>
                              updatePolar({ distance: parseFloat(e.target.value) }, true)
                            }
                            className="w-12 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
                          />
                        </div>
                        <input
                          id="pos-dist"
                          type="range"
                          min={0.1}
                          max={30}
                          step={0.1}
                          value={selectedChannel.position.distance}
                          onDoubleClick={() => updatePolar({ distance: 2.5 }, true)}
                          onChange={(e) => updatePolar({ distance: parseFloat(e.target.value) })}
                          className="studio-slider w-full"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <CartesianPad
                      channel={selectedChannel}
                      rangeMeters={zoomRange}
                      onChangeXZ={(x, z, commit) => updateCartesian({ x, z }, commit)}
                      onChangeY={(y, commit) => updateCartesian({ y }, commit)}
                    />
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['x', 'y', 'z'] as const).map((axis) => (
                        <div key={axis} className="space-y-0.5">
                          <label
                            htmlFor={`pos-${axis}`}
                            onDoubleClick={() =>
                              updateCartesian({ [axis]: axis === 'z' ? -2.5 : 0 }, true)
                            }
                            className="block text-[10px] text-[#8F9BB0] cursor-pointer"
                          >
                            {axis.toUpperCase()} (m)
                          </label>
                          <input
                            id={`pos-${axis}`}
                            aria-label={`Coordenada ${axis.toUpperCase()} en metros`}
                            type="number"
                            min={-30}
                            max={30}
                            step={0.1}
                            value={Number(selectedChannel.position[axis].toFixed(2))}
                            onChange={(e) =>
                              updateCartesian({ [axis]: parseFloat(e.target.value) }, true)
                            }
                            className="w-full rounded border border-[#252D3B] bg-[#0B0D11] px-1.5 py-0.5 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Scales: Azimuth Scale (0.2..4) & Distance Scale (0.01..10) */}
                <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-[#202633]">
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <label
                        htmlFor="pos-az-scale"
                        onDoubleClick={() => updatePosition({ azimuthScale: 1 }, true)}
                        className="text-[#9BA6BA] cursor-pointer"
                        title="Doble clic restablece a 1.00"
                      >
                        Esc. azimut
                      </label>
                      <input
                        aria-label="Escala de azimut numérica"
                        type="number"
                        min={0.2}
                        max={4}
                        step={0.05}
                        value={selectedChannel.position.azimuthScale}
                        onChange={(e) =>
                          updatePosition(
                            { azimuthScale: clamp(parseFloat(e.target.value), 0.2, 4) },
                            true,
                          )
                        }
                        className="w-12 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
                      />
                    </div>
                    <input
                      id="pos-az-scale"
                      type="range"
                      min={0.2}
                      max={4}
                      step={0.05}
                      value={selectedChannel.position.azimuthScale}
                      onDoubleClick={() => updatePosition({ azimuthScale: 1 }, true)}
                      onChange={(e) =>
                        updatePosition({ azimuthScale: parseFloat(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <label
                        htmlFor="pos-dist-scale"
                        onDoubleClick={() => updatePosition({ distanceScale: 1 }, true)}
                        className="text-[#9BA6BA] cursor-pointer"
                        title="Doble clic restablece a 1.00"
                      >
                        Esc. dist.
                      </label>
                      <input
                        aria-label="Escala de distancia numérica"
                        type="number"
                        min={0.01}
                        max={10}
                        step={0.05}
                        value={selectedChannel.position.distanceScale}
                        onChange={(e) =>
                          updatePosition(
                            { distanceScale: clamp(parseFloat(e.target.value), 0.01, 10) },
                            true,
                          )
                        }
                        className="w-12 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
                      />
                    </div>
                    <input
                      id="pos-dist-scale"
                      type="range"
                      min={0.01}
                      max={10}
                      step={0.05}
                      value={selectedChannel.position.distanceScale}
                      onDoubleClick={() => updatePosition({ distanceScale: 1 }, true)}
                      onChange={(e) =>
                        updatePosition({ distanceScale: parseFloat(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                </div>

                {/* Direct Gain (-96..+24 dB) & Occlusion (0..1) */}
                <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-[#202633]">
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <label
                        htmlFor="pos-direct-gain"
                        onDoubleClick={() => updatePosition({ directGainDb: 0 }, true)}
                        className="text-[#9BA6BA] cursor-pointer truncate"
                        title="Ganancia directa en dB (doble clic: 0 dB)"
                      >
                        Gan. directa
                      </label>
                      <input
                        aria-label="Ganancia directa en dB"
                        type="number"
                        min={-96}
                        max={24}
                        step={0.5}
                        value={selectedChannel.position.directGainDb}
                        onChange={(e) =>
                          updatePosition(
                            { directGainDb: clamp(parseFloat(e.target.value), -96, 24) },
                            true,
                          )
                        }
                        className="w-12 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
                      />
                    </div>
                    <input
                      id="pos-direct-gain"
                      type="range"
                      min={-96}
                      max={24}
                      step={0.5}
                      value={selectedChannel.position.directGainDb}
                      onDoubleClick={() => updatePosition({ directGainDb: 0 }, true)}
                      onChange={(e) =>
                        updatePosition({ directGainDb: parseFloat(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <label
                        htmlFor="pos-occlusion"
                        onDoubleClick={() => updatePosition({ occlusion: 0 }, true)}
                        className="text-[#9BA6BA] cursor-pointer truncate"
                        title={
                          occlusionInfo
                            ? `Oclusión · Corte ${occlusionInfo.cutoffHz >= 1000 ? `${(occlusionInfo.cutoffHz / 1000).toFixed(1)}kHz` : `${occlusionInfo.cutoffHz}Hz`} (doble clic: 0)`
                            : 'Oclusión'
                        }
                      >
                        Oclusión{' '}
                        {occlusionInfo && (
                          <span className="font-mono text-[9px] text-[#6F7C92]">
                            {occlusionInfo.cutoffHz >= 1000
                              ? `${(occlusionInfo.cutoffHz / 1000).toFixed(0)}k`
                              : `${occlusionInfo.cutoffHz}`}
                          </span>
                        )}
                      </label>
                      <input
                        aria-label="Oclusión entre 0 y 1"
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={selectedChannel.position.occlusion}
                        onChange={(e) =>
                          updatePosition(
                            { occlusion: clamp(parseFloat(e.target.value), 0, 1) },
                            true,
                          )
                        }
                        className="w-12 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
                      />
                    </div>
                    <input
                      id="pos-occlusion"
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={selectedChannel.position.occlusion}
                      onDoubleClick={() => updatePosition({ occlusion: 0 }, true)}
                      onChange={(e) =>
                        updatePosition({ occlusion: parseFloat(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                </div>

                {/* Stereo Width (L & R points — disabled on Mono channels) */}
                <div className="space-y-1.5 pt-1.5 border-t border-[#202633]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#E6EAF2]">
                      Anchura estéreo (L / R)
                    </span>

                    {selectedChannel.isStereo ? (
                      <button
                        type="button"
                        aria-pressed={selectedChannel.position.stereoLinked}
                        data-tip-title={
                          selectedChannel.position.stereoLinked
                            ? 'Estéreo en espejo'
                            : 'Estéreo independiente'
                        }
                        data-tip="Alterna entre abrir los puntos L y R de forma simétrica o posicionar cada canal estéreo por separado en el espacio 3D."
                        onClick={() =>
                          updatePosition(
                            { stereoLinked: !selectedChannel.position.stereoLinked },
                            true,
                          )
                        }
                        className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium studio-transition ${
                          selectedChannel.position.stereoLinked
                            ? 'border-[#4BB2D0]/60 bg-[#4BB2D0]/15 text-[#7CD2EB]'
                            : 'border-[#E69B3A]/60 bg-[#E69B3A]/15 text-[#F4C47C]'
                        }`}
                      >
                        {selectedChannel.position.stereoLinked ? (
                          <>
                            <Link2 className="w-3 h-3" aria-hidden="true" />
                            <span>Espejo</span>
                          </>
                        ) : (
                          <>
                            <Unlink2 className="w-3 h-3" aria-hidden="true" />
                            <span>Independiente</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <span className="text-[10px] text-[#7C889E]">Desactivada en mono</span>
                    )}
                  </div>

                  {selectedChannel.isStereo && selectedChannel.position.stereoLinked && (
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between text-[10px]">
                        <label
                          htmlFor="pos-stereo-width"
                          onDoubleClick={() => updatePosition({ stereoWidth: 45 }, true)}
                          className="text-[#9BA6BA] cursor-pointer"
                        >
                          Apertura (°)
                        </label>
                        <input
                          aria-label="Anchura estéreo en grados"
                          type="number"
                          min={0}
                          max={180}
                          step={1}
                          value={selectedChannel.position.stereoWidth}
                          onChange={(e) => {
                            const w = clamp(parseFloat(e.target.value), 0, 180);
                            updatePosition(
                              {
                                stereoWidth: w,
                                stereoLeftOffset: { azimuth: -w / 2, elevation: 0 },
                                stereoRightOffset: { azimuth: w / 2, elevation: 0 },
                              },
                              true,
                            );
                          }}
                          className="w-12 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
                        />
                      </div>
                      <input
                        id="pos-stereo-width"
                        type="range"
                        min={0}
                        max={180}
                        step={1}
                        value={selectedChannel.position.stereoWidth}
                        onDoubleClick={() => updatePosition({ stereoWidth: 45 }, true)}
                        onChange={(e) => {
                          const w = parseFloat(e.target.value);
                          updatePosition({
                            stereoWidth: w,
                            stereoLeftOffset: { azimuth: -w / 2, elevation: 0 },
                            stereoRightOffset: { azimuth: w / 2, elevation: 0 },
                          });
                        }}
                        className="studio-slider w-full"
                      />
                    </div>
                  )}

                  {selectedChannel.isStereo && !selectedChannel.position.stereoLinked && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="space-y-0.5 rounded border border-[#212A38] bg-[#0D1016] p-1.5">
                        <span className="text-[10px] font-semibold text-[#4BB2D0]">Punto L</span>
                        <div className="flex items-center justify-between text-[10px] text-[#8F9BB0]">
                          <span>Az</span>
                          <span className="font-mono tabular-nums text-[#E6EAF2]">
                            {selectedChannel.position.stereoLeftOffset.azimuth.toFixed(0)}°
                          </span>
                        </div>
                        <input
                          aria-label="Azimut punto izquierdo L"
                          type="range"
                          min={-180}
                          max={180}
                          step={1}
                          value={selectedChannel.position.stereoLeftOffset.azimuth}
                          onDoubleClick={() =>
                            updatePosition(
                              {
                                stereoLeftOffset: {
                                  ...selectedChannel.position.stereoLeftOffset,
                                  azimuth: -30,
                                },
                              },
                              true,
                            )
                          }
                          onChange={(e) =>
                            updatePosition({
                              stereoLeftOffset: {
                                ...selectedChannel.position.stereoLeftOffset,
                                azimuth: parseFloat(e.target.value),
                              },
                            })
                          }
                          className="studio-slider w-full"
                        />
                        <div className="flex items-center justify-between text-[10px] text-[#8F9BB0]">
                          <span>El</span>
                          <span className="font-mono tabular-nums text-[#E6EAF2]">
                            {selectedChannel.position.stereoLeftOffset.elevation.toFixed(0)}°
                          </span>
                        </div>
                        <input
                          aria-label="Elevación punto izquierdo L"
                          type="range"
                          min={-90}
                          max={90}
                          step={1}
                          value={selectedChannel.position.stereoLeftOffset.elevation}
                          onDoubleClick={() =>
                            updatePosition(
                              {
                                stereoLeftOffset: {
                                  ...selectedChannel.position.stereoLeftOffset,
                                  elevation: 0,
                                },
                              },
                              true,
                            )
                          }
                          onChange={(e) =>
                            updatePosition({
                              stereoLeftOffset: {
                                ...selectedChannel.position.stereoLeftOffset,
                                elevation: parseFloat(e.target.value),
                              },
                            })
                          }
                          className="studio-slider w-full"
                        />
                      </div>

                      <div className="space-y-0.5 rounded border border-[#212A38] bg-[#0D1016] p-1.5">
                        <span className="text-[10px] font-semibold text-[#E69B3A]">Punto R</span>
                        <div className="flex items-center justify-between text-[10px] text-[#8F9BB0]">
                          <span>Az</span>
                          <span className="font-mono tabular-nums text-[#E6EAF2]">
                            {selectedChannel.position.stereoRightOffset.azimuth.toFixed(0)}°
                          </span>
                        </div>
                        <input
                          aria-label="Azimut punto derecho R"
                          type="range"
                          min={-180}
                          max={180}
                          step={1}
                          value={selectedChannel.position.stereoRightOffset.azimuth}
                          onDoubleClick={() =>
                            updatePosition(
                              {
                                stereoRightOffset: {
                                  ...selectedChannel.position.stereoRightOffset,
                                  azimuth: 30,
                                },
                              },
                              true,
                            )
                          }
                          onChange={(e) =>
                            updatePosition({
                              stereoRightOffset: {
                                ...selectedChannel.position.stereoRightOffset,
                                azimuth: parseFloat(e.target.value),
                              },
                            })
                          }
                          className="studio-slider w-full"
                        />
                        <div className="flex items-center justify-between text-[10px] text-[#8F9BB0]">
                          <span>El</span>
                          <span className="font-mono tabular-nums text-[#E6EAF2]">
                            {selectedChannel.position.stereoRightOffset.elevation.toFixed(0)}°
                          </span>
                        </div>
                        <input
                          aria-label="Elevación punto derecho R"
                          type="range"
                          min={-90}
                          max={90}
                          step={1}
                          value={selectedChannel.position.stereoRightOffset.elevation}
                          onDoubleClick={() =>
                            updatePosition(
                              {
                                stereoRightOffset: {
                                  ...selectedChannel.position.stereoRightOffset,
                                  elevation: 0,
                                },
                              },
                              true,
                            )
                          }
                          onChange={(e) =>
                            updatePosition({
                              stereoRightOffset: {
                                ...selectedChannel.position.stereoRightOffset,
                                elevation: parseFloat(e.target.value),
                              },
                            })
                          }
                          className="studio-slider w-full"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Listener Head Rotation (Yaw, Pitch, Roll) */}
                <div className="space-y-1.5 pt-1.5 border-t border-[#202633]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#E6EAF2]">
                      Rotación de cabeza
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateHeadRotation({ yaw: 0, pitch: 0, roll: 0 }, true)}
                      data-tip-title="Centrar rotación de cabeza"
                      data-tip="Restablece guiñada, cabeceo y alabeo de la cabeza binaural HRTF a 0° mirando al frente."
                      className="flex items-center gap-1 text-[10px] text-[#8F9BB0] hover:text-[#E6EAF2] studio-transition"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>Centrar</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { key: 'yaw', label: 'Guiñada', min: -180, max: 180 },
                        { key: 'pitch', label: 'Cabeceo', min: -90, max: 90 },
                        { key: 'roll', label: 'Alabeo', min: -90, max: 90 },
                      ] as const
                    ).map((axis) => (
                      <div key={axis.key} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[10px]">
                          <label
                            htmlFor={`head-${axis.key}`}
                            onDoubleClick={() => onUpdateHeadRotation({ [axis.key]: 0 }, true)}
                            className="text-[#8F9BB0] cursor-pointer"
                          >
                            {axis.label}
                          </label>
                          <span className="font-mono tabular-nums text-[#E6EAF2]">
                            {headRotation[axis.key]}°
                          </span>
                        </div>
                        <input
                          id={`head-${axis.key}`}
                          type="range"
                          min={axis.min}
                          max={axis.max}
                          step={1}
                          value={headRotation[axis.key]}
                          onDoubleClick={() => onUpdateHeadRotation({ [axis.key]: 0 }, true)}
                          onChange={(e) =>
                            onUpdateHeadRotation({ [axis.key]: parseFloat(e.target.value) })
                          }
                          className="studio-slider w-full"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === 'reflections' && (
          <ReflectionsPanel
            reflections={reflections}
            selectedChannel={selectedChannel}
            onUpdateReflections={onUpdateReflections}
          />
        )}

        {activeTab === 'reverb' && (
          <ReverbPanel
            reverb={reverb}
            onUpdateReverb={onUpdateReverb}
            onToggleFavoriteRoom={onToggleFavoriteRoom}
          />
        )}

        {activeTab === 'master' && (
          <div className="space-y-3.5">
            <div className="flex items-stretch gap-3">
              {/* Left side: Master controls */}
              <div className="flex-1 space-y-3 min-w-0">
                {/* Output Mode Selector */}
                <div className="space-y-1">
                  <label htmlFor="master-output-mode" className="block text-[11px] text-[#94A3B8]">
                    Salida espacial
                  </label>
                  <select
                    id="master-output-mode"
                    value={master.outputMode}
                    onChange={(e) =>
                      onUpdateMaster(
                        { outputMode: e.target.value as MasterState['outputMode'] },
                        true,
                      )
                    }
                    data-tip-title="Formato de salida espacial"
                    data-tip="Elige Binaural HRTF para auriculares, Estéreo, arreglos multicanal VBAP (5.1 a 9.1.6 Atmos) o Ambisonics ACN/SN3D."
                    className="w-full rounded border border-[#262938] bg-[#07070A] px-2 py-1.5 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                  >
                    <option value="binaural">Binaural (HRTF)</option>
                    <option value="stereo">Estéreo (2.0)</option>
                    <option value="5.1">Surround 5.1 (VBAP)</option>
                    <option value="7.1">Surround 7.1 (VBAP)</option>
                    <option value="7.1.4">Dolby Atmos 7.1.4</option>
                    <option value="9.1.6">Dolby Atmos 9.1.6</option>
                    <option value="ambisonics">Ambisonics ACN/SN3D</option>
                  </select>
                </div>

                {multichannelSelected && maxOutputChannels <= 2 && (
                  <div className="flex items-start gap-2 rounded border border-[#8B5CF6]/40 bg-[#8B5CF6]/10 p-2 text-[11px] text-[#CBD5E1]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#A78BFA]" aria-hidden="true" />
                    <span>
                      Tu equipo tiene {maxOutputChannels} salidas. Se monitoriza en binaural; al exportar WAV saldrá en {master.outputMode}.
                    </span>
                  </div>
                )}

                {master.outputMode === 'ambisonics' && (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#94A3B8]">Orden Ambisonics</span>
                    <div className="flex gap-1">
                      {([1, 2, 3] as const).map((ord) => (
                        <button
                          key={ord}
                          type="button"
                          onClick={() => onUpdateMaster({ ambisonicsOrder: ord }, true)}
                          data-tip-title={`Ambisonics Orden ${ord}`}
                          data-tip={`Configura el campo esférico ACN/SN3D en orden ${ord} (${(ord + 1) * (ord + 1)} canales).`}
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                            master.ambisonicsOrder === ord
                              ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                              : 'border-[#262938] bg-[#13141C] text-[#94A3B8]'
                          }`}
                        >
                          O{ord}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {['5.1', '7.1', '7.1.4', '9.1.6'].includes(master.outputMode) && (
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="text-[#94A3B8]">Nivel LFE</span>
                      <span className="font-mono text-[#F8FAFC]">
                        {master.lfeDb > 0 ? `+${master.lfeDb}` : master.lfeDb} dB
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-24}
                      max={12}
                      step={0.5}
                      value={master.lfeDb}
                      onChange={(e) => onUpdateMaster({ lfeDb: parseFloat(e.target.value) }, false)}
                      className="studio-slider w-full"
                    />
                  </div>
                )}

                {/* Master Gain */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="master-gain"
                      onDoubleClick={() => onUpdateMaster({ gainDb: 0 }, true)}
                      className="text-[#94A3B8] cursor-pointer"
                    >
                      Ganancia
                    </label>
                    <span className="font-mono tabular-nums text-[#F8FAFC]">
                      {formatDb(master.gainDb)}
                    </span>
                  </div>
                  <input
                    id="master-gain"
                    type="range"
                    min={-96}
                    max={24}
                    step={0.5}
                    value={master.gainDb}
                    onDoubleClick={() => onUpdateMaster({ gainDb: 0 }, true)}
                    onChange={(e) =>
                      onUpdateMaster({ gainDb: parseFloat(e.target.value) }, false)
                    }
                    className="studio-slider w-full"
                    data-tip-title="Ganancia maestra"
                    data-tip="Controla el volumen general de salida. Haz doble clic para volver a 0.0 dB."
                  />
                </div>

                {/* Binaural Clarity (0..100, ONLY active in Binaural mode) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="master-clarity"
                      onDoubleClick={() => isBinaural && onUpdateMaster({ clarity: 50 }, true)}
                      className={`${isBinaural ? 'text-[#94A3B8] cursor-pointer' : 'text-[#475569]'}`}
                    >
                      Claridad binaural
                    </label>
                    <input
                      aria-label="Claridad binaural de 0 a 100"
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      disabled={!isBinaural}
                      value={master.clarity}
                      onChange={(e) =>
                        onUpdateMaster({ clarity: clamp(parseFloat(e.target.value), 0, 100) }, true)
                      }
                      className="w-14 rounded border border-[#222533] bg-[#07070A] px-1.5 py-0.5 text-right font-mono text-[11px] tabular-nums text-[#F8FAFC] disabled:opacity-40"
                    />
                  </div>
                  <input
                    id="master-clarity"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    disabled={!isBinaural}
                    value={master.clarity}
                    onDoubleClick={() => isBinaural && onUpdateMaster({ clarity: 50 }, true)}
                    onChange={(e) =>
                      onUpdateMaster({ clarity: parseFloat(e.target.value) }, false)
                    }
                    data-tip-title="Claridad binaural"
                    data-tip="Compensa el color tonal de los filtros HRTF para devolver definición y aire a voces e instrumentos."
                    className="studio-slider w-full disabled:opacity-40"
                  />
                  {!isBinaural && (
                    <span className="block text-[10px] text-[#64748B]">
                      Disponible solo en salida binaural (HRTF).
                    </span>
                  )}
                </div>

                {/* Processing toggles: Bass Boost, Performance Mode, Limiter, Bypass */}
                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <button
                    type="button"
                    aria-pressed={master.bassBoost}
                    onClick={() => onUpdateMaster({ bassBoost: !master.bassBoost }, true)}
                    data-tip-title="Realce de graves"
                    data-tip="Añade un filtro de cuerpo en subgraves (+4.5 dB bajo 110 Hz) en la salida maestra."
                    className={`rounded border py-1.5 px-1 text-[10px] font-medium studio-transition whitespace-nowrap ${
                      master.bassBoost
                        ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                        : 'border-[#222533] bg-[#12131B] text-[#94A3B8]'
                    }`}
                  >
                    Realce graves
                  </button>
                  <button
                    type="button"
                    aria-pressed={master.performanceMode}
                    data-tip-title="Modo rendimiento"
                    data-tip="Fija las fuentes en modo ligero (equalpower) para reducir el consumo de CPU en proyectos muy grandes."
                    onClick={() =>
                      onUpdateMaster({ performanceMode: !master.performanceMode }, true)
                    }
                    className={`rounded border py-1.5 px-1 text-[10px] font-medium studio-transition whitespace-nowrap ${
                      master.performanceMode
                        ? 'border-[#F8FAFC] bg-[#F8FAFC]/15 text-[#F8FAFC]'
                        : 'border-[#222533] bg-[#12131B] text-[#94A3B8]'
                    }`}
                  >
                    Rendimiento
                  </button>
                  <button
                    type="button"
                    aria-pressed={master.limiterEnabled}
                    data-tip-title="Limitador de protección"
                    data-tip="Evita distorsión y recortes digitales por encima de 0 dBFS en la salida final."
                    onClick={() =>
                      onUpdateMaster({ limiterEnabled: !master.limiterEnabled }, true)
                    }
                    className={`rounded border py-1.5 px-1 text-[10px] font-medium studio-transition whitespace-nowrap ${
                      master.limiterEnabled
                        ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                        : 'border-[#222533] bg-[#12131B] text-[#94A3B8]'
                    }`}
                  >
                    Limitador
                  </button>
                  <button
                    type="button"
                    aria-pressed={master.bypass}
                    data-tip-title="Bypass maestro"
                    data-tip="Omite el procesamiento maestro para comparar la mezcla sin procesar con la versión masterizada."
                    onClick={() => onUpdateMaster({ bypass: !master.bypass }, true)}
                    className={`rounded border py-1.5 px-1 text-[10px] font-medium studio-transition whitespace-nowrap ${
                      master.bypass
                        ? 'border-[#E11D48] bg-[#E11D48]/20 text-[#FB7185]'
                        : 'border-[#222533] bg-[#12131B] text-[#94A3B8]'
                    }`}
                  >
                    Bypass
                  </button>
                </div>
              </div>

              {/* Right side: Precision AudioWorklet Stereo Meter */}
              <div className="flex flex-col items-center justify-between rounded border border-[#1E2130] bg-[#07070A] px-2.5 py-2 shrink-0">
                <LiveMeter
                  orientation="vertical"
                  isActive={isPlaying || lrTesting}
                  showNumeric
                  className="h-[206px]"
                />
              </div>
            </div>

            {/* Stereo / Binaural Left-Right Test */}
            <button
              type="button"
              onClick={onPlayLRTest}
              data-tip-title="Comprobar orientación I / D"
              data-tip="Envía un pulso a la izquierda y luego a la derecha en HRTF para confirmar que tus auriculares están bien colocados."
              className={`flex w-full items-center justify-center gap-2 rounded border py-2 text-xs font-medium studio-transition ${
                lrTesting
                  ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                  : 'border-[#262938] bg-[#13141C] text-[#F8FAFC] hover:border-[#8B5CF6]'
              }`}
            >
              <Headphones className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {lrTesting
                  ? 'Probando HRTF Izq (-90°) → Der (+90°)'
                  : 'Probar Izquierda / Derecha (HRTF)'}
              </span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
