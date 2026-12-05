import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { GoogleContactsApi, GoogleContactsFault, type ContactsFetch } from "./google-contacts-api";
import { GoogleContactsService } from "./google-contacts-service";
import { googleContactPhone } from "./google-contacts-phone";
import { emptyContactsData, WindowsContactsVault, type ContactsVault, type GoogleContactsData } from "./google-contacts-vault";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const allow = async () => {};
const customer = (phone = "01011112222") => ({ name: "가상 고객", phone });
class MemoryVault implements ContactsVault {
  data: GoogleContactsData = { version: 1, clientId: "sample.apps.googleusercontent.com", clientSecret: "검정용 연결 정보",
    attempts: {}, grant: { subject: "123456789", refreshToken: "검정용 갱신", accessToken: "검정용 접근", expiresAt: Date.now() + 3600000 } };
  async read() { return structuredClone(this.data); }
  async write(value: GoogleContactsData) { this.data = structuredClone(value); }
}
function fixture(rows: { name: string; phone: string }[], request?: ContactsFetch) {
  const vault = new MemoryVault();
  const sent: { url: string; method?: string; body?: string }[] = [];
  const remote: string[] = [];
  const service = new GoogleContactsService(vault, () => rows, new GoogleContactsApi(async (url, options) => {
    sent.push({ url, method: options.method, body: options.body?.toString() });
    if (request) return request(url, options);
    if (url.includes("connections?")) return json({ connections: remote.map(value => ({ phoneNumbers: [{ value }] })) });
    if (url.includes("people:createContact")) {
      const contact = JSON.parse(String(options.body));
      assert.deepEqual(Object.keys(contact).sort(), ["names", "phoneNumbers"]);
      assert.deepEqual(Object.keys(contact.names[0]), ["givenName"]);
      remote.push(contact.phoneNumbers[0].value);
      return json({ resourceName: "people/검정" });
    }
    if (url.includes("/revoke")) return json({});
    throw new Error("격리 검사에서 허용하지 않은 외부 요청");
  }), async () => {});
  return { vault, service, sent, remote };
}

test("전화번호 비교는 하이픈·공백·국가번호·앞자리 0 소실을 정규화한다", () => {
  for (const value of ["010-1234-5678", "010 1234 5678", "01012345678", "10-1234-5678", "1012345678", "+82 10 1234 5678", "821012345678", "0082-10-1234-5678", "+82 (0)10-1234-5678", "０１０１２３４５６７８"])
    assert.equal(googleContactPhone(value), "01012345678", value);
  assert.equal(googleContactPhone("02-123-4567"), "021234567");
  assert.equal(googleContactPhone("+1 (212) 555-1234"), "+12125551234");
  for (const value of ["", "1234", "전화 없음", "010-1234-5678 내선 1", undefined, 1012345678])
    assert.equal(googleContactPhone(value), undefined);
});
test("전체 페이지를 조회한 뒤 기존 번호와 파일 내 중복을 건너뛰고 이름·번호만 생성한다", async () => {
  const posted: unknown[] = [], pages: string[] = [];
  const f = fixture([customer(), customer("+82 10 3333 4444"), customer("010-5555-6666"), customer("01055556666"), { name: "", phone: "01077778888" }, customer("")],
    async (url, options) => {
      if (url.includes("connections?")) {
        pages.push(url);
        return url.includes("pageToken=") ? json({ connections: [{ phoneNumbers: [{ canonicalForm: "+821033334444" }] }] })
          : json({ connections: [{ phoneNumbers: [{ value: "010-1111-2222" }] }], nextPageToken: "둘째" });
      }
      assert.equal(pages.length, 2);
      assert.equal(options.method, "POST");
      posted.push(JSON.parse(String(options.body)));
      return json({ resourceName: "people/신규" });
    });
  const result = await f.service.sync(allow);
  assert.deepEqual([result.total, result.created, result.skipped, result.invalid, result.failed, result.pending], [6, 1, 3, 2, 0, 0]);
  assert.deepEqual(posted, [{ names: [{ givenName: "가상 고객" }], phoneNumbers: [{ value: "01055556666" }] }]);
});
test("동일 명부를 다시 누르면 Google 주소록을 재조회하고 신규 생성하지 않는다", async () => {
  const f = fixture([customer()]);
  assert.equal((await f.service.sync(allow)).created, 1);
  assert.equal((await f.service.sync(allow)).skipped, 1);
  assert.equal(f.sent.filter(item => item.method === "POST").length, 1);
});
test("등록 직후 목록 반영 지연에도 재등록하지 않는다", async () => {
  const f = fixture([customer()], async url => url.includes("connections?") ? json({}) : json({ resourceName: "people/신규" }));
  assert.equal((await f.service.sync(allow)).created, 1);
  assert.equal((await f.service.sync(allow)).pending, 1);
  assert.equal(f.sent.filter(item => item.method === "POST").length, 1);
});
test("등록 응답이 유실되면 자동 재전송하지 않고 다음 목록 조회로 복구한다", async () => {
  let created = false, posts = 0;
  const f = fixture([customer()], async url => {
    if (url.includes("connections?")) return json({ connections: created ? [{ phoneNumbers: [{ value: "01011112222" }] }] : [] });
    posts++; created = true; throw new Error("가상 통신 단절");
  });
  assert.equal((await f.service.sync(allow)).pending, 1);
  assert.equal((await f.service.sync(allow)).skipped, 1);
  assert.equal(posts, 1);
});
test("등록 여부가 끝까지 불명확한 번호는 반복 클릭 후에도 보류한다", async () => {
  let posts = 0;
  const f = fixture([customer()], async url => {
    if (url.includes("connections?")) return json({});
    posts++; throw new Error("가상 통신 단절");
  });
  assert.equal((await f.service.sync(allow)).pending, 1);
  assert.equal((await f.service.sync(allow)).pending, 1);
  assert.equal(posts, 1);
});
test("단일 행 명시적 거절은 다음 행 등록을 막지 않는다", async () => {
  let posts = 0;
  const f = fixture([customer(), customer("01033334444")], async url => {
    if (url.includes("connections?")) return json({});
    return ++posts === 1 ? json({ error: "검정용 거절" }, 400) : json({ resourceName: "people/신규" });
  });
  const result = await f.service.sync(allow);
  assert.equal(result.failed, 1);
  assert.equal(result.created, 1);
});
test("페이지 조회 실패 시에는 신규 연락처를 생성하지 않는다", async () => {
  const f = fixture([customer()], async url => {
    if (url.includes("pageToken=")) return json({}, 503);
    return json({ nextPageToken: "다음" });
  });
  await assert.rejects(f.service.sync(allow));
  assert.equal(f.sent.filter(item => item.method === "POST").length, 0);
});
test("반복된 페이지 토큰은 중단하고 아무 연락처도 생성하지 않는다", async () => {
  const f = fixture([customer()], async () => json({ nextPageToken: "반복" }));
  await assert.rejects(f.service.sync(allow), /페이지가 반복/);
  assert.equal(f.sent.length, 2);
});
test("정상 갱신 토큰을 보존하면서 만료 접근 토큰을 자동 갱신한다", async () => {
  let tokenCalls = 0;
  const f = fixture([customer()], async (url, options) => {
    if (url.includes("/token")) { tokenCalls++; return json({ access_token: "검정용 새 접근", expires_in: 3600 }); }
    assert.equal((options.headers as Record<string, string>).Authorization, "Bearer 검정용 새 접근");
    return url.includes("connections?") ? json({}) : json({ resourceName: "people/신규" });
  });
  f.vault.data.grant!.expiresAt = 0;
  assert.equal((await f.service.sync(allow)).created, 1);
  assert.equal(tokenCalls, 1);
  assert.equal(f.vault.data.grant!.refreshToken, "검정용 갱신");
});
test("철회된 갱신 토큰은 연결 필요 상태로 바꾸고 주소록은 건드리지 않는다", async () => {
  const f = fixture([customer()], async () => json({ error: "invalid_grant" }, 400));
  f.vault.data.grant!.expiresAt = 0;
  await assert.rejects(f.service.sync(allow), /다시 연결/);
  assert.equal((await f.service.status()).connected, false);
  assert.ok(f.sent.every(item => item.url.endsWith("/token")));
});
test("Google이 명시적으로 401을 반환한 경우에만 1회 갱신 후 재시도한다", async () => {
  let lists = 0, tokens = 0;
  const f = fixture([], async url => {
    if (url.includes("/token")) { tokens++; return json({ access_token: "새 접근", expires_in: 3600 }); }
    return ++lists === 1 ? json({}, 401) : json({});
  });
  await f.service.sync(allow);
  assert.equal(tokens, 1); assert.equal(lists, 2);
});
test("명시적 요청 한도 거절은 대기 후 재시도하지만 중복 생성하지 않는다", async () => {
  let posts = 0;
  const f = fixture([customer()], async url => {
    if (url.includes("connections?")) return json({});
    return ++posts < 3 ? json({}, 429) : json({ resourceName: "people/신규" });
  });
  const result = await f.service.sync(allow);
  assert.equal(result.created, 1);
  assert.equal(posts, 3);
});
test("동시 클릭은 하나의 동기화만 실행한다", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const f = fixture([], async () => { await gate; return json({}); });
  const first = f.service.sync(allow);
  await assert.rejects(f.service.sync(allow), /처리하고 있습니다/);
  release(); await first;
});
test("중앙 사용자 권한 확인 실패 시에는 Google에 요청하지 않는다", async () => {
  const f = fixture([customer()]);
  await assert.rejects(f.service.sync(async () => { throw new Error("검정용 사용 중지"); }));
  assert.equal(f.sent.length, 0);
});
test("계정별 등록 보류는 다른 Google 계정에 적용되지 않는다", async () => {
  const f = fixture([customer()]);
  f.vault.data.attempts["999999999"] = { [createHash("sha256").update("01011112222").digest("hex")]: { state: "pending", at: Date.now() } };
  assert.equal((await f.service.sync(allow)).created, 1);
});
test("OAuth는 임시 루프백·state·PKCE를 사용하고 토큰을 화면에 반환하지 않는다", async () => {
  const vault = new MemoryVault();
  delete vault.data.grant;
  let verifier = "", redirect = "", calls = 0;
  const service = new GoogleContactsService(vault, () => [], new GoogleContactsApi(async (url, options) => {
    if (url.endsWith("/token")) {
      const fields = new URLSearchParams(String(options.body));
      verifier = fields.get("code_verifier") || "";
      redirect = fields.get("redirect_uri") || "";
      return json({ access_token: "접근 검정", refresh_token: "갱신 검정", expires_in: 3600, scope: "openid https://www.googleapis.com/auth/contacts" });
    }
    if (url.includes("/userinfo")) return json({ sub: "123456789" });
    return json({});
  }));
  try {
    const auth = new URL((await service.connect(async () => { calls++; })).authorizationUrl);
    assert.equal(auth.origin, "https://accounts.google.com");
    assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
    const callback = new URL(auth.searchParams.get("redirect_uri")!);
    assert.equal(callback.hostname, "127.0.0.1");
    callback.searchParams.set("state", "가".repeat(43));
    assert.equal((await fetch(callback)).status, 400);
    callback.searchParams.set("state", auth.searchParams.get("state")!);
    callback.searchParams.set("code", "검정용 코드");
    const response = await fetch(callback);
    assert.equal(response.status, 200);
    assert.equal(createHash("sha256").update(verifier).digest("base64url"), auth.searchParams.get("code_challenge"));
    assert.equal(redirect, auth.searchParams.get("redirect_uri"));
    assert.equal((await service.status()).connected, true);
    assert.equal(calls, 2);
    assert.ok(!JSON.stringify(await service.status()).includes("갱신 검정"));
    const repeated = await fetch(callback).then(reply => reply.status, () => 0);
    assert.ok([0, 400].includes(repeated), "재사용 요청은 거절되거나 이미 닫힌 승인 포트여야 한다.");
  } finally { await service.disconnect(); }
});
test("OAuth 승인 중 기존 사용자 권한이 사라지면 연결 정보를 저장하지 않는다", async () => {
  const f = fixture([]);
  delete f.vault.data.grant;
  const auth = new URL((await f.service.connect(async () => { throw new Error("검정용 권한 철회"); })).authorizationUrl);
  try {
    const callback = new URL(auth.searchParams.get("redirect_uri")!);
    callback.searchParams.set("state", auth.searchParams.get("state")!);
    callback.searchParams.set("code", "검정용 코드");
    assert.equal((await fetch(callback)).status, 400);
    assert.equal(f.vault.data.grant, undefined);
    assert.equal(f.sent.length, 0);
  } finally { await f.service.disconnect(); }
});
test("연결 해제는 토큰 권한만 철회하고 Google 연락처 삭제·수정은 호출하지 않는다", async () => {
  const f = fixture([]);
  await f.service.disconnect();
  assert.equal(f.vault.data.grant, undefined);
  assert.ok(f.vault.data.clientId);
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].url, "https://oauth2.googleapis.com/revoke");
});
test("불러오기 전 연결 설정은 검증하며 연결 중 임의 변경을 막는다", async () => {
  const f = fixture([]);
  await assert.rejects(f.service.credentials("sample.apps.googleusercontent.com", "검정"), /먼저 해제/);
  await f.service.disconnect();
  await assert.rejects(f.service.credentials("웹 주소", "검정"), /클라이언트 ID/);
  await f.service.credentials("new.apps.googleusercontent.com", "새 검정");
  const status = await f.service.status();
  assert.equal(status.clientId, "new.apps.googleusercontent.com");
  assert.equal(status.connected, false);
  assert.ok(!JSON.stringify(status).includes("새 검정"));
});
test("Windows 외 환경에서는 비밀을 평문 파일로 대체 보관하지 않는다", async () => {
  if (process.platform === "win32") return;
  const directory = path.resolve("generated-artifacts/google-contacts-check/no-plaintext");
  const vault = new WindowsContactsVault(directory);
  await assert.rejects(vault.write(emptyContactsData()), /Windows/);
  assert.equal(fs.existsSync(path.join(directory, "google-contacts")), false);
});
test("서버에는 수정·삭제 API가 없고 기존 CSV 버튼은 유지된다", () => {
  const api = fs.readFileSync("artifacts/api-server/src/lib/google-contacts-api.ts", "utf8");
  assert.ok(!api.includes('"DELETE"') && !api.includes('"PATCH"') && !api.includes("updateContact"));
  assert.ok(fs.readFileSync("artifacts/k99-v3/src/pages/management.tsx", "utf8").includes('data-testid="button-export-customers"'));
  const route = fs.readFileSync("artifacts/api-server/src/routes/google-contacts.ts", "utf8");
  assert.ok(route.includes("req.headers.origin") && route.includes('req.is("application/json")'));
  assert.ok(GoogleContactsFault);
});
