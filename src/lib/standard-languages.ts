import { LANGUAGES } from '@/config/languages';
import { Language } from '@/types';

export interface PistonRuntime {
  language: string;
  version: string;
  aliases: string[];
}

// Curated standard programming & web languages supported by the platform
export const STANDARD_LANGUAGE_IDS = [
  71, 54, 50, 62, 63, 74, 51, 60, 73, 78, 83, 72, 68, 90, 81, 57, 58, 80, 82, 46, 100,
];

export const POPULAR_LANGUAGE_IDS = [71, 63, 74, 62, 54, 50, 51, 60, 73, 68, 72, 78];

export const STANDARD_ID_SET = new Set(STANDARD_LANGUAGE_IDS);

// UI Language ID -> Piston runtime language identifier + display label
export const ID_TO_PISTON_LANG: Record<number, { pistonId: string; label?: string }> = {
  71: { pistonId: 'python', label: 'Python3' },
  54: { pistonId: 'c++', label: 'C++' },
  50: { pistonId: 'c', label: 'C' },
  62: { pistonId: 'java', label: 'Java' },
  63: { pistonId: 'javascript', label: 'JavaScript' },
  74: { pistonId: 'typescript', label: 'TypeScript' },
  51: { pistonId: 'csharp.net', label: 'C#' },
  60: { pistonId: 'go', label: 'Go' },
  73: { pistonId: 'rust', label: 'Rust' },
  78: { pistonId: 'kotlin', label: 'Kotlin' },
  83: { pistonId: 'swift', label: 'Swift' },
  72: { pistonId: 'ruby', label: 'Ruby' },
  68: { pistonId: 'php', label: 'PHP' },
  90: { pistonId: 'dart', label: 'Dart' },
  81: { pistonId: 'scala', label: 'Scala' },
  57: { pistonId: 'elixir', label: 'Elixir' },
  58: { pistonId: 'erlang', label: 'Erlang' },
  80: { pistonId: 'rscript', label: 'R' },
  82: { pistonId: 'sqlite3', label: 'SQL' },
  46: { pistonId: 'bash', label: 'Bash' },
  100: { pistonId: 'html', label: 'HTML' },
};

let cachedRuntimes: PistonRuntime[] | null = null;
let runtimesPromise: Promise<PistonRuntime[]> | null = null;

/** Fetch and cache live Piston runtimes from /compiler/api/piston/runtimes. */
export async function fetchLiveRuntimes(): Promise<PistonRuntime[]> {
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

export function getCachedRuntimes(): PistonRuntime[] | null {
  return cachedRuntimes;
}

function cleanDisplayLanguage(lang: Language): Language {
  const mapping = ID_TO_PISTON_LANG[lang.id];
  return {
    ...lang,
    name: mapping?.label || lang.name.replace(/\s*\(.*?\)/g, '').trim(),
  };
}

function deduplicateLanguages(langs: Language[]): Language[] {
  const seen = new Set<string>();
  return langs.filter((lang) => {
    const mapping = ID_TO_PISTON_LANG[lang.id];
    const key = (mapping?.pistonId || lang.name).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Filter standard (or problem-specific) languages against live Piston runtimes.
 * Returns both installed/available languages and any standard languages missing on Piston.
 */
export function resolveStandardLanguages(
  runtimes: PistonRuntime[] | null,
  subsetIds?: number[]
): { available: Language[]; missing: Language[] } {
  const hasSpecificSubset =
    subsetIds && subsetIds.length > 0 && subsetIds.length < 25;
  const base = hasSpecificSubset
    ? LANGUAGES.filter((lang) => subsetIds.includes(lang.id))
    : LANGUAGES.filter((lang) => STANDARD_ID_SET.has(lang.id));

  if (!runtimes || runtimes.length === 0) {
    return {
      available: deduplicateLanguages(base.map(cleanDisplayLanguage)),
      missing: [],
    };
  }

  const runtimeMap = new Set<string>();
  for (const rt of runtimes) {
    runtimeMap.add(rt.language.toLowerCase());
    for (const alias of rt.aliases || []) {
      runtimeMap.add(alias.toLowerCase());
    }
  }

  const availableRaw: Language[] = [];
  const missingRaw: Language[] = [];

  for (const lang of base) {
    const cleaned = cleanDisplayLanguage(lang);
    if (lang.id === 100 || lang.extension === 'html') {
      availableRaw.push(cleaned);
      continue;
    }
    const mapping = ID_TO_PISTON_LANG[lang.id];
    const key = (mapping?.pistonId || lang.extension).toLowerCase();
    if (runtimeMap.has(key)) {
      availableRaw.push(cleaned);
    } else {
      missingRaw.push(cleaned);
    }
  }

  return {
    available: deduplicateLanguages(availableRaw),
    missing: deduplicateLanguages(missingRaw),
  };
}
