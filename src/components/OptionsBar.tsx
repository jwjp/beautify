import { ArrowRight, Pin, Sparkles, X } from 'lucide-react';
import { keywordCases, lineWidths, type Action, type FormatDefinition, type IndentSize, type KeywordCase, type LineWidth } from '../formats';
import type { Translations } from '../i18n';

export type Options = { variant: string; indent: IndentSize; sortKeys: boolean; width: LineWidth; keywordCase: KeywordCase };

export function OptionsBar({ t, definition, main, options, isFormatting, pinned, onOption, onRun, onCancel, onShowPinned }: {
  t: Translations; definition: FormatDefinition;
  /** The action of the large button; the others are next to it. */
  main: Action;
  options: Options; isFormatting: boolean; pinned: number;
  onOption: (changes: Partial<Options>) => void; onRun: (action: Action) => void; onCancel: () => void; onShowPinned: () => void;
}) {
  const { variant, indent, sortKeys, width, keywordCase } = options;
  const format = definition.id;
  // YAML can still be converted to tab-indented JSON, but its own layout needs spaces.
  const tabs = !definition.spacesOnly || definition.actions.length > 0;
  return (
    <div className="action-row">
      <div className="settings">
        {definition.variants && <label>{t.variant}<select value={variant} onChange={(event) => onOption({ variant: event.target.value })}>{definition.variants.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        <label>{t.indent}<select value={indent} onChange={(event) => onOption({ indent: event.target.value === 'tab' ? 'tab' : Number(event.target.value) as IndentSize })}><option value="2">2 {t.spaces}</option><option value="4">4 {t.spaces}</option>{tabs && <option value="tab">{t.tab}</option>}</select></label>
        {(definition.hasWidth || variant === 'jsonc') && <label>{t.width}<select value={width} onChange={(event) => onOption({ width: Number(event.target.value) as LineWidth })}>{lineWidths.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>}
        {format === 'sql' && <label>{t.keywords}<select value={keywordCase} onChange={(event) => onOption({ keywordCase: event.target.value as KeywordCase })}>{keywordCases.map((item) => <option key={item} value={item}>{t[item]}</option>)}</select></label>}
        {format === 'json' && variant !== 'jsonc' && <label className="check"><input type="checkbox" checked={sortKeys} onChange={(event) => onOption({ sortKeys: event.target.checked })} />{t.sortKeys}</label>}
        <span className="keyboard-hint"><kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>Enter</kbd></span>
      </div>
      <div className="action-buttons">
        {pinned > 0 && <button className="comparison-jump" onClick={() => onShowPinned()}><Pin size={15} />{t.compare} <span>{pinned}</span></button>}
        {isFormatting ? <button className="secondary-button" onClick={onCancel}><X size={15} />{t.cancel}</button>
          : (['format', ...definition.actions] as const).filter((action) => action !== main).map((action) => <button key={action} className="secondary-button" onClick={() => onRun(action)}>{t[action]}</button>)}
        <button className="primary-button" onClick={() => onRun(main)} disabled={isFormatting}><Sparkles size={17} />{isFormatting ? t.formatting : t[main]}<ArrowRight size={17} /></button>
      </div>
    </div>
  );
}
