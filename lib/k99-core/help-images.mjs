import fs from "node:fs";
import path from "node:path";

export const HELP_DIRECTORY_NAME = "도움말이미지";
const signature = Buffer.from("89504e470d0a1a0a", "hex");
const collator = new Intl.Collator("ko-KR", { numeric: true, sensitivity: "variant" });

export function isHelpPng(name) {
  return typeof name === "string" && name.length <= 240 && !name.startsWith(".")
    && !/[\\/<>:"|?*\u0000-\u001f]/.test(name) && /\.png$/i.test(name);
}

/** ZIP 바깥쪽에 배치할 도움말만 수집한다. 그 밖의 파일은 포함하지 않는다. */
export function collectHelpZipEntries(root) {
  const entries = {};
  for (const name of fs.readdirSync(root).filter(isHelpPng).sort(collator.compare)) {
    const filename = path.join(root, name), stat = fs.lstatSync(filename);
    if (stat.isFile() && !stat.isSymbolicLink()) entries[`${HELP_DIRECTORY_NAME}/${name}`] = new Uint8Array(fs.readFileSync(filename));
  }
  const readme = "도움말-넣는-방법.txt";
  entries[`${HELP_DIRECTORY_NAME}/${readme}`] = new Uint8Array(fs.readFileSync(path.join(root, readme)));
  return entries;
}

/** 도움말 전용 폴더만 읽는다. 디렉터리 생성·파일 저장·DB 접근은 하지 않는다. */
export function createHelpImageMiddleware({ root, externalRoot, mode = "bundled", basePath = "/" }) {
  const prefix = `${new URL(basePath, "http://localhost").pathname.replace(/\/?$/, "/")}help-images/`;
  const json = (req, res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(req.method === "HEAD" ? undefined : JSON.stringify(body));
  };
  return (req, res, next) => {
    let pathname;
    try { pathname = new URL(req.url || "/", "http://localhost").pathname; } catch { next(); return; }
    if (!pathname.startsWith(prefix)) { next(); return; }
    if (req.method !== "GET" && req.method !== "HEAD") {
      json(req, res, 405, { error: "도움말 이미지는 읽기만 가능합니다." }); return;
    }
    try {
      const external = !!externalRoot && fs.existsSync(externalRoot);
      const folder = path.resolve(external ? externalRoot : root);
      const exists = fs.existsSync(folder);
      if (exists) {
        const directory = fs.lstatSync(folder);
        if (!directory.isDirectory() || directory.isSymbolicLink()) {
          json(req, res, 403, { error: "도움말 전용 일반 폴더를 확인해 주세요." }); return;
        }
      }
      const tail = pathname.slice(prefix.length);
      if (tail === "index.json") {
        const images = (exists ? fs.readdirSync(folder) : []).filter(isHelpPng).sort(collator.compare)
          .flatMap(name => {
            try {
              const stat = fs.lstatSync(path.join(folder, name));
              return stat.isFile() && !stat.isSymbolicLink() ? [{
                name, title: name.replace(/\.png$/i, ""),
                url: `help-images/image/${encodeURIComponent(name)}?v=${stat.mtimeMs}-${stat.ctimeMs}-${stat.size}`,
              }] : [];
            } catch { return []; }
          });
        json(req, res, 200, { folder, mode: external ? "local" : mode, images }); return;
      }
      if (!tail.startsWith("image/")) { json(req, res, 404, { error: "도움말 항목을 찾을 수 없습니다." }); return; }
      let name;
      try { name = decodeURIComponent(tail.slice(6)); } catch {
        json(req, res, 400, { error: "도움말 파일 이름을 확인해 주세요." }); return;
      }
      if (!isHelpPng(name)) { json(req, res, 400, { error: "도움말 폴더의 PNG 파일만 열 수 있습니다." }); return; }
      const filename = path.join(folder, name);
      if (!exists || !fs.existsSync(filename)) { json(req, res, 404, { error: "이미지가 없습니다. 목록을 새로 불러와 주세요." }); return; }
      const stat = fs.lstatSync(filename);
      if (!stat.isFile() || stat.isSymbolicLink()) { json(req, res, 403, { error: "일반 PNG 파일만 열 수 있습니다." }); return; }
      if (stat.size > 64 * 1024 * 1024) { json(req, res, 413, { error: "이미지가 너무 큽니다. 64MB 이하 PNG 파일을 사용해 주세요." }); return; }
      const bytes = fs.readFileSync(filename);
      if (!bytes.subarray(0, 8).equals(signature)) { json(req, res, 415, { error: "올바른 PNG 이미지가 아닙니다. 파일을 확인해 주세요." }); return; }
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": bytes.length, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(req.method === "HEAD" ? undefined : bytes);
    } catch {
      json(req, res, 503, { error: "도움말 이미지를 읽지 못했습니다. 폴더 접근 권한과 파일을 확인해 주세요." });
    }
  };
}
