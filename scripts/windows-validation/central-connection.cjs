const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const p = require("./auto-paths.cjs");
const { application } = require("./safe-files.cjs");

// 게시 정보와 익명 상태 조회로 확인한 V3 전용 운영 인증 서버. 비밀번호나 인증 토큰이 아니다.
const DEFAULT_CENTRAL_ORIGIN = "https://k-99-seumateu-jeobsu-v-3.replit.app";
function ensureCentralConnection(root, origin = DEFAULT_CENTRAL_ORIGIN) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/")
    throw Error("기본 중앙 인증 서버의 HTTPS 주소를 확인해 주세요.");
  p.ancestry(root); p.plain(root, true);
  const marker = path.join(root, ".k99-verification.json"); p.plain(marker);
  if (JSON.parse(fs.readFileSync(marker, "utf8")).application !== application)
    throw Error("프로그램 인증 설정의 소유 경로를 확인하지 못했습니다.");
  const folder = path.join(root, "user-access"), file = path.join(folder, "client.json");
  p.ancestry(folder);
  if (!fs.existsSync(folder)) fs.mkdirSync(folder, { mode: 0o700 });
  p.plain(folder, true);
  let previous, profile = { version: 1, centralUrl: "", rememberedPhone: "" };
  if (fs.existsSync(file)) {
    p.plain(file);
    previous = fs.readFileSync(file);
    try { profile = JSON.parse(previous.toString("utf8")); }
    catch { throw Error("기존 인증 설정을 읽지 못해 덮어쓰지 않았습니다."); }
    if (profile.version !== 1 || typeof profile.centralUrl !== "string" || typeof profile.rememberedPhone !== "string")
      throw Error("기존 인증 설정의 형식이 달라 덮어쓰지 않았습니다.");
    // 명시한 별도 중앙 주소와 기억 번호는 인터넷 연결 여부에 관계없이 그대로 유지한다.
    if (profile.centralUrl.trim()) return { changed: false, source: "existing" };
  }
  const temporary = path.join(folder, ".central-default-" + randomUUID());
  fs.writeFileSync(temporary, JSON.stringify({ ...profile, centralUrl: url.origin }), { flag: "wx", mode: 0o600 });
  try {
    if (previous) {
      p.plain(file);
      if (!fs.readFileSync(file).equals(previous)) throw Error("인증 설정이 변경되어 자동 연결을 보류했습니다.");
      fs.copyFileSync(file, file + ".before-default-" + randomUUID() + ".bak", fs.constants.COPYFILE_EXCL);
    } else if (fs.existsSync(file)) throw Error("다른 실행에서 인증 설정을 생성해 자동 연결을 보류했습니다.");
    fs.renameSync(temporary, file);
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  return { changed: true, source: "default", databaseOpened: false };
}
module.exports = { DEFAULT_CENTRAL_ORIGIN, ensureCentralConnection };
