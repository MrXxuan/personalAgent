"""Fetch the pinned MLX weights from ModelScope over direct HTTPS, resumably."""
from hashlib import sha256
from pathlib import Path
import concurrent.futures
import json
import subprocess
import time

root = Path.home() / "Library/Application Support/个人助理/Qwen3-TTS-1.7B/model"
manifest = json.loads(Path(__file__).with_name("qwen-manifest.json").read_text())
base = "https://www.modelscope.cn/models/mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit/resolve/master/"

def valid(path, size, expected):
    if not path.is_file() or path.stat().st_size != size:
        return False
    digest = sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(2**20), b""):
            digest.update(block)
    return digest.hexdigest() == expected

def download(name):
    size, digest = manifest[name]
    out = root / name
    out.parent.mkdir(parents=True, exist_ok=True)
    if valid(out, size, digest):
        print("Already verified", name, flush=True)
        return
    temp = out.with_suffix(out.suffix + ".part")
    for attempt in range(4):
        if temp.exists() and temp.stat().st_size >= size:
            break
        cmd = ["/usr/bin/curl", "-q", "--noproxy", "*", "--proto", "=https", "--proto-redir", "=https",
               "-fLsS", "--connect-timeout", "12", "--speed-limit", "8192", "--speed-time", "40",
               "--max-time", "1200", "--max-filesize", str(size), "--continue-at", "-",
               "-w", name+" %{http_code} %{remote_ip} %{size_download} %{speed_download}\\n",
               "-o", str(temp), base+name]
        if subprocess.call(cmd) == 0:
            break
        time.sleep(2 ** attempt)
    if not valid(temp, size, digest):
        raise RuntimeError(f"Download or SHA-256 check failed: {name}")
    temp.replace(out)
    print("Verified", name, size, flush=True)

if __name__ == '__main__':
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(download, sorted(manifest, key=lambda k: -manifest[k][0])))
    print("All verified:", sum(x[0] for x in manifest.values()), "bytes")
