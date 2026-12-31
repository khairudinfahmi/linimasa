#!/usr/bin/env python3
"""Local-only static HTTP server for the Linimasa 2026 9:16 Recap Studio.

Strictly binds to 127.0.0.1, serves only an explicit allowlist of files,
never exposes raw Linimasa.json, and attaches strict security headers.
"""

from __future__ import annotations

import argparse
import errno
import http.server
import os
import sys
import urllib.parse

WORKSPACE_ROOT = os.path.realpath(os.path.dirname(os.path.abspath(__file__)))
APP_DIR = os.path.realpath(os.path.join(WORKSPACE_ROOT, "app"))
DATA_FILE = os.path.realpath(os.path.join(WORKSPACE_ROOT, "data", "timeline-2026.json"))

STATIC_ALLOWLIST: dict[str, tuple[str, str, str]] = {
    "/": ("index.html", "text/html; charset=utf-8", "no-cache"),
    "/index.html": ("index.html", "text/html; charset=utf-8", "no-cache"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8", "no-cache"),
    "/parser.js": ("parser.js", "application/javascript; charset=utf-8", "no-cache"),
    "/renderer.js": ("renderer.js", "application/javascript; charset=utf-8", "no-cache"),
    "/mp4-encoder.js": ("mp4-encoder.js", "application/javascript; charset=utf-8", "no-cache"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8", "no-cache"),
}

DATA_ROUTE = "/data/timeline-2026.json"

CSP_HEADER = (
    "default-src 'none'; "
    "script-src 'self'; "
    "style-src 'self'; "
    "img-src 'self' https://server.arcgisonline.com blob: data:; "
    "connect-src 'self' blob:; "
    "media-src 'self' blob:; "
    "font-src 'self'; "
    "object-src 'none'; "
    "base-uri 'none'; "
    "frame-ancestors 'none';"
)


def _is_within(path: str, directory: str) -> bool:
    return os.path.realpath(path).startswith(os.path.realpath(directory) + os.sep)


class StudioHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "LinimasaStudio/1.0"
    sys_version = ""

    def log_message(self, fmt: str, *args: object) -> None:
        # Log only request summary without query strings or sensitive payloads.
        sys.stderr.write(f"[studio] {fmt % args}\n")

    def _send_security_headers(self, cache_control: str = "no-store") -> None:
        self.send_header("Content-Security-Policy", CSP_HEADER)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Permissions-Policy",
            "camera=(), microphone=(), geolocation=(), payment=()",
        )
        self.send_header("Cache-Control", cache_control)

    def _send_bytes(
        self,
        status: int,
        body: bytes,
        content_type: str,
        cache_control: str = "no-store",
        head_only: bool = False,
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        try:
            self.send_response(status)
            self._send_security_headers(cache_control=cache_control)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Connection", "close")
            if extra_headers:
                for key, val in extra_headers.items():
                    self.send_header(key, val)
            self.end_headers()
            if not head_only and body:
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def _reject_method(self) -> None:
        self._send_bytes(
            405,
            b"Method Not Allowed\n",
            "text/plain; charset=utf-8",
            cache_control="no-store",
            extra_headers={"Allow": "GET, HEAD"},
        )

    def _handle_read(self, head_only: bool) -> None:
        raw_path = self.path
        lower_raw = raw_path.lower()
        if (
            "\x00" in raw_path
            or "\\" in raw_path
            or ".." in raw_path
            or "%2e" in lower_raw
            or "%2f" in lower_raw
            or "%5c" in lower_raw
        ):
            self._send_bytes(404, b"Not Found\n", "text/plain; charset=utf-8", head_only=head_only)
            return

        parsed_path = urllib.parse.urlsplit(raw_path).path

        if parsed_path == DATA_ROUTE:
            if not _is_within(DATA_FILE, WORKSPACE_ROOT) or not os.path.isfile(DATA_FILE):
                self._send_bytes(
                    404,
                    b"Filtered timeline data not found. Run scripts/filter_timeline.py first.\n",
                    "text/plain; charset=utf-8",
                    head_only=head_only,
                )
                return
            with open(DATA_FILE, "rb") as fh:
                payload = fh.read()
            self._send_bytes(
                200,
                payload,
                "application/json; charset=utf-8",
                cache_control="no-store",
                head_only=head_only,
            )
            return

        route_info = STATIC_ALLOWLIST.get(parsed_path)
        if route_info is None:
            self._send_bytes(404, b"Not Found\n", "text/plain; charset=utf-8", head_only=head_only)
            return

        filename, content_type, cache_control = route_info
        target_path = os.path.realpath(os.path.join(APP_DIR, filename))
        if not _is_within(target_path, APP_DIR) or not os.path.isfile(target_path):
            self._send_bytes(404, b"Not Found\n", "text/plain; charset=utf-8", head_only=head_only)
            return

        with open(target_path, "rb") as fh:
            payload = fh.read()
        self._send_bytes(
            200,
            payload,
            content_type,
            cache_control=cache_control,
            head_only=head_only,
        )

    def do_GET(self) -> None:
        self._handle_read(head_only=False)

    def do_HEAD(self) -> None:
        self._handle_read(head_only=True)

    def do_POST(self) -> None:
        self._reject_method()

    def do_PUT(self) -> None:
        self._reject_method()

    def do_DELETE(self) -> None:
        self._reject_method()

    def do_PATCH(self) -> None:
        self._reject_method()

    def do_OPTIONS(self) -> None:
        self._reject_method()

    def do_TRACE(self) -> None:
        self._reject_method()


def bind_server(preferred_port: int, max_attempts: int = 20) -> tuple[http.server.ThreadingHTTPServer, int]:
    host = "127.0.0.1"
    for offset in range(max_attempts):
        port = preferred_port + offset
        try:
            httpd = http.server.ThreadingHTTPServer((host, port), StudioHandler)
            httpd.daemon_threads = True
            return (httpd, port)
        except OSError as exc:
            if exc.errno in (errno.EADDRINUSE, 10048):
                continue
            raise
    raise RuntimeError(f"Could not bind a free port on {host} starting at {preferred_port}.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Run local Linimasa 2026 Studio server on 127.0.0.1.")
    parser.add_argument("--port", type=int, default=8765, help="Preferred TCP port (default: 8765)")
    args = parser.parse_args()

    if not (1024 <= args.port <= 65500):
        print("Error: --port must be between 1024 and 65500.", file=sys.stderr)
        return 2

    httpd, actual_port = bind_server(args.port)
    print(f"Linimasa 2026 Studio listening on http://127.0.0.1:{actual_port}/", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...", flush=True)
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
