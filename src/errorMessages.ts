/** Korean text for error messages. The engines report in English; a message without a rule here is shown as it is. */
import type { Locale } from './i18n';

const terms: Record<string, string> = { 'a value': '값', 'a quoted key': '큰따옴표로 묶은 키', 'end of input': '입력의 끝' };
const term = (text: string) => terms[text] ?? text.replace(' or ', ' 또는 ');

const rules: [RegExp, (...groups: string[]) => string][] = [
  [/^Unexpected end of input, expected (.+)$/, (expected) => `입력이 중간에 끝났습니다. 필요한 것: ${term(expected)}`],
  [/^Unexpected (".+"), expected (.+)$/, (found, expected) => `여기에 ${found} 문자가 올 수 없습니다. 필요한 것: ${term(expected)}`],
  [/^Unterminated comment$/, () => '주석이 닫히지 않았습니다'],
  [/^Unterminated string$/, () => '문자열이 닫히지 않았습니다'],
  [/^Unescaped control character in string$/, () => '문자열 안의 줄 바꿈이나 탭은 \\n, \\t처럼 써야 합니다'],
  [/^Invalid unicode escape$/, () => '유니코드 이스케이프는 \\u 뒤에 16진수 네 자리가 필요합니다'],
  [/^Invalid escape sequence$/, () => '사용할 수 없는 이스케이프 문자입니다'],
  [/^Nesting deeper than (\d+) levels is not supported$/, (depth) => `${depth}단계보다 깊은 중첩은 지원하지 않습니다`],
  [/^Trailing comma is not allowed$/, () => '마지막 항목 뒤에는 쉼표를 쓸 수 없습니다'],
  [/^Expected (".+") before the end of the input$/, (expected) => `입력이 끝나기 전에 ${expected}가 필요합니다`],
  [/^YAML does not allow the duplicate key (.+)$/, (key) => `YAML에서는 키를 중복해서 쓸 수 없습니다: ${key}`],
  [/^Map keys must be unique/, () => '같은 키가 두 번 이상 있습니다'],
  [/^Only simple keys can be converted to JSON$/, () => '단순한 키만 JSON으로 변환할 수 있습니다'],
  [/^This document is too large or refers to itself$/, () => '문서가 너무 크거나 자기 자신을 참조합니다'],
  [/^The alias (\S+) has no anchor/, (alias) => `별칭 ${alias} 앞에 해당하는 앵커(&)가 없습니다`],
  [/^A merge key must refer to a mapping$/, () => '병합 키(<<)는 매핑을 가리켜야 합니다'],
  [/^JSON cannot represent infinity or NaN$/, () => 'JSON은 무한대나 NaN을 표현할 수 없습니다'],
  [/^This YAML type cannot be converted to JSON$/, () => 'JSON으로 변환할 수 없는 YAML 형식입니다'],
  [/^Two values would share the CSV column (.+)$/, (column) => `두 값이 같은 CSV 열을 쓰게 됩니다: ${column}`],
  [/^Template code in/, () => '{{ }} 안의 템플릿 코드는 YAML이 아니어서 정리하면 깨집니다. 따옴표로 묶거나 템플릿을 적용한 결과를 정리하세요'],
  [/^This quoted value is not closed/, () => '큰따옴표로 시작한 값이 닫히지 않았습니다'],
  [/^Only a delimiter can follow a closing quote/, () => '닫는 큰따옴표 뒤에는 구분자만 올 수 있습니다. 값 안의 큰따옴표는 두 번 쓰세요'],
  [/^DELIMITER is a command/, () => 'DELIMITER는 SQL이 아니라 mysql 클라이언트 명령입니다. 이 줄을 빼고 정리하세요'],
  [/^Parse error: Unexpected (".*)$/, (found) => `SQL을 읽을 수 없습니다. 예상하지 못한 부분: ${found}`],
  [/^Parse error at token: «EOF»/, () => 'SQL이 중간에 끝났습니다. 닫지 않은 괄호나 따옴표가 있는지 확인하세요'],
  [/^Expected closing tag '(.+?)' \(opened in line (\d+), col (\d+)\) instead of closing tag '(.+?)'/, (open, line, column, close) => `${line}줄 ${column}열에서 연 <${open}>을 닫기 전에 </${close}>가 나왔습니다`],
  [/^Unclosed tag '(.+?)'/, (tag) => `<${tag}> 태그가 닫히지 않았습니다`],
  [/^Attribute '(.+?)' is without value/, (name) => `${name} 속성에 따옴표로 묶은 값이 필요합니다`],
  [/^Attribute '(.+?)' is repeated/, (name) => `${name} 속성이 두 번 이상 있습니다`],
  [/^Closing tag '(.+?)' (?:has not been opened|is unexpected)/, (tag) => `</${tag}>에 맞는 여는 태그가 없습니다`],
  [/^(?:Attribute '(.+?)' has no space in starting|boolean attribute '(.+?)' is not allowed|Attribute '(.+?)' is an invalid name)/, (space, bare, name) => (space ? `${space} 속성 앞에 공백이 필요합니다` : bare ? `${bare} 속성에 값이 필요합니다` : `${name}은(는) 속성 이름으로 쓸 수 없습니다`)],
  [/^XML declaration allowed only/, () => 'XML 선언은 문서의 맨 앞에만 쓸 수 있습니다'],
  [/^Extra text at the end/, () => '최상위 요소 뒤에 텍스트가 더 있습니다'],
  [/^char '(.+)' is not expected/, (char) => `여기에 ${char} 문자가 올 수 없습니다`],
  [/^Start tag expected/, () => '여는 태그가 필요합니다'],
  [/^Unexpected closing tag "(.+?)"/, (tag) => `</${tag}>에 맞는 여는 태그가 없거나 이미 닫혔습니다`],
  [/^Found multiple root nodes|^Multiple possible root nodes/, () => '최상위 요소는 하나만 있어야 합니다'],
  [/^Unexpected token(?:, expected (.+))?$/, (expected) => (expected ? `예상하지 못한 문법입니다. 필요한 것: ${expected}` : '예상하지 못한 문법입니다')],
  [/^These results are too different to compare/, () => '두 내용이 너무 달라 비교할 수 없습니다'],
  [/^The formatter stopped or could not be loaded/, () => '정리 기능이 멈췄거나 불러오지 못했습니다. 페이지를 새로 고친 뒤 다시 시도하세요'],
];

export function localizeError(message: string, locale: Locale): string {
  if (locale !== 'ko') return message;
  for (const [pattern, translate] of rules) {
    const match = pattern.exec(message);
    if (match) return translate(...match.slice(1));
  }
  return message;
}
