// SPDX-License-Identifier: AGPL-3.0-only
import {mkdirSync, readdirSync, appendFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve, join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {launchBat,installManager} from './entry.mjs'

const {app,version}=JSON.parse(process.env.PLAN)
const mode=process.argv[2]
assert.ok(['windows','web'].includes(mode))
const web=mode==='web'
const fixtures=file=>fileURLToPath(new URL(file,import.meta.url))
const puppeteer=createRequire(resolve('lab/app/package.json'))('puppeteer-core')
const {roundedBoss,canvasRect}=await import(pathToFileURL(resolve('lab/app/scripts/e2e-lib.mjs')))
const downloads=resolve('lab/downloads-'+mode)
mkdirSync(downloads,{recursive:true})
mkdirSync('lab/screens',{recursive:true})
const browser=await puppeteer.launch({
  executablePath:process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless:true,enableExtensions:web,
  args:['--lang=en-US','--enable-unsafe-swiftshader',...(web?['--enable-unsafe-extension-debugging',
    '--disable-features=DisableLoadExtensionCommandLineSwitch,DisableDisableExtensionsExceptCommandLineSwitch']:[])]
})
let bat,page,url
const errors=[]
const test=id=>'[data-test="'+id+'"]'
const click=async id=>{
  await page.waitForSelector(test(id),{visible:true})
  await page.$eval(test(id),e=>{if(e.disabled) throw Error(e.dataset.test+' disabled');e.click()})
}
const text=sel=>page.$eval(sel,e=>e.innerText)
const until=(sel,part)=>page.waitForFunction((s,t)=>document.querySelector(s)?.innerText.includes(t),{},sel,part)
const shot=name=>page.screenshot({path:'lab/screens/'+mode+'-'+name+'.png'})
const upload=async (path,selector='input[type=file]')=>(await page.waitForSelector(selector)).uploadFile(path)
async function openPage(){
  if(page) await page.close()
  page=await browser.newPage()
  page.on('pageerror',e=>errors.push(e.message))
  page.on('dialog',d=>d.accept())
  await page.setViewport({width:1600,height:1100})
  const client=await page.createCDPSession()
  await client.send('Storage.clearDataForOrigin',{origin:new URL(url).origin,storageTypes:'local_storage,indexeddb'})
  await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads})
  await page.evaluateOnNewDocument(()=>{
    for(const k of ['askstlunits','supportcard','supportask']) localStorage.setItem('scanruler.'+k,'0')
  })
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000})
  await page.waitForSelector('.brand')
  assert.equal(new URL(page.url()).origin,new URL(url).origin)
  assert.equal(await page.$eval('.brand',e=>e.title),'ScanRuler v'+app,'Site or package version mismatch')
  await until(test('start-sample'),'Открыть пример скана')
  assert.equal(await page.evaluate(()=>!!document.querySelector('script[src="/scanruler-ru.js"]')),!web)
  await wait(600)
}
async function toggle(expected){
  await page.keyboard.down('Alt');await page.keyboard.down('Shift');await page.keyboard.press('KeyL')
  await page.keyboard.up('Shift');await page.keyboard.up('Alt')
  await page.waitForFunction(lang=>document.documentElement.lang===lang,{},expected)
  await wait(300)
}
async function saveReopen(ws){
  const before=readdirSync(downloads)
  await click('save-project')
  for(let i=0;i<100;i++){
    await wait(300)
    const saved=readdirSync(downloads).find(n=>n.endsWith('.scanruler')&&!before.includes(n))
    if(saved){
      await openPage()
      await upload(join(downloads,saved),test('project-input'))
      await wait(1800)
      await click('workspace-'+ws)
      return
    }
  }
  throw Error('Project was not saved')
}
async function measure(){
  await openPage()
  await toggle('en');await until(test('start-sample'),'Open a sample scan')
  await toggle('ru');await until(test('start-sample'),'Открыть пример скана')
  for(const id of ['elements','deviation','thickness','flat','reverse','mesh']){
    const label=await page.$eval(test('workspace-'+id),e=>e.title||e.getAttribute('aria-label')||e.innerText)
    assert.match(label,/[А-Яа-я]/,id)
    await click('workspace-'+id);await wait(250)
  }
  await click('workspace-elements')
  await upload(roundedBoss())
  await page.waitForSelector('.file-info');await wait(900)
  await click('fit-plane');await page.select(test('draft-select-mode'),'paint')
  const box=await canvasRect(page)
  const point=(x,y)=>[box.x+x*box.w,box.y+y*box.h]
  const center=point(.5,.5)
  const count=async()=>Number((await text(test('paint-count'))).replace(/\D/g,''))
  const drag=async (a,b,button='left')=>{
    await page.mouse.move(...a);await page.mouse.down({button})
    await page.mouse.move(...b,{steps:10});await page.mouse.up({button});await wait(600)
  }
  for(const kind of ['face','smart']){
    await click('mark-'+kind);await wait(300)
    await page.mouse.move(...center);await wait(500)
    await page.mouse.click(...center);await wait(800)
    const n=await count()
    assert.ok(n>0)
    await until('.hintchip','Отмечено точек: '+n)
    assert.match(await text('.hintchip'),/Alt.*Shift.*Esc/)
    const end=point(.61,.5)
    await drag(center,end,'right');assert.equal(await count(),n)
    await drag(end,center,'right')
    await page.mouse.click(...center,{button:'right'});await wait(600)
    assert.equal(await count(),0)
    console.log(kind,n,'pan preserved selection; right click cleared it')
  }
  await click('mark-window');await wait(400)
  const select=()=>drag(point(.34,.34),point(.66,.66))
  await select();assert.ok(await count()>0)
  await page.keyboard.down('Alt');await select();await page.keyboard.up('Alt')
  assert.equal(await count(),0)
  await select();await click('mark-erase')
  await until('.hintchip','ЛКМ — стереть, Alt + ЛКМ — добавить')
  await until('body','Включено стирание')
  await shot('marking')
  await select();assert.equal(await count(),0)
  await click('mark-erase');await click('mark-smart')
  await page.mouse.move(...center);await wait(500);await page.mouse.click(...center)
  await page.waitForFunction(()=>document.querySelector('[data-test=create-element]')?.disabled===false)
  await click('create-element');await until(test('element-row'),'Плоскость')
  await page.keyboard.press('Escape');await wait(600)
  const row=await text(test('element-row'))
  await saveReopen('elements')
  await until(test('element-row'),'Плоскость')
  assert.equal(await text(test('element-row')),row)
  console.log('Plane saved and reopened:',row)
}
async function step(){
  await openPage();await click('workspace-reverse')
  await upload(fixtures('named-pair.step'),test('feature-import-file'))
  await page.waitForFunction(()=>document.querySelector('[data-test=import-create]')?.disabled===false,{timeout:60000})
  await click('import-create')
  for(const stage of ['import','reopen']){
    await page.waitForFunction(()=>document.querySelectorAll('[data-test=body-row]').length===2,{timeout:60000})
    await wait(800)
    const rows=await page.$$eval(test('body-row'),es=>es.map(e=>e.innerText))
    assert.deepEqual(rows.map(r=>r.split('\n')[0]).sort(),['TEST-01_P01','TEST-01_P02'])
    assert.ok(rows.every(t=>t.replace(/\s/g,'').includes('8000,0мм³')))
    for(const i of [0,1]){
      await page.$$eval(test('body-row'),(es,i)=>es[i].click(),i);await wait(350)
      const selected=await page.$$eval(test('body-row'),es=>es.map(e=>e.getAttribute('aria-selected')))
      assert.equal(selected[i],'true');assert.notEqual(selected[1-i],'true')
    }
    await shot('step-'+stage)
    if(stage==='import') await saveReopen('reverse')
  }
  console.log('STEP: two independently selectable named solids before and after reopening')
}
async function bore(){
  await openPage()
  await upload(fixtures('ring.obj'));await page.waitForSelector('.file-info')
  await click('workspace-mesh');await click('mesh-tool-bore')
  await page.waitForSelector(test('bore-found'));await wait(850)
  assert.equal(await text(test('mesh-tool-bore')),'Диаметр')
  await page.mouse.move(918,433);await wait(400);await page.mouse.click(918,433);await wait(500)
  for(const value of ['35','11']){
    const el=await page.waitForSelector('[data-test=bore-diameter] input, input[data-test=bore-diameter]')
    await el.click();await page.keyboard.down('Control');await page.keyboard.press('a');await page.keyboard.up('Control')
    await page.keyboard.type(value);await page.keyboard.press('Enter');await wait(300);await click('bore-run')
    await until('body',value==='35'?'Максимальный диаметр':'11,000 мм')
  }
  await click('undo');await until('body','10,000 мм')
  await click('redo');await until('body','11,000 мм')
  await toggle('en');await until(test('mesh-tool-bore'),'Hole size')
  await toggle('ru');await until(test('mesh-tool-bore'),'Диаметр')
  await page.setViewport({width:1024,height:768});await wait(500)
  assert.ok(await page.$eval(test('mesh-tool-bore'),e=>e.scrollWidth<=e.clientWidth+2))
  await shot('diameter')
  console.log('Diameter, validation, undo and redo OK')
}
try {
  if(web){await installManager(browser);url='https://scanruler.com/'}
  else { bat=await launchBat(); url=bat.url }
  console.log(mode,app,version,await browser.version())
  await measure();await step();await bore()
  assert.deepEqual(errors,[])
  if(process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    mode+' · ScanRuler '+app+' + RU '+version+' · RU/EN, разметка, проект, STEP, диаметр, отмена и повтор прошли.\n')
} catch(error) {
  if(page && !page.isClosed()) await shot('error').catch(()=>{})
  console.error(errors)
  throw error
} finally {
  await browser.close()
  bat?.close()
}
