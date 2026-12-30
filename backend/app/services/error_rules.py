# app/services/error_rules.py -- ERRORLOG_V1 (30.12.2026): spisak pravila za Logove gresaka
# Nivo iz samog loga ne znaci mnogo (Windows kao "Error" upisuje i bezazlene stvari), pa hitnost i kategoriju odredjuje ovaj spisak.
# Prvo pravilo koje odgovara vazi. Novo pravilo: dodati ovde i naziv/savet u frontend errorLogs.rule.<id> i errorLogs.tip.<id>; stari zapisi se sami prevedu pri pokretanju.
#   level: critical | important | watch | noise | skip (ne upisuje se: to vec prikazuje drugi deo aplikacije, ili je cista buka)
#   many:  watch postaje important kad ih je toliko od juce
#   one:   razlicite poruke su isti problem, pa idu u jedan red
import re
from typing import NamedTuple


class Rule(NamedTuple):
    id: str
    level: str
    category: str            # disk | hardware | memory | service | login | app | other
    rx: re.Pattern           # nad "izvor poruka"; Windows izvor je "Provider ID"
    many: int | None = None
    one: bool = False


def _r(id, level, category, rx, many=None, one=False):
    return Rule(id, level, category, re.compile(rx, re.I), many, one)


RULES = [
    # ── vec prikazujemo na drugom mestu ──
    _r("dup_patching", "skip", "other", r"^(Microsoft-Windows-WindowsUpdateClient|unattended-upgr\w*|apt\S*|needrestart) "),
    _r("dup_disk_full", "skip", "disk", r"no space left on device|^srv 2013 "),
    _r("dup_down", "skip", "other", r"uncleanly shut down|^Microsoft-Windows-Kernel-Power 41 |^EventLog 6008 |^User32 1074 "),
    _r("own", "skip", "other", r"/tmp/\.sm_|Temp[\\/]\.sm_"),
    _r("dcom", "skip", "other", r"DistributedCOM 10016 "),
    _r("samba_header", "skip", "other", r"^(smbd|nmbd|winbindd) \[\d{4}/\d\d/\d\d [^\]]*\] \S*source\d/"),      # samo zaglavlje, poruka je u sledecem redu
    # ── diskovi ──
    _r("known_noise", "noise", "disk", r"^kernel .*\bdev (fd|sr)\d"),       # disketa i prazan CD, cesto u virtuelnoj masini
    _r("disk_error", "critical", "disk", r"^kernel .*(I/O error, dev|critical medium error|unrecovered read error|failed command: (READ|WRITE))|^disk (7|11|52) |^Microsoft-Windows-StorageSpaces-Driver (203|204) "),
    _r("fs_damaged", "critical", "disk", r"EXT4-fs error|XFS .*(corrupt|shutting down filesystem)|BTRFS.*(corrupt|error)|remounting filesystem read-only|^(Microsoft-Windows-)?Ntfs (55|98|130|137) (?!.*(is healthy|no action is needed))"),
    _r("smart", "critical", "disk", r"^smartd .*(FAILED|FAILURE|Currently unreadable|Offline uncorrectable)"),
    _r("disk_slow", "watch", "disk", r"^(storahci|stornvme|storport|vhdmp|LSI_SAS\w*|vioscsi|viostor|pvscsi) 129 |^disk 153 |^kernel .*(blocked for more than \d+ seconds|hard resetting link|timing out command)", 5, True),
    # ── hardver i memorija ──
    _r("hw_error", "critical", "hardware", r"^kernel .*(machine check|hardware error|uncorrected|EDAC .*\bUE\b)|^Microsoft-Windows-WHEA-Logger (1|18|20) "),
    _r("hw_corrected", "watch", "hardware", r"^kernel .*EDAC .*\bCE\b|^Microsoft-Windows-WHEA-Logger (17|19|47) ", 20, True),
    _r("overheat", "important", "hardware", r"^kernel .*(temperature above threshold|thermal.*critical)|^Microsoft-Windows-Kernel-Processor-Power 37 ", None, True),
    _r("oom", "important", "memory", r"out of memory: kill|oom-kill|killed process \d+|^Microsoft-Windows-Resource-Exhaustion-Detector 2004 "),
    _r("bluescreen", "important", "hardware", r"^Microsoft-Windows-WER-SystemErrorReporting 1001 |^BugCheck 1001 |^kernel .*(kernel panic|BUG: unable|Oops:)"),
    # ── prijave ──
    _r("lockout", "important", "login", r"^Security 4740 "),
    _r("log_cleared", "important", "login", r"^Security 1102 "),
    _r("sudo_denied", "watch", "login", r"^sudo .*(user NOT in sudoers|command not allowed)|^sudo .*is not allowed to (run|execute)", 20, True),
    _r("login_failed", "watch", "login", r"^Security 4625 |^(sshd|sshd-session) (Failed password|Invalid user)|^(sudo|su|login) .*(authentication failure|auth could not identify password|conversation failed|incorrect password attempt)", 100, True),
    # ── buka ──
    _r("known_noise", "noise", "other", r"^(Microsoft-Windows-(DistributedCOM (10010|10005)|Security-SPP|Perflib|HttpEvent 153\d\d|RestartManager|DNS-Client 1014|User Profiles Service 1530|CAPI2 (257|513)|DeviceSetupManager|Time-Service)|DCOM 10010|Perflib|ESENT|MsiInstaller 1032|VSS 8224)"),
    _r("known_noise", "noise", "other", r"^(Microsoft-Windows-)?Ntfs 98 .*(is healthy|no action is needed)"),
    _r("known_noise", "noise", "other", r"Referenced but unset environment variable|left-over process|unclean termination of a previous run|hogged CPU for|callbacks suppressed|WebRootPath was not found|MMCONFIG|Power-on or device reset occurred|systemd-resolved .*degraded feature|terminating connection due to administrator command"),
    _r("known_noise", "noise", "other", r"^systemd-xdg-autostart-generator |^ntpd leapsecond file|^kernel hrtimer: interrupt took|^systemd .*(Unknown (key|section)|Configuration file .* is marked)"),
    _r("known_noise", "noise", "other", r"^smbd process_usershare_file: stat of .*(No such file|Permission denied)|^Group Policy Services 4098 .*'(DcomLaunch|RpcSs)' .*0x80070005|^\.NET Runtime 1000 Category: UndockedHost\."),
    _r("stopping", "noise", "service", r"^Service Control Manager 7023 .*(shutdown is in progress|not supported)|stopping host"),
    # ── servisi i aplikacije ──
    _r("service_crash", "watch", "service", r"^Service Control Manager (7031|7034) |^systemd .*(Failed with result|Main process exited|Start request repeated)", 3),
    _r("service_start", "watch", "service", r"^Service Control Manager 70(00|01|09|22|23|24|38|41|43) |^systemd .*Failed to start"),
    _r("app_crash", "watch", "app", r"^Application Error 1000 |^Application Hang 1002 |^\.NET Runtime 1026 |^kernel .*segfault at", 3),
    _r("app_error", "watch", "app", r"^docker:"),
]
NEW = Rule("", "watch", "other", re.compile(""), None, False)          # neprepoznato: nikad se ne sakriva samo


def judge(source: str, message: str) -> Rule:
    text = f"{source} {message}"
    return next((r for r in RULES if r.rx.search(text)), NEW)


SECRET = re.compile(r"(?i)\b(pass(?:word|wd)?|pwd|secret|token|api[_-]?key|authorization)\b\"?\s*[=:]\s*(?!/\S* ; )\"?(?:bearer\s+|basic\s+)?[^\s\",;]+|\b(bearer)\s+\S+")
VARIES = [(re.compile(a), b) for a, b in (
    (r"\b[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}\b", "<id>"),
    (r"\b\d{4}[-/]\d\d[-/]\d\d[T ]\d\d:\d\d:\d\d\S*", "<time>"),
    (r"\b(?:\d{1,3}\.){3}\d{1,3}\b", "<ip>"),
    (r"\b(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}\b", "<mac>"),
    (r"(?<![\w:])(?:[0-9a-fA-F]{0,4}:){2,}[0-9a-fA-F]{0,4}(?![\w:])", "<ip>"),
    (r"\b0x[0-9a-fA-F]+\b", "<hex>"),
    (r"\b(?=[0-9a-f]*\d)[0-9a-f]{12,}\b", "<hex>"),
    (r"(?<![A-Za-z])\d+", "#"))]


def clean(m: str) -> str:
    """Poruka za prikaz: bez boja, lozinki i viska razmaka."""
    m = re.sub(r"\x1b\[[0-9;]*[A-Za-z]|[\x00-\x08\x0b-\x1f\x7f]", " ", m)
    return " ".join(SECRET.sub(lambda x: f"{x[1] or x[2]}=***", m).split())[:600]


def base(m: str, own: tuple = ()) -> str:
    """Poruka bez promenljivih delova: iste poruke dobijaju isti kljuc. own = imena samog servera, da pravilo vazi i na drugom."""
    for a, b in VARIES:
        m = a.sub(b, m)
    for n in own:
        if n and len(n) >= 3:
            m = re.sub(rf"(?<![\w-]){re.escape(n)}(?![\w-])", "<server>", m, flags=re.I)
    return m[:240]
