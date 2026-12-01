INSERT OR IGNORE INTO locations VALUES ('office-lt-3','Office Lt. 3'),('basement','Basement');
INSERT OR IGNORE INTO routine_templates(id) VALUES ('server'),('wifi'),('elekta-bunker'),('elekta-operator'),('tps'),('ge-operator'),('ct-alat');
INSERT OR IGNORE INTO routine_template_versions VALUES
('server','1970-01-01',1,'office-lt-3','Monitoring server internet dan PC server medis yang aktif','Pemeriksaan kondisi server internet dan PC server medis sesuai kewenangan petugas IT. PC server medis saat ini di-remote oleh IT senior.','08:00',10,'explanation',31,10,1),
('wifi','1970-01-01',1,'office-lt-3','Pemeriksaan koneksi internet via Wi-Fi','Pemeriksaan konektivitas internet melalui jaringan Wi-Fi di ruangan Office Lt. 3.',NULL,NULL,'explanation',31,20,1),
('elekta-bunker','1970-01-01',1,'basement','Pengecekan internet bunker Elekta','',NULL,NULL,'explanation',31,30,1),
('elekta-operator','1970-01-01',1,'basement','Pengecekan internet ruang operator Elekta','',NULL,NULL,'explanation',31,40,1),
('tps','1970-01-01',1,'basement','Pengecekan internet ruang TPS','',NULL,NULL,'explanation',31,50,1),
('ge-operator','1970-01-01',1,'basement','Pengecekan internet ruang operator GE CT Sim','',NULL,NULL,'explanation',31,60,1),
('ct-alat','1970-01-01',1,'basement','Pengecekan internet ruang alat CT Sim','',NULL,NULL,'explanation',31,70,1);
