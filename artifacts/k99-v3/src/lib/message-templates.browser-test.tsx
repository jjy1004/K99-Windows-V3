import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import SettingsPage from "@/pages/settings";
import { InspectionMessageComposer } from "@/components/inspection-message-composer";
import { DeliveryMessageComposer } from "@/components/delivery-message-composer";
import { MessageDialog } from "@/components/message-dialog";
import { DEFAULT_MESSAGES, DEFAULT_MESSAGE_TITLES, hasMessagePlaceholders } from "@workspace/k99-core/policies";

declare global { interface Window { __k99MessageStore: typeof fixture; __k99OpenMessage?: () => void; __k99MessageReady?: boolean } }
const peer = new URLSearchParams(location.search).has("peer");
const followup = new URLSearchParams(location.search).has("followup");
const fixture = {
  settings: {storeName:"메시지 검증매장",phone:"02-123-4567",archiveRoot:"D:\\K99",tagEnabled:true,footswitchKey:"F8",settingsRevision:0,bankName:"검증은행",bankAccount:"검증계좌",bankHolder:"검증예금주", messages:{...DEFAULT_MESSAGES,exemption:"기존 사용자 본문 {고객명}"}, messageTitles:{exemption:"기존 사용자 제목"} as Record<string,string>,messageOperatingHours:""},
  customers:[{id:"message-customer",name:"메시지 검증고객",phone:"01012345678",address:"검증 주소",note:"",balance:100000}],
  orders:[{id:"message-order",customerId:"message-customer",number:"검증-001",customerName:"메시지 검증고객",customerPhone:"01012345678",createdAt:"2026-12-31T15:30:00Z",status:"ready",subtotal:200000,total:200000,items:[{id:"message-item",name:"검증 품목",price:100000,quantity:2}],photos:[],note:"",paymentMethod:"cash",delivery:false}],
  catalog:[],summary:{}, copies:[] as string[], preparations:[] as {recipient:string;text:string}[], kakao:0,
};
const keys=["pickupEstimate","surcharge","exemption","combined","collection","deliveryPlan","storage7","storage12"] as const;
const exampleBody=(index:number)=>`${index+1}번 제목 연동 확인\n{고객명} {매장명} {매장전화} {접수번호}\n{금액}원 / {할인금액}원\n{은행명} {계좌번호} {예금주} {휴대폰}\n{날짜} {주소} {품목내역}\n{운영시간}\n{접수일} {접수일+7} {접수일+13} {접수일+16}\n{견적안내}`;
if(followup) {
  for(const [index,key] of keys.entries()){fixture.settings.messageTitles[key]=`${index+1}번 제목 연동 확인`;fixture.settings.messages[key]=exampleBody(index);}
  fixture.settings.messageOperatingHours="평일 10:00~19:00 / 일요일 휴무";
}
if (!peer) window.__k99MessageStore = fixture;
const store = peer ? window.parent.__k99MessageStore : fixture;
const response = (data: unknown) => new Response(JSON.stringify(data), {headers:{"content-type":"application/json"}});
window.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (url.pathname.endsWith("/workspace") && method === "GET") return response(store);
  if (url.pathname.endsWith("/settings") && method === "PUT") {
    const data = JSON.parse(String(init?.body));
    if (data.settingsRevision !== store.settings.settingsRevision) return new Response(JSON.stringify({error:"다른 화면에서 설정이 변경되었습니다."}),{status:409,headers:{"content-type":"application/json"}});
    store.settings = {...store.settings,...data,settingsRevision:store.settings.settingsRevision+1};
    return response(store.settings);
  }
  if (url.pathname.includes("message") && method === "POST") {
    const data = JSON.parse(String(init?.body));
    if (hasMessagePlaceholders(data.text)) throw new Error("미치환 문구를 준비하려 했습니다.");
    store.preparations.push(data); return response({message:"합성 문자 준비 검사 · 실제 전송하지 않았습니다.",state:"prepared"});
  }
  if (url.pathname.includes("kakao") && method === "POST") { store.kakao++; return response({message:"합성 카카오톡 검사 · 외부 앱 미호출",state:"prepared"}); }
  throw new Error(`실제 API 차단: ${method} ${url.pathname}`);
};
Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async(text:string)=>{store.copies.push(text);}}});
const qc = new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
const props = {name:"메시지 검증고객",recipient:"01012345678",number:"검증-001",amount:200000};
function View() {
  const [open,setOpen] = useState(false);
  window.__k99OpenMessage = () => setOpen(true);
  return <div>
    {!peer && <SettingsPage />}
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:20}}>
      <InspectionMessageComposer {...props} />
      <DeliveryMessageComposer {...props} createdAt="2026-12-31T15:30:00Z" />
    </div>
    <MessageDialog {...props} open={open} onOpenChange={setOpen} store="메시지 검증매장" phone="02-123-4567" />
    {!peer && <iframe title="다른 창 설정 동기화 격리 검사" data-testid="message-peer" src={location.pathname+"?peer=1"} />}
  </div>;
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={qc}><View /></QueryClientProvider>);
const check = (ok: unknown, label: string) => { if (!ok) throw new Error(label); };
const until = async (fn:()=>unknown) => { for(let n=0;n<500;n++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw new Error("대기 초과"); };
const el = (id:string, doc:Document=document) => doc.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const type = (id:string,value:string) => {
  const node=el(id) as HTMLInputElement|HTMLTextAreaElement;
  const proto=node instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,"value")!.set!.call(node,value);
  node.dispatchEvent(new Event("input",{bubbles:true}));
};
const bodyText = (doc:Document,inspection:boolean) => (el(inspection?"input-inspection-message":"input-delivery-message",doc) as HTMLTextAreaElement).value;
async function main() {
  await until(()=>el("button-inspection-template-surcharge"));
  if(peer){window.__k99MessageReady=true;document.getElementById("result")!.textContent="별도 창 · 실제 발송 없음";return;}
  await until(()=>el("tab-settings-messages"));
  el("tab-settings-messages").click();
  await until(()=>el("input-message-title"));
  if(!followup){
  el("chip-msg-exemption").click();
  await until(()=>(el("input-message-body") as HTMLTextAreaElement).value.includes("기존 사용자 본문"));
  check((el("input-message-title") as HTMLInputElement).value==="기존 사용자 제목","저장된 사용자 제목 보존");
  el("button-message-default").click();
  await until(()=>(el("input-message-body") as HTMLTextAreaElement).value===DEFAULT_MESSAGES.exemption);
  check(store.settings.messages.exemption==="기존 사용자 본문 {고객명}","기본값 불러오기는 저장 전 DB/설정을 수정하지 않음");
  }
  const frame=el("message-peer") as HTMLIFrameElement;
  await until(()=>frame.contentWindow?.__k99MessageReady);
  const peerDoc=frame.contentDocument!;
  const commercial=JSON.stringify([store.customers,store.orders,store.catalog]);
  if(!followup) {
  for(const [index,key] of keys.entries()){
    el(`chip-msg-${key}`).click();
    await until(()=>(el("input-message-title") as HTMLInputElement).value===(store.settings.messageTitles[key]??DEFAULT_MESSAGE_TITLES[key]));
    const title=`${index+1}번 제목 연동 확인`;
    type("input-message-title",title);
    type("input-message-body",exampleBody(index));
    type("input-message-operating-hours","평일 10:00~19:00 / 일요일 휴무");
    await until(()=>!(el("button-save-section") as HTMLButtonElement).disabled);
    el("button-save-section").click();
    await until(()=>store.settings.messageTitles[key]===title);
    if(key!=="pickupEstimate"){
      const inspection=["surcharge","exemption","combined"].includes(key);
      const choose=async(doc:Document)=>{
        if(key.startsWith("storage"))el("button-delivery-template-storage",doc).click();
        await until(()=>el(`button-${inspection?"inspection":"delivery"}-template-${key}`,doc));
        el(`button-${inspection?"inspection":"delivery"}-template-${key}`,doc).click();
      };
      await choose(document);await choose(peerDoc);
      await until(()=>el(`button-${inspection?"inspection":"delivery"}-template-${key}`,peerDoc).textContent===title);
      await until(()=>bodyText(peerDoc,inspection).includes(title));
      const text=bodyText(document,inspection);
      check(!/\{[^{}]+\}/.test(text),"발송 화면 실제 변수 치환");
      check(text.includes("2027-01-08")&&text.includes("2027-01-14")&&text.includes("2027-01-17"),"고객 접수일 기준 +7/+13/+16일 치환");
    }
  }
  check(JSON.stringify([store.customers,store.orders,store.catalog])===commercial,"고객/접수/품목 자료 불변");
  document.getElementById("result")!.textContent="통과: 사용자 문구 보존·8종 제목/본문 저장·별도 창 실시간 동기화·모든 변수 치환·업무 자료 불변";
  return;
  }
  el("button-delivery-template-collection").click();
  await until(()=>bodyText(document,false).includes("5번 제목"));
  type("input-delivery-message","현장에서 고친 미발송 문구");
  await until(()=>bodyText(document,false)==="현장에서 고친 미발송 문구");
  el("chip-msg-collection").click();
  await until(()=>(el("input-message-title") as HTMLInputElement).value==="5번 제목 연동 확인");
  type("input-message-title","새 수령 안내 제목");
  await until(()=>!(el("button-save-section") as HTMLButtonElement).disabled);
  el("button-save-section").click();
  await until(()=>el("button-delivery-template-collection",peerDoc).textContent==="새 수령 안내 제목");
  check(bodyText(document,false)==="현장에서 고친 미발송 문구","제목만 바꿀 때 현장 편집 보존");
  await until(()=>!(el("input-message-body") as HTMLTextAreaElement).disabled);
  type("input-message-body","새 기본 본문 {고객명} {접수일+16} {운영시간}");
  await until(()=>!(el("button-save-section") as HTMLButtonElement).disabled);
  el("button-save-section").click();
  await until(()=>bodyText(document,false).startsWith("새 기본 본문"));
  check(!/\{[^{}]+\}/.test(bodyText(document,false)),"열린 발송 화면 본문 즉시 치환 갱신");
  const title=store.settings.messageTitles.collection!;
  window.__k99OpenMessage!();
  await until(()=>el("chip-template-collection"));
  el("chip-template-collection").click();
  await until(()=>(el("input-message") as HTMLTextAreaElement).value.startsWith("새 기본 본문"));
  check(document.querySelector('[role="dialog"] h2')?.textContent===title,"발송 팝업 제목 동기화");
  const dialog=document.querySelector('[role="dialog"]')!;
  dialog.querySelector<HTMLElement>('[data-testid="button-copy-message"]')!.click();
  await until(()=>store.copies.length>0);
  await until(()=>!dialog.querySelector<HTMLButtonElement>('[data-testid="button-prepare-local-message"]')!.disabled);
  dialog.querySelector<HTMLElement>('[data-testid="button-prepare-local-message"]')!.click();
  await until(()=>store.preparations.length>0);
  await until(()=>!dialog.querySelector<HTMLButtonElement>('[data-testid="button-open-kakao"]')!.disabled);
  dialog.querySelector<HTMLElement>('[data-testid="button-open-kakao"]')!.click();
  await until(()=>store.kakao>0);
  await until(()=>!dialog.querySelector<HTMLButtonElement>('[data-testid="button-open-kakao"]')!.disabled);
  check(!store.copies.some(hasMessagePlaceholders)&&!store.preparations.some(x=>hasMessagePlaceholders(x.text)),"복사·문자·카카오톡에 변수 원문 노출 없음");
  type("input-message","(직원 입력란)");
  await until(()=>(el("input-message") as HTMLTextAreaElement).value==="(직원 입력란)");
  check(dialog.querySelector<HTMLButtonElement>('[data-testid="button-copy-message"]')!.disabled,"직원 미입력 문구 차단");
  Array.from(dialog.querySelectorAll<HTMLButtonElement>("button")).find(button=>button.textContent?.trim()==="닫기")!.click();
  await until(()=>!document.querySelector('[role="dialog"]'));
  window.__k99OpenMessage!();
  await until(()=>(el("input-message") as HTMLTextAreaElement|null)?.value.startsWith("새 기본 본문"));
  check(JSON.stringify([store.customers,store.orders,store.catalog])===commercial,"고객/접수/품목 자료 불변");
  document.getElementById("result")!.textContent="통과: 제목만 수정 시 현장 편집 보존·열린 화면 본문 즉시 갱신·팝업 제목 일치·문자/카카오톡 준비 시 변수 미노출·업무 자료 불변";
}
void main().catch(error=>{document.getElementById("result")!.textContent="실패: "+String(error);console.error(error);});
