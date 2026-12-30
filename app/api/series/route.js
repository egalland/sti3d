import {env} from 'cloudflare:workers'
import {denied,headers,json} from '../access'
import {marketHistory,verifyMarket} from '../../market.js'
import {readSignals} from '../../marketSignals.js'
import {seriesEvidence,benchmark} from '../../seriesDemand.js'
import {readPrices,survey} from '../../seriesPrices.js'
import {seriesRoot,catalogAssets,validAsset,storeCatalog,uploadAsset,validatePrefs} from '../../seriesCatalog.js'
export const dynamic='force-dynamic'

const prefsKey=seriesRoot+'preferences.json'
async function load(){
  const source=await env.BUCKET.get(seriesRoot+'catalog.json')
  return source?{catalog:await source.json(),revision:source.etag}:{catalog:null,revision:null}
}
async function evidence(catalog){
  const [history,signals]=await Promise.all([marketHistory(env.BUCKET),readSignals(env.BUCKET)])
  return seriesEvidence(catalog,history.days,signals)
}

export async function GET(request){
  const guard=await denied(request);if(guard)return guard
  const query=new URL(request.url).searchParams
  const {catalog,revision}=await load()
  if(query.has('asset')){
    const name=query.get('asset')
    const file=catalog&&validAsset(name)&&catalogAssets(catalog).get(name)
    if(!file)return json({},404)
    const source=await env.BUCKET.get(seriesRoot+'files/'+name)
    if(!source)return json({},404)
    const image=name.endsWith('.webp')
    return new Response(source.body,{headers:{...headers,'Content-Type':image?'image/webp':name.endsWith('.pdf')?'application/pdf':'application/octet-stream',
      'Content-Length':String(source.size),'Content-Disposition':(image?'inline':'attachment')+'; filename="'+file+'"',
      'Cross-Origin-Resource-Policy':'same-origin'}})
  }
  if(!catalog)return json({catalog:null})
  if(query.has('demand')){
    if(query.get('demand')!==revision)return json({error:'Le catalogue a changé. Recharge les séries.'},409)
    return json(await evidence(catalog))
  }
  const [prefs,priced]=await Promise.all([env.BUCKET.get(prefsKey),readPrices(env.BUCKET,catalog)])
  return json({catalog:priced,revision,prefs:prefs?await prefs.json():{},etag:prefs?.etag??null})
}

export async function PUT(request){
  const guard=await denied(request);if(guard)return guard
  const body=await request.text()
  if(body.length>64000)return json({},413)
  const {catalog,revision}=await load()
  let input
  try{
    input=JSON.parse(body)
    if(!catalog||input.revision!==revision||input.etag!==null&&typeof input.etag!=='string')return json({error:'Le catalogue a changé. Recharge les séries.'},409)
    validatePrefs(input.prefs,catalog)
  }catch{return json({error:'Vérifie les montants, les quantités et la date limite.'},400)}
  const out=await env.BUCKET.put(prefsKey,JSON.stringify(input.prefs),{onlyIf:input.etag?{etagMatches:input.etag}:{etagDoesNotMatch:'*'}})
  if(!out)return json({error:'Les réglages ont été modifiés ailleurs. Recharge avant de les modifier.'},409)
  return json({etag:out.etag})
}

// Separate signed workstation actions. The workstation cannot read an asset,
// alter preferences, write to the workshop, or change the owner's identity.
export async function POST(request){
  const sig=request.headers.get('x-strate-signature')
  if(!sig||request.headers.has('origin')||request.headers.has('sec-fetch-site'))return json({error:'Signature requise.'},403)
  const size=Number(request.headers.get('content-length'))
  if(!Number.isSafeInteger(size)||size<=0||size>4350000)return json({},413)
  const bytes=await request.arrayBuffer()
  if(size!==bytes.byteLength)return json({},400)
  const msg=await verifyMarket(bytes,sig,env.STRATE_MARKET_PUBLIC_KEY,Date.now(),'series')
  if(!msg)return json({error:'Signature invalide ou expirée.'},403)
  if(size>1300000&&(msg.action!=='seriesAsset'||!msg.data?.name?.endsWith?.('.3mf')))return json({},413)
  if(msg.action==='seriesCheck'){
    const {catalog}=await load()
    if(!catalog)return json({products:0})
    const data=await evidence(catalog)
    return json({products:catalog.products.length,files:catalogAssets(catalog).size,asOf:catalog.asOf,latest:data.latest,
      estimates:catalog.products.map(p=>({key:p.key,units:benchmark(p,data).units}))})
  }
  try{
    if(msg.action==='priceRead'||msg.action==='priceWrite'){
      const {catalog}=await load()
      if(size>48000||msg.action==='priceWrite'&&!msg.data)return json({},400)
      return json(await survey(env.BUCKET,catalog,msg.action==='priceWrite'?msg.data:null))
    }
    if(msg.action==='seriesAsset')return json(await uploadAsset(env.BUCKET,msg.data))
    if(msg.action==='seriesManifest'&&size<192000)return json(await storeCatalog(env.BUCKET,msg.data))
    return json({},400)
  }catch(e){return json({error:e.message?.slice(0,120)||'Données de série invalides.'},400)}
}
