"""Export D1 and its mapped B2 or local R2 photos and verify or restore locally."""
from argparse import ArgumentParser
from datetime import datetime, timezone
from pathlib import Path
import json

from ops import checksum, get_object, object_key, put_object, query, run

PHOTO_QUERY = "SELECT id,object_key,mime,bytes,checksum,state FROM photos ORDER BY id"


def verify(root):
    manifest = json.loads((root/"manifest.json").read_text(encoding="utf-8"))
    if checksum(root/"database.sql") != manifest["d1_sha256"]:
        raise ValueError("D1 SQL checksum mismatch.")
    for photo in manifest["photos"]:
        path = root / "objects" / object_key(photo["object_key"])
        if not path.is_file() or path.stat().st_size != photo["bytes"] or checksum(path) != photo["verified_checksum"]:
            raise ValueError("Photo file verification failed: "+photo["id"])
    return manifest


def take(root, remote, state):
    root.mkdir(parents=True,exist_ok=False)
    photos = query(PHOTO_QUERY,remote=remote,state=state)
    if any(photo["state"] not in ("ready","staged") for photo in photos):
        raise ValueError("Pending object operations. Resolve them before taking a full backup.")
    run("d1","export","DB","--output",root/"database.sql",remote=remote,state=state)
    for photo in photos:
        key = object_key(photo["object_key"])
        target = root / "objects" / key
        if not get_object(key,target,remote=remote,state=state):
            raise ValueError("Missing photo object: "+photo["id"])
        actual = checksum(target)
        if target.stat().st_size!=photo["bytes"] or (photo["checksum"] and photo["checksum"]!=actual):
            raise ValueError("D1 metadata and the photo object disagree: "+photo["id"])
        photo["verified_checksum"] = actual
    if [{key:photo[key] for key in photo if key!="verified_checksum"} for photo in photos] != query(PHOTO_QUERY,remote=remote,state=state):
        raise ValueError("Metadata changed during backup. Quiesce writes and retry into a new directory.")
    (root/"manifest.json").write_text(json.dumps({"created_at":datetime.now(timezone.utc).isoformat(),"d1_sha256":checksum(root/"database.sql"),"photos":photos},indent=2),encoding="utf-8")
    verify(root)
    print("Verified backup:",root,"| Objects:",len(photos))


def restore(root,state):
    state = state.resolve()
    if state.exists():
        raise ValueError("Provide a fresh, nonexistent directory for local restore.")
    manifest = verify(root)
    run("d1","execute","DB","--file",root/"database.sql",state=state,capture=True)
    for entry in manifest["photos"]:
        key = object_key(entry["object_key"])
        put_object(key,root/"objects"/key,entry["mime"],state=state)
    actual = query(PHOTO_QUERY,state=state)
    expected = [{k:v for k,v in item.items() if k!="verified_checksum"} for item in manifest["photos"]]
    if actual != expected:
        raise ValueError("Restored photo metadata differs.")
    from tempfile import TemporaryDirectory
    with TemporaryDirectory() as scratch:
        for entry in manifest["photos"]:
            target = Path(scratch)/entry["id"]
            if not get_object(entry["object_key"],target,state=state) or checksum(target)!=entry["verified_checksum"]:
                raise ValueError("Restored R2 object verification failed.")
    print("Verified isolated local restore:",state)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("mode",choices=["create","verify","restore-local"])
    parser.add_argument("directory",type=Path)
    parser.add_argument("--remote",action="store_true", help="Read from approved remote D1/B2 resources (create only).")
    parser.add_argument("--state",type=Path,help="Local Wrangler persistence directory.")
    args = parser.parse_args()
    root = args.directory.resolve()
    if args.remote and (args.mode!="create" or args.state):
        parser.error("Remote mode is exclusively for backup reads.")
    if args.mode=="create":
        take(root,args.remote,args.state)
    elif args.mode=="verify":
        print("Verified",len(verify(root)["photos"]),"objects.")
    elif args.state:
        restore(root,args.state)
    else:
        parser.error("Specify a new local --state directory.")


if __name__=="__main__":
    main()
