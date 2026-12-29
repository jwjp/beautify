import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Clipboard, Search } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Translations } from '../i18n';
import { decodeString, jsonPath, printJson, type JsonNode } from '../json';
import { counted, MAX_ROWS } from '../text';
import { useCopy } from './useCopy';

const ROW_HEIGHT = 24;
const MAX_PREVIEW_CHARS = 300;

type Row = { node: JsonNode; depth: number; closing: boolean };

const isBranch = (node: JsonNode) => node.type === 'object' || node.type === 'array';
const readable = (raw: string) => (raw.startsWith('"') ? decodeString(raw) : raw);
const shorten = (text: string) => (text.length > MAX_PREVIEW_CHARS ? `${text.slice(0, MAX_PREVIEW_CHARS)}…` : text);

function walk(root: JsonNode, visit: (node: JsonNode) => void) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    visit(node);
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
}

function visibleRows(root: JsonNode, collapsed: Set<JsonNode>): Row[] {
  const rows: Row[] = [];
  const stack: Row[] = [{ node: root, depth: 0, closing: false }];
  while (stack.length) {
    const row = stack.pop()!;
    rows.push(row);
    if (row.closing || !isBranch(row.node) || collapsed.has(row.node)) continue;
    stack.push({ ...row, closing: true });
    for (let i = row.node.children.length - 1; i >= 0; i--) stack.push({ node: row.node.children[i], depth: row.depth + 1, closing: false });
  }
  return rows;
}

export function JsonTree({ root, t, onCopyError }: { root: JsonNode; t: Translations; onCopyError: (failed: boolean) => void }) {
  const [collapsed, setCollapsed] = useState<Set<JsonNode>>(new Set());
  const [selected, setSelected] = useState<JsonNode | null>(null);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState(0);
  const [target, setTarget] = useState<JsonNode | null>(null);
  const { copied, copy } = useCopy(onCopyError);
  const scrollRef = useRef<HTMLDivElement>(null);
  const needle = useDeferredValue(query).trim().toLowerCase();

  // A new document invalidates everything that refers to the old nodes.
  useEffect(() => { setCollapsed(new Set()); setSelected(null); setPosition(0); }, [root]);

  const rows = useMemo(() => visibleRows(root, collapsed), [root, collapsed]);
  const matches = useMemo(() => {
    const found: JsonNode[] = [];
    if (needle) {
      walk(root, (node) => {
        if ((node.key !== null && readable(node.key).toLowerCase().includes(needle))
          || (node.raw && readable(node.raw).toLowerCase().includes(needle))) found.push(node);
      });
    }
    return found;
  }, [root, needle]);
  const matchSet = useMemo(() => new Set(matches), [matches]);

  const virtualizer = useVirtualizer({
    count: Math.min(rows.length, MAX_ROWS), getScrollElement: () => scrollRef.current, estimateSize: () => ROW_HEIGHT, overscan: 15,
  });

  // Runs after the ancestors of the match have been expanded.
  useEffect(() => {
    if (!target) return;
    const index = rows.findIndex((row) => row.node === target && !row.closing);
    if (index >= 0 && index < MAX_ROWS) virtualizer.scrollToIndex(index, { align: focusNext.current ? 'auto' : 'center' });
    setTarget(null);
  }, [target, rows, virtualizer]);

  function reveal(index: number) {
    const node = matches[index];
    if (!node) return;
    setPosition(index);
    setSelected(node);
    setCollapsed((current) => {
      const next = new Set(current);
      for (let parent = node.parent; parent; parent = parent.parent) next.delete(parent);
      return next.size === current.size ? current : next;
    });
    setTarget(node);
  }
  const step = (by: number) => {
    // The first step goes to the first match; later steps move from the current one.
    const started = selected !== null && selected === matches[position];
    reveal(started ? (position + by + matches.length) % matches.length : by > 0 ? 0 : matches.length - 1);
  };

  // Enter can be pressed before the matches for the latest text are ready.
  const waitingStep = useRef(0);
  useEffect(() => {
    const by = waitingStep.current;
    waitingStep.current = 0;
    if (by && matches.length) step(by);
  }, [matches]);

  function toggle(node: JsonNode) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(node)) next.add(node);
      return next;
    });
  }

  const focusNext = useRef<JsonNode | null>(null);
  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const at = rows.findIndex((row) => row.node === selected && !row.closing);
    const node = at < 0 ? null : rows[at].node;
    const nearest = (from: number, by: number) => {
      let index = from;
      while (rows[index]?.closing) index += by;
      return rows[index]?.node;
    };
    const open = node && isBranch(node) && node.children.length > 0 && !collapsed.has(node);
    let next: JsonNode | null | undefined;
    switch (event.key) {
      case 'ArrowDown': next = nearest(at + 1, 1); break;
      case 'ArrowUp': next = at < 0 ? rows[0].node : nearest(at - 1, -1); break;
      case 'Home': next = rows[0].node; break;
      case 'End': next = nearest(rows.length - 1, -1); break;
      case 'ArrowRight': if (open) next = node.children[0]; else if (node && collapsed.has(node)) { toggle(node); next = node; } break;
      case 'ArrowLeft': if (open) { toggle(node); next = node; } else next = node?.parent; break;
      default: return;
    }
    event.preventDefault();
    if (!next) return;
    focusNext.current = next;
    setSelected(next);
    setTarget(next);
  }

  function collapseAll() {
    const all = new Set<JsonNode>();
    walk(root, (node) => { if (node.children.length) all.add(node); });
    setCollapsed(all);
  }

  const currentIndex = selected ? matches.indexOf(selected) : -1;

  return (
    <div className="tree-view">
      <div className="tree-toolbar">
        <label className="tree-search"><Search size={13} aria-hidden="true" />
          <input value={query} placeholder={t.search} aria-label={t.search} spellCheck={false}
            onChange={(event) => { setQuery(event.target.value); setPosition(0); }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              const by = event.shiftKey ? -1 : 1;
              if (query.trim().toLowerCase() !== needle) waitingStep.current = by;
              else if (matches.length) step(by);
            }} />
        </label>
        {needle && <span className="tree-count" role="status">{currentIndex >= 0 ? `${currentIndex + 1}/` : ''}{matches.length}</span>}
        <button onClick={() => step(-1)} disabled={!matches.length} aria-label={t.previous} title={t.previous}><ArrowUp size={14} /></button>
        <button onClick={() => step(1)} disabled={!matches.length} aria-label={t.next} title={t.next}><ArrowDown size={14} /></button>
        <span className="tree-toolbar-space" />
        <button onClick={() => setCollapsed(new Set())}>{t.expandAll}</button>
        <button onClick={collapseAll}>{t.collapseAll}</button>
      </div>
      <div className="tree-scroll" ref={scrollRef} tabIndex={0} role="region" aria-label={t.tree} onKeyDown={onKeyDown}>
        <div className="tree-rows" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => {
            const { node, depth, closing } = rows[item.index];
            const style = { transform: `translateY(${item.start}px)`, paddingLeft: 11 + depth * 16 };
            const [start, end] = node.type === 'array' ? ['[', ']'] : ['{', '}'];
            if (closing) return <div className="tree-row tree-close" key={item.key} style={style}><span className="tree-spacer" />{end}</div>;
            const branch = isBranch(node);
            const closed = collapsed.has(node);
            const label = node.key !== null ? readable(node.key) : node.parent ? String(node.index) : null;
            return (
              <div key={item.key} style={style} className={`tree-row ${selected === node ? 'selected' : ''} ${matchSet.has(node) ? 'match' : ''}`}>
                {branch
                  ? <button className="tree-toggle" onClick={() => toggle(node)} aria-expanded={!closed} aria-label={`${closed ? t.expand : t.collapse} ${label ?? '$'}`}>{closed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</button>
                  : <span className="tree-spacer" />}
                <button className="tree-label" ref={(element) => { if (element && focusNext.current === node) { focusNext.current = null; element.focus({ preventScroll: true }); } }} onClick={() => setSelected(node)} aria-pressed={selected === node}>
                  {label !== null && <><span className="tree-key">{shorten(label)}</span><span className="tree-colon">:</span></>}
                  {branch
                    ? <><span className="tree-bracket">{start}{closed ? `…${end}` : ''}</span><span className="tree-preview">{counted(node.children.length, node.type === 'array' ? t.items : t.keys)}</span></>
                    : <span className={`tree-value type-${node.type}`}>{shorten(node.raw)}</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <div className="tree-selection">
        {selected ? <>
          <code title={jsonPath(selected)}>{jsonPath(selected)}</code>
          <button onClick={() => void copy('path', jsonPath(selected))}>{copied === 'path' ? <Check size={13} /> : <Clipboard size={13} />}{t.copyPath}</button>
          <button onClick={() => void copy('value', isBranch(selected) ? printJson(selected) : readable(selected.raw))}>{copied === 'value' ? <Check size={13} /> : <Clipboard size={13} />}{t.copyValue}</button>
        </> : <span>{rows.length > MAX_ROWS ? t.cutRows : t.treeHint}</span>}
      </div>
    </div>
  );
}
