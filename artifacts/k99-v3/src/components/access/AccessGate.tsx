import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Eye, EyeOff, X } from "lucide-react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useGetAccessState, getGetAccessStateQueryKey, type AccessState } from "@workspace/api-client-react";
import { useAccessAction, errorText } from "./use-access";
import { AdminPanel } from "./AdminPanel";
import { parseRosterFile, downloadRosterTemplate } from "@/lib/access-files";
import { loginInput } from "@/lib/login-input";
import { AdminPinSetup, SelfPinRecovery } from "./RecoveryPin";
import "./access.css";

const FREE_NOTICE =
  "2026년 12월 31일까지는 정회원과 비회원 모두 무료로 사용합니다. 2027년 1월 1일부터는 정회원과 비회원 모두 개인별로 최초 7일 무료 사용이 1회만 주어지며, 매월 다시 지급되지 않습니다.";

export function AccessGate({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  if (loc === "/customer-display") return <>{children}</>;
  return <Gate>{children}</Gate>;
}

function Gate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const q = useGetAccessState({
    query: {
      queryKey: getGetAccessStateQueryKey(),
      refetchInterval: query => (query.state.data?.user ? 3000 : 12000),
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
      retry: 0,
    },
  });
  const state = q.data;
  const central = state?.mode === "central";
  const unlocked = !!state && !q.isError && state.allowed && !!state.user && !central;
  const wasUnlocked = useRef(false);
  useEffect(() => {
    const restored = unlocked && !wasUnlocked.current;
    wasUnlocked.current = unlocked;
    // 로그아웃 중 보존한 기존 조회의 401 상태만 재조회한다. 입력값·기존 업무 훅은 바꾸지 않는다.
    if (restored) void queryClient.invalidateQueries({
      predicate: query => !String(query.queryKey[0]).startsWith("/api/access") && query.state.status === "error",
    });
  }, [unlocked, queryClient]);
  const mounted = useRef(false);
  if (unlocked) mounted.current = true;
  const [adminOpen, setAdminOpen] = useState(false);
  const businessKeys = useRef(false);
  businessKeys.current = unlocked && !adminOpen;
  useLayoutEffect(() => {
    // 기존 촬영 창을 보존하되, 인증 벽 뒤에서 전역 풋스위치가 실행되지는 않게 한다.
    const guard = (event: KeyboardEvent) => {
      const target = event.target;
      if (!businessKeys.current && !(target instanceof HTMLElement && target.closest("input,textarea,select,[contenteditable=true]")))
        event.stopImmediatePropagation();
    };
    const options = { capture: true };
    window.addEventListener("keydown", guard, options);
    return () => window.removeEventListener("keydown", guard, options);
  }, []);
  const canK59 = !!state && !q.isError && state.allowed && !!state.user && (state.user.role === "member" || state.user.role === "admin");

  return (
    <>
      {state?.user && !q.isError && <AccessBar state={state} canK59={canK59} onK59={() => setAdminOpen(true)} />}
      {mounted.current && !central && (
        <div hidden={!unlocked} inert={!unlocked || adminOpen ? true : undefined} aria-hidden={!unlocked} data-testid="access-business">
          {children}
        </div>
      )}
      {!unlocked && <Wall q={q} state={state} />}
      {adminOpen && canK59 && state && <AdminEntry state={state} onClose={() => setAdminOpen(false)} />}
    </>
  );
}

const ROLE_NAME: Record<string, string> = { member: "정회원", admin: "관리자", guest: "비회원" };
function AccessBar({ state, canK59, onK59 }: { state: AccessState; canK59: boolean; onK59: () => void }) {
  const { run, pending } = useAccessAction();
  const [error, setError] = useState("");
  const user = state.user!;
  const logout = async () => {
    setError("");
    try { await run({ action: "logout" }); } catch (cause) { setError(errorText(cause)); }
  };
  const enter = async () => {
    setError("");
    try { await run({ action: "admin-logout" }); onK59(); } catch (cause) { setError(errorText(cause)); }
  };
  return <div className="acx-bar" style={state.mode === "central" ? { zIndex: 91 } : undefined} role="region" aria-label="사용자 인증" data-testid="access-bar">
    {canK59 && <button type="button" className="acx-k59" onClick={() => void enter()} disabled={pending} aria-label="관리자 화면" data-testid="button-k59">K99</button>}
    <div className="acx-bar-who"><span className="acx-bar-role">{ROLE_NAME[user.role]}</span>{user.name}{user.storeName ? ` · ${user.storeName}` : ""}</div>
    {error && <span role="alert">{error}</span>}
    <button type="button" className="acx-bar-out" onClick={() => void logout()} disabled={pending} data-testid="button-bar-logout">{pending ? "처리 중..." : "로그아웃"}</button>
  </div>;
}

type Q = ReturnType<typeof useGetAccessState>;

function Brand({ sub }: { sub: string }) {
  return (
    <div className="acx-brand">
      <div className="acx-mark">K99</div>
      <div>
        <div className="acx-title">K99 스마트 접수 V3</div>
        <div className="acx-sub">{sub}</div>
      </div>
    </div>
  );
}

function Wall({ q, state }: { q: Q; state: AccessState | undefined }) {
  let body: ReactNode;
  if (q.isError || !state || (state.mode === "desktop" && (!state.configured || !state.connected))) {
    // 연결 여부는 로그인 입력 화면을 막지 않되, 연결 실패·타임아웃 사유와 재시도 버튼을 표시한다.
    const connectionMessage = q.isError
      ? errorText(q.error)
      : state?.message || (q.isPending ? "중앙 인증 서버 연결 상태를 확인하는 중입니다." : "중앙 인증 서버와 연결되지 않았습니다. 인터넷 연결을 확인한 뒤 다시 확인해 주세요.");
    body = <LoginForms state={{
      mode: "desktop", configured: true, connected: false, needsBootstrap: false, bootstrapReady: false,
      rememberedPhone: state?.rememberedPhone || "", user: null, allowed: false, admin: null,
      serverTime: new Date().toISOString(), today: new Date().toISOString().slice(0, 10),
      message: connectionMessage, centralUrl: state?.centralUrl || "", leaseMs: 0, selfPinRecoverySupported: state?.selfPinRecoverySupported === true,
    }} onRetry={() => void q.refetch()} retrying={q.isFetching} />;
  } else if (state.needsBootstrap) {
    body = <BootstrapForm state={state} />;
  } else if (state.mode === "central" && state.user && state.allowed) {
    body = <><Brand sub="중앙 서버 로그인 완료" /><Msg kind="good" text="인증되었습니다. 총괄 관리자는 왼쪽 위 K99를 누른 뒤 관리자 비밀번호를 확인해 주세요. 접수 업무는 매장 PC 프로그램에서 사용합니다." /></>;
  } else if (state.user) {
    body = <BlockedView state={state} />;
  } else {
    body = <LoginForms state={state} />;
  }
  return (
    <div className="acx-wall" role="dialog" aria-modal="true" aria-label="사용자 인증" data-testid="access-wall">
      <div className="acx-wall-inner">
        <div className="acx-card">
          {state?.mode === "central" && (
            <div className="acx-info" style={{ marginTop: 0, marginBottom: 14 }} data-testid="text-central-notice">
              이 화면은 중앙 인증 서버입니다. 접수 업무는 매장 PC의 K99 프로그램에서 사용하세요. 여기에서는 인증과 관리만 할 수 있습니다.
            </div>
          )}
          {body}
        </div>
      </div>
    </div>
  );
}

function Msg({ text, kind = "alert" }: { text: string; kind?: "alert" | "good" | "info" }) {
  if (!text) return null;
  return <div className={`acx-${kind}`} role={kind === "alert" ? "alert" : "status"} data-testid={`text-access-${kind}`}>{koreanSystemMessage(text, "인증 상태를 확인해 주세요.")}</div>;
}

function ConnectForm({ state }: { state: AccessState }) {
  const { run, pending } = useAccessAction();
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!/^https:\/\//i.test(url.trim())) { setErr("https:// 로 시작하는 중앙 서버 주소를 입력해 주세요."); return; }
    try { await run({ action: "connect", url: url.trim() }); } catch (x) { setErr(errorText(x)); }
  };
  return (
    <form onSubmit={submit}>
      <Brand sub="처음 설치 - 중앙 인증 서버 연결" />
      <Msg kind="info" text={state.message || "본사에서 받은 중앙 인증 서버 주소를 입력하세요."} />
      <label className="acx-label" htmlFor="acx-url">중앙 서버 주소 (HTTPS)</label>
      <input id="acx-url" className="acx-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" inputMode="url" autoComplete="off" data-testid="input-central-url" />
      <Msg text={err} />
      <button className="acx-btn acx-btn-primary acx-wide" disabled={pending || !url.trim()} data-testid="button-connect">
        {pending ? "연결하는 중..." : "연결"}
      </button>
    </form>
  );
}

function BootstrapForm({ state }: { state: AccessState }) {
  const { run, pending } = useAccessAction();
  const [key, setKey] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  if (!state.bootstrapReady) {
    return (
      <>
        <Brand sub="최초 관리자 등록 대기" />
        <Msg kind="info" text={state.message || "중앙 서버에 최초 등록키가 아직 설정되지 않았습니다. 서버 담당자에게 최초 등록키 설정을 요청하세요."} />
      </>
    );
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(""); setDone("");
    if (!file) { setErr("관리자 명단 파일을 선택해 주세요."); return; }
    try {
      const rows = await parseRosterFile(file);
      const admins = rows.filter((r) => r.role === "admin");
      if (admins.length !== 3) { setErr(`최초 명단에서 구분이 "관리자"인 사람은 정확히 3명이어야 합니다. (현재 관리자 ${admins.length}명)`); return; }
      const res = await run({ action: "bootstrap", setupKey: key, rows });
      setDone(res.message);
    } catch (x) { setErr(errorText(x)); }
    finally {
      setKey("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  return (
    <form onSubmit={submit} autoComplete="off">
      <Brand sub="최초 관리자 3명 명단 가져오기" />
      <Msg kind="info" text="머리글: 이름, 휴대폰번호, 비밀번호, 구분, 매장명. 관리자 3명은 구분을 관리자로 지정하세요. 기존 비밀번호는 공백을 포함해 그대로 적용합니다(빈 값 불가, 최대 128자). 나머지 정회원도 함께 등록할 수 있습니다." />
      <div className="acx-row" style={{ marginTop: 12 }}>
        <button type="button" className="acx-btn acx-btn-sm" onClick={() => void downloadRosterTemplate("xlsx", "admin")} data-testid="button-template-admin-xlsx">양식 XLSX</button>
        <button type="button" className="acx-btn acx-btn-sm" onClick={() => void downloadRosterTemplate("csv", "admin")} data-testid="button-template-admin-csv">양식 CSV</button>
      </div>
      <label className="acx-label" htmlFor="acx-key">최초 등록키</label>
      <input id="acx-key" type="password" className="acx-input" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="new-password" data-testid="input-setup-key" />
      <label className="acx-label" htmlFor="acx-boot-file">관리자 명단 파일 (XLSX/CSV)</label>
      <input id="acx-boot-file" ref={fileRef} type="file" accept=".xlsx,.csv" className="acx-input" style={{ paddingTop: 12 }} onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="input-bootstrap-file" />
      <Msg text={err} />
      <Msg kind="good" text={done} />
      <button className="acx-btn acx-btn-primary acx-wide" disabled={pending || !key || !file} data-testid="button-bootstrap">
        {pending ? "등록하는 중..." : "관리자 명단 등록"}
      </button>
    </form>
  );
}

function phoneFormatHint(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const normalized = trimmed.replace(/[\uFF10-\uFF19]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  const digits = normalized.replace(/\D/g, "");
  if (digits.length === 8) return "010을 포함한 휴대폰번호 11자리를 입력해 주세요. (예: 010-1234-5678)";
  if (digits.length > 0 && (digits.length < 10 || digits.length > 11) && !(digits.startsWith("82") && (digits.length === 11 || digits.length === 12)))
    return "휴대폰번호는 010을 포함한 숫자 11자리로 입력해 주세요.";
  return "";
}

function LoginForms({ state, onRetry, retrying = false }: { state: AccessState; onRetry?: () => void; retrying?: boolean }) {
  const [tab, setTab] = useState<"member" | "guest">("member");
  return (
    <>
      <Brand sub="사용자 인증 후 접수 화면이 열립니다" />
      <div className="acx-tabs">
        <button type="button" className="acx-tab" data-on={tab === "member"} onClick={() => setTab("member")} data-testid="tab-member">회원 로그인</button>
        <button type="button" className="acx-tab" data-on={tab === "guest"} onClick={() => setTab("guest")} data-testid="tab-guest">비회원 사용</button>
      </div>
      <Msg text={state.message} />
      {!state.connected && onRetry && (
        <button type="button" className="acx-btn acx-btn-sm acx-wide" style={{ marginTop: 10 }} onClick={onRetry} disabled={retrying} data-testid="button-retry-connection">
          {retrying ? "연결 확인 중..." : "중앙 서버 연결 다시 확인"}
        </button>
      )}
      {tab === "member" ? (
        <MemberLogin state={state} onSwitchToGuest={() => setTab("guest")} />
      ) : (
        <GuestLogin onSwitchToMember={() => setTab("member")} />
      )}
      <Msg kind="info" text={FREE_NOTICE} />
    </>
  );
}

function MemberLogin({ state, onSwitchToGuest }: { state: AccessState; onSwitchToGuest: () => void }) {
  const { run, pending } = useAccessAction();
  const [err, setErr] = useState("");
  const [phoneHint, setPhoneHint] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [lockedPhone, setLockedPhone] = useState<string | null>(null);
  const [pinPhone, setPinPhone] = useState<string | null>(null), [recovered, setRecovered] = useState("");
  const form = useRef<HTMLFormElement>(null), submitting = useRef(false), composing = useRef(false);
  const remembered = state.rememberedPhone;
  useEffect(() => {
    if (remembered && state.message.includes("비밀번호 5회 오류")) setLockedPhone(remembered);
  }, [remembered, state.message]);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting.current || composing.current) return;
    const values = new FormData(e.currentTarget);
    const rawPhone = String(values.get("phone") ?? remembered ?? "");
    const hint = phoneFormatHint(rawPhone);
    if (hint) { setPhoneHint(hint); setErr(hint); return; }
    submitting.current = true;
    setErr(""); setPhoneHint(""); setRecovered("");
    try {
      await run(loginInput(values));
    } catch (x) {
      const message = errorText(x); setErr(message);
      if ((x as { status?: number })?.status === 423 || message.includes("비밀번호 5회 오류"))
        setLockedPhone(rawPhone);
    }
    finally { submitting.current = false; }
  };
  const forget = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setErr(""); setPhoneHint(""); setLockedPhone(null); setPinPhone(null);
    try { await run({ action: "forget" }); form.current?.reset(); } catch (x) { setErr(errorText(x)); }
    finally { submitting.current = false; }
  };
  const suggestGuest = err.includes("비회원 입장");
  return (
    <form ref={form} onSubmit={submit}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; }}
      onKeyDown={event => {
        if (event.key === "Enter" && (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
      }}>
      {remembered ? (
        <div className="acx-label" data-testid="text-remembered-phone">
          <input type="hidden" name="phone" value={remembered} />
          휴대폰번호 <span className="acx-mono" style={{ fontSize: 22, marginLeft: 8 }}>{remembered}</span>
        </div>
      ) : (
        <>
          <label className="acx-label" htmlFor="acx-phone">휴대폰번호</label>
          <input id="acx-phone" name="phone" type="tel" className="acx-input acx-mono" inputMode="tel" autoComplete="username" enterKeyHint="next" disabled={pending} placeholder="010-1234-5678" onChange={e => setPhoneHint(phoneFormatHint(e.target.value))} data-testid="input-login-phone" />
          {phoneHint && <div className="acx-hint" data-testid="text-phone-hint">{phoneHint}</div>}
        </>
      )}
      <label className="acx-label" htmlFor="acx-pw">비밀번호</label>
      <div className="acx-pw-wrap">
        <input id="acx-pw" name="password" type={showPw ? "text" : "password"} className="acx-input" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" disabled={pending} autoFocus data-testid="input-login-password" />
        <button type="button" className="acx-pw-toggle" onClick={() => setShowPw(v => !v)} disabled={pending} aria-label={showPw ? "비밀번호 숨기기" : "비밀번호 보기"} aria-pressed={showPw} data-testid="button-toggle-login-password">
          {showPw ? <><EyeOff size={18} /> 숨김</> : <><Eye size={18} /> 보기</>}
        </button>
      </div>
      <Msg text={err} />
      {suggestGuest && (
        <button type="button" className="acx-btn acx-btn-sm acx-wide" style={{ marginTop: 10 }} onClick={onSwitchToGuest} data-testid="button-switch-to-guest">
          비회원 사용으로 이동
        </button>
      )}
      <Msg kind="good" text={recovered} />
      {lockedPhone && !pinPhone && (
        <div className="acx-info" style={{ marginTop: 10 }}>
          일반 회원은 관리자에게 잠금 해제를 요청해 주세요.
          {state.selfPinRecoverySupported === true && (
            <button type="button" className="acx-btn acx-btn-sm" style={{ marginTop: 8, display: "block" }} onClick={() => setPinPhone(lockedPhone)} data-testid="button-open-admin-pin-recovery">
              관리자 계정 본인 PIN 복구
            </button>
          )}
        </div>
      )}
      {pinPhone && <SelfPinRecovery phone={pinPhone} supported={state.selfPinRecoverySupported === true} onClose={() => setPinPhone(null)} onRecovered={message => {
        setPinPhone(null); setLockedPhone(null); setErr(""); setRecovered(message);
        const input = form.current?.elements.namedItem("password");
        if (input instanceof HTMLInputElement) { input.value = ""; input.focus(); }
      }} />}
      <button className="acx-btn acx-btn-primary acx-wide" disabled={pending} data-testid="button-login">
        {pending ? "확인 중..." : "로그인"}
      </button>
      {remembered && (
        <button type="button" className="acx-btn acx-wide" style={{ marginTop: 10 }} onClick={() => void forget()} disabled={pending} data-testid="button-forget">
          다른 사용자
        </button>
      )}
    </form>
  );
}

function GuestLogin({ onSwitchToMember }: { onSwitchToMember: () => void }) {
  const { run, pending } = useAccessAction();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [store, setStore] = useState("");
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState("");
  const phoneHint = phoneFormatHint(phone);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    if (phoneHint) { setErr(phoneHint); return; }
    try {
      await run({ action: "guest", name: name.trim(), phone: phone.trim(), storeName: store.trim() || undefined, consent });
    } catch (x) { setErr(errorText(x)); }
  };
  const suggestMember = err.includes("등록된 회원");
  return (
    <form onSubmit={submit}>
      <label className="acx-label" htmlFor="acx-gname">이름</label>
      <input id="acx-gname" className="acx-input" value={name} onChange={(e) => setName(e.target.value)} data-testid="input-guest-name" />
      <label className="acx-label" htmlFor="acx-gphone">휴대폰번호</label>
      <input id="acx-gphone" className="acx-input acx-mono" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="010-1234-5678" data-testid="input-guest-phone" />
      {phoneHint && <div className="acx-hint" data-testid="text-guest-phone-hint">{phoneHint}</div>}
      <label className="acx-label" htmlFor="acx-gstore">매장명 (선택)</label>
      <input id="acx-gstore" className="acx-input" value={store} onChange={(e) => setStore(e.target.value)} data-testid="input-guest-store" />
      <label className="acx-check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} data-testid="checkbox-consent" />
        <span>사용 기간 확인과 접속 기록을 위해 이름·휴대폰번호·매장명을 수집·이용하는 데 동의합니다. (필수)</span>
      </label>
      <Msg text={err} />
      {suggestMember && (
        <button type="button" className="acx-btn acx-btn-sm acx-wide" style={{ marginTop: 10 }} onClick={onSwitchToMember} data-testid="button-switch-to-member">
          회원 로그인으로 이동
        </button>
      )}
      <button className="acx-btn acx-btn-primary acx-wide" disabled={pending || !consent || !name.trim() || !phone.trim()} data-testid="button-guest">
        {pending ? "확인 중..." : "비회원으로 시작"}
      </button>
    </form>
  );
}

function BlockedView({ state }: { state: AccessState }) {
  const { run, pending } = useAccessAction();
  const [err, setErr] = useState("");
  const act = async (action: "logout" | "forget") => {
    setErr("");
    try { await run({ action }); } catch (x) { setErr(errorText(x)); }
  };
  const u = state.user!;
  const [pinOpen, setPinOpen] = useState(u.status === "locked" && u.role === "admin" && !u.blocked);
  return (
    <>
      <Brand sub={state.mode === "central" ? "인증 완료" : "사용할 수 없는 상태입니다"} />
      <div className="acx-label" data-testid="text-user-name">{u.name} {u.storeName && `· ${u.storeName}`}</div>
      <Msg text={state.message || (state.mode === "central" ? "" : "사용 기간이 끝났거나 잠긴 계정입니다. 관리자에게 문의하세요.")} />
      {state.mode === "central" && <Msg kind="info" text="관리 작업은 왼쪽 위 K99 버튼을 눌러 관리자 비밀번호로 들어가세요." />}
      <Msg text={err} />
      {pinOpen && <SelfPinRecovery phone={u.phone} supported={state.selfPinRecoverySupported === true} onClose={() => setPinOpen(false)} onRecovered={message => { setPinOpen(false); setErr(message); }} />}
      <div className="acx-row" style={{ marginTop: 18 }}>
        <button className="acx-btn acx-btn-primary" style={{ flex: 1 }} onClick={() => void act("logout")} disabled={pending} data-testid="button-logout">로그아웃</button>
        <button className="acx-btn" style={{ flex: 1 }} onClick={() => void act("forget")} disabled={pending} data-testid="button-forget-blocked">다른 사용자</button>
      </div>
    </>
  );
}

function AdminEntry({ state, onClose }: { state: AccessState; onClose: () => void }) {
  const { run, pending } = useAccessAction();
  const [, navigate] = useLocation();
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState("");
  const wasAdmin = useRef(!!state.admin);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (state.admin) wasAdmin.current = true;
    else if (wasAdmin.current) { wasAdmin.current = false; setExpired(true); }
  }, [state.admin]);

  const close = async () => {
    try { if (state.admin) await run({ action: "admin-logout" }); } catch { /* 닫기는 항상 진행 */ }
    onClose();
  };
  if (state.admin) {
    if (state.selfPinRecoverySupported && !state.admin.recoveryPinConfigured)
      return <AdminPinSetup state={state} onClose={() => void close()} />;
    return <AdminPanel state={state} onClose={() => void close()} onOpenIntake={() => {
      // 화면만 전환한다. 회원 세션·관리자 인증·PIN과 기존 닫기 동작은 변경하지 않는다.
      navigate("/");
      onClose();
    }} />;
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      const res = await run({ action: "admin-login", password: pw });
      if (!res.state?.admin) setErr(res.message || "관리자 인증에 실패했습니다.");
      else setExpired(false);
    } catch (x) { setErr(errorText(x)); }
    finally { setPw(""); }
  };
  return (
    <div className="acx-modal" role="dialog" aria-modal="true" aria-label="관리자 인증">
      <form className="acx-card" style={{ maxWidth: 440 }} onSubmit={submit} autoComplete="off">
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div style={{ flex: 1 }}><Brand sub="관리자 비밀번호 확인" /></div>
          <button type="button" className="acx-x" onClick={onClose} aria-label="닫기" data-testid="button-admin-entry-x"><X /></button>
        </div>
        {expired && <Msg kind="info" text="관리자 권한 시간이 끝났습니다. 다시 인증해 주세요." />}
        {!state.selfPinRecoverySupported && <Msg kind="info" text="연결된 중앙 서버는 PIN 설정·복구를 아직 지원하지 않습니다. 최신 중앙 서버 반영 전에는 기존 비밀번호 인증만 사용합니다." />}
        <label className="acx-label" htmlFor="acx-apw">관리자 비밀번호</label>
        <div className="acx-pw-wrap">
          <input id="acx-apw" type={showPw ? "text" : "password"} className="acx-input" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus autoComplete="new-password" data-testid="input-admin-password" />
          <button type="button" className="acx-pw-toggle" onClick={() => setShowPw(v => !v)} disabled={pending} aria-label={showPw ? "비밀번호 숨기기" : "비밀번호 보기"} aria-pressed={showPw} data-testid="button-toggle-admin-password">
            {showPw ? <><EyeOff size={18} /> 숨김</> : <><Eye size={18} /> 보기</>}
          </button>
        </div>
        <Msg text={err} />
        <div className="acx-row" style={{ marginTop: 18 }}>
          <button type="button" className="acx-btn" style={{ flex: 1 }} onClick={onClose} data-testid="button-admin-cancel">닫기</button>
          <button className="acx-btn acx-btn-primary" style={{ flex: 1 }} disabled={pending || !pw} data-testid="button-admin-login">
            {pending ? "확인 중..." : "확인"}
          </button>
        </div>
      </form>
    </div>
  );
}
