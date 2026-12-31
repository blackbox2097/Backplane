# app/main.py
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database import init_db, close_db

cfg = get_settings()

logging.basicConfig(
    level=logging.DEBUG if cfg.node_env != "production" else logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
# Paramiko na INFO nivou loguje svaku SSH konekciju/autentifikaciju/sftp
# sesiju -- sa vise desetina servera na 30s poll intervalu ovo generise
# ogromnu kolicinu suma i gusi stvarno korisne poruke. Nasa app i dalje
# loguje sve svoje INFO poruke normalno.
logging.getLogger("paramiko").setLevel(logging.WARNING)
# APScheduler na INFO loguje svaki tik (Running job / executed successfully)
# -- desetine hiljada linija dnevno zakopavaju prave greske. Upozorenja i
# greske scheduler-a ostaju vidljive.
logging.getLogger("apscheduler").setLevel(logging.WARNING)
logging.getLogger("httpx").setLevel(logging.WARNING)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(f"{APP_NAME} pokrenut")
    from app.services import trust   # SERVER_TRUST_V1
    trust.start()
    # Python-ov podrazumevani thread pool (min(32, cpu_count()+4)) je premali
    # za nas obim paralelnih blokirajucih poziva (SSH/WinRM/ESXi monitoring +
    # terminal sesije + notify/backup, svi dele run_in_executor(None, ...)).
    # Eksplicitno podesi veci dedicated pool pre nego sto bilo sta krene.
    import asyncio
    from concurrent.futures import ThreadPoolExecutor
    asyncio.get_running_loop().set_default_executor(
        ThreadPoolExecutor(max_workers=cfg.executor_max_workers))
    logger.info(f"Thread pool podesen na {cfg.executor_max_workers} worker-a")
    # "Zagrej" psutil.cpu_percent -- prvi poziv sa interval=None UVEK vraca 0.0
    # (nema prethodnog uzorka za poredjenje), naredni pozivi su tacni i brzi
    # (ne blokiraju, nema sleep-a).
    import psutil
    psutil.cpu_percent(interval=None)
    await init_db()
    logger.info("Baza dostupna")
    from app.services.monitor import start
    start()
    from app.services import outages   # OUTAGES_V1
    await outages.start()
    from app.services import error_logs   # ERRORLOG_V1
    await error_logs.start()
    from app.services.retention import start as start_retention
    start_retention()
    from app.services.snmp import start as start_snmp
    start_snmp()
    from app.services.ups_poller import start as start_ups
    start_ups()
    from app.services.nas_poller import start as start_nas   # NAS_V1
    start_nas()
    from app.services.service_poller import start as start_services   # SERVICES_V1
    start_services()
    from app.services.domains import start as start_domains   # DOMAINS_V1
    start_domains()
    from app.services import teamviewer   # TV_REPORT_V1
    teamviewer.start()
    from app.services import zammad   # ZM_REPORT_V1
    zammad.start()
    from app.services.topology import recover as recover_topology   # TOPOLOGY_V1
    await recover_topology()
    from app.services.notify import start as start_notify_digest
    start_notify_digest()
    from app.services.itventar_backup import start as start_itventar_backup   # ITVENTAR_BACKUP_V1
    start_itventar_backup()
    from app.services.reminders import start as start_reminders   # REMINDERS_V1
    start_reminders()
    # PATCHING_V1: azuriranja koja rade na serverima -- nastavi pracenje posle restarta
    from app.services.patching import recover as recover_patching
    await recover_patching()
    # SCHED_UNIFIED_V1: objedinjeno zakazivanje (skripte + patching) -- oporavak pa registracija
    from app.services import schedules as unified_schedules
    await unified_schedules.recover()
    await unified_schedules.load_all()
    yield
    from app.services.monitor import scheduler
    if scheduler.running:
        scheduler.shutdown(wait=False)
    # GRACEFUL_SHUTDOWN_V1: prvo otkazi pollove u toku, pa zatvori SNMP i bazu
    # (kratki timeout-i -- PM2 podrazumevano ceka 1.6 s pre SIGKILL-a)
    from app.services import monitor as _monitor, snmp as _snmp
    await _monitor.stop_tasks(timeout=0.5)
    await _snmp.shutdown(timeout=0.5)
    await close_db()
    logger.info("Server ugasen")


from app.version import APP_NAME, __version__  # SM_VERSION_V1

app = FastAPI(
    title=APP_NAME, version=__version__,
    docs_url="/api/docs" if cfg.node_env != "production" else None, redoc_url=None,
    openapi_url="/openapi.json" if cfg.node_env != "production" else None,      # SECURITY_V1
    lifespan=lifespan,
)

if cfg.node_env != "production":
    app.add_middleware(CORSMiddleware, allow_origins=["*"],
                       allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

# I18N_V1: poruke gresaka (HTTPException i validacija) na jeziku korisnika (Accept-Language)
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import http_exception_handler, request_validation_exception_handler
from starlette.exceptions import HTTPException as _StarletteHTTPException
from app.services.i18n import translate as _tr, lang_of as _lang_of


@app.exception_handler(_StarletteHTTPException)
async def _i18n_http_exception(request, exc):
    if isinstance(exc.detail, str):
        exc.detail = _tr(exc.detail, _lang_of(request))
    return await http_exception_handler(request, exc)


@app.exception_handler(RequestValidationError)
async def _i18n_validation(request, exc):
    lang = _lang_of(request)
    for e in exc.errors():
        msg = e.get("msg")
        if isinstance(msg, str) and msg.startswith("Value error, "):
            e["msg"] = _tr(msg[len("Value error, "):], lang)
    return await request_validation_exception_handler(request, exc)


# CLEANUP_V1: podatak koji baza ne moze da primi (neispravan ID, NUL znak, prevelik broj) je greska zahteva, ne servera.
# Ceo tekst ide u log, da se prava greska u kodu ne sakrije.
import asyncpg as _asyncpg
from asyncpg.exceptions._base import DataError as _ClientDataError   # greska pre slanja; asyncpg.DataError je odgovor baze


@app.exception_handler(_ClientDataError)
@app.exception_handler(_asyncpg.DataError)
@app.exception_handler(_asyncpg.CheckViolationError)
@app.exception_handler(UnicodeEncodeError)
async def _bad_data(request, exc):
    logger.warning("Neispravan podatak: %s %s: %s", request.method, request.url.path, repr(str(exc)[:300]))
    return await _i18n_http_exception(request, _StarletteHTTPException(400, "Zahtev sadrzi neispravan podatak"))


# INVENTORY_TRANSFER_V1: izmena zapoceta dok se inventar prebacivao u ITventar
from asyncpg import RaiseError as _RaiseError


@app.exception_handler(_RaiseError)
async def _itventar_linked(request, exc):
    if "itventar_linked" not in str(exc):
        raise exc
    return await _i18n_http_exception(request, _StarletteHTTPException(409, "Inventar je u medjuvremenu prebacen u ITventar -- osvezi stranicu"))


import time as _diag_time

@app.middleware("http")
async def _diag_timing_middleware(request, call_next):
    _t0 = _diag_time.time()
    response = await call_next(request)
    _dur_ms = (_diag_time.time() - _t0) * 1000
    if _dur_ms > 300:
        logger.warning(
            f"DIAG-SLOW {_dur_ms:.0f}ms {request.method} {request.url.path}"
        )
    return response

from app.routers import auth, admin, servers, monitoring, operations, terminal, schedules, alerts, logs, backup, automation, dashboard, network_devices
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(servers.router)
app.include_router(monitoring.router)
app.include_router(operations.router)
app.include_router(terminal.router)
app.include_router(schedules.router)
from app.routers import calendar as calendar_router   # GLOBAL_CAL_V1
app.include_router(calendar_router.router)
app.include_router(alerts.router)
app.include_router(logs.router)
from app.routers import outages as outages_router   # OUTAGES_V1
app.include_router(outages_router.router)
from app.routers import error_logs as error_logs_router   # ERRORLOG_V1
app.include_router(error_logs_router.router)
from app.routers import reports as reports_router   # REPORTS_V1
app.include_router(reports_router.router)
app.include_router(backup.router)
app.include_router(automation.router)
app.include_router(dashboard.router)
app.include_router(network_devices.router)
from app.routers import ups as ups_router
app.include_router(ups_router.router)
from app.routers import nas as nas_router   # NAS_V1
app.include_router(nas_router.router)
from app.routers import services as services_router   # SERVICES_V1
app.include_router(services_router.router)
from app.routers import domains as domains_router   # DOMAINS_V1
app.include_router(domains_router.router)
from app.routers import topology as topology_router   # TOPOLOGY_V1
app.include_router(topology_router.router)
from app.routers import locations as locations_router   # LOCATIONS_V1
app.include_router(locations_router.router)
from app.routers import inventory as inventory_router   # INVENTORY_V1
app.include_router(inventory_router.router)
from app.routers import scan as scan_router   # SCAN_V1
app.include_router(scan_router.router)
from app.routers import itventar as itventar_router   # ITVENTAR_HOST_V1
from app.services.itventar import ItventarForward
app.include_router(itventar_router.router)
app.add_middleware(ItventarForward)   # inventar povezanog tenanta ide u ITventar
from app.routers import device_models as device_models_router
app.include_router(device_models_router.router)
from app.routers import infra as infra_router
app.include_router(infra_router.router)
from app.routers import webproxy as webproxy_router  # WEBPROXY_V1
app.include_router(webproxy_router.router)
from app.routers import patching as patching_router  # PATCHING_V1
app.include_router(patching_router.router)


@app.get("/health")
async def health():
    from app.database import fetchval
    return {"status": "ok", "db": str(await fetchval("SELECT NOW()")), "version": __version__}


FRONTEND = Path("/opt/backplane/frontend/dist")
if FRONTEND.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND / "assets"), name="assets")

    @app.get("/{full_path:path}")
    async def spa(full_path: str):
        if full_path.startswith("api/"):   # nepoznat API put je greska, a ne pocetna stranica (INVENTORY_SWITCH_FIX)
            raise _StarletteHTTPException(404, "Not Found")
        return FileResponse(FRONTEND / "index.html")
