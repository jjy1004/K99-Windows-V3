import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { collectHelpZipEntries, createHelpImageMiddleware, isHelpPng } from "../../lib/k99-core/help-images.mjs";

const dir = path.resolve("generated-artifacts/help-images-check/files");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const bundled = path.join(dir, "bundled"), external = path.join(dir, "external");
fs.mkdirSync(bundled);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWu0AAAAASUVORK5CYII=", "base64");
let checks = 0;
const check = (v, message) => { assert.ok(v, message); checks++; };
function call(handler, url, method = "GET") {
  const result = { status: 0, headers: {}, body: Buffer.alloc(0), next: false };
  handler({ url, method }, {
    writeHead(status, headers) { result.status = status; result.headers = headers; },
    end(body) { result.body = Buffer.from(body || ""); },
  }, () => { result.next = true; });
  return { ...result, json: () => JSON.parse(result.body.toString()) };
}
const handler = createHelpImageMiddleware({ root: bundled, externalRoot: external });
check(call(handler, "/help-images/index.json").json().images.length === 0, "빈 폴더 안내용 빈 목록");
for (const name of ["10_출고.png", "2_촬영.PNG", "01_접수.png"]) fs.writeFileSync(path.join(bundled, name), png);
fs.writeFileSync(path.join(bundled, "안내.txt"), "목록 제외");
fs.mkdirSync(path.join(bundled, "하위.png"));
const index = call(handler, "/help-images/index.json").json();
assert.deepEqual(index.images.map(x => x.name), ["01_접수.png", "2_촬영.PNG", "10_출고.png"]); checks++;
check(index.mode === "bundled" && index.folder === bundled, "외부 폴더 미존재 시 내장 리소스만 사용");
const image = call(handler, "/" + index.images[0].url);
check(image.status === 200 && image.body.equals(png), "PNG 원본 바이트 유지");
check(image.headers["Cache-Control"] === "no-store" && image.headers["Content-Type"] === "image/png", "교체 시 캐시 잔존 방지");
check(call(handler, "/" + index.images[0].url, "HEAD").body.length === 0, "이미지 HEAD 지원");
check(call(handler, "/help-images/index.json", "POST").status === 405, "쓰기 요청 차단");
check(call(handler, "/api/workspace").next, "다른 경로 처리에 개입하지 않음");
for (const name of ["../원본.db", "x\\y.png", ".숨김.png", "a:stream.png", "a.jpg", ""]) check(!isHelpPng(name), "비PNG·숨김·경로·대체 스트림 차단");
for (const tail of ["%2e%2e%2f원본.db", "%5c원본.png", "%ZZ.png", "원본.db", "a%3Ab.png"]) {
  check(call(handler, "/help-images/image/" + tail).status === 400, "파일명 우회 차단");
}
check(call(handler, "/help-images/image/없는.png").status === 404, "삭제된 이미지 안내");
fs.writeFileSync(path.join(bundled, "잘못된.png"), "PNG가 아닌 파일");
check(call(handler, "/help-images/image/" + encodeURIComponent("잘못된.png")).status === 415, "잘못된 PNG 형식 차단");
const oldUrl = index.images[0].url;
fs.writeFileSync(path.join(bundled, "01_접수.png"), Buffer.concat([png, Buffer.from([0])]));
check(call(handler, "/help-images/index.json").json().images[0].url !== oldUrl, "PNG 교체 시 버전 갱신");
fs.mkdirSync(external);
check(call(handler, "/help-images/index.json").json().images.length === 0, "외부 폴더가 비어도 삭제한 내장 이미지를 되살리지 않음");
fs.writeFileSync(path.join(external, "03_새안내.png"), png);
const local = call(handler, "/help-images/index.json").json();
check(local.mode === "local" && local.folder === external && local.images.length === 1, "실행 파일 옆 폴더 우선");
try {
  fs.symlinkSync(path.join(bundled, "01_접수.png"), path.join(external, "연결.png"));
  check(call(handler, "/help-images/index.json").json().images.length === 1, "연결 파일은 목록 제외");
  check(call(handler, "/help-images/image/" + encodeURIComponent("연결.png")).status === 403, "연결 파일 직접 접근 차단");
} catch (e) { if (e.code !== "EPERM") throw e; }
const scoped = createHelpImageMiddleware({ root: external, mode: "project", basePath: "/매장/" });
check(call(scoped, "/매장/help-images/index.json").json().images.length === 1, "미리보기 기본 경로 지원");
check(call(scoped, "/help-images/index.json").next, "다른 기본 경로 무간섭");
const before = fs.readFileSync(path.join(external, "03_새안내.png"));
call(handler, "/help-images/index.json"); call(handler, "/" + local.images[0].url); call(handler, "/help-images/index.json", "DELETE");
check(fs.readFileSync(path.join(external, "03_새안내.png")).equals(before), "조회·잘못된 메서드 후 원본 파일 보존");
fs.writeFileSync(path.join(external, "도움말-넣는-방법.txt"), "PNG를 넣으세요.");
fs.writeFileSync(path.join(external, "포함금지.csv"), "검사용 제외 표식");
const entries = collectHelpZipEntries(external);
check(Object.keys(entries).length === 2 && !!entries["도움말이미지/도움말-넣는-방법.txt"], "ZIP에는 PNG·지정 안내문만 수집");
check(Buffer.from(entries["도움말이미지/03_새안내.png"]).equals(before), "ZIP 대상 PNG 바이트 유지");
const { assetPath } = createRequire(import.meta.url)("./safe-files.cjs");
check(assetPath(dir, "public/help/01_접수.png") === path.join(dir, "public/help/01_접수.png"), "Windows 내장 리소스의 한글 PNG 이름 허용");
check(assetPath(dir, "public/help/도움말-넣는-방법.txt").startsWith(dir), "내장 안내문 포함");
for (const name of ["public/help/../고객.db", "public/help/원본.csv", "public/help/다른/이미지.png", "public/help/a:stream.png", "public/다른폴더/이미지.png"]) {
  assert.throws(() => assetPath(dir, name)); checks++;
}
const result = { passed: true, checks, realDatabaseAccess: false };
fs.writeFileSync(path.resolve("generated-artifacts/help-images-check/files-result.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
