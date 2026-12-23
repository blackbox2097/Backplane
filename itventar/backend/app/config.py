# app/config.py -- podesavanja iz /etc/itventar/itventar.env (pravi ga install.sh)
import os
import re
from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    db_host: str = "127.0.0.1"
    db_port: int = 5432
    db_name: str = "itventar"
    db_user: str = "itventar"
    db_pass: str = ""
    db_pool_min: int = 1
    db_pool_max: int = 10

    jwt_secret: str = ""
    encryption_key: str = ""      # sifruje kljuceve licenci (services/crypto.py)
    access_token_min: int = 60
    session_idle_min: int = 120   # SESSION_LIMIT_V1: bez "Ostani prijavljen" vaze neaktivnost i sati od prijave,
    session_hours: int = 12       # a sa njim samo dani od prijave
    session_days: int = 14

    log_retention_days: int = 365
    backup_dir: str = ""          # prazno (Docker) = bez nocnog backup-a u aplikaciji; pravi ga itventar-ctl
    backup_hour: int = 2          # automatski backup svake noci u ovaj sat
    backup_keep: int = 14         # koliko automatskih backup-a se cuva
    frontend_dir: str = "/opt/itventar/frontend"

    @field_validator("jwt_secret")
    @classmethod
    def check_secret(cls, v):
        if len(v or "") < 32:
            raise ValueError("JWT_SECRET mora imati bar 32 karaktera (/etc/itventar/itventar.env)")
        return v

    @field_validator("encryption_key")
    @classmethod
    def check_key(cls, v):
        if not re.fullmatch(r"[0-9a-fA-F]{64}", v or ""):
            raise ValueError("ENCRYPTION_KEY mora imati tacno 64 hex karaktera (/etc/itventar/itventar.env)")
        return v

    class Config:
        env_file = os.environ.get("ITVENTAR_ENV", "/etc/itventar/itventar.env")
        extra = "ignore"


@lru_cache
def get_settings() -> Settings:
    return Settings()
