import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(path.resolve("artifacts/api-server/package.json"));
const { build } = require("esbuild");
const ts = createRequire(path.resolve("package.json"))("typescript");
const output = "generated-artifacts/korean-input-check";
fs.mkdirSync(output, { recursive: true });
// 선택자 목록과 독립된 업무 값 기준으로 실제 JSX 전부를 분류해 누락·과잉 적용을 검출한다.
const expected = {
  "pages/intake.tsx": ["orderSearch", "address", "i.name", "i.note", "free.name", "note", "pickupBody", "v", "f.name", "f.address", "f.note"],
  "components/order-grid.tsx": ["search"],
  "components/customer-intake-lookup-dialog.tsx": ["input"],
  "components/intake-lookup-results.tsx": ["text"],
  "components/management/customer-registry.tsx": ["search", "form.name", "form.address", "form.note"],
  "components/management/catalog-editor.tsx": ["form.name"],
  "components/management/finance-analysis.tsx": ["filter.customer"],
  "components/message-dialog.tsx": ["text"],
  "components/inspection-message-composer.tsx": ["text"],
  "components/delivery-message-composer.tsx": ["text"],
  "components/receipt-dialog.tsx": ["text"],
  "components/photo-manager.tsx": ["term", "text"],
  "components/comparison-dialog.tsx": ["sel.text", "message"],
  "components/laundry-diary-form.tsx": ["draft.title", "draft.body", "draft.keywordInput"],
  "components/laundry-diary-list.tsx": ["input"],
  "pages/settings.tsx": ["f.messageTitles?.[key] ?? DEFAULT_MESSAGE_TITLES[key]", "body", 'f.messageOperatingHours ?? ""', "f.storeName", 'f.bankName ?? ""', 'f.bankHolder ?? ""', 'f.introduction ?? ""', 'f.storeDiscountNotice ?? ""'],
  "components/access/AccessGate.tsx": ["name", "store"],
  "components/access/AdminPanel.tsx": ["input"],
};
const inventory = [];
for (const [file, values] of Object.entries(expected)) {
  const source = ts.createSourceFile(file, fs.readFileSync(`artifacts/k99-v3/src/${file}`, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const read = (expression, ctx) => {
    if (!expression) return undefined;
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return expression.text;
    if (ts.isJsxExpression(expression)) return read(expression.expression, ctx);
    if (ts.isConditionalExpression(expression)) return read(read(expression.condition, ctx) ? expression.whenTrue : expression.whenFalse, ctx);
    if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken)
      return read(expression.left, ctx) === read(expression.right, ctx);
    if (ts.isTemplateExpression(expression)) return expression.head.text + expression.templateSpans.map(span => (read(span.expression, ctx) ?? "검정") + span.literal.text).join("");
    return ctx[expression.getText(source)];
  };
  const visit = node => {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && ["input", "textarea"].includes(node.tagName.getText(source))) {
      const props = node.attributes.properties.filter(ts.isJsxAttribute);
      const value = props.find(prop => prop.name.getText(source) === "value")?.initializer?.expression?.getText(source) ?? "";
      const dynamic = props.some(prop => prop.initializer?.getText(source).includes('field === "name"'));
      const prefixes = file.endsWith("order-grid.tsx") ? ["inspection", "delivery", "bucket", "recent-deliveries"] : ["inspection"];
      for (const field of dynamic ? ["name", "phone"] : ["name"]) for (const idPrefix of prefixes) {
        const attrs = {};
        for (const prop of props) {
          const name = prop.name.getText(source);
          if (!["type", "id", "name", "data-testid", "placeholder", "aria-label", "inputMode", "lang", "data-korean-text"].includes(name)) continue;
          const val = read(prop.initializer, { field, idPrefix, "i.id": "검정품목", "filter.mode": "day" });
          if (val !== undefined) attrs[name === "inputMode" ? "inputmode" : name] = String(val);
        }
        const korean = dynamic ? field === "name" : values.includes(value);
        inventory.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, tag: node.tagName.getText(source), attrs, korean });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
assert(inventory.filter(row => row.korean).length >= 40);
assert(inventory.some(row => row.attrs["data-testid"] === "input-new-phone" && !row.korean));
assert(inventory.some(row => row.attrs["data-testid"] === "input-bank-account" && !row.korean));
fs.writeFileSync(`${output}/inventory.json`, JSON.stringify(inventory));
await build({ entryPoints: ["artifacts/k99-v3/src/lib/korean-input.browser-test.tsx"], outfile: `${output}/test.js`,
  bundle: true, format: "esm", platform: "browser", jsx: "automatic", logLevel: "warning",
  define: { "process.env.NODE_ENV": '"development"' } });
fs.writeFileSync(`${output}/index.html`, `<!doctype html><html lang="ko"><meta charset="utf-8">
<link rel="stylesheet" href="/src/index.css?direct">${fs.existsSync(`${output}/test.css`) ? '<link rel="stylesheet" href="./test.css">' : ""}
<style>body{padding:16px}#korean-result{white-space:pre-wrap;background:#fff7cc;color:#111;padding:16px;font-weight:700}#root{padding:16px;border:2px solid #183d6e}input{border:2px solid #333;padding:8px;margin:8px}button{border:1px solid #333;padding:8px;margin:8px}</style>
<h1>한글 조합 보호 격리 검사 · 실제 DB·로그인·발송 미연결</h1><pre id="korean-result">검사 준비 중</pre>
<div id="keyboard-root"></div><div id="root"></div><script type="module" src="./test.js"></script></html>`);
console.log(JSON.stringify({ inventory: inventory.length, korean: inventory.filter(row => row.korean).length,
  excluded: inventory.filter(row => !row.korean).length,
  preview: `/@fs/home/runner/workspace/${output}/index.html` }));
