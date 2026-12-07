/** 운영 라우트에 등록하지 않는 합성 화면. 모든 업무 API를 차단한다. */
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type { FinanceFilterInput, FinanceReport } from "@workspace/api-client-react";
import { FinanceAnalysis } from "@/components/management/finance-analysis";
import { InsightDetail, SectionBar, SECTIONS, usePdf } from "@/components/management/finance-insights";
import { Toaster } from "@/components/ui/toaster";
import { createFinancePdf, downloadFinancePdf, type FinancePdfScope } from "./finance-pdf";

declare global {
  interface Window {
    __financeFixture: { state: unknown; report: FinanceReport; filter: FinanceFilterInput; reports: { voucher: FinanceReport; empty: FinanceReport } };
    __financeTest: {
      requests: FinanceFilterInput[]; blockedWrites: number; fail: boolean; lastFilter?: FinanceFilterInput; downloads: string[];
      create: typeof createFinancePdf; download: typeof downloadFinancePdf;
    };
  }
}
const fixture = window.__financeFixture, originalFetch = window.fetch.bind(window);
window.__financeTest = { requests: [], blockedWrites: 0, fail: false, downloads: [], create: createFinancePdf, download: downloadFinancePdf };
const originalClick = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function () {
  if (this.download.endsWith(".pdf")) window.__financeTest.downloads.push(this.download);
  originalClick.call(this);
};
window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.includes("/api/management/finance/query")) {
    const filter = JSON.parse(String(init?.body)) as FinanceFilterInput;
    window.__financeTest.requests.push(filter); window.__financeTest.lastFilter = filter;
    await new Promise(resolve => setTimeout(resolve, 120));
    if (window.__financeTest.fail) return new Response(JSON.stringify({ message: "가상 조회 실패 · 실제 서버 미접속" }), { status: 503 });
    const data = filter.period === "2038-02" ? fixture.reports.empty : filter.payment === "voucher" ? fixture.reports.voucher : fixture.report;
    return Response.json(data);
  }
  if (/\/api\//.test(url)) {
    window.__financeTest.blockedWrites++;
    throw new Error("격리 시험은 실제 업무 API를 호출하지 않습니다.");
  }
  return originalFetch(input, init);
};
function DetailPreview({ initial }: { initial: string }) {
  const [detail, setDetail] = useState(initial);
  const section = SECTIONS.find(s => s.details.some(d => d.k === detail))?.k ?? "sales";
  const pdf = usePdf(fixture.report, fixture.filter, false);
  return <section className="sector p-4 space-y-4">
    <SectionBar section={section} detail={detail} onDetail={setDetail} onHome={() => { location.search = ""; }} pdf={pdf} />
    <InsightDetail a={fixture.report.analysis!} section={section} detail={detail} label={fixture.filter.period} pdf={pdf} />
  </section>;
}
const detail = new URLSearchParams(location.search).get("detail");
createRoot(document.getElementById("fixture-root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <main className="mx-auto max-w-[1500px] p-4">
      <h1 className="mb-3 text-xl font-bold">정산·매출 분석 검증 화면 · 가상 자료 / 실제 고객 아님</h1>
      {detail ? <DetailPreview initial={detail} /> : <FinanceAnalysis orders={fixture.report.orders} onOpen={() => {}} />}
    </main><Toaster />
  </QueryClientProvider>,
);
