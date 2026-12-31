import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COMPONENTS, firstRelease, planUpdates, offerUpdates, testedWith, firstInstallRelease, confirmCompatibility, parseCompatibility } from '../check-updates.mjs'

const [program, pack] = COMPONENTS
const installed = { name: pack.packageName, version: '0.1.20', testedScanRuler: ['0.15.0', '0.15.1'] }
const current = {message: 'current'}
const app = {component:program, installed:'0.15.0', version:'0.15.1', tag:'v0.15.1'}
const next = {component:pack, installed:'0.1.20', version:'0.1.21', tag:'v0.1.21'}
function options(versions, local = installed) {
  return {
    readManifest: async path => JSON.stringify(path === program.manifest ? {name:program.packageName,version:app.installed} : local),
    fetchImpl: async url => {
      if (url === listUrl) return Response.json({schemaVersion:1,additional:{}})
      assert.equal(url, 'https://raw.githubusercontent.com/Evgeniy2225/scanruler-ru/v0.1.21/ru/package.json')
      return {ok:true,json:async()=>({...installed,version:next.version,testedScanRuler:versions})}
    },
  }
}
test('first install pins the newest explicitly tested stable version', () => {
  assert.deepEqual(firstRelease(installed),{version:'0.15.1',tag:'v0.15.1'})
  assert.throws(()=>firstRelease({ ...installed, testedScanRuler: [] }))
  assert.equal(testedWith(installed,'0.15.2'),false)
  assert.equal(testedWith(installed,'0.15.1-beta.1'),false)
})
test('unverified pair has neither an install prompt nor an automatic install',async()=>{
  for(const local of [installed,{...installed,testedScanRuler:undefined}]){
    const results=await planUpdates([{...app,version:'0.16.0',tag:'v0.16.0'},next],options(['0.16.0'],local))
    assert.ok(results.slice(0,2).every(r=>!r.component && r.message.includes('отложена')))
    assert.equal(await offerUpdates(results,{ask:assert.fail,install:assert.fail}),false)
  }
})
test('both possible intermediate pairs and final pair must be verified for two prompts',async()=>{
  const planned=async (v,l)=> (await planUpdates([app,next],options(v,l))).filter(r=>r.component).map(r=>r.version)
  assert.deepEqual(await planned(['0.15.0','0.15.1']),['0.15.1','0.1.21'])
  assert.deepEqual(await planned(['0.15.0']),['0.15.1'])
  assert.deepEqual(await planned(['0.15.1']),['0.15.1'])
  assert.deepEqual(await planned(['0.15.0','0.15.1'],{...installed,testedScanRuler:['0.15.0']}),['0.1.21'])
})
test('unavailable, stale or invalid metadata defers language pack updates',async()=>{
  for(const fetchImpl of [async()=>{throw Error('offline')},async()=>({ok:false}),async()=>({ok:true,json:async()=>installed})]){
    const results=await planUpdates([current,next],{...options([]),fetchImpl})
    assert.equal(results[1].component,undefined)
  }
  assert.equal((await planUpdates([app,current],{...options([]),readManifest:async()=>'{'}))[0].component,undefined)
})


const listUrl = 'https://raw.githubusercontent.com/Evgeniy2225/scanruler-ru/main/compatibility.json'
const fresh = {...app,version:'0.15.2',tag:'v0.15.2'}
function configured(additional, versions = ['0.15.0']) {
  const base = options(versions)
  return {...base, fetchImpl:async (url, opts) => {
    if (url !== listUrl) return base.fetchImpl(url,opts)
    return Response.json({schemaVersion:1,additional})
  }}
}

test('one additional exact pair unlocks an app update without a new RU release', async () => {
  const opts = configured({'0.1.20':['0.15.2']})
  const plan = await planUpdates([fresh,current],opts)
  assert.equal(plan[0].component,program)
  assert.match(plan[2].message,/0\.15\.2.*0\.1\.20.*GitHub/)
  const prompts = []
  assert.equal(await offerUpdates(plan,{ask:async q=>{prompts.push(q);return ''},install:assert.fail}),false)
  assert.deepEqual(prompts,['Установить ScanRuler 0.15.2? [д/N]: '])
  for (const other of [{'0.1.21':['0.15.2']},{'0.1.20':['0.15.3']}]) {
    assert.equal((await planUpdates([fresh,current],configured(other)))[0].component,undefined)
  }
  assert.equal((await planUpdates([{...fresh,tag:'v0.15.3'},current],opts))[0].component,undefined)
  assert.equal((await planUpdates([{...fresh,tag:'v0.15.2-rc.1',version:'0.15.2-rc.1'},current],opts))[0].component,undefined)
})

test('current pair and first installation use a numeric, exact per-pack list', async () => {
  const opts = configured({'0.1.20':['0.15.10','0.15.2'],'0.1.21':['0.15.12']})
  assert.deepEqual(await firstInstallRelease(installed,opts),{version:'0.15.10',tag:'v0.15.10'})
  const readManifest = async path => JSON.stringify(path===program.manifest ? {name:program.packageName,version:fresh.version} : installed)
  assert.equal((await planUpdates([current,current],{...opts,readManifest})).length,2)
  assert.equal((await planUpdates([current,current],{...configured({}),readManifest})).length,3)
  assert.equal(await confirmCompatibility({...installed,testedScanRuler:[]},fresh.version,opts),false)
  assert.deepEqual(installed.testedScanRuler,['0.15.0','0.15.1'])
})

test('the installed and candidate packs each need their own approvals, including intermediate states', async () => {
  const offered = async (data,versions) => (await planUpdates([fresh,next],configured(data,versions))).filter(r=>r.component).map(r=>r.version)
  assert.deepEqual(await offered({'0.1.20':['0.15.2']}),['0.15.2'])
  assert.deepEqual(await offered({'0.1.21':['0.15.0','0.15.2']},['0.15.1']),['0.1.21'])
  assert.deepEqual(await offered({'0.1.20':['0.15.2'],'0.1.21':['0.15.2']}),['0.15.2','0.1.21'])
  const fetchImpl = async url => url===listUrl ? Response.json({schemaVersion:1,additional:{'0.1.21':['0.15.0']}}) : new Response(null,{status:404})
  assert.equal((await planUpdates([current,next],{...options([]),fetchImpl}))[1].component,undefined)
})

test('bad data or offline mode preserves the baseline, without authorizing unknown pairs',async()=>{
  for (const data of [null,{}, {schemaVersion:2,additional:{}}, {schemaVersion:1,additional:[]},
    ...[{'*':['0.15.2']},{'0.1.20':'0.15.2'},{'0.1.20':['0.15.2','0.15.x']},{'0.1.20':['0.15.2-rc.1']},
      {'0.1.20':['0.15.2/../other']},{'0.1.20':[123]},{'0.1.20':['00.15.2']}].map(additional=>({schemaVersion:1,additional}))]) {
    assert.throws(()=>parseCompatibility(data))
  }
  for(const fetchImpl of [async()=>{throw Error('offline')},async()=>new Response(null,{status:404}),
    async()=>new Response('{'), async()=>Response.json({schemaVersion:2,additional:{'0.1.20':['0.15.2']}})]) {
    const opts={...options([]),fetchImpl}
    const result=await planUpdates([fresh,current],opts)
    assert.equal(result[0].component,undefined)
    assert.match(result[2].message,/недоступен/)
    assert.equal(await confirmCompatibility(installed,fresh.version,opts),false)
    assert.equal(await confirmCompatibility(installed,app.version,opts),true)
    assert.deepEqual(await firstInstallRelease(installed,opts),firstRelease(installed))
  }
})

test('recheck on installation honours withdrawal, and skips requests for built-in pairs',async()=>{
  const requests=[]
  const opts={...options([]),fetchImpl:async (url,init)=>{
    requests.push({url,init})
    return Response.json({schemaVersion:1,additional:requests.length===1 ? {'0.1.20':['0.15.2']} : {}})
  }}
  await planUpdates([app,current],opts)
  assert.equal(requests.length,0)
  assert.equal((await planUpdates([fresh,current],opts))[0].component,program)
  assert.equal(await confirmCompatibility(installed,fresh.version,opts),false)
  assert.equal(requests.length,2)
  for(const {url,init} of requests) {
    assert.equal(url,listUrl)
    assert.equal(init.redirect,'error')
    assert.ok(init.signal instanceof AbortSignal)
  }
})
