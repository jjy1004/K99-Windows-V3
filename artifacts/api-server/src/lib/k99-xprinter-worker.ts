import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { runDesktopScript } from "./k99-desktop";
import {
  INTERACTIVE_TAG_PORT,
  SILENT_TAG_SCRIPT,
  VIRTUAL_TAG_DRIVER,
  XPRINTER_TAG_PRINTER,
} from "./k99-tag-silent-script";

const XPRINTER_RE = new RegExp(XPRINTER_TAG_PRINTER, "i");

/** Xprinter(XP-TT374B / XP-TT434B 등) 선택 여부. TSC나 빈 설정은 항상 false를 반환한다. */
export function isXprinterPrinter(labelPrinter: string | undefined): boolean {
  return typeof labelPrinter === "string" && XPRINTER_RE.test(labelPrinter.trim());
}

/** Xprinter 연속 용지 하단 여백: 약 20mm (20 / 25.4 * 100 ≈ 79 hundredths-of-inch). */
export const XPRINTER_BOTTOM_MARGIN_HUNDREDTHS = 79;

/**
 * Xprinter 전용 상주 PowerShell 워커 스크립트.
 * - System.Drawing 1회 로드 후 stdin/stdout JSON 라인으로 반복 처리
 * - 프린터 검증·PaperSize 결과를 60초 TTL 캐시 (오류 시 즉시 무효화)
 * - 연속 용지 하단에 약 2cm(20mm, +79) 여백을 추가하고 라벨 본문·QR 비율은 그대로 유지
 */
export const XPRINTER_WORKER_SCRIPT = String.raw`$ErrorActionPreference="Stop"
[Console]::InputEncoding=[Text.Encoding]::UTF8
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
$cacheKey=""
$cacheAt=[DateTime]::MinValue
$cachedPrinter=""
$cachedPaperSize=$null
$cachedImageHeight=177
$cachedFeedHeight=256
function Normalize-LabelName([string]$value){return (($value.Normalize([Text.NormalizationForm]::FormC).Trim()) -replace '\s+',' ')}
function Clear-XprinterCache(){
  $script:cacheKey=""
  $script:cacheAt=[DateTime]::MinValue
  $script:cachedPrinter=""
  $script:cachedPaperSize=$null
}
while($null -ne ($line=[Console]::In.ReadLine())){
  if([string]::IsNullOrWhiteSpace($line)){continue}
  $attempted=$false
  $document=$null
  try {
    $job=$line | ConvertFrom-Json
    if($job.silent -ne $true){throw "무인 출력 요청이 아닙니다"}
    $selected=([string]$job.printer).Trim()
    $pages=@($job.pages)
    $imageHeight=177
    if($pages.Count -gt 0){
      $probe=[System.Drawing.Image]::FromFile([string]$pages[0])
      try{if($probe.Height -gt 600){$imageHeight=236}}finally{$probe.Dispose()}
    }
    $feedHeight=$imageHeight + ${XPRINTER_BOTTOM_MARGIN_HUNDREDTHS}
    $key=$selected + "|" + $imageHeight
    $now=[DateTime]::UtcNow
    $useCache=($script:cacheKey -eq $key) -and ($null -ne $script:cachedPaperSize) -and (($now - $script:cacheAt).TotalSeconds -lt 60)
    if($useCache){
      $printer=$script:cachedPrinter
      $paperSize=$script:cachedPaperSize
    } else {
      $installed=@([System.Drawing.Printing.PrinterSettings]::InstalledPrinters)
      $devices=@(Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop)
      $exact=@($installed | Where-Object {$selected -and (Normalize-LabelName $_) -eq (Normalize-LabelName $selected)})
      if($exact.Count -gt 1){Clear-XprinterCache; (@{state="failed";message="같은 이름으로 구분되는 라벨 프린터가 여러 대입니다. Windows 장치 이름을 구분해 주세요. 임의 장치로 출력하지 않았습니다."}|ConvertTo-Json -Compress); [Console]::Out.Flush(); continue}
      if($exact.Count -eq 1){$printer=$exact[0]}else{
        $candidates=@($devices | Where-Object {
          ($installed -contains $_.Name) -and
          (($_.Name -imatch '${XPRINTER_TAG_PRINTER}') -or ($_.DriverName -imatch '${XPRINTER_TAG_PRINTER}')) -and
          ![string]::IsNullOrWhiteSpace([string]$_.PortName) -and
          ($_.PortName -inotmatch '${INTERACTIVE_TAG_PORT}') -and
          ($_.DriverName -inotmatch '${VIRTUAL_TAG_DRIVER}')
        } | Sort-Object @{Expression={if($_.Default){0}else{1}}},Name)
        if($candidates.Count -eq 0){Clear-XprinterCache; (@{state="not-installed";message="설치된 실제 Xprinter 라벨 프린터를 찾지 못했습니다. 프린터 이름·USB 연결·드라이버를 확인하세요. 다른 종류의 프린터나 인쇄창으로 대체하지 않았습니다."}|ConvertTo-Json -Compress); [Console]::Out.Flush(); continue}
        if($candidates.Count -gt 1){Clear-XprinterCache; (@{state="failed";message="Xprinter 라벨 프린터가 여러 대입니다. 사용할 Windows 장치 이름을 매장 설정의 프린터 이름과 같게 지정해 주세요."}|ConvertTo-Json -Compress); [Console]::Out.Flush(); continue}
        $printer=$candidates[0].Name
      }
      $status=$devices | Where-Object {$_.Name -eq $printer}
      if(!$status -or @($status).Count -ne 1){Clear-XprinterCache; (@{state="failed";message="설정한 Xprinter의 포트 정보를 확인하지 못했습니다. Windows 프린터 연결을 확인해 주세요."}|ConvertTo-Json -Compress); [Console]::Out.Flush(); continue}
      if([string]::IsNullOrWhiteSpace([string]$status.PortName) -or $status.PortName -imatch '${INTERACTIVE_TAG_PORT}' -or $status.DriverName -imatch '${VIRTUAL_TAG_DRIVER}'){
        Clear-XprinterCache; (@{state="failed";message="파일 저장·가상 프린터 포트는 무인 태그 출력에 사용할 수 없습니다. Xprinter의 실제 USB·네트워크 포트를 확인하세요."}|ConvertTo-Json -Compress); [Console]::Out.Flush(); continue
      }
      if($status.DriverName -inotmatch '${XPRINTER_TAG_PRINTER}'){
        Clear-XprinterCache; (@{state="failed";message="선택한 장치의 드라이버가 Xprinter 라벨 드라이버인지 확인하지 못했습니다."}|ConvertTo-Json -Compress); [Console]::Out.Flush(); continue
      }
      if($status.WorkOffline -or $status.PrinterStatus -eq 7){
        Clear-XprinterCache; (@{state="failed";message="Xprinter 라벨 프린터가 오프라인입니다. 전원·USB 연결·Windows 인쇄 대기열을 확인하세요."}|ConvertTo-Json -Compress); [Console]::Out.Flush(); continue
      }
      $paperSize=[System.Drawing.Printing.PaperSize]::new("K99 Xprinter 30mm +20mm",118,$feedHeight)
      $script:cacheKey=$key
      $script:cacheAt=$now
      $script:cachedPrinter=$printer
      $script:cachedPaperSize=$paperSize
      $script:cachedImageHeight=$imageHeight
      $script:cachedFeedHeight=$feedHeight
    }
    $document=New-Object System.Drawing.Printing.PrintDocument
    $document.PrinterSettings.PrinterName=$printer
    if(!$document.PrinterSettings.IsValid){Clear-XprinterCache; throw "라벨 프린터 설정 확인 필요"}
    $document.PrinterSettings.Copies=1
    $document.PrinterSettings.PrintToFile=$false
    $document.PrintController=New-Object System.Drawing.Printing.StandardPrintController
    $document.DocumentName="K99 30mm Xprinter 태그"
    $script:k99LabelPages=$pages
    $script:k99LabelIndex=0
    $script:k99ImageHeight=$imageHeight
    $script:k99PaperSize=$paperSize
    $document.DefaultPageSettings.PaperSize=$script:k99PaperSize
    $document.DefaultPageSettings.Margins=[System.Drawing.Printing.Margins]::new(0,0,0,0)
    $document.DefaultPageSettings.Landscape=$false
    $document.OriginAtMargins=$false
    $document.add_QueryPageSettings({
      param($sender,$qEvent)
      $qEvent.PageSettings.PaperSize=$script:k99PaperSize
      $qEvent.PageSettings.Margins=[System.Drawing.Printing.Margins]::new(0,0,0,0)
      $qEvent.PageSettings.Landscape=$false
    })
    $document.add_PrintPage({
      param($sender,$pageEvent)
      $image=[System.Drawing.Image]::FromFile([string]$script:k99LabelPages[$script:k99LabelIndex])
      try {
        $pageEvent.Graphics.TranslateTransform(-$pageEvent.PageSettings.HardMarginX,-$pageEvent.PageSettings.HardMarginY)
        $pageEvent.Graphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $pageEvent.Graphics.DrawImage($image,[System.Drawing.RectangleF]::new(0,0,118,$script:k99ImageHeight))
      }finally{$image.Dispose()}
      $script:k99LabelIndex++
      $pageEvent.HasMorePages=$script:k99LabelIndex -lt $script:k99LabelPages.Count
    })
    $attempted=$true
    $document.Print()
    (@{state="submitted";message="30mm 세로 태그(하단 20mm 여백 포함)를 Xprinter 인쇄 대기열에 전달했습니다. 선택 장치: $printer."}|ConvertTo-Json -Compress)
    [Console]::Out.Flush()
  } catch {
    Clear-XprinterCache
    if($attempted){(@{state="uncertain";message="Xprinter 태그 인쇄 요청 후 결과를 확인하지 못했습니다. 중복 출력 방지를 위해 자동 재시도하지 않습니다."}|ConvertTo-Json -Compress)}
    else{(@{state="failed";message="Xprinter 30mm 라벨 무인 출력 준비에 실패했습니다. 드라이버·연결·연속 용지 설정을 확인하세요."}|ConvertTo-Json -Compress)}
    [Console]::Out.Flush()
  } finally {
    if($document){$document.Dispose()}
  }
}`;

type PendingResolve = {
  resolve: (line: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

let worker: ChildProcessWithoutNullStreams | null = null;
let stdoutBuffer = "";
let inflight: PendingResolve | null = null;

function disposeWorker(reason?: Error) {
  const proc = worker;
  worker = null;
  stdoutBuffer = "";
  if (inflight) {
    const pending = inflight;
    inflight = null;
    clearTimeout(pending.timer);
    pending.reject(reason ?? new Error("Xprinter 상주 워커가 종료되었습니다."));
  }
  if (proc && !proc.killed) {
    try { proc.kill(); } catch { /* ignore */ }
  }
}

function ensureWorker(): ChildProcessWithoutNullStreams {
  if (worker && !worker.killed && worker.exitCode === null) return worker;
  const encoded = Buffer.from(XPRINTER_WORKER_SCRIPT, "utf16le").toString("base64");
  const proc = spawn(
    "powershell.exe",
    ["-NoProfile", "-STA", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
  );
  proc.unref();
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk: string) => {
    stdoutBuffer += chunk;
    if (stdoutBuffer.length > 65536) {
      disposeWorker(new Error("Xprinter 워커 응답 크기 초과"));
      return;
    }
    const nl = stdoutBuffer.indexOf("\n");
    if (nl === -1) return;
    const line = stdoutBuffer.slice(0, nl).replace(/^\uFEFF/, "").trim();
    stdoutBuffer = stdoutBuffer.slice(nl + 1);
    if (inflight) {
      const pending = inflight;
      inflight = null;
      clearTimeout(pending.timer);
      pending.resolve(line);
    }
  });
  proc.stderr.resume();
  proc.stdin.on("error", () => { /* close 핸들러에서 정리 */ });
  proc.on("error", () => disposeWorker(new Error("Xprinter 상주 워커를 시작하지 못했습니다.")));
  proc.on("close", () => disposeWorker(new Error("Xprinter 상주 워커가 예기치 않게 종료되었습니다.")));
  worker = proc;
  return proc;
}

function sendToWorker(payload: { silent: true; printer: string; pages: string[] }, timeoutMs = 45000): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = ensureWorker();
    if (inflight) {
      reject(new Error("Xprinter 워커가 다른 작업을 처리 중입니다."));
      return;
    }
    const timer = setTimeout(() => {
      disposeWorker(new Error("Xprinter 상주 워커 응답 시간이 초과되었습니다."));
    }, timeoutMs);
    inflight = { resolve, reject, timer };
    try {
      proc.stdin.write(JSON.stringify(payload) + "\n", "utf8");
    } catch {
      disposeWorker(new Error("Xprinter 상주 워커로 요청을 전달하지 못했습니다."));
    }
  });
}

process.once("exit", () => disposeWorker());

/**
 * Xprinter 전용 상주 워커 실행.
 * 비정상 종료 시 1회 자동 재기동하며, 그래도 실패하면 기존 단발성 runDesktopScript로 안전하게 폴백한다.
 */
export async function runXprinterSilentPrint(payload: { silent: true; printer: string; pages: string[] }): Promise<string> {
  try {
    return await sendToWorker(payload);
  } catch {
    // 1회 자동 재기동 후 재시도
    disposeWorker();
    try {
      return await sendToWorker(payload);
    } catch {
      disposeWorker();
      return runDesktopScript(SILENT_TAG_SCRIPT, payload);
    }
  }
}
