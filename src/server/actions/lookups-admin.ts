'use server'

import { revalidatePath } from 'next/cache'
import { and, count, eq, isNotNull, isNull, max } from 'drizzle-orm'
import { z } from 'zod'
import { COST_GROUPS, PROTECTED_EXPENSE_CODES } from '@/lib/cost-groups'
import { entityInfo, type Entity } from '@/lib/entity'
import { PLAN_GROUP_CODES } from '@/lib/plan-groups'
import { db } from '@/lib/db/client'
import {
  account,
  dealCategory,
  expense,
  expenseCategory,
  salesMethod,
} from '@/lib/db/schema'
import { canManageLookups, getSessionUser } from '@/server/auth/guards'
import { audit } from '@/server/audit'

async function requireLookupAdmin() {
  const user = await getSessionUser()
  if (!user) return { error: '로그인 필요' as const }
  if (!canManageLookups(user.role)) return { error: '권한이 없습니다' as const }
  return { user }
}

async function done(kind: string, id: number, data: unknown) {
  await audit({ action: 'lookup.update', targetType: 'lookup', targetId: `${kind}:${id}`, summary: `마스터 수정 ${kind} #${id}`, detail: data })
  revalidatePath('/admin/lookups')
  return { ok: true as const }
}

// commission_rate: numeric(5,4) — 문자열 또는 빈값 허용
const rateSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .refine(
    (v) => !v || /^\d*\.?\d+$/.test(v),
    '요율은 숫자(예: 0.05)로 입력하세요',
  )

const dealCategorySchema = z.object({
  nameKo: z.string().trim().min(1, '명칭 필수'),
  commissionRate: rateSchema,
  displayOrder: z.coerce.number().int().default(0),
  memo: z.string().trim().optional().nullable(),
  planGroup: z.enum(PLAN_GROUP_CODES).or(z.literal('')).optional().nullable(),
})

export async function updateDealCategory(id: number, raw: unknown) {
  const guard = await requireLookupAdmin()
  if ('error' in guard) return { error: guard.error }
  const parsed = dealCategorySchema.safeParse(raw)
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? '검증 실패' }
  const { nameKo, commissionRate, displayOrder, memo, planGroup } = parsed.data
  await db
    .update(dealCategory)
    .set({
      nameKo,
      commissionRate: commissionRate || null,
      displayOrder,
      memo: memo || null,
      planGroup: planGroup || null,
    })
    .where(eq(dealCategory.id, id))
  return done('상품구분', id, parsed.data)
}

const accountSchema = z.object({
  nameKo: z.string().trim().min(1, '명칭 필수'),
  displayOrder: z.coerce.number().int().default(0),
})

export async function updateAccount(id: number, raw: unknown) {
  const guard = await requireLookupAdmin()
  if ('error' in guard) return { error: guard.error }
  const parsed = accountSchema.safeParse(raw)
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? '검증 실패' }
  await db
    .update(account)
    .set({ nameKo: parsed.data.nameKo, displayOrder: parsed.data.displayOrder })
    .where(eq(account.id, id))
  return done('계정항목', id, parsed.data)
}

const salesMethodSchema = z.object({
  nameKo: z.string().trim().min(1, '명칭 필수'),
  displayOrder: z.coerce.number().int().default(0),
})

export async function updateSalesMethod(id: number, raw: unknown) {
  const guard = await requireLookupAdmin()
  if ('error' in guard) return { error: guard.error }
  const parsed = salesMethodSchema.safeParse(raw)
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? '검증 실패' }
  await db
    .update(salesMethod)
    .set({ nameKo: parsed.data.nameKo, displayOrder: parsed.data.displayOrder })
    .where(eq(salesMethod.id, id))
  return done('매출수단', id, parsed.data)
}

const expenseCategorySchema = z.object({
  nameKo: z.string().trim().min(1, '명칭 필수'),
  costGroup: z.enum(COST_GROUPS).default('variable'),
  displayOrder: z.coerce.number().int().default(0),
})

export async function updateExpenseCategory(id: number, raw: unknown) {
  const guard = await requireLookupAdmin()
  if ('error' in guard) return { error: guard.error }
  const parsed = expenseCategorySchema.safeParse(raw)
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? '검증 실패' }
  await db
    .update(expenseCategory)
    .set({
      nameKo: parsed.data.nameKo,
      costGroup: parsed.data.costGroup,
      displayOrder: parsed.data.displayOrder,
    })
    .where(eq(expenseCategory.id, id))
  return done('거래항목', id, parsed.data)
}

const newExpenseCategorySchema = z.object({
  nameKo: z.string().trim().min(1, '명칭을 입력하세요'),
  costGroup: z.enum(COST_GROUPS),
  displayOrder: z.number().int().nullable(),
})

/** 거래항목 추가 (2026-12-23 요청) — 코드는 자동, 순서를 비우면 같은 구분의 맨 뒤 */
export async function createExpenseCategory(raw: unknown) {
  const guard = await requireLookupAdmin()
  if ('error' in guard) return { error: guard.error }
  const parsed = newExpenseCategorySchema.safeParse(raw)
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? '검증 실패' }
  const { nameKo, costGroup, displayOrder } = parsed.data
  const [dup] = await db
    .select({ id: expenseCategory.id })
    .from(expenseCategory)
    .where(eq(expenseCategory.nameKo, nameKo))
    .limit(1)
  if (dup) return { error: `'${nameKo}' 항목이 이미 있습니다` }
  const [last] = await db
    .select({ order: max(expenseCategory.displayOrder) })
    .from(expenseCategory)
    .where(eq(expenseCategory.costGroup, costGroup))
  const [row] = await db
    .insert(expenseCategory)
    .values({
      code: `custom_${Date.now().toString(36)}`,
      nameKo,
      costGroup,
      displayOrder: displayOrder ?? (last?.order ?? 0) + 1,
    })
    .returning({ id: expenseCategory.id })
  await audit({ action: 'lookup.create', targetType: 'lookup', targetId: `거래항목:${row.id}`, summary: `마스터 추가 거래항목 ${nameKo}`, detail: parsed.data })
  revalidateExpenseCategory()
  return { ok: true as const }
}

/** 거래항목 삭제 (2026-12-23 요청) — 판관비에서 쓰고 있으면 지난 리포트가 달라지므로 막는다 */
export async function deleteExpenseCategory(id: number) {
  const guard = await requireLookupAdmin()
  if ('error' in guard) return { error: guard.error }
  const [cat] = await db
    .select()
    .from(expenseCategory)
    .where(eq(expenseCategory.id, id))
    .limit(1)
  if (!cat) return { error: '항목을 찾을 수 없습니다' }
  if (PROTECTED_EXPENSE_CODES.includes(cat.code))
    return { error: `'${cat.nameKo}' 항목은 리포트·엑셀 업로드에 쓰여 삭제할 수 없습니다` }
  const used = await db
    .select({ entity: expense.entity, n: count() })
    .from(expense)
    .where(and(eq(expense.expenseCategoryId, id), isNull(expense.deletedAt)))
    .groupBy(expense.entity)
  if (used.length) {
    const where = used
      .map((u) => `${entityInfo(u.entity as Entity).label} ${u.n.toLocaleString('ko-KR')}건`)
      .join(', ')
    return { error: `판관비에서 쓰고 있어 삭제할 수 없습니다 (${where}). 해당 내역의 거래항목을 먼저 바꿔 주세요` }
  }
  await db.transaction(async (tx) => {
    // 이미 삭제된 판관비가 물고 있으면 외래키에 걸린다 — 화면·리포트에 안 나오는 건이라 연결만 푼다
    await tx
      .update(expense)
      .set({ expenseCategoryId: null })
      .where(and(eq(expense.expenseCategoryId, id), isNotNull(expense.deletedAt)))
    await tx.delete(expenseCategory).where(eq(expenseCategory.id, id))
  })
  await audit({ action: 'lookup.delete', targetType: 'lookup', targetId: `거래항목:${id}`, summary: `마스터 삭제 거래항목 ${cat.nameKo}`, detail: cat })
  revalidateExpenseCategory()
  return { ok: true as const }
}

function revalidateExpenseCategory() {
  revalidatePath('/admin/lookups')
  revalidatePath('/expenses')
  revalidatePath('/reports/ledger')
  revalidatePath('/reports/pnl')
}
