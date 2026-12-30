#!/bin/bash
# Reinstall the same local voice runtime on an Apple Silicon Mac with uv + Python 3.12.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "$(uname -sm)" != "Darwin arm64" ]; then
    echo "本安装脚本适用于 Apple 芯片 Mac。" >&2
    exit 1
fi
umask 077
root="$HOME/Library/Application Support/个人助理/Qwen3-TTS-1.7B"
export PATH="$HOME/.local/bin:$PATH"
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
export NO_PROXY='*' no_proxy='*'
export UV_NO_CONFIG=1 UV_PYTHON_DOWNLOADS=never UV_NO_CACHE=1 UV_HTTP_TIMEOUT=90
export UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple
command -v uv >/dev/null
python="$(command -v python3.12)"
if [ ! -x "$root/venv/bin/python" ]; then
    uv venv --python "$python" "$root/venv"
fi
uv pip install --python "$root/venv/bin/python" --only-binary=:all: -r scripts/qwen-requirements.txt
"$python" -I -B scripts/download-qwen.py
echo "语音环境已就绪。重新打开个人助理，按 ⌘3 试听。"
