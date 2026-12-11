import React, { useMemo } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { hapticTap } from '../utils/haptics';
import {
  LayoutDashboard,
  ClipboardEdit,
  History,
  QrCode,
  Menu,
  BarChart3,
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

  const tabs = useMemo<BottomTab[]>(() => {
    const keys = new Set((user?.menus || []).map((m) => m.key));
    const list: BottomTab[] = [];

    if (keys.has('dashboard')) {
      list.push({ key: 'dashboard', label: 'Beranda', to: '/dashboard', icon: LayoutDashboard });
    }
    if (keys.has('inspection.form')) {
      list.push({ key: 'inspection.form', label: 'Input', to: '/inspections/new', icon: ClipboardEdit });
    }
    if (keys.has('inspection.history')) {
      list.push({ key: 'inspection.history', label: 'Riwayat', to: '/inspections', icon: History });
    }
    if (keys.has('scanner') && list.length < 4) {
      list.push({ key: 'scanner', label: 'Scanner', to: '/scan', icon: QrCode });
    }
    if (keys.has('inspection.dashboard') && list.length < 4) {
      list.push({ key: 'inspection.dashboard', label: 'Analitik', to: '/inspection-dashboard', icon: BarChart3 });
    }
    return list.slice(0, 4);
  }, [user?.menus]);

  return (
    <nav
      aria-label="Navigasi cepat mobile"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#0d1321]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
    >
      <div className="flex items-stretch justify-around h-16 px-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.key}
              to={tab.to}
              end
              onClick={() => hapticTap()}
              className={({ isActive }) =>
                `relative flex-1 flex flex-col items-center justify-center gap-1 min-w-0 px-1 text-[11px] font-medium transition-all duration-150 active:scale-90 ${
                  isActive
                    ? 'text-teal-600 dark:text-teal-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400 active:text-slate-900 dark:active:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] rounded-full bg-teal-500"
                    />
                  )}
                  <span
                    className={`flex items-center justify-center w-10 h-7 rounded-full transition-all duration-150 ${
                      isActive ? 'bg-teal-50 dark:bg-teal-500/15 animate-tab-pop' : ''
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate leading-none">{tab.label}</span>
                </>
              )}
            </NavLink>
          );
        })}

        <button
          type="button"
          onClick={() => {
            hapticTap();
            onOpenMenu();
          }}
          aria-label="Buka semua menu"
          className="flex-1 flex flex-col items-center justify-center gap-1 min-w-0 px-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 active:text-slate-900 dark:active:text-white active:scale-90 transition-all duration-150"
        >
          <span className="flex items-center justify-center w-10 h-7 rounded-full">
            <Menu className="w-[18px] h-[18px]" />
          </span>
          <span className="truncate leading-none">Menu</span>
        </button>
      </div>
    </nav>
  );
};
