#!/bin/bash
# macOS 双击启动：开启本地静态服务器并打开浏览器（仅本机 127.0.0.1）
cd "$(dirname "$0")" || exit 1
if command -v python3 >/dev/null 2>&1; then
  exec python3 server.py "$@"
elif command -v python >/dev/null 2>&1; then
  exec python server.py "$@"
else
  echo "未找到 Python 3。可直接双击打开 index.html（同样可离线运行）。"
  read -r -p "按回车退出…" _
fi
