export const MAIN_TABS = [
  { id: "intake", href: "/", label: "접수" },
  { id: "inspection", href: "/inspection", label: "세탁·검수" },
  { id: "delivery", href: "/delivery", label: "완성 의류·출고" },
  { id: "recentDelivery", href: "/recent-deliveries", label: "2일 출고" },
  { id: "management", href: "/management", label: "통합관리센터" },
  { id: "help", href: "/help", label: "도움말" },
  { id: "settings", href: "/settings", label: "매장 맞춤 설정" },
] as const;

export function isActiveMainTab(location: string, href: string) {
  const pathname = location.split(/[?#]/)[0]!.replace(/\/+$/, "") || "/";
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
