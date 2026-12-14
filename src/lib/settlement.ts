/** 결산연월일 (2026-10-14 요청: 결산연월 → 결산연월일). 결산일은 비어 있을 수 있다 — 그때는 연월만 */
export function formatSettlement(year: number | null | undefined, month: number | null | undefined, day?: number | null): string {
  if (!year || !month) return '-'
  const ym = `${year}-${String(month).padStart(2, '0')}`
  return day ? `${ym}-${String(day).padStart(2, '0')}` : ym
}

/**
 * 결산연월일 입력 해석. 빈 문자열·'-' → 모두 null, 해석 불가·없는 날짜 → null 반환으로 거부.
 * 숫자만 써도 된다 (2026-12-14 요청): 261030·20261030 → 2026-10-30, 2610·202610 → 2026-10. 2026.10.30·26-10-30 도 된다.
 */
export function parseSettlement(text: string): { year: number | null; month: number | null; day: number | null } | null {
  const t = text.trim()
  if (t === '' || /^[-–—−]+$/.test(t)) return { year: null, month: null, day: null }
  const ok = (y: number, m: number, d: number | null) => (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && isValidSettlementDay(y, m, d) ? { year: y, month: m, day: d } : null)
  if (/^\d+$/.test(t)) {
    const n = (a: number, b: number) => Number(t.slice(a, b))
    if (t.length === 8) return ok(n(0, 4), n(4, 6), n(6, 8))
    // 6자리는 YYMMDD 먼저 (261030), 월이 안 맞으면 YYYYMM (202610)
    if (t.length === 6) return ok(2000 + n(0, 2), n(2, 4), n(4, 6)) ?? ok(n(0, 4), n(4, 6), null)
    if (t.length === 4) return ok(2000 + n(0, 2), n(2, 4), null)
    return null
  }
  const parts = t.split(/[-./\s]+/).filter(Boolean)
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null
  const y = Number(parts[0]) + (parts[0].length <= 2 ? 2000 : 0)
  return ok(y, Number(parts[1]), parts[2] ? Number(parts[2]) : null)
}

export function isValidSettlementDay(year: number | null | undefined, month: number | null | undefined, day: number | null | undefined): boolean {
  if (day == null) return true
  if (!year || !month) return false
  return day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
}
