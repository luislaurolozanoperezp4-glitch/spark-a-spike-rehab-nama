"""Run the SRS app on this computer with a simulated robot (no hardware).

    python tools/simulator/serve.py        ->  http://localhost:8000

Serves ../../app unchanged and adds the simulator only to the page it sends,
so the published app (Vercel / robot) never contains it. Ctrl+C to stop.
"""
import http.server
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.normpath(os.path.join(HERE, "..", "..", "app"))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
TAG = b'<script src="/__sim/inject.js"></script>\n'


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=APP, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = self.path.split("?")[0].split("#")[0]
        if path.startswith("/__sim/"):
            name = os.path.basename(path)
            return self._send(os.path.join(HERE, name), "text/javascript")
        if path == "/sw.js":  # no offline cache while simulating
            body = b"self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',()=>self.registration.unregister());"
            return self._raw(body, "text/javascript")
        if path in ("/", "/index.html"):
            with open(os.path.join(APP, "index.html"), "rb") as f:
                html = f.read()
            html = html.replace(b"<head>", b"<head>\n" + TAG, 1)
            return self._raw(html, "text/html; charset=utf-8")
        return super().do_GET()

    def _send(self, file, ctype):
        if not os.path.isfile(file):
            return self.send_error(404)
        with open(file, "rb") as f:
            self._raw(f.read(), ctype)

    def _raw(self, body, ctype):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    print(f"SRS simulator: http://localhost:{PORT}  (Ctrl+C to stop)")
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
