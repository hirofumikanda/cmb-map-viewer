import http.server
import re
import threading

import pytest

import download as dl
import sources
from sources import Source

BODY = bytes(range(256)) * 100


@pytest.fixture
def server():
    requests = []

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            a, b = map(int, re.match(r"bytes=(\d+)-(\d+)", self.headers["Range"]).groups())
            requests.append(a)
            body = BODY[a : b + 1]
            self.send_response(206)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            # 最初の1回だけ途中で切断し、再試行を確認する
            self.wfile.write(body[: len(body) // 2] if len(requests) == 1 else body)

        def log_message(self, *a):
            pass

    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{s.server_port}/map.fits", requests
    s.shutdown()


def test_retry_and_resume(server, tmp_path, monkeypatch):
    url, requests = server
    monkeypatch.setattr(sources, "DATA_DIR", tmp_path)
    monkeypatch.setattr(dl, "CHUNK", 1000)
    monkeypatch.setattr(dl.time, "sleep", lambda s: None)
    src = Source("t", "t", url, len(BODY), "", 1, 1)
    parts = tmp_path / "t" / "map.fits.parts"
    parts.mkdir(parents=True)
    (parts / f"{3000:012d}.bin").write_bytes(BODY[3000:4000])  # 前回取得済みの断片
    dl.download(src)
    assert src.path.read_bytes() == BODY
    assert 3000 not in requests
    assert not parts.exists()
