import React, { useMemo, useState } from 'react';
import { Power, Search, Star, X } from 'lucide-react';
import { ReverbCategory, ReverbState } from '../types/orbita';
import { clamp } from '../audio/dspMath';
import {
  MAX_FILTER_HZ,
  MIN_FILTER_HZ,
  REVERB_ROOMS,
  filterReverbRooms,
  formatFreqHz,
  freqToSliderPos,
  getReverbRoomById,
  sliderPosToFreq,
} from '../audio/acoustics';

interface ReverbPanelProps {
  reverb: ReverbState;
  onUpdateReverb: (patch: Partial<ReverbState>, recordHistory?: boolean) => void;
  onToggleFavoriteRoom: (roomId: string) => void;
}

type CategoryFilter = ReverbCategory | 'Todas' | 'Favoritos';

const CATEGORY_TABS: { id: CategoryFilter; label: string }[] = [
  { id: 'Todas', label: 'Todas' },
  { id: 'Salas', label: 'Salas' },
  { id: 'Postproducción', label: 'Post' },
  { id: 'Música', label: 'Música' },
  { id: 'Favoritos', label: '★' },
];

const SHORT_CATEGORY: Record<ReverbCategory, string> = {
  Salas: 'SAL',
  Postproducción: 'POST',
  Música: 'MÚS',
};

export const ReverbPanel: React.FC<ReverbPanelProps> = ({
  reverb,
  onUpdateReverb,
  onToggleFavoriteRoom,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('Todas');

  const activeRoom = getReverbRoomById(reverb.roomId);
  const sizeScale = clamp(reverb.sizePercent, 50, 100) / 100;
  const effectiveRt60 = activeRoom.rt60Sec * sizeScale;

  const filteredRooms = useMemo(
    () => filterReverbRooms(searchQuery, categoryFilter, reverb.favoriteRoomIds),
    [searchQuery, categoryFilter, reverb.favoriteRoomIds],
  );

  const favSet = useMemo(() => new Set(reverb.favoriteRoomIds), [reverb.favoriteRoomIds]);

  return (
    <div className="space-y-2">
      {/* Header & Power Toggle */}
      <div className="flex items-center justify-between gap-2 border-b border-[#202633] pb-1.5">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-[#F1F5FA] truncate">{activeRoom.name}</h3>
          <span className="text-[10px] font-mono tabular-nums text-[#7C889E]">
            {activeRoom.category} · RT60 {effectiveRt60.toFixed(2)} s · {REVERB_ROOMS.length} salas
          </span>
        </div>

        <button
          type="button"
          aria-pressed={reverb.enabled}
          onClick={() => onUpdateReverb({ enabled: !reverb.enabled }, true)}
          data-tip-title="Reverberación de sala"
          data-tip="Activa o desactiva la cola acústica generada localmente según la sala seleccionada."
          className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold studio-transition shrink-0 ${
            reverb.enabled
              ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
              : 'border-[#262938] bg-[#13141C] text-[#94A3B8] hover:text-[#F8FAFC]'
          }`}
        >
          <Power className="w-3 h-3" aria-hidden="true" />
          <span>{reverb.enabled ? 'Activo' : 'Inactivo'}</span>
        </button>
      </div>

      {/* Room Search & Category Filters */}
      <div className="space-y-1.5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#64748B]"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Buscar entre las 46 salas de reverb"
            placeholder="Buscar entre 46 salas..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded border border-[#222533] bg-[#07070A] pl-7 pr-6 py-1 text-[11px] text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#8B5CF6] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Limpiar búsqueda de salas"
              data-tip-title="Limpiar búsqueda"
              data-tip="Borra el filtro de texto para mostrar nuevamente las 46 salas de reverberación."
              onClick={() => setSearchQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#F8FAFC]"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Filtrar salas de reverb por categoría"
          className="grid grid-cols-5 gap-0.5 rounded bg-[#07070A] p-0.5 border border-[#1E2130]"
        >
          {CATEGORY_TABS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={categoryFilter === cat.id}
              aria-label={cat.id === 'Favoritos' ? `Favoritos (${reverb.favoriteRoomIds.length})` : cat.label}
              onClick={() => setCategoryFilter(cat.id)}
              data-tip-title={`Categoría: ${cat.id}`}
              data-tip="Filtra el catálogo de 46 entornos acústicos por tipo de espacio."
              className={`rounded-sm py-0.5 text-[10px] font-medium studio-transition whitespace-nowrap ${
                categoryFilter === cat.id
                  ? 'bg-[#1D2030] text-[#F8FAFC]'
                  : 'text-[#64748B] hover:text-[#CBD5E1]'
              }`}
            >
              {cat.id === 'Favoritos' ? `★ ${reverb.favoriteRoomIds.length}` : cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable 46-Room Browser */}
      <div
        role="listbox"
        aria-label="Lista de 46 salas de reverb"
        className="h-[208px] overflow-y-auto rounded border border-[#1E2130] bg-[#07070A] divide-y divide-[#151722]"
      >
        {filteredRooms.length === 0 ? (
          <div className="flex h-full items-center justify-center p-4 text-center text-[11px] text-[#64748B]">
            {categoryFilter === 'Favoritos'
              ? 'No hay salas marcadas como favoritas.'
              : 'No se encontraron salas con ese filtro.'}
          </div>
        ) : (
          filteredRooms.map((room) => {
            const isSelected = room.id === reverb.roomId;
            const isFav = favSet.has(room.id);
            const roomRt60 = room.rt60Sec * sizeScale;
            return (
              <div
                key={room.id}
                role="option"
                aria-selected={isSelected}
                className={`flex items-center justify-between gap-1.5 px-2 py-1 text-[11px] studio-transition ${
                  isSelected
                    ? 'bg-[#8B5CF6]/20 text-[#F8FAFC]'
                    : 'text-[#CBD5E1] hover:bg-[#13141C]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onUpdateReverb({ roomId: room.id }, true)}
                  data-tip-title={room.name}
                  data-tip={`Carga la respuesta acústica de ${room.name} (${room.category}, RT60 ${roomRt60.toFixed(1)} s) generada en local.`}
                  className="flex flex-1 items-center justify-between gap-2 min-w-0 text-left"
                >
                  <span className={`truncate ${isSelected ? 'font-semibold' : 'font-normal'}`}>
                    {room.name}
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0 font-mono text-[9px] tabular-nums text-[#64748B]">
                    <span>{SHORT_CATEGORY[room.category]}</span>
                    <span className="w-8 text-right text-[#94A3B8]">{roomRt60.toFixed(1)}s</span>
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={isFav}
                  aria-label={
                    isFav
                      ? `Quitar ${room.name} de favoritas`
                      : `Marcar ${room.name} como favorita`
                  }
                  data-tip-title={isFav ? 'Quitar de favoritas' : 'Marcar como favorita'}
                  data-tip="Añade o retira esta sala en tu pestaña de favoritas para encontrarla al instante."
                  onClick={() => onToggleFavoriteRoom(room.id)}
                  className={`p-0.5 shrink-0 studio-transition ${
                    isFav ? 'text-[#FB7185]' : 'text-[#475569] hover:text-[#CBD5E1]'
                  }`}
                >
                  <Star
                    className="w-3 h-3"
                    fill={isFav ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Size (50..100%) & Gain (-96..+24 dB) */}
      <div
        className={`grid grid-cols-2 gap-2 pt-1.5 border-t border-[#202633] ${reverb.enabled ? '' : 'opacity-50'}`}
      >
        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <label
              htmlFor="reverb-size"
              onDoubleClick={() => onUpdateReverb({ sizePercent: 80 }, true)}
              className="text-[#9BA6BA] cursor-pointer truncate"
              title="Tamaño de sala 50 a 100 % (doble clic: 80 %)"
            >
              Tamaño (%)
            </label>
            <input
              aria-label="Tamaño de la sala de reverb en porcentaje"
              type="number"
              min={50}
              max={100}
              step={1}
              value={reverb.sizePercent}
              onChange={(e) =>
                onUpdateReverb(
                  { sizePercent: clamp(parseFloat(e.target.value) || 80, 50, 100) },
                  true,
                )
              }
              className="w-12 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
            />
          </div>
          <input
            id="reverb-size"
            type="range"
            min={50}
            max={100}
            step={1}
            value={reverb.sizePercent}
            onDoubleClick={() => onUpdateReverb({ sizePercent: 80 }, true)}
            onChange={(e) => onUpdateReverb({ sizePercent: parseFloat(e.target.value) }, false)}
            className="studio-slider w-full"
          />
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <label
              htmlFor="reverb-gain"
              onDoubleClick={() => onUpdateReverb({ gainDb: -12 }, true)}
              className="text-[#9BA6BA] cursor-pointer truncate"
              title="Ganancia de reverb -96 a +24 dB (doble clic: -12 dB)"
            >
              Ganancia (dB)
            </label>
            <input
              aria-label="Ganancia de reverb en dB"
              type="number"
              min={-96}
              max={24}
              step={0.5}
              value={reverb.gainDb}
              onChange={(e) =>
                onUpdateReverb(
                  { gainDb: clamp(parseFloat(e.target.value) || 0, -96, 24) },
                  true,
                )
              }
              className="w-12 rounded border border-[#252D3B] bg-[#0B0D11] px-1 py-0 text-right font-mono text-[10px] tabular-nums text-[#E6EAF2]"
            />
          </div>
          <input
            id="reverb-gain"
            type="range"
            min={-96}
            max={24}
            step={0.5}
            value={reverb.gainDb}
            onDoubleClick={() => onUpdateReverb({ gainDb: -12 }, true)}
            onChange={(e) => onUpdateReverb({ gainDb: parseFloat(e.target.value) }, false)}
            className="studio-slider w-full"
          />
        </div>
      </div>

      {/* High-Pass & Low-Pass Filters (20 Hz to 20 kHz) */}
      <div
        className={`grid grid-cols-2 gap-2 pt-1.5 border-t border-[#202633] ${reverb.enabled ? '' : 'opacity-50'}`}
      >
        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <label
              htmlFor="reverb-hpf"
              onDoubleClick={() => onUpdateReverb({ highPassHz: 100 }, true)}
              className="text-[#9BA6BA] cursor-pointer truncate"
              title="Pasa altos 20 Hz – 20 kHz (doble clic: 100 Hz)"
            >
              Pasa altos
            </label>
            <input
              aria-label="Filtro pasa altos de reverb en Hz"
              type="number"
              min={MIN_FILTER_HZ}
              max={MAX_FILTER_HZ}
              step={10}
              value={reverb.highPassHz}
              onChange={(e) =>
                onUpdateReverb(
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
            id="reverb-hpf"
            type="range"
            min={0}
            max={1}
            step={0.005}
            value={freqToSliderPos(reverb.highPassHz)}
            onDoubleClick={() => onUpdateReverb({ highPassHz: 100 }, true)}
            onChange={(e) =>
              onUpdateReverb({ highPassHz: sliderPosToFreq(parseFloat(e.target.value)) }, false)
            }
            className="studio-slider w-full"
          />
          <span className="block text-[9px] font-mono tabular-nums text-[#6F7C92]">
            {formatFreqHz(reverb.highPassHz)}
          </span>
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <label
              htmlFor="reverb-lpf"
              onDoubleClick={() => onUpdateReverb({ lowPassHz: 11000 }, true)}
              className="text-[#9BA6BA] cursor-pointer truncate"
              title="Pasa bajos 20 Hz – 20 kHz (doble clic: 11 kHz)"
            >
              Pasa bajos
            </label>
            <input
              aria-label="Filtro pasa bajos de reverb en Hz"
              type="number"
              min={MIN_FILTER_HZ}
              max={MAX_FILTER_HZ}
              step={50}
              value={reverb.lowPassHz}
              onChange={(e) =>
                onUpdateReverb(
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
            id="reverb-lpf"
            type="range"
            min={0}
            max={1}
            step={0.005}
            value={freqToSliderPos(reverb.lowPassHz)}
            onDoubleClick={() => onUpdateReverb({ lowPassHz: 11000 }, true)}
            onChange={(e) =>
              onUpdateReverb({ lowPassHz: sliderPosToFreq(parseFloat(e.target.value)) }, false)
            }
            className="studio-slider w-full"
          />
          <span className="block text-[9px] font-mono tabular-nums text-[#6F7C92]">
            {formatFreqHz(reverb.lowPassHz)}
          </span>
        </div>
      </div>
    </div>
  );
};
