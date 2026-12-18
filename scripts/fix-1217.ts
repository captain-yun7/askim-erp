import './_env'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/client'

/**
 * 2026-12-17 요청: 매출처 없음·실광고주 빈칸인데 목록에 광고주가 뜸
 * 원인 — 예전 광고주 거래처 칸(advertiser_counterparty_id)이 복사로 따라와 남아 있었다.
 * 실광고주를 advertiser_name 하나로 정리한다.
 *   1) AW261202 는 사용자가 실광고주를 지웠으므로 예전 칸도 비움
 *   2) 실광고주가 비어 있고 예전 칸만 있는 거래는 그 이름을 실광고주로 옮김
 *   3) 예전 칸 전부 비움 (실광고주가 우선 표시되던 값이라 화면 변화 없음)
 *   DRY_RUN=1 npx tsx scripts/fix-1217.ts   (먼저 확인)
 */
const DRY = process.env.DRY_RUN === '1'

async function main() {
  const rows = await db.execute<{ deal_code: string; entity: string; advertiser_name: string | null; legacy: string }>(sql`
    select d.deal_code, d.entity, d.advertiser_name, c.name as legacy
    from deal d join counterparty c on c.id = d.advertiser_counterparty_id
    where d.advertiser_name is null`)
  for (const r of rows) console.log(`${r.entity} ${r.deal_code}: 실광고주 비어 있음, 예전 칸 "${r.legacy}" → ${r.deal_code === 'AW261202' ? '비움' : '실광고주로 옮김'}`)
  const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int n from deal where advertiser_counterparty_id is not null`)
  console.log(`예전 칸이 있는 거래 ${n}건 → 비움`)
  if (DRY) return console.log('(DRY_RUN)'), process.exit(0)

  await db.transaction(async (tx) => {
    await tx.execute(sql`update deal set advertiser_counterparty_id = null where deal_code = 'AW261202' and entity = 'kr' and advertiser_name is null`)
    await tx.execute(sql`
      update deal d set advertiser_name = c.name
      from counterparty c
      where c.id = d.advertiser_counterparty_id and d.advertiser_name is null`)
    await tx.execute(sql`update deal set advertiser_counterparty_id = null where advertiser_counterparty_id is not null`)
  })
  console.log('완료')
  process.exit(0)
}

main()
