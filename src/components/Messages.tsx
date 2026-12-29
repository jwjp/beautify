import { ArrowRight, CircleAlert, Lightbulb, LocateFixed, TriangleAlert } from 'lucide-react';
import type { Guess } from '../detect';
import { localizeError } from '../errorMessages';
import { getFormat } from '../formats';
import type { FormatResult } from '../formatter';
import type { Locale, TranslationKey, Translations } from '../i18n';
import { MAX_ROWS } from '../text';
import { canHighlight } from './CodeView';

export type Problem = { key: TranslationKey } | { message: string; line?: number; column?: number };

export function Suggestion({ guess, t, onAccept }: { guess: Guess; t: Translations; onAccept: () => void }) {
  const { name, variants } = getFormat(guess.format);
  const label = variants?.find((item) => item.id === guess.variant)?.name ?? name;
  return (
    <div className="hint-banner" role="status"><Lightbulb size={17} />
      <span>{t.looksLike} <strong>{label}</strong></span>
      <button onClick={onAccept}>{t.useFormat}<ArrowRight size={14} /></button>
    </div>
  );
}

/** Errors and warnings below the editors. */
export function Messages({ t, locale, problem, notice, result, tree, lines, onShowLine }: {
  t: Translations; locale: Locale; problem: Problem | null; notice: TranslationKey | null; result: FormatResult | null;
  tree: boolean; lines: number; onShowLine: (line: number) => void;
}) {
  const lineLabel = (line: number) => (locale === 'ko' ? `${line}${t.line}` : `${t.line} ${line}`);
  const columnLabel = (column: number) => (locale === 'ko' ? ` ${column}${t.column}` : `, ${t.column} ${column}`);
  return (
    <>
    {problem && <div className="error-banner" role="alert"><CircleAlert size={17} />
      {'key' in problem ? <span>{t[problem.key]}</span> : <>
        <span>{problem.line !== undefined && <strong>{lineLabel(problem.line)}{problem.column !== undefined && columnLabel(problem.column)}: </strong>}{localizeError(problem.message, locale)}</span>
        {problem.line !== undefined && <button onClick={() => onShowLine(problem.line!)}><LocateFixed size={14} />{t.goToLine}</button>}
      </>}
    </div>}
    {notice && <div className="error-banner" role="alert"><CircleAlert size={17} /><span>{t[notice]}</span></div>}
    {result && result.duplicates.length > 0 && <div className="warning-banner" role="status"><TriangleAlert size={17} /><span>{t.duplicates} {result.duplicates.map((item) => `"${item.key}" (${lineLabel(item.line)})`).join(', ')}</span></div>}
    {result?.droppedTags && result.droppedTags.length > 0 && <div className="warning-banner" role="status"><TriangleAlert size={17} /><span>{t.droppedTags} {result.droppedTags.map((item) => `${item.key} (${lineLabel(item.line)})`).join(', ')}</span></div>}
    {result?.unevenRows && result.unevenRows.length > 0 && <div className="warning-banner" role="status"><TriangleAlert size={17} /><span>{t.unevenRows} {result.unevenRows.map(lineLabel).join(', ')}</span></div>}
    {result && !tree && !canHighlight(result.output, result.format) && <div className="warning-banner" role="status"><TriangleAlert size={17} /><span>{t.noHighlight}</span></div>}
    {result && !tree && lines > MAX_ROWS && <div className="warning-banner" role="status"><TriangleAlert size={17} /><span>{t.cutRows}</span></div>}
    </>
  );
}
