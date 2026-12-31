# SPDX-License-Identifier: AGPL-3.0-only
"""Collect the exact published packages and pinned inputs on a disposable runner."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.request import urlopen
from zipfile import ZipFile

plan = json.loads(os.environ["PLAN"])
lab = Path("lab")
lab.mkdir()
app = lab / "app"
for key in ("app", "base", "version"):
    assert re.fullmatch(r"\d+\.\d+\.\d+", plan[key])

def git(*args):
    return subprocess.check_output(["git", "-C", str(app), *args], text=True).strip()

def download(url, dest, digest):
    with urlopen(url, timeout=90) as response:
        data = response.read()
    actual = hashlib.sha256(data).hexdigest()
    print(dest.name, actual)
    if actual != digest:
        raise ValueError(f"Unexpected SHA256 for {dest.name}. Review the download before using it.")
    dest.write_bytes(data)

app.mkdir()
git("init", "--quiet")
git("remote", "add", "origin", "https://github.com/CNCKitchen/ScanRuler.git")
for name, sha in (("app", "sha"), ("base", "baseSha")):
    tag = "refs/tags/v" + plan[name]
    git("fetch", "--depth=1", "--no-tags", "origin", tag)
    assert git("rev-parse", "FETCH_HEAD^{commit}") == plan[sha]
    if name == "app":
        git("checkout", "--detach", plan[sha])
    if plan["base"] == plan["app"]:
        break

assert json.loads((app / "package.json").read_bytes())["version"] == plan["app"]
version = plan["version"]
url = f"https://github.com/Evgeniy2225/scanruler-ru/releases/download/v{version}/"
script = "scanruler-ru.user.js"
download(url + f"scanruler-ru-{version}.zip", lab / "ru.zip", plan["zip"])
download(url + script, lab / script, plan["script"])
with ZipFile(lab / "ru.zip") as archive:
    assert archive.read("ru/" + script) == (lab / script).read_bytes()
    assert json.loads(archive.read("ru/package.json"))["version"] == version
    archive.extractall(app)

# Chrome Web Store, Tampermonkey 5.5.1. Do not redistribute the extension.
download("https://clients2.google.com/service/update2/crx?response=redirect&prodversion=150.0.0.0"
         "&acceptformat=crx2,crx3&x=id%3Ddhdgffkkebhmkfjojejmpbldmpobfkfo%26installsource%3Dondemand%26uc",
         lab / "manager.crx", "b5167937817e636adeba462ed9bf9b32ff01c2888f78a9afc6aa4f8e655fe872")
with ZipFile(lab / "manager.crx") as archive:
    archive.extractall(lab / "manager")
