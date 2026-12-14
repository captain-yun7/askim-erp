'use client'

import { currentFilterParams, pushFilterParams } from '@/lib/filter-nav'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSyncedInput } from '@/lib/use-synced-input'
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { bulkSetInvoiceDate, deleteDeals, toggleDealPaid, updateDealInline } from '@/server/actions/deals'
import { Badge } from '@/components/ui/badge'
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ArrowDown, ArrowUp, Check, Copy, Landmark, Trash2, X } from 'lucide-react'
import type { DealSort } from '@/lib/deal-sort'
import { Button } from '@/components/ui/button'
import { DateInput } from '@/components/ui/date-input'
import { AttachmentButton } from '@/components/attachments/attachment-button'
import { CellSumBar, sumAttrs } from '@/components/deals/cell-sum'
import { cn } from '@/lib/utils'
import { formatSettlement, parseSettlement } from '@/lib/settlement'
import { formatDate, formatKRW } from '@/lib/format'
import { fixedIncentive, incentiveAmount, incentivePercentText, incentiveRate, incentiveTotal, profitKrw, type IncentiveShare } from '@/lib/incentive'
import { setIncentiveShares } from '@/server/actions/incentive-shares'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { REVIEW_LABEL, reviewChoices, type ReviewStatus } from '@/lib/review-mark'
import { changeTitle, columnChange, type LIST_COLUMN_FIELDS, type RecentChanges } from '@/lib/change-highlight'

type Row = {
  id: string
  dealCode: string
  accrualYear: number
  accrualMonth: number
  currency: string
  status: string
  itemName: string | null
  salesAmountNet: string | null
  salesVat: string | null
  purchaseAmountNet: string | null
  purchaseVat: string | null
  salesAmountGross?: string | null
  purchaseAmountGross?: string | null
  salesMemo?: string | null
  purchaseMemo?: string | null
  profit: string | null
  /** 손익 수동 조정 (2026-10-15) — 있으면 profit 이 이 값 */
  profitAdjusted?: string | null
  profitAdjustMemo?: string | null
  fxRate?: string | null
  commissionPct?: string | null
  /** 성과금 직접 입력 (계정항목 성과금, 2026-10-14) */
  commissionAmount?: string | null
  incentiveShares?: IncentiveShare[]
  canViewIncentive?: boolean
  canEditIncentive?: boolean
  salesPaidStatus: string
  purchasePaidStatus: string
  salesDueDate: string | null
  salesPaidDate: string | null
  salesInvoiceDate: string | null
  purchaseDueDate: string | null
  purchasePaidDate: string | null
  purchaseInvoiceDate: string | null
  settlementYear: number | null
  settlementMonth: number | null
  settlementDay?: number | null
  ownerUserId: string | null
  canTogglePaid: boolean
  canDelete?: boolean
  /** 이 사람이 바꿀 수 있는 수정요청 표시 (2026-10-12: 요청은 관리자, 완료는 담당자·관리자) */
  reviewWho?: { admin: boolean; owner: boolean }
  recentChanges?: RecentChanges
  attachmentCount?: number
  categoryName: string | null
  salesMethodId?: number | null
  salesMethodName?: string | null
  reviewStatus?: 'requested' | 'done' | null
  supplierBankName?: string | null
  supplierAccountNo?: string | null
  supplierAccountHolder?: string | null
  ownerName: string | null
  ownerEmail?: string | null
  issuerName: string | null
  advertiserName: string | null
  supplierName: string | null
}


type InlineField =
  | 'salesAmountNet'
  | 'purchaseAmountNet'
  | 'salesInvoiceDate'
  | 'purchaseInvoiceDate'
  | 'salesDueDate'
  | 'salesPaidDate'
  | 'purchaseDueDate'
  | 'purchasePaidDate'
  | 'commissionPct'
  | 'settlement'
  | 'reviewStatus'
  | 'salesMethodId'

/** 인라인 수정 결과를 그 행에만 반영 — 목록 전체를 다시 불러오지 않는다 (성능, 2026-10-09) */
const PatchCtx = createContext<(id: string, patch: Partial<Row>) => void>(() => {})

/** 합계 카드에 영향을 주는 수정(금액·입금/결산)은 화면을 먼저 바꾼 뒤 뒤에서 조용히 다시 불러온다 */
function useRefreshCards() {
  const router = useRouter()
  return useCallback(() => router.refresh(), [router])
}

function useInlineSave(dealId: string) {
  const [pending, start] = useTransition()
  const apply = useContext(PatchCtx)
  const refreshCards = useRefreshCards()
  /** optimistic: 서버 응답 전에 화면을 먼저 바꾸는 setter (실패·응답 시 서버값으로 되돌아감) */
  function save(field: InlineField, value: string | number | null, optimistic?: () => void) {
    start(async () => {
      optimistic?.()
      const res = await updateDealInline(dealId, { field, value })
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      apply(dealId, res.row)
      // 결산일을 지우거나 넣으면 위 합계의 매입·손익이 바뀐다 (결산인데 결산일 '-' = 고정비 건, 2026-11-17)
      if (field === 'salesAmountNet' || field === 'purchaseAmountNet' || field === 'purchasePaidDate') refreshCards()
    })
  }
  return { pending, save }
}

/** 금액 셀 — 클릭 → 입력 → Enter/blur 저장. 부가세·총액은 서버에서 10% 재계산 */
function InlineAmount({
  dealId,
  field,
  value,
  enabled,
  className,
  memo,
  memoLabel,
}: {
  dealId: string
  field: 'salesAmountNet' | 'purchaseAmountNet'
  value: string | null
  enabled: boolean
  className?: string
  /** 마우스를 올리면 보여 줄 비고 (2026-09-17 피드백: 매출금 → 매출 비고, 매입금 → 매입 비고) */
  memo?: string | null
  memoLabel?: string
}) {
  const { pending, save } = useInlineSave(dealId)
  const [shown, setShown] = useOptimistic(value)
  const note = memo?.trim() ? `${memoLabel ?? '비고'}: ${memo.trim()}` : null
  // 비고가 있으면 금액 옆에 작은 점으로 알려 준다
  const dot = note ? <span aria-hidden className="mr-1 inline-block size-1.5 rounded-full bg-brand align-middle" /> : null
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  if (!enabled)
    return (
      <span title={note ?? undefined} data-memo={note ? '' : undefined}>
        {dot}
        {formatKRW(value)}
      </span>
    )
  if (editing) {
    return (
      <input
        autoFocus
        className="h-6 w-24 rounded border border-primary bg-background px-1 text-right font-mono text-xs tabular-nums outline-none"
        inputMode="numeric"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false)
          const cleaned = draft.replace(/,/g, '').trim()
          const num = cleaned === '' ? null : Number(cleaned)
          if (num !== null && !Number.isFinite(num)) return
          const current = value != null ? Math.round(parseFloat(value)) : null
          if (num === current) return
          save(field, num, () => setShown(num != null ? String(num) : null))
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setEditing(false)
        }}
      />
    )
  }
  return (
    <button
      type="button"
      title={note ? `${note}\n— 클릭해서 수정 (부가세 10% 자동)` : '클릭해서 수정 (부가세 10% 자동)'}
      data-memo={note ? '' : undefined}
      className={cn('w-full rounded px-0.5 text-right hover:bg-accent/60', pending && 'opacity-70', className)}
      onClick={() => {
        setDraft(shown != null ? String(Math.round(parseFloat(shown))) : '')
        setEditing(true)
      }}
    >
      {dot}
      {formatKRW(shown)}
    </button>
  )
}

/** 인센티브 요율 셀 (2026-10-02 요청) — 기본 5%, 관리자·회계는 클릭해서 고친다. 비우면 기본 요율로 */
function InlineIncentive({ dealId, stored, enabled }: { dealId: string; stored: string | null; enabled: boolean }) {
  const { pending, save } = useInlineSave(dealId)
  const [shown, setShown] = useOptimistic(stored)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const text = `${incentivePercentText(incentiveRate(shown))}%`
  const isDefault = shown === null || shown === ''
  if (!enabled) return <span className={cn(isDefault && 'text-muted-foreground')}>{text}</span>
  if (editing) {
    return (
      <input
        autoFocus
        aria-label="인센티브 요율(%)"
        className="h-6 w-14 rounded border border-primary bg-background px-1 text-right font-mono text-xs tabular-nums outline-none"
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false)
          const cleaned = draft.replace(/[%\s]/g, '')
          const num = cleaned === '' ? null : Number(cleaned)
          if (num !== null && (!Number.isFinite(num) || num < 0 || num > 100)) {
            toast.error('인센티브는 0~100 사이 숫자로 입력하세요')
            return
          }
          const next = num === null ? null : (Math.round(num * 100) / 10000).toFixed(4)
          if ((next === null ? null : parseFloat(next)) === (isDefault ? null : parseFloat(shown!))) return
          save('commissionPct', num, () => setShown(next))
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setEditing(false)
        }}
      />
    )
  }
  return (
    <button
      type="button"
      title={isDefault ? '기본 요율 5% — 클릭해서 수정' : '클릭해서 수정 · 비우면 기본 5%'}
      className={cn('w-full rounded px-0.5 text-right hover:bg-accent/60', pending && 'opacity-70', isDefault && 'text-muted-foreground')}
      onClick={() => {
        setDraft(incentivePercentText(incentiveRate(shown)))
        setEditing(true)
      }}
    >
      {text}
    </button>
  )
}

/** 날짜 셀 — 클릭 → date input. 지우면 날짜 삭제 */
function InlineDate({
  dealId,
  field,
  value,
  enabled,
  muted,
  fallback,
}: {
  dealId: string
  field: InlineField
  value: string | null
  enabled: boolean
  muted?: boolean
  /** 날짜가 없을 때 대신 보여줄 텍스트 (예: 결산연월) */
  fallback?: string | null
}) {
  const { pending, save } = useInlineSave(dealId)
  const [shown, setShown] = useOptimistic(value)
  const [editing, setEditing] = useState(false)
  const label = shown ? formatDate(shown) : (fallback ?? formatDate(shown))
  if (!enabled)
    return <span className={cn(muted && 'text-muted-foreground')}>{label}</span>
  if (editing) {
    return (
      <DateInput
        compact
        autoFocus
        value={value}
        aria-label={`${field} 입력`}
        onCancel={() => setEditing(false)}
        onChange={(v) => {
          setEditing(false)
          if (v === value) return
          save(field, v, () => setShown(v))
        }}
      />
    )
  }
  return (
    <button
      type="button"
      title="클릭해서 날짜 수정"
      data-inline-field={field}
      className={cn(
        'rounded px-0.5 font-mono tabular-nums hover:bg-accent/60',
        muted && 'text-muted-foreground',
        pending && 'opacity-70',
      )}
      onClick={() => setEditing(true)}
    >
      {label}
    </button>
  )
}

type SalesMethodOption = { id: number; nameKo: string }

/** 매출수단 — 클릭하면 목록에서 고른다 (2026-10-21 요청). 행마다 셀렉트를 미리 그리지 않고 누를 때만 연다 (성능) */
function InlineSalesMethod({ dealId, value, name, options, enabled }: { dealId: string; value: number | null; name: string | null; options: SalesMethodOption[]; enabled: boolean }) {
  const { pending, save } = useInlineSave(dealId)
  const [editing, setEditing] = useState(false)
  if (!enabled) return <span>{name ?? '-'}</span>
  if (editing) {
    return (
      <select
        autoFocus
        aria-label="매출수단 선택"
        defaultValue={value ?? ''}
        className="h-6 rounded border border-primary bg-background px-0.5 text-[12px] outline-none"
        onChange={(e) => {
          setEditing(false)
          const next = e.target.value ? Number(e.target.value) : null
          if (next !== value) save('salesMethodId', next)
        }}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setEditing(false)
        }}
      >
        <option value="">-</option>
        {options.map((m) => (
          <option key={m.id} value={m.id}>
            {m.nameKo}
          </option>
        ))}
      </select>
    )
  }
  return (
    <button type="button" title="클릭해서 매출수단 선택" className={cn('rounded px-0.5 hover:bg-accent/60', pending && 'opacity-70')} onClick={() => setEditing(true)}>
      {name ?? '-'}
    </button>
  )
}

/** 귀속연월 인라인 편집 — 'YY/M' 표시, 클릭 → 'YYYY-MM' 입력 (2026-09-14 피드백) */
function InlineAccrual({ dealId, year, month, enabled }: { dealId: string; year: number; month: number; enabled: boolean }) {
  const [pending, start] = useTransition()
  const apply = useContext(PatchCtx)
  const [shown, setShown] = useOptimistic({ year, month })
  const [editing, setEditing] = useState(false)
  const text = `${String(shown.year).slice(2)}/${shown.month}`
  if (!enabled) return <span className="text-xs text-muted-foreground">{text}</span>
  if (editing) {
    return (
      <input
        autoFocus
        type="month"
        defaultValue={`${year}-${String(month).padStart(2, '0')}`}
        className="h-6 rounded border border-primary bg-background px-1 font-mono text-[11px] outline-none"
        onBlur={(e) => {
          setEditing(false)
          const m = /^(\d{4})-(\d{2})$/.exec(e.target.value)
          if (!m) return
          const next = { year: Number(m[1]), month: Number(m[2]) }
          if (next.year === year && next.month === month) return
          start(async () => {
            setShown(next)
            const res = await updateDealInline(dealId, { field: 'accrual', value: next })
            if ('error' in res) toast.error(res.error)
            else apply(dealId, res.row)
          })
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setEditing(false)
        }}
      />
    )
  }
  return (
    <button type="button" title="클릭해서 귀속연월 수정" className={cn('rounded px-0.5 text-xs text-muted-foreground hover:bg-accent/60', pending && 'opacity-70')} onClick={() => setEditing(true)}>
      {text}
    </button>
  )
}

/**
 * 수정요청/완료 표시 (2026-10-08 요청). 2026-10-12: 실수로 바뀌지 않게 누르면 바로 바뀌지 않고 고를 수 있는 메뉴가 열린다.
 * 수정요청은 관리자만, 수정완료는 담당자 본인·관리자만 (lib/review-mark). 고를 게 없으면 표시만 한다.
 */
function ReviewMark({ dealId, value, who }: { dealId: string; value: ReviewStatus; who: { admin: boolean; owner: boolean } }) {
  const [pending, start] = useTransition()
  const apply = useContext(PatchCtx)
  const [shown, setShown] = useOptimistic(value)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const label = shown ? REVIEW_LABEL[shown] : ''
  const choices = reviewChoices(shown, who)
  const enabled = choices.length > 0
  // 관리자가 초록 체크(수정완료)를 누르면 메뉴 없이 바로 빈칸 (2026-10-14 요청: 최종 완료 → 처음으로)
  const resetOnClick = shown === 'done' && who.admin
  function pick(next: ReviewStatus, reset = false) {
    setOpen(false)
    start(async () => {
      setShown(next)
      const res = await updateDealInline(dealId, { field: 'reviewStatus', value: next, reset })
      if ('error' in res) toast.error(res.error)
      else apply(dealId, res.row)
    })
  }
  return (
    <span ref={box} className="relative inline-flex">
      <button
        type="button"
        disabled={!enabled || pending}
        data-review={shown ?? 'none'}
        aria-label={label || '표시 없음'}
        aria-expanded={enabled && !resetOnClick ? open : undefined}
        title={resetOnClick ? '수정완료 — 누르면 빈칸으로 돌아갑니다' : enabled ? '눌러서 수정요청·수정완료·요청취소' : label || undefined}
        className={cn(
          'inline-flex h-5 min-w-5 shrink-0 items-center justify-center gap-1 rounded border px-1 text-[10.5px] font-semibold leading-none',
          shown === 'requested' && 'border-red-300 bg-red-50 text-red-600',
          // 수정완료는 글씨 없이 초록 체크 상자 — 빈 상자와 같은 크기라 줄이 틀어지지 않는다 (2026-10-13)
          shown === 'done' && 'w-5 border-emerald-600 bg-emerald-600 px-0 text-white',
          shown === null && 'border-slate-300 bg-white text-transparent',
          shown === null && enabled && 'hover:border-slate-500',
          shown === null && !enabled && 'border-slate-200',
          pending && 'opacity-60',
        )}
        onClick={() => (resetOnClick ? pick(null, true) : enabled && setOpen((o) => !o))}
      >
        {shown === 'done' ? <Check className="size-3.5" strokeWidth={3} /> : label || '·'}
      </button>
      {open && (
        <span data-slot="review-menu" role="menu" className="absolute left-0 top-full z-30 mt-1 flex w-max flex-col rounded-lg border bg-popover p-1 text-[12px] text-popover-foreground shadow-md">
          {choices.map((c) => (
            <button
              key={c ?? 'none'}
              type="button"
              role="menuitem"
              className={cn(
                'rounded px-2.5 py-1.5 text-left hover:bg-accent',
                c === 'requested' && 'text-red-600',
                c === 'done' && 'text-emerald-700',
                c === null && 'text-muted-foreground',
              )}
              onClick={() => pick(c)}
            >
              {c ? `${REVIEW_LABEL[c]} 표시` : '요청취소'}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

/** 매체사 계좌정보 (2026-10-08 요청) — 평소엔 숨기고 아이콘을 누르면 펼친다 */
function BankInfo({ name, bank, account, holder }: { name: string | null; bank: string | null; account: string | null; holder: string | null }) {
  const [open, setOpen] = useState(false)
  if (!bank && !account && !holder) return null
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label={`${name ?? '매체사'} 계좌정보`}
        title="계좌정보 보기"
        className={cn('rounded p-0.5 text-slate-400 hover:bg-accent/60 hover:text-foreground', open && 'text-foreground')}
        onClick={() => setOpen((o) => !o)}
      >
        <Landmark className="size-3.5" />
      </button>
      {open && (
        <span data-slot="bank-info" className="absolute left-0 top-full z-30 mt-1 w-max rounded-lg border bg-popover px-3 py-2 text-[12px] text-popover-foreground shadow-md">
          <span className="block"><span className="text-muted-foreground">은행</span> {bank ?? '-'}</span>
          <span className="block font-mono"><span className="font-sans text-muted-foreground">계좌</span> {account ?? '-'}</span>
          <span className="block"><span className="text-muted-foreground">예금주</span> {holder ?? '-'}</span>
        </span>
      )}
    </span>
  )
}

/** 결산연월일 인라인 편집 (2026-10-06 요청, 2026-10-14 일까지) — 'YYYY-MM-DD'(일 없으면 'YYYY-MM') 표시, 클릭 → 직접 입력. 비우면 삭제 */
function InlineSettlement({ dealId, year, month, day, enabled }: { dealId: string; year: number | null; month: number | null; day: number | null; enabled: boolean }) {
  const [pending, start] = useTransition()
  const apply = useContext(PatchCtx)
  const [shown, setShown] = useOptimistic({ year, month, day })
  const [editing, setEditing] = useState(false)
  const text = formatSettlement(shown.year, shown.month, shown.day)
  if (!enabled) return <span className="text-muted-foreground">{text}</span>
  if (editing) {
    return (
      <input
        autoFocus
        type="text"
        inputMode="numeric"
        aria-label="결산연월일 입력"
        placeholder="2026-10-30"
        defaultValue={text === '-' ? '' : text}
        className="h-6 w-[92px] rounded border border-primary bg-background px-1 font-mono text-[11px] outline-none"
        onBlur={(e) => {
          setEditing(false)
          const next = parseSettlement(e.target.value)
          if (!next) {
            toast.error('결산연월일은 261030 또는 2026-10-30 처럼 입력해 주세요')
            return
          }
          if (next.year === year && next.month === month && next.day === day) return
          start(async () => {
            setShown(next)
            const res = await updateDealInline(dealId, { field: 'settlement', value: next })
            if ('error' in res) toast.error(res.error)
            else apply(dealId, res.row)
          })
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setEditing(false)
        }}
      />
    )
  }
  return (
    <button type="button" title="클릭해서 결산연월일 수정" className={cn('rounded px-0.5 font-mono tabular-nums text-muted-foreground hover:bg-accent/60', pending && 'opacity-70')} onClick={() => setEditing(true)}>
      {text}
    </button>
  )
}

function PaidToggle({
  dealId,
  side,
  done,
  doneLabel,
  todoLabel,
  enabled,
}: {
  dealId: string
  side: 'sales' | 'purchase'
  done: boolean
  doneLabel: string
  todoLabel: string
  enabled: boolean
}) {
  const [pending, start] = useTransition()
  const apply = useContext(PatchCtx)
  const refreshCards = useRefreshCards()
  const [shown, setShown] = useOptimistic(done)
  if (!enabled) return <StatusPill side={side} done={done} doneLabel={doneLabel} todoLabel={todoLabel} />
  return (
    <button
      type="button"
      title={shown ? `클릭하면 ${todoLabel}(으)로 되돌립니다` : `클릭하면 ${doneLabel} 처리(오늘 날짜)`}
      className={cn('transition-transform hover:scale-105', pending && 'opacity-70')}
      disabled={pending}
      onClick={() =>
        start(async () => {
          setShown(!done)
          const res = await toggleDealPaid(dealId, side)
          if ('error' in res) {
            toast.error(res.error)
            return
          }
          apply(dealId, res.row)
          refreshCards()
        })
      }
    >
      <StatusPill side={side} done={shown} doneLabel={doneLabel} todoLabel={todoLabel} />
    </button>
  )
}

/** 입금은 초록, 결산은 연한 파랑 — 둘이 같은 색이라 헷갈린다는 요청 (2026-11-02, 너무 진하지 않게) */
function StatusPill({ side, done, doneLabel, todoLabel }: { side: 'sales' | 'purchase'; done: boolean; doneLabel: string; todoLabel: string; }) {
  return (
    <span
      data-paid-side={side}
      data-done={done || undefined}
      className={cn(
        'inline-flex items-center gap-1.5 text-[12px]',
        !done ? 'text-muted-foreground' : side === 'sales' ? 'text-success-foreground' : 'text-red-500 dark:text-red-300',
      )}
    >
      {/* 2026-11-03 요청: 결산은 빨강, 미입금·미결산은 회색 / 11-05: 결산 빨강을 덜 진하게 */}
      <span className={cn('size-[7px] rounded-full', !done ? 'bg-gray-400' : side === 'sales' ? 'bg-success' : 'bg-red-400')} />
      {done ? doneLabel : todoLabel}
    </span>
  )
}

/** 담당자에게 보낼 메일 제목·본문 (거래 요약) */
function mailDraft(r: Row): { subject: string; body: string } {
  const won = (v: string | null) => (v ? formatKRW(v) + '원' : '-')
  const lines = [
    `거래코드: ${r.dealCode}`,
    `귀속: ${r.accrualYear}년 ${r.accrualMonth}월`,
    `발행처/광고주: ${r.issuerName ?? '-'}${r.advertiserName && r.advertiserName !== r.issuerName ? ` → ${r.advertiserName}` : ''}`,
    `매체사: ${r.supplierName ?? '-'}`,
    `품목: ${r.itemName ?? '-'}`,
    `매출: ${won(r.salesAmountNet)} (부가세 ${won(r.salesVat)})`,
    `매입: ${won(r.purchaseAmountNet)} (부가세 ${won(r.purchaseVat)})`,
    `손익: ${won(r.profit)}`,
    `입금: ${r.salesPaidStatus === 'completed' ? '완료' : '미입금'} / 결산: ${r.purchasePaidStatus === 'completed' ? '완료' : '미결산'}`,
  ]
  return { subject: `[ASKIM ERP] ${r.dealCode} ${r.issuerName ?? ''} 거래 문의`, body: lines.join('\n') + '\n\n' }
}

/** 네이버웍스 메일 쓰기 창 (2026-09-16 피드백: 사내 메일이 네이버웍스). 받는사람·제목·본문을 넘기되, 웍스가 본문을 안 채워 주는 경우에 대비해 클립보드에도 복사 */
const WORKS_COMPOSE = 'https://mail.worksmobile.com/write/popup'
function worksMailHref(r: Row): string {
  const { subject, body } = mailDraft(r)
  const q = new URLSearchParams({ to: r.ownerEmail ?? '', subject, body })
  return `${WORKS_COMPOSE}?${q.toString()}`
}

function OwnerMailLink({ r, owner }: { r: Row; owner: string }) {
  return (
    <a
      href={worksMailHref(r)}
      target="_blank"
      rel="noopener noreferrer"
      data-owner-mail={r.ownerEmail ?? ''}
      title={`${owner}에게 네이버웍스 메일 쓰기 — 거래 정보가 클립보드에 복사됩니다 (본문에 붙여넣기)`}
      className="text-[13px] underline decoration-dotted underline-offset-4 hover:text-brand"
      onClick={() => {
        const { subject, body } = mailDraft(r)
        const text = `받는사람: ${r.ownerEmail}\n제목: ${subject}\n\n${body}`
        navigator.clipboard
          ?.writeText(text)
          .then(() => toast.success('거래 정보를 복사했습니다', { description: '네이버웍스 메일 본문에 붙여넣기(Ctrl+V) 하세요' }))
          .catch(() => {})
      }}
    >
      {owner}
    </a>
  )
}

export type ColumnFilters = {
  fCode?: string
  fIssuer?: string
  fSupplier?: string
  fItem?: string
  fSales?: string
  fSalesVat?: string
  fPurchase?: string
  fPurchaseVat?: string
  fProfit?: string
  fSalesGross?: string
  fPurchaseGross?: string
  fPaid?: 'paid' | 'unpaid'
  fSettled?: 'settled' | 'unsettled'
  fSalesInvoice?: string
  fPurchaseInvoice?: string
  fSalesDue?: string
  fSalesPaid?: string
  fPurchaseDue?: string
  fPurchasePaid?: string
  fSalesMethod?: string
}

/** 처음에 그리는 행 수 · 스크롤마다 더 그리는 행 수 */
const ROW_STEP = 150

const AMOUNT_HINT = '금액 검색: 800000 정확히 · >1000000 · <=500000 · 100000~500000 범위 · - 비어있음'
const DATE_HINT = '날짜 검색: 2026 · 2609(2026-09) · 260905(2026-09-05) · 2026-09-01~2026-09-15 범위 · - 비어있음 · + 입력된 것만'

function applyColumnFilter(router: ReturnType<typeof useRouter>, param: string, value: string) {
  const next = currentFilterParams('/deals')
  // 다른 칸에 입력만 해 두고 Enter 를 안 누른 검색어도 함께 적용한다 — 칸에 보이는 글자와 실제 필터가 어긋나지 않게
  document.querySelectorAll<HTMLInputElement>('input[data-column-filter]').forEach((el) => {
    const typed = el.value.trim()
    if (typed === (el.dataset.applied ?? '')) return
    if (typed) next.set(el.dataset.columnFilter!, typed)
    else next.delete(el.dataset.columnFilter!)
  })
  const v = value.trim()
  if (v) next.set(param, v)
  else next.delete(param)
  next.delete('page')
  pushFilterParams(router, '/deals', next)
}

/**
 * 칸 제목을 누르면 그 칸으로 정렬 (2026-11-02 요청: 오름·내림차순을 모든 항목에).
 * 처음 누르면 내림차순, 한 번 더 누르면 오름차순 — 위쪽 정렬 버튼과 같은 주소(sort·dir)를 쓴다
 */
function SortLabel({ sort, children }: { sort: DealSort; children: React.ReactNode }) {
  const router = useRouter()
  const sp = useSearchParams()
  const active = (sp.get('sort') ?? 'created') === sort
  const asc = sp.get('dir') === 'asc'
  return (
    <button
      type="button"
      data-sort-key={sort}
      aria-sort={active ? (asc ? 'ascending' : 'descending') : undefined}
      title={active ? (asc ? '오름차순 — 누르면 내림차순' : '내림차순 — 누르면 오름차순') : '눌러서 이 칸으로 정렬'}
      className={cn('inline-flex items-center gap-0.5 rounded px-0.5 text-left hover:bg-accent/60 hover:text-foreground', active && 'font-semibold text-foreground')}
      onClick={() => {
        // 화면이 아직 앞 클릭을 반영하기 전일 수 있어, 방금 보낸 주소(currentFilterParams) 기준으로 판단한다
        const next = currentFilterParams('/deals')
        if ((next.get('sort') ?? 'created') === sort) {
          if (next.get('dir') === 'asc') next.delete('dir')
          else next.set('dir', 'asc')
        } else {
          if (sort === 'created') next.delete('sort')
          else next.set('sort', sort)
          next.delete('dir')
        }
        next.delete('page')
        pushFilterParams(router, '/deals', next)
      }}
    >
      <span>{children}</span>
      {active && (asc ? <ArrowUp className="size-3 shrink-0" /> : <ArrowDown className="size-3 shrink-0" />)}
    </button>
  )
}

const filterInputClass =
  'h-6 w-full min-w-16 rounded border bg-background px-1.5 text-[11px] font-normal placeholder:text-muted-foreground/50 focus:border-primary focus:outline-none'

/** 컬럼별 검색 입력 (엑셀 자동필터처럼 헤더 아래 행) — Enter 로 적용, 비우면 해제 */
function ColumnFilterInput({
  param,
  value,
  placeholder,
  title,
  align,
}: {
  param: string
  value?: string
  placeholder: string
  title?: string
  align?: 'right'
}) {
  const router = useRouter()
  // 뒤로가기 등으로 주소의 필터가 바뀌면 칸의 글자도 맞춘다 — 치고 있는 글자는 지우지 않는다
  const ref = useSyncedInput(value ?? '')

  return (
    <input
      ref={ref}
      data-column-filter={param}
      data-applied={value ?? ''}
      aria-label={`${param} 검색`}
      defaultValue={value ?? ''}
      placeholder={placeholder}
      title={title}
      className={cn(filterInputClass, align === 'right' && 'text-right')}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        applyColumnFilter(router, param, (e.target as HTMLInputElement).value)
      }}
    />
  )
}

/** 입금/결산 상태 셀렉트 — 선택 즉시 적용 */
function ColumnFilterSelect({
  param,
  value,
  title,
  options,
  ariaLabel,
  className,
}: {
  param: string
  value?: string
  title: string
  options: { value: string; label: string }[]
  ariaLabel?: string
  className?: string
}) {
  const router = useRouter()

  return (
    <select
      data-prehydrate-param={param}
      aria-label={ariaLabel ?? `${param} 검색`}
      title={title}
      value={value ?? ''}
      className={cn(filterInputClass, 'w-16 min-w-0 px-0.5', className, !value && 'text-muted-foreground/70')}
      onChange={(e) => applyColumnFilter(router, param, e.target.value)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

function FilterHeaderRow({ filters, foreign, salesMethods }: { filters: ColumnFilters; foreign: boolean; salesMethods: SalesMethodOption[] }) {
  // 금액도 "공백 / 입력됨"으로 거를 수 있게 (2026-10-08 요청) — 셀렉트가 검색식 '-' / '+' 를 대신 넣는다
  const amount = (param: keyof ColumnFilters) => {
    const v = filters[param]
    const mode = v === '-' ? '-' : v === '+' ? '+' : ''
    return (
      <TableHead className="py-1">
        <div className="flex flex-col gap-1">
          <ColumnFilterInput param={param} value={mode ? '' : v} placeholder="금액" title={AMOUNT_HINT} align="right" />
          <ColumnFilterSelect
            param={param}
            value={mode}
            ariaLabel={`${param} 공백 여부`}
            title="공백 여부"
            options={[
              { value: '', label: '전체' },
              { value: '-', label: '공백' },
              { value: '+', label: '입력됨' },
            ]}
          />
        </div>
      </TableHead>
    )
  }
  // 계산서 발행일은 "공백 / 입력됨"으로도 거를 수 있게 (2026-09-22 피드백) — 셀렉트가 검색식 '-' / '+' 를 대신 넣는다
  const date = (param: keyof ColumnFilters) => {
    const v = filters[param]
    const mode = v === '-' ? '-' : v === '+' ? '+' : ''
    return (
      <TableHead className="py-1">
        <div className="flex flex-col gap-1">
          <ColumnFilterInput param={param} value={mode ? '' : v} placeholder="YYYY-MM-DD" title={DATE_HINT} />
          <ColumnFilterSelect
            param={param}
            value={mode}
            ariaLabel={`${param} 공백 여부`}
            title="공백 여부"
            options={[
              { value: '', label: '전체' },
              { value: '-', label: '공백' },
              { value: '+', label: '입력됨' },
            ]}
          />
        </div>
      </TableHead>
    )
  }
  const datePair = (top: keyof ColumnFilters, topLabel: string, bottom: keyof ColumnFilters, bottomLabel: string) => (
    <TableHead className="py-1">
      <div className="flex flex-col gap-1">
        <ColumnFilterInput param={top} value={filters[top]} placeholder={topLabel} title={`${topLabel} — ${DATE_HINT}`} />
        <ColumnFilterInput param={bottom} value={filters[bottom]} placeholder={bottomLabel} title={`${bottomLabel} — ${DATE_HINT}`} />
      </div>
    </TableHead>
  )
  return (
    <TableRow className="hover:bg-transparent">
      <TableHead className="py-1">
        <ColumnFilterInput param="fCode" value={filters.fCode} placeholder="검색" />
      </TableHead>
      <TableHead colSpan={4} />
      <TableHead className="py-1">
        <ColumnFilterInput param="fIssuer" value={filters.fIssuer} placeholder="발행처/광고주 검색" />
      </TableHead>
      <TableHead className="py-1">
        <ColumnFilterInput param="fSupplier" value={filters.fSupplier} placeholder="매체사 검색" />
      </TableHead>
      <TableHead className="py-1">
        <ColumnFilterInput param="fItem" value={filters.fItem} placeholder="품목명 검색" />
      </TableHead>
      {amount('fSales')}
      {!foreign && amount('fSalesVat')}
      {amount('fSalesGross')}
      {amount('fPurchase')}
      {!foreign && amount('fPurchaseVat')}
      {amount('fPurchaseGross')}
      <TableHead className="py-1">
        <div className="flex gap-1">
          <ColumnFilterSelect
            param="fPaid"
            value={filters.fPaid}
            title="입금 상태"
            options={[
              { value: '', label: '전체' },
              { value: 'paid', label: '입금' },
              { value: 'unpaid', label: '미입금' },
            ]}
          />
          <ColumnFilterSelect
            param="fSettled"
            value={filters.fSettled}
            title="결산 상태"
            options={[
              { value: '', label: '전체' },
              { value: 'settled', label: '결산' },
              { value: 'unsettled', label: '미결산' },
            ]}
          />
        </div>
      </TableHead>
      <TableHead className="py-1">
        {/* 매출수단으로 거르기 (2026-10-21 요청) */}
        <ColumnFilterSelect
          param="fSalesMethod"
          value={filters.fSalesMethod}
          title="매출수단"
          ariaLabel="매출수단 검색"
          className="w-24"
          options={[{ value: '', label: '전체' }, ...salesMethods.map((m) => ({ value: String(m.id), label: m.nameKo })), { value: '-', label: '공백' }]}
        />
      </TableHead>
      {!foreign && date('fSalesInvoice')}
      {!foreign && date('fPurchaseInvoice')}
      {/* 헤더가 두 줄(예정일/실제일)인 컬럼은 필터도 두 칸 (2026-09-16 피드백) */}
      {datePair('fSalesDue', '입금예정', 'fSalesPaid', '입금일')}
      {datePair('fPurchaseDue', '결산연월', 'fPurchasePaid', '결산일')}
      {amount('fProfit')}
      <TableHead colSpan={foreign ? 3 : 2} />
    </TableRow>
  )
}

type ShareUser = { id: string; name: string }
const ShareUsersCtx = createContext<ShareUser[]>([])

/**
 * 성과급 칸 (2026-10-14: 추가 성과급 대상자) — 담당자 몫 + 추가 대상자 몫의 합계.
 * 누르면 사람별로 나눠 보이고, 수정 권한이 있으면 사람·요율을 더하거나 뺀다
 */
function IncentiveAmountCell({ dealId, show, editable, base, stored, fixed, ownerName, initialShares }: { dealId: string; show: boolean; editable: boolean; base: number | null; stored: string | null; fixed: string | null; ownerName: string | null; initialShares: IncentiveShare[] }) {
  const [shares, setShares] = useState(initialShares)
  const [pending, start] = useTransition()
  const [pick, setPick] = useState('')
  const [percent, setPercent] = useState('5')
  const users = useContext(ShareUsersCtx)
  const apply = useContext(PatchCtx)
  const amount = show ? incentiveTotal(base, stored, shares, fixed) : null
  const own = fixedIncentive(fixed)
  if (amount === null) return <span className="text-muted-foreground/60" title={show ? '환율이 없어 계산할 수 없습니다' : undefined}>-</span>
  if (!editable && shares.length === 0) return <span className={cn(amount < 0 && 'text-destructive')}>{formatKRW(amount)}</span>

  function save(next: { userId: string; percent: number }[]) {
    start(async () => {
      const res = await setIncentiveShares(dealId, next)
      if ('error' in res) toast.error(res.error)
      else {
        setShares(res.shares)
        // 행에도 알려 합계용 값(data-num)이 화면과 같게
        apply(dealId, { incentiveShares: res.shares })
        setPick('')
      }
    })
  }
  const asInput = (a: IncentiveShare[]) => a.map((s) => ({ userId: s.userId, percent: Math.round(parseFloat(s.rate) * 10000) / 100 }))
  const won = (rate: string | null) => {
    const v = incentiveAmount(base, rate)
    return v === null ? '-' : formatKRW(v)
  }
  const taken = new Set(shares.map((s) => s.userId))
  return (
    // 표 스크롤 상자에 잘리지 않게 포털 팝오버로 띄운다
    <Popover>
      <PopoverTrigger
        data-slot="incentive-amount"
        title={editable ? '눌러서 사람별 성과급 보기 · 추가 대상자 넣기' : '눌러서 사람별 성과급 보기'}
        className={cn('inline-flex items-center gap-1 rounded px-1 hover:bg-foreground/10', amount < 0 && 'text-destructive', pending && 'opacity-60')}
      >
        {formatKRW(amount)}
        {shares.length > 0 && (
          <span data-slot="share-count" className="rounded bg-sky-100 px-1 text-[10px] font-semibold text-sky-800">
            +{shares.length}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" data-incentive-shares={dealId} className="gap-1 text-[12px]">
        <span className="grid grid-cols-[1fr_auto_auto_1.25rem] items-center gap-x-2 gap-y-1">
          <span className="text-muted-foreground">담당 {ownerName ?? '-'}</span>
          <span className="text-right tabular-nums">{own !== null ? '직접 입력' : `${incentivePercentText(incentiveRate(stored))}%`}</span>
          <span className="text-right tabular-nums">{own !== null ? formatKRW(own) : won(stored)}</span>
          <span />
          {shares.map((s) => (
            <Fragment key={s.userId}>
              <span data-share={s.name}>{s.name}</span>
              <span className="text-right tabular-nums">{incentivePercentText(parseFloat(s.rate))}%</span>
              <span className="text-right tabular-nums">{won(s.rate)}</span>
              {editable ? (
                <button type="button" aria-label={`${s.name} 빼기`} disabled={pending} className="text-muted-foreground hover:text-destructive" onClick={() => save(asInput(shares.filter((x) => x.userId !== s.userId)))}>
                  <X className="size-3.5" />
                </button>
              ) : (
                <span />
              )}
            </Fragment>
          ))}
        </span>
        {editable && (
          <span className="mt-1 flex items-center gap-1 border-t pt-2">
            <select aria-label="추가 대상자" value={pick} onChange={(e) => setPick(e.target.value)} className="h-7 min-w-0 flex-1 rounded border bg-background px-1">
              <option value="">사람 선택</option>
              {users.filter((u) => !taken.has(u.id) && u.name !== ownerName).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <input aria-label="추가 대상자 요율" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} className="h-7 w-12 rounded border bg-background px-1 text-right tabular-nums" />
            <span>%</span>
            <button
              type="button"
              disabled={!pick || pending || !(parseFloat(percent) >= 0)}
              className="h-7 rounded bg-primary px-2 text-primary-foreground disabled:opacity-40"
              onClick={() => save([...asInput(shares), { userId: pick, percent: parseFloat(percent) }])}
            >
              추가
            </button>
          </span>
        )}
      </PopoverContent>
    </Popover>
  )
}

type Picked = { id: string; code: string; canEdit: boolean; canDelete: boolean }

/**
 * 체크박스로 고른 거래 일괄 작업 (2026-09-17 피드백): 계산서 발행일 한 번에 지정 · 여러 건 삭제.
 * 선택 상태를 표 컴포넌트에 두면 체크할 때마다 수백 행이 다시 그려지므로, 체크박스는 비제어로 두고 여기서 change 이벤트만 모아 센다.
 */
function BulkBar({ container, showAll, foreign }: { container: React.RefObject<HTMLDivElement | null>; showAll: () => boolean; foreign: boolean }) {
  const router = useRouter()
  const [picked, setPicked] = useState<Picked[]>([])
  const [side, setSide] = useState<'sales' | 'purchase'>('sales')
  const [date, setDate] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    const root = container.current
    if (!root) return
    // 새로 마운트될 때(필터 변경) 남아 있던 체크를 지운다
    for (const b of root.querySelectorAll<HTMLInputElement>('input[data-row-select], input[data-select-all]')) b.checked = false
    const boxes = () => [...root.querySelectorAll<HTMLInputElement>('input[data-row-select]')]
    const read = () =>
      setPicked(
        boxes()
          .filter((b) => b.checked)
          .map((b) => ({ id: b.dataset.id!, code: b.dataset.code ?? '', canEdit: b.dataset.canEdit === '1', canDelete: b.dataset.canDelete === '1' })),
      )
    const onChange = (e: Event) => {
      const t = e.target as HTMLInputElement
      if (t.matches?.('input[data-select-all]')) {
        // 아직 그리지 않은 행이 있으면 먼저 다 그리고(렌더 뒤 이 이벤트가 다시 온다) 그때 선택한다
        if (t.checked && showAll()) return
        for (const b of boxes()) b.checked = t.checked
      } else if (!t.matches?.('input[data-row-select]')) return
      read()
    }
    root.addEventListener('change', onChange)
    // 체크박스 이벤트를 받기 시작했다는 표시 — 화면이 뜬 직후 눌린 체크가 무시되는 걸 테스트에서 피하려고
    root.dataset.bulkReady = ''
    return () => {
      root.removeEventListener('change', onChange)
      delete root.dataset.bulkReady
    }
  }, [container, showAll])

  function clear() {
    const root = container.current
    if (root) for (const b of root.querySelectorAll<HTMLInputElement>('input[data-row-select], input[data-select-all]')) b.checked = false
    setPicked([])
  }

  if (picked.length === 0) return null
  const editable = picked.filter((p) => p.canEdit)
  const deletable = picked.filter((p) => p.canDelete)

  function applyInvoiceDate() {
    if (editable.length === 0) return
    start(async () => {
      const res = await bulkSetInvoiceDate({ ids: editable.map((p) => p.id), side, date })
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      const label = side === 'sales' ? '매출계산서' : '매입계산서'
      toast.success(`${label} 발행일을 ${res.updated}건에 ${date ?? '비움'}(으)로 적용했습니다`, res.skipped ? { description: `권한이 없는 ${res.skipped}건은 건너뛰었습니다` } : undefined)
      clear()
      router.refresh()
    })
  }

  function removePicked() {
    if (deletable.length === 0) {
      toast.error('삭제할 수 있는 거래가 없습니다', { description: '본인 거래만 삭제할 수 있습니다' })
      return
    }
    const skip = picked.length - deletable.length
    // 확인 메시지는 한 번만 (고객 요청)
    if (!confirm(`선택한 거래 ${deletable.length}건을 삭제하시겠습니까?${skip ? `\n(삭제 권한이 없는 ${skip}건은 제외됩니다)` : ''}`)) return
    start(async () => {
      const res = await deleteDeals(deletable.map((p) => p.id))
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      toast.success(`거래 ${res.deleted}건을 삭제했습니다`)
      clear()
      router.refresh()
    })
  }

  return (
    <div data-slot="deals-bulk-bar" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-muted/50 px-4 py-2 text-[12.5px]">
      <span>
        <b>{picked.length}</b>건 선택
      </span>
      {!foreign && (<>
      <span className="h-4 w-px bg-border" />
      <span className="flex items-center gap-1.5">
        <span className="text-muted-foreground">계산서 발행일 일괄 수정</span>
        <select
          aria-label="계산서 구분"
          className="h-7 rounded-md border bg-background px-1.5 text-[12.5px]"
          value={side}
          onChange={(e) => setSide(e.target.value as 'sales' | 'purchase')}
        >
          <option value="sales">매출계산서</option>
          <option value="purchase">매입계산서</option>
        </select>
        <DateInput compact aria-label="일괄 발행일" value={date} onChange={setDate} className="w-[104px]" inputClassName="h-7 w-[104px] border-input" />
        <Button size="sm" className="h-7" disabled={pending || editable.length === 0} onClick={applyInvoiceDate} title={date ? undefined : '날짜를 비워 두면 발행일을 지웁니다'}>
          {pending ? '적용 중...' : `${editable.length}건에 적용`}
        </Button>
      </span>
      </>)}
      <span className="h-4 w-px bg-border" />
      <Button size="sm" variant="destructive" className="h-7 gap-1.5" disabled={pending} onClick={removePicked}>
        <Trash2 className="size-3.5" />
        선택 삭제
      </Button>
      <button type="button" className="text-muted-foreground hover:text-foreground" onClick={clear}>
        선택 해제
      </button>
    </div>
  )
}

/**
 * foreign: 미국·중국법인 (2026-10-12 요청) — 부가세·계산서 발행일 칸을 빼고, 손익 옆에 손익(KRW)을 넣는다. 성과급 = 손익(KRW) × 인센티브
 */
export function DealsTable({ rows: serverRows, columnFilters = {}, canCopy = false, foreign = false, shareUsers = [], salesMethods = [] }: { rows: Row[]; columnFilters?: ColumnFilters; canCopy?: boolean; foreign?: boolean; shareUsers?: ShareUser[]; salesMethods?: SalesMethodOption[] }) {
  const colCount = foreign ? 20 : 23
  // 인라인 수정 결과는 서버가 돌려준 그 행 값으로 덮어쓴다. 서버 목록이 새로 오면 비운다
  const [patches, setPatches] = useState<Record<string, Partial<Row>>>({})
  useEffect(() => setPatches({}), [serverRows])
  const apply = useCallback((id: string, patch: Partial<Row>) => setPatches((s) => ({ ...s, [id]: { ...s[id], ...patch } })), [])
  const rows = useMemo(() => serverRows.map((r) => (patches[r.id] ? { ...r, ...patches[r.id] } : r)), [serverRows, patches])
  const hasFilter = Object.values(columnFilters).some(Boolean)
  // 상세에서 돌아올 때 필터 유지 (2026-09-14 피드백)
  const search = useSearchParams().toString()
  const container = useRef<HTMLDivElement>(null)
  // 성능(2026-10-09): 1,800행을 한 번에 그리면 HTML 20MB·6초. 처음 150행만 그리고 끝에 닿으면 이어 그린다
  const [limit, setLimit] = useState(ROW_STEP)
  const wantAll = useRef(false)
  const moreRef = useRef<HTMLTableRowElement>(null)
  useEffect(() => setLimit(ROW_STEP), [search])
  useEffect(() => {
    const el = moreRef.current
    if (!el) return
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) setLimit((l) => l + ROW_STEP)
    }, { root: container.current?.querySelector('[data-slot=deals-scroll]'), rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [limit, rows.length])
  const showAll = useCallback(() => {
    if (limit >= rows.length) return false
    wantAll.current = true
    setLimit(rows.length)
    return true
  }, [limit, rows.length])
  useEffect(() => {
    if (!wantAll.current || limit < rows.length) return
    wantAll.current = false
    const all = container.current?.querySelector<HTMLInputElement>('input[data-select-all]')
    if (all) {
      all.checked = true
      all.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }, [limit, rows.length])
  const detailHref = (id: string) => `/deals/${id}${search ? `?back=${encodeURIComponent('/deals?' + search)}` : ''}`
  if (rows.length === 0 && !hasFilter) {
    return (
      <div className="px-6 py-20 text-center text-sm text-muted-foreground">
        거래가 없습니다. 필터를 조정하거나 [+ 새 거래]를 눌러보세요.
      </div>
    )
  }
  return (
    <PatchCtx.Provider value={apply}>
    <ShareUsersCtx.Provider value={shareUsers}>
    <div ref={container} className="flex min-h-0 flex-1 flex-col">
    {/* 필터·검색이 바뀌면 선택을 비운다 */}
    <BulkBar key={search} container={container} showAll={showAll} foreign={foreign} />
    {/* 표 자체가 가로·세로 스크롤 상자(남은 화면 높이를 채움) — 헤더 두 줄은 상자 상단에 고정, 가로 스크롤바는 상자 하단(항상 화면 안)에 보임. */}
    <div
      data-slot="deals-scroll"
      className={cn(
        'min-h-0 flex-1 overflow-auto overscroll-contain border-b',
        '[&::-webkit-scrollbar]:size-2.5 [&::-webkit-scrollbar-track]:bg-muted/60 [&::-webkit-scrollbar-corner]:bg-muted/60',
        '[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/50',
        // 합계용으로 고른 금액 칸
        '[&_td[data-picked]]:bg-primary/15! [&_td[data-picked]]:shadow-[inset_0_0_0_1px_var(--primary)]',
      )}
    >
      <table className="w-full caption-bottom text-sm">
        {/* border-collapse 표에서 sticky 헤더의 행 테두리는 틈이 생겨 아래 글자가 비친다 → 테두리 대신 셀 안쪽 그림자로 선을 그린다 */}
        <TableHeader className="sticky top-0 z-20 bg-card [&_th]:bg-card [&_th]:shadow-[inset_0_-1px_0_var(--border)] [&_tr]:border-b-0 [&_th[data-side=sales]]:bg-amber-50 [&_th[data-side=purchase]]:bg-rose-50 dark:[&_th[data-side=sales]]:bg-amber-950/40 dark:[&_th[data-side=purchase]]:bg-rose-950/40">
          <TableRow className="hover:bg-transparent">
            <TableHead>
              <span className="flex items-center gap-2">
                <input type="checkbox" data-select-all aria-label="전체 선택" title="화면의 거래 전체 선택" className="size-3.5 accent-[var(--primary)]" />
                <SortLabel sort="code">거래코드</SortLabel>
              </span>
            </TableHead>
            <TableHead className="w-16 text-center" title="첨부파일 · 복사">📎</TableHead>
            <TableHead><SortLabel sort="accrual">귀속</SortLabel></TableHead>
            <TableHead><SortLabel sort="category">상품구분</SortLabel></TableHead>
            <TableHead><SortLabel sort="owner">담당</SortLabel></TableHead>
            <TableHead><SortLabel sort="issuer">발행처 / 광고주</SortLabel></TableHead>
            <TableHead data-side="purchase"><SortLabel sort="supplier">매체사</SortLabel></TableHead>
            <TableHead><SortLabel sort="item">품목명</SortLabel></TableHead>
            <TableHead className="text-right"><SortLabel sort="sales">매출</SortLabel></TableHead>
            {!foreign && <TableHead className="text-right"><SortLabel sort="salesVat">부가세</SortLabel></TableHead>}
            <TableHead className="text-right" title="매출금 + 부가세"><SortLabel sort="salesGross">총매출{!foreign && <><br />(VAT 포함)</>}</SortLabel></TableHead>
            <TableHead data-side="purchase" className="text-right"><SortLabel sort="purchase">매입</SortLabel></TableHead>
            {!foreign && <TableHead data-side="purchase" className="text-right"><SortLabel sort="purchaseVat">부가세</SortLabel></TableHead>}
            <TableHead data-side="purchase" className="text-right" title="매입금 + 부가세"><SortLabel sort="purchaseGross">총매입{!foreign && <><br />(VAT 포함)</>}</SortLabel></TableHead>
            <TableHead className="text-center">입금 / 결산</TableHead>
            <TableHead><SortLabel sort="salesMethod">매출수단</SortLabel></TableHead>
            {/* 매출 쪽(노랑)·매입 쪽(분홍) 날짜 칸 색 구분 (2026-11-02 요청), 매체사·매입·부가세·총매입도 분홍 (11-09) */}
            {!foreign && <TableHead data-side="sales"><SortLabel sort="salesInvoice">매출계산서<br />발행일</SortLabel></TableHead>}
            {!foreign && <TableHead data-side="purchase"><SortLabel sort="purchaseInvoice">매입계산서<br />발행일</SortLabel></TableHead>}
            <TableHead data-side="sales"><SortLabel sort="salesDue">입금예정일</SortLabel><br /><SortLabel sort="salesPaid">입금일</SortLabel></TableHead>
            <TableHead data-side="purchase"><SortLabel sort="settlement">결산연월일</SortLabel><br /><SortLabel sort="purchasePaid">결산일</SortLabel></TableHead>
            {/* 손익 → 인센티브 → 성과급 순으로 맨 오른쪽 (2026-10-06 고객 요청) */}
            <TableHead className="text-right"><SortLabel sort="profit">손익</SortLabel></TableHead>
            {foreign && <TableHead className="text-right" title="매출 입금일 기준 환율 · 손익 × 환율">손익<br />(KRW)</TableHead>}
            <TableHead className="text-right" title="기본 5% · 거래마다 따로 정할 수 있습니다"><SortLabel sort="incentiveRate">인센티브<br />(%)</SortLabel></TableHead>
            <TableHead className="text-right" title={foreign ? '인센티브(%) × 손익(KRW)' : '인센티브(%) × 손익'}><SortLabel sort="incentive">성과급</SortLabel></TableHead>
          </TableRow>
          <FilterHeaderRow filters={columnFilters} foreign={foreign} salesMethods={salesMethods} />
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={colCount} className="py-14 text-center text-sm text-muted-foreground">
                검색 결과가 없습니다. 필터 입력을 비우고 Enter 를 누르면 해제됩니다.
              </TableCell>
            </TableRow>
          )}
          {rows.slice(0, limit).map((r) => {
            const owner = r.ownerName ?? '-'
            const loss = parseFloat(r.profit ?? '0') < 0
            // 성과급 기준 손익 — 외화 법인은 원화 환산값 (2026-10-12)
            const krw = foreign ? profitKrw(r.profit, r.currency, r.fxRate) : null
            const base = foreign ? krw : r.profit != null ? parseFloat(r.profit) : null
            /** 최근 수정된 칸 음영 + 툴팁 */
            const hl = (col: keyof typeof LIST_COLUMN_FIELDS) => {
              const c = columnChange(r.recentChanges, col)
              return c ? { className: 'bg-yellow-100/80 dark:bg-yellow-900/30', title: changeTitle(c), 'data-changed': '1' as const } : {}
            }
            const cell = (col: keyof typeof LIST_COLUMN_FIELDS, className?: string) => {
              const h = hl(col)
              return { ...h, className: cn(className, h.className) }
            }
            return (
              <TableRow key={r.id} data-row-id={r.id} className="hover:bg-muted/60">
                <TableCell {...cell('code')}>
                  <span className="flex items-center gap-2">
                  <ReviewMark dealId={r.id} value={r.reviewStatus ?? null} who={r.reviewWho ?? { admin: false, owner: false }} />
                  {(r.canTogglePaid || r.canDelete) && (
                    <input
                      type="checkbox"
                      data-row-select
                      data-id={r.id}
                      data-code={r.dealCode}
                      data-can-edit={r.canTogglePaid ? '1' : '0'}
                      data-can-delete={r.canDelete ? '1' : '0'}
                      aria-label={`${r.dealCode} 선택`}
                      className="size-3.5 shrink-0 accent-[var(--primary)]"
                    />
                  )}
                  <span>
                  <Link
                    prefetch={false}
                    href={detailHref(r.id)}
                    className="text-[13px] font-medium tabular-nums text-foreground hover:text-brand"
                  >
                    {r.dealCode}
                  </Link>
                  {r.currency !== 'KRW' && (
                    <Badge variant="outline" className="ml-1">
                      {r.currency}
                    </Badge>
                  )}
                  </span>
                  </span>
                </TableCell>
                <TableCell className="text-center">
                  <div className="flex items-center justify-center gap-0.5">
                  <AttachmentButton
                    targetType="deal"
                    targetId={r.id}
                    title={`${r.dealCode} · ${r.issuerName ?? ''}${r.itemName ? ` · ${r.itemName}` : ''}`}
                    count={r.attachmentCount ?? 0}
                    canEdit={r.canTogglePaid}
                  />
                  {canCopy && (
                    <Link
                      prefetch={false}
                      href={`/deals/new?copy=${r.id}`}
                      aria-label={`${r.dealCode} 복사`}
                      title="이 거래를 복사해 새 거래 등록 (거래코드는 새로 채번)"
                      className="grid size-7 place-items-center rounded-md text-muted-foreground/70 hover:bg-muted hover:text-foreground"
                    >
                      <Copy className="size-3.5" />
                    </Link>
                  )}
                  </div>
                </TableCell>
                <TableCell {...cell('accrual', 'text-xs text-muted-foreground')}>
                  <InlineAccrual dealId={r.id} year={r.accrualYear} month={r.accrualMonth} enabled={r.canTogglePaid} />
                </TableCell>
                <TableCell {...cell('category')}>
                  {r.categoryName ? (
                    <span className="inline-flex h-[22px] items-center rounded-full bg-info px-2.5 text-[12px] text-info-foreground">
                      {r.categoryName}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">-</span>
                  )}
                </TableCell>
                <TableCell {...cell('owner')}>
                  {r.ownerEmail ? (
                    <OwnerMailLink r={r} owner={owner} />
                  ) : (
                    <span className="text-[13px]">{owner}</span>
                  )}
                </TableCell>
                <TableCell {...cell('issuer', 'text-[13px]')}>
                  <div>{r.issuerName ?? '-'}</div>
                  {r.advertiserName && r.advertiserName !== r.issuerName && (
                    <div className="text-muted-foreground">→ {r.advertiserName}</div>
                  )}
                </TableCell>
                <TableCell {...cell('supplier', 'text-[13px] text-muted-foreground')}>
                  <span className="flex items-center gap-1.5">
                    <span>{r.supplierName ?? '-'}</span>
                    <BankInfo name={r.supplierName} bank={r.supplierBankName ?? null} account={r.supplierAccountNo ?? null} holder={r.supplierAccountHolder ?? null} />
                  </span>
                </TableCell>
                <TableCell {...cell('item', 'max-w-56 truncate text-[12.5px]')} title={r.itemName ?? undefined}>
                  {r.itemName ?? <span className="text-muted-foreground">-</span>}
                </TableCell>
                <TableCell {...cell('salesNet', 'text-right text-[13px] tabular-nums')} {...sumAttrs('salesNet', r.salesAmountNet)}>
                  <InlineAmount dealId={r.id} field="salesAmountNet" value={r.salesAmountNet} enabled={r.canTogglePaid} memo={r.salesMemo} memoLabel="매출 비고" />
                </TableCell>
                {!foreign && (
                  <TableCell {...cell('salesVat', 'text-right text-[13px] text-muted-foreground tabular-nums')} {...sumAttrs('salesVat', r.salesVat)}>
                    {formatKRW(r.salesVat)}
                  </TableCell>
                )}
                <TableCell className="text-right text-[13px] tabular-nums" data-col="salesGross" {...sumAttrs('salesGross', r.salesAmountGross)}>
                  {formatKRW(r.salesAmountGross ?? null)}
                </TableCell>
                <TableCell {...cell('purchaseNet', 'text-right text-[13px] tabular-nums')} {...sumAttrs('purchaseNet', r.purchaseAmountNet)}>
                  <InlineAmount dealId={r.id} field="purchaseAmountNet" value={r.purchaseAmountNet} enabled={r.canTogglePaid} memo={r.purchaseMemo} memoLabel="매입 비고" />
                </TableCell>
                {!foreign && (
                  <TableCell {...cell('purchaseVat', 'text-right text-[13px] text-muted-foreground tabular-nums')} {...sumAttrs('purchaseVat', r.purchaseVat)}>
                    {formatKRW(r.purchaseVat)}
                  </TableCell>
                )}
                <TableCell className="text-right text-[13px] tabular-nums" data-col="purchaseGross" {...sumAttrs('purchaseGross', r.purchaseAmountGross)}>
                  {formatKRW(r.purchaseAmountGross ?? null)}
                </TableCell>
                <TableCell {...cell('paid')}>
                  {/* 입금·결산을 고정 폭 두 칸에 왼쪽 맞춤 — 한쪽이 '-' 여도 다른 쪽 위치가 줄마다 같게 (2026-11-03 요청) */}
                  <div data-paid-slots className="grid grid-cols-[4rem_4rem] justify-center justify-items-start gap-2">
                    {/* 금액 없는 쪽은 입금/결산 표시 안 함 (2026-09-09 피드백). 마이너스 금액(상계·환불)도 표시 (2026-10-06) */}
                    {parseFloat(r.salesAmountNet ?? '0') !== 0 ? (
                      <PaidToggle
                        dealId={r.id}
                        side="sales"
                        done={r.salesPaidStatus === 'completed'}
                        doneLabel="입금"
                        todoLabel="미입금"
                        enabled={r.canTogglePaid}
                      />
                    ) : (
                      <span className="pl-0.5 text-[12px] text-muted-foreground/50">-</span>
                    )}
                    {parseFloat(r.purchaseAmountNet ?? '0') !== 0 ? (
                      <PaidToggle
                        dealId={r.id}
                        side="purchase"
                        done={r.purchasePaidStatus === 'completed'}
                        doneLabel="결산"
                        todoLabel="미결산"
                        enabled={r.canTogglePaid}
                      />
                    ) : (
                      <span className="pl-0.5 text-[12px] text-muted-foreground/50">-</span>
                    )}
                  </div>
                </TableCell>
                <TableCell {...cell('salesMethod', 'whitespace-nowrap text-[12px] text-muted-foreground')} data-col="salesMethod">
                  <InlineSalesMethod dealId={r.id} value={r.salesMethodId ?? null} name={r.salesMethodName ?? null} options={salesMethods} enabled={r.canTogglePaid} />
                </TableCell>
                {!foreign && (
                  <TableCell {...cell('salesInvoice', 'text-[12px] tabular-nums')}>
                    <InlineDate dealId={r.id} field="salesInvoiceDate" value={r.salesInvoiceDate} enabled={r.canTogglePaid} muted />
                  </TableCell>
                )}
                {!foreign && (
                  <TableCell {...cell('purchaseInvoice', 'text-[12px] tabular-nums')}>
                    <InlineDate dealId={r.id} field="purchaseInvoiceDate" value={r.purchaseInvoiceDate} enabled={r.canTogglePaid} muted />
                  </TableCell>
                )}
                <TableCell {...cell('salesDates')}>
                  <div className="text-[12px] leading-tight tabular-nums">
                    <div>
                      <InlineDate dealId={r.id} field="salesDueDate" value={r.salesDueDate} enabled={r.canTogglePaid} muted />
                    </div>
                    <div>
                      <InlineDate dealId={r.id} field="salesPaidDate" value={r.salesPaidDate} enabled={r.canTogglePaid} muted={!r.salesPaidDate} />
                    </div>
                  </div>
                </TableCell>
                <TableCell {...cell('purchaseDates')}>
                  <div className="text-[12px] leading-tight tabular-nums">
                    <div>
                      {/* 결산예정일 대신 결산연월일 (2026-10-06·10-14 요청) — 클릭해서 YYYY-MM-DD 로 수정 */}
                      <InlineSettlement dealId={r.id} year={r.settlementYear} month={r.settlementMonth} day={r.settlementDay ?? null} enabled={r.canTogglePaid} />
                    </div>
                    <div>
                      <InlineDate dealId={r.id} field="purchasePaidDate" value={r.purchasePaidDate} enabled={r.canTogglePaid} muted={!r.purchasePaidDate} />
                    </div>
                  </div>
                </TableCell>
                <TableCell
                  {...cell('profit', cn('text-right text-[13px] font-medium tabular-nums', loss ? 'text-destructive' : 'text-success-foreground'))}
                  {...sumAttrs('profit', r.profit)}
                  {...(r.profitAdjusted != null ? { 'data-adjusted': '1', title: `조정 손익 (자동 계산 ${formatKRW((parseFloat(r.salesAmountNet ?? '') || 0) - (parseFloat(r.purchaseAmountNet ?? '') || 0))})${r.profitAdjustMemo ? ` · ${r.profitAdjustMemo}` : ''}` } : {})}
                >
                  {r.profitAdjusted != null && <span className="mr-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">조정</span>}
                  {formatKRW(r.profit)}
                </TableCell>
                {foreign && (
                  <TableCell
                    data-col="profitKrw"
                    {...sumAttrs('profitKrw', krw)}
                    className={cn('text-right text-[13px] tabular-nums', krw != null && krw < 0 && 'text-destructive')}
                    title={r.fxRate ? `환율 ${parseFloat(r.fxRate).toLocaleString()} (매출 입금일 기준)` : '환율 없음 — 매출 입금일을 넣으면 자동으로 채워집니다'}
                  >
                    {krw != null ? formatKRW(krw) : <span className="text-muted-foreground/60">-</span>}
                  </TableCell>
                )}
                <TableCell className="text-right text-[13px] tabular-nums" data-col="incentiveRate">
                  {r.canViewIncentive ? <InlineIncentive dealId={r.id} stored={r.commissionPct ?? null} enabled={Boolean(r.canEditIncentive)} /> : <span className="text-muted-foreground/60">-</span>}
                </TableCell>
                <TableCell className="text-right text-[13px] tabular-nums" data-col="incentiveAmount" {...sumAttrs('incentiveAmount', r.canViewIncentive ? incentiveTotal(base, r.commissionPct ?? null, r.incentiveShares ?? [], r.commissionAmount ?? null) : null)}>
                  <IncentiveAmountCell
                    dealId={r.id}
                    show={Boolean(r.canViewIncentive)}
                    editable={Boolean(r.canEditIncentive)}
                    base={base}
                    stored={r.commissionPct ?? null}
                    fixed={r.commissionAmount ?? null}
                    ownerName={r.ownerName}
                    initialShares={r.incentiveShares ?? []}
                  />
                </TableCell>
              </TableRow>
            )
          })}
          {limit < rows.length && (
            <TableRow ref={moreRef} data-slot="deals-more" className="hover:bg-transparent">
              <TableCell colSpan={colCount} className="py-3 text-center text-[12.5px] text-muted-foreground">
                {rows.length.toLocaleString()}건 중 {Math.min(limit, rows.length).toLocaleString()}건 표시 · 스크롤하면 이어서 보입니다 ·{' '}
                <button type="button" className="font-medium text-foreground underline-offset-2 hover:underline" onClick={() => setLimit(rows.length)}>
                  전부 보기
                </button>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </table>
    </div>
    <CellSumBar key={`sum-${search}`} container={container} version={rows} fractional={foreign} />
    </div>
    </ShareUsersCtx.Provider>
    </PatchCtx.Provider>
  )
}
