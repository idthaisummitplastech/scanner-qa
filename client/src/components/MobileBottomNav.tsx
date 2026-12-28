import React, { useEffect, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { useAuth } from '../context/AuthContext';
import { hapticTap } from '../utils/haptics';
import {
  LayoutDashboard,
  ClipboardEdit,
  History,
  QrCode,
  Menu,
  BarChart3,
  AlertTriangle,
  BookOpen,
} from 'lucide-react';

interface MobileBottomNavProps {
  onOpenMenu: () => void;
}

interface BottomTab {
  key: string;
  label: string;
  to: string;
  icon: typeof LayoutDashboard;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({ onOpenMenu }) => {
  const { user } = useAuth();
  const prefersReduced = useReducedMotion();
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  // Auto-hide bottom dock while mobile virtual keyboard is open so it never covers active inputs
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    if (!vv) return;
    const baseHeight = Math.max(window.innerHeight, vv.height);
    const onResize = () => {
      const ratio = vv.height / Math.max(1, baseHeight);
      const activeTag = document.activeElement?.tagName;
      const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
      setKeyboardOpen(ratio < 0.76 && isTyping);
    };
    vv.addEventListener('resize', onResize);
    window.addEventListener('focusin', onResize);
    window.addEventListener('focusout', onResize);
    return () => {
      vv.removeEventListener('resize', onResize);
      window.removeEventListener('focusin', onResize);
      window.removeEventListener('focusout', onResize);
    };
  }, []);

  const tabs = useMemo<BottomTab[]>(() => {
    const keys = new Set((user?.menus || []).map((m) => m.key));
    const list: BottomTab[] = [];

    if (keys.has('inspection.form')) {
      list.push({ key: 'inspection.form', label: 'Input', to: '/inspections/new', icon: ClipboardEdit });
    }
    if (keys.has('inspection.history')) {
      list.push({ key: 'inspection.history', label: 'Riwayat', to: '/inspections', icon: History });
    }
    if (keys.has('scanner') && list.length < 4) {
      list.push({ key: 'scanner', label: 'Scanner', to: '/scan', icon: QrCode });
    }
    if (keys.has('trouble.registration') && list.length < 4) {
      list.push({ key: 'trouble.registration', label: 'Trouble', to: '/trouble-registration', icon: AlertTriangle });
    }
    if (keys.has('inspection.dashboard') && list.length < 4) {
      list.push({ key: 'inspection.dashboard', label: 'Analitik', to: '/inspection-dashboard', icon: BarChart3 });
    }
    if (keys.has('dashboard') && list.length < 4) {
      list.push({ key: 'dashboard', label: 'Beranda', to: '/dashboard', icon: LayoutDashboard });
    }
    if (keys.has('sop.guide') && list.length < 4) {
      list.push({ key: 'sop.guide', label: 'SOP', to: '/sop', icon: BookOpen });
    }
    return list.slice(0, 4);
  }, [user?.menus]);

  if (keyboardOpen) return null;

  return (
    <div className="app-bottom-nav md:hidden fixed bottom-0 inset-x-0 z-40 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pointer-events-none">
      <nav
        aria-label="Navigasi cepat mobile"
        className="pointer-events-auto mx-auto max-w-md rounded-[1.35rem] glass-bottom-dock px-1.5 py-1.5 shadow-2xl"
      >
        <div className="flex items-center justify-around gap-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.key}
                to={tab.to}
                end
                onClick={() => hapticTap()}
                className={({ isActive }) =>
                  `relative flex-1 flex flex-col items-center justify-center gap-1 min-w-0 py-1.5 px-1 rounded-2xl text-[10px] font-semibold cursor-pointer transition-colors ${
                    isActive
                      ? 'text-teal-700 dark:text-teal-300'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="mobile-bottom-dock-pill"
                        transition={
                          prefersReduced
                            ? { duration: 0.01 }
                            : { type: 'spring', stiffness: 460, damping: 32 }
                        }
                        className="absolute inset-0.5 rounded-[1rem] bg-teal-500/12 dark:bg-teal-400/15 border border-teal-500/30 pointer-events-none"
                      />
                    )}
                    <motion.span
                      whileTap={prefersReduced ? undefined : { scale: 0.88 }}
                      className={`relative z-10 flex items-center justify-center w-10 h-8 rounded-xl transition-all duration-200 ${
                        isActive
                          ? 'neu-btn-primary text-white -translate-y-0.5 shadow-md'
                          : 'bg-transparent'
                      }`}
                    >
                      <Icon className="w-[18px] h-[18px]" />
                    </motion.span>
                    <span className="relative z-10 truncate leading-none">{tab.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}

          <motion.button
            type="button"
            whileTap={prefersReduced ? undefined : { scale: 0.9 }}
            onClick={() => {
              hapticTap();
              onOpenMenu();
            }}
            aria-label="Buka semua menu"
            className="flex-1 flex flex-col items-center justify-center gap-1 min-w-0 py-1.5 px-1 rounded-2xl text-[10px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer transition-colors"
          >
            <span className="flex items-center justify-center w-10 h-8 rounded-xl neu-pill">
              <Menu className="w-[17px] h-[17px]" />
            </span>
            <span className="truncate leading-none">Menu</span>
          </motion.button>
        </div>
      </nav>
    </div>
  );
};
