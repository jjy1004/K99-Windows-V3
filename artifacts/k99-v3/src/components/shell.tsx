import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getWorkspace, getGetWorkspaceQueryKey, useSaveSettings, type Workspace } from "@workspace/api-client-react";
import { Link, useLocation } from "wouter";
import { Sparkles, Calculator, NotebookPen, ClipboardList, ScanSearch, LayoutGrid, Settings2, ExternalLink, PackageCheck, CircleHelp, History } from "lucide-react";
import { useWorkspace } from "@/hooks/use-k99";
import { useToast } from "@/hooks/use-toast";
import { errMsg, safeHttps } from "@/lib/k99";
import { ToastAction } from "@/components/ui/toast";
import { MAIN_TABS, isActiveMainTab } from "@/lib/navigation";
import { AutoTagDelivery } from "@/components/auto-tag-delivery";
import { VideoLibraryButton } from "@/components/video-library-button";
import { LaundryDiaryButton } from "@/components/laundry-diary-button";
import { DEFAULT_PRICING_URL, prescriptionLink, pricingLink } from "@/lib/ecosystem-links";
import { closeCustomerProgram, openCustomerProgram, syncCustomerProgramPricing } from "@/lib/customer-display";
import { createInitialLuxuryPricingState, type LuxuryPricingState } from "@/lib/luxury-pricing";
import { SocialShortcuts } from "@/components/social-shortcuts";
import { ContactVcfButton } from "@/components/contact-vcf-button";
import { LocalUpdateButton } from "@/components/local-update-button";
import { OwnerPricingWindow } from "@/components/owner-pricing-window";
import { SetupWizardBanner } from "@/setup-wizard";

const NAV_ICONS = { intake: ClipboardList, inspection: ScanSearch, delivery: PackageCheck, recentDelivery: History, management: LayoutGrid, help: CircleHelp, settings: Settings2 };

export function Shell({ children }: { children: ReactNode }) {
  const [loc, setLoc] = useLocation();
  const { data } = useWorkspace();
  const { toast } = useToast();
  const s = data?.settings;
  const saveSettings = useSaveSettings(), queryClient = useQueryClient();
  const pricingSaveLock = useRef(false);
  const [ownerPricing, setOwnerPricing] = useState<{
    url: string;
    title: string;
    focusSeq: number;
    customerOpened: boolean;
    pricingState: LuxuryPricingState;
  } | null>(null);
  const [wizardBannerSeq, setWizardBannerSeq] = useState(0);
  const openSetupWizardBanner = () => {
    if (loc === "/setup-wizard") setLoc("/");
    setWizardBannerSeq(n => n + 1);
  };
  const shellRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const navScrollRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const header = headerRef.current, nav = navScrollRef.current;
    if (!header || !nav) return;
    const syncNavigation = () => {
      shellRef.current?.style.setProperty("--k99-header-height", `${Math.ceil(header.getBoundingClientRect().height)}px`);
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active) return;
      const bounds = nav.getBoundingClientRect(), tab = active.getBoundingClientRect();
      const delta = tab.left < bounds.left + 16 ? tab.left - bounds.left - 16
        : tab.right > bounds.right - 16 ? tab.right - bounds.right + 16 : 0;
      if (delta) nav.scrollBy({ left: delta, behavior: "instant" });
    };
    syncNavigation();
    const observer = new ResizeObserver(syncNavigation);
    observer.observe(header);
    observer.observe(nav);
    window.addEventListener("resize", syncNavigation);
    return () => { observer.disconnect(); window.removeEventListener("resize", syncNavigation); };
  }, [loc]);
  const eco = [
    { label: "AI 세탁 처방", icon: Sparkles, url: prescriptionLink(s?.prescriptionUrl) },
    { label: "명품 세탁비 계산", icon: Calculator, url: pricingLink(s?.pricingUrl), customerDisplay: true },
  ];
  const intakeTools = [
    { label: "명품 세탁비 계산", sub: "계산기 열기", icon: Calculator, url: DEFAULT_PRICING_URL, customerDisplay: true, persistPricing: true },
    { label: "AI 세탁 처방", icon: Sparkles, url: prescriptionLink(s?.prescriptionUrl) },
    { label: "나의 세탁 일기", sub: "쓰기 · 보기", icon: NotebookPen, url: s?.diaryUrl },
  ];
  const openEco = (label: string, url?: string, customerDisplay = false) => {
    const safe = safeHttps(url);
    if (!url) {
      toast({
        title: `${label} 주소가 아직 설정되지 않았습니다`,
        description: "매장설정 > 생태계 링크에서 HTTPS 주소를 등록하면 새 창으로 열립니다.",
        action: <ToastAction altText="설정으로 이동" onClick={() => setLoc("/settings")}>설정 열기</ToastAction>,
      });
      return;
    }
    if (!safe) {
      toast({ variant: "destructive", title: "안전하지 않은 주소", description: "HTTPS 주소만 열 수 있습니다. 매장설정에서 주소를 확인하세요." });
      return;
    }
    if (customerDisplay) {
      // 1) 고객 측 보조 모니터에는 큰 화면으로 표시하고, 2) 점주 측(주 모니터)에는 직접 조작 가능한 적정 크기 창을 연다.
      const nextPricingState = ownerPricing?.pricingState ?? createInitialLuxuryPricingState();
      const customerOpened = openCustomerProgram(safe, label, s?.storeName ?? "K99", nextPricingState);
      setOwnerPricing((prev) => ({
        url: safe,
        title: label,
        focusSeq: (prev?.focusSeq ?? 0) + 1,
        customerOpened,
        pricingState: prev?.pricingState ?? nextPricingState,
      }));
      if (!customerOpened) {
        toast({
          title: "점주 조작창을 열었습니다 (고객창 팝업 확인 필요)",
          description: "고객 모니터 큰 화면이 팝업 차단으로 열리지 않았습니다. 브라우저 팝업을 허용한 뒤 점주창 상단의 '고객창 열기'를 눌러 주세요.",
        });
      }
      return;
    }
    window.open(safe, "_blank", "noopener,noreferrer");
  };
  const preview = data?.mode === "development-preview";
  const openIntakePricing = () => {
    openEco("명품 세탁비 산정", DEFAULT_PRICING_URL, true);
    if (s?.pricingUrl === DEFAULT_PRICING_URL || pricingSaveLock.current) return;
    pricingSaveLock.current = true;
    void (async () => {
      const latest = await getWorkspace();
      if (latest.settings.pricingUrl === DEFAULT_PRICING_URL) return;
      const saved = await saveSettings.mutateAsync({ data: { ...latest.settings, pricingUrl: DEFAULT_PRICING_URL } });
      queryClient.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? { ...old, settings: saved } : old);
    })().catch(error => toast({ variant: "destructive", title: "계산기 주소 저장 실패", description: errMsg(error) }))
      .finally(() => { pricingSaveLock.current = false; });
  };

  return (
    <div ref={shellRef} className="k99-shell min-h-[100dvh] flex flex-col">
      <AutoTagDelivery />
      <header ref={headerRef} className="bg-card border-b sticky top-0 z-30">
        {loc === "/" && <div className="max-w-[1600px] mx-auto px-4 py-1 flex justify-end" data-testid="bar-intake-update"><LocalUpdateButton /></div>}
        {loc !== "/" && <div className="max-w-[1600px] mx-auto px-4 min-h-12 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link href="/" className="flex min-w-0 max-w-full flex-wrap items-baseline gap-x-2 gap-y-1" data-testid="link-home">
            <span className="num font-semibold text-[17px] tracking-tight text-primary">K99</span>
            <span className="text-[15px] font-semibold break-words [overflow-wrap:anywhere]">{s?.storeName ?? "과천 명품 세탁"}</span>
            <span className="num text-[11px] text-muted-foreground">스마트 접수{data?.version ? ` ${data.version}` : ""}</span>
          </Link>
          <div className="ml-auto min-w-0 flex flex-wrap items-center gap-2">
            <ContactVcfButton compact />
            <button
              type="button"
              className="chip !h-11 !px-2.5 !text-sm font-bold shrink-0 inline-flex items-center justify-center gap-1"
              title="초기 설정 시작 배너를 아래에 다시 표시합니다 (기존 매장·고객 데이터 유지)"
              aria-label="초기 설정 도우미"
              onClick={openSetupWizardBanner}
              data-testid="button-header-setup-wizard"
            >
              <Sparkles className="size-5 shrink-0" aria-hidden />
              <span className="text-sm leading-[17px] text-center">초기 설정<br />도우미</span>
            </button>
            {data && (
              <div className="hidden md:flex items-center gap-3 text-[11px] text-muted-foreground num">
                <span>가접수 {data.summary.draftCount}</span>
                <span>완성 {data.summary.readyCount}</span>
              </div>
            )}
            {preview && (
              <span className="text-[10.5px] px-2 py-1 rounded border border-[hsl(var(--brass))] text-[hsl(30_60%_30%)] bg-accent whitespace-nowrap" data-testid="status-mode">
                시험 데이터 · 매장 DB 미연결
              </span>
            )}
          </div>
        </div>}
        <div className="k99-mainnav-row border-t border-border/60">
          <div ref={navScrollRef} className="max-w-[1600px] mx-auto px-4 overflow-x-auto">
            <nav aria-label="주요 화면" className="grid grid-cols-7 gap-2 min-w-[1240px] py-2">
              {MAIN_TABS.map((n) => {
                const on = isActiveMainTab(loc, n.href);
                const Icon = NAV_ICONS[n.id];
                return (
                  <Link
                    key={n.href}
                    href={n.href}
                    aria-current={on ? "page" : undefined}
                    data-testid={`link-nav-${n.href}`}
                    className={`relative flex items-center justify-center gap-2 h-14 w-full min-w-0 px-2 rounded-md border-2 text-[16px] font-bold leading-none whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${on ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card text-foreground hover:bg-muted hover:border-primary/60"}`}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span className="whitespace-nowrap">{n.label}</span>
                    <span className={`absolute left-3 right-3 bottom-0 h-[2px] bg-[hsl(var(--brass))] transition-transform origin-left ${on ? "scale-x-100" : "scale-x-0"}`} />
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>
      </header>
      {loc === "/" ? (
        <div className="ki-brandbar border-b" data-testid="bar-intake-brand">
          <div className="k99-intake-tools-row max-w-[1600px] mx-auto px-3 py-2 flex flex-nowrap items-center gap-1.5 overflow-x-auto">
            <div className="k99-intake-brand-title flex shrink-0 items-baseline gap-1.5 mr-auto min-w-0">
              <span className="num font-semibold text-[19px] tracking-tight text-primary">K99</span>
              <span className="text-[17px] font-semibold tracking-tight truncate">스마트 접수 시스템</span>
              <span className="hidden 2xl:inline text-[11px] text-muted-foreground whitespace-nowrap">{data?.version ? `${data.version} · ` : ""}{preview ? "시험 데이터 · 매장 DB 미연결" : s?.storeName}</span>
            </div>
            <div className="k99-intake-tools flex shrink-0 items-center gap-1.5">
              <ContactVcfButton compact />
              <button
                type="button"
                className="chip !h-11 !px-2.5 !text-sm font-bold shrink-0 inline-flex items-center justify-center gap-1"
                title="초기 설정 시작 배너를 아래에 다시 표시합니다 (기존 매장·고객 데이터 유지)"
                aria-label="초기 설정 도우미"
                onClick={openSetupWizardBanner}
                data-testid="button-header-setup-wizard"
              >
                <Sparkles className="size-5 shrink-0" aria-hidden />
                <span className="text-sm leading-[17px] text-center">초기 설정<br />도우미</span>
              </button>
              {intakeTools.map((e) => (
                e.label === "나의 세탁 일기" ? <LaundryDiaryButton key={e.label} className="ki-eco" prescriptionUrl={prescriptionLink(s?.prescriptionUrl)} externalUrl={s?.diaryUrl} /> :
                <button key={e.label} type="button" className="ki-eco" onClick={() => e.persistPricing ? openIntakePricing() : openEco(e.label, e.url, e.customerDisplay)} data-testid={`button-eco-${e.label}`}>
                  <e.icon className="w-[18px] h-[18px] shrink-0" />
                  <span className="flex flex-col items-start leading-tight">
                    <span className="text-[13.5px] font-semibold">{e.label}</span>
                    {e.sub && <span className="text-[11px] opacity-70">{safeHttps(e.url) ? e.sub : "주소 미설정"}</span>}
                  </span>
                  {safeHttps(e.url) && <ExternalLink className="w-3.5 h-3.5 opacity-50 ml-auto" />}
                </button>
              ))}
              <SocialShortcuts bandUrl={s?.bandUrl} intakeLabels />
            </div>
          </div>
        </div>
      ) : (
      <div className="k99-toolrow bg-sidebar text-sidebar-foreground border-b border-sidebar-border">
          <div className="max-w-[1600px] mx-auto px-4 min-h-12 flex items-center gap-1 overflow-x-auto">
            {eco.map((e) => (
              <button key={e.label} className="tool-btn" onClick={() => openEco(e.label, e.url, e.customerDisplay)} data-testid={`button-eco-${e.label}`}>
                <e.icon />
                {e.label}
                {safeHttps(e.url) ? <ExternalLink className="!w-3 !h-3 opacity-50" /> : <span className="text-[10px] opacity-50">미설정</span>}
              </button>
            ))}
            <LaundryDiaryButton className="tool-btn" prescriptionUrl={prescriptionLink(s?.prescriptionUrl)} externalUrl={s?.diaryUrl} />
            <VideoLibraryButton className="tool-btn" />
            <SocialShortcuts bandUrl={s?.bandUrl} />
            <div className="k99-toolrow-note ml-auto text-[11px] opacity-60 whitespace-nowrap pl-4">생태계 바로가기 · 외부 창</div>
          </div>
        </div>
      )}
      <main ref={mainRef} className="k99-shell-main flex-1 max-w-[1600px] w-full mx-auto px-4 py-4"
        onFocusCapture={(event) => {
          const input = event.target;
          if (!(input instanceof HTMLElement) || !input.matches('input,textarea,select,[contenteditable="true"]')) return;
          requestAnimationFrame(() => {
            if (document.activeElement !== input || !mainRef.current?.contains(input) || input.closest('[role="dialog"],[role="alertdialog"]')) return;
            const header = headerRef.current;
            if (header && input.getBoundingClientRect().top < header.getBoundingClientRect().bottom + 12)
              input.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
          });
        }}><SetupWizardBanner forceShowSeq={wizardBannerSeq} />{children}</main>
      {ownerPricing && (
        <OwnerPricingWindow
          url={ownerPricing.url}
          title={ownerPricing.title}
          storeName={s?.storeName ?? "K99"}
          focusSeq={ownerPricing.focusSeq}
          customerOpened={ownerPricing.customerOpened}
          pricingState={ownerPricing.pricingState}
          onChangePricing={(next) => {
            setOwnerPricing((prev) => (prev ? { ...prev, pricingState: next } : prev));
            syncCustomerProgramPricing(next);
          }}
          onReopenCustomer={() => {
            const ok = openCustomerProgram(ownerPricing.url, ownerPricing.title, s?.storeName ?? "K99", ownerPricing.pricingState);
            setOwnerPricing((prev) => (prev ? { ...prev, customerOpened: ok } : prev));
            if (!ok) {
              toast({ variant: "destructive", title: "고객창을 열지 못했습니다", description: "브라우저의 팝업 허용 설정을 확인해 주세요." });
            }
          }}
          onClose={() => {
            setOwnerPricing(null);
            closeCustomerProgram();
          }}
        />
      )}
    </div>
  );
}

export function PageTitle({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-4 rise">
      <div>
        <h1 className="text-[20px] font-semibold tracking-tight">{title}</h1>
        {sub && <p className="text-[12.5px] text-muted-foreground mt-0.5">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function LoadState({ error, onRetry }: { error?: boolean; onRetry?: () => void }) {
  if (error)
    return (
      <div className="sector p-10 text-center" style={{ ["--sec" as string]: "var(--destructive)" }}>
        <p className="font-semibold">작업 데이터를 불러오지 못했습니다</p>
        <p className="text-[12px] text-muted-foreground mt-1">서버 연결 상태를 확인하세요.</p>
        <button className="chip mt-4" onClick={onRetry} data-testid="button-retry">다시 시도</button>
      </div>
    );
  return (
    <div className="grid lg:grid-cols-3 gap-4">
      {[0, 1, 2].map((i) => (
        <div key={i} className="sector p-4 space-y-3">
          <div className="h-6 w-32 rounded bg-muted animate-pulse" />
          <div className="h-9 rounded bg-muted animate-pulse" />
          <div className="h-24 rounded bg-muted/70 animate-pulse" />
          <div className="h-14 rounded bg-muted/60 animate-pulse" />
        </div>
      ))}
    </div>
  );
}
