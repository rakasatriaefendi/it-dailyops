import argparse, getpass, socket
import uvicorn
from app import app,conn,setting,put,password_hash
p=argparse.ArgumentParser(); p.add_argument('--lan',action='store_true'); p.add_argument('--reset-password',action='store_true'); args=p.parse_args()
with conn() as c: exists=bool(setting(c,'password'))
if not exists or args.reset_password:
    while True:
        pw=getpass.getpass('Buat password aplikasi (minimal 12 karakter): ')
        if len(pw)<12 or len(pw)>256: print('Gunakan 12–256 karakter.'); continue
        if pw!=getpass.getpass('Ulangi password: '): print('Password berbeda.'); continue
        with conn() as c: put(c,'password',password_hash(pw))
        break
if args.lan:
    print('Mode LAN memakai HTTP tanpa enkripsi. Hanya jaringan terisolasi dan disetujui IT. Jangan gunakan jaringan klinis/produksi tanpa persetujuan dan pengamanan.')
    if input('Ketik SETUJU jika sudah mendapat izin dan memahami risikonya: ').strip()!='SETUJU': raise SystemExit('Mode LAN dibatalkan.')
    print('Di HP gunakan http://IP-LAPTOP:8000. Cek IPv4 Wi-Fi melalui ipconfig.')
print('Di laptop buka http://127.0.0.1:8000')
uvicorn.run(app,host='0.0.0.0' if args.lan else '127.0.0.1',port=8000)
