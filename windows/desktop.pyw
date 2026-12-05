"""Windows launcher for the local FastAPI workbench."""
import ctypes
import json
import os
from datetime import date
from pathlib import Path
from queue import Empty, Queue
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk
from urllib.request import urlopen
import webbrowser

ROOT = Path(__file__).resolve().parent
HOME = Path(os.environ["LOCALAPPDATA"]) / "KaoyanRead"
URL = "http://127.0.0.1:43818"
os.environ["KAOYANREAD_HOME"] = str(HOME)


def serve():
    import uvicorn
    from fastapi.responses import JSONResponse
    from fastapi.staticfiles import StaticFiles
    from starlette.middleware.trustedhost import TrustedHostMiddleware
    from app.demo import main as seed
    from app.main import app

    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        listener.bind(("127.0.0.1", 43818))
        seed(ROOT / "data/editions/2026-12-05.json")
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1"])

        @app.middleware("http")
        async def same_origin(request, call_next):
            origin = request.headers.get("origin")
            if origin and origin != URL:
                return JSONResponse({"detail": "Origin denied"}, status_code=403)
            return await call_next(request)

        app.mount("/", StaticFiles(directory=ROOT / "site", html=True))
        server = uvicorn.Server(uvicorn.Config(app, log_config=None, access_log=False))

        def watch_launcher():
            sys.stdin.buffer.read(1)
            server.should_exit = True

        threading.Thread(target=watch_launcher, daemon=True).start()
        server.run(sockets=[listener])


def install_dictionary():
    from scripts import init_dictionary as builder

    dest = HOME / "data/dict.db"
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        raise ValueError("此工作台已有词库。")
    raw = builder.download_bytes(builder.ECDICT_MINI_URLS, timeout=30)
    if not raw:
        raise ValueError("词库下载失败，请稍后重试。")
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        db = Path(tmp) / "dict.db"
        conn = sqlite3.connect(db)
        try:
            builder.create_schema(conn)
            if not builder.import_ecdict_csv_bytes(conn, raw):
                raise ValueError("下载内容缺少词条。")
            conn.commit()
        finally:
            conn.close()
        db.rename(dest)


class Workbench:
    def __init__(self, window):
        from dotenv import dotenv_values

        self.window = window
        self.process = None
        self.events = Queue()
        self.busy = False
        self.ready = False
        self.config = HOME / ".env"
        saved = dotenv_values(self.config)
        self.key = tk.StringVar(value=saved.get("GEMINI_API_KEY") or "")
        self.schedule = tk.BooleanVar(value=saved.get("SCHEDULER_ENABLED") == "true")
        self.status = tk.StringVar(value="正在启动本机工作台…")
        window.title("KaoyanRead AI · 完整工作台")
        frame = ttk.Frame(window, padding=20)
        frame.pack(fill="both", expand=True)
        ttk.Label(frame, text="我的精读工作台", font=("Microsoft YaHei UI", 16)).pack(anchor="w")
        ttk.Label(frame, text="首次内置一篇原创样刊。可继续导入期刊，或配置自己的 AI。").pack(anchor="w", pady=8)
        row = ttk.Frame(frame)
        row.pack(anchor="w")
        for title, action in [("开始阅读", self.read), ("导入期刊 JSON", self.import_file),
                               ("下载基础词库", lambda: self.task(install_dictionary, "基础词库已安装"))]:
            ttk.Button(row, text=title, command=action).pack(side="left", padx=2)
        ttk.Label(frame, text="可选 · Gemini API Key（保存在本机当前用户目录）").pack(anchor="w", pady=(18, 4))
        ttk.Entry(frame, textvariable=self.key, show="*", width=52).pack(fill="x")
        ttk.Checkbutton(frame, text="工作台运行时，每天 06:30 自动出刊", variable=self.schedule).pack(anchor="w")
        row = ttk.Frame(frame)
        row.pack(anchor="w")
        ttk.Button(row, text="测试连接", command=self.test_key).pack(side="left")
        ttk.Button(row, text="保存并重启工作台", command=self.save).pack(side="left", padx=4)
        ttk.Button(row, text="打开数据目录", command=lambda: os.startfile(HOME)).pack(side="left")
        ttk.Label(frame, textvariable=self.status, wraplength=430).pack(anchor="w", pady=(14, 0))
        window.protocol("WM_DELETE_WINDOW", self.close)
        self.start()
        window.after(150, self.poll)

    def start(self):
        self.ready = False
        with (HOME / "startup.log").open("w", encoding="utf-8") as log:
            self.process = subprocess.Popen(
                [str(ROOT / "runtime/python.exe"), str(Path(__file__)), "--serve"],
                cwd=HOME, stdin=subprocess.PIPE, stdout=log, stderr=log,
                creationflags=subprocess.CREATE_NO_WINDOW, env={**os.environ, "PYTHONIOENCODING": "utf-8"})

    def poll(self):
        if self.process and self.process.poll() is not None:
            self.status.set("启动已停止。请检查端口 43818 是否被占用，或打开数据目录查看 startup.log。")
            self.process = None
            self.ready = False
        elif self.process and not self.ready:
            try:
                with urlopen(URL + "/api/health", timeout=0.15) as response:
                    self.ready = json.load(response).get("mode") == "local_fastapi"
            except OSError:
                pass
            if self.ready:
                self.status.set("已就绪。点「开始阅读」，阅读期间请保持此窗口开启。")
        try:
            self.status.set(self.events.get_nowait())
            self.busy = False
        except Empty:
            pass
        self.window.after(300 if not self.ready else 800, self.poll)

    def task(self, fn, success):
        if self.busy:
            return
        self.busy = True
        self.status.set("正在处理…")

        def worker():
            try:
                fn()
                self.events.put(success)
            except Exception as exc:
                self.events.put(f"操作失败：{exc}")
        threading.Thread(target=worker, daemon=True).start()

    def read(self):
        if self.ready:
            webbrowser.open(URL)

    def import_file(self):
        import httpx
        if not self.ready or self.busy:
            return
        file = filedialog.askopenfilename(filetypes=[("期刊 JSON", "*.json")])
        if not file:
            return

        try:
            payload = json.loads(Path(file).read_text(encoding="utf-8-sig"))
            day = date.fromisoformat(payload["edition_date"]).isoformat()
            existing = httpx.get(f"{URL}/api/editions/{day}", trust_env=False, timeout=3)
            if existing.is_success and not messagebox.askyesno(
                    "替换已有期刊", f"{day} 已有一期。继续导入会替换该期文章和阅读状态。继续吗？"):
                return
            if existing.status_code != 404:
                existing.raise_for_status()
        except (ValueError, KeyError, TypeError, OSError, httpx.HTTPError) as exc:
            self.status.set(f"无法导入期刊：{exc}")
            return

        def upload():
            response = httpx.post(URL + "/api/editions/import", json=payload, timeout=60, trust_env=False)
            response.raise_for_status()
        self.task(upload, "期刊已导入。刷新阅读页面即可切换期次。")

    def test_key(self):
        key = self.key.get().strip()
        if not key:
            self.status.set("请先填写自己的 Gemini API Key。")
            return

        def test():
            import httpx
            from app.config import Settings
            model = Settings().gemini_model
            response = httpx.get("https://generativelanguage.googleapis.com/v1beta/models/" + model,
                                 headers={"x-goog-api-key": key}, timeout=15)
            if not response.is_success:
                raise ValueError(f"Gemini 返回 HTTP {response.status_code}。请核对密钥、模型访问权限和网络。")
        self.task(test, "已连接 Gemini，可访问当前模型。")

    def save(self):
        if self.busy:
            return
        key = self.key.get().strip()
        if key and not all(c.isascii() and (c.isalnum() or c in "_-") for c in key):
            self.status.set("请检查密钥中是否含有空格或多余字符。")
            return
        if self.schedule.get() and not key:
            self.status.set("自动出刊需要先配置 Gemini 密钥。")
            return
        tmp = self.config.with_suffix(".tmp")
        tmp.write_text(f"LLM_PROVIDER={'gemini' if key else 'antigravity'}\nGEMINI_API_KEY={key}\n"
                       f"SCHEDULER_ENABLED={str(self.schedule.get()).lower()}\n", encoding="utf-8")
        tmp.replace(self.config)
        self.stop()
        self.status.set("已保存，正在重新启动…")
        self.start()

    def stop(self):
        if self.process:
            self.process.stdin.close()
            try:
                self.process.wait(timeout=12)
            except subprocess.TimeoutExpired:
                self.process.terminate()
                self.process.wait()
            self.process = None

    def close(self):
        self.stop()
        self.window.destroy()


if __name__ == "__main__":
    HOME.mkdir(parents=True, exist_ok=True)
    if "--serve" in sys.argv:
        serve()
    else:
        window = tk.Tk()
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.CreateMutexW.restype = ctypes.c_void_p
        mutex = kernel.CreateMutexW(None, False, "KaoyanReadWorkbenchDesktop")
        if ctypes.get_last_error() == 183:
            messagebox.showinfo("KaoyanRead AI", "工作台已经打开，请切换到已有窗口。")
        else:
            Workbench(window)
            window.mainloop()
