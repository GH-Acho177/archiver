import unittest
from unittest.mock import patch

from viewer import app as viewer


class StateSnapshotTests(unittest.TestCase):
    def test_states_falls_back_while_deletion_write_lock_is_busy(self):
        class BusyLock:
            def acquire(self, timeout=None):
                return False

            def release(self):
                raise AssertionError("the unavailable lock must not be released")

        cached = {
            "x:a:1": {
                "post_key": "x:a:1", "reaction": "dislike",
                "saved": 0, "viewed": 1, "last_seen": None,
            },
        }
        with patch.object(viewer, "db_lock", BusyLock()), \
             patch.object(viewer, "_state_snapshot", cached), \
             patch.object(viewer, "_connect") as connect:
            self.assertEqual(viewer._states(), cached)
            connect.assert_not_called()


if __name__ == "__main__":
    unittest.main()
