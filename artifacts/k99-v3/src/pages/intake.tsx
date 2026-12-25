import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useUpdateSafety } from "@/lib/update-safety";
import { useQueryClient } from "@tanstack/react-query";
import {
  Search, MessageSquareText, Plus, Copy as CopyIcon, Trash2, Shirt, Footprints, PenLine,
  Ticket, CheckCircle2, Save, Send, Eye, Tag, Hash, Camera, Wallet, WalletCards, Images, X, FilePlus2,
  ScanSearch, TriangleAlert, MapPin, Clapperboard, MonitorUp, Lock,
} from "lucide-react";
import {
  useCreateCustomer, useCreateOrder, useUpdateOrder, useAdjustVoucher, useUpdateCustomer, getWorkspace, usePrepareManualTags, type ManualTagSheet,
  getGetWorkspaceQueryKey, getGetVoucherCertificateQueryKey,
  type Customer, type LaundryItem, type Order, type OrderInputPaymentMethod, type Workspace, type LaundryItemAmountClass,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ManualTagDialog } from "@/components/manual-tag-dialog";
import { ManualTagItems, ManualTagNumbers, manualTagHeaderLabel } from "@/components/manual-tag-numbers";
import { SingleItemTagDialog } from "@/components/single-item-tag-dialog";
import { isKoreanComposition, isKoreanTextField } from "@/lib/korean-input-policy";
import { useKoreanCompositionTasks } from "@/hooks/use-korean-composition-tasks";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { useRefresh, useWorkspace } from "@/hooks/use-k99";
import { useFootswitch } from "@/hooks/use-footswitch";
import { LoadState } from "@/components/shell";
import { ReceiptDialog } from "@/components/receipt-dialog";
import type { ReceiptData } from "@/lib/receipt-document";
import { hasMessagePlaceholders } from "@workspace/k99-core/policies";
import { calculatePrice } from "@workspace/k99-core/pricing";
import { useMessageTemplates, useMessageDrafts } from "@/hooks/use-message-templates";
import { VoucherCertificateDialog } from "@/components/voucher-certificate-dialog";
import { catalogGroups } from "@/lib/catalog-groups";
import { iriunConfirmed, requestIriun } from "@/lib/iriun";
import { CaptureSetupDialog, CaptureStudio, markCaptureRequest, type CaptureTarget } from "@/components/capture";
import { PAY_LABEL, STATUS_LABEL, STATUS_TONE, errMsg, fmtDate, fmtPhone, last4, receiptHtml, uid, won, download } from "@/lib/k99";
import { DISPLAY_CHANNEL, VIDEO_LIST, CUSTOMER_VIDEO_REQUEST, CUSTOMER_PROGRAM_REQUEST, CUSTOMER_PROGRAM_UPDATE_REQUEST, CUSTOMER_PROGRAM_CLOSE_REQUEST, CUSTOMER_WINDOW_NOTICE, adoptCustomerVideoWindow, enlargeCustomerWindow, openCustomerDisplayWindow, primeCustomerScreen, setCustomerMonitorMode, displayUrl, videoSource, useMonitorVideos, monitorVideoTitle, type CustomerProgramRequest, type CustomerProgramUpdateRequest, type CustomerVideoRequest, type DisplayMsg, type DisplayPayload, type VideoKey } from "@/lib/customer-display";
import type { LuxuryPricingState } from "@/lib/luxury-pricing";
import { QR_FOCUS_READY_CUSTOMER_EVENT, QR_READY_FOCUS_STORAGE_KEY } from "@/lib/qr-scanner";
import { CustomerCommonNote, type CommonNoteState } from "@/components/customer-common-note";
import { CustomerIntakeLookupDialog } from "@/components/customer-intake-lookup-dialog";
import { CustomerPendingDetails } from "@/components/customer-pending-details";
import { customerPriceItem, customerPriceSummary, intakeQuoteItems, isCurrentVideoEnd } from "@/lib/customer-monitor";
import "@/intake-lookup.css";
import { hasPendingCustomerLookup, inlineNewCustomer, phoneInputError, resolveDraftCustomer } from "@/lib/intake-draft-customer";
import { matchIntakeCustomer } from "@/lib/customer-lookup";

const sec = (n: 1 | 2 | 3) => ({ ["--sec" as string]: `var(--sector-${n})` }) as CSSProperties;
const SHOE = /운동화|신발|스니커/;
const FREE_CATEGORY = "자유 기재";
type Mode = "general" | "sneakers" | "free";
type Cls = LaundryItemAmountClass;
const CLS_LABEL: Record<Cls, string> = { general: "일반", premium: "프리미엄" };

/** 한글 조합 중 엔터(조합 확정용)인지 판별 */
const composingKey = (e: KeyboardEvent) => isKoreanComposition(e);
const normItems = (xs: LaundryItem[]) => xs.map((i) => ({ ...i, amountClass: (i.amountClass ?? "general") as Cls }));
const clsOf = (i: LaundryItem): Cls => (i.amountClass === "premium" ? "premium" : "general");

function Sector({ n, title, hint, children }: { n: 1 | 2 | 3; title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="sector p-4 pl-5 flex flex-col gap-3 rise" style={{ ...sec(n), animationDelay: `${n * 60}ms` }} data-testid={`sector-${n}`}>
      <div className="flex items-center gap-2.5">
        <span className="sector-badge">{n}</span>
        <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
        {hint && <span className="ml-auto text-[11px] text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function Act({ icon: Icon, label, onClick, primary, disabled, on, title, testid }: { icon: typeof Plus; label: string; onClick: () => void; primary?: boolean; disabled?: boolean; on?: boolean; title?: string; testid: string }) {
  return (
    <button type="button" className={`act-btn ${primary ? "primary" : ""}`} onClick={onClick} disabled={disabled} data-on={on ? "true" : undefined} title={title ?? label} data-testid={testid}>
      <Icon />
      <span>{label}</span>
    </button>
  );
}


export default function IntakePage() {
  const q = useWorkspace();
  if (q.isLoading) return <LoadState />;
  if (!q.data) return <LoadState error onRetry={() => q.refetch()} />;
  return <>
    {q.isError && <div role="alert" className="mb-3 rounded-md border border-amber-400 bg-amber-50 p-3 text-[13px]">
      서버 연결을 다시 확인하고 있습니다. 마지막으로 불러온 데이터와 작성 중인 입력을 유지했습니다. 연결이 복구되면 저장할 수 있습니다.
      <button type="button" className="chip ml-2" disabled={q.isFetching} onClick={() => q.refetch()}>{q.isFetching ? "연결 확인 중" : "연결 다시 확인"}</button>
    </div>}
    <Intake ws={q.data} unavailable={q.isError} />
  </>;
}

function Intake({ ws, unavailable = false }: { ws: Workspace; unavailable?: boolean }) {
  const { toast } = useToast();
  // 첫 촬영 전에 Iriun 확인을 한 번 마쳐 둔다. 자동 실행을 꺼 둔 매장에서는 미리 켜지 않는다.
  const iriunAutoStart = ws.settings.iriunAutoStart !== false;
  useEffect(() => {
    if (iriunAutoStart && !iriunConfirmed()) void requestIriun().catch(() => undefined);
  }, [iriunAutoStart]);
  const [, setLoc] = useLocation();
  const refresh = useRefresh();
  const queryClient = useQueryClient();
  const createCustomer = useCreateCustomer();
  const updateCustomer = useUpdateCustomer();
  const createOrder = useCreateOrder();
  const updateOrder = useUpdateOrder();
  const adjust = useAdjustVoucher();
  const manualTags = usePrepareManualTags();
  const [manualSheet, setManualSheet] = useState<ManualTagSheet | null>(null);
  const [tagOrder, setTagOrder] = useState<Order | null>(null);

  // 고객 입력은 조회용이다. 후보를 선택할 때만 기존 고객 선택 절차를 실행한다.
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [lookupField, setLookupField] = useState<"name" | "phone">("name");
  const [lookupDrafts, setLookupDrafts] = useState<{ name: string | null; phone: string | null }>({ name: null, phone: null });
  const composing = useRef(false);
  const compositionEndedAt = useRef(0);
  const [focus, setFocus] = useState(false);
  const [activeCustomer, setActiveCustomer] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const [customerId, setCustomerId] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [mode, setMode] = useState<Mode>("general");
  const [items, setItems] = useState<LaundryItem[]>([]);
  const [pay, setPay] = useState<OrderInputPaymentMethod>("card");
  const [settledDisplay, setSettledDisplay] = useState<(Omit<DisplayPayload, "ts" | "seq" | "storeName">) | null>(null);
  const [delivery, setDelivery] = useState(false);
  const [note, setNote] = useState("");
  const [commonNoteState, setCommonNoteState] = useState<CommonNoteState>({ dirty: false, saving: false });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selItem, setSelItem] = useState<string | null>(null);
  const [voucherAmt, setVoucherAmt] = useState("");
  const [voucherCharge, setVoucherCharge] = useState<100000 | 200000>(100000);
  const voucherLock = useRef(false);
  const voucherRequest = useRef<{ customerId: string; amount: number; requestId: string } | null>(null);
  const voucherPaid = voucherCharge;
  const voucherCreditPreview = voucherPaid === 100000 ? 110000 : voucherPaid === 200000 ? 230000 : voucherPaid;
  const [shoe, setShoe] = useState<{ id: string; qty: string }>({ id: "", qty: "1" });
  const [free, setFree] = useState<{ name: string; price: string; qty: string; cls: Cls }>({ name: "", price: "", qty: "1", cls: "general" });
  const freeComposing = useRef(false);
  const freeCompositionEndedAt = useRef(0);

  const [newOpen, setNewOpen] = useState(false);
  const [customerInputError, setCustomerInputError] = useState("");
  const [receiptPreview, setReceiptPreview] = useState<ReceiptData | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [customerLookupOpen, setCustomerLookupOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [pickupText, setPickupText] = useState<string | null>(null);
  const [balanceOpen, setBalanceOpen] = useState(false);
  const [viewOrder, setViewOrder] = useState<Order | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [studio, setStudio] = useState<CaptureTarget | null>(null);
  const [intakeAction, setIntakeAction] = useState<
    { kind: "draft"; order: Order } | { kind: "delete-draft"; order: Order } | { kind: "remove"; id: string } | { kind: "clear" } | null
  >(null);

  // 중복 방지: 동기 잠금 + 생성 요청 식별자(재시도 시 동일 값 유지)
  const lockRef = useRef(false);
  const recoveringRef = useRef(false);
  const requestIdRef = useRef<string | null>(null);
  const autoDraftRequest = useRef<{ name: string; phone: string; itemId: string } | null>(null);
  const lastAutoDraftKeyRef = useRef<string>("");
  const [locked, setLocked] = useState(false);
  const baseline = useRef("");
  const [resetVersion, setResetVersion] = useState(0);

  const customer = ws.customers.find((c) => c.id === customerId) ?? null;
  const newCustomerInput = !composing.current ? inlineNewCustomer(lookupDrafts, ws.customers) : null;
  const editing = ws.orders.find((o) => o.id === editingId && o.status === "draft") ?? null;
  const voucherAlreadyUsed = editing?.paymentMethod === "voucher" ? editing.voucherCharged ?? 0 : 0;
  const voucherAvailable = (customer?.balance ?? 0) + voucherAlreadyUsed;
  const deferKoreanTask = useKoreanCompositionTasks(editingId);
  const priceInputPending = useRef({ scope: editingId, fields: new WeakSet<HTMLInputElement>() });
  if (priceInputPending.current.scope !== editingId)
    priceInputPending.current = { scope: editingId, fields: new WeakSet<HTMLInputElement>() };
  const captureOrder = studio ? ws.orders.find(o => o.id === editingId) ?? null : null;
  const drafts = useMemo(() => ws.orders.filter((o) => o.status === "draft" && !o.archivedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [ws.orders]);
  const history = useMemo(() => (customer ? ws.orders.filter((o) => o.customerId === customer.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : []), [ws.orders, customer]);
  const quoteItems = useMemo(() => intakeQuoteItems(items, ws.catalog, free, shoe), [items, ws.catalog, free, shoe]);
  const quoteComplete = quoteItems.every(i => Number.isFinite(i.price) && i.price >= 0);
  const general = quoteItems.filter((i) => i.amountClass !== "premium").reduce((s, i) => s + (Number.isFinite(i.price) ? i.price * i.quantity : 0), 0);
  const premium = quoteItems.filter((i) => i.amountClass === "premium").reduce((s, i) => s + (Number.isFinite(i.price) ? i.price * i.quantity : 0), 0);
  const pricing = calculatePrice(general + premium, ws.settings, pay);
  const { total } = pricing;
  const pickupMessages = useMessageTemplates({ orderId: editing?.id, name: customer?.name, recipient: customer?.phone, number: editing?.number ?? "방문 수거 견적", amount: quoteComplete ? total : undefined, subtotal: quoteComplete ? general + premium : undefined, paymentMethod: pay, createdAt: editing?.createdAt, address: address || "확인 필요", items: quoteItems });
  const pickupTemplate = pickupMessages.get("pickupEstimate"), pickupDrafts = useMessageDrafts();
  const pickupBody = pickupDrafts.get("pickupEstimate", pickupTemplate.text);
  const pickupPricingWarnings = pickupMessages.validateText(pickupBody);
  const qty = items.reduce((s, i) => s + i.quantity, 0);
  const busy = unavailable || locked || commonNoteState.saving || createCustomer.isPending || createOrder.isPending || updateOrder.isPending || updateCustomer.isPending || adjust.isPending;

  const snapshot = (c = customerId, it = items, p = pay, n = note, d = delivery) => JSON.stringify({ c, it: it.map(({ id: _id, ...r }) => r), p, n, d });
  const dirty = (snapshot() !== baseline.current && (items.length > 0 || note.trim() !== "" || editingId !== null || pay !== "card" || delivery))
    || address !== (customer?.address ?? "") || !!free.name || !!free.price || free.qty !== "1"
    || free.cls !== "general" || !!shoe.id || shoe.qty !== "1" || !!voucherAmt || commonNoteState.dirty;
  useUpdateSafety(dirty || busy, "작성 중이거나 저장 중인 접수가 있습니다. 먼저 저장한 뒤 업데이트해 주세요. 입력 내용은 그대로 유지됩니다.");

  useEffect(() => { setAddress(customer?.address ?? ""); }, [customer?.id, customer?.address]);

  const matches = useMemo(() => {
    return ws.customers.filter((c) => matchIntakeCustomer(c, term, lookupField));
  }, [term, lookupField, ws.customers]);
  const dupNames = useMemo(() => { const m = new Map<string, number>(); matches.forEach((c) => m.set(c.name, (m.get(c.name) ?? 0) + 1)); return m; }, [matches]);

  const generalCatalog = ws.catalog.filter((c) => !SHOE.test(c.category));
  const shoeCatalog = ws.catalog.filter((c) => SHOE.test(c.category));

  // ---------- 고객화면 동기화 ----------
  const chRef = useRef<BroadcastChannel | null>(null);
  const channelRef = useRef(`${DISPLAY_CHANNEL}-${uid()}`);
  const seqRef = useRef(0);
  const lastPayload = useRef<DisplayPayload | null>(null);
  const [displayVideo, setDisplayVideo] = useState<DisplayPayload["video"] | null>(null);
  const [displayPricing, setDisplayPricing] = useState(false);
  const [displayProgram, setDisplayProgram] = useState<DisplayPayload["program"] | null>(null);
  const [displayLuxuryPricing, setDisplayLuxuryPricing] = useState<LuxuryPricingState | null>(null);
  const displayProgramRef = useRef<DisplayPayload["program"] | null>(null);
  displayProgramRef.current = displayProgram;
  useEffect(() => {
    setDisplayPricing(items.length > 0);
    if (!displayProgramRef.current) setDisplayVideo(null);
  }, [items]);
  const monitorVideos = useMonitorVideos();
  const videoList = (["pricing", "laundry", "dry", "sneakers", "waiting"] as const).map(key => ({ key, label: monitorVideoTitle(key, monitorVideos.data) }));
  useEffect(() => {
    setDisplayVideo(current => {
      if (!current) return current;
      const next = videoSource(ws.settings, current.key, monitorVideos.data);
      if (!next.url) return null;
      const label = monitorVideoTitle(current.key, monitorVideos.data);
      return current.url === next.url && current.label === label ? current : { ...current, label, url: next.url };
    });
  }, [monitorVideos.data?.revision, ws.settings.videos, ws.settings.videoUrl]);
  const winRef = useRef<Window | null>(null);

  const publish = useCallback((p: Omit<DisplayPayload, "ts" | "seq" | "storeName">) => {
    const payload: DisplayPayload = { ...p, ts: Date.now(), seq: ++seqRef.current, storeName: ws.settings.storeName };
    lastPayload.current = payload;
    chRef.current?.postMessage({ type: "state", payload } satisfies DisplayMsg);
  }, [ws.settings.storeName]);
  const publishRef = useRef(publish);
  publishRef.current = publish;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(channelRef.current);
    chRef.current = ch;
    const adopted = adoptCustomerVideoWindow(channelRef.current);
    winRef.current = adopted;
    if (adopted) enlargeCustomerWindow(adopted);
    ch.onmessage = (e: MessageEvent<DisplayMsg>) => {
      const m = e.data;
      if (m?.type === "hello" && lastPayload.current) ch.postMessage({ type: "state", payload: { ...lastPayload.current, ts: Date.now(), seq: ++seqRef.current } } satisfies DisplayMsg);
      if (m?.type === "ended" && isCurrentVideoEnd(lastPayload.current, m)) {
        setDisplayVideo(null);
        setDisplayPricing(false);
      }
      if (m?.type === "status") {
        const label = VIDEO_LIST.find((v) => v.key === m.key)?.label ?? "영상";
        if (m.status === "error") toastRef.current({ variant: "destructive", title: `${label} 재생 실패`, description: `${m.detail ?? "영상을 불러오지 못했습니다"}. 고객화면의 [원문 링크 열기]를 이용하세요.` });
        if (m.status === "manual") toastRef.current({ title: `${label} 자동 재생 차단`, description: "고객화면에서 [재생] 버튼을 눌러 주세요." });
        if (m.status === "link") toastRef.current({ title: `${label} 임베드 불가 주소`, description: "창 안에서 재생할 수 없는 주소입니다. 고객화면에 원문 링크만 표시했습니다." });
        if (m.status === "embed") toastRef.current({ title: `${label} 외부 플레이어 표시`, description: "재생 여부는 고객화면에서 직접 확인하세요. 임베드가 제한된 영상은 재생되지 않습니다." });
        if (m.status === "playing" && m.key !== "waiting") toastRef.current({ title: `${label} 재생 중` });
      }
    };
    return () => {
      // 업무 화면을 떠나면 이전 작업이 고객화면에 남지 않도록 비운다
      ch.postMessage({ type: "state", payload: { ts: Date.now(), seq: ++seqRef.current, storeName: "", mode: "idle", items: [], general: 0, premium: 0, total: 0, waitingVideo: lastPayload.current?.waitingVideo } } satisfies DisplayMsg);
      ch.close(); chRef.current = null;
    };
  }, []);

  useEffect(() => {
    const waitingSource = videoSource(ws.settings, "waiting", monitorVideos.data);
    const waitingVideo = waitingSource.url ? { key: "waiting" as const, label: monitorVideoTitle("waiting", monitorVideos.data), url: waitingSource.url } : undefined;
    const publicItems = quoteItems.map(i => customerPriceItem(i, ws.catalog));
    const publicPricing = customerPriceSummary(publicItems, ws.settings, pay);
    if (displayProgram) publishRef.current({ mode: "program", items: [], general: 0, premium: 0, total: 0, program: displayProgram, luxuryPricing: displayLuxuryPricing ?? undefined, waitingVideo });
    else if (displayVideo) publishRef.current({ mode: "video", items: [], general: 0, premium: 0, total: 0, video: displayVideo, waitingVideo });
    else if (settledDisplay && !items.length && !customer) publishRef.current({ ...settledDisplay, waitingVideo });
    else publishRef.current({
      mode: displayPricing ? "order" : "idle", items: publicItems, general, premium,
      ...publicPricing, waitingVideo,
      celebrationKey: JSON.stringify([resetVersion, customer?.id ?? "미선택", publicPricing.subtotal, publicPricing.discountRate, publicPricing.discountMinTotal]),
      voucher: customer && (customer.voucherMember || customer.balance > 0 || pay === "voucher")
        ? { member: true, balance: customer.balance,
          ...(editing?.voucherDraftPaid && customer.balance === editing.voucherBalanceAfter ? {
            before: editing.voucherBalanceBefore, used: editing.voucherTransactionAmount, after: editing.voucherBalanceAfter,
          } : {}) } : undefined,
    });
  }, [items, quoteItems, general, premium, total, displayVideo, displayPricing, displayProgram, displayLuxuryPricing, ws.catalog, ws.settings, monitorVideos.data, pay, customer, editing, resetVersion, settledDisplay]);

  // 고객 모니터 표시만 전환한다. 명품 계산창 활성 중에는 접수 화면 클릭/입력으로 조기 전환하지 않고 미러를 유지한다.
  const showPriceGuide = () => {
    if (displayProgramRef.current) return;
    if (lastPayload.current) lastPayload.current = { ...lastPayload.current, mode: "order", video: undefined, program: undefined };
    setDisplayProgram(null); setDisplayVideo(null); setDisplayPricing(true);
    const wasClosed = !winRef.current || winRef.current.closed;
    const target = wasClosed ? openDisplay() : winRef.current;
    if (target && !wasClosed) enlargeCustomerWindow(target);
    if (wasClosed && target) window.focus();
  };
  const showPriceInput = (event: FormEvent<HTMLDivElement>) => {
    if (displayProgramRef.current) return;
    const source = event.target;
    // 텍스트 입력창에서 입력 중일 때는 팝업 오픈·window.focus()·input.focus()로 한글 IME 조합과 포커스를 방해하지 않는다.
    if (source instanceof HTMLInputElement || source instanceof HTMLTextAreaElement) {
      if (lastPayload.current) lastPayload.current = { ...lastPayload.current, mode: "order", video: undefined, program: undefined };
      if (!displayPricing) setDisplayPricing(true);
      if (displayVideo) setDisplayVideo(null);
      return;
    }
    showPriceGuide();
  };
  const showPriceClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (displayProgramRef.current) return;
    const target = event.target as HTMLElement | null;
    // 입력창 클릭 시 새 창 오픈·포커스 이동으로 한글 IME가 끊기지 않도록 데이터 표시 상태만 맞춘다.
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.closest("input,textarea"))) {
      if (lastPayload.current) lastPayload.current = { ...lastPayload.current, mode: "order", video: undefined, program: undefined };
      if (!displayPricing) setDisplayPricing(true);
      if (displayVideo) setDisplayVideo(null);
      return;
    }
    showPriceGuide();
  };

  const openDisplay = () => {
    if (typeof BroadcastChannel === "undefined") { toast({ variant: "destructive", title: "고객화면 동기화를 지원하지 않는 브라우저입니다", description: "최신 Chrome 또는 Edge를 사용하세요." }); return null; }
    const w = openCustomerDisplayWindow(displayUrl(channelRef.current));
    if (!w) { toast({ variant: "destructive", title: "팝업이 차단되었습니다", description: "주소창 오른쪽의 팝업 차단 아이콘에서 이 사이트의 팝업을 허용한 뒤 다시 누르세요." }); return null; }
    winRef.current = w;
    return w;
  };
  const playVideo = (key: VideoKey, label: string) => {
    const src = videoSource(ws.settings, key, monitorVideos.data);
    if (!src.raw) {
      toast({ title: `${label} 영상 주소가 설정되지 않았습니다`, description: "매장설정 > 고객화면 영상 연결에서 HTTPS 주소를 저장하세요.", action: <ToastAction altText="설정 열기" onClick={() => setLoc("/settings")}>설정 열기</ToastAction> });
      return;
    }
    if (!src.url) { toast({ variant: "destructive", title: `${label} 주소 오류`, description: "HTTPS 주소만 재생할 수 있습니다. 매장설정에서 주소를 확인하세요." }); return; }
    if (!winRef.current || winRef.current.closed) { if (!openDisplay()) return; }
    else enlargeCustomerWindow(winRef.current);
    if (key === "waiting" && displayVideo?.key === "waiting" && !displayProgram) {
      return;
    }
    setDisplayProgram(null);
    setDisplayVideo({ key, label, url: src.url, playId: key === "waiting" ? undefined : uid() });
    setDisplayPricing(false);
    if (src.fallback) toast({ title: "기존 [영상] 주소를 대기 홍보 영상으로 사용합니다", description: "대기 홍보 영상 전용 주소는 미설정 상태입니다." });
  };
  const requestedVideoRef = useRef(playVideo);
  requestedVideoRef.current = playVideo;
  useEffect(() => {
    const request = (event: Event) => {
      const detail = (event as CustomEvent<CustomerVideoRequest>).detail;
      if (!detail?.video) return;
      detail.handled = true;
      requestedVideoRef.current(detail.video.key, detail.video.label);
    };
    const programRequest = (event: Event) => {
      const detail = (event as CustomEvent<CustomerProgramRequest>).detail;
      if (!detail?.program) return;
      detail.handled = true;
      detail.opened = !!openDisplay();
      if (!detail.opened) return;
      setDisplayVideo(null);
      setDisplayPricing(false);
      setDisplayProgram(detail.program);
      if (detail.luxuryPricing) setDisplayLuxuryPricing(detail.luxuryPricing);
      // 고객창을 보조 모니터에 연 직후 점주 측 조작 포커스가 유지되도록 주 창 포커스 복원
      try { window.focus(); } catch { /* ignore */ }
    };
    const programUpdateRequest = (event: Event) => {
      const detail = (event as CustomEvent<CustomerProgramUpdateRequest>).detail;
      if (!detail?.luxuryPricing) return;
      detail.handled = true;
      setDisplayLuxuryPricing(detail.luxuryPricing);
    };
    const programCloseRequest = () => {
      setDisplayProgram(null);
      setDisplayLuxuryPricing(null);
    };
    const placementNotice = (event: Event) => toastRef.current({ title: "고객 모니터 배치 안내", description: String((event as CustomEvent).detail) });
    void primeCustomerScreen();
    window.addEventListener(CUSTOMER_WINDOW_NOTICE, placementNotice);
    window.addEventListener(CUSTOMER_VIDEO_REQUEST, request);
    window.addEventListener(CUSTOMER_PROGRAM_REQUEST, programRequest);
    window.addEventListener(CUSTOMER_PROGRAM_UPDATE_REQUEST, programUpdateRequest);
    window.addEventListener(CUSTOMER_PROGRAM_CLOSE_REQUEST, programCloseRequest);
    return () => {
      window.removeEventListener(CUSTOMER_WINDOW_NOTICE, placementNotice);
      window.removeEventListener(CUSTOMER_VIDEO_REQUEST, request);
      window.removeEventListener(CUSTOMER_PROGRAM_REQUEST, programRequest);
      window.removeEventListener(CUSTOMER_PROGRAM_UPDATE_REQUEST, programUpdateRequest);
      window.removeEventListener(CUSTOMER_PROGRAM_CLOSE_REQUEST, programCloseRequest);
    };
  }, []);

  useEffect(() => {
    setCustomerMonitorMode(ws.settings.customerMonitorMode ?? "auto", ws.settings.customerMonitorDisplayId ?? "");
    void primeCustomerScreen();
  }, [ws.settings.customerMonitorMode, ws.settings.customerMonitorDisplayId]);

  // ---------- 상태 전환 ----------
  const blockBusy = () => { if (busy) { toast({ title: "저장 중입니다", description: "저장이 끝난 뒤 다시 시도하세요." }); return true; } return false; };
  const confirmDiscard = (what: string) => !dirty || window.confirm(`저장하지 않은 변경이 있습니다. ${what} 변경 내용을 버릴까요?\n(저장된 가접수는 삭제되지 않습니다)`);

  const clearAll = () => {
    setSettledDisplay(null);
    const url = new URL(window.location.href);
    for (const key of ["draft", "capture", "camera"]) url.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    setQuery(""); setTerm(""); setFocus(false); setActiveCustomer(null); setCustomerId(null); setAddress("");
    setLookupDrafts({ name: null, phone: null }); setLookupField("name");
    setCustomerInputError("");
    setMode("general"); setItems([]); setPay("card"); setDelivery(false); setNote(""); setCommonNoteState({ dirty: false, saving: false }); setEditingId(null); setSelItem(null);
    setVoucherAmt(""); setShoe({ id: "", qty: "1" }); setFree({ name: "", price: "", qty: "1", cls: "general" });
    setViewOrder(null); setSetupOpen(false); setStudio(null); setDisplayVideo(null);
    setNewOpen(false); setReceiptPreview(null); setPickerOpen(false); setSendOpen(false); setPickupText(null); setBalanceOpen(false);
    setResetVersion(v => v + 1);
    composing.current = false;
    requestIdRef.current = null;
    autoDraftRequest.current = null;
    lastAutoDraftKeyRef.current = "";
    baseline.current = snapshot(null, [], "card", "", false);
    publish({ mode: "order", items: [], general: 0, premium: 0, total: 0 });
  };
  const newIntake = () => {
    if (blockBusy() || lockRef.current) return;
    if (composing.current) { toast({ title: "한글 입력을 확정한 뒤 새 접수를 시작해 주세요" }); return; }
    // 고객과 품목이 입력된 상태에서 미저장 변경이 있으면 유실 없이 자동 가접수 저장 후 새 접수 시작
    const hasIdentifiableCustomer = !!(customer && !hasPendingCustomerLookup(customer, lookupDrafts)) || !!newCustomerInput;
    const canAutoSaveBeforeNew = dirty && items.length > 0 && hasIdentifiableCustomer
      && !free.name.trim() && !free.price.trim() && !commonNoteState.dirty;
    if (canAutoSaveBeforeNew) {
      submit("draft", () => {
        clearAll();
        toast({ title: "기존 입력을 가접수로 저장하고 새 접수를 시작합니다" });
      }, undefined, undefined, true);
      return;
    }
    if (!confirmDiscard("새 접수를 시작하고")) return;
    clearAll();
    toast({ title: "새 접수를 시작합니다" });
  };
  const beginInlineIntake = () => {
    if (busy || lockRef.current || composing.current || !inlineNewCustomer(lookupDrafts, ws.customers) || (!customer && !editing)) return;
    if (!confirmDiscard("새 접수를 시작하고")) return;
    const entered = { ...lookupDrafts };
    clearAll();
    setLookupDrafts(entered);
  };

  const choose = (c: Customer) => {
    if (busy) { blockBusy(); return; }
    if (c.id === customerId) { setQuery(""); setTerm(""); setFocus(false); setLookupDrafts({ name: null, phone: null }); return; }
    // 가접수 편집 중(정액권 차감·사진 연결 전)에는 품목·결제 내역을 유지한 채 고객만 변경할 수 있다.
    if (editing && editing.status === "draft" && !editing.voucherDraftPaid && editing.photos.length === 0) {
      setCustomerId(c.id);
      setAddress(c.address ?? "");
      setQuery(""); setTerm(""); setFocus(false); setLookupDrafts({ name: null, phone: null });
      toast({ title: `가접수 고객을 ${c.name}님으로 변경했습니다`, description: "자동으로 가접수에 반영됩니다." });
      return;
    }
    if ((dirty || editing || items.length) && !window.confirm(`${c.name} 고객으로 변경하며 현재 입력을 비울까요?\n(저장된 가접수는 삭제되지 않습니다)`)) return;
    clearAll();
    setCustomerId(c.id);
    setAddress(c.address ?? "");
    baseline.current = snapshot(c.id, [], "card", "", false);
  };

  const loadOrder = async (o: Order, opts?: { silent?: boolean }) => {
    if (o.status !== "draft") { setViewOrder(o); return; }
    if (lockRef.current || blockBusy()) return;
    if (o.id === editingId) { setFocus(false); setLookupDrafts({ name: null, phone: null }); return o; }
    if (!opts?.silent && dirty) { setIntakeAction({ kind: "draft", order: o }); return; }
    lockRef.current = true; setLocked(true);
    try {
      const latest = await getWorkspace({ signal: AbortSignal.timeout(10000) });
      const saved = latest.orders.find(x => x.id === o.id);
      if (!saved || saved.status !== "draft" || saved.archivedAt) throw new Error("편집 가능한 가접수를 찾지 못했습니다. 현재 입력은 유지했습니다.");
      const it = normItems(saved.items);
      const c = latest.customers.find(x => x.id === saved.customerId);
      if (!c) throw new Error("가접수의 고객 정보를 찾지 못했습니다. 현재 입력은 유지했습니다.");
      queryClient.setQueryData(getGetWorkspaceQueryKey(), latest);
      clearAll();
      setEditingId(saved.id); setCustomerId(saved.customerId); setItems(it); setPay(saved.paymentMethod); setDelivery(!!saved.delivery); setNote(saved.note);
      setAddress(c.address ?? "");
      setLookupDrafts({ name: null, phone: null }); setFocus(false);
      setSelItem(it[0]?.id ?? null);
      setMode(it.length && it.every(i => SHOE.test(i.category)) ? "sneakers" : "general");
      baseline.current = snapshot(saved.customerId, it, saved.paymentMethod, saved.note, !!saved.delivery);
      return saved;
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      toast({ variant: "destructive", title: "가접수 불러오기 실패", description: timedOut ? "조회 응답이 지연되어 잠금을 해제했습니다. 현재 입력은 유지했습니다. 다시 시도해 주세요." : errMsg(e) });
      return;
    } finally { lockRef.current = false; setLocked(false); }
  };

  const confirmIntakeAction = () => {
    if (!intakeAction || busy) return;
    const action = intakeAction;
    setIntakeAction(null);
    if (action.kind === "draft") { void loadOrder(action.order, { silent: true }); return; }
    if (action.kind === "delete-draft") {
      updateOrder.mutate({ id: action.order.id, data: { archived: true } }, {
        onSuccess: () => {
          if (editingId === action.order.id) clearAll();
          void refresh();
          toast({ title: "가접수를 삭제보관함으로 옮겼습니다", description: "사진·장부·정액권은 삭제하지 않았습니다." });
        },
        onError: e => toast({ variant: "destructive", title: "가접수 삭제 실패", description: errMsg(e) }),
      });
      return;
    }
    const next = action.kind === "clear" ? [] : items.filter(i => i.id !== action.id);
    setItems(next);
    setSelItem(next[0]?.id ?? null);
    if (action.kind === "clear") setShoe({ id: "", qty: "1" });
  };

  // ---------- 품목 ----------
  const addItem = (name: string, price: number, cat: string, cls: Cls, quantity = 1) => {
    const it: LaundryItem = { id: uid(), name, category: cat, amountClass: cls, quantity, price, note: "", material: "", color: "" };
    if (!editingId && newCustomerInput && !busy && !lockRef.current)
      autoDraftRequest.current = { ...newCustomerInput, itemId: it.id };
    setItems((s) => [...s, it]); setSelItem(it.id); setDisplayVideo(null);
  };
  const patch = (id: string, p: Partial<LaundryItem>) => setItems((s) => s.map((i) => (i.id === id ? { ...i, ...p } : i)));
  const sel = items.find((i) => i.id === selItem) ?? null;
  const addShoe = () => {
    const c = shoeCatalog.find((x) => x.id === shoe.id);
    if (!c) { toast({ variant: "destructive", title: "운동화 종류를 선택하세요" }); return; }
    addItem(c.name, c.price, c.category, c.id === "sneaker-premium" ? "premium" : "general", Math.max(1, Math.min(999, Number(shoe.qty) || 1)));
    setShoe({ id: "", qty: "1" });
  };
  const addFree = () => {
    if (!free.name.trim()) { toast({ variant: "destructive", title: "자유 품목명을 입력하세요" }); return; }
    if (free.price === "") { toast({ variant: "destructive", title: "금액을 입력하세요", description: "무료 품목이면 0을 입력합니다." }); return; }
    addItem(free.name.trim(), Math.min(10000000, Number(free.price) || 0), FREE_CATEGORY, free.cls, Math.max(1, Math.min(999, Number(free.qty) || 1)));
    setFree({ name: "", price: "", qty: "1", cls: "general" });
  };

  const preparedItems = () => {
    if (free.name.trim() || free.price.trim()) {
      toast({ variant: "destructive", title: "입력 중인 자유 품목을 먼저 추가하거나 비워 주세요", description: "예상 금액에만 포함된 자유 품목을 몰래 저장하지 않습니다. ‘자유 품목 추가’ 후 진행하세요." });
      return null;
    }
    if (!shoe.id) return normItems(items);
    const c = shoeCatalog.find(x => x.id === shoe.id);
    if (!c) { toast({ variant: "destructive", title: "운동화 종류를 다시 선택하세요" }); return null; }
    return normItems([...items, { id: uid(), name: c.name, category: c.category, amountClass: c.id === "sneaker-premium" ? "premium" : "general", price: c.price, quantity: Math.max(1, Math.min(999, Number(shoe.qty) || 1)), note: "", material: "", color: "" }]);
  };
  const guard = (candidates = items, hasCustomer = !!customer) => {
    if (commonNoteState.dirty) { toast({ title: "고객 특이사항을 먼저 저장해 주세요", description: "고객 정보의 공통 특이사항은 접수와 별도로 저장합니다. 작성 내용은 유지했습니다." }); return false; }
    if (!hasCustomer) { toast({ variant: "destructive", title: "고객을 먼저 선택하세요", description: "섹터 1에서 고객을 검색하거나 신규 등록하세요." }); return false; }
    if (!candidates.length) { toast({ variant: "destructive", title: "품목이 없습니다", description: "일반 세탁물 또는 운동화 품목을 1개 이상 선택하세요." }); return false; }
    if (candidates.some((i) => !i.name.trim())) { toast({ variant: "destructive", title: "품목명이 비어 있습니다" }); return false; }
    return true;
  };

  const submitForCustomer = (status: "draft" | "received", customer: Customer, prepared = preparedItems(), afterSave?: (order: Order) => void, paymentOverride?: OrderInputPaymentMethod, settleVoucher?: boolean, silentDraft = false) => {
    if (lockRef.current) return;
    const sentItems = prepared;
    if (!sentItems || !guard(sentItems, true)) return;
    if (editingId && !editing) { toast({ variant: "destructive", title: "이미 확정되었거나 편집할 수 없는 접수입니다", description: "주문 찾기에서 상태를 확인하고 새 접수를 시작하세요." }); return; }
    if (editing && editing.customerId !== customer.id && (editing.status !== "draft" || editing.voucherDraftPaid || editing.photos.length > 0)) {
      toast({ variant: "destructive", title: "편집 대상과 고객이 다릅니다", description: "정액권 차감·사진이 연결된 가접수는 새 접수를 시작한 뒤 저장하세요." }); return;
    }
    lockRef.current = true; setLocked(true);
    const label = status === "draft" ? (editing ? "가접수 수정" : "가접수 저장") : "접수 완료";
    setItems(sentItems); setShoe({ id: "", qty: "1" });
    const sentPay = paymentOverride ?? pay;
    const done = (o: Order) => {
      requestIdRef.current = null;
      refresh();
      if (!silentDraft || status === "received") {
        toast({ title: `${label} · ${o.number}`, description: status === "received" ? "접수를 확정하고 세탁·검수 화면으로 이동했습니다." : `${o.customerName} · ${won(o.total)}` });
      }
      if (status === "received") {
        if (sentPay === "voucher") toast({ title: "정액권 자동 차감", description: `서버가 ${won(o.total)}을 정액권에서 차감했습니다.` });
        clearAll();
        if (sentPay === "voucher") setSettledDisplay({
          mode: "order", items: o.items.map(i => customerPriceItem(i, ws.catalog)),
          general: o.items.filter(i => clsOf(i) === "general").reduce((s, i) => s + i.price * i.quantity, 0),
          premium: o.items.filter(i => clsOf(i) === "premium").reduce((s, i) => s + i.price * i.quantity, 0),
          subtotal: o.subtotal, total: o.total, discountAmount: o.discountAmount ?? 0, amountsComplete: true,
          celebrationKey: o.id,
          voucher: { member: true, balance: o.voucherBalanceAfter ?? customer.balance,
            before: o.voucherBalanceBefore, used: o.voucherTransactionAmount ?? o.voucherCharged, after: o.voucherBalanceAfter },
        });
        setLoc("/inspection");
      } else {
        rememberAutoDraft(o);
        setEditingId(o.id);
        baseline.current = snapshot(customer.id, sentItems, sentPay, note, delivery);
        if (settleVoucher) {
          void queryClient.invalidateQueries({ queryKey: getGetVoucherCertificateQueryKey(customer.id) });
          toast({ title: "정액권 사용 완료 · 가접수 유지", description: "이미 사용한 금액은 다시 차감하지 않습니다. 사진 촬영과 추가 접수를 계속하세요." });
        }
      }
      afterSave?.(o);
    };
    const fail = async (e: unknown) => {
      recoveringRef.current = true;
      try {
      // 응답만 유실된 성공을 찾아 편집 대상으로 복구한다. 내용을 바꾸어도 새 주문을 만들지 않는다.
      if (!editing && requestIdRef.current) {
        try {
          const latest = await getWorkspace();
          const saved = latest.orders.find(o => o.requestId === requestIdRef.current);
          if (saved) {
            await refresh();
            setEditingId(saved.id);
            requestIdRef.current = null;
            if (saved.status !== "draft") setViewOrder(saved);
            toast({ title: "저장된 접수를 확인했습니다", description: saved.status === "draft" ? "입력은 유지했습니다. 수정 내용을 같은 가접수에 다시 저장하세요." : "이미 확정된 접수입니다. 이력을 확인한 뒤 새 접수를 시작하세요." });
            return;
          }
        } catch { /* 확인 실패도 입력과 동일 요청 식별자를 유지하여 다음 재시도를 보호한다. */ }
      }
      toast({ variant: "destructive", title: `${label} 실패`, description: `${errMsg(e)} · 입력 내용과 요청 식별자는 유지됩니다.` });
      } finally {
        recoveringRef.current = false;
        lockRef.current = false;
        setLocked(false);
      }
    };
    const settled = () => { if (!recoveringRef.current) { lockRef.current = false; setLocked(false); } };
    if (editing) {
      updateOrder.mutate({ id: editing.id, data: { ...(editing.customerId !== customer.id ? { customerId: customer.id } : {}), items: sentItems, paymentMethod: sentPay, delivery, note, status, settleVoucher } }, { onSuccess: done, onError: fail, onSettled: settled });
    } else {
      // 결과가 불확실한 동안에는 내용이 바뀌어도 생성 식별자를 교체하지 않는다.
      if (!requestIdRef.current) requestIdRef.current = `req-${uid()}`;
      createOrder.mutate({ data: { requestId: requestIdRef.current, customerId: customer.id, items: sentItems, status, paymentMethod: sentPay, delivery, note, settleVoucher } }, { onSuccess: done, onError: fail, onSettled: settled });
    }
  };

  const submit = (status: "draft" | "received", afterSave?: (order: Order) => void, paymentOverride?: OrderInputPaymentMethod, settleVoucher?: boolean, silentDraft = false) => {
    if (lockRef.current || busy) return;
    if (composing.current) { setCustomerInputError("한글 입력을 확정한 뒤 저장해 주세요. 입력 내용은 유지됩니다."); return; }
    if (customer && hasPendingCustomerLookup(customer, lookupDrafts)) {
      setCustomerInputError(phoneInputError(lookupDrafts.phone ?? "") || "조회 중인 입력과 선택된 고객이 다릅니다. 입력은 유지했습니다. 검색 결과에서 접수할 고객을 선택해 주세요. 이 입력란은 기존 고객 이름·번호를 변경하지 않습니다.");
      return;
    }
    if (customer) { submitForCustomer(status, customer, undefined, afterSave, paymentOverride, settleVoucher, silentDraft); return; }
    const sentItems = preparedItems();
    if (!sentItems || !guard(sentItems, true)) return;
    const name = lookupDrafts.name ?? "", phone = lookupDrafts.phone ?? "";
    lockRef.current = true; setLocked(true); setCustomerInputError("");
    void resolveDraftCustomer(name, phone, ws.customers, {
      create: data => createCustomer.mutateAsync({ data: { ...data, address: address.trim() } }),
      reload: async () => (await getWorkspace()).customers,
    }).then(c => {
      queryClient.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? {
        ...old, customers: old.customers.some(existing => existing.id === c.id) ? old.customers : [...old.customers, c],
      } : old);
      setCustomerId(c.id); setLookupDrafts({ name: null, phone: null });
      setQuery(""); setTerm(""); setFocus(false); setActiveCustomer(null);
      lockRef.current = false; setLocked(false);
      submitForCustomer(status, c, sentItems, afterSave, paymentOverride, settleVoucher, silentDraft);
    }, error => {
      lockRef.current = false; setLocked(false);
      lastAutoDraftKeyRef.current = "";
      setCustomerInputError(errMsg(error));
    });
  };

  const useVoucherForIntake = () => {
    if (busy || lockRef.current) return;
    if (!customer || hasPendingCustomerLookup(customer, lookupDrafts)) {
      toast({ variant: "destructive", title: "정액권을 사용할 고객을 먼저 선택해 주세요" }); return;
    }
    const candidates = preparedItems();
    if (!candidates || !guard(candidates)) return;
    const amount = calculatePrice(candidates.reduce((s, i) => s + i.price * i.quantity, 0), ws.settings, "voucher").total;
    if (voucherAvailable < amount) { toast({ variant: "destructive", title: "정액권 잔액이 부족합니다", description: `추가 필요 ${won(amount - voucherAlreadyUsed)} · 잔액 ${won(customer.balance)}` }); return; }
    if (!window.confirm(`정액권을 사용하고 가접수로 유지할까요?\n금액별 할인은 적용하지 않습니다.\n현재 잔액 ${won(customer.balance)}\n이미 사용 ${won(voucherAlreadyUsed)} · 세탁비 ${won(amount)}\n이번 ${amount >= voucherAlreadyUsed ? "차감" : "환원"} ${won(Math.abs(amount - voucherAlreadyUsed))}\n처리 후 잔액 ${won(voucherAvailable - amount)}\n접수 화면에 머물며 사진 촬영을 계속할 수 있습니다.`)) return;
    setPay("voucher");
    submit("draft", undefined, "voucher", true);
  };

  const rememberAutoDraft = (order: Order) => {
    queryClient.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? {
      ...old, orders: old.orders.some(existing => existing.id === order.id)
        ? old.orders.map(existing => existing.id === order.id ? order : existing)
        : [...old.orders, order],
    } : old);
  };
  // 고객(기존 선택 또는 신규 입력) + 품목 1개 이상 갖춰지면 디바운스·IME·경합 가드 후 자동 가접수 저장·갱신
  useEffect(() => {
    if (items.length === 0 || busy || lockRef.current || composing.current) return;
    if (free.name.trim() || free.price.trim() || commonNoteState.dirty) return;
    if (editingId && !editing) return;
    // 1) 신규 고객 이름·전화번호 + 품목 입력 시 1회 자동 가접수 생성
    if (!editingId && !customer && newCustomerInput) {
      const key = `${newCustomerInput.name}|${newCustomerInput.phone}`;
      const requested = autoDraftRequest.current;
      if (requested && requested.name === newCustomerInput.name && requested.phone === newCustomerInput.phone && items.some(item => item.id === requested.itemId)) {
        autoDraftRequest.current = null;
        lastAutoDraftKeyRef.current = key;
        submit("draft", rememberAutoDraft, undefined, undefined, true);
        return;
      }
      if (!requested && lastAutoDraftKeyRef.current !== key) {
        const timer = window.setTimeout(() => {
          if (lockRef.current || composing.current) return;
          lastAutoDraftKeyRef.current = key;
          submit("draft", rememberAutoDraft, undefined, undefined, true);
        }, 450);
        return () => window.clearTimeout(timer);
      }
      return;
    }
    // 2) 기존 고객 선택 + 품목 추가 또는 가접수 편집 변경 시 중복 병합(같은 editingId 갱신) 자동 저장
    if (!customer || hasPendingCustomerLookup(customer, lookupDrafts)) return;
    const currentSig = snapshot(customer.id, items, pay, note, delivery);
    if (currentSig === baseline.current) return;
    const timer = window.setTimeout(() => {
      if (lockRef.current || composing.current) return;
      submit("draft", rememberAutoDraft, undefined, undefined, true);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [items, customer?.id, editingId, editing?.id, pay, note, delivery, busy, newCustomerInput?.name, newCustomerInput?.phone, free.name, free.price, commonNoteState.dirty, lookupDrafts.name, lookupDrafts.phone]);

  const saveCustomer = (data: { address?: string; note?: string }, ok: string, after?: () => void) => {
    if (!customer) return;
    updateCustomer.mutate({ id: customer.id, data }, {
      onSuccess: (c) => {
        queryClient.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? { ...old, customers: old.customers.map(row => row.id === c.id ? { ...row, ...c } : row) } : old);
        refresh(); toast({ title: ok, description: c.name }); after?.();
      },
      onError: (e) => toast({ variant: "destructive", title: "고객 정보 저장 실패", description: `${errMsg(e)} · 입력 내용은 유지됩니다.` }),
    });
  };

  const receipt = () => {
    if (!guard() || !customer) return;
    setReceiptPreview(editing
      ? { ...editing, items, ...pricing, paymentMethod: pay, note }
      : { number: "미저장", customerName: customer.name, customerPhone: customer.phone, items, ...pricing, paymentMethod: pay, status: "draft", createdAt: new Date().toISOString(), note });
  };
  const saveReceipt = () => {
    if (!editing) { toast({ title: "저장된 접수만 파일로 보관할 수 있습니다", description: "가접수 저장 후 다시 시도하세요." }); return; }
    download(`접수증_${editing.number}.html`, receiptHtml(editing, ws.settings), "text/html;charset=utf-8");
  };

  const voucher = (sign: 1 | -1) => {
    if (voucherLock.current || busy) return;
    if (!customer) { toast({ variant: "destructive", title: "고객을 먼저 선택하세요" }); return; }
    if (sign < 0 && (quoteItems.length > 0 || free.price.trim())) { toast({ variant: "destructive", title: "접수 세탁비는 정액권 사용 버튼으로 처리하세요", description: "별도 차감은 접수 밖의 잔액 조정용입니다." }); return; }
    if (sign < 0 && pay === "voucher") { toast({ variant: "destructive", title: "정액권 결제 중에는 접수 완료 시 자동 차감됩니다" }); return; }
    const amt = sign > 0 ? voucherCharge : voucherAmt === "" ? total : Math.round(Number(voucherAmt.replace(/[^\d]/g, "")));
    if (!amt) { toast({ variant: "destructive", title: "금액을 입력하세요", description: "정액권 금액 칸에 숫자로 입력합니다." }); return; }
    if (!Number.isSafeInteger(amt) || amt > 10000000) { toast({ variant: "destructive", title: "1,000만 원 이하의 정수 금액을 입력하세요" }); return; }
    if (sign < 0 && amt > customer.balance) { toast({ variant: "destructive", title: "잔액 부족", description: `현재 잔액 ${won(customer.balance)}` }); return; }
    const amount = sign * amt;
    if (voucherRequest.current && (voucherRequest.current.customerId !== customer.id || voucherRequest.current.amount !== amount)) {
      toast({ variant: "destructive", title: "이전 정액권 요청 결과를 먼저 확인하세요", description: "연결이 끊긴 요청은 동일 고객·동일 금액으로 재시도해야 중복 적립·차감을 막을 수 있습니다." }); return;
    }
    voucherRequest.current ??= { customerId: customer.id, amount, requestId: `voucher-${uid()}` };
    voucherLock.current = true;
    adjust.mutate(
      { id: customer.id, data: { amount, reason: sign > 0 ? "정액권 충전" : "정액권 별도 조정(수동 차감)", requestId: voucherRequest.current.requestId } },
      {
        onSuccess: (c) => {
          voucherRequest.current = null;
          queryClient.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? { ...old, customers: old.customers.map(row => row.id === c.id ? { ...row, ...c } : row) } : old);
          void queryClient.invalidateQueries({ queryKey: getGetVoucherCertificateQueryKey(c.id) });
          refresh(); if (sign < 0) setVoucherAmt("");
          toast({ title: sign > 0 ? "정액권 충전 완료" : "정액권 별도 차감 완료", description: `${c.name} 잔액 ${won(c.balance)}` });
          if (sign > 0 && items.length && !free.name.trim() && !free.price.trim() && !hasPendingCustomerLookup(customer, lookupDrafts))
            submitForCustomer("draft", c);
        },
        onError: (e) => {
          const status = (e as { status?: number }).status;
          if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) voucherRequest.current = null;
          toast({ variant: "destructive", title: "정액권 처리 실패", description: `${errMsg(e)} · 입력 금액은 유지했습니다.` });
        },
        onSettled: () => { voucherLock.current = false; },
      },
    );
  };

  const capture = (autoShoot = false) => {
    markCaptureRequest();
    if (!editing) {
      submit("draft", order => {
        rememberAutoDraft(order);
        if (autoShoot) {
          const target = order.items.find(item => item.id === selItem) ?? order.items[0];
          if (target) setStudio({ itemId: target.id, material: target.material, color: target.color, autoShoot: true });
        } else setSetupOpen(true);
      });
      return;
    }
    if (lockRef.current) return;
    const sentItems = preparedItems();
    if (!sentItems || !guard(sentItems)) return;
    lockRef.current = true; setLocked(true);
    setItems(sentItems); setShoe({ id: "", qty: "1" });
    if (shoe.id) setSelItem(sentItems.at(-1)!.id);
    updateOrder.mutate({ id: editing.id, data: { items: sentItems, paymentMethod: pay, delivery, note } }, {
      onSuccess: async () => {
        baseline.current = snapshot(customerId, sentItems, pay, note, delivery);
        await refresh();
        if (autoShoot) {
          const target = (shoe.id ? sentItems.at(-1) : sentItems.find(i => i.id === selItem)) ?? sentItems[0];
          setStudio({ itemId: target.id, material: target.material, color: target.color, autoShoot: true });
        } else setSetupOpen(true);
      },
      onError: (e) => toast({ variant: "destructive", title: "촬영 전 품목 저장 실패", description: errMsg(e) }),
      onSettled: () => { lockRef.current = false; setLocked(false); },
    });
  };
  useFootswitch(!setupOpen && !studio && ws.settings.footswitchKey !== "Space", ws.settings.footswitchKey, () => {
    if (!document.querySelector('[role="dialog"]')) capture(true);
  });
  useFootswitch(!setupOpen && !studio, ws.settings.captureNextKey ?? "F7", () => {
    if (document.querySelector('[role="dialog"]') || !items.length) return;
    const index = items.findIndex(i => i.id === selItem);
    setSelItem(items[(index + 1) % items.length].id);
  });
  useFootswitch(!setupOpen && !studio, ws.settings.captureZoomKey ?? "F6", () => {
    if (!document.querySelector('[role="dialog"]')) toast({ title: "확대는 촬영창에서 바로 사용할 수 있습니다" });
  });

  const tagDoc = () => {
    if (ws.settings.laundryTagMode === "manual") {
      if (!editing) { toast({ title: "먼저 가접수 또는 접수를 저장해 주세요", description: "저장된 접수의 수기택 번호만 배정·확인합니다." }); return; }
      if (dirty) { toast({ title: "변경 내용을 먼저 저장해 주세요", description: "수기택은 저장된 품목과 수량을 기준으로 확인합니다." }); return; }
      if (manualTags.isPending) return;
      manualTags.mutate({ id: editing.id }, {
        onSuccess: sheet => { setManualSheet(sheet); refresh(); },
        onError: e => toast({ variant: "destructive", title: "수기택 번호 확인 실패", description: errMsg(e) }),
      });
      return;
    }
    if (ws.settings.laundryTagMode === "number") {
      if (!editing) { toast({ title: "먼저 가접수 또는 접수를 저장해 주세요", description: "저장된 접수의 번호 택 순번만 배정·확인합니다. 실물 태그는 출력하지 않습니다." }); return; }
      if (dirty) { toast({ title: "변경 내용을 먼저 저장해 주세요", description: "번호 택은 저장된 품목과 수량을 기준으로 1~10,000 순번을 확인합니다." }); return; }
      if (manualTags.isPending) return;
      manualTags.mutate({ id: editing.id }, {
        onSuccess: sheet => { setManualSheet(sheet); refresh(); },
        onError: e => toast({ variant: "destructive", title: "번호 택 확인 실패", description: errMsg(e) }),
      });
      return;
    }
    if (!ws.settings.tagEnabled) { toast({ title: "태그 사용안함 상태입니다", description: "매장설정에서 태그를 사용함으로 바꾸면 30mm 태그 문서를 만들 수 있습니다." }); return; }
    if (busy) return;
    if (editing && !dirty) { setTagOrder(editing); return; }
    submit("draft", order => setTagOrder(order));
  };

  const startStudio = (t: CaptureTarget) => {
    if (!editing) return;
    const savedItem = editing.items.find(i => i.id === t.itemId);
    if ((!t.material && !t.color) || (savedItem && (savedItem.material || "") === t.material && (savedItem.color || "") === t.color)) { setSetupOpen(false); setStudio(t); return; }
    const nextItems = editing.items.map((i) => (i.id === t.itemId ? { ...i, material: t.material, color: t.color } : i));
    updateOrder.mutate({ id: editing.id, data: { items: normItems(nextItems) } }, {
      onSuccess: () => {
        refresh();
        setItems((s) => { const n = s.map((i) => (i.id === t.itemId ? { ...i, material: t.material, color: t.color } : i)); baseline.current = snapshot(customerId, n, pay, note, delivery); return n; });
        setSetupOpen(false); setStudio(t);
      },
      onError: (e) => toast({ variant: "destructive", title: "소재·색상 저장 실패", description: errMsg(e) }),
    });
  };

  // 공유 가능한 쿼리 상태 복원: ?capture=접수id / ?camera=접수id / ?draft=접수id
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const sp = new URLSearchParams(window.location.search);
    const cid = sp.get("capture") ?? sp.get("camera") ?? sp.get("draft");
    if (!cid) return;
    const o = ws.orders.find((x) => x.id === cid);
    if (!o) { toast({ variant: "destructive", title: "주소의 접수를 찾을 수 없습니다", description: cid }); return; }
    if (o.status !== "draft") { setViewOrder(o); return; }
    void loadOrder(o, { silent: true }).then(saved => {
      if (!saved) return;
      const first = saved.items[0];
      if (sp.get("camera") && first) setStudio({ itemId: first.id, material: first.material, color: first.color });
      else if (!sp.get("draft")) setSetupOpen(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 완성 출고 대기(ready) 태그 스캔 시 접수창 고객 카드 활성화 및 해당 주문 카드 오픈
  useEffect(() => {
    const focusReadyCustomer = (detail?: { customerId?: string; orderId?: string }) => {
      if (!detail?.orderId) return;
      const targetOrder = ws.orders.find(o => o.id === detail.orderId);
      const targetCustomer = ws.customers.find(c => c.id === (detail.customerId ?? targetOrder?.customerId));
      if (targetCustomer && !dirty && !editing) {
        setCustomerId(targetCustomer.id);
        setAddress(targetCustomer.address ?? "");
        setQuery(""); setTerm(""); setFocus(false); setLookupDrafts({ name: null, phone: null });
        baseline.current = snapshot(targetCustomer.id, [], "card", "", false);
      }
      if (targetOrder) {
        setViewOrder(targetOrder);
      }
    };
    const onReadyScan = (e: Event) => {
      const detail = (e as CustomEvent<{ customerId?: string; orderId?: string }>).detail;
      try { window.sessionStorage.removeItem(QR_READY_FOCUS_STORAGE_KEY); } catch { /* ignore */ }
      focusReadyCustomer(detail);
    };
    window.addEventListener(QR_FOCUS_READY_CUSTOMER_EVENT, onReadyScan);
    try {
      const raw = window.sessionStorage.getItem(QR_READY_FOCUS_STORAGE_KEY);
      if (raw) {
        window.sessionStorage.removeItem(QR_READY_FOCUS_STORAGE_KEY);
        const parsed = JSON.parse(raw) as { customerId?: string; orderId?: string; at?: number };
        if (!parsed.at || Date.now() - parsed.at < 15000) focusReadyCustomer(parsed);
      }
    } catch { /* ignore */ }
    return () => window.removeEventListener(QR_FOCUS_READY_CUSTOMER_EVENT, onReadyScan);
  }, [ws.orders, ws.customers, dirty, editing]);

  // Q 키: 입력칸 밖에서 누르면 고객 검색으로 이동
  useEffect(() => {
    const h = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.isComposing || e.keyCode === 229 || document.querySelector('[role="dialog"]')) return;
      if (e.key === "q" || e.key === "Q" || e.key === "ㅂ") { e.preventDefault(); setCustomerLookupOpen(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  const lookupInput = (field: "name" | "phone", value: string) => {
    setCustomerInputError(field === "phone" ? phoneInputError(value) : "");
    setLookupField(field); setLookupDrafts(old => ({ ...old, [field]: value }));
    setQuery(value); setTerm(value); setActiveCustomer(null); setFocus(true);
  };
  const lookupFocus = (field: "name" | "phone", value: string) => {
    setLookupField(field); setQuery(value); setTerm(value); setActiveCustomer(null); setFocus(true);
  };

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (composing.current || composingKey(e) || Date.now() - compositionEndedAt.current < 80) return;
    if (e.key === "Escape") { setFocus(false); setActiveCustomer(null); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); setFocus(true);
      const index = matches.findIndex(c => c.id === activeCustomer);
      const next = index < 0 ? (e.key === "ArrowDown" ? 0 : matches.length - 1) : (index + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      setActiveCustomer(matches[next]?.id ?? null);
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = e.currentTarget.value;
    setTerm(v); setFocus(true);
    // 방향키로 지정한 고객이 있으면 우선 선택하고, 검색 결과가 정확히 1명일 때도 Enter로 즉시 선택해 특이사항을 선노출한다.
    const nextMatches = ws.customers.filter((c) => matchIntakeCustomer(c, v, lookupField));
    const selected = nextMatches.find(c => c.id === activeCustomer) ?? (nextMatches.length === 1 ? nextMatches[0] : undefined);
    if (selected) choose(selected);
  };

  const custLocked = busy;

  const prepaid = pay !== "unpaid";
  const payLabel = (p: OrderInputPaymentMethod) => PAY_LABEL[p];

  const priorityNote = customer?.note?.trim() ?? "";

  return (
    <div className="k99-intake flex flex-col gap-4">
      {customer && priorityNote && (
        <section
          role="status"
          aria-label="고객 특이사항 최우선 안내"
          className="k99-customer-note-priority rounded-lg px-4 py-3 flex items-start gap-3 rise"
          data-testid="banner-customer-note-priority"
        >
          <TriangleAlert className="w-7 h-7 shrink-0 text-red-700 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded bg-red-700 px-2 py-0.5 text-sm font-extrabold text-white">
                고객 특이사항
              </span>
              <span className="text-[19px] font-extrabold text-red-950">
                {customer.name} ({fmtPhone(customer.phone)})
              </span>
            </div>
            <p className="mt-1 text-[20px] font-extrabold leading-snug text-red-950 whitespace-pre-wrap break-words" data-testid="text-customer-note-priority">
              {priorityNote}
            </p>
          </div>
        </section>
      )}
      <fieldset disabled={busy} className="ki-grid grid min-w-0 gap-4 items-start">
        {/* 왼쪽: 고객 정보 + 가접수 보관함 */}
        <div className="ki-left flex flex-col gap-4 min-w-0">
        <Sector n={1} title="고객 정보" hint={<button type="button" className="chip !min-h-10 !px-2 !text-[14px] !font-bold !border-blue-800 !bg-blue-50 !text-blue-950 inline-flex items-center gap-1 whitespace-nowrap" onClick={() => setCustomerLookupOpen(true)} aria-label="고객 접수 조회" title="고객 접수 조회" data-testid="button-customer-intake-lookup"><ScanSearch aria-hidden="true" className="w-5 h-5 shrink-0" />고객 접수 조회</button>}>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className="chip ki-chip-ok !h-10 !px-1 whitespace-nowrap" disabled={busy} onClick={newIntake} data-testid="button-new-intake">새 접수 시작</button>
            <button type="button" className="chip ki-chip-brass !h-10 !px-1 whitespace-nowrap" disabled={busy} onClick={() => submit("draft")} data-testid="button-save-draft-customer">{editing ? "가접수 수정" : "가접수 저장"}</button>
          </div>
          <div className="relative" onBlur={e => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
              setFocus(false); setActiveCustomer(null);
              if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest('[data-testid="button-new-intake"],[data-testid="button-reset"]'))) beginInlineIntake();
            }
          }}>
            <div className="grid grid-cols-1 gap-3">
              {(["name", "phone"] as const).map(field => <label key={field} className="label !text-[16px] !font-bold !text-slate-950">{field === "name" ? "고객명" : "연락처"}
                <input ref={field === "name" ? searchRef : undefined} className={`field ki-customer-identity mt-1 ${field === "phone" ? "num" : ""}`}
                  value={lookupDrafts[field] ?? (field === "name" ? customer?.name ?? "" : customer ? fmtPhone(customer.phone) : "")}
                  placeholder={field === "name" ? "고객 이름" : "전화번호 전체"} disabled={custLocked}
                  inputMode={field === "phone" ? "tel" : "text"} lang={field === "phone" ? undefined : "ko"} autoComplete="off"
                  role="combobox" aria-label={field === "name" ? "고객명" : "연락처"} aria-autocomplete="list"
                  aria-expanded={!!(focus && lookupField === field && term.trim())} aria-controls="customer-options"
                  aria-activedescendant={focus && lookupField === field && matches.some(c => c.id === activeCustomer) ? `customer-option-${activeCustomer}` : undefined}
                  onChange={e => lookupInput(field, e.target.value)}
                  onCompositionStart={() => { composing.current = true; setActiveCustomer(prev => (prev === null ? prev : null)); }}
                  onCompositionEnd={e => { composing.current = false; compositionEndedAt.current = Date.now(); lookupInput(field, e.currentTarget.value); }}
                  onFocus={e => lookupFocus(field, e.currentTarget.value)} onKeyDown={onSearchKey}
                  data-testid={field === "name" ? "input-customer-name" : "input-customer-phone"} />
              </label>)}
            </div>
            {focus && term.trim() && (
              <div id="customer-options" role="listbox" aria-label="고객 검색 결과" className="absolute z-20 left-0 right-0 mt-1 bg-popover border rounded-md shadow-lg overflow-hidden rise max-h-72 overflow-y-auto">
                {matches.length === 0 ? (
                  <div className="px-3 py-2.5 text-[12.5px] text-muted-foreground">
                    {lookupField === "phone" && term.replace(/\D/g, "").length < 4 ? "전화번호는 뒷 네 자리 이상 입력하세요." : lookupField === "name" && term.trim().length < 2 ? "이름은 두 글자 이상 입력하세요." : (
                      <span>일치하는 고객이 없습니다. 전체 이름과 전화번호를 입력한 뒤 품목을 선택해 주세요.</span>
                    )}
                  </div>
                ) : matches.map((c) => (
                  <button type="button" key={c.id} id={`customer-option-${c.id}`} role="option" aria-selected={activeCustomer === c.id} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => choose(c)} className={`w-full text-left px-3 py-2 hover:bg-muted text-[13px] border-b last:border-0 ${activeCustomer === c.id ? "bg-muted" : ""}`} data-testid={`option-customer-${c.id}`}>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{c.name}</span>
                      {(dupNames.get(c.name) ?? 0) > 1 && <span className="text-[10.5px] px-1 rounded bg-accent text-accent-foreground">동명이인</span>}
                      {c.note && <TriangleAlert className="w-3.5 h-3.5 text-[hsl(30_70%_40%)]" />}
                      <span className="num text-muted-foreground text-[12px] ml-auto">{fmtPhone(c.phone)}</span>
                    </div>
                    <div className="text-[11.5px] text-muted-foreground truncate">{c.address || "주소 미등록"} · 방문 {c.visits}</div>
                    <CustomerPendingDetails customer={c} orders={ws.orders} compact showIdentity={false} />
                  </button>
                ))}
              </div>
            )}
          </div>
          {customerInputError && <p role="status" className="text-[12px] text-destructive" data-testid="text-customer-input-error">{customerInputError}</p>}
          {customer ? (
            <div className="ki-card-soft p-3 rise space-y-2" data-testid="card-selected-customer">
              <div className="flex items-baseline gap-2">
                <span className="text-[18px] font-semibold" data-testid="text-customer-name">{customer.name}</span>
                <span className="num text-[13px] text-muted-foreground" data-testid="text-customer-phone">{fmtPhone(customer.phone)}</span>
              </div>
              {priorityNote && (
                <div
                  className="k99-customer-note-priority rounded-md px-3 py-2.5 space-y-1"
                  data-testid="card-customer-note-priority"
                >
                  <div className="flex items-center gap-1.5 text-sm font-extrabold text-red-800">
                    <TriangleAlert className="w-4 h-4 shrink-0 text-red-700" aria-hidden="true" />
                    <span>특이사항 먼저 확인</span>
                  </div>
                  <p className="text-[18px] font-extrabold leading-snug text-red-950 whitespace-pre-wrap break-words">
                    {priorityNote}
                  </p>
                </div>
              )}
              <label className="label block">주소</label>
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <MapPin className="absolute left-2.5 top-3 w-3.5 h-3.5 text-muted-foreground" />
                  <input className="field pl-7" placeholder="주소" value={address} maxLength={500} onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !composingKey(e)) e.preventDefault(); }} data-testid="input-customer-address" />
                </div>
                <button type="button" className="chip !h-[38px]" disabled={updateCustomer.isPending || address === (customer.address ?? "")} onClick={() => saveCustomer({ address: address.trim() }, "주소를 저장했습니다")} data-testid="button-save-address">{updateCustomer.isPending ? "저장 중" : "주소 저장"}</button>
              </div>
              <CustomerCommonNote key={customer.id} customer={customer} unavailable={busy} onStateChange={setCommonNoteState} />
              <div className="grid grid-cols-3 gap-2 text-center">
                <Stat k="방문" v={`${customer.visits}회`} />
                <Stat k="정액권" v={won(customer.balance)} />
                <Stat k="최근" v={fmtDate(customer.lastVisit).split(" ")[0]} />
              </div>
              <div className="label mt-1">이력</div>
              {history.length === 0 ? <p className="text-[12.5px] text-muted-foreground">첫 방문 고객입니다.</p> : (
                <ul className="space-y-1 max-h-32 overflow-auto">
                  {history.slice(0, 8).map((o) => (
                    <li key={o.id}>
                      <button type="button" onClick={() => loadOrder(o)} className="w-full flex items-center gap-2 text-[12.5px] hover:bg-card rounded px-1 py-0.5" data-testid={`button-history-${o.id}`}>
                        <span className="num text-muted-foreground">{fmtDate(o.createdAt)}</span>
                        <span className={`px-1.5 rounded text-[11px] ${STATUS_TONE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
                        {o.manualTag ? <ManualTagItems order={o} /> : <span className="truncate">{o.items.map((i) => i.name).join(", ")}</span>}
                        <span className="ml-auto num">{won(o.total)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className={`rounded-md border p-4 text-center ${newCustomerInput ? "border-primary bg-accent" : "border-dashed"}`} data-testid={newCustomerInput ? "card-new-intake" : undefined}>
              {newCustomerInput && <p className="mb-3 break-words font-semibold">{newCustomerInput.name} · <span className="num">{fmtPhone(newCustomerInput.phone)}</span></p>}
              <label className="label block text-left">주소 <span className="text-muted-foreground">선택 입력</span>
                <input className="field mt-1 w-full" placeholder="신규 고객 주소" value={address} maxLength={500} disabled={custLocked}
                  onChange={event => setAddress(event.target.value)}
                  onKeyDown={event => { if (event.key === "Enter" && !composingKey(event)) event.preventDefault(); }}
                  data-testid="input-new-customer-address" />
              </label>
              <p className="text-[13px] font-medium mt-3" role="status" data-testid="text-inline-intake-state">{newCustomerInput ? "신규 접수가 자동으로 시작되었습니다. 품목을 추가해 주세요." : "이름·연락처를 입력하고 품목을 선택해 주세요."}</p>
              <p className="text-[12px] text-muted-foreground mt-1">가접수 저장 또는 접수 완료 시 고객 정보도 함께 등록됩니다.</p>
              <p className="text-[11.5px] text-muted-foreground mt-2 num">등록 고객 {ws.customers.length}명</p>
            </div>
          )}
        </Sector>

        {/* 가접수 보관함 */}
        <section className="sector p-4 pl-5 flex flex-col gap-3 rise" style={{ ...sec(3), animationDelay: "200ms" }} data-testid="section-drafts">
          <div className="flex items-center gap-2.5">
            <span className="sector-badge"><Save className="w-3.5 h-3.5" /></span>
            <h2 className="text-[15px] font-semibold tracking-tight">가접수 보관함</h2>
            <span className="num text-[12px] text-muted-foreground ml-auto" data-testid="text-draft-count">{drafts.length}건 대기</span>
          </div>
          {drafts.length === 0 ? (
            <p className="rounded-md border border-dashed p-4 text-center text-[12.5px] text-muted-foreground">고객 정보의 [가접수 저장]을 누르면 여기에 보관됩니다.</p>
          ) : (
            <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-1">
              {drafts.map((o) => {
                const on = o.id === editingId;
                return (
                  <div key={o.id} onClick={() => { if (!busy) void loadOrder(o); }} data-testid={`card-draft-${o.id}`}
                    className={`relative text-left rounded-lg border transition-all duration-200 ${on ? "border-[hsl(var(--sector-3))] bg-[hsl(36_60%_96%)] shadow-[inset_3px_0_0_hsl(var(--sector-3))]" : "border-[hsl(var(--card-border))] bg-card hover:border-[hsl(var(--sector-3)/.45)]"}`}>
                    <button type="button" className="k99-draft-open" disabled={busy} aria-label={`${o.customerName} 가접수 편집`} data-testid={`button-open-draft-${o.id}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="num text-[12px] font-semibold text-[hsl(var(--sector-3))]">{manualTagHeaderLabel(o) ?? o.number}</span>
                      {on && <span className="text-[11px] px-1.5 rounded bg-[hsl(var(--sector-3))] text-[hsl(42_40%_96%)] font-semibold">편집 중</span>}
                      <span className="num text-[11.5px] text-muted-foreground ml-auto">{fmtDate(o.createdAt)}</span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-[14.5px] font-semibold">{o.customerName}</span>
                      <span className="num text-[12px] text-muted-foreground">{last4(o.customerPhone)}</span>
                      <span className="num font-semibold text-[13px] ml-auto">{won(o.total)}</span>
                    </div>
                    {o.manualTag ? <ManualTagItems order={o} /> : <div className="text-[12px] text-muted-foreground truncate mt-0.5">{o.items.map((i) => `${i.name}${i.quantity > 1 ? `×${i.quantity}` : ""}`).join(", ")}</div>}
                    <div className="flex items-center gap-3 mt-1.5 text-[12px]">
                      <span className="text-muted-foreground">{PAY_LABEL[o.paymentMethod]}</span>
                      <span className={`ml-auto inline-flex items-center gap-1 ${o.photos.length ? "text-[hsl(var(--sector-2))]" : "text-muted-foreground"}`}><Images className="w-3.5 h-3.5" /><span className="num">{o.photos.length}</span></span>
                    </div>
                    {o.photos.length > 0 && (
                      <div className="flex gap-1 mt-2">
                        {o.photos.slice(0, 5).map((p) => <img key={p.id} src={p.url} alt="" className="w-9 h-9 rounded object-cover border" />)}
                        {o.photos.length > 5 && <span className="w-9 h-9 rounded bg-muted grid place-items-center num text-[11px]">+{o.photos.length - 5}</span>}
                      </div>
                    )}
                    </button>
                    <button type="button" disabled={busy} className="absolute right-2 top-2 rounded-md bg-red-50 text-red-800 border-red-800 p-2" aria-label={`${o.customerName} 가접수 삭제`} data-testid={`button-delete-draft-${o.id}`} onClick={e => { e.stopPropagation(); setIntakeAction({ kind: "delete-draft", order: o }); }}><Trash2 className="w-5 h-5" /></button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        </div>

        {/* 가운데: 주문내역 */}
        <Sector n={2} title="주문 내역" hint={`${items.length}종 · ${qty}점`}>
          <div className="ki-panel" data-on={mode === "general"} onClickCapture={showPriceClick} onInputCapture={showPriceInput} onFocusCapture={() => setMode("general")} data-testid="panel-general">
            <div className="flex items-center gap-2 flex-wrap">
              <Shirt className="w-5 h-5 text-[hsl(var(--sector-2))]" />
              <h3 className="text-[16px] font-semibold">일반 세탁물</h3>
              <span className="text-[12px] text-muted-foreground">품목별 수량을 포함해 계산</span>
              <button type="button" className="ki-add ml-auto" onClick={() => { setMode("general"); setPickerOpen(true); }} data-testid="button-open-picker"><Shirt aria-hidden="true" className="w-4 h-4 shrink-0 text-blue-900" />세탁물 품목 추가</button>
            </div>
            <div className="@container rounded-md border divide-y bg-card">
              {items.length === 0 ? (
                <div className="p-6 text-center text-[13px] text-muted-foreground">추가한 품목이 여기에 쌓입니다. 행을 눌러 선택한 뒤 아래 도구로 복제·삭제합니다.</div>
              ) : items.map((i, n) => (
                <div key={i.id} onClick={() => setSelItem(i.id)} className={`p-2.5 grid grid-cols-[18px_minmax(0,1fr)_minmax(84px,1.3fr)] @min-[360px]:grid-cols-[18px_minmax(120px,1fr)_60px_92px] gap-2 items-start cursor-pointer transition-colors ${selItem === i.id ? "bg-[hsl(168_30%_93%)] shadow-[inset_3px_0_0_hsl(var(--sector-2))]" : "hover:bg-[hsl(40_30%_97%)]"}`} data-testid={`row-item-${i.id}`}>
                  <span className="num text-[11.5px] text-muted-foreground pt-1.5">{n + 1}</span>
                  <div className="col-span-2 @min-[360px]:col-span-1 min-w-0 space-y-1">
                    <input className="w-full bg-transparent text-[14px] font-medium outline-none border-b border-transparent focus:border-[hsl(var(--ring))]" value={i.name} onChange={(e) => patch(i.id, { name: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && !isKoreanComposition(e)) e.preventDefault(); }} data-testid={`input-name-${i.id}`} />
                    <ManualTagNumbers order={editing} item={i} />
                    <input className="w-full bg-transparent text-[12px] outline-none text-[hsl(30_60%_30%)] placeholder:text-muted-foreground/70" placeholder="브랜드 · 소재 · 상태 기록" value={i.note} onChange={(e) => patch(i.id, { note: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && !isKoreanComposition(e)) e.preventDefault(); }} />
                    <div className="flex items-center gap-1 flex-wrap text-[11.5px] text-muted-foreground">
                      <span>{i.category}</span>
                      {(["general", "premium"] as Cls[]).map((c) => (
                        <button type="button" key={c} onClick={(e) => { e.stopPropagation(); patch(i.id, { amountClass: c }); }} className={`px-1.5 rounded border ${clsOf(i) === c ? (c === "premium" ? "bg-[hsl(var(--sector-3))] text-[hsl(42_40%_96%)] border-transparent" : "bg-[hsl(var(--sector-2))] text-[hsl(42_40%_96%)] border-transparent") : "bg-card"}`} data-testid={`chip-class-${c}-${i.id}`}>{CLS_LABEL[c]}</button>
                      ))}
                      {(i.material || i.color) && <span className="ml-1">{[i.material, i.color].filter(Boolean).join(" · ")}</span>}
                    </div>
                  </div>
                  <label className="col-start-2 @min-[360px]:col-start-auto block"><span className="block text-[11px] text-muted-foreground">수량</span>
                    <input type="number" min={1} max={999} className="field num !h-9 !px-1.5 text-right" value={i.quantity} onChange={(e) => patch(i.id, { quantity: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} data-testid={`input-qty-${i.id}`} /></label>
                  <label className="block"><span className="block text-[11px] text-muted-foreground">단가</span>
                    <input className="field num !h-9 !px-1.5 text-right" inputMode="numeric" value={i.price} onChange={(e) => patch(i.id, { price: Math.min(10000000, Number(e.target.value.replace(/\D/g, "")) || 0) })} data-testid={`input-price-${i.id}`} /></label>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button type="button" className="chip inline-flex items-center justify-center gap-1" disabled={!sel} onClick={() => sel && setItems((s) => [...s, { ...sel, id: uid() }])} data-testid="button-dup-item"><CopyIcon className="w-3.5 h-3.5" />선택 복제</button>
              <button type="button" className="chip inline-flex items-center justify-center gap-1" disabled={busy || !sel} onClick={() => sel && setIntakeAction({ kind: "remove", id: sel.id })} data-testid="button-remove-item"><X className="w-3.5 h-3.5" />선택 삭제</button>
              <button type="button" className="chip inline-flex items-center justify-center gap-1" disabled={busy || !items.length} onClick={() => setIntakeAction({ kind: "clear" })} data-testid="button-clear-items"><Trash2 className="w-3.5 h-3.5" />전체 비우기</button>
            </div>
          </div>

          <div className="ki-panel" data-on={mode === "free"} onClickCapture={showPriceClick} onInputCapture={showPriceInput} onFocusCapture={() => setMode("free")} data-testid="panel-free">
            <div className="flex items-center gap-2">
              <PenLine className="w-5 h-5 text-[hsl(var(--sector-3))]" />
              <h3 className="text-[16px] font-semibold">기타 (자유 기재)</h3>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_110px_64px] gap-1.5">
              <input className="field" placeholder="세탁물 품목명을 적으세요" value={free.name}
                onChange={(e) => { const name = e.target.value; setFree(old => ({ ...old, name })); }}
                onCompositionStart={() => { freeComposing.current = true; }}
                onCompositionEnd={e => { freeComposing.current = false; freeCompositionEndedAt.current = Date.now(); const name = e.currentTarget.value; setFree(old => ({ ...old, name })); }}
                onKeyDown={(e) => { if (e.key === "Enter" && !freeComposing.current && !composingKey(e) && Date.now() - freeCompositionEndedAt.current >= 80) e.preventDefault(); }}
                data-testid="input-free-name" />
              <input className="field num" placeholder="금액" inputMode="numeric" value={free.price} onChange={(e) => setFree({ ...free, price: e.target.value.replace(/\D/g, "") })} data-testid="input-free-price" />
              <input className="field num" placeholder="수량" inputMode="numeric" value={free.qty} onChange={(e) => setFree({ ...free, qty: e.target.value.replace(/\D/g, "") })} data-testid="input-free-qty" />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="label mr-1">합계 분류</span>
              {(["general", "premium"] as Cls[]).map((c) => <button type="button" key={c} className="chip" data-on={free.cls === c} onClick={() => setFree({ ...free, cls: c })} data-testid={`chip-free-${c}`}>{CLS_LABEL[c]}</button>)}
            </div>
            <button type="button" className="ki-add ki-add-wide" onClick={addFree} data-testid="button-add-free"><PenLine aria-hidden="true" className="w-4 h-4 shrink-0 text-violet-900" />자유 품목 추가</button>
          </div>
          <button type="button" className="ki-tool ki-tool-ok" disabled={busy} onClick={() => capture()} data-testid="button-capture"><Camera className="w-[18px] h-[18px]" />사진 촬영</button>
          <div className="ki-panel" data-on={mode === "sneakers"} onClickCapture={showPriceClick} onInputCapture={showPriceInput} onFocusCapture={() => { setMode("sneakers"); if (!displayProgramRef.current) { setDisplayVideo(null); setDisplayPricing(true); } }} data-testid="panel-sneakers">
            <div className="flex items-center gap-2">
              <Footprints className="w-5 h-5 text-[hsl(var(--sector-1))]" />
              <h3 className="text-[16px] font-semibold">운동화 세탁</h3>
              <span className="text-[12px] text-muted-foreground">종류 선택 · 수량은 추가 후 변경</span>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
              <select className="field" value={shoe.id} onChange={(e) => setShoe({ ...shoe, id: e.target.value })} data-testid="select-shoe-kind">
                <option value="">운동화 종류 선택</option>
                {shoeCatalog.map((c) => <option key={c.id} value={c.id}>{c.name} · {won(c.price)}</option>)}
              </select>
              <button type="button" className="ki-add !h-[38px]" onClick={addShoe} data-testid="button-add-shoe"><Footprints aria-hidden="true" className="w-4 h-4 shrink-0 text-emerald-900" />추가</button>
              {shoeCatalog.length === 0 && <p className="col-span-2 text-[12px] text-muted-foreground">시험 카탈로그에 운동화 종류가 없습니다. 기타 자유 기재로 추가하세요.</p>}
            </div>
          </div>
          <p className="text-[11.5px] text-muted-foreground">품목·단가는 V3 시험 카탈로그 값이며 실제 매장 가격표가 아닙니다. 자유 품목은 일반/프리미엄을 직접 선택해야 추가됩니다.</p>
        </Sector>

        {/* 오른쪽: 영상 + 합계/결제/도구 */}
        <div className="ki-right flex flex-col gap-4 min-w-0">
          <section className="sector ki-video-compact p-4 pl-5 flex flex-col gap-2.5 rise" style={{ ...sec(1), animationDelay: "120ms" }} data-testid="bar-display">
            <div className="flex items-center gap-2">
              <Clapperboard className="w-4 h-4 text-primary" />
              <h2 className="text-[15px] font-semibold">영상</h2>
              <span className="text-[11.5px] text-muted-foreground ml-auto">고객화면에서 재생</span>
            </div>
            <div className="ki-video-grid grid grid-cols-3 gap-1">
              {videoList.map((v) => {
                const s = videoSource(ws.settings, v.key, monitorVideos.data);
                const on = displayVideo?.key === v.key;
                return (
                  <button key={v.key} type="button" className="chip !h-auto min-h-9 py-1.5 inline-flex flex-col items-center justify-center leading-tight" title={v.label} aria-label={v.label} data-on={on} onClick={() => playVideo(v.key, v.label)} data-testid={`button-video-${v.key}`}>
                    <span>{v.label}</span>
                    {!s.raw ? <span className="text-[10.5px] opacity-60">미설정</span> : !s.url ? <span className="text-[10.5px] text-destructive">주소 오류</span> : s.fallback ? <span className="text-[10.5px] opacity-60">기존 영상</span> : null}
                  </button>
                );
              })}
              <button type="button" className="chip ki-chip-ok inline-flex items-center justify-center gap-1.5" onClick={showPriceGuide} title="고객 화면 열기" data-testid="button-open-display"><MonitorUp className="w-4 h-4" />고객 화면</button>
            </div>
            {displayVideo && <button type="button" className="chip" onClick={() => setDisplayVideo(null)} data-testid="button-video-stop">대기 홍보로 전환</button>}
          </section>

          <Sector n={3} title="합계 · 결제" hint={editing ? `수정 중 ${manualTagHeaderLabel(editing) ?? editing.number}${dirty ? " · 미저장" : ""}` : dirty ? "새 접수 · 미저장" : "새 접수"}>
            <div className="ki-total">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[12px] opacity-80">예상 금액 · {qty}점</span>
                <span className="text-[12px] opacity-80 truncate">{customer?.name ?? newCustomerInput?.name ?? "고객 미선택"}</span>
              </div>
              <div className="num text-[30px] font-semibold leading-tight" data-testid="text-total">{quoteComplete ? won(total) : "금액 입력 중"}</div>
              {quoteItems.length > items.length && <p className="text-xs mt-1">추가 전 품목을 포함한 예상 금액입니다. 자유 품목은 추가 후 접수를 완료하세요.</p>}
              {quoteComplete && pricing.discountAmount > 0 && <p className="mt-1 text-sm" data-testid="text-discount">할인 전 {won(pricing.subtotal)} · {pricing.discountRate}% 정책 할인 −{won(pricing.discountAmount)}</p>}
              <div className="grid grid-cols-2 gap-2 mt-2 pt-2 border-t border-white/15 text-[12px]">
                <div><div className="opacity-75">일반 세탁</div><div className="num text-[15px] font-semibold" data-testid="text-general-total">{won(general)}</div></div>
                <div><div className="opacity-75">프리미엄 세탁</div><div className="num text-[15px] font-semibold" data-testid="text-premium-total">{won(premium)}</div></div>
              </div>
              <span className="sr-only" data-testid="text-expected-total">{quoteComplete ? won(total) : "금액 입력 중"}</span>
            </div>

            <div>
              <div className="label mb-1.5">결제 구분</div>
              <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="결제 구분">
                <button type="button" role="radio" aria-checked={prepaid} className="ki-seg ki-seg-prepaid-green" data-on={prepaid} onClick={() => { if (!prepaid) setPay("card"); }} data-testid="button-pay-prepaid">선불</button>
                <button type="button" role="radio" aria-checked={!prepaid} className="ki-seg ki-seg-postpaid-blue" data-on={!prepaid} onClick={() => setPay("unpaid")} data-testid="button-pay-postpaid">후불 · {payLabel("unpaid")}</button>
              </div>
              {/* 하단 보조 3열(1줄): 세로 높이를 줄여 위 [선불]/[후불·미수]와 위계 역전 */}
              <div className="grid grid-cols-3 gap-1.5 mt-1.5 [&>button]:!h-10 [&>button]:!min-h-10 [&>button]:!whitespace-normal [&>button]:!px-1.5 [&>button]:!py-1 [&>button]:!text-[12px] [&>button]:!leading-tight [&>button>svg]:shrink-0" data-testid="intake-priority-actions">
                <button type="button" className="ki-tool ki-tool-brass" onClick={() => { if (guard()) setSendOpen(true); }} data-testid="button-send-receipt"><Send aria-hidden="true" className="w-3.5 h-3.5" />접수증 보내기</button>
                <Act icon={Ticket} label="정액권" on={pay === "voucher"} onClick={() => setPay("voucher")} testid="button-pay-voucher" />
                <button type="button" className="ki-tool" disabled={!customer} onClick={() => { pickupDrafts.set("pickupEstimate", pickupTemplate.text, pickupTemplate.text); setPickupText(pickupTemplate.text); }} data-testid="button-send-pickup"><MessageSquareText className="w-3.5 h-3.5" />수거 세탁비 견적 안내</button>
              </div>
              {pay === "voucher" && customer && quoteComplete && (
                <p className={`text-[12px] mt-1.5 ${voucherAvailable < total ? "text-destructive" : "text-muted-foreground"}`} data-testid="text-voucher-draft-payment">
                  정액권 잔액 {won(customer.balance)} · {editing?.voucherDraftPaid
                    ? `가접수 사용 완료 ${won(voucherAlreadyUsed)}. 품목 변경 시 차액만 정산하며 접수 완료 때 중복 차감하지 않습니다.`
                    : "‘정액권 사용’을 누르면 차감 후에도 가접수로 유지되어 촬영을 계속할 수 있습니다. 일반 가접수 저장만으로는 차감하지 않습니다."}
                </p>
              )}
            </div>

            {/* 중단 가로 2열: 왼쪽 [가접수 저장](노랑) / 오른쪽 [접수 완료](파랑) */}
            <div className="grid grid-cols-2 gap-1.5" data-testid="intake-mid-actions">
              <button type="button" className="ki-big ki-btn-draft-yellow" disabled={busy} onClick={() => submit("draft")} data-testid="button-save-draft"><Save className="w-5 h-5" />{editing ? "가접수 수정" : "가접수 저장"}</button>
              <button type="button" className="ki-big ki-big-primary ki-btn-received-blue" disabled={busy} onClick={() => submit("received")} title="사진 촬영·태그 발행 없이 바로 세탁 검수 고객 카드를 생성합니다." data-testid="button-submit-received"><CheckCircle2 className="w-5 h-5" />{busy ? "저장 중" : "접수 완료"}</button>
            </div>

            {/* 최하단 가로 전폭 대형: [태그 발행](빨강, 최우선 시인성) */}
            <div data-testid="intake-tag-primary-action">
              {ws.settings.laundryTagMode === "number" ? (
                <button type="button" className="ki-big ki-btn-tag-red w-full" disabled={busy} onClick={tagDoc} title="번호 택 순번(1~10,000 · 하이픈 없음 · 미출력) 확인" data-testid="button-number-tag"><Hash className="w-6 h-6" />번호 택</button>
              ) : (
                <button type="button" className="ki-big ki-btn-tag-red w-full" disabled={busy} onClick={tagDoc} title="품목 선택 후 30mm 세로 태그 발행 · 전체 발행 완료 시 자동 접수 완료 및 세탁 검수 이관" data-testid="button-tag-preview"><Tag className="w-6 h-6" />태그 발행</button>
              )}
            </div>

            <div className="ki-well space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold">정액권</span>
                <span className="num text-[12.5px] text-muted-foreground ml-auto">잔액 {customer ? won(customer.balance) : "-"}</span>
              </div>
              <p className="text-[11.5px] font-medium">충전 구매액 선택</p>
              <div className="grid grid-cols-2 gap-1.5">
                {([100000, 200000] as const).map(amount => <button key={amount} type="button" className="chip !h-10" aria-pressed={voucherCharge === amount} data-on={voucherCharge === amount} disabled={adjust.isPending || busy} onClick={() => setVoucherCharge(amount)} data-testid={`button-voucher-option-${amount}`}>{amount === 100000 ? "10만 원" : "20만 원"}</button>)}
              </div>
              <p className="text-[11.5px] text-muted-foreground leading-relaxed" data-testid="text-voucher-credit-preview">{voucherPaid > 0
                ? `충전 입금 ${won(voucherPaid)} → 적립 ${won(voucherCreditPreview)}${voucherCreditPreview > voucherPaid ? ` (혜택 ${won(voucherCreditPreview - voucherPaid)})` : ""}`
                : "충전: 10만 원 → 11만 원 / 20만 원 → 23만 원 적립"}</p>
              <div className="grid grid-cols-3 gap-1.5">
                <button type="button" className="chip inline-flex items-center justify-center gap-1" disabled={adjust.isPending} onClick={() => voucher(1)} data-testid="button-voucher-charge"><Wallet className="w-3.5 h-3.5" />충전</button>
                <button type="button" className="chip inline-flex items-center justify-center gap-1" disabled={busy || !items.length} onClick={useVoucherForIntake} data-testid="button-voucher-intake-use"><WalletCards className="w-3.5 h-3.5" />정액권 사용</button>
                <button type="button" className="chip inline-flex items-center justify-center gap-1" disabled={adjust.isPending || pay === "voucher" || quoteItems.length > 0 || !!free.price.trim()} title="현재 접수와 무관한 별도 차감입니다. 접수 세탁비는 정액권 사용 버튼으로 처리하세요." onClick={() => voucher(-1)} data-testid="button-voucher-deduct">별도 차감</button>
                <button type="button" className="chip" onClick={() => { if (!customer) { toast({ variant: "destructive", title: "고객을 먼저 선택하세요" }); return; } setBalanceOpen(true); }} data-testid="button-voucher-balance">잔액 확인</button>
              </div>
              <label className="block text-[11.5px]">사용 금액 · Enter로 사용
                <input className="field num mt-1" placeholder="별도 차감 금액 (접수 외)" inputMode="numeric" aria-label="정액권 별도 차감 금액" value={voucherAmt} disabled={adjust.isPending || busy || pay === "voucher" || quoteItems.length > 0 || !!free.price.trim()} onChange={e => setVoucherAmt(e.target.value.replace(/\D/g, ""))} onKeyDown={e => { if (e.key === "Enter" && !composingKey(e) && !e.repeat) { e.preventDefault(); voucher(-1); } }} data-testid="input-voucher-amount" />
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              {!!editing?.photos.length && <div className="rounded-md border p-2" data-testid="restored-draft-photos">
                <p className="text-xs mb-2">저장된 촬영 사진 {editing.photos.length}장 · 품목 연결 유지</p>
                <div className="flex gap-1 overflow-x-auto">{editing.photos.map(p => <a key={p.id} href={p.url} target="_blank" rel="noreferrer" title={editing.items.find(i => i.id === p.itemId)?.name ?? "촬영 사진"}>
                  <img src={p.url} alt="가접수 촬영 사진" className="h-12 w-12 max-w-none rounded object-cover border" />
                </a>)}</div>
              </div>}
            </div>
          </Sector>
        </div>
      </fieldset>

      <Dialog open={pickupText !== null} onOpenChange={v => { if (!v) setPickupText(null); }}>
        <DialogContent className="max-w-lg bg-card">
          <DialogTitle>{pickupTemplate.label}</DialogTitle>
          <DialogDescription>견적 문구 작성·복사 전용입니다. 문자·카카오 자동 발송은 연결되지 않았습니다.</DialogDescription>
          <textarea aria-label="방문 수거 견적 문구" className="field text-[13px]" rows={9} value={pickupBody} onChange={e => pickupDrafts.set("pickupEstimate", pickupTemplate.text, e.target.value)} data-testid="input-pickup-quote" />
          {!quoteComplete && <p role="alert" className="text-sm font-bold text-destructive">품목 금액을 입력한 뒤 견적을 복사해 주세요. 미입력 금액을 0원으로 안내하지 않습니다.</p>}
          {pickupPricingWarnings.length > 0 && <p role="alert" className="text-sm font-bold text-destructive">{pickupPricingWarnings.join(" ")} 저장 원문은 보존했습니다. 이 초안의 할인 조건·금액을 수정하면 복사할 수 있습니다.</p>}
          {hasMessagePlaceholders(pickupBody) && <p role="alert" className="text-xs text-destructive">남은 변수·입력란을 실제 내용으로 바꾼 뒤 복사하세요.</p>}
          <button type="button" className="ki-tool" disabled={!quoteComplete || pickupPricingWarnings.length > 0 || hasMessagePlaceholders(pickupBody) || !pickupBody.trim()} onClick={async () => {
            if (!quoteComplete || pickupPricingWarnings.length > 0 || hasMessagePlaceholders(pickupBody) || !pickupBody.trim()) return;
            try { await navigator.clipboard.writeText(pickupBody); toast({ title: "견적 문구를 복사했습니다", description: "문자·카카오 앱에 붙여넣어 직접 보내세요. 자동 발송되지 않았습니다." }); }
            catch { toast({ variant: "destructive", title: "복사하지 못했습니다", description: "문구를 직접 선택해 복사하세요." }); }
          }} data-testid="button-copy-pickup-quote">견적 문구 복사</button>
        </DialogContent>
      </Dialog>
      <Dialog open={sendOpen} onOpenChange={setSendOpen}>
        <DialogContent className="max-w-md bg-card">
          <DialogTitle className="text-[16px]">접수증 보내기</DialogTitle>
          <DialogDescription className="text-[12.5px]">접수증 보기에서 문서를 확인하고 문자·MMS 대화 준비 또는 카카오톡 열기·복사를 선택할 수 있습니다. 자동 전송하지 않습니다.</DialogDescription>
          <div className="grid gap-1.5">
            <button type="button" className="ki-tool" onClick={() => { receipt(); }} data-testid="button-receipt"><Eye aria-hidden="true" className="w-[18px] h-[18px]" />접수증 보기</button>
            <button type="button" className="ki-tool" onClick={() => { saveReceipt(); }} data-testid="button-receipt-save"><FilePlus2 className="w-[18px] h-[18px]" />접수증 파일 저장</button>
          </div>
          <div className="flex justify-end"><button type="button" className="chip" onClick={() => setSendOpen(false)} data-testid="button-send-close">닫기</button></div>
        </DialogContent>
      </Dialog>
      {customer && <VoucherCertificateDialog key={`certificate-${customer.id}`} customerId={customer.id} open={balanceOpen} onOpenChange={setBalanceOpen} />}

      <ManualTagDialog sheet={manualSheet} onClose={() => setManualSheet(null)} />
      {tagOrder && <SingleItemTagDialog key={tagOrder.id} initial={tagOrder} onClose={() => setTagOrder(null)}
        onUpdated={order => {
          setTagOrder(order); setItems(normItems(order.items));
          baseline.current = snapshot(customerId, normItems(order.items), pay, note, delivery);
        }}
        onComplete={order => {
          if (order.status !== "draft") {
            setTagOrder(null); setStudio(null); setSetupOpen(false); clearAll(); setLoc("/inspection");
            toast({ title: "접수 완료", description: "전체 수량 발행을 확인하고 같은 고객 카드로 세탁 검수에 이동했습니다." });
            return;
          }
          rememberAutoDraft(order); setEditingId(order.id);
          setTagOrder(null);
          const target = order.items.find(item => item.id === selItem) ?? order.items[0];
          if (target) setStudio({ itemId: target.id, material: target.material, color: target.color, kind: "intake" });
        }} />}
      <NewCustomerDialog open={newOpen} onOpenChange={setNewOpen} initial={query} busy={unavailable || createCustomer.isPending}
        onSubmit={(d) => {
          if (createCustomer.isPending) return;
          createCustomer.mutate({ data: d }, {
            onSuccess: (c) => { refresh(); setNewOpen(false); choose(c); toast({ title: "신규 고객 등록", description: `${c.name} · ${fmtPhone(c.phone)}` }); },
            onError: (e) => toast({ variant: "destructive", title: "등록 실패", description: `${errMsg(e)} · 입력 내용은 유지됩니다.` }),
          });
        }} />
      {customerLookupOpen && <CustomerIntakeLookupDialog customers={ws.customers} orders={ws.orders} unavailable={unavailable}
        onClose={() => setCustomerLookupOpen(false)} />}
      <PickerDialog key={`picker-${resetVersion}`} open={pickerOpen} onOpenChange={setPickerOpen} catalog={generalCatalog} onPick={(c, cls) => addItem(c.name, cls === "premium" ? c.premiumPrice ?? c.price : c.price, c.category, cls)} />
      <OrderView order={viewOrder} onClose={() => setViewOrder(null)} />
      <Dialog open={!!intakeAction} onOpenChange={v => { if (!v) setIntakeAction(null); }}>
        <DialogContent className="bg-card">
          <DialogTitle>{intakeAction?.kind === "draft" ? "다른 가접수 열기" : intakeAction?.kind === "delete-draft" ? "가접수 삭제" : intakeAction?.kind === "remove" ? "선택 품목 삭제" : "전체 품목 비우기"}</DialogTitle>
          <DialogDescription>{intakeAction?.kind === "draft"
            ? "현재 미저장 변경을 버리고 선택한 가접수를 불러올까요? 저장된 가접수와 사진은 지우지 않습니다."
            : intakeAction?.kind === "delete-draft"
              ? `${intakeAction.order.customerName} 고객 가접수를 삭제보관함으로 옮길까요? 사진·장부·정액권은 삭제하지 않습니다.`
              : intakeAction?.kind === "clear"
                ? "현재 편집 목록과 합계를 비울까요? 저장된 가접수와 사진은 즉시 삭제하지 않습니다. 가접수 자체를 보관함으로 옮기려면 카드의 휴지통을 이용하세요."
                : "확인하면 현재 접수 목록과 합계에서 제외됩니다. 저장된 접수에는 가접수 저장 또는 접수 완료 시 반영됩니다."}</DialogDescription>
          <div className="flex justify-end gap-2">
            <button type="button" className="chip" onClick={() => setIntakeAction(null)} data-testid="button-intake-action-cancel">취소</button>
            <button type="button" className="chip" disabled={busy} onClick={confirmIntakeAction} data-testid="button-intake-action-confirm">확인</button>
          </div>
        </DialogContent>
      </Dialog>
      {receiptPreview && <ReceiptDialog key={receiptPreview.number} order={receiptPreview} settings={ws.settings} onClose={() => setReceiptPreview(null)} />}
      <CaptureSetupDialog order={editing} open={setupOpen} onOpenChange={setSetupOpen} onStart={startStudio} selectedItemId={selItem} footKey={ws.settings.footswitchKey} busy={unavailable || updateOrder.isPending} />
      {captureOrder && studio && <CaptureStudio order={captureOrder} initial={studio} footKey={ws.settings.footswitchKey} open={!!studio}
        onComplete={() => {
          setStudio(null); setSetupOpen(false); clearAll(); setLoc("/inspection");
          toast({ title: "접수 완료", description: "같은 접수를 확정하고 세탁 검수로 이동했습니다. 라벨을 다시 발행하거나 고객 카드를 추가 생성하지 않았습니다." });
        }} onClose={(target) => {
        const next = items.map(i => { const saved = captureOrder.items.find(x => x.id === i.id); return saved ? { ...i, material: saved.material, color: saved.color } : i; });
        setItems(next); baseline.current = snapshot(customerId, next, pay, note, delivery);
        setSelItem(target.itemId);
        setStudio(null);
      }} />}
    </div>
  );
}

function Stat({ k, v, testid }: { k: string; v: string; testid?: string }) {
  return (
    <div className="rounded bg-card border py-1.5">
      <div className="text-[10.5px] text-muted-foreground">{k}</div>
      <div className="num text-[12.5px] font-semibold" data-testid={testid}>{v}</div>
    </div>
  );
}

function PickerDialog({ open, onOpenChange, catalog, onPick }: { open: boolean; onOpenChange: (v: boolean) => void; catalog: Workspace["catalog"]; onPick: (c: Workspace["catalog"][number], cls: Cls) => void }) {
  const [cls, setCls] = useState<Cls>("general");
  const [selected, setSelected] = useState<{ id: string; cls: Cls }[]>([]);
  const saving = useRef(false);
  useEffect(() => { if (open) { setSelected([]); saving.current = false; } }, [open]);
  const save = () => {
    if (saving.current) return;
    saving.current = true;
    selected.forEach(s => { const c = catalog.find(c => c.id === s.id); if (c) onPick(c, s.cls); });
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-card">
        <DialogTitle className="text-[16px]">세탁물 품목 추가</DialogTitle>
        <DialogDescription className="text-[12px]">관리센터와 같은 가격표입니다. 일반·프리미엄을 선택하고 여러 품목을 누른 뒤 저장하면 선택 당시 분류의 단가로 각각 1점씩 추가됩니다. 기존 접수 금액은 바뀌지 않습니다.{selected.length > 0 && <b className="text-foreground"> {selected.length}개 선택</b>}</DialogDescription>
        <div className="flex items-center gap-1.5">
          <span className="label mr-1">합계 분류</span>
          {(["general", "premium"] as Cls[]).map((c) => <button type="button" key={c} className="chip" data-on={cls === c} onClick={() => setCls(c)} data-testid={`chip-picker-${c}`}>{CLS_LABEL[c]}</button>)}
        </div>
        <div className="max-h-[50vh] overflow-y-auto rounded-md border" data-testid="list-picker">
          {catalog.length === 0 ? <p className="p-4 text-[12.5px] text-muted-foreground text-center">시험 카탈로그에 품목이 없습니다. 기타 자유 기재를 이용하세요.</p> : catalogGroups(catalog).map(group => <section key={group.category}>
          <h3 className="sticky top-0 z-10 border-y bg-muted px-3 py-2 text-sm font-semibold">{group.category} <span className="text-xs font-normal text-muted-foreground">· {group.items.length}개</span></h3>
          <ul className="divide-y">{group.items.map((c) => {
            const picked = selected.find(s => s.id === c.id);
            return (
            <li key={c.id}>
              <button type="button" aria-pressed={!!picked} onClick={() => setSelected(s => s.some(x => x.id === c.id) ? s.filter(x => x.id !== c.id) : [...s, { id: c.id, cls }])} className={`w-full flex items-center gap-3 px-3 py-2.5 text-[13px] transition-colors ${picked ? "bg-primary/10 ring-1 ring-inset ring-primary text-primary" : "hover:bg-muted active:bg-[hsl(168_30%_92%)]"}`} data-testid={`button-pick-${c.id}`}>
                {picked ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <Shirt className="w-4 h-4 text-muted-foreground" />}
                <span className="font-medium">{c.name}</span>
                <span className="text-[11px] text-muted-foreground">{picked ? `${CLS_LABEL[picked.cls]} 선택` : c.category}</span>
                <span className="ml-auto num">{won((picked?.cls ?? cls) === "premium" ? c.premiumPrice ?? c.price : c.price)}</span>
              </button>
            </li>
          ); })}</ul></section>)}
        </div>
        <div className="flex justify-end"><button type="button" className="chip" onClick={save} data-testid="button-picker-save">저장</button></div>
      </DialogContent>
    </Dialog>
  );
}

function OrderView({ order, onClose }: { order: Order | null; onClose: () => void }) {
  const g = order ? order.items.filter((i) => clsOf(i) === "general").reduce((s, i) => s + i.price * i.quantity, 0) : 0;
  const p = order ? order.items.filter((i) => clsOf(i) === "premium").reduce((s, i) => s + i.price * i.quantity, 0) : 0;
  return (
    <Dialog open={!!order} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md bg-card">
        {order && <>
          <DialogTitle className="text-[16px] flex items-center gap-2"><Lock className="w-4 h-4" />{manualTagHeaderLabel(order) ?? order.number} · 읽기 전용</DialogTitle>
          <DialogDescription className="text-[12px]">{STATUS_LABEL[order.status]} 상태의 주문은 접수 화면에서 편집하지 않습니다.</DialogDescription>
          <div className="text-[13px]"><b>{order.customerName}</b> <span className="num text-muted-foreground">{fmtPhone(order.customerPhone)}</span> · <span className="num">{fmtDate(order.createdAt)}</span></div>
          <ul className="rounded-md border divide-y text-[12.5px] max-h-[40vh] overflow-auto">
            {order.items.map((i) => (
              <li key={i.id} className="px-3 py-2 flex items-center gap-2">
                <span className={`flex-1 min-w-0 ${order.manualTag ? "break-words" : "truncate"}`}>{i.name}<ManualTagNumbers order={order} item={i} />{i.note && <span className="text-muted-foreground"> · {i.note}</span>}</span>
                <span className="text-[10.5px] text-muted-foreground">{CLS_LABEL[clsOf(i)]}</span>
                <span className="num">×{i.quantity}</span>
                <span className="num w-20 text-right">{won(i.price * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <div className="text-[12.5px] num flex gap-3"><span>일반 {won(g)}</span><span>프리미엄 {won(p)}</span><span className="ml-auto font-semibold">합계 {won(order.total)}</span></div>
          <div className="text-[12px] text-muted-foreground">결제 {order.historyImport ? `${order.historyImport.paymentKnown ? PAY_LABEL[order.paymentMethod] : "정보 없음"} · 조회용·정산 제외` : PAY_LABEL[order.paymentMethod]}{order.note && ` · 메모 ${order.note}`}</div>
          <div className="flex justify-end"><button type="button" className="chip" onClick={onClose} data-testid="button-close-view">닫기</button></div>
        </>}
      </DialogContent>
    </Dialog>
  );
}

function NewCustomerDialog({ open, onOpenChange, initial, busy, onSubmit }: { open: boolean; onOpenChange: (v: boolean) => void; initial: string; busy: boolean; onSubmit: (d: { name: string; phone: string; note: string; address: string }) => void }) {
  const [f, setF] = useState({ name: "", phone: "", note: "", address: "" });
  const [err, setErr] = useState("");
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) { const d = /\d/.test(initial); setF({ name: d ? "" : initial, phone: d ? initial : "", note: "", address: "" }); setErr(""); }
    wasOpen.current = open;
  }, [open, initial]);
  const go = () => {
    const phone = f.phone.replace(/[^\d-]/g, "");
    if (!f.name.trim()) return setErr("이름을 입력하세요.");
    if (phone.replace(/\D/g, "").length < 8) return setErr("전화번호를 8자리 이상 입력하세요.");
    onSubmit({ name: f.name.trim(), phone, note: f.note.trim(), address: f.address.trim() });
  };
  const noEnter = (e: KeyboardEvent) => { if (e.key === "Enter") e.preventDefault(); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-card">
        <DialogTitle className="text-[16px]">신규 고객 등록</DialogTitle>
        <DialogDescription className="text-[12px]">이름과 휴대폰 번호는 필수입니다.</DialogDescription>
        <label className="label">이름</label>
        <input className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} onKeyDown={noEnter} data-testid="input-new-name" />
        <label className="label">휴대폰</label>
        <input className="field num" placeholder="010-0000-0000" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} onKeyDown={noEnter} data-testid="input-new-phone" />
        <label className="label">주소</label>
        <input className="field" value={f.address} maxLength={500} onChange={(e) => setF({ ...f, address: e.target.value })} onKeyDown={noEnter} data-testid="input-new-address" />
        <label className="label">고객 특이사항</label>
        <textarea className="field" rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} data-testid="input-new-note" />
        {err && <p className="text-[12px] text-destructive">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="chip" onClick={() => onOpenChange(false)}>취소</button>
          <button type="button" onClick={go} disabled={busy} className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-[13px] disabled:opacity-50 active:scale-[.97] transition-transform" data-testid="button-create-customer">{busy ? "등록 중" : "등록"}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
