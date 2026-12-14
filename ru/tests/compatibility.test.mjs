import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COMPONENTS, firstRelease, planUpdates, offerUpdates, testedWith } from '../check-updates.mjs'

const [program, pack] = COMPONENTS
const installed = { name: pack.packageName, version: '0.1.20', testedScanRuler: ['0.15.0', '0.15.1'] }
const current = {message: 'current'}
const app = {component:program, installed:'0.15.0', version:'0.15.1', tag:'v0.15.1'}
const next = {component:pack, installed:'0.1.20', version:'0.1.21', tag:'v0.1.21'}
function options(versions, local = installed) {
  return {
    readManifest: async path => JSON.stringify(path === program.manifest ? {name:program.packageName,version:app.installed} : local),
    fetchImpl: async url => {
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
