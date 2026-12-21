import { forwardRef, useImperativeHandle, useCallback } from 'react';
import { motion, useAnimate } from 'motion/react';
import type { AnimatedIconHandle, AnimatedIconProps } from './types';

const DeleteKeyIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 24, color = 'currentColor', strokeWidth = 2, className = '' }, ref) => {
    const [scope, animate] = useAnimate();

    const start = useCallback(async () => {
      await animate(scope.current, { x: [0, -3, 0] }, { duration: 0.28, ease: 'easeInOut' });
    }, [animate, scope]);

    const stop = useCallback(async () => {
      await animate(scope.current, { x: 0 }, { duration: 0.18, ease: 'easeOut' });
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
        <path d="M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z" />
        <path d="m12 9 6 6" />
        <path d="m18 9-6 6" />
      </motion.svg>
    );
  }
);

DeleteKeyIcon.displayName = 'DeleteKeyIcon';
export default DeleteKeyIcon;
