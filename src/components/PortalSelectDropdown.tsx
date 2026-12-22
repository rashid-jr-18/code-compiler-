'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface PortalDropdownOption {
  value: string;
  label: string;
  subtitle?: string;
  group?: string;
  badge?: string;
}

interface PortalSelectDropdownProps {
  value: string;
  options: PortalDropdownOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  ariaLabel?: string;
  className?: string;
  menuClassName?: string;
}

/**
 * Searchable single-select dropdown styled with neutral slate/white surfaces and grouped options.
 */
export default function PortalSelectDropdown({
  value,
  options,
  onChange,
  placeholder = 'Select option',
  searchPlaceholder = 'Search...',
  emptyText = 'No matching options',
  ariaLabel,
  className = '',
  menuClassName = '',
}: PortalSelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value) || options[0] || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.subtitle && o.subtitle.toLowerCase().includes(q)) ||
        (o.group && o.group.toLowerCase().includes(q))
    );
  }, [options, query]);

  const groupedSections = useMemo(() => {
    const groups = new Map<string, PortalDropdownOption[]>();
    for (const opt of filteredOptions) {
      const groupName = opt.group || '';
      const list = groups.get(groupName) || [];
      list.push(opt);
      groups.set(groupName, list);
    }
    return Array.from(groups.entries());
  }, [filteredOptions]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const timer = setTimeout(() => searchInputRef.current?.focus(), 20);
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2.5 px-3 py-2 text-[13px] font-medium bg-white border border-slate-200 hover:border-slate-300 rounded-lg text-slate-800 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 cursor-pointer"
      >
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        <ChevronDown
          size={15}
          className={`text-slate-500 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-slate-800' : ''
          }`}
        />
      </button>

      {open && (
        <div
          className={`absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden min-w-[240px] ${menuClassName}`}
        >
          <div className="flex items-center gap-2 px-3 py-2.5 border-b border-slate-200 bg-white">
            <Search size={14} className="text-slate-400 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full text-[13px] text-slate-800 placeholder:text-slate-400 bg-transparent focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto py-1.5">
            {groupedSections.length === 0 ? (
              <div className="px-3.5 py-4 text-center text-[13px] text-slate-500">
                {emptyText}
              </div>
            ) : (
              groupedSections.map(([groupName, items]) => (
                <div key={groupName || '_default'} className="py-0.5">
                  {groupName && (
                    <div className="px-3 py-1 text-[12px] font-medium text-slate-400">
                      {groupName}
                    </div>
                  )}
                  {items.map((opt) => {
                    const isSelected = opt.value === value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          onChange(opt.value);
                          setOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2 text-[13px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-slate-100 text-slate-900 font-semibold'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{opt.label}</div>
                          {opt.subtitle && (
                            <div className="text-[12px] font-normal text-slate-500 truncate">
                              {opt.subtitle}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {opt.badge && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium">
                              {opt.badge}
                            </span>
                          )}
                          {isSelected && (
                            <span className="w-4 h-4 rounded-full bg-slate-900 text-white inline-flex items-center justify-center">
                              <Check size={10} strokeWidth={3} />
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
