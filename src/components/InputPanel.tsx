import { FileInput, Pin, RotateCcw, Upload, X } from 'lucide-react';
import { useMemo, useRef, type KeyboardEvent, type RefObject } from 'react';
import { encodings, type Encoding } from '../encoding';
import { acceptedFiles } from '../formats';
import type { Translations } from '../i18n';
import { counted, countLines, formatBytes } from '../text';

export function InputPanel({ t, source, sample, encoding, isDragging, inputRef, onChange, onReplace, onOpen, onEncoding, onKeyDown, onPin }: {
  t: Translations; source: string; sample: string; isDragging: boolean; inputRef: RefObject<HTMLTextAreaElement | null>;
  /** Set while the text is an unchanged file, which can be read again in another encoding. */
  encoding: Encoding | undefined;
  onChange: (value: string) => void;
  /** Replaces everything in a way that can be undone. */
  onReplace: (value: string) => void;
  onOpen: (file?: File) => void; onEncoding: (encoding: Encoding) => void; onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void; onPin: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const sourceInfo = useMemo(() => ({ lines: countLines(source), size: formatBytes(source) }), [source]);
  return (
    <section className={`editor-card input-card ${isDragging ? 'dragging' : ''}`} aria-labelledby="input-heading">
      <div className="editor-header">
        <div className="editor-heading"><span className="editor-icon input-icon"><FileInput size={18} /></span><div><h3 id="input-heading">{t.input}</h3><p>{t.inputSub}</p></div></div>
        <div className="header-actions">
          <button className="icon-text-button compare-add-button" onClick={onPin} disabled={!source.trim()} title={t.pinInput} aria-label={t.pinInput}><Pin size={16} /><span>{t.pinInput}</span></button>
          <button className="icon-text-button" onClick={() => onReplace(sample)} title={t.sample} aria-label={t.sample}><RotateCcw size={16} /><span>{t.sample}</span></button>
          <button className="icon-button" onClick={() => onReplace('')} aria-label={t.clear} title={t.clear}><X size={17} /></button>
        </div>
      </div>
      <div className="editor-body input-body"><textarea ref={inputRef} value={source} onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown} placeholder={t.pastePlaceholder} aria-label={t.input} spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off" /></div>
      {isDragging && <div className="drop-overlay"><Upload size={28} /><span>{t.upload}</span></div>}
      <div className="editor-footer">
        <button className="footer-action" onClick={() => fileRef.current?.click()}><Upload size={15} />{t.upload}</button>
        <input ref={fileRef} type="file" accept={acceptedFiles} hidden onChange={(event) => { onOpen(event.target.files?.[0]); event.target.value = ''; }} />
        {encoding && <label className="encoding">{t.encoding}<select value={encoding} onChange={(event) => onEncoding(event.target.value as Encoding)}>{encodings.map((item) => <option key={item} value={item}>{item.toUpperCase()}</option>)}</select></label>}
        <span className="editor-meta">{counted(sourceInfo.lines, t.lines)} <span>·</span> {sourceInfo.size}</span>
      </div>
    </section>
  );
}
