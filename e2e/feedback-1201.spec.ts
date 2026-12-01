import { test, expect, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'

/**
 * 2026-12-01 요청 — AO260906: 매입금 21만 + 부가세 2.1만인데 총매입이 비어 있어 위 매입 합계·미결산 내역에서 부가세가 빠졌다.
 * 저장하면 비어 있는 총매출·총매입을 금액+부가세로 채운다.
 */
const ADMIN = { email: 'admin@askim.local', password: 'askim2026!' }
const Y = 2031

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

test.beforeAll(() => {
  execSync('npx tsx scripts/e2e-cleanup.ts', { stdio: 'inherit' })
  const [{ id: cp }] = JSON.parse(sqlRun(`insert into counterparty (name) values ('E2E거래처1201') returning id`))
  const [{ id: cat }] = JSON.parse(sqlRun(`select id from deal_category order by display_order limit 1`))
  sqlRun(
    `insert into deal (deal_code, item_name, accrual_year, accrual_month, settlement_year, settlement_month, status, category_id, issuer_counterparty_id, supplier_counterparty_id, sales_amount_net, sales_vat, sales_amount_gross, purchase_amount_net, purchase_vat, purchase_amount_gross, purchase_paid_status) values ` +
      `('E2E1201-GROSS', 'E2E거래1201', ${Y}, 11, ${Y}, 11, 'confirmed', ${cat}, '${cp}', '${cp}', 400000, 40000, null, 210000, 21000, null, 'pending')`,
  )
})
test.afterAll(() => {
  execSync('npx tsx scripts/e2e-cleanup.ts', { stdio: 'inherit' })
})

test('총매출·총매입이 비어 있는 거래를 저장하면 금액+부가세로 채워지고, 위 합계에 부가세가 들어간다', async ({ page }) => {
  const [{ id }] = JSON.parse(sqlRun(`select id from deal where deal_code='E2E1201-GROSS'`))
  await login(page)
  await page.goto(`/deals/${id}`)
  await page.getByRole('button', { name: '확정저장' }).click()
  await expect(page.getByText('저장되었습니다')).toBeVisible()
  await expect
    .poll(() => JSON.parse(sqlRun(`select sales_amount_gross::int s, purchase_amount_gross::int p from deal where deal_code='E2E1201-GROSS'`))[0])
    .toEqual({ s: 440000, p: 231000 })

  await page.goto(`/deals?year=${Y}&q=E2E1201`)
  await expect(page.locator('[data-card="매입 합계"]')).toContainText('231,000')
  await expect(page.locator('[data-card="매출 합계"]')).toContainText('440,000')
})
