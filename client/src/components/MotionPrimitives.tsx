import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

gsap.registerPlugin(ScrollTrigger);

function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0
  );
}

/**
 * Provides smooth inertial scrolling (Lenis synced to GSAP ticker) on desktop pointer devices.
 * Automatically disabled on touch/mobile PWA (native OS momentum scroll is smoother & avoids
 * blocking dropdowns, horizontal tables, modals, and mobile virtual keyboards).
 */
export const SmoothScrollProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  const prefersReduced = useReducedMotion();
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    if (prefersReduced || isTouchDevice()) return;

    const lenis = new Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      touchMultiplier: 1.4,
      prevent: (node) => {
        if (node.closest('[data-lenis-prevent], [role="dialog"], .no-lenis')) {
          return true;
        }
        let cur: HTMLElement | null = node;
        while (cur && cur !== document.body && cur !== document.documentElement && cur.id !== 'root') {
          const oy = window.getComputedStyle(cur).overflowY;
          if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) {
            return true;
          }
          cur = cur.parentElement;
        }
        return false;
      },
    });

    lenisRef.current = lenis;
    lenis.on('scroll', ScrollTrigger.update);

    const onTick = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(onTick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(onTick);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [prefersReduced]);

  useEffect(() => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true });
    } else if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0 });
    }
    const raf = window.requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => window.cancelAnimationFrame(raf);
  }, [pathname]);

  return <>{children}</>;
};

/**
 * Shared route entrance & exit stage powered by AnimatePresence.
 * Renders immediately on touch/mobile PWA to avoid white flashes and sticky/fixed glitches.
 */
export const AnimatedRouteStage: React.FC<{
  routeKey: string;
  children: React.ReactNode;
}> = ({ routeKey, children }) => {
  const prefersReduced = useReducedMotion();

  if (prefersReduced || isTouchDevice()) {
    return <div className="w-full">{children}</div>;
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={routeKey}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{
          type: 'spring',
          stiffness: 380,
          damping: 32,
          mass: 0.72,
        }}
        className="w-full"
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};
