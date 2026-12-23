import { ArrowRight, Pin, Sparkles, X } from 'lucide-react';
import type { Action, FormatDefinition, IndentSize } from '../formats';
import type { Translations } from '../i18n';

export type Options = { variant: string; indent: IndentSize; sortKeys: boolean };

export function OptionsBar({ t, definition, options, isFormatting, pinned, onOption, onRun, onCancel, onShowPinned }: {
  t: Translations; definition: FormatDefinition; options: Options; isFormatting: boolean; pinned: number;
  onOption: (changes: Partial<Options>) => void; onRun: (action: Action) => void; onCancel: () => void; onShowPinned: () => void;
}) {
  const { variant, indent, sortKeys } = options;
  const format = definition.id;
  return (
    <div className="action-row">
      <div className="settings">
        {definition.variants && <label>{t.variant}<select value={variant} onChange={(event) => onOption({ variant: event.target.value })}>{definition.variants.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        <label>{t.indent}<select value={indent} onChange={(event) => onOption({ indent: Number(event.target.value) as IndentSize })}><option value="2">2 {t.spaces}</option><option value="4">4 {t.spaces}</option></select></label>
        {format === 'json' && variant !== 'jsonc' && <label className="check"><input type="checkbox" checked={sortKeys} onChange={(event) => onOption({ sortKeys: event.target.checked })} />{t.sortKeys}</label>}
        <span className="keyboard-hint"><kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>Enter</kbd></span>
      </div>
      <div className="action-buttons">
        {pinned > 0 && <button className="comparison-jump" onClick={() => onShowPinned()}><Pin size={15} />{t.compare} <span>{pinned}</span></button>}
        {isFormatting ? <button className="secondary-button" onClick={onCancel}><X size={15} />{t.cancel}</button>
          : definition.actions.map((action) => <button key={action} className="secondary-button" onClick={() => onRun(action)}>{t[action]}</button>)}
        <button className="primary-button" onClick={() => onRun('format')} disabled={isFormatting}><Sparkles size={17} />{isFormatting ? t.formatting : t.format}<ArrowRight size={17} /></button>
      </div>
    </div>
  );
}
