"""Initialize a new reader's database with the original example edition."""
import json

from app.config import get_settings
from app.db.database import SessionLocal, init_db
from app.db.models import DailyEdition
from app.schemas.edition import EditionImportPayload
from app.services.pipeline import import_edition_payload


def main() -> None:
    init_db()
    with SessionLocal() as db:
        if db.query(DailyEdition.id).first() is not None:
            print("Keeping existing editions.")
            return
        path = get_settings().editions_dir / "2026-12-05.json"
        payload = EditionImportPayload.model_validate(json.loads(path.read_text(encoding="utf-8")))
        import_edition_payload(db, payload, export_static=False)
        print("Original sample edition is ready.")


if __name__ == "__main__":
    main()
