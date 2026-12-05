import { useRef, useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { AccessState } from "@workspace/api-client-react";
import { errorText, useAccessAction } from "./use-access";
import "./recovery-pin.css";

export function AdminPinSetup({ state, onClose }: { state: AccessState; onClose: () => void }) {
  const { run, pending } = useAccessAction();
  const [error, setError] = useState("");
  const busy = useRef(false);
  const own = state.user?.role === "admin" && state.user.id === state.admin?.id;
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); e.stopPropagation();
    if (busy.current || !own) return;
    const values = new FormData(e.currentTarget), pin = String(values.get("pin") ?? "");
    if (!/^[0-9]{6}$/.test(pin)) { setError("PIN은 숫자 6자리로 입력해 주세요."); return; }
    if (pin !== values.get("confirm")) { setError("두 PIN이 일치하지 않습니다."); return; }
    if (values.get("remembered") !== "on") { setError("PIN을 따로 기록하고 기억 안내를 확인해 주세요."); return; }
    busy.current = true; setError("");
    try { await run({ action: "pin-setup", pin }); }
    catch (cause) { setError(errorText(cause)); }
    finally { busy.current = false; }
  };
  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent style={{ zIndex: 120 }} className="acx-pin-dialog">
      <DialogTitle>관리자 본인 복구 PIN 최초 설정</DialogTitle>
      <DialogDescription>관리자 본인 계정의 비밀번호 5회 잠금을 해제할 숫자 6자리를 설정하세요. 다른 회원의 잠금을 해제하거나 기존 비밀번호를 바꾸는 기능이 아닙니다.</DialogDescription>
      {!own ? <p role="alert">현재 인증한 관리자의 본인 회원 계정으로 로그인한 뒤 다시 K99로 진입해 주세요. 다른 계정의 PIN을 대신 설정할 수 없습니다.</p>
        : <form onSubmit={submit} noValidate autoComplete="off" data-testid="form-pin-setup">
          <p className="acx-info">이 PIN은 화면에서 다시 조회할 수 없습니다. 안전한 곳에 따로 기록하고 기억해 주세요.</p>
          <label className="acx-label" htmlFor="setup-pin">본인 복구 PIN · 숫자 6자리</label>
          <input id="setup-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required autoFocus autoComplete="new-password" className="acx-input acx-mono" disabled={pending} data-testid="input-setup-pin" />
          <label className="acx-label" htmlFor="confirm-pin">PIN 다시 입력</label>
          <input id="confirm-pin" name="confirm" type="password" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required autoComplete="new-password" className="acx-input acx-mono" disabled={pending} data-testid="input-confirm-pin" />
          <label className="acx-check"><input type="checkbox" name="remembered" required disabled={pending} data-testid="checkbox-pin-remember" />PIN을 안전한 곳에 기록하고 기억하겠습니다.</label>
          {error && <p className="acx-alert" role="alert">{error}</p>}
          <button className="acx-btn acx-btn-primary acx-wide" disabled={pending} data-testid="button-save-pin">{pending ? "설정 중..." : "PIN 설정 후 관리자 화면 열기"}</button>
        </form>}
      <button className="acx-btn acx-wide" type="button" disabled={pending} onClick={onClose}>관리자 진입 닫기</button>
    </DialogContent>
  </Dialog>;
}

export function SelfPinRecovery({ phone, supported, onClose, onRecovered }: {
  phone: string; supported: boolean; onClose: () => void; onRecovered: (message: string) => void;
}) {
  const { run, pending } = useAccessAction();
  const [error, setError] = useState("");
  const busy = useRef(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); e.stopPropagation();
    if (busy.current || !supported) return;
    const pin = String(new FormData(e.currentTarget).get("pin") ?? "");
    if (!/^[0-9]{6}$/.test(pin)) { setError("PIN은 숫자 6자리로 입력해 주세요."); return; }
    busy.current = true; setError("");
    try {
      const result = await run({ action: "pin-unlock", phone, pin });
      onRecovered(result.message);
    } catch (cause) { setError(errorText(cause)); }
    finally { busy.current = false; }
  };
  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent style={{ zIndex: 120 }} className="acx-pin-dialog">
      <DialogTitle>비밀번호 5회 오류 · 관리자 본인 PIN 복구</DialogTitle>
      <DialogDescription>미리 설정한 본인 PIN으로 비밀번호 잠금만 해제합니다. 이후 기존 비밀번호로 다시 로그인해야 합니다. 일반 회원·타 계정·사용 중지 상태는 이 기능으로 해제되지 않습니다.</DialogDescription>
      <p className="acx-info">본인 계정: <strong className="acx-mono">{phone}</strong></p>
      {!supported && <p className="acx-alert" role="alert">연결된 중앙 인증 서버는 아직 PIN 복구를 지원하지 않습니다. 최신 중앙 서버와 저장 구조를 반영해야 사용할 수 있습니다. ZIP 교체만으로 운영 잠금이 풀리지 않습니다.</p>}
      <form onSubmit={submit} noValidate autoComplete="off" data-testid="form-pin-recovery">
        <label className="acx-label" htmlFor="recovery-pin">미리 설정한 본인 PIN · 숫자 6자리</label>
        <input id="recovery-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required autoFocus autoComplete="off" className="acx-input acx-mono" disabled={pending || !supported} data-testid="input-recovery-pin" />
        <p className="text-sm my-3">PIN 5회 오류 시 PIN 복구만 15분 제한됩니다. PIN을 설정하지 않았거나 잊었다면 다른 관리자에게 기존 방식의 잠금 해제를 요청하세요.</p>
        {error && <p className="acx-alert" role="alert" data-testid="text-pin-error">{error}</p>}
        <button className="acx-btn acx-btn-primary acx-wide" disabled={pending || !supported} data-testid="button-unlock-pin">{pending ? "확인 중..." : "본인 잠금 해제 후 비밀번호 재로그인"}</button>
      </form>
      <button className="acx-btn acx-wide" type="button" disabled={pending} onClick={onClose}>닫기</button>
    </DialogContent>
  </Dialog>;
}
