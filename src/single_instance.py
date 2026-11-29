"""Windows process guard with queued activation for an existing desktop window."""

import ctypes
from ctypes import wintypes
import logging
import threading
from collections.abc import Callable


class SingleInstance:
    def __init__(self, name: str):
        self._kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        signatures = {
            "CreateMutexW": ([ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR], wintypes.HANDLE),
            "CreateEventW": ([ctypes.c_void_p, wintypes.BOOL, wintypes.BOOL, wintypes.LPCWSTR], wintypes.HANDLE),
            "SetEvent": ([wintypes.HANDLE], wintypes.BOOL),
            "CloseHandle": ([wintypes.HANDLE], wintypes.BOOL),
            "WaitForSingleObject": ([wintypes.HANDLE, wintypes.DWORD], wintypes.DWORD),
        }
        for function, (arguments, result) in signatures.items():
            api = getattr(self._kernel, function)
            api.argtypes = arguments
            api.restype = result
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._mutex = None
        # Create the auto-reset event first so even simultaneous launches can
        # signal the winner before it has finished starting its UI.
        self._event = self._kernel.CreateEventW(None, False, False, f"Local\\{name}.activate")
        if not self._event:
            raise ctypes.WinError(ctypes.get_last_error())
        self._mutex = self._kernel.CreateMutexW(None, False, f"Local\\{name}.instance")
        error = ctypes.get_last_error()
        if not self._mutex:
            self.close()
            raise ctypes.WinError(error)
        self.is_primary = error != 183  # ERROR_ALREADY_EXISTS
        if not self.is_primary and not self._kernel.SetEvent(self._event):
            error = ctypes.get_last_error()
            self.close()
            raise ctypes.WinError(error)

    def start_listener(self, activate: Callable[[], None]) -> None:
        """Begin handling activation only once the native window is ready."""
        if not self.is_primary or self._thread is not None:
            return

        def listen():
            while not self._stop.is_set():
                result = self._kernel.WaitForSingleObject(self._event, 200)
                if result == 0 and not self._stop.is_set():
                    try:
                        activate()
                    except Exception:
                        logging.exception("Could not activate the Archiver window")
                elif result == 0xFFFFFFFF:  # WAIT_FAILED
                    return

        self._thread = threading.Thread(target=listen, daemon=True)
        self._thread.start()

    def close(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join()
            self._thread = None
        for attribute in ("_mutex", "_event"):
            handle = getattr(self, attribute)
            if handle:
                self._kernel.CloseHandle(handle)
                setattr(self, attribute, None)

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        self.close()
