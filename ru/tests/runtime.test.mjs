import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
const root = new URL('../', import.meta.url)
const dict = {}
for (const f of readdirSync(new URL('i18n/', root)).sort()) {
  if (f.endsWith('.json')) Object.assign(dict, JSON.parse(readFileSync(new URL('i18n/' + f, root), 'utf8')))
}
const runtime = readFileSync(new URL('src/runtime.js', root), 'utf8')
function load(lang = 'ru', extra = {}, confirm) {
  const context = {
    window: { confirm, __SCANRULER_RU_DICT: { ...dict, ...extra } },
    document: { documentElement: { lang: 'ru' }, addEventListener() {}, querySelector() {} },
    localStorage: { getItem: () => lang }, MutationObserver: class {},
  }
  runInNewContext(runtime, context)
  return context
}
test('short literal templates and nested translations', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('2 of 5'), '2 из 5')
  assert.equal(tr('at 10 mm'), 'в 10 мм')
  assert.equal(tr('on Plane 1'), 'на Плоскость 1')
})
test('point counters accept numbers, not arbitrary phrases', () => {
  const { tr } = load().window.scanrulerRu
  for (const n of [1, 2, 5, 21, 125]) assert.equal(tr(`${n} points`), `Точек: ${n}`)
  assert.equal(tr('save points'), null)
  assert.equal(tr('rolled back'), 'отменено')
})
test('inner translations cannot contaminate the outer cache or missing list', () => {
  const api = load('ru', {'Status {0}': 'Статус {0}', 'Alpha': 'Альфа', 'Beta': 'Бета'}).window.scanrulerRu
  assert.equal(api.tr('Status Alpha: Beta'), 'Статус Альфа: Бета')
  assert.equal(api.tr('Alpha: Beta'), null)
  api.tr('Status UntranslatedXYZ')
  api.tr('UntranslatedXYZ')
  assert.ok(api.missing().includes('UntranslatedXYZ'))
})
test('English mode resets the language embedded by apply.mjs', () => {
  const context = load('en')
  assert.equal(context.document.documentElement.lang, 'en')
  assert.equal(context.window.scanrulerRu.lang, 'en')
})

test('generic prepositions do not partially translate unknown English prose', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('An unknown sentence on an unknown topic'), null)
  assert.equal(tr('Untranslated first and untranslated second'), null)
  assert.equal(tr('An unknown sentence of an unknown kind'), null)
  assert.equal(tr('Units of bracket.stl'), 'Единицы измерения файла «bracket.stl»')
  assert.equal(tr('Pick a shape to fit on the part — then click that feature on the scan'), 'Выберите тип геометрического элемента, затем щёлкните соответствующую поверхность 3D-модели')
})
test('technical labels, progress and parameter units', () => {
  const { tr } = load().window.scanrulerRu
  for (const [source, expected] of Object.entries({
    'Sweep': 'Построение по траектории', 'Count': 'Подсчёт',
    'Angularity': 'Отклонение наклона', 'Gaussian best-fit': 'Метод наименьших квадратов',
    'How the elements are drawn': 'Отображение: элементы',
    'Reading STL… 100%': 'Чтение STL… 100%', 'X (mm)': 'X (мм)',
    'Flatness 2': 'Плоскостность 2', '✓ Point': '✓ Точка',
  })) assert.equal(tr(source), expected, source)
})
test('all translations use only placeholders present in their source', () => {
  for (const [source, translated] of Object.entries(dict)) {
    assert.equal(typeof translated, 'string', source)
    assert.ok(translated.trim(), source)
    const allowed = new Set([...source.matchAll(/\{\d+\}/g)].map(m => m[0]))
    for (const match of translated.matchAll(/\{\d+\}/g)) assert.ok(allowed.has(match[0]), source)
    assert.ok(!translated.includes('\uFFFD'), source)
  }
})


test('ScanRuler 0.10.1 labels, casing, units and minimum-zone details', () => {
  const { tr } = load().window.scanrulerRu
  for (const [source, expected] of Object.entries({
    'No reference loaded': 'Эталон не загружен',
    'No image loaded': 'Изображение не загружено',
    'True length (mm)': 'Реальная длина (мм)',
    'Max gap (mm)': 'Макс. зазор (мм)',
    'WORKING 25%': 'ВЫПОЛНЯЕТСЯ 25%',
    'Three-plane intersection': 'Пересечение трёх плоскостей',
    'Tangent to a cylinder': 'Касательная к цилиндру',
    'Densify': 'Уплотнить сетку',
    'Wrap': 'Замкнутая оболочка',
    'Minimum zone · 1,250 points · 0.050 mm peak to peak about the best fit': 'Минимальная зона · точек: 1,250 · полный размах относительно наилучшего приближения: 0.050 мм',
    'Wrapped — 2 shells, 120 triangles,': 'Оболочка построена — оболочек: 2, треугольников: 120,',
  })) assert.equal(tr(source), expected, source)
  // A sentence begins with a capital; a noun used inside it keeps its own case.
  assert.equal(tr('reference'), 'эталон')
})


test('ScanRuler 0.10.2 project errors preserve filenames and diagnostic paths', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('The project cannot hold a file named "деталь.jpé".'), 'В проект нельзя сохранить файл с именем «деталь.jpé».')
  assert.equal(tr('Malformed project: flat.sheets.section-1.datum.originPx.'), 'Повреждённый проект: flat.sheets.section-1.datum.originPx.')
  assert.equal(tr('Malformed project: duplicate or invalid archive member.'), 'Повреждённый проект: повторяющийся или неверный элемент архива.')
})


test('ScanRuler 0.11.1 project warnings translate the complete message', () => {
  const { tr } = load().window.scanrulerRu
  const one = tr('Project opened — part.scanruler. The surface of Cylinder 1 could not be found again — its saved fit stands (No points).')
  assert.match(one, /^Проект открыт — part.scanruler\. Не удалось повторно найти поверхность/)
  assert.doesNotMatch(one, /its saved fit|could not be found/)
  const many = tr('Project opened — part.scanruler. The surfaces of Cylinder 1 and Plane 2 could not be found again — their saved fits stand (No points).')
  assert.match(many, /сохранённые результаты аппроксимации/)
  const newer = tr('This project was saved by a newer version of ScanRuler — please reload the app to open it. It has construction "plane:future-method", which this version does not know.')
  assert.match(newer, /Не поддерживается способ построения: «plane:future-method»/)
})


test('ScanRuler 0.11.1 agent help preserves the port and commands', () => {
  const { tr } = load().window.scanrulerRu
  const source = `Nothing answers on port 7317 on this computer yet. Is the AI app running, with ScanRuler's connector (scanruler-mcp) on that port? "npx -y scanruler-mcp@latest --pair" prints the port and the token. In Safari, or where the browser will not let this site reach this computer, open the page "scanruler-mcp --serve" gives instead.`
  const result = tr(source)
  assert.match(result, /^На порту 7317 этого компьютера пока нет ответа/)
  assert.ok(result.includes('npx -y scanruler-mcp@latest --pair'))
  assert.ok(result.includes('scanruler-mcp --serve'))
  assert.doesNotMatch(result, /Nothing answers|Is the AI app|prints the port/)
})


test('ScanRuler 0.11.2 curvature readings, context menus and edited-copy notices', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('Curvature comb'), 'Гребёнка кривизны')
  assert.equal(tr('Copy reading'), 'Копировать показание')
  assert.equal(tr('Copy position'), 'Копировать координаты')
  assert.equal(tr('Remove pin'), 'Удалить закреплённое показание')
  assert.equal(tr('R 4.82 mm, convex (smoothed)'), 'R 4.82 мм, выпуклый участок (со сглаживанием)')
  assert.equal(tr('R 0.19 in, concave'), 'R 0.19 in, вогнутый участок')
  for (const [n, word] of [[1, 'edit'], [3, 'edits']]) {
    const s = tr(`Mesh Tools holds an edited copy of the scan (${n} ${word}) that is not in use — this workspace measures the scan as it was.`)
    assert.ok(s.includes(`(правок: ${n})`))
    assert.doesNotMatch(s, /Mesh Tools|workspace measures/)
  }
})

test('ScanRuler 0.11.4 translates nested reduction progress and stale preview measurements', () => {
  const { tr } = load().window.scanrulerRu
  const phase = tr('Reducing — pass 2, 6 points pinned: measuring scan to reduced mesh — 12 of 50 points')
  assert.match(phase, /проход 2/)
  assert.match(phase, /закреплено точек: 6/)
  assert.match(phase, /12 из 50/)
  assert.doesNotMatch(phase, /[a-z]/i)
  const preview = tr('1,024 triangles, edges left up to 1.25 mm; moved by up to 0.75 mm; 4 vertices beyond the scan stay. The settings have changed since: press Update.')
  assert.match(preview, /1,024.+1\.25 мм.+0\.75 мм.+4\..+Обновите предпросмотр/)
  assert.doesNotMatch(preview, /[a-z]/i)
})

test('reviewed labels preserve product names, STEP volume and file details', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('Solid Edge'), 'Solid Edge')
  assert.equal(tr('The file holds 12.5 mm³ of solid.'), 'Объём твёрдых тел в файле: 12,5 мм³.')
  assert.match(tr('The file holds 12.5 mm³ of solid, and faces without an inside — a surface body.'), /12,5 мм³\..*поверхностное тело/)
  assert.match(tr('Invalid OBJ face index on line 184.'), /строке 184 файла OBJ/)
  assert.equal(tr('No reference loaded'), 'Эталон не загружен')
})

test('ScanRuler 0.12.0 reports section counts, pitch and edited length', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('Magic extend'), 'Повторяющиеся секции')
  assert.equal(tr('−1 unit along X (10 mm pitch)'), 'Изменение числа секций: −1, направление X, шаг 10 мм')
  assert.equal(tr('Magic extend: repeats along X every 10.00 mm, about 4 units — and along Z.'), 'Направление повторения: X. Шаг: 10.00 мм. Примерное число секций: 4. Другие направления: Z.')
  assert.match(tr('Took 1 unit out along X, 10.00 mm apart — the part now reaches 42.00 mm along X. Ctrl+Z puts it back.'), /Удалено секций: 1.+42.00 мм/)
  assert.match(tr('Plane 1 created — the plane stays in hand for the next one; Esc or Cancel puts it down.'), /^Плоскость 1 — построение завершено\./)
  assert.equal(tr('50.00 × 50.00 mm patch'), 'Размер участка: 50.00 × 50.00 мм')
})

test('ScanRuler 0.12.1 keeps PDF names, page counts and wall limits', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('Image loaded — page 1 of 3 of sketch.v2.pdf.'), 'Загружено изображение с первой страницы файла «sketch.v2.pdf». Всего страниц: 3.')
  assert.match(tr('⚠ panel.pdf has no scanned image on its first page — this reads scans saved as PDF, not drawings made of lines and text.'), /^⚠ На первой странице файла «panel.pdf»/)
  assert.equal(tr('Scaled ×0.25, walls kept to 0.8 mm, tops and bottoms to 0.6 mm'), 'Масштаб ×0,25. Мин. толщина стенок — 0,8 мм, верха и дна — 0,6 мм.')
  assert.equal(tr('From a body'), 'От тела')
})

test('ScanRuler 0.12.2 origin rows name the selected plane and construction field', () => {
  const { tr } = load().window.scanrulerRu
  for (const plane of ['XY', 'XZ', 'YZ']) {
    assert.equal(tr('Hide the ' + plane + ' plane'), 'Скрыть плоскость ' + plane)
    assert.equal(tr('Let the ' + plane + ' plane go'), 'Снять выбор плоскости ' + plane)
    assert.equal(tr('Take the ' + plane + ' plane as Plane'), 'Выбрать плоскость ' + plane + ' для поля «Плоскость»')
  }
  assert.equal(tr('No mesh loaded'), 'Сетка не загружена')
})

test('open-mesh notices keep counts, dimensions and the direction of thickening', () => {
  const { tr } = load().window.scanrulerRu
  for (const [source, expected] of [
    ['The mesh is an open surface — 1 open rim — so it is thickened into a solid: a second skin 20 mm inward, and a wall round every rim.', /Граничных контуров: 1.*20 мм.*внутрь/],
    ['The mesh is an open surface — 12 open rims — so it is thickened into a solid: a second skin 0.25 in to both sides, and a wall round every rim.', /Граничных контуров: 12.*0.25.*поровну в обе стороны/],
    ['The scan is open across the plane, so 2 stretches of the cut will stay open — drawn grey on the part.', /незамкнутых участков сечения: 2/],
    ['The mesh has 3 open edges. Where it is a sheet rather than the skin of a solid it has no inside, and wraps to nothing unless grown.', /Граничных рёбер сетки: 3/],
    ['picked spread 0.24 mm', /Среднеквадратичное расстояние.*0.24 мм/],
  ]) assert.match(tr(source), expected)
})

test('connector status keeps the version and CAD terminology distinguishes thread types', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('Connected to the agent (scanruler-mcp 0.3.8).'), 'Агент подключён (scanruler-mcp 0.3.8).')
  assert.equal(tr('· a bore: a nut’s thread'), '· отверстие: внутренняя резьба')
  assert.equal(tr('· a boss: a bolt’s thread'), '· бобышка: наружная резьба')
  assert.equal(tr('12 fit points'), 'Точек интерполяции: 12')
})

test('native confirmations preserve names and the answer selected in the browser', () => {
  const calls = []
  const confirm = message => { calls.push(message); return false }
  const { window } = load('ru', {}, confirm)
  for (const [source, expected] of [
    ['Opening Shell  0.1.png replaces the image, and the 3 items measured on it — elements, dimensions, counts and notes — go with it. Continue?', /«Shell  0\.1\.png».*Измерений: 3/],
    ['Opening Body.step replaces the reference part. Lost with it: the best-fit alignment to it and 2 pins on its map. Continue?', /«Body\.step».*совмещения.*метки.*\(2\)/],
    ['Delete all 1 note for the agent? This cannot be undone.', /заметки для агента \(1\)/],
    ['Shell', /^Shell$/],
  ]) {
    assert.equal(window.confirm(source), false)
    assert.match(calls.at(-1), expected)
  }
  assert.equal(load('en', {}, confirm).window.confirm, confirm)
})

test('construction details and history preserve precision, axes, names and shortcuts', () => {
  const { tr } = load().window.scanrulerRu
  assert.match(tr('Shell: 20.000 mm offset from XY plane — linked, it follows its sources. Open it to unlink.'), /^Shell: смещение от плоскости XY на 20,000 мм\./)
  assert.equal(tr('along YZ plane, -0.125 in, tilted 15.0°'), 'По плоскости YZ, смещение -0,125 дюйм., наклон 15,0°')
  assert.equal(tr('Undone: 3D Measure: save element.'), 'Отменено: сохранение элемента в 3D-измерениях.')
  assert.equal(tr('Undo: Mesh Tools: stretch — Ctrl+Z'), 'Отменить: изменение длины сетки — Ctrl+Z')
  assert.equal(tr('Redo: 3D Measure: save element — Ctrl+Y / Ctrl+Shift+Z'), 'Повторить: сохранение элемента в 3D-измерениях — Ctrl+Y / Ctrl+Shift+Z')
  assert.match(tr('⚠ The mesh is not closed — 1 open edge and 2 edges shared by more than two triangles. A boolean needs a closed mesh: close it with Fill holes first.'), /Граничных рёбер: 1.*треугольников: 2.*«Заполнить отверстия»/)
  assert.equal(tr('Cut at Z'), 'Координата разреза по Z')
  assert.equal(tr('Open CASCADE Technology'), 'Open CASCADE Technology')
})

test('ScanRuler 0.12.3 preserves scale limits, fit precision and selection shortcuts', () => {
  const { tr } = load().window.scanrulerRu
  assert.match(tr('Click to set the bottom of the scale'), /нижнюю границу/)
  assert.equal(tr('⚠ open'), '⚠ Не замкнуто')
  assert.equal(tr('Islands, under 12.5 mm'), 'Фрагменты размером менее 12,5 мм')
  assert.equal(tr('⚠ Every piece of the scan is smaller than that — nothing would be left.'), '⚠ Все фрагменты сетки меньше заданного размера. После удаления сетка станет пустой.')
  assert.match(tr('Max and Min are set apart. Click to link them again, evenly either side of zero, as wide as the wider end'), /симметричной по большей/)
  for (const [middle, word] of [['centre', 'центра'], ['axis', 'оси']]) {
    const source = 'Free fit Ø 15.9997 mm (−0.3 µm) · ' + middle + ' moved 0.0 µm by holding it'
    assert.equal(tr(source), 'Диаметр без фиксации: 15,9997 мм (разница −0,3 мкм). При фиксации диаметра смещение ' + word + ': 0,0 мкм.')
  }
  assert.match(tr('The surface here fits a cylinder of Ø 16.000 mm, too far from the known Ø 40.000 mm to hold it — check the diameter, or that this is the cylinder meant.'), /16,000 мм.*40,000 мм/)
  assert.match(tr('Hover the part for a live reading; click to pin one where you need a number. Shift-drag a box to pin the highest reading in it, Ctrl-drag the lowest.'), /Shift.*максимум.*Ctrl.*минимум/)
  assert.match(tr('Cut from STEP to 0.002 mm. Pick an element type in the panel to start measuring.'), /STEP.*0,002 мм.*выберите/)
})

test('history tooltips preserve shortcuts, operation context and user-defined body names', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('Undo sketch edit — Ctrl+Z'), 'Отменить: правка эскиза — Ctrl+Z')
  assert.equal(tr('Redo network edit — Ctrl+Y / Ctrl+Shift+Z'), 'Повторить: правка сети поверхностей — Ctrl+Y / Ctrl+Shift+Z')
  assert.equal(tr('Undo: Deviation: set range linked — Ctrl+Z'), 'Отменить: изменение связи границ шкалы отклонений — Ctrl+Z')
  assert.equal(tr('Undone: Mesh Tools: set piece size.'), 'Отменено: изменение порога размера фрагментов.')
  assert.equal(tr('Redo: Thickness: add probe — ⌘+Y / ⌘+Shift+Z'), 'Повторить: закрепление значения толщины — ⌘+Y / ⌘+Shift+Z')
  assert.equal(tr('Undo: Mesh Tools: subtract Shell — Ctrl+Z'), 'Отменить: вычитание тел из сетки (Shell) — Ctrl+Z')
})

test('ScanRuler 0.13.0 reports chain order, empty cuts and zero-length extrusions', () => {
  const { tr } = load().window.scanrulerRu
  for (const order of ['', ' (the pieces 9, 8, 2 in that order)']) {
    const result = tr('⚠ Extruding: Building the sketch face: 1 of the 3 pieces of a chain' + order +
      ' do not meet the pieces before them end to end — the chain has a gap or is out of order.')
    assert.match(result, /^⚠ Элементов.*1 из 3.*разрыв/)
    assert.equal(result.includes('9, 8, 2'), Boolean(order))
  }
  assert.equal(tr('⚠ The extrusion has no length.'), '⚠ Длина выдавливания равна нулю.')
  assert.match(tr('Making the sheet: the sheet has no pieces.'), /нет элементов/)
  assert.match(tr('The cut takes the whole of Shell 1.2: nothing of it is left, and a feature after this one that works on it fails.'), /удаляет тело «Shell 1\.2»/)
})

test('shell diagnosis keeps body names, face IDs and coordinate precision', () => {
  const { tr } = load().window.scanrulerRu
  const message = '⚠ Read off the body before any shell was tried — outlined red on the part — where a wall of 1.5 mm is likeliest to fail: ' +
    'an edge is under a tenth of the wall — 0.071 mm at (39.98, 0.03, -5) between face 1 (plane, made by Shell 2.0 (feature 2)) and face 6 (plane)' +
    ": what a round leaves where it runs into a crease, or a sliver of a boolean — the wall's faces meet in a knot there."
  const translated = tr(message)
  assert.match(translated, /^⚠ .*1,5 мм.*0,071 мм.*\(39,98; 0,03; -5\).*гранями 1 .*«Shell 2\.0» № 2.* и 6 /)
  assert.doesNotMatch(translated, /edge|face|plane|feature|wall/)
  assert.match(tr('None of the faces this shell opens is found on Cover 3.1 now — every pick is optional and missed. Shelled so, it would be closed and hollow: pick the faces to open again, or give no faces for a closed hollow body.'), /«Cover 3\.1».*замкнутое полое тело/)
})

test('project names and reverse engineering feature titles', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('Project opened — shell.scanruler.'), 'Проект открыт — shell.scanruler.')
  assert.match(tr('New body · between planes · 1 profile of Sketch 1'), /между плоскостями.*Эскиз 1/)
  assert.match(tr('Cuts Solid 1 · 12 mm · 1 profile of Shell QA'), /Вырез из «Тело 1».*12 мм.*Shell QA/)
  assert.match(tr('1 mm wall — Solid 1 hollowed to a 1 mm wall, 0 faces opened: '), /Тело 1.*1 мм.*граней: 0/)
})

test('0.15 face marking, measurement details and project revisions', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('1,472 points marked'), 'Размечено точек: 1 472')
  assert.match(tr('σ 0.0200 mm · cylindricity 0.1158 mm · 1,467 of 1,472 points'), /0,0200 мм · цилиндричность 0,1158 мм · 1 467 из 1 472 точек/)
  assert.equal(tr('Project saved: Shell-001.scanruler — 1.25 MB.'), 'Проект сохранён: Shell-001.scanruler — 1,25 МБ.')
  assert.match(tr('Offset these 3 faces together by one distance — a cylinder in radius, any other face along its outward normal'), /граней: 3/)
  assert.equal(tr('Close note'), 'Закрыть заметку')
})
test('0.15 trim and move face keep counts, names and distances', () => {
  const { tr } = load().window.scanrulerRu
  assert.match(tr('⚠ Not closed. Red marks 4 open edges and 1 edge shared by more than two faces. 3 of 5 cut faces were kept. Create saves them as a surface body.'), /рёбер: 4.*граней: 1.*3 из 5.*поверхностное тело/)
  assert.match(tr('+2 mm · 3 faces — 3 faces of Solid 2 offset by 2 mm — cylinders in radius, the rest along their outward normals: A'), /Тело 2.*3.*2 мм/)
  assert.match(tr('Moving these faces would move a face not picked with them: A. A face tangent to a moved one moves with it — a round, and the wall past the round. Pick it too, or move a flat face or a whole cylinder, which moves on its own.'), /невыбранные грани \(1\): A/)
})
test('0.15.1 fold and display titles stay scoped to the known sections', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('Fold Elements away'), 'Свернуть раздел «Элементы»')
  assert.equal(tr('Open Deformation'), 'Развернуть раздел «Деформация»')
  assert.equal(tr('Fold Volume error away'), 'Свернуть раздел «Объёмная ошибка»')
  assert.equal(tr('Scan: how it is drawn'), 'Настройки отображения скана')
  assert.equal(tr('Reference: how it is drawn'), 'Настройки отображения эталона')
  assert.equal(tr('Fold user part away'), null)
})
test('0.15.1 scan import combines status clauses and preserves names, dimensions and counts', () => {
  const { tr } = load().window.scanrulerRu
  const ready = 'Pick an element type in the panel to start measuring.'
  const scale = 'Scale part, under Alignment, sets it from a length measured on the real part.'
  assert.match(tr(ready + ' It is 0.028 mm across — its units look off: ' + scale), /измерение.*0,028 мм.*Масштаб детали/)
  assert.match(tr(ready + ' Photogrammetry gives a part no true size: ' + scale), /измерение.*Фотограмметрия.*Масштаб детали/)
  assert.match(tr('Read in inches and converted to millimetres. Coloured from Shell 2.0.png. ' + ready), /дюймы.*миллиметры.*Shell 2\.0\.png.*измерение/)
  assert.match(tr('Cut from STEP to 0.05 mm. 2 surfaces did not convert — the part is open at 3 places. ' + ready), /0,05 мм.*2.*3.*измерение/)
  assert.match(tr('Large mesh (1,200,000 triangles) — fits may take a moment. Pick an element type to start.'), /1 200 000 треугольников/)
})

test('shell direction and wall thickness use localized units', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('Thicken 20 mm inward'), 'Утолщить внутрь на 20 мм')
  assert.equal(tr('Thicken 1.25 mm outward'), 'Утолщить наружу на 1,25 мм')
  assert.equal(tr('Thicken 2 mm to both sides'), 'Утолщить в обе стороны на 2 мм')
  assert.match(tr('Hollow with a 0.125 in wall'), /стенкой 0,125 дюйм\./)
})

test('Hole size preserves direction, units, count and operation type', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('Hole made 11.000 mm across, from 10.000 mm; the surface round it followed at 1,201 points.'), 'Диаметр отверстия изменён с 10,000 мм до 11,000 мм. Смещено точек прилегающей поверхности: 1 201.')
  assert.equal(tr('Boss made 1.5 in across, from 2 in, by a boolean.'), 'Диаметр выступа изменён с 2 дюйм. до 1,5 дюйм. булевой операцией.')
  assert.equal(tr('Hole made 11.000 mm across, from 10.000 mm; the surface round it followed at 0 points. Ctrl+Z puts it back.'), 'Диаметр отверстия изменён с 10,000 мм до 11,000 мм. Смещено точек прилегающей поверхности: 0. Для отмены нажмите Ctrl+Z.')
  assert.equal(tr('Boss made 28.000 mm across, from 30.000 mm, by a boolean. Ctrl+Z puts it back.'), 'Диаметр выступа изменён с 30,000 мм до 28,000 мм булевой операцией. Для отмены нажмите Ctrl+Z.')
  assert.equal(tr('Hole Ø10.00 mm made Ø11.00 mm'), 'Отверстие Ø10,00 мм → Ø11,00 мм')
  assert.equal(tr('Boss Ø30.00 mm made Ø28.00 mm by a boolean'), 'Выступ Ø30,00 мм → Ø28,00 мм (булева операция)')
  assert.equal(tr('Ø −2.00 mm'), 'Ø −2,00 мм')
  assert.equal(tr('Ø0.25 in'), 'Ø0,25 дюйм.')
  assert.equal(tr('Hole Ø10.obj'), null)
})

test('Hole size translates limits, split hint, help and history', () => {
  const { tr } = load().window.scanrulerRu
  assert.match(tr('That would run the hole into the surface round it. 18.42 mm is the largest it can be made.'), /Максимальный диаметр — 18,42 мм\.$/)
  assert.match(tr('That would fold the surface round the boss over itself. 0.1 in is the smallest it can be made.'), /Минимальный диаметр — 0,1 дюйм\.$/)
  assert.equal(tr('Click') + tr(' a hole or boss on the part — they are drawn green.'), 'Щёлкните по отверстию или выступу на детали. Они выделены зелёным.')
  assert.equal(tr('Mesh worker: bores'), 'Обработка сетки: поиск отверстий и выступов')
  assert.equal(tr('Mesh worker: set edited'), 'Обработка сетки: обновление рабочей копии')
  assert.equal(tr('More about Hole size'), 'Справка: «Диаметр»')
  assert.equal(tr('Undo: Mesh Tools: resize a hole — Ctrl+Z'), 'Отменить: изменение диаметра — Ctrl+Z')
  assert.equal(tr('Redone: Mesh Tools: choose how a hole is resized.'), 'Повторено: выбор способа изменения диаметра.')
})

test('manual marking keeps counts, targets, shortcuts and confirmation together', () => {
  const { tr } = load().window.scanrulerRu
  const rest = ' · right-drag rubs out · Shift-drag orbits · Esc to navigate, twice to discard'
  const hint = tr('Click a face to take it for the plane · 3,201 points marked' + rest + ' · Enter or middle-click creates it')
  assert.match(hint, /^Плоскость — щёлкните по грани · Отмечено точек: 3\u00a0201 .*Shift.*Esc.*Enter или средняя кнопка мыши — создать$/)
  assert.match(tr('Drag the brush over the cylinder · Ctrl-drag draws a straight line · 1 point marked' + rest + ' · Enter or middle-click saves it'), /Цилиндр.*Ctrl.*прямая.*точек: 1 .*сохранить$/)
  assert.match(tr('Draw a lasso around the round' + rest), /^Тор .*отменить$/)
  assert.match(tr('Drag a window over the surface to measure' + rest.replace('discard','close')), /^Измеряемая поверхность .*закрыть$/)
  assert.equal(tr('plane.step'), null)
})
test('plane preview preserves precision, units and point totals', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('20.18 × 20.18 mm patch · flatness 0.0000 mm · 3,201 of 3,201 points'), 'Участок 20,18 × 20,18 мм · Отклонение от плоскостности 0,0000 мм · Точек использовано: 3\u00a0201 из 3\u00a0201')
  assert.equal(tr('1.50 × 2.75 in patch · 7 of 9 points'), 'Участок 1,50 × 2,75 дюйм. · Точек использовано: 7 из 9')
  assert.equal(tr('74,882 triangles'), 'Треугольников: 74\u00a0882')
})

test('leaving manual marking with a selection keeps the navigation hint in Russian', () => {
  const { tr } = load().window.scanrulerRu
  const head = 'Marking off — orbit and pan as usual · pick a tool in the panel to mark'
  assert.match(tr(head + ' · 3,201 points marked · Esc discards the element · Enter or middle-click creates it'), /^Навигация.*Отмечено точек: 3\u00a0201 · Esc — отменить создание элемента · Enter.*создать$/)
  assert.match(tr(head + ' · Esc discards the changes · Enter or middle-click saves it'), /Esc — отменить изменения · Enter.*сохранить$/)
  assert.match(tr(head + ' · Esc closes'), /Esc — закрыть$/)
})

test('workspace activities and short worker status labels', () => {
  const { tr } = load().window.scanrulerRu
  for (const [en, ru] of [
    ['Loading the CAD kernel…', 'Загрузка CAD-ядра…'], ['Building the part…', 'Построение детали…'],
    ['Reducing the scan…', 'Упрощение сетки…'], ['Wrapping…', 'Построение оболочки…'], ['Trimming…', 'Обрезка…'],
    ['CAD kernel worker: reference', 'Подготовка сетки модели…'], ['CAD kernel worker: export step', 'Экспорт в STEP…'],
    ['Project worker: unpack', 'Распаковка проекта…'], ['CAD kernel worker: build', 'Построение детали…'],
    ['Project worker: pack', 'Упаковка проекта…'],
    ['Mesh worker: triangles', 'Подготовка треугольников сетки…'],
    ['Mesh worker: select', 'Выбор вершин в области…'],
    ['Mesh worker: remove islands', 'Удаление изолированных компонентов сетки…'],
    ['Mesh worker: edited deviation', 'Расчёт отклонений изменённой сетки от скана…'],
    ['Mesh worker: recrease edited', 'Обновление острых кромок изменённой сетки…'],
    ['Mesh worker: find break', 'Поиск поверхности излома…'],
    ['Mesh worker: reduce', 'Упрощение сетки…'], ['Mesh worker: trim to scan', 'Обрезка тела по скану…'],
    ['Wrap worker: wrap', 'Построение оболочки…'], ['Making the break a slab…', 'Создание тонкого слоя вдоль поверхности излома…']
  ]) assert.equal(tr(en), ru)
})

test('wrap progress keeps the stage, percent and pass, omitting the repeated heading only on the workspace card', async () => {
  let notify
  const context = {
    window: { __SCANRULER_RU_DICT: dict }, localStorage: { getItem: () => 'ru' },
    document: { documentElement: {}, addEventListener() {}, querySelector() {}, querySelectorAll: () => [] },
    MutationObserver: class { constructor(cb) { notify = cb } }
  }
  runInNewContext(runtime, context)
  const text = { nodeType: 3 }
  const el = { nodeType: 1, nodeName: 'SPAN', isConnected: true, childNodes: [text], getElementsByTagName: () => [],
    matches: s => s === '[data-test="workspace-busy"] .busynote' }
  text.parentNode = el
  for (const [source, expected] of [
    ['measuring the distance to the part, 0 %', 'Расчёт расстояний до детали, 0 %'],
    ['measuring the distance from the outside, 47 %', 'Расчёт расстояний от внешней области, 47 %'],
    ['building the wrap, 100 %', 'Формирование поверхности, 100 %'],
    ['snapping onto the part, 62 %', 'Привязка к поверхности детали, 62 %'],
    ['reducing the wrap, pass 3', 'Упрощение сетки, проход 3']
  ]) {
    text.nodeValue = 'Wrapping — ' + source + '…'
    assert.equal(context.window.scanrulerRu.tr(text.nodeValue), 'Построение оболочки — ' + expected[0].toLowerCase() + expected.slice(1) + '…')
    notify([{ type: 'characterData', target: text }])
    await Promise.resolve()
    assert.equal(text.nodeValue, expected + '…')
  }
})

test('Reverse STEP hand-off refusal and part identifiers', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('A sketch or a feature is open in the Reverse engineer: finish it or cancel it first.'), 'В разделе «Обратное проектирование» открыт эскиз или идёт редактирование операции. Сначала завершите редактирование или отмените его.')
  for (const id of ['TEST-01_P02', 'TEST-01_P02.step', 'TEST-01_P02.stp']) assert.equal(tr(id) ?? id, id)
})

test('STEP volume keeps precision and units without changing file names', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('1000.0 mm³'), '1000,0 мм³')
  assert.equal(tr('The file holds 16000.0 mm³ of solid.'), 'Объём твёрдых тел в файле: 16000,0 мм³.')
  assert.equal(tr('0.06102 in³'), '0,06102 дюйм³')
  assert.equal(tr('TEST-01_P02.1.step'), null)
})

test('imprint translates the version line without changing the product version or file names', () => {
  const { tr } = load().window.scanrulerRu
  for (const version of ['0.15.9', '0.15.10']) {
    const prefix = 'ScanRuler v' + version
    assert.equal(tr(prefix + ' — quote the number when reporting a problem.'), prefix + ' — укажите номер при сообщении о проблеме.')
    assert.equal(tr(prefix) ?? prefix, prefix)
    assert.equal(tr(prefix + '.step') ?? prefix + '.step', prefix + '.step')
  }
})
test('manual alignment and marking preserve axes, angles and display units', () => {
  const {tr} = load().window.scanrulerRu
  for (const axis of ['X', 'Y', 'Z']) {
    assert.equal(tr('Rotate about ' + axis + ' (°)'), 'Поворот вокруг ' + axis + ' (°)')
    for (const [en,ru] of [['mm','мм'],['in','дюйм.']]) {
      assert.equal(tr('Move ' + axis + ' (' + en + ')'), 'Сдвиг по ' + axis + ' (' + ru + ')')
      assert.equal(tr('Brush Ø (' + en + ')'), 'Ø кисти (' + ru + ')')
    }
  }
  assert.equal(tr('Import 1'), null)
  assert.equal(tr('Length 2'), null)
})

test('alignment proposal keeps the angles, area, orientation and shares', () => {
  const {tr} = load().window.scanrulerRu
  const change = ' Change a side or a direction below if it reads the part differently than you do.'
  const reads = [
    'Read off the scan: 45 % of the surface is faces square to these axes.',
    'Read off the scan: 45 % of the surface is faces square to these axes, 15 % more is wall running along them.',
    'Read off the scan: the main axis from the round walls (50 % of the surface), zero on that axis; 45 % of the surface is faces square to the axes.',
    'Read off the scan: the main axis from the round walls (50 % of the surface); 45 % of the surface is faces square to the axes.',
  ]
  for (const read of reads) {
    for (const base of ['its largest flat face','its flattest side','an end of its main axis','the side the scan is open on']) {
      const ending = ' The part stands on ' + base + ', its long side along X.' + change
      for (const square of ['', ' Its largest face (square to Y, 384 mm²) stands 0.000° off square; the faces square to each axis lean off it by X 0.10°, Y 0.02°, Z 0.31°, by area.', ' Squared to its largest face (square to Y, 1.5 in²) — it stands 0.12° off; the faces square to each axis lean off it by X 0.10°, Y 0.02°, Z 0.31°, by area.']) {
        const label = tr(read + square + ending)
        assert.doesNotMatch(label, /[a-z]{2}/i)
        assert.match(label, /45 %/)
        if (square) assert.match(label,/X 0,10°, Y 0,02°, Z 0,31°/)
        if (square.includes('mm²')) assert.match(label,/384 мм²/)
        if (square.includes('in²')) assert.match(label,/1,5 дюйм²/)
      }
    }
  }
})

test('symmetry preserves custom names and localizes measurements without changing the model', () => {
  const {tr} = load().window.scanrulerRu
  for (const source of ['the scan’s mirror plane (σ 0.003 mm, a loose match)', 'Length 2.5 (A)']) {
    const label = tr('Settled on ' + source + ': it is the XZ plane now — Y turned 45.00° onto its normal, the zero point moved 7.07 mm onto it. The steps below are this pose as points; change a side or a direction if it reads the part differently than you do.')
    assert.ok(label.includes(source.startsWith('the') ? 'σ 0,003 мм, низкая точность' : source))
    assert.match(label, /XZ.*Y.*45,00°.*7,07 мм/)
  }
  assert.equal(tr('On the scan 3.405 mm — asks for ×1.2, −1.25 % off the average'), 'На скане 3,405 мм — коэффициент ×1,2, отклонение от среднего −1,25 %')
  assert.match(tr('A factor of 0.00001 is out of reach — it must lie between 0.001 and 1000.'),/0,00001.*0,001.*1000/)
})

test('2D calibration keeps the precision, dpi, axes and pixel count', () => {
  const {tr} = load().window.scanrulerRu
  assert.equal(tr('1,440 × 860 px'),'1\u00a0440 × 860 пикс.')
  assert.equal(tr('Calibrated: 3.6911 px/mm (≈93.8 dpi).'),'Откалибровано: 3,6911 пикс./мм (≈93,8 dpi).')
  assert.equal(tr('Calibrated: X 99.87 · Y 99.90 px/in.'),'Откалибровано: X 99,87 · Y 99,90 пикс./дюйм.')
  assert.equal(tr('Calibrated: 93.80 px/in.'),'Откалибровано: 93,80 пикс./дюйм.')
})

test('alignment dropdown includes the number of points in the right place', () => {
  const {tr} = load().window.scanrulerRu
  for (const n of [2,3]) assert.equal(tr('+ Pick '+n+' points on the scan…'), '+ Выбрать '+n+' точки на скане…')
  assert.equal(tr('It is the part’s'),'Сторона детали')
})

test('0.15.11 single-workspace settings, file rejection and privacy notices', () => {
  const {tr} = load().window.scanrulerRu
  assert.match(tr('How the instrument looks and behaves. It holds for as long as this page is open: this tool keeps nothing in your browser.'), /пока открыта страница/)
  assert.match(tr('This tool opens a 3D model: STL, PLY, OBJ, 3MF, GLB or STEP.'), /только 3D-модели в форматах STL, PLY, OBJ, 3MF, GLB и STEP\./)
  const files = 'Your files are processed entirely in your browser and are never uploaded.'
  assert.equal(tr(files), 'Файлы обрабатываются только в вашем браузере и не отправляются на сервер.')
  assert.match(tr(files+' The tool keeps nothing on your device: no cookies, no settings, no copy of your work.'), /не сохраняет на устройстве файлы cookie, настройки или копии ваших данных/)
})

test('tool and site names stay verbatim and link wording is scoped to the imprint', async () => {
  let notify
  const context = {
    window: { __SCANRULER_RU_DICT: dict }, localStorage: { getItem: () => 'ru' },
    document: { documentElement: {}, addEventListener() {}, querySelector() {}, querySelectorAll: () => [] },
    MutationObserver: class { constructor(cb) { notify = cb } }
  }
  runInNewContext(runtime, context)
  const label = async (selector, source) => {
    const text = { nodeType: 3, nodeValue: source }
    text.parentNode = { nodeType: 1, nodeName: 'SPAN', isConnected: true, childNodes: [text], getElementsByTagName: () => [],
      matches: s => s === selector }
    notify([{ type: 'characterData', target: text }])
    await Promise.resolve()
    return text.nodeValue
  }
  for (const selector of ['[data-test="mark-smart"]', '[data-test="pick-smart"]', '.infocard p > b'])
    assert.equal(await label(selector, 'Smart'), 'Умный выбор')
  assert.equal(await label('span', 'Smart'), 'Smart')
  const site = '[data-test="imprint-site"]'
  const version = 'Plane v0.15.11 — quote the number when reporting a problem.'
  assert.equal(await label('[data-test="imprint-version"]', version), 'Plane v0.15.11 — укажите номер при сообщении о проблеме.')
  assert.equal(await label('[data-test="focus-bar"] .brand > b','Plane'), 'Plane')
  assert.equal(await label(site, 'This tool is part of Part.02. That site’s '), 'Этот инструмент — часть сайта «Part.02». См. ')
  assert.equal(await label(site+' > a', 'imprint'), 'выходные данные')
  assert.equal(await label(site+' > a', 'privacy policy'), 'политику конфиденциальности')
  assert.equal(await label(site, ' cover it.'), ' сайта.')
  assert.equal(await label('span', version), version)
  assert.equal(await label('span', 'privacy policy'), 'privacy policy')
})

test('sample download failures preserve the status code and warning icon', () => {
  const {tr} = load().window.scanrulerRu
  const prefix = 'The sample scan could not be fetched: '
  for (const sign of ['','⚠ ']) {
    assert.equal(tr(sign+prefix+'404 Not Found.'),sign+'Не удалось загрузить пример скана. Ошибка 404 — файл не найден.')
    assert.equal(tr(sign+prefix+'503.'),sign+'Не удалось загрузить пример скана. Ошибка 503.')
    assert.equal(tr(sign+prefix+'499 Custom Error.'),sign+'Не удалось загрузить пример скана. Ошибка 499 — Custom Error.')
    assert.match(tr(sign+'The sample scan could not be fetched. Check the connection and try again.'), /Проверьте подключение/)
  }
})

test('Smart distinguishes marking a patch from picking one for alignment', () => {
  const {tr} = load().window.scanrulerRu
  const prefix = 'Point at a triangle: the plane, cylinder or other surface it lies on lights up, and a click '
  assert.match(tr(prefix + 'marks it'), /отметить этот участок/)
  assert.match(tr(prefix + 'selects it'), /выделить этот участок для совмещения/)
  assert.match(tr('Left-click marks the patch that is lit, right-click rubs it out.'), /правая снимает отметку/)
  assert.equal(tr('Smart'), null)
})

test('Smart viewport hint retains targets, counters, navigation and confirmation', () => {
  const {tr} = load().window.scanrulerRu
  const hint = 'Click a lit patch to take it for the '
  const end = ' · right-drag rubs out · Shift-drag orbits · Esc to navigate, twice to '
  assert.match(tr(hint+'cylinder'+end+'discard'), /^Цилиндр — щёлкните по подсвеченному участку · ПКМ.*Shift.*Esc.*отменить$/)
  assert.match(tr(hint+'plane · 1 point marked'+end+'discard · Enter or middle-click creates it'), /Плоскость.*Отмечено точек: 1 .*Enter.*создать$/)
  assert.match(tr(hint+'sphere · 2,043 points marked'+end+'discard · Enter or middle-click saves it'), /Сфера.*2 043.*Enter.*сохранить$/)
  for (const target of ['surface to fit on','surface to measure'])
    assert.match(tr(hint+target+end+'close'), /подсвеченному участку.*закрыть$/)
  assert.equal(tr('Click a lit patch to take it for Smart.step'), null)
})

test('alignment counts keep thousands separate from decimal fractions', () => {
  const {tr} = load().window.scanrulerRu
  assert.match(tr('Reference loaded — 1,584 triangles. Check it is the right part, then align the scan to it.'), /Треугольников: 1 584\./)
  assert.equal(tr('2,345 points selected — only these are fitted'), 'Для совмещения выбрано точек: 2 345')
  assert.match(tr('1 point — too few to fit on, select more or clear it'), /^Точек: 1\./)
})

test('calibration, alignment and DXF help respect the selected units', () => {
  const {tr} = load().window.scanrulerRu
  for (const [unit, word] of [['in', 'дюймах'], ['mm', 'миллиметрах']]) {
    const dxf = Object.keys(dict).find(k => k.startsWith('Save the sheet as a DXF for CAD — ' + (unit === 'in' ? 'inches' : 'millimetres')))
    assert.ok(tr(dxf).includes(word))
    assert.ok(tr('How far to move the part ('+unit+') and how far to turn it (°) along the global axes.').includes(word))
  }
  assert.equal(tr('Agent: turned away'), 'Агент отклонил подключение')
  assert.equal(tr('Agent: listening'), 'Агент: ожидание подключения')
  assert.equal(tr('Agent: connected'), 'Агент подключён')
})

test('local alignment instructions keep both point counts and the orbit shortcut', () => {
  const {tr} = load().window.scanrulerRu
  assert.match(tr('Drag on the scan to mark the surface to fit on — at least 50 points. Right-drag rubs out, Shift-drag still orbits.'), /число точек: 50.*ПКМ.*Shift/)
  assert.match(tr('Mark more surface — a local fit needs at least 50 marked points, and this selection has 7.'), /совмещения: 50.*Отмечено: 7/)
  assert.match(tr('Select more surface — a fit needs at least 12 selected points, and this selection has 3. Clear the selection to fit on the whole scan.'), /12.*Выбрано: 3.*весь скан/)
})

test('0.15.14 marking hints preserve counts, modifiers and the previous right-drag bindings', () => {
  const {tr} = load().window.scanrulerRu
  for (const [count,display] of [['',''],[' · 1 point marked','1'],[' · 2,345 points marked','2 345']]) {
    const line = 'Drag the brush over the cylinder · Ctrl-drag draws a straight line'+count+' · Alt-drag rubs out · Shift-drag orbits · Esc to navigate, twice to discard · Enter or middle-click creates it'
    const ru = tr(line)
    assert.match(ru,/Цилиндр.*Ctrl.*Alt \+ ЛКМ.*Shift.*Esc.*Enter.*создать/)
    assert.equal(ru.includes('Отмечено точек:'),!!display)
    if (display) assert.ok(ru.includes('Отмечено точек: '+display))
    assert.match(tr(line.replace('Alt-drag','right-drag')),/ПКМ — стереть/)
  }
  for (const what of ['a lit patch','a face']) {
    assert.match(tr('Click '+what+' to take it for the surface to fit on · Alt-drag rubs out · Shift-drag orbits · Esc to navigate, twice to close'), /Alt.*щелчок ПКМ.*Shift.*Esc.*закрыть/)
  }
  assert.match(tr('Left-drag marks, Alt-drag rubs out.'), /Alt/)
  assert.doesNotMatch(tr('Left-drag marks, right-drag rubs out.'), /Alt/)
  const help = Object.keys(dict).find(k=>k.startsWith('While a tool is live it takes the plain left-drag'))
  for (const mod of ['Ctrl','⌘']) assert.ok(tr(help.replace('{0}',mod)).includes(mod))
  assert.match(tr('Drag on the scan to mark the surface to fit on — at least 50 points. Alt-drag rubs out, Shift-drag still orbits.'),/50.*Alt.*Shift/)
})
test('browser script is limited to the public ScanRuler site', () => {
  const header = readFileSync(new URL('scanruler-ru.user.js',root),'utf8').split('// ==/UserScript==')[0]
  assert.deepEqual([...header.matchAll(/^\/\/ @(?:match|include)\s+(\S+)/gm)].map(m=>m[1]),['https://scanruler.com/*'])
})

test('STL face count, grouped triangles and elapsed seconds', () => {
  const { tr } = load().window.scanrulerRu
  assert.equal(tr('7 faces on 1,584 triangles · 0.2 s'), 'Граней: 7 · треугольников: 1 584 · 0,2 с')
  assert.equal(tr('1 face found on 10 triangles.'), 'Найдено граней: 1 · треугольников: 10.')
})
