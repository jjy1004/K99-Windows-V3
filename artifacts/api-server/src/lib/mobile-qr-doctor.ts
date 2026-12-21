import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { mobileNetworkAddresses } from "./k99-mobile-gateway";
import { configuredPhotoPath, customerFolder } from "./k99-paths";
import { PHOTO_FOLDER_SCRIPT, photoFolderWindowResult } from "./k99-photo-folder-script";
import { readState } from "./k99-store";

export const MOBILE_QR_PORT = 47994;
export const MOBILE_QR_FIREWALL_RULE_NAME = "K99 모바일 연결";
export const MAX_REPAIR_ATTEMPTS = 2;

const execute = promisify(execFile);

/**
 * 읽기 전용 진단 스크립트:
 * 1) TCP 47994 리스닝 여부 (Get-NetTCPConnection)
 * 2) 방화벽 인바운드 규칙 "K99 모바일 연결" (TCP 47994, Allow, Enabled) 존재 여부
 */
export const DIAGNOSE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$port = 47994
$ruleName = 'K99 모바일 연결'
$listening = $false
try {
  $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if ($conns) { $listening = $true }
} catch {}
$firewallRulePresent = $false
try {
  $rules = Get-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -ErrorAction SilentlyContinue |
    Where-Object { $_.Enabled -eq 'True' -or $_.Enabled -eq $true }
  foreach ($r in $rules) {
    $pf = $r | Get-NetFirewallPortFilter -ErrorAction SilentlyContinue
    if ($pf -and ($pf.Protocol -eq 'TCP') -and ($pf.LocalPort -contains '47994' -or $pf.LocalPort -eq '47994')) {
      $firewallRulePresent = $true
      break
    }
  }
} catch {}
[pscustomobject]@{
  listening = [bool]$listening
  firewallRulePresent = [bool]$firewallRulePresent
} | ConvertTo-Json -Compress
`;

/**
 * 방화벽 인바운드 규칙 "K99 모바일 연결" (TCP 47994) 자동 등록 스크립트.
 */
export const REPAIR_FIREWALL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ruleName = 'K99 모바일 연결'
New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort 47994 -Action Allow -Profile Private,Domain -Enabled True | Out-Null
[pscustomobject]@{ applied = $true } | ConvertTo-Json -Compress
`;

export type MobileQrDiagnosis = {
  privateIpPresent: boolean;
  listening: boolean;
  firewallRulePresent: boolean;
};

export type MobileQrDoctorState = "ok" | "repaired" | "failed" | "local-required";

export type MobileQrDoctorResult = {
  state: MobileQrDoctorState;
  repaired: boolean;
  repairAttempts: number;
  diagnosis: MobileQrDiagnosis;
};

export type MobileQrDoctorDeps = {
  platform?: string;
  getPrivateIps?: () => string[];
  runDiagnose?: () => Promise<{ listening: boolean; firewallRulePresent: boolean }>;
  runRepairFirewall?: () => Promise<boolean>;
};

async function runPowerShellJson<T>(script: string, timeout = 8000): Promise<T> {
  const { stdout } = await execute(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-WindowStyle",
      "Hidden",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ],
    { windowsHide: true, timeout, maxBuffer: 65536, encoding: "utf8" },
  );
  return JSON.parse(stdout.trim().replace(/^\uFEFF/, "")) as T;
}

async function defaultRunDiagnose(): Promise<{ listening: boolean; firewallRulePresent: boolean }> {
  try {
    const out = await runPowerShellJson<{ listening?: boolean; firewallRulePresent?: boolean }>(DIAGNOSE_SCRIPT);
    return {
      listening: out.listening === true,
      firewallRulePresent: out.firewallRulePresent === true,
    };
  } catch {
    return { listening: false, firewallRulePresent: false };
  }
}

async function defaultRunRepairFirewall(): Promise<boolean> {
  try {
    const out = await runPowerShellJson<{ applied?: boolean }>(REPAIR_FIREWALL_SCRIPT);
    return out.applied === true;
  } catch {
    return false;
  }
}

export function createMobileQrDoctor(deps: MobileQrDoctorDeps = {}) {
  const platform = deps.platform ?? process.platform;
  const getPrivateIps = deps.getPrivateIps ?? mobileNetworkAddresses;
  const runDiagnose = deps.runDiagnose ?? defaultRunDiagnose;
  const runRepairFirewall = deps.runRepairFirewall ?? defaultRunRepairFirewall;

  async function diagnose(): Promise<MobileQrDiagnosis> {
    const privateIpPresent = getPrivateIps().length > 0;
    const probe = await runDiagnose();
    return {
      privateIpPresent,
      listening: probe.listening,
      firewallRulePresent: probe.firewallRulePresent,
    };
  }

  /**
   * TCP 47994 연결 자가진단 및 최대 2회 방화벽 자동 복구.
   * - 정상(사설 IP + 47994 리스닝 + 방화벽 규칙 존재)이면 아무 개입 없이 통과.
   * - 방화벽 규칙만 누락된 경우 최대 MAX_REPAIR_ATTEMPTS(2)회 등록 시도 후,
   *   재진단에서 실제 개선이 확인된 경우에만 'repaired' 판정.
   */
  async function diagnoseAndRepair(): Promise<MobileQrDoctorResult> {
    if (platform !== "win32") {
      return {
        state: "local-required",
        repaired: false,
        repairAttempts: 0,
        diagnosis: { privateIpPresent: false, listening: false, firewallRulePresent: false },
      };
    }

    let current = await diagnose();
    if (current.privateIpPresent && current.listening && current.firewallRulePresent) {
      return { state: "ok", repaired: false, repairAttempts: 0, diagnosis: current };
    }

    // 사설 IP 또는 47994 리스닝 자체가 없는 상태는 방화벽 등록으로 해결할 수 없으므로 즉시 종료
    if (!current.privateIpPresent || !current.listening) {
      return { state: "failed", repaired: false, repairAttempts: 0, diagnosis: current };
    }

    let attempts = 0;
    while (attempts < MAX_REPAIR_ATTEMPTS) {
      attempts++;
      await runRepairFirewall();
      current = await diagnose();
      if (current.privateIpPresent && current.listening && current.firewallRulePresent) {
        return { state: "repaired", repaired: true, repairAttempts: attempts, diagnosis: current };
      }
    }

    return { state: "failed", repaired: false, repairAttempts: attempts, diagnosis: current };
  }

  return { diagnose, diagnoseAndRepair };
}

const defaultDoctor = createMobileQrDoctor();
export const diagnoseAndRepairMobileQr = defaultDoctor.diagnoseAndRepair;

/**
 * 자동 복구 실패 시 점주님용 [사진 폴더 열기] 전용 헬퍼.
 * 기존 접수·저장 본체나 k99-desktop.ts를 수정하지 않고,
 * 현재 고객 사진 폴더(없으면 설정된 세탁 사진 루트 폴더)를 탐색기로 연다.
 */
export async function openCapturePhotoFolderForDoctor(
  orderId?: string,
  kind: "intake" | "comparison" = "intake",
): Promise<{ state: "opened" | "partial" | "local-required" | "failed"; message: string }> {
  if (process.platform !== "win32") {
    return { state: "local-required", message: "매장 PC에서만 사진 폴더를 열 수 있습니다." };
  }
  const state = readState();
  const baseDir = configuredPhotoPath(state.settings, "", kind);
  const candidates: string[] = [];

  if (orderId) {
    const order = state.orders.find((o) => o.id === orderId);
    if (order) {
      for (const photo of order.photos) {
        const filePath = state.photoFiles[photo.id]?.path;
        if (filePath) candidates.push(path.win32.dirname(filePath));
      }
      candidates.push(
        configuredPhotoPath(
          state.settings,
          customerFolder(new Date(order.createdAt), order.customerName, order.customerPhone),
          kind,
        ),
      );
    }
  }
  candidates.push(baseDir);

  const isInsideBase = (dir: string) => {
    const rel = path.win32.relative(baseDir, dir);
    return !rel.startsWith("..") && !path.win32.isAbsolute(rel);
  };
  const targetDir = candidates.find((p) => p && isInsideBase(p) && fs.existsSync(p) && fs.statSync(p).isDirectory());
  if (!targetDir) {
    return { state: "failed", message: "사진 저장 폴더를 찾지 못했습니다." };
  }

  try {
    const encoded = Buffer.from(PHOTO_FOLDER_SCRIPT, "utf16le").toString("base64");
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
        { windowsHide: true, timeout: 15000, maxBuffer: 65536, encoding: "utf8" },
        (err, out) => (err ? reject(err) : resolve(out)),
      );
      child.stdin?.end(JSON.stringify({ path: targetDir }), "utf8");
    });
    return photoFolderWindowResult(stdout);
  } catch {
    return { state: "failed", message: "사진 폴더를 열지 못했습니다." };
  }
}
