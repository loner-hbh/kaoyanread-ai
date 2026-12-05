"""Build from a clean x64 Windows checkout with stock python.org Python 3.12 + Tk."""
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "release"


def main():
    if sys.version_info[:2] != (3, 12) or struct.calcsize("P") != 8 or os.name != "nt":
        raise SystemExit("Use Windows x64 Python 3.12.")
    compiler = shutil.which("ISCC") or next((str(p) for p in (
        Path(os.environ["LOCALAPPDATA"]) / "Programs/Inno Setup 6/ISCC.exe",
        Path(os.environ["ProgramFiles(x86)"]) / "Inno Setup 6/ISCC.exe",
    ) if p.exists()), None)
    if not compiler:
        raise SystemExit("Install Inno Setup 6.")
    subprocess.run(["npm.cmd", "run", "build"], cwd=ROOT / "frontend", check=True)
    OUTPUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="kaoyan-build-") as temporary:
        stage = Path(temporary)
        runtime = stage / "runtime"
        base = Path(sys.base_prefix)
        runtime.mkdir()
        for name in ("python.exe", "pythonw.exe", "python312.dll", "python3.dll", "LICENSE.txt"):
            shutil.copy2(base / name, runtime)
        for file in base.glob("vcruntime*.dll"):
            shutil.copy2(file, runtime)
        for name in ("DLLs", "Lib", "tcl"):
            shutil.copytree(base / name, runtime / name, ignore=shutil.ignore_patterns(
                "site-packages", "__pycache__", "*.pyc", "test", "tests", "idlelib", "ensurepip"))
        deps = runtime / "Lib/site-packages"
        subprocess.run([sys.executable, "-m", "pip", "install", "--ignore-installed", "--no-compile",
                        "--target", str(deps), "-r", str(ROOT / "backend/requirements.txt")], check=True)
        (runtime / "python312._pth").write_text(
            "Lib\nDLLs\nLib/site-packages\n..\nimport site\n", encoding="ascii")
        # Copy only tracked application sources and the original seed from Git.
        for name in subprocess.check_output(["git", "ls-files", "backend/app", "backend/scripts",
                "LICENSE", "THIRD_PARTY_NOTICES.md", "data/editions/2026-12-05.json"], cwd=ROOT,
                text=True).splitlines():
            dest = stage / name.removeprefix("backend/")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(subprocess.check_output(["git", "show", f"HEAD:{name}"], cwd=ROOT))
        shutil.copy2(ROOT / "windows/desktop.pyw", stage)
        shutil.copytree(ROOT / "frontend/dist", stage / "site", ignore=shutil.ignore_patterns(
            "static-editions", "demo-audio", ".env*", "_headers"))
        subprocess.run([compiler, f"/DStage={stage}", f"/O{OUTPUT}", str(ROOT / "windows/setup.iss")],
                       check=True)


if __name__ == "__main__":
    main()
