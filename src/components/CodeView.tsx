import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useMemo, useRef, useState, type Ref, type UIEvent } from 'react';
import type { OutputFormat } from '../formats';
import { highlightLines } from '../highlight';
import { runHighlight } from '../tasks';
import { MAX_ROWS, type Match } from '../text';

const LINE_HEIGHT = 21;
/** Small results are rendered in full, so the browser's own search and select-all keep working. */
const FULL_RENDER_LINES = 1000;
const INSTANT_HIGHLIGHT_CHARS = 60_000;
const MAX_HIGHLIGHT_CHARS = 1_500_000;
const MAX_LINE_CHARS = 10_000;

/** JSON tokens never span lines, so each visible line can be highlighted alone. Other formats need the whole text. */
export function canHighlight(value: string, format: OutputFormat): boolean {
  return format === 'json' || value.length <= MAX_HIGHLIGHT_CHARS;
}

function useHighlight(value: string, format: OutputFormat): string[] | null {
  const instant = useMemo(
    () => (value.length <= INSTANT_HIGHLIGHT_CHARS ? highlightLines(value, format) : null),
    [value, format],
  );
  const [late, setLate] = useState<{ value: string; lines: string[] | null } | null>(null);
  useEffect(() => {
    setLate(null);
    if (format === 'json' || value.length <= INSTANT_HIGHLIGHT_CHARS || !canHighlight(value, format)) return;
    let active = true;
    runHighlight(value, format).then((lines) => { if (active) setLate({ value, lines }); }, () => { /* plain text stays */ });
    return () => { active = false; };
  }, [value, format]);
  return instant ?? (late?.value === value ? late.lines : null);
}

/** Finds the DOM range of a match inside a line that syntax colors may have split into several elements. */
function rangeOf(code: Element, { column, length }: Match): Range | null {
  const range = document.createRange();
  const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  let offset = 0;
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = offset + node.nodeValue!.length;
    if (!started && column < end) { range.setStart(node, column - offset); started = true; }
    if (started && column + length <= end) { range.setEnd(node, column + length - offset); return range; }
    offset = end;
  }
  return null;
}

export function CodeView({ value, format, wrap, label, scrollRef, onScroll, target = null }: {
  value: string; format: OutputFormat; wrap: boolean; label: string;
  scrollRef?: Ref<HTMLDivElement>; onScroll?: (event: UIEvent<HTMLDivElement>) => void;
  /** The search match to scroll to and mark. */
  target?: Match | null;
}) {
  const lines = useMemo(() => value.split('\n'), [value]);
  const highlighted = useHighlight(value, format);
  const element = useRef<HTMLDivElement | null>(null);
  const virtual = lines.length > FULL_RENDER_LINES;
  const width = useMemo(() => lines.reduce((max, line) => Math.max(max, line.length), 0), [lines]);
  const virtualizer = useVirtualizer({
    count: Math.min(lines.length, MAX_ROWS),
    enabled: virtual,
    getScrollElement: () => element.current,
    estimateSize: () => LINE_HEIGHT,
    overscan: 20,
  });
  useEffect(() => { virtualizer.measure(); }, [wrap, value, virtualizer]);

  const row = (line: number) => element.current?.querySelector<HTMLElement>(`[data-line="${line + 1}"]`);
  useEffect(() => {
    if (!target) return;
    if (virtual) virtualizer.scrollToIndex(Math.min(target.line, MAX_ROWS - 1), { align: 'center' });
    else {
      const line = row(target.line);
      if (line) element.current!.scrollTop = line.offsetTop - element.current!.clientHeight / 2;
    }
  }, [target, virtual, virtualizer]);

  // Virtual rows appear after scrolling, so the mark is set again on every render. It does not change the DOM.
  const shown = useRef<Match | null>(null);
  useEffect(() => {
    if (!target) return;
    const code = row(target.line)?.querySelector('code');
    const range = code && rangeOf(code, target);
    if (!range) return;
    if (typeof Highlight !== 'undefined') CSS.highlights.set('find', new Highlight(range));
    if (shown.current === target) return;
    shown.current = target;
    const view = element.current!;
    const box = view.getBoundingClientRect();
    const at = range.getBoundingClientRect();
    if (at.left < box.left + 90 || at.right > box.right - 20) view.scrollLeft += at.left - box.left - box.width / 2;
    // A long wrapped line can be taller than the view.
    if (at.top < box.top || at.bottom > box.bottom) view.scrollTop += at.top - box.top - box.height / 2;
  });
  useEffect(() => () => { if (target && typeof Highlight !== 'undefined') CSS.highlights.delete('find'); }, [target]);

  const renderCode = (index: number) => {
    const line = lines[index];
    if (line.length > MAX_LINE_CHARS) return <code>{line}</code>;
    const html = highlighted ? highlighted[index] : format === 'json' ? highlightLines(line, 'json')![0] : null;
    return html === null ? <code>{line || '\n'}</code> : <code dangerouslySetInnerHTML={{ __html: html || '\n' }} />;
  };

  return (
    <div
      className={`code-output ${wrap ? 'is-wrapped' : ''}`} tabIndex={0} role="region" aria-label={label} onScroll={onScroll}
      ref={(node) => {
        element.current = node;
        if (typeof scrollRef === 'function') scrollRef(node);
        else if (scrollRef) scrollRef.current = node;
      }}
    >
      {virtual ? (
        <div className="code-lines is-virtual" style={{ height: virtualizer.getTotalSize(), minWidth: wrap ? undefined : `calc(${width}ch + 100px)` }}>
          {virtualizer.getVirtualItems().map((item) => (
            <div className={`code-line ${target?.line === item.index ? 'found' : ''}`} key={item.key} data-index={item.index} data-line={item.index + 1}
              ref={wrap ? virtualizer.measureElement : undefined} style={{ transform: `translateY(${item.start}px)` }}>
              {renderCode(item.index)}
            </div>
          ))}
        </div>
      ) : (
        <div className="code-lines">
          {lines.map((_, index) => <div className={`code-line ${target?.line === index ? 'found' : ''}`} key={index} data-line={index + 1}>{renderCode(index)}</div>)}
        </div>
      )}
    </div>
  );
}
