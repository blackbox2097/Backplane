# app/services/automation_actions.py -- AUTO_STEPS_V1 (11.12.2026), faza 3a automatizacije
# Ugradjeni koraci pravila (ugovor: services/events.py, register_action):
#   wait    -- "Sacekaj N min": pauza izmedju koraka kroz deljeni scheduler (obradjuje events._run_steps)
#   webhook -- HTTP POST (JSON) na URL; URL i vrednosti zaglavlja se cuvaju sifrovano (crypto.encrypt)
#   email   -- mejl primaocima alarma tenanta (jezik po primaocu) ili posebnim adresama; odmah, mimo digesta
# Tekst (telo webhook-a, naslov i telo mejla) je sablon sa zamenama {{event}} {{resource}} {{value}}
# {{time}} {{tenant}} {{rule}} {{message}}.
import asyncio
import html
import json
import logging
import re
from urllib.parse import urlparse

import httpx

from app.database import fetchrow
from app.services.crypto import encrypt, decrypt
from app.services.events import register_action, EVENTS, secret_source
from app.services.event_catalog import LABEL_EN

logger = logging.getLogger(__name__)

WEBHOOK_TIMEOUT_SEC = 10
WEBHOOK_RETRY_SEC = 3
PRESETS = ("json", "teams", "slack", "telegram", "n8n")
MAX_TEXT = 8000
_PH = re.compile(r"\{\{\s*(\w+)\s*\}\}")
_HEADER = re.compile(r"^[A-Za-z0-9-]{1,64}$")
_EMAIL = re.compile(r"^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$")

MAIL_DEFAULT = {
    "subject": "[Server Manager] [{{tenant}}] {{event}}: {{resource}}",
    "sr": "Pravilo automatizacije: {{rule}}\nDogađaj: {{event}}\nNa: {{resource}}\nVrednost: {{value}}\nVreme: {{time}}",
    "en": "Automation rule: {{rule}}\nEvent: {{event}}\nOn: {{resource}}\nValue: {{value}}\nTime: {{time}}",
}


# ── zamene u tekstu ───────────────────────────────────────────────────────────
def event_label(etype: str, lang: str) -> str:
    sr = (EVENTS.get(etype) or {}).get("label") or etype
    return (LABEL_EN.get(etype) or sr) if lang == "en" else sr


async def template_vars(rule: dict, ev: dict, lang: str) -> dict:
    from app.services import schedules as core
    from app.services.i18n import translate_text
    t = await fetchrow("SELECT name FROM tenants WHERE id=$1", ev["tenant_id"])
    d = ev.get("data") or {}
    # AUTO_CHAIN_V1: pravilo u lancu nasledjuje podatke (npr. CPU 95%) dogadjaja koji je pokrenuo lanac
    unit = ((EVENTS.get(d.get("rootEvent") or ev["type"]) or {}).get("value") or {}).get("unit", "")
    val = ""
    if d.get("value") is not None:
        v = d["value"]
        val = f"{round(v) if isinstance(v, float) else v}{unit}"
    elif d.get("container"):
        val = str(d["container"])
    elif d.get("updates") is not None:      # AUTO_EVENTS_V5
        val = f"{'updates' if lang == 'en' else 'ažuriranja'}: {d['updates']}"
        if d.get("security"):
            val += f", {'security' if lang == 'en' else 'bezbednosnih'}: {d['security']}"
    elif d.get("eventText"):
        val = translate_text(str(d["eventText"]), lang)
    res = ev.get("resource_name") or ""
    evl = event_label(ev["type"], lang)
    if d.get("rootEvent") and d.get("ruleName"):
        ok = ("successful", "failed") if lang == "en" else ("uspešno", "neuspešno")
        evl += f" – {d['ruleName']} ({ok[0 if d.get('ruleOk') else 1]})"
    tname = t["name"] if t else ""
    now = core.now_local()
    msg = f"[{tname}] {evl}" + (f": {res}" if res else "") + (f" ({val})" if val else "")
    return {"event": evl, "resource": res, "value": val, "tenant": tname, "rule": rule.get("name") or "",
            "time": f"{now.day}. {now.month}. {now.year}. {now:%H:%M:%S}", "message": msg}


def render(tpl: str, values: dict, esc=None) -> str:
    def one(m):
        k = m.group(1)
        if k not in values:
            return m.group(0)
        v = str(values[k])
        return esc(v) if esc else v
    return _PH.sub(one, tpl or "")


def _json_esc(v: str) -> str:
    return json.dumps(v, ensure_ascii=False)[1:-1]


_SAMPLE = {"event": "e", "resource": "r", "value": "1", "time": "t", "tenant": "x", "rule": "y", "message": "m"}


# ── Sacekaj ───────────────────────────────────────────────────────────────────
async def _validate_wait(tid: str, a: dict, ev_def: dict):
    m = a.get("minutes")
    if not isinstance(m, int) or not (1 <= m <= 1440):
        raise ValueError("Cekanje mora biti od 1 do 1440 min")
    a.pop("onError", None)


async def _never(rule, a, ev):      # korak "wait" izvrsava events._run_steps
    return {"ok": True}


register_action("wait", "Sačekaj", _never, _validate_wait)


# ── Webhook ───────────────────────────────────────────────────────────────────
async def _validate_webhook(tid: str, a: dict, ev_def: dict):
    old = await secret_source(tid, a.pop("secretRef", None), "webhook") or {}
    url = (a.pop("url", None) or "").strip()
    if url:
        u = urlparse(url)
        if u.scheme not in ("http", "https") or not u.netloc or len(url) > 2000:
            raise ValueError("Neispravan URL webhook-a")
        a["urlEnc"], a["urlHint"] = encrypt(url), f"{u.scheme}://{u.netloc}"
    elif old.get("urlEnc"):
        a["urlEnc"], a["urlHint"] = old["urlEnc"], old.get("urlHint")
    else:
        raise ValueError("URL webhook-a je obavezan")
    olds = {(h.get("name") or "").lower(): h for h in old.get("headers") or []}
    heads = []
    for h in (a.get("headers") or [])[:10]:
        name = (h.get("name") or "").strip()
        if not name:
            continue
        if not _HEADER.match(name):
            raise ValueError("Neispravan naziv zaglavlja")
        val = h.get("value") or ""
        if val:
            heads.append({"name": name, "valueEnc": encrypt(val)})
        elif olds.get(name.lower(), {}).get("valueEnc"):
            heads.append({"name": name, "valueEnc": olds[name.lower()]["valueEnc"]})
        else:
            raise ValueError("Vrednost zaglavlja je obavezna")
    a["headers"] = heads
    body = a.get("body") or ""
    if len(body) > MAX_TEXT:
        raise ValueError("Tekst je predugacak")
    if body.strip():
        try:
            json.loads(render(body, _SAMPLE, _json_esc))
        except ValueError:
            raise ValueError("Telo webhook-a nije ispravan JSON")
    a["body"] = body
    a["preset"] = a.get("preset") if a.get("preset") in PRESETS else "json"
    a["lang"] = "en" if a.get("lang") == "en" else "sr"
    a["verifyTls"] = a.get("verifyTls") is not False


def _public_webhook(a: dict) -> dict:
    a = dict(a)
    a.pop("urlEnc", None)
    a["headers"] = [{"name": h.get("name"), "hasValue": bool(h.get("valueEnc"))} for h in a.get("headers") or []]
    return a


async def _describe_webhook(tid: str, a: dict) -> dict:
    return {"detail": a.get("urlHint") or "?", "preset": a.get("preset")}


async def _run_webhook(rule: dict, a: dict, ev: dict) -> dict:
    values = await template_vars(rule, ev, a.get("lang") or "sr")
    host = a.get("urlHint")
    if (a.get("body") or "").strip():
        try:
            payload = json.loads(render(a["body"], values, _json_esc))
        except ValueError:
            return {"ok": False, "host": host, "error": "Telo webhook-a nije ispravan JSON"}
    else:     # opsti JSON (i n8n): sva polja dogadjaja
        payload = {"eventType": ev["type"], "resourceType": ev.get("resource_type"),
                   "resourceId": ev.get("resource_id"), "data": ev.get("data") or {}, **values}
    try:
        url = decrypt(a["urlEnc"])
        headers = {h["name"]: decrypt(h["valueEnc"]) for h in a.get("headers") or []}
    except Exception:
        return {"ok": False, "host": host, "error": "Sacuvani URL ili zaglavlje ne moze da se procita"}
    err = None
    for attempt in (1, 2):
        try:
            async with httpx.AsyncClient(timeout=WEBHOOK_TIMEOUT_SEC, verify=a.get("verifyTls", True)) as c:
                r = await c.post(url, content=json.dumps(payload, ensure_ascii=False, default=str).encode(),
                                 headers={"Content-Type": "application/json", **headers})
            if r.status_code < 300:
                return {"ok": True, "host": host, "status": r.status_code}
            err = f"HTTP {r.status_code}"
            if r.status_code < 500 and r.status_code != 429:
                break
        except Exception as e:
            err = (str(e) or e.__class__.__name__)[:200]
        if attempt == 1:
            await asyncio.sleep(WEBHOOK_RETRY_SEC)
    logger.warning(f"Automatizacija '{rule.get('name')}': webhook {host}: {err}")
    return {"ok": False, "host": host, "error": err}


register_action("webhook", "Webhook", _run_webhook, _validate_webhook,
                describe=_describe_webhook, public=_public_webhook)


# ── Mejl ──────────────────────────────────────────────────────────────────────
async def _validate_email(tid: str, a: dict, ev_def: dict):
    if a.get("to") == "custom":
        addrs = list(dict.fromkeys(x.strip() for x in a.get("addresses") or [] if x and x.strip()))
        if not addrs or len(addrs) > 20 or any(not _EMAIL.match(x) for x in addrs):
            raise ValueError("Neispravna email adresa")
        a["addresses"] = addrs
    else:
        a["to"] = "tenant"
        a.pop("addresses", None)
    a["lang"] = "en" if a.get("lang") == "en" else "sr"
    a["subject"] = (a.get("subject") or "").strip()[:200]
    if len(a.get("body") or "") > MAX_TEXT:
        raise ValueError("Tekst je predugacak")
    a["body"] = a.get("body") or ""


async def _describe_email(tid: str, a: dict) -> dict:
    if a.get("to") == "custom":
        return {"detail": ", ".join(a.get("addresses") or [])}
    from app.services.notify import get_recipients
    return {"to": "tenant", "count": len(await get_recipients(tid))}


async def _run_email(rule: dict, a: dict, ev: dict) -> dict:
    from app.services.notify import get_recipients_by_lang, get_smtp_config, send_email
    if a.get("to") == "custom":
        groups = {a.get("lang") or "sr": a.get("addresses") or []}
    else:
        groups = await get_recipients_by_lang(ev["tenant_id"])
    if not any(groups.values()):
        return {"ok": False, "error": "Nema primalaca alarma za ovaj tenant"}
    if not await get_smtp_config():
        return {"ok": False, "error": "SMTP nije podesen"}
    sent, failed = 0, 0
    for lang, to in groups.items():
        if not to:
            continue
        values = await template_vars(rule, ev, lang)
        subject = render(a.get("subject") or MAIL_DEFAULT["subject"], values)
        text = render(a.get("body") or MAIL_DEFAULT["en" if lang == "en" else "sr"], values)
        body = ('<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.5">'
                + html.escape(text).replace("\n", "<br>") + "</div>")
        if await send_email(to, subject, body):
            sent += len(to)
        else:
            failed += len(to)
    if failed:
        return {"ok": False, "sent": sent, "error": "Slanje mejla nije uspelo"}
    return {"ok": True, "sent": sent}


register_action("email", "Mejl", _run_email, _validate_email, describe=_describe_email)


# ── mejl o neuspehu pravila (AUTO_POWER_V1) ───────────────────────────────────
STEP_LABEL = {   # tip koraka -> (srpski, engleski); nepoznat tip koristi label iz registra
    "script": ("Skripta", "Script"), "wait": ("Sačekaj", "Wait"), "webhook": ("Webhook", "Webhook"),
    "email": ("Mejl", "Email"), "server_restart": ("Restart servera", "Server restart"),
    "server_shutdown": ("Gašenje servera", "Server shutdown"),
    "docker_restart": ("Restart Docker kontejnera", "Docker container restart"),
    "patch_check": ("Provera ažuriranja", "Update check"),
}
_FAIL_REASON = {
    "patching": ("Preskočeno: na serveru je predugo trajao patching", "Skipped: patching ran on the server for too long"),
    "power": ("Preskočeno: na serveru je predugo trajao drugi restart ili gašenje",
              "Skipped: another restart or shutdown ran on the server for too long"),
    "interrupted": ("Prekinuto restartom Server Managera -- proveri stanje servera",
                    "Interrupted by a Server Manager restart -- check the state of the servers"),
}


def _step_label(atype: str, lang: str) -> str:
    from app.services.events import ACTIONS
    sr, en = STEP_LABEL.get(atype) or ((ACTIONS.get(atype) or {}).get("label") or atype,) * 2
    return en if lang == "en" else sr


def _failure_lines(actions: list, steps: list, reason: str | None, lang: str) -> list[tuple[str, bool]]:
    """Redovi izvestaja: (tekst, da li je greska) -- svaki korak, gde i zasto nije uspeo."""
    from app.services.i18n import translate_text
    en = lang == "en"
    out = []
    if reason:
        if reason.startswith("script: "):
            n = translate_text(reason[8:], lang)
            txt = f"Skipped: the script “{n}” ran on the server for too long" if en else f"Preskočeno: na serveru je predugo trajala skripta „{n}“"
        else:
            txt = _FAIL_REASON.get(reason, (reason, reason))[1 if en else 0]
        out.append((txt, True))
    for s in steps:
        head = f"{s['n']}. {_step_label(s.get('type'), lang)}"
        if s.get("type") == "wait":
            head += f" {s.get('minutes')} min"
        if s.get("ok"):
            out.append((f"{head}: OK", False))
            continue
        bad = [(d["name"], d["error"]) for d in s.get("details") or [] if d.get("error")]
        if bad:
            out += [(f"{head} -- {n}: {translate_text(e, lang)}", True) for n, e in bad]
        elif s.get("failed"):
            out.append((f"{head}: {'failed on' if en else 'nije uspelo na'} {', '.join(s['failed'])}", True))
        else:
            out.append((f"{head}: {translate_text(s.get('error') or '', lang) or ('failed' if en else 'nije uspelo')}", True))
        if s.get("skipped"):
            out.append((f"{head}: {'not started on' if en else 'nije pokrenuto na'} {', '.join(s['skipped'])}", True))
    left = [a for a in actions[len(steps):]]
    if left and reason != "interrupted":
        names = ", ".join(_step_label(a.get("type"), lang) for a in left)
        out.append((f"{'Not run' if en else 'Nije izvršeno'}: {names}", True))
    return out


async def send_failure(rule: dict, ev: dict, actions: list, steps: list, reason: str | None = None):
    """Primaocima alarma tenanta, odmah (mimo digesta), na jeziku primaoca."""
    from app.services.notify import get_recipients_by_lang, send_email
    try:
        for lang, to in (await get_recipients_by_lang(ev["tenant_id"])).items():
            en = lang == "en"
            v = await template_vars(rule, ev, lang)
            subject = f"[Server Manager] [{v['tenant']}] " + ("Automation rule failed: " if en else "Pravilo automatizacije nije uspelo: ") + v["rule"]
            head = [("Rule" if en else "Pravilo", v["rule"]), ("Event" if en else "Događaj", v["event"]),
                    ("On" if en else "Na", v["resource"]), ("Time" if en else "Vreme", v["time"])]
            rows = "".join(f"<div><b>{k}:</b> {html.escape(str(x))}</div>" for k, x in head if x)
            rows += "".join(f'<div style="margin-top:6px{";color:#b91c1c" if bad else ""}">{html.escape(t)}</div>'
                            for t, bad in _failure_lines(actions, steps, reason, lang))
            if not await send_email(to, subject[:250], '<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.5">' + rows + "</div>"):
                logger.warning(f"Automatizacija '{rule.get('name')}': mejl o neuspehu nije poslat")
    except Exception as e:
        logger.warning(f"Automatizacija '{rule.get('name')}': mejl o neuspehu nije poslat: {e}")
