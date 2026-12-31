// SPDX-License-Identifier: AGPL-3.0-only
// Only trusted jobs run this file. No upstream or downloaded code runs here.
import assert from 'node:assert/strict'
import {appendFileSync, readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {compareVersions, firstRelease, parseCompatibility, testedWith} from '../../ru/check-updates.mjs'

const repo = 'Evgeniy2225/scanruler-ru'
const upstream = 'CNCKitchen/ScanRuler'
const stable = /^v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const extra = parseCompatibility(json('compatibility.json'))
const api = async path => {
  const res = await fetch('https://api.github.com/repos/' + path, {
    headers: process.env.GH_TOKEN ? {Authorization:'Bearer ' + process.env.GH_TOKEN} : {},
    redirect:'error', signal:AbortSignal.timeout(30000)
  })
  assert.ok(res.ok, path + ' HTTP ' + res.status)
  return res.json()
}
const report = text => {
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n')
}
const output = (name, value) => appendFileSync(process.env.GITHUB_OUTPUT, name + '=' + JSON.stringify(value) + '\n')
const git = (...args) => execFileSync('git', args, {encoding:'utf8'}).trim()

async function plan() {
  const ru = await api(repo + '/releases/latest')
  assert.ok(stable.test(ru.tag_name) && !ru.draft && !ru.prerelease)
  const version = ru.tag_name.slice(1)
  const manifest = await api(repo + '/contents/ru/package.json?ref=' + ru.tag_name)
  const pkg = JSON.parse(Buffer.from(manifest.content, 'base64'))
  assert.equal(pkg.version, version)
  const base = firstRelease(pkg).version
  const hash = name => {
    const digest = ru.assets.find(a=>a.name===name && a.state==='uploaded')?.digest
    assert.match(digest, /^sha256:[a-f0-9]{64}$/)
    return digest.slice(7)
  }
  const pack = {version, base, zip:hash('scanruler-ru-'+version+'.zip'), script:hash('scanruler-ru.user.js')}
  const releases = await api(upstream + '/releases?per_page=100')
  const versions = releases.filter(r=>!r.draft && !r.prerelease && stable.test(r.tag_name))
    .map(r=>r.tag_name.slice(1)).sort(compareVersions)
  assert.ok(versions.length)
  const pending = versions.filter(v=>compareVersions(v,base)>0 && !testedWith(pkg,v,extra))
  const targets = pending.length ? pending : process.env.GITHUB_EVENT_NAME==='workflow_dispatch' ? [versions.at(-1)] : []
  const commit = async v => {
    const {sha} = await api(upstream + '/commits/v' + v)
    assert.match(sha,/^[a-f0-9]{40}$/)
    return sha
  }
  const tasks = []
  if (targets.length) {
    const baseSha = await commit(base)
    for (const app of targets) tasks.push({...pack,app,baseSha,sha:app===base?baseSha:await commit(app)})
  }
  report('ScanRuler RU ' + version + ' · ScanRuler ' + versions.at(-1) + '. ' +
    (tasks.length ? 'Проверить версии ' + targets.join(', ') : 'Новых неподтверждённых релизов нет.'))
  return tasks
}

const tasks = await plan()
if (process.argv[2]==='discover') {
  output('tasks',tasks)
} else {
  assert.equal(process.argv[2],'publish')
  assert.equal(process.env.GITHUB_EVENT_NAME,'schedule')
  assert.equal(process.env.GITHUB_REF,'refs/heads/main')
  assert.equal(process.env.GITHUB_REPOSITORY,repo)
  const job = JSON.parse(process.env.PLAN)
  assert.deepEqual(tasks.find(item=>item.app===job.app), job, 'Версии или файлы изменились после проверки')
  assert.equal(git('rev-parse','HEAD'),process.env.GITHUB_SHA)
  assert.equal(git('status','--porcelain'),'')
  const before = structuredClone(extra)
  execFileSync(process.execPath,['tools/mark-compatible.mjs',job.version,job.app],{stdio:'inherit'})
  const result = json('compatibility.json')
  before[job.version] = [...(before[job.version] ?? []), job.app].sort(compareVersions)
  assert.deepEqual(result,{schemaVersion:1,additional:before})
  assert.equal(git('diff','--name-only'),'compatibility.json')
  git('add','--','compatibility.json')
  git('-c','user.name=github-actions[bot]','-c','user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'commit','-m','Подтвердить совместимость RU '+job.version+' со ScanRuler '+job.app,'--','compatibility.json')
  git('push','origin','HEAD:refs/heads/main')
  const sha=git('rev-parse','HEAD')
  report('[Совместимость подтверждена](https://github.com/'+repo+'/commit/'+sha+')')
  const published = await api(repo+'/contents/compatibility.json?ref=main')
  assert.deepEqual(JSON.parse(Buffer.from(published.content,'base64')),result)
}
