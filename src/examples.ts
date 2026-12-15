import type { Project } from './types'

// Illustrative projects only. These coordinates do not describe a real development.
const rows: [string, string, string, string, number, number, number][] = [
  ['반포 리버파크', '서초구', '반포동', '프리미엄', 1240, 37.505, 126.998],
  ['성수 포레스트', '성동구', '성수동', '중가', 832, 37.546, 127.044],
  ['마포 센트럴 스퀘어', '마포구', '공덕동', '중저가', 1056, 37.547, 126.955],
  ['한남 더 테라스', '용산구', '한남동', '프리미엄', 462, 37.534, 127.006],
  ['이촌 리버뷰', '용산구', '이촌동', '중가', 728, 37.517, 126.968],
  ['흑석 힐스테이트 가든', '동작구', '흑석동', '중가', 684, 37.505, 126.962],
  ['여의도 파크원 레지던스', '영등포구', '여의도동', '프리미엄', 912, 37.522, 126.923],
  ['대치 그린스퀘어', '강남구', '대치동', '중가', 576, 37.5, 127.06],
  ['왕십리 센트럴 포레', '성동구', '행당동', '중저가', 924, 37.563, 127.031],
  ['아현 가든시티', '마포구', '아현동', '중저가', 648, 37.558, 126.951],
  ['서초 아크리움', '서초구', '서초동', '프리미엄', 384, 37.488, 127.018],
  ['상도 어반클래스', '동작구', '상도동', '저가', 528, 37.497, 126.947],
]
export const examples: Project[] = rows.map(([name, district, dong, grade, households, lat, lng], index) => ({
  id: `demo-id-${index + 1}`, name, region: '서울특별시', district,
  address: `서울특별시 ${district} ${dong}`, grade, date: `2026-01-${String(20 - index).padStart(2, '0')}`,
  households, builder: '미확인', start: '', end: '', link: '', lat, lng, sample: true,
  models: (index % 3 === 0 ? ['59A', '59B', '84A', '84B'] : ['59A', '84A', '84B']).map(type => ({
    type, amount: null, area: null,
  })),
}))
