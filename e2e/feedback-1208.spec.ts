import { test, expect, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'

/** 2026-12-08 요청 — 목록 '행 추가'에서도 결산연월일을 바로 넣는다 (비워도 된다) */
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

test('행 추가 — 결산연월일을 넣으면 저장되고, 잘못 넣으면 막히고, 비우면 없이 저장', async ({ page }) => {
  await login(page)
  await page.goto('/deals')
  await page.getByRole('button', { name: /행 추가/ }).click()
  const code = page.getByPlaceholder('AM260917-1')
  const settle = page.getByLabel('결산연월일', { exact: true })
  const save = page.getByRole('button', { name: '저장', exact: true })
  await page.getByLabel('상품구분 *').selectOption({ index: 1 })
  const item = () => page.getByLabel('품목명', { exact: true }).fill('E2E거래1208') // 정리 스크립트가 지우는 이름

  // 없는 날짜는 막힌다
  await code.fill('E2E1208-A')
  await item()
  await settle.fill('2026-02-30')
  await save.click()
  await expect(page.getByText('결산연월일은 261030 또는 2026-10-30 처럼 입력해 주세요')).toBeVisible()
  expect(settlementOf('E2E1208-A')).toBeUndefined()

  // 일까지
  await item()
  await settle.fill('2026-12-30')
  await save.click()
  await expect(page.getByText('거래 등록: E2E1208-A')).toBeVisible()
  await expect(settle).toHaveValue('') // 저장 후 비워짐
  await expect.poll(() => settlementOf('E2E1208-A')).toEqual({ y: 2026, m: 12, d: 30 })

  // 연월만
  await code.fill('E2E1208-B')
  await item()
  await settle.fill('2027-01')
  await save.click()
  await expect(page.getByText('거래 등록: E2E1208-B')).toBeVisible()
  await expect.poll(() => settlementOf('E2E1208-B')).toEqual({ y: 2027, m: 1, d: null })

  // 비워도 저장
  await code.fill('E2E1208-C')
  await item()
  await save.click()
  await expect(page.getByText('거래 등록: E2E1208-C')).toBeVisible()
  await expect.poll(() => settlementOf('E2E1208-C')).toEqual({ y: null, m: null, d: null })

  // 목록에도 보인다
  await page.goto('/deals?year=all&q=E2E1208-A')
  await expect(page.locator('tbody tr[data-row-id]').filter({ hasText: 'E2E1208-A' })).toContainText('2026-12-30')
})
