'use client'
import React, {useId, useRef, useState} from 'react'
import {Check, CircleHelp, CircleAlert, Pencil, Plus, RotateCcw, Trash2} from 'lucide-react'
import {duration, money, unit} from './data'
import {modelSpec} from './maker.js'
import {filamentPlan} from './filamentPlan.js'
import './modelPlan.css'

const modes = [['original', 'Original'], ['black', 'Noir'], ['white', 'Blanc']]
const isColor = value => /^#[0-9a-f]{6}$/i.test(value || '')
const grams = n => unit(n, 'g', 6)
const integer = s => /^\d+$/.test(s) && Number.isSafeInteger(Number(s))
const number = s => /^(?:\d+|\d*[.,]\d{1,6})$/.test(s) ? Number(s.replace(',', '.')) : NaN
const weight = s => {
  const g = number(s)
  return g > 0 && Number.isSafeInteger(Math.round(g * 1e6)) ? Math.round(g * 1e6) : null
}

function draftOf(spec) {
  const seconds = Number.isFinite(spec.seconds) ? spec.seconds : 0
  const rows = spec.parts?.length ? spec.parts : [{material: spec.material}]
  return {
    grams: String(spec.grams ?? ''),
    hours: seconds ? String(Math.floor(seconds / 3600)) : '',
    minutes: seconds ? String(Math.floor(seconds / 60) % 60) : '',
    seconds: seconds ? String(Number((seconds % 60).toFixed(6))) : '',
    rows: rows.map(p => ({
      material: p?.material || spec.material || '', color: p?.color || '',
      grams: String(p?.grams ?? (rows.length === 1 ? spec.grams ?? '' : ''))
    }))
  }
}

function readDraft(f) {
  const total = weight(f.grams.trim())
  if (f.grams.trim() && !total) return {error: 'Indique un poids positif en grammes.'}
  const h = f.hours.trim() || '0', m = f.minutes.trim() || '0', s = number(f.seconds.trim() || '0')
  const seconds = Number(h) * 3600 + Number(m) * 60 + s
  if (!integer(h) || !integer(m) || Number(m) >= 60 || !(s >= 0 && s < 60) ||
      seconds > Number.MAX_SAFE_INTEGER || (!seconds && [f.hours, f.minutes, f.seconds].some(v => v.trim())))
    return {error: 'Vérifie la durée. Les minutes et les secondes doivent rester inférieures à 60.'}
  const multiple = f.rows.length > 1
  const parts = []
  let sum = 0
  for (const [i, row] of f.rows.entries()) {
    const material = row.material.trim()
    const color = row.color.trim().toUpperCase().replace(/^#?([A-F0-9]{6})$/, '#$1')
    const n = multiple ? weight(row.grams.trim()) : total
    if (multiple || color) {
      if (!material || !isColor(color) || !n)
        return {error: 'Filament ' + (i + 1) + ' · Indique une matière, une couleur à six chiffres hexadécimaux et un poids positif.'}
      sum += n
      parts.push({material, color, grams: n / 1e6})
    }
  }
  if (!Number.isSafeInteger(sum)) return {error: 'Le poids cumulé est trop élevé.'}
  if (multiple && total && total !== sum)
    return {error: 'Les filaments totalisent ' + grams(sum / 1e6) + ' pour un plateau de ' + grams(total / 1e6) + '.'}
  const materials = [...new Set(f.rows.map(row => row.material.trim()).filter(Boolean))]
  const material = materials.join(' + ') || null
  if (!seconds && !total && !sum && !material) return {error: 'Renseigne au moins une donnée du modèle.'}
  return {value: {grams: (total || sum) / 1e6 || null, seconds: seconds || null, material, parts}}
}

function Editor({spec, db, busy, save, cancel}) {
  const [form, set] = useState(() => draftOf(spec))
  const [error, fail] = useState('')
  const list = useId()
  const stock = (db.spools || []).filter(s => !s.archived && !s.incoming && isColor(s.color))
  const materials = [...new Set(['PLA', 'PLA Basic', 'PLA Matte', 'PETG', 'PETG HF', 'ABS', 'ASA', 'TPU', ...stock.map(s => s.material)])]
  const change = patch => { fail(''); set({...form, ...patch}) }
  const bind = key => ({value: form[key], onChange: e => change({[key]: e.target.value})})
  const alter = (i, patch) => change({rows: form.rows.map((r, j) => i === j ? {...r, ...patch} : r)})
  const multiple = form.rows.length > 1
  const sum = form.rows.reduce((v, r) => v + (weight(r.grams.trim()) || 0), 0)
  const total = weight(form.grams.trim())
  function add() {
    const rows = multiple ? form.rows : [{...form.rows[0], grams: form.grams}]
    change({rows: [...rows, {material: rows.at(-1).material, color: '', grams: ''}]})
  }
  return <form className="mp-editor" onSubmit={event => {
    event.preventDefault()
    const result = readDraft(form)
    if (result.error) return fail(result.error)
    save(result.value)
  }}>
    <fieldset disabled={busy}>
      <legend>Modifier les données du modèle</legend>
      <p className="mp-note">Reporte les valeurs du projet tranché, purges et supports compris. Ces réglages s’appliquent à cette version.</p>
      <div className="mp-measures">
        <label>Poids total (g)<input inputMode="decimal" placeholder={multiple ? 'Somme' : 'Inconnu'} {...bind('grams')}/></label>
        <label>Heures<input inputMode="numeric" placeholder="0" {...bind('hours')}/></label>
        <label>Min<input inputMode="numeric" placeholder="0" {...bind('minutes')}/></label>
        <label>Sec<input inputMode="decimal" placeholder="0" {...bind('seconds')}/></label>
      </div>
      <datalist id={list}>{materials.map(m => <option key={m} value={m}/>)}</datalist>
      {form.rows.map((row, i) => <div key={i} className="mp-row">
        <div className="mp-row-head">
          <strong>Filament {i + 1}</strong>
          {!!stock.length && <select aria-label={'Utiliser la matière et la couleur d’une bobine pour le filament ' + (i + 1)}
            value="" onChange={e => {
              const s = stock.find(s => s.id === e.target.value)
              if (s) alter(i, {material: s.material, color: s.color})
            }}>
            <option value="">Depuis le stock…</option>
            {stock.map(s => <option key={s.id} value={s.id}>{[s.slot || 'Réserve', s.material, s.colorName || s.color].join(' · ')}</option>)}
          </select>}
          {multiple && <button type="button" className="icon" aria-label={'Retirer le filament ' + (i + 1)}
            onClick={() => change({rows: form.rows.filter((_, n) => n !== i)})}><Trash2 size={17}/></button>}
        </div>
        <div className={'mp-inputs' + (multiple ? ' mp-many' : '')}>
          <label>Matière<input list={list} maxLength={50} value={row.material}
            onChange={e => alter(i, {material: e.target.value})}/></label>
          <div className="mp-color">
            <label>Couleur<input maxLength={7} placeholder="#RRGGBB" value={row.color}
              onChange={e => alter(i, {color: e.target.value})}/></label>
            <input type="color" aria-label={'Choisir la couleur du filament ' + (i + 1)}
              value={isColor(row.color) ? row.color : '#888888'} onChange={e => alter(i, {color: e.target.value})}/>
          </div>
          {multiple && <label>Poids (g)<input inputMode="decimal" value={row.grams}
            onChange={e => alter(i, {grams: e.target.value})}/></label>}
        </div>
      </div>)}
      {multiple && <p className="mp-note" aria-live="polite">Répartition · {grams(sum / 1e6)}
        {total && total !== sum ? (sum > total ? ' · Excédent de ' : ' · Reste à répartir ') + grams(Math.abs(total - sum) / 1e6) : ''}</p>}
      <button type="button" className="mp-add" onClick={add} disabled={form.rows.length >= 64}><Plus size={16}/>Ajouter un filament</button>
      {error && <p className="mp-error" role="alert">{error}</p>}
      <div className="mp-actions">
        <button type="button" className="btn" onClick={cancel}>Annuler</button>
        <button type="submit" className="btn black">{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </fieldset>
  </form>
}

function Palette({colors}) {
  return <span className="mp-palette" aria-hidden="true">
    {colors.length ? colors.slice(0, 3).map(color =>
      <i key={color} style={{backgroundColor: color}}/>) : <i className="mp-unset"/>}
  </span>
}

function Scenarios({spec, db}) {
  const [mode, choose] = useState('original')
  const scenarios = filamentPlan(db, spec)
  const selected = scenarios[mode]
  const colors = [...new Set((spec.parts || []).map(p => p?.color).filter(isColor))]
  const costRows = [
    ['Filament', selected.filament],
    [selected.energy == null ? 'Électricité' : 'Électricité · ' + unit(selected.energy, 'kWh', 3), selected.electricity],
    ['Amortissement et entretien', selected.equipment],
    ['Coût de fabrication estimé', selected.total]
  ]
  return <>
    <div className="mp-modes" role="group" aria-label="Comparer les variantes de couleur">
      {modes.map(([key, title]) => {
        const r = scenarios[key]
        const Icon = r.status === 'ok' ? Check : r.status === 'missing' ? CircleAlert : CircleHelp
        const label = r.status === 'ok' ? 'Disponible' : r.status === 'missing' ?
          'Manque ' + grams(r.missingGrams) : 'À vérifier'
        return <button key={key} type="button" aria-pressed={mode === key} onClick={() => choose(key)}>
          <span className="mp-choice"><Palette colors={key === 'original' ? colors : [key === 'black' ? '#17181b' : '#ffffff']}/>{title}</span>
          <span className={'mp-availability mp-' + r.status}><Icon size={16}/>{label}</span>
          <strong>{money(r.total)}</strong>
        </button>
      })}
    </div>
    <div className="mp-detail" aria-live="polite">
      <p>{selected.reason}</p>
      {selected.allocations.map(a => {
        const s = db.spools.find(s => s.id === a.spoolId)
        return s && <div className="mp-reel" key={s.id}>
          <Palette colors={isColor(s.color) ? [s.color] : []}/>
          <span>{[s.slot || 'Réserve', s.material, s.colorName || s.color].join(' · ')}</span>
          <b>{grams(a.grams)}</b>
        </div>
      })}
      <dl className="mp-costs">{costRows.map(([name, value]) =>
        <div key={name}><dt>{name}</dt><dd>{money(value)}</dd></div>)}</dl>
      {selected.total == null && <p className="mp-note">Pour chiffrer le plateau, vérifie son poids, sa durée et les tarifs de l’atelier, dont le prix de la machine.</p>}
    </div>
  </>
}

function Panel({db, model, version, update, notify}) {
  const spec = modelSpec(model, version) || {}
  const [editor, edit] = useState(false)
  const [confirm, reset] = useState(false)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const pending = useRef(false)
  const {license, profile} = model.mw || {}
  const info = [['Profil', profile], ['Licence', license]].filter(([, value]) => typeof value === 'string' && value.trim())
  async function save(plan) {
    if (pending.current) return
    pending.current = true
    wait(true)
    fail('')
    const changed = {...version}
    if (plan) changed.plan = plan
    else delete changed.plan
    const next = {...model,versions:model.versions.map(v=>v.id===changed.id?changed:v)}
    try {
      if (!await update(next)) return fail('La fiche n’a pas été enregistrée. Vérifie la synchronisation.')
      edit(false)
      reset(false)
      notify(plan ? 'Données du modèle enregistrées' : 'Données initiales rétablies')
    } catch { fail('Impossible d’enregistrer la fiche. Réessaie dans un instant.') }
    finally { pending.current = false; wait(false) }
  }
  return <section className="mp-plan" aria-label="Filaments et coût de fabrication">
    <div className="mp-head">
      <div><h3>Filaments et coût</h3><span className="mp-note">{spec.source || 'Données à compléter'}</span></div>
      {!editor && !confirm && <button type="button" className="btn small" onClick={() => {fail(''); edit(true)}}><Pencil size={15}/>Ajuster</button>}
    </div>
    {editor ? <Editor db={db} spec={spec} busy={busy} save={save} cancel={() => {edit(false); fail('')}}/> : <>
      <p className="mp-data">{[spec.grams > 0 ? grams(spec.grams) : 'Poids inconnu',
        spec.seconds > 0 ? duration(spec.seconds) : 'Durée inconnue', spec.material].filter(Boolean).join(' · ')}</p>
      {spec.plates>1&&<p className="mp-note">Total des {spec.plates} plateaux du profil. Vérifie les pièces et les variantes nécessaires avant de trancher.</p>}
      {spec.x2d===false&&<p className="mp-error">La X2D ne figure pas parmi les imprimantes du profil. Choisis un profil compatible ou refais le tranchage avant impression.</p>}
      {spec.x2d===true&&<p className="mp-note">X2D indiquée dans les imprimantes du profil.</p>}
      {spec.parts?.length>0&&<div aria-label="Filaments du profil">{spec.parts.map((p,i)=>
        <div className="mp-reel" key={i}>
          <Palette colors={isColor(p.color)?[p.color]:[]}/><span>{p.material} · {p.color||'Couleur à préciser'}</span><b>{grams(p.grams)}</b>
        </div>)}</div>}
      <Scenarios db={db} spec={spec}/>
      {version?.plan && (confirm ? <div className="mp-reset">
        <p>Supprimer les ajustements et reprendre les données initiales du modèle ?</p>
        <div className="mp-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => {reset(false); fail('')}}>Annuler</button>
          <button type="button" className="btn black" disabled={busy} onClick={() => save(null)}>Rétablir</button>
        </div>
      </div> : <button type="button" className="mp-add" onClick={() => reset(true)}><RotateCcw size={16}/>Rétablir les données initiales</button>)}
    </>}
    {error && <p role="alert" className="mp-error">{error}</p>}
    {!!info.length && <aside className="mp-license">
      {info.map(([label, value]) => <p key={label}><strong>{label}</strong> · {value}</p>)}
      <p className="mp-note">Avant de vendre des impressions, vérifie que la licence du modèle autorise cet usage.</p>
    </aside>}
  </section>
}

export default function ModelPlan(props) {
  return <Panel key={props.model.id + '/' + props.version?.id} {...props}/>
}
