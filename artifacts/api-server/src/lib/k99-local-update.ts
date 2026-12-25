import fs from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import type { LocalUpdateProgress } from "@workspace/api-zod";
import { GITHUB_RELEASES_URL, readGithubRelease, readGithubAutomaticRelease, fetchGithubAsset } from "./k99-github-release";

export const UPDATE_CONNECTION_ERROR = "지금은 업데이트 서버에 연결할 수 없습니다. 잠시 후 다시 눌러 주세요.";
const LIMIT = 512 * 1024 * 1024;
/** 느린 회선에서도 실행 파일을 끝까지 받을 수 있는 시간 */
const DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000;
type Options = {
  buildId: string; builtAt?: string; configFile?: string; platform?: string;
  home?: string; fetcher?: typeof fetch; spawnProcess?: typeof spawn; defaultFeedUrl?: string;
  automatic?: {
    downloadFolder(): string;
    prepare(file: string, feed: object): Promise<{ handoffUrl: string }>;
    receipt(): { state: string; buildId: string; message?: string } | null;
  };
};
type Feed = { product: string; platform: string; buildId: string; releasedAt: string; url: string; bytes: number; sha256: string };
const steps = (): LocalUpdateProgress["steps"] => [
  { number: 1, title: "최신 버전 정보 확인", state: "waiting" },
  { number: 2, title: "새 패키지 확인 및 다운로드", state: "waiting" },
  { number: 3, title: "기존 고객·접수·정산 DB 및 사진 폴더 안전 보호 확인", state: "waiting" },
  { number: 4, title: "업데이트 준비·완료 안내", state: "waiting" },
];
function httpsUrl(value: unknown): URL {
  if (typeof value !== "string") throw Error(UPDATE_CONNECTION_ERROR);
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.hash
    || /^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|\[|172\.(1[6-9]|2\d|3[01])\.)/i.test(url.hostname)
    || !url.hostname.includes(".") || /\.(local|localhost|internal)$/i.test(url.hostname)) throw Error(UPDATE_CONNECTION_ERROR);
  return url;
}
export function validateUpdateFeed(value: unknown, source: URL): Feed {
  const feed = value as Partial<Feed> | null;
  if (!feed || feed.product !== "K99-Smart-Laundry-V3" || feed.platform !== "win-x64"
    || typeof feed.buildId !== "string" || !/^[\w.+-]{1,160}$/.test(feed.buildId)
    || typeof feed.releasedAt !== "string" || !/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(feed.releasedAt)
    || !Number.isFinite(Date.parse(feed.releasedAt))
    || !Number.isSafeInteger(feed.bytes) || feed.bytes! < 4 || feed.bytes! > LIMIT
    || typeof feed.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(feed.sha256)
    || httpsUrl(feed.url).origin !== source.origin
    || !httpsUrl(feed.url).pathname.toLowerCase().endsWith(".zip")) throw Error(UPDATE_CONNECTION_ERROR);
  return feed as Feed;
}
async function limitedBytes(response: Response, limit: number) {
  if (!response.ok || !response.body) throw Error(UPDATE_CONNECTION_ERROR);
  const pieces: Uint8Array[] = []; let size = 0;
  for await (const piece of response.body) {
    size += piece.byteLength;
    if (size > limit) throw Error(UPDATE_CONNECTION_ERROR);
    pieces.push(piece);
  }
  return Buffer.concat(pieces);
}
/** 업무 DB·사진 모듈은 가져오지 않는다. 관리형 설치에서만 독립된 교체 도우미에 검증 파일을 인계한다. */
export class LocalUpdateService {
  private result: LocalUpdateProgress;
  constructor(private readonly options: Options) {
    this.result = this.initial();
  }
  private initial(): LocalUpdateProgress {
    if (this.options.automatic?.receipt()?.state === "complete" && this.options.automatic.receipt()?.buildId === this.options.buildId)
      return { state: "complete", message: "업데이트 완료 · 새 버전으로 다시 시작했습니다.", steps: steps().map(s => ({ ...s, state: "done" })),
        currentBuild: this.options.buildId, downloadedBytes: 0 };
    return { state: "idle", message: "업데이트 확인을 준비합니다.", steps: steps(), currentBuild: this.options.buildId, downloadedBytes: 0 };
  }
  snapshot() {
    const receipt = this.options.automatic?.receipt();
    if (this.result.state === "handoff" && receipt?.state === "error") this.finish("error", receipt.message ?? "업데이트를 적용하지 못했습니다. 다시 시도해 주세요.");
    if (this.result.state === "idle" && this.options.automatic?.receipt()) this.result = this.initial();
    return structuredClone(this.result);
  }
  start() {
    this.snapshot();
    if (this.result.state === "running" || this.result.state === "handoff") return this.snapshot();
    this.result = this.initial(); this.result.state = "running";
    this.stage(1, "최신 버전 정보 확인 중...");
    // 요청 응답을 먼저 돌려준다. 다운로드 동안 다른 접수 작업과 상태 조회를 막지 않는다.
    setImmediate(() => { void this.run(); });
    return this.snapshot();
  }
  private stage(number: number, message: string) {
    for (const step of this.result.steps) {
      if (step.state === "running") step.state = "done";
      if (step.number === number) step.state = "running";
    }
    this.result.message = message;
  }
  private finish(state: LocalUpdateProgress["state"], message: string) {
    this.result.state = state; this.result.message = message;
    for (const step of this.result.steps) if (step.state === "running") step.state = state === "ready" || state === "current" ? "done" : "error";
  }
  private newFolder() {
    const home = this.options.home ?? os.homedir();
    let folder = home;
    if (fs.lstatSync(home).isSymbolicLink()) throw Error("다운로드 위치가 연결 폴더여서 안전을 위해 중단했습니다.");
    for (const name of ["Downloads", "K99-업데이트"]) {
      folder = path.join(folder, name);
      if (!fs.existsSync(folder)) fs.mkdirSync(folder);
      if (fs.lstatSync(folder).isSymbolicLink() || !fs.statSync(folder).isDirectory())
        throw Error("다운로드 위치가 연결 폴더이거나 일반 폴더가 아니어서 중단했습니다.");
    }
    folder = path.join(folder, randomUUID());
    fs.mkdirSync(folder); // 기존 폴더 재사용·덮어쓰기 금지
    return folder;
  }
  private async run() {
    let temporary: string | undefined;
    try {
      let source: unknown;
      if (this.options.configFile && fs.existsSync(this.options.configFile)) {
        if (fs.statSync(this.options.configFile).size > 8192) throw Error(UPDATE_CONNECTION_ERROR);
        source = JSON.parse(fs.readFileSync(this.options.configFile, "utf8")).feedUrl;
      }
      if (source === undefined || (typeof source === "string" && !source.trim())) source = this.options.defaultFeedUrl;
      if (source === undefined || source === "") {
        this.finish("unconfigured", "업데이트 주소 연결이 필요합니다. 아직 최신 버전 여부를 확인하거나 파일을 다운로드하지 않았습니다.");
        return;
      }
      const url = httpsUrl(source), fetcher = this.options.fetcher ?? fetch;
      const github = url.href === GITHUB_RELEASES_URL;
      let feed: Feed;
      let automaticFeed: Awaited<ReturnType<typeof readGithubAutomaticRelease>> | undefined;
      if (github) {
        if (this.options.automatic) {
          automaticFeed = await readGithubAutomaticRelease(fetcher);
          feed = automaticFeed;
        } else {
          const release = await readGithubRelease(fetcher);
          feed = validateUpdateFeed(release.feed, release.source);
        }
      } else {
        const response = await fetcher(url, { signal: AbortSignal.timeout(15000), redirect: "error", cache: "no-store" });
        feed = validateUpdateFeed(JSON.parse((await limitedBytes(response, 65536)).toString("utf8")), url);
      }
      this.result.availableBuild = feed.buildId;
      if (feed.buildId === this.options.buildId || (this.options.builtAt && Date.parse(feed.releasedAt) <= Date.parse(this.options.builtAt))) {
        this.result.steps[0]!.state = "done";
        this.result.steps[1]!.state = "skipped"; this.result.steps[2]!.state = "skipped";
        this.stage(4, "새 패키지 다운로드가 필요하지 않습니다.");
        this.finish("current", "현재 최신 버전을 사용 중입니다.");
        return;
      }
      if (!this.options.builtAt || !Number.isFinite(Date.parse(this.options.builtAt)))
        throw Error("설치된 검정판의 빌드 시각을 확인하지 못해 이전 버전 설치를 막았습니다. 새 검정판으로 실행해 주세요.");
      this.stage(2, "새 업데이트 패키지 확인 및 다운로드 연결...");
      if ((this.options.platform ?? process.platform) !== "win32") {
        this.finish("local-required", "새 업데이트가 있습니다. 다운로드·탐색기 열기는 Windows 매장 PC의 로컬 검정판에서 사용해 주세요.");
        return;
      }
      if (this.options.automatic && !automaticFeed) throw Error("별도로 지정한 주소는 자동 교체를 지원하지 않습니다. 기존 주소와 자료를 변경하지 않았습니다.");
      const folder = automaticFeed ? this.options.automatic!.downloadFolder() : this.newFolder();
      if (automaticFeed) {
        const disk = fs.statfsSync(folder);
        if (disk.bavail * disk.bsize < automaticFeed.bytes * 3)
          throw Error("업데이트를 안전하게 준비할 디스크 공간이 부족합니다. 기존 자료는 변경하지 않았습니다.");
      }
      const filename = automaticFeed ? "candidate.exe" : "K99-V3-win-x64.zip";
      const file = path.join(folder, filename);
      temporary = path.join(folder, filename + ".part");
      this.result.totalBytes = feed.bytes;
      const download = github
        ? await fetchGithubAsset(fetcher, feed.url, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS))
        : await fetcher(httpsUrl(feed.url), { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS), redirect: "error", cache: "no-store" });
      if (!download.ok || !download.body) throw Error(UPDATE_CONNECTION_ERROR);
      const handle = await open(temporary, "wx", 0o600), hash = createHash("sha256");
      let header = Buffer.alloc(0);
      try {
        for await (const piece of download.body) {
          this.result.downloadedBytes += piece.byteLength;
          if (this.result.downloadedBytes > feed.bytes) throw Error("패키지 크기가 배포 정보와 달라 중단했습니다. 기존 자료는 변경하지 않았습니다.");
          if (header.length < 4) header = Buffer.concat([header, piece]).subarray(0, 4);
          hash.update(piece);
          // 파일 핸들의 writeFile은 전체 청크가 기록될 때까지 처리한다.
          await handle.writeFile(piece);
        }
      } finally { await handle.close(); }
      this.stage(3, "새 다운로드 전용 폴더와 파일 무결성을 확인합니다. DB·사진에는 접근하지 않습니다.");
      if (this.result.downloadedBytes !== feed.bytes || hash.digest("hex") !== feed.sha256.toLowerCase()
        || (automaticFeed ? header.subarray(0, 2).toString() !== "MZ" : !header.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))))
        throw Error("업데이트 파일의 크기·SHA-256·ZIP 형식이 맞지 않아 적용을 중단했습니다. 기존 자료는 변경하지 않았습니다.");
      const relative = path.relative(fs.realpathSync(folder), fs.realpathSync(temporary));
      if (relative !== filename + ".part" || fs.lstatSync(temporary).isSymbolicLink() || fs.existsSync(file))
        throw Error("새 폴더의 안전 조건이 맞지 않아 중단했습니다. 기존 자료는 변경하지 않았습니다.");
      fs.renameSync(temporary, file); temporary = undefined; this.result.filePath = file;
      if (automaticFeed) {
        this.stage(4, "새 버전을 적용하고 프로그램을 다시 시작하는 중입니다...");
        const handoff = await this.options.automatic!.prepare(file, automaticFeed);
        this.result.handoffUrl = handoff.handoffUrl;
        this.result.state = "handoff";
        return;
      }
      this.stage(4, "다운로드·검증을 마쳤습니다. 탐색기에 새 ZIP을 표시하도록 요청합니다.");
      let opened = false;
      try {
        await new Promise<void>((resolve, reject) => {
          const child = (this.options.spawnProcess ?? spawn)("explorer.exe", ["/select,", file], { detached: true, stdio: "ignore", windowsHide: false });
          child.once("error", reject); child.once("spawn", () => { child.unref(); resolve(); });
        });
        opened = true;
      } catch { /* 새 ZIP은 그대로 두고 수동 경로를 안내한다. */ }
      this.result.folderOpened = opened;
      this.finish("ready", `업데이트 파일 준비가 완료되었습니다. ${opened ? "탐색기 열기를 요청했습니다." : "탐색기를 열지 못했으니 아래 경로를 직접 열어 주세요."} 새 폴더에서 실행하는 단계가 남았습니다.`);
    } catch (error) {
      if (temporary) { try { fs.unlinkSync(temporary); } catch { /* 새로 만든 부분 파일만 정리한다. 기존 자료에는 접근하지 않는다. */ } }
      const ioCode = (error as NodeJS.ErrnoException)?.code;
      const message = error instanceof Error && /기존 자료|검정판|다운로드 위치/.test(error.message) ? error.message
        : ioCode && ["EACCES", "EPERM", "ENOSPC", "EROFS", "EEXIST", "ENOENT"].includes(ioCode)
          ? "업데이트 전용 폴더에 파일을 준비하지 못했습니다. 디스크 공간·쓰기 권한을 확인해 주세요. 기존 자료는 변경하지 않았습니다."
          : UPDATE_CONNECTION_ERROR;
      this.finish("error", message);
    }
  }
}
let service = new LocalUpdateService({ buildId: "개발 미리보기" });
export function configureLocalUpdates(buildId: string, webRoot: string, automatic?: Options["automatic"]) {
  let builtAt: string | undefined;
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(webRoot, "update-build.json"), "utf8"));
    if (meta.buildId === buildId && typeof meta.builtAt === "string") builtAt = meta.builtAt;
  } catch { /* 업데이트 기능만 안전하게 제한한다. 기존 앱 실행은 막지 않는다. */ }
  service = new LocalUpdateService({ buildId, builtAt, automatic, defaultFeedUrl: GITHUB_RELEASES_URL,
    configFile: path.join(path.dirname(process.execPath), "K99-업데이트-연결.json") });
}
export const startLocalUpdate = () => service.start();
export const localUpdateProgress = () => service.snapshot();
