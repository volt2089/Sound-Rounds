import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sliders,
  Layers,
  Box,
  Clock,
  AlertCircle,
  WifiOff,
  X,
  Circle,
  Waves,
  Flag,
  LayoutGrid,
  Activity,
  Disc3,
  Music2,
} from 'lucide-react';
import {
  ActiveGroupId,
  AudioChannel,
  AudioClip,
  AutomationLane,
  BottomViewMode,
  CameraViewMode,
  ChannelEqState,
  ChannelPosition,
  GroupBus,
  HeadRotation,
  HistoryState,
  MasterState,
  MasteringSuiteState,
  MobilePanelTab,
  ModuleTab,
  ProjectSnapshot,
  ReflectionsState,
  ReverbState,
  SendBus,
  TrajectoryType,
  UnmaskingConfig,
  WorkspaceViewMode,
  ZoomRangeMeters,
} from './types/orbita';
import { azimuthToPan, clamp, polarToCartesian } from './audio/dspMath';
import {
  MARKER_COLORS,
  applyTrajectoryToChannel,
  evaluateSnapshotAtTime,
  recordChannelMotionSample,
  sampleChannelTrajectoryPoints,
} from './audio/automation';
import {
  createChannel,
  createHistory,
  pushHistory,
  redoHistory,
  saveFavoriteRooms,
  splitClipAtTime,
  undoHistory,
  validateAudioFile,
} from './state/channelLogic';
import { audioEngine } from './audio/AudioEngine';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { TopBar } from './components/TopBar';
import { ChannelList } from './components/ChannelList';
import { Stage3D } from './components/Stage3D';
import { VisualMixer } from './components/VisualMixer';
import { SpectralEQPanel } from './components/SpectralEQPanel';
import { MasteringPanel } from './components/MasteringPanel';
import { PitchTimeEditor } from './components/PitchTimeEditor';
import { ExportModal } from './components/ExportModal';
import { TooltipOverlay } from './components/TooltipOverlay';
import { ModulesRack } from './components/ModulesRack';
import { TimelinePanel } from './components/TimelinePanel';
import { MixerPanel } from './components/MixerPanel';
import { HelpModal } from './components/HelpModal';

export default function App() {
  const [history, setHistory] = useState<HistoryState<ProjectSnapshot>>(() => {
    const initial = audioEngine.initDemoBuffersSync();
    return createHistory(initial);
  });

  const snapshot = history.present;
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(
    () => snapshot.channels[0]?.id ?? null,
  );
  const [selectedClipId, setSelectedClipId] = useState<string | null>(
    () => snapshot.channels[0]?.clips[0]?.id ?? null,
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [lrTesting, setLrTesting] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingChannelId, setRecordingChannelId] = useState<string | null>(null);
  const [motionRecording, setMotionRecording] = useState(false);

  const [workspaceView, setWorkspaceView] = useState<WorkspaceViewMode>('stage3d');
  const [viewMode, setViewMode] = useState<CameraViewMode>('3d');
  const [zoomRange, setZoomRange] = useState<ZoomRangeMeters>(6);
  const [activeModuleTab, setActiveModuleTab] = useState<ModuleTab>('position');
  const [bottomView, setBottomView] = useState<BottomViewMode>('split');
  const [mobileTab, setMobileTab] = useState<MobilePanelTab>('stage');
  const [helpOpen, setHelpOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [notice, setNotice] = useState<{ type: 'error' | 'info'; message: string } | null>(null);

  const isOnline = useOnlineStatus();
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const motionRecordingRef = useRef(motionRecording);
  motionRecordingRef.current = motionRecording;

  const showNotice = useCallback((type: 'error' | 'info', message: string) => {
    setNotice({ type, message });
  }, []);

  // Auto-dismiss info notices
  useEffect(() => {
    if (!notice || notice.type === 'error') return;
    const t = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(t);
  }, [notice]);

  // Sync audio graph whenever snapshot changes (evaluating active automation at current playhead)
  useEffect(() => {
    audioEngine.applyPlaybackTime(currentTimeRef.current, snapshot, false);
  }, [snapshot]);

  // Smooth playhead animation loop during playback
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTick = 0;

    const tick = (now: number) => {
      if (now - lastTick >= 40) {
        lastTick = now;
        setCurrentTime(audioEngine.getCurrentTime());
        if (!audioEngine.getIsPlaying()) {
          setIsPlaying(false);
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const commitSnapshot = useCallback(
    (updater: (prev: ProjectSnapshot) => ProjectSnapshot, recordHistory = true) => {
      setHistory((prev) => {
        const next = updater(prev.present);
        if (recordHistory) {
          return pushHistory(prev, next);
        }
        return { ...prev, present: next };
      });
    },
    [],
  );

  // Transport controls
  const handleTogglePlay = useCallback(async () => {
    if (isPlaying) {
      const pos = audioEngine.pause();
      setIsPlaying(false);
      setCurrentTime(pos);
    } else {
      await audioEngine.play(currentTime, snapshotRef.current);
      setIsPlaying(true);
    }
  }, [isPlaying, currentTime]);

  const handleStop = useCallback(() => {
    audioEngine.stop();
    setIsPlaying(false);
    setCurrentTime(0);
  }, []);

  const handleSeek = useCallback((sec: number) => {
    const safe = Math.max(0, sec);
    setCurrentTime(safe);
    audioEngine.seek(safe, snapshotRef.current);
  }, []);

  const handleToggleLoop = useCallback(() => {
    commitSnapshot((prev) => ({ ...prev, loopEnabled: !prev.loopEnabled }), true);
  }, [commitSnapshot]);

  const handlePlayLRTest = useCallback(async () => {
    setLrTesting(true);
    try {
      await audioEngine.playLRTest();
    } catch {
      showNotice('error', 'No se pudo iniciar el audio para la prueba I/D.');
    }
    window.setTimeout(() => setLrTesting(false), 1150);
  }, [showNotice]);

  // Unlimited Channel operations
  const handleAddChannel = useCallback(() => {
    const nextCh = createChannel(snapshotRef.current.channels.length);
    commitSnapshot((prev) => ({ ...prev, channels: [...prev.channels, nextCh] }), true);
    setSelectedChannelId(nextCh.id);
    setSelectedClipId(null);
  }, [commitSnapshot]);

  const handleUpdateChannel = useCallback(
    (id: string, patch: Partial<AudioChannel>, recordHistory = false) => {
      commitSnapshot(
        (prev) => {
          let nextLanes = prev.automationLanes;
          const nextChannels = prev.channels.map((ch) => {
            if (ch.id !== id) return ch;
            let updated: AudioChannel;
            // If user changed Mixer pan directly without passing position, keep azimuth & 3D coordinates synced
            if (patch.pan !== undefined && !patch.position) {
              const nextAz = Number(
                (Math.asin(clamp(patch.pan, -1, 1)) * (180 / Math.PI)).toFixed(1),
              );
              const cart = polarToCartesian(nextAz, ch.position.elevation, ch.position.distance);
              updated = {
                ...ch,
                ...patch,
                position: {
                  ...ch.position,
                  azimuth: nextAz,
                  x: cart.x,
                  y: cart.y,
                  z: cart.z,
                },
              };
            } else {
              updated = { ...ch, ...patch };
            }
            if (patch.position) {
              const hasActivePosLane = nextLanes.some(
                (l) =>
                  l.enabled &&
                  l.scope === 'channel' &&
                  l.channelId === id &&
                  l.keyframes.length > 0 &&
                  (l.param === 'azimuth' || l.param === 'elevation' || l.param === 'distance'),
              );
              if (motionRecordingRef.current || hasActivePosLane) {
                const t = audioEngine.getIsPlaying()
                  ? audioEngine.getCurrentTime()
                  : currentTimeRef.current;
                nextLanes = recordChannelMotionSample(nextLanes, id, t, updated.position);
              }
            }
            return updated;
          });
          return { ...prev, channels: nextChannels, automationLanes: nextLanes };
        },
        recordHistory,
      );
    },
    [commitSnapshot],
  );

  const handleDragChannelPosition = useCallback(
    (channelId: string, nextPos: Partial<ChannelPosition>, recordHistory: boolean) => {
      commitSnapshot(
        (prev) => {
          let nextLanes = prev.automationLanes;
          const nextChannels = prev.channels.map((ch) => {
            if (ch.id !== channelId) return ch;
            const mergedPos = { ...ch.position, ...nextPos };
            const hasActivePosLane = nextLanes.some(
              (l) =>
                l.enabled &&
                l.scope === 'channel' &&
                l.channelId === channelId &&
                l.keyframes.length > 0 &&
                (l.param === 'azimuth' || l.param === 'elevation' || l.param === 'distance'),
            );
            if (motionRecordingRef.current || hasActivePosLane) {
              const t = audioEngine.getIsPlaying()
                ? audioEngine.getCurrentTime()
                : currentTimeRef.current;
              nextLanes = recordChannelMotionSample(nextLanes, channelId, t, mergedPos);
            }
            return {
              ...ch,
              pan: azimuthToPan(mergedPos.azimuth),
              position: mergedPos,
            };
          });
          return {
            ...prev,
            channels: nextChannels,
            automationLanes: nextLanes,
          };
        },
        recordHistory,
      );
    },
    [commitSnapshot],
  );

  const handleUpdateHeadRotation = useCallback(
    (patch: Partial<HeadRotation>, recordHistory = false) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          headRotation: { ...prev.headRotation, ...patch },
        }),
        recordHistory,
      );
    },
    [commitSnapshot],
  );

  const handleDuplicateChannel = useCallback(
    (id: string) => {
      const src = snapshotRef.current.channels.find((c) => c.id === id);
      if (!src) return;
      const copy: AudioChannel = {
        ...src,
        id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${src.name} copia`,
        clips: src.clips.map((c) => ({
          ...c,
          id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        })),
        position: { ...src.position },
        eq: {
          ...src.eq,
          bands: src.eq.bands.map((b) => ({
            ...b,
            id: `eq-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          })),
        },
      };
      commitSnapshot((prev) => ({ ...prev, channels: [...prev.channels, copy] }), true);
      setSelectedChannelId(copy.id);
    },
    [commitSnapshot],
  );

  const handleDeleteChannel = useCallback(
    (id: string) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          channels: prev.channels.filter((ch) => ch.id !== id),
        }),
        true,
      );
      if (selectedChannelId === id) {
        const remaining = snapshotRef.current.channels.filter((c) => c.id !== id);
        setSelectedChannelId(remaining[0]?.id ?? null);
        setSelectedClipId(remaining[0]?.clips[0]?.id ?? null);
      }
    },
    [commitSnapshot, selectedChannelId],
  );

  // Import WAV/MP3/FLAC/OGG/M4A
  const handleImportFiles = useCallback(
    async (files: FileList) => {
      const list = Array.from(files);
      let addedCount = 0;

      for (const file of list) {
        const validation = validateAudioFile(file);
        if (!validation.valid) {
          showNotice('error', validation.error ?? 'Archivo no válido.');
          continue;
        }

        try {
          const clip = await audioEngine.importAudioFile(file, 0);
          const nextCh = createChannel(snapshotRef.current.channels.length + addedCount, {
            name: clip.name.slice(0, 26),
            isStereo: clip.channels === 2,
            clips: [clip],
          });
          addedCount++;
          commitSnapshot((prev) => ({ ...prev, channels: [...prev.channels, nextCh] }), true);
          setSelectedChannelId(nextCh.id);
          setSelectedClipId(clip.id);
        } catch {
          showNotice(
            'error',
            `No se pudo decodificar "${file.name}". Verifica que el archivo de audio no esté dañado.`,
          );
        }
      }

      if (addedCount > 0) {
        showNotice(
          'info',
          addedCount === 1
            ? 'Archivo de audio importado en un nuevo canal.'
            : `${addedCount} archivos de audio importados correctamente.`,
        );
      }
    },
    [commitSnapshot, showNotice],
  );

  // Mic Recording
  const handleToggleRecord = useCallback(
    async (targetChannelId?: string) => {
      if (isRecording) {
        try {
          const clip = await audioEngine.stopMicRecording(currentTime);
          setIsRecording(false);
          const recChId = recordingChannelId;
          setRecordingChannelId(null);

          if (clip) {
            if (recChId && snapshotRef.current.channels.some((c) => c.id === recChId)) {
              commitSnapshot(
                (prev) => ({
                  ...prev,
                  channels: prev.channels.map((ch) =>
                    ch.id === recChId ? { ...ch, clips: [...ch.clips, clip] } : ch,
                  ),
                }),
                true,
              );
              setSelectedClipId(clip.id);
            } else {
              const newCh = createChannel(snapshotRef.current.channels.length, {
                name: 'Micrófono',
                isStereo: clip.channels === 2,
                clips: [clip],
              });
              commitSnapshot((prev) => ({ ...prev, channels: [...prev.channels, newCh] }), true);
              setSelectedChannelId(newCh.id);
              setSelectedClipId(clip.id);
            }
            showNotice('info', 'Grabación de micrófono añadida a la línea de tiempo.');
          }
        } catch {
          setIsRecording(false);
          setRecordingChannelId(null);
          showNotice('error', 'No se pudo procesar la grabación del micrófono.');
        }
      } else {
        try {
          await audioEngine.startMicRecording();
          setIsRecording(true);
          setRecordingChannelId(targetChannelId ?? selectedChannelId ?? null);
          showNotice('info', 'Grabando desde el micrófono… Pulsa detener para guardar el clip.');
        } catch (err) {
          showNotice(
            'error',
            err instanceof Error
              ? err.message
              : 'Permiso de micrófono denegado o dispositivo no disponible.',
          );
        }
      }
    },
    [isRecording, currentTime, recordingChannelId, selectedChannelId, commitSnapshot, showNotice],
  );

  // Clip Editing operations
  const handleUpdateClip = useCallback(
    (channelId: string, updatedClip: AudioClip, recordHistory = false) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          channels: prev.channels.map((ch) =>
            ch.id === channelId
              ? {
                  ...ch,
                  clips: ch.clips.map((c) => (c.id === updatedClip.id ? updatedClip : c)),
                }
              : ch,
          ),
        }),
        recordHistory,
      );
    },
    [commitSnapshot],
  );

  const handleSplitSelectedClip = useCallback(() => {
    if (!selectedClipId) return;
    let splitDone = false;
    let rightClipId: string | null = null;

    commitSnapshot((prev) => {
      const nextChannels = prev.channels.map((ch) => {
        const target = ch.clips.find((c) => c.id === selectedClipId);
        if (!target) return ch;
        const result = splitClipAtTime(target, currentTime);
        if (!result) return ch;
        splitDone = true;
        rightClipId = result[1].id;
        return {
          ...ch,
          clips: ch.clips.flatMap((c) => (c.id === selectedClipId ? result : [c])),
        };
      });
      return splitDone ? { ...prev, channels: nextChannels } : prev;
    }, true);

    if (splitDone && rightClipId) {
      setSelectedClipId(rightClipId);
    } else {
      showNotice(
        'info',
        'Sitúa el cursor de tiempo dentro del clip seleccionado para dividirlo.',
      );
    }
  }, [selectedClipId, currentTime, commitSnapshot, showNotice]);

  const handleDuplicateSelectedClip = useCallback(() => {
    if (!selectedClipId) return;
    let newId: string | null = null;

    commitSnapshot((prev) => ({
      ...prev,
      channels: prev.channels.map((ch) => {
        const target = ch.clips.find((c) => c.id === selectedClipId);
        if (!target) return ch;
        const dur = target.trimEnd - target.trimStart;
        const copy: AudioClip = {
          ...target,
          id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: `${target.name} copia`,
          startTime: Number((target.startTime + dur).toFixed(3)),
        };
        newId = copy.id;
        return { ...ch, clips: [...ch.clips, copy] };
      }),
    }), true);

    if (newId) setSelectedClipId(newId);
  }, [selectedClipId, commitSnapshot]);

  const handleDeleteSelectedClip = useCallback(() => {
    if (!selectedClipId) return;
    commitSnapshot(
      (prev) => ({
        ...prev,
        channels: prev.channels.map((ch) => ({
          ...ch,
          clips: ch.clips.filter((c) => c.id !== selectedClipId),
        })),
      }),
      true,
    );
    setSelectedClipId(null);
  }, [selectedClipId, commitSnapshot]);

  // Groups, Sends & Master
  const handleUpdateGroup = useCallback(
    (id: ActiveGroupId, patch: Partial<GroupBus>, recordHistory = false) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          groups: {
            ...prev.groups,
            [id]: { ...prev.groups[id], ...patch },
          },
        }),
        recordHistory,
      );
    },
    [commitSnapshot],
  );

  const handleUpdateSend = useCallback(
    (id: 'sendA' | 'sendB', patch: Partial<SendBus>, recordHistory = false) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          sends: {
            ...prev.sends,
            [id]: { ...prev.sends[id], ...patch },
          },
        }),
        recordHistory,
      );
    },
    [commitSnapshot],
  );

  const handleUpdateMaster = useCallback(
    (patch: Partial<MasterState>, recordHistory = false) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          master: { ...prev.master, ...patch },
        }),
        recordHistory,
      );
    },
    [commitSnapshot],
  );

  const handleUpdateReflections = useCallback(
    (patch: Partial<ReflectionsState>, recordHistory = false) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          reflections: {
            ...prev.reflections,
            ...patch,
            walls: patch.walls
              ? { ...prev.reflections.walls, ...patch.walls }
              : prev.reflections.walls,
          },
        }),
        recordHistory,
      );
    },
    [commitSnapshot],
  );

  const handleUpdateReverb = useCallback(
    (patch: Partial<ReverbState>, recordHistory = false) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          reverb: { ...prev.reverb, ...patch },
        }),
        recordHistory,
      );
    },
    [commitSnapshot],
  );

  const handleToggleFavoriteRoom = useCallback(
    (roomId: string) => {
      commitSnapshot((prev) => {
        const exists = prev.reverb.favoriteRoomIds.includes(roomId);
        const nextFavs = exists
          ? prev.reverb.favoriteRoomIds.filter((id) => id !== roomId)
          : [...prev.reverb.favoriteRoomIds, roomId];
        saveFavoriteRooms(nextFavs);
        return {
          ...prev,
          reverb: {
            ...prev.reverb,
            favoriteRoomIds: nextFavs,
          },
        };
      }, false);
    },
    [commitSnapshot],
  );

  // Phase 4: Markers, Keyframe Lanes, Trajectories, Motion Recording & Doppler
  const handleAddMarker = useCallback(
    (timeSec: number) => {
      commitSnapshot((prev) => {
        const rounded = Number(Math.max(0, timeSec).toFixed(3));
        // If a marker already sits at this exact instant, place slightly ahead (+0.5s) to avoid stacking
        let targetTime = rounded;
        while (prev.markers.some((m) => Math.abs(m.time - targetTime) < 0.08)) {
          targetTime = Number((targetTime + 0.5).toFixed(3));
        }
        const idx = prev.markers.length + 1;
        const nextMarker = {
          id: `mk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          time: targetTime,
          label: `M${idx}`,
          color: MARKER_COLORS[(idx - 1) % MARKER_COLORS.length],
        };
        const sorted = [...prev.markers, nextMarker].sort((a, b) => a.time - b.time);
        return { ...prev, markers: sorted };
      }, true);
    },
    [commitSnapshot],
  );

  const handleDeleteMarker = useCallback(
    (markerId: string) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          markers: prev.markers.filter((m) => m.id !== markerId),
        }),
        true,
      );
    },
    [commitSnapshot],
  );

  const handleUpdateAutomationLanes = useCallback(
    (lanes: AutomationLane[], recordHistory = false) => {
      commitSnapshot((prev) => ({ ...prev, automationLanes: lanes }), recordHistory);
    },
    [commitSnapshot],
  );

  const handleApplyTrajectory = useCallback(
    (channelId: string, trajectory: TrajectoryType) => {
      const ch = snapshotRef.current.channels.find((c) => c.id === channelId);
      if (!ch) return;
      const start = snapshotRef.current.loopStart;
      const end = Math.max(start + 2, snapshotRef.current.loopEnd);
      commitSnapshot(
        (prev) => ({
          ...prev,
          automationLanes: applyTrajectoryToChannel(
            prev.automationLanes,
            ch,
            trajectory,
            start,
            end,
          ),
        }),
        true,
      );

      if (trajectory === 'free') {
        setMotionRecording(true);
        showNotice(
          'info',
          `Trayectoria libre lista en ${ch.name}: reproduce y arrastra la fuente en 3D o en el pad para grabar su recorrido.`,
        );
      } else {
        const names: Record<TrajectoryType, string> = {
          circle: 'Círculo 360°',
          sideToSide: 'Lado a lado (I ↔ D)',
          approach: 'Acercarse',
          spiral: 'Espiral 3D',
          free: 'Libre',
        };
        showNotice('info', `Trayectoria "${names[trajectory]}" aplicada a ${ch.name}.`);
      }
    },
    [commitSnapshot, showNotice],
  );

  const handleToggleMotionRecording = useCallback(() => {
    setMotionRecording((prev) => {
      const next = !prev;
      if (next) {
        showNotice(
          'info',
          'Grabación de movimiento activa: arrastra cualquier fuente en la caja 3D o el pad cartesiano.',
        );
      }
      return next;
    });
  }, [showNotice]);

  const handleToggleDoppler = useCallback(() => {
    commitSnapshot((prev) => ({ ...prev, dopplerEnabled: !prev.dopplerEnabled }), true);
  }, [commitSnapshot]);

  // Pro Audio Suite Handlers (Spectral EQ, IPC Unmasking, Mastering, DNA Pitch & Time)
  const handleUpdateChannelEq = useCallback(
    (channelId: string, nextEq: ChannelEqState) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          channels: prev.channels.map((ch) => (ch.id === channelId ? { ...ch, eq: nextEq } : ch)),
        }),
        false,
      );
    },
    [commitSnapshot],
  );

  const handleUpdateUnmasking = useCallback(
    (nextUnmasking: UnmaskingConfig) => {
      commitSnapshot((prev) => ({ ...prev, unmasking: nextUnmasking }), false);
    },
    [commitSnapshot],
  );

  const handleUpdateMastering = useCallback(
    (nextMastering: MasteringSuiteState) => {
      commitSnapshot((prev) => ({ ...prev, mastering: nextMastering }), false);
    },
    [commitSnapshot],
  );

  const handleReplaceClipBuffer = useCallback(
    (channelId: string, clipId: string, bufferId: string, peaks: number[], duration: number) => {
      commitSnapshot(
        (prev) => ({
          ...prev,
          channels: prev.channels.map((ch) =>
            ch.id === channelId
              ? {
                  ...ch,
                  clips: ch.clips.map((c) =>
                    c.id === clipId
                      ? {
                          ...c,
                          bufferId,
                          peaks,
                          sourceDuration: duration,
                          trimStart: 0,
                          trimEnd: duration,
                        }
                      : c,
                  ),
                }
              : ch,
          ),
        }),
        true,
      );
      showNotice('info', 'Afinación y tiempo (DNA) aplicados al audio de la pista.');
    },
    [commitSnapshot, showNotice],
  );

  const handleUndo = useCallback(() => setHistory((h) => undoHistory(h)), []);
  const handleRedo = useCallback(() => setHistory((h) => redoHistory(h)), []);

  const handleLoadDemo = useCallback(() => {
    audioEngine.stop();
    setIsPlaying(false);
    setCurrentTime(0);
    const demo = audioEngine.initDemoBuffersSync();
    setHistory(createHistory(demo));
    setSelectedChannelId(demo.channels[0]?.id ?? null);
    setSelectedClipId(demo.channels[0]?.clips[0]?.id ?? null);
    showNotice('info', 'Proyecto de ejemplo de 4 canales restaurado.');
  }, [showNotice]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isEditingText) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleStop();
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        handleToggleLoop();
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSplitSelectedClip();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipId) {
          e.preventDefault();
          handleDeleteSelectedClip();
        }
      } else if (e.key === '?') {
        setHelpOpen((o) => !o);
      } else if (e.key === 'Escape') {
        setHelpOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleTogglePlay,
    handleStop,
    handleToggleLoop,
    handleSplitSelectedClip,
    handleDeleteSelectedClip,
    selectedClipId,
  ]);

  // Evaluate active Phase 4 automation lanes at current playhead for live 3D & UI feedback
  const displaySnapshot = useMemo(
    () => evaluateSnapshotAtTime(snapshot, currentTime),
    [snapshot, currentTime],
  );

  const trajectoryPoints = useMemo(() => {
    if (!selectedChannelId) return [];
    return sampleChannelTrajectoryPoints(
      snapshot,
      selectedChannelId,
      snapshot.loopStart,
      Math.max(snapshot.loopStart + 2, snapshot.loopEnd),
      64,
    );
  }, [snapshot, selectedChannelId]);

  const selectedChannel =
    displaySnapshot.channels.find((ch) => ch.id === selectedChannelId) ?? null;

  return (
    <div
      data-state={isPlaying ? 'playing' : 'stopped'}
      className="flex h-dvh w-full max-w-full flex-col overflow-hidden bg-[#07070A] text-[#F8FAFC]"
    >
      {/* Top Studio Bar */}
      <TopBar
        isPlaying={isPlaying}
        loopEnabled={snapshot.loopEnabled}
        currentTime={currentTime}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        onTogglePlay={() => void handleTogglePlay()}
        onStop={handleStop}
        onToggleLoop={handleToggleLoop}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onPlayLRTest={() => void handlePlayLRTest()}
        onLoadDemo={handleLoadDemo}
        onOpenExport={() => setExportOpen(true)}
        onOpenHelp={() => setHelpOpen(true)}
        lrTesting={lrTesting}
      />

      {/* Non-intrusive notification banner */}
      {(notice || !isOnline) && (
        <div
          role={notice?.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-1.5 text-xs border-b shrink-0 ${
            notice?.type === 'error'
              ? 'bg-[#260D14] border-[#E11D48]/50 text-[#FDA4AF]'
              : !isOnline
                ? 'bg-[#1D1528] border-[#8B5CF6]/40 text-[#DDD6FE]'
                : 'bg-[#13141E] border-[#262938] text-[#CBD5E1]'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            {!isOnline && !notice ? (
              <>
                <WifiOff className="w-3.5 h-3.5 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                <span className="leading-snug">
                  Modo sin conexión activo — VoltByte Sound Rounds funciona completamente en local.
                </span>
              </>
            ) : (
              <>
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                <span className="leading-snug break-words">{notice?.message}</span>
              </>
            )}
          </div>
          {notice && (
            <button
              type="button"
              aria-label="Cerrar aviso"
              data-tip-title="Cerrar aviso"
              data-tip="Oculta esta notificación sin afectar al proyecto actual."
              onClick={() => setNotice(null)}
              className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center p-0.5 hover:opacity-80 shrink-0"
            >
              <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Main Studio Body: Desktop zero-scroll layout, Mobile tabbed layout */}
      <main className="flex flex-1 min-h-0 flex-col overflow-hidden">
        {/* Upper Studio Row: Channels (Left) + Center Pro Workspace + Modules (Right) */}
        <div
          className={`${
            mobileTab === 'bottom' ? 'hidden lg:flex' : 'flex'
          } flex-1 min-h-0 overflow-hidden`}
        >
          <div
            className={`${
              mobileTab === 'channels' ? 'flex w-full' : 'hidden'
            } lg:flex lg:w-auto h-full min-h-0`}
          >
            <ChannelList
              channels={snapshot.channels}
              selectedChannelId={selectedChannelId}
              isPlaying={isPlaying}
              isRecording={isRecording}
              recordingChannelId={recordingChannelId}
              onSelectChannel={(id) => {
                setSelectedChannelId(id);
                const ch = snapshot.channels.find((c) => c.id === id);
                if (ch && ch.clips.length > 0) setSelectedClipId(ch.clips[0].id);
              }}
              onAddChannel={handleAddChannel}
              onImportFiles={(files) => void handleImportFiles(files)}
              onToggleRecord={(chId) => void handleToggleRecord(chId)}
              onUpdateChannel={handleUpdateChannel}
              onDuplicateChannel={handleDuplicateChannel}
              onDeleteChannel={handleDeleteChannel}
              onLoadDemo={handleLoadDemo}
            />
          </div>

          {/* Center Pro Studio Viewport with Minimalist 5-Engine Mode Bar */}
          <div
            className={`${
              mobileTab === 'stage' ? 'flex' : 'hidden'
            } lg:flex flex-1 flex-col min-w-0 min-h-0 bg-[#07070A]`}
          >
            {/* Workspace Engine Switcher */}
            <div
              role="tablist"
              aria-label="Vistas del motor de audio"
              className="flex min-h-[48px] sm:min-h-0 sm:h-8 shrink-0 items-center justify-between gap-1 border-b border-[#1D1F2C] bg-[#0A0B10] px-2 sm:px-2.5 overflow-x-auto select-none"
            >
              <div className="flex items-center gap-1">
                {(
                  [
                    {
                      id: 'stage3d' as WorkspaceViewMode,
                      label: 'Espacio 3D',
                      Icon: Box,
                      tip: 'Escenario acústico 3D con cabeza binaural HRTF, arrastre de fuentes en X/Y/Z y trayectoria en vivo.',
                    },
                    {
                      id: 'visualMixer' as WorkspaceViewMode,
                      label: 'Mezclador Visual',
                      Icon: LayoutGrid,
                      tip: 'Lienzo 2D interactivo (Y=Volumen, X=Paneo, Radio=Anchura estéreo) con desenmascaramiento inteligente entre pistas (IPC).',
                    },
                    {
                      id: 'spectralEq' as WorkspaceViewMode,
                      label: 'EQ Espectral',
                      Icon: Activity,
                      tip: 'Ecualizador FFT en tiempo real de hasta 24 bandas con EQ Dinámica, enrutamiento M/S, EQ Sketch y suavizado espectral.',
                    },
                    {
                      id: 'mastering' as WorkspaceViewMode,
                      label: 'Masterización',
                      Icon: Disc3,
                      tip: 'Maximizador con LUFS, expansor estéreo multibanda, balance tonal, matching por referencia y Master Rebalance por stems.',
                    },
                    {
                      id: 'pitchTime' as WorkspaceViewMode,
                      label: 'Tono y Tiempo',
                      Icon: Music2,
                      tip: 'Editor polifónico DNA sobre Piano Roll para corregir afinación, cuantizar tiempo, formantes, vibrato y notas de acordes.',
                    },
                  ] as const
                ).map(({ id, label, Icon, tip }) => {
                  const active = workspaceView === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`view-tab-${id}`}
                      onClick={() => setWorkspaceView(id)}
                      data-tip-title={label}
                      data-tip={tip}
                      className={`inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded px-3 sm:px-2.5 py-1 text-xs sm:text-[11px] font-medium studio-transition whitespace-nowrap ${
                        active
                          ? 'bg-[#1B1D2B] text-[#F8FAFC] border border-[#2C3045]'
                          : 'text-[#64748B] hover:text-[#CBD5E1] border border-transparent'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Workspace Engine Canvas */}
            <div className="relative flex flex-col flex-1 min-h-0 min-w-0 overflow-hidden">
              {workspaceView === 'stage3d' && (
                <Stage3D
                  channels={displaySnapshot.channels}
                  selectedChannelId={selectedChannelId}
                  headRotation={displaySnapshot.headRotation}
                  reflections={displaySnapshot.reflections}
                  trajectoryPoints={trajectoryPoints}
                  motionRecording={motionRecording}
                  onSelectChannel={setSelectedChannelId}
                  onDragChannelPosition={handleDragChannelPosition}
                  viewMode={viewMode}
                  onChangeViewMode={setViewMode}
                  zoomRange={zoomRange}
                  onChangeZoomRange={setZoomRange}
                />
              )}

              {workspaceView === 'visualMixer' && (
                <VisualMixer
                  channels={displaySnapshot.channels}
                  selectedChannelId={selectedChannelId}
                  unmasking={snapshot.unmasking}
                  isPlaying={isPlaying}
                  onSelectChannel={setSelectedChannelId}
                  onUpdateChannelVolume={(id, volumeDb) =>
                    handleUpdateChannel(id, { volumeDb }, false)
                  }
                  onUpdateChannelPan={(id, pan) => handleUpdateChannel(id, { pan }, false)}
                  onUpdateChannelPosition={(id, position) =>
                    handleUpdateChannel(id, { position }, false)
                  }
                  onUpdateUnmasking={handleUpdateUnmasking}
                />
              )}

              {workspaceView === 'spectralEq' && (
                <SpectralEQPanel
                  channel={selectedChannel}
                  channels={snapshot.channels}
                  isPlaying={isPlaying}
                  onUpdateEq={handleUpdateChannelEq}
                />
              )}

              {workspaceView === 'mastering' && (
                <MasteringPanel
                  mastering={snapshot.mastering}
                  snapshot={snapshot}
                  masterMeter={audioEngine.getMasterMeter()}
                  isPlaying={isPlaying}
                  onUpdateMastering={handleUpdateMastering}
                />
              )}

              {workspaceView === 'pitchTime' && (
                <PitchTimeEditor
                  channel={selectedChannel}
                  channels={snapshot.channels}
                  onSelectChannel={setSelectedChannelId}
                  onReplaceClipBuffer={handleReplaceClipBuffer}
                />
              )}
            </div>
          </div>

          <div
            className={`${
              mobileTab === 'modules' ? 'flex w-full' : 'hidden'
            } lg:flex lg:w-auto h-full min-h-0`}
          >
            <ModulesRack
              activeTab={activeModuleTab}
              onChangeTab={setActiveModuleTab}
              selectedChannel={selectedChannel}
              reflections={displaySnapshot.reflections}
              reverb={displaySnapshot.reverb}
              master={displaySnapshot.master}
              headRotation={displaySnapshot.headRotation}
              zoomRange={zoomRange}
              isPlaying={isPlaying}
              lrTesting={lrTesting}
              maxOutputChannels={audioEngine.getOutputChannelCount()}
              onUpdateChannel={handleUpdateChannel}
              onUpdateReflections={handleUpdateReflections}
              onUpdateReverb={handleUpdateReverb}
              onToggleFavoriteRoom={handleToggleFavoriteRoom}
              onUpdateMaster={handleUpdateMaster}
              onUpdateHeadRotation={handleUpdateHeadRotation}
              onPlayLRTest={() => void handlePlayLRTest()}
            />
          </div>
        </div>

        {/* Lower Studio Dock: Timeline & Mixer */}
        <section
          aria-label="Línea de tiempo y mezclador"
          className={`${
            mobileTab === 'bottom' ? 'flex flex-1' : 'hidden'
          } lg:flex lg:flex-none lg:h-[246px] shrink-0 flex-col border-t border-[#1D1F2C] bg-[#0A0B10] min-h-0`}
        >
          {/* Compact Dock View Bar */}
          <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-[#1A1C28] bg-[#0D0E13] px-3 select-none overflow-x-auto">
            <div className="flex items-center gap-2 shrink-0">
              <div
                role="tablist"
                aria-label="Vista del panel inferior"
                className="flex items-center gap-1"
              >
                {[
                  {
                    id: 'split' as BottomViewMode,
                    label: 'Tiempo + Mezclador',
                    desktopOnly: true,
                    tip: 'Muestra a la vez la línea de tiempo con automatizaciones y los faders del mezclador.',
                  },
                  {
                    id: 'timeline' as BottomViewMode,
                    label: 'Línea de tiempo',
                    desktopOnly: false,
                    tip: 'Expande la línea de tiempo para editar clips, puntos clave y trayectorias 3D.',
                  },
                  {
                    id: 'mixer' as BottomViewMode,
                    label: 'Mezclador',
                    desktopOnly: false,
                    tip: 'Expande la consola de mezcla con faders, grupos, envíos y maestro.',
                  },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={bottomView === tab.id}
                    onClick={() => setBottomView(tab.id)}
                    data-tip-title={tab.label}
                    data-tip={tab.tip}
                    className={`${tab.desktopOnly ? 'hidden lg:inline-flex' : 'inline-flex'} items-center rounded px-2.5 py-0.5 text-[11px] font-medium studio-transition whitespace-nowrap ${
                      bottomView === tab.id
                        ? 'bg-[#1D2030] text-[#F8FAFC]'
                        : 'text-[#64748B] hover:text-[#CBD5E1]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 border-l border-[#1D1F2C] pl-2">
                <button
                  type="button"
                  aria-pressed={motionRecording}
                  data-testid="orbita-record-motion"
                  onClick={handleToggleMotionRecording}
                  data-tip-title="Grabar movimiento 3D"
                  data-tip="Activa la grabación en vivo: al arrastrar un punto en el espacio 3D o el pad cartesiano se guardan los puntos clave automáticamente."
                  className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium studio-transition whitespace-nowrap ${
                    motionRecording
                      ? 'border-[#E11D48] bg-[#E11D48]/20 text-[#FB7185]'
                      : 'border-[#242736] bg-[#13141C] text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  <Circle
                    className={`w-2.5 h-2.5 ${motionRecording ? 'fill-[#E11D48] text-[#E11D48]' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Grabar mov.</span>
                </button>

                <button
                  type="button"
                  aria-pressed={snapshot.dopplerEnabled}
                  data-testid="orbita-toggle-doppler"
                  onClick={handleToggleDoppler}
                  data-tip-title="Efecto Doppler físico"
                  data-tip="Simula el cambio de tono natural cuando una fuente se acerca o se aleja rápidamente del oyente."
                  className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium studio-transition whitespace-nowrap ${
                    snapshot.dopplerEnabled
                      ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                      : 'border-[#242736] bg-[#13141C] text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  <Waves className="w-3 h-3" aria-hidden="true" />
                  <span>Doppler</span>
                </button>

                <button
                  type="button"
                  data-testid="orbita-add-marker"
                  onClick={() => handleAddMarker(currentTime)}
                  data-tip-title="Añadir marcador"
                  data-tip="Inserta un marcador de referencia en la posición actual del cursor en la línea de tiempo."
                  className="flex items-center gap-1 rounded border border-[#242736] bg-[#13141C] px-2 py-0.5 text-[11px] text-[#CBD5E1] hover:border-[#8B5CF6] hover:text-[#F8FAFC] studio-transition whitespace-nowrap"
                >
                  <Flag className="w-3 h-3" aria-hidden="true" />
                  <span>+ Marcador</span>
                </button>
              </div>
            </div>

            <span className="hidden sm:inline text-[10px] font-mono tabular-nums text-[#64748B] whitespace-nowrap shrink-0">
              Bucle {snapshot.loopStart.toFixed(1)}s – {snapshot.loopEnd.toFixed(1)}s
            </span>
          </div>

          {/* Dock Content */}
          <div className="flex flex-1 min-h-0 overflow-hidden">
            {(bottomView === 'timeline' || bottomView === 'split') && (
              <div
                className={`flex min-h-0 min-w-0 ${
                  bottomView === 'split'
                    ? 'w-full lg:w-[56%] lg:border-r lg:border-[#1D1F2C]'
                    : 'w-full'
                }`}
              >
                <TimelinePanel
                  snapshot={displaySnapshot}
                  channels={snapshot.channels}
                  selectedChannelId={selectedChannelId}
                  selectedClipId={selectedClipId}
                  currentTime={currentTime}
                  loopStart={snapshot.loopStart}
                  loopEnd={snapshot.loopEnd}
                  loopEnabled={snapshot.loopEnabled}
                  markers={snapshot.markers}
                  automationLanes={snapshot.automationLanes}
                  onSelectChannel={setSelectedChannelId}
                  onSelectClip={(chId, clipId) => {
                    setSelectedChannelId(chId);
                    setSelectedClipId(clipId);
                  }}
                  onSeek={handleSeek}
                  onUpdateClip={handleUpdateClip}
                  onSplitSelectedClip={handleSplitSelectedClip}
                  onDuplicateSelectedClip={handleDuplicateSelectedClip}
                  onDeleteSelectedClip={handleDeleteSelectedClip}
                  onDeleteMarker={handleDeleteMarker}
                  onUpdateAutomationLanes={handleUpdateAutomationLanes}
                  onApplyTrajectory={handleApplyTrajectory}
                />
              </div>
            )}

            {(bottomView === 'mixer' || bottomView === 'split') && (
              <div
                className={`${
                  bottomView === 'split' ? 'hidden lg:flex lg:w-[44%]' : 'flex w-full'
                } min-h-0 min-w-0`}
              >
                <MixerPanel
                  channels={snapshot.channels}
                  groups={snapshot.groups}
                  sends={snapshot.sends}
                  master={snapshot.master}
                  selectedChannelId={selectedChannelId}
                  isPlaying={isPlaying}
                  lrTesting={lrTesting}
                  onSelectChannel={setSelectedChannelId}
                  onUpdateChannel={handleUpdateChannel}
                  onUpdateGroup={handleUpdateGroup}
                  onUpdateSend={handleUpdateSend}
                  onUpdateMaster={handleUpdateMaster}
                />
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navegación móvil de zonas"
        className="pb-safe flex lg:hidden min-h-[56px] shrink-0 items-center justify-around border-t border-[#1D1F2C] bg-[#0A0B10] px-1 select-none"
      >
        {[
          {
            id: 'channels' as MobilePanelTab,
            label: 'Pistas',
            Icon: Layers,
            tip: 'Abre la lista de pistas para importar audio, grabar micrófono, silenciar o ajustar volúmenes.',
          },
          {
            id: 'stage' as MobilePanelTab,
            label: 'Estudio',
            Icon: Box,
            tip: 'Muestra el espacio 3D, mezclador visual, EQ espectral, masterización y editor de tono.',
          },
          {
            id: 'modules' as MobilePanelTab,
            label: 'Módulos',
            Icon: Sliders,
            tip: 'Abre los controles de posición 3D, reflexiones tempranas, 46 salas de reverb y salida maestra.',
          },
          {
            id: 'bottom' as MobilePanelTab,
            label: 'Mezcla',
            Icon: Clock,
            tip: 'Accede a la línea de tiempo con clips, automatizaciones y la consola mezcladora.',
          },
        ].map(({ id, label, Icon, tip }) => (
          <button
            key={id}
            type="button"
            data-testid={`mobile-nav-${id}`}
            data-tip-title={`Vista: ${label}`}
            data-tip={tip}
            onClick={() => {
              setMobileTab(id);
              if (id === 'bottom' && bottomView === 'split') {
                setBottomView('timeline');
              }
            }}
            className={`flex min-h-[48px] min-w-[48px] flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-medium studio-transition ${
              mobileTab === id ? 'text-[#A78BFA]' : 'text-[#64748B]'
            }`}
          >
            <Icon className="w-4 h-4" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <ExportModal
        open={exportOpen}
        snapshot={snapshot}
        onClose={() => setExportOpen(false)}
      />
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <TooltipOverlay />
    </div>
  );
}
