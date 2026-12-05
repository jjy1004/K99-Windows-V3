import { useEffect, useRef, useState, type CSSProperties } from "react";
import "./customer-benefits.css";

export type CustomerBenefitsProps = {
  subtotal: number;
  discountAmount: number;
  total: number;
  discountRate?: number;
  discountMinTotal?: number;
  celebrationKey: string;
  voucher?: { member: boolean; balance: number; before?: number; used?: number; after?: number };
};

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** 이미 축하를 재생한 키 (최대 50개, 오래된 것부터 제거) */
const PLAYED_MAX = 50;
const COLORS = ["41 72% 62%", "168 62% 58%", "350 70% 72%", "40 30% 96%", "28 90% 66%"];
const BURSTS = [
  { x: "12%", y: "30%", d: 0 },
  { x: "86%", y: "26%", d: 0.25 },
  { x: "50%", y: "18%", d: 0.5 },
];

/** 표시 판단만 공유한다(금액 계산 없음). 부모 레이아웃이 혜택 유무에 맞추도록 쓴다. */
export function customerBenefitsMode(p: Pick<CustomerBenefitsProps, "discountAmount" | "voucher">): "discount" | "voucher" | "both" | null {
  const used = !!p.voucher && ok(p.voucher.used) && p.voucher.used > 0;
  const disc = !used && ok(p.discountAmount) && p.discountAmount > 0;
  const vou = !!p.voucher && (p.voucher.member || used);
  return disc && vou ? "both" : disc ? "discount" : vou ? "voucher" : null;
}

export function CustomerBenefits({ subtotal, discountAmount, total, discountRate, discountMinTotal, celebrationKey, voucher }: CustomerBenefitsProps) {
  const played = useRef<string[]>([]);
  const [burstKey, setBurstKey] = useState<string | null>(null);
  // 회원 여부와 실제 정액권 사용은 다르다. 실제 사용(used>0)일 때만 할인 배너를 숨긴다.
  const voucherUsed = !!voucher && ok(voucher.used) && voucher.used > 0;
  const hasDiscount = !voucherUsed && ok(discountAmount) && discountAmount > 0;
  const showVoucher = !!voucher && (voucher.member || voucherUsed);

  useEffect(() => {
    setBurstKey(null);
    if (!hasDiscount || !celebrationKey) return;
    if (played.current.includes(celebrationKey)) return;
    played.current.push(celebrationKey);
    if (played.current.length > PLAYED_MAX) played.current.splice(0, played.current.length - PLAYED_MAX);
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    setBurstKey(celebrationKey);
    const t = window.setTimeout(() => setBurstKey(k => (k === celebrationKey ? null : k)), 2000);
    return () => window.clearTimeout(t);
  }, [hasDiscount, celebrationKey]);

  const voucherCard = showVoucher && voucher ? (() => {
    const full = ok(voucher.before) && ok(voucher.used) && ok(voucher.after);
    if (!full) return (
      <section className="k99cb k99cb--voucher k99cb--brief" aria-live="polite" data-testid="customer-benefits-voucher">
        <span className="k99cb__tag">정액권</span>
        <p className="k99cb__brief" data-testid="text-voucher-member">{voucher.member ? "정액권 회원" : "정액권 비회원"}</p>
        <p className="k99cb__brief k99cb__brief--num">현재 잔액 <b data-testid="text-voucher-balance">{won(voucher.balance)}</b></p>
      </section>
    );
    return (
      <section className="k99cb k99cb--voucher" aria-live="polite" data-testid="customer-benefits-voucher">
        <span className="k99cb__tag">정액권</span>
        <p className="k99cb__msg" data-testid="text-voucher-member">{voucher.member ? "정액권 회원입니다" : "정액권 회원이 아닙니다"}</p>
        <dl className="k99cb__rows">
          <div className="k99cb__row"><dt>현재 잔액</dt><dd data-testid="text-voucher-balance">{won(voucher.balance)}</dd></div>
          {full && <>
            <div className="k99cb__row"><dt>사용 전 잔액</dt><dd data-testid="text-voucher-before">{won(voucher.before!)}</dd></div>
            <div className="k99cb__row k99cb__row--minus"><dt>이번 사용</dt><dd data-testid="text-voucher-used">-{won(voucher.used!)}</dd></div>
            <div className="k99cb__row k99cb__row--total"><dt>사용 후 잔액</dt><dd data-testid="text-voucher-after">{won(voucher.after!)}</dd></div>
          </>}
        </dl>
      </section>
    );
  })() : null;

  if (!hasDiscount) return voucherCard;

  const minText = ok(discountMinTotal) ? `${Math.round(discountMinTotal).toLocaleString("ko-KR")}원 이상 접수로 ` : "";
  const rateText = ok(discountRate) ? `${discountRate}% 할인되었습니다.` : "할인되었습니다.";

  const discountCard = (
    <section className="k99cb" role="status" aria-live="polite" data-testid="customer-benefits-discount">
      {burstKey === celebrationKey && (
        <div className="k99cb__fx" aria-hidden="true" key={burstKey}>
          {BURSTS.map((b, bi) => (
            <span key={bi} className="k99cb__burst" style={{ left: b.x, top: b.y }}>
              {Array.from({ length: 14 }, (_, i) => (
                <span key={i} className="k99cb__spark" style={{
                  "--k99cb-a": `${(360 / 14) * i + bi * 9}deg`,
                  "--k99cb-r": `${60 + ((i * 37) % 50)}px`,
                  "--k99cb-d": `${b.d}s`,
                  "--k99cb-c": COLORS[(i + bi) % COLORS.length],
                } as CSSProperties} />
              ))}
            </span>
          ))}
        </div>
      )}
      <div className={burstKey === celebrationKey ? "k99cb__pop" : undefined}>
        <span className="k99cb__tag">할인 적용</span>
        <p className="k99cb__msg" data-testid="text-discount-message">축하합니다! <b>{minText}{rateText}</b></p>
      </div>
      <dl className="k99cb__rows">
        <div className="k99cb__row"><dt>할인 전 금액</dt><dd className="k99cb__strike" data-testid="text-discount-subtotal">{won(subtotal)}</dd></div>
        <div className="k99cb__row k99cb__row--minus"><dt>할인액</dt><dd data-testid="text-discount-amount">-{won(discountAmount)}</dd></div>
        <div className="k99cb__row k99cb__row--total"><dt>최종 세탁비</dt><dd data-testid="text-discount-total">{won(total)}</dd></div>
      </dl>
    </section>
  );
  return voucherCard ? <div className="k99cb-stack">{discountCard}{voucherCard}</div> : discountCard;
}
