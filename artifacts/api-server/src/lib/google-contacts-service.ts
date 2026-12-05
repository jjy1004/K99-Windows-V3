import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import { GoogleContactsApi, GoogleContactsFault, GOOGLE_CONTACTS_SCOPE } from "./google-contacts-api";
import { googleContactPhone } from "./google-contacts-phone";
import type { ContactsVault, GoogleContactsData } from "./google-contacts-vault";
import type { GoogleContactsStatus, GoogleContactsSyncResult } from "@workspace/api-zod";

type Authorize = () => Promise<void>;
type Customer = { name: string; phone: string };
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export class GoogleContactsService {
  private busy = false;
  private pending?: { server: Server; timer: ReturnType<typeof setTimeout> };
  private notice = "";
  constructor(private readonly vault: ContactsVault, private readonly customers: () => Customer[],
    private readonly api = new GoogleContactsApi(),
    private readonly pause: (milliseconds: number) => Promise<void> = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))) {}
  private async exclusive<T>(run: () => Promise<T>) {
    if (this.busy) throw new GoogleContactsFault("Google 주소록을 처리하고 있습니다. 완료 후 다시 눌러 주세요.", 409);
    this.busy = true;
    try { return await run(); } finally { this.busy = false; }
  }
  async status(): Promise<GoogleContactsStatus> {
    const data = await this.vault.read();
    return { available: true, configured: !!data.clientId && !!data.clientSecret, connected: !!data.grant,
      connecting: !!this.pending, busy: this.busy, clientId: data.clientId, message: this.notice };
  }
  async credentials(clientId: string, clientSecret?: string) {
    return this.exclusive(async () => {
      if (this.pending) throw new GoogleContactsFault("진행 중인 Google 연결을 해제한 후 설정해 주세요.", 409);
      const data = await this.vault.read();
      if (data.grant) throw new GoogleContactsFault("기존 Google 연결을 먼저 해제한 후 연결 정보를 변경해 주세요.", 409);
      const id = clientId.trim();
      if (!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(id) || id.length > 256)
        throw new GoogleContactsFault("Google Cloud의 데스크톱 앱용 클라이언트 ID를 확인해 주세요.");
      const secret = clientSecret || (data.clientId === id ? data.clientSecret : "");
      if (!secret || secret.length > 2048 || /[\r\n\0]/.test(secret))
        throw new GoogleContactsFault("클라이언트 시크릿을 입력해 주세요.");
      await this.vault.write({ ...data, clientId: id, clientSecret: secret });
      this.notice = "연결 정보를 Windows 사용자 암호화 보관소에 저장했습니다. Google 주소록 연결하기를 눌러 주세요.";
      return this.status();
    });
  }
  private cancelPending() {
    if (!this.pending) return;
    clearTimeout(this.pending.timer);
    this.pending.server.close();
    this.pending = undefined;
  }
  async connect(authorize: Authorize) {
    return this.exclusive(async () => {
      this.cancelPending();
      const data = await this.vault.read();
      if (!data.clientId || !data.clientSecret) throw new GoogleContactsFault("연결 정보를 먼저 저장해 주세요.", 409);
      const state = randomBytes(32).toString("base64url"), verifier = randomBytes(48).toString("base64url");
      let redirectUri = "", host = "", consumed = false;
      const server = createServer((req, res) => {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
        const finish = (text: string, status = 200) => {
          res.statusCode = status;
          res.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>세탁박사 Google 주소록 연결</title><body style="font:24px sans-serif;padding:40px;line-height:1.7">${text}<p>이 창을 닫고 세탁박사 설정 화면으로 돌아가 주세요.</p></body></html>`);
        };
        const url = new URL(req.url || "/", "http://127.0.0.1");
        const received = url.searchParams.get("state") || "";
        if (req.method !== "GET" || req.headers.host !== host || url.pathname !== "/oauth2/callback"
          || consumed || !/^[A-Za-z0-9_-]{43}$/.test(received) || !timingSafeEqual(Buffer.from(received), Buffer.from(state))) {
          finish("유효하지 않거나 만료된 연결 요청입니다.", 400); return;
        }
        consumed = true;
        void (async () => {
          try {
            await this.exclusive(async () => {
              await authorize();
              if (url.searchParams.has("error")) throw new GoogleContactsFault("Google 연결 승인이 취소되었습니다.", 409);
              const code = url.searchParams.get("code");
              if (!code || code.length > 4096) throw new GoogleContactsFault("Google 승인 코드를 확인하지 못했습니다.", 409);
              const token = await this.api.token(data, { grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier });
              if (!token.refreshToken) throw new GoogleContactsFault("자동 갱신 권한을 받지 못했습니다. 연결 권한을 다시 허용해 주세요.", 409);
              const subject = await this.api.subject(token.accessToken);
              await authorize();
              await this.vault.write({ ...data, grant: { ...token, refreshToken: token.refreshToken, subject } });
              this.notice = "Google 주소록 연결이 완료되었습니다. 같은 Google 계정의 휴대폰 연락처 동기화를 켜 주세요.";
              finish("Google 주소록이 안전하게 연결되었습니다.");
            });
          } catch (error) {
            this.notice = error instanceof GoogleContactsFault ? error.message
              : "Google 주소록 연결을 완료하지 못했습니다. 로그인 상태·Google 동의 화면·주소록 권한을 확인하고 다시 연결해 주세요.";
            finish(this.notice, 400);
          } finally { this.cancelPending(); }
        })();
      });
      server.requestTimeout = 15000;
      server.headersTimeout = 10000;
      await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
      const address = server.address();
      if (!address || typeof address === "string") { server.close(); throw new GoogleContactsFault("Google 승인용 로컬 연결을 열지 못했습니다.", 503); }
      host = `127.0.0.1:${address.port}`;
      redirectUri = `http://${host}/oauth2/callback`;
      const timer = setTimeout(() => {
        this.notice = "Google 연결 대기 시간이 지났습니다. Google 주소록 연결하기를 다시 눌러 주세요.";
        this.cancelPending();
      }, 10 * 60_000);
      timer.unref();
      this.pending = { server, timer };
      this.notice = "열린 Google 창에서 매장 휴대폰과 같은 계정을 선택하고 주소록 권한을 허용해 주세요.";
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.search = new URLSearchParams({ client_id: data.clientId, redirect_uri: redirectUri, response_type: "code",
        scope: GOOGLE_CONTACTS_SCOPE, state, code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256", access_type: "offline", prompt: "consent select_account" }).toString();
      return { authorizationUrl: url.href };
    });
  }
  async disconnect() {
    return this.exclusive(async () => {
      this.cancelPending();
      const data = await this.vault.read(), token = data.grant?.refreshToken;
      delete data.grant;
      await this.vault.write(data);
      this.notice = "PC의 Google 주소록 연결을 해제했습니다. 기존 Google 연락처는 삭제하지 않았습니다.";
      if (token) try { await this.api.revoke(token); } catch {
        this.notice = "PC 연결은 해제했습니다. Google 권한 철회는 확인하지 못했으므로 Google 계정의 연결된 앱에서도 해제해 주세요.";
      }
      return this.status();
    });
  }
  private async refresh(data: GoogleContactsData) {
    if (!data.grant) throw new GoogleContactsFault("설정에서 Google 주소록을 먼저 연결해 주세요.", 409);
    try {
      const token = await this.api.token(data, { grant_type: "refresh_token", refresh_token: data.grant.refreshToken });
      data.grant = { ...data.grant, ...token, refreshToken: token.refreshToken || data.grant.refreshToken };
      await this.vault.write(data);
    } catch (error) {
      if (error instanceof GoogleContactsFault && error.reconnect) {
        delete data.grant;
        await this.vault.write(data);
        this.notice = error.message;
      }
      throw error;
    }
  }
  private async people(data: GoogleContactsData, path: string, contact?: { names: { givenName: string }[]; phoneNumbers: { value: string }[] }) {
    if (!data.grant) throw new GoogleContactsFault("Google 주소록 연결이 필요합니다.", 409);
    if (data.grant.expiresAt <= Date.now() + 60_000) await this.refresh(data);
    let refreshed = false, quotaRetries = 0;
    for (;;) {
      try { return await this.api.people(path, data.grant!.accessToken, contact); } catch (error) {
        // 명시적 거절인 401·429만 제한적으로 재시도한다. 타임아웃·5xx 생성 요청은 재전송하지 않는다.
        if (error instanceof GoogleContactsFault && error.status === 401 && !refreshed) {
          refreshed = true; await this.refresh(data); continue;
        }
        if (error instanceof GoogleContactsFault && error.status === 429 && quotaRetries < 2) {
          quotaRetries++;
          this.notice = "Google 요청 한도로 잠시 기다린 후 자동으로 계속합니다. 동기화 버튼을 다시 누르지 마세요.";
          await this.pause(30_000 * quotaRetries);
          continue;
        }
        throw error;
      }
    }
  }
  async sync(authorize: Authorize): Promise<GoogleContactsSyncResult> {
    return this.exclusive(async () => {
      if (this.pending) throw new GoogleContactsFault("Google 연결 승인을 먼저 마쳐 주세요.", 409);
      const data = await this.vault.read();
      if (!data.grant) throw new GoogleContactsFault("설정에서 Google 주소록을 먼저 연결해 주세요.", 409);
      await authorize();
      const result: GoogleContactsSyncResult = { total: 0, created: 0, skipped: 0, invalid: 0, failed: 0, pending: 0, message: "" };
      const existing = new Set<string>(), pages = new Set<string>();
      let pageToken = "";
      // 전체 목록 조회가 끝나기 전에는 단 한 건도 생성하지 않는다.
      do {
        const query = new URLSearchParams({ personFields: "phoneNumbers", pageSize: "1000", sources: "READ_SOURCE_TYPE_CONTACT" });
        if (pageToken) query.set("pageToken", pageToken);
        const reply = await this.people(data, "people/me/connections?" + query);
        if (reply.connections !== undefined && !Array.isArray(reply.connections))
          throw new GoogleContactsFault("Google 주소록 목록 형식을 확인하지 못해 등록을 중단했습니다.", 503);
        for (const person of (reply.connections || []) as { phoneNumbers?: { value?: string; canonicalForm?: string }[] }[])
          for (const phone of person.phoneNumbers || []) {
            const number = googleContactPhone(phone.canonicalForm) || googleContactPhone(phone.value);
            if (number) existing.add(number);
          }
        pageToken = typeof reply.nextPageToken === "string" ? reply.nextPageToken : "";
        if (pageToken && pages.has(pageToken)) throw new GoogleContactsFault("Google 주소록 페이지가 반복되어 등록을 중단했습니다.", 503);
        if (pageToken) pages.add(pageToken);
      } while (pageToken);
      await authorize();
      const attempts = data.attempts[data.grant!.subject] ??= {};
      const customers = this.customers().map(customer => ({ name: customer.name?.trim(), phone: googleContactPhone(customer.phone) }));
      result.total = customers.length;
      const seen = new Set<string>();
      let stop = false, authorizedAt = Date.now(), reason = "";
      for (const customer of customers) {
        if (!customer.name || customer.name.length > 200 || !customer.phone) { result.invalid++; continue; }
        const key = digest(customer.phone);
        if (existing.has(customer.phone) || seen.has(customer.phone)) {
          result.skipped++;
          if (existing.has(customer.phone) && attempts[key]) delete attempts[key];
          continue;
        }
        seen.add(customer.phone);
        const attempt = attempts[key];
        if (attempt?.state === "pending" || (attempt?.state === "created" && Date.now() - attempt.at < 24 * 3600_000)) {
          result.pending++; continue;
        }
        if (stop) { result.failed++; continue; }
        if (Date.now() - authorizedAt > 30_000) {
          try { await authorize(); authorizedAt = Date.now(); } catch {
            stop = true; result.failed++; reason = "사용자 이용 상태를 확인할 수 없어 추가 등록을 중단했습니다."; continue;
          }
        }
        attempts[key] = { state: "pending", at: Date.now() };
        await this.vault.write(data);
        this.notice = `Google 주소록 저장 중 · 전체 ${result.total}명 중 ${result.created + result.skipped + result.invalid + result.failed + result.pending}명 확인 · 신규 ${result.created}명`;
        // 대량 명부도 Google에 연속 생성 요청을 몰아넣지 않는다.
        await this.pause(1250);
        try {
          const reply = await this.people(data, "people:createContact?personFields=names,phoneNumbers", {
            names: [{ givenName: customer.name }], phoneNumbers: [{ value: customer.phone }],
          });
          if (typeof reply.resourceName !== "string" || !reply.resourceName.startsWith("people/"))
            throw new GoogleContactsFault("등록 결과 확인이 필요합니다.", 503, true);
        } catch (error) {
          reason = error instanceof GoogleContactsFault ? error.message : "일부 연락처의 등록 결과를 확인하지 못했습니다.";
          if (error instanceof GoogleContactsFault && !error.uncertain) {
            delete attempts[key]; result.failed++;
          } else result.pending++;
          // 등록 결과가 불명확하면 다음 신규 등록도 중단한다. 다음 클릭에서 주소록을 다시 대조한다.
          if (!(error instanceof GoogleContactsFault) || error.uncertain || [401, 403, 409, 429].includes(error.status)) stop = true;
          await this.vault.write(data);
          continue;
        }
        attempts[key] = { state: "created", at: Date.now() };
        await this.vault.write(data);
        existing.add(customer.phone);
        result.created++;
      }
      await this.vault.write(data);
      result.message = `신규 ${result.created}명 Google 주소록 저장 완료 (기존·중복 ${result.skipped}명 건너뜀)`
        + ` · 이름·번호 미비 ${result.invalid}명 · 재시도 필요 ${result.failed}명 · 결과 확인 보류 ${result.pending}명`
        + (reason ? ` · ${reason}` : "")
        + " · 휴대폰 반영은 같은 Google 계정의 연락처 동기화 후 확인해 주세요.";
      this.notice = result.message;
      return result;
    });
  }
}
