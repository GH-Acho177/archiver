from pathlib import Path
import subprocess
import sys
import threading
import unittest
import uuid

from src.single_instance import SingleInstance


@unittest.skipUnless(sys.platform == "win32", "Windows desktop instance guard")
class SingleInstanceTests(unittest.TestCase):
    def setUp(self):
        self.name = f"Archiver.Test.{uuid.uuid4().hex}"

    def launch_duplicate(self):
        result = subprocess.run(
            [sys.executable, "-c",
             "import sys; from src.single_instance import SingleInstance; "
             "guard = SingleInstance(sys.argv[1]); "
             "print(guard.is_primary); guard.close()", self.name],
            cwd=Path(__file__).resolve().parents[1],
            capture_output=True, text=True, timeout=10,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "False")

    def test_second_process_activates_existing_instance(self):
        activated = threading.Event()
        with SingleInstance(self.name) as primary:
            self.assertTrue(primary.is_primary)
            primary.start_listener(activated.set)
            self.launch_duplicate()
            self.assertTrue(activated.wait(3))
            activated.clear()
            self.launch_duplicate()
            self.assertTrue(activated.wait(3))

    def test_activation_waits_for_window_startup(self):
        activated = threading.Event()
        with SingleInstance(self.name) as primary:
            self.launch_duplicate()
            primary.start_listener(activated.set)
            self.assertTrue(activated.wait(3))

    def test_quit_releases_instance(self):
        with SingleInstance(self.name) as primary:
            self.assertTrue(primary.is_primary)
        with SingleInstance(self.name) as restarted:
            self.assertTrue(restarted.is_primary)

    def test_crash_does_not_leave_stale_lock(self):
        result = subprocess.run(
            [sys.executable, "-c",
             "import os, sys; from src.single_instance import SingleInstance; "
             "guard = SingleInstance(sys.argv[1]); "
             "os._exit(0 if guard.is_primary else 1)", self.name],
            cwd=Path(__file__).resolve().parents[1], timeout=10,
        )
        self.assertEqual(result.returncode, 0)
        with SingleInstance(self.name) as restarted:
            self.assertTrue(restarted.is_primary)


if __name__ == "__main__":
    unittest.main()
