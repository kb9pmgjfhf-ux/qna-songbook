"""Local test server for the QNA app.

Run from the project folder:
    python3 tools/server.py

Serves only the app/ folder (songs and sheets stay private) and tells the
browser not to cache, so changes show up after a simple reload.
"""
import functools
import http.server
import os
import socket

PORT = 8000
APP_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'app')


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, fmt, *args):
        pass  # keep the terminal quiet


def lan_address():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(('10.255.255.255', 1))  # no packet is sent; just picks the active network
            return s.getsockname()[0]
    except OSError:
        return None


if __name__ == '__main__':
    handler = functools.partial(NoCacheHandler, directory=APP_DIR)
    server = http.server.ThreadingHTTPServer(('0.0.0.0', PORT), handler)
    ip = lan_address()
    print('QNA Songbook läuft.')
    print(f'  Am Mac:   http://localhost:{PORT}')
    if ip:
        print(f'  Am iPad:  http://{ip}:{PORT}   (gleiches WLAN)')
    print('Beenden mit ctrl + C')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
