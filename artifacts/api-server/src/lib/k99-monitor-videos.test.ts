import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { monitorVideoPaths, videoBaseName, selectMonitorVideos, monitorVideoLibrary, resolveMonitorVideoFile, scanVideoDirectory, type VideoFile } from "./k99-monitor-videos";
import { videoPathExists, prepareAndOpenVideoFolder } from "./k99-monitor-video-folders";

let checks = 0;
function check(name: string, test: () => void) { test(); checks++; console.log(`확인 ${checks}: ${name}`); }
const file = (name: string, folder: "individual" | "promo" = "individual"): VideoFile => ({ name, folder, path: `D:\\K99\\03_모니터영상\\${folder}\\${name}`, size: 100, mtime: 1700000000000 });
check("매장 D 드라이브 존재 시 D 기준, 부재 시 C 기준", () => {
  assert.equal(monitorVideoPaths("win32", () => true).root, "D:\\K99\\03_모니터영상");
  assert.equal(monitorVideoPaths("win32", () => false, "").root, "C:\\K99\\03_모니터영상");
  assert.equal(monitorVideoPaths("linux", () => false).root, "D:\\K99\\03_모니터영상");
  assert.throws(() => monitorVideoPaths("win32", () => { throw Error("접근 오류"); }), /접근 오류/);
});
check("확장자 유무·대소문자·중복 확장자와 무관한 기본 이름", () => {
  for (const n of ["01_세탁 가격 안내", "01_세탁 가격 안내.mp4", "01_세탁 가격 안내.MP4", "01_세탁 가격 안내.mp4.mp4"])
    assert.equal(videoBaseName(n), "01_세탁 가격 안내");
});
check("기본 다섯 제목·V2 키·기존 V3 키 매핑", () => {
  const { slots } = selectMonitorVideos([]);
  assert.deepEqual(slots.map(s => [s.number, s.title, s.key, s.legacyKey]), [
    [1, "세탁 가격 안내", "value", "pricing"], [2, "세탁 안내", "process", "laundry"],
    [3, "드라이세탁 안내", "water", "dry"], [4, "프리미엄 운동화", "sneakers", "sneakers"], [5, "대기 홍보 영상", "promo", "waiting"],
  ]);
  assert.ok(slots.every(s => s.source === "default" && s.url === null));
});
check("1~4번 개별 파일을 번호별로 인식하고 번호·확장자를 뺀 제목 표시", () => {
  const { slots } = selectMonitorVideos([file("01_세탁 가격 안내.mp4"), file("02_우리 매장 세탁과정"), file("03_드라이 복원.MP4"), file("04_새 운동화.mp4")]);
  assert.deepEqual(slots.slice(0, 4).map(s => s.title), ["세탁 가격 안내", "우리 매장 세탁과정", "드라이 복원", "새 운동화"]);
  assert.ok(slots.slice(0, 4).every(s => s.source === "replacement" && /^\/api\/videos\/files\/[1-4]\/[a-f0-9]{16}\.mp4$/.test(s.url!)));
});
check("없는 번호·삭제한 번호만 원래 기본값 복귀", () => {
  const a = selectMonitorVideos([file("02_교체 영상.mp4")]);
  assert.equal(a.slots[1]?.source, "replacement"); assert.equal(a.slots[0]?.source, "default");
  const b = selectMonitorVideos([]);
  assert.equal(b.slots[1]?.title, "세탁 안내"); assert.equal(b.slots[1]?.source, "default");
});
check("같은 번호 중복 시 임의 영상 대신 경고·기본값", () => {
  const { slots, entries } = selectMonitorVideos([file("02_첫 영상"), file("02_두 번째.mp4")]);
  assert.equal(slots[1]?.url, null); assert.equal(slots[1]?.source, "default");
  assert.ok(slots[1]?.warning.includes("2개")); assert.ok(entries.every(f => !f.selected));
});
check("1~4번 폴더와 홍보 폴더를 혼동하지 않음", () => {
  const { slots, entries } = selectMonitorVideos([file("01_잘못 둔 안내.mp4", "promo"), file("05_매장 홍보.MP4", "promo"), file("이름만 있는 안내.mp4")]);
  assert.equal(slots[0]?.source, "default"); assert.equal(slots[4]?.title, "매장 홍보");
  assert.ok(entries[0]?.warning.includes("옮겨")); assert.ok(entries[2]?.warning.includes("형식"));
});
check("홍보 다중 파일 선택 순서 명시·안내 폴더 파일은 제외", () => {
  const { slots, selected } = selectMonitorVideos([file("홍보2.mp4", "promo"), file("홍보1", "promo"), file("01_개별 안내.mp4")]);
  assert.equal(selected.get(5)?.name, "홍보1"); assert.ok(slots[4]?.warning.includes("2개"));
});
check("05_제목을 이전 홍보 파일보다 우선하고 제목·확장자를 분리", () => {
  const { slots, selected } = selectMonitorVideos([file("00_기존 홍보.mp4", "promo"), file("05_새 대기 안내.MP4", "promo")]);
  assert.equal(selected.get(5)?.name, "05_새 대기 안내.MP4");
  assert.equal(slots[4]?.title, "새 대기 안내");
  assert.ok(slots[4]?.warning.includes("05_제목"));
});
check("원본 교체 시 파일 크기·수정 시각이 영상 버전에 반영", () => {
  const first = file("02_안내.mp4");
  const a = selectMonitorVideos([first]).slots[1]!.url;
  const b = selectMonitorVideos([{ ...first, mtime: first.mtime + 1 }]).slots[1]!.url;
  assert.notEqual(a, b);
});
if (process.platform !== "win32") check("클라우드는 로컬 연결로 가장하지 않으며 파일 재생은 명시적 거절", () => {
  const result = monitorVideoLibrary(true);
  assert.equal(result.local, false); assert.equal(result.files.length, 0); assert.equal(result.slots.length, 5);
  assert.ok(result.message.includes("로컬 앱"));
  assert.throws(() => resolveMonitorVideoFile(1, "0".repeat(16)), /로컬 영상/);
});
check("경로 C 우선 선택: 빈 D:\\K99\\03_모니터영상보다 실제 영상이 있는 C:\\K99\\03_모니터영상 우선", () => {
  const exists = (p: string) => p === "D:\\K99\\03_모니터영상" || p === "C:\\K99\\03_모니터영상";
  const hasFiles = (p: string) => p === "C:\\K99\\03_모니터영상";
  const resolved = monitorVideoPaths("win32", exists, "", undefined, hasFiles);
  assert.equal(resolved.root, "C:\\K99\\03_모니터영상");
  assert.equal(resolved.individualPath, "C:\\K99\\03_모니터영상\\개별안내영상");
});
check("경로 A: 설정된 archiveRoot 하위 03_모니터영상에 실제 파일이 있으면 정확히 선택", () => {
  const archive = "E:\\매장자료";
  const target = "E:\\매장자료\\03_모니터영상";
  const resolved = monitorVideoPaths("win32", p => p === target, "", archive, p => p === target);
  assert.equal(resolved.root, target);
});
check("500 방지: videoPathExists는 존재하지 않거나 접근 불가한 경로에서 예외 대신 false 반환", () => {
  assert.equal(videoPathExists("/nonexistent/k99-video-path-check"), false);
});
check("경로 B: USB 복사 중 잠금 파일(EBUSY)·임시파일(.tmp/.part)·빈 파일이 있어도 나머지 정상 파일 100% 반영", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "k99-video-scan-"));
  const indDir = path.join(tmpRoot, "개별안내영상");
  fs.mkdirSync(indDir, { recursive: true });
  try {
    fs.writeFileSync(path.join(indDir, "01_가격안내"), Buffer.from("mp4-no-ext"));
    fs.writeFileSync(path.join(indDir, "02_복사중잠김.mp4"), Buffer.from("locked"));
    fs.writeFileSync(path.join(indDir, "03_부분파일.mp4.part"), Buffer.from("partial"));
    fs.writeFileSync(path.join(indDir, "04_빈파일.mp4"), Buffer.alloc(0));
    const warnings: string[] = [];
    const scanned = scanVideoDirectory(indDir, tmpRoot, "individual", warnings, {
      openSync: (p, flags) => {
        if (String(p).includes("02_복사중잠김")) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
        return fs.openSync(p, flags);
      },
    });
    assert.equal(scanned.length, 1);
    assert.equal(scanned[0]!.name, "01_가격안내");
    assert.ok(warnings.some(w => w.includes("02_복사중잠김") && w.includes("USB 복사 중")));
    assert.ok(warnings.some(w => w.includes("04_빈파일") && w.includes("빈 파일")));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
check("자유제목 01_~04_ 변형(확장자 미부여·하이픈·괄호·공백없음) 및 10번대 오인식 차단", () => {
  const { slots } = selectMonitorVideos([
    file("01가격표"),
    file("02-세탁과정"),
    file("03)드라이클리닝.mp4"),
    file("04번_명품운동화"),
    file("10_제외대상.mp4"),
  ]);
  assert.deepEqual(slots.slice(0, 4).map(s => s.title), ["가격표", "세탁과정", "드라이클리닝", "명품운동화"]);
  assert.ok(slots.slice(0, 4).every(s => s.source === "replacement"));
});
await (async () => {
  let launched = "";
  const opened = await prepareAndOpenVideoFolder(
    "individual",
    { root: "D:\\K99\\03_모니터영상", individualPath: "D:\\K99\\03_모니터영상\\개별안내영상", promoPath: "D:\\K99\\03_모니터영상" },
    {
      mkdir: (target) => { if (String(target).startsWith("D:\\")) throw new Error("D drive readonly"); },
      realpath: (p) => String(p),
      launch: async (target) => { launched = target; },
    },
    ["C:\\K99\\03_모니터영상"],
  );
  assert.equal(opened, "C:\\K99\\03_모니터영상\\개별안내영상");
  assert.equal(launched, "C:\\K99\\03_모니터영상\\개별안내영상");
  checks++;
  console.log(`확인 ${checks}: 폴더 열기 D 드라이브 쓰기 불가 시 C:\\K99\\03_모니터영상 폴백으로 500 방지`);
})();
console.log(`영상 목록 검증 ${checks}개 통과 · 실제 영상 파일 생성 없음`);
