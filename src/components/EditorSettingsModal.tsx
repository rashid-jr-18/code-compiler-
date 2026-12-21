'use client';

import React, { useEffect } from 'react';
import { X, Moon, Sun, Minus, Plus, Sliders, ChevronDown } from 'lucide-react';
import { EDITOR_THEMES } from '@/lib/monaco-themes';
import { EditorPreferences } from '@/hooks/useEditorPreferences';

interface EditorSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  preferences: EditorPreferences;
  onUpdate: <K extends keyof EditorPreferences>(key: K, value: EditorPreferences[K]) => void;
  resolvedTheme?: string;
  setSystemTheme?: (theme: 'light' | 'dark') => void;
}

export default function EditorSettingsModal({
  isOpen,
  onClose,
  preferences,
  onUpdate,
  resolvedTheme,
  setSystemTheme,
}: EditorSettingsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const darkThemes = EDITOR_THEMES.filter(t => t.type === 'dark');
  const lightThemes = EDITOR_THEMES.filter(t => t.type === 'light');
  const activeTheme = EDITOR_THEMES.find(t => t.id === preferences.colorTheme) || EDITOR_THEMES[0];
  const autocompleteEnabled = !preferences.disableAutocomplete;

  const handleFontSizeChange = (delta: number) => {
    const next = Math.max(10, Math.min(28, preferences.fontSize + delta));
    onUpdate('fontSize', next);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="editor-settings-title"
    >
      <div
        className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60">
          <div className="flex items-center gap-2">
            <Sliders size={16} className="text-blue-600 dark:text-blue-400" />
            <h3 id="editor-settings-title" className="text-sm font-bold tracking-tight">
              Editor Settings
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Settings Body */}
        <div className="p-5 space-y-5">
          {/* Appearance Section */}
          <div className="space-y-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Appearance
            </p>

            {setSystemTheme && (
              <div className="flex items-center justify-between gap-4">
                <div>
                  <span className="text-sm font-medium text-slate-800 dark:text-slate-200 block">
                    Interface Theme
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Application surface appearance
                  </span>
                </div>
                <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSystemTheme('light')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md transition-all cursor-pointer ${
                      resolvedTheme === 'light'
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Sun size={13} />
                    <span>Light</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSystemTheme('dark')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md transition-all cursor-pointer ${
                      resolvedTheme === 'dark'
                        ? 'bg-slate-700 text-white shadow-xs font-semibold'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Moon size={13} />
                    <span>Dark</span>
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-4">
              <div>
                <label
                  htmlFor="code-color-theme-select"
                  className="text-sm font-medium text-slate-800 dark:text-slate-200 block"
                >
                  Syntax Theme
                </label>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Code editor color scheme
                </span>
              </div>
              <div className="relative flex items-center shrink-0">
                <span
                  className="absolute left-2.5 w-3 h-3 rounded-full border border-slate-400/50 pointer-events-none"
                  style={{ backgroundColor: activeTheme?.previewBg || '#1a1b26' }}
                />
                <select
                  id="code-color-theme-select"
                  value={preferences.colorTheme}
                  onChange={e => onUpdate('colorTheme', e.target.value)}
                  className="appearance-none h-8 pl-7 pr-8 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <optgroup label="Dark Themes">
                    {darkThemes.map(theme => (
                      <option key={theme.id} value={theme.id}>
                        {theme.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Light Themes">
                    {lightThemes.map(theme => (
                      <option key={theme.id} value={theme.id}>
                        {theme.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <ChevronDown size={14} className="absolute right-2.5 text-slate-400 pointer-events-none" />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800" />

          {/* Editor Section */}
          <div className="space-y-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Code Editor
            </p>

            {/* Font Size */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200 block">
                  Font Size
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Editor text scale (10–28px)
                </span>
              </div>
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0">
                <button
                  type="button"
                  onClick={() => handleFontSizeChange(-1)}
                  disabled={preferences.fontSize <= 10}
                  aria-label="Decrease font size"
                  className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-white dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-30 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Minus size={13} />
                </button>
                <span className="w-11 text-center text-xs font-mono font-semibold">
                  {preferences.fontSize}px
                </span>
                <button
                  type="button"
                  onClick={() => handleFontSizeChange(1)}
                  disabled={preferences.fontSize >= 28}
                  aria-label="Increase font size"
                  className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-white dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-30 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Plus size={13} />
                </button>
              </div>
            </div>

            {/* Word Wrap */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200 block">
                  Word Wrap
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Wrap long lines to fit editor width
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={preferences.wordWrap === 'on'}
                aria-label="Toggle word wrap"
                onClick={() => onUpdate('wordWrap', preferences.wordWrap === 'on' ? 'off' : 'on')}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                  preferences.wordWrap === 'on' ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                    preferences.wordWrap === 'on' ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Autocomplete */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200 block">
                  Autocomplete
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Show inline code suggestions while typing
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autocompleteEnabled}
                aria-label="Toggle autocomplete"
                onClick={() => onUpdate('disableAutocomplete', !preferences.disableAutocomplete)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                  autocompleteEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                    autocompleteEnabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50/80 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
