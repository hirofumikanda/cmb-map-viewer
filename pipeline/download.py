"""元FITSを分割して並列に取得する。中断しても、再実行すれば残りだけを取得する。

使い方: python pipeline/download.py planck
"""
import argparse
import shutil
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

from sources import SOURCES, Source

CHUNK = 8 << 20
CONNECTIONS = 6  # 配布元に負荷をかけすぎない範囲
RETRIES = 5


def fetch(url: str, start: int, end: int, dest) -> None:
    """[start, end)を取得する。destは完全に取得できたときだけ作られる。"""
    for attempt in range(RETRIES):
        try:
            req = urllib.request.Request(url, headers={"Range": f"bytes={start}-{end - 1}"})
            with urllib.request.urlopen(req, timeout=60) as res:
                if res.status != 206:
                    raise OSError(f"分割取得に非対応: HTTP {res.status}")
                body = res.read()
            if len(body) != end - start:
                raise OSError(f"途中で切断: {len(body)} / {end - start} バイト")
            tmp = dest.with_suffix(".tmp")
            tmp.write_bytes(body)
            tmp.replace(dest)
            return
        except Exception as e:  # http.client.IncompleteReadなども再試行する
            if attempt == RETRIES - 1:
                raise
            print(f"再試行 {dest.name}: {e}", flush=True)
            time.sleep(2**attempt)


def download(src: Source) -> None:
    dest = src.path
    if dest.exists() and dest.stat().st_size == src.size:
        print(f"取得済み: {dest}")
        return
    parts = dest.with_name(dest.name + ".parts")
    parts.mkdir(parents=True, exist_ok=True)
    chunks = [
        (s, min(s + CHUNK, src.size), parts / f"{s:012d}.bin") for s in range(0, src.size, CHUNK)
    ]
    todo = [c for c in chunks if not c[2].exists()]
    done = len(chunks) - len(todo)
    pool = ThreadPoolExecutor(CONNECTIONS)
    try:
        jobs = [pool.submit(fetch, src.url, *c) for c in todo]
        for job in as_completed(jobs):
            job.result()
            done += 1
            if done % 10 == 0 or done == len(chunks):
                print(f"{done}/{len(chunks)} ({done / len(chunks):.0%})", flush=True)
    finally:
        pool.shutdown(cancel_futures=True)

    joined = dest.with_name(dest.name + ".part")
    with open(joined, "wb") as out:
        for _, _, path in chunks:
            with open(path, "rb") as f:
                shutil.copyfileobj(f, out, 1 << 20)
    if joined.stat().st_size != src.size:
        raise SystemExit(f"サイズ不一致: {joined.stat().st_size} / {src.size} バイト")
    joined.replace(dest)
    shutil.rmtree(parts)
    print(f"完了: {dest}")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("source", choices=SOURCES)
    download(SOURCES[p.parse_args().source])
