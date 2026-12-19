/** 전각 숫자·기호·전각 공백·긴 대시를 반각으로 정규화한다. */
export function normalizeFullwidth(value) {
  return String(value ?? "")
    .normalize("NFC")
    .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, " ")
    .replace(/[\u2010-\u2015\u2212\uFE63\uFF0D]/g, "-");
}

/** 이름·검색어 비교용 정규화: 전각→반각 변환 후 연속 공백을 1칸으로 정리한다. */
export function normalizeLookupText(value) {
  return normalizeFullwidth(value).replace(/\s+/g, " ").trim();
}

/** 엑셀에서 사라진 국내 전화번호의 선행 0만, 알려진 번호 체계일 때 복구한다. */
const invalid = message => Object.assign(new Error(message), { status: 400 });
export function importPhone(value) {
  let s = normalizeFullwidth(value).trim().replace(/^'/, "");
  if (/[가-힣ㄱ-ㅎㅏ-ㅣ]/u.test(s)) throw invalid("전화번호 열에는 한글 이름·설명·단위를 붙이지 마세요. 이름은 이름 열에, 설명은 특이사항 열에 분리한 뒤 다시 확인하세요.");
  if (/^[1-9]\d*(?:\.\d+)?e\+\d+$/i.test(s) && Number.isSafeInteger(Number(s))) s = String(Number(s));
  s = s.replace(/[\s().-]/g, "");
  if (/^\+82\d+$/.test(s)) s = "0" + s.slice(3).replace(/^0/, "");
  if (!s.startsWith("0") && /^(?:1[016789]\d{7,8}|2\d{7,8}|(?:3[1-3]|4[1-4]|5[1-5]|6[1-4]|70)\d{7,8})$/.test(s)) s = "0" + s;
  if (!/^0\d{8,10}$/.test(s)) throw invalid("전화번호를 확인하세요. 불명확한 번호는 임의로 복구하지 않습니다.");
  return s;
}

/** 날짜만 있는 원본은 한국 날짜로 고정한다. 빈칸은 오늘로 추정하지 않는다. */
export function importDate(value, date1904 = false) {
  if (value === undefined || value === null || String(value).trim() === "") return undefined;
  if (value instanceof Date && !Number.isFinite(value.getTime())) throw invalid("날짜 값을 확인하세요.");
  let s = value instanceof Date ? value.toISOString().slice(0, 10) : String(value).trim().replace(/\.\s*$/, "");
  const shortDate = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (shortDate) {
    const [, a, b, year] = shortDate;
    if (Number(a) <= 12 && Number(b) <= 12 && Number(a) !== Number(b)) throw invalid("일·월 순서가 모호합니다. 연-월-일로 입력하세요.");
    s = Number(a) > 12 ? `${year}-${b}-${a}` : `${year}-${a}-${b}`;
  }
  if (/^\d{1,5}(?:\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if ((!date1904 && (serial < 1 || Math.floor(serial) === 60)) || serial > 100000) throw invalid("엑셀 날짜 일련번호를 확인하세요.");
    const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
    s = new Date(base + Math.floor(serial) * 86400000).toISOString().slice(0, 10);
  }
  let match = /^(\d{4})[-/.년]\s*(\d{1,2})[-/.월]\s*(\d{1,2})(?:일)?(?:T.*|\s.*)?$/.exec(s);
  if (!match) match = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (!match) throw invalid("날짜는 연-월-일 또는 엑셀 날짜 형식으로 입력하세요.");
  const [, year, month, day] = match;
  const y = Number(year), m = Number(month), d = Number(day);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2200 || date.getUTCFullYear() !== y || date.getUTCMonth() + 1 !== m || date.getUTCDate() !== d) throw invalid("존재하지 않거나 지원 범위를 벗어난 날짜입니다.");
  return `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T00:00:00+09:00`;
}
