"""가격 기준 단지 등급 자동 분류.

평당가 = 최고 분양가(만원) ÷ 공급면적(㎡) × 3.3058.
전용 84㎡형이 있으면 그 중간값, 없으면 전체 타입의 중간값을 쓴다.
2025년 이후 공고는 지역별 기준 금액, 2025년 이전 공고는 같은 지역·연도 순위.
기준 금액과 비율은 루트의 grade_config.json 에서 바꿀 수 있다.
"""
import json
import re
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = ROOT / 'grade_config.json'
DEFAULT_CONFIG = {
    'price_formula_multiplier': 3.3058,
    'preferred_type': 84,
    'preferred_type_tolerance': 1.0,
    'effective_from': '2025-01-01',
    'labels': ['저가', '중저가', '중가', '고가', '프리미엄'],
    'thresholds': {
        '서울': [0, 4500, 5500, 7000, 9000],
        '경기·인천': [0, 1700, 2100, 2700, 3500],
        '광역시·세종': [0, 1600, 1900, 2400, 3200],
        '그 외': [0, 1100, 1300, 1650, 2200],
    },
    'before_2025_percentiles': [10, 20, 40, 20, 10],
}
METRO = ('부산', '대구', '광주', '대전', '울산', '세종')


def load_config():
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    try:
        loaded = json.loads(CONFIG_PATH.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return cfg
    if isinstance(loaded, dict):
        for key in DEFAULT_CONFIG:
            if key in loaded:
                cfg[key] = loaded[key]
    if not isinstance(cfg.get('thresholds'), dict):
        cfg['thresholds'] = DEFAULT_CONFIG['thresholds']
    if not isinstance(cfg.get('labels'), list) or len(cfg['labels']) != 5:
        cfg['labels'] = DEFAULT_CONFIG['labels']
    if not isinstance(cfg.get('before_2025_percentiles'), list) or len(cfg['before_2025_percentiles']) != 5:
        cfg['before_2025_percentiles'] = DEFAULT_CONFIG['before_2025_percentiles']
    return cfg


def region_group(region):
    name = ' '.join(str(region or '').split())
    if name.startswith('서울'):
        return '서울'
    if name.startswith(('경기', '인천')):
        return '경기·인천'
    if name.startswith(METRO):
        return '광역시·세종'
    return '그 외'


def _type_area(model_type):
    match = re.match(r'\s*0*(\d+(?:\.\d+)?)', str(model_type or ''))
    return float(match.group(1)) if match else None


def pyeong_prices(project, cfg=None):
    """(평당가 목록 전체, 84㎡형 평당가 목록)"""
    cfg = cfg or load_config()
    multiplier = float(cfg['price_formula_multiplier'])
    preferred = float(cfg['preferred_type'])
    tolerance = float(cfg['preferred_type_tolerance'])
    values_all, values_preferred = [], []
    for model in project.get('models') or []:
        try:
            amount = float(model.get('amount'))
            area = float(model.get('area'))
        except (TypeError, ValueError):
            continue
        if amount <= 0 or area <= 0:
            continue
        price = amount / area * multiplier
        values_all.append(price)
        area_type = _type_area(model.get('type'))
        if area_type is not None and abs(area_type - preferred) <= tolerance:
            values_preferred.append(price)
    return values_all, values_preferred


def pyeong_price(project, cfg=None):
    values_all, values_preferred = pyeong_prices(project, cfg)
    values = values_preferred or values_all
    return round(statistics.median(values), 1) if values else None


def _grade_by_price(price, group, cfg):
    labels = cfg['labels']
    thresholds = cfg['thresholds'].get(group)
    if not isinstance(thresholds, list) or len(thresholds) < len(labels):
        thresholds = cfg['thresholds'].get('그 외') or DEFAULT_CONFIG['thresholds']['그 외']
    grade = labels[0]
    for label, bound in zip(labels, thresholds):
        try:
            if price >= float(bound):
                grade = label
        except (TypeError, ValueError):
            continue
    return grade


def all_grades(projects, cfg=None):
    cfg = cfg or load_config()
    labels = cfg['labels']
    effective = str(cfg['effective_from'])
    prices, groups = {}, {}
    for project in projects:
        pid = project.get('id')
        if pid is None:
            continue
        price = pyeong_price(project, cfg)
        prices[pid] = price
        date = str(project.get('date') or '')
        if price is not None and date and date < effective:
            region = ' '.join(str(project.get('region') or '').split()) or '기타'
            groups.setdefault((region, date[:4]), []).append((price, str(pid)))

    ranked = {}
    bands = cfg['before_2025_percentiles']
    cumulative, total = [], 0
    for band in bands:
        try:
            total += float(band)
        except (TypeError, ValueError):
            total += 0
        cumulative.append(total)
    for items in groups.values():
        items.sort(key=lambda pair: (pair[0], pair[1]))
        count = len(items)
        for index, (_, pid) in enumerate(items):
            point = (index + 0.5) / count * 100
            slot = 0
            while slot < len(cumulative) - 1 and point >= cumulative[slot]:
                slot += 1
            ranked[pid] = labels[slot]

    result = {}
    for project in projects:
        pid = project.get('id')
        if pid is None:
            continue
        price = prices.get(pid)
        if price is None:
            result[pid] = {'grade': '미지정', 'price_per_pyeong': None, 'basis': '분양가·공급면적 없음'}
        elif str(pid) in ranked:
            year = str(project.get('date') or '')[:4]
            region = ' '.join(str(project.get('region') or '').split()) or '기타'
            result[pid] = {'grade': ranked[str(pid)], 'price_per_pyeong': price,
                           'basis': f'{region} {year}년 공고 평당가 순위'}
        else:
            group = region_group(project.get('region') or project.get('address'))
            result[pid] = {'grade': _grade_by_price(price, group, cfg), 'price_per_pyeong': price,
                           'basis': f'{group} 기준 금액'}
    return result
