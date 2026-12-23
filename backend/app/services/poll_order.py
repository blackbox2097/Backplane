# app/services/poll_order.py -- POLL_ORDER_V1 (23.12.2026)
# Provere istog uredjaja mogu da se preklope: redovna visi na SSH/SNMP timeout-u, a rucna ("osvezi odmah",
# posle izmene) krene kasnije i zavrsi ranije. Bez reda bi stara provera na kraju upisala svoj (stari) rezultat
# preko novijeg, npr. offline preko online. Zato svaka provera nosi redni broj, uzet PRE citanja reda iz baze,
# i svoj rezultat upisuje samo ako u medjuvremenu nije upisan noviji i ako uredjaj nije menjan.
#
# Koriste ga svi poller-i sa preklapanjem: monitor (serveri), snmp, nas_poller, ups_poller.
import itertools

_counter = itertools.count(1)


class PollOrder:
    def __init__(self):
        self._applied: dict[str, int] = {}   # id -> redni broj poslednjeg primenjenog rezultata (ili izmene)

    @staticmethod
    def ticket() -> int:
        """Redni broj provere; uzima se pre SELECT-a kojim se cita uredjaj."""
        return next(_counter)

    def fresh(self, rid, ticket: int) -> bool:
        """Da li je ovaj rezultat i dalje najnoviji."""
        return self._applied.get(str(rid), 0) <= ticket

    def claim(self, rid, ticket: int) -> bool:
        """Zove se tacno pre upisa. False = postoji noviji rezultat, ovaj se odbacuje."""
        if not self.fresh(rid, ticket):
            return False
        self._applied[str(rid)] = ticket
        return True

    def invalidate(self, rid):
        """Uredjaj je izmenjen: provere koje su vec u toku (sa starim podacima) vise ne vaze."""
        self._applied[str(rid)] = next(_counter)

    def prune(self, active_ids: set[str]):
        for k in [k for k in self._applied if k not in active_ids]:
            self._applied.pop(k, None)
