# app/services/backup.py -- nocni posao: ciscenje dnevnika i, samo u instalaciji bez Dockera (BACKUP_DIR), backup baze (pg_dump)
# U Dockeru backup prave itventar-ctl i Server Manager, pa ga aplikacija nema.
# Vracanje: sudo itventar-restore <fajl> (install/itventar-restore).
import asyncio
import logging
import os
from datetime import datetime, timedelta
from pathlib import Path

from app.config import get_settings
from app.services.audit import cleanup, log_event

logger = logging.getLogger(__name__)


def _dir() -> Path:
    return Path(get_settings().backup_dir)


async def create() -> str:
    cfg = get_settings()
    out = _dir() / f"itventar_auto_{datetime.now():%Y%m%d_%H%M%S}.dump"
    tmp = out.with_suffix(".tmp")
    p = await asyncio.create_subprocess_exec(
        "pg_dump", "-Fc", "--no-owner", "--no-privileges", "-h", cfg.db_host, "-p", str(cfg.db_port), "-U", cfg.db_user, "-d", cfg.db_name, "-f", str(tmp),
        env={**os.environ, "PGPASSWORD": cfg.db_pass}, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
    _, err = await p.communicate()
    if p.returncode or not tmp.exists():
        tmp.unlink(missing_ok=True)
        raise RuntimeError(err.decode(errors="replace")[:500])
    tmp.chmod(0o640)
    tmp.rename(out)
    return out.name


async def _backup(keep: int):
    try:
        name = await create()
        for pattern, n in (("itventar_auto_*.dump", keep), ("pre-*.dump", 5)):      # pre-* prave install.sh i itventar-restore
            for old in sorted(_dir().glob(pattern), key=lambda f: f.stat().st_mtime, reverse=True)[n:]:
                old.unlink(missing_ok=True)
        await log_event("backup.auto", username="ITventar", details={"name": name})
    except Exception as e:
        logger.error(f"Nocni backup nije uspeo: {e}")
        await log_event("backup.auto", username="ITventar", success=False, error_message=str(e)[:300])


async def nightly():
    """Svake noci: backup (ako je BACKUP_DIR podesen) i ciscenje dnevnika."""
    cfg = get_settings()
    while True:
        now = datetime.now()
        at = now.replace(hour=cfg.backup_hour, minute=17, second=0, microsecond=0)
        if at <= now:
            at += timedelta(days=1)
        await asyncio.sleep((at - now).total_seconds())
        if cfg.backup_dir:
            await _backup(cfg.backup_keep)
        try:
            await cleanup(cfg.log_retention_days)
        except Exception as e:
            logger.error(f"Ciscenje dnevnika: {e}")
        await asyncio.sleep(60)
