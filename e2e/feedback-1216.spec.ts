import { test, expect, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'

/** 2026-12-16 요청: 매출·매입 비고가 거래 엑셀 내보내기에서도 보이게 — 금액 칸 메모 */
const ADMIN = { email: 'admin@askim.local', password: 'askim2026!' }

async function login(page: Page) {
  await page.context().clearCookies()
  await page.goto('/login')
  await page.fill('#email', ADMIN.email)
  await page.fill('#password', ADMIN.password)
  await page.getByRole('button', { name: '로그인' }).click()
  await page.waitForURL((u) => u.pathname !== '/login')
}
const sqlRun = (q: string) =>
  execSync(`npx tsx -e "import('./scripts/_env').then(async()=>{const {db}=await import('@/lib/db/client');const {sql}=await import('drizzle-orm');const r=await db.execute(sql.raw(process.env.Q));console.log(JSON.stringify(r.rows??r));process.exit(0)})"`, { env: { ...process.env, Q: q } }).toString().trim().split('\n').pop()!

test.beforeAll(() => execSync('npx tsx scripts/e2e-fixture-0916.ts', { stdio: 'inherit' }))
test.afterAll(() => execSync('npx tsx scripts/e2e-cleanup.ts', { stdio: 'inherit' }))

test('거래 엑셀 — 매출·매입 비고가 금액 칸 메모로', async ({ page }) => {
  const [first] = JSON.parse(sqlRun(`select deal_code from deal where deal_code like 'E2E0916%' and deleted_at is null order by deal_code limit 1`))
  sqlRun(`update deal set sales_memo='선금 50%', purchase_memo='법인카드 결제건' where deal_code='${first.deal_code}'`)

  await login(page)
  await page.goto(`/deals?fCode=${first.deal_code}&year=all`)
  await page.locator('[data-bulk-ready]').waitFor({ timeout: 30_000 })
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '엑셀 내보내기' }).first().click()])
  const ws = XLSX.read(readFileSync((await dl.path())!)).Sheets['거래']
  const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, defval: '' })
  const r = rows.findIndex((row) => row[0] === first.deal_code)
  expect(r).toBeGreaterThan(0)
  const note = (header: string) => ws[XLSX.utils.encode_cell({ r, c: rows[0].indexOf(header) })]?.c?.[0]?.t
  expect(note('매출')).toBe('매출 비고: 선금 50%')
  expect(note('매입')).toBe('매입 비고: 법인카드 결제건')
  // 비고 없는 칸엔 메모 없음
  expect(note('총매출(VAT 포함)')).toBeUndefined()
})
