import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from src import sync_exclusions


class SyncExclusionsTest(unittest.TestCase):
    def test_deleted_and_pending_survive_missing_files_but_undo_is_allowed(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with patch.object(sync_exclusions, "CONFIG_DIR", root):
                self.assertEqual(sync_exclusions.excluded_post_ids("x"), set())
                with closing(sqlite3.connect(root / "viewer.db")) as db:
                    db.execute("CREATE TABLE deletion_queue(snapshot_json TEXT, status TEXT)")
                    for platform, post_id, status in [
                        ("x", "101", "deleted"), ("x", "102", "pending"),
                        ("x", "103", "cancelled"), ("douyin", "104", "deleted"),
                        ("x", "105", "error"), ("x", "106", "deleting"),
                    ]:
                        db.execute("INSERT INTO deletion_queue VALUES (?, ?)", (
                            json.dumps({"platform": platform, "post_id": post_id}), status,
                        ))
                    db.commit()
                self.assertEqual(sync_exclusions.excluded_post_ids("x"), {"101", "102", "105", "106"})
                self.assertEqual(sync_exclusions.excluded_post_ids("douyin"), {"104"})


if __name__ == "__main__":
    unittest.main()
