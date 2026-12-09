"""Copy the web app (../app) into data/www as gzipped files for LittleFS.

Runs automatically as a PlatformIO pre-script (only for the filesystem
targets: buildfs / uploadfs), and can also be run by hand:

    python tools/build_data.py

ESPAsyncWebServer serves "file.js.gz" for a request to "file.js" with
Content-Encoding: gzip, so only the .gz files are stored (saves ~70 % of the
flash, leaving more room for session logs).
"""
import gzip
import os
import shutil
import sys

def project_dir():
    """firmware/ folder when run by hand (this file lives in firmware/tools)."""
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


# Hosting-only files the robot does not need.
SKIP = {"vercel.json"}


def build(firmware_dir):
    app_dir = os.path.normpath(os.path.join(firmware_dir, "..", "app"))
    out_dir = os.path.join(firmware_dir, "data", "www")
    if not os.path.isdir(app_dir):
        print("build_data: app folder not found:", app_dir)
        return 1
    if os.path.isdir(out_dir):
        shutil.rmtree(out_dir)
    total_raw = total_gz = 0
    for root, _dirs, files in os.walk(app_dir):
        for name in files:
            if name in SKIP:
                continue
            src = os.path.join(root, name)
            rel = os.path.relpath(src, app_dir)
            dst = os.path.join(out_dir, rel) + ".gz"
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with open(src, "rb") as f:
                data = f.read()
            # mtime=0 => reproducible output (no git noise on rebuilds)
            with open(dst, "wb") as f:
                with gzip.GzipFile(filename="", mode="wb", fileobj=f, compresslevel=9, mtime=0) as gz:
                    gz.write(data)
            total_raw += len(data)
            total_gz += os.path.getsize(dst)
    print("build_data: app %.1f KB -> %.1f KB gzipped in %s" % (total_raw / 1024, total_gz / 1024, out_dir))
    return 0


try:
    Import("env")  # noqa: F821  -> running inside PlatformIO
    if any(t in ("buildfs", "uploadfs", "uploadfsota") for t in COMMAND_LINE_TARGETS):  # noqa: F821
        build(env.subst("$PROJECT_DIR"))  # noqa: F821
except NameError:
    if __name__ == "__main__":
        sys.exit(build(project_dir()))
