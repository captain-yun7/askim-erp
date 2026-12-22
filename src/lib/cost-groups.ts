/** 판관비 과목 그룹 — 매출장표(엑셀) 구조 기준 */
export const COST_GROUPS = ['fixed', 'variable', 'non_operating', 'excluded'] as const
export type CostGroup = (typeof COST_GROUPS)[number]

export const COST_GROUP_LABEL: Record<CostGroup, string> = {
  fixed: '고정비',
  variable: '변동비',
  non_operating: '판관비 외(세금 등)',
  excluded: '리포트 제외',
}

/** 기부금 리포트·엑셀 업로드가 코드로 찾아 쓰는 항목 — 지울 수 없다 (명칭은 바꿀 수 있음) */
export const PROTECTED_EXPENSE_CODES = ['donation', 'other_var']
