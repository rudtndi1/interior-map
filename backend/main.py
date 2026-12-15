import os
import sqlite3
from fastapi import FastAPI
from pydantic import BaseModel
DB_PATH = os.environ.get("IMAP_DB_PATH", "/workspace/data/app.db")
def get_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn
def init_db():
    with get_db() as conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP)""")
app = FastAPI()
init_db()
@app.get("/api/health")
def health():
    return {"ok": True}
# your /api CRUD routes here — open a connection per request via get_db()

if __package__:
    from .collection import router as collection_router, start_scheduler
    from .materials import router as materials_router, init_materials
    from .backup import router as backup_router
    from .ai_draft import router as ai_router
    from .purchase import router as purchase_router, init_purchase
    from .card_images import router as cards_router, init_card_images
    from .pdf_schedule import router as pdf_schedule_router
else:
    from collection import router as collection_router, start_scheduler
    from materials import router as materials_router, init_materials
    from backup import router as backup_router
    from ai_draft import router as ai_router
    from purchase import router as purchase_router, init_purchase
    from card_images import router as cards_router, init_card_images
    from pdf_schedule import router as pdf_schedule_router
app.include_router(collection_router)
app.include_router(materials_router)
app.include_router(backup_router)
app.include_router(ai_router)
app.include_router(purchase_router)
app.include_router(cards_router)
app.include_router(pdf_schedule_router)
from fastapi.middleware.gzip import GZipMiddleware
app.add_middleware(GZipMiddleware, minimum_size=2048)
@app.on_event('startup')
def launch_services():
    init_materials()
    init_purchase()
    init_card_images()
    start_scheduler()

# 프런트엔드 빌드 결과(dist)와 등록 자료(uploads)를 같은 서버에서 내보낸다.
from pathlib import Path
from fastapi.staticfiles import StaticFiles

WEB_ROOT = Path(__file__).resolve().parents[1]
UPLOADS_DIR = WEB_ROOT / 'public' / 'uploads'
DIST_DIR = WEB_ROOT / 'dist'
if UPLOADS_DIR.is_dir():
    app.mount('/uploads', StaticFiles(directory=str(UPLOADS_DIR)), name='uploads')
if DIST_DIR.is_dir():
    app.mount('/', StaticFiles(directory=str(DIST_DIR), html=True), name='web')
