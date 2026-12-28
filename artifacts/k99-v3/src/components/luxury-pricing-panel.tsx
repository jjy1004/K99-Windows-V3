import { ShieldCheck, X } from "lucide-react";
import {
  DECLARED_CARE_FEE_THRESHOLD,
  LUXURY_PRESET_ITEMS,
  LUXURY_TECHNICAL_SERVICES,
  LUXURY_WAIVER_TERMS,
  computeLuxuryPricing,
  createInitialLuxuryPricingState,
  type LuxuryCategory,
  type LuxuryPricingState,
  type LuxuryTechnicalService,
} from "@/lib/luxury-pricing";
import { won } from "@/lib/k99";
import "./luxury-pricing-panel.css";

type Props = {
  mode: "owner" | "customer";
  state: LuxuryPricingState;
  storeName?: string;
  onChange?: (next: LuxuryPricingState) => void;
};

const parseDigits = (raw: string): number => {
  const cleaned = raw.replace(/[^0-9]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
};

/**
 * 기존 K99 품격세탁 '명품 세탁비 자동 산정' 화면의 그래픽 톤·항목·구조와
 * '신고가격 관리비 면제 안내' 팝업을 보존한 접수창/고객창 단일 공용 컴포넌트.
 */
export function LuxuryPricingPanel({ mode, state, storeName, onChange }: Props) {
  const isOwner = mode === "owner";
  const categoryItems = LUXURY_PRESET_ITEMS.filter((item) => item.category === state.category);
  const activeTech =
    LUXURY_TECHNICAL_SERVICES.find((t) => t.value === state.technicalService) ?? LUXURY_TECHNICAL_SERVICES[0]!;
  const hasCareFee = state.totalCareFee > 0;
  const isOverThreshold = state.purchasePrice >= DECLARED_CARE_FEE_THRESHOLD;

  const update = (patch: Partial<Parameters<typeof computeLuxuryPricing>[0]>) => {
    if (!isOwner || !onChange) return;
    onChange(
      computeLuxuryPricing({
        category: patch.category ?? state.category,
        itemId: patch.itemId ?? state.itemId,
        itemName: patch.itemName ?? state.itemName,
        brand: patch.brand ?? state.brand,
        material: patch.material ?? state.material,
        basePrice: patch.basePrice ?? state.basePrice,
        purchasePrice: patch.purchasePrice ?? state.purchasePrice,
        quantity: patch.quantity ?? state.quantity,
        technicalService: patch.technicalService ?? state.technicalService,
        technicalFee: patch.technicalFee ?? state.technicalFee,
        customerConsent: patch.customerConsent ?? state.customerConsent,
        waiveCareFee: patch.waiveCareFee ?? state.waiveCareFee,
        waiverTermsViewed: patch.waiverTermsViewed ?? state.waiverTermsViewed,
        waiverModalOpen: patch.waiverModalOpen ?? state.waiverModalOpen,
      }),
    );
  };

  const selectCategory = (category: LuxuryCategory) => {
    const first = LUXURY_PRESET_ITEMS.find((i) => i.category === category);
    if (!first) return;
    update({
      category,
      itemId: first.id,
      itemName: first.name,
      basePrice: first.basePrice,
    });
  };

  const selectPreset = (itemId: string) => {
    // 이미 선택한 품목을 다시 눌러도 직접 수정한 기본 세탁비를 유지한다.
    if (itemId === state.itemId) return;
    const found = LUXURY_PRESET_ITEMS.find((i) => i.id === itemId);
    if (!found) return;
    update({
      category: found.category,
      itemId: found.id,
      itemName: found.name,
      basePrice: found.basePrice,
    });
  };

  const selectTechnicalService = (service: LuxuryTechnicalService) => {
    const opt = LUXURY_TECHNICAL_SERVICES.find((t) => t.value === service) ?? LUXURY_TECHNICAL_SERVICES[0]!;
    update({
      technicalService: service,
      technicalFee: opt.min,
      customerConsent: false,
    });
  };

  const openWaiverModal = () => {
    update({ waiverModalOpen: true });
  };

  const closeWaiverModal = (markViewed = false) => {
    update({
      waiverModalOpen: false,
      waiverTermsViewed: markViewed ? true : state.waiverTermsViewed,
    });
  };

  const confirmWaiverFromModal = () => {
    update({
      waiverModalOpen: false,
      waiverTermsViewed: true,
      waiveCareFee: true,
    });
  };

  return (
    <div
      className={`k99-luxury-atelier ${isOwner ? "k99-luxury-atelier--owner" : "k99-luxury-atelier--customer"}`}
      data-testid={`luxury-pricing-panel-${mode}`}
    >
      {/* 상단 브랜드 바: 접수창(owner)에만 표시하고 고객창(customer)은 외부 고객창 header와 중복을 피한다 */}
      {isOwner && (
        <header className="la-topbar">
          <div className="la-brand">
            <span className="la-brand-mark" aria-hidden="true">
              <span>K</span>
            </span>
            <div>
              <span>{storeName || "K99"} 품격세탁</span>
              <span className="la-brand-sub">명품 세탁비 자동 산정</span>
            </div>
          </div>
          <div className="la-top-status">
            <span className="la-live-dot" />
            <span>고객창 실시간 미러링 중</span>
          </div>
        </header>
      )}

      <main className="la-page-wrap">
        <div className="la-heading">
          <div>
            <div className="la-eyebrow">K99 · 품격을 위한 정밀 관리</div>
            <h1>명품 세탁비 자동 산정</h1>
            <p className="la-subtitle">항목을 선택하고 소재·브랜드·구매가와 기술 작업을 입력해 주세요.</p>
          </div>
        </div>

        <div className="la-workspace">
          {/* 좌측: 01 / 품목 선택 — 관리 품목과 세부 정보 */}
          <section className="la-panel" aria-labelledby={`choice-title-${mode}`} data-testid="section-luxury-inputs">
            <div className="la-panel-head">
              <div>
                <div className="la-eyebrow">01 / 품목 선택</div>
                <h2 id={`choice-title-${mode}`}>관리 품목과 세부 정보</h2>
                <p>입력한 정보는 이 화면의 예상 금액 계산에 사용됩니다.</p>
              </div>
              <ShieldCheck size={22} color="#a38649" />
            </div>

            <div className="la-panel-body">
              {/* 분류 탭 */}
              <div className="la-category-tabs" role="tablist" aria-label="품목 종류">
                <button
                  type="button"
                  role="tab"
                  aria-selected={state.category === "clothing"}
                  disabled={!isOwner}
                  onClick={() => selectCategory("clothing")}
                  className={`la-category-tab ${state.category === "clothing" ? "selected" : ""}`}
                  data-testid="button-luxury-category-clothing"
                >
                  명품 의류
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={state.category === "shoes"}
                  disabled={!isOwner}
                  onClick={() => selectCategory("shoes")}
                  className={`la-category-tab ${state.category === "shoes" ? "selected" : ""}`}
                  data-testid="button-luxury-category-shoes"
                >
                  명품 신발
                </button>
              </div>

              {/* 품목 선택 그리드 (단어·구 단위 줄바꿈 + '금액 +' 한 덩어리 고정) */}
              <div className="la-catalog-grid" data-testid="list-luxury-products">
                {categoryItems.map((item) => {
                  const selected = state.itemId === item.id;
                  const phrases = item.name.split(/\s*·\s*/);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!isOwner}
                      aria-pressed={selected}
                      onClick={() => selectPreset(item.id)}
                      className={`la-product-choice ${selected ? "selected" : ""}`}
                      data-testid={`button-luxury-item-${item.id}`}
                    >
                      <span className="la-product-name">
                        {phrases.map((phrase, idx) => (
                          <span key={idx} className="la-product-phrase">
                            {idx > 0 ? `· ${phrase}` : phrase}
                          </span>
                        ))}
                      </span>
                      <span className="la-product-price num">
                        {won(item.basePrice)}&nbsp;+
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* 세부 정보 입력 그리드 (기존 항목 보존) */}
              <div className="la-field-grid">
                <label>
                  <span className="la-field-label">브랜드</span>
                  {isOwner ? (
                    <input
                      className="la-input"
                      maxLength={80}
                      placeholder="브랜드명 입력"
                      value={state.brand}
                      onChange={(e) => update({ brand: e.target.value })}
                      data-testid="input-luxury-brand"
                    />
                  ) : (
                    <div className="la-mirror-value">{state.brand || "브랜드 입력 대기"}</div>
                  )}
                </label>

                <label>
                  <span className="la-field-label">소재·재질</span>
                  {isOwner ? (
                    <input
                      className="la-input"
                      maxLength={80}
                      placeholder="예: 캐시미어, 실크, 스웨이드"
                      value={state.material}
                      onChange={(e) => update({ material: e.target.value })}
                      data-testid="input-luxury-material"
                    />
                  ) : (
                    <div className="la-mirror-value">{state.material || "소재 입력 대기"}</div>
                  )}
                </label>

                <label>
                  <span className="la-field-label">구입가격</span>
                  {isOwner ? (
                    <input
                      className="la-input num"
                      type="text"
                      inputMode="numeric"
                      placeholder="예: 1,200,000"
                      value={state.purchasePrice > 0 ? state.purchasePrice.toLocaleString("ko-KR") : ""}
                      onChange={(e) => update({ purchasePrice: parseDigits(e.target.value), waiveCareFee: false })}
                      data-testid="input-luxury-purchase-price"
                    />
                  ) : (
                    <div className="la-mirror-value num" data-testid="text-luxury-purchase-price-mirror">
                      {state.purchasePrice > 0 ? won(state.purchasePrice) : "0원"}
                    </div>
                  )}
                  <span className="la-helper">신고가격 관리비 산정 기준 · 원 (100만 원 이상 적용)</span>
                </label>

                <label>
                  <span className="la-field-label">관리 수량</span>
                  {isOwner ? (
                    <input
                      className="la-input num"
                      type="number"
                      min={1}
                      max={30}
                      value={state.quantity}
                      onChange={(e) => update({ quantity: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })}
                      data-testid="input-luxury-quantity"
                    />
                  ) : (
                    <div className="la-mirror-value num" data-testid="text-luxury-qty-mirror">
                      {state.quantity}개
                    </div>
                  )}
                </label>

                <label>
                  <span className="la-field-label">오염·기술 작업</span>
                  {isOwner ? (
                    <select
                      className="la-select"
                      value={state.technicalService}
                      onChange={(e) => selectTechnicalService(e.target.value as LuxuryTechnicalService)}
                      data-testid="select-luxury-technical-service"
                    >
                      {LUXURY_TECHNICAL_SERVICES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="la-mirror-value">{activeTech.label}</div>
                  )}
                </label>

                {state.technicalService !== "none" && state.technicalService !== "severe_restoration" && (
                  <label>
                    <span className="la-field-label">직원 입력 기술료 ({activeTech.hint})</span>
                    {isOwner ? (
                      <input
                        className="la-input num"
                        type="text"
                        inputMode="numeric"
                        value={state.technicalFee > 0 ? state.technicalFee.toLocaleString("ko-KR") : ""}
                        onChange={(e) => update({ technicalFee: parseDigits(e.target.value) })}
                        data-testid="input-luxury-technical-fee"
                      />
                    ) : (
                      <div className="la-mirror-value num">{won(state.technicalFee)}</div>
                    )}
                  </label>
                )}
              </div>

              <div className="la-disclaimer">
                구입가격 1,000,000원 이상부터 명품 의류 3%, 명품 신발 2%의 신고가격 관리비가 적용됩니다. 상한은 200,000원입니다.
              </div>
            </div>
          </section>

          {/* 우측: 02 / 실시간 계산 — 예상 견적 + 신고가격 관리비 면제 안내 */}
          <aside className="la-panel" aria-labelledby={`quote-title-${mode}`} data-testid="section-luxury-estimate">
            <div className="la-panel-head">
              <div>
                <div className="la-eyebrow">02 / 실시간 계산</div>
                <h2 id={`quote-title-${mode}`}>예상 견적</h2>
                <p>선택 항목 {state.quantity}개</p>
              </div>
              <span className="la-top-status" style={{ color: "#997638" }}>
                <span className="la-live-dot" />
                실시간 계산
              </span>
            </div>

            <div className="la-panel-body">
              <div className="la-estimate-item">
                <span>
                  <span data-testid="text-estimate-item-name">
                    {state.itemName} × {state.quantity}
                  </span>
                  <small>
                    {state.brand || "브랜드 입력 대기"} · {state.material || "소재 입력 대기"}
                  </small>
                </span>
                <strong className="num">{won(state.estimatedTotal)}</strong>
              </div>

              <div className="la-summary" data-testid="panel-live-breakdown">
                {isOwner && (
                  <label className="la-summary-row">
                    <span>기본 세탁비 (1점)</span>
                    <input
                      className="la-input la-base-price-input num"
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={state.basePrice > 0 ? state.basePrice.toLocaleString("ko-KR") : ""}
                      onChange={(e) => update({ basePrice: parseDigits(e.target.value) })}
                      data-testid="input-luxury-base-price"
                    />
                  </label>
                )}

                {(!isOwner || state.quantity > 1) && (
                  <div className="la-summary-row">
                    <span>{isOwner ? `기본 세탁비 합계 (${state.quantity}점)` : "기본 세탁비"}</span>
                    <strong className="num" data-testid="text-estimate-base-total">
                      {won(state.totalBasePrice)}
                    </strong>
                  </div>
                )}

                {/* ★ 신고가격 관리비 — 진한 빨간색(#dc2626) 강조 표시 유지 */}
                <div
                  className={`la-summary-row la-summary-row-risk ${hasCareFee ? "is-active" : ""}`}
                  data-testid="box-declared-care-fee"
                >
                  <span className="la-risk-label" data-testid="text-declared-care-fee-label">
                    <span>신고가격 관리비</span>
                    {hasCareFee && (
                      <span className="la-risk-badge" data-testid="badge-declared-care-fee">
                        {state.category === "clothing" ? "의류 3%" : "신발 2%"}
                        {state.careFeeCapped ? " · 상한 20만" : ""}
                      </span>
                    )}
                    {!hasCareFee && state.waiveCareFee && isOverThreshold && (
                      <span className="la-risk-badge">면제 동의</span>
                    )}
                  </span>
                  <strong className="num" data-testid="text-declared-care-fee-amount">
                    {won(state.totalCareFee)}
                  </strong>
                </div>

                <div className="la-summary-row">
                  <span>기술료</span>
                  <strong className="num" data-testid="text-estimate-technical-total">
                    {won(state.totalTechnicalFee)}
                  </strong>
                </div>

                <div className="la-summary-total">
                  <span>예상 세탁비</span>
                  <strong className="num" data-testid="text-estimate-total">
                    {won(state.estimatedTotal)}
                  </strong>
                </div>

                {isOwner && (
                  <div className="la-btn-row">
                    <button
                      type="button"
                      className="la-btn la-btn-secondary"
                      style={{ flex: 1 }}
                      onClick={() => onChange?.(createInitialLuxuryPricingState())}
                      data-testid="button-luxury-reset"
                    >
                      초기화
                    </button>
                  </div>
                )}
              </div>

              {/* ★ 기존 '신고가격 관리비 면제 안내' 카드 복구 */}
              <section
                className="la-waiver-card"
                aria-labelledby={`waiver-card-title-${mode}`}
                data-testid="panel-waiver-consent"
              >
                <h3 id={`waiver-card-title-${mode}`}>신고가격 관리비 면제 안내</h3>
                <p>면책 조건에 동의하시면 신고가격 관리비는 부과되지 않습니다.</p>

                <div className="la-waiver-line">
                  <div className="la-waiver-line-head">
                    <strong>
                      {state.itemName}
                      {state.quantity > 1 ? ` × ${state.quantity}` : ""}
                    </strong>
                    <button
                      type="button"
                      className="la-waiver-terms-btn"
                      disabled={!isOwner}
                      onClick={openWaiverModal}
                      data-testid="button-view-waiver-terms"
                    >
                      면책 조건 전문 확인
                    </button>
                  </div>

                  <label className="la-waiver-check">
                    <input
                      type="checkbox"
                      checked={state.waiveCareFee}
                      disabled={!isOwner || !state.waiverTermsViewed}
                      onChange={(e) => update({ waiveCareFee: e.target.checked })}
                      data-testid="checkbox-luxury-waive-care-fee"
                    />
                    <span>면책 조건에 동의합니다.</span>
                  </label>
                  {!state.waiverTermsViewed && (
                    <small className="la-waiver-help">동의 전에 안내 전문을 확인해 주세요.</small>
                  )}
                </div>
              </section>
            </div>
          </aside>
        </div>

        <footer className="la-footer">
          현재 금액은 예상 세탁비입니다. 정밀 검수 후 최종 금액이 확정되며, 추가 기술료 발생 시 고객 동의 후 진행합니다.
        </footer>
      </main>

      {/* ★ '신고가격 관리비 면제 안내' 팝업 — 접수창·고객창 실시간 동기화 노출 */}
      {state.waiverModalOpen && (
        <div
          className="la-terms-backdrop"
          role="presentation"
          onClick={() => {
            if (isOwner) closeWaiverModal(false);
          }}
          data-testid="backdrop-waiver-terms"
        >
          <section
            className="la-terms-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`waiver-terms-title-${mode}`}
            onClick={(e) => e.stopPropagation()}
            data-testid="dialog-waiver-terms"
          >
            <div className="la-terms-head">
              <div>
                <div className="la-eyebrow" style={{ color: "#d7b46b" }}>
                  K99 품격세탁 · 고객 안내 전문
                </div>
                <h2 id={`waiver-terms-title-${mode}`}>신고가격 관리비 면제 안내</h2>
                <p>
                  {state.itemName} · 구입가격 {state.purchasePrice > 0 ? won(state.purchasePrice) : "0원"}
                </p>
              </div>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => closeWaiverModal(false)}
                  aria-label="면제 안내 팝업 닫기"
                  style={{
                    background: "rgba(255,255,255,0.12)",
                    color: "#f7f2e5",
                    border: "1px solid rgba(255,255,255,0.25)",
                    borderRadius: 3,
                    width: 34,
                    height: 34,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                  data-testid="button-close-waiver-terms"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            <div className="la-terms-body">
              {LUXURY_WAIVER_TERMS.map((term) => (
                <section key={term.title} className="la-terms-section">
                  <h3>{term.title}</h3>
                  <p>{term.body}</p>
                </section>
              ))}
              <div className="la-terms-note">
                안내 전문을 확인하신 뒤 면책 조건에 동의하시면 해당 품목의 신고가격 관리비는 0원으로 적용됩니다.
              </div>
            </div>

            {isOwner && (
              <div className="la-terms-actions">
                <button
                  type="button"
                  className="la-btn la-btn-secondary"
                  onClick={() => closeWaiverModal(true)}
                  data-testid="button-waiver-terms-confirm-read"
                >
                  안내 확인 완료 (닫기)
                </button>
                <button
                  type="button"
                  className="la-btn la-btn-primary"
                  onClick={confirmWaiverFromModal}
                  data-testid="button-waiver-terms-agree"
                >
                  확인 및 면제 동의 적용
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
