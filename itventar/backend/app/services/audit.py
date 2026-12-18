# app/services/audit.py -- dnevnik. Isti potpis kao u Server Manageru (koristi ga ruter inventara).
import logging
from app.database import execute

logger = logging.getLogger(__name__)


async def log_event(action, user_id=None, username=None, tenant_id=None, ip_address=None, resource_type=None,
                    resource_id=None, details=None, success=True, error_message=None):
    """Nikad ne baca izuzetak -- upis u dnevnik ne sme da obori glavnu radnju."""
    try:
        await execute(
            """INSERT INTO audit_log (user_id, username, tenant_id, ip_address, action, resource_type, resource_id,
                                      details, success, error_message)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)""",
            user_id, username, tenant_id, ip_address, action, resource_type, resource_id, details, success, error_message)
    except Exception as e:
        logger.error(f"Upis u dnevnik nije uspeo ({action}): {e}")


async def cleanup(days: int):
    await execute("DELETE FROM audit_log WHERE occurred_at < NOW() - make_interval(days => $1)", days)
    await execute("DELETE FROM user_sessions WHERE expires_at < NOW()")
    await execute("DELETE FROM transfer_parts WHERE at < NOW() - INTERVAL '1 day'")
    await execute("DELETE FROM login_attempts WHERE at < NOW() - INTERVAL '1 hour'")
