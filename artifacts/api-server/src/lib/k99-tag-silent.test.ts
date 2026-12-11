import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { renderTagHtml } from "@workspace/k99-core/tags";
import { SILENT_TAG_SCRIPT, INTERACTIVE_TAG_PORT, VIRTUAL_TAG_DRIVER, SUPPORTED_TAG_PRINTER } from "./k99-tag-silent-script";

const directory = path.resolve("generated-artifacts", `silent-tags-${randomUUID()}`);
process.env.NODE_ENV = "test";
process.env.K99_TEST_DATA_DIR = directory;
const store = await import("./k99-store");
const { printAutoTagSilently } = await import("./k99-tag-silent");
const { autoTagFilePath } = await import("./k99-tags");
function crc(bytes: Buffer) {
  let value = 0xffffffff;
  for (const byte of bytes) { value ^= byte; for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0); }
  return (value ^ 0xffffffff) >>> 0;
}
function chunk(name: string, bytes: Buffer) {
  const result = Buffer.alloc(bytes.length + 12);
  result.writeUInt32BE(bytes.length); result.write(name, 4); bytes.copy(result, 8);
  result.writeUInt32BE(crc(result.subarray(4, -4)), result.length - 4);
  return result;
}
function buildTagPng(height: number) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(354); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  const pixels = Buffer.alloc((354 * 4 + 1) * height, 255);
  for (let row = 0; row < height; row++) pixels[row * (354 * 4 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}
const png = buildTagPng(709);
const page = `data:image/png;base64,${png.toString("base64")}`;
const png45 = buildTagPng(531);
const page45 = `data:image/png;base64,${png45.toString("base64")}`;
const pageInvalidHeight = `data:image/png;base64,${buildTagPng(530).toString("base64")}`;
function tag(quantity = 1) {
  const id = randomUUID();
  store.transaction(state => {
    const template = state.orders[0]!;
    const item = { ...template.items[0]!, id: randomUUID(), quantity };
    const order = { ...template, id: randomUUID(), items: [item] };
    state.orders.push(order);
    const file = autoTagFilePath(id);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, renderTagHtml({ ...order, items: [item] }, state.settings));
    (state.autoTags ??= []).push({ id, orderId: order.id, itemId: item.id, firstPhotoId: "합성-첫-사진",
      orderNumber: order.number, itemName: item.name, material: item.material, color: item.color,
      createdAt: new Date().toISOString(), autoRequestedAt: new Date().toISOString() });
  });
  return id;
}
try {
  const first = tag(2);
  const before = structuredClone(store.readState());
  const originalDocument = fs.readFileSync(autoTagFilePath(first), "utf8");
  let calls = 0, files: string[] = [];
  const run = async (script: string, input: unknown) => {
    calls++;
    assert.equal(script, SILENT_TAG_SCRIPT);
    const job = input as { silent: boolean; printer: string; pages: string[] };
    assert.equal(job.silent, true); assert.equal(job.printer, "TSC");
    files = job.pages;
    assert.equal(files.length, 2);
    assert.ok(files.every(file => fs.readFileSync(file).equals(png)));
    return JSON.stringify({ state: "submitted", message: "합성 인쇄 대기열 전달" });
  };
  assert.equal((await printAutoTagSilently(first, { silent: true, pages: [page, page] }, { platform: "win32", run })).state, "submitted");
  assert.deepEqual(store.readState(), before, "무인 출력은 기존 업무 DB·발행 기록을 쓰지 않는다");
  assert.equal(fs.readFileSync(autoTagFilePath(first), "utf8"), originalDocument);
  assert.ok(files.every(file => !fs.existsSync(file)), "임시 태그 이미지는 출력 요청 후 정리");
  assert.equal((await printAutoTagSilently(first, { silent: true, pages: [page, page] }, { platform: "win32", run })).state, "already-submitted");
  assert.equal(calls, 1, "이미 전달한 태그는 중복 인쇄하지 않는다");
  const second = tag();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const pending = printAutoTagSilently(second, { silent: true, pages: [page] }, { platform: "win32", run: async () => { await gate; return '{"state":"submitted","message":"합성 동시 요청"}'; } });
  const duplicate = await printAutoTagSilently(second, { silent: true, pages: [page] }, { platform: "win32", run: async () => assert.fail("동시 중복 출력 금지") });
  assert.equal(duplicate.state, "uncertain"); release(); await pending;
  const malformed = tag();
  assert.equal((await printAutoTagSilently(malformed, { silent: true, pages: [page] }, { platform: "win32", run: async () => "잘못된 응답" })).state, "uncertain");
  assert.equal((await printAutoTagSilently(malformed, { silent: true, pages: [page] }, { platform: "win32", run: async () => assert.fail("불명확한 요청 재전송 금지") })).state, "uncertain");
  const missingPrinter = tag();
  assert.equal((await printAutoTagSilently(missingPrinter, { silent: true, pages: [page] }, { platform: "win32", run: async () => '{"state":"not-installed","message":"합성 프린터 미등록"}' })).state, "not-installed");
  assert.equal((await printAutoTagSilently(first, { silent: true, pages: [page] }, { platform: "linux", run })).state, "local-required");
  const invalid = tag();
  await assert.rejects(printAutoTagSilently(invalid, { silent: true, pages: [] }, { platform: "win32", run }));
  await assert.rejects(printAutoTagSilently(invalid, { silent: true, pages: ["data:image/png;base64,AA=="] }, { platform: "win32", run }));
  await assert.rejects(printAutoTagSilently(invalid, { silent: true, pages: [pageInvalidHeight] }, { platform: "win32", run }));
  assert.equal(calls, 1, "잘못된 이미지와 클라우드는 장비를 호출하지 않는다");
  const tag45 = tag();
  let called45 = 0;
  assert.equal((await printAutoTagSilently(tag45, { silent: true, pages: [page45] }, {
    platform: "win32",
    run: async (script, input) => {
      called45++;
      assert.equal(script, SILENT_TAG_SCRIPT);
      const job = input as { silent: boolean; printer: string; pages: string[] };
      assert.equal(job.pages.length, 1);
      assert.ok(fs.readFileSync(job.pages[0]!).equals(png45));
      return '{"state":"submitted","message":"30x45mm 자동 태그 출력 전달"}';
    },
  })).state, "submitted");
  assert.equal(called45, 1, "30×45mm(354×531) 자동 태그 이미지가 프린터 실행 단계까지 전달");
  for (const printer of ["Xprinter XP-TT374B", "TSC", ""]) {
    // 구버전 빈 설정도 기존 업무 DB와 분리된 시험 DB에서만 재현한다.
    store.transaction(state => { Object.assign(state.settings, { labelPrinter: printer }); });
    const selected = tag(), saved = structuredClone(store.readState());
    const result = await printAutoTagSilently(selected, { silent: true, pages: [page] }, {
      platform: "win32", run: async (_script, input) => {
        assert.equal((input as { printer: string }).printer, printer);
        return '{"state":"failed","message":"합성 프린터 연결 확인"}';
      },
    });
    assert.equal(result.state, "failed");
    assert.deepEqual(store.readState(), saved, "프린터 자동 탐색은 매장 설정·업무 DB를 변경하지 않는다");
    const marker = JSON.parse(fs.readFileSync(autoTagFilePath(selected).replace(/\.html$/, ".silent-print.json"), "utf8"));
    assert.equal(marker.message, "합성 프린터 연결 확인", "오류 상세는 별도 출력 기록에만 남긴다");
  }
  assert.ok(SILENT_TAG_SCRIPT.includes("StandardPrintController") && SILENT_TAG_SCRIPT.includes("$document.Print()"));
  assert.ok(!/ShowDialog|window\.print|SetDefaultPrinter|SendKeys/.test(SILENT_TAG_SCRIPT));
  const interactivePort = new RegExp(INTERACTIVE_TAG_PORT, "i");
  for (const port of ["FILE:", "PORTPROMPT:", "PROMPT:", "XPSPort:", "NUL:", "SHRFAX:", "USB001, FILE:"])
    assert.ok(interactivePort.test(port), `창을 열거나 실물 출력하지 않는 포트 차단: ${port}`);
  for (const port of ["USB001", "USB002", "WSD-라벨프린터", "IP_192.168.0.50", "\\\\매장PC\\라벨", "USB001,USB002"])
    assert.ok(!interactivePort.test(port), `실제 장치 포트 유지: ${port}`);
  const virtualDriver = new RegExp(VIRTUAL_TAG_DRIVER, "i");
  for (const driver of ["Microsoft Print To PDF", "Microsoft XPS Document Writer", "OneNote", "Fax", "PDFCreator"])
    assert.ok(virtualDriver.test(driver));
  for (const driver of ["Xprinter XP-TT374B", "TSC TTP-244 Pro"]) assert.ok(!virtualDriver.test(driver));
  const supported = new RegExp(SUPPORTED_TAG_PRINTER, "i");
  for (const name of ["Xprinter", "XPRINTER USB", "XP-TT374B", "TSC_TE200", "TSC TE244", "매장 TSC (복사 1)", "TTP-244 Pro", "TDP-225", "DA210"])
    assert.ok(supported.test(name), `브랜드·설치 이름 변형 인식: ${name}`);
  assert.ok(SILENT_TAG_SCRIPT.includes("add_QueryPageSettings") && SILENT_TAG_SCRIPT.includes("K99 30mm x 45mm"), "Xprinter·TSC 공통 30×45mm 용지 크기 고정");
  for (const name of ["HP LaserJet", "Brother", "Microsoft Print To PDF"])
    assert.ok(!supported.test(name), `다른 종류의 프린터는 자동 탐색에서 제외: ${name}`);
  assert.ok(SILENT_TAG_SCRIPT.indexOf("$exact.Count -eq 1") < SILENT_TAG_SCRIPT.indexOf("$candidates=@"), "설정한 정확한 장치 이름 우선");
  assert.ok(SILENT_TAG_SCRIPT.includes("-imatch $preferred") && SILENT_TAG_SCRIPT.includes("$candidates.Count -gt 1") && SILENT_TAG_SCRIPT.includes("$printer=$candidates[0].Name"), "선택 브랜드 내 단일 적격 장치만 탐색하고 여러 대면 임의 선택 금지");
  assert.ok(SILENT_TAG_SCRIPT.includes("$_.PortName -inotmatch") && SILENT_TAG_SCRIPT.includes("$_.DriverName -inotmatch"), "자동 탐색 후보에서도 파일 포트·가상 드라이버 차단");
  assert.ok(SILENT_TAG_SCRIPT.indexOf("$status.PortName -imatch") < SILENT_TAG_SCRIPT.indexOf("$document=New-Object"), "창을 열 수 있는 프린터는 출력 시작 전 차단");
  const partial = tag(3), snapshot = store.readState(), assigned = snapshot.autoTags!.find(value => value.id === partial)!;
  const partialOrder = snapshot.orders.find(value => value.id === assigned.orderId)!;
  const { issueTagUnits, tagIssueUnits } = await import("./k99-tag-issues");
  await issueTagUnits(store.dataRoot, snapshot, partialOrder, assigned.itemId, [1], "사진 없는 발행", "격리 합성 문서",
    async () => ({ state: "submitted", message: "가상 첫 장 전달" }));
  let partialCalls = 0;
  const remaining = await printAutoTagSilently(partial, { silent: true, pages: [page, page, page] }, { platform: "win32", run: async (_script, input) => {
    partialCalls++;
    assert.deepEqual((input as { pages: string[] }).pages.map(file => path.basename(file)), ["2.png", "3.png"], "사진 없는 경로에서 발행한 1번을 실제 촬영 출력에서 제외");
    return '{"state":"submitted","message":"남은 두 장 가상 전달"}';
  } });
  assert.equal(remaining.state, "submitted");
  assert.equal(partialCalls, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(autoTagFilePath(partial).replace(/\.html$/, ".silent-print.json"), "utf8")).units, [2, 3]);
  assert.ok(tagIssueUnits(store.dataRoot, store.readState(), partialOrder).every(unit => unit.state === "submitted"));
  console.log("통과: 태그 전용 무인 요청·PNG 규격·매수·기존 DB/문서 보존·중복/동시 요청 차단·불명확한 결과 재출력 금지·임시 파일 정리·클라우드 차단");
} finally {
  store.closeTestDatabase();
  fs.rmSync(directory, { recursive: true, force: true });
}
