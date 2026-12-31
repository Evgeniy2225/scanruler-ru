// SPDX-License-Identifier: AGPL-3.0-only
import {spawn, execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'

export async function launchBat() {
  const cmd = spawn('cmd.exe',['/d','/c','call','Запустить ScanRuler.bat'],{
    cwd:resolve('lab/app'), windowsHide:true,
    env:{...process.env,NODE_OPTIONS:'--import='+new URL('./no-browser.mjs',import.meta.url).href}
  })
  cmd.stdin.end('\n')
  const close = () => {
    if (cmd.exitCode === null && cmd.pid) execFileSync('taskkill.exe',['/pid',String(cmd.pid),'/t','/f'],{windowsHide:true})
  }
  try {
    const url = await new Promise((ok,fail)=>{
      const timer=setTimeout(()=>fail(Error('BAT startup timeout')),60000)
      cmd.on('error',fail)
      cmd.on('exit',code=>{ clearTimeout(timer); fail(Error('BAT exited '+code)) })
      cmd.stderr.pipe(process.stderr)
      let output=''
      cmd.stdout.setEncoding('utf8').on('data',s=>{
        output+=s
        const match=output.match(/ScanRuler RU работает: (http:\/\/127\.0\.0\.1:\d+\/)/)
        if(match) { clearTimeout(timer); ok(match[1]) }
      })
    })
    return {url,close}
  } catch(e) { close(); throw e }
}

export async function installManager(browser) {
  const session=await browser.target().createCDPSession()
  const {id}=await session.send('Extensions.loadUnpacked',{path:resolve('lab/manager')})
  assert.match(id,/^[a-p]{32}$/)
  const tab=await browser.newPage()
  await tab.goto('chrome://extensions/?id='+id)
  await tab.waitForFunction(()=>!!chrome.developerPrivate)
  const access=await tab.evaluate(async id=>{
    await chrome.developerPrivate.updateExtensionConfiguration({extensionId:id,userScriptsAccess:true})
    const info=await chrome.developerPrivate.getExtensionInfo(id)
    return [info.userScriptsAccess?.isActive ?? info.userScriptsAccess,info.version]
  },id)
  assert.deepEqual(access,[true,'5.5.1'])
  await wait(1400)
  const script=readFileSync('lab/scanruler-ru.user.js')
  const server=createServer((req,res)=>{
    if(req.url==='/scanruler-ru.user.js'){
      res.setHeader('content-type','text/javascript')
      return res.end(script)
    }
    res.setHeader('content-type','text/html')
    res.end('<!doctype html><html lang="en"><title>Control</title><body><button title="Open">Open</button><div>Settings</div></body></html>')
  })
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  try {
    const port=server.address().port
    const install=await browser.newPage()
    await install.goto('http://127.0.0.1:'+port+'/scanruler-ru.user.js').catch(()=>{})
    const prompt=await browser.waitForTarget(t=>t.url().startsWith('chrome-extension://'+id+'/') && t.url().includes('ask.html'),{timeout:25000})
    const ask=await prompt.page()
    await ask.waitForFunction(()=>[...document.querySelectorAll('input,button')].some(e=>/^(Install|Установить)$/i.test(e.value||e.innerText)&&!e.disabled))
    await ask.evaluate(()=>[...document.querySelectorAll('input,button')].find(e=>/^(Install|Установить)$/i.test(e.value||e.innerText)).click())
    await wait(2000)
    for (const host of ['localhost','127.0.0.1']){
      const page=await browser.newPage()
      await page.goto('http://'+host+':'+port+'/')
      await wait(500)
      assert.deepEqual(await page.evaluate(()=>[document.body.innerText,document.documentElement.lang,
        !!window.scanrulerRu,Function.prototype.toString.call(window.confirm).includes('[native code]'),
        document.querySelectorAll('style').length,localStorage.length]),['Open\nSettings','en',false,true,0,0])
      await page.close()
    }
    console.log('Tampermonkey',access[1], 'installed, localhost controls passed')
  } finally {server.close()}
}
