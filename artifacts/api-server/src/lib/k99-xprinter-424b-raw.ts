import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inflateSync } from "node:zlib";
import type { SilentTagResult, Xprinter424bRawTestInput, Xprinter424bRawTestResult } from "@workspace/api-zod";
import { runDesktopScript } from "./k99-desktop";
import { INTERACTIVE_TAG_PORT, VIRTUAL_TAG_DRIVER } from "./k99-tag-silent-script";
import type { StoreSettings } from "./k99-types";

/** Xprinter XP-424B 전용 식별 상수. 기존 434B / TSC / XP-TT374B와 완전히 분리한다. */
export const XPRINTER_424B_PRINTER = "Xprinter XP-424B" as const;
export const DEFAULT_424B_DPI = 203 as const;
export const DEFAULT_424B_SCALE_PERCENT = 100;
export const MIN_424B_SCALE_PERCENT = 70;
export const MAX_424B_SCALE_PERCENT = 130;

/** 424B 전용 큐 탐색 정규식. 434B / 374B / TSC 큐는 절대 매칭하지 않는다. */
export const XPRINTER_424B_QUEUE_RE = String.raw`XP[\s_-]*(?:TT)?424B|\b424B\b`;
/** 기존 정상 매장 보호: 424B 직접 전송이 434B / 374B / TSC 큐를 점유하지 못하도록 차단한다. */
export const PROTECTED_LEGACY_PRINTER_RE = String.raw`XP[\s_-]*TT(?:374|434)B|\b(?:374B|434B)\b|\bTSC\b|TTP[\s_-]*\d|TDP[\s_-]*\d|TE[\s_-]*2\d{2}|TC[\s_-]*2\d{2}|DA[\s_-]*2\d{2}`;

export interface Xprinter424bConfig {
  dpi: 203 | 300;
  scalePercent: number;
  queueName: string;
  autoFallback: boolean;
}

export interface Xprinter424bDotMetrics {
  dpi: 203 | 300;
  scalePercent: number;
  labelWidthMm: number;
  labelHeightMm: number;
  canvasWidthDots: number;
  canvasHeightDots: number;
  targetWidthDots: number;
  targetHeightDots: number;
  widthBytes: number;
  offsetX: number;
  offsetY: number;
}

export interface RawTsplBatchJob {
  queueName: string;
  dpi: 203 | 300;
  scalePercent: number;
  pageFiles: string[];
  pageFrames: Buffer[];
}

export type RawTsplRunner = (job: RawTsplBatchJob) => Promise<{
  state: "submitted" | "not-installed" | "failed" | "uncertain";
  message: string;
  queueName?: string;
  pagesSent?: number;
}>;

/**
 * 신규 424B 직접 전송(RAW/TSPL) 진입 가드.
 * - 기존 정상 매장(TSC, Xprinter XP-TT374B, 434B 등)에서는 항상 false를 반환한다.
 * - 424B를 선택한 경우에도 사용자가 수동 테스트 성공 후 [이 방식(직접 전송)으로 저장]으로
 *   xprinter424bTransport === "raw-tspl"을 명시 저장했을 때만 true를 반환한다.
 * - 자동 전환(auto-fallback)은 기본 OFF이며, 스풀러 실패 시에도 임의로 RAW 경로로 전환하지 않는다.
 */
export function shouldUseXprinter424bRawTransport(settings: Pick<StoreSettings, "labelPrinter" | "xprinter424bTransport">): boolean {
  return settings.labelPrinter === XPRINTER_424B_PRINTER && settings.xprinter424bTransport === "raw-tspl";
}

export function normalize424bConfig(
  settings: Partial<Pick<StoreSettings, "xprinter424bDpi" | "xprinter424bScalePercent" | "xprinter424bQueueName" | "xprinter424bAutoFallback">>,
  override?: Partial<Pick<Xprinter424bRawTestInput, "dpi" | "scalePercent" | "queueName">>,
): Xprinter424bConfig {
  const rawDpi = override?.dpi ?? settings.xprinter424bDpi;
  const dpi: 203 | 300 = rawDpi === 300 ? 300 : DEFAULT_424B_DPI;
  const rawScale = override?.scalePercent ?? settings.xprinter424bScalePercent ?? DEFAULT_424B_SCALE_PERCENT;
  const clampedScale = Math.round(
    Math.min(MAX_424B_SCALE_PERCENT, Math.max(MIN_424B_SCALE_PERCENT, Number.isFinite(rawScale) ? rawScale : DEFAULT_424B_SCALE_PERCENT)),
  );
  const queueName = (override?.queueName ?? settings.xprinter424bQueueName ?? "").trim();
  const autoFallback = settings.xprinter424bAutoFallback === true;
  return { dpi, scalePercent: clampedScale, queueName, autoFallback };
}

/**
 * 424B 전용 DPI/배율 도트 규격 계산.
 * - 434B(300 DPI)와 424B(203 DPI)의 해상도 차이로 라벨이 1.48배 커지거나 잘리는 문제를 방지한다.
 * - 30×45mm @ 203 DPI · 100% => 240 × 360 dots (30 bytes × 360 rows).
 */
export function compute424bDotMetrics(
  labelWidthMm: number,
  labelHeightMm: number,
  dpi: 203 | 300,
  scalePercent: number,
): Xprinter424bDotMetrics {
  const dotsPerMm = dpi / 25.4;
  const canvasWidthDots = Math.max(8, Math.round(labelWidthMm * dotsPerMm));
  const canvasHeightDots = Math.max(8, Math.round(labelHeightMm * dotsPerMm));
  const scale = scalePercent / 100;
  const rawTargetW = Math.max(8, Math.round(canvasWidthDots * scale));
  const targetWidthDots = Math.min(canvasWidthDots, Math.max(8, Math.floor(rawTargetW / 8) * 8));
  const targetHeightDots = Math.min(canvasHeightDots, Math.max(8, Math.round(canvasHeightDots * scale)));
  const widthBytes = Math.ceil(targetWidthDots / 8);
  const offsetX = Math.max(0, Math.floor((canvasWidthDots - targetWidthDots) / 2));
  const offsetY = Math.max(0, Math.floor((canvasHeightDots - targetHeightDots) / 2));
  return {
    dpi,
    scalePercent,
    labelWidthMm,
    labelHeightMm,
    canvasWidthDots,
    canvasHeightDots,
    targetWidthDots,
    targetHeightDots,
    widthBytes,
    offsetX,
    offsetY,
  };
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** 표준 8-bit PNG(Grayscale/RGB/RGBA)를 그레이스케일 버퍼(0=검정, 255=흰색)로 디코딩한다. */
export function decodePngToGrayscale(png: Buffer): { width: number; height: number; gray: Uint8Array } {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (png.length < 33 || !png.subarray(0, 8).equals(sig)) throw new Error("유효한 PNG 이미지가 아닙니다.");
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > png.length) break;
    if (type === "IHDR") {
      width = png.readUInt32BE(dataStart);
      height = png.readUInt32BE(dataStart + 4);
      bitDepth = png[dataStart + 8]!;
      colorType = png[dataStart + 9]!;
    } else if (type === "IDAT") {
      idatChunks.push(png.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }
  if (!width || !height || bitDepth !== 8 || ![0, 2, 4, 6].includes(colorType)) {
    throw new Error("지원하지 않는 PNG 형식입니다.");
  }
  const bpp = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 4 ? 2 : 4;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idatChunks));
  const recon = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart] ?? 0;
    const outRow = y * stride;
    const prevRow = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + 1 + x] ?? 0;
      const a = x >= bpp ? recon[outRow + x - bpp]! : 0;
      const b = y > 0 ? recon[prevRow + x]! : 0;
      const c = x >= bpp && y > 0 ? recon[prevRow + x - bpp]! : 0;
      let px = val;
      if (filter === 1) px = (val + a) & 0xff;
      else if (filter === 2) px = (val + b) & 0xff;
      else if (filter === 3) px = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) px = (val + paethPredictor(a, b, c)) & 0xff;
      recon[outRow + x] = px;
    }
  }
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * stride + x * bpp;
      if (bpp === 1) {
        gray[y * width + x] = recon[idx]!;
      } else if (bpp === 2) {
        const g = recon[idx]!;
        const a = recon[idx + 1]! / 255;
        gray[y * width + x] = Math.round(g * a + 255 * (1 - a));
      } else {
        const r = recon[idx]!;
        const g = recon[idx + 1]!;
        const b = recon[idx + 2]!;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (bpp === 4) {
          const a = recon[idx + 3]! / 255;
          gray[y * width + x] = Math.round(lum * a + 255 * (1 - a));
        } else {
          gray[y * width + x] = Math.round(lum);
        }
      }
    }
  }
  return { width, height, gray };
}

/**
 * 30mm 세로 태그 PNG(354×531 또는 354×709)를 424B 전용 DPI/배율에 맞춘
 * 독립 TSPL BITMAP 페이지 프레임으로 변환한다.
 * - 매 페이지마다 CLS로 버퍼를 초기화하고 PRINT 1,1로 종료하여 연속 인쇄 시 명령어 엉킴을 방지한다.
 * - TSPL BITMAP 극성: 비트 1 = 흰색(비인쇄), 비트 0 = 검정(인쇄).
 */
export function buildTsplBitmapPageFromPng(
  png: Buffer,
  config: Pick<Xprinter424bConfig, "dpi" | "scalePercent">,
): { frame: Buffer; metrics: Xprinter424bDotMetrics } {
  const { width: srcW, height: srcH, gray } = decodePngToGrayscale(png);
  const labelHeightMm = srcH > 600 ? 60 : 45;
  const metrics = compute424bDotMetrics(30, labelHeightMm, config.dpi, config.scalePercent);
  const bitmap = Buffer.alloc(metrics.widthBytes * metrics.targetHeightDots, 0xff);

  for (let dy = 0; dy < metrics.targetHeightDots; dy++) {
    const sy0 = Math.floor((dy * srcH) / metrics.targetHeightDots);
    const sy1 = Math.max(sy0 + 1, Math.floor(((dy + 1) * srcH) / metrics.targetHeightDots));
    const rowByteBase = dy * metrics.widthBytes;
    for (let dx = 0; dx < metrics.targetWidthDots; dx++) {
      const sx0 = Math.floor((dx * srcW) / metrics.targetWidthDots);
      const sx1 = Math.max(sx0 + 1, Math.floor(((dx + 1) * srcW) / metrics.targetWidthDots));
      let minLum = 255;
      for (let sy = sy0; sy < sy1 && sy < srcH; sy++) {
        const rowOffset = sy * srcW;
        for (let sx = sx0; sx < sx1 && sx < srcW; sx++) {
          const lum = gray[rowOffset + sx]!;
          if (lum < minLum) minLum = lum;
        }
      }
      // 어두운 픽셀(QR·글자 획 보존을 위해 최소 휘도 기준 사용)은 비트 0(검정)으로 기록
      if (minLum < 160) {
        const byteIdx = rowByteBase + (dx >> 3);
        const bitMask = 0x80 >> (dx & 7);
        bitmap[byteIdx] = bitmap[byteIdx]! & ~bitMask;
      }
    }
  }

  const header = Buffer.from(
    [
      `SIZE ${metrics.labelWidthMm} mm,${metrics.labelHeightMm} mm`,
      "GAP 2 mm,0 mm",
      "DIRECTION 1",
      "REFERENCE 0,0",
      "CLS",
      `BITMAP ${metrics.offsetX},${metrics.offsetY},${metrics.widthBytes},${metrics.targetHeightDots},0,`,
    ].join("\r\n"),
    "ascii",
  );
  const footer = Buffer.from("\r\nPRINT 1,1\r\n", "ascii");
  return { frame: Buffer.concat([header, bitmap, footer]), metrics };
}

/** 수동 테스트용 30×45mm TSPL 테스트 라벨 프레임 생성 (424B 전용 DPI/배율 반영). */
export function buildTsplTestLabelPage(options: {
  dpi: 203 | 300;
  scalePercent: number;
  pageIndex: number;
  totalPages: number;
}): { frame: Buffer; metrics: Xprinter424bDotMetrics } {
  const metrics = compute424bDotMetrics(30, 45, options.dpi, options.scalePercent);
  const margin = Math.max(6, Math.round(metrics.targetWidthDots * 0.04));
  const boxX1 = metrics.offsetX + margin;
  const boxY1 = metrics.offsetY + margin;
  const boxX2 = Math.max(boxX1 + 20, metrics.offsetX + metrics.targetWidthDots - margin);
  const boxY2 = Math.max(boxY1 + 20, metrics.offsetY + metrics.targetHeightDots - margin);
  const textX = boxX1 + 8;
  const lineStep = options.dpi === 300 ? 44 : 30;
  const font = options.dpi === 300 ? "3" : "2";
  const lines = [
    `SIZE ${metrics.labelWidthMm} mm,${metrics.labelHeightMm} mm`,
    "GAP 2 mm,0 mm",
    "DIRECTION 1",
    "REFERENCE 0,0",
    "CLS",
    `BOX ${boxX1},${boxY1},${boxX2},${boxY2},2`,
    `TEXT ${textX},${boxY1 + 14},"${font}",0,1,1,"K99 424B RAW TEST"`,
    `TEXT ${textX},${boxY1 + 14 + lineStep},"${font}",0,1,1,"DPI:${options.dpi} SCALE:${options.scalePercent}%"`,
    `TEXT ${textX},${boxY1 + 14 + lineStep * 2},"${font}",0,1,1,"SIZE:30x45mm"`,
    `TEXT ${textX},${boxY1 + 14 + lineStep * 3},"${font}",0,1,1,"PAGE:${options.pageIndex}/${options.totalPages}"`,
    "PRINT 1,1",
    "",
  ];
  return { frame: Buffer.from(lines.join("\r\n"), "ascii"), metrics };
}

/**
 * Windows Win32 Spooler RAW(TSPL) 단일 세션 연속 전송 PowerShell 스크립트.
 * - GDI 드라이버 렌더링을 우회하고 RAW 바이트 스트림을 직접 전송한다.
 * - N장(1~5장 이상)을 OpenPrinter 1회 -> StartDocPrinter("RAW") 1회 -> 페이지별 StartPage/Write/EndPage ->
 *   EndDocPrinter 1회 -> ClosePrinter 1회로 처리해 포트 열기/닫기 충돌·점유 누수를 원천 차단한다.
 * - 기존 정상 매장(434B / 374B / TSC) 및 가상 프린터·파일 포트는 열기 전에 즉시 차단한다.
 */
export const WIN32_424B_RAW_SCRIPT = String.raw`$ErrorActionPreference="Stop"
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$hPrinter=[IntPtr]::Zero
$docStarted=$false
try {
  $job=[Console]::In.ReadToEnd() | ConvertFrom-Json
  $requestedQueue=([string]$job.queueName).Trim()
  $pageFiles=@($job.pageFiles)
  if($pageFiles.Count -eq 0){@{state="failed";message="전송할 424B RAW/TSPL 라벨 데이터가 없습니다.";pagesSent=0}|ConvertTo-Json -Compress;exit}

  $devices=@(Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop)
  function Normalize-Queue([string]$v){return (($v.Normalize([Text.NormalizationForm]::FormC).Trim()) -replace '\s+',' ')}

  $target=$null
  if($requestedQueue){
    $exact=@($devices | Where-Object {(Normalize-Queue $_.Name) -eq (Normalize-Queue $requestedQueue)})
    if($exact.Count -eq 0){@{state="not-installed";message="지정한 424B 프린터 큐($requestedQueue)를 Windows에서 찾지 못했습니다. 다른 프린터로 대체하지 않았습니다.";pagesSent=0}|ConvertTo-Json -Compress;exit}
    if($exact.Count -gt 1){@{state="failed";message="같은 이름의 424B 프린터 큐가 여러 대입니다. 장치 이름을 구분해 주세요.";pagesSent=0}|ConvertTo-Json -Compress;exit}
    $target=$exact[0]
  } else {
    $candidates=@($devices | Where-Object {
      (($_.Name -imatch '${XPRINTER_424B_QUEUE_RE}') -or ($_.DriverName -imatch '${XPRINTER_424B_QUEUE_RE}')) -and
      ($_.Name -inotmatch '${PROTECTED_LEGACY_PRINTER_RE}') -and
      ![string]::IsNullOrWhiteSpace([string]$_.PortName) -and
      ($_.PortName -inotmatch '${INTERACTIVE_TAG_PORT}') -and
      ($_.DriverName -inotmatch '${VIRTUAL_TAG_DRIVER}')
    } | Sort-Object Name)
    if($candidates.Count -eq 0){@{state="not-installed";message="설치된 Xprinter 424B 프린터 큐를 찾지 못했습니다. 기존 434B·TSC·374B 프린터는 보호를 위해 건드리지 않았습니다.";pagesSent=0}|ConvertTo-Json -Compress;exit}
    if($candidates.Count -gt 1){@{state="failed";message="424B 프린터 큐가 여러 대 감지되었습니다. 설정에서 424B 큐 이름을 직접 지정해 주세요.";pagesSent=0}|ConvertTo-Json -Compress;exit}
    $target=$candidates[0]
  }

  if($target.Name -imatch '${PROTECTED_LEGACY_PRINTER_RE}'){
    @{state="failed";message="기존 정상 프린터($($target.Name)) 보호를 위해 424B 직접 전송을 차단했습니다.";pagesSent=0}|ConvertTo-Json -Compress;exit
  }
  if([string]::IsNullOrWhiteSpace([string]$target.PortName) -or $target.PortName -imatch '${INTERACTIVE_TAG_PORT}' -or $target.DriverName -imatch '${VIRTUAL_TAG_DRIVER}'){
    @{state="failed";message="가상 프린터 또는 파일 저장 포트는 424B 직접 전송에 사용할 수 없습니다.";pagesSent=0}|ConvertTo-Json -Compress;exit
  }
  if($target.WorkOffline -or $target.PrinterStatus -eq 7){
    @{state="failed";message="Xprinter 424B가 오프라인 상태입니다. 전원·USB 연결을 확인해 주세요.";queueName=$target.Name;pagesSent=0}|ConvertTo-Json -Compress;exit
  }

  $cs=@'
using System;
using System.Runtime.InteropServices;
public static class K99RawSpooler {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFOW {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }
  [DllImport("winspool.Drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.Drv", SetLastError = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern int StartDocPrinter(IntPtr hPrinter, int level, [In] DOCINFOW di);
  [DllImport("winspool.Drv", SetLastError = true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", SetLastError = true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", SetLastError = true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", SetLastError = true)]
  public static extern bool WritePrinter(IntPtr hPrinter, byte[] pBytes, int dwCount, out int dwWritten);
}
'@
  Add-Type -TypeDefinition $cs -ErrorAction Stop

  if(-not [K99RawSpooler]::OpenPrinter($target.Name, [ref]$hPrinter, [IntPtr]::Zero)){
    @{state="failed";message="424B 프린터 큐 열기에 실패했습니다($($target.Name)).";queueName=$target.Name;pagesSent=0}|ConvertTo-Json -Compress;exit
  }
  $di=New-Object K99RawSpooler+DOCINFOW
  $di.pDocName="K99 424B RAW TSPL Label"
  $di.pOutputFile=$null
  $di.pDataType="RAW"
  if([K99RawSpooler]::StartDocPrinter($hPrinter, 1, $di) -le 0){
    @{state="failed";message="424B RAW 문서 세션 시작에 실패했습니다.";queueName=$target.Name;pagesSent=0}|ConvertTo-Json -Compress;exit
  }
  $docStarted=$true
  $sent=0
  foreach($pf in $pageFiles){
    $bytes=[System.IO.File]::ReadAllBytes([string]$pf)
    if(-not [K99RawSpooler]::StartPagePrinter($hPrinter)){throw "424B 페이지 시작 실패"}
    try {
      $written=0
      $ok=[K99RawSpooler]::WritePrinter($hPrinter, $bytes, $bytes.Length, [ref]$written)
      if(-not $ok -or $written -ne $bytes.Length){throw "424B RAW 바이트 전송 불완전($written/$($bytes.Length))"}
      $sent++
    } finally {
      [void][K99RawSpooler]::EndPagePrinter($hPrinter)
    }
  }
  @{state="submitted";message="Xprinter 424B 직접 전송(RAW/TSPL)으로 총 $($sent)장을 순서대로 전송했습니다. 대상 큐: $($target.Name).";queueName=$target.Name;pagesSent=$sent}|ConvertTo-Json -Compress
} catch {
  @{state="failed";message="Xprinter 424B 직접 전송(RAW/TSPL) 중 오류가 발생했습니다: $($_.Exception.Message)";pagesSent=0}|ConvertTo-Json -Compress
} finally {
  if($docStarted -and $hPrinter -ne [IntPtr]::Zero){[void][K99RawSpooler]::EndDocPrinter($hPrinter)}
  if($hPrinter -ne [IntPtr]::Zero){[void][K99RawSpooler]::ClosePrinter($hPrinter)}
}`;

/** 424B RAW 직접 전송 전용 FIFO 직렬 큐: 연속 인쇄·동시 요청 시 포트 충돌을 원천 차단한다. */
let raw424bQueue: Promise<void> = Promise.resolve();
export function enqueue424bRawJob<T>(work: () => Promise<T>): Promise<T> {
  const next = raw424bQueue.then(work, work);
  raw424bQueue = next.then(() => undefined, () => undefined);
  return next;
}

async function runBatchViaWindows(job: RawTsplBatchJob): Promise<{
  state: "submitted" | "not-installed" | "failed" | "uncertain";
  message: string;
  queueName?: string;
  pagesSent?: number;
}> {
  const rawText = await runDesktopScript(WIN32_424B_RAW_SCRIPT, {
    queueName: job.queueName,
    dpi: job.dpi,
    scalePercent: job.scalePercent,
    pageFiles: job.pageFiles,
  });
  const parsed = JSON.parse(rawText) as {
    state?: string;
    message?: string;
    queueName?: string;
    pagesSent?: number;
  };
  if (!parsed || !["submitted", "not-installed", "failed", "uncertain"].includes(parsed.state ?? "") || typeof parsed.message !== "string") {
    throw new Error("424B 직접 전송 응답 형식이 올바르지 않습니다.");
  }
  return {
    state: parsed.state as "submitted" | "not-installed" | "failed" | "uncertain",
    message: parsed.message,
    queueName: parsed.queueName,
    pagesSent: parsed.pagesSent,
  };
}

/**
 * 424B 직접 전송(RAW/TSPL)으로 1장 또는 연속 N장(3~5장 이상)의 태그 PNG를 전송한다.
 * - 반드시 shouldUseXprinter424bRawTransport(settings)가 true인 경로에서만 호출해야 한다.
 */
export async function print424bRawPages(
  pngBuffers: readonly Buffer[],
  settings: StoreSettings,
  options: { platform?: string; rawRunner?: RawTsplRunner } = {},
): Promise<SilentTagResult> {
  if ((options.platform ?? process.platform) !== "win32") {
    return {
      state: "local-required",
      message: "424B 직접 전송(RAW/TSPL)은 매장 Windows PC에서만 실행할 수 있습니다.",
    };
  }
  if (!shouldUseXprinter424bRawTransport(settings)) {
    return {
      state: "failed",
      message: "424B 직접 전송 모드가 저장되어 있지 않습니다. 기존 정상 매장의 인쇄 경로를 변경하지 않았습니다.",
    };
  }
  if (!pngBuffers.length) {
    return { state: "failed", message: "전송할 30mm 태그 이미지가 없습니다." };
  }
  const config = normalize424bConfig(settings);
  if (config.queueName && new RegExp(PROTECTED_LEGACY_PRINTER_RE, "i").test(config.queueName)) {
    return {
      state: "failed",
      message: `기존 정상 프린터(${config.queueName}) 보호를 위해 424B 직접 전송을 차단했습니다.`,
    };
  }

  return enqueue424bRawJob(async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "k99-424b-raw-"));
    try {
      const pageFrames: Buffer[] = [];
      const pageFiles: string[] = [];
      for (let i = 0; i < pngBuffers.length; i++) {
        const { frame } = buildTsplBitmapPageFromPng(pngBuffers[i]!, config);
        const filePath = path.join(tempDir, `page-${String(i + 1).padStart(3, "0")}.tspl`);
        fs.writeFileSync(filePath, frame, { flag: "wx", mode: 0o600 });
        pageFrames.push(frame);
        pageFiles.push(filePath);
      }
      const runner = options.rawRunner ?? runBatchViaWindows;
      const outcome = await runner({
        queueName: config.queueName,
        dpi: config.dpi,
        scalePercent: config.scalePercent,
        pageFiles,
        pageFrames,
      });
      return { state: outcome.state, message: outcome.message };
    } catch (err) {
      const detail = err instanceof Error ? err.message : "알 수 없는 오류";
      return {
        state: "uncertain",
        message: `424B 직접 전송(RAW/TSPL) 결과를 확인하지 못했습니다(${detail}). 중복 출력 방지를 위해 자동 재시도하지 않습니다.`,
      };
    } finally {
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });
}

/**
 * 매장 맞춤 설정 > 라벨 프린터의 '[424B 직접 전송(RAW/TSPL) 테스트(수동)]' 버튼 전용 함수.
 * - 기존 저장 설정(434B/TSC/374B 또는 424B 전송 방식)을 절대 자동 변경하지 않는다.
 * - 테스트가 submitted로 성공했을 때만 UI에서 '[이 방식(직접 전송)으로 저장]' 버튼을 활성화한다.
 */
export async function test424bRawPrint(
  input: Xprinter424bRawTestInput = {},
  settings: Partial<StoreSettings> = {},
  options: { platform?: string; rawRunner?: RawTsplRunner } = {},
): Promise<Xprinter424bRawTestResult> {
  const config = normalize424bConfig(settings, input);
  const pageCount = Math.min(5, Math.max(1, Math.round(input.pages ?? 1)));
  if ((options.platform ?? process.platform) !== "win32") {
    return {
      state: "local-required",
      message: "424B 직접 전송(RAW/TSPL) 수동 테스트는 매장 Windows PC에서만 실행할 수 있습니다. 기존 프린터 설정은 변경되지 않았습니다.",
      dpi: config.dpi,
      scalePercent: config.scalePercent,
      pagesSent: 0,
      queueName: config.queueName || undefined,
    };
  }
  if (config.queueName && new RegExp(PROTECTED_LEGACY_PRINTER_RE, "i").test(config.queueName)) {
    return {
      state: "failed",
      message: `기존 정상 프린터(${config.queueName}) 보호를 위해 424B 수동 테스트를 차단했습니다.`,
      dpi: config.dpi,
      scalePercent: config.scalePercent,
      pagesSent: 0,
      queueName: config.queueName,
    };
  }

  return enqueue424bRawJob(async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "k99-424b-test-"));
    try {
      const pageFrames: Buffer[] = [];
      const pageFiles: string[] = [];
      for (let i = 1; i <= pageCount; i++) {
        const { frame } = buildTsplTestLabelPage({
          dpi: config.dpi,
          scalePercent: config.scalePercent,
          pageIndex: i,
          totalPages: pageCount,
        });
        const filePath = path.join(tempDir, `test-${String(i).padStart(3, "0")}.tspl`);
        fs.writeFileSync(filePath, frame, { flag: "wx", mode: 0o600 });
        pageFrames.push(frame);
        pageFiles.push(filePath);
      }
      const runner = options.rawRunner ?? runBatchViaWindows;
      const outcome = await runner({
        queueName: config.queueName,
        dpi: config.dpi,
        scalePercent: config.scalePercent,
        pageFiles,
        pageFrames,
      });
      return {
        state: outcome.state,
        message: outcome.message,
        dpi: config.dpi,
        scalePercent: config.scalePercent,
        pagesSent: outcome.pagesSent ?? (outcome.state === "submitted" ? pageCount : 0),
        queueName: outcome.queueName ?? (config.queueName || undefined),
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : "알 수 없는 오류";
      return {
        state: "failed",
        message: `424B 수동 테스트 전송에 실패했습니다(${detail}). 기존 프린터 설정은 변경되지 않았습니다.`,
        dpi: config.dpi,
        scalePercent: config.scalePercent,
        pagesSent: 0,
        queueName: config.queueName || undefined,
      };
    } finally {
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });
}
