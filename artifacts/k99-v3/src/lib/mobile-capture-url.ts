/** 휴대폰에서 도달할 수 없는 PC 루프백 주소로 QR을 발행하지 않는다. */
export function mobileCaptureUrl(value: string, origin: string) {
  const fail = () => new Error("휴대폰용 매장 네트워크 주소가 없습니다. PC와 휴대폰을 같은 Wi-Fi에 연결한 뒤 검증판을 다시 실행하세요. Windows 방화벽은 개인 네트워크에서만 허용하세요.");
  if (!value || /^(null|undefined)(?:\/|$)/i.test(value)) throw fail();
  let url: URL;
  try { url = /^https?:\/\//i.test(value) ? new URL(value) : new URL(value, origin); } catch { throw fail(); }
  const host = url.hostname.toLowerCase();
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password
    || ["null", "undefined", "localhost", "0.0.0.0", "[::]", "[::1]"].includes(host)
    || /^127\./.test(host) || host.endsWith(".localhost")
    || !/^\/api\/mobile\/[a-f0-9]{64}$/.test(url.pathname) || url.search || url.hash) throw fail();
  return url.href;
}
