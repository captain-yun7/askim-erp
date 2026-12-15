import './_env'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { dealCategory } from '@/lib/db/schema'

/**
 * 2026-12-15 요청: 목표군 미지정이던 상품구분을 새 목표군(협찬·팝업·기타)에 연결
 *   DRY_RUN=1 npx tsx scripts/fix-1215.ts   (먼저 확인)
 */
const DRY = process.env.DRY_RUN === '1'
const MAP: Record<string, string> = { sponsorship_self: 'sponsorship', popup: 'popup', etc_self: 'etc' }

async function main() {
  for (const [code, group] of Object.entries(MAP)) {
    const [c] = await db.select({ nameKo: dealCategory.nameKo, planGroup: dealCategory.planGroup }).from(dealCategory).where(eq(dealCategory.code, code))
    if (!c) { console.log(`${code}: 없음`); continue }
    console.log(`${c.nameKo}: ${c.planGroup ?? '미지정'} → ${group}`)
    if (!DRY && c.planGroup !== group) await db.update(dealCategory).set({ planGroup: group }).where(eq(dealCategory.code, code))
  }
  console.log(DRY ? '(DRY_RUN)' : '완료')
  process.exit(0)
}

main()
