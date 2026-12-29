/** Layout choices kept between visits. The text itself is never stored. */
import { getFormat, keywordCases, lineWidths, type IndentSize, type KeywordCase, type LineWidth } from './formats';

export type Preferences = { indent: IndentSize; width: LineWidth; keywordCase: KeywordCase; wrap: boolean; sql: string };

const KEY = 'beautify-options';
const allowed: { [Name in keyof Preferences]: readonly Preferences[Name][] } = {
  indent: [2, 4, 'tab'], width: lineWidths, keywordCase: keywordCases, wrap: [true, false], sql: getFormat('sql').variants!.map((item) => item.id),
};

/** Anything unknown, such as a value of an older version, is left out. */
export function parsePreferences(text: string | null): Partial<Preferences> {
  try {
    const stored = Object.entries(JSON.parse(text ?? '{}') as object);
    return Object.fromEntries(stored.filter(([name, value]) => Object.hasOwn(allowed, name) && (allowed[name as keyof Preferences] as readonly unknown[]).includes(value)));
  } catch { return {}; }
}

export function loadPreferences(): Partial<Preferences> {
  try { return parsePreferences(localStorage.getItem(KEY)); } catch { return {}; /* storage is blocked */ }
}

export function savePreferences(preferences: Preferences) {
  try { localStorage.setItem(KEY, JSON.stringify(preferences)); } catch { /* storage is blocked */ }
}
