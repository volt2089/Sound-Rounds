import React, { useState } from 'react';
import { Download, X, CheckCircle2 } from 'lucide-react';
import { ExportConfig, ProjectSnapshot } from '../types/orbita';
import { audioEngine } from '../audio/AudioEngine';

interface ExportModalProps {
  open: boolean;
  snapshot: ProjectSnapshot;
  onClose: () => void;
}

const EXPORT_FORMATS: { id: ExportConfig['format']; label: string; detail: string }[] = [
  { id: 'binaural', label: 'Binaural (HRTF)', detail: '2 ch · Auriculares 3D' },
  { id: 'stereo', label: 'Estéreo (2.0)', detail: '2 ch · Altavoces' },
  { id: '5.1', label: 'Surround 5.1', detail: '6 ch · VBAP + LFE' },
  { id: '7.1', label: 'Surround 7.1', detail: '8 ch · VBAP + LFE' },
  { id: '7.1.4', label: 'Atmos 7.1.4', detail: '12 ch · Altura 3D' },
  { id: '9.1.6', label: 'Atmos 9.1.6', detail: '16 ch · Sala grande' },
  { id: 'ambisonics1', label: 'Ambisonics O1', detail: '4 ch · ACN/SN3D' },
  { id: 'ambisonics2', label: 'Ambisonics O2', detail: '9 ch · ACN/SN3D' },
  { id: 'ambisonics3', label: 'Ambisonics O3', detail: '16 ch · ACN/SN3D' },
];

function triggerDownload(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const ExportModal: React.FC<ExportModalProps> = ({ open, snapshot, onClose }) => {
  const [config, setConfig] = useState<ExportConfig>({
    format: 'binaural',
    sampleRate: 48000,
    bitDepth: 24,
    scope: 'full',
    includeMovements: true,
    lfeDb: snapshot.master.lfeDb ?? 0,
  });
  const [rendering, setRendering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [resultSummary, setResultSummary] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const isSurround = ['5.1', '7.1', '7.1.4', '9.1.6'].includes(config.format);

  const handleExport = async () => {
    setRendering(true);
    setProgress(5);
    setResultSummary(null);
    setErrorMsg(null);
    try {
      if (config.scope === 'stems') {
        const total = Math.max(1, snapshot.channels.length);
        let exportedCount = 0;
        for (let i = 0; i < snapshot.channels.length; i++) {
          const ch = snapshot.channels[i];
          const res = await audioEngine.exportProjectAudio(snapshot, config, ch.id, (p) => {
            setProgress(Math.round(((i + p / 100) / total) * 100));
          });
          triggerDownload(res.wavBuffer, res.filename);
          exportedCount++;
        }
        setResultSummary(
          `${exportedCount} pistas exportadas en WAV (${config.format}, ${config.sampleRate / 1000} kHz, ${config.bitDepth}-bit).`,
        );
      } else {
        const res = await audioEngine.exportProjectAudio(snapshot, config, undefined, (p) => {
          setProgress(p);
        });
        triggerDownload(res.wavBuffer, res.filename);
        const peakDb = res.peakLinear > 1e-6 ? (20 * Math.log10(res.peakLinear)).toFixed(1) : '-∞';
        setResultSummary(
          `Listo: ${res.filename} · ${res.channels} ch · ${res.durationSec.toFixed(1)} s · Pico ${peakDb} dBFS`,
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo completar la exportación WAV.',
      );
    } finally {
      setRendering(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Exportar audio espacial"
      data-testid="export-modal"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#262938] bg-[#0D0E13] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1D1F2C] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC] tracking-tight">
              Exportar audio con movimientos 3D
            </h2>
            <p className="text-[11px] text-[#64748B]">
              Renderiza la mezcla offline con trayectorias, automatización, EQ, reverb y masterización
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-tip-title="Cerrar"
            data-tip="Cierra la ventana de exportación sin generar archivo."
            className="rounded p-1 text-[#94A3B8] hover:bg-[#161822] hover:text-[#F8FAFC]"
            aria-label="Cerrar exportación"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-4 text-xs">
          {/* Output Format */}
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-[#CBD5E1]">Formato de salida</div>
            <div className="grid grid-cols-3 gap-1.5">
              {EXPORT_FORMATS.map((fmt) => {
                const active = config.format === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setConfig({ ...config, format: fmt.id })}
                    data-tip-title={fmt.label}
                    data-tip={`Renderiza el espacio 3D en formato ${fmt.label} (${fmt.detail}).`}
                    className={`rounded border px-2 py-1.5 text-left transition-colors ${
                      active
                        ? 'border-[#F8FAFC] bg-[#F8FAFC] text-[#07070A]'
                        : 'border-[#222533] bg-[#13141C] text-[#CBD5E1] hover:border-[#8B5CF6]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold">{fmt.label}</div>
                    <div className={`text-[9.5px] ${active ? 'text-[#334155]' : 'text-[#64748B]'}`}>
                      {fmt.detail}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quality & Scope */}
          <div className="grid grid-cols-3 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#94A3B8]">Frecuencia</span>
              <select
                value={config.sampleRate}
                onChange={(e) =>
                  setConfig({ ...config, sampleRate: Number(e.target.value) as 44100 | 48000 | 96000 })
                }
                className="rounded border border-[#262938] bg-[#13141C] px-2 py-1.5 text-[#F8FAFC] outline-none"
              >
                <option value={44100}>44.1 kHz</option>
                <option value={48000}>48 kHz</option>
                <option value={96000}>96 kHz</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#94A3B8]">Profundidad</span>
              <select
                value={config.bitDepth}
                onChange={(e) =>
                  setConfig({ ...config, bitDepth: Number(e.target.value) as 16 | 24 | 32 })
                }
                className="rounded border border-[#262938] bg-[#13141C] px-2 py-1.5 text-[#F8FAFC] outline-none"
              >
                <option value={16}>16 bit PCM</option>
                <option value={24}>24 bit PCM</option>
                <option value={32}>32-bit Float</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#94A3B8]">Alcance</span>
              <select
                value={config.scope}
                onChange={(e) =>
                  setConfig({ ...config, scope: e.target.value as ExportConfig['scope'] })
                }
                className="rounded border border-[#262938] bg-[#13141C] px-2 py-1.5 text-[#F8FAFC] outline-none"
              >
                <option value="full">Mezcla completa</option>
                <option value="loop">Solo zona de bucle</option>
                <option value="stems">Canales por separado</option>
              </select>
            </label>
          </div>

          {/* Movements toggle + Optional LFE */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#1E2130] bg-[#090A0F] px-3 py-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeMovements}
                onChange={(e) => setConfig({ ...config, includeMovements: e.target.checked })}
                className="accent-[#8B5CF6]"
              />
              <span className="text-[11.5px] text-[#F8FAFC]">
                Grabar todos los movimientos 3D, Doppler y rotación de cabeza
              </span>
            </label>

            {isSurround && (
              <label className="flex items-center gap-2 text-[11px] text-[#94A3B8]">
                <span>LFE</span>
                <input
                  type="range"
                  min={-24}
                  max={12}
                  step={0.5}
                  value={config.lfeDb}
                  onChange={(e) => setConfig({ ...config, lfeDb: Number(e.target.value) })}
                  className="studio-slider w-20"
                />
                <span className="font-mono text-[#F8FAFC] w-11 text-right">
                  {config.lfeDb > 0 ? `+${config.lfeDb}` : config.lfeDb} dB
                </span>
              </label>
            )}
          </div>

          {/* Progress & Feedback */}
          {rendering && (
            <div className="space-y-1">
              <div className="flex justify-between font-mono text-[10.5px] text-[#A78BFA]">
                <span>Renderizando audio espacial...</span>
                <span>{progress}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded bg-[#161822]">
                <div
                  className="h-full bg-[#8B5CF6] transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {resultSummary && (
            <div className="flex items-center gap-2 rounded border border-[#8B5CF6]/40 bg-[#8B5CF6]/10 px-3 py-2 text-[11px] text-[#F8FAFC]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#A78BFA]" />
              <span>{resultSummary}</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded border border-[#E11D48]/50 bg-[#E11D48]/10 px-3 py-2 text-[11px] text-[#FB7185]">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[#1D1F2C] bg-[#090A0F] px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            data-tip-title="Cerrar exportación"
            data-tip="Cierra la ventana de exportación y vuelve al estudio sin generar archivo."
            className="rounded border border-[#262938] bg-[#13141C] px-3 py-1.5 text-xs text-[#CBD5E1] hover:text-[#F8FAFC]"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={rendering}
            data-testid="confirm-export-btn"
            data-tip-title="Descargar WAV renderizado"
            data-tip="Procesa todas las pistas y movimientos 3D en un archivo WAV listo para reproducir o masterizar."
            className="inline-flex items-center gap-1.5 rounded bg-[#F8FAFC] px-4 py-1.5 text-xs font-semibold text-[#07070A] hover:bg-white disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{rendering ? 'Renderizando...' : 'Exportar WAV'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
