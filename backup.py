"""Run only while the web server is stopped. Creates a portable local backup."""
import argparse, os, sqlite3, tempfile, zipfile
from pathlib import Path
from datetime import datetime
from shutil import copytree
root=Path(__file__).resolve().parent; data=Path(os.environ.get('DAILYOPS_DATA',str(root/'data'))).resolve()
p=argparse.ArgumentParser(); p.add_argument('--dest',default=str(root/'backups')); a=p.parse_args(); dest=Path(a.dest).resolve(); dest.mkdir(parents=True,exist_ok=True)
if not (data/'dailyops.sqlite3').exists(): raise SystemExit('Belum ada database. Jalankan aplikasi terlebih dahulu.')
output=dest/f'dailyops-{datetime.now():%Y%m%d-%H%M%S-%f}.zip'
with tempfile.TemporaryDirectory() as tmp:
    tmp=Path(tmp); snap=tmp/'dailyops.sqlite3'
    with sqlite3.connect(data/'dailyops.sqlite3') as src, sqlite3.connect(snap) as dst: src.backup(dst)
    if (data/'photos').is_dir(): copytree(data/'photos',tmp/'photos')
    with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED) as z:
        for f in tmp.rglob('*'):
            if f.is_file(): z.write(f,Path('data')/f.relative_to(tmp))
print('Backup:',output)
