import React, { useEffect, useRef, useState } from 'react';

interface ActiveTip {
  text: string;
  label?: string;
  x: number;
  y: number;
  placement: 'top' | 'bottom';
}

const HOVER_DELAY_MS = 2000;

/**
 * Global 2-second delayed tooltip overlay.
 * Any button, tab, or control with `data-tip="..."` automatically displays a clear,
 * minimalist Spanish description after the mouse rests over it for 2 seconds.
 */
export const TooltipOverlay: React.FC = () => {
  const [tip, setTip] = useState<ActiveTip | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const clearPending = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const hideTip = () => {
      clearPending();
      activeElRef.current = null;
      setTip(null);
    };

    const resolveTipContent = (el: HTMLElement): { text: string; label?: string } | null => {
      const explicitTip = el.getAttribute('data-tip')?.trim();
      const explicitTitle = el.getAttribute('data-tip-title')?.trim() || undefined;
      if (explicitTip) {
        return { text: explicitTip, label: explicitTitle };
      }
      if (el.tagName === 'BUTTON') {
        const aria = el.getAttribute('aria-label')?.trim();
        const visibleText = el.textContent?.replace(/\s+/g, ' ').trim();
        const fallback = aria || visibleText;
        if (fallback) {
          return { text: fallback, label: explicitTitle };
        }
      }
      return null;
    };

    const showForElement = (el: HTMLElement) => {
      const resolved = resolveTipContent(el);
      if (!resolved) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      const centerX = rect.left + rect.width / 2;
      const halfWidth = Math.min(136, window.innerWidth / 2 - 12);
      const clampedX = Math.max(halfWidth + 8, Math.min(window.innerWidth - halfWidth - 8, centerX));
      const preferBottom = rect.top < 96;
      const rawY = preferBottom ? rect.bottom + 8 : rect.top - 8;
      const clampedY = Math.max(12, Math.min(window.innerHeight - 12, rawY));

      setTip({
        text: resolved.text,
        label: resolved.label,
        x: clampedX,
        y: clampedY,
        placement: preferBottom ? 'bottom' : 'top',
      });
    };

    const handlePointerOver = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const el = target?.closest?.('[data-tip], button') as HTMLElement | null;

      if (!el) {
        if (activeElRef.current) hideTip();
        return;
      }

      if (activeElRef.current === el) return;

      clearPending();
      setTip(null);
      activeElRef.current = el;

      timerRef.current = window.setTimeout(() => {
        if (activeElRef.current === el && document.body.contains(el)) {
          showForElement(el);
        }
      }, HOVER_DELAY_MS);
    };

    const handlePointerOut = (e: PointerEvent) => {
      if (!e.relatedTarget) {
        hideTip();
      }
    };

    const handlePointerDown = () => hideTip();
    const handleClick = () => hideTip();
    const handleScroll = () => hideTip();
    const handleResize = () => hideTip();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideTip();
    };

    document.addEventListener('pointerover', handlePointerOver, true);
    document.addEventListener('pointerout', handlePointerOut, true);
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('click', handleClick, true);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', hideTip);

    return () => {
      clearPending();
      document.removeEventListener('pointerover', handlePointerOver, true);
      document.removeEventListener('pointerout', handlePointerOut, true);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('click', handleClick, true);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', hideTip);
    };
  }, []);

  if (!tip) return null;

  return (
    <div
      role="tooltip"
      data-testid="vb-tooltip"
      style={{
        left: `${tip.x}px`,
        top: `${tip.y}px`,
        transform: tip.placement === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
      }}
      className="vb-tooltip-enter pointer-events-none fixed z-[100] max-w-[260px] rounded-md border border-[#32364A] bg-[#0D0E14]/95 px-2.5 py-2 shadow-2xl"
    >
      {tip.label && (
        <div className="mb-0.5 text-[11px] font-semibold text-[#F8FAFC]">{tip.label}</div>
      )}
      <p className="text-[11px] leading-snug text-[#C4C8DA]">{tip.text}</p>
    </div>
  );
};
