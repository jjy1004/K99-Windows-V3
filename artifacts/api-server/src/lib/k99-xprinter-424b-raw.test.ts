import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { renderTagHtml } from "@workspace/k99-core/tags";
import {
  buildTsplBitmapPageFromPng,
  compute424bDotMetrics,
  PROTECTED_LEGACY_PRINTER_RE,
  shouldUseXprinter424bRawTransport,
  test424bRawPrint,
  WIN32_424B_RAW_SCRIPT,
  XPRINTER_424B_PRINTER,
  type RawTsplBatchJob,
  type RawTsplRunner,
} from "./k99-xprinter-424b-raw";
import { SILENT_TAG_SCRIPT } from "./k99-tag-silent-script";

const directory = path.resolve("generated-artifacts", `xprinter-424b-sim-${randomUUID()}`);
process.env.NODE_ENV = "test";
process.env.K99_TEST_DATA_DIR = directory;

const store = await import("./k99-store");
const { printAutoTagSilently } = await import("./k99-tag-silent");
const { autoTagFilePath } = await import("./k99-tags");

function crc(bytes: Buffer) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}
function chunk(name: string, bytes: Buffer) {
  const result = Buffer.alloc(bytes.length + 12);
  result.writeUInt32BE(bytes.length);
  result.write(name, 4);
  bytes.copy(result, 8);
  result.writeUInt32BE(crc(result.subarray(4, -4)), result.length - 4);
  return result;
}
/** 30×45mm(354×531) 테스트용 PNG 생성 — 페이지 번호별 고유 흑색 패턴 포함 */
function buildLabeledTagPng(markerRow: number) {
  const width = 354, height = 531;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6; // RGBA
  const stride = width * 4 + 1;
  const pixels = Buffer.alloc(stride * height, 255);
  for (let row = 0; row < height; row++) {
    pixels[row * stride] = 0; // filter 0
    if (row >= markerRow && row < markerRow + 12) {
      for (let x = 40; x < 160; x++) {
        const idx = row * stride + 1 + x * 4;
        pixels[idx] = 0;
        pixels[idx + 1] = 0;
        pixels[idx + 2] = 0;
        pixels[idx + 3] = 255;
      }
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function createAutoTagFixture(quantity: number) {
  const id = randomUUID();
  store.transaction(state => {
    const template = state.orders[0]!;
    const item = { ...template.items[0]!, id: randomUUID(), quantity };
    const order = { ...template, id: randomUUID(), number: `SIM-${Date.now()}-${Math.floor(Math.random() * 1000)}`, items: [item] };
    state.orders.push(order);
    const file = autoTagFilePath(id);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, renderTagHtml({ ...order, items: [item] }, state.settings));
    (state.autoTags ??= []).push({
      id,
      orderId: order.id,
      itemId: item.id,
      firstPhotoId: `sim-photo-${id}`,
      orderNumber: order.number,
      itemName: item.name,
      material: item.material,
      color: item.color,
      createdAt: new Date().toISOString(),
      autoRequestedAt: new Date().toISOString(),
    });
  });
  return id;
}

/** 가상 424B Win32 RAW 포트 시뮬레이터 (포트 열기/닫기 충돌·동시성·프레임 무결성 추적) */
function createVirtual424bPortSimulator() {
  let openCount = 0;
  let closeCount = 0;
  let activeHandles = 0;
  let maxConcurrentHandles = 0;
  const batches: { batchId: number; pageCount: number; frames: string[]; byteLengths: number[] }[] = [];
  let seq = 0;

  const runner: RawTsplRunner = async (job: RawTsplBatchJob) => {
    const batchId = ++seq;
    // OpenPrinter + StartDocPrinter("RAW")
    openCount++;
    activeHandles++;
    if (activeHandles > maxConcurrentHandles) maxConcurrentHandles = activeHandles;
    assert.equal(activeHandles, 1, "포트 열기/닫기 충돌 감지: 동시 핸들 점유 발생");
    try {
      const frames: string[] = [];
      const byteLengths: number[] = [];
      for (let i = 0; i < job.pageFiles.length; i++) {
        // 비동기 I/O 지연 시뮬레이션 (연속 전송·동시 요청 경합 검증)
        await new Promise(resolve => setTimeout(resolve, 10));
        const diskBytes = fs.readFileSync(job.pageFiles[i]!);
        assert.ok(diskBytes.equals(job.pageFrames[i]!), `페이지 ${i + 1} 디스크/메모리 프레임 불일치`);
        const text = diskBytes.toString("latin1");
        assert.ok(text.startsWith("SIZE 30 mm,45 mm\r\n"), `페이지 ${i + 1} SIZE 헤더 누락`);
        assert.ok(text.includes("\r\nCLS\r\n"), `페이지 ${i + 1} CLS 버퍼 초기화 누락`);
        assert.ok(text.endsWith("\r\nPRINT 1,1\r\n"), `페이지 ${i + 1} PRINT 1,1 종료 명령어 누락`);
        frames.push(text);
        byteLengths.push(diskBytes.length);
      }
      batches.push({ batchId, pageCount: job.pageFiles.length, frames, byteLengths });
      return {
        state: "submitted",
        message: `가상 424B RAW 세션 #${batchId}: ${job.pageFiles.length}장 순차 전송 완료`,
        queueName: job.queueName || XPRINTER_424B_PRINTER,
        pagesSent: job.pageFiles.length,
      };
    } finally {
      // EndDocPrinter + ClosePrinter
      activeHandles--;
      closeCount++;
    }
  };

  return {
    runner,
    stats: () => ({ openCount, closeCount, activeHandles, maxConcurrentHandles, batches }),
  };
}

try {
  // =========================================================================
  // 시나리오 1: 기존 정상 매장(434B / TSC / XP-TT374B) 0건 변경 보호 & RAW 미실행
  // =========================================================================
  {
    const png1 = buildLabeledTagPng(50);
    const page1 = `data:image/png;base64,${png1.toString("base64")}`;

    for (const legacyPrinter of ["TSC", "Xprinter XP-TT374B"] as const) {
      store.saveSettings({ ...store.readState().settings, labelPrinter: legacyPrinter });
      const before = structuredClone(store.readState());
      assert.equal(before.settings.xprinter424bAutoFallback, false, "자동 전환 기본 OFF 유지");
      assert.equal(shouldUseXprinter424bRawTransport(before.settings), false, `${legacyPrinter}: RAW/TSPL 진입 차단`);

      let spoolerCalls = 0;
      let rawCalls = 0;
      const tagId = createAutoTagFixture(1);
      const beforePrint = structuredClone(store.readState());

      const res = await printAutoTagSilently(
        tagId,
        { silent: true, pages: [page1] },
        {
          platform: "win32",
          run: async (script, input) => {
            spoolerCalls++;
            assert.equal(script, SILENT_TAG_SCRIPT);
            assert.equal((input as { printer: string }).printer, legacyPrinter);
            return JSON.stringify({ state: "submitted", message: `기존 정상 경로(${legacyPrinter}) 출력 성공` });
          },
          rawRunner: async () => {
            rawCalls++;
            throw new Error("기존 정상 매장에서 RAW/TSPL 코드가 실행되면 안 됩니다");
          },
        },
      );

      assert.equal(res.state, "submitted");
      assert.equal(spoolerCalls, 1, `${legacyPrinter}: 기존 Windows 스풀러 경로 1회 실행`);
      assert.equal(rawCalls, 0, `${legacyPrinter}: 신규 RAW/TSPL 코드 실행 0건`);
      assert.deepEqual(store.readState(), beforePrint, `${legacyPrinter}: 매장 설정·DB 변경 0건`);
    }

    // 기존 434B / 374B / TSC 큐 이름을 424B 테스트에 잘못 넣어도 차단되는지 확인
    const protectedRe = new RegExp(PROTECTED_LEGACY_PRINTER_RE, "i");
    for (const legacyQueue of ["Xprinter XP-TT434B", "XP-TT374B", "TSC TTP-244 Pro", "매장 434B 라벨"]) {
      assert.ok(protectedRe.test(legacyQueue), `보호 정규식 매칭: ${legacyQueue}`);
      const blocked = await test424bRawPrint(
        { queueName: legacyQueue, dpi: 203, scalePercent: 100, pages: 1 },
        store.readState().settings,
        {
          platform: "win32",
          rawRunner: async () => assert.fail(`보호 대상 큐(${legacyQueue})에 포트를 열면 안 됩니다`),
        },
      );
      assert.equal(blocked.state, "failed");
      assert.equal(blocked.pagesSent, 0);
    }
    console.log("[PASS] 시나리오 1: 기존 정상 매장(434B/TSC/374B) 변경 0건 & 신규 RAW/TSPL 미실행 검증 통과");
  }

  // =========================================================================
  // 시나리오 2: 424B 단건 테스트(1장) + '[이 방식으로 저장]' 후 재접수 시 모드 유지
  // =========================================================================
  {
    const png1 = buildLabeledTagPng(80);
    const page1 = `data:image/png;base64,${png1.toString("base64")}`;

    // 2-1. 424B 선택 직후(기본 windows-spooler, 자동 전환 OFF)에서 Windows 스풀러 실패 상황 재현
    store.saveSettings({
      ...store.readState().settings,
      labelPrinter: XPRINTER_424B_PRINTER,
      xprinter424bTransport: "windows-spooler",
      xprinter424bAutoFallback: false,
      xprinter424bDpi: 203,
      xprinter424bScalePercent: 100,
    });
    assert.equal(shouldUseXprinter424bRawTransport(store.readState().settings), false);

    let rawCallsDuringSpoolerFail = 0;
    const failedTagId = createAutoTagFixture(1);
    const spoolerFailRes = await printAutoTagSilently(
      failedTagId,
      { silent: true, pages: [page1] },
      {
        platform: "win32",
        run: async () => JSON.stringify({ state: "failed", message: "가상 Windows 스풀러 424B 드라이버 실패" }),
        rawRunner: async () => {
          rawCallsDuringSpoolerFail++;
          throw new Error("자동 전환 OFF 상태에서 RAW로 자동 전환되면 안 됩니다");
        },
      },
    );
    assert.equal(spoolerFailRes.state, "failed");
    assert.equal(rawCallsDuringSpoolerFail, 0, "자동 전환 OFF: 스풀러 실패 시에도 RAW 자동 실행 0건");

    // 2-2. 수동 버튼 '[424B 직접 전송(RAW/TSPL) 테스트(수동)]'으로 1장 출력 성공 (설정 자동 변경 없음)
    const sim = createVirtual424bPortSimulator();
    const settingsBeforeTest = structuredClone(store.readState().settings);
    const manualTestRes = await test424bRawPrint(
      { dpi: 203, scalePercent: 100, queueName: "Xprinter XP-424B", pages: 1 },
      store.readState().settings,
      { platform: "win32", rawRunner: sim.runner },
    );
    assert.equal(manualTestRes.state, "submitted");
    assert.equal(manualTestRes.pagesSent, 1);
    assert.equal(manualTestRes.dpi, 203);
    assert.equal(manualTestRes.scalePercent, 100);
    assert.deepEqual(store.readState().settings, settingsBeforeTest, "수동 테스트만으로 설정이 자동 저장되지 않음");
    assert.ok(sim.stats().batches[0]!.frames[0]!.includes("DPI:203 SCALE:100%"));
    assert.ok(sim.stats().batches[0]!.frames[0]!.includes("PAGE:1/1"));

    // 2-3. 424B(203 DPI) vs 434B(300 DPI) 전용 DPI/배율 도트 규격 분리 확인
    const m424 = compute424bDotMetrics(30, 45, 203, 100);
    const m434 = compute424bDotMetrics(30, 45, 300, 100);
    assert.equal(m424.canvasWidthDots, 240);
    assert.equal(m424.canvasHeightDots, 360);
    assert.equal(m424.widthBytes, 30);
    assert.equal(m434.canvasWidthDots, 354);
    assert.equal(m434.canvasHeightDots, 531);
    const converted = buildTsplBitmapPageFromPng(png1, { dpi: 203, scalePercent: 100 });
    assert.equal(converted.metrics.widthBytes, 30);
    assert.equal(converted.metrics.targetHeightDots, 360);

    // 2-4. 사용자가 '[이 방식(직접 전송)으로 저장]' 클릭 시뮬레이션 -> 재접수 시 직접 전송 유지 확인
    store.saveSettings({
      ...store.readState().settings,
      labelPrinter: XPRINTER_424B_PRINTER,
      xprinter424bTransport: "raw-tspl",
      xprinter424bAutoFallback: false,
      xprinter424bDpi: 203,
      xprinter424bScalePercent: 100,
      xprinter424bQueueName: "Xprinter XP-424B",
    });
    assert.equal(shouldUseXprinter424bRawTransport(store.readState().settings), true);

    let spoolerCallsAfterSave = 0;
    const nextOrderTagId = createAutoTagFixture(1);
    const nextOrderRes = await printAutoTagSilently(
      nextOrderTagId,
      { silent: true, pages: [page1] },
      {
        platform: "win32",
        run: async () => {
          spoolerCallsAfterSave++;
          throw new Error("직접 전송 저장 후에는 스풀러 경로로 가면 안 됩니다");
        },
        rawRunner: sim.runner,
      },
    );
    assert.equal(nextOrderRes.state, "submitted");
    assert.equal(spoolerCallsAfterSave, 0, "재접수 시 스풀러 호출 0건");
    assert.equal(sim.stats().batches.length, 2, "수동 테스트 1건 + 재접수 1건 = 총 2건 RAW 전송");
    console.log("[PASS] 시나리오 2: 424B 단건 수동 테스트(1장) + '[이 방식으로 저장]' 후 재접수 유지 검증 통과");
  }

  // =========================================================================
  // 시나리오 3: 424B 연속 인쇄 테스트(3~5장 연속 + 동시 배치 직렬화)
  // =========================================================================
  {
    const sim = createVirtual424bPortSimulator();
    // 5장 연속 인쇄 (각 장마다 다른 패턴의 30×45mm PNG 생성)
    const fivePages = [1, 2, 3, 4, 5].map(idx => `data:image/png;base64,${buildLabeledTagPng(idx * 40).toString("base64")}`);
    const tag5Id = createAutoTagFixture(5);

    const res5 = await printAutoTagSilently(
      tag5Id,
      { silent: true, pages: fivePages },
      { platform: "win32", rawRunner: sim.runner },
    );
    assert.equal(res5.state, "submitted");
    const s1 = sim.stats();
    assert.equal(s1.openCount, 1, "5장 연속 인쇄 시 포트 열기 1회(단일 세션)");
    assert.equal(s1.closeCount, 1, "5장 연속 인쇄 시 포트 닫기 1회(누수 없음)");
    assert.equal(s1.activeHandles, 0);
    assert.equal(s1.maxConcurrentHandles, 1);
    assert.equal(s1.batches[0]!.pageCount, 5, "5장 누락·중복 없이 모두 전송");
    // 5장의 프레임이 모두 서로 다른 비트맵 내용을 가지며 순서대로 전송됐는지 확인
    const uniqueFrames = new Set(s1.batches[0]!.frames);
    assert.equal(uniqueFrames.size, 5, "5장 각 페이지 고유 내용 유지(중복·엉킴 없음)");

    // 동시 연속 요청(3장 + 4장 동시 호출) 시 FIFO 직렬 큐가 포트 충돌을 원천 차단하는지 검증
    const threePages = [1, 2, 3].map(idx => `data:image/png;base64,${buildLabeledTagPng(idx * 55).toString("base64")}`);
    const fourPages = [1, 2, 3, 4].map(idx => `data:image/png;base64,${buildLabeledTagPng(idx * 45).toString("base64")}`);
    const tag3Id = createAutoTagFixture(3);
    const tag4Id = createAutoTagFixture(4);

    const [res3, res4] = await Promise.all([
      printAutoTagSilently(tag3Id, { silent: true, pages: threePages }, { platform: "win32", rawRunner: sim.runner }),
      printAutoTagSilently(tag4Id, { silent: true, pages: fourPages }, { platform: "win32", rawRunner: sim.runner }),
    ]);
    assert.equal(res3.state, "submitted");
    assert.equal(res4.state, "submitted");

    const s2 = sim.stats();
    assert.equal(s2.openCount, 3, "총 3개 배치(5장+3장+4장) = Open 3회");
    assert.equal(s2.closeCount, 3, "총 3개 배치 = Close 3회 (핸들 누수 0건)");
    assert.equal(s2.activeHandles, 0);
    assert.equal(s2.maxConcurrentHandles, 1, "동시 연속 요청 중에도 포트 동시 점유 최대 1 유지(충돌 0건)");
    assert.deepEqual(s2.batches.map(b => b.pageCount), [5, 3, 4], "전송 순서·매수(5→3→4, 총 12장) 정확히 일치");

    // Windows PowerShell RAW 스크립트 구조 안전성 확인 (단일 세션 + finally ClosePrinter + 기존 프린터 보호)
    assert.ok(WIN32_424B_RAW_SCRIPT.includes("OpenPrinter") && WIN32_424B_RAW_SCRIPT.includes('pDataType="RAW"'));
    assert.ok(WIN32_424B_RAW_SCRIPT.includes("EndDocPrinter") && WIN32_424B_RAW_SCRIPT.includes("ClosePrinter"));
    assert.ok(WIN32_424B_RAW_SCRIPT.includes(PROTECTED_LEGACY_PRINTER_RE));

    console.log("[PASS] 시나리오 3: 424B 연속 인쇄(5장 단일 세션 + 3장/4장 동시 요청 직렬화) 충돌·누락·중복·멈춤 0건 검증 통과");
  }
} finally {
  store.closeTestDatabase();
  fs.rmSync(directory, { recursive: true, force: true });
}
