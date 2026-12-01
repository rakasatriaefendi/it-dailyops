"""Create a new, verified V1 source archive for migration without changing V1."""
from argparse import ArgumentParser
from contextlib import closing
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
import os
import shutil
import sqlite3
import zipfile

from ops import ROOT, checksum

TABLES = ("tasks", "reports", "items", "events", "photos")


def inventory(database):
    with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as connection:
        if connection.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("V1 SQLite integrity verification failed.")
        if connection.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("V1 SQLite has broken record associations.")
        counts = {table: connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0] for table in TABLES}
        photos = connection.execute("SELECT id,item_id,event_id,filename FROM photos ORDER BY id").fetchall()
    return counts, photos


def snapshot(data, output):
    data = data.resolve()
    output = output.resolve()
    if output == data or data in output.parents:
        raise ValueError("Use a backup destination outside the live V1 data directory.")
    output.mkdir(parents=True, exist_ok=True)
    archive_path = output / f"v1-before-v2-{datetime.now():%Y%m%d-%H%M%S-%f}.zip"
    code = [ROOT/name for name in ("app.py", "backup.py", "start.py", "README.md", "requirements.txt",
                                   "START-LOCAL.bat", "START-LAN.bat", "SETUP.bat", "BACKUP.bat")]
    code += [path for folder in ("templates", "static") for path in (ROOT/folder).rglob("*") if path.is_file()]

    with TemporaryDirectory(dir=output) as directory:
        work = Path(directory).resolve()
        saved = work / "dailyops.sqlite3"
        live = data / "dailyops.sqlite3"
        with closing(sqlite3.connect(live.as_uri()+"?mode=ro",uri=True)) as source, closing(sqlite3.connect(saved)) as destination:
            source.backup(destination)
        counts, rows = inventory(saved)
        if (data/"photos").is_dir():
            shutil.copytree(data/"photos",work/"photos")
        mapping = []
        for photo_id,item,event,filename in rows:
            photo = work/"photos"/filename
            if Path(filename).name != filename or photo.resolve().parent != (work/"photos").resolve() or not photo.is_file():
                raise ValueError("V1 photo mapping has an invalid or missing file.")
            mapping.append(dict(id=photo_id,item=item,event=event,filename=filename,sha256=checksum(photo)))

        entries = {path.relative_to(ROOT).as_posix():path for path in code}
        entries.update({f"data/{path.relative_to(work).as_posix()}":path for path in work.rglob("*") if path.is_file()})
        manifest = {"counts":counts,"photo_mappings":mapping,"sha256":{name:checksum(path) for name,path in entries.items()}}
        with zipfile.ZipFile(archive_path,"x",zipfile.ZIP_DEFLATED) as archive:
            for name,path in entries.items():
                archive.write(path,name)
            archive.writestr("manifest.json",json.dumps(manifest,indent=2))
        with zipfile.ZipFile(archive_path) as archive:
            restored = work/"verified.sqlite3"
            restored.write_bytes(archive.read("data/dailyops.sqlite3"))
            if archive.testzip() or inventory(restored) != (counts, rows):
                raise ValueError("Archive ZIP or restored SQLite verification failed.")
            for name,expected in manifest["sha256"].items():
                with archive.open(name) as member:
                    if hashlib.file_digest(member,"sha256").hexdigest() != expected:
                        raise ValueError("Archive file checksum mismatch.")
    print("Verified V1 backup:",archive_path,"| Counts:",counts)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--data",type=Path,default=Path(os.environ.get("DAILYOPS_DATA", ROOT/"data")))
    parser.add_argument("--dest",type=Path,default=ROOT/"backups")
    args = parser.parse_args()
    snapshot(args.data,args.dest)
