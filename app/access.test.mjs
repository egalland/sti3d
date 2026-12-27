import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('Le compte du propriétaire est requis pour la lecture et la sauvegarde',async()=>{
  // Exercise the production path with a stand-in for the Workers environment.
  const source=readFileSync(new URL('./api/access.js',import.meta.url),'utf8')
    .replace('import { env } from "cloudflare:workers";','export const env={};')
    .replaceAll('import.meta.env.DEV','false')
  const {env,denied}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
  const check=async(id,email,write=false,site='same-origin')=>
    (await denied(new Request('https://example.test/api/vault',{method:write?'POST':'GET',headers:{
       'oai-authenticated-user-id':id,'oai-authenticated-user-email':email,
       'x-strate':'1','sec-fetch-site':site}})))?.status??200
  const email='person@example.test'
  let stored
  env.BUCKET={get:async()=>stored?{text:async()=>stored}:null,
    put:async(k,v,o)=>{assert.equal(o.onlyIf.etagDoesNotMatch,'*');stored??=v}}
  assert.equal(await check('abc',email),403)
  env.STRATE_OWNER_EMAIL=email
  for(const write of [true,false]){
    assert.equal(await check('','',write),401)
    assert.equal(await check('','person@example.test',write),401)
    assert.equal(await check('abc','other@example.test',write),403)
    assert.equal(await check('abc','person@example.test,other@example.test',write),401)
  }
  assert.equal(await check('abc',email,true,'cross-site'),403)
  assert.equal(await check('abc',email),200)
  assert.equal(stored,undefined)
  assert.equal(await check('abc',email,true),200)
  assert.equal(stored.length,64)
  assert.equal(await check('abc',email.toUpperCase()),200)
  assert.equal(await check('another',email),403)
  assert.equal(await check('another',email,true),403)
  for(const name of ['seed','blob','vault']){
    const code=readFileSync(new URL('./api/'+name+'/route.js',import.meta.url),'utf8')
    for(const action of code.split('export async function ').slice(1)) {
      assert.match(action,/^\w+\(request\)\s*\{\s*const guard\s*=\s*await denied\(request\);\s*if\s*\(guard\)\s*return guard;/)
    }
  }
})
