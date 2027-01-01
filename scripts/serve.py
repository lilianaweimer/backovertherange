"""Build the site, serve it locally, and rebuild whenever a source file changes.

    python3 scripts/serve.py            # http://localhost:8000
    python3 scripts/serve.py 8080       # another port
"""

import functools
import http.server
import subprocess
import sys
import threading
import time

from paths import CONTENT, DATA, DIST, ROOT, SITE

BUILD_SCRIPT = ROOT / "scripts" / "build.py"
WATCHED = [DATA, CONTENT, SITE, BUILD_SCRIPT, ROOT / "scripts" / "paths.py"]
SECONDS_BETWEEN_CHECKS = 1.0


def snapshot():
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
    result = subprocess.run([sys.executable, str(BUILD_SCRIPT)], cwd=ROOT)
    time_now = time.strftime("%H:%M:%S")
    if result.returncode == 0:
        print(f"[{time_now}] Built. Reload the browser.\n", flush=True)
    else:
        print(f"[{time_now}] Build failed; the previous build is still being served.\n", flush=True)
    return result.returncode == 0


def watch_and_rebuild(previous):
    while True:
        time.sleep(SECONDS_BETWEEN_CHECKS)
        current = snapshot()
        if current != previous:
            changed = [
                path for path in set(current) | set(previous) if previous.get(path) != current.get(path)
            ]
            names = ", ".join(str(path.relative_to(ROOT)) for path in sorted(changed)[:3])
            extra = f" and {len(changed) - 3} more" if len(changed) > 3 else ""
            print(f"Changed: {names}{extra}", flush=True)
            time.sleep(0.3)  # let the editor finish writing
            # Taken before building, so a file saved during the build triggers another one.
            previous = snapshot()
            build()


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    baseline = snapshot()  # taken before the first build, for the same reason as in watch_and_rebuild
    if not build():
        print("Fix the problems above; serving will start once a build succeeds.", flush=True)
        while not build():
            time.sleep(SECONDS_BETWEEN_CHECKS * 3)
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
