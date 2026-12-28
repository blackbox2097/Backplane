# app/main.py -- ITventar: samostalna aplikacija za inventar racunara
import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.exception_handlers import http_exception_handler
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import get_settings
from app.database import close_db, fetch, fetchval, init_db
from app.routers import account, admin, auth, inventory, scan, service
from app.services import backup
from app.services.auth import user_from_token
from app.services.i18n import lang_of, translate
from app.services.ws_manager import ws_manager
from app.version import __version__

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
cfg = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    job = asyncio.create_task(backup.nightly())
    yield
    job.cancel()
    await close_db()


app = FastAPI(title="ITventar", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None,
              strict_content_type=False)      # DEPS_V1: starija verzija Backplane-a sme da posalje JSON bez Content-Type


@app.exception_handler(StarletteHTTPException)
async def _translated(request, exc):
    exc.detail = translate(exc.detail, lang_of(request))
    return await http_exception_handler(request, exc)


app.include_router(auth.router)
app.include_router(account.router)
app.include_router(admin.router)
app.include_router(inventory.router)
app.include_router(scan.router)
app.include_router(service.router)


@app.get("/health")
async def health():
    await fetchval("SELECT 1")
    return {"status": "ok", "app": "itventar", "version": __version__}


@app.websocket("/ws")
async def ws(sock: WebSocket, token: str = Query("")):
    """Samo obavestenja iz inventara; korisnik dobija dogadjaje svojih firmi."""
    user = await user_from_token(token)
    if not user:
        await sock.close(code=1008)
        return
    ids = None if user["role"] == "admin" else [str(r["tenant_id"]) for r in await fetch("SELECT tenant_id FROM user_tenants WHERE user_id=$1", user["id"])]
    await sock.accept()
    await ws_manager.connect(sock, user["id"], user["role"], ids)
    try:
        while True:
            await sock.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        ws_manager.disconnect(sock)


WEB = Path(cfg.frontend_dir)
if (WEB / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=WEB / "assets"), name="assets")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"])
    async def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        f = (WEB / path).resolve()
        if path and f.is_file() and WEB.resolve() in f.parents:
            return FileResponse(f)
        return FileResponse(WEB / "index.html", headers={"Cache-Control": "no-cache"})
