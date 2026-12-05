import { randomBytes } from "node:crypto";
import { captureStorageStatus } from "./k99-capture-storage";
import { findOrder, readState } from "./k99-store";
import { fail } from "./k99-types";

interface MobileSession {
  orderId: string;
  itemId: string;
  material: string;
  color: string;
  kind?: "intake" | "comparison";
  expires: number;
  authorize?: () => Promise<void>;
}
const sessions = new Map<string, MobileSession>();
let mobileOrigin: (() => string) | undefined;
/** 검증판의 제한된 휴대폰 촬영 서버만 접속 주소를 지정한다. */
export function configureMobileEndpoint(resolve?: () => string) { mobileOrigin = resolve; }
export function createMobileSession(orderId: string, input: { itemId: string; material: string; color: string; kind?: "intake" | "comparison" }, authorize?: () => Promise<void>) {
  const settings = readState().settings;
  const storage = captureStorageStatus(settings.archiveRoot, undefined, undefined, settings);
  if (!storage.ready) throw fail(storage.message, 409);
  const origin = mobileOrigin?.() ?? "";
  for (const [token, session] of sessions) if (session.expires < Date.now()) sessions.delete(token);
  if (sessions.size >= 100) throw fail("열려 있는 휴대폰 연결이 많습니다. 잠시 후 다시 시도해 주세요.", 429);
  const order = findOrder(readState(), orderId);
  if (!order.items.some(i => i.id === input.itemId)) throw fail("촬영 품목을 선택해 주세요.");
  const token = randomBytes(32).toString("hex");
  const expires = Date.now() + 15 * 60000;
  sessions.set(token, { orderId, ...input, expires, authorize });
  return { token, path: `${origin}/api/mobile/${token}`, expiresAt: new Date(expires).toISOString() };
}
export function getMobileSession(token: string) {
  const session = sessions.get(token);
  if (!session || session.expires < Date.now()) {
    sessions.delete(token);
    throw fail("촬영 연결이 만료되었습니다. 접수 화면에서 QR을 다시 만들어 주세요.", 410);
  }
  return session;
}
export async function authorizeMobileSession(token: string) {
  const session = getMobileSession(token);
  if (!session.authorize) {
    sessions.delete(token);
    throw fail("발급 계정을 확인할 수 없는 촬영 연결입니다. PC에서 로그인 후 QR을 다시 만들어 주세요.", 403);
  }
  try { await session.authorize(); }
  catch (error) {
    // 연결 장애에도 허용하지 않으며, 실제 인증 거절이면 토큰을 영구 폐기한다.
    if ([401, 403, 423].includes(Number((error as { status?: number }).status))) sessions.delete(token);
    throw error;
  }
  return session;
}
export function mobilePage(token: string) {
  getMobileSession(token);
  const settings = readState().settings;
  const storage = captureStorageStatus(settings.archiveRoot, undefined, undefined, settings);
  if (!storage.ready) return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>로컬 실행 안내</title><body><h1>매장 로컬 실행이 필요합니다</h1><p>${storage.message}</p></body></html>`;
  // The only interpolated value is a server-generated hex capability token.
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>K99 휴대폰 촬영</title><style>
  body{font-size:18px!important;font-weight:600!important}small{font-size:16px!important;color:#385447!important}h1{font-size:28px!important;font-weight:800!important}label,button{min-height:56px;font-size:20px!important;font-weight:700!important;border:3px solid #163c2d!important}
  *{box-sizing:border-box}body{margin:0;background:#eef3ef;color:#203f35;font:16px system-ui,sans-serif;padding:30px 22px}main{max-width:520px;margin:auto}h1{font-size:25px;margin-top:35px}small{display:block;line-height:1.7;color:#697b71}.box{background:white;border-radius:18px;padding:24px;margin:24px 0}label{display:block;padding:19px;background:#245847;color:white;text-align:center;border-radius:12px;cursor:pointer}input{display:none}button{width:100%;padding:16px;border:0;border-radius:12px;font:inherit;background:#245847;color:white;margin-top:16px}button:disabled{opacity:.45}img{max-width:100%;border-radius:12px;margin-top:15px}#message{line-height:1.6}a{color:inherit}</style></head><body><main><b>K99 · 휴대폰 촬영</b><h1>사진을 찍고<br>접수 건에 바로 저장하세요.</h1><small>15분 한정 촬영 링크입니다.<br>이 페이지에서는 다른 고객 정보를 열 수 없습니다.</small><section class="box"><label>사진 촬영 또는 선택<input id="file" type="file" accept="image/jpeg,image/png" capture="environment"></label><img id="preview" hidden alt="저장할 사진"><button id="send" disabled>사진 저장</button><p id="message">사진을 선택해 주세요.</p></section><small>사진은 매장 Windows 백엔드의 설정 경로에 저장 창 없이 자동 저장됩니다.</small></main><script>
  let dataUrl='';const file=document.getElementById('file'),preview=document.getElementById('preview'),send=document.getElementById('send'),msg=document.getElementById('message');
  file.onchange=async()=>{const f=file.files[0];if(!f)return;if(f.size>10*1024*1024){msg.textContent='10MB 이하 사진을 선택해 주세요.';return;}const r=new FileReader();r.onload=()=>{dataUrl=String(r.result);preview.src=dataUrl;preview.hidden=false;send.disabled=false;msg.textContent='사진을 확인한 뒤 저장해 주세요.';};r.readAsDataURL(f);};
  send.onclick=async()=>{send.disabled=true;msg.textContent='저장 중입니다…';try{const r=await fetch('/api/mobile/${token}/capture',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({dataUrl})});const body=await r.json();if(!r.ok)throw Error(body.error||'저장하지 못했습니다.');msg.textContent='사진이 저장되었습니다. 접수 화면에서 확인하세요.';file.value='';dataUrl='';}catch(e){msg.textContent=e.message;send.disabled=false;}};
  </script></body></html>`;
}
