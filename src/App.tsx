import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight, Braces, Code2, Database, FileCode2, FileText, Grip, LockKeyhole, Palette, Table2, Waypoints } from 'lucide-react';
import { Compare, type Snapshot } from './components/Compare';
import { InputPanel } from './components/InputPanel';
import { Footer, Header } from './components/Layout';
import { Messages, Suggestion, type Problem } from './components/Messages';
import { OptionsBar, type Options } from './components/OptionsBar';
import { OutputPanel, type View } from './components/OutputPanel';
import { base, PageLink } from './components/PageLink';
import { parseCsv } from './csv';
import { suggestFormat, type Guess } from './detect';
import { decodeBytes, detectEncoding, type Encoding } from './encoding';
import type { InputError } from './errors';
import { defaultVariant, downloadName, formatFromFilename, formats, getFormat, type Action, type FormatId, type IndentSize, type KeywordCase, type LineWidth } from './formats';
import type { FormatResult } from './formatter';
import { translations, type Locale, type TranslationKey } from './i18n';
import { parseJson, printJson } from './json';
import { conversions, getGuide, pageMeta, routePath, targetOf, type Conversion, type Route } from './pages';
import { loadPreferences, savePreferences } from './preferences';
import { CancelledError, cancelFormat, runFormat } from './tasks';
import { countLines, formatBytes } from './text';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const LOCALE_KEY = 'beautify-locale';

const formatIcons: Record<FormatId, typeof Braces> = {
  json: Braces, yaml: Grip, xml: Code2, html: FileCode2, css: Palette,
  javascript: FileCode2, typescript: FileCode2, graphql: Waypoints, sql: Database, markdown: FileText, csv: Table2,
};

const initialResult = ({ format, action }: Route, indent: IndentSize = 2): FormatResult | null =>
  (format ?? 'json') === 'json' && !action ? { output: printJson(parseJson(getFormat('json').sample).root, { indent }), format: 'json', extension: 'json', duplicates: [] } : null;

/** `earlyInput` is text that was entered before the script of a static page had loaded. */
function App({ route: initialRoute, earlyInput }: { route: Route; earlyInput?: string }) {
  const [route, setRoute] = useState(initialRoute);
  const { locale } = route;
  const format = route.format ?? 'json';
  const main: Action = route.action ?? 'format';
  const definition = getFormat(format);
  const t = translations[locale];

  const [source, setSource] = useState(definition.sample);
  const [result, setResult] = useState(() => initialResult(route));
  const [lastAction, setLastAction] = useState<Action>(main);
  const [variants, setVariants] = useState<Partial<Record<FormatId, string>>>({});
  const [indent, setIndent] = useState<IndentSize>(2);
  const [sortKeys, setSortKeys] = useState(false);
  const [width, setWidth] = useState<LineWidth>(80);
  const [keywordCase, setKeywordCase] = useState<KeywordCase>('upper');
  const [wrap, setWrap] = useState(false);
  const [view, setView] = useState<View>('code');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const [isFormatting, setIsFormatting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [file, setFile] = useState<{ bytes: Uint8Array; encoding: Encoding } | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const onCopyError = (failed: boolean) => setNotice(failed ? 'clipboardError' : null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const formatListRef = useRef<HTMLElement>(null);
  const compareRef = useRef<HTMLElement>(null);
  const nextSnapshotId = useRef(1);

  const variant = variants[format] ?? defaultVariant(format);
  const output = result?.output ?? '';
  const settled = useDeferredValue(source);
  const guess = useMemo(() => (settled === definition.sample ? null : suggestFormat(settled, format, variant)), [settled, definition, format, variant]);
  const saveAs = downloadName(fileName, result?.format ?? format, result?.extension);
  const status = problem ? 'error' : result ? 'success' : 'ready';
  const outputInfo = useMemo(() => ({ lines: countLines(output), size: formatBytes(output) }), [output]);
  const guide = getGuide(format, locale, route.action);
  // Minified JSON Lines is the one JSON result that is not a single document.
  const structure = result?.format === 'json' && result.extension !== 'jsonl' ? 'tree' : result?.format === 'csv' ? 'table' : null;
  const tree = useMemo(() => {
    if (view !== 'structure' || structure !== 'tree') return null;
    try { return parseJson(output, { relaxed: true }).root; } catch { return null; }
  }, [view, structure, output]);
  const table = useMemo(() => (view === 'structure' && structure === 'table' ? parseCsv(output) : null), [view, structure, output]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = pageMeta(route).title;
  }, [route, locale]);

  // Static pages are rendered with the defaults, so the saved choices are applied after hydration.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) savePreferences({ indent, width, keywordCase, wrap, sql: variants.sql ?? defaultVariant('sql') });
  }, [indent, width, keywordCase, wrap, variants.sql]);
  useEffect(() => {
    const saved = loadPreferences();
    if (saved.indent) { setIndent(saved.indent); setResult(initialResult(initialRoute, saved.indent)); }
    if (saved.width) setWidth(saved.width);
    if (saved.keywordCase) setKeywordCase(saved.keywordCase);
    if (saved.wrap) setWrap(true);
    if (saved.sql) setVariants((current) => ({ ...current, sql: saved.sql }));
    restored.current = true;
  }, []);

  useEffect(() => { if (earlyInput !== undefined) updateSource(earlyInput); }, []);

  // Phones show the formats in one scrolling row, where the current one can be out of sight.
  useEffect(() => {
    const list = formatListRef.current;
    const active = list?.querySelector('.active');
    if (!list || !active) return;
    const [view, item] = [list.getBoundingClientRect(), active.getBoundingClientRect()];
    if (item.left < view.left || item.right > view.right) list.scrollLeft += item.left - view.left - (view.width - item.width) / 2;
  }, [format]);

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

  function openPage(next: FormatId, action?: Conversion) {
    if (next !== format || action !== route.action) resetResult();
    if (next !== format) {
      if (source === definition.sample || !source.trim()) { setSource(getFormat(next).sample); setFile(null); setFileName(null); }
    }
    navigate({ locale, format: next, action });
  }

  /** Switches to the suggested format, keeping the text, and formats it. */
  function acceptGuess({ format: next, variant: nextVariant }: Guess) {
    resetResult();
    if (nextVariant) setVariants((current) => ({ ...current, [next]: nextVariant }));
    if (next !== format) navigate({ locale, format: next });
    void run('format', { variant: nextVariant ?? variants[next] ?? defaultVariant(next) }, next);
  }

  async function run(action: Action, changes: Partial<Options> = {}, target = format) {
    setNotice(null);
    if (!source.trim()) {
      setResult(null);
      setProblem({ key: 'empty' });
      return;
    }
    const options = { variant, indent, sortKeys, width, keywordCase, ...changes };
    // Sorting is not offered for JSONC because comments could not follow their keys.
    if (options.variant === 'jsonc') options.sortKeys = false;
    setLastAction(action);
    setIsFormatting(true);
    setProblem(null);
    try {
      setResult(await runFormat({ source, format: target, action, ...options }));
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
    if (changes.width !== undefined) setWidth(changes.width);
    if (changes.keywordCase !== undefined) setKeywordCase(changes.keywordCase);
    if (result || problem || isFormatting) void run(lastAction, changes);
  }

  function cancel() {
    cancelFormat();
    setIsFormatting(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void run(main);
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
        if (inferred.format !== format) navigate({ locale, format: inferred.format });
        else if (!route.format) navigate({ locale, format });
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

  function addToCompare(label: string, value: string, valueFormat: FormatId, lines: boolean) {
    const id = nextSnapshotId.current++;
    setSnapshots((current) => {
      let number = 1;
      while (current.some((item) => item.name === `${label} ${number}`)) number++;
      const defaultName = `${label} ${number}`;
      return [...current, { id, name: defaultName, defaultName, format: valueFormat, value, lines }];
    });
  }

  return (
    <div className="app-shell">
      <Header route={route} t={t} onLocale={selectLocale} />

      <main id="top">
        <section className="hero">
          <h1>{route.action ? <>{definition.name} → {targetOf(route.action).name} {t.converter} <span>{t.heroFormatB}</span></> : route.format ? <>{definition.name} {t.heroFormatA} <span>{t.heroFormatB}</span></> : <>{t.heroTitleA} <span>{t.heroTitleB}</span></>}</h1>
          <p>{route.action ? guide.text : t.heroText}</p>
          <div className="privacy-pill"><LockKeyhole size={15} /><strong>{t.privacy}</strong><span className="pill-separator" />{t.privacyDetail}</div>
        </section>

        <section className="workspace-section" aria-labelledby="workspace-heading">
          <div className="section-topline"><div><span className="section-kicker">{t.sectionKicker}</span><h2 id="workspace-heading">{t.workspace}</h2></div><span className="supported-count">{formats.length} {t.supported} <span className="count-dot" /></span></div>

          <div className="format-picker">
            <div className="picker-label">{t.formats}<ArrowRight size={16} /></div>
            <nav className="format-list" ref={formatListRef} aria-label={t.formats}>
              {formats.map((item) => {
                const Icon = formatIcons[item.id];
                return <PageLink key={item.id} to={{ locale, format: item.id }} onOpen={() => openPage(item.id)} className={`format-button ${format === item.id ? 'active' : ''}`} aria-current={format === item.id ? 'true' : undefined}>
                  <Icon size={17} strokeWidth={1.9} /><span>{item.name}</span>
                </PageLink>;
              })}
            </nav>
          </div>

          <div className="editor-grid">
            <InputPanel t={t} source={source} sample={definition.sample} encoding={file?.encoding} isDragging={isDragging} inputRef={inputRef}
              onChange={updateSource} onReplace={replaceInput} onOpen={(opened) => void openFile(opened)} onEncoding={changeEncoding} onKeyDown={onKeyDown}
              onPin={() => addToCompare(`${definition.name} ${t.inputLabel}`, source.replace(/\r\n?/g, '\n'), format, variant === 'jsonl')} />
            <OutputPanel t={t} format={format} result={result} outputInfo={outputInfo} status={status} isFormatting={isFormatting}
              structure={structure} tree={tree} table={table} wrap={wrap} saveAs={saveAs}
              onView={setView} onWrap={setWrap} onPin={() => { if (result) addToCompare(getFormat(result.format).name, output, result.format, result.extension === 'jsonl'); }} onDownload={downloadOutput} onCopyError={onCopyError} />
          </div>

          {guess && <Suggestion guess={guess} t={t} onAccept={() => acceptGuess(guess)} />}
          <Messages t={t} locale={locale} problem={problem} notice={notice} result={result} tree={!!(tree ?? table)} lines={outputInfo.lines} onShowLine={showLine} />

          <OptionsBar t={t} definition={definition} main={main} options={{ variant, indent, sortKeys, width, keywordCase }} isFormatting={isFormatting} pinned={snapshots.length}
            onOption={changeOption} onRun={(action) => void run(action)} onCancel={cancel}
            onShowPinned={() => compareRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
          <p className="file-hint">{t.fileHint} {Object.keys(definition.files).map((extension) => `.${extension}`).join(', ')}</p>
        </section>

        <Compare snapshots={snapshots} setSnapshots={setSnapshots} wrap={wrap} t={t} locale={locale} sectionRef={compareRef} />

        <section className="guide-section" aria-labelledby="guide-heading">
          <h2 id="guide-heading">{guide.title}</h2>
          <p>{guide.text}</p>
          <ul>{guide.notes.map((note) => <li key={note}>{note}</li>)}</ul>
          <nav className="conversion-links" aria-label={t.conversions}><strong>{t.conversions}</strong>
            {conversions.map((item) => <PageLink key={`${item.format}-${item.action}`} to={{ locale, ...item }} aria-current={format === item.format && route.action === item.action ? 'true' : undefined}
              onOpen={() => { openPage(item.format, item.action); window.scrollTo({ top: 0 }); }}>{getFormat(item.format).name} → {targetOf(item.action).name}</PageLink>)}
          </nav>
        </section>
      </main>

      <Footer t={t} />
    </div>
  );
}

export default App;
