// Windows CI 전용. 업무 서버·DB 모듈은 가져오지 않는 합성 업데이트 왕복 검사다.
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { Readable } = require("node:stream");
const p = require("./auto-paths.cjs");
const { createAutoController } = require("./auto-control.cjs");
const { LocalUpdateService } = require("../../artifacts/api-server/src/lib/k99-local-update.ts");
async function startFixture(args, manifest) {
  const root = p.fixtureRoot();
  if (!root) throw Error("격리 검사 표시가 없습니다.");
  const config = p.readJson(path.join(root, "fixture.marker"));
  const origin = "http://127.0.0.1:" + config.port;
  if (!Number.isSafeInteger(config.port) || config.port < 1024 || !p.inside(root, config.candidate)) throw Error("가상 검사 정보가 다릅니다.");
  const mode = args[1], previous = mode === "previous";
  const sourceCommit = previous ? "0".repeat(40) : manifest.sourceCommit;
  const logical = { ...manifest, sourceCommit, version: previous ? "3.0.0" : manifest.version };
  let server, held = [];
  const automatic = createAutoController({ profileRoot: path.join(root, "external-data"), manifest: logical, origin,
    fixture: true, stop: () => new Promise(resolve => server.close(resolve)) });
  const base = "https://github.com/jjy1004/K99-Windows-V3/releases/", prefix = base + "download/v" + manifest.version + "/";
  const bytes = fs.statSync(config.candidate).size, sha256 = p.hash(config.candidate);
  const releasedAt = new Date().toISOString();
  const auto = { protocol: 1, product: p.PRODUCT, platform: "win-x64", version: manifest.version, buildId: manifest.sourceCommit,
    releasedAt, url: prefix + p.EXE, bytes, sha256 };
  const legacy = { product: "K99-Smart-Laundry-V3", platform: "win-x64", buildId: manifest.sourceCommit, releasedAt,
    url: prefix + "package.zip", bytes: 4, sha256: "a".repeat(64) };
  const asset = (name, size, digest) => ({ name, size, browser_download_url: prefix + name, ...(digest ? { digest: "sha256:" + digest } : {}) });
  const release = { draft: false, prerelease: false, tag_name: "v" + manifest.version, html_url: base + "tag/v" + manifest.version,
    target_commitish: manifest.sourceCommit, assets: [asset("K99-update.json", JSON.stringify(legacy).length),
      asset("K99-auto-update.json", JSON.stringify(auto).length), asset("package.zip", 4, legacy.sha256), asset(p.EXE, bytes, sha256)] };
  const fetcher = async url => {
    const address = String(url);
    if (address.startsWith("https://api.github.com/")) return Response.json(release);
    if (address === prefix + "K99-update.json") return Response.json(legacy);
    if (address === prefix + "K99-auto-update.json") return Response.json(auto);
    if (address === auto.url) {
      if (config.corrupt) {
        const data = fs.readFileSync(config.candidate); data[data.length - 1] ^= 1;
        return new Response(data);
      }
      return new Response(Readable.toWeb(fs.createReadStream(config.candidate)));
    }
    throw Error("검사에서 외부 연결을 차단했습니다.");
  };
  const service = new LocalUpdateService({ buildId: sourceCommit, builtAt: previous ? "2000-01-01T00:00:00Z" : releasedAt,
    platform: "win32", defaultFeedUrl: base + "latest", automatic, fetcher });
  server = http.createServer((req, res) => {
    if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) { res.writeHead(403).end(); return; }
    automatic.middleware(req, res, () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/__k99_validation/health") {
        res.end(JSON.stringify({ sourceCommit: !previous && config.failNew ? "f".repeat(40) : sourceCommit, ready: true, pid: process.pid })); return;
      }
      if (req.url === "/fixture/start" && req.method === "POST") { res.end(JSON.stringify(service.start())); return; }
      if (req.url === "/fixture/status") { res.end(JSON.stringify(service.snapshot())); return; }
      if (req.url === "/fixture/hold") { held.push(res); return; }
      if (req.url === "/fixture/release") { for (const response of held) response.end("{}"); held = []; res.end("{}"); return; }
      res.writeHead(404).end();
    });
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(config.port, "127.0.0.1", resolve); });
}
module.exports = { startFixture };
