import React, { useRef, useState } from 'react';
import {
  Plus,
  Upload,
  Mic,
  Square,
  Copy,
  Trash2,
  Check,
  Pencil,
} from 'lucide-react';
import {
  ActiveGroupId,
  AudioChannel,
  CHANNEL_PALETTE,
  GroupId,
} from '../types/orbita';
import { formatDb } from '../audio/dspMath';
import { LiveMeter } from './LiveMeter';

interface ChannelListProps {
  channels: AudioChannel[];
  selectedChannelId: string | null;
  isPlaying: boolean;
  isRecording: boolean;
  recordingChannelId: string | null;
  onSelectChannel: (id: string) => void;
  onAddChannel: () => void;
  onImportFiles: (files: FileList, targetChannelId?: string) => void;
  onToggleRecord: (targetChannelId?: string) => void;
  onUpdateChannel: (id: string, patch: Partial<AudioChannel>, recordHistory?: boolean) => void;
  onDuplicateChannel: (id: string) => void;
  onDeleteChannel: (id: string) => void;
  onLoadDemo: () => void;
}

const GROUP_FILTERS: { id: 'all' | ActiveGroupId; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'A', label: 'A' },
  { id: 'B', label: 'B' },
  { id: 'C', label: 'C' },
  { id: 'D', label: 'D' },
];

export const ChannelList: React.FC<ChannelListProps> = ({
  channels,
  selectedChannelId,
  isPlaying,
  isRecording,
  recordingChannelId,
  onSelectChannel,
  onAddChannel,
  onImportFiles,
  onToggleRecord,
  onUpdateChannel,
  onDuplicateChannel,
  onDeleteChannel,
  onLoadDemo,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [groupFilter, setGroupFilter] = useState<'all' | ActiveGroupId>('all');
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [colorPickerId, setColorPickerId] = useState<string | null>(null);

  const visibleChannels =
    groupFilter === 'all'
      ? channels
      : channels.filter((ch) => ch.group === groupFilter);

  const commitName = (id: string) => {
    const trimmed = draftName.trim();
    if (trimmed) {
      onUpdateChannel(id, { name: trimmed }, true);
    }
    setEditingNameId(null);
  };

  return (
    <aside
      aria-label="Lista de pistas de audio"
      className="flex flex-col w-full lg:w-[276px] shrink-0 h-full min-h-0 border-r border-[#1D1F2C] bg-[#0D0E13] select-none"
    >
      {/* Header & primary channel creation actions */}
      <div className="flex flex-col gap-2 border-b border-[#1D1F2C] px-3 py-2.5 shrink-0">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-baseline gap-1.5 whitespace-nowrap shrink-0">
            <h2 className="text-xs font-semibold text-[#F8FAFC]">Pistas</h2>
            <span
              data-testid="orbita-channel-count"
              className="text-[11px] font-mono tabular-nums text-[#64748B]"
            >
              {channels.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-1 shrink-0">
            <button
              type="button"
              onClick={onAddChannel}
              data-testid="add-channel-btn"
              aria-label="Añadir nueva pista sin límite"
              data-tip-title="Añadir pista (Sin límite)"
              data-tip="Crea una nueva pista de audio vacía con su propio punto 3D y ecualizador espectral. No hay límite de canales."
              className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1 rounded bg-[#F8FAFC] px-2.5 sm:px-2 py-1 text-xs sm:text-[11px] font-semibold text-[#07070A] hover:bg-white studio-transition whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
              <span>Pista</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Importar archivo de audio WAV, MP3, FLAC, OGG o M4A"
              data-tip-title="Importar archivos de audio"
              data-tip="Añade uno o varios archivos WAV, MP3, FLAC, OGG o M4A directamente como pistas espaciales."
              className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1 rounded border border-[#262938] bg-[#13141C] px-2.5 sm:px-2 py-1 text-xs sm:text-[11px] font-medium text-[#CBD5E1] hover:border-[#8B5CF6] hover:text-[#F8FAFC] studio-transition whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
              <span>Importar</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleRecord(selectedChannelId ?? undefined)}
              data-testid="record-mic-btn"
              aria-label={isRecording ? 'Detener grabación de micrófono' : 'Grabar del micrófono'}
              aria-pressed={isRecording}
              data-tip-title={isRecording ? 'Detener grabación' : 'Grabar desde el micrófono'}
              data-tip="Graba voz o instrumentos en directo desde tu micrófono y colócalos automáticamente en la pista seleccionada."
              className={`flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1.5 rounded border px-3 sm:px-1.5 py-1 text-xs sm:text-[11px] font-medium studio-transition shrink-0 ${
                isRecording
                  ? 'border-[#E11D48] bg-[#E11D48]/20 text-[#FB7185]'
                  : 'border-[#262938] bg-[#13141C] text-[#CBD5E1] hover:border-[#E11D48] hover:text-[#F8FAFC]'
              }`}
            >
              {isRecording ? (
                <Square className="w-4 h-4 sm:w-3.5 sm:h-3.5 fill-current" aria-hidden="true" />
              ) : (
                <Mic className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
              )}
              <span className="sm:hidden">{isRecording ? 'Detener' : 'Voz'}</span>
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".wav,.mp3,.flac,.ogg,.m4a,audio/wav,audio/mpeg,audio/flac,audio/ogg,audio/mp4"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onImportFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />

        {/* Group filter segmented tabs */}
        <div
          role="tablist"
          aria-label="Filtrar pistas por grupo"
          className="flex items-center gap-0.5 rounded bg-[#07070A] p-0.5 border border-[#1B1D29]"
        >
          {GROUP_FILTERS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={groupFilter === g.id}
              onClick={() => setGroupFilter(g.id)}
              data-tip-title={`Filtrar: ${g.id === 'all' ? 'Todas las pistas' : `Grupo ${g.label}`}`}
              data-tip="Muestra solo las pistas asignadas a este bus de grupo."
              className={`flex-1 min-h-[44px] sm:min-h-0 rounded-sm py-1 sm:py-0.5 text-xs sm:text-[11px] font-medium studio-transition whitespace-nowrap ${
                groupFilter === g.id
                  ? 'bg-[#1C1E2B] text-[#F8FAFC]'
                  : 'text-[#64748B] hover:text-[#CBD5E1]'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable list of channel cards */}
      <div
        data-testid="orbita-channel-list"
        className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#171924]"
      >
        {visibleChannels.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-6 text-center">
            <p className="text-xs font-medium text-[#CBD5E1]">
              {channels.length === 0
                ? 'No hay pistas en este proyecto.'
                : `Sin pistas en el Grupo ${groupFilter}.`}
            </p>
            <p className="mt-1 text-[11px] text-[#64748B]">
              Importa un archivo de audio, graba desde el micrófono o carga el ejemplo.
            </p>
            {channels.length === 0 && (
              <button
                type="button"
                onClick={onLoadDemo}
                data-tip-title="Cargar proyecto de ejemplo"
                data-tip="Crea pistas demostrativas sintetizadas localmente con posiciones 3D para probar el espacializador."
                className="mt-3 rounded border border-[#2A2D3E] bg-[#13141C] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] hover:border-[#8B5CF6] studio-transition"
              >
                Cargar proyecto de ejemplo
              </button>
            )}
          </div>
        ) : (
          visibleChannels.map((ch, idx) => {
            const isSelected = ch.id === selectedChannelId;
            const isRecThis = isRecording && recordingChannelId === ch.id;

            return (
              <div
                key={ch.id}
                onClick={() => onSelectChannel(ch.id)}
                className={`px-3 py-2.5 studio-transition cursor-pointer ${
                  isSelected ? 'bg-[#141620] border-l-2 border-l-[#8B5CF6]' : 'bg-transparent hover:bg-[#11131B]'
                }`}
              >
                {/* Row 1: Color swatch, index, name, Mute/Solo */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      aria-label={`Cambiar color de ${ch.name}`}
                      data-tip-title="Color de pista"
                      data-tip="Cambia el color identificador de esta pista en la lista, el espacio 3D y el mezclador visual."
                      onClick={(e) => {
                        e.stopPropagation();
                        setColorPickerId(colorPickerId === ch.id ? null : ch.id);
                      }}
                      style={{ backgroundColor: ch.color }}
                      className="w-3 h-3 rounded-full shrink-0 border border-white/25 hover:scale-110 studio-transition"
                    />

                    <span className="text-[10px] font-mono tabular-nums text-[#64748B] shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>

                    {editingNameId === ch.id ? (
                      <div
                        className="flex items-center gap-1 flex-1 min-w-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          aria-label={`Nuevo nombre para ${ch.name}`}
                          value={draftName}
                          autoFocus
                          maxLength={28}
                          onChange={(e) => setDraftName(e.target.value)}
                          onBlur={() => commitName(ch.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitName(ch.id);
                            if (e.key === 'Escape') setEditingNameId(null);
                          }}
                          className="w-full rounded border border-[#8B5CF6] bg-[#07070A] px-1.5 py-0.5 text-xs text-[#F8FAFC] focus:outline-none"
                        />
                        <button
                          type="button"
                          aria-label="Confirmar nombre"
                          data-tip-title="Confirmar nombre"
                          data-tip="Guarda el nuevo nombre de esta pista en el proyecto."
                          onClick={() => commitName(ch.id)}
                          className="text-[#A78BFA] p-0.5"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setEditingNameId(ch.id);
                            setDraftName(ch.name);
                          }}
                          className={`text-xs font-medium truncate ${
                            isSelected ? 'text-[#F8FAFC]' : 'text-[#CBD5E1]'
                          }`}
                        >
                          {ch.name}
                        </span>
                        <button
                          type="button"
                          aria-label={`Renombrar ${ch.name}`}
                          data-tip-title="Renombrar pista"
                          data-tip="Cambia el nombre de esta pista para organizarla en tu mezcla."
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingNameId(ch.id);
                            setDraftName(ch.name);
                          }}
                          className="opacity-45 hover:opacity-100 text-[#94A3B8] p-0.5 shrink-0"
                        >
                          <Pencil className="w-2.5 h-2.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Mute / Solo toggles */}
                  <div
                    className="flex items-center gap-1.5 sm:gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      aria-label={`Silenciar ${ch.name}`}
                      aria-pressed={ch.mute}
                      data-tip-title="Silenciar (Mute)"
                      data-tip="Silencia temporalmente esta pista sin perder su volumen ni su posición 3D."
                      onClick={() => onUpdateChannel(ch.id, { mute: !ch.mute }, true)}
                      className={`min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:w-6 sm:h-5 rounded text-xs sm:text-[10px] font-semibold studio-transition ${
                        ch.mute
                          ? 'bg-[#E11D48] text-white'
                          : 'bg-[#191B26] text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      aria-label={`Solo en ${ch.name}`}
                      aria-pressed={ch.solo}
                      data-tip-title="Solo"
                      data-tip="Escucha únicamente esta pista (y las demás en Solo) para aislar detalles y espacialización."
                      onClick={() => onUpdateChannel(ch.id, { solo: !ch.solo }, true)}
                      className={`min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:w-6 sm:h-5 rounded text-xs sm:text-[10px] font-semibold studio-transition ${
                        ch.solo
                          ? 'bg-[#8B5CF6] text-white'
                          : 'bg-[#191B26] text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      S
                    </button>
                  </div>
                </div>

                {/* Inline color picker popover */}
                {colorPickerId === ch.id && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="mt-2 grid grid-cols-8 gap-1.5 rounded border border-[#262938] bg-[#07070A] p-1.5"
                  >
                    {CHANNEL_PALETTE.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Elegir color ${hex}`}
                        data-tip-title="Color de pista"
                        data-tip="Asigna este color identificador a la pista en la lista, la línea de tiempo y el espacio 3D."
                        onClick={() => {
                          onUpdateChannel(ch.id, { color: hex }, true);
                          setColorPickerId(null);
                        }}
                        style={{ backgroundColor: hex }}
                        className={`h-4 w-full rounded-sm border ${
                          ch.color === hex ? 'border-white scale-110' : 'border-transparent'
                        }`}
                      />
                    ))}
                  </div>
                )}

                {/* Row 2: Live Stereo Meter + Format metadata */}
                <div className="mt-2 flex items-center gap-2">
                  <div className="flex-1">
                    <LiveMeter channelId={ch.id} orientation="horizontal" isActive={isPlaying} />
                  </div>
                  <span className="text-[10px] font-mono text-[#64748B] whitespace-nowrap shrink-0">
                    {isRecThis ? 'REC' : ch.isStereo ? 'Estéreo' : 'Mono'} · {ch.clips.length}c
                  </span>
                </div>

                {/* Row 3: Volume slider (double-click resets to 0 dB) */}
                <div
                  className="mt-2 flex items-center gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <label htmlFor={`vol-${ch.id}`} className="text-[10px] text-[#64748B] shrink-0">
                    Vol
                  </label>
                  <input
                    id={`vol-${ch.id}`}
                    type="range"
                    min={-96}
                    max={24}
                    step={0.5}
                    value={ch.volumeDb}
                    onDoubleClick={() => onUpdateChannel(ch.id, { volumeDb: 0 }, true)}
                    onChange={(e) =>
                      onUpdateChannel(ch.id, { volumeDb: parseFloat(e.target.value) }, false)
                    }
                    className="studio-slider flex-1"
                    data-tip-title="Volumen de pista"
                    data-tip="Ajusta la ganancia de la pista de -96 dB a +24 dB. Haz doble clic para volver a 0.0 dB."
                  />
                  <span className="w-[52px] text-right font-mono text-[10px] tabular-nums text-[#CBD5E1] shrink-0">
                    {formatDb(ch.volumeDb)}
                  </span>
                </div>

                {/* Row 4: Group, Sends & Channel actions */}
                {isSelected && (
                  <div
                    className="mt-2.5 pt-2 border-t border-[#1E2130] space-y-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={`grp-${ch.id}`} className="text-[10px] text-[#94A3B8]">
                        Grupo
                      </label>
                      <select
                        id={`grp-${ch.id}`}
                        value={ch.group}
                        onChange={(e) =>
                          onUpdateChannel(ch.id, { group: e.target.value as GroupId }, true)
                        }
                        data-tip-title="Bus de grupo"
                        data-tip="Agrupa varias pistas en un bus común (A, B, C o D) para controlar su volumen conjunto."
                        className="rounded border border-[#262938] bg-[#07070A] px-1.5 py-0.5 text-[11px] text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                      >
                        <option value="none">Maestro</option>
                        <option value="A">Grupo A</option>
                        <option value="B">Grupo B</option>
                        <option value="C">Grupo C</option>
                        <option value="D">Grupo D</option>
                      </select>

                      <div className="flex items-center gap-1 ml-auto">
                        <button
                          type="button"
                          aria-label={`Duplicar ${ch.name}`}
                          data-tip-title="Duplicar pista"
                          data-tip="Crea una copia completa de esta pista con sus clips, posición 3D y ecualizador."
                          onClick={() => onDuplicateChannel(ch.id)}
                          className="flex min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 items-center justify-center rounded p-1 text-[#94A3B8] hover:bg-[#1E2130] hover:text-[#F8FAFC] studio-transition"
                        >
                          <Copy className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Eliminar ${ch.name}`}
                          data-tip-title="Eliminar pista"
                          data-tip="Elimina esta pista del proyecto. Puedes recuperarla con Deshacer (Ctrl+Z)."
                          onClick={() => onDeleteChannel(ch.id)}
                          className="flex min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 items-center justify-center rounded p-1 text-[#94A3B8] hover:bg-[#E11D48]/20 hover:text-[#FB7185] studio-transition"
                        >
                          <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Sends A / B */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[10px]">
                          <label htmlFor={`sendA-${ch.id}`} className="text-[#94A3B8]">
                            Envío 1
                          </label>
                          <span className="font-mono tabular-nums text-[#CBD5E1]">
                            {ch.sendA <= -95 ? '-∞' : `${ch.sendA.toFixed(0)} dB`}
                          </span>
                        </div>
                        <input
                          id={`sendA-${ch.id}`}
                          type="range"
                          min={-96}
                          max={12}
                          step={1}
                          value={ch.sendA}
                          onDoubleClick={() => onUpdateChannel(ch.id, { sendA: -96 }, true)}
                          onChange={(e) =>
                            onUpdateChannel(ch.id, { sendA: parseFloat(e.target.value) }, false)
                          }
                          className="studio-slider w-full"
                        />
                      </div>

                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[10px]">
                          <label htmlFor={`sendB-${ch.id}`} className="text-[#94A3B8]">
                            Envío 2
                          </label>
                          <span className="font-mono tabular-nums text-[#CBD5E1]">
                            {ch.sendB <= -95 ? '-∞' : `${ch.sendB.toFixed(0)} dB`}
                          </span>
                        </div>
                        <input
                          id={`sendB-${ch.id}`}
                          type="range"
                          min={-96}
                          max={12}
                          step={1}
                          value={ch.sendB}
                          onDoubleClick={() => onUpdateChannel(ch.id, { sendB: -96 }, true)}
                          onChange={(e) =>
                            onUpdateChannel(ch.id, { sendB: parseFloat(e.target.value) }, false)
                          }
                          className="studio-slider w-full"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
