# SM_VERSION_V1 -- JEDINI izvor verzije aplikacije.
# Cita ga backend (FastAPI, /health) i frontend build (vite.config.js -> __APP_VERSION__).
# Semver: MAJOR.MINOR.PATCH -- pri izdavanju promeniti ovde + CHANGELOG.md + git tag vX.Y.Z
__version__ = "1.2.0"

# APP_NAME_V1 -- JEDINO mesto za ime aplikacije (backend, mejlovi, interfejs preko vite.config.js -> __APP_NAME__).
# Prevodi koriste {{app}}; padezi idu sa crticom ("u {{app}}-u"). Dokumentacija i ITventar imaju ime kao obican tekst.
APP_NAME = "Backplane"
