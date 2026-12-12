import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Coins,
  Crown,
  FileSpreadsheet,
  FolderOpen,
  MessageSquareText,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
  Users,
} from "lucide-react";
import { setupWizardApi } from "./api";
import type {
  LuxuryPricingCriteria,
  SetupStepDefinition,
  SetupStepProgress,
  V3HealthCheckResult,
  WizardCatalogItem,
  WizardCustomerSearchItem,
  WizardMessageTemplate,
} from "./types";

/* ==================== P3: 일반 세탁비 수정 ==================== */
export function StepP3GeneralPricing({ onCompleted }: { onCompleted: () => void }) {
  const [items, setItems] = useState<WizardCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<string>("전체");
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { price: string; premiumPrice: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await setupWizardApi.getCatalog();
      setItems(res.items);
      const nextDrafts: Record<string, { price: string; premiumPrice: string }> = {};
      for (const item of res.items) {
        nextDrafts[item.id] = { price: String(item.price), premiumPrice: String(item.premiumPrice) };
      }
      setDrafts(nextDrafts);
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : "요금표를 불러오지 못했습니다." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const categories = useMemo(() => {
    const set = new Set<string>(["자주 쓰는 품목", "전체"]);
    for (const item of items) set.add(item.category);
    return [...set];
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (category === "자주 쓰는 품목") {
        const popular = /와이셔츠|정장|바지|코트|패딩|운동화|니트|원피스|점퍼|이불/.test(item.name);
        if (!popular && !q) return false;
      } else if (category !== "전체" && item.category !== category) {
        return false;
      }
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.category.toLowerCase().includes(q);
    });
  }, [items, category, query]);

  const handleSaveItem = async (item: WizardCatalogItem) => {
    const draft = drafts[item.id];
    if (!draft) return;
    setSavingId(item.id);
    setFeedback(null);
    try {
      const res = await setupWizardApi.saveCatalogItem({
        id: item.id,
        name: item.name,
        category: item.category,
        price: Math.max(0, Math.floor(Number(draft.price) || 0)),
        premiumPrice: Math.max(0, Math.floor(Number(draft.premiumPrice) || 0)),
        expectedRevision: item.revision ?? 0,
      });
      setItems((prev) => prev.map((it) => (it.id === item.id ? res.item : it)));
      setDrafts((prev) => ({
        ...prev,
        [item.id]: { price: String(res.item.price), premiumPrice: String(res.item.premiumPrice) },
      }));
      setFeedback({ ok: true, text: res.message });
      onCompleted();
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : "요금 저장에 실패했습니다." });
      await load();
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border-2 border-blue-200 bg-blue-50/70 p-4 text-[15px] leading-relaxed text-slate-800 space-y-2">
        <p className="font-bold text-slate-900">우리 매장의 일반 · 프리미엄 세탁비를 확인하고 바꿀 품목만 수정하세요.</p>
        <p className="text-[14px] text-slate-700">
          수정하고 <strong>[이 품목 저장]</strong>을 누르면 즉시 K99 스마트 접수 V3 새 접수 요금표에 반영됩니다.
          이미 접수된 과거 내역이나 건드리지 않은 품목은 절대 바뀌지 않습니다.
        </p>
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-[14px] text-amber-950 space-y-1">
          <div className="font-extrabold">고령 점주님 추천 · 고객 가격 저항을 줄이는 단가 예시</div>
          <p>• <strong>기본 · 프리미엄 차이:</strong> 기본 세탁비가 <strong>4,000원</strong>이라면 추가/프리미엄은 <strong>+2,000원 수준(합계 6,000원)</strong>처럼 부담 없는 차이로 잡으시면 선택률이 높습니다.</p>
          <p>• <strong>3만 원 이상 끝자리 조정:</strong> 3만 원·4만 원을 넘을 때는 30,000원·40,000원 대신 <strong>29,000원 · 39,000원</strong>처럼 끝자리를 낮춰 적으시면 고객이 훨씬 합리적으로 느낍니다.</p>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border-2 p-3.5 text-[15px] font-bold ${
            feedback.ok
              ? "border-emerald-400 bg-emerald-50 text-emerald-950"
              : "border-amber-400 bg-amber-50 text-amber-950"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`min-h-[42px] rounded-lg border-2 px-3.5 text-[14.5px] font-bold transition ${
              category === cat
                ? "border-blue-700 bg-blue-700 text-white"
                : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
            }`}
          >
            {cat}
          </button>
        ))}
        <div className="relative ml-auto min-w-[200px] flex-1 sm:max-w-[260px]">
          <Search className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-slate-400" />
          <input
            type="text"
            data-korean-text="true"
            lang="ko"
            inputMode="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="품목 이름 검색 (예: 와이셔츠)"
            className="h-11 w-full rounded-lg border-2 border-slate-300 bg-white pl-10 pr-3 text-[15px]"
          />
        </div>
      </div>

      {loading ? (
        <div className="rounded-xl border p-6 text-center text-[15px] text-slate-600">
          세탁 요금표를 불러오는 중입니다...
        </div>
      ) : (
        <div className="max-h-[380px] space-y-2.5 overflow-y-auto pr-1">
          {filtered.slice(0, 30).map((item) => {
            const draft = drafts[item.id] ?? { price: String(item.price), premiumPrice: String(item.premiumPrice) };
            const dirty =
              String(item.price) !== draft.price || String(item.premiumPrice) !== draft.premiumPrice;
            return (
              <div
                key={item.id}
                className="grid items-center gap-2.5 rounded-xl border-2 border-slate-200 bg-white p-3 sm:grid-cols-[1.4fr_1fr_1fr_auto]"
              >
                <div>
                  <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[12px] font-bold text-slate-600">
                    {item.category}
                  </span>
                  <div className="mt-0.5 text-[16px] font-extrabold text-slate-900">{item.name}</div>
                </div>
                <label className="block">
                  <span className="text-[12.5px] font-bold text-slate-600">일반 요금 (원)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1000}
                    value={draft.price}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [item.id]: { ...draft, price: e.target.value },
                      }))
                    }
                    className="mt-1 h-11 w-full rounded-lg border-2 border-slate-300 px-3 text-right text-[16px] font-bold"
                  />
                </label>
                <label className="block">
                  <span className="text-[12.5px] font-bold text-slate-600">프리미엄 (원)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1000}
                    value={draft.premiumPrice}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [item.id]: { ...draft, premiumPrice: e.target.value },
                      }))
                    }
                    className="mt-1 h-11 w-full rounded-lg border-2 border-slate-300 px-3 text-right text-[16px] font-bold"
                  />
                </label>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  {dirty && (
                    <button
                      type="button"
                      onClick={() =>
                        setDrafts((prev) => ({
                          ...prev,
                          [item.id]: { price: String(item.price), premiumPrice: String(item.premiumPrice) },
                        }))
                      }
                      className="min-h-[44px] rounded-lg border-2 border-slate-300 bg-white px-3.5 text-[14px] font-bold text-slate-700 hover:bg-slate-50"
                    >
                      되돌리기
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingId === item.id || !dirty}
                    onClick={() => void handleSaveItem(item)}
                    className={`min-h-[44px] rounded-lg px-4 text-[14.5px] font-extrabold transition ${
                      dirty
                        ? "bg-blue-700 text-white hover:bg-blue-800"
                        : "border-2 border-slate-200 bg-slate-100 text-slate-400"
                    }`}
                  >
                    {savingId === item.id ? "저장 중..." : dirty ? "이 품목 저장" : "저장됨"}
                  </button>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <p className="rounded-xl border p-5 text-center text-[15px] text-slate-600">
              검색하신 품목이 없습니다.
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[14px] text-slate-700">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <Coins className="h-4 w-4 text-blue-700" />
          전체 등록 품목 {items.length}종 · 바꿀 요금이 없으시면 바로 [다음으로]를 누르세요.
        </span>
      </div>
    </div>
  );
}

/* ==================== P4: 명품 세탁비 계산 기준 수정 ==================== */
export function StepP4LuxuryPricing({ onCompleted }: { onCompleted: () => void }) {
  const [criteria, setCriteria] = useState<LuxuryPricingCriteria | null>(null);
  const [revision, setRevision] = useState(0);
  const [luxuryCatalog, setLuxuryCatalog] = useState<WizardCatalogItem[]>([]);
  const [allowV3Overwrite, setAllowV3Overwrite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await setupWizardApi.getLuxuryCriteria();
      setCriteria(res.criteria);
      setRevision(res.revision);
      setLuxuryCatalog(res.luxuryCatalog);
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : "명품 계산 기준을 불러오지 못했습니다." });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    if (!criteria) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await setupWizardApi.saveLuxuryCriteria({
        ...criteria,
        applyMode: allowV3Overwrite ? "confirm_overwrite" : "fill_empty_only",
        expectedRevision: revision,
      });
      setCriteria(res.criteria);
      setRevision(res.revision);
      setFeedback({ ok: true, text: res.message });
      onCompleted();
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : "저장에 실패했습니다." });
      await load();
    } finally {
      setSaving(false);
    }
  };

  if (!criteria) {
    return (
      <div className="rounded-xl border p-6 text-center text-[15px] text-slate-600">
        명품 세탁비 계산 기준을 불러오는 중입니다...
      </div>
    );
  }

  const specialSample = Math.round(criteria.baseLaundryPrice * (1 + criteria.specialCareRatioPercent / 100));
  const leatherSample = Math.round(criteria.baseLaundryPrice * (1 + criteria.leatherCareRatioPercent / 100));
  const clothingCareOn1M = Math.round(1000000 * ((criteria.clothingCareFeePercent ?? 3) / 100));
  const shoesCareOn1M = Math.round(1000000 * ((criteria.shoesCareFeePercent ?? 2) / 100));
  const tier1 = criteria.discountTiers[0] ?? { minTotal: 100000, percent: 10 };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border-2 border-amber-300 bg-amber-50/80 p-4 text-[15px] leading-relaxed text-slate-800 space-y-2">
        <p className="flex items-center gap-2 font-extrabold text-[16.5px] text-slate-900">
          <Crown className="h-5 w-5 text-amber-700" />
          명품 관리비(보험 성격) · 명품 세탁비 계산 기준 안내
        </p>
        <p className="text-[14.5px] text-slate-800">
          명품 관리비는 고가 의류·운동화를 세탁할 때 혹시 모를 사고·변색·복원 책임을 대비하는{" "}
          <strong>보험 성격의 안전 관리비</strong>입니다.
        </p>
        <p className="text-[13.5px] font-bold text-amber-950">
          ※ 이 비율은 매장 상담·계산 참고 기준이며 실제 접수 금액은 접수 화면에서 최종 확인합니다.
        </p>
        <div className="grid gap-2 sm:grid-cols-2 rounded-lg border border-amber-300 bg-white p-3 text-[14.5px] font-bold text-slate-900">
          <div>
            • 명품 의류 관리비 ({criteria.clothingCareFeePercent ?? 3}%):{" "}
            <span className="text-blue-800">100만 원 기준 {clothingCareOn1M.toLocaleString("ko-KR")}원</span>
          </div>
          <div>
            • 명품 운동화 관리비 ({criteria.shoesCareFeePercent ?? 2}%):{" "}
            <span className="text-emerald-800">100만 원 기준 {shoesCareOn1M.toLocaleString("ko-KR")}원</span>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border-2 p-3.5 text-[15px] font-bold ${
            feedback.ok
              ? "border-emerald-400 bg-emerald-50 text-emerald-950"
              : "border-amber-400 bg-amber-50 text-amber-950"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block rounded-xl border-2 border-blue-200 bg-blue-50/40 p-3.5">
          <span className="text-[14px] font-extrabold text-slate-800">명품 의류 관리비 비율 (% · 기본 3%)</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={30}
            step={0.5}
            value={criteria.clothingCareFeePercent ?? 3}
            onChange={(e) =>
              setCriteria({ ...criteria, clothingCareFeePercent: Math.max(0, Number(e.target.value) || 0) })
            }
            className="mt-1.5 h-12 w-full rounded-lg border-2 border-slate-300 bg-white px-3 text-right text-[18px] font-extrabold"
          />
          <span className="mt-1 block text-[13px] font-bold text-blue-800">
            100만 원 명품 의류 기준: {clothingCareOn1M.toLocaleString("ko-KR")}원 (기본 3% = 30,000원)
          </span>
        </label>
        <label className="block rounded-xl border-2 border-emerald-200 bg-emerald-50/40 p-3.5">
          <span className="text-[14px] font-extrabold text-slate-800">명품 운동화 관리비 비율 (% · 기본 2%)</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={30}
            step={0.5}
            value={criteria.shoesCareFeePercent ?? 2}
            onChange={(e) =>
              setCriteria({ ...criteria, shoesCareFeePercent: Math.max(0, Number(e.target.value) || 0) })
            }
            className="mt-1.5 h-12 w-full rounded-lg border-2 border-slate-300 bg-white px-3 text-right text-[18px] font-extrabold"
          />
          <span className="mt-1 block text-[13px] font-bold text-emerald-800">
            100만 원 명품 운동화 기준: {shoesCareOn1M.toLocaleString("ko-KR")}원 (기본 2% = 20,000원)
          </span>
        </label>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-3">
        <label className="block rounded-xl border-2 border-slate-200 bg-white p-3.5">
          <span className="text-[13.5px] font-bold text-slate-700">명품 기본 세탁비 기준 (원)</span>
          <input
            type="number"
            inputMode="numeric"
            step={1000}
            value={criteria.baseLaundryPrice}
            onChange={(e) => setCriteria({ ...criteria, baseLaundryPrice: Math.max(0, Number(e.target.value) || 0) })}
            className="mt-1.5 h-12 w-full rounded-lg border-2 border-slate-300 px-3 text-right text-[18px] font-extrabold"
          />
        </label>
        <label className="block rounded-xl border-2 border-slate-200 bg-white p-3.5">
          <span className="text-[13.5px] font-bold text-slate-700">특수케어 가산 비율 (%)</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={300}
            value={criteria.specialCareRatioPercent}
            onChange={(e) =>
              setCriteria({ ...criteria, specialCareRatioPercent: Math.max(0, Number(e.target.value) || 0) })
            }
            className="mt-1.5 h-12 w-full rounded-lg border-2 border-slate-300 px-3 text-right text-[18px] font-extrabold"
          />
          <span className="mt-1 block text-[12.5px] font-semibold text-blue-800">
            예상 기준가: {specialSample.toLocaleString("ko-KR")}원
          </span>
        </label>
        <label className="block rounded-xl border-2 border-slate-200 bg-white p-3.5">
          <span className="text-[13.5px] font-bold text-slate-700">가죽 · 모피 케어 비율 (%)</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={300}
            value={criteria.leatherCareRatioPercent}
            onChange={(e) =>
              setCriteria({ ...criteria, leatherCareRatioPercent: Math.max(0, Number(e.target.value) || 0) })
            }
            className="mt-1.5 h-12 w-full rounded-lg border-2 border-slate-300 px-3 text-right text-[18px] font-extrabold"
          />
          <span className="mt-1 block text-[12.5px] font-semibold text-blue-800">
            예상 기준가: {leatherSample.toLocaleString("ko-KR")}원
          </span>
        </label>
      </div>

      <div className="rounded-xl border-2 border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[15.5px] font-extrabold text-slate-900">V3 금액 할인 정책 (1단계 기준)</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setCriteria({ ...criteria, discountEnabled: true })}
              className={`min-h-[40px] rounded-lg border-2 px-4 text-[14px] font-bold ${
                criteria.discountEnabled ? "border-blue-700 bg-blue-700 text-white" : "border-slate-300 bg-white"
              }`}
            >
              할인 사용
            </button>
            <button
              type="button"
              onClick={() => setCriteria({ ...criteria, discountEnabled: false })}
              className={`min-h-[40px] rounded-lg border-2 px-4 text-[14px] font-bold ${
                !criteria.discountEnabled ? "border-blue-700 bg-blue-700 text-white" : "border-slate-300 bg-white"
              }`}
            >
              할인 안 함
            </button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-[13px] font-bold text-slate-600">할인 시작 금액 (원 이상)</span>
            <input
              type="number"
              inputMode="numeric"
              step={10000}
              disabled={!criteria.discountEnabled}
              value={tier1.minTotal}
              onChange={(e) => {
                const next = [...criteria.discountTiers];
                next[0] = { ...tier1, minTotal: Math.max(0, Number(e.target.value) || 0) };
                setCriteria({ ...criteria, discountTiers: next });
              }}
              className="mt-1 h-11 w-full rounded-lg border-2 border-slate-300 px-3 text-right text-[16px] font-bold disabled:bg-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-[13px] font-bold text-slate-600">할인율 (%)</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={100}
              disabled={!criteria.discountEnabled}
              value={tier1.percent}
              onChange={(e) => {
                const next = [...criteria.discountTiers];
                next[0] = { ...tier1, percent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) };
                setCriteria({ ...criteria, discountTiers: next });
              }}
              className="mt-1 h-11 w-full rounded-lg border-2 border-slate-300 px-3 text-right text-[16px] font-bold disabled:bg-slate-100"
            />
          </label>
        </div>
        <label className="block">
          <span className="text-[13px] font-bold text-slate-600">명품 세탁비 계산기 연결 주소 (HTTPS)</span>
          <input
            type="url"
            value={criteria.pricingUrl}
            onChange={(e) => setCriteria({ ...criteria, pricingUrl: e.target.value })}
            className="mt-1 h-11 w-full rounded-lg border-2 border-slate-300 px-3 text-[14.5px]"
          />
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[14px] font-bold text-amber-950">
          <input
            type="checkbox"
            checked={allowV3Overwrite}
            onChange={(e) => setAllowV3Overwrite(e.target.checked)}
            className="h-5 w-5"
          />
          이미 저장된 기존 V3 할인 정책 · 계산기 주소도 위 내용으로 함께 바꾸기 (체크 안 하면 기존 V3 설정 보호)
        </label>
      </div>

      {luxuryCatalog.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="mb-2 text-[13.5px] font-bold text-slate-700">현재 V3 명품 · 고가 대표 품목 단가 참고</div>
          <div className="flex flex-wrap gap-2">
            {luxuryCatalog.slice(0, 8).map((c) => (
              <span
                key={c.id}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[13px] font-semibold text-slate-800"
              >
                {c.name}: {c.price.toLocaleString("ko-KR")}원
              </span>
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        disabled={saving}
        onClick={() => void handleSave()}
        className="min-h-[52px] w-full rounded-xl bg-blue-700 px-5 text-[17px] font-extrabold text-white hover:bg-blue-800 disabled:opacity-60"
      >
        {saving ? "명품 계산 기준 저장 중..." : "명품 세탁비 계산 기준 안전하게 저장"}
      </button>
    </div>
  );
}

/* ==================== P5: 고객 안내 기본 메시지 입력·수정 ==================== */
const MESSAGE_PRESET_EXAMPLES = [
  {
    id: "example-intake",
    badge: "예시 1 · 접수 완료 안내",
    title: "세탁물 접수 완료 안내",
    body: "안녕하세요, {매장명}입니다.\n맡겨 주신 소중한 세탁물이 정상 접수되었습니다.\n꼼꼼하게 검수하고 정성껏 세탁한 뒤 완성되면 다시 연락드리겠습니다.\n문의: {매장전화}",
  },
  {
    id: "example-ready",
    badge: "예시 2 · 세탁 완성 · 출고 안내",
    title: "세탁 완성 안내",
    body: "안녕하세요, {매장명}입니다.\n맡겨 주신 세탁물이 깨끗하게 완성되어 찾으실 수 있습니다.\n편하신 시간에 매장에 방문해 주세요.\n영업시간: {영업시간} / 문의: {매장전화}",
  },
  {
    id: "example-discount",
    badge: "예시 3 · 매장 할인 · 정액권 안내",
    title: "매장 할인 및 정액권 안내",
    body: "안녕하세요, {매장명}입니다.\n{할인기준안내}\n{정액권안내}\n명품 의류·운동화 특수케어도 안전하게 도와드리고 있습니다. 언제든 문의해 주세요.",
  },
] as const;

export function StepP5CustomerMessages({ onCompleted }: { onCompleted: () => void }) {
  const [templates, setTemplates] = useState<WizardMessageTemplate[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [revision, setRevision] = useState(0);
  const [hours, setHours] = useState("");
  const [discountNotice, setDiscountNotice] = useState("");
  const [allowOverwrite, setAllowOverwrite] = useState(false);
  const [highlightOverwrite, setHighlightOverwrite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await setupWizardApi.getMessages();
      setTemplates(res.templates);
      setRevision(res.settingsRevision);
      setHours(res.messageOperatingHours);
      setDiscountNotice(res.storeDiscountNotice);
      setSelectedKey((prev) => prev || res.templates[0]?.key || "");
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : "기본 메시지를 불러오지 못했습니다." });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const current = templates.find((t) => t.key === selectedKey) ?? templates[0];

  const updateCurrent = (patch: Partial<WizardMessageTemplate>) => {
    if (!current) return;
    setTemplates((prev) => prev.map((t) => (t.key === current.key ? { ...t, ...patch } : t)));
  };

  const handleSave = async () => {
    if (!current) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await setupWizardApi.saveMessages({
        messages: { [current.key]: current.body },
        messageTitles: { [current.key]: current.title },
        messageOperatingHours: hours,
        storeDiscountNotice: discountNotice,
        applyMode: allowOverwrite ? "confirm_overwrite" : "fill_empty_only",
        expectedRevision: revision,
      });
      setRevision(res.revision);
      setFeedback({ ok: true, text: res.message });
      onCompleted();
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : "메시지 저장에 실패했습니다." });
      await load();
    } finally {
      setSaving(false);
    }
  };

  if (!current) {
    return (
      <div className="rounded-xl border p-6 text-center text-[15px] text-slate-600">
        고객 안내 기본 메시지를 불러오는 중입니다...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border-2 border-blue-200 bg-blue-50/70 p-4 text-[15px] leading-relaxed text-slate-800 space-y-2.5">
        <p className="flex items-center gap-2 font-bold text-slate-900">
          <MessageSquareText className="h-5 w-5 text-blue-700" />
          접수·출고·할인·영업시간 안내 문구를 확인하고 필요한 부분만 다듬으세요.
        </p>
        <p className="text-[14px] text-slate-700">
          기본적으로 <strong>이미 수정해 두신 기존 문구는 덮어쓰지 않도록 보호</strong>되어 있습니다.
          아래 예시 3종은 참고하거나 빈 칸에 불러와 쓰실 수 있습니다.
        </p>
        <div className="grid gap-2.5 sm:grid-cols-3">
          {MESSAGE_PRESET_EXAMPLES.map((ex) => (
            <div key={ex.id} className="flex flex-col justify-between rounded-lg border-2 border-blue-200 bg-white p-3">
              <div>
                <div className="text-[13px] font-extrabold text-blue-800">{ex.badge}</div>
                <p className="mt-1 whitespace-pre-line text-[12.5px] leading-snug text-slate-700">{ex.body}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  updateCurrent({ title: ex.title, body: ex.body });
                  setHighlightOverwrite(true);
                  setFeedback({
                    ok: true,
                    text: `[${ex.badge}] 문구를 편집창에 불러왔습니다. 이미 저장된 기존 문구가 있다면 아래 주황색 테두리의 [기존 문구도 함께 수정하기]를 체크한 뒤 저장하세요.`,
                  });
                }}
                className="mt-2.5 min-h-[38px] w-full rounded-lg border-2 border-blue-600 bg-blue-50 px-2.5 text-[13px] font-extrabold text-blue-900 hover:bg-blue-100"
              >
                편집창에 예시 불러오기
              </button>
            </div>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border-2 p-3.5 text-[15px] font-bold ${
            feedback.ok
              ? "border-emerald-400 bg-emerald-50 text-emerald-950"
              : "border-amber-400 bg-amber-50 text-amber-950"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {templates.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSelectedKey(t.key)}
            className={`min-h-[42px] rounded-lg border-2 px-3.5 text-[14.5px] font-bold transition ${
              current.key === t.key
                ? "border-blue-700 bg-blue-700 text-white"
                : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
            }`}
          >
            {t.title}
            {t.isCustomized ? " (수정됨)" : ""}
          </button>
        ))}
      </div>

      <div className="space-y-3 rounded-xl border-2 border-slate-200 bg-white p-4">
        <label className="block">
          <span className="text-[13.5px] font-bold text-slate-700">안내 메시지 제목</span>
          <input
            type="text"
            data-korean-text="true"
            lang="ko"
            inputMode="text"
            maxLength={80}
            value={current.title}
            onChange={(e) => updateCurrent({ title: e.target.value })}
            className="mt-1 h-11 w-full rounded-lg border-2 border-slate-300 px-3 text-[15.5px] font-bold"
          />
        </label>
        <label className="block">
          <span className="text-[13.5px] font-bold text-slate-700">안내 메시지 본문</span>
          <textarea
            rows={6}
            data-korean-text="true"
            lang="ko"
            inputMode="text"
            maxLength={2000}
            value={current.body}
            onChange={(e) => updateCurrent({ body: e.target.value })}
            className="mt-1 w-full rounded-lg border-2 border-slate-300 p-3 text-[15px] leading-relaxed"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-[13.5px] font-bold text-slate-700">매장 영업시간 안내 문구</span>
            <input
              type="text"
              data-korean-text="true"
              lang="ko"
              inputMode="text"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              placeholder="예: 평일 09:30~19:30 / 토요일 10:00~17:00"
              className="mt-1 h-11 w-full rounded-lg border-2 border-slate-300 px-3 text-[14.5px]"
            />
          </label>
          <label className="block">
            <span className="text-[13.5px] font-bold text-slate-700">매장 할인 안내 문구</span>
            <input
              type="text"
              data-korean-text="true"
              lang="ko"
              inputMode="text"
              value={discountNotice}
              onChange={(e) => setDiscountNotice(e.target.value)}
              placeholder="예: 10만 원 이상 접수 시 10% 할인"
              className="mt-1 h-11 w-full rounded-lg border-2 border-slate-300 px-3 text-[14.5px]"
            />
          </label>
        </div>

        <label
          className={`flex cursor-pointer items-center gap-2.5 rounded-lg border-2 bg-amber-50 px-3.5 py-2.5 text-[14px] font-bold text-amber-950 transition ${
            highlightOverwrite && !allowOverwrite
              ? "border-amber-600 ring-4 ring-amber-300"
              : "border-amber-300"
          }`}
        >
          <input
            type="checkbox"
            checked={allowOverwrite}
            onChange={(e) => {
              setAllowOverwrite(e.target.checked);
              if (e.target.checked) setHighlightOverwrite(false);
            }}
            className="h-5 w-5"
          />
          이미 저장된 기존 문구가 있더라도 지금 적은 내용으로 함께 수정하기
        </label>
      </div>

      {!allowOverwrite && highlightOverwrite && (
        <div className="rounded-xl border-2 border-amber-500 bg-amber-50 px-4 py-2.5 text-[14.5px] font-extrabold text-amber-950">
          기존 문구 보호 중 — 예시 문구로 덮어쓰시려면 위 체크박스를 먼저 체크한 뒤 저장 버튼을 눌러 주세요.
        </div>
      )}

      <button
        type="button"
        disabled={saving}
        onClick={() => void handleSave()}
        className="min-h-[52px] w-full rounded-xl bg-blue-700 px-5 text-[17px] font-extrabold text-white hover:bg-blue-800 disabled:opacity-60"
      >
        {saving ? "안내 메시지 저장 중..." : "고객 안내 기본 메시지 안전하게 저장"}
      </button>
    </div>
  );
}

/* ==================== P6: 기존 고객 데이터 심기(이관) · 검색 확인 ==================== */
function parseCustomerText(raw: string): { name: string; phone: string; address: string; note: string }[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const rows: { name: string; phone: string; address: string; note: string }[] = [];
  for (const line of lines) {
    // 헤더 줄 건너뛰기
    if (/^(이름|고객명|성함)[,\t ]/.test(line)) continue;
    const cols = line.includes("\t") ? line.split("\t") : line.split(",");
    const name = (cols[0] ?? "").trim().replace(/^"|"$/g, "");
    const phone = (cols[1] ?? "").trim().replace(/^"|"$/g, "");
    const address = (cols[2] ?? "").trim().replace(/^"|"$/g, "");
    const note = (cols.slice(3).join(", ") ?? "").trim().replace(/^"|"$/g, "");
    if (name && phone) {
      rows.push({ name, phone, address, note });
    }
  }
  return rows;
}

export function StepP6CustomerMigration({ onCompleted }: { onCompleted: () => void }) {
  const [rawText, setRawText] = useState("");
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResult, setSearchResult] = useState<{ totalCustomers: number; items: WizardCustomerSearchItem[] }>({
    totalCustomers: 0,
    items: [],
  });
  const [vcfMessage, setVcfMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const parsedRows = useMemo(() => parseCustomerText(rawText), [rawText]);

  const runSearch = useCallback(async (q: string) => {
    try {
      const res = await setupWizardApi.searchCustomers(q);
      setSearchResult(res);
    } catch {
      // 검색 실패는 조용히 무시
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runSearch(searchQuery);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchQuery, runSearch]);

  const handleFileUpload = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(String(reader.result ?? ""));
    };
    reader.readAsText(file, "utf-8");
  };

  const handleImport = async () => {
    if (parsedRows.length === 0) {
      setFeedback({ ok: false, text: "이름과 전화번호를 '홍길동, 010-1234-5678' 형식으로 한 줄 이상 입력해 주세요." });
      return;
    }
    setImporting(true);
    setFeedback(null);
    try {
      const res = await setupWizardApi.importCustomers(parsedRows);
      setFeedback({ ok: true, text: res.message });
      await runSearch(searchQuery);
      onCompleted();
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : "고객 등록 중 문제가 발생했습니다." });
    } finally {
      setImporting(false);
    }
  };

  const handleVcfExport = async () => {
    try {
      const res = await setupWizardApi.exportVcf();
      setVcfMessage(res.message);
    } catch (e) {
      setVcfMessage(e instanceof Error ? e.message : "연락처 파일을 만들지 못했습니다.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50/70 p-4 text-[15px] leading-relaxed text-slate-800">
        <p className="flex items-center gap-2 font-bold text-slate-900">
          <Users className="h-5 w-5 text-emerald-700" />
          기존 고객 명부를 V3에 안전하게 심고, 바로 아래 검색창에서 잘 찾아지는지 확인하세요.
        </p>
        <p className="mt-1 text-[14px] text-slate-700">
          <strong>이미 등록된 기존 고객은 절대 덮어쓰지 않고</strong> 새 고객만 안전하게 추가합니다.
        </p>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border-2 p-3.5 text-[15px] font-bold ${
            feedback.ok
              ? "border-emerald-400 bg-emerald-50 text-emerald-950"
              : "border-amber-400 bg-amber-50 text-amber-950"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="space-y-3 rounded-xl border-2 border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[15.5px] font-extrabold text-slate-900">1) 기존 고객 목록 불러오기 (CSV 파일 또는 붙여넣기)</span>
          <div className="flex gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt"
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border-2 border-slate-300 bg-white px-3.5 text-[14px] font-bold hover:bg-slate-50"
            >
              <Upload className="h-4 w-4" />
              CSV/텍스트 파일 열기
            </button>
          </div>
        </div>
        <textarea
          rows={5}
          data-korean-text="true"
          lang="ko"
          inputMode="text"
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={"한 줄에 한 명씩 입력하거나 엑셀에서 복사해 붙여 넣으세요.\n예:\n김영희, 010-1234-5678, 과천 중앙동, 단골 고객(방문 5회)\n박철수, 010-9876-5432, 과천 별양동, 정장 위주"}
          className="w-full rounded-lg border-2 border-slate-300 p-3 text-[15px] leading-relaxed"
        />
        {parsedRows.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[13.5px]">
            <div className="mb-1.5 font-extrabold text-slate-800">
              등록 전 미리보기 (상위 {Math.min(5, parsedRows.length)}명 · 기존 등록 고객은 덮어쓰지 않음)
            </div>
            <div className="space-y-1">
              {parsedRows.slice(0, 5).map((r, idx) => (
                <div key={idx} className="flex flex-wrap gap-2 text-slate-700">
                  <span className="font-bold text-slate-900">{r.name}</span>
                  <span className="text-blue-800">{r.phone}</span>
                  {r.address && <span>· {r.address}</span>}
                  {r.note && <span>· {r.note}</span>}
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[14px] font-bold text-slate-700">
            <FileSpreadsheet className="h-4 w-4 text-blue-700" />
            인식된 고객: <strong className="text-blue-700">{parsedRows.length}명</strong>
          </span>
          <button
            type="button"
            disabled={importing || parsedRows.length === 0}
            onClick={() => void handleImport()}
            className="min-h-[46px] rounded-xl bg-emerald-700 px-5 text-[15.5px] font-extrabold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {importing ? "안전하게 등록 중..." : `신규 고객 ${parsedRows.length}명 안전하게 심기`}
          </button>
        </div>
      </div>

      {/* 실시간 검색 / 자동완성 확인 */}
      <div className="space-y-3 rounded-xl border-2 border-blue-200 bg-blue-50/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[15.5px] font-extrabold text-slate-900">
            2) V3 고객 검색 · 자동완성 바로 확인 (전체 {searchResult.totalCustomers}명)
          </span>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-slate-400" />
          <input
            type="text"
            data-korean-text="true"
            lang="ko"
            inputMode="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="방금 등록한 고객 이름 또는 전화번호 뒤 4자리를 쳐 보세요"
            className="h-12 w-full rounded-xl border-2 border-blue-300 bg-white pl-11 pr-4 text-[16px] font-semibold"
          />
        </div>
        <div className="max-h-[200px] space-y-1.5 overflow-y-auto">
          {searchResult.items.map((c) => (
            <div
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-[14.5px]"
            >
              <div>
                <span className="font-extrabold text-slate-900">{c.name}</span>
                <span className="ml-2 font-semibold text-blue-800">{c.phone}</span>
                {c.address && <span className="ml-2 text-[13px] text-slate-600">{c.address}</span>}
              </div>
              {c.note && <span className="text-[13px] text-slate-600">{c.note}</span>}
            </div>
          ))}
          {searchResult.items.length === 0 && (
            <p className="py-3 text-center text-[14px] text-slate-600">
              일치하는 고객이 없습니다. 다른 이름이나 번호를 입력해 보세요.
            </p>
          )}
        </div>
      </div>

      {/* 휴대폰 연락처(.vcf) 및 카카오톡 자동 친구 추가 연계 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
        <div className="text-[14px] text-slate-700">
          <strong className="text-slate-900">휴대폰 · 카카오톡 자동 친구 추가용 파일(.vcf)</strong>
          <p className="mt-0.5 text-[13px]">다운로드 폴더로 저장한 뒤 휴대폰에서 가져오기 하면 카카오톡 친구로 자동 추가됩니다.</p>
          {vcfMessage && <p className="mt-1 font-bold text-blue-800">{vcfMessage}</p>}
        </div>
        <button
          type="button"
          onClick={() => void handleVcfExport()}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border-2 border-slate-300 bg-white px-4 text-[14px] font-bold hover:bg-slate-100"
        >
          <FolderOpen className="h-4 w-4" />
          휴대폰 연락처 파일 만들기
        </button>
      </div>
    </div>
  );
}

/* ==================== P7: 최종 점검 및 운영 시작 ==================== */
export function StepP7FinalCheck({
  activeSteps,
  stepStates,
  onCompleteAndStart,
}: {
  activeSteps: SetupStepDefinition[];
  stepStates: Record<string, SetupStepProgress>;
  onCompleteAndStart: () => void;
}) {
  const [health, setHealth] = useState<V3HealthCheckResult | null>(null);
  const [checking, setChecking] = useState(false);

  const runHealth = useCallback(async () => {
    setChecking(true);
    try {
      const res = await setupWizardApi.getV3Health();
      setHealth(res);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void runHealth();
  }, [runHealth]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-4 text-[15.5px] leading-relaxed text-emerald-950">
        <p className="flex items-center gap-2 font-extrabold">
          <ShieldCheck className="h-6 w-6 text-emerald-700" />
          P1 ~ P6 설정 반영 요약과 기존 V3 핵심 기능 정상 여부를 최종 확인합니다.
        </p>
      </div>

      {/* P1~P6 반영 요약 */}
      <div className="rounded-xl border-2 border-slate-200 bg-white p-4">
        <div className="mb-3 text-[15.5px] font-extrabold text-slate-900">1) P1 ~ P6 단계별 진행 요약</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {activeSteps
            .filter((s) => s.priority !== "P7")
            .map((step) => {
              const st = stepStates[step.id]?.status ?? "pending";
              const label =
                st === "completed"
                  ? "완료"
                  : st === "skipped"
                    ? "나중에 하기"
                    : st === "needs_remote_support"
                      ? "원격 도움 요청됨"
                      : "확인 가능";
              const tone =
                st === "completed"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : st === "skipped"
                    ? "border-amber-300 bg-amber-50 text-amber-900"
                    : "border-slate-200 bg-slate-50 text-slate-700";
              return (
                <div
                  key={step.id}
                  className={`flex items-center justify-between gap-2 rounded-lg border-2 px-3.5 py-2.5 text-[14px] font-bold ${tone}`}
                >
                  <span>{step.title}</span>
                  <span className="shrink-0 rounded-full bg-white/80 px-2.5 py-0.5 text-[12.5px]">{label}</span>
                </div>
              );
            })}
        </div>
      </div>

      {/* 기존 V3 무결성 자동 점검 결과 */}
      <div className="rounded-xl border-2 border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-[15.5px] font-extrabold text-slate-900">
            2) 기존 V3 핵심 기능 무결성 점검 (접수 · 결제 · 태그 · SQLite DB · 이중 모니터)
          </span>
          <button
            type="button"
            disabled={checking}
            onClick={() => void runHealth()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border-2 border-slate-300 bg-white px-3 text-[13.5px] font-bold hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
            다시 점검
          </button>
        </div>

        {health ? (
          <div className="space-y-2">
            {health.items.map((item) => (
              <div
                key={item.key}
                className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/50 px-3.5 py-2.5"
              >
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                <div>
                  <div className="text-[14.5px] font-extrabold text-slate-900">{item.label}</div>
                  <div className="text-[13.5px] text-slate-700">{item.detail}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="py-4 text-center text-[14.5px] text-slate-600">기존 V3 상태를 점검하는 중입니다...</p>
        )}
      </div>

      <div className="flex flex-wrap gap-2.5">
        <a
          href="/api/k99/setup-wizard/guide/pdf"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-xl border-2 border-emerald-700 bg-emerald-50 px-4 text-[15px] font-extrabold text-emerald-950 hover:bg-emerald-100"
        >
          큰 글씨 매뉴얼 PDF 열기 · 인쇄
        </a>
        <a
          href="/api/k99/setup-wizard/guide/images.zip"
          className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-xl border-2 border-slate-400 bg-white px-4 text-[15px] font-extrabold text-slate-800 hover:bg-slate-50"
        >
          단계별 그림 ZIP 다운로드
        </a>
      </div>

      <button
        type="button"
        onClick={onCompleteAndStart}
        className="min-h-[58px] w-full rounded-xl bg-emerald-700 px-6 text-[19px] font-extrabold text-white shadow-sm hover:bg-emerald-800"
      >
        최종 점검 완료 · K99 스마트 접수 V3 시작하기
      </button>
    </div>
  );
}
