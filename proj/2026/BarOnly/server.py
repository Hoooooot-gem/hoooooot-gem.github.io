#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""地下清吧 · 本地单机版静态服务器。

只监听 127.0.0.1，不访问外网。直接双击 index.html 也能离线运行；
需要 http:// 环境（例如想让 4d9veb3qft22.html 入口页自动跳转）时使用本脚本。
"""
import argparse
import http.server
import os
import socket
import sys
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))

MIME = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".avif": "image/avif",
    ".svg": "image/svg+xml",
    ".bin": "application/octet-stream",
    ".dat": "application/octet-stream",
    ".wasm": "application/wasm",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def guess_type(self, path):
        ext = os.path.splitext(path)[1].lower()
        return MIME.get(ext) or super().guess_type(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, fmt, *args):
        if os.environ.get("BAR_VERBOSE"):
            super().log_message(fmt, *args)


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def pick_port(host, start, tries=20):
    for port in range(start, start + tries):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((host, port))
                return port
            except OSError:
                continue
    raise SystemExit("找不到可用端口，请用 --port 指定。")


def main():
    ap = argparse.ArgumentParser(description="地下清吧 · 本地单机版")
    ap.add_argument("--port", type=int, default=8765, help="起始端口，默认 8765（被占用时自动 +1）")
    ap.add_argument("--host", default="127.0.0.1", help="监听地址，默认仅本机")
    ap.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    args = ap.parse_args()

    for need in ("index.html", os.path.join("assets", "b64")):
        if not os.path.exists(os.path.join(ROOT, need)):
            raise SystemExit("缺少文件：%s（请确认整个文件夹被完整复制）" % need)

    port = pick_port(args.host, args.port)
    url = "http://%s:%d/index.html" % (args.host, port)
    httpd = Server((args.host, port), Handler)
    print("地下清吧 · 本地单机版已启动：%s" % url)
    print("按 Ctrl+C 停止。")
    if not args.no_open:
        try:
            webbrowser.open(url)
        except Exception:
            pass
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止。")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
