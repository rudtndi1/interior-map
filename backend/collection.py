"""Daily ApplyHome snapshot, independent address cache and redacted diagnostics."""
import json
import sqlite3
import threading
import time
from datetime import datetime
from fastapi import APIRouter
from fastapi.responses import JSONResponse
if __package__:
    from .collector_utils import ROOT, KST, FetchProblem, secrets, collect_pages, coords, number, project_id, clean_project
else:
    from collector_utils import ROOT, KST, FetchProblem, secrets, collect_pages, coords, number, project_id, clean_project
router = APIRouter(prefix='/api')
DB = ROOT / 'data/app.db'
lock = threading.Lock()
scheduler_started = False

def conn():
    c = sqlite3.connect(DB, timeout=20)
    c.row_factory = sqlite3.Row
    return c

def init():
    with conn() as c:
        c.executescript('''CREATE TABLE IF NOT EXISTS public_projects(id TEXT PRIMARY KEY,address TEXT,payload TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS address_coords(address TEXT PRIMARY KEY,lat REAL,lng REAL,checked TEXT);
          CREATE TABLE IF NOT EXISTS collector_state(k TEXT PRIMARY KEY,v TEXT NOT NULL);''')
        c.execute("PRAGMA journal_mode=WAL")

def state(k, v):
    with conn() as c:
        c.execute('INSERT OR REPLACE INTO collector_state VALUES (?,?)', (k, str(v)))

def now():
    return datetime.now(KST).isoformat(timespec='seconds')

@router.get('/projects')
def projects():
    if __package__:
        from .grading import all_grades
    else:
        from grading import all_grades
    with conn() as c:
        rows = c.execute('SELECT p.payload,a.lat,a.lng FROM public_projects p LEFT JOIN address_coords a ON a.address=p.address')
        docs = [dict(json.loads(r['payload']), lat=r['lat'], lng=r['lng']) for r in rows]
    grades = all_grades(docs)
    for doc in docs:
        info = grades.get(doc.get('id')) or {}
        doc['grade'] = info.get('grade', '미지정')
        doc['price_per_pyeong'] = info.get('price_per_pyeong')
        doc['grade_basis'] = info.get('basis', '')
    return docs

@router.get('/sync/status')
def status():
    with conn() as c:
        s = dict(c.execute('SELECT k,v FROM collector_state').fetchall())
        count = c.execute('SELECT COUNT(*) FROM public_projects').fetchone()[0]
        mapped = c.execute('SELECT COUNT(*) FROM public_projects p JOIN address_coords a ON a.address=p.address WHERE a.lat IS NOT NULL').fetchone()[0]
    return dict(running=lock.locked(), lastAttempt=s.get('lastAttempt', ''), lastSuccess=s.get('lastSuccess',''),
                message=s.get('message','첫 수집을 준비하고 있습니다.'), dataSuccess=s.get('dataSuccess',''),
                counts=dict(projects=count, models=int(s.get('models', '0')), coords=mapped))

def refresh():
    try:
        keys = secrets()
        state('lastAttempt', now())
        state('message', '청약홈 분양 공고를 수집하고 있습니다.')
        notices = collect_pages('getAPTLttotPblancDetail', keys.get('DATA_GO_KR_KEY'))
        state('message', f'공고 {len(notices):,}건 조회 완료. 주택형과 분양가를 연결하고 있습니다.')
        units = collect_pages('getAPTLttotPblancMdl', keys.get('DATA_GO_KR_KEY'))
        models = {}
        for row in units:
            models.setdefault(project_id(row), []).append(dict(type=row.get('HOUSE_TY') or '미확인',
                amount=number(row.get('LTTOT_TOP_AMOUNT')), area=number(row.get('SUPLY_AR'))))
        records = [clean_project(n, models) for n in notices]
        if not records:
            raise FetchProblem('청약홈이 빈 목록을 반환해 마지막 정상 공고를 유지합니다.')
        attached = sum(len(p['models']) for p in records)
        with conn() as c:
            c.executemany('INSERT INTO public_projects VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET '
                          'address=excluded.address,payload=excluded.payload',
                          [(p['id'], p['address'], json.dumps(p, ensure_ascii=False)) for p in records])
        state('models', attached)
        state('dataSuccess', now())
        success = f'청약홈 공고 {len(records):,}건 · 연결한 주택형 {attached:,}건. 최고 분양가는 만원 단위입니다.'
        state('message', success + '\n카카오 주소 변환을 확인하고 있습니다.')
        try:
            with conn() as c:
                cached = {row[0] for row in c.execute('SELECT address FROM address_coords WHERE lat IS NOT NULL OR checked >= ?', (now()[:10],))}
            unmatched = 0
            for p in records:
                addr = p['address']
                if not addr or addr in cached:
                    continue
                lat, lng = coords(addr, keys.get('KAKAO_REST_KEY'))
                with conn() as c:
                    c.execute('INSERT OR REPLACE INTO address_coords VALUES(?,?,?,?)', (addr, lat, lng, now()))
                cached.add(addr)
                unmatched += int(lat is None)
                time.sleep(.04)
            state('lastSuccess', now())
            state('message', success + f'\n좌표 확인을 마쳤습니다. 이번 주소 미매칭 {unmatched}건은 목록에만 표시합니다.')
        except FetchProblem as problem:
            state('message', success + '\n' + str(problem) + '\n좌표가 없는 공고는 목록에서 확인할 수 있습니다.')
    except FetchProblem as problem:
        state('message', str(problem) + ' 마지막 정상 자료와 사용자 기록을 유지합니다.')
    except Exception:
        state('message', '수집 데이터 처리 중 문제가 발생했습니다. 기존 기록을 유지합니다. 다시 갱신해 주세요.')
    finally:
        lock.release()

@router.post('/sync')
def start_refresh():
    if lock.acquire(blocking=False):
        threading.Thread(target=refresh, daemon=True).start()
    return {'started': True, 'running': True}

def schedule():
    # Once per KST day, and one catch-up attempt on startup if the previous run was partial.
    first = True
    while True:
        s = status()
        date = now()[:10]
        if not s['running'] and ((first and s['lastSuccess'][:10] != date) or s['lastAttempt'][:10] != date):
            start_refresh()
        first = False
        time.sleep(60)

def start_scheduler():
    global scheduler_started
    init()
    if not scheduler_started:
        scheduler_started = True
        threading.Thread(target=schedule, daemon=True).start()

@router.get('/map/client-config')
def client_config():
    # Only the domain-restricted, public SDK credential ever leaves the server.
    return JSONResponse({'clientKey': secrets().get('KAKAO_JS_KEY','')}, headers={'Cache-Control':'no-store'})
