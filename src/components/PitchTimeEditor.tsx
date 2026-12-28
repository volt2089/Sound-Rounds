import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RefreshCw, RotateCcw } from 'lucide-react';
import { AudioChannel, PolyNote } from '../types/orbita';
import { audioEngine } from '../audio/AudioEngine';
import {
  analyzePolyphonicNotes,
  midiToNoteName,
  quantizeNotes,
  renderEditedNotesToMono,
} from '../audio/pitchDsp';
import { clamp } from '../audio/dspMath';

interface PitchTimeEditorProps {
  channel: AudioChannel | null;
  channels: AudioChannel[];
  onSelectChannel: (id: string) => void;
  onReplaceClipBuffer: (
    channelId: string,
    clipId: string,
    bufferId: string,
    peaks: number[],
    duration: number,
  ) => void;
}

const MIN_MIDI = 40; // E2
const MAX_MIDI = 84; // C6
const VOICE_COLORS = ['#A78BFA', '#FB7185', '#38BDF8', '#34D399'];

export const PitchTimeEditor: React.FC<PitchTimeEditorProps> = ({
  channel,
  channels,
  onSelectChannel,
  onReplaceClipBuffer,
}) => {
  const rollRef = useRef<SVGSVGElement | null>(null);
  const [dnaPolyphonic, setDnaPolyphonic] = useState(true);
  const [notes, setNotes] = useState<PolyNote[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(4);
  const [sampleRate, setSampleRate] = useState(48000);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    noteId: string;
    startClientX: number;
    startClientY: number;
    origMidi: number;
    origStart: number;
  } | null>(null);

  const firstClip = channel?.clips[0] ?? null;

  const runAnalysis = (poly: boolean) => {
    if (!firstClip) {
      setNotes([]);
      setSelectedNoteId(null);
      return;
    }
    const raw = audioEngine.getBufferMonoSamples(firstClip.bufferId);
    if (!raw) {
      setNotes([]);
      setStatusMsg('Carga o reproduce el proyecto para analizar las notas del clip.');
      return;
    }
    const detected = analyzePolyphonicNotes(raw.samples, raw.sampleRate, poly, 12);
    setNotes(detected);
    setDurationSec(Math.max(2, Number((raw.samples.length / raw.sampleRate).toFixed(2))));
    setSampleRate(raw.sampleRate);
    setSelectedNoteId(detected[0]?.id ?? null);
    setStatusMsg(
      detected.length > 0
        ? `${detected.length} notas detectadas (${poly ? 'DNA polifónico' : 'monofónico'})`
        : 'No se detectaron notas tonales claras en este clip.',
    );
  };

  useEffect(() => {
    runAnalysis(dnaPolyphonic);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel?.id, firstClip?.bufferId, dnaPolyphonic]);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) ?? null,
    [notes, selectedNoteId],
  );

  const updateNote = (id: string, patch: Partial<PolyNote>) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  };

  const handleApplyToAudio = () => {
    if (!channel || !firstClip || notes.length === 0) return;
    const mono = renderEditedNotesToMono(notes, durationSec, sampleRate);
    const stored = audioEngine.storeEditedBufferFromMono(mono, sampleRate);
    onReplaceClipBuffer(channel.id, firstClip.id, stored.bufferId, stored.peaks, stored.duration);
    setStatusMsg('Cambios de afinación, formantes y tiempo aplicados al clip.');
  };

  const handleQuantize = (gridSec: number) => {
    setNotes((prev) => quantizeNotes(prev, gridSec, 1.0));
    setStatusMsg(`Notas cuantizadas a cuadrícula de ${gridSec === 0.5 ? '1/4' : gridSec === 0.25 ? '1/8' : '1/16'}.`);
  };

  const handleResetNotes = () => {
    runAnalysis(dnaPolyphonic);
    setStatusMsg('Notas restauradas a su afinación original.');
  };

  if (!channel || !firstClip) {
    return (
      <div className="flex h-full items-center justify-center bg-[#07070A] text-xs text-[#94A3B8]">
        Selecciona una pista con audio para editar notas en el Piano Roll polifónico (DNA).
      </div>
    );
  }

  const pitchSpan = MAX_MIDI - MIN_MIDI;
  const viewW = 1000;
  const viewH = 340;

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState || !rollRef.current) return;
    const rect = rollRef.current.getBoundingClientRect();
    const dx = ((e.clientX - dragState.startClientX) / Math.max(1, rect.width)) * durationSec;
    const dySemitones = -((e.clientY - dragState.startClientY) / Math.max(1, rect.height)) * pitchSpan;
    const nextMidi = e.shiftKey
      ? Number(clamp(dragState.origMidi + dySemitones, MIN_MIDI, MAX_MIDI).toFixed(2))
      : Math.round(clamp(dragState.origMidi + dySemitones, MIN_MIDI, MAX_MIDI));
    const nextStart = Number(clamp(dragState.origStart + dx, 0, Math.max(0, durationSec - 0.1)).toFixed(3));
    updateNote(dragState.noteId, { midi: nextMidi, startTime: nextStart });
  };

  const handlePointerUp = () => setDragState(null);

  return (
    <div className="flex h-full w-full flex-col bg-[#07070A] select-none overflow-hidden" data-testid="pitch-time-editor">
      {/* Toolbar */}
      <div className="shrink-0 border-b border-[#1D1F2C] bg-[#0D0E13] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
            style={{ backgroundColor: channel.color }}
          />
          <select
            value={channel.id}
            onChange={(e) => onSelectChannel(e.target.value)}
            data-testid="pitch-track-select"
            data-tip-title="Seleccionar pista para analizar"
            data-tip="Cambia rápidamente la pista que deseas afinar o cuantizar en el Piano Roll polifónico DNA."
            className="rounded border border-[#262938] bg-[#13141C] px-2 py-0.5 text-xs font-medium text-[#F8FAFC] outline-none focus:border-[#8B5CF6]"
          >
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <div className="flex rounded border border-[#262938] bg-[#13141C] p-0.5 text-[10.5px]">
            <button
              type="button"
              onClick={() => setDnaPolyphonic(true)}
              data-tip-title="Modo DNA Polifónico"
              data-tip="Separa las notas individuales dentro de acordes de guitarra o piano para afinar cada voz por separado."
              className={`px-2 py-0.5 rounded transition-colors ${
                dnaPolyphonic ? 'bg-[#8B5CF6] text-[#F8FAFC]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              DNA Polifónico
            </button>
            <button
              type="button"
              onClick={() => setDnaPolyphonic(false)}
              data-tip-title="Modo Monofónico"
              data-tip="Detecta una sola melodía principal (ideal para voz solista o bajo)."
              className={`px-2 py-0.5 rounded transition-colors ${
                !dnaPolyphonic ? 'bg-[#8B5CF6] text-[#F8FAFC]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Monofónico
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] text-[#64748B]">Cuantizar:</span>
          {[
            { label: '1/4', sec: 0.5 },
            { label: '1/8', sec: 0.25 },
            { label: '1/16', sec: 0.125 },
          ].map((q) => (
            <button
              key={q.label}
              type="button"
              onClick={() => handleQuantize(q.sec)}
              data-tip-title={`Cuantizar a ${q.label}`}
              data-tip="Ajusta automáticamente el inicio de todas las notas a la cuadrícula rítmica seleccionada."
              className="rounded border border-[#262938] bg-[#13141C] px-2 py-1 text-[10.5px] font-mono text-[#CBD5E1] hover:border-[#8B5CF6]"
            >
              {q.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => runAnalysis(dnaPolyphonic)}
            data-tip-title="Reanalizar notas"
            data-tip="Vuelve a escanear el archivo de audio para detectar sus notas y acordes."
            className="inline-flex items-center gap-1 rounded border border-[#262938] bg-[#13141C] px-2 py-1 text-[11px] text-[#CBD5E1] hover:text-[#F8FAFC]"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Analizar</span>
          </button>

          <button
            type="button"
            onClick={handleResetNotes}
            data-tip-title="Restaurar afinación"
            data-tip="Deshace los desplazamientos de tono y tiempo en este editor."
            className="inline-flex items-center gap-1 rounded border border-[#262938] bg-[#13141C] px-2 py-1 text-[11px] text-[#94A3B8] hover:text-[#F8FAFC]"
          >
            <RotateCcw className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={handleApplyToAudio}
            disabled={notes.length === 0}
            data-tip-title="Aplicar edición al audio"
            data-tip="Resintetiza las notas editadas (tono, tiempo, formantes y vibrato) y actualiza el clip real de esta pista."
            className="inline-flex items-center gap-1 rounded bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-[#07070A] hover:bg-white disabled:opacity-40"
          >
            <Check className="w-3 h-3" />
            <span>Aplicar al audio</span>
          </button>
        </div>
      </div>

      {/* Piano Roll Area */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden bg-[#07070A]">
        {/* Left Piano Key Rail */}
        <div className="w-11 shrink-0 border-r border-[#1D1F2C] bg-[#0B0C11] flex flex-col justify-between py-1 text-right pr-1.5 font-mono text-[9px] text-[#64748B]">
          {[84, 72, 60, 48, 40].map((m) => (
            <span key={m}>{midiToNoteName(m)}</span>
          ))}
        </div>

        {/* SVG Note Canvas */}
        <svg
          ref={rollRef}
          viewBox={`0 0 ${viewW} ${viewH}`}
          preserveAspectRatio="none"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="h-full flex-1"
        >
          {/* Semitone Horizontal Rows */}
          {Array.from({ length: pitchSpan + 1 }, (_, i) => {
            const midi = MAX_MIDI - i;
            const y = (i / pitchSpan) * viewH;
            const isC = midi % 12 === 0;
            const isBlack = [1, 3, 6, 8, 10].includes(midi % 12);
            return (
              <g key={midi}>
                {isBlack && (
                  <rect
                    x={0}
                    y={y}
                    width={viewW}
                    height={viewH / pitchSpan}
                    fill="rgba(255,255,255,0.018)"
                  />
                )}
                <line
                  x1={0}
                  y1={y}
                  x2={viewW}
                  y2={y}
                  stroke={isC ? 'rgba(139,92,246,0.22)' : 'rgba(255,255,255,0.04)'}
                  strokeWidth="1"
                />
              </g>
            );
          })}

          {/* Beat Grid (120 BPM = 0.5s beats) */}
          {Array.from({ length: Math.ceil(durationSec * 4) + 1 }, (_, i) => {
            const t = i * 0.25;
            const x = (t / durationSec) * viewW;
            const isBeat = i % 2 === 0;
            return (
              <line
                key={i}
                x1={x}
                y1={0}
                x2={x}
                y2={viewH}
                stroke={isBeat ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.035)'}
                strokeWidth="1"
              />
            );
          })}

          {/* Note Blobs */}
          {notes.map((note) => {
            const x = (note.startTime / durationSec) * viewW;
            const w = Math.max(14, (note.duration / durationSec) * viewW);
            const rowH = Math.max(9, viewH / pitchSpan);
            const y = ((MAX_MIDI - note.midi) / pitchSpan) * viewH - rowH * 0.5;
            const color = VOICE_COLORS[note.voiceIndex % VOICE_COLORS.length];
            const isSel = note.id === selectedNoteId;

            return (
              <g
                key={note.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setSelectedNoteId(note.id);
                  setDragState({
                    noteId: note.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origMidi: note.midi,
                    origStart: note.startTime,
                  });
                }}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={rowH + 3}
                  rx={5}
                  fill={color}
                  fillOpacity={isSel ? 0.85 : 0.48}
                  stroke={isSel ? '#F8FAFC' : color}
                  strokeWidth={isSel ? 1.8 : 1}
                />
                {w > 26 && (
                  <text
                    x={x + 5}
                    y={y + rowH * 0.85}
                    fill="#07070A"
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                    className="pointer-events-none"
                  >
                    {midiToNoteName(note.midi)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Note Inspector */}
      <div className="shrink-0 border-t border-[#1D1F2C] bg-[#0D0E13] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        {selectedNote ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-semibold text-[#F8FAFC]">
                {midiToNoteName(selectedNote.midi)}
              </span>
              <span className="font-mono text-[10px] text-[#64748B]">
                (Voz {selectedNote.voiceIndex + 1})
              </span>
              <button
                type="button"
                onClick={() => updateNote(selectedNote.id, { midi: clamp(selectedNote.midi - 1, MIN_MIDI, MAX_MIDI) })}
                data-tip-title="Bajar un semitono"
                data-tip="Mueve la nota seleccionada un semitono más grave."
                className="rounded border border-[#262938] bg-[#13141C] px-1.5 py-0.5 font-mono text-[10px] text-[#CBD5E1] hover:text-[#F8FAFC]"
              >
                -1 st
              </button>
              <button
                type="button"
                onClick={() => updateNote(selectedNote.id, { midi: clamp(selectedNote.midi + 1, MIN_MIDI, MAX_MIDI) })}
                data-tip-title="Subir un semitono"
                data-tip="Mueve la nota seleccionada un semitono más agudo."
                className="rounded border border-[#262938] bg-[#13141C] px-1.5 py-0.5 font-mono text-[10px] text-[#CBD5E1] hover:text-[#F8FAFC]"
              >
                +1 st
              </button>
            </div>

            <label className="flex items-center gap-1.5 text-[#94A3B8]">
              <span>Formantes</span>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={selectedNote.formantShift}
                onChange={(e) => updateNote(selectedNote.id, { formantShift: Number(e.target.value) })}
                data-tip-title="Desplazamiento de formantes"
                data-tip="Cambia el carácter o color vocal del timbre sin alterar la afinación de la nota."
                className="studio-slider w-20"
              />
              <span className="font-mono text-[#F8FAFC] w-10 text-right">
                {selectedNote.formantShift > 0 ? `+${selectedNote.formantShift}` : selectedNote.formantShift}
              </span>
            </label>

            <label className="flex items-center gap-1.5 text-[#94A3B8]">
              <span>Vibrato</span>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={selectedNote.vibratoScale}
                onChange={(e) => updateNote(selectedNote.id, { vibratoScale: Number(e.target.value) })}
                data-tip-title="Control de vibrato"
                data-tip="Reduce a 0% para una nota recta o aumenta hasta 200% para acentuar la modulación natural."
                className="studio-slider w-20"
              />
              <span className="font-mono text-[#F8FAFC] w-10 text-right">
                {Math.round(selectedNote.vibratoScale * 100)}%
              </span>
            </label>

            <label className="flex items-center gap-1.5 text-[#94A3B8]">
              <span>Transición</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selectedNote.transitionSmooth}
                onChange={(e) => updateNote(selectedNote.id, { transitionSmooth: Number(e.target.value) })}
                data-tip-title="Suavizado de transición"
                data-tip="Controla el portamento o enlace suave entre esta nota y la anterior."
                className="studio-slider w-20"
              />
              <span className="font-mono text-[#F8FAFC] w-9 text-right">
                {Math.round(selectedNote.transitionSmooth * 100)}%
              </span>
            </label>
          </div>
        ) : (
          <span className="text-[#64748B]">
            Arrastra cualquier nota en vertical para corregir su tono o en horizontal para ajustar el tiempo.
          </span>
        )}

        {statusMsg && <span className="text-[10.5px] text-[#A78BFA]">{statusMsg}</span>}
      </div>
    </div>
  );
};
