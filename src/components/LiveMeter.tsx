import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { gainToDb, linearToMeterPercent } from '../audio/dspMath';

interface LiveMeterProps {
  channelId?: string; // omit for master
  orientation?: 'horizontal' | 'vertical';
  isActive: boolean;
  className?: string;
  showNumeric?: boolean;
}

/**
 * High-efficiency live stereo meter driven via direct DOM transforms on rAF
 * so metering never triggers React component re-renders at 60Hz.
 */
export const LiveMeter: React.FC<LiveMeterProps> = ({
  channelId,
  orientation = 'horizontal',
  isActive,
  className = '',
  showNumeric = false,
}) => {
  const barLRef = useRef<HTMLDivElement | null>(null);
  const barRRef = useRef<HTMLDivElement | null>(null);
  const clipLRef = useRef<HTMLDivElement | null>(null);
  const clipRRef = useRef<HTMLDivElement | null>(null);
  const peakTextRef = useRef<HTMLSpanElement | null>(null);
  const lufsTextRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let smoothL = 0;
    let smoothR = 0;
    let holdPeakDb = -96;
    let frameCounter = 0;

    const update = () => {
      const reading = channelId
        ? audioEngine.getChannelMeter(channelId)
        : audioEngine.getMasterMeter();

      const targetL = linearToMeterPercent(reading.peakL);
      const targetR = linearToMeterPercent(reading.peakR);

      // Fast attack, smooth studio release decay
      smoothL = targetL >= smoothL ? targetL : Math.max(0, smoothL - 2.6);
      smoothR = targetR >= smoothR ? targetR : Math.max(0, smoothR - 2.6);

      const sL = smoothL / 100;
      const sR = smoothR / 100;

      if (barLRef.current) {
        barLRef.current.style.transform =
          orientation === 'horizontal' ? `scaleX(${sL})` : `scaleY(${sL})`;
      }
      if (barRRef.current) {
        barRRef.current.style.transform =
          orientation === 'horizontal' ? `scaleX(${sR})` : `scaleY(${sR})`;
      }
      if (clipLRef.current) {
        clipLRef.current.style.opacity = reading.peakL >= 0.99 ? '1' : '0.15';
      }
      if (clipRRef.current) {
        clipRRef.current.style.opacity = reading.peakR >= 0.99 ? '1' : '0.15';
      }

      if (showNumeric) {
        frameCounter++;
        const maxPeak = Math.max(reading.peakL, reading.peakR);
        const curDb = gainToDb(maxPeak);
        if (curDb > holdPeakDb) {
          holdPeakDb = curDb;
        } else if (frameCounter % 6 === 0) {
          holdPeakDb = Math.max(-96, holdPeakDb - 1.5);
        }

        if (frameCounter % 4 === 0) {
          if (peakTextRef.current) {
            peakTextRef.current.textContent =
              holdPeakDb <= -95 ? '-∞' : `${holdPeakDb.toFixed(1)}`;
          }
          if (lufsTextRef.current) {
            const lufsVal = reading.lufs;
            lufsTextRef.current.textContent =
              !Number.isFinite(lufsVal) || lufsVal <= -70 ? '-∞' : `${lufsVal.toFixed(1)}`;
          }
        }
      }

      if (isActive || smoothL > 0.2 || smoothR > 0.2) {
        rafId = requestAnimationFrame(update);
      }
    };

    rafId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(rafId);
  }, [channelId, orientation, isActive, showNumeric]);

  if (orientation === 'vertical') {
    return (
      <div className={`flex flex-col items-center gap-1.5 ${className}`}>
        <div className="flex items-stretch gap-1 h-full min-h-[96px]">
          {/* Left Bar */}
          <div className="flex flex-col items-center gap-0.5 h-full">
            <div
              ref={clipLRef}
              className="w-2 h-1 rounded-[1px] bg-[#EF4444] opacity-15 shrink-0"
              title="Clip canal izquierdo"
            />
            <div className="relative w-2 flex-1 rounded-[2px] bg-[#0B0D11] border border-[#222936] overflow-hidden">
              <div
                ref={barLRef}
                style={{
                  transform: 'scaleY(0)',
                  transformOrigin: 'bottom',
                  background:
                    'linear-gradient(to top, #22C55E 0%, #22C55E 68%, #F59E0B 86%, #EF4444 100%)',
                }}
                className="absolute inset-0 will-change-transform"
              />
            </div>
            <span className="text-[9px] font-mono text-[#616D82]">I</span>
          </div>

          {/* Right Bar */}
          <div className="flex flex-col items-center gap-0.5 h-full">
            <div
              ref={clipRRef}
              className="w-2 h-1 rounded-[1px] bg-[#EF4444] opacity-15 shrink-0"
              title="Clip canal derecho"
            />
            <div className="relative w-2 flex-1 rounded-[2px] bg-[#0B0D11] border border-[#222936] overflow-hidden">
              <div
                ref={barRRef}
                style={{
                  transform: 'scaleY(0)',
                  transformOrigin: 'bottom',
                  background:
                    'linear-gradient(to top, #22C55E 0%, #22C55E 68%, #F59E0B 86%, #EF4444 100%)',
                }}
                className="absolute inset-0 will-change-transform"
              />
            </div>
            <span className="text-[9px] font-mono text-[#616D82]">D</span>
          </div>
        </div>

        {showNumeric && (
          <div className="flex flex-col items-center text-[10px] font-mono tabular-nums leading-tight text-[#8F9BB0]">
            <div>
              Pico <span ref={peakTextRef} className="text-[#E6EAF2]">-∞</span>
            </div>
            <div>
              LUFS <span ref={lufsTextRef} className="text-[#4BB2D0]">-∞</span>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-[2px] w-full ${className}`} aria-hidden="true">
      <div className="relative h-[4px] w-full rounded-[1px] bg-[#0B0D11] overflow-hidden">
        <div
          ref={barLRef}
          style={{
            transform: 'scaleX(0)',
            transformOrigin: 'left',
            background:
              'linear-gradient(to right, #22C55E 0%, #22C55E 70%, #F59E0B 88%, #EF4444 100%)',
          }}
          className="absolute inset-0 will-change-transform"
        />
      </div>
      <div className="relative h-[4px] w-full rounded-[1px] bg-[#0B0D11] overflow-hidden">
        <div
          ref={barRRef}
          style={{
            transform: 'scaleX(0)',
            transformOrigin: 'left',
            background:
              'linear-gradient(to right, #22C55E 0%, #22C55E 70%, #F59E0B 88%, #EF4444 100%)',
          }}
          className="absolute inset-0 will-change-transform"
        />
      </div>
    </div>
  );
};
