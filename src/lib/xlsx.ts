import * as XLSX from 'xlsx'

export type XlsxCell = string | number | null
/** 셀 메모(엑셀 '메모' — 마우스를 올리면 보이는 빨간 삼각형). r·c 는 rows 기준 0부터 */
export type XlsxNote = { r: number; c: number; text: string }
export type XlsxSheet = { name: string; rows: XlsxCell[][]; widths?: number[]; notes?: XlsxNote[] }

/** 시트 → xlsx base64 (서버 액션이 돌려주면 클라이언트에서 저장) */
export function toXlsx(sheets: XlsxSheet[]): string {
  const wb = XLSX.utils.book_new()
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows)
    if (s.widths) ws['!cols'] = s.widths.map((wch) => ({ wch }))
    for (const n of s.notes ?? []) {
      const addr = XLSX.utils.encode_cell({ r: n.r, c: n.c })
      const cell: XLSX.CellObject = ws[addr] ?? { t: 's', v: '' }
      const comments = Object.assign([{ a: 'ERP', t: n.text }], { hidden: true }) as XLSX.Comments
      cell.c = comments
      ws[addr] = cell
    }
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31))
  }
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer).toString('base64')
}
