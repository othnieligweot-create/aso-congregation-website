import { useCallback, useEffect, useMemo, useState } from 'react'
import { LogIn, LogOut, Plus, RefreshCw, FileDown, ShieldCheck, Users, CalendarDays, Trash2, Save, Eye, EyeOff } from 'lucide-react'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { configured, supabase } from './lib/supabase'

type Brother = { id: string; name: string; active: boolean }
type Assignment = { id: string; schedule_id: string; meeting: 'Friday'|'Sunday'; section: number|null; mic: number; brother_id: string; brother_name?: string }
type Schedule = { id: string; week_start: string; published: boolean; assignments?: Assignment[] }
const fmt = (s:string) => new Date(`${s}T12:00:00`).toLocaleDateString(undefined,{day:'numeric',month:'long',year:'numeric'})
const weekDate = (d:Date) => { const x = new Date(d); x.setHours(12,0,0,0); const day=x.getDay(); x.setDate(x.getDate() + (day===0?-6:1-day)); return x.toISOString().slice(0,10) }
const id = () => crypto.randomUUID()

export default function App() {
  const [session,setSession] = useState<any>(null)
  const [admin,setAdmin] = useState(false)
  const [email,setEmail] = useState('')
  const [password,setPassword] = useState('')
  const [loginError,setLoginError] = useState('')
  const [brothers,setBrothers] = useState<Brother[]>([])
  const [schedules,setSchedules] = useState<Schedule[]>([])
  const [newBrother,setNewBrother] = useState('')
  const [weeks,setWeeks] = useState(4)
  const [startWeek,setStartWeek] = useState(weekDate(new Date()))
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [showLogin,setShowLogin] = useState(false)

  const load = useCallback(async () => {
    if (!supabase) return
    const {data:{session:s}} = await supabase.auth.getSession()
    setSession(s)
    let role = false
    if (s?.user) {
      const {data:p} = await supabase.from('profiles').select('role').eq('id',s.user.id).maybeSingle()
      role = p?.role === 'admin'
    }
    setAdmin(role)
    const {data:b} = await supabase.from('brothers').select('id,name,active').order('name')
    setBrothers((b||[]) as Brother[])
    const {data:ss} = await supabase.from('schedules').select('id,week_start,published').order('week_start',{ascending:true})
    const scheduleRows = (ss||[]) as Schedule[]
    if (scheduleRows.length) {
      const {data:a} = await supabase.from('assignments').select('id,schedule_id,meeting,section,mic,brother_id,brothers(name)').in('schedule_id',scheduleRows.map(x=>x.id))
      const mapped = (a||[]).map((v:any)=>({...v,brother_name:v.brothers?.name||'Unassigned'}))
      setSchedules(scheduleRows.map(x=>({...x,assignments:mapped.filter(a=>a.schedule_id===x.id)})))
    } else setSchedules([])
  },[])

  useEffect(()=>{
    if (!supabase) return
    load()
    const {data:{subscription}} = supabase.auth.onAuthStateChange(()=>{ setTimeout(()=>load(),0) })
    return ()=>subscription.unsubscribe()
  },[load])

  const published = useMemo(()=>schedules.filter(s=>s.published),[schedules])
  const activeBrothers = useMemo(()=>brothers.filter(b=>b.active),[brothers])

  
async function login(e: React.FormEvent) {
  e.preventDefault();
  setLoginError('');

  if (!supabase) {
    setLoginError('Supabase is not configured. Check your Vercel environment variables.');
    return;
  }

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    setLoginError(error.message);
  } else {
    setPassword('');
    setShowLogin(false);
    await load();
  }
}
  
  async function logout(){ if(supabase) await supabase.auth.signOut(); setAdmin(false); setSession(null); await load() }
  async function addBrother(){
    const name=newBrother.trim()
    if(!name||!supabase||!admin) return
    setBusy(true)
    const {error}=await supabase.from('brothers').insert({name,active:true})
    setBusy(false)
    if(error) setNotice(error.message); else {setNewBrother('');setNotice('Brother added.');await load()}
  }
  async function toggleBrother(b:Brother){
    if(!supabase||!admin)return
    const {error}=await supabase.from('brothers').update({active:!b.active}).eq('id',b.id)
    setNotice(error?.message||'Brother status updated.'); await load()
  }
  async function deleteBrother(b:Brother){
  if(!supabase||!admin)return

  const confirmed=confirm(
    `Permanently delete ${b.name}? This action cannot be undone.`
  )
  async function editBrother(b:Brother){
  if(!supabase||!admin)return

  const newName=window.prompt('Edit brother name:',b.name)

  if(newName===null)return

  const name=newName.trim()

  if(!name){
    setNotice('Brother name cannot be empty.')
    return
  }

  const {error}=await supabase
    .from('brothers')
    .update({name})
    .eq('id',b.id)

  if(error){
    setNotice(`Could not update name: ${error.message}`)
  }else{
    setNotice('Brother name updated successfully.')
    await load()
  }
    }

  if(!confirmed)return

  const {error}=await supabase
    .from('brothers')
    .delete()
    .eq('id',b.id)

  if(error){
    setNotice(`Could not delete ${b.name}: ${error.message}`)
  }else{
    setNotice(`${b.name} deleted successfully.`)
    await load()
  }
}
  function pickFair(available:Brother[], counts:Record<string,number>, excluded:Set<string>){
    const candidates=available.filter(b=>!excluded.has(b.id))
    const pool=candidates.length?candidates:available
    return [...pool].sort((a,b)=>(counts[a.id]||0)-(counts[b.id]||0)||a.name.localeCompare(b.name))[0]
  }
  async function generate(){
    if(!supabase||!admin||activeBrothers.length<4){setNotice('Add at least four active brothers before generating a schedule.');return}
    setBusy(true);setNotice('')
    try{
      const counts:Record<string,number>={}
      schedules.forEach(s=>(s.assignments||[]).forEach(a=>{counts[a.brother_id]=(counts[a.brother_id]||0)+1}))
      const start=weekDate(new Date(`${startWeek}T12:00:00`))
      const drafts:Schedule[]=[]
      for(let w=0;w<weeks;w++){
        const d=new Date(`${start}T12:00:00`);d.setDate(d.getDate()+7*w)
        const week_start=d.toISOString().slice(0,10)
        const {data:sch,error:se}=await supabase.from('schedules').upsert({week_start,published:false},{onConflict:'week_start'}).select('id,week_start,published').single()
        if(se)throw se
        await supabase.from('assignments').delete().eq('schedule_id',sch.id)
        const assignments:Omit<Assignment,'id'|'brother_name'>[]=[]
        const sundayUsed=new Set<string>()
        const friday1=pickFair(activeBrothers,counts,new Set())
        counts[friday1.id]=(counts[friday1.id]||0)+1
        const friday2=pickFair(activeBrothers,counts,new Set([friday1.id]))
        counts[friday2.id]=(counts[friday2.id]||0)+1
        assignments.push({schedule_id:sch.id,meeting:'Friday',section:null,mic:1,brother_id:friday1.id},{schedule_id:sch.id,meeting:'Friday',section:null,mic:2,brother_id:friday2.id})
        for(const section of [1,2]) for(const mic of [1,2]){
          const b=pickFair(activeBrothers,counts,sundayUsed)
          sundayUsed.add(b.id);counts[b.id]=(counts[b.id]||0)+1
          assignments.push({schedule_id:sch.id,meeting:'Sunday',section,mic,brother_id:b.id})
        }
        const {error:ae}=await supabase.from('assignments').insert(assignments)
        if(ae)throw ae
        drafts.push(sch)
      }
      setNotice(`${drafts.length} weekly draft(s) generated. Review them before publishing.`)
      await load()
    }catch(e:any){setNotice(e.message||'Could not generate schedule.')}
    setBusy(false)
  }
  async function saveAssignment(a:Assignment,brother_id:string){
    if(!supabase||!admin)return
    const {error}=await supabase.from('assignments').update({brother_id}).eq('id',a.id)
    setNotice(error?.message||'Assignment saved.')
    await load()
  }
  async function setPublished(s:Schedule,value:boolean){
    if(!supabase||!admin)return
    const {error}=await supabase.from('schedules').update({published:value}).eq('id',s.id)
    setNotice(error?.message||(value?'Schedule published.':'Schedule unpublished.'))
    await load()
  }
  async function deleteSchedule(s:Schedule){
    if(!supabase||!admin||!confirm(`Delete the week beginning ${fmt(s.week_start)}?`))return
    const {error}=await supabase.from('schedules').delete().eq('id',s.id)
    setNotice(error?.message||'Schedule deleted.');await load()
  }
  
function exportPdf() {
  const rows = published;

  if (!rows.length) {
    setNotice('There are no published schedules to export.');
    return;
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  // PDF heading
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('ASO CONGREGATION', 105, 17, { align: 'center' });

  doc.setFontSize(13);
  doc.text('MONTHLY MICROPHONE SCHEDULE', 105, 25, {
    align: 'center'
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Friday and Sunday Meeting Assignments', 105, 31, {
    align: 'center'
  });

  // Build one continuous table
  const body: any[] = [];

  rows.forEach((s) => {
    const assignments = s.assignments || [];

    const week = new Date(`${s.week_start}T12:00:00`);

    const friday = new Date(week);
    friday.setDate(friday.getDate() + 4);

    const sunday = new Date(week);
    sunday.setDate(sunday.getDate() + 6);

    const formatMeetingDate = (date: Date, meeting: string) => {
      const day = date.toLocaleDateString('en-GB', {
        weekday: 'short'
      }).toUpperCase();

      const dateText = date.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short'
      }).toUpperCase();

      return `${day} ${dateText}\n${meeting}`;
    };

    // Friday assignments
    body.push(
      [
        {
          content: formatMeetingDate(friday, 'MIDWEEK MEETING'),
          rowSpan: 2,
          styles: { valign: 'middle', fontStyle: 'bold' }
        },
        {
          content: '—',
          rowSpan: 2,
          styles: { valign: 'middle', halign: 'center' }
        },
        'Microphone 1',
        assignments.find(
          a => a.meeting === 'Friday' && a.mic === 1
        )?.brother_name || 'Unassigned'
      ],
      [
        'Microphone 2',
        assignments.find(
          a => a.meeting === 'Friday' && a.mic === 2
        )?.brother_name || 'Unassigned'
      ]
    );

    // Sunday assignments
    [1, 2].forEach((section) => {
      [1, 2].forEach((mic, index) => {
        const assignment = assignments.find(
          a =>
            a.meeting === 'Sunday' &&
            a.section === section &&
            a.mic === mic
        );

        const row: any[] = [];

        if (section === 1 && index === 0) {
          row.push({
            content: formatMeetingDate(sunday, 'WEEKEND MEETING'),
            rowSpan: 4,
            styles: { valign: 'middle', fontStyle: 'bold' }
          });
        }

        if (index === 0) {
          row.push({
            content: `Section ${section}`,
            rowSpan: 2,
            styles: { valign: 'middle', fontStyle: 'bold' }
          });
        }

        row.push(`Microphone ${mic}`);
        row.push(assignment?.brother_name || 'Unassigned');

        body.push(row);
      });
    });
  });

  // Draw the complete table
  autoTable(doc, {
    startY: 38,
    head: [[
      'DATE / MEETING',
      'SECTION',
      'ASSIGNMENT',
      'BROTHER'
    ]],
    body,
    theme: 'grid',
    margin: {
      top: 12,
      left: 12,
      right: 12,
      bottom: 20
    },
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 3,
      overflow: 'linebreak',
      valign: 'middle',
      lineColor: [190, 190, 190],
      lineWidth: 0.2,
      textColor: [35, 35, 35]
    },
    headStyles: {
      fillColor: [23, 60, 50],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center'
    },
    columnStyles: {
      0: { cellWidth: 43 },
      1: { cellWidth: 32, halign: 'center' },
      2: { cellWidth: 48 },
      3: { cellWidth: 63 }
    },
    rowPageBreak: 'avoid',
    showHead: 'everyPage'
  });

  // Add page numbers
  const totalPages = doc.getNumberOfPages();

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');

    doc.text(
      `Page ${page} of ${totalPages}`,
      198,
      287,
      { align: 'right' }
    );
  }

  doc.save('Aso-Congregation-Monthly-Mic-Schedule.pdf');
}

  const visibleSchedules=admin?schedules:published
  return <main className="shell">
    <header className="top"><div className="brand"><div className="mark">A</div><div><h1>Aso Congregation</h1><p>Microphone Rover Schedule</p></div></div><div className="header-actions">
      {admin?<button className="outline" onClick={logout}><LogOut size={16}/> Log out</button>:<button className="outline" onClick={()=>setShowLogin(!showLogin)}><LogIn size={16}/> Administrator</button>}
    </div></header>
    {notice&&<section className="notice" onClick={()=>setNotice('')}>{notice} <span>×</span></section>}
    {showLogin&&!admin&&<form className="login card" onSubmit={login}><h2>Administrator sign in</h2><label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{loginError&&<p className="error">{loginError}</p>}<button className="primary" type="submit">Sign in</button></form>}
    <section className="intro"><div><span className="eyebrow">WEEKLY SERVICE ASSIGNMENTS</span><h2>Mic rover schedule</h2><p>View the published assignments for Friday and Sunday meetings.</p></div><div className="intro-icon"><CalendarDays size={30}/></div></section>
    {admin&&<section className="admin-panel card"><div className="section-title"><div><ShieldCheck/><h2>Administrator tools</h2></div><span className="admin-tag">ADMIN</span></div>
      <div className="tools-grid">
  <div className="tool">
    <h3><Users size={17}/> Brothers</h3>

    <div className="add-row">
      <input
        placeholder="Brother's name"
        value={newBrother}
        onChange={e=>setNewBrother(e.target.value)}
      />
      <button
        className="primary square"
        onClick={addBrother}
        disabled={busy||!newBrother.trim()}
      >
        <Plus size={18}/>
      </button>
    </div>

    <div className="brother-list">
      {brothers.map(b=>(
        <div className="brother" key={b.id}>
          <span className={!b.active?'muted':''}>{b.name}</span>

          <div className="brother-actions">

            <button className="tiny" onClick={()=>editBrother(b)}>
              Edit
            </button>

            <button className="tiny" onClick={()=>toggleBrother(b)}>
              {b.active?<Eye size={15}/>:<EyeOff size={15}/>}
              {b.active?'Active':'Inactive'}
            </button>

            <button className="tiny danger" onClick={()=>deleteBrother(b)}>
              <Trash2 size={15}/> Delete
            </button>

          </div>
        </div>
      ))}
    </div>
  </div>
        <div className="tool">
  <h3><RefreshCw size={17}/> Generate weekly drafts</h3>
  <p>Creates Friday (2 assignments) and Sunday (4 assignments). Sunday uses four different brothers. Existing weeks are replaced with unpublished drafts.</p>

  <label>
    Starting week (Monday)
    <input
      type="date"
      value={startWeek}
      onChange={e=>setStartWeek(e.target.value)}
      required
    />
  </label>

  <label>
    Number of weeks
    <select value={weeks} onChange={e=>setWeeks(Number(e.target.value))}>
      <option value={4}>4 weeks</option>
      <option value={8}>8 weeks</option>
      <option value={12}>12 weeks</option>
    </select>
  </label>

  <button className="primary" onClick={generate} disabled={busy}>
    <RefreshCw size={16}/> Generate drafts
  </button>
</div>
</div>
</section>}
    <div className="schedule-heading"><h2>{admin?'Manage schedules':'Published schedules'}</h2><button className="outline" onClick={exportPdf}><FileDown size={16}/> Download PDF</button></div>
    {visibleSchedules.length===0?<section className="empty card"><CalendarDays size={28}/><h3>No published schedule yet</h3><p>When the administrator publishes a schedule, it will appear here.</p></section>:visibleSchedules.map(s=><section className="week card" key={s.id}><div className="week-head"><div><span className="eyebrow">WEEKLY PLAN</span><h3>Week of {fmt(s.week_start)}</h3></div>{admin?<div className="week-actions"><span className={s.published?'published':'draft'}>{s.published?'Published':'Draft'}</span><button className="tiny" onClick={()=>setPublished(s,!s.published)}>{s.published?'Unpublish':'Publish'}</button><button className="tiny danger" onClick={()=>deleteSchedule(s)}><Trash2 size={14}/></button></div>:<span className="published">Published</span>}</div>
      {(['Friday','Sunday'] as const).map(meeting=><div className="meeting" key={meeting}><h4>{meeting} — {meeting==='Friday'?'Midweek Meeting':'Weekend Meeting'}</h4><table><thead><tr>{meeting==='Sunday'&&<th>Section</th>}<th>Assignment</th><th>Brother</th></tr></thead><tbody>{(meeting==='Friday'?[1,2]:[1,2,3,4]).map((n)=>{const sec=meeting==='Sunday'?(n<=2?1:2):null;const mic=meeting==='Sunday'?(n%2===1?1:2):n;const a=(s.assignments||[]).find(x=>x.meeting===meeting&&x.mic===mic&&(meeting==='Friday'||x.section===sec));return <tr key={n}>{meeting==='Sunday'&&<td>{n===1?'Section 1':n===3?'Section 2':''}</td>}<td>Mic {mic}</td><td>{admin&&a?<select className="assignment-select" value={a.brother_id} onChange={e=>saveAssignment(a,e.target.value)}>{brothers.map(b=><option key={b.id} value={b.id}>{b.name}{!b.active?' (inactive)':''}</option>)}</select>:a?.brother_name||'—'}</td></tr>})}</tbody></table></div>)}
    </section>)}
    <footer>For congregation use • Only published schedules are visible to the public.</footer>
  </main>
}
