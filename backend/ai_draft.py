"""Optional AI draft generation.
Sends only positional aliases and boolean flags to the AI — no brand names,
product text, sources, images, or files.  Keys never appear in logs or responses.
Register this router in main.py: app.include_router(ai_router, ...).
"""
import json
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

if __package__:
    from .collector_utils import secrets
    from .materials import db, material_by_id, get_source
else:
    from collector_utils import secrets
    from materials import db, material_by_id, get_source

router = APIRouter(prefix='/api/ai', tags=['ai'])

# Safe enum categories — only these values ever leave the server for the AI.
ROOM_ENUM = ['거실', '주방', '욕실', '현관', '침실', '다용도실', '발코니', '기타']
ITEM_ENUM = ['바닥재', '타일', '상판', '도배', '창호', '도어', '붙박이장', '위생기기', '수전', '조명', '기타']

MAX_NOTE = 120  # characters; AI-returned free-text is clamped before returning to client


def _to_enum(value: str, enum: list[str]) -> str:
    return value if value in enum else '기타'


def _load_config():
    cfg = secrets()
    return (
        cfg.get('AI_API_KEY', '').strip(),
        cfg.get('AI_API_ENDPOINT', '').strip(),
        cfg.get('AI_MODEL', '').strip(),
    )


def _check_config():
    """Return (enabled, recipient_domain, reason)."""
    key, endpoint, model = _load_config()
    if not key:
        return False, '', 'AI_API_KEY가 .env에 설정되지 않았습니다.'
    if not endpoint:
        return False, '', 'AI_API_ENDPOINT가 .env에 설정되지 않았습니다.'
    if not model:
        return False, '', '사용할 AI 모델이 설정되지 않았습니다.'
    try:
        parsed = urlparse(endpoint)
        if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
            return False, '', '쿼리나 자격 증명이 없는 HTTPS 제공자 주소를 설정하세요.'
        return True, parsed.hostname, ''
    except ValueError:
        return False, '', 'AI 제공자 주소 형식을 확인하세요.'
def _chat_endpoint(endpoint: str) -> str:
    """Append /chat/completions if the base endpoint doesn't already include it."""
    if 'chat/completions' in endpoint:
        return endpoint
    return endpoint.rstrip('/') + '/chat/completions'


def _build_flags(conn, ids: list[int]) -> list[dict]:
    """Return alias-keyed flag dicts.  Real IDs are kept only in the 'id' field
    which is stripped before anything leaves the server."""
    flags = []
    for i, mid in enumerate(ids):
        try:
            m = material_by_id(conn, mid)
        except HTTPException:
            continue
        if m.get('example') or m.get('project_id', '').startswith('demo-id-'):
            continue
        flags.append({
            'alias': f'M{i + 1}',
            '_id': mid,          # server-side only; never sent to AI
            'room': _to_enum(m.get('room', ''), ROOM_ENUM),
            'category': _to_enum(m.get('item', ''), ITEM_ENUM),
            'has_source': bool(m.get('source') or m.get('source_id')),
            'brand_verified': bool(m.get('brand', '').strip()),
            'spec_verified': bool(m.get('spec', '').strip()),
            'date_present': bool(m.get('verified_date', '').strip()),
        })
    return flags


def _public_flags(flags: list[dict]) -> list[dict]:
    """Strip internal _id before returning to the client."""
    return [{k: v for k, v in f.items() if k != '_id'} for f in flags]


def _describe_material(conn, mid: int) -> str:
    """Assemble a human-readable string from local DB records only.
    No invented claims; missing fields show as '미확인'."""
    m = material_by_id(conn, mid)

    # Project name from the public_projects payload
    proj_name = m['project_id']
    row = conn.execute(
        "SELECT json_extract(payload,'$.name') AS name FROM public_projects WHERE id=?",
        (m['project_id'],)
    ).fetchone()
    if row and row[0]:
        proj_name = row[0]

    parts = [f"{m.get('room','미확인')} {m.get('item','미확인')}"]
    if m.get('brand'):
        parts.append(m['brand'])
    if m.get('product'):
        parts.append(m['product'])
    if m.get('spec'):
        parts.append(m['spec'])

    source_note = ''
    if m.get('source_id'):
        try:
            src = get_source(conn, m['source_id'])
            source_note = f" (출처: {src['title']})"
        except Exception:
            pass
    elif m.get('source'):
        source_note = f" (출처: {m['source'][:80]})"

    date_note = f" · 확인일: {m['verified_date']}" if m.get('verified_date') else ' · 확인일: 미확인'
    return f"{' · '.join(parts)}{source_note}{date_note} — 단지: {proj_name}"


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.get('/status')
def ai_status():
    enabled, recipient, reason = _check_config()
    return {'enabled': enabled, 'recipient': recipient, 'reason': reason}


class PreviewRequest(BaseModel):
    candidate_ids: list[int] = Field(..., min_length=1, max_length=80)


@router.post('/preview')
def preview(value: PreviewRequest):
    with db() as conn:
        flags = _build_flags(conn, value.candidate_ids)
    if not flags:
        raise HTTPException(422, '유효한 정식 자재가 없습니다. 예시 자재는 초안에 사용할 수 없습니다.')
    return {'count': len(flags), 'flags': _public_flags(flags)}


class GenerateRequest(BaseModel):
    candidate_ids: list[int] = Field(..., min_length=1, max_length=80)
    confirmed: bool = False


@router.post('/generate')
def generate(value: GenerateRequest):
    if not value.confirmed:
        raise HTTPException(
            422,
            '전송 대상과 전송 내용을 확인한 뒤 "전송 확인 후 생성"을 눌러 주세요.',
        )

    enabled, _, reason = _check_config()
    if not enabled:
        raise HTTPException(422, reason or 'AI가 비활성화 상태입니다.')

    key, endpoint, model = _load_config()

    with db() as conn:
        flags = _build_flags(conn, value.candidate_ids)
        if not flags:
            raise HTTPException(422, '전송할 유효한 정식 자재가 없습니다.')

        alias_to_id = {f['alias']: f['_id'] for f in flags}
        ai_payload = _public_flags(flags)   # no _id sent to AI

        prompt = (
            "당신은 마감재 검토 보조 AI입니다.\n"
            "아래 목록은 실제 브랜드명·상품명이 익명 처리된 자재 플래그 정보입니다.\n"
            "has_source(출처 존재), brand_verified(브랜드 확인), spec_verified(규격 확인), date_present(확인일 존재) "
            "값이 많을수록 근거가 풍부합니다.\n"
            "근거 문서가 있고 검증 정보가 풍부한 항목 중 추천안 1건, 대안 1건(다른 항목)을 선택하세요.\n"
            "반드시 아래 JSON만 반환하고 추가 텍스트를 붙이지 마세요:\n"
            '{"recommendation_alias":"M?","alternative_alias":"M?","note":""}\n\n'
            f"자재 목록 (JSON):\n{json.dumps(ai_payload, ensure_ascii=False)}"
        )

        request_body = json.dumps({
            'model': model,
            'messages': [{'role': 'user', 'content': prompt}],
            'temperature': 0,
            'max_tokens': 300,
        }, ensure_ascii=False).encode('utf-8')

        try:
            req = Request(
                _chat_endpoint(endpoint),
                data=request_body,
                headers={
                    'Authorization': f'Bearer {key}',
                    'Content-Type': 'application/json',
                },
                method='POST',
            )
            with urlopen(req, timeout=25) as resp:
                raw = json.loads(resp.read(65536))
        except HTTPError as exc:
            # Sanitize: never expose key or endpoint in error
            msg = {
                401: 'AI 키 인증이 거부되었습니다.',
                403: 'AI 호출 권한이 없습니다.',
                429: 'AI 호출 한도를 초과했습니다.',
            }.get(exc.code, f'AI 서비스 호출에 실패했습니다. (HTTP {exc.code})')
            raise HTTPException(502, msg) from None
        except (OSError, URLError):
            raise HTTPException(502, 'AI 서버에 연결하지 못했습니다. 네트워크와 주소를 확인하세요.') from None
        except (ValueError, TypeError):
            raise HTTPException(502, 'AI 응답 형식을 처리하지 못했습니다.') from None

        # Extract content from OpenAI-compatible response
        try:
            content = raw['choices'][0]['message']['content'].strip()
        except (KeyError, IndexError, TypeError):
            raise HTTPException(502, 'AI 응답에서 내용을 읽지 못했습니다.') from None

        # Strip markdown code fences if present
        content = re.sub(r'^```[a-zA-Z]*\s*', '', content)
        content = re.sub(r'\s*```$', '', content).strip()
        try:
            ai_json = json.loads(content)
        except (ValueError, TypeError):
            raise HTTPException(502, 'AI가 올바른 JSON을 반환하지 않았습니다. 다시 시도해 주세요.')

        # Validate aliases come from supplied candidate set
        if not isinstance(ai_json, dict):
            raise HTTPException(502, '정해진 선택 형식이 아닙니다. 다시 시도해 주세요.')
        rec_alias = str(ai_json.get('recommendation_alias', ''))
        alt_alias = str(ai_json.get('alternative_alias', ''))
        valid = set(alias_to_id.keys())

        if rec_alias not in valid:
            raise HTTPException(502, 'AI가 유효하지 않은 자재 별칭을 반환했습니다. 다시 시도해 주세요.')

        rec_id = alias_to_id[rec_alias]
        alt_id = alias_to_id.get(alt_alias) if (alt_alias in valid and alt_alias != rec_alias) else None

        # Discard any free-form model output: product claims are not verified by the provider.
        selected = next(f for f in flags if f['_id'] == rec_id)
        fields = [label for field, label in [('has_source','출처'), ('brand_verified','브랜드'),
                  ('spec_verified','규격'), ('date_present','확인일')] if selected[field]]
        rationale_full = '기록 완성도를 기준으로 선택했습니다. 등록된 근거 항목: ' + (', '.join(fields) or '미확인')
        checks_full = '원문에서 브랜드·제품명·규격·옵션 적용 여부와 확인일을 대조하세요. 가격·성능은 미확인입니다.'
        rec_text = _describe_material(conn, rec_id)
        alt_text = _describe_material(conn, alt_id) if alt_id else '조건에 맞는 추가 대안 없음'
        return {
            'recommendation_ids': [rec_id],
            'alternative_ids': [alt_id] if alt_id else [],
            'recommendation': rec_text,
            'alternative': alt_text,
            'rationale': rationale_full,
            'checks': checks_full,
            'ai_generated': True,
        }
