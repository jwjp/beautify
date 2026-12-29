import { Check, CircleAlert, Clipboard, Diff, Link2, Pin, Trash2 } from 'lucide-react';
import { useRef, useState, type Dispatch, type Ref, type SetStateAction, type UIEvent } from 'react';
import { getFormat, type FormatId } from '../formats';
import type { Locale, Translations } from '../i18n';
import { counted, countLines, formatBytes } from '../text';
import { CodeView } from './CodeView';
import { DiffView } from './DiffView';
import { useCopy } from './useCopy';

export type Snapshot = { id: number; name: string; defaultName: string; format: FormatId; value: string; lines?: boolean };

export function Compare({ snapshots, setSnapshots, wrap, t, locale, sectionRef }: {
  snapshots: Snapshot[]; setSnapshots: Dispatch<SetStateAction<Snapshot[]>>; wrap: boolean; t: Translations; locale: Locale; sectionRef: Ref<HTMLElement>;
}) {
  const [syncScroll, setSyncScroll] = useState(true);
  const [showDiff, setShowDiff] = useState(false);
  const [ignoreKeyOrder, setIgnoreKeyOrder] = useState(false);
  const [leftId, setLeftId] = useState<number | null>(null);
  const [rightId, setRightId] = useState<number | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const { copied, copy } = useCopy(setCopyFailed);
  const scrollers = useRef(new Map<number, HTMLDivElement>());
  const syncing = useRef(false);

  // Falls back to the two oldest results until the user picks others.
  const left = snapshots.find((item) => item.id === leftId) ?? snapshots[0];
  const right = snapshots.find((item) => item.id === rightId) ?? snapshots.find((item) => item !== left);
  const canDiff = snapshots.length > 1;
  const bothJson = left?.format === 'json' && right?.format === 'json';

  function rename(id: number, name: string) {
    setSnapshots((current) => current.map((item) => (item.id === id ? { ...item, name } : item)));
  }

  function onScroll(id: number, event: UIEvent<HTMLDivElement>) {
    if (!syncScroll || syncing.current) return;
    syncing.current = true;
    const top = event.currentTarget.scrollTop;
    for (const [otherId, element] of scrollers.current) if (otherId !== id) element.scrollTop = top;
    requestAnimationFrame(() => { syncing.current = false; });
  }

  const picker = (label: string, value: number, onChange: (id: number) => void) => (
    <label>{label}<select value={value} onChange={(event) => onChange(Number(event.target.value))}>
      {snapshots.map((item) => <option key={item.id} value={item.id}>{item.name || item.defaultName}</option>)}
    </select></label>
  );

  return (
    <section className="compare-section" aria-labelledby="compare-heading" ref={sectionRef}>
      <div className="section-topline compare-topline">
        <div><span className="section-kicker">{t.compareKicker}</span><h2 id="compare-heading">{t.compare}</h2></div>
        <span className="supported-count">{counted(snapshots.length, t.savedResults)} <span className="count-dot" /></span>
      </div>
      <div className="compare-intro">
        <p>{t.compareDescription}</p>
        {canDiff && <div className="compare-tools">
          <button className={`sync-button ${showDiff ? 'active' : ''}`} onClick={() => setShowDiff(!showDiff)} aria-pressed={showDiff}><Diff size={15} />{t.differences}</button>
          <button className={`sync-button ${syncScroll ? 'active' : ''}`} onClick={() => setSyncScroll(!syncScroll)} aria-pressed={syncScroll}><Link2 size={15} />{t.syncScroll}</button>
        </div>}
      </div>

      {canDiff && showDiff && left && right && <div className="diff-section">
        <div className="diff-options settings">
          {picker(t.original, left.id, setLeftId)}
          {picker(t.changed, right.id, setRightId)}
          {bothJson && <label className="check"><input type="checkbox" checked={ignoreKeyOrder} onChange={(event) => setIgnoreKeyOrder(event.target.checked)} />{t.ignoreKeyOrder}</label>}
        </div>
        <DiffView left={left} right={right} ignoreKeyOrder={bothJson && ignoreKeyOrder} t={t} locale={locale} />
      </div>}

      {snapshots.length === 0 ? (
        <div className="compare-empty"><span className="compare-empty-icon"><Pin size={24} /></span><strong>{t.compareEmptyTitle}</strong><p>{t.compareEmptyDescription}</p></div>
      ) : (
        <div className={`compare-grid columns-${Math.min(snapshots.length, 3)}`}>
          {snapshots.map((item, index) => (
            <article className="snapshot-card" key={item.id} aria-label={`${t.savedResult} ${item.name}`}>
              <div className="snapshot-header">
                <span className="snapshot-number">{String(index + 1).padStart(2, '0')}</span>
                <input value={item.name} onChange={(event) => rename(item.id, event.target.value)} onBlur={(event) => rename(item.id, event.target.value.trim() || item.defaultName)} aria-label={t.renameResult} maxLength={50} />
                <div className="snapshot-actions">
                  <button onClick={() => void copy(item.id, item.value)} aria-label={`${t.copy} ${item.name}`} title={t.copy}>{copied === item.id ? <Check size={16} /> : <Clipboard size={16} />}</button>
                  <button onClick={() => setSnapshots((current) => current.filter((other) => other.id !== item.id))} aria-label={`${t.removeResult} ${item.name}`} title={t.removeResult}><Trash2 size={16} /></button>
                </div>
              </div>
              <div className="snapshot-meta"><span className="snapshot-format">{getFormat(item.format).name}</span><span>{counted(countLines(item.value), t.lines)} <span className="meta-dot">·</span> {formatBytes(item.value)}</span></div>
              <CodeView value={item.value} format={item.format} wrap={wrap} label={item.name || item.defaultName}
                scrollRef={(element) => { if (element) scrollers.current.set(item.id, element); else scrollers.current.delete(item.id); }}
                onScroll={(event) => onScroll(item.id, event)} />
            </article>
          ))}
        </div>
      )}
      {copyFailed && <div className="error-banner" role="alert"><CircleAlert size={17} /><span>{t.clipboardError}</span></div>}
    </section>
  );
}
