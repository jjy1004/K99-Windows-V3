import assert from "node:assert/strict";
import { tagHtml } from "./k99";

const html = tagHtml({
  number: "검증-001", customerName: "시험<고객>", customerPhone: "010-0000-1234",
  createdAt: "2026-12-01T00:00:00Z",
  items: [
    { id: "one", name: "셔츠", category: "의류", quantity: 2, price: 1000, note: "", material: "면", color: "흰색" },
    { id: "two", name: "외투", category: "의류", quantity: 1, price: 2000, note: "", material: "울", color: "검정" },
  ],
}, { storeName: "검증 매장", phone: "", archiveRoot: "D:\\K99과천매장", tagEnabled: true, footswitchKey: "F8" });
assert.match(html, /width:30mm;min-height:50mm/);
assert.equal((html.match(/class="t"/g) ?? []).length, 3);
assert.match(html, /30mm 태그 문서 3매/);
assert.match(html, /시험&lt;고객&gt; 1234/);
assert.match(html, /소재 면/);
assert.match(html, /색상 흰색/);
assert.equal((html.match(/<svg /g) ?? []).length, 3);
assert.match(html, /<meta charset="utf-8">/);
assert.ok(!html.includes("시험<고객>"));
console.log("30mm 태그 규격·수량별 문서 생성·고객 및 소재 표시·문자 이스케이프 검사 통과");
