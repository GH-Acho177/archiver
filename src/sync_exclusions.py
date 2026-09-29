"""Keep intentionally deleted Viewer posts out of automatic downloads."""
import json
import sqlite3
from contextlib import closing

from src.config_root import CONFIG_DIR


def excluded_post_ids(platform: str) -> set[str]:
    path = CONFIG_DIR / "viewer.db"
    if not path.is_file():
        return set()
    with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)) as db:
        if not db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='deletion_queue'"
        ).fetchone():
            return set()
        rows = db.execute(
            "SELECT snapshot_json FROM deletion_queue "
            "WHERE status IN ('pending', 'deleting', 'deleted', 'error')"
        ).fetchall()
    result = set()
    for (snapshot,) in rows:
        post = json.loads(snapshot)
        if post.get("platform") == platform and post.get("post_id"):
            result.add(str(post["post_id"]))
    return result
