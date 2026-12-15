/** 매출목표 그룹 — 엑셀 '26년 plan' 시트의 구분. 상품구분(deal_category.plan_group) N:1 매핑 */
export const PLAN_GROUPS = [
  { code: 'exclusive',       label: '에스킴 전속매체(외벽 외)' },
  { code: 'outwall_seongsu', label: '성수동 기존 외벽광고' },
  { code: 'outwall_other',   label: '성수동 外 외벽광고' },
  { code: 'han_river_bus',   label: '한강버스' },
  { code: 'overseas',        label: '해외매체 세일즈' },
  { code: 'sales_agency',    label: '영업대행' },
  { code: 'fanclub',         label: '팬클럽 매체' },
  { code: 'china',           label: '중국사업' },
  // 2026-12-15 요청: 목표군 미지정이던 협찬·팝업·기타도 구분으로
  { code: 'sponsorship',     label: '협찬' },
  { code: 'popup',           label: '팝업' },
  { code: 'etc',             label: '기타' },
] as const

export type PlanGroupCode = (typeof PLAN_GROUPS)[number]['code']
export const PLAN_GROUP_CODES = PLAN_GROUPS.map((g) => g.code) as [PlanGroupCode, ...PlanGroupCode[]]
export const PLAN_GROUP_LABEL = Object.fromEntries(PLAN_GROUPS.map((g) => [g.code, g.label])) as Record<PlanGroupCode, string>

export const PRIORITIES = ['상', '중', '하'] as const
export type Priority = (typeof PRIORITIES)[number]

/**
 * 거래 입력 때 고를 수 있는 상품구분 — 매출목표 구분에 연결된 것만 (2026-12-15 요청: IP·매입건 등은 입력 목록에서 뺌).
 * 이미 그 상품구분인 거래를 수정할 때는 현재 값을 유지할 수 있게 남긴다.
 */
export function selectableCategories<T extends { id: number; planGroup: string | null }>(cats: T[], keepId?: number | null): T[] {
  return cats.filter((c) => c.planGroup != null || c.id === keepId)
}
