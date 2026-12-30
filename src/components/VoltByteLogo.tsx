import React from 'react';

interface VoltByteLogoProps {
  className?: string;
  showWordmark?: boolean;
}

/**
 * Bespoke VoltByte Work emblem crafted directly from the user's banner:
 * Crisp white minimal top-hat silhouette with acoustic waveform crown & sleek winged brim.
 */
export const VoltByteLogo: React.FC<VoltByteLogoProps> = ({
  className = 'h-6',
  showWordmark = true,
}) => {
  return (
    <div className="flex items-center gap-2 shrink-0 select-none">
      <svg
        viewBox="0 0 64 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${className} w-auto shrink-0`}
        aria-hidden="true"
      >
        {/* Top-hat crown */}
        <path
          d="M20 27L16.5 9.5C21.5 5.8 33.5 5.2 46.5 11.2L42.5 27.2"
          stroke="#F8FAFC"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Internal audio-waveform crown motif */}
        <path
          d="M21 26.5L23.5 17.5L26.2 26L29.5 12L32.8 26.5L36.2 17.8L38.8 26.2"
          stroke="#F8FAFC"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Swept brim & sleek visor base */}
        <path
          d="M6.5 23.5C11.5 29.8 19.5 31.2 30.5 28.2C41.5 31.2 49.5 29.6 56.5 22.8C53.2 31.2 45.2 36.2 30.8 41.2C17.2 36.4 9.6 31.4 6.5 23.5Z"
          stroke="#F8FAFC"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Subtle dual visor accent lines */}
        <path
          d="M15.5 31.8C20.5 34.4 25.5 36.1 30.8 37.6C36.1 36.1 41.2 34.3 46.2 31.6"
          stroke="#A78BFA"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.9"
        />
        <circle cx="30.8" cy="34.2" r="1.4" fill="#FB7185" />
      </svg>

      {showWordmark && (
        <span
          style={{ fontFamily: 'var(--font-display)' }}
          className="hidden min-[350px]:inline text-[13px] sm:text-[15px] font-semibold tracking-[-0.015em] text-[#F8FAFC] whitespace-nowrap shrink-0"
        >
          VoltByte<span className="hidden sm:inline"> Sound Rounds</span>
        </span>
      )}
    </div>
  );
};
