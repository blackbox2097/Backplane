# app/services/backup.py -- backup baze (pg_dump, kao vlasnik baze -- bez root-a) i nocni posao
# Vracanje: sudo itventar-restore <fajl> (install/itventar-restore).
import asyncio
import logging
import os
import re
from datetime import datetime, timedelta
from pathlib import Path

from app.config import get_settings
from app.services.audit import cleanup, log_event

logger = logging.getLogger(__name__)
NAME = re.compile(r"^itventar_(auto|rucni)_\d{8}_\d{6}\.dump$")
_lock = asyncio.Lock()


def _dir() -> Path:
    return Path(get_settings().backup_dir)


def list_backups() -> list[dict]:
    out = []
    for f in _dir().glob("itventar_*.dump"):
        if NAME.match(f.name):
            st = f.stat()
            out.append({"name": f.name, "size": st.st_size, "auto": "_auto_" in f.name, "createdAt": datetime.fromtimestamp(st.st_mtime).astimezone().isoformat()})
    return sorted(out, key=lambda x: x["createdAt"], reverse=True)


def path_of(name: str) -> Path | None:
    p = _dir() / name
    return p if NAME.match(name) and p.is_file() else None


async def create(auto: bool) -> str:
    cfg = get_settings()
    async with _lock:
        out = _dir() / f"itventar_{'auto' if auto else 'rucni'}_{datetime.now():%Y%m%d_%H%M%S}.dump"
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


async def nightly():
    """Svake noci: backup, brisanje starih automatskih i ciscenje dnevnika. Rucni se ne brisu sami."""
    cfg = get_settings()
    while True:
        now = datetime.now()
        at = now.replace(hour=cfg.backup_hour, minute=17, second=0, microsecond=0)
        if at <= now:
            at += timedelta(days=1)
        await asyncio.sleep((at - now).total_seconds())
        try:
            name = await create(auto=True)
            for old in [b for b in list_backups() if b["auto"]][cfg.backup_keep:]:
                (_dir() / old["name"]).unlink(missing_ok=True)
            for old in sorted(_dir().glob("pre-*.dump"), key=lambda f: f.stat().st_mtime, reverse=True)[5:]:
                old.unlink(missing_ok=True)   # pravi ih install.sh i itventar-restore
            await log_event("backup.auto", username="ITventar", details={"name": name})
        except Exception as e:
            logger.error(f"Nocni backup nije uspeo: {e}")
            await log_event("backup.auto", username="ITventar", success=False, error_message=str(e)[:300])
        try:
            await cleanup(cfg.log_retention_days)
        except Exception as e:
            logger.error(f"Ciscenje dnevnika: {e}")
        await asyncio.sleep(60)
