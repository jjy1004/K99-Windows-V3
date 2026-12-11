import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { PrintSilentItemTagBody } from "@workspace/api-zod";
import { SILENT_TAG_SCRIPT } from "./k99-tag-silent-script";
import { tagPng } from "./__tests__/tag-png";

const directory = path.resolve("generated-artifacts", `item-tag-silent-${randomUUID()}`);
process.env.NODE_ENV = "test";
process.env.K99_TEST_DATA_DIR = directory;
const store = await import("./k99-store");
const { printItemTagSilently } = await import("./k99-item-tag-silent");
const { printAutoTagSilently } = await import("./k99-tag-silent");
// 완전한 합성 PNG를 사용하며 실제 Windows 호출은 모두 대역 함수로 차단한다.
const png = tagPng();
const page = `data:image/png;base64,${png.toString("base64")}`;
const stamp = (item: { id: string; name: string; quantity: number; material?: string; color?: string }) =>
  JSON.stringify([item.id, item.name, item.quantity, item.material ?? "", item.color ?? ""]);
const fixture = () => {
  const id = randomUUID(), itemId = randomUUID();
  store.transaction(state => {
    const source = state.orders[0]!;
    state.orders.push({ ...structuredClone(source), id, status: "draft", archivedAt: undefined, inspectionErrorAt: undefined,
      photos: [], items: [{ ...source.items[0]!, id: itemId, name: "격리 검사용 의류", quantity: 3, material: "면", color: "파랑" }] });
    Object.assign(state.settings, { tagEnabled: true, laundryTagMode: "label", labelPrinter: "TSC" });
  });
  const item = store.readState().orders.find(order => order.id === id)!.items[0]!;
  return { id, itemId, input: { silent: true as const, pages: [page], itemStamp: stamp(item) } };
};
let calls = 0;
const submitted = async (script: string, input: unknown) => {
  calls++;
  assert.equal(script, SILENT_TAG_SCRIPT);
  const job = input as { silent: boolean; printer: string; pages: string[] };
  assert.equal(job.silent, true); assert.equal(job.printer, "TSC");
  assert.equal(job.pages.length, 1, "수량 3점이어도 선택 품목은 1장");
  assert.ok(fs.readFileSync(job.pages[0]!).equals(png));
  return '{"state":"submitted","message":"격리 대기열 전달 성공"}';
};
try {
  const first = fixture(), before = structuredClone(store.readState());
  assert.equal((await printItemTagSilently(first.id, first.itemId, first.input, { platform: "win32", run: submitted })).state, "submitted");
  assert.deepEqual(store.readState(), before, "고객·장부·잔액·사진·첫 촬영 기록·설정을 변경하지 않음");
  assert.equal((await printItemTagSilently(first.id, first.itemId, first.input, { platform: "win32", run: submitted })).state, "already-submitted");
  assert.equal(calls, 1, "응답 유실·재실행·반복 요청에서 중복 출력하지 않음");
  const files = fs.readdirSync(path.join(directory, "tag-documents", "item-tags"));
  assert.equal(files.filter(file => file.endsWith(".job.json")).length, 1);
  const document = files.find(file => file.endsWith(".html"))!;
  const html = fs.readFileSync(path.join(directory, "tag-documents", "item-tags", document), "utf8");
  assert.equal((html.match(/<section class="t">/g) ?? []).length, 1);
  assert.ok(!files.some(file => file.endsWith(".lock")), "완료 후 잠금 파일 해제");
  await assert.rejects(printAutoTagSilently(document.replace(/\.html$/, ""), first.input, { platform: "win32", run: submitted }),
    /첫 촬영/, "기존 촬영 API는 사진 없는 기록을 여전히 거절");

  const concurrent = fixture();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const waiting = printItemTagSilently(concurrent.id, concurrent.itemId, concurrent.input, {
    platform: "win32", run: async (...args) => { await gate; return submitted(...args); },
  });
  assert.equal((await printItemTagSilently(concurrent.id, concurrent.itemId, concurrent.input, { platform: "win32", run: submitted })).state, "uncertain");
  release(); await waiting;
  assert.equal(calls, 2, "동시 요청에서도 품목당 한 번만 출력");

  const failed = fixture();
  for (const state of ["not-installed", "failed"] as const) {
    assert.equal((await printItemTagSilently(failed.id, failed.itemId, failed.input, {
      platform: "win32", run: async () => JSON.stringify({ state, message: "격리 출력 시작 전 실패" }),
    })).state, state);
  }
  assert.equal((await printItemTagSilently(failed.id, failed.itemId, failed.input, { platform: "win32", run: submitted })).state, "submitted",
    "출력 시작 전 실패가 명확한 경우에만 재시도 허용");
  const uncertain = fixture();
  assert.equal((await printItemTagSilently(uncertain.id, uncertain.itemId, uncertain.input, {
    platform: "win32", run: async () => { throw new Error("격리 응답 유실"); },
  })).state, "uncertain");
  assert.equal((await printItemTagSilently(uncertain.id, uncertain.itemId, uncertain.input, {
    platform: "win32", run: async () => assert.fail("불명확한 출력 재전송 금지"),
  })).state, "uncertain");
  const invalid = fixture(), invalidBefore = structuredClone(store.readState());
  await assert.rejects(printItemTagSilently(invalid.id, invalid.itemId, { ...invalid.input, itemStamp: "이전 품목" }, { platform: "win32", run: submitted }));
  await assert.rejects(printItemTagSilently(invalid.id, invalid.itemId, { ...invalid.input, pages: [page, page] }, { platform: "win32", run: submitted }));
  await assert.rejects(printItemTagSilently(invalid.id, invalid.itemId, { ...invalid.input, pages: ["잘못된 이미지"] }, { platform: "win32", run: submitted }));
  assert.deepEqual(store.readState(), invalidBefore);
  assert.equal((await printItemTagSilently(invalid.id, invalid.itemId, invalid.input, {
    platform: "linux", run: async () => assert.fail("클라우드 장비 호출 금지"),
  })).state, "local-required");
  for (const mode of ["manual", "none"] as const) {
    store.transaction(state => { state.settings.laundryTagMode = mode; });
    await assert.rejects(printItemTagSilently(invalid.id, invalid.itemId, invalid.input, { platform: "win32", run: submitted }));
  }
  store.transaction(state => { state.settings.laundryTagMode = "label"; state.settings.tagEnabled = false; });
  await assert.rejects(printItemTagSilently(invalid.id, invalid.itemId, invalid.input, { platform: "win32", run: submitted }));
  store.transaction(state => { Object.assign(state.settings, { tagEnabled: true, labelPrinter: "" }); });
  await assert.rejects(printItemTagSilently(invalid.id, invalid.itemId, invalid.input, { platform: "win32", run: submitted }), /02 라벨프린터/);
  assert.equal(PrintSilentItemTagBody.safeParse(first.input).success, true);
  for (const body of [{ ...first.input, silent: false }, { ...first.input, pages: [] }, { ...first.input, pages: [page, page] }])
    assert.equal(PrintSilentItemTagBody.safeParse(body).success, false);
  const tag45Fixture = fixture();
  const png45 = tagPng(531);
  const page45 = `data:image/png;base64,${png45.toString("base64")}`;
  let called45 = 0;
  assert.equal((await printItemTagSilently(tag45Fixture.id, tag45Fixture.itemId, { ...tag45Fixture.input, pages: [page45] }, {
    platform: "win32",
    run: async (script, input) => {
      called45++;
      assert.equal(script, SILENT_TAG_SCRIPT);
      const job = input as { silent: boolean; printer: string; pages: string[] };
      assert.equal(job.pages.length, 1);
      assert.ok(fs.readFileSync(job.pages[0]!).equals(png45));
      return '{"state":"submitted","message":"30x45mm 품목별 태그 전달 성공"}';
    },
  })).state, "submitted");
  assert.equal(called45, 1, "30×45mm(354×531) 수동 품목별 태그 이미지가 프린터 실행 단계까지 전달");
  await assert.rejects(printItemTagSilently(tag45Fixture.id, tag45Fixture.itemId,
    { ...tag45Fixture.input, unitIndex: 2, pages: [`data:image/png;base64,${tagPng(530).toString("base64")}`] },
    { platform: "win32", run: submitted }));
  process.stdout.write("통과: 사진 없는 품목별 1장·공통 Windows 경로·중복/동시/불명확 재출력 방지·명확한 실패 재시도·설정/자료/첫 촬영 경로 보존\n");
} finally {
  store.closeTestDatabase();
  fs.rmSync(directory, { recursive: true, force: true });
}
