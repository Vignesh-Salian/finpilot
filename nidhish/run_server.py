"""Run FinPilot Personal CA & AI Copilot FastAPI service."""

import os
import uvicorn

from nidhish.config import load_env
from nidhish.api import create_app

load_env()
app = create_app(db_path=os.getenv("FINPILOT_RULES_DB_PATH", "nidhish/data/tax_rules.db"))


if __name__ == "__main__":
    host = os.getenv("FINPILOT_CA_HOST", "127.0.0.1")
    port = int(os.getenv("FINPILOT_CA_PORT", "8000"))
    uvicorn.run(app, host=host, port=port)
