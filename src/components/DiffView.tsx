import { useVirtualizer } from '@tanstack/react-virtual';
import { diffWordsWithSpace } from 'diff';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { localizeError } from '../errorMessages';
import type { Locale, Translations } from '../i18n';
import type { DiffResult, DiffSide } from '../lineDiff';
import { CancelledError, runDiff } from '../tasks';
import { counted, MAX_ROWS } from '../text';

const signs = { same: ['', ''], changed: ['−', '+'], removed: ['−', ''], added: ['', '+'] } as const;

const MAX_WORD_DIFF_CHARS = 2000;

/** Marks the changed words of one side of a changed line. Lines with little in common stay plain. */
function markWords(left: string, right: string, side: 0 | 1) {
  const text = side === 0 ? left : right;
  if (left.length + right.length > MAX_WORD_DIFF_CHARS) return text;
  const parts = diffWordsWithSpace(left, right);
  const shared = parts.reduce((sum, part) => sum + (part.added || part.removed ? 0 : part.value.trim().length), 0);
  if (shared * 4 < Math.max(left.trim().length, right.trim().length)) return text;
  return parts.filter((part) => !(side === 0 ? part.added : part.removed))
    .map((part, index) => (part.added || part.removed ? <mark key={index}>{part.value}</mark> : part.value));
}

export function DiffView({ left, right, ignoreKeyOrder, t, locale }: { left: DiffSide; right: DiffSide; ignoreKeyOrder: boolean; t: Translations; locale: Locale }) {
  const [result, setResult] = useState<DiffResult | null>(null);
  const [error, setError] = useState('');
  const [current, setCurrent] = useState(-1);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setResult(null);
    setError('');
    setCurrent(-1);
    runDiff({ value: left.value, lines: left.lines }, { value: right.value, lines: right.lines }, ignoreKeyOrder).then(
      (value) => { if (active) setResult(value); },
      (reason: Error) => { if (active && !(reason instanceof CancelledError)) setError(reason.message); },
    );
    return () => { active = false; };
  }, [left.value, left.lines, right.value, right.lines, ignoreKeyOrder]);

  // First row of every block of changes.
  const starts = useMemo(() => {
    const rows = result?.rows ?? [];
    return rows.flatMap((row, index) => (row.type !== 'same' && (index === 0 || rows[index - 1].type === 'same') ? [index] : []));
  }, [result]);
  const virtualizer = useVirtualizer({
    count: Math.min(result?.rows.length ?? 0, MAX_ROWS), getScrollElement: () => scrollRef.current, estimateSize: () => 21, overscan: 20,
  });

  function go(by: number) {
    const next = current < 0 ? (by > 0 ? 0 : starts.length - 1) : (current + by + starts.length) % starts.length;
    setCurrent(next);
    virtualizer.scrollToIndex(starts[next], { align: 'center' });
  }

  if (error) return <div className="error-banner" role="alert">{localizeError(error, locale)}</div>;
  return (
    <div className="diff-card">
      <div className="diff-bar">
        <span role="status">{!result ? t.comparing : starts.length ? `${current >= 0 ? `${current + 1}/` : ''}${counted(starts.length, t.changes)}` : t.noChanges}</span>
        <button onClick={() => go(-1)} disabled={!starts.length} aria-label={t.previous} title={t.previous}><ArrowUp size={15} /></button>
        <button onClick={() => go(1)} disabled={!starts.length} aria-label={t.next} title={t.next}><ArrowDown size={15} /></button>
      </div>
      {result && result.rows.length > MAX_ROWS && <div className="warning-banner" role="status">{t.cutRows}</div>}
      <div className="diff-scroll" ref={scrollRef} tabIndex={0} role="region" aria-label={t.differences}>
        <div className="diff-rows" style={{ height: virtualizer.getTotalSize() }}>
          {result && virtualizer.getVirtualItems().map((item) => {
            const row = result.rows[item.index];
            const cell = (side: 0 | 1) => {
              const index = side === 0 ? row.left : row.right;
              const sign = signs[row.type][side];
              const kind = index < 0 ? 'blank' : sign === '−' ? 'removed' : sign === '+' ? 'added' : '';
              return (
                <div className={`diff-cell ${kind}`}>
                  <span className="diff-number" data-line={index < 0 ? '' : index + 1} />
                  <span className="diff-sign">{sign}</span>
                  <code>{index < 0 ? '' : row.type === 'changed' ? markWords(result.left[row.left], result.right[row.right], side) : (side === 0 ? result.left : result.right)[index]}</code>
                </div>
              );
            };
            return <div className="diff-row" key={item.key} data-index={item.index} ref={virtualizer.measureElement} style={{ transform: `translateY(${item.start}px)` }}>{cell(0)}{cell(1)}</div>;
          })}
        </div>
      </div>
    </div>
  );
}
