import { useState } from "react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { Link } from "wouter";
import { Clapperboard, RotateCw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetMonitorVideoLibraryQueryKey, useRefreshMonitorVideoLibrary } from "@workspace/api-client-react";
import { useWorkspace } from "@/hooks/use-k99";
import { monitorVideoTitle, openCustomerVideo, useMonitorVideos, videoSource, type VideoKey } from "@/lib/customer-display";
import { errMsg, uid } from "@/lib/k99";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

function VideoLibrary({ close }: { close: () => void }) {
  const workspace = useWorkspace(), library = useMonitorVideos(), refresh = useRefreshMonitorVideoLibrary(), qc = useQueryClient();
  const [selected, setSelected] = useState<VideoKey | null>(null);
  const [status, setStatus] = useState("");
  const settings = workspace.data?.settings, data = library.data;
  const entry = data?.slots.find(slot => slot.legacyKey === selected);
  const source = settings && selected ? videoSource(settings, selected, data) : null;
  const file = data?.files.find(file => file.selected && file.slot === entry?.number);
  const playbackPath = source?.url?.startsWith("/api/videos/files/") && file && data
    ? `${file.folder === "individual" ? data.individualPath : data.promoPath}\\${file.name}` : source?.raw;
  const play = (key: VideoKey, label: string) => {
    setSelected(key); setStatus("");
    if (!settings) return;
    const source = videoSource(settings, key, data), waiting = videoSource(settings, "waiting", data);
    if (!source.url) return;
    const opened = openCustomerVideo({ key, label, url: source.url, playId: uid() },
      waiting.url ? { key: "waiting", label: monitorVideoTitle("waiting", data), url: waiting.url } : undefined,
      settings.storeName);
    setStatus(opened ? "고객창 큰 화면에 재생을 요청했습니다. 영상 종료 후 대기 홍보 영상이 무음으로 반복됩니다." : "고객창을 열지 못했습니다. 브라우저의 팝업 허용 설정을 확인해 주세요.");
  };
  const reload = async () => {
    setStatus("");
    try {
      const next = await refresh.mutateAsync();
      qc.setQueryData(getGetMonitorVideoLibraryQueryKey(), next);
      setStatus(next.local ? "영상 목록을 새로고침했습니다." : next.message);
    } catch (error) { setStatus(`새로고침 실패: ${errMsg(error)}`); }
  };
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">
      <button type="button" className="chip inline-flex items-center gap-2" disabled={refresh.isPending} onClick={() => void reload()} data-testid="button-library-refresh"><RotateCw className="w-4 h-4" />{refresh.isPending ? "새로고침 중" : "영상 목록 새로고침"}</button>
      <Link href="/settings?section=videos" onClick={close} className="chip inline-flex">영상 폴더·교체 안내</Link>
    </div>
    {(workspace.isLoading || library.isLoading) && <p role="status">영상 목록을 불러오고 있습니다.</p>}
    {(workspace.isError || library.isError) && <p role="alert" className="text-destructive">영상 정보를 불러오지 못했습니다. <button className="underline" onClick={() => { void workspace.refetch(); void library.refetch(); }}>다시 시도</button></p>}
    {status && <p role="status" className="rounded border p-3">{koreanSystemMessage(status, "영상 목록 확인 결과를 확인해 주세요.")}</p>}
    {data && !data.local && <p className="rounded border p-3">{data.message}</p>}
    {data && <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
      {data.slots.map(slot => {
        const connected = settings && videoSource(settings, slot.legacyKey, data).url;
        return <button type="button" key={slot.number} className="chip !h-auto min-h-16 p-3 text-left whitespace-normal" data-on={selected === slot.legacyKey} aria-pressed={selected === slot.legacyKey} onClick={() => play(slot.legacyKey, monitorVideoTitle(slot.legacyKey, data))} data-testid={`button-library-video-${slot.number}`}>
          <span className="block">{slot.number}. {monitorVideoTitle(slot.legacyKey, data)}</span>
          <span className="block text-sm">{connected ? "고객창 큰 화면 재생" : "매장 파일 확인 필요"}</span>
        </button>;
      })}
    </div>}
    {entry && settings && <>
      <h3 className="font-bold">{entry.number}. {entry.title}</h3>
      {entry.warning && <p role="alert" className="text-destructive">{entry.warning}</p>}
      {!source?.url && <p role="status" className="rounded border p-4">{data?.local ? "이 번호의 영상이 연결되지 않았습니다. 기존 영상 폴더의 파일을 확인하고 목록을 새로고침해 주세요." : "매장 PC에서 실행하면 기존 영상 폴더의 파일을 선택해 재생할 수 있습니다."}</p>}
      {playbackPath && <p className="text-sm break-all" data-testid="video-playback-path">재생 경로: {playbackPath}</p>}
    </>}
    {!selected && data && <p>위 목록에서 재생할 영상을 선택하세요.</p>}
  </div>;
}

export function VideoLibraryButton({ className }: { className: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={className} onClick={() => setOpen(true)} data-testid="button-eco-영상"><Clapperboard className="w-[18px] h-[18px] shrink-0" /><span>영상 5종</span></button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="!max-w-5xl w-[96vw]" aria-describedby="video-library-description">
        <DialogHeader><DialogTitle>안내·교육·홍보 영상 5종</DialogTitle><DialogDescription id="video-library-description">선택한 영상은 고객창 큰 화면에서 재생합니다. 기존 영상 폴더와 고객 데이터는 변경하지 않습니다.</DialogDescription></DialogHeader>
        {open && <VideoLibrary close={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  </>;
}
