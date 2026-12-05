import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const require = createRequire(path.resolve("artifacts/api-server/package.json"));
const { build, transformSync } = require("esbuild"), { unzipSync } = require("fflate");
const ts = createRequire(path.resolve("package.json"))("typescript");
const file = "artifacts/k99-v3/src/pages/intake.tsx", source = fs.readFileSync(file, "utf8");
function nodes(text) {
  const ast = ts.createSourceFile("intake.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = new Map(), effects = [], pedals = [];
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.initializer) declarations.set(node.name.getText(ast), node.initializer.getText(ast));
    if (ts.isCallExpression(node)) {
      if (node.expression.getText(ast) === "useEffect") effects.push(node.getText(ast));
      if (node.expression.getText(ast) === "useFootswitch") pedals.push(node.getText(ast));
    }
    ts.forEachChild(node, visit);
  }
  visit(ast); return { declarations, effects, pedals };
}
const parsed = nodes(source);
const oldDirectory = "generated-artifacts/windows-validation/working-fe89167bbb8120f1/release";
const info = JSON.parse(fs.readFileSync(oldDirectory + "/build-info.json"));
const oldFiles = unzipSync(fs.readFileSync(oldDirectory + "/" + info.sourceArchive));
const old = nodes(Buffer.from(oldFiles[file]).toString("utf8"));
for (const name of ["submit", "submitForCustomer", "loadOrder", "choose", "onSearchKey", "startStudio", "guard", "preparedItems", "publish", "playVideo"])
  assert.equal(parsed.declarations.get(name), old.declarations.get(name), name + " 기존 저장·선택·촬영·고객창 경로 보존");
assert.deepEqual(parsed.pedals, old.pedals, "기존 풋스위치 키·처리 보존");
assert.deepEqual(parsed.effects.filter(effect => !effect.includes("const requested = autoDraftRequest.current")), old.effects);
const compile = text => transformSync("(" + text + ")", { loader: "ts", target: "es2022" }).code.trim().replace(/;$/, "");
const effect = parsed.effects.find(text => text.includes("const requested = autoDraftRequest.current"));
assert(effect);
const effectAst = ts.createSourceFile("effect.ts", effect, ts.ScriptTarget.Latest, true);
let effectFunction;
ts.forEachChild(effectAst, node => {
  if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)) effectFunction = node.expression.arguments[0].getText(effectAst);
});
let items = [], selected, uid = 0, saves = 0, opened = 0, studio, remembered = 0;
const request = { current: null }, lock = { current: false }, composing = { current: false };
const customer = { name: "가상 신규", phone: "01000003333" };
const makeAdd = (input = customer, busy = false) => new Function("uid", "editingId", "newCustomerInput", "busy", "lockRef", "autoDraftRequest", "setItems", "setSelItem", "setDisplayVideo", "return " + compile(parsed.declarations.get("addItem")))(
  () => String(++uid), null, input, busy, lock, request, update => { items = update(items); }, id => { selected = id; }, () => {},
);
const makeEffect = ({ busy = false, input = customer, editingId = null } = {}) => new Function("autoDraftRequest", "busy", "lockRef", "composing", "editingId", "newCustomerInput", "items", "submit", "rememberAutoDraft", "return " + compile(effectFunction))(
  request, busy, lock, composing, editingId, input, items, status => { assert.equal(status, "draft"); saves++; }, () => {},
);
makeAdd(null)("선입력 품목", 5000, "상의", "general");
assert.equal(request.current, null); assert.equal(saves, 0);
makeAdd()("일반 품목", 15000, "상의", "general");
makeAdd()("운동화", 9000, "운동화", "general");
assert.equal(items.length, 3); assert.equal(request.current.itemId, selected);
makeEffect()(); makeEffect()(); assert.equal(saves, 1);
makeAdd()("자유 품목", 7000, "기타", "premium");
composing.current = true; makeEffect()(); assert.equal(saves, 1);
composing.current = false; makeEffect()(); assert.equal(saves, 2);
makeAdd()("다른 고객 방지", 1000, "기타", "general");
makeEffect({ input: { ...customer, phone: "01000004444" } })(); assert.equal(saves, 2);
makeAdd()("기존 가접수 방지", 1000, "기타", "general");
makeEffect({ editingId: "기존가접수" })(); assert.equal(saves, 2);
makeAdd()("작업 중 방지", 1000, "기타", "general");
makeEffect({ busy: true })(); assert.equal(saves, 2);
makeEffect()(); assert.equal(saves, 3);
const makeCapture = () => new Function("editing", "submit", "rememberAutoDraft", "selItem", "setStudio", "setSetupOpen", "return " + compile(parsed.declarations.get("capture")))(
  null, (status, done) => { assert.equal(status, "draft"); done({ id: "가상가접수", items }); },
  () => { remembered++; }, selected, next => { studio = next; }, () => { opened++; },
);
makeCapture()(false); assert.equal(opened, 1); assert.equal(remembered, 1);
makeCapture()(true); assert.equal(studio.itemId, selected); assert.equal(studio.autoShoot, true);
console.log("통과: 기존 수동 저장·불러오기·후보·촬영·고객창·풋스위치 원문 보존");
console.log("통과: 품목 추가로만 자동 저장 의도 생성, 연속 품목 유지·중복 방지·IME·다른 고객·기존 가접수·잠금 보호·촬영 연결");
const output = path.resolve("generated-artifacts/intake-auto-draft-check");
fs.mkdirSync(output, { recursive: true });
const seedFile = output + "/prepare-fixture.mjs";
await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `
import fs from"node:fs";
process.env.NODE_ENV="test";process.env.K99_TEST_DATA_DIR=${JSON.stringify(output + "/fixture-store")};
const store=await import("./artifacts/api-server/src/lib/k99-store");
const customer=store.readState().customers[0];
store.createOrder({customerId:customer.id,status:"draft",paymentMethod:"card",items:[{id:"fixture-initial-item",name:"가상 셔츠",category:"상의",quantity:1,price:15000,note:"",material:"면",color:"흰색"}]});
fs.writeFileSync(${JSON.stringify(output + "/workspace-fixture.json")},JSON.stringify(store.workspace()));
store.closeTestDatabase();fs.rmSync(${JSON.stringify(output + "/fixture-store")},{recursive:true,force:true});
` }, outfile: seedFile, bundle: true, format: "esm", platform: "node", logLevel: "silent",
  banner: { js: 'import{createRequire as makeRequire}from"node:module";const require=makeRequire(import.meta.url);' } });
execFileSync(process.execPath, [seedFile], { stdio: "inherit", timeout: 60000 });
const original = fs.readFileSync("artifacts/k99-v3/src/lib/intake-followup.browser-test.tsx", "utf8");
let fixture = original.slice(0, original.indexOf("if (inlineOnly) void"));
assert(fixture.includes("let failInlineCreate = true;"));
fixture = fixture.replace('const inlineOnly = new URLSearchParams(location.search).has("inline-intake");', "const inlineOnly = true;");
fixture = fixture.replace("let failInlineCreate = true;", "let failInlineCreate = false;");
fixture = fixture.replace("customersPreserved: customerSnapshot === JSON.stringify(fixture.customers)", "customersPreserved: JSON.parse(customerSnapshot).every((saved: any) => JSON.stringify(fixture.customers.find(c => c.id === saved.id)) === JSON.stringify(saved))");
const createCustomer = 'id: "inline-isolated-customer"';
fixture = fixture.replace(createCustomer, 'id: "inline-isolated-customer-" + fixture.customers.length');
fixture = fixture.replace('id: "inline-isolated-order"', 'id: "inline-isolated-order-" + fixture.orders.length');
fixture += `
const fixtureFetch = window.fetch;
window.open = () => null;
if (new URLSearchParams(location.search).has("fail-order")) {
  let failOrder = true;
  window.fetch = async (input, init) => {
    if (failOrder && (init?.method ?? "GET").toUpperCase() === "POST" && String(input).endsWith("/api/orders")) {
      failOrder = false; events.push({ method:"POST", path:"가상 주문 실패" }); showEvents();
      return json({ error:"격리 검사: 가접수 저장 실패" },503);
    }
    return fixtureFetch(input, init);
  };
}
(window as any).__autoDraftFixture = { fixture, events };
void (async () => {
  for (let n=0;n<180;n++) {
    const name=document.querySelector<HTMLInputElement>('[data-testid="input-customer-name"]');
    const phone=document.querySelector<HTMLInputElement>('[data-testid="input-customer-phone"]');
    if(name&&phone) {
      await document.fonts.ready;
      const sizes=[name,phone].map(input=>({field:input.dataset.testid,font:getComputedStyle(input).fontSize,height:input.getBoundingClientRect().height}));
      const passed=sizes.every(size=>size.font==="24px"&&size.height===56);
      console.log("고객 입력란 전용 스타일 검사",JSON.stringify({passed,sizes}));
      if(!passed) throw Error("이름·전화 입력란 크기 불일치");
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  throw Error("가상 접수 화면 표시 시간 초과");
})();
`;
await build({ stdin: { contents: fixture, resolveDir: path.resolve("artifacts/k99-v3/src/lib"), sourcefile: "intake-auto-draft.browser-test.tsx", loader: "tsx" },
  outfile: output + "/check.js", bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  tsconfig: "artifacts/k99-v3/tsconfig.json", define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "true" } });
const workspace = JSON.parse(fs.readFileSync(output + "/workspace-fixture.json", "utf8"));
workspace.customers.forEach((c, i) => { c.name = i < 2 ? ["가상수민", "가상수정"][i] : "검정고객" + i; c.phone = i < 2 ? ["010-0000-1111", "010-0000-2222"][i] : "0100000" + String(i + 1000).padStart(4, "0"); c.address = ""; c.note = ""; c.balance = 0; });
workspace.orders.forEach(o => { const c = workspace.customers.find(c => c.id === o.customerId); if (c) { o.customerName = c.name; o.customerPhone = c.phone; } o.photos = []; o.note = ""; });
fs.writeFileSync(output + "/workspace-fixture.json", JSON.stringify(workspace));
fs.writeFileSync(output + "/index.html", '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/src/index.css?direct"><link rel="stylesheet" href="./check.css"><title>고객 정보 자동 가접수 격리 검정</title><div id="root"></div><script type="module" src="./check.js"></script></html>');
console.log("가상 자료 브라우저 경로: /@fs" + output + "/index.html");
