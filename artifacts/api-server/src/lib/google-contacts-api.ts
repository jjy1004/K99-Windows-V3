import type { GoogleContactsData } from "./google-contacts-vault";

export const GOOGLE_CONTACTS_SCOPE = "openid https://www.googleapis.com/auth/contacts";
export type ContactsFetch = (url: string, options: RequestInit) => Promise<Response>;
export class GoogleContactsFault extends Error {
  constructor(message: string, public readonly status = 400, public readonly uncertain = false, public readonly reconnect = false) {
    super(message);
  }
}
interface TokenReply { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string }

export class GoogleContactsApi {
  constructor(private readonly request: ContactsFetch = fetch) {}
  private async send(url: string, options: RequestInit) {
    try {
      return await this.request(url, { ...options, redirect: "error", signal: AbortSignal.timeout(20000) });
    } catch {
      throw new GoogleContactsFault("Google 응답을 확인하지 못했습니다. 네트워크를 확인해 주세요.", 503, true);
    }
  }
  async token(data: GoogleContactsData, fields: Record<string, string>) {
    const response = await this.send("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: data.clientId, client_secret: data.clientSecret, ...fields }).toString(),
    });
    let reply: TokenReply;
    try { reply = await response.json() as TokenReply; } catch {
      throw new GoogleContactsFault("Google 인증 응답을 읽지 못했습니다. 다시 연결해 주세요.", 503);
    }
    if (!response.ok || !reply.access_token || !Number.isFinite(reply.expires_in) || Number(reply.expires_in) <= 0)
      throw new GoogleContactsFault(reply.error === "invalid_grant"
        ? "Google 승인이 만료되거나 철회되었습니다. Google 주소록을 다시 연결해 주세요."
        : "Google 인증에 실패했습니다. 데스크톱 OAuth 설정·동의 화면·계정 권한을 확인해 주세요.",
      409, false, reply.error === "invalid_grant");
    if (reply.scope && !reply.scope.split(" ").includes("https://www.googleapis.com/auth/contacts"))
      throw new GoogleContactsFault("Google 주소록 권한이 허용되지 않았습니다. 연결 시 주소록 권한을 허용해 주세요.", 409);
    return { accessToken: reply.access_token, refreshToken: reply.refresh_token, expiresAt: Date.now() + Number(reply.expires_in) * 1000 };
  }
  async subject(accessToken: string) {
    const response = await this.send("https://openidconnect.googleapis.com/v1/userinfo", {
      method: "GET", headers: { Authorization: `Bearer ${accessToken}` },
    });
    const reply = await response.json() as { sub?: string };
    if (!response.ok || typeof reply.sub !== "string" || !/^\d{5,64}$/.test(reply.sub))
      throw new GoogleContactsFault("Google 연결 계정을 확인하지 못했습니다. 다시 연결해 주세요.", 409);
    return reply.sub;
  }
  async people(path: string, accessToken: string, contact?: { names: { givenName: string }[]; phoneNumbers: { value: string }[] }) {
    const response = await this.send("https://people.googleapis.com/v1/" + path, {
      method: contact ? "POST" : "GET",
      headers: { Authorization: `Bearer ${accessToken}`, ...(contact ? { "Content-Type": "application/json" } : {}) },
      ...(contact ? { body: JSON.stringify(contact) } : {}),
    });
    if (!response.ok) {
      const message = response.status === 403 ? "Google People API 사용 설정·주소록 권한·사용 할당량을 확인해 주세요."
        : response.status === 429 ? "Google 주소록 요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요."
          : response.status === 401 ? "Google 주소록 인증을 다시 확인해야 합니다."
            : "Google 주소록 요청을 완료하지 못했습니다.";
      throw new GoogleContactsFault(message, response.status, response.status >= 500);
    }
    try { return await response.json() as Record<string, unknown>; } catch {
      throw new GoogleContactsFault("Google 처리 결과를 확인하지 못했습니다.", 503, true);
    }
  }
  async revoke(refreshToken: string) {
    const response = await this.send("https://oauth2.googleapis.com/revoke", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: refreshToken }).toString(),
    });
    if (!response.ok && response.status !== 400) throw new GoogleContactsFault("Google 권한 해제 응답을 확인하지 못했습니다.", 503);
  }
}
