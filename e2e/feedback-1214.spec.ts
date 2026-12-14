import { test, expect, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'

/**
 * 2026-12-14 요청
 * ① 매출장표 (세금) 행도 변동비처럼 바탕색·굵은 글씨
 * ② 결산연월일을 261030 처럼 숫자만 써도 된다 — 목록 '행 추가'와 목록 칸 수정 모두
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
const sqlRun = (q: string) =>
  execSync(`npx tsx -e "import('./scripts/_env').then(async()=>{const {db}=await import('@/lib/db/client');const {sql}=await import('drizzle-orm');const r=await db.execute(sql.raw(process.env.Q));console.log(JSON.stringify(r.rows??r));process.exit(0)})"`, { env: { ...process.env, Q: q } }).toString().trim().split('\n').pop()!
const settlementOf = (code: string) => JSON.parse(sqlRun(`select settlement_year y, settlement_month m, settlement_day d from deal where deal_code='${code}' and deleted_at is null`))[0]

test.beforeAll(() => execSync('npx tsx scripts/e2e-cleanup.ts', { stdio: 'inherit' }))
test.afterAll(() => execSync('npx tsx scripts/e2e-cleanup.ts', { stdio: 'inherit' }))

test('① 매출장표 — (세금) 행이 변동비 행과 같은 바탕색·굵은 글씨', async ({ page }) => {
  await login(page)
  await page.goto('/reports/ledger?year=2026&half=h1')
  const variable = page.locator('[data-slot=ledger-table] tr[data-row=variable]')
  const tax = page.locator('[data-slot=ledger-table] tr').filter({ has: page.locator('td:first-child', { hasText: /^\(세금\)$/ }) })
  await expect(tax).toHaveCount(1)
  const look = (row: typeof tax) => row.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, weight: getComputedStyle(el.querySelector('td')!).fontWeight }))
  const [v, t] = [await look(variable), await look(tax)]
  expect(t).toEqual(v)
  expect(Number(t.weight)).toBeGreaterThanOrEqual(600)
  // 일반 과목 행(복리후생비)은 그대로 흰 바탕·보통 글씨
  const plain = page.locator('[data-slot=ledger-table] tr').filter({ has: page.locator('td:first-child', { hasText: /^\(복리후생비\)$/ }) })
  expect((await look(plain)).bg).not.toEqual(v.bg)
})

test('② 결산연월일 숫자만 — 행 추가 261030·2611, 목록 칸 수정 261130', async ({ page }) => {
  await login(page)
  await page.goto('/deals')
  await page.getByRole('button', { name: /행 추가/ }).click()
  const code = page.getByPlaceholder('AM260917-1')
  const settle = page.getByLabel('결산연월일', { exact: true })
  const save = page.getByRole('button', { name: '저장', exact: true })
  await page.getByLabel('상품구분 *').selectOption({ index: 1 })
  const add = async (c: string, s: string) => {
    await code.fill(c)
    await page.getByLabel('품목명', { exact: true }).fill('E2E거래1214') // 정리 스크립트가 지우는 이름
    await settle.fill(s)
    await save.click()
    await expect(page.getByText(`거래 등록: ${c}`)).toBeVisible()
  }
  await add('E2E1214-A', '261030')
  await expect.poll(() => settlementOf('E2E1214-A')).toEqual({ y: 2026, m: 10, d: 30 })
  await add('E2E1214-B', '2611')
  await expect.poll(() => settlementOf('E2E1214-B')).toEqual({ y: 2026, m: 11, d: null })

  // 없는 날짜는 여전히 막힌다
  await code.fill('E2E1214-X')
  await settle.fill('260230')
  await save.click()
  await expect(page.getByText('결산연월일은 261030 또는 2026-10-30 처럼 입력해 주세요')).toBeVisible()

  // 목록 칸에서도 숫자만
  await page.goto('/deals?year=all&q=E2E1214-B')
  const row = page.locator('tbody tr[data-row-id]').filter({ hasText: 'E2E1214-B' })
  await row.getByTitle('클릭해서 결산연월일 수정').click()
  await row.getByLabel('결산연월일 입력').fill('261130')
  await row.getByLabel('결산연월일 입력').press('Enter')
  await expect(row).toContainText('2026-11-30')
  await expect.poll(() => settlementOf('E2E1214-B')).toEqual({ y: 2026, m: 11, d: 30 })
})
