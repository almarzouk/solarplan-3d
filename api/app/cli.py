"""solarctl migrate | seed | worker | simulate-pending"""

import logging
import sys
from pathlib import Path


def main() -> None:
    logging.basicConfig(level="INFO", format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel("WARNING")
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "migrate":
        from alembic import command
        from alembic.config import Config

        root = Path(__file__).parents[1]
        cfg = Config(str(root / "alembic.ini"))
        cfg.set_main_option("script_location", str(root / "migrations"))
        command.upgrade(cfg, "head")
    elif cmd == "seed":
        from app.seed.seeder import reset

        reset()
    elif cmd == "worker":
        from app.worker import main as run

        run()
    else:
        sys.exit(__doc__)
