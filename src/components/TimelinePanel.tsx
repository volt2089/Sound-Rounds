import React, { useMemo, useRef, useState } from 'react';
import {
  Scissors,
  Copy,
  ClipboardPaste,
  Trash2,
  Magnet,
  ZoomIn,
  ZoomOut,
  Plus,
  Activity,
  Film,
  X,
} from 'lucide-react';
import {
  AudioChannel,
  AudioClip,
  AutomationCurve,
  AutomationLane,
  AutomationParam,
  ProjectSnapshot,
  TimelineMarker,
  TrajectoryType,
} from '../types/orbita';
import { clamp, formatTimecode } from '../audio/dspMath';
import {
  AUTOMATION_PARAMS,
  AUTOMATION_PARAM_MAP,
  CopiedKeyframe,
  TRAJECTORY_OPTIONS,
  copyKeyframes,
  deleteKeyframes,
  evaluateAutomationLane,
  getBaseParamValue,
  makeLaneId,
  pasteKeyframes,
  setKeyframesCurve,
  shiftKeyframes,
  snapTimeToGridOrMarkers,
  upsertKeyframe,
} from '../audio/automation';
import {
  getClipDuration,
  getProjectDuration,
  moveClip,
  setClipFades,
  trimClipEnd,
  trimClipStart,
} from '../state/channelLogic';

interface TimelinePanelProps {
  snapshot: ProjectSnapshot;
  channels: AudioChannel[];
  selectedChannelId: string | null;
  selectedClipId: string | null;
  currentTime: number;
  loopStart: number;
  loopEnd: number;
  loopEnabled: boolean;
  markers: TimelineMarker[];
  automationLanes: AutomationLane[];
  onSelectChannel: (channelId: string) => void;
  onSelectClip: (channelId: string, clipId: string) => void;
  onSeek: (timeSec: number) => void;
  onUpdateClip: (channelId: string, clip: AudioClip, recordHistory?: boolean) => void;
  onSplitSelectedClip: () => void;
  onDuplicateSelectedClip: () => void;
  onDeleteSelectedClip: () => void;
  onDeleteMarker: (markerId: string) => void;
  onUpdateAutomationLanes: (lanes: AutomationLane[], recordHistory?: boolean) => void;
  onApplyTrajectory: (channelId: string, trajectory: TrajectoryType) => void;
}

type DragMode = 'move' | 'trim-start' | 'trim-end' | 'fade-in' | 'fade-out';

interface ClipDragSession {
  mode: DragMode;
  channelId: string;
  initialClip: AudioClip;
  startClientX: number;
}

interface KeyframeDragSession {
  laneId: string;
  keyframeIds: string[];
  initialLanes: AutomationLane[];
  startClientX: number;
  startClientY: number;
  laneHeight: number;
  minVal: number;
  maxVal: number;
}

const LANE_CANVAS_HEIGHT = 126;

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  snapshot,
  channels,
  selectedChannelId,
  selectedClipId,
  currentTime,
  loopStart,
  loopEnd,
  loopEnabled,
  markers,
  automationLanes,
  onSelectChannel,
  onSelectClip,
  onSeek,
  onUpdateClip,
  onSplitSelectedClip,
  onDuplicateSelectedClip,
  onDeleteSelectedClip,
  onDeleteMarker,
  onUpdateAutomationLanes,
  onApplyTrajectory,
}) => {
  const [timelineMode, setTimelineMode] = useState<'clips' | 'automation'>('clips');
  const [pxPerSec, setPxPerSec] = useState(64);
  const [snapEnabled, setSnapEnabled] = useState(true);

  // Automation editor UI state
  const [selectedParam, setSelectedParam] = useState<AutomationParam>('azimuth');
  const [activeCurve, setActiveCurve] = useState<AutomationCurve>('smooth');
  const [selectedKfIds, setSelectedKfIds] = useState<string[]>([]);
  const [copiedKfs, setCopiedKfs] = useState<CopiedKeyframe[]>([]);
  const [trajectoryPicker, setTrajectoryPicker] = useState<TrajectoryType>('circle');

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const clipDragRef = useRef<ClipDragSession | null>(null);
  const kfDragRef = useRef<KeyframeDragSession | null>(null);
  const kfCanvasRef = useRef<HTMLDivElement | null>(null);

  const totalDuration = useMemo(
    () => Math.max(16, Math.ceil(getProjectDuration(channels, 14) + 4)),
    [channels],
  );
  const timelineWidth = Math.max(640, Math.round(totalDuration * pxPerSec));

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? channels[0] ?? null,
    [channels, selectedChannelId],
  );

  const paramMeta = AUTOMATION_PARAM_MAP[selectedParam];
  const activeScope = paramMeta.scope;
  const activeChannelId = activeScope === 'channel' ? selectedChannel?.id : undefined;
  const activeLaneId = makeLaneId(activeScope, selectedParam, activeChannelId);

  const activeLane = useMemo(
    () => automationLanes.find((l) => l.id === activeLaneId),
    [automationLanes, activeLaneId],
  );

  const activeColor =
    activeScope === 'global' ? '#E69B3A' : selectedChannel?.color ?? '#4BB2D0';

  const currentParamValue = useMemo(() => {
    if (activeLane && activeLane.keyframes.length > 0) {
      const v = evaluateAutomationLane(
        activeLane.keyframes,
        currentTime,
        paramMeta.min,
        paramMeta.max,
      );
      if (v !== null) return v;
    }
    return getBaseParamValue(snapshot, activeScope, selectedParam, activeChannelId);
  }, [activeLane, currentTime, paramMeta, snapshot, activeScope, selectedParam, activeChannelId]);

  const selectedClipEntry = useMemo(() => {
    for (const ch of channels) {
      const found = ch.clips.find((c) => c.id === selectedClipId);
      if (found) return { channel: ch, clip: found };
    }
    return null;
  }, [channels, selectedClipId]);

  // Clip Drag Handlers
  const beginClipDrag = (
    e: React.PointerEvent,
    mode: DragMode,
    channelId: string,
    clip: AudioClip,
  ) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelectClip(channelId, clip.id);
    clipDragRef.current = {
      mode,
      channelId,
      initialClip: clip,
      startClientX: e.clientX,
    };
  };

  // Keyframe Multi-Drag Handler
  const beginKeyframeDrag = (e: React.PointerEvent, kfId: string) => {
    e.stopPropagation();
    if (!activeLane) return;

    let idsToDrag: string[];
    if (e.shiftKey) {
      idsToDrag = selectedKfIds.includes(kfId)
        ? selectedKfIds.filter((id) => id !== kfId)
        : [...selectedKfIds, kfId];
      setSelectedKfIds(idsToDrag);
    } else if (selectedKfIds.includes(kfId)) {
      idsToDrag = selectedKfIds;
    } else {
      idsToDrag = [kfId];
      setSelectedKfIds(idsToDrag);
    }

    if (idsToDrag.length === 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    const rect = kfCanvasRef.current?.getBoundingClientRect();
    kfDragRef.current = {
      laneId: activeLane.id,
      keyframeIds: idsToDrag,
      initialLanes: automationLanes,
      startClientX: e.clientX,
      startClientY: e.clientY,
      laneHeight: rect ? Math.max(60, rect.height - 16) : LANE_CANVAS_HEIGHT - 16,
      minVal: paramMeta.min,
      maxVal: paramMeta.max,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    // 1. Keyframe drag (supports moving multiple selected keyframes simultaneously)
    const kfDrag = kfDragRef.current;
    if (kfDrag) {
      const deltaTime = (e.clientX - kfDrag.startClientX) / pxPerSec;
      const deltaNormY = -(e.clientY - kfDrag.startClientY) / kfDrag.laneHeight;
      const deltaValue = deltaNormY * (kfDrag.maxVal - kfDrag.minVal);
      const nextLanes = shiftKeyframes(
        kfDrag.initialLanes,
        kfDrag.laneId,
        kfDrag.keyframeIds,
        deltaTime,
        deltaValue,
        snapEnabled,
        markers,
      );
      onUpdateAutomationLanes(nextLanes, false);
      return;
    }

    // 2. Clip drag
    const drag = clipDragRef.current;
    if (!drag) return;
    const deltaPx = e.clientX - drag.startClientX;
    const deltaSec = deltaPx / pxPerSec;
    const snapStep = snapEnabled ? 0.25 : 0;

    let updated = drag.initialClip;
    if (drag.mode === 'move') {
      const rawStart = drag.initialClip.startTime + deltaSec;
      const snapped = snapTimeToGridOrMarkers(rawStart, snapEnabled, snapStep, markers);
      updated = moveClip(drag.initialClip, snapped, 0);
    } else if (drag.mode === 'trim-start') {
      const snappedDelta = snapStep > 0 ? Math.round(deltaSec / snapStep) * snapStep : deltaSec;
      updated = trimClipStart(drag.initialClip, snappedDelta);
    } else if (drag.mode === 'trim-end') {
      const snappedDelta = snapStep > 0 ? Math.round(deltaSec / snapStep) * snapStep : deltaSec;
      updated = trimClipEnd(drag.initialClip, snappedDelta);
    } else if (drag.mode === 'fade-in') {
      updated = setClipFades(
        drag.initialClip,
        Math.max(0, drag.initialClip.fadeIn + deltaSec),
        drag.initialClip.fadeOut,
      );
    } else if (drag.mode === 'fade-out') {
      updated = setClipFades(
        drag.initialClip,
        drag.initialClip.fadeIn,
        Math.max(0, drag.initialClip.fadeOut - deltaSec),
      );
    }

    onUpdateClip(drag.channelId, updated, false);
  };

  const handlePointerUp = () => {
    if (kfDragRef.current) {
      kfDragRef.current = null;
      onUpdateAutomationLanes(automationLanes, true);
      return;
    }
    if (!clipDragRef.current) return;
    const { channelId, initialClip } = clipDragRef.current;
    const ch = channels.find((c) => c.id === channelId);
    const current = ch?.clips.find((c) => c.id === initialClip.id);
    clipDragRef.current = null;
    if (current) {
      onUpdateClip(channelId, current, true);
    }
  };

  const handleRulerSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, e.clientX - rect.left);
    const rawSec = x / pxPerSec;
    const sec = snapTimeToGridOrMarkers(rawSec, snapEnabled, 0.25, markers);
    onSeek(sec);
  };

  const adjustSelectedFade = (which: 'in' | 'out', delta: number) => {
    if (!selectedClipEntry) return;
    const { channel, clip } = selectedClipEntry;
    const next = setClipFades(
      clip,
      which === 'in' ? Math.max(0, clip.fadeIn + delta) : clip.fadeIn,
      which === 'out' ? Math.max(0, clip.fadeOut + delta) : clip.fadeOut,
    );
    onUpdateClip(channel.id, next, true);
  };

  // Automation toolbar actions
  const handleAddKeyframeAtPlayhead = () => {
    if (activeScope === 'channel' && !activeChannelId) return;
    const id = `kf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const snapped = snapTimeToGridOrMarkers(currentTime, snapEnabled, 0.25, markers);
    const next = upsertKeyframe(
      automationLanes,
      activeScope,
      selectedParam,
      snapped,
      currentParamValue,
      activeCurve,
      activeChannelId,
      id,
    );
    onUpdateAutomationLanes(next, true);
    setSelectedKfIds([id]);
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeScope === 'channel' && !activeChannelId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rawTime = Math.max(0, (e.clientX - rect.left) / pxPerSec);
    const time = snapTimeToGridOrMarkers(rawTime, snapEnabled, 0.25, markers);
    const usableH = Math.max(40, rect.height - 16);
    const normY = clamp(1 - (e.clientY - rect.top - 8) / usableH, 0, 1);
    const value = paramMeta.min + normY * (paramMeta.max - paramMeta.min);
    const id = `kf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const next = upsertKeyframe(
      automationLanes,
      activeScope,
      selectedParam,
      time,
      value,
      activeCurve,
      activeChannelId,
      id,
    );
    onUpdateAutomationLanes(next, true);
    setSelectedKfIds([id]);
  };

  const handleSetCurve = (curve: AutomationCurve) => {
    setActiveCurve(curve);
    if (activeLane && selectedKfIds.length > 0) {
      const next = setKeyframesCurve(automationLanes, activeLane.id, selectedKfIds, curve);
      onUpdateAutomationLanes(next, true);
    }
  };

  const handleCopyKeyframes = () => {
    if (!activeLane) return;
    const ids =
      selectedKfIds.length > 0 ? selectedKfIds : activeLane.keyframes.map((k) => k.id);
    const copied = copyKeyframes(activeLane, ids);
    if (copied.length > 0) {
      setCopiedKfs(copied);
    }
  };

  const handlePasteKeyframes = () => {
    if (copiedKfs.length === 0) return;
    if (activeScope === 'channel' && !activeChannelId) return;
    const pasteAt = snapTimeToGridOrMarkers(currentTime, snapEnabled, 0.25, markers);
    const { lanes: next, pastedIds } = pasteKeyframes(
      automationLanes,
      activeScope,
      selectedParam,
      copiedKfs,
      pasteAt,
      activeChannelId,
    );
    onUpdateAutomationLanes(next, true);
    setSelectedKfIds(pastedIds);
  };

  const handleDeleteSelectedKeyframes = () => {
    if (!activeLane || selectedKfIds.length === 0) return;
    const next = deleteKeyframes(automationLanes, activeLane.id, selectedKfIds);
    onUpdateAutomationLanes(next, true);
    setSelectedKfIds([]);
  };

  const handleSelectAllKeyframes = () => {
    if (!activeLane) return;
    setSelectedKfIds(activeLane.keyframes.map((k) => k.id));
  };

  const rulerTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let s = 0; s <= totalDuration; s++) {
      ticks.push(s);
    }
    return ticks;
  }, [totalDuration]);

  // SVG polyline path for active automation curve
  const automationSvgData = useMemo(() => {
    const kfs = activeLane?.keyframes ?? [];
    const usableH = LANE_CANVAS_HEIGHT - 16;
    const valToY = (val: number) => {
      const norm = clamp(
        (val - paramMeta.min) / Math.max(1e-5, paramMeta.max - paramMeta.min),
        0,
        1,
      );
      return Number((8 + (1 - norm) * usableH).toFixed(2));
    };

    if (kfs.length === 0) {
      const y = valToY(currentParamValue);
      return {
        linePoints: `0,${y} ${timelineWidth},${y}`,
        areaPoints: `0,${LANE_CANVAS_HEIGHT} 0,${y} ${timelineWidth},${y} ${timelineWidth},${LANE_CANVAS_HEIGHT}`,
        valToY,
      };
    }

    const pts: string[] = [];
    const stepPx = Math.max(4, Math.floor(timelineWidth / 180));
    for (let x = 0; x <= timelineWidth; x += stepPx) {
      const t = x / pxPerSec;
      const v = evaluateAutomationLane(kfs, t, paramMeta.min, paramMeta.max);
      if (v !== null) {
        pts.push(`${x},${valToY(v)}`);
      }
    }
    const lastV = evaluateAutomationLane(kfs, timelineWidth / pxPerSec, paramMeta.min, paramMeta.max);
    if (lastV !== null) {
      pts.push(`${timelineWidth},${valToY(lastV)}`);
    }

    const linePoints = pts.join(' ');
    const areaPoints = `0,${LANE_CANVAS_HEIGHT} ${linePoints} ${timelineWidth},${LANE_CANVAS_HEIGHT}`;
    return { linePoints, areaPoints, valToY };
  }, [activeLane, currentParamValue, paramMeta, timelineWidth, pxPerSec]);

  return (
    <div
      className="flex flex-col flex-1 min-w-0 h-full min-h-0 bg-[#0D1016] select-none"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Unified Single-Row Studio Timeline & Automation Toolbar */}
      <div className="flex items-center justify-between gap-2 border-b border-[#222936] bg-[#12161E] px-2.5 py-1 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Clips vs Automation Mode Toggle */}
          <div
            role="tablist"
            aria-label="Modo de línea de tiempo"
            className="flex items-center rounded border border-[#283142] bg-[#0B0D11] p-0.5 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={timelineMode === 'clips'}
              onClick={() => setTimelineMode('clips')}
              className={`flex items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-medium studio-transition whitespace-nowrap ${
                timelineMode === 'clips'
                  ? 'bg-[#1D2030] text-[#F8FAFC]'
                  : 'text-[#64748B] hover:text-[#CBD5E1]'
              }`}
              data-tip-title="Modo Clips"
              data-tip="Muestra los bloques de audio para mover, recortar, dividir y añadir fundidos."
            >
              <Film className="w-3 h-3" aria-hidden="true" />
              <span>Clips</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={timelineMode === 'automation'}
              data-testid="orbita-tab-automation"
              onClick={() => setTimelineMode('automation')}
              data-tip-title="Modo Animación"
              data-tip="Dibuja puntos clave y trayectorias 3D (círculo, lado a lado, espiral) para mover el sonido en el tiempo."
              className={`flex items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-medium studio-transition whitespace-nowrap ${
                timelineMode === 'automation'
                  ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                  : 'text-[#64748B] hover:text-[#CBD5E1]'
              }`}
            >
              <Activity className="w-3 h-3" aria-hidden="true" />
              <span>Animación</span>
            </button>
          </div>

          {timelineMode === 'clips' ? (
            <>
              <button
                type="button"
                onClick={onSplitSelectedClip}
                disabled={!selectedClipEntry}
                data-tip-title="Dividir clip (S)"
                data-tip="Corta el clip seleccionado en dos partes justo en la posición actual del cursor."
                className="flex items-center gap-1 rounded border border-[#242736] bg-[#13141C] px-2 py-0.5 text-[11px] font-medium text-[#F8FAFC] hover:border-[#8B5CF6] disabled:opacity-35 studio-transition whitespace-nowrap shrink-0"
              >
                <Scissors className="w-3 h-3" aria-hidden="true" />
                <span>Dividir</span>
              </button>

              <button
                type="button"
                onClick={() => adjustSelectedFade('in', 0.25)}
                disabled={!selectedClipEntry}
                data-tip-title="Fundido de entrada (+0.25 s)"
                data-tip="Aumenta el suavizado progresivo al inicio del clip seleccionado."
                className="rounded border border-[#242736] bg-[#13141C] px-1.5 py-0.5 text-[11px] text-[#CBD5E1] hover:text-[#F8FAFC] disabled:opacity-35 studio-transition whitespace-nowrap shrink-0"
              >
                F-In+
              </button>

              <button
                type="button"
                onClick={() => adjustSelectedFade('out', 0.25)}
                disabled={!selectedClipEntry}
                data-tip-title="Fundido de salida (+0.25 s)"
                data-tip="Aumenta el desvanecimiento suave al final del clip seleccionado."
                className="rounded border border-[#242736] bg-[#13141C] px-1.5 py-0.5 text-[11px] text-[#CBD5E1] hover:text-[#F8FAFC] disabled:opacity-35 studio-transition whitespace-nowrap shrink-0"
              >
                F-Out+
              </button>

              <button
                type="button"
                onClick={onDuplicateSelectedClip}
                disabled={!selectedClipEntry}
                aria-label="Duplicar clip seleccionado"
                data-tip-title="Duplicar clip"
                data-tip="Coloca una copia idéntica del clip seleccionado justo a continuación."
                className="rounded border border-[#242736] bg-[#13141C] p-1 text-[#CBD5E1] hover:text-[#F8FAFC] disabled:opacity-35 studio-transition shrink-0"
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onDeleteSelectedClip}
                disabled={!selectedClipEntry}
                aria-label="Eliminar clip seleccionado"
                data-tip-title="Eliminar clip (Supr)"
                data-tip="Borra el clip de audio seleccionado de la línea de tiempo."
                className="rounded border border-[#242736] bg-[#13141C] p-1 text-[#CBD5E1] hover:text-[#FB7185] hover:border-[#E11D48]/60 disabled:opacity-35 studio-transition shrink-0"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              {/* Parameter Selector */}
              <select
                aria-label="Parámetro a automatizar"
                data-testid="orbita-auto-param"
                value={selectedParam}
                onChange={(e) => {
                  setSelectedParam(e.target.value as AutomationParam);
                  setSelectedKfIds([]);
                }}
                data-tip-title="Parámetro a automatizar"
                data-tip="Elige qué control quieres animar a lo largo del tiempo: posición 3D, volumen, oclusión o rotación de cabeza."
                className="rounded border border-[#242736] bg-[#07070A] px-1.5 py-0.5 text-[11px] text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none shrink-0"
              >
                <optgroup label={selectedChannel ? `Pista: ${selectedChannel.name}` : 'Pista'}>
                  {AUTOMATION_PARAMS.filter((p) => p.scope === 'channel').map((p) => (
                    <option key={p.param} value={p.param}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Global / Escena">
                  {AUTOMATION_PARAMS.filter((p) => p.scope === 'global').map((p) => (
                    <option key={p.param} value={p.param}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
              </select>

              <button
                type="button"
                data-testid="orbita-add-keyframe"
                onClick={handleAddKeyframeAtPlayhead}
                data-tip-title="Añadir punto clave"
                data-tip="Inserta un punto clave en la posición del cursor con el valor actual del parámetro."
                className="flex items-center gap-0.5 rounded border border-[#242736] bg-[#13141C] px-1.5 py-0.5 text-[11px] font-medium text-[#F8FAFC] hover:border-[#8B5CF6] studio-transition whitespace-nowrap shrink-0"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
                <span>Clave</span>
              </button>

              {/* Curve Mode: Lineal / Suave / Escalón */}
              <div
                role="group"
                aria-label="Tipo de curva de automatización"
                className="flex items-center rounded border border-[#222533] bg-[#07070A] p-0.5 shrink-0"
              >
                {(
                  [
                    { id: 'linear', label: 'Lin', tip: 'Interpolación recta y constante entre puntos clave.' },
                    { id: 'smooth', label: 'Suave', tip: 'Interpolación orgánica con aceleración y frenado suave.' },
                    { id: 'step', label: 'Esc', tip: 'Cambio instantáneo en escalón al llegar al siguiente punto clave.' },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    data-tip-title={`Curva: ${c.label}`}
                    data-tip={c.tip}
                    onClick={() => handleSetCurve(c.id)}
                    className={`rounded-sm px-1.5 py-0 text-[10px] font-medium studio-transition ${
                      activeCurve === c.id
                        ? 'bg-[#1D2030] text-[#F8FAFC]'
                        : 'text-[#64748B] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              {/* Multi-Keyframe Copy / Paste / Select All / Delete */}
              <button
                type="button"
                onClick={handleSelectAllKeyframes}
                disabled={!activeLane || activeLane.keyframes.length === 0}
                data-tip-title="Seleccionar todos los puntos clave"
                data-tip="Marca todos los puntos clave de esta pista para desplazarlos o copiarlos juntos."
                className="rounded border border-[#242736] bg-[#13141C] px-1.5 py-0.5 text-[10px] text-[#CBD5E1] hover:text-[#F8FAFC] disabled:opacity-35 studio-transition whitespace-nowrap shrink-0"
              >
                Todos
              </button>

              <button
                type="button"
                onClick={handleCopyKeyframes}
                disabled={!activeLane || activeLane.keyframes.length === 0}
                aria-label="Copiar puntos clave seleccionados"
                data-tip-title="Copiar puntos clave"
                data-tip="Copia los puntos clave seleccionados para pegarlos en otro instante."
                className="rounded border border-[#242736] bg-[#13141C] p-1 text-[#CBD5E1] hover:text-[#F8FAFC] disabled:opacity-35 studio-transition shrink-0"
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handlePasteKeyframes}
                disabled={copiedKfs.length === 0}
                aria-label="Pegar puntos clave en el cursor"
                data-tip-title="Pegar puntos clave"
                data-tip="Pega los puntos clave copiados a partir de la posición actual del cursor de tiempo."
                className="rounded border border-[#2B3445] bg-[#181E29] p-1 text-[#C5CFE0] hover:text-[#F1F5FA] disabled:opacity-35 studio-transition shrink-0"
              >
                <ClipboardPaste className="w-3 h-3" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleDeleteSelectedKeyframes}
                disabled={selectedKfIds.length === 0}
                aria-label="Eliminar puntos clave seleccionados"
                data-tip-title="Eliminar puntos clave"
                data-tip="Elimina los puntos clave de automatización seleccionados en esta curva."
                className="rounded border border-[#2B3445] bg-[#181E29] p-1 text-[#C5CFE0] hover:text-[#FCA5A5] disabled:opacity-35 studio-transition shrink-0"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
              </button>

              {/* 5 Built-in Trajectories */}
              <div className="flex items-center gap-1 border-l border-[#252C38] pl-1.5 shrink-0">
                <select
                  aria-label="Seleccionar trayectoria 3D"
                  data-testid="orbita-trajectory-select"
                  value={trajectoryPicker}
                  onChange={(e) => setTrajectoryPicker(e.target.value as TrajectoryType)}
                  className="rounded border border-[#2B3445] bg-[#0B0D11] px-1.5 py-0.5 text-[11px] text-[#E6EAF2] focus:border-[#4BB2D0] focus:outline-none"
                >
                  {TRAJECTORY_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="orbita-apply-trajectory"
                  disabled={!selectedChannel}
                  onClick={() => {
                    if (!selectedChannel) return;
                    onApplyTrajectory(selectedChannel.id, trajectoryPicker);
                    if (trajectoryPicker !== 'free') {
                      setSelectedParam(trajectoryPicker === 'approach' ? 'distance' : 'azimuth');
                    }
                  }}
                  data-tip-title="Aplicar trayectoria 3D"
                  data-tip="Genera automáticamente los puntos clave de movimiento espacial elegidos para la pista seleccionada."
                  className="rounded border border-[#4BB2D0]/60 bg-[#4BB2D0]/15 px-1.5 py-0.5 text-[11px] font-medium text-[#7CD2EB] hover:bg-[#4BB2D0]/25 disabled:opacity-35 studio-transition whitespace-nowrap"
                >
                  Aplicar
                </button>
              </div>
            </>
          )}
        </div>

        {/* Right Controls: Snap & Zoom */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-pressed={snapEnabled}
            onClick={() => setSnapEnabled((s) => !s)}
            data-tip-title="Imán a rejilla y marcadores"
            data-tip="Activa o desactiva el ajuste magnético de clips, cursor y puntos clave a la rejilla de tiempo y marcadores."
            className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium studio-transition whitespace-nowrap shrink-0 ${
              snapEnabled
                ? 'border-[#4BB2D0]/70 bg-[#4BB2D0]/15 text-[#7CD2EB]'
                : 'border-[#2B3445] bg-[#181E29] text-[#8F9BB0]'
            }`}
          >
            <Magnet className="w-3 h-3" aria-hidden="true" />
            <span>Imán</span>
          </button>

          <div className="flex items-center gap-0.5 rounded border border-[#252C38] bg-[#0B0D11] px-1 py-0.5">
            <button
              type="button"
              aria-label="Alejar línea de tiempo"
              data-tip-title="Alejar línea de tiempo"
              data-tip="Reduce el zoom horizontal para ver una mayor duración del proyecto en pantalla."
              onClick={() => setPxPerSec((z) => Math.max(24, z - 16))}
              className="p-0.5 text-[#8F9BB0] hover:text-[#F1F5FA]"
            >
              <ZoomOut className="w-3 h-3" aria-hidden="true" />
            </button>
            <span className="w-7 text-center font-mono text-[10px] tabular-nums text-[#9BA6BA]">
              {pxPerSec}
            </span>
            <button
              type="button"
              aria-label="Acercar línea de tiempo"
              data-tip-title="Acercar línea de tiempo"
              data-tip="Amplía el zoom horizontal para recortar clips y mover puntos clave con precisión."
              onClick={() => setPxPerSec((z) => Math.min(160, z + 16))}
              className="p-0.5 text-[#8F9BB0] hover:text-[#F1F5FA]"
            >
              <ZoomIn className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Ruler + Tracks OR Automation Curve Lane */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-auto relative">
        <div style={{ width: `${timelineWidth + 132}px` }} className="min-w-full relative">
          {/* Sticky Ruler Row with Loop Bar & Interactive Markers */}
          <div className="sticky top-0 z-20 flex h-7 border-b border-[#242C3A] bg-[#10141C]">
            <div className="sticky left-0 z-30 w-[132px] shrink-0 border-r border-[#242C3A] bg-[#10141C] px-2.5 flex items-center text-[10px] font-mono tabular-nums text-[#9BA6BA]">
              {formatTimecode(currentTime)}
            </div>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Regla de tiempo — haz clic para mover el cursor"
              aria-valuemin={0}
              aria-valuemax={totalDuration}
              aria-valuenow={Number(currentTime.toFixed(2))}
              onClick={handleRulerSeek}
              style={{ width: `${timelineWidth}px` }}
              className="relative h-full cursor-pointer shrink-0"
            >
              {/* Loop highlight bar */}
              {loopEnabled && (
                <div
                  style={{
                    left: `${loopStart * pxPerSec}px`,
                    width: `${Math.max(4, (loopEnd - loopStart) * pxPerSec)}px`,
                  }}
                  className="absolute top-0 h-1 bg-[#4BB2D0]/75"
                />
              )}

              {rulerTicks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: `${sec * pxPerSec}px` }}
                  className="pointer-events-none absolute bottom-0 top-0 border-l border-[#252D3B] pl-1 flex items-end pb-0.5 text-[10px] font-mono tabular-nums text-[#7C889E]"
                >
                  {sec}s
                </div>
              ))}

              {/* Interactive Timeline Markers */}
              {markers.map((mk) => (
                <div
                  key={mk.id}
                  data-testid={`timeline-marker-${mk.id}`}
                  style={{ left: `${mk.time * pxPerSec}px` }}
                  className="group absolute top-0.5 z-20 flex items-center"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeek(mk.time);
                  }}
                >
                  <span
                    style={{ backgroundColor: mk.color }}
                    className="inline-flex items-center gap-0.5 rounded-r-sm px-1 py-0 text-[9px] font-semibold text-[#0B0D11] leading-3.5 shadow whitespace-nowrap"
                    title={`${mk.label} (${mk.time.toFixed(2)} s) — clic para ir`}
                  >
                    <span>{mk.label}</span>
                    <button
                      type="button"
                      aria-label={`Eliminar marcador ${mk.label}`}
                      data-tip-title={`Eliminar marcador ${mk.label}`}
                      data-tip="Elimina este marcador de referencia de la regla de tiempo."
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteMarker(mk.id);
                      }}
                      className="opacity-70 hover:opacity-100"
                    >
                      <X className="w-2.5 h-2.5" aria-hidden="true" />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </div>

          {timelineMode === 'clips' ? (
            /* Clips View */
            <div className="relative divide-y divide-[#1A202B]">
              {channels.map((ch) => {
                const isSelectedCh = ch.id === selectedChannelId;
                return (
                  <div
                    key={ch.id}
                    onClick={() => onSelectChannel(ch.id)}
                    className={`flex h-9 ${isSelectedCh ? 'bg-[#151B25]' : 'bg-[#0E1118]'}`}
                  >
                    <div className="sticky left-0 z-10 flex w-[132px] shrink-0 items-center gap-2 border-r border-[#242C3A] bg-[#12161E] px-2.5">
                      <span
                        style={{ backgroundColor: ch.color }}
                        className="h-2.5 w-2.5 rounded-sm shrink-0"
                      />
                      <span className="text-[11px] font-medium text-[#D5DCE8] truncate">
                        {ch.name}
                      </span>
                    </div>

                    <div style={{ width: `${timelineWidth}px` }} className="relative h-full shrink-0">
                      {rulerTicks.map((sec) => (
                        <div
                          key={sec}
                          style={{ left: `${sec * pxPerSec}px` }}
                          className="pointer-events-none absolute inset-y-0 border-l border-[#1B222E]"
                        />
                      ))}

                      {markers.map((mk) => (
                        <div
                          key={mk.id}
                          style={{ left: `${mk.time * pxPerSec}px`, borderColor: `${mk.color}55` }}
                          className="pointer-events-none absolute inset-y-0 border-l border-dashed"
                        />
                      ))}

                      {ch.clips.map((clip) => {
                        const dur = getClipDuration(clip);
                        const leftPx = clip.startTime * pxPerSec;
                        const widthPx = Math.max(14, dur * pxPerSec);
                        const fadeInPx = Math.min(widthPx * 0.48, clip.fadeIn * pxPerSec);
                        const fadeOutPx = Math.min(widthPx * 0.48, clip.fadeOut * pxPerSec);
                        const isClipSelected = clip.id === selectedClipId;

                        return (
                          <div
                            key={clip.id}
                            data-testid={`timeline-clip-${clip.id}`}
                            style={{
                              left: `${leftPx}px`,
                              width: `${widthPx}px`,
                              borderColor: isClipSelected ? '#F8FAFC' : ch.color,
                              backgroundColor: `${ch.color}24`,
                            }}
                            onPointerDown={(e) => beginClipDrag(e, 'move', ch.id, clip)}
                            className="group absolute top-1 bottom-1 rounded-[3px] border overflow-hidden cursor-grab active:cursor-grabbing"
                          >
                            <svg
                              viewBox="0 0 120 32"
                              preserveAspectRatio="none"
                              className="pointer-events-none absolute inset-0 h-full w-full opacity-75"
                            >
                              {clip.peaks.map((pk, idx) => {
                                const h = Math.max(2, pk * 28);
                                const y = (32 - h) / 2;
                                return (
                                  <rect
                                    key={idx}
                                    x={idx}
                                    y={y}
                                    width={0.75}
                                    height={h}
                                    fill={ch.color}
                                  />
                                );
                              })}
                            </svg>

                            {fadeInPx > 2 && (
                              <svg
                                style={{ width: `${fadeInPx}px` }}
                                viewBox="0 0 100 100"
                                preserveAspectRatio="none"
                                className="pointer-events-none absolute left-0 top-0 bottom-0 h-full"
                              >
                                <polygon points="0,0 100,0 0,100" fill="rgba(11,13,17,0.68)" />
                                <line x1="0" y1="100" x2="100" y2="0" stroke="#E6EAF2" strokeWidth="3" />
                              </svg>
                            )}

                            {fadeOutPx > 2 && (
                              <svg
                                style={{ width: `${fadeOutPx}px` }}
                                viewBox="0 0 100 100"
                                preserveAspectRatio="none"
                                className="pointer-events-none absolute right-0 top-0 bottom-0 h-full"
                              >
                                <polygon points="0,0 100,0 100,100" fill="rgba(11,13,17,0.68)" />
                                <line x1="0" y1="0" x2="100" y2="100" stroke="#E6EAF2" strokeWidth="3" />
                              </svg>
                            )}

                            <span className="pointer-events-none relative z-10 px-1.5 text-[10px] font-medium text-[#F1F5FA] drop-shadow truncate block leading-4">
                              {clip.name}
                            </span>

                            <div
                              title="Arrastrar para recortar inicio"
                              onPointerDown={(e) => beginClipDrag(e, 'trim-start', ch.id, clip)}
                              className="absolute left-0 top-2 bottom-0 w-1.5 cursor-ew-resize bg-white/0 hover:bg-white/60"
                            />
                            <div
                              title="Arrastrar para recortar final"
                              onPointerDown={(e) => beginClipDrag(e, 'trim-end', ch.id, clip)}
                              className="absolute right-0 top-2 bottom-0 w-1.5 cursor-ew-resize bg-white/0 hover:bg-white/60"
                            />
                            <div
                              title="Arrastrar para ajustar fundido de entrada"
                              onPointerDown={(e) => beginClipDrag(e, 'fade-in', ch.id, clip)}
                              className="absolute left-0 top-0 h-2.5 w-2.5 cursor-ew-resize bg-[#E6EAF2]/70 hover:bg-[#E69B3A]"
                            />
                            <div
                              title="Arrastrar para ajustar fundido de salida"
                              onPointerDown={(e) => beginClipDrag(e, 'fade-out', ch.id, clip)}
                              className="absolute right-0 top-0 h-2.5 w-2.5 cursor-ew-resize bg-[#E6EAF2]/70 hover:bg-[#E69B3A]"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Playhead Needle */}
              <div
                style={{ left: `${132 + currentTime * pxPerSec}px` }}
                className="pointer-events-none absolute top-0 bottom-0 z-30 w-[1.5px] bg-[#E69B3A]"
              />
            </div>
          ) : (
            /* Automation Keyframe Curve View */
            <div className="relative flex" style={{ height: `${LANE_CANVAS_HEIGHT}px` }}>
              {/* Sticky Left Automation Inspector & Active Lanes Jump List */}
              <div className="sticky left-0 z-10 flex w-[132px] shrink-0 flex-col justify-between border-r border-[#242C3A] bg-[#12161E] p-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      style={{ backgroundColor: activeColor }}
                      className="h-2 w-2 rounded-sm shrink-0"
                    />
                    <span className="text-[11px] font-semibold text-[#F1F5FA] truncate">
                      {paramMeta.label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-xs tabular-nums text-[#E69B3A]">
                      {currentParamValue.toFixed(paramMeta.step < 0.1 ? 2 : 1)}
                      {paramMeta.unit}
                    </span>
                    {activeLane && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateAutomationLanes(
                            automationLanes.filter((l) => l.id !== activeLane.id),
                            true,
                          );
                          setSelectedKfIds([]);
                        }}
                        data-tip-title="Limpiar automatización"
                        data-tip="Borra todos los puntos clave de la curva de automatización visible."
                        className="text-[9px] text-[#8F9BB0] hover:text-[#FCA5A5]"
                      >
                        Limpiar
                      </button>
                    )}
                  </div>
                  <div className="text-[9px] font-mono tabular-nums text-[#7C889E]">
                    Rango {paramMeta.min}..{paramMeta.max}
                    {paramMeta.unit}
                  </div>
                </div>

                {/* Quick Jump Chips for Active Automated Lanes */}
                <div className="space-y-0.5 overflow-y-auto max-h-[54px] pt-1 border-t border-[#1E2532]">
                  {automationLanes.length === 0 ? (
                    <span className="text-[9px] text-[#6E7A91] leading-tight block">
                      Doble clic en la curva o aplica trayectoria
                    </span>
                  ) : (
                    automationLanes.map((lane) => {
                      const meta = AUTOMATION_PARAM_MAP[lane.param];
                      const isCurrent = lane.id === activeLaneId;
                      return (
                        <button
                          key={lane.id}
                          type="button"
                          data-tip-title={`Automatización: ${meta.label}`}
                          data-tip={`Abre directamente la curva automatizada de ${meta.label} (${lane.keyframes.length} puntos clave).`}
                          onClick={() => {
                            if (lane.scope === 'channel' && lane.channelId) {
                              onSelectChannel(lane.channelId);
                            }
                            setSelectedParam(lane.param);
                            setSelectedKfIds([]);
                          }}
                          className={`flex w-full items-center justify-between rounded-sm px-1 py-0.5 text-[9px] truncate ${
                            isCurrent
                              ? 'bg-[#232B3A] text-[#F1F5FA]'
                              : 'text-[#8F9BB0] hover:bg-[#191F2B]'
                          }`}
                        >
                          <span className="truncate">{meta.label}</span>
                          <span className="font-mono text-[#7C889E] ml-1">{lane.keyframes.length}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Interactive Keyframe Curve Canvas */}
              <div
                ref={kfCanvasRef}
                data-testid="orbita-automation-canvas"
                onDoubleClick={handleCanvasDoubleClick}
                onClick={() => setSelectedKfIds([])}
                style={{ width: `${timelineWidth}px`, height: `${LANE_CANVAS_HEIGHT}px` }}
                title="Doble clic para añadir punto clave · Shift+clic para selección múltiple · Arrastra para mover"
                className="relative shrink-0 bg-[#0B0E14] cursor-crosshair overflow-hidden"
              >
                {/* Horizontal guide lines (max / mid / min) */}
                <div className="pointer-events-none absolute inset-x-0 top-2 border-t border-[#1B2230]" />
                <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#242E40]" />
                <div className="pointer-events-none absolute inset-x-0 bottom-2 border-t border-[#1B2230]" />

                {/* Vertical second gridlines */}
                {rulerTicks.map((sec) => (
                  <div
                    key={sec}
                    style={{ left: `${sec * pxPerSec}px` }}
                    className="pointer-events-none absolute inset-y-0 border-l border-[#171D29]"
                  />
                ))}

                {/* Marker vertical guides */}
                {markers.map((mk) => (
                  <div
                    key={mk.id}
                    style={{ left: `${mk.time * pxPerSec}px`, borderColor: `${mk.color}66` }}
                    className="pointer-events-none absolute inset-y-0 border-l border-dashed"
                  />
                ))}

                {/* Live Interpolated Curve SVG */}
                <svg
                  width={timelineWidth}
                  height={LANE_CANVAS_HEIGHT}
                  className="pointer-events-none absolute inset-0"
                >
                  <polygon points={automationSvgData.areaPoints} fill={`${activeColor}1A`} />
                  <polyline
                    points={automationSvgData.linePoints}
                    fill="none"
                    stroke={activeColor}
                    strokeWidth="2"
                  />
                </svg>

                {/* Interactive Keyframe Diamonds */}
                {(activeLane?.keyframes ?? []).map((kf) => {
                  const x = kf.time * pxPerSec;
                  const y = automationSvgData.valToY(kf.value);
                  const isSelected = selectedKfIds.includes(kf.id);
                  return (
                    <button
                      key={kf.id}
                      type="button"
                      data-testid={`automation-kf-${kf.id}`}
                      aria-label={`Punto clave ${kf.time.toFixed(2)}s valor ${kf.value.toFixed(1)}`}
                      data-tip-title={`Punto clave · ${kf.time.toFixed(2)} s`}
                      data-tip={`Valor ${kf.value.toFixed(1)}${paramMeta.unit} (${kf.curve}). Arrastra para moverlo o usa Shift+clic para selección múltiple.`}
                      onPointerDown={(e) => beginKeyframeDrag(e, kf.id)}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        left: `${x}px`,
                        top: `${y}px`,
                        backgroundColor: isSelected ? '#F8FAFC' : activeColor,
                        borderColor: isSelected ? '#E69B3A' : '#0B0D11',
                      }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 h-3 w-3 rotate-45 border-2 cursor-grab active:cursor-grabbing shadow"
                    />
                  );
                })}
              </div>

              {/* Playhead Needle */}
              <div
                style={{ left: `${132 + currentTime * pxPerSec}px` }}
                className="pointer-events-none absolute top-0 bottom-0 z-30 w-[1.5px] bg-[#E69B3A]"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
