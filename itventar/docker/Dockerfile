# ITventar u kontejneru: ista osnova kao obicna instalacija (Ubuntu 24.04, Python 3.12). Gradi ga install.sh.
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
# postgresql-client: pg_dump za backup i psql za semu; ista glavna verzija kao baza u compose.yml (16)
RUN apt-get update -qq && apt-get upgrade -y -qq \
 && apt-get install -y -qq --no-install-recommends python3.12 python3.12-venv postgresql-client-16 tzdata ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN groupadd -g 10001 itventar && useradd -u 10001 -g 10001 -M -s /usr/sbin/nologin itventar
COPY backend/requirements.txt /app/requirements.txt
RUN python3.12 -m venv /app/venv && /app/venv/bin/pip install -q --no-cache-dir --disable-pip-version-check --no-input --no-deps --only-binary=:all: -r /app/requirements.txt
COPY backend /app/backend
COPY frontend /app/frontend
RUN /app/venv/bin/python -m compileall -q /app/backend/app && chmod -R u=rwX,go=rX /app
ENV PATH=/app/venv/bin:$PATH FRONTEND_DIR=/app/frontend BACKUP_DIR=/backup ITVENTAR_ENV=/nema
WORKDIR /app/backend
USER 10001:10001
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:3100/health', timeout=4)"]
# '*' je bezbedno: mreza firme je zatvorena i do aplikacije dolazi samo proxy, koji X-Forwarded-For uvek upisuje sam
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "3100", "--proxy-headers", "--forwarded-allow-ips", "*", "--no-access-log"]
