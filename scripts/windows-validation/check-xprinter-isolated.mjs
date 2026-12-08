import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const directory = path.resolve("generated-artifacts/xprinter-audit");
fs.mkdirSync(directory, { recursive: true });
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
await build({ entryPoints: ["artifacts/api-server/src/lib/k99-tag-silent-script.ts"], outfile: directory + "/script.mjs", platform: "node", format: "esm", bundle: true, logLevel: "silent" });
const { SILENT_TAG_SCRIPT } = await import("file://" + directory + "/script.mjs");
const physical = (Name = "Xprinter XP-TT374B", extra = {}) => ({ Name, DriverName: "Xprinter XP-TT374B", PortName: "USB001", WorkOffline: false, Default: false, PrinterStatus: 3, ...extra });
const cases = [];
function test(name, devices, state = "submitted", selected = "Xprinter XP-TT374B", extra = {}) {
  cases.push({ name, devices, installed: devices.map(d => d.Name), job: { silent: true, printer: selected, pages: ["가상_김점주_①&.png", "가상_김점주_②.png"] }, expected: state, ...extra });
}
test("정확한 이름", [physical()]);
test("대소문자 차이", [physical("xPRINTER xp-tt374b")]);
test("연속 공백·앞뒤 공백", [physical(" Xprinter   XP-TT374B ")]);
test("프린터 이름 변경·드라이버로 식별", [physical("매장 왼쪽 라벨")]);
test("한국어 공유 프린터", [physical("\\\\합성서버\\세탁 라벨", { PortName: "\\\\합성서버\\라벨" })]);
test("기본 프린터 없이 단일 후보", [physical()]);
test("기본 사무용 프린터 제외", [physical(), physical("사무용", { DriverName: "Office Laser", Default: true })]);
test("다른 브랜드로 대체 금지", [physical("TSC", { DriverName: "TSC" })], "not-installed");
test("기본 다른 브랜드로 대체 금지", [physical("TSC", { DriverName: "TSC", Default: true })], "not-installed");
test("다중 Xprinter 임의 선택 금지", [physical("왼쪽 라벨"), physical("오른쪽 라벨", { Default: true })], "failed");
test("정확한 선택은 다른 후보보다 우선", [physical(), physical("다른 라벨", { Default: true })]);
test("선택 장치 오프라인", [physical(undefined, { WorkOffline: true })], "failed");
test("선택 장치 오프라인이어도 다른 장치로 대체 금지", [physical(undefined, { WorkOffline: true }), physical("대기 장치")], "failed");
test("상태 코드 오프라인", [physical(undefined, { PrinterStatus: 7 })], "failed");
test("장치 없음", [], "not-installed");
test("빈 설정·단일 라벨 자동 탐색", [physical()], "submitted", "");
test("빈 설정·사무용만 존재", [physical("사무용", { DriverName: "Office Laser" })], "not-installed", "");
test("빈 설정·다중 라벨 임의 선택 금지", [physical(), physical("TSC", { DriverName: "TSC" })], "failed", "");
test("TSC 선택 유지", [physical("TSC", { DriverName: "TSC" }), physical()], "submitted", "TSC", { expectedPrinter: "TSC" });
test("미지원 장치를 이름만 맞춰 선택 금지", [physical("Xprinter XP-TT374B", { DriverName: "Office Laser" })], "failed");
test("선택 이름과 다른 브랜드 드라이버 차단", [physical(undefined, { DriverName: "TSC" })], "failed");
test("모델명 공백·구분자 차이", [physical("라벨", { DriverName: "XP _ TT374b" })]);
test("정규화 후 이름 중복 차단", [physical("Xprinter XP-TT374B"), physical("Xprinter   XP-TT374B")], "failed");
test("WMI 조회 실패", [physical()], "failed", "Xprinter XP-TT374B", { deviceError: true });
test("설치 목록과 WMI 불일치", [physical()], "not-installed", "Xprinter XP-TT374B", { installed: [] });
test("동일 장치 메타데이터 중복", [physical(), physical()], "failed");
for (const PortName of ["", "FILE:", "PORTPROMPT:", "PROMPT:", "XPSPort:", "NUL:", "SHRFAX:", "USB001, FILE:"])
  test("가상·대화형 포트 차단 " + PortName, [physical(undefined, { PortName })], "failed");
for (const DriverName of ["Microsoft Print To PDF", "XPS Document Writer", "OneNote", "Fax", "PDFCreator"])
  test("가상 드라이버 차단 " + DriverName, [physical(undefined, { DriverName })], "failed");
for (const PortName of ["USB002", "WSD-가상라벨", "IP_192.168.0.50", "USB001,USB002"])
  test("실제 포트 형식 " + PortName, [physical(undefined, { PortName })]);
test("PrintDocument 설정 실패", [physical()], "failed", "Xprinter XP-TT374B", { fault: "invalid" });
test("출력 진입 후 예외", [physical()], "uncertain", "Xprinter XP-TT374B", { fault: "print" });
test("첫 장 이후 응답 유실", [physical()], "uncertain", "Xprinter XP-TT374B", { fault: "after-page" });
test("무인 출력 아닌 요청 차단", [physical()], "failed", "Xprinter XP-TT374B", { job: { silent: false, pages: [] } });
// 실제 Windows 장치·GDI 호출은 모두 가짜 클래스로 치환한다. 선택·분기·페이지 이벤트는 원본 PowerShell을 실행한다.
const mock = `
namespace K99Mock.Drawing {
 public static class Env {public static string[] Installed;public static string Fault;public static int Calls,Draws,Disposed;public static string Printer;public static float X,Y;public static void Reset(){Calls=Draws=Disposed=0;Printer="";X=Y=0;}}
 public class Image:System.IDisposable {public static Image FromFile(string file){if(!file.Contains("가상_김점주"))throw new System.Exception("한글 경로 손상");return new Image();}public void Dispose(){}}
 public class RectangleF {public float X,Y,Width,Height;public RectangleF(float x,float y,float w,float h){X=x;Y=y;Width=w;Height=h;}}
 public class Graphics {public Drawing2D.InterpolationMode InterpolationMode;public void TranslateTransform(float x,float y){Env.X=x;Env.Y=y;}public void DrawImage(Image i,RectangleF r){if(r.Width!=118||r.Height!=236)throw new System.Exception("규격 오류");Env.Draws++;}}
 namespace Drawing2D {public enum InterpolationMode {HighQualityBicubic}}
 namespace Printing {
  public class PrinterSettings {public static string[] InstalledPrinters{get{return Env.Installed;}}public string PrinterName;public bool IsValid{get{return Env.Fault!="invalid";}}public short Copies;public bool PrintToFile;}
  public class PaperSize {public string PaperName;public int Width,Height;public PaperSize(string n,int w,int h){PaperName=n;Width=w;Height=h;}}
  public class Margins {public int Left,Right,Top,Bottom;public Margins(int l,int r,int t,int b){Left=l;Right=r;Top=t;Bottom=b;}}
  public class PageSettings {public PaperSize PaperSize;public Margins Margins;public bool Landscape;public float HardMarginX=2,HardMarginY=3;}
  public class StandardPrintController{}
  public class PageEvent:System.EventArgs {public PageSettings PageSettings;public Graphics Graphics=new Graphics();public bool HasMorePages;}
  public class PrintDocument:System.IDisposable {
   public PrinterSettings PrinterSettings=new PrinterSettings();public PageSettings DefaultPageSettings=new PageSettings();public StandardPrintController PrintController;public string DocumentName;public bool OriginAtMargins;
   public event System.EventHandler<PageEvent> PrintPage;
   public void Print(){Env.Calls++;Env.Printer=PrinterSettings.PrinterName;if(PrinterSettings.Copies!=1||PrinterSettings.PrintToFile||DefaultPageSettings.Landscape||DefaultPageSettings.PaperSize.Width!=118||DefaultPageSettings.PaperSize.Height!=236)throw new System.Exception("인쇄 속성 오류");if(Env.Fault=="print")throw new System.Exception("가상 출력 실패");PageEvent e;do{e=new PageEvent{PageSettings=DefaultPageSettings};PrintPage(this,e);if(Env.Fault=="after-page")throw new System.Exception("가상 응답 유실");if(Env.Draws>20)throw new System.Exception("페이지 무한 반복");}while(e.HasMorePages);}
   public void Dispose(){Env.Disposed++;}
  }
 }
}
`;
let safe = SILENT_TAG_SCRIPT.replace("Add-Type -AssemblyName System.Drawing", "").replaceAll("System.Drawing", "K99Mock.Drawing").replace(/\bexit\b/g, "return");
assert(!safe.includes("System.Drawing"), "가짜 장치만 사용");
const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(mock).toString("base64")}')))
function Get-CimInstance { [CmdletBinding()]param([string]$ClassName) if($global:case.deviceError){throw "격리 조회 실패"}; @($global:case.devices) }
$production=[ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(safe).toString("base64")}')))
$cases=Get-Content -Raw -Encoding UTF8 '${directory}/cases.json'|ConvertFrom-Json
$results=@(foreach($global:case in $cases){
 [K99Mock.Drawing.Env]::Reset();[K99Mock.Drawing.Env]::Installed=[string[]]@($global:case.installed);[K99Mock.Drawing.Env]::Fault=[string]$global:case.fault
 [Console]::SetIn([IO.StringReader]::new(($global:case.job|ConvertTo-Json -Depth 10 -Compress)))
 try{$value=(& $production|Out-String).Trim()|ConvertFrom-Json;[PSCustomObject]@{name=$global:case.name;state=$value.state;message=$value.message;calls=[K99Mock.Drawing.Env]::Calls;pages=[K99Mock.Drawing.Env]::Draws;printer=[K99Mock.Drawing.Env]::Printer;disposed=[K99Mock.Drawing.Env]::Disposed;x=[K99Mock.Drawing.Env]::X;y=[K99Mock.Drawing.Env]::Y}}
 catch{[PSCustomObject]@{name=$global:case.name;state="harness-error";message=$_.Exception.Message}}
})
ConvertTo-Json -Depth 8 -InputObject $results
`;
fs.writeFileSync(directory + "/cases.json", JSON.stringify(cases));
fs.writeFileSync(directory + "/printers.ps1", "\uFEFF" + ps);
const results = JSON.parse(execFileSync("pwsh", ["-NoLogo", "-NoProfile", "-NonInteractive", "-File", directory + "/printers.ps1"], { encoding: "utf8", timeout: 90000, maxBuffer: 1024 * 1024 }).replace(/^\uFEFF/, "").trim());
const failures = [];
for (let i = 0; i < cases.length; i++) {
  const c = cases[i], r = results[i];
  if (c.expected !== r.state || (r.state === "submitted" && (r.pages !== 2 || r.calls !== 1 || r.disposed !== 1 || r.x !== -2 || r.y !== -3 || (c.expectedPrinter && r.printer !== c.expectedPrinter)))
    || (["failed", "not-installed"].includes(c.expected) && r.calls !== 0))
    failures.push({ name: c.name, expected: c.expected, actual: r });
}
const report = { runtime: "PowerShell " + execFileSync("pwsh", ["-NoProfile", "-Command", "$PSVersionTable.PSVersion.ToString()"], { encoding: "utf8" }).trim(), platform: process.platform, actualDevicesBlocked: true, cases: cases.length, passed: cases.length - failures.length, failures, results };
fs.writeFileSync(directory + "/printer-results.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify({ cases: report.cases, passed: report.passed, failures }, null, 2));
if (failures.length) process.exitCode = 1;
