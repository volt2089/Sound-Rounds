import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioChannel, ChannelPosition, UnmaskingConfig } from '../types/orbita';
import { audioEngine } from '../audio/AudioEngine';
import { clamp, polarToCartesian } from '../audio/dspMath';
import {
  UNMASKING_CENTERS_HZ,
  computeFrequencyCollisions,
  FrequencyCollision,
} from '../audio/spectralDsp';

interface VisualMixerProps {
  channels: AudioChannel[];
  selectedChannelId: string | null;
  unmasking: UnmaskingConfig;
  isPlaying: boolean;
  onSelectChannel: (id: string) => void;
  onUpdateChannelVolume: (id: string, volumeDb: number) => void;
  onUpdateChannelPan: (id: string, pan: number) => void;
  onUpdateChannelPosition: (id: string, position: ChannelPosition) => void;
  onUpdateUnmasking: (next: UnmaskingConfig) => void;
}

const MIN_DB = -36;
const MAX_DB = 12;

function dbToYNorm(db: number): number {
  return 1 - (clamp(db, MIN_DB, MAX_DB) - MIN_DB) / (MAX_DB - MIN_DB);
}

function yNormToDb(yNorm: number): number {
  return Number((MIN_DB + clamp(1 - yNorm, 0, 1) * (MAX_DB - MIN_DB)).toFixed(1));
}

function panToXNorm(pan: number): number {
  return (clamp(pan, -1, 1) + 1) * 0.5;
}

function xNormToPan(xNorm: number): number {
  return Number((clamp(xNorm, 0, 1) * 2 - 1).toFixed(2));
}

export const VisualMixer: React.FC<VisualMixerProps> = ({
  channels,
  selectedChannelId,
  unmasking,
  isPlaying,
  onSelectChannel,
  onUpdateChannelVolume,
  onUpdateChannelPan,
  onUpdateChannelPosition,
  onUpdateUnmasking,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<{
    channelId: string;
    mode: 'move' | 'width';
    startX: number;
    startWidth: number;
  } | null>(null);
  const [collisions, setCollisions] = useState<FrequencyCollision[]>(
    UNMASKING_CENTERS_HZ.map((freqHz) => ({ freqHz, severity: 0, suggestedCutDb: 0 })),
  );

  // Live IPC collision polling
  useEffect(() => {
    let raf = 0;
    let lastTick = 0;
    const tick = (now: number) => {
      if (now - lastTick > 75) {
        lastTick = now;
        if (unmasking.priorityChannelId && unmasking.targetChannelId && isPlaying) {
          const prio = audioEngine.getChannelSpectrumDb(unmasking.priorityChannelId);
          const targ = audioEngine.getChannelSpectrumDb(unmasking.targetChannelId);
          setCollisions(
            computeFrequencyCollisions(
              prio,
              targ,
              audioEngine.getSampleRate(),
              unmasking.amount,
              unmasking.rangeDb,
            ),
          );
        } else {
          setCollisions(
            UNMASKING_CENTERS_HZ.map((freqHz) => ({ freqHz, severity: 0, suggestedCutDb: 0 })),
          );
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [unmasking, isPlaying]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !stageRef.current) return;
    const ch = channels.find((c) => c.id === dragging.channelId);
    if (!ch) return;

    const rect = stageRef.current.getBoundingClientRect();
    if (dragging.mode === 'move') {
      const padX = 48;
      const padY = 34;
      const xNorm = clamp((e.clientX - rect.left - padX) / Math.max(1, rect.width - padX * 2), 0, 1);
      const yNorm = clamp((e.clientY - rect.top - padY) / Math.max(1, rect.height - padY * 2), 0, 1);
      const nextPan = xNormToPan(xNorm);
      const nextDb = yNormToDb(yNorm);

      onUpdateChannelVolume(ch.id, nextDb);
      onUpdateChannelPan(ch.id, nextPan);

      // Sync horizontal pan cleanly with 3D azimuth (-90°..+90°) so spatial & visual mix agree
      const nextAz = Number((nextPan * 90).toFixed(1));
      const cart = polarToCartesian(nextAz, ch.position.elevation, ch.position.distance);
      onUpdateChannelPosition(ch.id, {
        ...ch.position,
        azimuth: nextAz,
        x: Number(cart.x.toFixed(2)),
        y: Number(cart.y.toFixed(2)),
        z: Number(cart.z.toFixed(2)),
      });
    } else if (dragging.mode === 'width') {
      const deltaPx = e.clientX - dragging.startX;
      const nextWidth = Math.round(clamp(dragging.startWidth + deltaPx * 1.1, 0, 180));
      onUpdateChannelPosition(ch.id, {
        ...ch.position,
        stereoWidth: nextWidth,
      });
    }
  };

  const handlePointerUp = () => {
    setDragging(null);
  };

  const priorityChannel = useMemo(
    () => channels.find((c) => c.id === unmasking.priorityChannelId) ?? null,
    [channels, unmasking.priorityChannelId],
  );
  const targetChannel = useMemo(
    () => channels.find((c) => c.id === unmasking.targetChannelId) ?? null,
    [channels, unmasking.targetChannelId],
  );

  const dbLines = [6, 0, -6, -12, -24];

  return (
    <div className="flex h-full w-full flex-col bg-[#07070A] select-none overflow-hidden">
      {/* Main 2D Visual Mixer Stage */}
      <div
        ref={stageRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        className="relative flex-1 min-h-0 vb-grid-bg overflow-hidden"
        data-testid="visual-mixer-stage"
      >
        {/* Subtle studio axes & dB reference lines */}
        <svg className="pointer-events-none absolute inset-0 h-full w-full">
          {/* Center Pan Line */}
          <line
            x1="50%"
            y1="24"
            x2="50%"
            y2="100%"
            stroke="rgba(255,255,255,0.12)"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          {dbLines.map((db) => {
            const pct = 8 + dbToYNorm(db) * 84;
            return (
              <g key={db}>
                <line
                  x1="36"
                  y1={`${pct}%`}
                  x2="100%"
                  y2={`${pct}%`}
                  stroke={db === 0 ? 'rgba(139,92,246,0.28)' : 'rgba(255,255,255,0.06)'}
                  strokeWidth="1"
                />
                <text
                  x="10"
                  y={`${pct}%`}
                  dy="3"
                  fill={db === 0 ? '#A78BFA' : '#64748B'}
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {db > 0 ? `+${db}` : db}
                </text>
              </g>
            );
          })}

          {/* IPC Link Line between priority and target tracks */}
          {unmasking.enabled && priorityChannel && targetChannel && priorityChannel.id !== targetChannel.id && (
            <line
              x1={`${8 + panToXNorm(priorityChannel.pan) * 84}%`}
              y1={`${8 + dbToYNorm(priorityChannel.volumeDb) * 84}%`}
              x2={`${8 + panToXNorm(targetChannel.pan) * 84}%`}
              y2={`${8 + dbToYNorm(targetChannel.volumeDb) * 84}%`}
              stroke="#E11D48"
              strokeWidth="1.5"
              strokeDasharray="5 4"
              opacity="0.7"
            />
          )}
        </svg>

        {/* Minimal axis corner labels */}
        <div className="pointer-events-none absolute top-2.5 left-12 right-6 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[#64748B]">
          <span>Izquierda (I)</span>
          <span className="text-[#94A3B8]">Centro · Volumen (Y) / Paneo (X) / Anchura (Radio)</span>
          <span>Derecha (D)</span>
        </div>

        {/* Channel Nodes */}
        {channels.map((ch) => {
          const isSelected = ch.id === selectedChannelId;
          const xPct = 8 + panToXNorm(ch.pan) * 84;
          const yPct = 8 + dbToYNorm(ch.volumeDb) * 84;
          const widthFrac = ch.isStereo ? clamp(ch.position.stereoWidth / 180, 0, 1) : 0;
          const wingHalfPx = Math.max(60, 52 + widthFrac * 44);
          const isPrio = unmasking.enabled && unmasking.priorityChannelId === ch.id;
          const isTarget = unmasking.enabled && unmasking.targetChannelId === ch.id;

          return (
            <div
              key={ch.id}
              style={{ left: `${xPct}%`, top: `${yPct}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2"
            >
              {/* Stereo Width Halo & Wing Handles */}
              <div
                style={{
                  width: `${wingHalfPx * 2}px`,
                  height: `${Math.max(36, 26 + widthFrac * 20)}px`,
                  borderColor: isSelected ? ch.color : `${ch.color}66`,
                  backgroundColor: isSelected ? `${ch.color}18` : `${ch.color}0C`,
                }}
                className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border transition-[width,height] duration-75"
              />

              {/* Draggable Main Track Node */}
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                  onSelectChannel(ch.id);
                  setDragging({
                    channelId: ch.id,
                    mode: 'move',
                    startX: e.clientX,
                    startWidth: ch.position.stereoWidth,
                  });
                }}
                data-tip-title={`Nodo de mezcla: ${ch.name}`}
                data-tip="Arrastra arriba o abajo para ajustar el volumen y hacia izquierda o derecha para mover el paneo. También sincroniza la posición 3D."
                style={{
                  borderColor: isSelected ? '#F8FAFC' : ch.color,
                  backgroundColor: ch.mute ? '#13141C' : '#0D0E13',
                }}
                className={`relative z-10 flex h-11 min-w-11 items-center justify-center rounded-full border-2 px-2.5 text-[11px] font-medium transition-transform cursor-grab active:cursor-grabbing ${
                  isSelected ? 'scale-105 text-[#F8FAFC] shadow-[0_0_20px_rgba(139,92,246,0.28)]' : 'text-[#CBD5E1] hover:scale-105'
                } ${ch.mute ? 'opacity-45' : ''}`}
              >
                <span
                  className="mr-1.5 inline-block h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: ch.color }}
                />
                <span className="max-w-[78px] truncate">{ch.name}</span>
              </button>

              {/* Stereo Width Right Wing Handle (selected stereo channel) */}
              {isSelected && ch.isStereo && (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragging({
                      channelId: ch.id,
                      mode: 'width',
                      startX: e.clientX,
                      startWidth: ch.position.stereoWidth,
                    });
                  }}
                  style={{ left: `calc(50% + ${wingHalfPx}px)` }}
                  data-tip-title="Anchura estéreo"
                  data-tip="Arrastra este tirador hacia afuera o adentro para ensanchar o estrechar la imagen estéreo de la pista seleccionada."
                  className="absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 h-4 w-4 rounded-full border border-[#F8FAFC] bg-[#8B5CF6] cursor-ew-resize hover:scale-110 transition-transform"
                  aria-label="Ajustar anchura estéreo"
                />
              )}

              {/* Subtle readout below node */}
              <div className="pointer-events-none absolute left-1/2 top-full mt-1.5 -translate-x-1/2 whitespace-nowrap text-center font-mono text-[9.5px] text-[#94A3B8]">
                <span>{ch.volumeDb > 0 ? `+${ch.volumeDb.toFixed(1)}` : ch.volumeDb.toFixed(1)} dB</span>
                <span className="mx-1 text-[#475569]">·</span>
                <span>
                  {Math.abs(ch.pan) < 0.03
                    ? 'C'
                    : ch.pan < 0
                      ? `${Math.round(Math.abs(ch.pan) * 100)}I`
                      : `${Math.round(ch.pan * 100)}D`}
                </span>
                {isPrio && <span className="ml-1 text-[#A78BFA]">[Prio]</span>}
                {isTarget && <span className="ml-1 text-[#FB7185]">[IPC]</span>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom IPC Smart Unmasking Strip */}
      <div className="shrink-0 border-t border-[#1D1F2C] bg-[#0D0E13] px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onUpdateUnmasking({ ...unmasking, enabled: !unmasking.enabled })}
            data-tip-title="Desenmascaramiento inteligente (IPC)"
            data-tip="Analiza dos pistas a la vez y atenúa dinámicamente las frecuencias que chocan en la pista secundaria cuando entra la pista prioritaria."
            className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
              unmasking.enabled
                ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F8FAFC]'
                : 'bg-[#13141C] border-[#262938] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Desenmascarar IPC: {unmasking.enabled ? 'Activo' : 'Inactivo'}
          </button>

          <label className="flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
            <span>Prioridad</span>
            <select
              value={unmasking.priorityChannelId ?? ''}
              onChange={(e) =>
                onUpdateUnmasking({ ...unmasking, priorityChannelId: e.target.value || null })
              }
              data-tip-title="Pista prioritaria"
              data-tip="Pista principal (por ejemplo, la voz) que abrirá espacio automáticamente en la mezcla cuando suene."
              className="rounded border border-[#262938] bg-[#13141C] px-2 py-1 text-[11px] text-[#F8FAFC] outline-none focus:border-[#8B5CF6]"
            >
              <option value="">Ninguna</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
            <span>Atenuar</span>
            <select
              value={unmasking.targetChannelId ?? ''}
              onChange={(e) =>
                onUpdateUnmasking({ ...unmasking, targetChannelId: e.target.value || null })
              }
              data-tip-title="Pista objetivo a desenmascarar"
              data-tip="Pista secundaria que cederá dinámicamente las frecuencias en conflicto para que la pista prioritaria destaque."
              className="rounded border border-[#262938] bg-[#13141C] px-2 py-1 text-[11px] text-[#F8FAFC] outline-none focus:border-[#E11D48]"
            >
              <option value="">Ninguna</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
            <span>Intensidad</span>
            <input
              type="range"
              min={0}
              max={100}
              value={unmasking.amount}
              onChange={(e) =>
                onUpdateUnmasking({ ...unmasking, amount: Number(e.target.value) })
              }
              data-tip-title="Intensidad de desenmascaramiento"
              data-tip="Controla cuánta reducción dinámica se aplica a las frecuencias que chocan entre ambas pistas."
              className="studio-slider w-20"
            />
            <span className="font-mono text-[10px] text-[#F8FAFC] w-8 text-right">
              {unmasking.amount}%
            </span>
          </label>
        </div>

        {/* Live 6-band collision indicator */}
        <div className="flex items-center gap-1.5" data-tip-title="Detector de colisiones" data-tip="Muestra en rojo las bandas de frecuencia donde chocan la pista prioritaria y la objetivo.">
          <span className="text-[10px] font-mono text-[#64748B] mr-1">Choques</span>
          {collisions.map((c) => (
            <div key={c.freqHz} className="flex flex-col items-center gap-0.5">
              <div className="h-4 w-5 rounded-sm bg-[#13141C] border border-[#222533] overflow-hidden flex items-end">
                <div
                  className="w-full bg-[#E11D48] transition-all duration-75"
                  style={{ height: `${Math.round(c.severity * 100)}%` }}
                />
              </div>
              <span className="font-mono text-[8.5px] text-[#64748B]">
                {c.freqHz >= 1000 ? `${(c.freqHz / 1000).toFixed(1)}k` : c.freqHz}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
