import { test, expect, type Page } from '@playwright/test'
import path from 'node:path'

/** 2026-11-27 요청 — 판관비 엑셀 업로드 미리보기에서 '항목 미매칭'·'중복' 개수를 누르면 그 행만 보인다 (등록은 하지 않음) */
const ADMIN = { email: 'admin@askim.local', password: 'askim2026!' }
const FIXTURE = path.resolve('e2e/fixtures/expense-upload.xlsx') // 읽은 4행 · 미매칭 1(6행) · 중복 1

async function login(page: Page) {
  await page.goto('/login')
  await page.fill('#email', ADMIN.email)
  await page.fill('#password', ADMIN.password)
  await page.getByRole('button', { name: '로그인' }).click()
  await page.waitForURL((u) => u.pathname !== '/login')
}

test('미매칭·중복 개수를 누르면 그 행만, 다시 누르거나 전체 보기로 돌아온다 — 등록 건수는 그대로', async ({ page }) => {
  await login(page)
  await page.goto('/expenses/upload')
  await page.locator('#upload-file').setInputFiles(FIXTURE)
  const rows = page.locator('tbody tr')
  const unmatched = page.locator('[data-filter=unmatched]')
  const dup = page.locator('[data-filter=duplicate]')
  const register = page.getByRole('button', { name: /3건 등록/ })
  await expect(rows).toHaveCount(4)

  // 중복만
  await dup.click()
  await expect(dup).toHaveAttribute('aria-pressed', 'true')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('중복')
  await expect(page.getByText('1행만 보는 중')).toBeVisible()
  await expect(register).toBeVisible()
  await dup.click()
  await expect(rows).toHaveCount(4)

  // 미매칭만 → 항목을 지정하면 목록에서 빠지고, 전체 보기로 돌아온다
  await unmatched.click()
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('항목 확인')
  await page.getByLabel('6행 항목').selectOption({ label: '식대비' })
  await expect(unmatched).toContainText('항목 미매칭 0건')
  await expect(rows).toHaveCount(0)
  await page.getByText('전체 보기').click()
  await expect(rows).toHaveCount(4)
  await expect(unmatched).toBeDisabled() // 0건이면 누를 게 없다
  await expect(register).toBeVisible()
})
