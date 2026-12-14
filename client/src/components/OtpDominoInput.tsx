import React, { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface OtpDominoInputProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}

const SLOTS = [0, 1, 2, 3, 4, 5] as const;

/**
 * Six-tile interactive OTP Authenticator input with sequential 3D domino cascade & tactile spring knock.
 */
export const OtpDominoInput: React.FC<OtpDominoInputProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const prefersReduced = useReducedMotion();
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = SLOTS.map((i) => value[i] || '');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 140);
    return () => window.clearTimeout(timer);
  }, []);

  const updateAt = (idx: number, char: string) => {
    const arr = SLOTS.map((i) => value[i] || '');
    arr[idx] = char;
    const joined = arr.join('').slice(0, 6);
    onChange(joined);
  };

  const handleDigitChange = (idx: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      updateAt(idx, '');
      return;
    }
    if (cleaned.length > 1) {
      const merged = (value.slice(0, idx) + cleaned).slice(0, 6);
      onChange(merged);
      const nextFocus = Math.min(5, idx + cleaned.length);
      inputRefs.current[nextFocus]?.focus();
      return;
    }
    updateAt(idx, cleaned);
    if (idx < 5) {
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[idx]) {
        e.preventDefault();
        updateAt(idx, '');
        return;
      }
      if (idx > 0) {
        e.preventDefault();
        updateAt(idx - 1, '');
        inputRefs.current[idx - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      inputRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < 5) {
      e.preventDefault();
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    onChange(pasted);
    const focusIdx = Math.min(5, pasted.length - 1);
    inputRefs.current[focusIdx]?.focus();
  };

  return (
    <div className="space-y-3" style={{ perspective: '960px' }}>
      <div className="grid grid-cols-6 gap-2 sm:gap-2.5 max-w-xs mx-auto">
        {SLOTS.map((idx) => {
          const filled = Boolean(digits[idx]);
          return (
            <motion.div
              key={idx}
              initial={
                prefersReduced
                  ? { opacity: 1 }
                  : { opacity: 0, rotateX: -72, y: -14, scale: 0.9 }
              }
              animate={
                prefersReduced
                  ? { opacity: 1 }
                  : {
                      opacity: 1,
                      rotateX: filled ? [0, -10, 0] : 0,
                      y: 0,
                      scale: filled ? [1, 1.07, 1] : 1,
                    }
              }
              transition={
                prefersReduced
                  ? { duration: 0.01 }
                  : {
                      opacity: { duration: 0.25, delay: idx * 0.055 },
                      rotateX: { type: 'spring', stiffness: 360, damping: 20, delay: filled ? 0 : idx * 0.055 },
                      y: { type: 'spring', stiffness: 360, damping: 22, delay: idx * 0.055 },
                      scale: { type: 'spring', stiffness: 420, damping: 20 },
                    }
              }
              style={{ transformStyle: 'preserve-3d' }}
              className={`relative rounded-xl border transition-colors ${
                filled
                  ? 'border-teal-500 bg-teal-50/90 dark:bg-teal-950/55 shadow-md shadow-teal-500/15'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm'
              }`}
            >
              {/* Domino header pip indicator */}
              <div className="flex justify-center pt-1.5">
                <span
                  className={`h-1 w-4 rounded-full transition-colors ${
                    filled ? 'bg-teal-500' : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                />
              </div>

              <input
                ref={(el) => {
                  inputRefs.current[idx] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                maxLength={6}
                disabled={disabled}
                aria-label={`Digit OTP ke-${idx + 1}`}
                value={digits[idx]}
                onChange={(e) => handleDigitChange(idx, e.target.value)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                onPaste={handlePaste}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full h-11 sm:h-12 bg-transparent text-center text-xl sm:text-2xl font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded-b-xl"
              />
            </motion.div>
          );
        })}
      </div>

      <p className="text-[11px] text-slate-600 dark:text-slate-300 text-center font-medium">
        {value.length === 0
          ? 'Ketik atau tempel (paste) 6 digit kode dari Google Authenticator'
          : value.length === 6
            ? '6 digit lengkap, siap diverifikasi'
            : `${value.length} dari 6 digit terisi`}
      </p>
    </div>
  );
};
