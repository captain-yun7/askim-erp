/**
 * 목록에서 걸어 둔 필터를 기억했다가 등록·수정·삭제 뒤 같은 상태의 목록으로 돌아간다 (2026-09-29 요청).
 * 탭 단위(sessionStorage)로만 기억하고, 왼쪽 메뉴로 목록을 다시 열면 필터 없는 주소가 기억된다.
 */
const KEY = 'askim-list:'

export function rememberList(path: string, search: string) {
  try {
    sessionStorage.setItem(KEY + path, search)
  } catch {}
}

export function listHref(path: string): string {
  try {
    const search = sessionStorage.getItem(KEY + path)
    return search ? `${path}?${search}` : path
  } catch {
    return path
  }
}

/**
 * 화면 이동 기록 — 어느 화면에서, 뒤로가기로 왔는지 (2026-12-17 요청: 다른 메뉴에 갔다가 돌아오면 거래 검색이 남아 있음)
 * AppShell 이 주소가 바뀔 때마다 trackPath 를 부른다. 자식(목록 화면) 효과가 먼저 돌 수도 있어 둘 다 처리한다.
 */
let cur: string | null = null
let prev: string | null = null
let curViaPop = false
let popAt = 0
let listening = false
// 뒤로가기 직후 이 시간 안에 바뀐 화면만 뒤로가기로 본다 (같은 화면 안 필터 뒤로가기는 주소 경로가 안 바뀌어 기록되지 않는다)
const POP_MS = 3000
const popPending = () => Date.now() - popAt < POP_MS

export function trackPath(path: string) {
  if (typeof window !== 'undefined' && !listening) {
    listening = true
    window.addEventListener('popstate', () => {
      popAt = Date.now()
    })
  }
  if (path === cur) return
  prev = cur
  cur = path
  curViaPop = popPending()
  popAt = 0
}

/** path 화면에 막 들어왔을 때 — 직전 화면 주소와 뒤로·앞으로 가기였는지 */
export function arrivedFrom(path: string): { from: string | null; viaPop: boolean } {
  return cur === path ? { from: prev, viaPop: curViaPop } : { from: cur, viaPop: popPending() }
}
