import React from 'react';
import { useTheme } from '../context/ThemeContext';
import { Sun, Moon } from 'lucide-react';

export const ThemeToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { theme, toggleTheme, isDark } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`relative p-2 rounded-xl border transition-all duration-300 flex items-center justify-center group ${
        isDark
          ? 'bg-slate-900 hover:bg-slate-800 border-slate-700/80 text-amber-400 hover:text-amber-300 shadow-sm'
          : 'bg-white hover:bg-slate-50 border-slate-200 text-amber-500 hover:text-amber-600 shadow-sm'
      } ${className}`}
      title={isDark ? 'Ganti ke Mode Terang (Light Mode)' : 'Ganti ke Mode Gelap (Dark Mode)'}
      aria-label="Toggle Dark and Light Mode"
    >
      <div className="relative w-4 h-4 flex items-center justify-center">
        {isDark ? (
          <Moon className="w-4 h-4 transition-transform duration-300 group-hover:-rotate-12" />
        ) : (
          <Sun className="w-4 h-4 transition-transform duration-300 group-hover:rotate-45" />
        )}
      </div>
      <span className="sr-only">
        {isDark ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
      </span>
    </button>
  );
};
