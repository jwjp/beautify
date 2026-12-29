# Beautify

**복잡한 데이터를 한눈에.** Beautify는 자주 쓰는 파일을 읽기 쉽게 정리하는 무료 오픈소스 도구입니다. 텍스트를 붙여 넣거나 로컬 파일을 연 뒤, 결과를 살펴보고 복사하거나 다운로드할 수 있습니다.

**바로 사용하기:** [jiwon.io/beautify](https://jiwon.io/beautify/)

기본 언어는 영어입니다. 화면 오른쪽 위에서 한국어로 바꿀 수 있습니다. [English README](README.md)

## 기능

- JSON, YAML, XML, HTML, CSS, JavaScript, TypeScript, GraphQL, SQL, Markdown, CSV 정리
- 긴 숫자, `1.0`, 키 순서, 중복 키까지 JSON 값을 원문 그대로 유지 (중복 키는 경고 표시)
- JSONC, JSON Lines, SCSS, Less와 데이터베이스별 SQL 방언 8가지 지원
- JSON·XML 압축, JSON 키 정렬, JSON → YAML·CSV·TypeScript 타입, YAML → JSON, CSV → JSON·Markdown 표 변환
- CSV를 표로 보고 값의 개수가 다른 행 찾기
- JSON 트리에서 키와 값을 검색하고 항목의 경로나 값을 복사
- 붙여 넣은 내용이 다른 형식으로 보이면 알맞은 형식 추천
- 결과나 입력 원문을 나란히 고정하고 바뀐 단어까지 확인, JSON 키 순서 무시 가능
- 공백·탭 들여쓰기, 줄 너비, SQL 키워드 대소문자 선택과 긴 결과 검색
- 오류가 난 줄로 바로 이동
- 10MB 이하 파일 열기와 드래그 앤 드롭, EUC-KR 등 예전 인코딩 지원
- 밝은 화면과 어두운 화면 지원 (고르기 전에는 시스템 설정을 따름)
- 첫 방문 이후 오프라인 사용과 앱 설치
- **Ctrl/⌘ + Enter** 단축키

![두 결과를 나란히 놓은 비교 화면](docs/comparison.png)

## 로컬 실행

Node.js 20.19 이상 또는 22.12 이상이 필요합니다.

```bash
npm install
npm run dev
```

프로덕션 빌드는 `npm run build`, 단위 테스트는 `npm test`로 실행합니다. 화면 테스트는 Google Chrome과 `npx playwright install firefox webkit`이 필요하며, 빌드한 뒤 `npm run test:e2e`로 실행합니다. Chrome만 시험하려면 `npm run test:e2e -- --project=chrome`을 사용합니다.

## 참고

SQL은 사용하는 데이터베이스에 맞는 방언을 선택하세요. 쿼리가 실제로 실행되는지는 검사하지 않습니다. 텍스트가 들어 있는 XML 요소는 공백이 바뀌지 않도록 원문 그대로 둡니다. YAML을 JSON으로 변환하면 주석이 제거되고 `!Ref` 같은 사용자 태그는 경고와 함께 제거되며, CSV에서는 배열이 한 칸에 JSON으로 들어갑니다. CSV를 JSON으로 변환하면 따옴표 없는 숫자와 `true`, `false`는 그 형식으로, 빈 칸은 `null`로 읽고 따옴표로 묶은 값은 텍스트로 둡니다. 따옴표 없이 `{{ }}` 템플릿 코드를 쓴 YAML은 정리하면 깨지므로 오류로 알려줍니다.

입력과 출력은 서버로 전송하거나 저장하지 않습니다. 화면 언어, 테마, 들여쓰기 같은 정리 옵션만 로컬 저장소에 보관하며, 오프라인 사용을 위해 앱 파일을 브라우저에 캐시합니다. 배포된 페이지에는 페이지 스크립트의 네트워크 요청을 막는 콘텐츠 보안 정책(CSP)이 있습니다. 백그라운드 워커에는 이 정책이 적용되지 않지만, 워커는 앱에 포함된 포맷 엔진만 불러옵니다.

기여 방법은 [CONTRIBUTING.md](CONTRIBUTING.md)를 참고하세요. 라이선스는 [MIT](LICENSE)입니다.
