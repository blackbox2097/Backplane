# app/services/mute.py -- PATCH_MUTE_V2 (24.12.2026)
# Utisavanje dok traje patching ili restart (servers.patch_mute_until): zajednicko pravilo za servere (monitor.py) i
# sajtove/servise koji rade na njima (service_poller.py).
#
# mute_from = poslednje stanje za koje korisnik zna. Upisuje se pri prvoj utisanoj promeni; kad utisavanje istekne,
# poredi se sa stvarnim: isto = nema mejla, drugacije = mejl stize tada (ranije je takav pad ostajao neprijavljen).
from datetime import datetime, timezone


def active(until) -> bool:
    return bool(until and until > datetime.now(timezone.utc))


def settle(old: str, new: str, mute_from: str | None, muted: bool, notify: bool = True) -> tuple[str | None, str | None, bool]:
    """-> (mute_from za upis, staro stanje za mejl ili None = bez mejla, da li je promena utisana)."""
    if muted:
        return mute_from or (old if notify else None), None, True
    base = mute_from or old
    if base == new:                      # npr. pao tokom patchinga, vratio se posle isteka: za pad niko nije ni znao
        return None, None, True
    return None, base if notify else None, False
