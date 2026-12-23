import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import {
  ArrowDownToLine, ArrowRight, Braces, Check, CheckCheck, CircleAlert, CircleCheck, Clipboard, Code2, Database, FileCode2,
  FileInput, FileText, Globe2, Grip, LocateFixed, LockKeyhole, Palette, Pin, RotateCcw, Sparkles, TriangleAlert, Upload, WrapText, X,
} from 'lucide-react';
import { canHighlight, CodeView } from './components/CodeView';
import { Compare, type Snapshot } from './components/Compare';
import { GithubIcon } from './components/GithubIcon';
import { JsonTree } from './components/JsonTree';
import { useCopy } from './components/useCopy';
import { decodeBytes, detectEncoding, encodings, type Encoding } from './encoding';
import type { InputError } from './errors';
import { acceptedFiles, defaultVariant, downloadName, formatFromFilename, formatLabel, formats, getFormat, type Action, type FormatId, type IndentSize } from './formats';
import type { FormatResult } from './formatter';
import { translations, type Locale, type TranslationKey } from './i18n';
import { parseJson, printJson } from './json';
import { getGuide, pageMeta, routePath, type Route } from './pages';
import { CancelledError, cancelFormat, runFormat } from './tasks';
import { countLines, formatBytes, MAX_ROWS } from './text';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const LOCALE_KEY = 'beautify-locale';
const base = import.meta.env.BASE_URL;

const formatIcons: Record<FormatId, typeof Braces> = {
  json: Braces, yaml: Grip, xml: Code2, html: FileCode2, css: Palette,
  javascript: FileCode2, typescript: FileCode2, sql: Database, markdown: FileText,
};

type Options = { variant: string; indent: IndentSize; sortKeys: boolean };
type Problem = { key: TranslationKey } | { message: string; line?: number; column?: number };

const initialResult = (format: FormatId): FormatResult | null =>
  format === 'json' ? { output: printJson(parseJson(getFormat('json').sample).root), format: 'json', extension: 'json', duplicates: [] } : null;

/** Lets modified clicks open the link normally. */
const isPlainClick = (event: MouseEvent) => event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;

/** `earlyInput` is text that was entered before the script of a static page had loaded. */
function App({ route: initialRoute, earlyInput }: { route: Route; earlyInput?: string }) {
  const [route, setRoute] = useState(initialRoute);
  const { locale } = route;
  const format = route.format ?? 'json';
  const definition = getFormat(format);
  const t = translations[locale];

  const [source, setSource] = useState(definition.sample);
  const [result, setResult] = useState(() => initialResult(format));
  const [lastAction, setLastAction] = useState<Action>('format');
  const [variants, setVariants] = useState<Partial<Record<FormatId, string>>>({});
  const [indent, setIndent] = useState<IndentSize>(2);
  const [sortKeys, setSortKeys] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [view, setView] = useState<'code' | 'tree'>('code');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const [isFormatting, setIsFormatting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [file, setFile] = useState<{ bytes: Uint8Array; encoding: Encoding } | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const onCopyError = (failed: boolean) => setNotice(failed ? 'clipboardError' : null);
  const { copied, copy } = useCopy(onCopyError);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const compareRef = useRef<HTMLElement>(null);
  const nextSnapshotId = useRef(1);

  const variant = variants[format] ?? defaultVariant(format);
  const output = result?.output ?? '';
  const saveAs = downloadName(fileName, result?.format ?? format, result?.extension);
  const status = problem ? 'error' : result ? 'success' : 'ready';
  const sourceInfo = useMemo(() => ({ lines: countLines(source), size: formatBytes(source) }), [source]);
  const outputInfo = useMemo(() => ({ lines: countLines(output), size: formatBytes(output) }), [output]);
  const guide = getGuide(format, locale);
  // Minified JSON Lines is the one JSON result that is not a single document.
  const hasTree = result?.format === 'json' && result.extension !== 'jsonl';
  const tree = useMemo(() => {
    if (view !== 'tree' || !hasTree) return null;
    try { return parseJson(output, { relaxed: true }).root; } catch { return null; }
  }, [view, hasTree, output]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = pageMeta(route).title;
  }, [route, locale]);

  useEffect(() => { if (earlyInput !== undefined) updateSource(earlyInput); }, []);

  // The saved language only applies to the bare home page; every other address states its language.
  useEffect(() => {
    if (initialRoute.locale !== 'en' || initialRoute.format) return;
    try { if (localStorage.getItem(LOCALE_KEY) === 'ko') navigate({ locale: 'ko', format: null }); } catch { /* storage is blocked */ }
  }, []);

  function navigate(next: Route) {
    setRoute(next);
    history.replaceState(null, '', base + routePath(next));
  }

  function selectLocale(next: Locale) {
    try { localStorage.setItem(LOCALE_KEY, next); } catch { /* storage is blocked */ }
    navigate({ ...route, locale: next });
  }

  function resetResult() {
    cancelFormat();
    setIsFormatting(false);
    setResult(null);
    setProblem(null);
    setNotice(null);
  }

  function updateSource(value: string) {
    resetResult();
    setFile(null);
    setSource(value);
    if (!value) setFileName(null);
  }

  /** Replaces the text the way typing does, so that the browser's own undo brings the previous text back. */
  function replaceInput(value: string) {
    const element = inputRef.current;
    if (!element) return;
    element.focus();
    element.select();
    if (!document.execCommand(value ? 'insertText' : 'delete', false, value)) updateSource(value);
    setFileName(null);
  }

  function selectFormat(next: FormatId) {
    if (next !== format) {
      resetResult();
      if (source === definition.sample || !source.trim()) { setSource(getFormat(next).sample); setFile(null); setFileName(null); }
    }
    navigate({ ...route, format: next });
  }

  async function run(action: Action, changes: Partial<Options> = {}) {
    setNotice(null);
    if (!source.trim()) {
      setResult(null);
      setProblem({ key: 'empty' });
      return;
    }
    const options = { variant, indent, sortKeys, ...changes };
    // Sorting is not offered for JSONC because comments could not follow their keys.
    if (options.variant === 'jsonc') options.sortKeys = false;
    setLastAction(action);
    setIsFormatting(true);
    setProblem(null);
    try {
      setResult(await runFormat({ source, format, action, ...options }));
      setIsFormatting(false);
    } catch (error) {
      if (error instanceof CancelledError) return;
      const { message, line, column } = error as InputError;
      setResult(null);
      setProblem({ message, line, column });
      setIsFormatting(false);
    }
  }

  /** Applies an option at once when a result or an error for the same input is showing. */
  function changeOption(changes: Partial<Options>) {
    if (changes.variant !== undefined) setVariants((current) => ({ ...current, [format]: changes.variant }));
    if (changes.indent !== undefined) setIndent(changes.indent);
    if (changes.sortKeys !== undefined) setSortKeys(changes.sortKeys);
    if (result || problem || isFormatting) void run(lastAction, changes);
  }

  function cancel() {
    cancelFormat();
    setIsFormatting(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void run('format');
    }
  }

  async function openFile(opened?: File) {
    if (!opened) return;
    if (opened.size > MAX_FILE_BYTES) { setNotice('fileTooLarge'); return; }
    try {
      const bytes = new Uint8Array(await opened.arrayBuffer());
      const encoding = detectEncoding(bytes);
      const inferred = formatFromFilename(opened.name);
      updateSource(decodeBytes(bytes, encoding));
      setFile({ bytes, encoding });
      setFileName(opened.name);
      if (inferred) {
        navigate({ ...route, format: inferred.format });
        if (inferred.variant) setVariants((current) => ({ ...current, [inferred.format]: inferred.variant! }));
      }
      inputRef.current?.focus();
    } catch {
      setNotice('readFailed');
    }
  }

  // Files are accepted anywhere on the page. A missed drop would make the browser leave the page and lose the work.
  const openDropped = useRef(openFile);
  useEffect(() => { openDropped.current = openFile; });
  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const onDragOver = (event: DragEvent) => { if (hasFiles(event)) { event.preventDefault(); setIsDragging(true); } };
    const onDragLeave = (event: DragEvent) => { if (!event.relatedTarget) setIsDragging(false); };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setIsDragging(false);
      void openDropped.current(event.dataTransfer?.files[0]);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  function changeEncoding(encoding: Encoding) {
    if (!file) return;
    updateSource(decodeBytes(file.bytes, encoding));
    setFile({ ...file, encoding });
  }

  /** Selects the whole line, which also makes it visible in a plain text area. */
  function showLine(line: number) {
    const element = inputRef.current;
    if (!element) return;
    const text = element.value;
    let start = 0;
    for (let n = 1; n < line; n++) {
      const next = text.indexOf('\n', start);
      if (next === -1) break;
      start = next + 1;
    }
    const end = text.indexOf('\n', start);
    element.focus();
    element.setSelectionRange(start, end === -1 ? text.length : end);
    element.scrollTop = (line - 1) * parseFloat(getComputedStyle(element).lineHeight) - element.clientHeight / 3;
    element.scrollLeft = 0;
  }

  function downloadOutput() {
    if (!result) return;
    // Excel needs the byte order mark to read UTF-8 CSV files correctly.
    const parts = result.format === 'csv' ? ['﻿', output] : [output];
    const url = URL.createObjectURL(new Blob(parts, { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = saveAs;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function addToCompare() {
    if (!result) return;
    const id = nextSnapshotId.current++;
    const outputFormat = result.format;
    const label = formatLabel(outputFormat);
    setSnapshots((current) => {
      let number = 1;
      while (current.some((item) => item.name === `${label} ${number}`)) number++;
      const defaultName = `${label} ${number}`;
      return [...current, { id, name: defaultName, defaultName, format: outputFormat, value: output, lines: result.extension === 'jsonl' }];
    });
  }

  const lineLabel = (line: number) => (locale === 'ko' ? `${line}${t.line}` : `${t.line} ${line}`);
  const columnLabel = (column: number) => (locale === 'ko' ? ` ${column}${t.column}` : `, ${t.column} ${column}`);

  const localeLink = (target: Locale, label: string) => (
    <a className={locale === target ? 'selected' : ''} href={base + routePath({ ...route, locale: target })} hrefLang={target} lang={target} aria-current={locale === target ? 'true' : undefined}
      onClick={(event) => { if (isPlainClick(event)) { event.preventDefault(); selectLocale(target); } }}>{label}</a>
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Beautify">
          <span className="brand-mark"><Braces size={23} strokeWidth={2.4} /></span>
          <span className="brand-word">beautify<span className="brand-dot">.</span></span>
        </a>
        <div className="topbar-right">
          <span className="topbar-tagline">{t.tagline}</span>
          <a className="github-link" href="https://github.com/jwjp/beautify" target="_blank" rel="noreferrer" aria-label={t.opensource} title={t.opensource}><GithubIcon size={19} /></a>
          <nav className="language-switch" aria-label={t.language}>
            <Globe2 size={15} />{localeLink('en', 'EN')}<span className="language-divider">/</span>{localeLink('ko', '한국어')}
          </nav>
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <h1>{route.format ? <>{definition.name} {t.heroFormatA} <span>{t.heroFormatB}</span></> : <>{t.heroTitleA} <span>{t.heroTitleB}</span></>}</h1>
          <p>{t.heroText}</p>
          <div className="privacy-pill"><LockKeyhole size={15} /><strong>{t.privacy}</strong><span className="pill-separator" />{t.privacyDetail}</div>
        </section>

        <section className="workspace-section" aria-labelledby="workspace-heading">
          <div className="section-topline"><div><span className="section-kicker">{t.sectionKicker}</span><h2 id="workspace-heading">{t.workspace}</h2></div><span className="supported-count">{formats.length} {t.supported} <span className="count-dot" /></span></div>

          <div className="format-picker">
            <div className="picker-label">{t.formats}<ArrowRight size={16} /></div>
            <nav className="format-list" aria-label={t.formats}>
              {formats.map((item) => {
                const Icon = formatIcons[item.id];
                return <a key={item.id} href={base + routePath({ locale, format: item.id })} className={`format-button ${format === item.id ? 'active' : ''}`} aria-current={format === item.id ? 'true' : undefined}
                  onClick={(event) => { if (isPlainClick(event)) { event.preventDefault(); selectFormat(item.id); } }}>
                  <Icon size={17} strokeWidth={1.9} /><span>{item.name}</span>
                </a>;
              })}
            </nav>
          </div>

          <div className="editor-grid">
            <section className={`editor-card input-card ${isDragging ? 'dragging' : ''}`} aria-labelledby="input-heading">
              <div className="editor-header">
                <div className="editor-heading"><span className="editor-icon input-icon"><FileInput size={18} /></span><div><h3 id="input-heading">{t.input}</h3><p>{t.inputSub}</p></div></div>
                <div className="header-actions">
                  <button className="icon-text-button" onClick={() => replaceInput(definition.sample)} title={t.sample} aria-label={t.sample}><RotateCcw size={16} /><span>{t.sample}</span></button>
                  <button className="icon-button" onClick={() => replaceInput('')} aria-label={t.clear} title={t.clear}><X size={17} /></button>
                </div>
              </div>
              <div className="editor-body input-body"><textarea ref={inputRef} value={source} onChange={(event) => updateSource(event.target.value)} onKeyDown={onKeyDown} placeholder={t.pastePlaceholder} aria-label={t.input} spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off" /></div>
              {isDragging && <div className="drop-overlay"><Upload size={28} /><span>{t.upload}</span></div>}
              <div className="editor-footer">
                <button className="footer-action" onClick={() => fileRef.current?.click()}><Upload size={15} />{t.upload}</button>
                <input ref={fileRef} type="file" accept={acceptedFiles} hidden onChange={(event) => { void openFile(event.target.files?.[0]); event.target.value = ''; }} />
                {file && <label className="encoding">{t.encoding}<select value={file.encoding} onChange={(event) => changeEncoding(event.target.value as Encoding)}>{encodings.map((item) => <option key={item} value={item}>{item.toUpperCase()}</option>)}</select></label>}
                <span className="editor-meta">{sourceInfo.lines} {t.lines} <span>·</span> {sourceInfo.size}</span>
              </div>
            </section>

            <section className="editor-card output-card" aria-labelledby="output-heading" aria-busy={isFormatting}>
              <div className="editor-header">
                <div className="editor-heading"><span className="editor-icon output-icon"><CheckCheck size={18} /></span><div><h3 id="output-heading">{t.output}{result && result.format !== format ? ` · ${formatLabel(result.format)}` : ''}</h3><p>{t.outputSub}</p></div></div>
                <div className="header-actions">
                  <button className="icon-text-button compare-add-button" onClick={addToCompare} disabled={!result} title={t.addToCompare} aria-label={t.addToCompare}><Pin size={16} /><span>{t.addToCompare}</span></button>
                  <button className="icon-text-button" onClick={() => void copy('output', output)} disabled={!result} title={t.copy} aria-label={copied ? t.copied : t.copy}>{copied ? <Check size={16} /> : <Clipboard size={16} />}<span>{copied ? t.copied : t.copy}</span></button>
                  <button className="icon-button" onClick={downloadOutput} disabled={!result} title={`${t.download} (${saveAs})`} aria-label={t.download}><ArrowDownToLine size={17} /></button>
                </div>
              </div>
              <div className="output-tabs">
                <div className="tab-group">
                  <button className={tree ? '' : 'active'} aria-pressed={!tree} onClick={() => setView('code')}><Code2 size={14} />{t.code}</button>
                  {hasTree && <button className={tree ? 'active' : ''} aria-pressed={!!tree} onClick={() => setView('tree')}><Braces size={14} />{t.tree}</button>}
                </div>
                <button className={`wrap-button ${wrap ? 'active' : ''}`} onClick={() => setWrap(!wrap)} aria-pressed={wrap} title={t.wrap}><WrapText size={16} /><span>{t.wrap}</span></button>
              </div>
              <div className="editor-body output-body">
                {!result ? <div className="empty-output"><div className="empty-icon"><Braces size={25} /></div><span>{isFormatting ? t.formatting : t.noOutput}</span></div>
                  : tree ? <JsonTree root={tree} t={t} onCopyError={onCopyError} />
                    : <CodeView value={output} format={result.format} wrap={wrap} label={t.code} />}
              </div>
              <div className="editor-footer">
                <span className={`status ${status}`} role="status">
                  {status === 'error' ? <CircleAlert size={15} /> : status === 'success' ? <CircleCheck size={15} /> : <span className="status-dot" />}
                  {isFormatting ? t.formatting : status === 'error' ? t.error : status === 'success' ? t.success : t.ready}
                </span>
                <span className="editor-meta">{result ? `${outputInfo.lines} ${t.lines} · ${outputInfo.size}` : '—'}</span>
              </div>
            </section>
          </div>

          {problem && <div className="error-banner" role="alert"><CircleAlert size={17} />
            {'key' in problem ? <span>{t[problem.key]}</span> : <>
              <span>{problem.line !== undefined && <strong>{lineLabel(problem.line)}{problem.column !== undefined && columnLabel(problem.column)}: </strong>}{problem.message}</span>
              {problem.line !== undefined && <button onClick={() => showLine(problem.line!)}><LocateFixed size={14} />{t.goToLine}</button>}
            </>}
          </div>}
          {notice && <div className="error-banner" role="alert"><CircleAlert size={17} /><span>{t[notice]}</span></div>}
          {result && result.duplicates.length > 0 && <div className="warning-banner" role="status"><TriangleAlert size={17} /><span>{t.duplicates} {result.duplicates.map((item) => `"${item.key}" (${lineLabel(item.line)})`).join(', ')}</span></div>}
          {result?.droppedTags && result.droppedTags.length > 0 && <div className="warning-banner" role="status"><TriangleAlert size={17} /><span>{t.droppedTags} {result.droppedTags.map((item) => `${item.key} (${lineLabel(item.line)})`).join(', ')}</span></div>}
          {result && !tree && !canHighlight(output, result.format) && <div className="warning-banner" role="status"><TriangleAlert size={17} /><span>{t.noHighlight}</span></div>}
          {result && !tree && outputInfo.lines > MAX_ROWS && <div className="warning-banner" role="status"><TriangleAlert size={17} /><span>{t.cutRows}</span></div>}

          <div className="action-row">
            <div className="settings">
              {definition.variants && <label>{t.variant}<select value={variant} onChange={(event) => changeOption({ variant: event.target.value })}>{definition.variants.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
              <label>{t.indent}<select value={indent} onChange={(event) => changeOption({ indent: Number(event.target.value) as IndentSize })}><option value="2">2 {t.spaces}</option><option value="4">4 {t.spaces}</option></select></label>
              {format === 'json' && variant !== 'jsonc' && <label className="check"><input type="checkbox" checked={sortKeys} onChange={(event) => changeOption({ sortKeys: event.target.checked })} />{t.sortKeys}</label>}
              <span className="keyboard-hint"><kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>Enter</kbd></span>
            </div>
            <div className="action-buttons">
              {snapshots.length > 0 && <button className="comparison-jump" onClick={() => compareRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}><Pin size={15} />{t.compare} <span>{snapshots.length}</span></button>}
              {isFormatting ? <button className="secondary-button" onClick={cancel}><X size={15} />{t.cancel}</button>
                : definition.actions.map((action) => <button key={action} className="secondary-button" onClick={() => void run(action)}>{t[action]}</button>)}
              <button className="primary-button" onClick={() => void run('format')} disabled={isFormatting}><Sparkles size={17} />{isFormatting ? t.formatting : t.format}<ArrowRight size={17} /></button>
            </div>
          </div>
          <p className="file-hint">{t.fileHint} {Object.keys(definition.files).map((extension) => `.${extension}`).join(', ')}</p>
        </section>

        <Compare snapshots={snapshots} setSnapshots={setSnapshots} wrap={wrap} t={t} sectionRef={compareRef} />

        <section className="guide-section" aria-labelledby="guide-heading">
          <h2 id="guide-heading">{guide.title}</h2>
          <p>{guide.text}</p>
          <ul>{guide.notes.map((note) => <li key={note}>{note}</li>)}</ul>
        </section>
      </main>

      <footer><div className="footer-inner"><div className="footer-brand"><span className="brand-mark small"><Braces size={17} /></span><span>beautify<span className="brand-dot">.</span></span><span className="footer-divider" />{t.footer}</div><div className="footer-links"><span><LockKeyhole size={14} />{t.local}</span><a href="https://github.com/jwjp/beautify" target="_blank" rel="noreferrer"><GithubIcon size={15} />{t.opensource}<ArrowRight size={13} /></a></div></div></footer>
    </div>
  );
}

export default App;
