'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect } from 'react'
import { trackPath } from '@/lib/list-return'
import {
  FileBarChart,
  LayoutDashboard,
  Receipt,
  Settings,
  TrendingUp,
  Trophy,
  HeartHandshake,
  Users,
  Wallet,
  CalendarCheck,
  Landmark,
  Target,
  IdCard,
  PieChart,
  MessageSquareWarning,
  Signpost,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { avatarInitials } from '@/lib/format'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EntitySwitcher } from '@/components/layout/entity-switcher'
import type { Entity } from '@/lib/entity'

type NavItem = {
  href: string
  label: string
  icon: typeof Receipt
  exact?: boolean
  soon?: boolean
}

const NAV_SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: '메인',
    items: [{ href: '/', label: '대시보드', icon: LayoutDashboard, exact: true }],
  },
  {
    title: '영업',
    items: [
      { href: '/deals', label: '거래', icon: Receipt },
      { href: '/counterparties', label: '거래처', icon: Users },
      { href: '/deposits', label: '보증금·전속계약', icon: Landmark },
      { href: '/media', label: '매체관리', icon: Signpost },
      { href: '/expenses', label: '판관비', icon: Wallet },
    ],
  },
  {
    title: '리포트',
    items: [
      { href: '/reports/ledger', label: '매출장표', icon: FileBarChart },
      { href: '/reports/collection', label: '월별 수금결산', icon: CalendarCheck },
      { href: '/reports/plan', label: '매출목표·현금흐름', icon: Target },
      { href: '/reports/pnl', label: '월별 손익', icon: TrendingUp },
      { href: '/reports/top-counterparties', label: 'TOP 거래처', icon: Trophy },
      { href: '/reports/sales-analysis', label: '매출분석보고서', icon: PieChart },
      { href: '/reports/donations', label: '기부금', icon: HeartHandshake },
    ],
  },
]

const ADMIN_SECTION: { title: string; items: NavItem[] } = {
  title: '관리',
  items: [
    { href: '/admin', label: '사용자·설정', icon: Settings },
    // 급여 정보 — 관리자에게만 보인다 (2026-10-02 요청)
    { href: '/hr', label: '인사관리', icon: IdCard },
    // 월별·담당자별 수정요청 횟수 — 관리자만 (2026-10-12 요청)
    { href: '/review-requests', label: '수정요청 집계', icon: MessageSquareWarning },
  ],
}

export function AppShell({
  user,
  entity,
  children,
}: {
  user: { name: string; email: string; role: string; team?: string }
  entity: Entity
  children: React.ReactNode
}) {
  const pathname = usePathname()
  useEffect(() => trackPath(pathname), [pathname])
  // 영업: 거래·거래처·보증금만 (2026-08-25 회의)
  const sections =
    user.role === 'admin'
      ? [...NAV_SECTIONS, ADMIN_SECTION]
      : user.role === 'sales'
        ? NAV_SECTIONS.map((s) => ({
            ...s,
            items: s.items.filter((i) =>
              ['/deals', '/counterparties', '/deposits', '/media'].includes(i.href),
            ),
          })).filter((s) => s.items.length > 0)
        : NAV_SECTIONS
  return (
    <div className="flex min-h-[calc(100vh/var(--ui-zoom,1))]">
      {/* 사이드바는 화면에 고정 — 긴 목록을 끝까지 내려야 프로필 메뉴가 보이던 문제(2026-09-16). 높이는 화면 배율(zoom)로 나눠 실제 뷰포트에 맞춤 */}
      <aside className="sticky top-0 hidden h-[calc(100vh/var(--ui-zoom,1))] w-58 shrink-0 flex-col self-start border-r border-sidebar-border bg-sidebar p-3 text-sidebar-foreground md:flex">
        <Link href="/" className="flex items-center gap-2 px-2.5 pb-5 pt-1.5">
          <Image src="/brand/askim-symbol.png" alt="" width={44} height={17} priority />
          <Image
            src="/brand/askim-wordmark-white.png"
            alt="ASKIM"
            width={46}
            height={13}
            className="invert"
            priority
          />
          <span className="text-[12px] font-medium tracking-wide text-subtle-foreground">ERP</span>
        </Link>
        {/* 법인 선택 (2026-10-08) — 한국/미국/중국 */}
        <EntitySwitcher entity={entity} />
        {/* 메뉴가 화면보다 길면(작은 화면·큰 글자) 메뉴만 스크롤 — 프로필은 항상 하단에 보임 */}
        <nav className="-mr-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          {sections.map((section) => (
            <div key={section.title} className="flex flex-col gap-0.5">
              <span className="px-3 pb-1 text-[11px] font-medium tracking-[0.04em] text-subtle-foreground">
                {section.title}
              </span>
              {section.items.map((item) => {
                const Icon = item.icon
                if (item.soon) {
                  return (
                    <span
                      key={item.href}
                      className="flex h-9 cursor-default items-center gap-2.5 rounded-full px-3 text-sm font-medium text-subtle-foreground"
                    >
                      <Icon className="size-4" strokeWidth={1.5} />
                      {item.label}
                      <span className="ml-auto rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-subtle-foreground">
                        준비중
                      </span>
                    </span>
                  )
                }
                const active = item.exact
                  ? pathname === item.href
                  : pathname.startsWith(item.href)
                return (
                  <Link
                    prefetch={false}
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'flex h-9 items-center gap-2.5 rounded-full px-3 text-sm font-medium transition-colors',
                      active
                        ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                        : 'hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground',
                    )}
                  >
                    <Icon className="size-4" strokeWidth={1.5} />
                    {item.label}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>
        <div className="mt-auto shrink-0 border-t border-sidebar-border pt-2">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-sidebar-accent">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-[10.5px] font-medium tracking-tight text-accent-foreground">
                    {avatarInitials(user.name)}
                  </span>
                  <span className="flex flex-col leading-tight">
                    <span className="text-[13px] font-medium text-foreground">
                      {user.name}
                    </span>
                    <span className="text-[11px] text-subtle-foreground">
                      {user.team ?? user.role}
                    </span>
                  </span>
                </button>
              }
            />
            <DropdownMenuContent align="start" side="top" className="w-48">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem render={<Link href="/profile">내 프로필</Link>} />
              <DropdownMenuItem render={<Link href="/profile">글자 크기</Link>} />
              <DropdownMenuSeparator />
              {/* 서버 액션 redirect 는 RSC fetch 로 처리돼 /logout 의 Set-Cookie 가 적용되지 않음(Vercel) → 전체 페이지 이동 */}
              <DropdownMenuItem onClick={() => window.location.assign('/logout')}>
                로그아웃
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>
      {/* overflow-x-auto 대신 min-w-0: main 이 스크롤 컨테이너가 되면 표 하단 고정 스크롤바(sticky)가 viewport 를 못 따라감 */}
      <main className="min-w-0 flex-1 bg-background">{children}</main>
    </div>
  )
}
