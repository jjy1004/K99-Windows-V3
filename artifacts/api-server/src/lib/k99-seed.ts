import type { PreviewState } from "./k99-types";
import { DEFAULT_ARCHIVE_ROOT } from "./k99-paths";

export const catalog = [
  { id: "shirt", name: "와이셔츠", category: "상의", price: 3500, icon: "shirt" },
  { id: "knit", name: "니트·스웨터", category: "상의", price: 8000, icon: "shirt" },
  { id: "blouse", name: "블라우스", category: "상의", price: 7000, icon: "shirt" },
  { id: "tshirt", name: "티셔츠", category: "상의", price: 5000, icon: "shirt" },
  { id: "pants", name: "바지", category: "하의", price: 6000, icon: "trousers" },
  { id: "skirt", name: "스커트", category: "하의", price: 6500, icon: "skirt" },
  { id: "jacket", name: "재킷", category: "아우터", price: 12000, icon: "jacket" },
  { id: "coat", name: "코트", category: "아우터", price: 20000, icon: "coat" },
  { id: "padding", name: "패딩", category: "아우터", price: 25000, icon: "jacket" },
  { id: "dress", name: "원피스", category: "원피스", price: 15000, icon: "dress" },
  { id: "sneaker", name: "운동화 일반 세탁", category: "운동화", price: 9000, icon: "shoe" },
  { id: "luxury-shoe", name: "명품 운동화", category: "운동화", price: 35000, icon: "shoe" },
  { id: "sneaker-premium", name: "운동화 프리미엄 세탁", category: "운동화", price: 18000, icon: "shoe" },
  { id: "ugg-sandal", name: "어그부츠 샌들", category: "운동화", price: 39000, icon: "shoe" },
  { id: "ugg-half-boots", name: "하프 어그 부츠", category: "운동화", price: 49000, icon: "shoe" },
];

export function initialState(): PreviewState {
  const now = new Date().toISOString();
  const customers = [
    { id: "demo-1", name: "김서연", phone: "010-0000-1001", note: "시험 고객 · 니트는 접어서 보관해 주세요.", visits: 12, balance: 85000, lastVisit: now },
    { id: "demo-2", name: "이준호", phone: "010-0000-1002", note: "시험 고객 · 소매 오염 확인", visits: 7, balance: 30000, lastVisit: now },
    { id: "demo-3", name: "박지우", phone: "010-0000-1003", note: "시험 고객 · 운동화 끈 분리 세탁", visits: 3, balance: 0, lastVisit: now },
  ];
  return {
    sequence: 3, customers,
    settings: {
      storeName: "K99 과천매장", phone: "", archiveRoot: DEFAULT_ARCHIVE_ROOT,
      tagEnabled: true, footswitchKey: "F8",
      prescriptionUrl: "", pricingUrl: "", diaryUrl: "", videoUrl: "",
    },
    orders: customers.map((c, i) => {
      const selections = [[catalog[1]!, catalog[6]!], [catalog[0]!, catalog[4]!], [catalog[10]!]][i]!;
      return {
        id: `demo-order-${i + 1}`, number: `가-${String(i + 1).padStart(3, "0")}`,
        customerId: c.id, customerName: c.name, customerPhone: c.phone,
        items: selections.map((item, j) => ({
          id: `demo-item-${i}-${j}`, name: item.name, category: item.category,
          quantity: 1, price: item.price, note: j === 0 ? "촬영 후 소재 확인" : "", material: "", color: "",
        })),
        status: "draft" as const, paymentMethod: "unpaid" as const,
        total: selections.reduce((sum, item) => sum + item.price, 0),
        createdAt: new Date(Date.now() - i * 12 * 60000).toISOString(),
        note: "", photos: [], voucherCharged: 0,
      };
    }),
    voucherLedger: [], photoFiles: {},
  };
}
