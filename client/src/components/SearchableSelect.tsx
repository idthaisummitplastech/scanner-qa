import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';

export interface SearchableOption {
    value: string;
    label: string;
    description?: string;
    badge?: string;
    keywords?: string;
}

interface BaseProps {
    id?: string;
    options: SearchableOption[];
    placeholder?: string;
    searchPlaceholder?: string;
    emptyText?: string;
    disabled?: boolean;
    loading?: boolean;
    onSearchChange?: (query: string) => void;
    className?: string;
    ariaLabel?: string;
}

interface SingleSearchableSelectProps extends BaseProps {
    multiple?: false;
    value: string;
    onChange: (value: string, option?: SearchableOption) => void;
    clearable?: boolean;
}

interface MultiSearchableSelectProps extends BaseProps {
    multiple: true;
    values: string[];
    onChange: (values: string[]) => void;
}

export type SearchableSelectProps = SingleSearchableSelectProps | MultiSearchableSelectProps;

export const SearchableSelect: React.FC<SearchableSelectProps> = (props) => {
    const {
        id,
        options,
        placeholder = '-- Pilih --',
        searchPlaceholder = 'Cari...',
        emptyText = 'Tidak ada opsi yang cocok.',
        disabled = false,
        loading = false,
        onSearchChange,
        className = '',
        ariaLabel,
    } = props;

    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [activeIdx, setActiveIdx] = useState(0);
    const containerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return options;
        return options.filter((opt) => {
            const hay = `${opt.label} ${opt.description || ''} ${opt.badge || ''} ${opt.keywords || ''}`.toLowerCase();
            return hay.includes(q);
        });
    }, [options, query]);

    useEffect(() => {
        setActiveIdx(0);
    }, [query, open]);

    useEffect(() => {
        if (!onSearchChange) return;
        onSearchChange(query);
    }, [query, onSearchChange]);

    useEffect(() => {
        if (!open) return;
        const t = window.setTimeout(() => searchInputRef.current?.focus(), 20);
        const onDocMouseDown = (ev: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', onDocMouseDown);
        return () => {
            window.clearTimeout(t);
            document.removeEventListener('mousedown', onDocMouseDown);
        };
    }, [open]);

    const selectedSingle = !props.multiple
        ? options.find((opt) => opt.value === props.value)
        : undefined;

    const selectedValuesSet = useMemo(
        () => (props.multiple ? new Set(props.values) : new Set<string>()),
        [props.multiple, props.multiple ? props.values : null]
    );

    const handleSelectOption = (opt: SearchableOption) => {
        if (props.multiple) {
            const next = selectedValuesSet.has(opt.value)
                ? props.values.filter((v) => v !== opt.value)
                : [...props.values, opt.value];
            props.onChange(next);
        } else {
            props.onChange(opt.value, opt);
            setOpen(false);
            setQuery('');
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (!open) {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
                e.preventDefault();
                if (!disabled) setOpen(true);
            }
            return;
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIdx((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
            return;
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIdx((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
            return;
        }
        if (e.key === 'Enter' && filtered[activeIdx]) {
            e.preventDefault();
            handleSelectOption(filtered[activeIdx]);
        }
    };

    return (
        <div ref={containerRef} className={`relative ${className}`}>
            <button
                id={id}
                type="button"
                disabled={disabled}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-label={ariaLabel}
                onClick={() => {
                    if (disabled) return;
                    setOpen((prev) => !prev);
                }}
                onKeyDown={handleKeyDown}
                className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-left text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-between gap-2 cursor-pointer"
            >
                <span className="min-w-0 flex-1 truncate">
                    {props.multiple ? (
                        props.values.length > 0 ? (
                            <span className="font-semibold text-slate-900 dark:text-white">
                                {props.values.length} dipilih
                            </span>
                        ) : (
                            <span className="text-slate-400 dark:text-slate-500">{placeholder}</span>
                        )
                    ) : selectedSingle ? (
                        <span className="font-medium text-slate-900 dark:text-white">
                            {selectedSingle.label}
                        </span>
                    ) : props.value ? (
                        <span className="font-medium text-slate-900 dark:text-white">{props.value}</span>
                    ) : (
                        <span className="text-slate-400 dark:text-slate-500">{placeholder}</span>
                    )}
                </span>

                <span className="inline-flex items-center gap-1 shrink-0">
                    {!props.multiple && props.clearable && props.value && !disabled && (
                        <span
                            role="button"
                            tabIndex={0}
                            aria-label="Hapus pilihan"
                            onClick={(e) => {
                                e.stopPropagation();
                                props.onChange('', undefined);
                                setQuery('');
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    props.onChange('', undefined);
                                    setQuery('');
                                }
                            }}
                            className="rounded p-0.5 text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                            <X className="w-3.5 h-3.5" />
                        </span>
                    )}
                    <ChevronDown
                        className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
                    />
                </span>
            </button>

            {props.multiple && props.values.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {props.values.map((val) => {
                        const match = options.find((o) => o.value === val);
                        return (
                            <span
                                key={val}
                                className="inline-flex items-center gap-1 rounded-lg border border-teal-500/35 bg-teal-50 dark:bg-teal-950/40 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:text-teal-200"
                            >
                                <span>{match?.label || val}</span>
                                {!disabled && (
                                    <button
                                        type="button"
                                        aria-label={`Hapus ${match?.label || val}`}
                                        onClick={() => props.onChange(props.values.filter((v) => v !== val))}
                                        className="rounded hover:bg-teal-200/70 dark:hover:bg-teal-900 p-0.5 cursor-pointer"
                                    >
                                        <X className="w-3 h-3" />
                                    </button>
                                )}
                            </span>
                        );
                    })}
                </div>
            )}

            {open && !disabled && (
                <div className="absolute z-40 left-0 right-0 mt-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
                    <div className="p-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70">
                        <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                                ref={searchInputRef}
                                type="text"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                onKeyDown={handleKeyDown}
                                placeholder={searchPlaceholder}
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-7 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                            />
                            {query && (
                                <button
                                    type="button"
                                    onClick={() => setQuery('')}
                                    aria-label="Bersihkan pencarian"
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>
                    </div>

                    <div
                        role="listbox"
                        aria-multiselectable={props.multiple || undefined}
                        className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80"
                    >
                        {loading ? (
                            <p className="px-3 py-3 text-center text-xs text-slate-500 dark:text-slate-400 inline-flex items-center justify-center gap-1.5 w-full">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Memuat data...
                            </p>
                        ) : filtered.length === 0 ? (
                            <p className="px-3 py-3 text-center text-xs text-slate-500 dark:text-slate-400">
                                {emptyText}
                            </p>
                        ) : (
                            filtered.map((opt, idx) => {
                                const isSelected = props.multiple
                                    ? selectedValuesSet.has(opt.value)
                                    : props.value === opt.value;
                                return (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        role="option"
                                        aria-selected={isSelected}
                                        onMouseEnter={() => setActiveIdx(idx)}
                                        onClick={() => handleSelectOption(opt)}
                                        className={`w-full text-left px-3 py-2 text-xs transition flex items-start justify-between gap-2 cursor-pointer ${
                                            idx === activeIdx
                                                ? 'bg-teal-50 dark:bg-teal-950/50'
                                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                                        }`}
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span
                                                    className={`font-semibold truncate ${
                                                        isSelected
                                                            ? 'text-teal-700 dark:text-teal-300'
                                                            : 'text-slate-900 dark:text-slate-100'
                                                    }`}
                                                >
                                                    {opt.label}
                                                </span>
                                                {opt.badge && (
                                                    <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 shrink-0">
                                                        {opt.badge}
                                                    </span>
                                                )}
                                            </div>
                                            {opt.description && (
                                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                                    {opt.description}
                                                </div>
                                            )}
                                        </div>
                                        {isSelected && (
                                            <Check className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                                        )}
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
