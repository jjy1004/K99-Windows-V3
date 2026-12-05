import type { DisplayItem } from "@/lib/customer-display";
import { won } from "@/lib/k99";
import "@/customer-monitor.css";
import { CustomerBenefits, customerBenefitsMode, type CustomerBenefitsProps } from "./customer-benefits";

const ok = (v?: number) => typeof v === "number" && Number.isFinite(v) && v >= 0;

export function CustomerPriceGuide({ items, summary, benefits }: { items: DisplayItem[]; summary?: { subtotal: number; discountAmount: number; total: number; amountsComplete?: boolean }; benefits?: Omit<CustomerBenefitsProps, "subtotal" | "discountAmount" | "total"> }) {
  const totals = summary ?? { subtotal: items.reduce((sum, item) => sum + (ok(item.amount) ? item.amount : 0), 0), discountAmount: 0, total: items.reduce((sum, item) => sum + (ok(item.amount) ? item.amount : 0), 0), amountsComplete: items.every(item => ok(item.amount)) };
  const mode = totals.amountsComplete !== false && benefits ? customerBenefitsMode({ discountAmount: totals.discountAmount, voucher: benefits.voucher }) : null;
  const hasDiscountCard = mode === "discount" || mode === "both";
  return (
    <section className={mode ? `customer-price-guide customer-price-guide--benefits customer-price-guide--benefits-${mode}` : "customer-price-guide"} data-testid="customer-price-guide">
      <div className="customer-price-guide__copy">
        <h1 className="customer-price-guide__title">세탁은 가격이 아니라 품질입니다</h1>
        <p className="customer-price-guide__sub">한 벌의 옷에도 전문적인 정성을 담습니다</p>
      </div>

      <div className="customer-price-guide__body">
        <div className="customer-price-guide__panel">
          <h2 className="customer-price-guide__receipt">접수 내역</h2>
          <div className="customer-price-guide__table">
          <div className="customer-price-guide__head" aria-hidden="true">
            <span>품목</span><span>수량</span><span>일반 가격</span><span>프리미엄 차액</span><span>품목 금액</span>
          </div>
          {items.length === 0 ? (
            <div className="customer-price-guide__empty" data-testid="list-display-items">품목을 선택해 주세요</div>
          ) : (
            <ul className="customer-price-guide__list" data-testid="list-display-items">
              {items.map((it, i) => (
                <li key={i} className="customer-price-guide__row">
                  <span className="customer-price-guide__name">{it.name}</span>
                  <span className="customer-price-guide__qty">{it.quantity}점</span>
                  <span className="customer-price-guide__gen">
                    {ok(it.generalPrice) ? won(it.generalPrice as number) : <em className="customer-price-guide__check">확인 필요</em>}
                  </span>
                  <span className="customer-price-guide__extra" data-testid={`text-premium-extra-${i}`}>
                    {typeof it.premiumExtra === "number" && Number.isFinite(it.premiumExtra) ? `${it.premiumExtra >= 0 ? "+" : ""}${won(it.premiumExtra)}` : <em className="customer-price-guide__check">확인 필요</em>}
                  </span>
                  <span className="customer-price-guide__amount" data-testid={`text-item-amount-${i}`}>
                    {ok(it.amount) ? won(it.amount) : <em className="customer-price-guide__check">입력 중</em>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          </div>
          <div className="customer-price-guide__summary">
            <p className="customer-price-guide__explain">일반 가격·프리미엄 차액은 1점 기준입니다. 품목 금액은 현재 선택한 가격과 수량을 반영합니다.</p>
            {!hasDiscountCard && totals.amountsComplete !== false && totals.discountAmount > 0 && <div className="customer-price-guide__discount">
              <span>할인 전 금액 {won(totals.subtotal)}</span><span>정책 할인 −{won(totals.discountAmount)}</span>
            </div>}
            <div className="customer-price-guide__total"><span>총합계</span><strong data-testid="text-display-total">{totals.amountsComplete === false ? "입력 중 · 확인 필요" : won(totals.total)}</strong></div>
          </div>
        </div>

        {mode && benefits && <div className="customer-price-guide__benefits" data-testid="customer-price-benefits">
          <CustomerBenefits {...totals} {...benefits} />
        </div>}

        <aside className="customer-price-guide__voucher" data-testid="voucher-promotion">
          <div className="customer-price-guide__vlabel">정액권 혜택</div>
          <p className="customer-price-guide__vline"><b>10만 원</b> 정액권을 구매하시면 <strong>11만 원</strong> 세탁을 이용하실 수 있습니다.</p>
          <p className="customer-price-guide__vline"><b>20만 원</b> 정액권을 구매하시면 <strong>23만 원</strong> 세탁을 이용하실 수 있습니다.</p>
        </aside>
      </div>
    </section>
  );
}
