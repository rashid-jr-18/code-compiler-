import base64
import contextlib
import io
import json
import signal
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


class TimeoutError(Exception):
    pass


def _timeout_handler(signum, frame):
    raise TimeoutError("Execution timed out (15s limit)")


def execute_ds_code(code: str, stdin_text: str = "") -> dict:
    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    stdin_buf = io.StringIO(stdin_text or "")
    orig_stdin = sys.stdin
    images: list[str] = []

    def custom_show(*args, **kwargs):
        for fig_num in plt.get_fignums():
            fig = plt.figure(fig_num)
            buf = io.BytesIO()
            fig.savefig(buf, format="png", bbox_inches="tight", dpi=110)
            buf.seek(0)
            b64 = base64.b64encode(buf.read()).decode("utf-8")
            images.append(f"data:image/png;base64,{b64}")
        plt.close("all")

    original_show = plt.show
    plt.show = custom_show
    plt.close("all")

    exec_globals = {"__name__": "__main__"}

    try:
        signal.signal(signal.SIGALRM, _timeout_handler)
        signal.alarm(15)
        sys.stdin = stdin_buf
        with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
            exec(compile(code, "<cell>", "exec"), exec_globals)
    except Exception as exc:
        stderr_buf.write(f"{type(exc).__name__}: {exc}\n")
    finally:
        signal.alarm(0)
        sys.stdin = orig_stdin
        plt.show = original_show
        plt.close("all")

    return {
        "stdout": stdout_buf.getvalue(),
        "stderr": stderr_buf.getvalue(),
        "images": images,
    }


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/execute":
            self.send_response(404)
            self.end_headers()
            return

        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)
        try:
            payload = json.loads(body.decode("utf-8"))
            code = payload.get("code", "")
            stdin_text = payload.get("stdin", "")
            if not isinstance(code, str):
                raise ValueError("code must be a string")
            if not isinstance(stdin_text, str):
                stdin_text = ""
            result = execute_ds_code(code, stdin_text)
            resp = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(resp)
        except Exception as exc:
            resp = json.dumps({"stdout": "", "stderr": str(exc), "images": []}).encode("utf-8")
            self.send_response(400)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(resp)

    def log_message(self, format, *args):
        return


if __name__ == "__main__":
    server = HTTPServer(("0.0.0.0", 5000), Handler)
    print("python-ds runner listening on port 5000")
    server.serve_forever()
