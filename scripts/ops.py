"""Windows-compatible CLI actions for isolated Wrangler resources."""
from pathlib import Path
import hashlib
import json
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
WRANGLER = ROOT / "node_modules" / "wrangler" / "bin" / "wrangler.js"
KEY = re.compile(r"^(photos|events)/[0-9]{4}/[0-9]{2}/[0-9]{2}/[a-z0-9_./-]+$")


def run(*args, remote=False, capture=False, state=None, quiet=False):
    config = ROOT / ("wrangler.production.jsonc" if remote else "wrangler.jsonc")
    command = ["node", str(WRANGLER), *map(str, args), "--config", str(config), "--remote" if remote else "--local"]
    if state:
        if remote:
            raise ValueError("Cannot combine local persistence with remote mode.")
        command += ["--persist-to", str(Path(state).resolve())]
    result = subprocess.run(command, cwd=ROOT, check=False, text=True, encoding="utf-8",
                            stdout=subprocess.PIPE if capture or quiet else None,
                            stderr=subprocess.PIPE if capture or quiet else None)
    if result.returncode and not quiet:
        raise RuntimeError((result.stderr or result.stdout or "Wrangler returned an error.").strip())
    return result


def query(sql, *, remote=False, state=None):
    return json.loads(run("d1", "execute", "DB", "--command", sql, "--json",
                          remote=remote, capture=True, state=state).stdout)[0]["results"]


def b2_object(action, key, file, mime=None):
    command = ["node", "--import", "tsx", str(ROOT / "scripts" / "b2-object.ts"), action, key, str(file)]
    if mime:
        command.append(mime)
    result = subprocess.run(command, cwd=ROOT, check=False, capture_output=True, text=True, encoding="utf-8")
    if action == "get" and result.returncode == 3:
        return False
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or "B2 photo operation failed.")
    return True


def object_key(key):
    if not KEY.fullmatch(key) or any(part in ("", ".", "..") for part in key.split("/")):
        raise ValueError("Unsafe object key.")
    return key


def checksum(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, int):
        return str(value)
    return "CAST(X'" + str(value).encode("utf-8").hex() + "' AS TEXT)"


def insert(table, row, unique=None):
    fields = ",".join(row)
    values = ",".join(literal(value) for value in row.values())
    conflict = " ON CONFLICT(" + unique + ") DO NOTHING" if unique else ""
    return f"INSERT INTO {table}({fields}) VALUES({values}){conflict};"


def get_object(key, target, *, remote=False, state=None):
    key = object_key(key)
    target.parent.mkdir(parents=True, exist_ok=True)
    if remote:
        return b2_object("get", key, target)
    result = run("r2", "object", "get", "it-dailyops-local/" + key, "--file", target, state=state, quiet=True)
    if result.returncode:
        detail = (result.stderr or result.stdout or "").lower()
        if any(value in detail for value in ("does not exist", "not found", "nosuchkey", "no such object")):
            return False
        raise RuntimeError("Could not read R2. Check authorization and Wrangler configuration.")
    return target.is_file()


def put_object(key, file, mime, *, remote=False, state=None):
    key = object_key(key)
    if remote:
        return b2_object("put-new", key, file, mime)
    return run("r2", "object", "put", "it-dailyops-local/" + key,
               "--file", file, "--content-type", mime, state=state, capture=True)
