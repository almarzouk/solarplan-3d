"""solarctl migrate | seed | worker | buildings-extract REGION WORKDIR FILE | buildings-load REGION FILE"""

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
        from app.core.config import get_settings
        from app.seed.seeder import reset

        if not get_settings().demo_mode:
            sys.exit("seed deletes all customers and orders; it only runs with DEMO_MODE=true")
        reset()
    elif cmd == "worker":
        from app.worker import main as run

        run()
    elif cmd == "buildings-extract":
        from app.services import lod2

        region, work, out = lod2.REGIONS[sys.argv[2]], Path(sys.argv[3]), Path(sys.argv[4])
        print(lod2.write_extract(region, work, out), "buildings")
    elif cmd == "buildings-load":
        from app.core.db import session_scope
        from app.services import lod2

        with session_scope() as db:
            print(lod2.load_extract(db, lod2.REGIONS[sys.argv[2]], Path(sys.argv[3])), "buildings")
    else:
        sys.exit(__doc__)
