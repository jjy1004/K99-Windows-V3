import { useRef, useState, type FormEvent } from "react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { X, UsersRound, UserRoundCheck, KeyRound, History, FolderInput, Monitor } from "lucide-react";
import "./admin-management.css";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetAccessMembers,
  getGetAccessMembersQueryKey,
  useGetAccessAudit,
  getGetAccessAuditQueryKey,
  getAccessExport,
  type AccessState,
  type AccessMember,
  type AccessActionInput,
  type AccessImportRow,
  type GetAccessMembersFilter,
  type GetAccessExportKind,
} from "@workspace/api-client-react";
import { useAccessAction, errorText, fmtDate } from "./use-access";
import { parseRosterFile, downloadRosterTemplate, saveTable } from "@/lib/access-files";

type Tab = "members" | "guests" | "locked" | "audit" | "files";

export function AdminPanel({ state, onClose, onOpenIntake }: { state: AccessState; onClose: () => void; onOpenIntake: () => void }) {
  const [tab, setTab] = useState<Tab>("guests");
  return (
    <div className="acx-admin" role="dialog" aria-modal="true" aria-label="총괄 관리자" data-testid="admin-panel">
      <div className="acx-admin-top">
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="acx-title">총괄 관리자</div>
          <div style={{ fontSize: 15, fontWeight: 600, opacity: 0.85 }} data-testid="text-admin-name">
            {state.admin?.name} · 오늘 {state.today}
          </div>
        </div>
        {state.mode === "central" ? (
          <div className="acx-intake-notice" role="note" data-testid="text-admin-intake-notice">
            <strong>스마트 접수 이용 안내</strong>
            <span>접수 업무는 매장 PC의 K99 프로그램에서 사용해 주세요. 이 웹은 인증·총괄 관리 전용입니다.</span>
          </div>
        ) : (
          <button type="button" className="acx-open-intake" onClick={onOpenIntake} data-testid="button-admin-open-intake">
            <Monitor aria-hidden="true" /><span>스마트 접수 화면으로 이동</span>
          </button>
        )}
        <button type="button" className="acx-x" onClick={onClose} aria-label="닫기" data-testid="button-admin-close"><X /></button>
      </div>
      <div className="acx-admin-body">
        <div className="acx-management-nav" aria-label="접속·잠금 관리">
          {([["guests", "비회원 접속 현황", UsersRound], ["members", "정회원 접속 현황", UserRoundCheck], ["locked", "비밀번호 5회 오류 관리", KeyRound]] as const).map(([k, label, Icon]) =>
            <button type="button" key={k} className="acx-chip acx-management-link" data-section={k} data-on={tab === k}
              onClick={() => setTab(k)} data-testid={`tab-admin-${k}`} aria-pressed={tab === k}>
              <Icon aria-hidden="true" /><span>{label}</span>
            </button>)}
        </div>
        <div className="acx-nav">
          {([["audit", "일일 오류·이력", History], ["files", "명단 가져오기·내보내기", FolderInput]] as const).map(([k, l, Icon]) => (
            <button key={k} className="acx-chip inline-flex items-center gap-2" data-on={tab === k} onClick={() => setTab(k)} data-testid={`tab-admin-${k}`}><Icon aria-hidden="true" className="w-5 h-5 shrink-0" /><span>{l}</span></button>
          ))}
        </div>
        {tab === "members" && <Members key="members" today={state.today} />}
        {tab === "guests" && <Members key="guests" today={state.today} guest />}
        {tab === "locked" && <Members key="locked" today={state.today} locked />}
        {tab === "audit" && <Audit today={state.today} />}
        {tab === "files" && <Files />}
      </div>
    </div>
  );
}

const ROLE_LABEL: Record<string, string> = { member: "정회원", admin: "총괄 관리자", guest: "비회원" };
const STATUS: Record<string, [string, string]> = {
  active: ["정상", "acx-b-ok"],
  expired: ["기간 만료", "acx-b-warn"],
  blocked: ["사용 중지", "acx-b-bad"],
  locked: ["5회 잠금", "acx-b-bad"],
  "trial-exhausted": ["최초 7일 체험 종료", "acx-b-warn"],
};
const FILTERS: [GetAccessMembersFilter, string][] = [
  ["all", "전체"], ["member", "정회원"], ["admin", "관리자"], ["blocked", "사용 중지·기간 만료"], ["locked", "5회 잠금"],
];

function useSync() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: getGetAccessMembersQueryKey() });
    void qc.invalidateQueries({ queryKey: getGetAccessAuditQueryKey() });
  };
}

function Members({ today, guest = false, locked = false }: { today: string; guest?: boolean; locked?: boolean }) {
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<GetAccessMembersFilter>("member");
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const params = { q: q || undefined, filter: locked ? "locked" as const : guest ? "guest" as const : filter };
  const list = useGetAccessMembers(params, { query: { queryKey: getGetAccessMembersQueryKey(params), refetchInterval: 3000 } });
  const members = (list.data?.members ?? []).filter(m => locked || (guest ? m.role === "guest" : m.role !== "guest"))
    .sort((a, b) => (Date.parse(b.lastLoginAt ?? "") || 0) - (Date.parse(a.lastLoginAt ?? "") || 0));

  return (
    <div className="acx-panel">
      <h2 className="acx-h2">{locked ? "비밀번호 5회 오류 · 현재 잠금 사용자" : guest ? "비회원 접속 현황" : "정회원 접속 현황"}</h2>
      <p className="acx-management-note">{locked ? "날짜 제한 없이 현재 잠긴 사용자를 표시합니다. 이름 또는 비밀번호 수정을 눌러 변경·해제하세요." : "기간 제한 없이 최근 접속순입니다. 미접속 계정은 아래에 표시합니다. 사용 정지일은 관리자가 정지한 최근 시각입니다."}</p>
      {list.data?.members.some(member => member.stoppedAt === undefined) && <div className="acx-alert" data-testid="text-admin-server-update">사용 정지일 조회는 중앙 서버에 수정본을 반영해야 합니다. 아직 반영되지 않은 값은 추정해서 표시하지 않습니다.</div>}
      {notice && <div role="status" className="acx-good" data-testid="text-admin-update-result">{notice}</div>}
      <form className="acx-row" onSubmit={(e) => { e.preventDefault(); setQ(input.trim()); }}>
        <input className="acx-input" style={{ flex: "1 1 260px", maxWidth: 420 }} value={input} onChange={(e) => setInput(e.target.value)} placeholder="이름, 매장, 전화 뒷자리" data-testid="input-member-search" />
        <button className="acx-btn acx-btn-primary" data-testid="button-member-search">검색</button>
        <button type="button" className="acx-btn" disabled={list.isFetching} onClick={() => void list.refetch()} data-testid="button-admin-refresh">새로고침</button>
      </form>
      {!guest && !locked && <div className="acx-nav" style={{ marginTop: 12 }}>
        {FILTERS.map(([k, l]) => (
          <button key={k} className="acx-chip" data-on={filter === k} onClick={() => setFilter(k)} data-testid={`filter-${k}`}>{l}</button>
        ))}
      </div>}
      {list.isLoading ? (
        <><div className="acx-skel" /><div className="acx-skel" /><div className="acx-skel" /></>
      ) : list.isError ? (
        <div className="acx-alert">
          {errorText(list.error)}
          <div><button className="acx-btn acx-btn-sm" style={{ marginTop: 10 }} onClick={() => void list.refetch()} data-testid="button-members-retry">다시 조회</button></div>
        </div>
      ) : !members.length ? (
        <div className="acx-empty">{locked ? "현재 비밀번호 5회 오류로 잠긴 사용자가 없습니다." : "조건에 맞는 사용자가 없습니다."}</div>
      ) : (
        <>
          <div style={{ fontWeight: 700, marginBottom: 6 }} data-testid="text-member-total">총 {members.length}명 (기준일 {list.data?.today || today})</div>
          <div className="acx-scroll">
            <table className="acx-table">
              <thead>
                <tr><th>이름</th><th>매장</th><th>휴대폰</th><th>구분</th><th>무료/승인 상태</th><th>승인/체험 만료</th><th>현재 누적 비밀번호 오류</th><th>최초 접속</th><th>최근 접속</th><th>사용 정지일</th>{guest && <><th>정보 제공 동의</th><th>누적 접속</th></>}<th /></tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <MemberRow key={m.id} m={m} guest={guest} locked={locked} onUpdated={setNotice} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function MemberRow({ m, open, onToggle, guest, locked, onUpdated }: { m: AccessMember; open: boolean; onToggle: () => void; guest: boolean; locked: boolean; onUpdated: (message: string) => void }) {
  const [label, cls] = STATUS[m.status] ?? ["상태 확인 필요", "acx-b-info"];
  const until = m.role === "admin" ? null : m.accessUntil ?? [m.approvalUntil, m.trialUntil].filter((value): value is string => !!value).sort().at(-1);
  return (
    <>
      <tr data-open={open} data-testid={`row-member-${m.id}`}>
        <td><button type="button" className="acx-member-name" onClick={onToggle} aria-expanded={open} data-testid={`button-user-${m.id}`}>{m.name}</button></td>
        <td>{m.storeName || "-"}</td>
        <td className="acx-mono">{m.phone}</td>
        <td><span className="acx-badge acx-b-info">{ROLE_LABEL[m.role] ?? "권한 확인 필요"}</span></td>
        <td><span className={`acx-badge ${cls}`} data-testid={`status-member-${m.id}`}>{label}{m.blocked && m.status !== "blocked" ? " · 사용 중지" : ""}</span><div>{m.accessLabel}</div></td>
        <td className="acx-mono">{fmtDate(until)}</td>
        <td className="acx-mono">{m.failedAttempts}</td>
        <td className="acx-mono">{fmtDate(m.firstLoginAt)}</td>
        <td className="acx-mono">{fmtDate(m.lastLoginAt)}</td>
        <td className="acx-mono" title="관리자의 최근 사용 정지 시각이며, 정지 해제 후에도 기록을 유지합니다.">{m.stoppedAt === undefined ? "서버 확인 필요" : fmtDate(m.stoppedAt)}</td>
        {guest && <><td>{m.consentedAt ? `동의 · ${fmtDate(m.consentedAt)}` : "미동의"}</td><td>{m.loginCount ?? 0}회</td></>}
        <td><button className="acx-btn acx-btn-sm" onClick={onToggle} data-testid={`button-manage-${m.id}`}>{open ? "접기" : locked ? "비밀번호 수정" : "관리"}</button></td>
      </tr>
      {open && (
        <tr data-open="true"><td colSpan={guest ? 13 : 11}><MemberActions m={m} resetOnly={locked} onUpdated={onUpdated} /></td></tr>
      )}
    </>
  );
}

function MemberActions({ m, resetOnly = false, onUpdated }: { m: AccessMember; resetOnly?: boolean; onUpdated: (message: string) => void }) {
  const { run, pending } = useAccessAction();
  const sync = useSync();
  const [months, setMonths] = useState<1 | 6 | 12>(1);
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const saving = useRef(false);

  const go = async (input: Omit<AccessActionInput, "action" | "userId">, confirmText?: string) => {
    if (saving.current) return;
    if (confirmText && !window.confirm(confirmText)) return;
    saving.current = true;
    setMsg(null);
    try {
      const res = await run({ action: "member-update", userId: m.id, ...input });
      setMsg({ ok: true, text: res.message });
      onUpdated(`${m.name} · ${res.message}`);
    } catch (x) {
      setMsg({ ok: false, text: errorText(x) });
    } finally {
      setPw("");
      setShowPw(false);
      saving.current = false;
      sync();
    }
  };
  const guest = m.role === "guest";
  return (
    <div style={{ display: "grid", gap: 12, padding: "6px 0" }}>
      <div style={{ fontSize: 15, fontWeight: 600 }}>
        가입 {fmtDate(m.createdAt)} · 체험 시작 {fmtDate(m.trialStartedAt)} · 잠금 {fmtDate(m.lockedAt)} · 해제 {fmtDate(m.unlockedAt)}
      </div>
      <p className="acx-management-note">기간 승인·연장은 비밀번호 잠금과 사용 중지를 해제하지 않습니다. 잠금 해제·비밀번호 초기화도 사용 중지와 기존 승인 기간을 유지합니다.</p>
      {!resetOnly && <div className="acx-row">
        <span style={{ fontWeight: 700 }}>기간</span>
        <select className="acx-select" value={months} onChange={(e) => setMonths(Number(e.target.value) as 1 | 6 | 12)} data-testid={`select-months-${m.id}`}>
          <option value={1}>1개월</option><option value={6}>6개월</option><option value={12}>12개월</option>
        </select>
        {!guest && (
          <>
            <button className="acx-btn acx-btn-ok acx-btn-sm" disabled={pending} onClick={() => void go({ memberAction: "grant", months })} data-testid={`button-grant-${m.id}`}>오늘부터 승인</button>
            <button className="acx-btn acx-btn-sm" disabled={pending} onClick={() => void go({ memberAction: "extend", months })} data-testid={`button-extend-${m.id}`}>기간 연장</button>
          </>
        )}
        {(m.blocked ?? m.status === "blocked") ? (
          <button className="acx-btn acx-btn-sm" disabled={pending} onClick={() => void go({ memberAction: "unblock" })} data-testid={`button-unblock-${m.id}`}>사용 중지 해제</button>
        ) : (
          <button className="acx-btn acx-btn-danger acx-btn-sm" disabled={pending} onClick={() => void go({ memberAction: "block" }, `${m.name} 님의 사용을 중지할까요?`)} data-testid={`button-block-${m.id}`}>사용 중지</button>
        )}
      </div>}
      {!!m.lockedAt && <button type="button" className="acx-btn acx-btn-sm" disabled={pending} onClick={() => void go({ memberAction: "unlock" })} data-testid={`button-unlock-only-${m.id}`}>기존 비밀번호 유지 · 잠금만 해제</button>}
      <div className="acx-row">
        <div className="acx-pw-wrap" style={{ maxWidth: 390, flex: "1 1 280px" }}>
          <input type={showPw ? "text" : "password"} className="acx-input" style={{ height: 46 }} value={pw} onChange={(e) => setPw(e.target.value)} placeholder={guest ? "새 회원 비밀번호" : "새 비밀번호"} autoComplete="new-password" data-testid={`input-reset-password-${m.id}`} />
          <button type="button" className="acx-pw-toggle" onClick={() => setShowPw(v => !v)} disabled={pending} aria-label={showPw ? "비밀번호 숨기기" : "비밀번호 보기"} aria-pressed={showPw} data-testid={`button-toggle-reset-password-${m.id}`}>
            {showPw ? "숨김" : "보기"}
          </button>
        </div>
        {guest && !resetOnly ? (
          <button className="acx-btn acx-btn-primary acx-btn-sm" disabled={pending || !pw} onClick={() => void go({ memberAction: "promote", password: pw, months })} data-testid={`button-promote-${m.id}`}>정회원으로 승격 ({months}개월)</button>
        ) : (
          <button className="acx-btn acx-btn-primary acx-btn-sm" disabled={pending || !pw} onClick={() => void go({ memberAction: "unlock-reset", password: pw })} data-testid={`button-unlock-${m.id}`}>잠금 해제 + 비밀번호 초기화</button>
        )}
      </div>
      {pw.length > 0 && (
        <div className="acx-hint" data-testid={`text-reset-password-hint-${m.id}`}>
          저장 전에 '보기' 버튼으로 하이픈(-), 대소문자, 앞뒤 공백이 맞는지 확인해 주세요. (현재 {pw.length}자)
        </div>
      )}
      {msg && <div className={msg.ok ? "acx-good" : "acx-alert"} style={{ marginTop: 0 }}>{koreanSystemMessage(msg.text, "처리 결과를 확인해 주세요.")}</div>}
    </div>
  );
}

function Audit({ today }: { today: string }) {
  const [date, setDate] = useState(today);
  const params = { date: date || undefined };
  const a = useGetAccessAudit(params, { query: { queryKey: getGetAccessAuditQueryKey(params), refetchInterval: 3000 } });
  return (
    <>
      <div className="acx-panel acx-row">
        <span style={{ fontWeight: 700 }}>날짜</span>
        <input type="date" className="acx-input" style={{ maxWidth: 220, height: 46 }} value={date} onChange={(e) => setDate(e.target.value)} data-testid="input-audit-date" />
        <button className="acx-btn acx-btn-sm" onClick={() => setDate(today)} data-testid="button-audit-today">오늘</button>
        <button className="acx-btn acx-btn-sm" onClick={() => void a.refetch()} disabled={a.isFetching} data-testid="button-audit-refresh">{a.isFetching ? "조회 중..." : "다시 조회"}</button>
      </div>
      {a.isLoading ? (
        <div className="acx-panel"><div className="acx-skel" /><div className="acx-skel" /></div>
      ) : a.isError ? (
        <div className="acx-alert">{errorText(a.error)}</div>
      ) : a.data && (
        <>
          <div className="acx-panel">
            <div className="acx-h2">선택일 비밀번호 오류 ({a.data.errors.length}명)</div>
            <p className="acx-management-note">선택일 총 오류는 그날 발생한 비밀번호 불일치 합계입니다. 현재 누적 오류와 현재 계정 상태는 해제·정지·기간 만료를 반영한 최신 상태입니다. 잠금 후 재시도 등은 아래 접속 이력에 별도로 표시합니다.</p>
            {!a.data.errors.length ? <div className="acx-empty">이 날짜에는 오류가 없습니다.</div> : (
              <div className="acx-scroll">
                <table className="acx-table">
                  <thead><tr><th>이름</th><th>매장</th><th>휴대폰</th><th>구분</th><th>선택일 총 오류</th><th>현재 누적 오류</th><th>오류 시각</th><th>현재 계정 상태</th><th>잠금</th><th>해제</th></tr></thead>
                  <tbody>
                    {a.data.errors.map((r, i) => (
                      <tr key={`${r.userId ?? r.phone}-${i}`} data-testid={`row-error-${i}`}>
                        <td>{r.name}</td><td>{r.storeName || "-"}</td><td className="acx-mono">{r.phone}</td>
                        <td>{ROLE_LABEL[r.role] ?? "권한 확인 필요"}</td><td className="acx-mono">{r.count}</td>
                        <td className="acx-mono">{r.currentFailedAttempts ?? (r.userId ? "확인 필요" : "계정 없음")}</td>
                        <td className="acx-mono" style={{ fontSize: 14.5 }}>{r.times.map((t) => fmtDate(t).slice(11)).join(", ")}</td>
                        <td>{r.currentStatus ? <span className={`acx-badge ${STATUS[r.currentStatus]?.[1] ?? "acx-b-info"}`}>{STATUS[r.currentStatus]?.[0] ?? "상태 확인 필요"}{r.blocked && r.currentStatus !== "blocked" ? " · 사용 중지" : ""}</span> : r.userId ? (r.currentlyLocked ? "5회 잠금" : "잠금 없음 · 기간/정지 확인 필요") : "미등록 계정"}</td>
                        <td className="acx-mono">{fmtDate(r.lockedAt)}</td><td className="acx-mono">{fmtDate(r.unlockedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="acx-panel">
            <div className="acx-h2">접속·승인·해제 이력 ({a.data.events.length}건)</div>
            {!a.data.events.length ? <div className="acx-empty">이 날짜에는 이력이 없습니다.</div> : (
              <div className="acx-scroll">
                <table className="acx-table">
                  <thead><tr><th>시각</th><th>내용</th><th>이름</th><th>매장</th><th>휴대폰</th><th>구분</th><th>상세</th></tr></thead>
                  <tbody>
                    {a.data.events.map((ev) => (
                      <tr key={ev.id}>
                        <td className="acx-mono">{fmtDate(ev.at).slice(11)}</td><td><span className="acx-badge acx-b-info">{koreanSystemMessage(ev.kind, "관리 이력")}</span></td>
                        <td>{ev.name}</td><td>{ev.storeName || "-"}</td><td className="acx-mono">{ev.phone}</td>
                        <td>{ROLE_LABEL[ev.role] ?? "권한 확인 필요"}</td><td>{ev.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

function Files() {
  const { run, pending } = useAccessAction();
  const sync = useSync();
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<AccessImportRow[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [kind, setKind] = useState<GetAccessExportKind>("members");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [fmt, setFmt] = useState<"xlsx" | "csv">("xlsx");
  const [exp, setExp] = useState<{ ok: boolean; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);

  const clearFile = () => { setRows(null); setFileName(""); if (fileRef.current) fileRef.current.value = ""; };
  const pick = async (f: File | undefined) => {
    setMsg(null); setRows(null); setFileName(f?.name ?? "");
    if (!f) return;
    try { setRows(await parseRosterFile(f)); } catch (x) { setMsg({ ok: false, text: errorText(x) }); clearFile(); }
  };
  const doImport = async (e: FormEvent) => {
    e.preventDefault();
    if (!rows) return;
    setMsg(null);
    try {
      const res = await run({ action: "member-import", rows });
      setMsg({ ok: true, text: `${res.message}\n새로 추가 ${res.imported ?? 0}명 · 기존 정보 보존 ${res.preserved ?? 0}명` });
    } catch (x) { setMsg({ ok: false, text: errorText(x) }); }
    finally { clearFile(); sync(); }
  };
  const doExport = async () => {
    setExp(null); setExporting(true);
    try {
      const r = await getAccessExport({ kind, from: from || undefined, to: to || undefined });
      await saveTable(r.filename || `K99_${kind}`, r.headers, r.rows, fmt);
      setExp({ ok: true, text: `${r.rows.length}줄을 저장했습니다.` });
    } catch (x) { setExp({ ok: false, text: errorText(x) }); }
    finally { setExporting(false); }
  };

  return (
    <>
      <form className="acx-panel" onSubmit={doImport}>
        <div className="acx-h2">엑셀 명단 불러오기 (XLSX/CSV)</div>
        <div className="acx-info" style={{ marginTop: 0 }}>
          이름/회원이름, 휴대폰번호/전화번호, 비밀번호/비번, 구분을 읽습니다. 매장명은 선택입니다. 일반회원은 정회원으로 가져오며 새 관리자는 추가하지 않습니다. 복수 연락처는 휴대폰 우선, 휴대폰이 여러 개면 첫 번호를 사용합니다. 비밀번호는 원본 그대로 적용하고 기존 회원의 비밀번호·승인일·무료 이력은 보존합니다.
        </div>
        <div className="acx-row" style={{ marginTop: 12 }}>
          <button type="button" className="acx-btn acx-btn-sm" onClick={() => void downloadRosterTemplate("xlsx", "member")} data-testid="button-template-xlsx">양식 XLSX</button>
          <button type="button" className="acx-btn acx-btn-sm" onClick={() => void downloadRosterTemplate("csv", "member")} data-testid="button-template-csv">양식 CSV</button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv" className="acx-input" style={{ maxWidth: 380, height: 46, paddingTop: 8 }} onChange={(e) => void pick(e.target.files?.[0])} data-testid="input-import-file" />
        </div>
        {rows && <div className="acx-good">{fileName}: {rows.length}줄을 읽었습니다. 가져오기를 누르면 서버에서 검사합니다.</div>}
        {msg && <div className={msg.ok ? "acx-good" : "acx-alert"} style={{ whiteSpace: "pre-wrap" }}>{koreanSystemMessage(msg.text, "처리 결과를 확인해 주세요.")}</div>}
        <button className="acx-btn acx-btn-primary" style={{ marginTop: 14 }} disabled={pending || !rows?.length} data-testid="button-import">
          {pending ? "가져오는 중..." : "명단 가져오기"}
        </button>
      </form>
      <div className="acx-panel">
        <div className="acx-h2">내보내기</div>
        <div className="acx-row">
          <button className="acx-chip" data-on={kind === "members"} onClick={() => setKind("members")} data-testid="export-kind-members">회원 명단</button>
          <button className="acx-chip" data-on={kind === "logins"} onClick={() => setKind("logins")} data-testid="export-kind-logins">접속 기록</button>
          <span style={{ fontWeight: 700, marginLeft: 8 }}>기간</span>
          <input type="date" className="acx-input" style={{ maxWidth: 200, height: 46 }} value={from} onChange={(e) => setFrom(e.target.value)} data-testid="input-export-from" />
          <span style={{ fontWeight: 700 }}>~</span>
          <input type="date" className="acx-input" style={{ maxWidth: 200, height: 46 }} value={to} onChange={(e) => setTo(e.target.value)} data-testid="input-export-to" />
          <select className="acx-select" value={fmt} onChange={(e) => setFmt(e.target.value as "xlsx" | "csv")} data-testid="select-export-format">
            <option value="xlsx">XLSX</option><option value="csv">CSV</option>
          </select>
          <button className="acx-btn acx-btn-primary acx-btn-sm" onClick={() => void doExport()} disabled={exporting} data-testid="button-export">
            {exporting ? "만드는 중..." : "파일 저장"}
          </button>
        </div>
        {exp && <div className={exp.ok ? "acx-good" : "acx-alert"}>{exp.text}</div>}
      </div>
    </>
  );
}
