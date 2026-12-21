import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'motion/react';
import { RightChevronIcon, XIcon } from './icons';

interface PeekExpandSheetProps {
  open: boolean;
  onClose: () => void;
  onExpandToPage: () => void;
  title: string;
  subtitle?: string;
  accent?: boolean;
  actionLabel: string;
  children: React.ReactNode;
}

const SPRING_GLIDE = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 34,
  mass: 0.85,
};

export function PeekExpandSheet({
  open,
  onClose,
  onExpandToPage,
  title,
  subtitle,
  accent = false,
  actionLabel,
  children,
}: PeekExpandSheetProps) {
  const [viewportH, setViewportH] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight : 800
  );
  const [expanding, setExpanding] = useState(false);

  const halfY = Math.round(viewportH * 0.44); // ~56% visible sheet in peek state
  const y = useMotionValue(viewportH);

  const dragStartYRef = useRef<number | null>(null);
  const sheetStartYRef = useRef<number>(halfY);
  const dragStartTimeRef = useRef<number>(0);
  const isAnimatingOutRef = useRef(false);

  // GPU-only derived transforms — zero layout recalculations during drag
  const cornerRadius = useTransform(y, [0, halfY * 0.7, halfY], [0, 26, 30]);
  const backdropOpacity = useTransform(y, [0, halfY, viewportH], [0.92, 0.56, 0]);
  const handleWidth = useTransform(y, [0, halfY * 0.5, halfY], [56, 48, 42]);
  const handleOpacity = useTransform(y, [0, halfY * 0.35, halfY], [0, 0.45, 0.32]);
  const innerOpacity = useTransform(y, [0, halfY * 0.25, halfY], [0, 0.9, 1]);
  const canvasVeilOpacity = useTransform(y, [0, halfY * 0.3, halfY], [1, 0.2, 0]);

  useEffect(() => {
    const onResize = () => setViewportH(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!open) {
      setExpanding(false);
      isAnimatingOutRef.current = false;
      return;
    }

    isAnimatingOutRef.current = false;
    setExpanding(false);
    const currentH = window.innerHeight;
    setViewportH(currentH);
    const targetHalf = Math.round(currentH * 0.44);

    // Smooth spring entrance from bottom to half-sheet
    y.set(currentH);
    const controls = animate(y, targetHalf, SPRING_GLIDE);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        dismissSheet();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      controls.stop();
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const dismissSheet = () => {
    if (isAnimatingOutRef.current) return;
    isAnimatingOutRef.current = true;
    animate(y, viewportH, {
      type: 'spring',
      stiffness: 380,
      damping: 36,
      mass: 0.75,
      onComplete: () => {
        onClose();
      },
    });
  };

  const expandToFullPage = () => {
    if (isAnimatingOutRef.current) return;
    isAnimatingOutRef.current = true;
    setExpanding(true);

    animate(y, 0, {
      type: 'tween',
      duration: 0.26,
      ease: [0.22, 1, 0.36, 1],
      onComplete: () => {
        onExpandToPage();
      },
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (isAnimatingOutRef.current) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    dragStartYRef.current = e.clientY;
    sheetStartYRef.current = y.get();
    dragStartTimeRef.current = performance.now();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (dragStartYRef.current === null || isAnimatingOutRef.current) return;
    const dy = e.clientY - dragStartYRef.current;
    const nextY = sheetStartYRef.current + dy;
    // Clamp smoothly between 0 (top of screen) and viewportH (dismissed)
    y.set(Math.max(0, Math.min(viewportH, nextY)));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (dragStartYRef.current === null || isAnimatingOutRef.current) return;
    const dy = e.clientY - dragStartYRef.current;
    const elapsed = Math.max(1, performance.now() - dragStartTimeRef.current);
    const velocity = dy / elapsed; // px/ms; negative = flick up, positive = flick down
    const currentY = y.get();

    dragStartYRef.current = null;

    // Expand to full page if pulled up past ~28% of halfY or quick upward flick
    if (currentY <= halfY * 0.68 || (dy < -36 && velocity < -0.35)) {
      expandToFullPage();
      return;
    }

    // Dismiss if pulled down significantly or quick downward flick
    if (currentY >= halfY + 95 || (dy > 44 && velocity > 0.4)) {
      dismissSheet();
      return;
    }

    // Spring gently back to half-sheet rest position
    animate(y, halfY, SPRING_GLIDE);
  };

  const content = (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[65] flex items-start justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          {/* GPU-animated Backdrop (zero backdrop-blur for locked 60/120fps drag) */}
          <motion.div
            style={{ opacity: backdropOpacity }}
            className="absolute inset-0 bg-black"
            onClick={() => !expanding && dismissSheet()}
            aria-hidden="true"
          />

          {/* Full-height GPU-translated Sheet (Zero layout thrash when dragging up to 100%) */}
          <motion.div
            style={{
              y,
              borderTopLeftRadius: cornerRadius,
              borderTopRightRadius: cornerRadius,
              height: '100dvh',
              touchAction: 'none',
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className={`glass-sheet relative z-10 flex w-full max-w-lg flex-col overflow-hidden select-none ${
              accent ? 'border-t-[#38B6FF]/35' : ''
            }`}
          >
            {/* Seamless canvas veil that blends into the destination page at y -> 0 */}
            <motion.div
              aria-hidden="true"
              style={{
                opacity: canvasVeilOpacity,
                backgroundColor: 'var(--bg-canvas)',
              }}
              className="pointer-events-none absolute inset-0 z-20"
            />

            {/* Minimalist Grab Handle (no helper text) */}
            <div className="shrink-0 cursor-grab pt-3 pb-2 active:cursor-grabbing">
              <motion.div
                style={{ width: handleWidth, opacity: handleOpacity }}
                className="mx-auto h-1.5 rounded-full bg-current"
              />
            </div>

            {/* Inner Peek Content kept cleanly inside the visible half-sheet area */}
            <motion.div
              style={{ opacity: innerOpacity, maxHeight: `calc(${viewportH - halfY}px - 28px)` }}
              className="flex flex-1 flex-col justify-between overflow-hidden px-5 pb-5"
            >
              <div className="min-h-0 flex-1 overflow-y-auto sleek-scroll">
                <div className="mb-3 flex items-start justify-between gap-3 pt-1">
                  <div className="min-w-0">
                    <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
                    {subtitle && (
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {subtitle}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={dismissSheet}
                    aria-label="Tutup pratinjau"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/10 dark:hover:bg-white/10"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <XIcon size={18} />
                  </button>
                </div>

                {children}
              </div>

              <div className="pb-safe shrink-0 pt-3">
                <button
                  type="button"
                  onClick={expandToFullPage}
                  className="btn-primary flex w-full items-center justify-center gap-2 text-sm"
                >
                  <span>{actionLabel}</span>
                  <RightChevronIcon size={16} />
                </button>
              </div>
            </motion.div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
