import { forwardRef, useImperativeHandle, useCallback } from 'react';
import { motion, useAnimate } from 'motion/react';
import type { AnimatedIconHandle, AnimatedIconProps } from './types';

const PlusIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 24, color = 'currentColor', strokeWidth = 2, className = '' }, ref) => {
    const [scope, animate] = useAnimate();

    const start = useCallback(async () => {
      await animate(scope.current, { rotate: 90, scale: 1.08 }, { duration: 0.25, ease: 'easeOut' });
    }, [animate, scope]);

    const stop = useCallback(async () => {
      await animate(scope.current, { rotate: 0, scale: 1 }, { duration: 0.22, ease: 'easeOut' });
    }, [animate, scope]);

    useImperativeHandle(ref, () => ({ startAnimation: start, stopAnimation: stop }));

    return (
      <motion.svg
        ref={scope}
        onHoverStart={start}
        onHoverEnd={stop}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`cursor-pointer ${className}`}
        aria-hidden="true"
      >
        <path d="M12 5v14" />
        <path d="M5 12h14" />
      </motion.svg>
    );
  }
);

PlusIcon.displayName = 'PlusIcon';
export default PlusIcon;
