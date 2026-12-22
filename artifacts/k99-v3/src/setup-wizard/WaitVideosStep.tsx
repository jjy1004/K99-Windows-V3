import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, FolderCheck, FolderOpen } from "lucide-react";
import { setupWizardApi } from "./api";

const VIDEO_TARGETS = [
  { index: 0, fileName: "05_대기영상2.mp4", folderLabel: "03_모니터영상" },
  { index: 1, fileName: "01_가격정책.mp4", folderLabel: "03_모니터영상\\개별안내영상" },
  { index: 2, fileName: "02_세탁방법1.mp4", folderLabel: "03_모니터영상\\개별안내영상" },
  { index: 3, fileName: "03_드라이세탁.mp4", folderLabel: "03_모니터영상\\개별안내영상" },
  { index: 4, fileName: "04_운동화세탁.mp4", folderLabel: "03_모니터영상\\개별안내영상" },
] as const;

interface WaitVideosStepProps {
  onCompleted: () => void;
}

export function WaitVideosStep({ onCompleted }: WaitVideosStepProps) {
  const [preparing, setPreparing] = useState(false);
  const [folderReady, setFolderReady] = useState(false);
  const [promoFolderPath, setPromoFolderPath] = useState<string>("");
  const [individualFolderPath, setIndividualFolderPath] = useState<string>("");

  const [downloading, setDownloading] = useState(false);
  const [progressText, setProgressText] = useState<string>("");
  const [allDone, setAllDone] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [openingKind, setOpeningKind] = useState<"promo" | "individual" | null>(null);
  const [openedFiles, setOpenedFiles] = useState<{
    folderPath: string;
    files: { name: string; sizeBytes: number }[];
  } | null>(null);
  const autoNextTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (autoNextTimerRef.current) window.clearTimeout(autoNextTimerRef.current);
    };
  }, []);

  /** 5개 저장 완료 시 별도 이동 버튼 없이 곧바로 '기기 연결' 창 자동 오픈 */
  const triggerAutoMoveToDevice = () => {
    if (autoNextTimerRef.current) window.clearTimeout(autoNextTimerRef.current);
    autoNextTimerRef.current = window.setTimeout(() => {
      onCompleted();
    }, 650);
  };

  /** 1. 영상 폴더 준비 */
  const handlePrepareFolders = async () => {
    setPreparing(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await setupWizardApi.prepareWaitVideos();
      setPromoFolderPath(res.promoFolderPath);
      setIndividualFolderPath(res.individualFolderPath);
      if (res.state === "failed") {
        setErrorMessage(res.message);
        return;
      }
      setFolderReady(true);
      if (res.allAlreadyExist) {
        setAllDone(true);
        setProgressText("(5/5) 이미 5개 영상이 모두 저장되어 있습니다.");
        setStatusMessage("완료됨 · 이미 5개 영상이 저장되어 있습니다. '기기 연결' 창을 자동으로 엽니다.");
        triggerAutoMoveToDevice();
      } else {
        setStatusMessage(res.message);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "영상 폴더 준비 중 오류가 발생했습니다.");
    } finally {
      setPreparing(false);
    }
  };

  /** 2. 영상 5개 자동 배치 */
  const handleAutoDeploy = async () => {
    setDownloading(true);
    setHasFailed(false);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      // 먼저 5개 파일 존재 여부를 확인해 이미 모두 있으면 중복 다운로드 건너뜀
      const check = await setupWizardApi.prepareWaitVideos();
      setPromoFolderPath(check.promoFolderPath);
      setIndividualFolderPath(check.individualFolderPath);
      setFolderReady(true);

      if (check.allAlreadyExist) {
        setAllDone(true);
        setProgressText("(5/5) 5개 영상 모두 이미 저장됨");
        setStatusMessage("완료됨 · 5개 영상이 이미 저장되어 있습니다. '기기 연결' 창을 자동으로 엽니다.");
        triggerAutoMoveToDevice();
        return;
      }

      for (const item of VIDEO_TARGETS) {
        setProgressText(`(${item.index + 1}/5) ${item.fileName} 검증·저장 중...`);
        const res = await setupWizardApi.downloadOneWaitVideo(item.index);
        if (!res.ok) {
          setHasFailed(true);
          setProgressText(`(${item.index + 1}/5) ${item.fileName} 저장 취소됨 (잘못된 파일 0건)`);
          setErrorMessage(
            res.message ||
              `${item.fileName} 저장이 취소되었습니다(잘못된 파일 0건). 인터넷 연결을 확인한 뒤 [다시 시도]를 눌러 주세요.`,
          );
          return;
        }
      }

      setAllDone(true);
      setProgressText("(5/5) 5개 영상(.mp4) 검증·자동 배치 완료");
      setStatusMessage("완료됨 · 5개 영상(.mp4) 저장이 완료되었습니다. '기기 연결' 창을 자동으로 엽니다.");
      triggerAutoMoveToDevice();
    } catch (error) {
      setHasFailed(true);
      setProgressText("영상 저장이 취소되었습니다 (잘못된 파일 0건)");
      setErrorMessage(
        error instanceof Error
          ? `${error.message} 인터넷 연결을 확인한 뒤 [다시 시도]를 눌러 주세요.`
          : "영상 자동 배치가 취소되었습니다(잘못된 파일 0건). 인터넷 연결을 확인한 뒤 [다시 시도]를 눌러 주세요.",
      );
    } finally {
      setDownloading(false);
    }
  };

  /** 3. 폴더 확인 */
  const handleOpenFolder = async (folderKind: "promo" | "individual") => {
    setOpeningKind(folderKind);
    setErrorMessage(null);
    try {
      const res = await setupWizardApi.openWaitVideoFolder(folderKind);
      setStatusMessage(res.message);
      if (res.files && res.files.length > 0) {
        setOpenedFiles({ folderPath: res.folderPath, files: res.files });
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "폴더를 열지 못했습니다.");
    } finally {
      setOpeningKind(null);
    }
  };

  return (
    <div
      className="rounded-2xl border-2 border-primary/40 bg-background/70 p-5 sm:p-6 space-y-5"
      data-testid="section-wait-videos"
    >
      <div className="text-[20px] font-extrabold text-primary">
        ③ 대기 영상 및 개별 안내 영상 5종 자동 배치
      </div>

      {/* 3단계 한눈에 보기 바 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[16px] font-extrabold">
        <div
          className={`rounded-xl border-2 px-4 py-3 text-center ${
            folderReady
              ? "border-emerald-500 bg-emerald-50 text-emerald-950"
              : "border-primary bg-primary text-primary-foreground"
          }`}
        >
          1. 영상 폴더 준비
        </div>
        <div
          className={`rounded-xl border-2 px-4 py-3 text-center ${
            allDone
              ? "border-emerald-500 bg-emerald-50 text-emerald-950"
              : folderReady
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground"
          }`}
        >
          2. 영상 5개 자동 배치
        </div>
        <div
          className={`rounded-xl border-2 px-4 py-3 text-center ${
            allDone
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-muted-foreground"
          }`}
        >
          3. 폴더 확인
        </div>
      </div>

      {/* 1단계: 영상 폴더 준비 */}
      <div className="rounded-2xl border-2 bg-card p-5 space-y-3">
        <div className="text-[21px] font-extrabold text-foreground">1. 영상 폴더 준비</div>
        <button
          type="button"
          disabled={preparing || downloading}
          onClick={() => void handlePrepareFolders()}
          data-testid="button-videos-prepare"
          className={`h-16 w-full rounded-xl text-[20px] font-extrabold flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50 ${
            folderReady
              ? "border-2 border-emerald-500 bg-emerald-50 text-emerald-950"
              : "bg-primary text-primary-foreground shadow-md wizard-active-glow"
          }`}
        >
          {folderReady ? (
            <CheckCircle2 className="w-6 h-6 text-emerald-600" aria-hidden />
          ) : (
            <FolderCheck className="w-6 h-6 wizard-active-icon-glow" aria-hidden />
          )}
          {preparing ? "영상 폴더 준비 중..." : folderReady ? "완료됨 · 영상 폴더 준비 완료" : "영상 폴더 준비"}
        </button>
        {(promoFolderPath || individualFolderPath) && (
          <div className="space-y-1 text-[14.5px] font-bold text-muted-foreground break-all">
            {promoFolderPath && <div>• 대기 영상 폴더: {promoFolderPath}</div>}
            {individualFolderPath && <div>• 개별 안내 영상 폴더: {individualFolderPath}</div>}
          </div>
        )}
      </div>

      {/* 2단계: 영상 5개 자동 배치 */}
      <div className="rounded-2xl border-2 bg-card p-5 space-y-3">
        <div className="text-[21px] font-extrabold text-foreground">2. 영상 5개 자동 배치</div>
        <button
          type="button"
          disabled={downloading}
          onClick={() => void handleAutoDeploy()}
          data-testid="button-videos-download"
          className={`h-16 w-full rounded-xl text-[20px] font-extrabold flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 ${
            allDone
              ? "border-2 border-emerald-500 bg-emerald-50 text-emerald-950"
              : folderReady
                ? "bg-primary text-primary-foreground shadow-md wizard-active-glow"
                : "border-2 border-border bg-card text-muted-foreground hover:border-primary hover:text-primary"
          }`}
        >
          {allDone ? (
            <CheckCircle2 className="w-6 h-6 text-emerald-600" aria-hidden />
          ) : (
            <Download className={`w-6 h-6 ${folderReady ? "wizard-active-icon-glow" : ""}`} aria-hidden />
          )}
          {downloading
            ? progressText || "영상 5개 자동 배치 중..."
            : allDone
              ? "완료됨 · 영상 5개 자동 배치 완료"
              : hasFailed
                ? "다시 시도 · 영상 5개 자동 배치"
                : "영상 5개 자동 배치"}
        </button>

        {progressText && (
          <div
            data-testid="text-videos-progress"
            className="rounded-xl border-2 border-blue-400 bg-blue-50 px-4 py-3 text-[18px] font-extrabold text-blue-950"
          >
            {progressText}
          </div>
        )}
      </div>

      {/* 3단계: 폴더 확인 (5개 저장 완료 후 활성화) */}
      <div className="rounded-2xl border-2 bg-card p-5 space-y-3">
        <div className="text-[21px] font-extrabold text-foreground">3. 폴더 확인</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={!allDone || openingKind !== null}
            onClick={() => void handleOpenFolder("promo")}
            data-testid="button-videos-open-promo"
            className={`h-16 rounded-xl text-[18px] font-extrabold flex items-center justify-center gap-2 transition-colors disabled:opacity-40 ${
              allDone
                ? "bg-primary text-primary-foreground shadow-md ring-4 ring-primary/20"
                : "border-2 border-border bg-muted text-muted-foreground"
            }`}
          >
            <FolderOpen className="w-6 h-6" aria-hidden />
            {openingKind === "promo" ? "여는 중..." : "폴더 확인 (03_모니터영상)"}
          </button>
          <button
            type="button"
            disabled={!allDone || openingKind !== null}
            onClick={() => void handleOpenFolder("individual")}
            data-testid="button-videos-open-individual"
            className={`h-16 rounded-xl text-[18px] font-extrabold flex items-center justify-center gap-2 transition-colors disabled:opacity-40 ${
              allDone
                ? "border-2 border-primary bg-card text-primary hover:bg-primary/5"
                : "border-2 border-border bg-muted text-muted-foreground"
            }`}
          >
            <FolderOpen className="w-6 h-6" aria-hidden />
            {openingKind === "individual" ? "여는 중..." : "폴더 확인 (개별안내영상)"}
          </button>
        </div>
        {openedFiles && (
          <div
            data-testid="list-opened-folder-files"
            className="rounded-xl border-2 border-slate-200 bg-background p-3.5 space-y-1.5 text-[15px] font-bold"
          >
            <div className="text-primary break-all">{openedFiles.folderPath}</div>
            {openedFiles.files.map((f) => (
              <div key={f.name} className="flex items-center justify-between gap-2 text-foreground">
                <span>{f.name}</span>
                <span className="text-muted-foreground">{(f.sizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {statusMessage && (
        <div
          data-testid="message-videos-status"
          className="rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-[17px] font-extrabold text-emerald-950"
        >
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div
          data-testid="message-videos-error"
          className="rounded-xl border-2 border-amber-500 bg-amber-50 px-4 py-3 text-[17px] font-extrabold text-amber-950"
        >
          {errorMessage}
        </div>
      )}
    </div>
  );
}
