import { ArrowDown, ArrowDownToLine, ArrowUp, Braces, Check, CheckCheck, CircleAlert, CircleCheck, Clipboard, Code2, Pin, Search, WrapText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { getFormat, type FormatId } from '../formats';
import type { FormatResult } from '../formatter';
import type { Translations } from '../i18n';
import type { JsonNode } from '../json';
import { findMatches } from '../text';
import { CodeView } from './CodeView';
import { JsonTree } from './JsonTree';
import { useCopy } from './useCopy';

export type View = 'code' | 'tree';

export function OutputPanel({ t, format, result, outputInfo, status, isFormatting, hasTree, tree, wrap, saveAs, onView, onWrap, onPin, onDownload, onCopyError }: {
  t: Translations; format: FormatId; result: FormatResult | null; outputInfo: { lines: number; size: string };
  status: 'ready' | 'success' | 'error'; isFormatting: boolean;
  hasTree: boolean;
  /** Set while the tree is showing. */
  tree: JsonNode | null;
  wrap: boolean; saveAs: string;
  onView: (view: View) => void; onWrap: (wrap: boolean) => void; onPin: () => void; onDownload: () => void; onCopyError: (failed: boolean) => void;
}) {
  const { copied, copy } = useCopy(onCopyError);
  const output = result?.output ?? '';
  const [query, setQuery] = useState('');
  const needle = useDeferredValue(query);
  const matches = useMemo(() => findMatches(output, needle), [output, needle]);
  const [found, setFound] = useState({ matches, index: 0 });
  // A new result or search text starts again at the first match.
  const index = found.matches === matches ? found.index : 0;
  const step = (by: number) => { if (matches.length) setFound({ matches, index: (index + by + matches.length) % matches.length }); };
  return (
    <section className="editor-card output-card" aria-labelledby="output-heading" aria-busy={isFormatting}>
      <div className="editor-header">
        <div className="editor-heading"><span className="editor-icon output-icon"><CheckCheck size={18} /></span><div><h3 id="output-heading">{t.output}{result && result.format !== format ? ` · ${getFormat(result.format).name}` : ''}</h3><p>{t.outputSub}</p></div></div>
        <div className="header-actions">
          <button className="icon-text-button compare-add-button" onClick={onPin} disabled={!result} title={t.addToCompare} aria-label={t.addToCompare}><Pin size={16} /><span>{t.addToCompare}</span></button>
          <button className="icon-text-button" onClick={() => void copy('output', output)} disabled={!result} title={t.copy} aria-label={copied ? t.copied : t.copy}>{copied ? <Check size={16} /> : <Clipboard size={16} />}<span>{copied ? t.copied : t.copy}</span></button>
          <button className="icon-button" onClick={onDownload} disabled={!result} title={`${t.download} (${saveAs})`} aria-label={t.download}><ArrowDownToLine size={17} /></button>
        </div>
      </div>
      <div className="output-tabs">
        <div className="tab-group">
          <button className={tree ? '' : 'active'} aria-pressed={!tree} onClick={() => onView('code')}><Code2 size={14} />{t.code}</button>
          {hasTree && <button className={tree ? 'active' : ''} aria-pressed={!!tree} onClick={() => onView('tree')}><Braces size={14} />{t.tree}</button>}
        </div>
        {result && !tree && <div className="code-find">
          <label className="tree-search"><Search size={13} aria-hidden="true" />
            <input value={query} placeholder={t.find} aria-label={t.find} spellCheck={false} onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1); } else if (event.key === 'Escape') setQuery(''); }} />
          </label>
          {needle && <span className="tree-count" role="status">{matches.length ? `${index + 1}/` : ''}{matches.length}{matches.length === 10_000 ? '+' : ''}</span>}
          <button onClick={() => step(-1)} disabled={!matches.length} aria-label={t.previous} title={t.previous}><ArrowUp size={14} /></button>
          <button onClick={() => step(1)} disabled={!matches.length} aria-label={t.next} title={t.next}><ArrowDown size={14} /></button>
        </div>}
        <button className={`wrap-button ${wrap ? 'active' : ''}`} onClick={() => onWrap(!wrap)} aria-pressed={wrap} aria-label={t.wrap} title={t.wrap}><WrapText size={16} /><span>{t.wrap}</span></button>
      </div>
      <div className="editor-body output-body">
        {!result ? <div className="empty-output"><div className="empty-icon"><Braces size={25} /></div><span>{isFormatting ? t.formatting : t.noOutput}</span></div>
          : tree ? <JsonTree root={tree} t={t} onCopyError={onCopyError} />
            : <CodeView value={output} format={result.format} wrap={wrap} label={t.code} target={matches[index] ?? null} />}
      </div>
      <div className="editor-footer">
        <span className={`status ${status}`} role="status">
          {status === 'error' ? <CircleAlert size={15} /> : status === 'success' ? <CircleCheck size={15} /> : <span className="status-dot" />}
          {isFormatting ? t.formatting : status === 'error' ? t.error : status === 'success' ? t.success : t.ready}
        </span>
        <span className="editor-meta">{result ? `${outputInfo.lines} ${t.lines} · ${outputInfo.size}` : '—'}</span>
      </div>
    </section>
  );
}
