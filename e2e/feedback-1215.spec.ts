import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'

/**
 * 2026-12-15 요청
 * ① 매출목표 구분에 협찬·팝업·기타 추가 — 해당 상품구분은 목표군 미지정에서 빠짐
 * ② 거래 입력 상품구분에서 목표군 없는 것(IP·매입건) 제외
 * ③ 판관비 엑셀 업로드 — 파일을 끌어다 놓아도 미리보기
 */
const ADMIN = { email: 'admin@askim.local', password: 'askim2026!' }
const FIXTURE = path.resolve('e2e/fixtures/expense-upload.xlsx')

async function login(page: Page) {
  await page.context().clearCookies()
  await page.goto('/login')
  await page.fill('#email', ADMIN.email)
  await page.fill('#password', ADMIN.password)
  await page.getByRole('button', { name: '로그인' }).click()
  await page.waitForURL((u) => u.pathname !== '/login')
}

test.beforeAll(() => execSync('npx tsx scripts/fix-1215.ts', { stdio: 'inherit' }))

test('① 매출목표 — 협찬·팝업·기타 구분 행, 미지정 목록에서 빠짐', async ({ page }) => {
  await login(page)
  await page.goto('/reports/plan?year=2026')
  for (const [label, cat] of [['협찬', '협찬/자사'], ['팝업', '팝업'], ['기타', '기타/자사']]) {
    const row = page.locator('tr').filter({ hasText: cat }).filter({ has: page.getByText(label, { exact: true }) })
    await expect(row).toHaveCount(1)
  }
  const none = page.getByText(/목표군 미지정 \(/)
  if (await none.count()) {
    await expect(none).not.toContainText('협찬')
    await expect(none).not.toContainText('팝업')
    await expect(none).not.toContainText('기타')
  }
})

test('② 거래 입력 상품구분 — IP·매입건 없음 (새 거래·행 추가)', async ({ page }) => {
  await login(page)
  await page.goto('/deals/new')
  const trigger = page.locator('div.grid.gap-1\\.5', { has: page.getByText('상품구분', { exact: true }) }).getByRole('combobox')
  await trigger.click()
  const list = page.getByRole('listbox')
  await expect(list.getByRole('option', { name: '팝업' })).toBeVisible()
  await expect(list.getByRole('option', { name: 'IP', exact: true })).toHaveCount(0)
  await expect(list.getByRole('option', { name: '매입건' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.goto('/deals')
  await page.getByRole('button', { name: /행 추가/ }).click()
  const opts = await page.getByLabel('상품구분 *').locator('option').allTextContents()
  expect(opts).toContain('협찬/자사')
  expect(opts).not.toContain('IP')
  expect(opts).not.toContain('매입건')
})

test('③ 판관비 업로드 — 끌어다 놓으면 미리보기', async ({ page }) => {
  await login(page)
  await page.goto('/expenses/upload')
  await expect(page.getByText('파일 선택 또는 끌어다 놓기')).toBeVisible()
  const b64 = readFileSync(FIXTURE).toString('base64')
  const dt = await page.evaluateHandle((data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const t = new DataTransfer()
    t.items.add(new File([bytes], 'drop.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    return t
  }, b64)
  // 카드 아래 빈 곳에 놓아도 받는다
  const target = page.locator('h1')
  // 하이드레이션 전에는 받을 준비가 안 돼 있어 다시 시도
  await expect(async () => {
    await target.dispatchEvent('dragenter', { dataTransfer: dt })
    await expect(page.getByText('여기에 놓으세요')).toBeVisible({ timeout: 500 })
  }).toPass()
  await target.dispatchEvent('drop', { dataTransfer: dt })
  await expect(page.getByTestId('upload-summary')).toContainText('읽은 행 4건')
  await expect(page.getByText('drop.xlsx')).toBeVisible()
})
