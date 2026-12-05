import type { ReactNode } from "react";
import { ArrowDownToLine, CheckCircle2, CloudDownload, ExternalLink, Monitor, RefreshCw, Smartphone, Wifi } from "lucide-react";

const GOOGLE_IMPORT_HELP = "https://support.google.com/contacts/answer/15147365?co=GENIE.Platform%3DDesktop&hl=ko";
const GOOGLE_SYNC_HELP = "https://support.google.com/contacts/answer/2753077?co=GENIE.Platform%3DAndroid&hl=ko";
const KAKAO_FRIEND_HELP = "https://cs.kakao.com/helps_html/1073209618";
const PHONE_RECONNECT_HELP = "https://support.microsoft.com/ko-kr/windows/apps/phonelink/troubleshooting-the-phone-link";

function HelpLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 underline underline-offset-4"><ExternalLink className="h-3.5 w-3.5 shrink-0" />{children}</a>;
}

function MenuExample({ title, children }: { title: string; children: ReactNode }) {
  return <figure className="my-3 overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-800">
    <figcaption className="border-b bg-slate-100 px-3 py-2 text-[11px] font-medium">{title} · 메뉴 위치 예시</figcaption>
    <div className="p-3">{children}</div>
  </figure>;
}

function CheckPoint({ children }: { children: ReactNode }) {
  return <p className="mt-3 flex items-start gap-2 rounded-lg bg-slate-100 p-3 text-slate-800"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /><span><b>확인 포인트</b><br />{children}</span></p>;
}

export function ShopPhoneReconnectGuide() {
  const steps = [
    { title: "휴대폰 화면 켜기 · 잠금 해제", text: "전원 버튼으로 화면을 켜고 잠금을 해제합니다. 배터리가 부족하면 충전기를 연결합니다. 문자용 휴대폰은 비행기 모드를 끄고 통신망에 연결되어 있어야 합니다." },
    { title: "같은 Wi-Fi · 인터넷 확인", text: "휴대폰의 Wi-Fi를 켜고 매장 PC와 같은 신뢰할 수 있는 네트워크에 연결합니다. 양쪽에서 인터넷 페이지가 열리는지 확인합니다. 03 촬영용 휴대폰의 USB 유선 설정과는 별도 안내입니다." },
    { title: "PC에서 연결 상태 확인", text: "Windows 시작 → ‘휴대폰과 연결’을 엽니다. 여러 휴대폰이 있으면 매장 전용 휴대폰을 선택합니다. 연결 상태 옆에 새로고침·다시 연결이 표시되면 누르고, 휴대폰에 뜬 허용 요청을 확인합니다." },
    { title: "휴대폰 앱 · 계정 · 권한 확인", text: "휴대폰의 ‘Windows와 연결’을 열어 PC와 같은 Microsoft 계정인지 확인합니다. 연결 기능이 켜져 있는지와 SMS·연락처·알림 권한을 확인하고, PC에서 요청한 연결 승인을 허용합니다." },
    { title: "두 앱을 다시 열고 재확인", text: "계속 끊겨 있으면 PC와 휴대폰의 연결 앱을 닫았다 다시 엽니다. 절전 모드나 Windows와 연결의 배터리 제한이 연결을 막고 있지 않은지 확인합니다. 그래도 안 되면 양쪽 기기를 재시작합니다." },
    { title: "마지막으로 기기 다시 추가", text: "앞 단계로 해결되지 않을 때만 PC 앱 설정의 연결된 기기 목록에서 해당 휴대폰 연결을 해제한 뒤 다시 추가합니다. 새 QR을 휴대폰 ‘Windows와 연결’로 스캔하고 로그인·권한 허용을 다시 진행합니다. K99 고객 명부 삭제나 휴대폰 초기화는 하지 않습니다." },
  ];
  return <section className="rounded-xl border border-slate-300 bg-slate-50 p-4" aria-labelledby="shop-phone-reconnect-title" data-testid="shop-phone-reconnect-guide">
    <h3 id="shop-phone-reconnect-title" className="flex items-center gap-2 text-[15px] font-semibold"><RefreshCw className="h-4 w-4" />연결이 끊겼을 때 · 순서대로 재접속</h3>
    <p className="mt-1 text-slate-600">문자 발송용 매장 휴대폰 안내입니다. 아래 순서로 확인하고 마지막 단계는 필요한 경우에만 진행하세요.</p>
    <ol className="mt-4 grid gap-3 md:grid-cols-2">
      {steps.map((step, i) => <li key={step.title} className="flex items-start gap-3 rounded-lg border bg-white p-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[12px] font-semibold text-white">{i + 1}</span>
        <div className="min-w-0"><h4 className="font-semibold">{step.title}</h4><p className="mt-1 text-slate-600">{step.text}</p></div>
      </li>)}
    </ol>
    <CheckPoint>PC 앱에 ‘연결됨’이 표시되고 메시지 목록이 열리는지 직접 확인합니다. 이 안내의 그림·문구는 실제 연결 상태를 측정한 표시가 아닙니다.</CheckPoint>
    <p className="mt-3"><HelpLink href={PHONE_RECONNECT_HELP}>Microsoft 연결 문제 해결 안내</HelpLink></p>
  </section>;
}

export function ShopPhoneContactsGuide() {
  return <section className="space-y-4 border-t pt-5" aria-labelledby="shop-phone-contacts-title" data-testid="shop-phone-contacts-guide">
    <div>
      <h3 id="shop-phone-contacts-title" className="text-[16px] font-semibold">고객 연락처 일괄 등록 · CSV에서 카카오톡까지</h3>
      <p className="mt-1 text-slate-600">PC에서 명부를 한 번에 가져온 뒤 Google·휴대폰·카카오톡의 기본 기능으로 반영합니다. 별도 연락처 연동 앱은 설치하지 않습니다.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border bg-slate-50 p-3 font-medium" aria-label="연락처 등록 순서">
        <span>① K99 CSV 저장</span><span aria-hidden="true">→</span><span>② Google 가져오기</span><span aria-hidden="true">→</span><span>③ 휴대폰 동기화</span><span aria-hidden="true">→</span><span>④ 카카오톡 새로고침</span>
      </div>
      <p className="mt-2 text-[12px] text-slate-600">아래 그림은 실제 화면을 단순화한 메뉴 위치 예시이며 실행 버튼이 아닙니다. 기종·앱 버전에 따라 메뉴명과 위치가 다를 수 있습니다.</p>
    </div>

    <div className="grid items-start gap-4 lg:grid-cols-2">
      <article className="min-w-0 rounded-xl border border-slate-300 bg-white p-4" aria-labelledby="phone-contacts-step-1" data-testid="phone-contacts-step-1">
        <h4 id="phone-contacts-step-1" className="flex items-center gap-2 text-[14px] font-semibold"><span className="shrink-0 whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-white">1단계</span>K99 CSV 다운로드</h4>
        <p className="mt-3">통합관리센터 → 고객 이력 관리 → <b>‘고객 명부 엑셀/CSV 다운로드’</b>에서 <b>CSV 파일</b>을 PC에 저장합니다. 현재 화면에서는 <b>‘고객 CSV’</b> 버튼으로 표시됩니다.</p>
        <MenuExample title="PC · K99">
          <div className="mb-3 flex items-center gap-2 border-b pb-2 font-semibold"><Monitor className="h-4 w-4" />통합관리센터</div>
          <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3">
            <div className="rounded-md bg-slate-100 p-2 text-[11px]">고객<br />이력 관리</div>
            <div className="min-w-0 space-y-2"><div className="rounded-md border-2 border-blue-700 bg-blue-50 p-2 text-[12px] font-semibold text-blue-950"><ArrowDownToLine className="mr-1 inline h-4 w-4" />고객 명부 엑셀/CSV 다운로드</div><p className="text-[11px]">현재 버튼명: 고객 CSV</p><div className="rounded border px-2 py-1 text-[11px]">PC 다운로드 폴더 · .csv 파일</div></div>
          </div>
        </MenuExample>
        <CheckPoint>저장된 파일 확장자가 .csv인지, 이름·전화번호가 있는지 확인합니다. 엑셀에서 열 때 전화번호 열을 텍스트로 유지해 앞자리 0이 빠지지 않도록 합니다.</CheckPoint>
      </article>

      <article className="min-w-0 rounded-xl border border-blue-300 bg-white p-4" aria-labelledby="phone-contacts-step-2" data-testid="phone-contacts-step-2">
        <h4 id="phone-contacts-step-2" className="flex items-center gap-2 text-[14px] font-semibold"><span className="shrink-0 whitespace-nowrap rounded-md bg-blue-800 px-2 py-1 text-white">2단계</span>Google 주소록 일괄 업로드</h4>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5">
          <li>PC에서 <HelpLink href="https://contacts.google.com/">구글 주소록 열기</HelpLink> 후 <b>매장 휴대폰과 같은 Google 계정</b>인지 오른쪽 상단 프로필에서 확인합니다.</li>
          <li>왼쪽 <b>가져오기 → 파일 선택 → CSV 선택 → 가져오기</b>를 누릅니다. 왼쪽 메뉴가 안 보이면 왼쪽 위 메뉴 버튼을 먼저 누릅니다.</li>
          <li><b>병합 및 수정</b>에서 제안된 중복 연락처를 확인한 뒤 병합합니다. 메뉴는 화면에 따라 왼쪽 또는 상단 제안에 표시됩니다. 중복이 모두 자동 정리된다고 가정하지 마세요.</li>
        </ol>
        <MenuExample title="PC · 구글 주소록">
          <div className="mb-2 border-b pb-2 text-right text-[11px]">오른쪽 상단 프로필 → 매장 Google 계정 확인</div>
          <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3">
            <div className="space-y-2 text-[11px]"><div className="rounded border-2 border-blue-700 bg-blue-50 p-1.5 font-semibold">가져오기</div><div className="rounded bg-slate-100 p-1.5">병합 및 수정</div></div>
            <div className="min-w-0 rounded-lg border p-2"><p className="font-semibold">연락처 가져오기</p><div className="mt-2 rounded border-2 border-blue-700 px-2 py-1">① 파일 선택 · .csv</div><div className="mt-2 rounded bg-blue-800 px-2 py-1 text-center font-semibold text-white">② 가져오기</div></div>
          </div>
        </MenuExample>
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
          <p className="font-semibold">업로드 전 · Google 열 이름 맞추기</p>
          <p className="mt-1">현재 K99 CSV는 한국어 열 이름이라 그대로 올리면 연락처 필드에 올바르게 배치되지 않을 수 있습니다. Google 공식 안내의 샘플 양식을 열어 <b>이름 열 전체</b>를 <code>First Name</code> 열로, <b>전화번호 열 전체</b>를 <code>Phone 1 - Value</code> 열로 일괄 붙여넣고 CSV로 저장하세요. 고객을 한 명씩 다시 입력할 필요는 없습니다.</p>
          <p className="mt-1">헤더 행은 유지하고, 정액권 잔액·매출·고객 특이사항 등 연락처 등록에 불필요한 열은 외부에 올리지 마세요.</p>
        </div>
        <CheckPoint>가져온 연락처에서 실제 이름과 전화번호 필드를 확인합니다. 3,000명을 넘는 명부는 파일을 나눠 가져옵니다.</CheckPoint>
        <p className="mt-3"><HelpLink href={GOOGLE_IMPORT_HELP}>Google 공식 가져오기·샘플 양식 안내</HelpLink></p>
      </article>

      <article className="min-w-0 rounded-xl border border-emerald-300 bg-white p-4" aria-labelledby="phone-contacts-step-3" data-testid="phone-contacts-step-3">
        <h4 id="phone-contacts-step-3" className="flex items-center gap-2 text-[14px] font-semibold"><span className="shrink-0 whitespace-nowrap rounded-md bg-emerald-800 px-2 py-1 text-white">3단계</span>매장 휴대폰 연락처 자동 동기화</h4>
        <p className="mt-3">매장 휴대폰의 <b>인터넷·Wi-Fi를 켜고</b>, PC에서 가져오기에 사용한 Google 계정의 연락처 동기화가 켜져 있는지 확인합니다. 반영까지 시간이 걸릴 수 있습니다.</p>
        <MenuExample title="휴대폰 · 설정">
          <div className="mx-auto max-w-[270px] rounded-2xl border-2 border-slate-400 p-3">
            <div className="mb-2 flex items-center justify-between border-b pb-2 font-semibold"><Smartphone className="h-4 w-4" />계정 동기화<Wifi className="h-4 w-4" /></div>
            <p className="text-[11px]">계정 및 백업 → 계정 관리 → Google</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-600 bg-emerald-50 p-2"><b>연락처</b><span className="text-emerald-900">동기화 켜짐 확인</span></div>
            <div className="mt-2 rounded border-2 border-emerald-700 p-2 text-center font-semibold">지연 시 → 지금 동기화</div>
          </div>
        </MenuExample>
        <p>지연되면 <b>설정 → 계정 및 백업 → 계정 관리 → Google 계정 → 계정 동기화 → 연락처</b>에서 동기화를 켜고 <b>지금 동기화</b>를 실행합니다. 기종에 따라 ‘계정’ 또는 ‘비밀번호 및 계정’으로 표시됩니다. Google 연락처 앱에서 목록을 아래로 당겨 수동 갱신할 수도 있습니다.</p>
        <CheckPoint>휴대폰 연락처 앱에서 해당 Google 계정을 선택하고, 방금 가져온 고객 이름과 전화번호가 나타나는지 확인합니다. PC의 Microsoft 계정 확인과는 별도 절차입니다.</CheckPoint>
        <p className="mt-3"><HelpLink href={GOOGLE_SYNC_HELP}>Google 공식 연락처 동기화 안내</HelpLink></p>
      </article>

      <article className="min-w-0 rounded-xl border border-amber-300 bg-white p-4" aria-labelledby="phone-contacts-step-4" data-testid="phone-contacts-step-4">
        <h4 id="phone-contacts-step-4" className="flex items-center gap-2 text-[14px] font-semibold"><span className="shrink-0 whitespace-nowrap rounded-md bg-amber-300 px-2 py-1 text-slate-950">4단계</span>카카오톡 자동 친구 추가 반영</h4>
        <p className="mt-3">휴대폰 설정에서 <b>카카오톡의 연락처 권한을 허용</b>합니다. 카카오톡 <b>설정 → 친구</b> 또는 <b>친구 탭 → 설정(톱니바퀴) → 친구 관리</b>로 들어갑니다.</p>
        <MenuExample title="휴대폰 · 카카오톡">
          <div className="mx-auto max-w-[270px] rounded-2xl border-2 border-slate-400 p-3">
            <p className="border-b pb-2 font-semibold">설정 → 친구 / 친구 관리</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded bg-amber-100 p-2"><b>자동 친구 추가</b><span className="rounded-full bg-amber-300 px-3 py-0.5 font-semibold">켜짐 확인</span></div>
            <div className="mt-3 rounded border-2 border-amber-600 p-2 text-center font-semibold"><RefreshCw className="mr-1 inline h-4 w-4" />친구 목록 새로고침</div>
            <p className="mt-2 text-center text-[11px]">휴대폰에서 해당 메뉴를 직접 터치하세요</p>
          </div>
        </MenuExample>
        <p><b>자동 친구 추가</b>를 켠 뒤 <b>친구 목록 새로고침</b>을 터치하고 반영될 때까지 기다립니다. 친구 목록에서 고객 이름을 검색해 확인합니다.</p>
        <CheckPoint>연락처 저장만으로 모든 고객의 친구 추가가 보장되지는 않습니다. 번호 변경·미가입·상대방 설정·숨김/차단 상태 등에 따라 반영되지 않을 수 있으며, 재업로드를 반복하기 전 공식 도움말을 확인하세요.</CheckPoint>
        <p className="mt-3"><HelpLink href={KAKAO_FRIEND_HELP}>카카오톡 공식 친구 추가 도움말</HelpLink></p>
      </article>
    </div>
    <p className="flex items-start gap-2 rounded-lg border bg-slate-50 p-3 text-slate-700"><CloudDownload className="mt-0.5 h-4 w-4 shrink-0" /><span>이 화면은 작업자가 직접 진행하는 안내입니다. K99가 연락처를 Google에 업로드하거나, 외부 앱을 백그라운드에서 자동 동기화하거나, 카카오톡 친구 추가·메시지 발송 버튼을 대신 누르지 않습니다. 외부 동기화는 K99 고객 명부·장부를 수정하지 않습니다.</span></p>
  </section>;
}
