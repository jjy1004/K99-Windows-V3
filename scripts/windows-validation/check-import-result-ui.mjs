import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const folder = path.resolve("generated-artifacts/import-result-ui-check");
fs.mkdirSync(folder, { recursive: true });
await build({
  stdin: { resolveDir: process.cwd(), sourcefile: "import-result-ui-check.ts", loader: "ts", contents: `
import assert from "node:assert/strict";
import fs from "node:fs";
import {customerImportNotices,customerImportSummary,isCustomerImportApplied} from "./artifacts/k99-v3/src/lib/customer-import-notices";
const make=()=>({
 rows:[{name:"가상고객",phone:"01011112222",note:""}],lines:[249],issues:[[]],warnings:[[]],historyIssues:[[]],errors:[],
 metadata:[{recentDate:"확인 불가",groupDate:"확인 불가",sourceStatus:"확인 불가",reference:"",raw:[],hasDetails:false}]
});
const report=()=>({created:1,updated:0,unchanged:0,ordersCreated:0,ordersSkipped:0,rows:[{roster:"명부 반영 완료",history:"추가 정보 없음",messages:[]}]});
const origins=[{sheet:"명부",header:[],line:249}];let checks=0;
function check(name,run){run();checks++;console.log("통과: "+name);}
check("정상 등록은 미등록 안내에 포함하지 않음",()=>assert.equal(customerImportNotices(make(),report(),origins).length,0));
check("누락 행은 실제 원본 행 번호와 쉬운 사유 표시",()=>{const p=make();p.metadata[0].skipMissingIdentity=true;const r=report();r.rows[0].roster="건너뜀";const a=customerImportNotices(p,r,origins);assert.equal(a.length,1);assert.equal(a[0].location,"249행");assert.equal(a[0].message,"이름 또는 전화번호가 불명확하여 명부에 등록되지 않았습니다.");});
check("같은 전화번호의 서로 다른 이름은 한 줄로 안내",()=>{const p=make();p.issues[0]=["같은 전화번호에 서로 다른 이름 — 임의 합치지 않고 보류"];p.errors=[...p.issues[0]];const r=report();r.rows[0].roster="명부 보류";const a=customerImportNotices(p,r,origins);assert.equal(a.length,1);assert.match(a[0].message,/같은 전화번호에 서로 다른 이름/);});
check("이미 등록된 명부의 카드만 보류된 경우를 구분",()=>{const p=make();p.metadata[0].hasDetails=true;p.historyIssues[0]=["최근 접수일 날짜 확인 불가"];const r=report();r.rows[0].history="이력 보류";const a=customerImportNotices(p,r,origins);assert.match(a[0].message,/명부는 반영했으며/);assert.match(a[0].message,/날짜/);assert.ok(!a[0].message.includes("명부에 등록되지"));});
check("출고 상태 충돌은 카드 보류로 안내",()=>{const p=make();p.historyIssues[0]=["미출고·완료 또는 출고일 표시가 서로 충돌"];const r=report();r.rows[0].history="이력 보류";assert.match(customerImportNotices(p,r,origins)[0].message,/출고 상태가 서로 달라/);});
check("응답 미확정은 등록 실패로 단정하지 않음",()=>{const p=make(),r=report();r.rows[0]={roster:"명부 보류·재확인",history:"추가 정보 없음",messages:["인증·서버 연결 확인 필요: 응답 미확정"]};const a=customerImportNotices(p,r,origins);assert.match(a[0].message,/저장 결과를 확인하지 못했습니다/);assert.ok(!a[0].message.includes("등록되지 않았"));});
check("단순 정상 중복 안내는 불필요한 경고에서 제외",()=>{const p=make(),r=report();p.warnings[0]=["같은 고객의 명부는 한 번만 등록하고 원본 행은 유지합니다."];r.rows[0].messages=p.warnings[0];assert.equal(customerImportNotices(p,r,origins).length,0);});
check("일부 주소 제외는 고객 전체 미등록과 구분",()=>{const p=make();p.warnings[0]=["주소 300자 초과: 주소만 건너뜀"];assert.match(customerImportNotices(p,report(),origins)[0].message,/명부는 반영했으며, 주소가 너무 길어 주소만 제외/);});
check("같은 행의 여러 오류도 안내 건수는 한 건",()=>{const p=make();p.issues[0]=["이름 확인 불가","전화번호 확인 불가"];p.errors=p.issues[0];const r=report();r.rows[0].roster="명부 보류";assert.equal(customerImportNotices(p,r,origins).length,1);});
check("여러 시트는 동일 행 번호를 시트명으로 구분",()=>{const p=make();p.issues[0]=["이름 확인 불가"];const r=report();r.rows[0].roster="명부 보류";assert.equal(customerImportNotices(p,r,[...origins,{sheet:"다른 시트",header:[],line:249}])[0].location,"명부 · 249행");});
check("파일 단위 안내도 중복 없이 팝업에 보존",()=>{const p=make();p.errors=["형식 확인 필요"];const a=customerImportNotices(p,report(),origins,["형식 확인 필요"]);assert.equal(a.length,1);assert.equal(a[0].location,"파일 안내");});
check("미리보기에서 등록 완료로 오인시키지 않음",()=>{const p=make();p.historyIssues[0]=["수량 확인 불가"];assert.match(customerImportNotices(p,null,origins)[0].message,/명부는 등록할 수 있으나/);});
check("등록 결과와 기존 유지 건수 요약",()=>{const r=report();r.unchanged=2;r.ordersCreated=3;assert.equal(customerImportSummary(r),"등록 결과 · 신규 1명 · 기존 유지 2명 · 미출고 카드 3건");assert.ok(isCustomerImportApplied("기존 고객 유지"));assert.ok(!isCustomerImportApplied("명부 보류"));});
check("표시 처리는 원본 미리보기·보고서를 변경하지 않음",()=>{const p=make(),r=report();p.issues[0]=["오류"];const before=JSON.stringify([p,r]);customerImportNotices(p,r,origins);assert.equal(JSON.stringify([p,r]),before);});
check("제거 요청 버튼·빨간 오류 나열이 결과 화면에 남지 않음",()=>{
 const text=fs.readFileSync("artifacts/k99-v3/src/components/management/customer-registry.tsx","utf8");
 for(const label of ["명부 정상 행 전체 선택","같은 요청 결과 재확인·재시도","원본 포함 처리결과 다운로드",">취소<","text-destructive","preview.errors.slice"])assert.ok(!text.includes(label),label);
 assert.ok(text.includes("!automatic && !report"));assert.ok(text.includes('data-testid="button-customer-csv"'));
});
check("팝업은 큰 닫기 버튼 한 개와 동일 클릭 연결을 사용",()=>{
 const text=fs.readFileSync("artifacts/k99-v3/src/components/management/customer-import-notice.tsx","utf8");
 assert.ok(text.includes("if (!notices.length) return null"));assert.ok(text.includes("onClick={() => setOpen(true)}"));assert.ok(text.includes("showCloseButton={false}"));assert.ok(text.includes("button-close-customer-import-notices"));
 assert.ok(text.includes("onClick={() => onOpenChange(false)}"));assert.ok(text.includes("!text-xl"));
});
console.log(JSON.stringify({passed:true,checks,productionDataAccessed:false}));
` },
  outfile: path.join(folder, "check.mjs"), bundle: true, platform: "node", format: "esm", target: "node24",
});
execFileSync(process.execPath, [path.join(folder, "check.mjs")], { stdio: "inherit" });
