import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { canRestoreKoreanFocus } from "@/lib/korean-input-policy";
import { useKoreanCompositionTasks } from "@/hooks/use-korean-composition-tasks";
import { useQueryClient } from "@tanstack/react-query";
import {
  Download, Hash, Keyboard, Database, HardDrive, Film, Monitor, PhoneCall, MessagesSquare, Percent, Printer, QrCode, RotateCw, Save, ShieldAlert, ShieldCheck, Smartphone, Store, Tag,
} from "lucide-react";
import { downloadZoneQrSheetHtml, downloadZoneQrSheetPng, printZoneQrSheet } from "@/lib/zone-qr-sheet";
import {
  getGetBackupStatusQueryKey, getGetMonitorVideoLibraryQueryKey, getGetWorkspaceQueryKey, useCreateBackup, useGetBackupStatus, useInspectDatabase, useSaveSettings, useTestXprinter424bRawPrint, useVerifyBackup,
  type CompatibilityReport, type MessageSettings, type MonitorVideoLibrary, type StoreSettings, type Workspace, type Xprinter424bRawTestResult,
} from "@workspace/api-client-react";
import { DEFAULT_MESSAGES, DEFAULT_MESSAGE_TITLES, MESSAGE_VARIABLES, messageTitle, messageValues, renderMessage, messagePricingWarnings } from "@workspace/k99-core/policies";
import { notifyMessageSettingsSaved, useMessageSettingsSync } from "@/hooks/use-message-templates";
import { useToast } from "@/hooks/use-toast";
import { useRefresh, useWorkspace } from "@/hooks/use-k99";
import { LoadState, PageTitle } from "@/components/shell";
import { errMsg, fmtDate, safeHttps } from "@/lib/k99";
import { VIDEO_LIST, displayUrl, placeCustomerWindowNow, saveCustomerMonitorPreference, primeCustomerScreen, type VideoKey, type CustomerMonitorMode } from "@/lib/customer-display";
import { IriunPhoneGuide } from "@/components/iriun-phone-guide";
import { ShopPhoneGuide } from "@/components/shop-phone-guide";
import { ContactVcfButton, VCF_GUIDE } from "@/components/contact-vcf-button";
import { Link, useSearch } from "wouter";
import { SETUP_WIZARD_DISPLAY_NAME, SETUP_WIZARD_ROUTE_PATH } from "@/setup-wizard";
import { MonitorVideoSettings } from "@/components/monitor-video-settings";
import { ManualTagGuide } from "@/components/manual-tag-dialog";
import { DEFAULT_PRICING_URL } from "@/lib/ecosystem-links";
import { DEFAULT_STORE_INFORMATION } from "@workspace/k99-core/store-information";
import { calculatePrice, resolveDiscountPolicy, validDiscountTiers } from "@workspace/k99-core/pricing";

export default function SettingsPage() {
  const q = useWorkspace();
  useMessageSettingsSync();
  if (q.isLoading) return <LoadState />;
  if (q.isError || !q.data) return <LoadState error onRetry={() => q.refetch()} />;
  return <Settings ws={q.data} />;
}

type K = keyof StoreSettings;
type TabId = "hw" | "printer" | "camera" | "shopPhone" | "photos" | "messages" | "store" | "price" | "backup";
const TABS: { id: TabId; l: string; I: typeof Store; fields: K[] }[] = [
  { id: "hw", l: "풋 스위치", I: Keyboard, fields: ["footswitchKey", "captureZoomKey", "captureNextKey", "captureZoomStep"] },
  { id: "printer", l: "라벨프린터", I: Printer, fields: ["labelPrinter", "tagMode", "tagEnabled", "laundryTagMode", "manualTagNextNumber", "numberTagNextNumber", "xprinter424bTransport", "xprinter424bAutoFallback", "xprinter424bDpi", "xprinter424bScalePercent", "xprinter424bQueueName"] },
  { id: "camera", l: "촬영용 휴대폰", I: Smartphone, fields: ["iriunAutoStart"] },
  { id: "shopPhone", l: "매장 전용 휴대폰", I: PhoneCall, fields: [] },
  { id: "photos", l: "영상관리", I: Film, fields: ["customerMonitorMode", "customerMonitorDisplayId", "intakePhotoPath", "comparisonPhotoPath", "archiveRoot", "photoRetentionDays"] },
  { id: "messages", l: "기본 메시지", I: MessagesSquare, fields: ["messages", "messageTitles", "messageOperatingHours"] },
  { id: "store", l: "매장정보", I: Store, fields: ["storeName", "phone", "introduction", "storeDiscountNotice", "bankName", "bankAccount", "bankHolder", "prescriptionUrl", "pricingUrl", "diaryUrl", "videoUrl", "bandUrl", "kakaoExecutablePath", "videos"] },
  { id: "price", l: "가격정책", I: Percent, fields: ["discountEnabled", "discountMinTotal", "discountPercent", "discountTiers"] },
  { id: "backup", l: "백업", I: HardDrive, fields: ["backupEnabled", "backupHours", "backupPath", "backupIncludePhotos"] },
];
const pick = (s: StoreSettings, fields: K[]) => Object.fromEntries(fields.map((k) => [k, s[k]])) as Partial<StoreSettings>;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const MSG_KEYS = (Object.keys(DEFAULT_MESSAGES) as (keyof MessageSettings)[])
  .filter(k => !["day7", "day12", "inspection", "ready", "delivery"].includes(k)).map(k => ({ k }));
const VARS = MESSAGE_VARIABLES;
const LINKS: { k: "prescriptionUrl" | "pricingUrl" | "diaryUrl" | "videoUrl" | "bandUrl"; l: string }[] = [
  { k: "prescriptionUrl", l: "AI 세탁 처방" }, { k: "pricingUrl", l: "명품 세탁비 계산" }, { k: "diaryUrl", l: "나의 세탁 일기" }, { k: "videoUrl", l: "영상" },
  { k: "bandUrl", l: "네이버 밴드" },
];

function Block({ n, title, children, right }: { n: number; title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="sector p-5 pl-6 space-y-3 rise" style={{ ["--sec" as string]: n === 3 ? "var(--sector-3)" : n === 2 ? "var(--sector-2)" : "var(--sector-1)" }}>
      <div className="flex flex-wrap items-center gap-2.5"><span className="sector-badge">{n}</span><h2 className="text-[15px] font-semibold flex-1 min-w-0">{title}</h2>{right}</div>
      {children}
    </section>
  );
}
function Chips<T extends string | number>({ value, opts, onChange, id, disabled }: { value: T | undefined; opts: { v: T; l: string; icon?: ReactNode }[]; onChange: (v: T) => void; id: string; disabled?: boolean }) {
  return <div className="flex flex-wrap gap-1.5">{opts.map((o) => <button type="button" key={String(o.v)} className="chip num !h-9 !px-3.5 !text-[13px] inline-flex items-center gap-1.5" disabled={disabled} data-on={value === o.v} onClick={() => onChange(o.v)} data-testid={`chip-${id}-${o.v}`}>{o.icon}{o.l}</button>)}</div>;
}
const Hint = ({ children }: { children: ReactNode }) => <p className="text-[11.5px] text-muted-foreground leading-relaxed">{children}</p>;

function Settings({ ws }: { ws: Workspace }) {
  const search = useSearch();
  const { toast } = useToast();
  const refresh = useRefresh();
  const save = useSaveSettings();
  const qc = useQueryClient();
  const [f, setF] = useState<StoreSettings>(ws.settings);
  const init = useRef(false);
  useEffect(() => { if (!init.current) { init.current = true; setF(ws.settings); } }, [ws.settings]);
  const latest = useRef(ws.settings);
  const messageBase = useRef(ws.settings);
  useEffect(() => {
    const fields = TABS.find(t => t.id === "messages")!.fields;
    setF(cur => {
      if (fields.every(k => same(ws.settings[k], messageBase.current[k]))) { messageBase.current = ws.settings; return cur; }
      if (!fields.every(k => same(cur[k], messageBase.current[k]))) return cur;
      messageBase.current = ws.settings;
      return { ...cur, ...pick(ws.settings, fields) };
    });
  }, [ws.settings]);
  const manualStartEdited = useRef(false);
  const numberStartEdited = useRef(false);
  const kakaoBase = useRef(ws.settings.kakaoExecutablePath);
  useEffect(() => {
    const previous = kakaoBase.current;
    kakaoBase.current = ws.settings.kakaoExecutablePath;
    setF(cur => cur.kakaoExecutablePath === previous ? { ...cur, kakaoExecutablePath: ws.settings.kakaoExecutablePath } : cur);
  }, [ws.settings.kakaoExecutablePath]);
  useEffect(() => {
    if (!manualStartEdited.current) setF(cur => ({ ...cur, manualTagNextNumber: ws.settings.manualTagNextNumber }));
  }, [ws.settings.manualTagNextNumber]);
  useEffect(() => {
    if (!numberStartEdited.current) setF(cur => ({ ...cur, numberTagNextNumber: ws.settings.numberTagNextNumber }));
  }, [ws.settings.numberTagNextNumber]);
  latest.current = ws.settings;
  const [tab, setTab] = useState<TabId>(() => {
    const section = new URLSearchParams(window.location.search).get("section");
    return section === "google-contacts" ? "shopPhone" : section === "videos" ? "photos" : "hw";
  });
  useEffect(() => {
    if (new URLSearchParams(search).get("section") === "google-contacts") setTab("shopPhone");
  }, [search]);
  const busy = save.isPending;
  const set = <Key extends K>(k: Key, v: StoreSettings[Key]) => { if (!busy) { if (k === "manualTagNextNumber") manualStartEdited.current = true; if (k === "numberTagNextNumber") numberStartEdited.current = true; setF((s) => ({ ...s, [k]: v })); } };
  const dirty = (id: TabId) => { const t = TABS.find((x) => x.id === id)!; return t.fields.some((k) => !same(f[k], ws.settings[k])); };

  const validate = (id: TabId): string | null => {
    if (id === "printer" && f.laundryTagMode === "manual" && (!Number.isInteger(f.manualTagNextNumber) || (f.manualTagNextNumber ?? 0) < 1 || (f.manualTagNextNumber ?? 0) > 10000)) return "수기택 시작 번호는 1~10000의 정수로 입력하세요";
    if (id === "printer" && f.laundryTagMode === "number" && (!Number.isInteger(f.numberTagNextNumber) || (f.numberTagNextNumber ?? 0) < 1 || (f.numberTagNextNumber ?? 0) > 10000)) return "번호 택 시작 번호는 1~10000의 정수로 입력하세요";
    if (id === "printer" && f.labelPrinter === "Xprinter XP-424B") {
      const scale = f.xprinter424bScalePercent ?? 100;
      if (!Number.isInteger(scale) || scale < 70 || scale > 130) return "424B 전용 배율은 70~130% 사이의 정수로 입력하세요";
    }
    if (id === "store") {
      if (!f.storeName.trim()) return "매장명을 입력하세요";
      const bad = LINKS.find((l) => f[l.k] && !safeHttps(f[l.k]));
      if (bad) return `${bad.l} 주소는 https:// 로 시작해야 합니다`;
      const badV = VIDEO_LIST.find((v) => f.videos?.[v.key]?.trim() && !safeHttps(f.videos?.[v.key]));
      if (badV) return `${badV.label} 영상 주소는 https:// 로 시작해야 합니다`;
    }
    if (id === "photos" && f.archiveRoot.trim().length < 3) return "저장 경로(root)를 3자 이상 입력하세요";
    if (id === "price") {
      const tiers = resolveDiscountPolicy(f).tiers;
      if (tiers.some(t => t.percent < 0 || t.percent > 100)) return "할인율은 0~100 사이여야 합니다";
      if (tiers.length === 2 && tiers[1].minTotal <= tiers[0].minTotal) return "2단계 기준 금액은 1단계보다 커야 합니다";
      if (!validDiscountTiers(tiers)) return "할인 기준 금액과 할인율을 확인해 주세요";
    }
    if (id === "backup" && ((f.backupHours ?? 24) < 1 || (f.backupHours ?? 24) > 168)) return "백업 간격은 1~168시간이어야 합니다";
    return null;
  };
  const saveSection = (id: TabId, printer?: StoreSettings["labelPrinter"]) => {
    if (busy) return;
    const t = TABS.find((x) => x.id === id)!;
    const err = printer ? null : validate(id);
    if (err) { toast({ variant: "destructive", title: err }); return; }
    if (id === "photos") {
      const videoQueryState = qc.getQueryState<MonitorVideoLibrary>(getGetMonitorVideoLibraryQueryKey());
      const scanFailed = videoQueryState?.status === "error";
      const emptyLocalScan = Boolean(videoQueryState?.data?.local && videoQueryState.data.files.length === 0);
      if ((scanFailed || emptyLocalScan) && !dirty("photos")) {
        toast({
          title: scanFailed ? "영상 목록 조회 오류로 기존 설정을 보호했습니다" : "인식된 영상 파일이 없어 기존 설정을 보호했습니다",
          description: "기존에 저장된 영상·경로 설정을 덮어쓰지 않았습니다. 폴더에 영상을 넣은 뒤 [영상 목록 새로고침]을 눌러 주세요.",
        });
        return;
      }
    }
    const data: StoreSettings = printer
      ? { ...latest.current, labelPrinter: printer, tagMode: "print-dialog" }
      : { ...latest.current, ...pick(f, t.fields) };
    if (id === "photos") data.videos = latest.current.videos;
    if (id === "messages") data.settingsRevision = messageBase.current.settingsRevision ?? 0;
    if (id === "printer" && !printer && (data.laundryTagMode !== "manual" || !manualStartEdited.current)) data.manualTagNextNumber = latest.current.manualTagNextNumber;
    if (id === "printer" && !printer && (data.laundryTagMode !== "number" || !numberStartEdited.current)) data.numberTagNextNumber = latest.current.numberTagNextNumber;
    save.mutate({ data }, {
      onSuccess: (s) => {
        latest.current = s;
        if (id === "messages") messageBase.current = s;
        if (id === "printer" && !printer) { manualStartEdited.current = false; numberStartEdited.current = false; }
        qc.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? {...old,settings:s} : old);
        setF((cur) => ({ ...cur, ...pick(s, printer ? ["labelPrinter", "tagMode"] : t.fields) }));
        refresh();
        const notified = !["messages", "store", "price"].includes(id) || notifyMessageSettingsSaved();
        toast({ title: `${t.l} 설정을 저장했습니다`, description: notified ? "다른 화면의 미저장 내용은 그대로 유지됩니다." : "저장됐지만 다른 창의 자동 갱신이 차단됐습니다. 해당 화면을 다시 열어 확인하세요." });
      },
      onError: (e) => { refresh(); toast({ variant: "destructive", title: "저장 실패 · 입력 내용은 그대로 남아 있습니다", description: errMsg(e) }); },
    });
  };
  const save424bTransport = (transport: "raw-tspl" | "windows-spooler") => {
    if (busy) return;
    const scale = f.xprinter424bScalePercent ?? 100;
    if (!Number.isInteger(scale) || scale < 70 || scale > 130) {
      toast({ variant: "destructive", title: "424B 전용 배율은 70~130% 사이의 정수로 입력하세요" });
      return;
    }
    const dpi: 203 | 300 = f.xprinter424bDpi === 300 ? 300 : 203;
    const data: StoreSettings = {
      ...latest.current,
      labelPrinter: "Xprinter XP-424B",
      xprinter424bTransport: transport,
      xprinter424bAutoFallback: false,
      xprinter424bDpi: dpi,
      xprinter424bScalePercent: scale,
      xprinter424bQueueName: (f.xprinter424bQueueName ?? "").trim(),
    };
    save.mutate({ data }, {
      onSuccess: (s) => {
        latest.current = s;
        qc.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? { ...old, settings: s } : old);
        setF((cur) => ({ ...cur, ...pick(s, ["labelPrinter", "xprinter424bTransport", "xprinter424bAutoFallback", "xprinter424bDpi", "xprinter424bScalePercent", "xprinter424bQueueName"]) }));
        refresh();
        toast({
          title: transport === "raw-tspl" ? "424B 직접 전송(RAW/TSPL) 방식으로 저장했습니다" : "424B 기본 Windows 인쇄 방식으로 되돌렸습니다",
          description: transport === "raw-tspl"
            ? `이 PC의 424B 출력은 ${dpi} DPI · ${scale}% 배율 직접 전송 모드로 유지됩니다. 자동 전환은 OFF 상태입니다.`
            : "자동 전환 OFF 상태를 유지하며 기본 Windows 인쇄 경로를 사용합니다.",
        });
      },
      onError: (e) => { refresh(); toast({ variant: "destructive", title: "424B 전송 방식 저장 실패", description: errMsg(e) }); },
    });
  };
  const revert = (id: TabId) => { const t = TABS.find((x) => x.id === id)!; if (id === "printer") { manualStartEdited.current = false; numberStartEdited.current = false; } setF((s) => ({ ...s, ...pick(ws.settings, t.fields) })); };
  const cur = TABS.find((t) => t.id === tab)!;
  const bar = cur.fields.length > 0 && (
    <div className="sticky bottom-0 z-10 mt-4 -mx-1 px-3 py-2.5 rounded-lg border bg-card/95 backdrop-blur flex flex-wrap items-center gap-2 shadow-[0_-8px_24px_-18px_hsl(222_30%_20%/.4)]">
      <span className="text-[12.5px] flex-1 min-w-[160px]" data-testid="text-section-state">{busy ? "저장하는 중입니다. 잠시 기다려 주세요." : dirty(tab) ? `${cur.l} 변경 내용이 저장되지 않았습니다` : "저장된 상태입니다"}</span>
      <button type="button" className="chip !h-10" disabled={busy || !dirty(tab)} onClick={() => revert(tab)} data-testid="button-section-revert">되돌리기</button>
      <button type="button" onClick={() => saveSection(tab)} disabled={busy || (tab !== "photos" && !dirty(tab))} className="h-10 px-5 rounded-md bg-primary text-primary-foreground text-[14px] font-semibold inline-flex items-center gap-2 active:scale-[.97] transition-transform disabled:opacity-45" data-testid="button-save-section"><Save className="w-[18px] h-[18px]" />{busy ? "저장 중" : tab === "printer" ? "택 설정 저장" : `${cur.l} 저장`}</button>
      {tab === "printer" && <ManualTagGuide />}
    </div>
  );

  return (
    <div className="max-w-6xl">
      <PageTitle
        title="매장설정"
        sub="각 화면의 [저장]은 그 화면 항목만 V3 시험 서버에 반영합니다."
        right={
          <Link
            href={SETUP_WIZARD_ROUTE_PATH}
            data-testid="link-settings-setup-wizard"
            className="inline-flex items-center justify-center h-11 px-4 rounded-lg border-2 border-primary/50 bg-primary/10 text-primary text-[14px] font-bold hover:bg-primary/15 whitespace-nowrap"
          >
            {SETUP_WIZARD_DISPLAY_NAME} 열기
          </Link>
        }
      />
      <div className="grid gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
        <nav className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible pb-1 md:pb-0 md:sticky md:top-2 self-start" aria-label="설정 메뉴">
          {TABS.map((t, i) => (
            <button type="button" key={t.id} onClick={() => setTab(t.id)} data-testid={`tab-settings-${t.id}`}
              className={`shrink-0 h-11 px-3 rounded-md text-left text-[13.5px] inline-flex items-center gap-2.5 border transition-colors ${tab === t.id ? "bg-[hsl(var(--sidebar))] text-[hsl(var(--sidebar-foreground))] border-transparent" : "bg-card hover:border-primary/40"}`}>
              <span className={`num text-[11px] w-5 ${tab === t.id ? "text-[hsl(var(--sidebar-primary))]" : "text-muted-foreground"}`}>{String(i + 1).padStart(2, "0")}</span>
              <t.I className="w-4 h-4 shrink-0" /><span className="whitespace-nowrap flex-1">{t.l}</span>
              {dirty(t.id) && <span className="w-2 h-2 rounded-full bg-[hsl(var(--brass))]" title="미저장" />}
            </button>
          ))}
        </nav>
        <div className="min-w-0" key={tab}>
          {tab === "hw" && <Hardware f={f} set={set} busy={busy} />}
          {tab === "printer" && <PrinterSec f={f} set={set} busy={busy} onPrinter={v => saveSection("printer", v)} onSave424bTransport={save424bTransport} savedTransport={ws.settings.xprinter424bTransport ?? "windows-spooler"} exhausted={ws.settings.manualTagNumbersExhausted} />}
          {tab === "camera" && (
            <Block n={1} title="촬영용 휴대폰 · 1인용 웹캠 설치 및 자동 실행">
              <div className="rounded-lg border bg-muted/20 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[14px] font-semibold">K99 시작 시 Iriun Webcam 자동 실행</p>
                    <p className="text-[12px] text-muted-foreground">프로그램을 켤 때 이미 실행 중이면 중복 실행하지 않고, 꺼져 있으면 자동으로 실행·최소화합니다.</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="chip !h-9 !px-3.5 font-semibold"
                      disabled={busy}
                      data-on={f.iriunAutoStart !== false}
                      onClick={() => set("iriunAutoStart", true)}
                      data-testid="button-iriun-autostart-on"
                    >
                      켜짐 (권장)
                    </button>
                    <button
                      type="button"
                      className="chip !h-9 !px-3.5 font-semibold"
                      disabled={busy}
                      data-on={f.iriunAutoStart === false}
                      onClick={() => set("iriunAutoStart", false)}
                      data-testid="button-iriun-autostart-off"
                    >
                      꺼짐
                    </button>
                  </div>
                </div>
                <Hint>변경 후 아래 「설정 저장」을 누르면 다음 K99 재시작부터 자동 반영됩니다.</Hint>
              </div>
              <Hint>구형 스마트폰을 매장 촬영 카메라로 씁니다. 아래 버튼으로 설치 QR과 유선·무선 연결 방법, 실시간 PC 실행 상태를 확인하세요.</Hint>
              <IriunPhoneGuide />
            </Block>
          )}
          {tab === "shopPhone" && <Block n={2} title="매장 전용 휴대폰 · 휴대폰과 연결"><ContactVcfButton /><p className="text-base leading-relaxed">{VCF_GUIDE}</p><ShopPhoneGuide /></Block>}
          {tab === "photos" && <PhotosSec f={f} set={set} busy={busy} />}
          {tab === "messages" && <MessagesSec f={f} setF={setF} busy={busy} />}
          {tab === "store" && <StoreSec f={f} set={set} setF={setF} busy={busy} />}
          {tab === "price" && <PriceSec f={f} set={set} busy={busy} />}
          {tab === "backup" && <BackupSec f={f} set={set} busy={busy} ws={ws} />}
          {bar}
        </div>
      </div>
    </div>
  );
}

type SecP = { f: StoreSettings; set: <Key extends K>(k: Key, v: StoreSettings[Key]) => void; busy: boolean };

function Hardware({ f, set, busy }: SecP) {
  return (
    <Block n={1} title="풋 스위치 · 촬영 단축키">
      <label className="label">촬영 키 · 3단 좌측 풋스위치</label>
      <Chips id="foot" disabled={busy} value={f.footswitchKey} onChange={(v) => set("footswitchKey", v)} opts={[{ v: "F8", l: "F8" }]} />
      <div className="grid grid-cols-2 gap-4 pt-2 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-6">
        <div className="min-w-0 space-y-2">
          <label className="label block">확대 키 · 중앙 풋스위치</label>
          <Chips id="zoomkey" disabled={busy} value={f.captureZoomKey} onChange={(v) => set("captureZoomKey", v)} opts={[{ v: "F6", l: "F6" }, { v: "F11", l: "F11" }]} />
        </div>
        <div className="min-w-0 space-y-2">
          <label className="label block">한 번 누를 때 확대 단계</label>
          <Chips id="zoomstep" disabled={busy} value={f.captureZoomStep} onChange={(v) => set("captureZoomStep", v)} opts={[{ v: 0.25, l: "0.25배" }, { v: 0.5, l: "0.5배" }, { v: 1, l: "1배" }]} />
        </div>
      </div>
      <label className="label block pt-2">다음 품목 키 · 우측 풋스위치</label>
      <Chips id="nextkey" disabled={busy} value={f.captureNextKey} onChange={(v) => set("captureNextKey", v)} opts={[{ v: "F7", l: "F7" }, { v: "F10", l: "F10" }]} />
      <Hint>같은 키를 두 기능에 겹쳐 쓰지 않도록 서로 다른 키만 고를 수 있게 나뉘어 있습니다. 풋스위치 장비 설정의 키와 일치시켜 주세요.</Hint>
    </Block>
  );
}

function PrinterSec({
  f, set, busy, onPrinter, onSave424bTransport, savedTransport, exhausted,
}: SecP & {
  onPrinter: (printer: StoreSettings["labelPrinter"]) => void;
  onSave424bTransport: (transport: "raw-tspl" | "windows-spooler") => void;
  savedTransport: "windows-spooler" | "raw-tspl";
  exhausted?: boolean;
}) {
  const mode = f.laundryTagMode ?? (f.tagEnabled ? "label" : "none");
  const is424b = f.labelPrinter === "Xprinter XP-424B";
  const dpi424b: 203 | 300 = f.xprinter424bDpi === 300 ? 300 : 203;
  const scale424b = f.xprinter424bScalePercent ?? 100;
  const queue424b = f.xprinter424bQueueName ?? "";
  const test424b = useTestXprinter424bRawPrint();
  const [testResult, setTestResult] = useState<Xprinter424bRawTestResult | null>(null);
  const testSignature = `${dpi424b}|${scale424b}|${queue424b.trim()}`;
  const [testedSignature, setTestedSignature] = useState<string>("");
  const testSucceeded = testResult?.state === "submitted" && testedSignature === testSignature;
  const dotW = Math.max(8, Math.floor((Math.round(30 * (dpi424b / 25.4) * (scale424b / 100))) / 8) * 8);
  const dotH = Math.max(8, Math.round(45 * (dpi424b / 25.4) * (scale424b / 100)));

  const run424bManualTest = () => {
    if (busy || test424b.isPending) return;
    test424b.mutate(
      { data: { dpi: dpi424b, scalePercent: scale424b, queueName: queue424b.trim() || undefined, pages: 1 } },
      {
        onSuccess: (res) => {
          setTestResult(res);
          setTestedSignature(res.state === "submitted" ? testSignature : "");
        },
        onError: (err) => {
          setTestResult({
            state: "failed",
            message: errMsg(err),
            dpi: dpi424b,
            scalePercent: scale424b,
            pagesSent: 0,
          });
          setTestedSignature("");
        },
      },
    );
  };

  return (
    <Block n={1} title="라벨프린터 · 세탁물 태그">
      <label className="label">사용 프린터</label>
      <Chips
        id="printer"
        disabled={busy}
        value={f.labelPrinter}
        onChange={v => {
          if (v === "TSC" || v === "Xprinter XP-TT374B" || v === "Xprinter XP-424B") {
            setTestResult(null);
            setTestedSignature("");
            onPrinter(v);
          }
        }}
        opts={[
          { v: "TSC", l: "TSC" },
          // 화면 표기만 XP-TT434B. 저장값은 기존 매장 설정·인쇄 경로와 같게 유지한다.
          { v: "Xprinter XP-TT374B", l: "Xprinter XP-TT434B" },
          { v: "Xprinter XP-424B", l: "Xprinter XP-424B" },
        ]}
      />
      <Hint>프린터를 선택하면 기본 Windows 인쇄 경로로 저장합니다. 기존 TSC·XP-TT434B 정상 매장의 인쇄 경로와 용지·DPI 설정은 자동 변경하지 않습니다.</Hint>
      {is424b && (
        <div className="space-y-3 rounded-lg border-2 border-primary/30 bg-primary/5 p-4" data-testid="panel-xprinter-424b">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[14px] font-bold text-foreground">Xprinter XP-424B 전용 수동 직접 전송(RAW/TSPL) 설정</p>
              <p className="text-[12px] text-muted-foreground">자동 전환(auto-fallback)은 기본 OFF입니다. 수동 테스트 성공 후 사용자가 저장을 눌렀을 때만 이 PC에 직접 전송 방식을 고정합니다.</p>
            </div>
            <span className="text-[12px] font-semibold px-2.5 py-1 rounded-md border bg-card" data-testid="badge-424b-transport">
              {savedTransport === "raw-tspl" ? "저장된 방식: 직접 전송(RAW/TSPL) 고정" : "저장된 방식: 기본 Windows 인쇄 (자동 전환 OFF)"}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="label block">424B 전용 해상도(DPI) · 434B(300 DPI)와 분리</label>
              <Chips
                id="424b-dpi"
                disabled={busy || test424b.isPending}
                value={dpi424b}
                onChange={v => { if (v === 203 || v === 300) set("xprinter424bDpi", v); }}
                opts={[{ v: 203, l: "203 DPI (424B 기본)" }, { v: 300, l: "300 DPI" }]}
              />
            </div>
            <div className="space-y-1.5">
              <label className="label block" htmlFor="input-424b-scale">424B 전용 배율 보정 (70~130%)</label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="input-424b-scale"
                  type="number"
                  min={70}
                  max={130}
                  step={1}
                  disabled={busy || test424b.isPending}
                  className="field num w-24"
                  value={scale424b}
                  onChange={e => set("xprinter424bScalePercent", Number(e.target.value))}
                  data-testid="input-424b-scale"
                />
                <Chips
                  id="424b-scale-preset"
                  disabled={busy || test424b.isPending}
                  value={scale424b}
                  onChange={v => set("xprinter424bScalePercent", Number(v))}
                  opts={[{ v: 95, l: "95%" }, { v: 100, l: "100%" }, { v: 105, l: "105%" }]}
                />
              </div>
              <Hint>30×45mm 기준 출력 도트: {dotW} × {dotH} dots ({dpi424b} DPI · {scale424b}%). 434B·TSC 용지 설정에는 영향을 주지 않습니다.</Hint>
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="label block" htmlFor="input-424b-queue">424B Windows 프린터 큐 이름 (선택 · 비워 두면 424B 장치만 탐색)</label>
            <input
              id="input-424b-queue"
              type="text"
              maxLength={120}
              disabled={busy || test424b.isPending}
              placeholder="예: Xprinter XP-424B"
              className="field max-w-md"
              value={queue424b}
              onChange={e => set("xprinter424bQueueName", e.target.value)}
              data-testid="input-424b-queue"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              className="h-10 px-4 rounded-md border-2 border-primary bg-card text-primary text-[13.5px] font-bold inline-flex items-center gap-1.5 hover:bg-primary/10 disabled:opacity-45"
              disabled={busy || test424b.isPending}
              onClick={run424bManualTest}
              data-testid="button-424b-raw-test"
            >
              <Printer className="w-4 h-4" />
              {test424b.isPending ? "424B 테스트 전송 중..." : "[424B 직접 전송(RAW/TSPL) 테스트(수동)]"}
            </button>
            <button
              type="button"
              className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-[13.5px] font-bold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-40"
              disabled={busy || !testSucceeded}
              onClick={() => onSave424bTransport("raw-tspl")}
              data-testid="button-424b-save-raw"
            >
              <Save className="w-4 h-4" />
              [이 방식(직접 전송)으로 저장]
            </button>
            {savedTransport === "raw-tspl" && (
              <button
                type="button"
                className="chip !h-10"
                disabled={busy || test424b.isPending}
                onClick={() => onSave424bTransport("windows-spooler")}
                data-testid="button-424b-revert-spooler"
              >
                기본 Windows 인쇄로 되돌리기
              </button>
            )}
          </div>
          {testResult && (
            <div
              role="status"
              data-testid="status-424b-test-result"
              className={`rounded-md border px-3 py-2 text-[12.5px] ${testResult.state === "submitted" ? "border-emerald-600/40 bg-emerald-500/10 text-foreground" : "border-destructive/40 bg-destructive/10 text-destructive"}`}
            >
              <b>{testResult.state === "submitted" ? "수동 테스트 성공" : "수동 테스트 미완료"}</b>: {testResult.message}
              {testResult.state === "submitted" && " — 라벨이 정상 출력되었으면 위의 [이 방식(직접 전송)으로 저장] 버튼을 눌러 이 PC에 고정하세요."}
            </div>
          )}
        </div>
      )}
      <label className="label block pt-2">세탁물 태그 방식</label>
      <Chips id="laundry-tag-mode" disabled={busy} value={mode} onChange={v => { set("laundryTagMode", v); set("tagEnabled", v === "label"); if (v === "label") set("tagMode", "print-dialog"); }} opts={[{ v: "label", l: "라벨 프린터" }, { v: "manual", l: "수기택" }, { v: "number", l: "번호 택", icon: <Hash className="w-4 h-4 shrink-0" /> }, { v: "none", l: "택 미사용" }]} />
      <Hint>{mode === "label" ? "세탁물별 첫 사진 저장 시 한 번만 라벨 인쇄창을 엽니다. 수기택·번호택 번호는 표시하지 않습니다. 같은 품목 반복 촬영에는 재발행하지 않습니다." : mode === "manual" ? "수기 접수번호-품목번호(예: 3-1, 3-2)를 사용하며 라벨 자동 인쇄는 하지 않습니다. 기존 접수번호도 함께 보존합니다." : mode === "number" ? "1~10,000 순수 숫자 순번(예: 4, 5, 6 ... 13 · 하이픈 없음)을 세탁물 벌수만큼 연속 부여하며 실물 태그 출력은 하지 않습니다." : "새 택 번호를 배정하지 않고 라벨도 자동 발행하지 않습니다. 과거 번호는 보존합니다."}</Hint>
      {mode === "manual" && <div className="space-y-2 rounded-md border bg-muted/25 p-3">
        {exhausted && <p role="alert" className="text-sm text-destructive">수기 접수번호 1~10000을 모두 사용했습니다. 기존 번호는 재사용하지 않으며, 수기택 신규 배정은 중단됩니다.</p>}
        <label className="label block" htmlFor="manual-tag-next">다음 접수 시작 번호 (1~10000)</label>
        <input id="manual-tag-next" className="field num max-w-xs" type="number" min={1} max={10000} step={1} disabled={busy} value={f.manualTagNextNumber === 0 ? "" : f.manualTagNextNumber ?? 1} onChange={e => set("manualTagNextNumber", Number(e.target.value))} data-testid="input-manual-tag-next" />
        <Hint>저장한 시작 번호는 다음 새 접수부터 적용하며, 같은 고객의 재접수도 새 번호를 사용합니다. 이미 사용한 번호는 건너뜁니다. 기존 접수·수기택 번호는 보존하고, 해당 접수의 품목·수량을 늘려 저장하면 품목번호를 이어서 배정합니다.</Hint>
      </div>}
      {mode === "number" && <div className="space-y-2 rounded-md border bg-muted/25 p-3" data-testid="section-number-tag-settings">
        <label className="label block" htmlFor="number-tag-next">다음 번호 택 시작 번호 (1~10000)</label>
        <input id="number-tag-next" className="field num max-w-xs" type="number" min={1} max={10000} step={1} disabled={busy} value={f.numberTagNextNumber === 0 ? "" : f.numberTagNextNumber ?? 1} onChange={e => set("numberTagNextNumber", Number(e.target.value))} data-testid="input-number-tag-next" />
        <Hint>1부터 10,000까지의 숫자만 사용하며 하이픈(-1, -2)은 붙지 않습니다. 예: 시작 번호가 4이고 세탁물이 10벌이면 4~13이 부여되고 다음 고객 시작 번호는 14가 됩니다. 10,000 다음은 1부터 순환하며 실물 태그는 출력하지 않습니다.</Hint>
      </div>}
      <div className="flex items-center gap-3 rounded-md border p-3">
        <Tag className="w-5 h-5 text-[hsl(var(--brass))]" />
        <div className="text-[12.5px]"><b>라벨 폭 30mm · 세로 45mm</b> 단축 규격 (Xprinter · TSC 공통) <span className="text-muted-foreground">· 프린터 드라이버의 용지 크기도 30×45mm로 맞춰 주세요.</span></div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/25 p-3">
        <div className="text-[13px]">
          <b>보관 구역 QR 라벨 (A · B · C · D · A4 4세트 / 총 16개)</b>
          <span className="block text-muted-foreground">A4 1장에 A·B·C·D 구역이 총 4쌍 배치됩니다. 행거·선반에 붙여 두고 의류 태그 스캔 후 1회 스캔해 구역을 일괄 저장합니다.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="chip inline-flex items-center gap-1.5" data-testid="button-print-zone-qr-sheet" onClick={() => {
            printZoneQrSheet(f.storeName || "K99 스마트 접수", 4);
          }}><Printer className="w-4 h-4" />A·B·C·D 구역 QR 인쇄 (A4 4세트)</button>
          <button type="button" className="chip inline-flex items-center gap-1.5" data-testid="button-download-zone-qr-png" onClick={() => {
            downloadZoneQrSheetPng(4).catch(() => downloadZoneQrSheetHtml(f.storeName || "K99 스마트 접수", 4));
          }}><Download className="w-4 h-4" />PNG 이미지 다운로드</button>
          <button type="button" className="chip inline-flex items-center gap-1.5" data-testid="button-download-zone-qr-html" onClick={() => {
            downloadZoneQrSheetHtml(f.storeName || "K99 스마트 접수", 4);
          }}><QrCode className="w-4 h-4" />HTML 시트 다운로드</button>
        </div>
      </div>
      <Hint>K99는 프린터 드라이버를 직접 호출하지 않습니다. 실제 출력은 브라우저 인쇄창에서 선택한 프린터를 확인하고 진행하세요. 기존 접수번호와 30mm 라벨 양식은 유지합니다.</Hint>
    </Block>
  );
}

function PhotosSec({ f, set, busy }: SecP) {
  const { toast } = useToast();
  const refresh = useRefresh();
  const [placing, setPlacing] = useState(false);
  const moveToMonitor2 = async () => {
    if (placing) return;
    setPlacing(true);
    try {
      const targetMode = (f.customerMonitorMode ?? "auto") === "monitor-1" ? "monitor-2" : (f.customerMonitorMode ?? "auto");
      const effectiveMode: CustomerMonitorMode = targetMode === "auto" ? "monitor-2" : targetMode;
      const result = await placeCustomerWindowNow(effectiveMode, window, displayUrl(), { persist: true });
      if (result.placed && result.verified) {
        set("customerMonitorMode", effectiveMode);
        if (result.actualDisplayId) set("customerMonitorDisplayId", result.actualDisplayId);
        await refresh();
      }
      toast({
        variant: result.placed && result.verified ? "default" : "destructive",
        title: result.placed && result.verified
          ? `고객 화면을 보조 모니터(${result.actualDisplayId ?? "2번"})로 이동·저장했습니다`
          : "보조 모니터 이동·검증을 확인해 주세요",
        description: result.message,
      });
    } finally {
      setPlacing(false);
    }
  };
  return (
    <div className="space-y-4">
      <Block n={1} title="고객 화면 출력 모니터 · 보조 모니터 배치">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] items-end">
          <div>
            <label className="label">고객 화면 출력 모니터</label>
            <select
              className="field mt-1"
              disabled={busy}
              value={(f.customerMonitorMode ?? "auto") as CustomerMonitorMode}
              onChange={(e) => {
                const mode = e.target.value as CustomerMonitorMode;
                set("customerMonitorMode", mode);
                void saveCustomerMonitorPreference(mode).then(() => refresh());
                void primeCustomerScreen(window, mode);
              }}
              data-testid="select-video-customer-monitor-mode"
            >
              <option value="auto">자동 (보조 모니터 권장)</option>
              <option value="monitor-1">1번 모니터 고정</option>
              <option value="monitor-2">2번 모니터 고정</option>
            </select>
          </div>
          <button
            type="button"
            disabled={busy || placing}
            onClick={() => { void moveToMonitor2(); }}
            className="btn-primary h-10 px-4 inline-flex items-center gap-2 whitespace-nowrap font-bold"
            data-testid="button-move-customer-monitor-2"
          >
            <Monitor className="w-4 h-4 shrink-0" />
            {placing ? "2번 모니터로 이동·검증 중..." : "고객 화면 2번 모니터로 이동 / 재정렬"}
          </button>
        </div>
        <Hint>
          Windows 확장 모드에서 고객 영상·가격 안내 창이 보조 모니터(2번, 왼쪽 음수 X 좌표·다른 DPI 배율 포함)에 고정 배치됩니다.
          {f.customerMonitorDisplayId ? ` 현재 저장된 선호 보조 모니터: ${f.customerMonitorDisplayId}.` : ""}
          {" "}이동 버튼 또는 모니터 선택 변경 시 서버 설정에 즉시 저장되어 재시작·업데이트 후에도 그대로 복원됩니다.
        </Hint>
      </Block>
      <Block n={2} title="영상관리 · 저장 위치와 보관 기간">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label">저장 기준 폴더</label><input className="field num mt-1" disabled={busy} value={f.archiveRoot} onChange={(e) => set("archiveRoot", e.target.value)} data-testid="input-archive-root" /></div>
          <div><label className="label">보관 기간</label><div className="mt-1"><Chips id="retention" disabled={busy} value={f.photoRetentionDays} onChange={(v) => set("photoRetentionDays", v)} opts={[{ v: 30, l: "30일" }, { v: 60, l: "60일" }, { v: 90, l: "90일" }]} /></div></div>
          <div><label className="label">접수 사진 폴더</label><input className="field num mt-1" disabled={busy} value={f.intakePhotoPath ?? ""} placeholder="서버 기본값" onChange={(e) => set("intakePhotoPath", e.target.value)} data-testid="input-intake-photo-path" /></div>
          <div><label className="label">비교 사진 폴더</label><input className="field num mt-1" disabled={busy} value={f.comparisonPhotoPath ?? ""} placeholder="서버 기본값" onChange={(e) => set("comparisonPhotoPath", e.target.value)} data-testid="input-comparison-photo-path" /></div>
        </div>
        <Hint>폴더 기본값은 서버가 정해 줍니다. 비워 두면 서버 기본값을 씁니다. 웹 미리보기에서는 서버 시험 폴더에 저장되며, 매장 PC 드라이브 저장은 Windows 연결 후 적용됩니다. 보관 기간이 지난 사진 원본은 자동 삭제되지 않습니다.</Hint>
      </Block>
      <MonitorVideoSettings settings={f} />
    </div>
  );
}

function MessagesSec({ f, setF, busy }: { f: StoreSettings; setF: React.Dispatch<React.SetStateAction<StoreSettings>>; busy: boolean }) {
  const [key, setKey] = useState<keyof MessageSettings>(MSG_KEYS[0].k);
  const ta = useRef<HTMLTextAreaElement>(null);
  const deferKoreanTask = useKoreanCompositionTasks(key);
  const insertContext = useRef({ key, busy });
  insertContext.current = { key, busy };
  const body = f.messages?.[key] ?? DEFAULT_MESSAGES[key];
  const setBody = (v: string) => { if (!busy) setF((s) => ({ ...s, messages: { ...(s.messages ?? {}), [key]: v } })); };
  const insert = (name: string) => {
    const el = ta.current;
    if (!el || busy) return;
    deferKoreanTask(el, () => {
      if (insertContext.current.key !== key || insertContext.current.busy || ta.current !== el) return;
      const active = document.activeElement;
      if (active !== el && active instanceof HTMLElement && active.matches("input,textarea,select,[contenteditable=true]")) return;
      const tok = `{${name}}`, value = el.value, a = el.selectionStart, b = el.selectionEnd;
      const next = value.slice(0, a) + tok + value.slice(b);
      // 조합 종료 뒤 사용자가 요청한 삽입만 원자적으로 반영해 연속 변수 클릭도 유실하지 않는다.
      flushSync(() => setBody(next));
      if (insertContext.current.key === key && canRestoreKoreanFocus(el, active) && el.value === next) {
        el.focus({ preventScroll: true }); el.setSelectionRange(a + tok.length, a + tok.length);
      }
    });
  };
  const sample = useMemo(() => messageValues(f, {
    name: "김순자", recipient: "010-0000-0000", number: "K-0417", amount: 38500,
    createdAt: new Date().toISOString(), address: "수거 주소 확인", items: [{name: "와이셔츠", quantity: 1, price: 38500}],
  }), [f]);
  const r = renderMessage(body, sample);
  const pricingWarnings = messagePricingWarnings(r.text, f, { amount: 38500 });
  return (
    <Block n={2} title="기본 메시지">
      <div className="flex flex-wrap gap-1.5">{MSG_KEYS.map((m) => <button type="button" key={m.k} className="chip !h-9" data-on={key === m.k} onClick={() => setKey(m.k)} data-testid={`chip-msg-${m.k}`}>{messageTitle(f, m.k)}{f.messages?.[m.k] !== undefined && f.messages?.[m.k] !== DEFAULT_MESSAGES[m.k] ? " ·" : ""}</button>)}</div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <label className="label">메시지 제목</label>
          <input className="field" maxLength={80} disabled={busy} value={f.messageTitles?.[key] ?? DEFAULT_MESSAGE_TITLES[key]} onChange={e => { const title = e.target.value; setF(s => ({...s, messageTitles: {...s.messageTitles, [key]: title}})); }} data-testid="input-message-title" />
          <label className="label">본문 ({body.length}/2000)</label>
          <textarea ref={ta} className="field !text-[14px] leading-relaxed" rows={7} maxLength={2000} disabled={busy} value={body} onChange={(e) => setBody(e.target.value)} data-testid="input-message-body" />
          <div className="flex flex-wrap gap-1">{VARS.map((v) => <button type="button" key={v} className="chip !h-8 num" disabled={busy} onClick={() => insert(v)} data-testid={`button-insert-${v}`}>{`{${v}}`}</button>)}</div>
          <Hint>할인금액·최종세탁비는 할인 후 금액이며, 할인율·기준 금액은 저장한 가격정책을 따릅니다. 조건 안내는 {'{할인기준안내}'}, 정액권 증액·중복 할인 제외 안내는 {'{정액권안내}'}를 사용하세요. 이 편집기의 미리보기는 현재 편집값을 사용하며, 실제 전송은 저장된 설정 또는 해당 접수의 확정 금액을 사용합니다.</Hint>
          <p className="text-sm font-semibold" data-testid="text-message-discount-policy">{sample.할인기준안내}</p>
          {pricingWarnings.length > 0 && <p role="alert" className="text-sm text-destructive">{pricingWarnings.join(" ")} 저장 문구는 자동 변경하지 않습니다. 숫자 대신 할인기준안내 등 변수를 넣으면 다음 설정 변경도 자동 반영됩니다.</p>}
          <button type="button" className="chip" disabled={busy || (body === DEFAULT_MESSAGES[key] && messageTitle(f, key) === DEFAULT_MESSAGE_TITLES[key])} onClick={() => setF(s => ({...s, messages: {...s.messages, [key]: DEFAULT_MESSAGES[key]}, messageTitles: {...s.messageTitles, [key]: DEFAULT_MESSAGE_TITLES[key]}}))} data-testid="button-message-default">제목·본문 기본값 불러오기</button>
          <label className="label">매장 운영시간 · 자동 치환용</label>
          <textarea className="field" rows={3} maxLength={1000} disabled={busy} value={f.messageOperatingHours ?? ""} onChange={e => { const hours = e.target.value; setF(s => ({...s, messageOperatingHours: hours})); }} placeholder="예: 평일 10:00~19:00 / 토요일 11:00~16:00 / 일요일·공휴일 휴무" data-testid="input-message-operating-hours" />
        </div>
        <div className="space-y-2">
          <label className="label">미리보기 (예시 고객 김순자)</label>
          <div className="rounded-2xl rounded-tl-sm bg-[hsl(var(--accent))] p-4 text-[14px] leading-relaxed whitespace-pre-wrap break-words" data-testid="text-message-preview">{r.text}</div>
          {r.unresolved.length > 0 ? (
            <p className="text-[12px] text-destructive" data-testid="text-message-unresolved">채워지지 않는 항목: {r.unresolved.map((u) => `{${u}}`).join(", ")} · 매장정보를 입력하거나 이름을 확인하세요.</p>
          ) : <p className="text-[12px] text-[hsl(var(--sector-2))]">모든 항목이 채워집니다.</p>}
          <Hint>실제 문자는 K99가 보내지 않습니다. 출고·검수 화면에서 문구를 복사해 매장 휴대폰으로 발송합니다.</Hint>
        </div>
      </div>
    </Block>
  );
}

function StoreSec({ f, set, setF, busy }: SecP & { setF: React.Dispatch<React.SetStateAction<StoreSettings>> }) {
  const setVideo = (k: VideoKey, v: string) => { if (!busy) setF((s) => ({ ...s, videos: { ...(s.videos ?? {}), [k]: v } })); };
  return (
    <div className="space-y-4">
      <Block n={1} title="매장정보" right={<button type="button" className="chip" disabled={busy} data-testid="button-store-defaults"
        onClick={() => { if (!busy && window.confirm("매장 소개·전화번호·할인 안내를 기본값으로 불러올까요? 현재 입력은 바뀌지만 매장정보 저장을 누르기 전에는 저장되지 않습니다. 다른 설정은 유지됩니다.")) setF(cur => ({ ...cur, ...DEFAULT_STORE_INFORMATION })); }}>
        기본값 불러오기
      </button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label">매장명</label><input className="field mt-1" maxLength={60} disabled={busy} value={f.storeName} onChange={(e) => set("storeName", e.target.value)} data-testid="input-store-name" /></div>
          <div><label className="label">매장 전화</label><input className="field num mt-1" maxLength={30} disabled={busy} value={f.phone} onChange={(e) => set("phone", e.target.value)} data-testid="input-store-phone" /></div>
          <div><label className="label">은행명</label><input className="field mt-1" maxLength={60} disabled={busy} value={f.bankName ?? ""} placeholder="은행명" onChange={e => set("bankName", e.target.value)} data-testid="input-bank-name" /></div>
          <div><label className="label">계좌번호</label><input className="field num mt-1" maxLength={100} disabled={busy} value={f.bankAccount ?? ""} placeholder="기존 등록 내용 유지" onChange={(e) => set("bankAccount", e.target.value)} data-testid="input-bank-account" /></div>
          <div><label className="label">예금주</label><input className="field mt-1" maxLength={60} disabled={busy} value={f.bankHolder ?? ""} onChange={(e) => set("bankHolder", e.target.value)} data-testid="input-bank-holder" /></div>
          <div className="sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="label" htmlFor="settings-store-introduction">매장 소개 기본 글</label>
              <button type="button" className="chip" disabled={busy} data-testid="button-introduction-default"
                onClick={() => { if (!busy && window.confirm("소개 글을 지정된 기본 문구로 불러올까요? 매장정보 저장을 누르기 전에는 저장되지 않으며 다른 항목은 유지됩니다.")) set("introduction", DEFAULT_STORE_INFORMATION.introduction); }}>소개 글 기본값 불러오기</button>
            </div>
            <textarea id="settings-store-introduction" className="field mt-1" rows={9} lang="ko" inputMode="text" maxLength={1000} disabled={busy}
              value={f.introduction ?? ""} onChange={(e) => set("introduction", e.target.value)} data-testid="input-introduction" />
            <Hint>기본값 불러오기는 소개 글만 채웁니다. 줄바꿈과 띄어쓰기는 그대로 유지되며, 아래 매장정보 저장을 눌러야 반영됩니다.</Hint>
          </div>
          <div className="sm:col-span-2"><label className="label" htmlFor="store-discount-notice">매장 할인 안내</label>
            <textarea id="store-discount-notice" className="field mt-1" rows={2} lang="ko" inputMode="text" maxLength={1000} disabled={busy}
              value={f.storeDiscountNotice ?? ""} onChange={e => set("storeDiscountNotice", e.target.value)} data-testid="input-store-discount-notice" />
            <Hint>문구·금액 조건·할인율을 자유롭게 수정한 뒤 아래 매장정보 저장을 누르세요. 안내용 문구이며 실제 결제·정액권 계산과 가격정책은 자동 변경하지 않습니다.</Hint>
          </div>
          <div className="sm:col-span-2"><label className="label" htmlFor="settings-kakao-path">카카오톡 실행 파일 경로 · 자동 탐색 실패 시</label>
            <input id="settings-kakao-path" className="field mt-1" maxLength={1000} disabled={busy} value={f.kakaoExecutablePath ?? ""} onChange={e => set("kakaoExecutablePath", e.target.value)} placeholder="예: C:\\Users\\사용자\\AppData\\Local\\Programs\\Kakao\\KakaoTalk\\bin\\KakaoTalkUI.exe" data-testid="input-kakao-path" />
            <p className="text-xs text-muted-foreground">Windows 매장 PC에서 KakaoTalkUI.exe·KakaoTalk.exe를 자동 탐색해 저장합니다. 유효한 수동 경로는 유지하며, 카카오톡 열기 버튼을 눌렀을 때만 실행합니다. 클라우드에서는 탐색·실행하지 않습니다.</p>
          </div>
        </div>
      </Block>
      <Block n={2} title="생태계 링크">
        <Hint>상단 툴바 버튼이 여는 외부 주소입니다. HTTPS 주소만 허용합니다.</Hint>
        <div className="grid gap-3 sm:grid-cols-2">
          {LINKS.map((l) => { const v = f[l.k] ?? ""; const ok = !v || !!safeHttps(v); return (
            <div key={l.k}><label className="label">{l.l}</label>
              <input className={`field num mt-1 ${ok ? "" : "!border-destructive"}`} disabled={busy} placeholder={l.k === "pricingUrl" ? DEFAULT_PRICING_URL : "https://"} value={v} onChange={(e) => set(l.k, e.target.value)} data-testid={`input-${l.k}`} />
              <p className={`text-[10.5px] mt-0.5 ${ok ? "text-muted-foreground" : "text-destructive"}`}>{!v ? l.k === "bandUrl" ? "미설정 · https://band.us로 열립니다" : l.k === "pricingUrl" ? "기본 K99 명품 세탁비 계산기 연결 사용 중 · 주소를 저장하면 해당 주소를 우선 사용합니다" : "미설정 · 버튼을 누르면 설정 안내가 표시됩니다" : ok ? "새 창으로 안전하게 열립니다" : "HTTPS 주소가 아닙니다"}</p></div>
          ); })}
        </div>
      </Block>
      <Block n={3} title="고객화면 영상 연결">
        <Hint>고객 화면 출력 모니터 선택(자동·1번·2번 고정)과 2번 모니터 이동/재정렬은 상단 [05 영상관리] 탭에서 설정할 수 있습니다. 아래는 영상 버튼이 고객 전용 창에 띄우는 외부 주소입니다.</Hint>
        <div className="grid gap-3 sm:grid-cols-2">
          {VIDEO_LIST.map((v) => { const val = f.videos?.[v.key] ?? ""; const ok = !val.trim() || !!safeHttps(val); const fb = v.key === "waiting" && !val.trim() && !!f.videoUrl?.trim(); return (
            <div key={v.key}><label className="label">{v.label}</label>
              <input className={`field num mt-1 ${ok ? "" : "!border-destructive"}`} disabled={busy} placeholder="https://" value={val} onChange={(e) => setVideo(v.key, e.target.value)} data-testid={`input-video-${v.key}`} />
              <p className={`text-[10.5px] mt-0.5 ${ok ? "text-muted-foreground" : "text-destructive"}`}>{!ok ? "HTTPS 주소가 아닙니다" : val.trim() ? "저장 후 고객화면에서 사용됩니다" : fb ? "미설정 · 기존 [영상] 주소를 대신 사용합니다" : "미설정 · 버튼을 누르면 설정 안내가 표시됩니다"}</p></div>
          ); })}
        </div>
      </Block>
    </div>
  );
}

function PriceSec({ f, set, busy }: SecP) {
  const policy = resolveDiscountPolicy(f);
  const tiers = policy.tiers, on = policy.enabled;
  // 편집 시 해석된 정책을 명시적 배열로 저장하고, 1단계 값은 호환용 단일 필드에도 맞춘다.
  const setTiers = (next: { minTotal: number; percent: number }[]) => {
    set("discountTiers", next);
    set("discountMinTotal", next[0].minTotal);
    set("discountPercent", next[0].percent);
  };
  const edit = (i: number, patch: Partial<{ minTotal: number; percent: number }>) => setTiers(tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const minOf = (v: string) => Math.min(100000000, Math.max(0, Math.floor(Number(v) || 0)));
  const pctOf = (v: string) => Math.min(100, Math.max(0, Number(v) || 0));
  const orderBad = tiers.length === 2 && tiers[1].minTotal <= tiers[0].minTotal;
  const valid = validDiscountTiers(tiers);
  const examples = valid ? [...new Set([Math.max(50000, tiers[0].minTotal - 10000), ...tiers.map(t => t.minTotal)])].sort((x, y) => x - y) : [];
  const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
  return (
    <Block n={3} title="가격정책 · 금액 할인">
      <Chips id="discount" disabled={busy} value={on ? "on" : "off"} onChange={(v) => { set("discountEnabled", v === "on"); setTiers(tiers); }} opts={[{ v: "on", l: "할인 사용" }, { v: "off", l: "할인 안 함" }]} />
      {tiers.map((t, i) => {
        const sfx = i === 0 ? "" : "-2";
        return (
          <div key={i} className="grid gap-3 sm:grid-cols-2" data-testid={`group-discount-tier${sfx || "-1"}`}>
            <div><label className="label">{i + 1}단계 기준 금액 (원 이상)</label><input type="number" inputMode="numeric" min={0} max={100000000} className="field num mt-1" disabled={busy || !on} value={t.minTotal} onChange={(e) => edit(i, { minTotal: minOf(e.target.value) })} aria-invalid={i === 1 && orderBad} data-testid={`input-discount-min${sfx}`} /></div>
            <div><label className="label">{i + 1}단계 할인율 (%)</label><input type="number" inputMode="decimal" min={0} max={100} className="field num mt-1" disabled={busy || !on} value={t.percent} onChange={(e) => edit(i, { percent: pctOf(e.target.value) })} data-testid={`input-discount-percent${sfx}`} /></div>
          </div>
        );
      })}
      {orderBad && <p role="alert" className="text-[13px] font-semibold text-destructive" data-testid="text-discount-tier-error">2단계 기준 금액은 1단계({won(tiers[0].minTotal)})보다 커야 합니다.</p>}
      {tiers.length === 1 && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="chip" disabled={busy || !on} onClick={() => setTiers([tiers[0], { minTotal: tiers[0].minTotal + 100000, percent: Math.min(100, tiers[0].percent + 5) }])} data-testid="button-discount-add-tier">2단계 추가</button>
        </div>
      )}
      <div className="rounded-md border p-3 text-[13px] num space-y-1" data-testid="text-discount-example">
        {!on ? "할인을 적용하지 않습니다." : !valid ? "기준 금액과 할인율을 확인하면 예시가 표시됩니다." : examples.map((ex) => {
          const r = calculatePrice(ex, { ...f, discountTiers: tiers, discountEnabled: on }, "cash");
          return <p key={ex}>예시: {won(ex)} 접수 시 {r.discountRate ? `${r.discountRate}% 적용 · ${won(r.discountAmount)} 할인` : "할인 없음"} → {won(r.total)}</p>;
        })}
      </div>
      <Hint>합계가 기준 금액 이상일 때 접수 화면에서 자동으로 할인합니다. 두 단계 중 해당하는 구간 하나만 적용하며(겹쳐 할인하지 않음), 정액권 결제에는 금액 할인을 함께 적용하지 않습니다. 원 단위 이하는 버립니다.</Hint>
      <Hint>매장정보의 '매장 할인 안내' 문구는 안내용이며, 실제 접수·결제 계산 기준은 이 가격정책입니다.</Hint>
    </Block>
  );
}

function BackupSec({ f, set, busy, ws }: SecP & { ws: Workspace }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const refresh = useRefresh();
  const st = useGetBackupStatus({ query: { queryKey: getGetBackupStatusQueryKey(), refetchInterval: 5000 } });
  const create = useCreateBackup();
  const verify = useVerifyBackup();
  const inspect = useInspectDatabase();
  const [report, setReport] = useState<CompatibilityReport>(ws.compatibility);
  const fileRef = useRef<HTMLInputElement>(null);
  const inv = () => qc.invalidateQueries({ queryKey: getGetBackupStatusQueryKey() });
  const run = () => create.mutate(undefined, {
    onSuccess: (r) => { inv(); toast({ title: "백업 사본을 만들었습니다", description: `${fmtDate(r.createdAt)} · ${r.mode === "preview" ? "미리보기 시험 사본" : "매장 PC 사본"}` }); },
    onError: (e) => { inv(); toast({ variant: "destructive", title: "백업 실패", description: errMsg(e) }); },
  });
  const doVerify = (id: string) => verify.mutate({ id }, {
    onSuccess: (r) => { inv(); toast({ variant: r.verified ? "default" : "destructive", title: r.verified ? "사본 검사 통과" : "사본 검사 실패", description: r.verified ? "사본을 정상적으로 열 수 있습니다." : "사본이 손상되었을 수 있습니다. 새로 백업해 주세요." }); },
    onError: (e) => toast({ variant: "destructive", title: "사본 검사 실패", description: errMsg(e) }),
  });
  const onDb = (file?: File) => {
    if (!file) return;
    if (file.size > 33 * 1024 * 1024) { toast({ variant: "destructive", title: "파일이 너무 큽니다", description: "33MB 이하 사본만 검사할 수 있습니다." }); return; }
    const r = new FileReader();
    r.onload = () => {
      const base64 = String(r.result).split(",")[1] ?? "";
      inspect.mutate({ data: { filename: file.name, base64 } }, {
        onSuccess: (rep) => { setReport(rep); refresh(); toast({ title: "사본 검사 완료", description: rep.message }); },
        onError: (e) => toast({ variant: "destructive", title: "사본 검사 실패", description: errMsg(e) }),
      });
    };
    r.readAsDataURL(file);
    if (fileRef.current) fileRef.current.value = "";
  };
  const s = st.data;
  const kb = (b: number) => b >= 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${(b / 1024).toFixed(1)}KB`;
  return (
    <div className="space-y-4">
      <Block n={1} title="자동 백업 설정">
        <Chips id="backup" disabled={busy} value={f.backupEnabled ? "on" : "off"} onChange={(v) => set("backupEnabled", v === "on")} opts={[{ v: "on", l: "자동 백업 사용" }, { v: "off", l: "사용 안 함" }]} />
        <div className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
          <div><label className="label">간격 (시간)</label><input type="number" min={1} max={168} className="field num mt-1" disabled={busy} value={f.backupHours ?? 24} onChange={(e) => set("backupHours", Math.min(168, Math.max(1, Math.floor(Number(e.target.value) || 1))))} data-testid="input-backup-hours" /></div>
          <div><label className="label">백업 위치</label><input className="field num mt-1" maxLength={250} disabled={busy} value={f.backupPath ?? ""} placeholder="서버 기본값" onChange={(e) => set("backupPath", e.target.value)} data-testid="input-backup-path" /></div>
        </div>
        <Chips id="backup-photos" disabled={busy} value={f.backupIncludePhotos ? "on" : "off"} onChange={(v) => set("backupIncludePhotos", v === "on")} opts={[{ v: "on", l: "사진 포함" }, { v: "off", l: "장부만" }]} />
      </Block>
      <Block n={2} title="백업 상태 · 수동 실행" right={<button type="button" disabled={create.isPending || s?.running} onClick={run} className="h-10 px-4 rounded-md bg-[hsl(var(--sector-2))] text-white text-[13.5px] font-semibold inline-flex items-center gap-2 disabled:opacity-45 active:scale-[.97] transition-transform" data-testid="button-backup-run"><RotateCw className={`w-4 h-4 ${create.isPending || s?.running ? "animate-spin" : ""}`} />{create.isPending || s?.running ? "백업 중" : "지금 백업"}</button>}>
        <p className="rounded-md bg-accent text-[hsl(30_60%_26%)] text-[12px] px-3 py-2">현재 백업은 V3 시험용 SQLite 장부의 사본입니다. 클라우드 미리보기에서는 [미리보기] 사본으로 표시되며, V2 원본 장부의 백업이 아닙니다.</p>
        {st.isLoading ? <div className="h-16 rounded-md bg-muted animate-pulse" /> : st.isError || !s ? (
          <div className="flex items-center justify-between gap-3 rounded-md border p-3 text-[13px]"><span>백업 상태를 불러오지 못했습니다.</span><button type="button" className="chip" onClick={() => st.refetch()} data-testid="button-backup-retry">다시 시도</button></div>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4 text-[12.5px]" data-testid="card-backup-status">
              <div className="rounded-md border p-2.5"><div className="label">최근 성공</div><div className="num mt-0.5">{s.lastSuccess ? fmtDate(s.lastSuccess) : "없음"}</div></div>
              <div className="rounded-md border p-2.5"><div className="label">최근 시도</div><div className="num mt-0.5">{s.lastAttempt ? fmtDate(s.lastAttempt) : "없음"}</div></div>
              <div className="rounded-md border p-2.5"><div className="label">최근 실패</div><div className="num mt-0.5">{s.lastFailure ? fmtDate(s.lastFailure) : "없음"}</div></div>
              <div className="rounded-md border p-2.5 min-w-0"><div className="label">위치</div><div className="num mt-0.5 truncate" title={s.path}>{s.path}</div></div>
            </div>
            <p className={`text-[12.5px] ${s.error ? "text-destructive" : "text-muted-foreground"}`} data-testid="text-backup-message">{s.error ? `오류: ${s.error}` : s.message}</p>
            {s.records.length === 0 ? <p className="rounded-md border border-dashed p-5 text-center text-[12.5px] text-muted-foreground">아직 만든 백업이 없습니다. [지금 백업]을 눌러 첫 사본을 만드세요.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-[12.5px] min-w-[520px]">
                <thead className="text-[11px] text-muted-foreground"><tr><th className="text-left py-1.5">만든 시각</th><th className="text-left">종류</th><th className="text-right">크기</th><th className="text-right">사진</th><th className="text-left pl-4">검사</th><th /></tr></thead>
                <tbody>{s.records.map((r) => (
                  <tr key={r.id} className="border-t" data-testid={`row-backup-${r.id}`}>
                    <td className="py-2 num">{fmtDate(r.createdAt)}</td>
                    <td>{r.mode === "preview" ? "미리보기" : "매장 PC"}</td>
                    <td className="text-right num">{kb(r.bytes)}</td>
                    <td className="text-right num">{r.photoCount}</td>
                    <td className="pl-4">{r.verified ? <span className="inline-flex items-center gap-1 text-[hsl(var(--sector-2))]"><ShieldCheck className="w-4 h-4" />확인됨</span> : <span className="text-muted-foreground">미확인</span>}</td>
                    <td className="text-right"><button type="button" className="chip" disabled={verify.isPending} onClick={() => doVerify(r.id)} data-testid={`button-backup-verify-${r.id}`}>{verify.isPending && verify.variables?.id === r.id ? "검사 중" : "사본 검사"}</button></td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </>
        )}
      </Block>
      <Block n={3} title="V2 데이터베이스 사본 검사">
        <p className="rounded-md bg-accent text-[hsl(30_60%_26%)] text-[12px] px-3 py-2 leading-relaxed">현재 단계: 원본 SQLite 미연결 · 사본 읽기 검사만 진행합니다. V2와의 완전 호환은 아직 확인되지 않았으며, V2 장부에 쓰기는 하지 않습니다.</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={inspect.isPending} className="h-10 px-4 rounded-md border bg-card text-[13px] inline-flex items-center gap-2 hover:border-primary/50 active:scale-[.97] transition-all disabled:opacity-50" data-testid="button-upload-db"><Database className="w-[18px] h-[18px]" />{inspect.isPending ? "검사 중" : "DB 사본 업로드"}</button>
          <span className="text-[11.5px] text-muted-foreground">.db / .sqlite 사본 파일 · 원본은 변경되지 않습니다</span>
          <input ref={fileRef} type="file" accept=".db,.sqlite,.sqlite3" hidden onChange={(e) => onDb(e.target.files?.[0])} />
        </div>
        <div className="rounded-md border p-3" data-testid="card-compat-report">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            {report.originalUnchanged ? <ShieldCheck className="w-[18px] h-[18px] text-[hsl(var(--sector-2))]" /> : <ShieldAlert className="w-[18px] h-[18px] text-destructive" />}
            <span className="font-semibold">{koreanSystemMessage(report.status, "사본 읽기 검사 결과")}</span><span className="text-muted-foreground">{koreanSystemMessage(report.message)}</span>
          </div>
          <div className="flex flex-wrap gap-4 mt-2 text-[11.5px] text-muted-foreground num"><span>원본 보존 {report.originalUnchanged ? "예" : "아니오"}</span><span>쓰기 {report.writeEnabled ? "허용" : "차단"}</span><span>스키마 버전 {report.version}</span></div>
          {report.tables.length > 0 && (
            <div className="overflow-x-auto"><table className="w-full text-[12px] mt-3">
              <thead className="text-[11px] text-muted-foreground"><tr><th className="text-left py-1">테이블</th><th className="text-right">행</th><th className="text-left pl-4">열</th></tr></thead>
              <tbody>{report.tables.map((t) => <tr key={t.name} className="border-t"><td className="py-1 num">{t.name}</td><td className="text-right num">{t.rows}</td><td className="pl-4 text-muted-foreground truncate max-w-[420px]">{t.columns.join(", ")}</td></tr>)}</tbody>
            </table></div>
          )}
        </div>
      </Block>
    </div>
  );
}
