import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const output = path.resolve("generated-artifacts/kakao-path-check");
fs.mkdirSync(output, { recursive: true });
const allowed = new Set([
  "artifacts/api-server/src/lib/k99-desktop.ts",
  "artifacts/api-server/src/lib/k99-kakao-script.ts",
  "artifacts/api-server/src/lib/k99-store.ts",
  "artifacts/api-server/src/routes/k99.ts",
  "artifacts/k99-v3/src/pages/settings.tsx",
  "scripts/windows-validation/build.mjs",
]);
const changed = execFileSync("git", ["diff", "--name-only"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
assert.deepEqual(changed.filter(file => !allowed.has(file)), [], "지정한 카카오톡 연결 외 기존 코드 보존");

await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: String.raw`
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path"; import {randomUUID} from "node:crypto";
import {isKakaoExecutablePath,KAKAO_DISCOVER_SCRIPT,KAKAO_PATH_FUNCTIONS} from "./artifacts/api-server/src/lib/k99-kakao-path";
import {KAKAO_OPEN_SCRIPT} from "./artifacts/api-server/src/lib/k99-kakao-script";
process.env.NODE_ENV="test";
const fixture=path.resolve("generated-artifacts/kakao-path-check","db-"+randomUUID());
process.env.K99_TEST_DATA_DIR=fixture;
const store=await import("./artifacts/api-server/src/lib/k99-store");
const desktop=await import("./artifacts/api-server/src/lib/k99-desktop");
let checks=0;const check=()=>checks++;
const modern="C:\\Users\\검정\\AppData\\Local\\Programs\\Kakao\\KakaoTalk\\bin\\KakaoTalkUI.exe";
const old="C:\\Program Files (x86)\\Kakao\\KakaoTalk\\KakaoTalk.exe";
const custom="D:\\매장 앱\\KAKAO\\KAKAOTALKUI.EXE";
const save=(value)=>store.saveSettings({...store.readState().settings,kakaoExecutablePath:value});
const unchangedExceptPath=(before,after,detected)=>{
  const expected=structuredClone(before);expected.settings.kakaoExecutablePath=detected;
  expected.settings.settingsRevision=(before.settings.settingsRevision??0)+1;
  assert.deepEqual(after,expected,"카카오톡 경로·설정 버전 외 고객·접수·잔액·설정은 동일");
};
try{
 for(const good of [modern,old,custom,"C:/Kakao/bin/KakaoTalkUI.exe"]){assert.ok(isKakaoExecutablePath(good));save(good);assert.equal(store.workspace().settings.kakaoExecutablePath,good);check();}
 for(const bad of ["KakaoTalkUI.exe","\\\\server\\KakaoTalk.exe","C:\\Kakao\\evil.exe","C:\\KakaoTalkUI.exe.cmd","C:\\a\\..\\KakaoTalk.exe",'C:\\a"\\KakaoTalk.exe',"C:\\a\n\\KakaoTalk.exe","C:\\a*\\KakaoTalk.exe","C:\\"+"가".repeat(1000)+"\\KakaoTalk.exe"]){
  assert.equal(isKakaoExecutablePath(bad),false);const before=store.readState();
  assert.throws(()=>save(bad));assert.deepEqual(store.readState(),before);check();
 }
 save("");let before=store.readState();
 await desktop.discoverKakaoPath({platform:"linux",run:async()=>assert.fail("클라우드 탐색 금지")});
 assert.deepEqual(store.readState(),before);check();
 await desktop.discoverKakaoPath({platform:"win32",run:async(script,input)=>{
  assert.equal(script,KAKAO_DISCOVER_SCRIPT);assert.deepEqual(input,{configuredPath:""});
  return JSON.stringify({state:"found",executablePath:modern});
 }});
 unchangedExceptPath(before,store.readState(),modern);assert.equal(store.workspace().settings.kakaoExecutablePath,modern);check();
 before=store.readState();
 await desktop.discoverKakaoPath({platform:"win32",run:async()=>JSON.stringify({state:"found",executablePath:modern})});
 assert.deepEqual(store.readState(),before,"유효한 경로 재확인은 저장·버전 증가 없음");check();
 save(old);before=store.readState();
 await desktop.discoverKakaoPath({platform:"win32",run:async()=>JSON.stringify({state:"found",executablePath:modern})});
 unchangedExceptPath(before,store.readState(),modern);check();
 for(const result of [{state:"not-installed"},{state:"failed"},{state:"found",executablePath:"C:\\other.exe"}]){
  before=store.readState();
  await desktop.discoverKakaoPath({platform:"win32",run:async()=>JSON.stringify(result)});
  assert.deepEqual(store.readState(),before);check();
 }
 for(const run of [async()=>"잘못된 JSON",async()=>{throw Error("응답 시간 초과");}]){
  before=store.readState();await desktop.discoverKakaoPath({platform:"win32",run});assert.deepEqual(store.readState(),before);check();
 }
 save("");before=store.readState();
 await desktop.discoverKakaoPath({platform:"win32",run:async()=>{save(custom);return JSON.stringify({state:"found",executablePath:modern});}});
 unchangedExceptPath(before,store.readState(),custom);check();
 save("");before=store.readState();
 assert.equal((await desktop.openKakao({platform:"win32",run:async(script,input)=>{
  assert.equal(script,KAKAO_OPEN_SCRIPT);assert.deepEqual(input,{configuredPath:""});
  return JSON.stringify({state:"opened",message:"격리 앞창 응답",executablePath:modern});
 }})).state,"opened");
 unchangedExceptPath(before,store.readState(),modern);check();
 save("");before=store.readState();
 assert.equal((await desktop.openKakao({platform:"win32",run:async()=>JSON.stringify({state:"partial",message:"앞창 미확인",executablePath:modern})})).state,"partial");
 unchangedExceptPath(before,store.readState(),modern);check();
 assert.ok(!KAKAO_DISCOVER_SCRIPT.includes("Start-Process"),"조회 시 실행 금지");
 assert.ok(KAKAO_PATH_FUNCTIONS.indexOf('if(Test-K99KakaoPath $configuredPath)')<KAKAO_PATH_FUNCTIONS.indexOf('Programs\\Kakao'));
 assert.ok(KAKAO_PATH_FUNCTIONS.indexOf('Programs\\Kakao\\KakaoTalk\\bin\\KakaoTalkUI.exe')<KAKAO_PATH_FUNCTIONS.indexOf('Programs\\Kakao\\KakaoTalk\\KakaoTalk.exe'));
 for(const token of ["ProgramFilesX86","ProgramFiles","DesktopDirectory","CommonDesktopDirectory","StartMenu","CommonStartMenu","CreateShortcut","TargetPath","-PathType Leaf"]){assert.ok(KAKAO_PATH_FUNCTIONS.includes(token),token);}
 assert.equal(KAKAO_OPEN_SCRIPT.match(/Get-Process -Name KakaoTalkUI,KakaoTalk/g)?.length,4,"실행 중·실행 후·재활성화·경로 탐색에서 신구 프로세스 처리");
 assert.ok(KAKAO_OPEN_SCRIPT.includes("K99MessageForeground.Activate(window)"),"기존 앞창 복원 유지");check();
 console.log(JSON.stringify({passed:true,checks,isolatedDatabase:true,existingBusinessDataUnchanged:true,windowsExecutionVerified:false}));
}finally{store.closeTestDatabase();fs.rmSync(fixture,{recursive:true,force:true});}
`,
  },
  outfile: path.join(output, "check.mjs"),
  bundle: true, platform: "node", format: "esm",
});
execFileSync(process.execPath, [path.join(output, "check.mjs")], { stdio: "inherit" });
