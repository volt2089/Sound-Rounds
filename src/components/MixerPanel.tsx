import React from 'react';
import {
  ActiveGroupId,
  AudioChannel,
  GroupBus,
  MasterState,
  SendBus,
} from '../types/orbita';
import { formatDb } from '../audio/dspMath';
import { LiveMeter } from './LiveMeter';

interface MixerPanelProps {
  channels: AudioChannel[];
  groups: Record<ActiveGroupId, GroupBus>;
  sends: Record<'sendA' | 'sendB', SendBus>;
  master: MasterState;
  selectedChannelId: string | null;
  isPlaying: boolean;
  lrTesting: boolean;
  onSelectChannel: (id: string) => void;
  onUpdateChannel: (id: string, patch: Partial<AudioChannel>, recordHistory?: boolean) => void;
  onUpdateGroup: (id: ActiveGroupId, patch: Partial<GroupBus>, recordHistory?: boolean) => void;
  onUpdateSend: (id: 'sendA' | 'sendB', patch: Partial<SendBus>, recordHistory?: boolean) => void;
  onUpdateMaster: (patch: Partial<MasterState>, recordHistory?: boolean) => void;
}

export const MixerPanel: React.FC<MixerPanelProps> = ({
  channels,
  groups,
  sends,
  master,
  selectedChannelId,
  isPlaying,
  lrTesting,
  onSelectChannel,
  onUpdateChannel,
  onUpdateGroup,
  onUpdateSend,
  onUpdateMaster,
}) => {
  const formatPan = (pan: number) => {
    if (Math.abs(pan) < 0.04) return 'C';
    const pct = Math.round(Math.abs(pan) * 100);
    return pan < 0 ? `${pct}I` : `${pct}D`;
  };

  return (
    <div
      aria-label="Consola mezcladora"
      className="flex flex-1 min-w-0 h-full min-h-0 bg-[#0A0B10] overflow-x-auto select-none"
    >
      <div className="flex items-stretch h-full divide-x divide-[#181A24]">
        {/* Channel Strips */}
        {channels.map((ch) => {
          const isSelected = ch.id === selectedChannelId;
          return (
            <div
              key={ch.id}
              onClick={() => onSelectChannel(ch.id)}
              className={`flex flex-col items-center justify-between w-[76px] shrink-0 px-1.5 py-2 cursor-pointer studio-transition ${
                isSelected ? 'bg-[#141621]' : 'bg-[#0D0E13] hover:bg-[#11131B]'
              }`}
            >
              {/* Top color bar & name */}
              <div className="w-full space-y-1">
                <div
                  style={{ backgroundColor: ch.color }}
                  className="h-1 w-full rounded-[1px]"
                />
                <div className="text-[10px] font-medium text-[#E6EAF2] truncate text-center">
                  {ch.name}
                </div>
              </div>

              {/* Pan L/R */}
              <div
                className="w-full flex flex-col items-center gap-0.5 my-1"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="range"
                  aria-label={`Paneo izquierda derecha de ${ch.name}`}
                  min={-1}
                  max={1}
                  step={0.02}
                  value={ch.pan}
                  onDoubleClick={() => onUpdateChannel(ch.id, { pan: 0 }, true)}
                  onChange={(e) =>
                    onUpdateChannel(ch.id, { pan: parseFloat(e.target.value) }, false)
                  }
                  className="studio-slider w-full"
                  title="Paneo I/D (doble clic centra)"
                />
                <span className="font-mono text-[9px] tabular-nums text-[#8F9BB0]">
                  {formatPan(ch.pan)}
                </span>
              </div>

              {/* Mute / Solo */}
              <div
                className="flex items-center gap-1 my-0.5"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  aria-label={`Mezclador silenciar ${ch.name}`}
                  aria-pressed={ch.mute}
                  data-tip-title="Silenciar pista"
                  data-tip="Silencia esta pista en la mezcla."
                  onClick={() => onUpdateChannel(ch.id, { mute: !ch.mute }, true)}
                  className={`w-6 h-4 rounded-[2px] text-[9px] font-semibold ${
                    ch.mute ? 'bg-[#E11D48] text-white' : 'bg-[#181A25] text-[#94A3B8]'
                  }`}
                >
                  M
                </button>
                <button
                  type="button"
                  aria-label={`Mezclador solo ${ch.name}`}
                  aria-pressed={ch.solo}
                  data-tip-title="Solo pista"
                  data-tip="Aísla esta pista para escucharla en solitario."
                  onClick={() => onUpdateChannel(ch.id, { solo: !ch.solo }, true)}
                  className={`w-6 h-4 rounded-[2px] text-[9px] font-semibold ${
                    ch.solo ? 'bg-[#8B5CF6] text-white' : 'bg-[#181A25] text-[#94A3B8]'
                  }`}
                >
                  S
                </button>
              </div>

              {/* Fader + Meter */}
              <div
                className="flex items-center justify-center gap-2 flex-1 min-h-0 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="range"
                  aria-label={`Fader de volumen de ${ch.name}`}
                  min={-96}
                  max={24}
                  step={0.5}
                  value={ch.volumeDb}
                  onDoubleClick={() => onUpdateChannel(ch.id, { volumeDb: 0 }, true)}
                  onChange={(e) =>
                    onUpdateChannel(ch.id, { volumeDb: parseFloat(e.target.value) }, false)
                  }
                  className="studio-fader-v h-[92px]"
                />
                <LiveMeter
                  channelId={ch.id}
                  orientation="vertical"
                  isActive={isPlaying}
                  className="h-[92px]"
                />
              </div>

              {/* Numeric dB & Group */}
              <div className="w-full text-center font-mono text-[9px] tabular-nums text-[#C4CEE0]">
                {formatDb(ch.volumeDb).replace(' dB', '')}
                {ch.group !== 'none' && (
                  <span className="ml-1 text-[#4BB2D0]">G{ch.group}</span>
                )}
              </div>
            </div>
          );
        })}

        {/* Group Bus Strips A..D */}
        {(['A', 'B', 'C', 'D'] as ActiveGroupId[]).map((gId) => {
          const g = groups[gId];
          return (
            <div
              key={gId}
              className="flex flex-col items-center justify-between w-[68px] shrink-0 px-1.5 py-2 bg-[#0E1018]"
            >
              <div className="w-full space-y-1">
                <div style={{ backgroundColor: g.color }} className="h-1 w-full rounded-[1px]" />
                <div className="text-[10px] font-semibold text-[#CBD5E1] text-center">
                  Bus {g.id}
                </div>
              </div>

              <div className="flex items-center gap-1 my-1">
                <button
                  type="button"
                  aria-label={`Silenciar ${g.name}`}
                  aria-pressed={g.mute}
                  data-tip-title={`Silenciar ${g.name}`}
                  data-tip="Silencia todas las pistas asignadas a este bus de grupo."
                  onClick={() => onUpdateGroup(gId, { mute: !g.mute }, true)}
                  className={`w-6 h-4 rounded-[2px] text-[9px] font-semibold ${
                    g.mute ? 'bg-[#E11D48] text-white' : 'bg-[#181A25] text-[#94A3B8]'
                  }`}
                >
                  M
                </button>
                <button
                  type="button"
                  aria-label={`Solo en ${g.name}`}
                  aria-pressed={g.solo}
                  data-tip-title={`Solo en ${g.name}`}
                  data-tip="Escucha únicamente las pistas agrupadas en este bus."
                  onClick={() => onUpdateGroup(gId, { solo: !g.solo }, true)}
                  className={`w-6 h-4 rounded-[2px] text-[9px] font-semibold ${
                    g.solo ? 'bg-[#8B5CF6] text-white' : 'bg-[#181A25] text-[#94A3B8]'
                  }`}
                >
                  S
                </button>
              </div>

              <div className="flex items-center justify-center flex-1 min-h-0 py-1">
                <input
                  type="range"
                  aria-label={`Volumen de ${g.name}`}
                  min={-96}
                  max={24}
                  step={0.5}
                  value={g.volumeDb}
                  onDoubleClick={() => onUpdateGroup(gId, { volumeDb: 0 }, true)}
                  onChange={(e) =>
                    onUpdateGroup(gId, { volumeDb: parseFloat(e.target.value) }, false)
                  }
                  className="studio-fader-v h-[92px]"
                />
              </div>

              <div className="font-mono text-[9px] tabular-nums text-[#94A3B8]">
                {formatDb(g.volumeDb).replace(' dB', '')}
              </div>
            </div>
          );
        })}

        {/* Aux Sends 1 & 2 */}
        {(['sendA', 'sendB'] as const).map((sId) => {
          const s = sends[sId];
          return (
            <div
              key={sId}
              className="flex flex-col items-center justify-between w-[66px] shrink-0 px-1.5 py-2 bg-[#0D0F16]"
            >
              <div className="text-[10px] font-medium text-[#A78BFA] text-center">{s.name}</div>
              <button
                type="button"
                aria-label={`Silenciar ${s.name}`}
                aria-pressed={s.mute}
                data-tip-title={`Silenciar ${s.name}`}
                data-tip="Silencia temporalmente el retorno de este bus auxiliar."
                onClick={() => onUpdateSend(sId, { mute: !s.mute }, true)}
                className={`w-7 h-4 rounded-[2px] text-[9px] font-semibold my-1 ${
                  s.mute ? 'bg-[#E11D48] text-white' : 'bg-[#181A25] text-[#94A3B8]'
                }`}
              >
                M
              </button>
              <div className="flex items-center justify-center flex-1 min-h-0 py-1">
                <input
                  type="range"
                  aria-label={`Retorno de ${s.name}`}
                  min={-96}
                  max={12}
                  step={0.5}
                  value={s.volumeDb}
                  onDoubleClick={() => onUpdateSend(sId, { volumeDb: 0 }, true)}
                  onChange={(e) =>
                    onUpdateSend(sId, { volumeDb: parseFloat(e.target.value) }, false)
                  }
                  className="studio-fader-v h-[92px]"
                />
              </div>
              <div className="font-mono text-[9px] tabular-nums text-[#AEB9CD]">
                {formatDb(s.volumeDb).replace(' dB', '')}
              </div>
            </div>
          );
        })}

        {/* Master Strip pinned on right */}
        <div className="sticky right-0 z-10 flex flex-col items-center justify-between w-[86px] shrink-0 px-2 py-2 bg-[#151A24] border-l-2 border-[#2D3648] shadow-[-8px_0_16px_rgba(0,0,0,0.45)]">
          <div className="w-full space-y-1">
            <div className="h-1 w-full rounded-[1px] bg-[#E69B3A]" />
            <div className="text-[10px] font-bold text-[#F8FAFC] text-center">Maestro</div>
          </div>

          <div className="flex items-center justify-center gap-2.5 flex-1 min-h-0 py-1">
            <input
              type="range"
              aria-label="Fader de volumen maestro"
              min={-96}
              max={24}
              step={0.5}
              value={master.gainDb}
              onDoubleClick={() => onUpdateMaster({ gainDb: 0 }, true)}
              onChange={(e) => onUpdateMaster({ gainDb: parseFloat(e.target.value) }, false)}
              className="studio-fader-v h-[106px]"
            />
            <LiveMeter
              orientation="vertical"
              isActive={isPlaying || lrTesting}
              className="h-[106px]"
            />
          </div>

          <div className="font-mono text-[10px] font-semibold tabular-nums text-[#E69B3A]">
            {formatDb(master.gainDb)}
          </div>
        </div>
      </div>
    </div>
  );
};
