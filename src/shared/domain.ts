export const inspectionLabels = {
  not_checked: 'Belum diperiksa', normal: 'Normal / Selesai', issue: 'Ada kendala', not_applicable: 'Tidak berlaku',
} as const
export const submissionLabels = {
  pending: 'Menunggu', draft: 'Draf', submitted: 'Terkirim', revised: 'Direvisi',
} as const
export const reportLabels = {
  draft: 'Draf', partial: 'Sebagian terkirim', submitted: 'Semua terkirim', finalized: 'Difinalisasi',
} as const
export const policyLabels = { optional: 'Opsional', explanation: 'Foto atau alasan', required: 'Foto wajib' } as const
export type Inspection = keyof typeof inspectionLabels
export type Submission = keyof typeof submissionLabels
export type ReportState = keyof typeof reportLabels
export type Policy = keyof typeof policyLabels
export const complete = (status: Submission) => status === 'submitted' || status === 'revised'
export const timezone = 'Asia/Jakarta'
const dateParts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
const localParts = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
const dateLabel = new Intl.DateTimeFormat('id-ID', { timeZone: timezone, dateStyle: 'full' })
const timeLabel = new Intl.DateTimeFormat('id-ID', { timeZone: timezone, dateStyle: 'medium', timeStyle: 'medium' })

export const todayWib = (now = new Date()) => dateParts.format(now)
export const dateText = (day: string) => dateLabel.format(new Date(day + 'T00:00:00+07:00'))
export const timeText = (value: string | null | undefined) => value ? timeLabel.format(new Date(value)) + ' WIB' : 'Tidak tercatat'
export const asWibInput = (value: string | null) => value ? localParts.format(new Date(value)).replace(' ', 'T').slice(0, 16) : ''
export const weekdayMask = (day: string) => 1 << ((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7)
export const reportTitle = (value: Pick<Report, 'report_date' | 'name' | 'department'>) =>
  ('Laporan Rutinitas Harian - ' + dateText(value.report_date) + ' - ' + value.name + ', ' + value.department).toLocaleUpperCase('id-ID')
export const slug = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'dokumentasi'

export function photoName(uploaded: Date, title: string, sequence: number, id: string, extension: string) {
  const [date, time] = localParts.format(uploaded).split(' ')
  return date.split('-').reverse().join('-') + '_' + time.replaceAll(':', '-') + '_' + slug(title) + '_' + String(sequence).padStart(2, '0') + '_' + id.replaceAll('-', '').slice(0, 12) + '.' + extension
}

export interface Profile { id: string; name: string; department: string; organization: string; admin?: boolean }
export interface Report {
  id: string; report_date: string; name: string; department: string; organization: string; state: ReportState
  created_at: string | null; updated_at: string | null; finalized_at: string | null; finalized_by: string | null
  version: number; final_version: number | null; legacy_submitted_at?: string | null
}
export interface Photo {
  id: string; filename: string; original_name: string; mime: string; bytes: number; width: number | null; height: number | null
  uploaded_at: string | null; stored_at: string; state: 'staged' | 'ready'
}
export interface Item {
  id: string; title: string; location: string; description: string; planned_time: string | null; duration: number | null
  inspection: Inspection; submission: Submission; checked_at: string | null; submitted_at: string | null
  updated_at: string | null; revised_at: string | null; notes: string; evidence_note: string
  photo_policy: Policy; version: number; photos: Photo[]
}
export interface Activity {
  id: string; activity_date: string; title: string; description: string; partners: string; status: string
  completed_at: string | null; created_at: string | null; updated_at: string | null; revised_at: string | null; version: number; photos: Photo[]
}
export interface Audit { id: number; actor: string; action: string; entity_type: string; entity_id: string; created_at: string; reason: string | null }
export interface Revision {
  id: string; entity_id: string; entity_type: 'item' | 'event'; version: number; owner: string; reason: string; before_json: string; after_json: string; revised_at: string
}
export interface Detail { report: Report | null; items: Item[]; activities: Activity[]; revisions: Revision[]; audit: Audit[] }
export interface Template {
  id: string; title: string; description: string; location: string; planned_time: string | null; duration: number | null
  photo_policy: Policy; weekdays: number; display_order: number; active: number; effective_date: string; version: number
}
export interface Settings { budget: number; warn_percent: number; max_image_bytes: number; max_photos: number; used_bytes: number }
export interface Dashboard {
  day: string; profile: Profile; active: number; total: number; submitted: number; issues: number; pending: number
  reports: Report[]; eventDays: { day: string; count: number }[]; holidayDays: { day: string; label: string }[]; plannedDays: string[]
  recent: Activity[]; audit: Audit[]
}
