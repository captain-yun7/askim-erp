import { test, expect, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'

/**
 * 2026-12-17 요청
 * ① 거래 검색을 걸고 다른 메뉴에 갔다가 돌아와도 검색이 남아 있음 → 다른 메뉴에서 뒤로가기로 오면 비움 (거래 화면에서 돌아올 땐 유지)
 * ② 거래코드로 찾고 지운 뒤 칸 필터로 찾으면 0건 (새로고침하면 나옴) → 검색칸을 비우면 바로 해제
 * ③ 매출처 없음·실광고주 빈칸인데 광고주가 뜸 → 예전 광고주 거래처 칸이 남아 있던 것, 저장할 때 비움
 */
const ADMIN = { email: 'admin@askim.local', password: 'askim2026!' }

async function login(page: Page) {
  await page.context().clearCookies()
  await page.goto('/login')
  await page.fill('#email', ADMIN.email)
  await page.fill('#password', ADMIN.password)
  await page.getByRole('button', { name: '로그인' }).click()
  await page.waitForURL((u) => u.pathname !== '/login')
}
async function openDeals(page: Page, query = '') {
  await page.goto(`/deals${query}`)
  await page.locator('[data-bulk-ready]').waitFor({ timeout: 30_000 })
  const btn = page.locator('[data-overdue-dialog]').getByRole('button', { name: '확인' })
  if (await btn.isVisible({ timeout: 1500 }).catch(() => false)) await btn.click()
}
const sqlRun = (q: string) =>
  execSync(`npx tsx -e "import('./scripts/_env').then(async()=>{const {db}=await import('@/lib/db/client');const {sql}=await import('drizzle-orm');const r=await db.execute(sql.raw(process.env.Q));console.log(JSON.stringify(r.rows??r));process.exit(0)})"`, { env: { ...process.env, Q: q } }).toString().trim().split('\n').pop()!
const rows = (page: Page) => page.locator('[data-slot=deals-scroll] tbody tr:has(td:first-child a)')
const search = (page: Page) => page.getByPlaceholder('거래코드, 거래처, 품목 검색...')
const menu = (page: Page, name: string) => page.locator('aside').getByRole('link', { name, exact: true })

test.beforeAll(() => execSync('npx tsx scripts/e2e-fixture-0916.ts', { stdio: 'inherit' }))
test.afterAll(() => execSync('npx tsx scripts/e2e-cleanup.ts', { stdio: 'inherit' }))

test('① 다른 메뉴에 갔다가 뒤로가기로 오면 검색이 비고, 거래 화면에서 돌아오면 그대로', async ({ page }) => {
  await login(page)
  await openDeals(page, '?year=all')
  await search(page).fill('E2E0916-LEAD')
  await search(page).press('Enter')
  await expect(rows(page)).toHaveCount(1)

  await rows(page).first().locator('td:first-child a').click()
  await page.waitForURL(/\/deals\/[0-9a-f-]{36}/)
  await page.goBack()
  await expect(page).toHaveURL(/q=E2E0916-LEAD/)
  await expect(search(page)).toHaveValue('E2E0916-LEAD')

  await menu(page, '거래처').click()
  await page.waitForURL(/\/counterparties/)
  await page.goBack()
  await expect(page).toHaveURL((u) => u.pathname === '/deals' && !u.searchParams.has('q'))
  await expect(search(page)).toHaveValue('')
})

test('② 검색칸을 지우면 바로 해제 — 이어서 칸 필터로 찾으면 나온다', async ({ page }) => {
  await login(page)
  await openDeals(page, '?year=all')
  await search(page).fill('E2E0916-LEAD')
  await search(page).press('Enter')
  await expect(rows(page)).toHaveCount(1)
  await search(page).fill('')
  await expect(page).not.toHaveURL(/q=/)
  const item = page.getByPlaceholder('품목명 검색')
  await item.fill('E2E거래0916-팀원')
  await item.press('Enter')
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page).first()).toContainText('E2E0916-MEMBER')
})

test('③ 예전 광고주 칸이 남은 거래 — 실광고주를 비워 저장하면 목록에 광고주가 안 뜬다', async ({ page }) => {
  sqlRun(`update deal set advertiser_name = null, advertiser_counterparty_id = (select id from counterparty where name = 'E2E거래처0916-B') where deal_code = 'E2E0916-LEAD'`)
  await login(page)
  await openDeals(page, '?year=all&fCode=E2E0916-LEAD')
  await expect(rows(page).first()).toContainText('→ E2E거래처0916-B')

  await rows(page).first().locator('td:first-child a').click()
  await page.waitForURL(/\/deals\/[0-9a-f-]{36}/)
  await expect(page.getByPlaceholder(/실광고주/)).toHaveValue('')
  await page.getByRole('button', { name: '확정저장' }).click()
  await page.waitForURL((u) => u.pathname === '/deals')
  await openDeals(page, '?year=all&fCode=E2E0916-LEAD')
  await expect(rows(page).first()).not.toContainText('E2E거래처0916-B')
  const [d] = JSON.parse(sqlRun(`select advertiser_counterparty_id from deal where deal_code = 'E2E0916-LEAD'`))
  expect(d.advertiser_counterparty_id).toBeNull()
})
