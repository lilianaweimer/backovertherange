"""Build the site, serve it locally, and rebuild whenever a source file changes.

    python3 scripts/serve.py            # http://localhost:8000
    python3 scripts/serve.py 8080       # another port

Watches data/, content/, site/ and scripts/build.py. After a rebuild, reload the
browser (a hard reload if the page looks stale). Stop with Ctrl-C.
"""

import functools
import http.server
import subprocess
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
WATCHED = [ROOT / "data", ROOT / "content", ROOT / "site", ROOT / "scripts" / "build.py"]
POLL_SECONDS = 1.0


def snapshot():
    """Modification time of every watched file, so a change anywhere is noticed."""
    seen = {}
    for watched in WATCHED:
        files = [watched] if watched.is_file() else watched.rglob("*")
        for file in files:
            if file.is_file() and ".DS_Store" not in file.name:
                try:
                    seen[file] = file.stat().st_mtime_ns
                except OSError:
                    pass  # the file vanished between listing and stat
    return seen


def build():
    result = subprocess.run([sys.executable, str(ROOT / "scripts" / "build.py")], cwd=ROOT)
    stamp = time.strftime("%H:%M:%S")
    if result.returncode == 0:
        print(f"[{stamp}] Built. Reload the browser.\n", flush=True)
    else:
        print(f"[{stamp}] Build failed; the previous build is still being served.\n", flush=True)
    return result.returncode == 0


def watch_and_rebuild(previous):
    """'previous' is the snapshot taken before the first build, for the same reason as below."""
    while True:
        time.sleep(POLL_SECONDS)
        current = snapshot()
        if current != previous:
            changed = [
                path for path in set(current) | set(previous) if previous.get(path) != current.get(path)
            ]
            names = ", ".join(str(path.relative_to(ROOT)) for path in sorted(changed)[:3])
            extra = f" and {len(changed) - 3} more" if len(changed) > 3 else ""
            print(f"Changed: {names}{extra}", flush=True)
            time.sleep(0.3)  # let the editor finish writing
            # Compare against what was seen *before* building, so a file saved while the
            # build was running still counts as changed and triggers the next rebuild.
            previous = snapshot()
            build()


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    """Serves dist/ without logging every request, and tells browsers not to cache."""

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    baseline = snapshot()
    if not build():
        print("Fix the problems above; serving will start once a build succeeds.", flush=True)
        while not build():
            time.sleep(POLL_SECONDS * 3)
    handler = functools.partial(QuietHandler, directory=str(DIST))
    server = http.server.ThreadingHTTPServer(("", port), handler)
    threading.Thread(target=watch_and_rebuild, args=(baseline,), daemon=True).start()
    print(f"Serving at http://localhost:{port}  (Ctrl-C to stop)\n", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
