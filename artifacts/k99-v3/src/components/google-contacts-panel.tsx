import { useEffect, useRef, useState } from "react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { ContactRound, Link2, LoaderCircle, Save, Unplug } from "lucide-react";
import { googleContactsError, useGoogleContacts } from "@/hooks/use-google-contacts";

export function GoogleContactsPanel() {
  const { status, credentials, connect, disconnect } = useGoogleContacts();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [message, setMessage] = useState("");
  const [authorizationUrl, setAuthorizationUrl] = useState("");
  const initialized = useRef(false);
  const data = status.data;
  useEffect(() => { setMessage(""); }, [data?.message]);
  useEffect(() => {
    if (!data || initialized.current) return;
    initialized.current = true;
    setClientId(data.clientId);
  }, [data]);
  useEffect(() => { if (data?.connected && !data.connecting) setAuthorizationUrl(""); }, [data?.connected, data?.connecting]);
  const pending = credentials.isPending || connect.isPending || disconnect.isPending || !!data?.busy;
  async function save() {
    setMessage("");
    try {
      const result = await credentials.mutateAsync({ data: { clientId, clientSecret: clientSecret || undefined } });
      setMessage(result.message);
    } catch (error) { setMessage(googleContactsError(error)); }
    finally { setClientSecret(""); }
  }
  async function authorize() {
    setMessage("");
    // 실제 사용자 클릭 시 새 브라우저 창을 확보한다. 토큰은 이 창이나 화면에 반환하지 않는다.
    const popup = window.open("about:blank", "_blank");
    if (popup) popup.opener = null;
    try {
      const result = await connect.mutateAsync();
      if (new URL(result.authorizationUrl).origin !== "https://accounts.google.com") throw new Error("Google 승인 주소를 확인하지 못했습니다.");
      setAuthorizationUrl(result.authorizationUrl);
      if (popup) popup.location.href = result.authorizationUrl;
      setMessage("Google 창에서 매장 휴대폰과 같은 계정을 선택하고 주소록 접근을 허용해 주세요.");
    } catch (error) { popup?.close(); setMessage(googleContactsError(error)); }
  }
  async function unlink() {
    if (!window.confirm("Google 주소록 연결을 해제할까요? 기존 Google 연락처와 세탁 고객 자료는 삭제하지 않습니다.")) return;
    setMessage("");
    try {
      const result = await disconnect.mutateAsync();
      setAuthorizationUrl("");
      setMessage(result.message);
    } catch (error) { setMessage(googleContactsError(error)); }
  }
  return <section id="google-contacts" className="rounded-lg border-2 border-primary/40 bg-card p-5 space-y-4" data-testid="google-contacts-panel">
    <h3 className="flex items-center gap-2 text-xl font-bold"><ContactRound className="size-7" />Google 주소록 · 휴대폰 연락처 동기화</h3>
    <div role="status" className={`rounded-md border-2 p-4 text-xl font-bold ${data?.connected ? "border-emerald-700 bg-emerald-50 text-emerald-950" : "border-amber-700 bg-amber-50 text-amber-950"}`} data-testid="google-contacts-status">
      {status.isLoading ? "Google 주소록 연결 확인 중" : data?.connecting ? "Google 승인 대기 중 · 열린 Google 창을 확인하세요"
        : data?.connected ? "구글 주소록 연결됨 (자동 동기화 가능)" : "구글 주소록 연결 필요"}
    </div>
    {status.isError && <p role="alert" className="text-lg font-semibold text-destructive">{googleContactsError(status.error)} <button type="button" className="underline" onClick={() => void status.refetch()}>다시 확인</button></p>}
    {data && !data.available && <p className="text-lg font-semibold">{koreanSystemMessage(data.message, "주소록 연결 상태를 확인해 주세요.")}</p>}
    <p className="text-base leading-relaxed">처음 한 번 연결한 뒤 상단의 <strong>연락처 동기화</strong>를 누르세요. 기존 번호는 건너뛰고 신규 고객의 <strong>이름·전화번호만</strong> Google 주소록에 저장합니다. 기존 연락처를 수정하거나 삭제하지 않습니다. 최초 연결 때 저장 고객 정보가 Google에 전달됨을 확인해 주세요.</p>
    <div className="grid gap-4">
      <label className="grid gap-1.5 text-base font-bold">Google Cloud 데스크톱 앱 클라이언트 ID
        <input className="field !h-12 !text-base" type="text" name="google-client-id" lang="en" data-korean-text="false"
          autoComplete="off" autoCapitalize="none" spellCheck={false} value={clientId} maxLength={256}
          disabled={!data?.available || !!data.connected || pending || !!data.connecting}
          onChange={event => setClientId(event.target.value)} data-testid="input-google-client-id" />
      </label>
      <label className="grid gap-1.5 text-base font-bold">클라이언트 시크릿 {data?.configured ? "· 저장됨, 변경할 때만 입력" : ""}
        <input className="field !h-12 !text-base" type="password" name="google-client-secret" lang="en" data-korean-text="false"
          autoComplete="new-password" spellCheck={false} value={clientSecret} maxLength={2048}
          disabled={!data?.available || !!data.connected || pending || !!data.connecting}
          onChange={event => setClientSecret(event.target.value)} data-testid="input-google-client-secret" />
      </label>
    </div>
    <div className="flex flex-wrap gap-3">
      <button type="button" className="chip !h-12 !text-base !px-4" disabled={!data?.available || data.connected || data.connecting || pending || !clientId}
        onClick={() => void save()} data-testid="button-google-credentials-save"><Save className="size-5" />연결 정보 저장</button>
      <button type="button" className="chip !h-12 !text-base !px-4" data-on="true" disabled={!data?.available || !data.configured || pending}
        onClick={() => void authorize()} data-testid="button-google-connect">{connect.isPending ? <LoaderCircle className="size-5 animate-spin" /> : <Link2 className="size-5" />}{data?.connected || data?.connecting ? "Google 주소록 재연결" : "Google 주소록 연결하기"}</button>
      <button type="button" className="chip !h-12 !text-base !px-4" disabled={!data?.available || (!data.connected && !data.connecting) || pending}
        onClick={() => void unlink()} data-testid="button-google-disconnect"><Unplug className="size-5" />연결 해제</button>
    </div>
    {authorizationUrl && <p className="text-base"><a className="font-bold underline text-primary" href={authorizationUrl} target="_blank" rel="noopener noreferrer">Google 승인 창 다시 열기</a> · 연결 완료 여부는 이 화면에서 자동 확인합니다.</p>}
    {(message || data?.message) && <p role="status" className="rounded border bg-muted p-3 text-base leading-relaxed" data-testid="google-contacts-notice">{koreanSystemMessage(message || data?.message || "", "주소록 처리 결과를 확인해 주세요.")}</p>}
    <details className="text-base leading-relaxed">
      <summary className="cursor-pointer font-bold">최초 Google Cloud 설정 및 휴대폰 확인 방법</summary>
      <ol className="list-decimal pl-6 mt-3 space-y-2">
        <li>Google Cloud에서 프로젝트를 만들고 <strong>People API</strong>를 사용 설정합니다. OAuth 동의 화면과 사용자를 설정한 뒤 <strong>데스크톱 앱</strong> 유형의 클라이언트 ID·시크릿을 발급받으세요. 웹 애플리케이션용 클라이언트는 이 Windows 연결 방식과 다릅니다.</li>
        <li>위 입력란에 저장하고 연결을 승인합니다. 이 PC의 Windows 사용자 암호화 보관소에만 보관하며 고객 DB·사진·CSV·검정판 ZIP에는 넣지 않습니다. 같은 Windows 사용자로 실행해야 합니다.</li>
        <li>Google 동의 화면이 <strong>테스트 상태</strong>이면 주소록 권한의 갱신 토큰이 통상 7일 후 만료될 수 있습니다. 지속 사용에는 Google 게시·검증 정책을 확인하세요. 권한 철회·보안 정책 변경 시에는 재연결이 필요합니다.</li>
        <li>휴대폰에 <strong>승인한 것과 같은 Google 계정</strong>을 추가하고 연락처 동기화를 켠 뒤, 휴대폰 연락처 앱에서 신규 연락처를 확인하세요. USB 연결이나 같은 Wi-Fi만으로 저장되는 방식이 아닙니다.</li>
        <li>카카오톡의 연락처 권한·자동 친구 추가를 켜고 친구 목록을 새로고침하세요. 상대방의 전화번호 친구 추가 허용 여부 등에 따라 친구 추가가 제한될 수 있으며 메시지는 자동 발송하지 않습니다.</li>
        <li>결과 확인 보류는 중복 방지를 위한 상태입니다. Google 주소록 반영 여부를 확인한 후 다시 동기화하세요. 계속 보류되면 임의 재등록하지 말고 확인을 요청해 주세요. 기존 고객 CSV 다운로드는 비상용으로 그대로 사용할 수 있습니다.</li>
      </ol>
    </details>
  </section>;
}
