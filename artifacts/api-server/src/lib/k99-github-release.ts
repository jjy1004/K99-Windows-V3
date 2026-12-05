/** 공개된 지정 저장소의 릴리스만 읽는다. 자격 증명·DB·설정 쓰기를 사용하지 않는다. */
export const GITHUB_RELEASES_URL = "https://github.com/jjy1004/K99-Windows-V3/releases/latest";
const API = "https://api.github.com/repos/jjy1004/K99-Windows-V3/releases/latest";
const DOWNLOAD = "https://github.com/jjy1004/K99-Windows-V3/releases/download/";
const JSON_LIMIT = 1024 * 1024;

function assetUrl(value: unknown): URL {
  if (typeof value !== "string" || !value.startsWith(DOWNLOAD)) throw Error("릴리스 파일 주소가 올바르지 않습니다.");
  const url = new URL(value);
  if (!url.href.startsWith(DOWNLOAD) || url.username || url.password || url.hash || url.search || url.pathname.includes(".."))
    throw Error("릴리스 파일 주소가 올바르지 않습니다.");
  return url;
}

/** GitHub가 배포 파일을 저장한 공식 호스트로의 제한된 이동만 허용한다. */
export async function fetchGithubAsset(fetcher: typeof fetch, initial: string, signal: AbortSignal) {
  let url = assetUrl(initial);
  for (let count = 0; count < 5; count++) {
    const response = await fetcher(url, { signal, redirect: "manual", cache: "no-store" });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("location");
    if (!location) throw Error("릴리스 파일 이동 주소가 없습니다.");
    const next = new URL(location, url);
    if (next.protocol !== "https:" || next.username || next.password || next.hash
      || !["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"].includes(next.hostname)
      || (next.hostname === "github.com" && !next.href.startsWith(DOWNLOAD)))
      throw Error("허용되지 않은 릴리스 이동 주소입니다.");
    await response.body?.cancel();
    url = next;
  }
  throw Error("릴리스 파일 이동 횟수를 초과했습니다.");
}

async function readJson(response: Response, limit: number) {
  if (!response.ok || !response.body) throw Error("릴리스 정보를 불러오지 못했습니다.");
  const pieces: Uint8Array[] = []; let size = 0;
  for await (const piece of response.body) {
    size += piece.byteLength;
    if (size > limit) throw Error("릴리스 정보 크기가 너무 큽니다.");
    pieces.push(piece);
  }
  return JSON.parse(Buffer.concat(pieces).toString("utf8"));
}

export async function readGithubRelease(fetcher: typeof fetch) {
  const release = await readJson(await fetcher(API, {
    signal: AbortSignal.timeout(15000), redirect: "error", cache: "no-store",
    headers: { Accept: "application/vnd.github+json", "User-Agent": "K99-Smart-Laundry-V3" },
  }), JSON_LIMIT);
  if (release.draft !== false || release.prerelease !== false || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)
    || release.html_url !== `https://github.com/jjy1004/K99-Windows-V3/releases/tag/${release.tag_name}`
    || !Array.isArray(release.assets)) throw Error("정식 릴리스 정보를 확인하지 못했습니다.");
  const prefix = DOWNLOAD + release.tag_name + "/";
  const feeds = release.assets.filter((asset: { name?: string }) => asset.name === "K99-update.json");
  if (feeds.length !== 1 || feeds[0].size > 65536 || feeds[0].size < 2
    || feeds[0].browser_download_url !== prefix + "K99-update.json")
    throw Error("릴리스의 업데이트 명세를 확인하지 못했습니다.");
  const source = assetUrl(feeds[0].browser_download_url);
  const feed = await readJson(await fetchGithubAsset(fetcher, source.href, AbortSignal.timeout(15000)), 65536);
  const packages = release.assets.filter((asset: { browser_download_url?: string }) => asset.browser_download_url === feed.url);
  if (packages.length !== 1 || !String(feed.url).startsWith(prefix) || !String(feed.url).endsWith(".zip")
    || packages[0].size !== feed.bytes || !/^[a-f0-9]{40}$/.test(feed.buildId)
    || (/^[a-f0-9]{40}$/.test(release.target_commitish) && feed.buildId !== release.target_commitish)
    || (packages[0].digest && packages[0].digest !== "sha256:" + feed.sha256))
    throw Error("릴리스 패키지 정보가 일치하지 않습니다.");
  assetUrl(feed.url);
  return { feed, source, release };
}

export async function readGithubAutomaticRelease(fetcher: typeof fetch) {
  const { feed, release } = await readGithubRelease(fetcher);
  const prefix = DOWNLOAD + release.tag_name + "/";
  const asset = release.assets.filter((a: { name?: string }) => a.name === "K99-auto-update.json");
  if (asset.length !== 1 || asset[0].browser_download_url !== prefix + "K99-auto-update.json" || asset[0].size > 65536)
    throw Error("자동 업데이트 명세를 확인하지 못했습니다.");
  const value = await readJson(await fetchGithubAsset(fetcher, asset[0].browser_download_url, AbortSignal.timeout(15000)), 65536);
  const files = release.assets.filter((a: { browser_download_url?: string }) => a.browser_download_url === value.url);
  if (value.protocol !== 1 || value.product !== "K99-Smart-Reception-Code" || value.platform !== "win-x64"
    || "v" + value.version !== release.tag_name || value.buildId !== feed.buildId || value.releasedAt !== feed.releasedAt
    || value.url !== prefix + "K99-V3-Verification.exe" || !/^[a-f0-9]{64}$/.test(value.sha256)
    || !Number.isSafeInteger(value.bytes) || value.bytes < 1024 || value.bytes > 512 * 1024 * 1024
    || files.length !== 1 || files[0].size !== value.bytes
    || (files[0].digest && files[0].digest !== "sha256:" + value.sha256))
    throw Error("자동 업데이트 실행 파일의 정보가 일치하지 않습니다.");
  return value as { protocol: number; product: string; platform: string; version: string; buildId: string; releasedAt: string; url: string; sha256: string; bytes: number };
}
