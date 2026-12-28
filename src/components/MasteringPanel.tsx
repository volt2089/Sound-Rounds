import React, { useEffect, useRef, useState } from 'react';
import { Upload, RotateCcw } from 'lucide-react';
import {
  MasteringSuiteState,
  MeterReading,
  ProjectSnapshot,
  TonalTargetProfile,
} from '../types/orbita';
import { audioEngine } from '../audio/AudioEngine';
import {
  BUILTIN_REFERENCE_PROFILES,
  MATCH_BAND_CENTERS_HZ,
  TONAL_PROFILES,
  computeReferenceMatchDelta,
} from '../audio/masteringDsp';
import { clamp } from '../audio/dspMath';

interface MasteringPanelProps {
  mastering: MasteringSuiteState;
  snapshot: ProjectSnapshot;
  masterMeter: MeterReading;
  isPlaying: boolean;
  onUpdateMastering: (next: MasteringSuiteState) => void;
}

export const MasteringPanel: React.FC<MasteringPanelProps> = ({
  mastering,
  snapshot,
  masterMeter,
  isPlaying,
  onUpdateMastering,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [gainReductionDb, setGainReductionDb] = useState(0);
  const [tonalBars, setTonalBars] = useState<[number, number, number, number]>([0.3, 0.3, 0.3, 0.3]);
  const [matchStatus, setMatchStatus] = useState<string | null>(null);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      if (now - last > 65) {
        last = now;
        setGainReductionDb(audioEngine.getMasterGainReductionDb());
        if (isPlaying) {
          const spec = audioEngine.getMasterSpectrumDb();
          const sr = audioEngine.getSampleRate();
          const nyq = sr / 2;
          const avgRange = (loHz: number, hiHz: number) => {
            const b0 = clamp(Math.floor((loHz / nyq) * spec.length), 1, spec.length - 1);
            const b1 = clamp(Math.ceil((hiHz / nyq) * spec.length), b0, spec.length - 1);
            let s = 0;
            for (let i = b0; i <= b1; i++) s += spec[i];
            const avgDb = s / Math.max(1, b1 - b0 + 1);
            return clamp((avgDb + 78) / 68, 0.08, 1);
          };
          setTonalBars([
            avgRange(30, 180),
            avgRange(180, 900),
            avgRange(900, 4200),
            avgRange(4200, 16000),
          ]);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  const handleReferenceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setMatchStatus('Analizando referencia...');
      const refProfile = await audioEngine.analyzeReferenceAudioFile(file);
      const currProfile = audioEngine.analyzeCurrentProjectSpectralProfile(snapshot);
      const delta = computeReferenceMatchDelta(currProfile.bandLevelsDb, refProfile.bandLevelsDb);
      onUpdateMastering({
        ...mastering,
        referenceMatch: {
          enabled: true,
          referenceName: refProfile.name,
          targetLufs: refProfile.integratedLufs,
          eqDeltaDb: delta,
          amount: 75,
        },
      });
      setMatchStatus(`Curva igualada a ${refProfile.name} (${refProfile.integratedLufs} LUFS)`);
    } catch {
      setMatchStatus('No se pudo decodificar el archivo de referencia.');
    }
  };

  const applyBuiltinReference = (presetId: string) => {
    const preset = BUILTIN_REFERENCE_PROFILES.find((p) => p.id === presetId);
    if (!preset) return;
    const currProfile = audioEngine.analyzeCurrentProjectSpectralProfile(snapshot);
    const delta = computeReferenceMatchDelta(currProfile.bandLevelsDb, preset.bandLevelsDb);
    onUpdateMastering({
      ...mastering,
      referenceMatch: {
        enabled: true,
        referenceName: preset.name,
        targetLufs: preset.targetLufs,
        eqDeltaDb: delta,
        amount: 70,
      },
    });
    setMatchStatus(`Referencia aplicada: ${preset.name}`);
  };

  const lufsText = masterMeter.lufs <= -90 ? '-∞' : masterMeter.lufs.toFixed(1);

  return (
    <div
      className="h-full w-full overflow-y-auto bg-[#07070A] p-3 select-none"
      data-testid="mastering-panel"
    >
      <div className="mx-auto grid max-w-[1100px] grid-cols-1 gap-3 lg:grid-cols-2">
        {/* 1. Maximizer / Transparent Limiter + LUFS */}
        <section className="rounded-lg border border-[#1E2130] bg-[#0D0E13] p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-[#F8FAFC] tracking-tight">
                Maximizador y Limitador
              </h3>
              <p className="text-[10.5px] text-[#64748B]">
                Control transparente de sonoridad y techo True Peak
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateMastering({ ...mastering, maximizerEnabled: !mastering.maximizerEnabled })
              }
              data-tip-title="Activar maximizador"
              data-tip="Sube el volumen percibido de la mezcla final evitando recortes digitales con un limitador transparente."
              className={`px-2.5 py-1 rounded text-[11px] border ${
                mastering.maximizerEnabled
                  ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F8FAFC]'
                  : 'bg-[#13141C] border-[#262938] text-[#94A3B8]'
              }`}
            >
              {mastering.maximizerEnabled ? 'Activo' : 'Bypass'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded border border-[#1B1D29] bg-[#090A0F] p-2 font-mono">
            <div>
              <div className="text-[9.5px] uppercase text-[#64748B]">Sonoridad</div>
              <div className="text-sm font-semibold text-[#F8FAFC]">{lufsText} LUFS</div>
            </div>
            <div>
              <div className="text-[9.5px] uppercase text-[#64748B]">Reducción (GR)</div>
              <div className="text-sm font-semibold text-[#FB7185]">
                {gainReductionDb.toFixed(1)} dB
              </div>
              <div className="mt-1 h-1.5 w-full rounded bg-[#151722] overflow-hidden">
                <div
                  className="h-full bg-[#E11D48] transition-all duration-75"
                  style={{ width: `${clamp(Math.abs(gainReductionDb) * 8, 0, 100)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 text-[11px]">
            <label className="flex items-center justify-between gap-2">
              <span className="text-[#94A3B8] w-20">Umbral</span>
              <input
                type="range"
                min={-24}
                max={0}
                step={0.5}
                value={mastering.maximizerThresholdDb}
                onChange={(e) =>
                  onUpdateMastering({
                    ...mastering,
                    maximizerThresholdDb: Number(e.target.value),
                  })
                }
                data-tip-title="Umbral del maximizador"
                data-tip="Bajar el umbral aumenta la sonoridad general empujando la mezcla contra el limitador."
                className="studio-slider flex-1"
              />
              <span className="font-mono text-[#F8FAFC] w-14 text-right">
                {mastering.maximizerThresholdDb.toFixed(1)} dB
              </span>
            </label>

            <label className="flex items-center justify-between gap-2">
              <span className="text-[#94A3B8] w-20">Techo</span>
              <input
                type="range"
                min={-3}
                max={0}
                step={0.1}
                value={mastering.maximizerCeilingDb}
                onChange={(e) =>
                  onUpdateMastering({
                    ...mastering,
                    maximizerCeilingDb: Number(e.target.value),
                  })
                }
                data-tip-title="Techo de salida (dBTP)"
                data-tip="Nivel máximo permitido en la salida final (recomendado -1.0 dBTP para plataformas de streaming)."
                className="studio-slider flex-1"
              />
              <span className="font-mono text-[#F8FAFC] w-14 text-right">
                {mastering.maximizerCeilingDb.toFixed(1)} dB
              </span>
            </label>

            <label className="flex items-center justify-between gap-2">
              <span className="text-[#94A3B8] w-20">Liberación</span>
              <input
                type="range"
                min={20}
                max={400}
                step={5}
                value={mastering.maximizerReleaseMs}
                onChange={(e) =>
                  onUpdateMastering({
                    ...mastering,
                    maximizerReleaseMs: Number(e.target.value),
                  })
                }
                data-tip-title="Tiempo de liberación"
                data-tip="Velocidad a la que el limitador recupera el nivel normal después de un pico."
                className="studio-slider flex-1"
              />
              <span className="font-mono text-[#F8FAFC] w-14 text-right">
                {mastering.maximizerReleaseMs} ms
              </span>
            </label>
          </div>
        </section>

        {/* 2. Multiband Stereo Imager */}
        <section className="rounded-lg border border-[#1E2130] bg-[#0D0E13] p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-[#F8FAFC] tracking-tight">
                Expansor Estéreo Multibanda
              </h3>
              <p className="text-[10.5px] text-[#64748B]">
                Ajusta la amplitud estéreo por rango de frecuencias
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateMastering({
                  ...mastering,
                  imager: { ...mastering.imager, enabled: !mastering.imager.enabled },
                })
              }
              data-tip-title="Activar expansor estéreo"
              data-tip="Permite centrar los graves en mono y abrir los medios y agudos hacia los laterales."
              className={`px-2.5 py-1 rounded text-[11px] border ${
                mastering.imager.enabled
                  ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F8FAFC]'
                  : 'bg-[#13141C] border-[#262938] text-[#94A3B8]'
              }`}
            >
              {mastering.imager.enabled ? 'Activo' : 'Bypass'}
            </button>
          </div>

          <div className="space-y-2.5 text-[11px] pt-1">
            {(
              [
                ['lowWidth', 'Graves (<200 Hz)', 'Mantén los subgraves más centrados (0–90%) para mayor pegada.'],
                ['midWidth', 'Medios (0.2–3.5 kHz)', 'Controla la amplitud del cuerpo musical y guitarras/teclados.'],
                ['highWidth', 'Agudos (>3.5 kHz)', 'Abre el aire y la reverb estéreo por encima de 100%.'],
              ] as const
            ).map(([key, label, tip]) => (
              <label key={key} className="flex items-center justify-between gap-2">
                <span className="text-[#94A3B8] w-32">{label}</span>
                <input
                  type="range"
                  min={0}
                  max={200}
                  value={mastering.imager[key]}
                  onChange={(e) =>
                    onUpdateMastering({
                      ...mastering,
                      imager: { ...mastering.imager, [key]: Number(e.target.value) },
                    })
                  }
                  data-tip-title={label}
                  data-tip={tip}
                  className="studio-slider flex-1"
                />
                <span className="font-mono text-[#F8FAFC] w-12 text-right">
                  {mastering.imager[key]}%
                </span>
              </label>
            ))}
          </div>
        </section>

        {/* 3. Tonal Balance Stabilizer */}
        <section className="rounded-lg border border-[#1E2130] bg-[#0D0E13] p-3 flex flex-col gap-2.5">
          <div>
            <h3 className="text-xs font-semibold text-[#F8FAFC] tracking-tight">
              Estabilizador de Balance Tonal
            </h3>
            <p className="text-[10.5px] text-[#64748B]">
              {TONAL_PROFILES[mastering.tonalProfile].description}
            </p>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {(Object.keys(TONAL_PROFILES) as TonalTargetProfile[]).map((key) => {
              const active = mastering.tonalProfile === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onUpdateMastering({ ...mastering, tonalProfile: key })}
                  data-tip-title={`Curva tonal: ${TONAL_PROFILES[key].label}`}
                  data-tip={TONAL_PROFILES[key].description}
                  className={`rounded border px-2 py-1.5 text-[11px] transition-colors ${
                    active
                      ? 'border-[#F8FAFC] bg-[#F8FAFC] text-[#07070A] font-medium'
                      : 'border-[#262938] bg-[#13141C] text-[#CBD5E1] hover:border-[#8B5CF6]'
                  }`}
                >
                  {TONAL_PROFILES[key].label}
                </button>
              );
            })}
          </div>

          <label className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#94A3B8] w-20">Estabilizar</span>
            <input
              type="range"
              min={0}
              max={100}
              value={mastering.tonalStabilizerAmount}
              onChange={(e) =>
                onUpdateMastering({
                  ...mastering,
                  tonalStabilizerAmount: Number(e.target.value),
                })
              }
              data-tip-title="Intensidad del estabilizador tonal"
              data-tip="Aplica suavemente la curva tonal objetivo elegida para equilibrar graves, medios y agudos."
              className="studio-slider flex-1"
            />
            <span className="font-mono text-[#F8FAFC] w-10 text-right">
              {mastering.tonalStabilizerAmount}%
            </span>
          </label>

          {/* 4-Band Live Tonal Balance Visualizer */}
          <div className="grid grid-cols-4 gap-2 pt-1">
            {['Graves', 'Med-G', 'Med-A', 'Agudos'].map((lbl, idx) => (
              <div key={lbl} className="flex flex-col items-center gap-1">
                <div className="h-12 w-full rounded bg-[#090A0F] border border-[#1B1D29] flex items-end p-1">
                  <div
                    className="w-full rounded-sm bg-[#8B5CF6] transition-all duration-75"
                    style={{ height: `${Math.round(tonalBars[idx] * 100)}%` }}
                  />
                </div>
                <span className="font-mono text-[9.5px] text-[#64748B]">{lbl}</span>
              </div>
            ))}
          </div>
        </section>

        {/* 4. Reference Matching */}
        <section className="rounded-lg border border-[#1E2130] bg-[#0D0E13] p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-[#F8FAFC] tracking-tight">
                Matching por Referencia
              </h3>
              <p className="text-[10.5px] text-[#64748B]">
                {mastering.referenceMatch.referenceName
                  ? `Ref: ${mastering.referenceMatch.referenceName}`
                  : 'Iguala la curva tonal y dinámica a una pista de referencia'}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateMastering({
                  ...mastering,
                  referenceMatch: {
                    ...mastering.referenceMatch,
                    enabled: !mastering.referenceMatch.enabled,
                  },
                })
              }
              data-tip-title="Activar matching por referencia"
              data-tip="Aplica el perfil de ecualización de 8 bandas calculado a partir de la pista de referencia."
              className={`px-2.5 py-1 rounded text-[11px] border ${
                mastering.referenceMatch.enabled
                  ? 'bg-[#E11D48]/20 border-[#E11D48] text-[#F8FAFC]'
                  : 'bg-[#13141C] border-[#262938] text-[#94A3B8]'
              }`}
            >
              {mastering.referenceMatch.enabled ? 'Activo' : 'Inactivo'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={handleReferenceFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-tip-title="Cargar pista de referencia"
              data-tip="Importa un archivo de audio externo para analizar su balance tonal y ajustar automáticamente tu mezcla."
              className="inline-flex items-center gap-1.5 rounded border border-[#2D3145] bg-[#13141C] px-2.5 py-1 text-[11px] text-[#F8FAFC] hover:border-[#8B5CF6]"
            >
              <Upload className="w-3 h-3" />
              <span>Cargar referencia</span>
            </button>

            {BUILTIN_REFERENCE_PROFILES.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyBuiltinReference(p.id)}
                data-tip-title={p.name}
                data-tip="Calcula la curva de compensación tomando este perfil de estudio como referencia inmediata."
                className="rounded border border-[#262938] bg-[#13141C] px-2 py-1 text-[10.5px] text-[#CBD5E1] hover:border-[#8B5CF6]"
              >
                {p.id.includes('pop') ? 'Pop' : p.id.includes('cine') ? 'Cine' : 'Acústico'}
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#94A3B8] w-20">Coincidencia</span>
            <input
              type="range"
              min={0}
              max={100}
              value={mastering.referenceMatch.amount}
              onChange={(e) =>
                onUpdateMastering({
                  ...mastering,
                  referenceMatch: {
                    ...mastering.referenceMatch,
                    amount: Number(e.target.value),
                  },
                })
              }
              className="studio-slider flex-1"
            />
            <span className="font-mono text-[#F8FAFC] w-10 text-right">
              {mastering.referenceMatch.amount}%
            </span>
          </label>

          {/* 8-Band Reference EQ Delta Display */}
          <div className="grid grid-cols-8 gap-1 pt-0.5">
            {MATCH_BAND_CENTERS_HZ.map((hz, i) => {
              const delta = mastering.referenceMatch.eqDeltaDb[i] ?? 0;
              const pct = clamp((Math.abs(delta) / 9) * 50, 0, 50);
              return (
                <div key={hz} className="flex flex-col items-center gap-0.5">
                  <div className="relative h-10 w-full rounded-sm bg-[#090A0F] border border-[#1B1D29]">
                    <div className="absolute left-0 right-0 top-1/2 h-px bg-[#262938]" />
                    <div
                      className={`absolute left-1 right-1 rounded-sm ${
                        delta >= 0 ? 'bg-[#A78BFA]' : 'bg-[#FB7185]'
                      }`}
                      style={
                        delta >= 0
                          ? { bottom: '50%', height: `${pct}%` }
                          : { top: '50%', height: `${pct}%` }
                      }
                    />
                  </div>
                  <span className="font-mono text-[8.5px] text-[#64748B]">
                    {hz >= 1000 ? `${hz / 1000}k` : hz}
                  </span>
                </div>
              );
            })}
          </div>
          {matchStatus && <div className="text-[10.5px] text-[#A78BFA]">{matchStatus}</div>}
        </section>

        {/* 5. Master Rebalance (4-Stem Separation) */}
        <section className="rounded-lg border border-[#1E2130] bg-[#0D0E13] p-3 lg:col-span-2 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-[#F8FAFC] tracking-tight">
                Master Rebalance (Separación por Stems)
              </h3>
              <p className="text-[10.5px] text-[#64748B]">
                Sube o baja voz, bajo, batería y otros elementos directamente sobre la mezcla final
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateMastering({
                    ...mastering,
                    rebalance: {
                      ...mastering.rebalance,
                      vocalsDb: 0,
                      bassDb: 0,
                      drumsDb: 0,
                      otherDb: 0,
                    },
                  })
                }
                data-tip-title="Restablecer stems"
                data-tip="Devuelve los cuatro niveles de Master Rebalance a 0.0 dB."
                className="inline-flex items-center gap-1 rounded border border-[#262938] bg-[#13141C] px-2 py-1 text-[11px] text-[#94A3B8] hover:text-[#F8FAFC]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>0 dB</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateMastering({
                    ...mastering,
                    rebalance: {
                      ...mastering.rebalance,
                      enabled: !mastering.rebalance.enabled,
                    },
                  })
                }
                data-tip-title="Activar Master Rebalance"
                data-tip="Activa el motor de separación de fuentes en la salida maestra para reequilibrar la mezcla sin volver a las pistas."
                className={`px-2.5 py-1 rounded text-[11px] border ${
                  mastering.rebalance.enabled
                    ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F8FAFC]'
                    : 'bg-[#13141C] border-[#262938] text-[#94A3B8]'
                }`}
              >
                {mastering.rebalance.enabled ? 'Activo' : 'Bypass'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-[11px]">
            {(
              [
                ['vocalsDb', 'Voz', '#A78BFA', 'Sube o atenúa el rango central de voces principales.'],
                ['bassDb', 'Bajo', '#38BDF8', 'Ajusta el peso del bajo y subgraves en el máster.'],
                ['drumsDb', 'Batería', '#FB7185', 'Controla la presencia y pegada de transitorios y percusión.'],
                ['otherDb', 'Otros', '#CBD5E1', 'Regula el colchón armónico, guitarras, pianos y sintetizadores.'],
              ] as const
            ).map(([key, label, accent, tip]) => {
              const val = mastering.rebalance[key];
              return (
                <div
                  key={key}
                  className="rounded border border-[#1B1D29] bg-[#090A0F] p-2.5 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#F8FAFC] flex items-center gap-1.5">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: accent }}
                      />
                      {label}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#CBD5E1]">
                      {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={val}
                    onChange={(e) =>
                      onUpdateMastering({
                        ...mastering,
                        rebalance: {
                          ...mastering.rebalance,
                          enabled: true,
                          [key]: Number(e.target.value),
                        },
                      })
                    }
                    data-tip-title={`Stem: ${label}`}
                    data-tip={tip}
                    className="studio-slider w-full"
                  />
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
