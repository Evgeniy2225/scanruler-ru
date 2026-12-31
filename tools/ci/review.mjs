// SPDX-License-Identifier: AGPL-3.0-only
import {execFileSync} from 'node:child_process'
import {appendFileSync, readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {COMPONENTS, planUpdates, testedWith} from '../../lab/app/ru/check-updates.mjs'

const {app,base,sha,baseSha,version}=JSON.parse(process.env.PLAN)
const summary = text => {
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,text+'\n\n')
}
const pack=JSON.parse(readFileSync('lab/app/ru/package.json'))
assert.equal(pack.version,version)
assert.equal(JSON.parse(readFileSync('lab/app/package.json')).version,app)
const proposed={component:COMPONENTS[0],installed:base,version:app,tag:'v'+app}
const plan=async versions=>planUpdates([proposed,{}],{
  readManifest:async path=>JSON.stringify(path===COMPONENTS[0].manifest ? {name:'scanruler',version:base} : pack),
  fetchImpl:async url=>{
    assert.equal(url,'https://raw.githubusercontent.com/Evgeniy2225/scanruler-ru/main/compatibility.json')
    return Response.json({schemaVersion:1,additional:{[version]:versions}})
  }
})
if(!testedWith(pack,app)){
  assert.equal((await plan([]))[0].component,undefined)
  assert.equal((await plan([app]))[0].component,COMPONENTS[0])
}
const diff=(...args)=>execFileSync('git',['-C','lab/app','diff','--no-ext-diff','--no-renames',
  ...args,baseSha,sha,'--'],{encoding:'utf8',maxBuffer:32*1024*1024})
const paths=diff('--name-only','-z').split('\0').filter(Boolean)
// Fail closed for user-facing changes. Only documentation, tests, release
// metadata and internal computations with no changed strings may pass unattended.
const needsReview = paths.filter(path=>{
  if (/^(docs|tests|bench|\.github)\//.test(path) || /\.md$/i.test(path)) return false
  if (path==='package.json'||path==='package-lock.json') {
    const data=ref=>JSON.parse(execFileSync('git',['-C','lab/app','show',ref+':'+path],{encoding:'utf8'}))
    const strip=obj=>{
      delete obj.version
      if(obj.packages?.['']) delete obj.packages[''].version
      return obj
    }
    return JSON.stringify(strip(data(baseSha)))!==JSON.stringify(strip(data(sha)))
  }
  if(!/^src\/core\/[\w./-]+\.ts$/.test(path))return true
  const lines=execFileSync('git',['-C','lab/app','diff','--no-ext-diff','-U0',baseSha,sha,'--',path],{encoding:'utf8'})
  return lines.split('\n').some(line=>/^[+-]/.test(line) && !/^(\+\+\+|---)/.test(line) &&
    /['"\x60]|\b(?:msg|t|title|label|hint|message|toast|status|tooltip|alert|confirm)\b/i.test(line))
})
summary('Сравнение [ScanRuler '+base+' → '+app+'](https://github.com/CNCKitchen/ScanRuler/compare/'+baseSha+'...'+sha+'). Изменено файлов — '+paths.length+'.')
if(needsReview.length){
  summary('Нужна проверка перевода или поведения вручную. Совместимость не записана.\n\n'+
    needsReview.slice(0,40).map(p=>'- '+p.replace(/[^\w./-]/g,'?')).join('\n'))
  throw Error('Manual review required')
}
summary('Изменений, требующих ручной проверки, не обнаружено. Планировщик проверен.')
