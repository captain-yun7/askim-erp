'use client'

import { useState, useTransition } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { COST_GROUPS, COST_GROUP_LABEL, PROTECTED_EXPENSE_CODES, type CostGroup } from '@/lib/cost-groups'
import { PLAN_GROUPS } from '@/lib/plan-groups'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

type ActionResult = { ok?: true; error?: string }

// ── 공통 행 편집 상태 헬퍼 ──────────────────────────────
function useSaver() {
  const [pending, startTransition] = useTransition()
  const [savingId, setSavingId] = useState<number | null>(null)

  function save(id: number, run: () => Promise<ActionResult>) {
    setSavingId(id)
    startTransition(async () => {
      const res = await run()
      setSavingId(null)
      if (res.error) {
        toast.error(res.error)
        return
      }
      toast.success('저장되었습니다')
    })
  }

  return { pending, savingId, save }
}

// ── 상품구분 (commissionRate 포함) ──────────────────────
export type DealCategoryRow = {
  id: number
  code: string
  nameKo: string
  commissionRate: string | null
  displayOrder: number
  memo: string | null
  planGroup: string | null
}

export function DealCategoryEditor({
  rows,
  action,
}: {
  rows: DealCategoryRow[]
  action: (
    id: number,
    raw: {
      nameKo: string
      commissionRate: string
      displayOrder: number
      memo: string
      planGroup: string
    },
  ) => Promise<ActionResult>
}) {
  const { pending, savingId, save } = useSaver()
  const [state, setState] = useState(() =>
    Object.fromEntries(
      rows.map((r) => [
        r.id,
        {
          nameKo: r.nameKo,
          commissionRate: r.commissionRate ?? '',
          displayOrder: String(r.displayOrder),
          memo: r.memo ?? '',
          planGroup: r.planGroup ?? '',
        },
      ]),
    ),
  )

  function set(id: number, k: string, v: string) {
    setState((p) => ({ ...p, [id]: { ...p[id], [k]: v } }))
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-28">코드</TableHead>
            <TableHead>명칭</TableHead>
            <TableHead className="w-32">요율</TableHead>
            <TableHead className="w-20">순서</TableHead>
            <TableHead className="w-44">매출목표군</TableHead>
            <TableHead>메모</TableHead>
            <TableHead className="w-20 text-right" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const s = state[r.id]
            return (
              <TableRow key={r.id} className="hover:bg-transparent">
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {r.code}
                </TableCell>
                <TableCell>
                  <Input
                    className="h-8"
                    value={s.nameKo}
                    onChange={(e) => set(r.id, 'nameKo', e.target.value)}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    className="h-8 font-mono"
                    value={s.commissionRate}
                    placeholder="0.05"
                    onChange={(e) => set(r.id, 'commissionRate', e.target.value)}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    className="h-8"
                    value={s.displayOrder}
                    onChange={(e) => set(r.id, 'displayOrder', e.target.value)}
                  />
                </TableCell>
                <TableCell>
                  <select
                    className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                    value={s.planGroup}
                    onChange={(e) => set(r.id, 'planGroup', e.target.value)}
                  >
                    <option value="">- 미지정 -</option>
                    {PLAN_GROUPS.map((g) => (
                      <option key={g.code} value={g.code}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </TableCell>
                <TableCell>
                  <Input
                    className="h-8"
                    value={s.memo}
                    onChange={(e) => set(r.id, 'memo', e.target.value)}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={pending && savingId === r.id}
                    onClick={() =>
                      save(r.id, () =>
                        action(r.id, {
                          nameKo: s.nameKo,
                          commissionRate: s.commissionRate,
                          displayOrder: Number(s.displayOrder) || 0,
                          memo: s.memo,
                          planGroup: s.planGroup,
                        }),
                      )
                    }
                  >
                    저장
                  </Button>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

// ── 단순 (code/nameKo/displayOrder) — account, salesMethod ──
export type SimpleLookupRow = {
  id: number
  code: string
  nameKo: string
  displayOrder: number
}

export function SimpleLookupEditor({
  rows,
  action,
}: {
  rows: SimpleLookupRow[]
  action: (
    id: number,
    raw: { nameKo: string; displayOrder: number },
  ) => Promise<ActionResult>
}) {
  const { pending, savingId, save } = useSaver()
  const [state, setState] = useState(() =>
    Object.fromEntries(
      rows.map((r) => [
        r.id,
        { nameKo: r.nameKo, displayOrder: String(r.displayOrder) },
      ]),
    ),
  )

  function set(id: number, k: string, v: string) {
    setState((p) => ({ ...p, [id]: { ...p[id], [k]: v } }))
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-32">코드</TableHead>
            <TableHead>명칭</TableHead>
            <TableHead className="w-20">순서</TableHead>
            <TableHead className="w-20 text-right" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const s = state[r.id]
            return (
              <TableRow key={r.id} className="hover:bg-transparent">
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {r.code}
                </TableCell>
                <TableCell>
                  <Input
                    className="h-8"
                    value={s.nameKo}
                    onChange={(e) => set(r.id, 'nameKo', e.target.value)}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    className="h-8"
                    value={s.displayOrder}
                    onChange={(e) => set(r.id, 'displayOrder', e.target.value)}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={pending && savingId === r.id}
                    onClick={() =>
                      save(r.id, () =>
                        action(r.id, {
                          nameKo: s.nameKo,
                          displayOrder: Number(s.displayOrder) || 0,
                        }),
                      )
                    }
                  >
                    저장
                  </Button>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

// ── 거래항목 (costGroup 포함) ─────────────────────────
export type ExpenseCategoryRow = {
  id: number
  code: string
  nameKo: string
  costGroup: CostGroup
  displayOrder: number
}

type ExpenseCategoryDraft = { nameKo: string; costGroup: CostGroup; displayOrder: string }
const EMPTY_EXPENSE_CATEGORY: ExpenseCategoryDraft = { nameKo: '', costGroup: 'variable', displayOrder: '' }

export function ExpenseCategoryEditor({
  rows,
  action,
  createAction,
  deleteAction,
}: {
  rows: ExpenseCategoryRow[]
  action: (
    id: number,
    raw: { nameKo: string; costGroup: CostGroup; displayOrder: number },
  ) => Promise<ActionResult>
  createAction: (raw: {
    nameKo: string
    costGroup: CostGroup
    displayOrder: number | null
  }) => Promise<ActionResult>
  deleteAction: (id: number) => Promise<ActionResult>
}) {
  const { pending, savingId, save } = useSaver()
  // 고친 칸만 담는다 — 추가한 행은 서버에서 새로 내려온 값으로 그린다
  const [edits, setEdits] = useState<Record<number, Partial<ExpenseCategoryDraft>>>({})
  const [draft, setDraft] = useState<ExpenseCategoryDraft>(EMPTY_EXPENSE_CATEGORY)
  const [changing, startChange] = useTransition()

  function set(id: number, patch: Partial<ExpenseCategoryDraft>) {
    setEdits((p) => ({ ...p, [id]: { ...p[id], ...patch } }))
  }

  function add() {
    if (changing || !draft.nameKo.trim()) return
    startChange(async () => {
      const order = draft.displayOrder.trim()
      const res = await createAction({
        nameKo: draft.nameKo,
        costGroup: draft.costGroup,
        displayOrder: order ? Number(order) || 0 : null,
      })
      if (res.error) {
        toast.error(res.error)
        return
      }
      toast.success('추가되었습니다')
      setDraft(EMPTY_EXPENSE_CATEGORY)
    })
  }

  function remove(r: ExpenseCategoryRow) {
    if (!confirm(`'${r.nameKo}' 항목을 삭제할까요?`)) return
    startChange(async () => {
      const res = await deleteAction(r.id)
      if (res.error) toast.error(res.error)
      else toast.success('삭제되었습니다')
    })
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-32">코드</TableHead>
            <TableHead>명칭</TableHead>
            <TableHead className="w-40">구분</TableHead>
            <TableHead className="w-20">순서</TableHead>
            <TableHead className="w-28 text-right" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const s = { nameKo: r.nameKo, costGroup: r.costGroup, displayOrder: String(r.displayOrder), ...edits[r.id] }
            return (
              <TableRow key={r.id} data-expense-category={r.code} className="hover:bg-transparent">
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {r.code}
                </TableCell>
                <TableCell>
                  <Input
                    className="h-8"
                    value={s.nameKo}
                    onChange={(e) => set(r.id, { nameKo: e.target.value })}
                  />
                </TableCell>
                <TableCell>
                  <select
                    className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                    value={s.costGroup}
                    onChange={(e) => set(r.id, { costGroup: e.target.value as CostGroup })}
                  >
                    {COST_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {COST_GROUP_LABEL[g]}
                      </option>
                    ))}
                  </select>
                </TableCell>
                <TableCell>
                  <Input
                    className="h-8"
                    value={s.displayOrder}
                    onChange={(e) => set(r.id, { displayOrder: e.target.value })}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={pending && savingId === r.id}
                    onClick={() =>
                      save(r.id, () =>
                        action(r.id, {
                          nameKo: s.nameKo,
                          costGroup: s.costGroup,
                          displayOrder: Number(s.displayOrder) || 0,
                        }),
                      )
                    }
                  >
                    저장
                  </Button>
                  {!PROTECTED_EXPENSE_CODES.includes(r.code) && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="ml-1 size-7 text-muted-foreground"
                      aria-label={`${r.nameKo} 삭제`}
                      title="삭제"
                      disabled={changing}
                      onClick={() => remove(r)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
          <TableRow data-slot="expense-category-new" className="hover:bg-transparent">
            <TableCell className="text-xs text-muted-foreground">새 항목</TableCell>
            <TableCell>
              <Input
                className="h-8"
                aria-label="새 거래항목 명칭"
                placeholder="추가할 명칭"
                value={draft.nameKo}
                onChange={(e) => setDraft((p) => ({ ...p, nameKo: e.target.value }))}
                onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && add()}
              />
            </TableCell>
            <TableCell>
              <select
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                aria-label="새 거래항목 구분"
                value={draft.costGroup}
                onChange={(e) => setDraft((p) => ({ ...p, costGroup: e.target.value as CostGroup }))}
              >
                {COST_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {COST_GROUP_LABEL[g]}
                  </option>
                ))}
              </select>
            </TableCell>
            <TableCell>
              <Input
                className="h-8"
                aria-label="새 거래항목 순서"
                placeholder="자동"
                inputMode="numeric"
                value={draft.displayOrder}
                onChange={(e) => setDraft((p) => ({ ...p, displayOrder: e.target.value }))}
              />
            </TableCell>
            <TableCell className="text-right">
              <Button size="sm" className="h-7 text-xs" disabled={changing || !draft.nameKo.trim()} onClick={add}>
                추가
              </Button>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  )
}
