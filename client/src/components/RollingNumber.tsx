import React, { useEffect, useState } from 'react';
import { animate, useMotionValue, useReducedMotion } from 'motion/react';

interface RollingNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  duration?: number;
}

/**
 * Smooth rolling KPI counter powered by Motion's spring/tween motionValue.
 * Respects `prefers-reduced-motion` by snapping directly to the target value.
 */
export const RollingNumber: React.FC<RollingNumberProps> = ({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  className = '',
  duration = 0.72,
}) => {
  const prefersReduced = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const motionVal = useMotionValue(prefersReduced ? safeTarget : 0);
  const [display, setDisplay] = useState<number>(prefersReduced ? safeTarget : 0);

  useEffect(() => {
    if (prefersReduced) {
      motionVal.set(safeTarget);
      setDisplay(safeTarget);
      return;
    }
    const controls = animate(motionVal, safeTarget, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        setDisplay(latest);
      },
    });
    return () => controls.stop();
  }, [safeTarget, duration, prefersReduced, motionVal]);

  const factor = Math.pow(10, decimals);
  const rounded = decimals > 0 ? Math.round(display * factor) / factor : Math.round(display);
  const formatted = rounded.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};
