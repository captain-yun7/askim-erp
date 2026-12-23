import { test, expect, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'
import * as XLSX from 'xlsx'

/** 2026-12-23 요청 — ① 매체 목록에 제작비 입금가·판매가 칸 ② 마스터에서 판관비 거래항목 추가·삭제 */
const PW = 'askim2026!'
const ADMIN = { email: 'admin@askim.local', password: PW }
const MEMBER = { email: 'member.e2e@askim.local', password: PW }
const CAT = 'E2E항목1223'

async function login(page: Page, who: { email: string; password: string }) {
  await page.context().clearCookies()
  await page.goto('/login')
  await page.fill('#email', who.email)
  await page.fill('#password', who.password)
  await page.getByRole('button', { name: '로그인' }).click()
  await page.waitForURL((u) => u.pathname !== '/login')
}
const sqlRun = (q: string) =>
  execSync(`npx tsx -e "import('./scripts/_env').then(async()=>{const {db}=await import('@/lib/db/client');const {sql}=await import('drizzle-orm');const r=await db.execute(sql.raw(process.env.Q));console.log(JSON.stringify(r.rows??r));process.exit(0)})"`, { env: { ...process.env, Q: q } }).toString().trim().split('\n').pop()!

test.beforeAll(() => {
  execSync('npx tsx scripts/e2e-cleanup.ts', { stdio: 'inherit' })
  execSync('npx tsx scripts/e2e-fixture-0916.ts', { stdio: 'inherit' })
  const [{ id }] = JSON.parse(sqlRun(`insert into media (entity, code, name) values ('kr', 'E2EPROD', 'E2E매체-제작비') returning id`))
  sqlRun(`insert into media_price (media_id, type, label, amount, sort_order) values (${id}, 'sale', null, 40000000, 0), (${id}, 'prod_net', '정면', 3000000, 1), (${id}, 'prod_net', '측면', 2000000, 2)`)
})
test.afterAll(() => {
  execSync('npx tsx scripts/e2e-cleanup.ts', { stdio: 'inherit' })
})

test('매체 목록 — 판매가와 매체 담당자 사이에 제작비 입금가·제작비 판매가', async ({ page }) => {
  await login(page, ADMIN)
  await page.goto('/media?q=E2E매체-제작비')
  const row = page.locator('tbody tr[data-media-code="E2EPROD"]')
  await expect(row.locator('[data-col=price-prod_net]')).toHaveText('정면300만원외 1')
  await expect(row.locator('[data-col=price-prod_sale]')).toHaveText('-')
  const after = async () => {
    const heads = await page.locator('thead th').allInnerTexts()
    return heads.slice(heads.indexOf('판매가(Gross)') + 1).slice(0, 3)
  }
  expect(await after()).toEqual(['제작비 입금가', '제작비 판매가', '매체 담당자'])

  // 상세에서 넣으면 목록에 나온다
  await row.getByRole('button', { name: '수정' }).click()
  const box = page.locator('[data-price-type=prod_sale]')
  await expect(box).toContainText('제작비 판매가')
  await box.getByRole('button', { name: '줄 추가' }).click()
  await box.getByLabel('금액(만원)').fill('450')
  await page.getByRole('button', { name: '저장' }).click()
  await page.waitForURL((u) => u.pathname === '/media')
  await expect(row.locator('[data-col=price-prod_sale]')).toHaveText('450만원')

  // 뷰어 — 담당자 칸 없이 사내 담당이 이어진다
  await login(page, MEMBER)
  await page.goto('/media?q=E2E매체-제작비')
  await expect(row).toBeVisible()
  expect(await after()).toEqual(['제작비 입금가', '제작비 판매가', '사내 담당'])
})

test('마스터 — 거래항목 추가, 쓰는 중이면 삭제 막힘, 안 쓰면 삭제', async ({ page }) => {
  await login(page, ADMIN)
  await page.goto('/admin/lookups')
  const form = page.locator('[data-slot=expense-category-new]')
  const del = page.getByRole('button', { name: `${CAT} 삭제` })
  await form.getByLabel('새 거래항목 명칭').fill(CAT)
  await form.getByLabel('새 거래항목 구분').selectOption({ label: '고정비' })
  await form.getByRole('button', { name: '추가' }).click()
  await expect(del).toBeVisible()
  await expect(form.getByLabel('새 거래항목 명칭')).toHaveValue('')

  // 같은 이름은 거절
  await form.getByLabel('새 거래항목 명칭').fill(CAT)
  await form.getByRole('button', { name: '추가' }).click()
  await expect(page.getByText('항목이 이미 있습니다')).toBeVisible()
  await expect(del).toHaveCount(1)

  // 리포트 코드로 쓰는 항목은 삭제 버튼이 없다
  await expect(page.locator('[data-expense-category=donation]')).toBeVisible()
  await expect(page.locator('[data-expense-category=donation]').getByRole('button', { name: /삭제/ })).toHaveCount(0)

  // 매출장표에 과목으로 나온다
  await page.goto('/reports/ledger')
  await expect(page.getByText(`(${CAT})`).first()).toBeVisible()

  // 판관비 입력 화면에서 고를 수 있다
  const picks = async () => {
    await page.goto('/expenses/new')
    await page.getByRole('combobox').filter({ hasText: /선택|항목/ }).first().click()
    await expect(page.getByRole('option', { name: '식대비' })).toBeVisible()
    return page.getByRole('option', { name: CAT }).count()
  }
  expect(await picks()).toBe(1)

  // 엑셀 업로드가 새 명칭을 알아본다
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['지출일', '품목', '합계', '거래처', '거래항목'], ['2026-12-01', 'E2E업로드1223', 1000, 'E2E', CAT]]), 'S')
  await page.goto('/expenses/upload')
  await page.locator('#upload-file').setInputFiles({ name: 'e2e.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) })
  await expect(page.getByTestId('upload-summary')).toContainText('항목 미매칭 0건')
  await page.getByRole('button', { name: /1건 등록/ }).click()
  await page.waitForURL((u) => u.pathname === '/expenses')

  page.on('dialog', (d) => d.accept())
  await page.goto('/admin/lookups')
  await del.click()
  await expect(page.getByText('한국법인 1건')).toBeVisible()
  await expect(del).toBeVisible()

  // 내역이 지워지면(휴지통 포함) 삭제된다
  sqlRun(`update expense set deleted_at=now() where item_name='E2E업로드1223'`)
  await del.click()
  await expect(del).toHaveCount(0)
  expect(JSON.parse(sqlRun(`select count(*)::int n from expense_category where name_ko='${CAT}'`))[0].n).toBe(0)
  expect(await picks()).toBe(0)
})
