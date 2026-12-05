export const TAG_COLORS = ["흰색", "유색"];
export const TAG_MATERIALS = ["면", "울", "실크", "나일론", "폴리에스테르", "가죽"];

export function tagItemOptions(item?: { material?: string; color?: string }) {
  const material = item?.material === "폴리에스터" ? "폴리에스테르" : item?.material;
  return { material: TAG_MATERIALS.includes(material ?? "") ? material! : "",
    color: TAG_COLORS.includes(item?.color ?? "") ? item!.color! : "" };
}

export function validTagOptions(material: string, color: string) {
  return (!material || TAG_MATERIALS.includes(material)) && (!color || TAG_COLORS.includes(color));
}

/** 동일 품목의 색조는 고정하며 선택한 카드만 명도를 높이고 채도를 낮춘다. */
export function tagItemCardColors(index: number, selected: boolean) {
  const hue = (index * 137.508 + 35) % 360;
  return { background: `hsl(${hue.toFixed(2)} ${selected ? 42 : 65}% ${selected ? 95 : 76}%)`,
    border: selected ? "#172554" : `hsl(${hue.toFixed(2)} 55% 35%)` };
}
