# Beautify

**Make data make sense.** Beautify is a free, open-source formatter for the files developers work with every day. Paste text or open a local file, format it, inspect the result, then copy or download it.

**Try it online:** [jiwon.io/beautify](https://jiwon.io/beautify/)

English is the default interface language. Switch to 한국어 from the header. [한국어 안내](README.ko.md)

![Beautify desktop interface](docs/screenshot.png)

## Features

- Format JSON, YAML, XML, HTML, CSS, JavaScript, TypeScript, GraphQL, SQL, Markdown, and CSV.
- Keep JSON values exactly as written: long numbers, `1.0`, key order, and duplicate keys (with a warning).
- Read JSONC, JSON Lines, SCSS, Less, and eight database-specific SQL dialects.
- Minify JSON and XML, sort JSON keys, and convert JSON to YAML, CSV or TypeScript types, YAML to JSON, and CSV to JSON or a Markdown table.
- View CSV as a table and find rows with too many or too few values.
- Explore JSON in a tree: search keys and values, then copy the path or value of any item.
- Get a hint when the pasted text looks like another format.
- Pin results or the raw input side by side and see the changed words, optionally ignoring JSON key order.
- Indent with spaces or tabs, choose the line width and the case of SQL keywords, and search long results.
- Jump from an error to the line that caused it.
- Open files up to 10 MB by picker or drag and drop, including EUC-KR and other legacy encodings.
- Use a light or dark theme; it follows your system until you choose one.
- Work offline after the first visit, or install it as an app.
- Use **Ctrl/⌘ + Enter** to format quickly.

![Two formatted results in the comparison area](docs/comparison.png)

## Run locally

Requires Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Open the address printed by Vite. To create a production build:

```bash
npm run build
npm run preview
```

Run the unit tests with `npm test`. The end-to-end tests need Google Chrome, `npx playwright install firefox webkit` and a production build: `npm run build`, then `npm run test:e2e`. Use `npm run test:e2e -- --project=chrome` to test in Chrome only.

## Supported formats

| Format | Engine |
| --- | --- |
| JSON, JSON Lines | Built-in lossless parser and printer (`src/json.ts`) |
| JSONC, YAML, HTML, CSS, SCSS, Less, JavaScript, TypeScript, GraphQL, Markdown | [Prettier](https://prettier.io/) |
| YAML to JSON | [yaml](https://eemeli.org/yaml/) |
| XML | [fast-xml-parser](https://github.com/NaturalIntelligence/fast-xml-parser) validation and a built-in printer (`src/xml.ts`) |
| CSV, TSV | Built-in reader and writer (`src/csv.ts`) |
| SQL | [SQL Formatter](https://github.com/sql-formatter-org/sql-formatter) |

Choose the SQL dialect that matches your database. Formatting does not verify that a query will run. XML elements that contain text are kept exactly as written, so their whitespace does not change. Converting YAML to JSON drops comments and lists the custom tags it had to remove, and CSV stores arrays as JSON inside one cell. Converting CSV to JSON reads unquoted numbers, `true` and `false` as such and an empty cell as `null`; quoted values stay text. YAML with unquoted `{{ }}` template code is refused, because formatting would break it.

## Privacy

Formatting runs in your browser. Files you open and text you paste are not uploaded by this app. Only the interface language, theme and layout options, such as the indentation, are saved in local storage; input and output are not persisted. The browser also caches the app's own files so that it works offline.

Every dependency is bundled during the build. The published pages carry a content security policy that blocks network requests from page scripts. Background workers are outside that page policy; they only load the app's own formatting engines.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). The project is released under the [MIT license](LICENSE).
