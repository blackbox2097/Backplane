# app/services/automation_chain.py -- AUTO_CHAIN_V1 (16.12.2026), faza 4 automatizacije
# Ulancavanje pravila kroz dogadjaj "Pravilo zavrseno" (automation.rule_done).
#
# Pravilo B u lancu: event_type = CHAIN_EVENT, conditions.afterRuleId = pravilo A,
# conditions.afterResult = "any" | "ok" | "fail".
#   - B nasledjuje resurs i podatke dogadjaja koji je pokrenuo A ("server dogadjaja" = isti server).
#     resource_type pravila B je zato vrsta resursa pravila A (cuva se, i osvezava kad se A promeni).
#   - Dogadjaj nastaje samo kad je A stvarno izvrsavano: uspesno, neuspesno ili prekinuto restartom
#     aplikacije (= neuspesno). Preskoceno, otkazano, cooldown i van prozora NE pokrecu B.
#   - Petlja: cuvanje odbija krug i lanac duzi od MAX_CHAIN pravila; pri izvrsavanju data.chain nosi
#     predjena pravila, pa se isto proverava i tada (druga zastita).
#   - Brisanje A: samo A (B se iskljucuje, conditions.afterMissing = naziv obrisanog) ili ceo lanac
#     iza njega. Pravilo bez okidaca ne moze da se ukljuci dok se ne izabere novo.
import logging

from app.database import fetch, fetchrow, execute
from app.services import events
from app.services.events import register_resource, register_event

logger = logging.getLogger(__name__)

CHAIN_EVENT = "automation.rule_done"
MAX_CHAIN = 5
RESULTS = ("any", "ok", "fail")

register_resource("automation_rule", "automation_rules", "Automatizacija")
register_event(CHAIN_EVENT, "automation_rule", "Pravilo završeno", audit=False)


# ── lanac (citanje) ───────────────────────────────────────────────────────────
async def load(tid: str) -> dict[str, dict]:
    """Sva pravila tenanta, id -> red; "after" = id pravila posle kojeg se pokrece (ili None)."""
    out = {}
    for r in await fetch("""SELECT id, name, event_type, resource_type, resource_ids, conditions, actions, enabled
                              FROM automation_rules WHERE tenant_id=$1 ORDER BY name""", tid):
        d = dict(r)
        d["id"] = str(d["id"])
        d["conditions"] = events._j(d["conditions"], {})
        d["after"] = d["conditions"].get("afterRuleId") if d["event_type"] == CHAIN_EVENT else None
        out[d["id"]] = d
    return out


def upstream(rules: dict, rid: str | None) -> list[str]:
    """rid i sva pravila pre njega, do pocetka lanca."""
    out = []
    while rid in rules and rid not in out:
        out.append(rid)
        rid = rules[rid]["after"]
    return out


def followers(rules: dict, rid: str) -> list[str]:
    """Sva pravila iza rid, po nivoima (bez njega)."""
    out, level = [], [rid]
    while level:
        level = [r["id"] for r in rules.values() if r["after"] in level and r["id"] not in out and r["id"] != rid]
        out += level
    return out


def _height(rules: dict, rid: str) -> int:
    """Najduzi put od rid do kraja lanca, ukljucujuci rid."""
    n, level, seen = 0, [rid], {rid}
    while level:
        n += 1
        level = [r["id"] for r in rules.values() if r["after"] in level and r["id"] not in seen]
        seen.update(level)
    return n


def root_event(rules: dict, rid: str) -> str:
    """Dogadjaj koji pokrece pocetak lanca (CHAIN_EVENT ako je lanac ostao bez okidaca)."""
    return rules[upstream(rules, rid)[-1]]["event_type"]


# ── cuvanje pravila ───────────────────────────────────────────────────────────
async def resolve(tid: str, rid: str | None, name: str, conds: dict) -> tuple[dict, dict]:
    """Provera okidaca "posle pravila". Vraca (opis dogadjaja za validaciju koraka, uslove za cuvanje).
    Koraci se proveravaju prema dogadjaju koji pokrece ceo lanac -- njegov resurs stize do B."""
    rules = await load(tid)
    after = str(conds.get("afterRuleId") or "")
    if after not in rules:
        raise ValueError("Izaberi pravilo posle kojeg se ovo pravilo pokrece")
    result = conds.get("afterResult") or "any"
    if result not in RESULTS:
        raise ValueError("Nepoznat ishod pravila")
    chain = upstream(rules, after)
    if rid and rid in chain:
        path = [name] + [rules[x]["name"] for x in reversed(chain[:chain.index(rid)])] + [name]
        raise ValueError(f"Lanac bi napravio petlju: {' → '.join(path)}")
    if len(chain) + (_height(rules, rid) if rid in rules else 1) > MAX_CHAIN:
        raise ValueError(f"Lanac moze imati najvise {MAX_CHAIN} pravila")
    ev_def = {**events.EVENTS[CHAIN_EVENT], "type": root_event(rules, after),
              "resource": rules[after]["resource_type"]}
    return ev_def, {"afterRuleId": after, "afterResult": result}


async def check_followers(tid: str, rid: str, root_type: str, rtype: str):
    """Izmena dogadjaja pravila A menja i resurs koji stize do pravila iza njega."""
    rules = await load(tid)
    bad = []
    for fid in followers(rules, rid):
        f = rules[fid]
        hit = bool(f["resource_ids"]) and f["resource_type"] != rtype
        for a in events.actions_of(f):
            need = (events.ACTIONS.get(a.get("type")) or {}).get("targets")
            if need and a.get("targets") == "event" and need != rtype:
                hit = True
            if a.get("containers") == "event" and not root_type.startswith("container."):
                hit = True
        if hit:
            bad.append(f["name"])
    if bad:
        raise ValueError(f"Pravila iza ovog u lancu koriste resurs dogadjaja, prvo izmeni njih: {', '.join(bad)}")


async def sync_followers(tid: str, rid: str, rtype: str):
    rules = await load(tid)
    ids = [f for f in followers(rules, rid) if rules[f]["resource_type"] != rtype]
    if ids:
        await execute("UPDATE automation_rules SET resource_type=$2 WHERE id = ANY($1::uuid[])", ids, rtype)


async def has_trigger(tid: str, rid: str) -> bool:
    """False za pravilo u lancu cije je prethodno pravilo obrisano."""
    r = (await load(tid)).get(rid)
    return not r or r["event_type"] != CHAIN_EVENT or bool(
        await fetchrow("SELECT 1 FROM automation_rules WHERE tenant_id=$1 AND id::text=$2", tid, r["after"] or ""))


# ── brisanje ──────────────────────────────────────────────────────────────────
async def orphan(tid: str, deleted: list, **who):
    """Posle brisanja pravila (rucno ili zbog obrisanog servera/skripte): pravila koja su se
    pokretala posle njih ostaju, ali iskljucena i oznacena da im fali okidac."""
    from app.services.audit import log_event
    for d in deleted:
        rows = await fetch(
            """UPDATE automation_rules
                  SET enabled=false, conditions = (conditions - 'afterRuleId') || jsonb_build_object('afterMissing', $3::text)
                WHERE tenant_id=$1 AND event_type=$4 AND conditions->>'afterRuleId' = $2
            RETURNING id, name, event_type""", tid, str(d["id"]), d["name"], CHAIN_EVENT)
        for r in rows:
            await log_event("automation.rule_update", tenant_id=tid, resource_type="automation_rule",
                            resource_id=str(r["id"]), **who,
                            details={"name": r["name"], "eventType": r["event_type"], "enabled": False,
                                     "deletedWith": d["name"]})


# ── izvrsavanje ───────────────────────────────────────────────────────────────
async def notify_done(rule: dict, ev: dict, ok: bool):
    """Pravilo je izvrseno -- dogadjaj za pravila iza njega (ako ih ima). Nikad ne baca izuzetak."""
    try:
        rid, tid = str(rule["id"]), ev["tenant_id"]
        if not await fetchrow("""SELECT 1 FROM automation_rules
                                  WHERE tenant_id=$1 AND event_type=$2 AND conditions->>'afterRuleId'=$3""",
                              tid, CHAIN_EVENT, rid):
            return
        data = dict(ev.get("data") or {})
        in_chain = ev["type"] == CHAIN_EVENT
        chain = [*(data.get("chain") or []), {"id": rid, "name": rule["name"]}] if in_chain else [{"id": rid, "name": rule["name"]}]
        data.update(ruleId=rid, ruleName=rule["name"], ruleOk=bool(ok), chain=chain,
                    rootEvent=data.get("rootEvent") if in_chain else ev["type"])
        events.emit(CHAIN_EVENT, tid, ev["resource_type"], ev["resource_id"], ev["resource_name"], data)
    except Exception as e:
        logger.warning(f"Lanac posle pravila '{rule.get('name')}' nije pokrenut: {e}")


def miss(rule_id: str, conds: dict, data: dict) -> tuple[str, str] | None:
    """Zasto pravilo u lancu ne okida: (ishod, razlog) ili None."""
    chain = data.get("chain") or []
    if any(c.get("id") == rule_id for c in chain) or len(chain) >= MAX_CHAIN:
        return "skipped", "chain"
    want = conds.get("afterResult") or "any"
    if want != "any" and (want == "ok") != bool(data.get("ruleOk")):
        return "condition", "after_ok" if data.get("ruleOk") else "after_fail"
    return None
