export type Grade = '저가' | '중저가' | '중가' | '고가' | '프리미엄' | '미지정'
export type Project = {
  id: string
  name: string
  address: string
  region: string
  district: string
  grade: string
  price_per_pyeong?: number | null
  grade_basis?: string
  date: string
  households: number | null
  builder: string
  start: string
  end: string
  link: string
  homepage?: string
  image?: string
  lat: number | null
  lng: number | null
  sample: boolean
  models: { type: string; amount: number | null; area: number | null }[]
}
export type Material = {
  id: string | number
  project_id: string
  room: string
  item: string
  brand: string
  sample?: boolean
}
export type Page = 'map' | 'materials' | 'compare' | 'draft' | 'review' | 'settings'
export type CoordinateRun = {
  startedAt: string
  finishedAt: string
  phase: 'running' | 'done' | 'stopped'
  total: number
  reused: number
  success: number
  unmatched: number
  errors: number
  unattempted: number
  missingAddress: number
  reason: string
}
export function hasMapPosition(project: Project) {
  const { lat, lng } = project
  return typeof lat === 'number' && lat > 32 && lat < 39 && typeof lng === 'number' && lng > 124 && lng < 132
}
export type SyncStatus = {
  coordinateRun?: CoordinateRun | null
  running: boolean
  dataSuccess?: string
  lastAttempt: string
  lastSuccess: string
  message: string
  counts: { projects: number; models: number; coords: number }
}
export const grades = ['저가', '중저가', '중가', '고가', '프리미엄', '미지정']
export const gradeClass = (grade: string) => ['low', 'value', 'mid', 'high', 'premium', 'none'][Math.max(0, grades.indexOf(grade))]
