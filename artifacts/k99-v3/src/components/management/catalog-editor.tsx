import { useEffect, useState } from "react";
import { useDeleteCatalogItem, useSaveCatalogItem, type CatalogItem } from "@workspace/api-client-react";
import { useRefresh } from "@/hooks/use-k99";
import { errMsg, uid } from "@/lib/k99";
import { catalogGroups, compareCatalogNames } from "@/lib/catalog-groups";

export function CatalogEditor({ catalog }: { catalog: CatalogItem[] }) {
  return <div className="space-y-4">
    <p className="rounded border bg-accent/40 p-3 text-sm">접수 품목 추가와 같은 가격표입니다. 첨부 엑셀 분류와 가나다순으로 표시합니다. 니트·바지·스커트·남방·조끼 기본 단가는 일반 15,000원 / 프리미엄 24,000원이며, 하프패딩은 39,000원 / 48,000원입니다. 엑셀에 없는 기존 품목·운동화·어그는 보존했습니다. 저장은 새로 추가하는 품목부터 적용되며 과거 접수 금액은 바뀌지 않습니다.</p>
    <p className="rounded border p-3 text-sm">품목 추가 · 품목 수정 · 변경 저장 · 품목 삭제를 관리합니다. 삭제는 확인 후 신규 선택 목록에서만 제외하며 과거 접수·금액은 보존합니다. 같은 분류·이름의 중복은 관리자 저장값, 높은 변경 버전 순으로 하나만 표시합니다. 공백·영문 대소문자 차이는 같은 이름으로 인식합니다.</p>
    <div className="grid items-start gap-4 xl:grid-cols-2">{[false, true].map(shoes => <section key={String(shoes)} className="sector p-4 space-y-3">
      <h3 className="font-semibold">{shoes ? "운동화 · 신발 단가 변경 / 품목 추가" : "세탁물 일반 · 프리미엄 단가 변경 / 품목 추가"}</h3>
      <CatalogRow shoes={shoes} />
    </section>)}</div>
    <div className="max-h-[65vh] overflow-auto space-y-4" data-testid="catalog-category-groups">
      {catalogGroups(catalog).map(group => <section key={group.category} className="rounded-lg border bg-card">
        <h3 className="sticky top-0 z-10 rounded-t-lg border-b bg-muted px-4 py-3 font-semibold">{group.category} <span className="text-xs font-normal text-muted-foreground">· {group.items.length}개 품목</span></h3>
        <div className="grid gap-2 p-3 xl:grid-cols-2">{group.items.map(item => <CatalogRow key={item.id} item={item} shoes={/운동화|신발/.test(item.category)} />)}</div>
      </section>)}
    </div>
  </div>;
}
function CatalogRow({ item, shoes }: { item?: CatalogItem; shoes: boolean }) {
  const initial = (c?: CatalogItem) => ({ name: c?.name ?? "", category: c?.category ?? (shoes ? "운동화" : "상의"), price: c ? String(c.price) : "", premium: c ? String(c.premiumPrice ?? c.price) : "", revision: c?.revision ?? 0 });
  const [form, setForm] = useState(() => initial(item)), [dirty, setDirty] = useState(false), [error, setError] = useState("");
  const save = useSaveCatalogItem(), remove = useDeleteCatalogItem(), refresh = useRefresh();
  const busy = save.isPending || remove.isPending;
  useEffect(() => { if (!dirty) setForm(initial(item)); }, [item?.revision, item?.price, item?.premiumPrice, item?.name, item?.category]);
  const change = (key: keyof typeof form, value: string) => { setForm(f => ({ ...f, [key]: value })); setDirty(true); };
  const submit = async () => {
    if (busy) return;
    setError("");
    if (!form.name.trim() || !form.category.trim() || !/^\d+$/.test(form.price) || (!shoes && !/^\d+$/.test(form.premium))) { setError("품목명·분류와 정수 금액을 입력하세요."); return; }
    try {
      const result = await save.mutateAsync({ id: item?.id ?? uid(), data: { name: form.name, category: form.category, price: Number(form.price), premiumPrice: Number(shoes ? form.price : form.premium), expectedRevision: form.revision } });
      setForm(initial(item ? result : undefined)); setDirty(false);
      await refresh();
    } catch (e) { setError(errMsg(e)); }
  };
  const deleteItem = async () => {
    if (!item || busy) return;
    if (!window.confirm(`‘${item.name}’ 품목을 삭제할까요?\n신규 접수·품목 선택 목록에서만 제외됩니다.\n같은 분류·이름의 중복도 함께 제외되며, 과거 접수의 품목·세탁비는 그대로 보존됩니다.`)) return;
    setError("");
    try {
      await remove.mutateAsync({ id: item.id, data: { expectedRevision: form.revision } });
      await refresh();
    } catch (e) { setError(errMsg(e)); }
  };
  return <div className="rounded border p-3 space-y-2 text-xs" data-testid={item ? `catalog-row-${item.id}` : shoes ? "catalog-new-shoe" : "catalog-new-garment"}>
    <div className="flex flex-wrap gap-2">
      <input className="field min-w-0 flex-1" aria-label="품목명" placeholder={item ? "품목명" : "새 품목 이름"} maxLength={80} value={form.name} onChange={e => change("name", e.target.value)} disabled={busy} />
      {!item && !shoes && <select className="field !w-auto" aria-label="새 품목 분류" value={form.category} onChange={e => change("category", e.target.value)}>{["상의", "하의", "아우터", "정장·원피스·기타", "침구", "기타"].sort(compareCatalogNames).map(c => <option key={c}>{c}</option>)}</select>}
    </div>
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1">{shoes ? "품목 단가" : "일반 단가"}<input className="field num mt-1" aria-label={shoes ? "품목 단가" : "일반 단가"} inputMode="numeric" type="number" min={0} max={10000000} value={form.price} disabled={busy} onChange={e => change("price", e.target.value)} /></label>
      {!shoes && <label className="min-w-0 flex-1">프리미엄 단가<input className="field num mt-1" aria-label="프리미엄 단가" inputMode="numeric" type="number" min={0} max={10000000} value={form.premium} disabled={busy} onChange={e => change("premium", e.target.value)} /></label>}
      <button className="chip" disabled={!dirty || busy} onClick={() => void submit()}>{save.isPending ? "저장 중" : item ? "변경 저장" : "품목 추가"}</button>
      {item && <button type="button" className="chip !border-red-700 !bg-red-50 !text-red-800 font-bold" disabled={busy} onClick={() => void deleteItem()} aria-label={`${item.name} 품목 삭제`} data-testid={`button-delete-catalog-${item.id}`}>{remove.isPending ? "삭제 중" : "삭제"}</button>}
      {dirty && item && <button className="chip" disabled={busy} onClick={() => { setForm(initial(item)); setDirty(false); setError(""); }}>변경 취소</button>}
    </div>
    {item && <p className="text-muted-foreground">{item.category} · {item.source}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </div>;
}
