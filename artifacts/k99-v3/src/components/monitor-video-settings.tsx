import { useState } from "react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, FolderOpen, RotateCw } from "lucide-react";
import { getGetMonitorVideoLibraryQueryKey, useOpenMonitorVideoFolder, useRefreshMonitorVideoLibrary, type StoreSettings } from "@workspace/api-client-react";
import { notifyMonitorVideosRefreshed, useMonitorVideos, videoSource } from "@/lib/customer-display";
import { errMsg } from "@/lib/k99";

export function MonitorVideoSettings({ settings }: { settings: StoreSettings }) {
  const q = useMonitorVideos(), refresh = useRefreshMonitorVideoLibrary(), open = useOpenMonitorVideoFolder(), qc = useQueryClient();
  const [status, setStatus] = useState("");
  const busy = refresh.isPending || open.isPending;
  const reload = async () => {
    setStatus("");
    try {
      const data = await refresh.mutateAsync();
      qc.setQueryData(getGetMonitorVideoLibraryQueryKey(), data);
      await qc.invalidateQueries({ queryKey: getGetMonitorVideoLibraryQueryKey() });
      notifyMonitorVideosRefreshed();
      setStatus(data.local ? "영상 목록을 새로고침했습니다. 접수 창과 고객 화면 제목에 실제 폴더 기준 목록을 즉시 반영했습니다." : data.message);
    } catch (e) { setStatus(`영상 목록 새로고침 실패 (기존 저장 설정은 그대로 보존됩니다): ${errMsg(e)}`); }
  };
  const folder = async (kind: "individual" | "promo") => {
    setStatus("");
    try {
      const r = await open.mutateAsync({ kind });
      setStatus(`${koreanSystemMessage(r.message, "영상 폴더 처리 결과를 확인해 주세요.")} · ${r.path}`);
      await qc.invalidateQueries({ queryKey: getGetMonitorVideoLibraryQueryKey() });
    }
    catch (e) { setStatus(`폴더 열기 실패: ${errMsg(e)}`); }
  };
  const copyPath = async (value: string) => {
    try { await navigator.clipboard.writeText(value); setStatus(`폴더 경로를 복사했습니다: ${value}`); }
    catch { setStatus(`경로를 복사하지 못했습니다. 아래 경로를 선택해 복사하세요: ${value}`); }
  };
  const data = q.data;
  return <section className="rounded-lg border bg-card p-4 space-y-4" data-testid="monitor-video-settings">
    <h3 className="font-semibold">2 · 1~4번 안내 영상 · 5번 대기 홍보 영상</h3>
    <p className="rounded border p-3 text-base font-bold" data-testid="text-monitor-video-audio-policy">1~4번 개별 영상: 소리 켜짐 · 5번 대기 홍보 영상: 무음 반복. 저장·새로고침 후에도 같은 규칙이 적용됩니다.</p>
    <div className="rounded border bg-accent/30 p-3 text-sm space-y-1">
      <p>1~4번 개별 안내 영상 폴더를 열고 바꿀 번호만 넣으세요. 예: 02_우리 매장 세탁과정</p>
      <p>01_소개톡 ~ 04_항목톡 형식으로 번호마다 파일 하나만 넣으세요.</p>
      <p>영상 목록 새로고침을 누르면 접수창과 고객 화면 제목에 번호를 뺀 제목이 반영됩니다. 없는 번호는 기본 영상·제목을 씁니다. 삭제 후 새로고침하면 기본값으로 돌아갑니다.</p>
      <p>5번은 아래 표시된 기존 대기 홍보 폴더를 사용합니다. 예: 05_우리 매장 홍보.mp4. 다른 홍보 파일이 있어도 05_제목 형식을 우선합니다. 1~4번 파일은 별도 개별 안내 영상 폴더에만 넣으세요.</p>
      <p className="font-semibold">파일을 받은 뒤 탐색기 창을 닫고 [영상 목록 새로고침]을 누르세요</p>
    </div>
    <p className="text-xs text-muted-foreground">확장자를 제외한 기본 이름으로 인식·표시합니다. 실제 파일에 확장자가 있거나 없어도 같은 번호로 인식합니다. 번호가 중복되면 임의 선택하지 않고 경고와 기본값을 표시합니다. 실제 영상 파일을 생성·업로드하지 않습니다.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="chip inline-flex items-center gap-2" disabled={busy} onClick={() => void folder("individual")} data-testid="button-open-guide-video-folder"><FolderOpen className="w-4 h-4" />1~4번 개별 교체 폴더</button>
      <button type="button" className="chip inline-flex items-center gap-2" disabled={busy} onClick={() => void folder("promo")} data-testid="button-open-promo-video-folder"><FolderOpen className="w-4 h-4" />5번 대기 홍보 폴더</button>
      <button type="button" className="chip inline-flex items-center gap-2" disabled={busy} onClick={() => void reload()} data-testid="button-refresh-video-list"><RotateCw className="w-4 h-4" />{refresh.isPending ? "새로고침 중" : "영상 목록 새로고침"}</button>
    </div>
    {status && <p className="rounded border p-3 text-sm" role="status">{koreanSystemMessage(status, "영상 폴더 처리 결과를 확인해 주세요.")}</p>}
    {q.isLoading && <p className="text-sm">영상 목록을 확인하고 있습니다…</p>}
    {q.isError && <div role="alert" className="text-sm text-destructive">영상 목록을 불러오지 못했습니다. {errMsg(q.error)} <button className="underline" onClick={() => void q.refetch()}>다시 시도</button></div>}
    {data && <>
      <p className="rounded border p-3 text-sm">{data.message}</p>
      <dl className="grid gap-2 text-xs break-all">
        <div><dt className="font-semibold">영상 전용 기준 경로</dt><dd>{data.root}</dd></div>
        <div><dt className="font-semibold">1~4번 개별 교체 폴더</dt><dd className="space-y-2"><p className="select-all text-base font-semibold" data-testid="text-guide-video-path">{data.individualPath}</p><button type="button" className="chip inline-flex items-center gap-2" onClick={() => void copyPath(data.individualPath)} data-testid="button-copy-guide-video-path"><Copy className="w-4 h-4" />개별 폴더 경로 복사</button></dd></div>
        <div><dt className="font-semibold">5번 대기 홍보 폴더</dt><dd className="space-y-2"><p className="select-all text-base font-semibold" data-testid="text-promo-video-path">{data.promoPath}</p><button type="button" className="chip inline-flex items-center gap-2" onClick={() => void copyPath(data.promoPath)} data-testid="button-copy-promo-video-path"><Copy className="w-4 h-4" />홍보 폴더 경로 복사</button></dd></div>
      </dl>
      <p className="text-xs text-muted-foreground">기존 영상 폴더는 그대로 사용합니다. 새 PC는 D:\K99를 우선하며, D 드라이브가 없으면 Windows 사용자 데이터 폴더를 사용합니다. 폴더 열기를 누르면 상위·하위 폴더를 자동 생성합니다. 사진 저장 경로는 변경하지 않습니다.</p>
      {data.warnings.map((w, i) => <p key={i} className="text-xs text-destructive">{w}</p>)}
      <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="table-video-slots">
        <thead><tr className="text-left"><th className="p-2">번호</th><th>현재 적용 제목</th><th>연결 키</th><th>적용 상태</th></tr></thead>
        <tbody>{data.slots.map(slot => {
          const src = videoSource(settings, slot.legacyKey, data);
          return <tr key={slot.number} className="border-t"><td className="p-2">{slot.number}</td><td className="py-2">{slot.title}{slot.warning && <p className="mt-1 text-xs text-destructive">{slot.warning}</p>}</td><td className="num">{slot.key}</td><td>{slot.source === "replacement" ? "개별 교체 영상" : slot.source === "promo" ? "폴더 대기 홍보 영상" : slot.number === 5 ? "기본 대기 홍보 영상" : "기본 영상"}<p className="text-xs text-muted-foreground">{src.url ? "연결됨" : src.raw ? "기존 주소 확인 필요" : "원본 미등록"}</p></td></tr>;
        })}</tbody>
      </table></div>
      <details className="rounded border p-3 text-sm" open={data.files.length > 0}>
        <summary className="cursor-pointer font-semibold">폴더 파일 목록 · {data.files.length}개</summary>
        {!data.files.length ? <p className="mt-2 text-xs text-muted-foreground">{data.local ? "인식된 영상 파일이 없습니다." : "매장 PC 폴더 목록은 로컬 실행 후 확인할 수 있습니다."}</p> : <ul className="mt-2 space-y-2">{data.files.map((f, i) => <li key={i} className="rounded border p-2 text-xs"><b>{f.baseName}</b> · {f.folder === "individual" ? "개별 안내" : "대기 홍보"} · {f.selected ? "적용 중" : "미적용"}{f.warning && <p className="mt-1 text-destructive">{f.warning}</p>}</li>)}</ul>}
      </details>
    </>}
    <details className="rounded border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">고객 화면에 홍보 영상 넣는 방법</summary>
      <ol className="mt-3 list-decimal pl-5 space-y-2">
        <li>매장 Windows PC에서 K99 로컬 앱을 실행하고 ‘5번 대기 홍보 폴더’를 엽니다.</li>
        <li>받은 홍보 영상을 해당 폴더에 직접 복사합니다. 1~4번 안내 파일은 ‘개별안내영상’ 하위 폴더에만 넣습니다.</li>
        <li>파일 교체는 열린 화면에서 약 3초 간격으로 확인합니다. 바로 적용하려면 ‘영상 목록 새로고침’을 누르세요. 대기 홍보 파일이 여러 개면 05_제목 형식 우선, 같은 우선순위는 파일명 순 첫 파일이 연결됩니다.</li>
        <li>접수창에서 ‘고객화면 열기’ 후 ‘대기 홍보 영상’에 해당하는 버튼을 누릅니다. 교체 파일을 삭제하고 새로고침하면 기존 기본 연결로 돌아갑니다.</li>
        <li>브라우저에서 자동 재생이 막히면 고객 화면의 재생 버튼을 직접 누릅니다. 기본 원본·주소가 미등록이면 임의 영상 대신 미등록 상태를 표시합니다.</li>
      </ol>
    </details>
  </section>;
}
