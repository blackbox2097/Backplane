#!/usr/bin/env python3
"""Sklapa samostalno izdanje ITventar-a: zajednicki fajlovi iz Backplane-a + itventar/.

    python3 itventar/build.py            -> itventar/release/itventar-<verzija>.tgz
    python3 itventar/build.py --publish D -> isto, pa u D (odakle ga Backplane salje na ITventar server); bez izmene ne radi nista
    python3 itventar/build.py --stage D  -> samo sklopljen izvor u folder D (za razvoj i testove)

Koristi frontend/node_modules Backplane-a (isti paketi), pa npm install nije potreban ako je vec uradjen.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SM = HERE.parent
SHARED_KEYS = ("common", "ui", "status", "inventory")   # iz locales Backplane-a


def merge(a: dict, b: dict) -> dict:
    return {**a, **{k: merge(a[k], v) if isinstance(v, dict) and isinstance(a.get(k), dict) else v for k, v in b.items()}}


def leaves(d: dict, p="") -> set:
    return set().union(*(leaves(v, f"{p}{k}.") if isinstance(v, dict) else {p + k} for k, v in d.items())) if d else set()


def stage(out: Path):
    ign = shutil.ignore_patterns("__pycache__", "node_modules", "dist")
    for part in ("backend", "frontend", "install"):
        shutil.copytree(HERE / part, out / part, ignore=ign, dirs_exist_ok=True)
    for line in (HERE / "shared.txt").read_text().splitlines():
        if not line or line.startswith("#"):
            continue
        src, dst = SM / line, out / line
        if (HERE / line).exists() and not src.is_dir():
            sys.exit(f"GRESKA: {line} postoji i u itventar/ i u shared.txt")
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(src, dst, ignore=ign, dirs_exist_ok=True) if src.is_dir() else shutil.copy2(src, dst)

    # sema: ITventar + deo izmedju oznaka iz Backplane-a (bez GRANT-ova, uloga je vlasnik baze)
    sm = (SM / "backend/schema.sql").read_text()
    m = re.search(r"-- >>> INVENTAR[^\n]*\n(.*?)\n-- <<< INVENTAR", sm, re.S)
    if not m:
        sys.exit("GRESKA: oznake INVENTAR ne postoje u backend/schema.sql")
    inv = re.sub(r"^GRANT [^;]+;\n?", "", m.group(1), flags=re.M)
    if "backplane" in inv or "operator_tenants" in inv:
        sys.exit("GRESKA: deo INVENTAR u schema.sql zavisi od ostatka Backplane-a")
    (out / "backend/schema.sql").write_text((HERE / "backend/schema.sql").read_text() + "\n" + inv + "\n")

    # prevodi i pomoc: samo deo za inventar
    loc = out / "frontend/src/i18n/locales"
    loc.mkdir(parents=True, exist_ok=True)
    all_keys = {}
    for lang in ("sr", "en"):
        base = json.loads((SM / f"frontend/src/i18n/locales/{lang}.json").read_text())
        d = {k: base[k] for k in SHARED_KEYS if k in base}
        d["logs"] = {"action": {"inventory": base["logs"]["action"]["inventory"]}}
        d = merge(d, json.loads((HERE / f"frontend/src/locales/{lang}.json").read_text()))
        (loc / f"{lang}.json").write_text(json.dumps(d, ensure_ascii=False, indent=2))
        all_keys[lang] = leaves(d)
    for name in ("helpTexts.js", "helpTexts.en.js"):
        s = (SM / "frontend/src/utils" / name).read_text()
        m = re.search(r"^  inventory: \{.*?^  \},$", s, re.S | re.M)
        if not m:
            sys.exit(f"GRESKA: nema pomoci 'inventory' u {name}")
        var = "HELP_EN" if ".en" in name else "HELP"
        (out / "frontend/src/utils" / name).write_text(f"export const {var} = {{\n{m.group(0)}\n}};\n")
    shutil.rmtree(out / "frontend/src/locales")
    check_keys(out, all_keys)
    check_guide(out)

    # nista iz nadzora ne sme da udje u izdanje
    mods = {p.relative_to(out / "backend").with_suffix("").as_posix().replace("/", ".") for p in (out / "backend/app").rglob("*.py")}
    for p in (out / "backend/app").rglob("*.py"):
        for a, b in re.findall(r"^\s*from (app[\w.]*) import ([^\n(]+)", p.read_text(), re.M):
            names = [x.split(" as ")[0].strip() for x in b.split("#")[0].split(",")]
            if a not in mods and not all(f"{a}.{n}" in mods for n in names):
                sys.exit(f"GRESKA: {p.name} uvozi {a}, a toga nema u ITventar-u")


def check_keys(out: Path, keys: dict):
    """Svaki tekst iz t('...') mora da postoji na oba jezika."""
    used = set()
    for p in (out / "frontend/src").rglob("*.js*"):
        if p.suffix in (".js", ".jsx"):
            used |= set(re.findall(r"""\bt\(\s*['"]([\w.]+)['"]""", p.read_text()))
    for lang, have in keys.items():
        miss = sorted(k for k in used if "." in k and k not in have and f"{k}_other" not in have)
        if miss:
            sys.exit(f"GRESKA: nema prevoda ({lang}): {', '.join(miss)}")
    d = {re.sub(r"_(one|few|other)$", "", k) for k in keys["sr"]} ^ {re.sub(r"_(one|few|other)$", "", k) for k in keys["en"]}
    if d:
        sys.exit(f"GRESKA: kljuc postoji samo na jednom jeziku: {', '.join(sorted(d))}")


def check_guide(src: Path):
    """Uputstvo (src/guide): ista poglavlja na oba jezika, svaka slika postoji i nema visak slika."""
    d, heads, used = src / "frontend/src/guide", {}, set()
    for lang in ("sr", "en"):
        s = (d / f"{lang}.md").read_text()
        heads[lang] = re.findall(r"^## .*\{#([\w-]+)\}$", s, re.M)
        if len(heads[lang]) != len(re.findall(r"^## ", s, re.M)):
            sys.exit(f"GRESKA: naslov bez {{#id}} u guide/{lang}.md")
        used |= {f"{lang}-{n}.webp" for n in re.findall(r"^!\[.*\]\((.+)\)$", s, re.M)}
    if heads["sr"] != heads["en"]:
        sys.exit("GRESKA: poglavlja u guide/sr.md i guide/en.md nisu ista")
    have = {p.name for p in (d / "img").glob("*")}
    if {f"{n}.webp" for n in json.loads((d / "sizes.json").read_text())} != have:
        sys.exit("GRESKA: guide/sizes.json ne odgovara slikama -- pokreni guide_shots.py")
    if used != have:
        sys.exit(f"GRESKA: slike uputstva -- nedostaju: {sorted(used - have)}, visak: {sorted(have - used)}")


def source_hash(src: Path) -> str:
    """Otisak izvora aplikacije, da se vidi da li je paket sa istom verzijom stvarno isti."""
    h = hashlib.sha256()
    for root in (src / "backend", src / "frontend", HERE / "docker"):
        for p in sorted(root.rglob("*")):
            if p.is_file() and not {"node_modules", "__pycache__", "dist"} & set(p.parts):
                h.update(f"{root.name}/{p.relative_to(root).as_posix()}\0".encode() + hashlib.sha256(p.read_bytes()).digest())
    return h.hexdigest()


def published(tgz: Path) -> str | None:
    if not tgz.exists():
        return None
    with tarfile.open(tgz) as t:
        m = next((x for x in t if x.name.count("/") == 1 and x.name.endswith("/SOURCE")), None)
        return t.extractfile(m).read().decode().strip() if m else ""


def main():
    pub = Path(sys.argv[2]).resolve() if len(sys.argv) == 3 and sys.argv[1] == "--publish" else None
    if len(sys.argv) == 3 and sys.argv[1] == "--stage":
        out = Path(sys.argv[2]).resolve()
        stage(out)
        nm = out / "frontend/node_modules"
        if not nm.exists():
            nm.symlink_to(SM / "frontend/node_modules")
        print(out)
        return
    ver = re.search(r'"([^"]+)"', (HERE / "backend/app/version.py").read_text()).group(1)
    name = f"itventar-{ver}"
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "src"
        stage(src)
        sha = source_hash(src)
        if pub and (old := published(pub / f"{name}.tgz")) is not None:
            print(f"ITventar {ver}: bez izmena" if old == sha else
                  f"UPOZORENJE: ITventar je izmenjen, a verzija je i dalje {ver} -- paket NIJE osvezen. Povecaj itventar/backend/app/version.py.")
            return
        (src / "frontend/node_modules").symlink_to(SM / "frontend/node_modules")
        r = subprocess.run(["npx", "vite", "build"], cwd=src / "frontend", capture_output=True, text=True)
        if r.returncode:
            sys.exit(r.stdout[-2000:] + r.stderr[-2000:])
        rel = Path(tmp) / name
        shutil.copytree(src / "backend", rel / "backend")
        shutil.copytree(src / "frontend/dist", rel / "frontend")
        for f in (src / "install").iterdir():
            shutil.copy2(f, rel / f.name)
        shutil.copytree(HERE / "docker", rel / "docker")
        for f in ("README.md", "CHANGELOG.md"):
            shutil.copy2(HERE / f, rel / f)
        (rel / "SOURCE").write_text(sha + "\n")
        (HERE / "release").mkdir(exist_ok=True)
        tgz = HERE / "release" / f"{name}.tgz"
        with tarfile.open(tgz, "w:gz") as t:
            t.add(rel, arcname=name, filter=lambda i: (setattr(i, "uid", 0), setattr(i, "gid", 0), setattr(i, "uname", "root"), setattr(i, "gname", "root"), i)[-1])
    print(tgz)
    if pub:
        pub.mkdir(parents=True, exist_ok=True)
        tmp = pub / f".{name}.novo"
        shutil.copyfile(tgz, tmp)
        os.chmod(tmp, 0o644)
        tmp.replace(pub / tgz.name)
        ours = sorted(pub.glob("itventar-*.tgz"), key=lambda p: [int(x) for x in re.findall(r"\d+", p.stem)])
        for p in ours[:-2]:      # poslednja i prethodna
            p.unlink()


if __name__ == "__main__":
    main()
