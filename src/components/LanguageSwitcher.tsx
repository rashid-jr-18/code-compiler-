'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, Code, Search, Check } from 'lucide-react';
import { LANGUAGES } from '@/config/languages';
import { useEditorStore } from '@/store/editorStore';
import { Language } from '@/types';

interface PistonRuntime {
  language: string;
  version: string;
  aliases: string[];
}

interface LanguageSwitcherProps {
  className?: string;
  buttonClassName?: string;
  align?: 'left' | 'right';
  supportedLanguages?: number[]; // Optional filter for supported language IDs
  selectedLanguage?: Language;
  onLanguageSelect?: (language: Language) => void;
}

// UI Language ID -> Piston runtime language identifier
const ID_TO_PISTON_LANG: Record<number, { pistonId: string; label?: string }> = {
  71: { pistonId: 'python', label: 'Python3' },
  54: { pistonId: 'c++', label: 'C++' },
  62: { pistonId: 'java', label: 'Java' },
  63: { pistonId: 'javascript', label: 'JavaScript' },
  74: { pistonId: 'typescript', label: 'TypeScript' },
  51: { pistonId: 'csharp.net', label: 'C#' },
  50: { pistonId: 'c', label: 'C' },
  60: { pistonId: 'go', label: 'Go' },
  78: { pistonId: 'kotlin', label: 'Kotlin' },
  83: { pistonId: 'swift', label: 'Swift' },
  73: { pistonId: 'rust', label: 'Rust' },
  72: { pistonId: 'ruby', label: 'Ruby' },
  68: { pistonId: 'php', label: 'PHP' },
  90: { pistonId: 'dart', label: 'Dart' },
  81: { pistonId: 'scala', label: 'Scala' },
  57: { pistonId: 'elixir', label: 'Elixir' },
  58: { pistonId: 'erlang', label: 'Erlang' },
  82: { pistonId: 'sqlite3', label: 'SQL' },
  46: { pistonId: 'bash', label: 'Bash' },
};

// Module-level cache for live Piston runtimes
let cachedRuntimes: PistonRuntime[] | null = null;
let runtimesPromise: Promise<PistonRuntime[]> | null = null;

async function fetchLiveRuntimes(): Promise<PistonRuntime[]> {
  if (cachedRuntimes) return cachedRuntimes;
  if (!runtimesPromise) {
    runtimesPromise = fetch('/compiler/api/piston/runtimes')
      .then(async (res) => {
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data) ? data : [];
      })
      .catch(() => [])
      .then((list) => {
        if (list.length > 0) cachedRuntimes = list;
        runtimesPromise = null;
        return list;
      });
  }
  return runtimesPromise;
}

export default function LanguageSwitcher({
  className = '',
  buttonClassName = '',
  align = 'left',
  supportedLanguages,
  selectedLanguage: controlledLanguage,
  onLanguageSelect: controlledOnSelect,
}: LanguageSwitcherProps) {
  const store = useEditorStore();
  const selectedLanguage = controlledLanguage || store.selectedLanguage;
  const setSelectedLanguage = controlledOnSelect || store.setSelectedLanguage;

  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [runtimes, setRuntimes] = useState<PistonRuntime[] | null>(cachedRuntimes);

  useEffect(() => {
    let mounted = true;
    fetchLiveRuntimes().then((list) => {
      if (mounted) setRuntimes(list);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Build map of pistonId/alias -> installed version
  const runtimeVersionMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!runtimes) return map;
    for (const rt of runtimes) {
      map.set(rt.language.toLowerCase(), rt.version);
      for (const alias of rt.aliases || []) {
        if (!map.has(alias.toLowerCase())) {
          map.set(alias.toLowerCase(), rt.version);
        }
      }
    }
    return map;
  }, [runtimes]);

  // Standard LeetCode-style language IDs (plus HTML & SQL)
  const STANDARD_IDS = new Set([71, 54, 50, 62, 63, 74, 51, 60, 73, 78, 83, 72, 68, 90, 81, 57, 58, 82, 46, 100]);

  // Filter languages by live runtimes (keep HTML in-browser; standard languages only)
  const availableLanguages = useMemo(() => {
    const hasSpecificSubset =
      supportedLanguages && supportedLanguages.length > 0 && supportedLanguages.length < 25;
    const base = hasSpecificSubset
      ? LANGUAGES.filter((lang) => supportedLanguages.includes(lang.id))
      : LANGUAGES.filter((lang) => STANDARD_IDS.has(lang.id));

    if (!runtimes || runtimes.length === 0) {
      const seenFallback = new Set<string>();
      return base
        .map((lang) => {
          const mapping = ID_TO_PISTON_LANG[lang.id];
          return {
            ...lang,
            name: mapping?.label || lang.name.replace(/\s*\(.*?\)/g, '').trim(),
          };
        })
        .filter((lang) => {
          const mapping = ID_TO_PISTON_LANG[lang.id];
          const key = (mapping?.pistonId || lang.name).toLowerCase();
          if (seenFallback.has(key)) return false;
          seenFallback.add(key);
          return true;
        });
    }

    const mapped = base
      .filter((lang) => {
        if (lang.id === 100 || lang.extension === 'html') return true; // Browser-rendered HTML/CSS/JS
        const mapping = ID_TO_PISTON_LANG[lang.id];
        const key = (mapping?.pistonId || lang.extension).toLowerCase();
        return runtimeVersionMap.has(key);
      })
      .map((lang) => {
        const mapping = ID_TO_PISTON_LANG[lang.id];
        const cleanName = mapping?.label || lang.name.replace(/\s*\(.*?\)/g, '').trim();
        return {
          ...lang,
          name: cleanName,
        };
      });

    // Deduplicate so each language (e.g., C++, Java, C, C#) appears only once
    const seen = new Set<string>();
    return mapped.filter((lang) => {
      const mapping = ID_TO_PISTON_LANG[lang.id];
      const key = (mapping?.pistonId || lang.name).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [supportedLanguages, runtimes, runtimeVersionMap]);

  // Auto-sync if selected language is not supported or not installed
  useEffect(() => {
    if (availableLanguages.length > 0 && !availableLanguages.some((l) => l.id === selectedLanguage?.id)) {
      setSelectedLanguage(availableLanguages[0]);
    }
  }, [availableLanguages, selectedLanguage?.id, setSelectedLanguage]);

  const filteredLanguages = availableLanguages.filter(
    (language) =>
      language.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      language.extension.toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(language.id).includes(searchTerm.trim())
  );

  const handleLanguageSelect = (language: Language) => {
    setSelectedLanguage(language);
    setIsOpen(false);
    setSearchTerm('');
  };

  const dropdownVariants = {
    closed: { opacity: 0, scale: 0.95, y: -10 },
    open: { opacity: 1, scale: 1, y: 0 },
  };

  const displaySelectedName =
    availableLanguages.find((l) => l.id === selectedLanguage?.id)?.name ||
    selectedLanguage?.name ||
    'Select Language';

  return (
    <div className={`relative ${className}`}>
      <motion.button
        type="button"
        className={`flex items-center justify-between w-full h-8.5 px-2.5 text-left bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700/80 border border-slate-300 dark:border-slate-600 hover:border-blue-500 dark:hover:border-blue-400 rounded-lg shadow-2xs focus:outline-none focus:ring-2 focus:ring-blue-500/40 transition-all text-xs font-semibold ${buttonClassName}`}
        onClick={() => setIsOpen(!isOpen)}
        whileHover={{ scale: 1.01 }}
        whileTap={{ scale: 0.99 }}
      >
        <div className="flex items-center space-x-2 truncate min-w-0">
          <div className="w-5 h-5 rounded-md bg-blue-600 text-white flex items-center justify-center flex-shrink-0 shadow-2xs">
            <Code className="w-3 h-3 stroke-[2.5]" />
          </div>
          <div className="truncate flex items-center gap-1.5 min-w-0">
            <span className="font-bold text-slate-900 dark:text-white truncate text-xs">
              {displaySelectedName}
            </span>
            <span className="text-[10px] text-blue-600 dark:text-blue-400 font-mono font-bold shrink-0 bg-blue-50 dark:bg-blue-950/80 px-1 py-0.2 rounded border border-blue-200 dark:border-blue-800">
              .{selectedLanguage?.extension}
            </span>
          </div>
        </div>
        <motion.div
          animate={{ rotate: isOpen ? 180 : 0 }}
          transition={{ duration: 0.2 }}
          className="ml-1.5 flex-shrink-0 text-slate-500 dark:text-slate-400"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </motion.div>
      </motion.button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            className={`absolute z-[999] ${align === 'right' ? 'right-0' : 'left-0'} mt-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden`}
            variants={dropdownVariants}
            initial="closed"
            animate="open"
            exit="closed"
            style={{ width: '320px', maxWidth: '90vw' }}
          >
            <div className="p-3 border-b border-border/80 bg-slate-50/70 dark:bg-slate-800/50">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  type="text"
                  placeholder={`Search ${availableLanguages.length} languages...`}
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-background border border-border rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="flex justify-between items-center mt-2 px-0.5 text-[11px] text-muted-foreground">
                <span>Available: {availableLanguages.length}</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-mono text-[10px] shrink-0 font-semibold">
                  {runtimes && runtimes.length > 0 ? 'Live runtimes synced' : 'Default list'}
                </span>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-border/20">
              {filteredLanguages.length > 0 ? (
                filteredLanguages.map((language) => {
                  const isSelected = language.id === selectedLanguage?.id;
                  return (
                    <button
                      key={language.id}
                      type="button"
                      className={`w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors flex items-center space-x-2.5 ${
                        isSelected
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                      onClick={() => handleLanguageSelect(language)}
                    >
                      <div
                        className={`w-7 h-7 rounded-md flex items-center justify-center text-[10px] font-bold flex-shrink-0 uppercase ${
                          isSelected
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {language.extension.slice(0, 3)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium truncate">{language.name}</div>
                        <div className="text-[10px] text-muted-foreground">.{language.extension}</div>
                      </div>
                      {isSelected && (
                        <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 flex-shrink-0" />
                      )}
                    </button>
                  );
                })
              ) : (
                <div className="px-4 py-8 text-center text-muted-foreground">
                  <Search className="w-7 h-7 mx-auto mb-2 opacity-40" />
                  <p className="text-xs font-medium">No languages found</p>
                  <p className="text-[11px] opacity-70">Try adjusting your search</p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Backdrop */}
      <AnimatePresence>
        {isOpen && (
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
        )}
      </AnimatePresence>
    </div>
  );
}
