"""Cooperative bandwidth pacing for the in-process media adapters."""
import asyncio
import threading
import time


class BandwidthLimiter:
    def __init__(self, kib_per_second=0):
        self.rate = max(0, int(kib_per_second)) * 1024
        self.lock = threading.Lock()
        self.next_slot = 0.0

    def reserve(self, size):
        if not self.rate:
            return 0.0
        with self.lock:
            now = time.monotonic()
            self.next_slot = max(now, self.next_slot) + size / self.rate
            return max(0, self.next_slot - now)

    def wait(self, size, stop_check=None):
        deadline = time.monotonic() + self.reserve(size)
        while time.monotonic() < deadline:
            if stop_check and stop_check():
                return False
            time.sleep(min(0.1, max(0, deadline - time.monotonic())))
        return not (stop_check and stop_check())

    async def wait_async(self, size, stop_check=None):
        deadline = time.monotonic() + self.reserve(size)
        while time.monotonic() < deadline:
            if stop_check and stop_check():
                raise asyncio.CancelledError
            await asyncio.sleep(min(0.1, max(0, deadline - time.monotonic())))


def pace_downloader(downloader, kib_per_second, stop_check=None):
    """Adapt F2's file writer without altering its download/retry implementation."""
    limiter = BandwidthLimiter(kib_per_second)
    if not limiter.rate:
        return
    original = downloader._download_chunks

    class Writer:
        def __init__(self, file):
            self.file = file

        def __getattr__(self, name):
            return getattr(self.file, name)

        async def write(self, chunk):
            await limiter.wait_async(len(chunk), stop_check)
            return await self.file.write(chunk)

    async def chunks(request, file, content_length, task_id):
        return await original(request, Writer(file), content_length, task_id)

    downloader._download_chunks = chunks
