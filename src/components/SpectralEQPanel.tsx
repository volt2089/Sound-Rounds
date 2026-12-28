import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  AudioChannel,
  ChannelEqState,
  EqBand,
  EqFilterType,
  EqRoutingMode,
  MAX_EQ_BANDS,
} from '../types/orbita';
import { audioEngine } from '../audio/AudioEngine';
import { clamp } from '../audio/dspMath';
import {
  EQ_MAX_DB,
  EQ_MIN_DB,
  SketchPoint,
  evaluateEqCurveDb,
  fitSketchPointsToEqBands,
  freqToNormX,
  gainToNormY,
  normXToFreq,
  normYToGain,
} from '../audio/spectralDsp';

interface SpectralEQPanelProps {
  channel: AudioChannel | null;
  channels: AudioChannel[];
  isPlaying: boolean;
  onUpdateEq: (channelId: string, nextEq: ChannelEqState) => void;
}

const FILTER_TYPES: { id: EqFilterType; label: string }[] = [
  { id: 'bell', label: 'Campana' },
  { id: 'lowshelf', label: 'Graves' },
  { id: 'highshelf', label: 'Agudos' },
  { id: 'lowcut', label: 'Pasa altos' },
  { id: 'highcut', label: 'Pasa bajos' },
  { id: 'notch', label: 'Muesca' },
];

const ROUTING_MODES: { id: EqRoutingMode; label: string }[] = [
  { id: 'stereo', label: 'Estéreo' },
  { id: 'left', label: 'Izq' },
  { id: 'right', label: 'Der' },
  { id: 'mid', label: 'Mid' },
  { id: 'side', label: 'Side' },
];

const FREQ_TICKS = [30, 60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const DB_TICKS = [18, 12, 6, 0, -6, -12, -18];

export const SpectralEQPanel: React.FC<SpectralEQPanelProps> = ({
  channel,
  channels,
  isPlaying,
  onUpdateEq,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedBandId, setSelectedBandId] = useState<string | null>(null);
  const [draggingBandId, setDraggingBandId] = useState<string | null>(null);
  const [sketchMode, setSketchMode] = useState(false);
  const [sketchPoints, setSketchPoints] = useState<SketchPoint[]>([]);
  const [spectrumPath, setSpectrumPath] = useState('');
  const [comparePath, setComparePath] = useState('');
  const [dynamicOffsets, setDynamicOffsets] = useState<Record<string, number>>({});

  const eq = channel?.eq ?? null;

  // Keep a valid band selected
  useEffect(() => {
    if (!eq || eq.bands.length === 0) {
      setSelectedBandId(null);
      return;
    }
    if (!selectedBandId || !eq.bands.some((b) => b.id === selectedBandId)) {
      setSelectedBandId(eq.bands[0].id);
    }
  }, [eq, selectedBandId]);

  // Real-time FFT spectrum rendering loop
  useEffect(() => {
    if (!channel) return;
    let raf = 0;
    let lastDraw = 0;
    const width = 1000;
    const height = 340;

    const buildSpectrumPolyline = (bins: Float32Array, sr: number): string => {
      const nyquist = sr / 2;
      const pts: string[] = [];
      const steps = 110;
      for (let i = 0; i <= steps; i++) {
        const nx = i / steps;
        const hz = normXToFreq(nx);
        const binIdx = clamp(Math.round((hz / nyquist) * bins.length), 1, bins.length - 1);
        const db = clamp(bins[binIdx], -90, 0);
        const y = height - ((db + 90) / 90) * height;
        pts.push(`${(nx * width).toFixed(1)},${y.toFixed(1)}`);
      }
      return `M 0,${height} L ${pts.join(' L ')} L ${width},${height} Z`;
    };

    const tick = (now: number) => {
      if (now - lastDraw > 50) {
        lastDraw = now;
        const sr = audioEngine.getSampleRate();
        if (isPlaying) {
          const spec = audioEngine.getChannelSpectrumDb(channel.id);
          setSpectrumPath(buildSpectrumPolyline(spec, sr));
          if (channel.eq.collisionCompareChannelId) {
            const comp = audioEngine.getChannelSpectrumDb(channel.eq.collisionCompareChannelId);
            setComparePath(buildSpectrumPolyline(comp, sr));
          } else {
            setComparePath('');
          }
          setDynamicOffsets(audioEngine.getDynamicBandOffsets());
        } else {
          setSpectrumPath('');
          setComparePath('');
          setDynamicOffsets({});
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [channel, isPlaying]);

  const curveFrequencies = useMemo(
    () => Array.from({ length: 160 }, (_, i) => normXToFreq(i / 159)),
    [],
  );

  const curvePath = useMemo(() => {
    if (!eq) return '';
    const gains = evaluateEqCurveDb(eq.bands, curveFrequencies, 48000, dynamicOffsets);
    return gains
      .map((g, i) => {
        const x = (i / (gains.length - 1)) * 1000;
        const y = gainToNormY(g) * 340;
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [eq, curveFrequencies, dynamicOffsets]);

  if (!channel || !eq) {
    return (
      <div className="flex h-full items-center justify-center bg-[#07070A] text-xs text-[#94A3B8]">
        Selecciona una pista para abrir el Ecualizador Espectral.
      </div>
    );
  }

  const selectedBand = eq.bands.find((b) => b.id === selectedBandId) ?? null;

  const updateBand = (bandId: string, patch: Partial<EqBand>) => {
    onUpdateEq(channel.id, {
      ...eq,
      bands: eq.bands.map((b) => (b.id === bandId ? { ...b, ...patch } : b)),
    });
  };

  const addBandAt = (freqHz: number, gainDb: number): string | null => {
    if (eq.bands.length >= MAX_EQ_BANDS) return null;
    const newBand: EqBand = {
      id: `eq-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      enabled: true,
      type: 'bell',
      frequency: Number(clamp(freqHz, 20, 20000).toFixed(1)),
      gainDb: Number(clamp(gainDb, EQ_MIN_DB, EQ_MAX_DB).toFixed(1)),
      q: 1.4,
      routing: 'stereo',
      dynamicEnabled: false,
      dynamicThresholdDb: -24,
      dynamicRangeDb: -4,
    };
    onUpdateEq(channel.id, { ...eq, enabled: true, bands: [...eq.bands, newBand] });
    setSelectedBandId(newBand.id);
    return newBand.id;
  };

  const removeBand = (bandId: string) => {
    onUpdateEq(channel.id, { ...eq, bands: eq.bands.filter((b) => b.id !== bandId) });
  };

  const getPointerFreqGain = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const ny = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    return { freqHz: normXToFreq(nx), gainDb: normYToGain(ny) };
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const pt = getPointerFreqGain(e);
    if (sketchMode) {
      setSketchPoints([pt]);
      return;
    }
    // Click anywhere on the EQ canvas outside an existing node creates a band immediately
    const target = e.target as Element | null;
    if (target?.closest?.('[data-eq-node="true"]')) return;
    const createdId = addBandAt(pt.freqHz, pt.gainDb);
    if (createdId) setDraggingBandId(createdId);
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const pt = getPointerFreqGain(e);
    if (sketchMode && sketchPoints.length > 0) {
      setSketchPoints((prev) => [...prev, pt]);
      return;
    }
    if (draggingBandId) {
      updateBand(draggingBandId, { frequency: pt.freqHz, gainDb: pt.gainDb });
    }
  };

  const handleSvgPointerUp = () => {
    if (sketchMode && sketchPoints.length >= 2) {
      const fitted = fitSketchPointsToEqBands(sketchPoints, 8);
      if (fitted.length > 0) {
        onUpdateEq(channel.id, { ...eq, enabled: true, bands: fitted });
        setSelectedBandId(fitted[0].id);
      }
      setSketchPoints([]);
      setSketchMode(false);
    }
    setDraggingBandId(null);
  };

  const sketchSvgPath =
    sketchPoints.length > 1
      ? sketchPoints
          .map((p, i) => {
            const x = freqToNormX(p.freqHz) * 1000;
            const y = gainToNormY(p.gainDb) * 340;
            return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  return (
    <div className="flex h-full w-full flex-col bg-[#07070A] select-none overflow-hidden" data-testid="spectral-eq-panel">
      {/* Minimalist Top Bar */}
      <div className="shrink-0 border-b border-[#1D1F2C] bg-[#0D0E13] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: channel.color }}
          />
          <span className="text-xs font-medium text-[#F8FAFC]">{channel.name}</span>
          <span className="font-mono text-[10px] text-[#64748B]">
            {eq.bands.length}/{MAX_EQ_BANDS} nodos
          </span>

          <button
            type="button"
            onClick={() => onUpdateEq(channel.id, { ...eq, enabled: !eq.enabled })}
            data-tip-title="Activar o desactivar ecualizador"
            data-tip="Activa o omite temporalmente todas las bandas del ecualizador quirúrgico en esta pista."
            className={`px-2 py-0.5 rounded text-[11px] border transition-colors ${
              eq.enabled
                ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F8FAFC]'
                : 'bg-[#13141C] border-[#262938] text-[#94A3B8]'
            }`}
          >
            {eq.enabled ? 'Activo' : 'Bypass'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSketchMode((s) => !s);
              setSketchPoints([]);
            }}
            data-tip-title="Modo EQ Sketch (Dibujar curva)"
            data-tip="Dibuja la forma de ecualización a mano alzada sobre el espectro y el motor la convertirá automáticamente en nodos paramétricos."
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] border transition-colors ${
              sketchMode
                ? 'bg-[#F8FAFC] border-[#F8FAFC] text-[#07070A] font-medium'
                : 'bg-[#13141C] border-[#262938] text-[#CBD5E1] hover:border-[#8B5CF6]'
            }`}
          >
            <Pencil className="w-3 h-3" />
            <span>EQ Sketch</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateEq(channel.id, { ...eq, spectralSmooth: !eq.spectralSmooth })
            }
            data-tip-title="Procesamiento espectral"
            data-tip="Detecta resonancias ásperas o estridentes en tiempo real y las suaviza de forma automática sin apagar el brillo natural."
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] border transition-colors ${
              eq.spectralSmooth
                ? 'bg-[#E11D48]/20 border-[#E11D48] text-[#F8FAFC]'
                : 'bg-[#13141C] border-[#262938] text-[#CBD5E1] hover:border-[#E11D48]'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>Espectral</span>
          </button>

          {eq.spectralSmooth && (
            <input
              type="range"
              min={10}
              max={100}
              value={eq.spectralAmount}
              onChange={(e) =>
                onUpdateEq(channel.id, { ...eq, spectralAmount: Number(e.target.value) })
              }
              data-tip-title="Nivel de suavizado espectral"
              data-tip="Define con cuánta intensidad se reducen los picos resonantes automáticamente."
              className="studio-slider w-16"
            />
          )}

          <select
            value={eq.collisionCompareChannelId ?? ''}
            onChange={(e) =>
              onUpdateEq(channel.id, {
                ...eq,
                collisionCompareChannelId: e.target.value || null,
              })
            }
            data-tip-title="Comparar colisiones con otra pista"
            data-tip="Superpone el espectro en vivo de otra pista en color carmesí para detectar choques de frecuencias."
            className="rounded border border-[#262938] bg-[#13141C] px-2 py-1 text-[11px] text-[#CBD5E1] outline-none"
          >
            <option value="">Colisión: ninguna</option>
            {channels
              .filter((c) => c.id !== channel.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  Choque vs {c.name}
                </option>
              ))}
          </select>

          <button
            type="button"
            onClick={() => addBandAt(1000, 0)}
            disabled={eq.bands.length >= MAX_EQ_BANDS}
            data-tip-title="Añadir nodo de filtro"
            data-tip="Agrega un nuevo nodo paramétrico (hasta 24 bandas). También puedes hacer clic directo en cualquier punto de la gráfica."
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] bg-[#13141C] border border-[#262938] text-[#F8FAFC] hover:border-[#8B5CF6] disabled:opacity-40"
          >
            <Plus className="w-3 h-3" />
            <span>Nodo</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateEq(channel.id, { ...eq, bands: [] })}
            data-tip-title="Limpiar ecualizador"
            data-tip="Elimina todas las bandas actuales para empezar desde una respuesta plana."
            className="px-2 py-1 rounded text-[11px] bg-[#13141C] border border-[#262938] text-[#94A3B8] hover:text-[#FB7185]"
          >
            Plano
          </button>
        </div>
      </div>

      {/* Main Interactive FFT & Curve Canvas */}
      <div className="relative flex-1 min-h-0 bg-[#07070A] overflow-hidden">
        <svg
          ref={svgRef}
          data-testid="spectral-eq-svg"
          viewBox="0 0 1000 340"
          preserveAspectRatio="none"
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerLeave={handleSvgPointerUp}
          className={`h-full w-full ${sketchMode ? 'cursor-crosshair' : 'cursor-pointer'}`}
        >
          <rect x="0" y="0" width="1000" height="340" fill="transparent" data-eq-canvas="bg" />

          {/* Frequency Grid */}
          {FREQ_TICKS.map((hz) => {
            const x = freqToNormX(hz) * 1000;
            return (
              <g key={hz} className="pointer-events-none">
                <line x1={x} y1={0} x2={x} y2={340} stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                <text
                  x={x + 3}
                  y={332}
                  fill="#64748B"
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {hz >= 1000 ? `${hz / 1000}k` : hz}
                </text>
              </g>
            );
          })}

          {/* dB Grid */}
          {DB_TICKS.map((db) => {
            const y = gainToNormY(db) * 340;
            return (
              <g key={db} className="pointer-events-none">
                <line
                  x1={0}
                  y1={y}
                  x2={1000}
                  y2={y}
                  stroke={db === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.05)'}
                  strokeWidth="1"
                />
                <text
                  x={6}
                  y={y - 3}
                  fill="#64748B"
                  fontSize="9.5"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {db > 0 ? `+${db}` : db}
                </text>
              </g>
            );
          })}

          {/* Real-Time FFT Spectrum */}
          {spectrumPath && (
            <path d={spectrumPath} fill="rgba(139,92,246,0.16)" stroke="rgba(167,139,250,0.45)" strokeWidth="1" className="pointer-events-none" />
          )}

          {/* Comparison Track Collision Spectrum */}
          {comparePath && (
            <path d={comparePath} fill="rgba(225,29,72,0.16)" stroke="rgba(251,113,133,0.65)" strokeWidth="1" className="pointer-events-none" />
          )}

          {/* Master EQ Response Curve */}
          {curvePath && (
            <path
              d={curvePath}
              fill="none"
              stroke={eq.enabled ? '#F8FAFC' : '#475569'}
              strokeWidth="2.2"
              className="pointer-events-none"
            />
          )}

          {/* Freehand EQ Sketch Preview */}
          {sketchSvgPath && (
            <path
              d={sketchSvgPath}
              fill="none"
              stroke="#A78BFA"
              strokeWidth="2.5"
              strokeDasharray="6 4"
              className="pointer-events-none"
            />
          )}

          {/* Draggable EQ Nodes */}
          {eq.bands.map((band, idx) => {
            const cx = freqToNormX(band.frequency) * 1000;
            const cy = gainToNormY(band.gainDb) * 340;
            const dynOffset = dynamicOffsets[band.id] ?? 0;
            const dynCy = gainToNormY(band.gainDb + dynOffset) * 340;
            const isSel = band.id === selectedBandId;

            return (
              <g key={band.id} data-eq-node="true">
                {/* Dynamic EQ live excursion line */}
                {band.dynamicEnabled && Math.abs(dynOffset) > 0.1 && (
                  <line
                    x1={cx}
                    y1={cy}
                    x2={cx}
                    y2={dynCy}
                    stroke="#E11D48"
                    strokeWidth="3"
                    className="pointer-events-none"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSel ? 10 : 7.5}
                  fill={band.enabled ? (band.dynamicEnabled ? '#E11D48' : '#8B5CF6') : '#1E2130'}
                  stroke={isSel ? '#F8FAFC' : '#CBD5E1'}
                  strokeWidth={isSel ? 2.2 : 1.2}
                  className="cursor-grab active:cursor-grabbing"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedBandId(band.id);
                    setDraggingBandId(band.id);
                  }}
                  onWheel={(e) => {
                    e.preventDefault();
                    const nextQ = Number(clamp(band.q + (e.deltaY < 0 ? 0.25 : -0.25), 0.25, 18).toFixed(2));
                    updateBand(band.id, { q: nextQ });
                  }}
                />
                <text
                  x={cx}
                  y={cy + 3.5}
                  textAnchor="middle"
                  fill="#F8FAFC"
                  fontSize="9"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                  className="pointer-events-none"
                >
                  {idx + 1}
                </text>
              </g>
            );
          })}
        </svg>

        {sketchMode && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded border border-[#8B5CF6] bg-[#0D0E13] px-3 py-1 text-[11px] text-[#F8FAFC]">
            Arrastra sobre la gráfica para dibujar tu curva de ecualización
          </div>
        )}
      </div>

      {/* Selected Band Inspector */}
      <div className="shrink-0 border-t border-[#1D1F2C] bg-[#0D0E13] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        {selectedBand ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedBand.type}
                onChange={(e) => updateBand(selectedBand.id, { type: e.target.value as EqFilterType })}
                data-tip-title="Forma del filtro"
                data-tip="Elige la curva de este nodo: Campana, Estante de graves/agudos, Pasa altos/bajos o Muesca."
                className="rounded border border-[#262938] bg-[#13141C] px-2 py-1 text-[#F8FAFC] outline-none"
              >
                {FILTER_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>

              <select
                value={selectedBand.routing}
                onChange={(e) => updateBand(selectedBand.id, { routing: e.target.value as EqRoutingMode })}
                data-tip-title="Enrutamiento de banda"
                data-tip="Procesa esta banda solo en Estéreo, Izquierda, Derecha, Centro (Mid) o Laterales (Side)."
                className="rounded border border-[#262938] bg-[#13141C] px-2 py-1 text-[#CBD5E1] outline-none"
              >
                {ROUTING_MODES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-1 text-[#94A3B8]">
                <span>Freq</span>
                <span className="font-mono text-[#F8FAFC] w-14">
                  {selectedBand.frequency >= 1000
                    ? `${(selectedBand.frequency / 1000).toFixed(2)}k`
                    : `${Math.round(selectedBand.frequency)}Hz`}
                </span>
              </label>

              <label className="flex items-center gap-1 text-[#94A3B8]">
                <span>Gan</span>
                <input
                  type="range"
                  min={-24}
                  max={24}
                  step={0.1}
                  value={selectedBand.gainDb}
                  onChange={(e) => updateBand(selectedBand.id, { gainDb: Number(e.target.value) })}
                  className="studio-slider w-20"
                />
                <span className="font-mono text-[#F8FAFC] w-11 text-right">
                  {selectedBand.gainDb > 0 ? `+${selectedBand.gainDb.toFixed(1)}` : selectedBand.gainDb.toFixed(1)}
                </span>
              </label>

              <label className="flex items-center gap-1 text-[#94A3B8]">
                <span>Q</span>
                <input
                  type="range"
                  min={0.25}
                  max={12}
                  step={0.05}
                  value={selectedBand.q}
                  onChange={(e) => updateBand(selectedBand.id, { q: Number(e.target.value) })}
                  className="studio-slider w-16"
                />
                <span className="font-mono text-[#F8FAFC] w-8 text-right">
                  {selectedBand.q.toFixed(1)}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  updateBand(selectedBand.id, { dynamicEnabled: !selectedBand.dynamicEnabled })
                }
                data-tip-title="EQ Dinámica por banda"
                data-tip="Activa compresión o expansión activada por umbral únicamente en la frecuencia de este nodo."
                className={`px-2 py-1 rounded border transition-colors ${
                  selectedBand.dynamicEnabled
                    ? 'bg-[#E11D48]/20 border-[#E11D48] text-[#F8FAFC]'
                    : 'bg-[#13141C] border-[#262938] text-[#94A3B8]'
                }`}
              >
                Dinámica: {selectedBand.dynamicEnabled ? 'Sí' : 'No'}
              </button>

              {selectedBand.dynamicEnabled && (
                <>
                  <label className="flex items-center gap-1 text-[#94A3B8]">
                    <span>Umbral</span>
                    <input
                      type="range"
                      min={-60}
                      max={0}
                      value={selectedBand.dynamicThresholdDb}
                      onChange={(e) =>
                        updateBand(selectedBand.id, {
                          dynamicThresholdDb: Number(e.target.value),
                        })
                      }
                      className="studio-slider w-16"
                    />
                    <span className="font-mono text-[#F8FAFC] w-9">
                      {selectedBand.dynamicThresholdDb}dB
                    </span>
                  </label>
                  <label className="flex items-center gap-1 text-[#94A3B8]">
                    <span>Rango</span>
                    <input
                      type="range"
                      min={-15}
                      max={15}
                      step={0.5}
                      value={selectedBand.dynamicRangeDb}
                      onChange={(e) =>
                        updateBand(selectedBand.id, { dynamicRangeDb: Number(e.target.value) })
                      }
                      className="studio-slider w-16"
                    />
                    <span className="font-mono text-[#FB7185] w-10">
                      {selectedBand.dynamicRangeDb > 0 ? '+' : ''}
                      {selectedBand.dynamicRangeDb}dB
                    </span>
                  </label>
                </>
              )}

              <button
                type="button"
                onClick={() => removeBand(selectedBand.id)}
                data-tip-title="Eliminar nodo"
                data-tip="Elimina la banda seleccionada de la curva de ecualización."
                className="p-1 rounded border border-[#262938] bg-[#13141C] text-[#94A3B8] hover:text-[#FB7185] hover:border-[#E11D48]"
                aria-label="Eliminar banda"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          <div className="text-[#64748B]">
            Haz clic en cualquier punto del espectro para crear hasta 24 nodos de filtro, o usa EQ Sketch para dibujar la curva.
          </div>
        )}
      </div>
    </div>
  );
};
