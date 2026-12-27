// Private telemetry from a user-selected file. No socket, credential or local web service.
const stateLabels = new Map(Object.entries({
  RUNNING: 'En cours', PAUSE: 'En pause', FINISH: 'Terminée', FAILED: 'Échec',
  CANCELLED: 'Annulée', IDLE: 'Au repos', PREPARE: 'Préparation', INIT: 'Initialisation',
  SLICING: 'Tranchage', UNKNOWN: 'État inconnu'
}))
const done = new Set(['FINISH','CANCELLED','FAILED','UNKNOWN'])
const html = value => String(value ?? '').replace(/[&<>"']/g,c => (
  {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const clean = (s, n=150) => typeof s === 'string' ? s.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '').slice(0,n) : ''
const num = (n, high=100) => Number.isFinite(n) && n>=0 && n<=high ? n : null
const normalizeState = s => stateLabels.has(s) ? s : 'UNKNOWN'
const date = iso => new Date(iso).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'medium'})
const duration = n => n < 60 ? n+' min' : Math.floor(n/60)+' h '+String(n%60).padStart(2,'0')
function iso(s) {
  if(typeof s!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s) ||
      !Number.isFinite(Date.parse(s))) throw Error('Date invalide')
  return new Date(s).toISOString()
}

// Rebuild the record from allowed keys only. Never persist an arbitrary device payload.
export function parseSnapshot(raw) {
  if (raw?.schema!=='strate.live.v1' || !Array.isArray(raw.trays) || !Array.isArray(raw.jobs)
      || raw.jobs.length>500 || raw.trays.length>64) throw Error('Format non reconnu')
  const ids = new Set()
  const jobs = raw.jobs.map(j=>{
    if (typeof j.id!=='string'|| !/^[0-9a-f]{32}$/i.test(j.id) || ids.has(j.id)) throw Error('Identifiant invalide')
    ids.add(j.id)
    const firstSeen=iso(j.firstSeen), lastSeen=iso(j.lastSeen)
    if(lastSeen<firstSeen) throw Error('Ordre des observations invalide')
    return {id:j.id,name:clean(j.name),state:normalizeState(j.state),firstSeen,lastSeen,
      observedMin:Math.round((Date.parse(lastSeen)-Date.parse(firstSeen))/600)/100,partial:j.partial!==false}
  })
  const trays = raw.trays.map(t=>({
    slot:clean(t.slot,32),material:clean(t.material,50),
    color:typeof t.color==='string'&&/^#[a-f0-9]{6}$/i.test(t.color) ? t.color : null,
    remainingPct:num(t.remainingPct)
  }))
  return {schema:raw.schema, at:iso(raw.at), state:normalizeState(raw.state), name:clean(raw.name),
    percent:num(raw.percent),remainingMin:num(raw.remainingMin,525600),error:clean(raw.error,420)||null,trays,jobs}
}

const styles = `
.s3link{display:grid;gap:1.4rem;min-width:0;color:var(--ink);font:inherit}
.s3link *{box-sizing:border-box;min-width:0}
.s3link h2,.s3link h3,.s3link p{margin:0}
.s3link h2{font-size:clamp(1.7rem,3vw,2.4rem);font-weight:650;letter-spacing:-.04em;line-height:1.15}
.s3link h3{font-size:1.12rem;letter-spacing:-.02em}
.s3link p,.s3link li{line-height:1.52;max-width:75ch;overflow-wrap:anywhere}
.s3link .s3note,.s3link time{font-size:.875rem;opacity:.8;line-height:1.5}
.s3link .s3row{display:flex;align-items:center;justify-content:space-between;gap:.8rem;flex-wrap:wrap}
.s3link .s3btns{display:flex;gap:.55rem;flex-wrap:wrap}
.s3link .s3action{
  display:inline-flex;align-items:center;justify-content:center;text-decoration:none;
  font:inherit;font-weight:600;font-size:.94rem;line-height:1.25;color:inherit;
  padding:.75rem 1rem;background:transparent;cursor:pointer;border:1px solid var(--line);border-radius:.5rem;
  transition:border-color .15s,background .15s
}
.s3link .s3action:hover{border-color:var(--ink)}
.s3link .s3dark{color:var(--paper);background:var(--ink);border-color:var(--ink)}
.s3link .s3dark:hover{opacity:.83}
.s3link [hidden],.s3link .s3none:empty{display:none!important}
.s3link .s3panel{padding:clamp(1rem,2.2vw,2rem);display:grid;gap:1.3rem;border:1px solid var(--line);border-radius:.8rem}
.s3link .s3metric{font-size:clamp(1.4rem,3vw,2rem);font-weight:630;letter-spacing:-.035em;overflow-wrap:anywhere}
.s3link .s3grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:1.2rem}
.s3link .s3block{display:grid;gap:.5rem;overflow-wrap:anywhere}
.s3link .s3track{height:6px;border-radius:4px;background:var(--line);overflow:hidden}
.s3link .s3track div{height:100%;background:var(--accent)}
.s3link .s3swatch{display:inline-block;width:1em;height:1em;border-radius:50%;border:1px solid var(--line);vertical-align:-.1em;margin-inline-end:.4rem}
.s3link .s3job{padding:1rem 0;border-top:1px solid var(--line)}
.s3link .s3job>div{flex:1 1 270px;overflow-wrap:anywhere}
.s3link details{border-top:1px solid var(--line);padding-top:1rem}
.s3link summary{font-weight:600;cursor:pointer}
.s3link ol{padding-inline-start:1.25rem}
.s3link li+li{margin-top:.55rem}
.s3link .s3fault{border-left:3px solid var(--accent);padding-inline-start:.85rem;overflow-wrap:anywhere}
.s3link strong{font-weight:650}
.s3link .s3signal::before{content:'';display:inline-block;width:.58rem;height:.58rem;border-radius:100%;background:var(--accent);margin-right:.5rem}
`

function renderPanel(d) {
  if(!d) return `<div class="s3block"><h3>Aucun relevé</h3>
    <p>Pour suivre la X2D, lance l’agent Windows sur le même réseau et sélectionne son fichier <strong>strate-live.json</strong>.</p>
    <p class="s3note">Aucun compte Bambu associé. Les fichiers de tranchage n’attestent pas qu’une impression a eu lieu.</p></div>`
  const eta = d.remainingMin==null || !['RUNNING','PREPARE','INIT','SLICING'].includes(d.state)
    ? null : new Date(Date.parse(d.at)+60000*d.remainingMin)
  const metric = (label,value)=>`<div class="s3block"><span class="s3note">${label}</span>
    <span class="s3metric">${value??'—'}</span></div>`
  return `<div class="s3block"><h3>${stateLabels.get(d.state)}</h3>${d.name?'<p>'+html(d.name)+'</p>':''}</div>
    <div class="s3grid">${metric('Progression', d.percent==null?null:d.percent+' %')}
      ${metric('Reste estimé', d.remainingMin==null?null:duration(Math.round(d.remainingMin)))}
      ${metric('Fin estimée', eta?eta.toLocaleTimeString('fr-FR',{timeStyle:'short'}):null)}
    </div>
    ${d.percent==null?'':`<div class="s3track" aria-hidden="true"><div style="width:${d.percent}%"></div></div>`}
    ${d.error?`<p class="s3fault">Code machine · ${html(d.error)}</p>`:''}
    <div class="s3block"><h3>AMS et bobine externe</h3>
      <div class="s3grid">${d.trays.map(t=>`<div class="s3block"><span class="s3note">${html(t.slot)}</span>
        <strong>${t.color?`<span class="s3swatch" style="background:${t.color}" title="${t.color}"></span>`:''}${html(t.material)||'Non renseigné'}</strong>
        ${t.remainingPct==null?'':`<span class="s3note">≈ ${t.remainingPct} % restant</span>`}
      </div>`).join('') || '<span class="s3note">Aucun emplacement signalé.</span>'}</div>
    </div>`
}

export function mountBridge(container,{onRecord,onSnapshot,saved,recordedIds=[]}={}) {
  container.innerHTML=`<style>${styles}</style><section class="s3link">
    <div class="s3row"><div class="s3block"><h2>Import manuel · Bambu Lab X2D</h2>
      <span class="s3note">Combo avec AMS · Réseau local · Lecture seule</span></div>
      <a class="s3action" href="/bridge/agent.zip" download="Strate3D-Agent.zip">Télécharger l’agent Windows</a></div>
    <div class="s3panel">
      <div class="s3row"><strong data-status></strong><time></time></div>
      <div data-panel class="s3block"></div>
      <div class="s3btns">
        <button type="button" class="s3action s3dark" data-watch>Suivre le fichier local</button>
        <button type="button" class="s3action" data-import>Importer un relevé</button>
        <input type="file" accept=".json,application/json" hidden>
      </div>
      <p class="s3note" data-policy></p>
      <p role="status" class="s3none s3fault"></p>
    </div>
    <details><summary>Lire un ancien fichier sans le journal automatique</summary><ol>
      <li>Installe Bambu Studio et Python 3.10 ou plus récent. Décompresse l’agent et lance <strong>Demarrer.cmd</strong>.</li>
      <li>Sur le PC, saisis l’adresse IP locale de la X2D, son numéro de série et le code LAN affiché par la machine. Ces données restent sur ton PC.</li>
      <li>Dès qu’un état arrive, sélectionne <strong>%LOCALAPPDATA%\\Strate3D\\strate-live.json</strong> dans Edge ou Chrome. Garde cet onglet ouvert pour le suivi. L’import ponctuel accepte aussi une copie du relevé.</li>
    </ol><p class="s3note">Le fichier local contient les travaux observés. Pour les tâches manquées, utilise « Synchroniser Bambu » dans le journal. Pour la vidéo, utilise Bambu Handy ou Bambu Studio.</p></details>
    <div class="s3block"><h3>Impressions observées</h3>
      <p class="s3note">Valide chaque impression avant de l’ajouter au bilan. Les intervalles observés peuvent inclure des pauses et ne donnent pas le temps exact ni la quantité consommée.</p>
      <div data-jobs></div>
      <div><button type="button" class="s3action" data-more hidden>Voir plus</button></div>
    </div>
  </section>`
  const root=container.querySelector('.s3link')
  const get=selector=>root.querySelector(selector)
  const watch=get('[data-watch]'), input=get('input'), note=get('[role=status]'), jobs=get('[data-jobs]')
  const available=window.isSecureContext && typeof window.showOpenFilePicker==='function'
  watch.hidden=!available
  get('[data-policy]').textContent=(available?'Lecture toutes les 5 secondes sur cet écran. ':'Import ponctuel. Pour le suivi, ouvre ce site dans Edge ou Chrome sur PC. ')+
    (onSnapshot?'Le dernier relevé et son journal sont enregistrés sur ton site privé.':'Le relevé reste sur cet écran.')
  let handle=null, interval, data=null, limit=8, busy=false, synced=0, syncState='', jobSignature=''
  const recorded=new Set(recordedIds)
  try { if(saved) data=parseSnapshot(saved) } catch { note.textContent='Impossible de lire le dernier relevé.' }
  function status() {
    const age=data?Date.now()-Date.parse(data.at):Infinity
    const fresh=handle&&age>=-5000&&age<60000
    const label=get('[data-status]')
    label.textContent=fresh?'Lecture du fichier active':handle?'En attente d’un relevé récent':data?'Dernier relevé enregistré':'Aucun fichier sélectionné'
    label.classList.toggle('s3signal',!!fresh)
    get('time').textContent=data?date(data.at):''
    watch.textContent=handle?'Arrêter le suivi':'Suivre le fichier local'
    get('[data-import]').disabled=!!handle
  }
  function render() {
    status()
    get('[data-panel]').innerHTML=renderPanel(data)
    const list=data?.jobs.filter(j=>done.has(j.state))||[]
    const visible=list.slice(0,limit)
    const signature=JSON.stringify([visible,list.length])
    if(signature===jobSignature) return
    jobSignature=signature
    get('[data-more]').hidden=list.length<=limit
    jobs.innerHTML=visible.map(j=>`<div class="s3row s3job"><div class="s3block">
      <strong>${html(j.name)||'Travail sans titre'}</strong>
      <span class="s3note">${date(j.lastSeen)} · ${stateLabels.get(j.state)} · ${duration(Math.round(j.observedMin))} observées${j.partial?' (partiel)':''}</span></div>
      ${recorded.has(j.id)?'<span class="s3note">Déjà enregistré</span>':onRecord?`<button type="button" class="s3action" data-job="${j.id}">Vérifier</button>`:''}
    </div>`).join('') || '<p class="s3note">Aucune impression terminée à confirmer.</p>'
  }
  function stop() {
    clearInterval(interval)
    handle=null
    status()
  }
  async function read(file,source) {
    if(file.size>2*1024*1024) throw Error('Size')
    const next=parseSnapshot(JSON.parse(await file.text()))
    if(source!==handle || !root.isConnected) return
    if(source && data?.at===next.at && synced) return
    if(data && Date.parse(next.at)<Date.parse(data.at)) {
      if(source) {note.textContent='Le fichier est antérieur au relevé enregistré. En attente de nouvelles données.';return}
      if(!window.confirm('Ce relevé est plus ancien. Remplacer le dernier relevé et son journal ?')) return
    }
    note.textContent=''
    data=next
    render()
    if(onSnapshot && (!source || next.state!==syncState || Date.now()-synced>=60000)) {
      try {
        await onSnapshot(next)
        synced=Date.now()
        syncState=next.state
      } catch {
        note.textContent='Relevé lu, mais son enregistrement a échoué.'
        synced=0
      }
    }
  }
  async function tick() {
    if(!root.isConnected){stop();return}
    status()
    if(busy||!handle)return
    busy=true
    const selected=handle
    try {await read(await selected.getFile(),selected)}
    catch(e) {
      if(handle!==selected)return
      if(e.name==='NotReadableError') {note.textContent='Fichier en cours de mise à jour. Nouvelle lecture au prochain passage.';return}
      stop()
      note.textContent='Lecture interrompue. Sélectionne à nouveau le fichier strate-live.json de l’agent.'
    } finally {busy=false}
  }
  watch.onclick=async()=>{
    if(handle){stop();return}
    try {
      const [selected]=await window.showOpenFilePicker({multiple:false,types:[{description:'Relevé Strate 3D',accept:{'application/json':['.json']}}]})
      handle=selected
      synced=0
      interval=setInterval(tick,5000)
      await tick()
    } catch(e) {
      stop()
      if(e.name!=='AbortError') note.textContent='Le navigateur a refusé la lecture continue. Utilise l’import ponctuel.'
    }
  }
  input.onchange=async()=>{
    const file=input.files[0]
    input.value=''
    if(!file)return
    try{await read(file,null)}
    catch{note.textContent='Fichier invalide. Sélectionne le relevé JSON de l’agent Windows.'}
  }
  get('[data-import]').onclick=()=>input.click()
  get('[data-more]').onclick=()=>{limit+=12;render()}
  jobs.onclick=async e=>{
    const button=e.target.closest('button[data-job]')
    if(!button || !data)return
    const entry=data.jobs.find(j=>j.id===button.dataset.job)
    if(!entry||recorded.has(entry.id))return
    button.disabled=true
    try {
      if(await onRecord(entry)===true){recorded.add(entry.id);jobSignature='';render()}
    } catch {note.textContent='Impossible d’ouvrir cette impression.'}
    finally {button.disabled=false}
  }
  render()
  return stop
}
