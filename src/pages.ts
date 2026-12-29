/** Routes and per-format copy. Used by the app and by the build step that writes one static page per route. */
import { formats, getFormat, isFormatId, type FormatId } from './formats';
import type { Locale } from './i18n';

/** `format` is null on the home page, which starts with JSON. */
export type Route = { locale: Locale; format: FormatId | null };

export const routes: Route[] = (['en', 'ko'] as const).flatMap((locale) => [
  { locale, format: null },
  ...formats.map((item) => ({ locale, format: item.id })),
]);

/** Path below the site base, such as "", "json/" or "ko/json/". */
export function routePath({ locale, format }: Route): string {
  return `${locale === 'ko' ? 'ko/' : ''}${format ? `${format}/` : ''}`;
}

export function parseRoute(pathname: string, base: string): Route {
  const parts = (pathname.startsWith(base) ? pathname.slice(base.length) : '').split('/').filter((part) => part && part !== 'index.html');
  const locale = parts[0] === 'ko' ? 'ko' : 'en';
  const name = locale === 'ko' ? parts[1] : parts[0];
  return { locale, format: name && isFormatId(name) ? name : null };
}

type Guide = { text: string; notes: string[] };

const guides: Record<FormatId, Record<Locale, Guide>> = {
  json: {
    en: {
      text: 'Format, validate, minify, search and convert JSON. Only the whitespace changes: long numbers, decimals such as 1.0, key order and duplicate keys stay exactly as you wrote them.',
      notes: ['JSONC keeps its comments, and JSON Lines is shown as one array.', 'The tree view searches keys and values and copies the path to any item.', 'Convert to YAML, to CSV with nested objects as dotted columns, or to TypeScript types.'],
    },
    ko: {
      text: 'JSON을 정리하고 검사하며, 압축·검색·변환까지 할 수 있습니다. 공백만 바꾸므로 긴 숫자, 1.0 같은 소수 표기, 키 순서, 중복 키가 원문 그대로 유지됩니다.',
      notes: ['JSONC는 주석을 유지하고, JSON Lines는 하나의 배열로 보여줍니다.', '트리 보기에서 키와 값을 검색하고 항목의 경로를 복사할 수 있습니다.', 'YAML, TypeScript 타입, 또는 중첩 객체를 점으로 이은 열로 펼친 CSV로 변환합니다.'],
    },
  },
  yaml: {
    en: {
      text: 'Clean up YAML configuration files and manifests with consistent indentation, or convert them to JSON.',
      notes: ['Formatting keeps comments, anchors and multiple documents.', 'Converting to JSON resolves anchors and merge keys, drops comments, and warns about custom tags such as !Ref.', 'Several documents in one file become a JSON array.'],
    },
    ko: {
      text: 'YAML 설정 파일과 매니페스트의 들여쓰기를 일정하게 정리하거나 JSON으로 변환합니다.',
      notes: ['정리할 때 주석, 앵커, 여러 문서 구분을 유지합니다.', 'JSON으로 변환하면 앵커와 병합 키가 풀리고 주석은 제거되며, !Ref 같은 사용자 태그가 있으면 알려줍니다.', '한 파일에 문서가 여러 개 있으면 JSON 배열로 바뀝니다.'],
    },
  },
  xml: {
    en: {
      text: 'Check that XML is well formed and indent it. Works for SVG, RSS, XSD, XSLT and property lists too.',
      notes: ['Elements that contain text are kept as written, so their whitespace does not change.', 'Errors show the line where the problem was found.', 'Documents are checked for well-formedness, not against a schema.'],
    },
    ko: {
      text: 'XML 문법을 검사하고 들여쓰기를 정리합니다. SVG, RSS, XSD, XSLT, plist도 열 수 있습니다.',
      notes: ['텍스트가 들어 있는 요소는 원문 그대로 두어 공백이 바뀌지 않습니다.', '오류가 발견된 줄을 알려줍니다.', '문법만 확인하며 스키마 검사는 하지 않습니다.'],
    },
  },
  html: {
    en: {
      text: 'Indent HTML with Prettier, including the CSS and JavaScript inside style and script elements.',
      notes: ['Line breaks are placed so that inline whitespace keeps its meaning.', 'Embedded code with a syntax error is left as it is.', 'Nothing in your markup is executed.'],
    },
    ko: {
      text: 'Prettier로 HTML을 정리합니다. style과 script 안의 CSS, JavaScript도 함께 정리합니다.',
      notes: ['인라인 공백의 의미가 바뀌지 않도록 줄을 나눕니다.', '내부 코드에 문법 오류가 있으면 그 부분은 그대로 둡니다.', '입력한 마크업을 실행하지 않습니다.'],
    },
  },
  css: {
    en: {
      text: 'Expand compressed stylesheets into readable rules. Supports CSS, SCSS and Less.',
      notes: ['Choose SCSS or Less to handle nesting, variables and // comments.', 'Opening a .scss or .less file selects the right type.', 'Values and selectors are formatted, not optimized.'],
    },
    ko: {
      text: '압축된 스타일시트를 읽기 쉬운 규칙으로 펼칩니다. CSS, SCSS, Less를 지원합니다.',
      notes: ['중첩, 변수, // 주석을 쓴다면 SCSS나 Less를 선택하세요.', '.scss나 .less 파일을 열면 종류가 자동으로 선택됩니다.', '값과 선택자를 정리할 뿐 최적화하지는 않습니다.'],
    },
  },
  javascript: {
    en: {
      text: 'Format JavaScript and JSX with Prettier, the formatter many projects already use.',
      notes: ['Reads modern syntax, modules and JSX.', 'Syntax errors show the exact line and column.', 'Uses Prettier defaults; choose a line width of 80, 100 or 120 characters.'],
    },
    ko: {
      text: '많은 프로젝트가 사용하는 Prettier로 JavaScript와 JSX를 정리합니다.',
      notes: ['최신 문법, 모듈, JSX를 읽습니다.', '문법 오류의 정확한 줄과 열을 보여줍니다.', 'Prettier 기본값을 사용하며 줄 너비를 80·100·120자 중에서 고를 수 있습니다.'],
    },
  },
  typescript: {
    en: {
      text: 'Format TypeScript and TSX with Prettier, including types, interfaces, generics and decorators.',
      notes: ['Opens .ts, .tsx, .mts and .cts files.', 'Checks syntax only; it does not run the type checker.', 'Uses Prettier defaults; choose a line width of 80, 100 or 120 characters.'],
    },
    ko: {
      text: '타입, 인터페이스, 제네릭, 데코레이터를 포함한 TypeScript와 TSX를 Prettier로 정리합니다.',
      notes: ['.ts, .tsx, .mts, .cts 파일을 엽니다.', '문법만 확인하며 타입 검사는 하지 않습니다.', 'Prettier 기본값을 사용하며 줄 너비를 80·100·120자 중에서 고를 수 있습니다.'],
    },
  },
  graphql: {
    en: {
      text: 'Format GraphQL queries, mutations, fragments and schemas with Prettier.',
      notes: ['Reads both operations and schema definitions, including descriptions and directives.', 'Checks syntax only; fields are not compared with a schema.', 'Comments stay where they are, and no request is ever sent.'],
    },
    ko: {
      text: 'GraphQL 쿼리, 뮤테이션, 프래그먼트, 스키마를 Prettier로 정리합니다.',
      notes: ['쿼리와 스키마 정의를 모두 읽으며 설명과 지시문도 처리합니다.', '문법만 확인하며 필드가 스키마에 있는지는 검사하지 않습니다.', '주석은 그대로 유지되고 요청을 보내지 않습니다.'],
    },
  },
  sql: {
    en: {
      text: 'Turn long queries into readable SQL, with keywords in the case you prefer. Choose your database so that its own syntax is understood.',
      notes: ['Dialects: PostgreSQL, MySQL, MariaDB, SQLite, SQL Server, Oracle, BigQuery and Snowflake.', 'If a query fails, check that the selected dialect matches your database.', 'Queries are never run, so a formatted query is not proof that it works.'],
    },
    ko: {
      text: '긴 쿼리를 읽기 쉬운 SQL로 바꾸고 키워드 대소문자를 맞춥니다. 사용하는 데이터베이스를 고르면 고유 문법도 처리합니다.',
      notes: ['PostgreSQL, MySQL, MariaDB, SQLite, SQL Server, Oracle, BigQuery, Snowflake 방언을 지원합니다.', '오류가 나면 선택한 방언이 데이터베이스와 맞는지 확인하세요.', '쿼리를 실행하지 않으므로 실제로 동작하는지는 보장하지 않습니다.'],
    },
  },
  markdown: {
    en: {
      text: 'Tidy Markdown lists, tables, headings and emphasis without changing how the document reads.',
      notes: ['Tables are aligned and list markers are made consistent.', 'Code blocks in supported languages are formatted too.', 'Long paragraphs are not rewrapped.'],
    },
    ko: {
      text: '문서의 뜻은 그대로 두고 Markdown 목록, 표, 제목, 강조 표시를 정리합니다.',
      notes: ['표를 맞추고 목록 기호를 통일합니다.', '지원하는 언어의 코드 블록도 함께 정리합니다.', '긴 문단의 줄은 다시 나누지 않습니다.'],
    },
  },
  csv: {
    en: {
      text: 'Check CSV and TSV files, make their quoting consistent, or convert them to JSON or a Markdown table.',
      notes: ['The table view shows the columns; commas, tabs, semicolons and vertical bars are recognized as delimiters.', 'Rows with too many or too few values are reported with their line numbers.', 'In JSON, unquoted numbers and true or false keep their type, long numbers and leading zeros stay as written, and an empty cell becomes null.'],
    },
    ko: {
      text: 'CSV와 TSV 파일을 검사하고 따옴표를 일정하게 정리하거나, JSON이나 Markdown 표로 변환합니다.',
      notes: ['표 보기로 열을 맞춰 볼 수 있으며, 쉼표, 탭, 세미콜론, 세로줄을 구분자로 인식합니다.', '값이 많거나 모자란 행을 줄 번호와 함께 알려줍니다.', 'JSON으로 바꿀 때 따옴표 없는 숫자와 true, false는 형식을 유지하고, 긴 숫자와 앞자리 0은 원문 그대로 두며, 빈 칸은 null이 됩니다.'],
    },
  },
};

export function getGuide(format: FormatId, locale: Locale): Guide & { title: string } {
  const name = getFormat(format).name;
  return { title: locale === 'ko' ? `${name} 포매터 안내` : `About the ${name} formatter`, ...guides[format][locale] };
}

export function pageMeta({ locale, format }: Route): { title: string; description: string } {
  if (!format) {
    return locale === 'ko'
      ? { title: 'Beautify — 복잡한 데이터를 한눈에', description: 'JSON, YAML, XML, HTML, CSS, JavaScript, TypeScript, GraphQL, SQL, Markdown, CSV를 브라우저에서 정리하는 무료 오픈소스 도구입니다.' }
      : { title: 'Beautify — Make data make sense', description: 'Beautify JSON, YAML, XML, HTML, CSS, JavaScript, TypeScript, GraphQL, SQL, Markdown and CSV in your browser. Free, private and open source.' };
  }
  const name = getFormat(format).name;
  return {
    title: locale === 'ko' ? `${name} 포매터 — 온라인 ${name} 정리 | Beautify` : `${name} Formatter — Beautify ${name} online | Beautify`,
    description: guides[format][locale].text,
  };
}
