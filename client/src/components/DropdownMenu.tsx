import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface DropdownItem {
  id: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'default' | 'danger';
  dividerBefore?: boolean;
}

interface DropdownMenuProps {
  label: string;
  icon?: React.ReactNode;
  items: DropdownItem[];
  align?: 'left' | 'right';
  disabled?: boolean;
  buttonClassName?: string;
  ariaLabel?: string;
  hideChevron?: boolean;
  customTrigger?: React.ReactNode;
  header?: React.ReactNode;
  menuWidthClass?: string;
}

export const DropdownMenu: React.FC<DropdownMenuProps> = ({
  label,
  icon,
  items,
  align = 'right',
  disabled = false,
  buttonClassName,
  ariaLabel,
  hideChevron = false,
  customTrigger,
  header,
  menuWidthClass = 'w-56',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-block text-left">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel || label}
        onClick={() => setOpen((prev) => !prev)}
        className={
          buttonClassName ||
          'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition disabled:opacity-50 disabled:cursor-not-allowed'
        }
      >
        {customTrigger ? (
          customTrigger
        ) : (
          <>
            {icon}
            <span>{label}</span>
            {!hideChevron && (
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                  open ? 'rotate-180' : ''
                }`}
              />
            )}
          </>
        )}
      </button>

      {open && (
        <div
          role="menu"
          data-lenis-prevent
          className={`absolute z-[60] mt-1.5 ${menuWidthClass} max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-6.5rem)] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#111827] shadow-xl ring-1 ring-black/5 dark:ring-white/5 ${
            align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left'
          }`}
        >
          {header && (
            <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800">
              {header}
            </div>
          )}
          <div className="py-1">
            {items.map((item) => (
              <React.Fragment key={item.id}>
                {item.dividerBefore && (
                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                  className={`w-full text-left px-3.5 py-2.5 text-xs flex items-start gap-2.5 transition disabled:opacity-45 disabled:cursor-not-allowed ${
                    item.tone === 'danger'
                      ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                  }`}
                >
                  {item.icon && <span className="mt-0.5 shrink-0">{item.icon}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium leading-snug">{item.label}</span>
                    {item.description && (
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {item.description}
                      </span>
                    )}
                  </span>
                </button>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
