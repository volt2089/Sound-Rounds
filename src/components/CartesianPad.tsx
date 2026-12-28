import React, { useRef } from 'react';
import { clamp, computeStereoPointPositions } from '../audio/dspMath';
import { AudioChannel } from '../types/orbita';

interface CartesianPadProps {
  channel: AudioChannel;
  rangeMeters: number;
  onChangeXZ: (x: number, z: number, recordHistory: boolean) => void;
  onChangeY: (y: number, recordHistory: boolean) => void;
}

/**
 * Interactive 2D studio Cartesian Pad (X horizontal, Z front-to-back) + Y height rail.
 * Double-click resets to Front center (0, 0, -2.5).
 */
export const CartesianPad: React.FC<CartesianPadProps> = ({
  channel,
  rangeMeters,
  onChangeXZ,
  onChangeY,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const bound = Math.max(3, rangeMeters);
  const pts = computeStereoPointPositions(channel.position, channel.isStereo);

  const toPercentX = (val: number) => clamp(((val / bound) + 1) * 50, 3, 97);
  const toPercentZ = (val: number) => clamp(((val / bound) + 1) * 50, 3, 97);

  const updateFromClient = (clientX: number, clientY: number, commit: boolean) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = clamp((clientX - rect.left) / rect.width, 0, 1);
    const nz = clamp((clientY - rect.top) / rect.height, 0, 1);
    const x = Number(((nx * 2 - 1) * bound).toFixed(2));
    const z = Number(((nz * 2 - 1) * bound).toFixed(2));
    onChangeXZ(x, z, commit);
  };

  return (
    <div className="flex items-stretch gap-2.5">
      {/* 2D XZ Pad */}
      <div
        ref={padRef}
        role="application"
        aria-label={`Pad cartesiano X Z de ${channel.name}`}
        data-testid="orbita-cartesian-pad"
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClient(e.clientX, e.clientY, false);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromClient(e.clientX, e.clientY, false);
        }}
        onPointerUp={(e) => {
          if (!draggingRef.current) return;
          draggingRef.current = false;
          updateFromClient(e.clientX, e.clientY, true);
        }}
        onDoubleClick={() => onChangeXZ(0, -2.5, true)}
        title="Arrastra para mover en X/Z · Doble clic restablece al frente"
        className="relative flex-1 aspect-square max-h-[124px] rounded border border-[#283142] bg-[#0B0E14] overflow-hidden cursor-crosshair touch-none"
      >
        {/* Acoustic reticle grid SVG */}
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full">
          <circle cx="50" cy="50" r="16" fill="none" stroke="#1E2634" strokeWidth="0.7" />
          <circle cx="50" cy="50" r="32" fill="none" stroke="#1E2634" strokeWidth="0.7" />
          <circle cx="50" cy="50" r="47" fill="none" stroke="#263042" strokeWidth="0.8" />
          <line x1="50" y1="3" x2="50" y2="97" stroke="#1E2634" strokeWidth="0.7" />
          <line x1="3" y1="50" x2="97" y2="50" stroke="#1E2634" strokeWidth="0.7" />
          <line x1="50" y1="50" x2="50" y2="5" stroke="#E69B3A" strokeWidth="0.8" strokeOpacity="0.4" />

          {/* Stereo L/R connecting line */}
          {channel.isStereo && (
            <polyline
              points={`${toPercentX(pts.left.x)},${toPercentZ(pts.left.z)} ${toPercentX(channel.position.x)},${toPercentZ(channel.position.z)} ${toPercentX(pts.right.x)},${toPercentZ(pts.right.z)}`}
              fill="none"
              stroke="#8EA5C4"
              strokeWidth="0.9"
              strokeOpacity="0.7"
            />
          )}

          {/* Listener head reticle */}
          <circle cx="50" cy="50" r="3.2" fill="#2A3446" stroke="#9AA8C0" strokeWidth="0.9" />
          <polygon points="50,43.5 47.6,47.2 52.4,47.2" fill="#E69B3A" />
        </svg>

        {/* Axis markers */}
        <span className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-mono text-[#7C889E]">
          -Z
        </span>
        <span className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 text-[9px] font-mono text-[#7C889E]">
          +Z
        </span>
        <span className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[#4BB2D0]">
          L
        </span>
        <span className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[#E69B3A]">
          R
        </span>

        {/* Stereo L & R sub-dots */}
        {channel.isStereo && (
          <>
            <div
              style={{
                left: `${toPercentX(pts.left.x)}%`,
                top: `${toPercentZ(pts.left.z)}%`,
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 h-2.5 w-2.5 rounded-full bg-[#4BB2D0] border border-[#0B0D11]"
            />
            <div
              style={{
                left: `${toPercentX(pts.right.x)}%`,
                top: `${toPercentZ(pts.right.z)}%`,
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 h-2.5 w-2.5 rounded-full bg-[#E69B3A] border border-[#0B0D11]"
            />
          </>
        )}

        {/* Primary channel puck */}
        <div
          style={{
            left: `${toPercentX(channel.position.x)}%`,
            top: `${toPercentZ(channel.position.z)}%`,
            backgroundColor: channel.color,
          }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 h-3.5 w-3.5 rounded-full border-2 border-[#F8FAFC] shadow"
        />
      </div>

      {/* Vertical Y Height Rail */}
      <div className="flex flex-col items-center justify-between py-1 px-1.5 rounded border border-[#242C3A] bg-[#0B0E14] shrink-0">
        <span className="text-[9px] font-mono text-[#8F9BB0]">+Y</span>
        <input
          type="range"
          aria-label={`Altura Y en metros de ${channel.name}`}
          min={-bound}
          max={bound}
          step={0.1}
          value={clamp(channel.position.y, -bound, bound)}
          onDoubleClick={() => onChangeY(0, true)}
          onChange={(e) => onChangeY(parseFloat(e.target.value), false)}
          onPointerUp={(e) => onChangeY(parseFloat((e.target as HTMLInputElement).value), true)}
          className="studio-fader-v h-[82px]"
          title="Altura Y (doble clic restablece a 0.0 m)"
        />
        <span className="text-[9px] font-mono tabular-nums text-[#C4CEE0]">
          {channel.position.y.toFixed(1)}m
        </span>
      </div>
    </div>
  );
};
