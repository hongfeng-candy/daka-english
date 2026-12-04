import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BASE = os.path.dirname(os.path.abspath(__file__))
PORT = 8098


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE, **kwargs)


if __name__ == "__main__":
    # pythonw 下 stdout/stderr 为 None，先指向空设备，避免请求日志报错
    devnull = open(os.devnull, "w")
    sys.stdout = devnull
    sys.stderr = devnull
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()