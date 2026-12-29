import { useVirtualizer } from '@tanstack/react-virtual';
import { useMemo, useRef } from 'react';
import { displayWidth, type Table } from '../csv';
import { MAX_ROWS } from '../text';

const ROW_HEIGHT = 28;
const CELL_PADDING = 24;
const CHAR_WIDTH = 7.3;
/** Reading every row for the column widths would be slow in large files. */
const MEASURED_ROWS = 500;

export function CsvTable({ table, label }: { table: Table; label: string }) {
  const { header, rows } = table;
  const scrollRef = useRef<HTMLDivElement>(null);
  const widths = useMemo(() => {
    const sizes = header.map(() => 4);
    for (const cells of [header, ...rows.slice(0, MEASURED_ROWS).map((row) => row.cells)]) {
      cells.forEach((cell, index) => { sizes[index] = Math.max(sizes[index] ?? 4, Math.min(40, displayWidth(cell.text.slice(0, 80)))); });
    }
    return sizes.map((size) => Math.ceil(size * CHAR_WIDTH) + CELL_PADDING);
  }, [header, rows]);
  // Rows that were not measured can have more cells than the header.
  const columns = useMemo(() => rows.reduce((most, row) => Math.max(most, row.cells.length), header.length), [header, rows]);
  const numberWidth = Math.ceil(String(rows.length).length * CHAR_WIDTH) + CELL_PADDING;

  const vertical = useVirtualizer({
    count: Math.min(rows.length, MAX_ROWS), getScrollElement: () => scrollRef.current, estimateSize: () => ROW_HEIGHT, overscan: 15, scrollMargin: ROW_HEIGHT,
  });
  const horizontal = useVirtualizer({
    horizontal: true, count: columns, getScrollElement: () => scrollRef.current, estimateSize: (index) => widths[index] ?? 80, overscan: 4, scrollMargin: numberWidth,
  });

  const cells = (values: { text: string }[], role: 'columnheader' | 'cell') => horizontal.getVirtualItems().map((item) => {
    const text = values[item.index]?.text;
    return (
      <span key={item.key} role={role} aria-colindex={item.index + 2} className={text === undefined ? 'missing' : ''} title={text}
        style={{ transform: `translateX(${item.start}px)`, width: item.size }}>{text?.slice(0, 300)}</span>
    );
  });

  return (
    <div className="csv-scroll" ref={scrollRef} tabIndex={0} role="region" aria-label={label}>
      <div role="table" aria-label={label} aria-rowcount={rows.length + 1} aria-colcount={columns + 1} className="csv-table"
        style={{ height: vertical.getTotalSize() + ROW_HEIGHT, width: horizontal.getTotalSize() + numberWidth }}>
        <div role="row" aria-rowindex={1} className="csv-row csv-header"><span role="columnheader" className="csv-number" style={{ width: numberWidth }}>#</span>{cells(header, 'columnheader')}</div>
        {vertical.getVirtualItems().map((item) => (
          <div role="row" aria-rowindex={item.index + 2} className="csv-row" key={item.key} style={{ transform: `translateY(${item.start}px)` }}>
            <span role="rowheader" className="csv-number" style={{ width: numberWidth }}>{item.index + 1}</span>{cells(rows[item.index].cells, 'cell')}
          </div>
        ))}
      </div>
    </div>
  );
}
