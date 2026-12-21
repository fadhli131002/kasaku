import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { XIcon } from './icons';
import { SPRING_MORPH } from './MotionPrimitives';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
}

export function BottomSheet({
  open,
  onClose,
  title,
  children,
  footer,
  maxWidthClass = 'md:max-w-lg',
}: BottomSheetProps) {
  const [dragOffset, setDragOffset] = useState(0);
  const startYRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) {
      return;
    }
    startYRef.current = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (startYRef.current === null) return;
    const dy = e.clientY - startYRef.current;
    if (dy > 0) setDragOffset(dy);
  };

  const onPointerUp = () => {
    if (dragOffset > 96) {
      setDragOffset(0);
      startYRef.current = null;
      onClose();
      return;
    }
    setDragOffset(0);
    startYRef.current = null;
  };

  const content = (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 md:items-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ y: '100%', scale: 0.98 }}
            animate={{ y: dragOffset, scale: 1 }}
            exit={{ y: '100%', opacity: 0.7 }}
            transition={dragOffset > 0 ? { duration: 0 } : SPRING_MORPH}
            className={`glass-sheet flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[28px] md:rounded-[28px] ${maxWidthClass}`}
          >
            <div
              className="glass-chrome hairline-b shrink-0 px-5 pt-2.5 pb-3"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
            >
              <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-current opacity-20 md:hidden" />
              <div className="flex items-center justify-between gap-3">
                <h2 className="headline-text">{title}</h2>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={onClose}
                  aria-label="Tutup"
                  className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <XIcon size={20} />
                </button>
              </div>
            </div>

            <div className="sleek-scroll flex-1 overflow-y-auto px-5 py-4">{children}</div>

            {footer && (
              <div className="hairline-t pb-safe shrink-0 px-5 py-3.5">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
