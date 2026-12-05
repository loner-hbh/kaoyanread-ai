"""Exercise the installed workbench on an isolated Windows CI runner."""
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import tempfile
import time
from urllib.error import URLError
from urllib.request import Request, urlopen

URL = "http://127.0.0.1:43818"


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def request(path, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    with urlopen(Request(URL + path, data=data, headers={"Content-Type": "application/json"}), timeout=10) as r:
        return r.read()


def verify_launcher(app):
    import tkinter as tk
    from unittest.mock import patch

    module = runpy.run_path(str(app / "desktop.pyw"))
    root = tk.Tk()
    root.withdraw()
    launcher = module["Workbench"](root)

    def wait_until(predicate):
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            root.update()
            if predicate():
                return
            time.sleep(0.1)
        raise TimeoutError(launcher.status.get())

    try:
        wait_until(lambda: launcher.ready)
        with patch("webbrowser.open") as browser:
            launcher.read()
            browser.assert_called_once_with(URL)
        launcher.save()
        wait_until(lambda: launcher.ready)
        source = str(app / "data/editions/2026-12-05.json")
        with patch("tkinter.filedialog.askopenfilename", return_value=source), patch(
                "tkinter.messagebox.askyesno", return_value=False) as confirm:
            launcher.import_file()
            confirm.assert_called_once()
        check(len(json.loads(request("/api/editions"))) == 2, "Launcher lost edition history.")
    finally:
        launcher.close()


def main():
    installer = Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        app = root / "installed"
        profile = root / "reader"
        profile.mkdir()
        install = [str(installer), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", f"/DIR={app}"]
        try:
            for attempt in range(2):
                subprocess.run(install, check=True)
                env = {**os.environ, "LOCALAPPDATA": str(profile),
                       "PATH": str(Path(os.environ["SystemRoot"]) / "System32")}
                for name in ("PYTHONHOME", "PYTHONPATH", "GEMINI_API_KEY", "ACCESS_PASSCODE"):
                    env.pop(name, None)
                python = str(app / "runtime/python.exe")
                subprocess.run([python, "-c", "import tkinter, google.genai, openai; "
                                "w=tkinter.Tk(); w.update(); w.destroy()"], env=env, check=True)
                with subprocess.Popen([python, str(app / "desktop.pyw"), "--serve"], cwd=root, env=env,
                                      stdin=subprocess.PIPE) as server:
                    try:
                        for _ in range(90):
                            check(server.poll() is None, "Installed service exited early.")
                            try:
                                health = json.loads(request("/api/health"))
                                check(health["mode"] == "local_fastapi", "Expected full local API.")
                                break
                            except URLError:
                                time.sleep(0.5)
                        else:
                            raise TimeoutError("Installed service failed to start.")
                        html = request("/").decode()
                        asset = re.search(r'src="(/assets/[^"]+\.js)"', html).group(1)
                        check(len(request(asset)) > 1000, "Frontend bundle missing.")
                        rows = json.loads(request("/api/editions"))
                        check(len(rows) == attempt + 1, "Edition count incorrect after install or upgrade.")
                        if attempt == 0:
                            seed = json.loads((app / "data/editions/2026-12-05.json").read_text(encoding="utf-8"))
                            seed["edition_date"] = "2026-12-06"
                            seed["articles"][0]["source_url"] = "https://example.org/verification"
                            edition = json.loads(request("/api/editions/import", seed))
                            check(edition["article_count"] == 1, "Second edition missing.")
                    finally:
                        server.stdin.close()
                        server.wait(timeout=30)
                    check(server.returncode == 0, "Unexpected service exit.")
            subprocess.run([python, str(Path(__file__).resolve()), "--launcher", str(app)],
                           cwd=root, env=env, timeout=130, check=True)
        finally:
            uninstaller = app / "unins000.exe"
            if uninstaller.exists():
                subprocess.run([str(uninstaller), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], check=True)
        check((profile / "KaoyanRead/data/kaoyan_read.db").exists(), "Uninstall removed user data.")
        print("Installed runtime, frontend, seed, import, upgrade and user-data retention OK.")


if __name__ == "__main__":
    if sys.argv[1] == "--launcher":
        verify_launcher(Path(sys.argv[2]))
    else:
        main()
