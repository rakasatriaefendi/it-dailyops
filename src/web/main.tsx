import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router'
import { Activity, Archive, CalendarDays, ClipboardList, Download, LayoutDashboard, ListChecks, Menu, Moon, Settings, Sun, UserRound, X } from 'lucide-react'
import { api, useResource } from './client'
import { todayWib, type Profile } from '../shared/domain'
import { DashboardPage, HistoryPage } from './dashboard'
import { ReportPage } from './report'
import { EventsPage, EventPage, MasterPage, ProfilePage, SettingsPage } from './manage'
import { ExportPage } from './export-page'
import { Feedback } from './ui'
import './style.css'

const nav = [
  ['/', 'Dashboard', LayoutDashboard], ['/harian','Rutinitas Harian',ClipboardList], ['/riwayat','Riwayat Laporan',Archive],
  ['/kegiatan','Kegiatan Khusus',CalendarDays], ['/master','Master Rutinitas',ListChecks], ['/export','Export Laporan',Download],
  ['/pengaturan','Pengaturan dan Backup',Settings], ['/profil','Profil',UserRound],
] as const

function Shell() {
  const [dark,setDark] = useState(()=>localStorage.getItem('dailyops-theme')==='dark' || (!localStorage.getItem('dailyops-theme')&&matchMedia('(prefers-color-scheme: dark)').matches))
  const [menu,setMenu] = useState(false)
  const [connected,setConnected] = useState(navigator.onLine)
  const location = useLocation()
  const me = useResource<Profile>('/profile')
  useEffect(()=>{
    document.documentElement.dataset.theme=dark?'dark':'light'
    localStorage.setItem('dailyops-theme',dark?'dark':'light')
  },[dark])
  useEffect(()=>{setMenu(false);window.scrollTo(0,0)},[location.pathname])
  useEffect(()=>{
    const refresh=()=>setConnected(navigator.onLine)
    window.addEventListener('online',refresh); window.addEventListener('offline',refresh)
    return ()=>{window.removeEventListener('online',refresh);window.removeEventListener('offline',refresh)}
  },[])
  useEffect(()=>{
    if(me.data && !sessionStorage.getItem('dailyops-session')) {
      api('/session','POST').then(()=>sessionStorage.setItem('dailyops-session','1')).catch(()=>{})
    }
  },[me.data])
  return <div className="shell">
    <a className="skip" href="#content">Langsung ke konten</a>
    <header className="mobile-bar"><Link className="brand" to="/"><span className="brand-icon"><Activity/></span><strong>IT DailyOps <em>BHCC</em></strong></Link>
      <button className="icon-button" onClick={()=>setMenu(!menu)} aria-expanded={menu} aria-label={menu?'Tutup navigasi':'Buka navigasi'}>{menu?<X/>:<Menu/>}</button></header>
    <aside className={'sidebar '+(menu?'open':'')}>
      <Link className="brand desktop-brand" to="/"><span className="brand-icon"><Activity/></span><div><strong>IT DailyOps</strong><small>BHCC · DIVISI IT</small></div></Link>
      <nav aria-label="Navigasi utama">{nav.map(([path,label,Icon])=><NavLink key={path} to={path} end={path==='/'}><Icon/><span>{label}</span></NavLink>)}</nav>
      <div className="side-footer"><button className="button" onClick={()=>setDark(!dark)}>{dark?<Sun/>:<Moon/>}{dark?'Mode terang':'Mode gelap'}</button>
      {me.data&&<Link to="/profil" className="side-profile"><span className="avatar">{me.data.name.split(' ').slice(0,2).map(s=>s[0]).join('')}</span><div><strong>{me.data.name}</strong><small>{me.data.department}</small></div></Link>}</div>
    </aside>
    <div className="workspace"><div className="topbar"><span>Bogor Heart and Cancer Center</span><span className="internal">Penggunaan internal</span></div>
      <main id="content">
        {!connected&&<Feedback error="Koneksi terputus. Isian yang belum dikirim masih tersedia selama halaman ini terbuka."/>}
        {me.error?<><Feedback error={me.error}/><button className="button" onClick={me.reload}>Coba lagi</button></>:me.loading&&!me.data?<Feedback loading/>:
          <Routes>
            <Route index element={<DashboardPage/>}/>
            <Route path="/harian" element={<ReportPage key={todayWib()} today/>}/>
            <Route path="/laporan/:day" element={<ReportPage/>}/>
            <Route path="/riwayat" element={<HistoryPage/>}/>
            <Route path="/kegiatan" element={<EventsPage/>}/>
            <Route path="/kegiatan/:id" element={<EventPage/>}/>
            <Route path="/master" element={<MasterPage admin={!!me.data?.admin}/>}/>
            <Route path="/export" element={<ExportPage/>}/>
            <Route path="/pengaturan" element={<SettingsPage admin={!!me.data?.admin}/>}/>
            <Route path="/profil" element={me.data&&<ProfilePage profile={me.data} onChange={me.setData}/>}/>
            <Route path="*" element={<><h1>Halaman tidak ditemukan</h1><Link className="button" to="/">Dashboard</Link></>}/>
          </Routes>}
      </main>
      <footer>Penggunaan internal BHCC. Jangan unggah data pasien, kredensial, konfigurasi sensitif, atau foto tanpa izin.</footer>
    </div>
  </div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><Shell/></BrowserRouter></StrictMode>)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{})
