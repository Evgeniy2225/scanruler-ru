// SPDX-License-Identifier: AGPL-3.0-only
// Run from the source checkout after testing both builds. No network or Git writes.
import { readFile, writeFile } from 'node:fs/promises'
import { compareVersions, parseCompatibility } from '../ru/check-updates.mjs'

const file = new URL('../compatibility.json', import.meta.url)
async function main(args) {
  const data = JSON.parse(await readFile(file, 'utf8'))
  const entries = parseCompatibility(data)
  if (args.length === 0) {
    console.log('Формат compatibility.json проверен.')
    return
  }
  if (args.length !== 2) throw new Error('Укажите версии RU и ScanRuler в формате X.Y.Z.')
  const [pack, app] = args
  parseCompatibility({schemaVersion:1, additional:{[pack]:[app]}})
  const pkg = JSON.parse(await readFile(new URL('../ru/package.json', import.meta.url), 'utf8'))
  if (pack !== pkg.version && !Object.hasOwn(entries, pack)) {
    throw new Error('Незнакомая версия RU. Проверьте номер и порядок аргументов.')
  }
  const versions = entries[pack] ?? []
  if (versions.includes(app) || (pack === pkg.version && pkg.testedScanRuler.includes(app))) {
    console.log('Совместимость уже указана. Файл не изменён.')
    return
  }
  entries[pack] = [...versions, app].sort(compareVersions)
  await writeFile(file, JSON.stringify(data, null, 2) + '\n')
  console.log('В compatibility.json добавлена пара RU ' + pack + ' и ScanRuler ' + app + '. Проверьте изменения перед отправкой в main.')
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
