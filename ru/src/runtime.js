/* ScanRuler RU — русификатор интерфейса ScanRuler (https://github.com/CNCKitchen/scanruler).
 * Работает поверх готовой сборки: следит за DOM и заменяет английские
 * тексты на русские по словарю. Исходники ScanRuler не меняются.
 * Alt+Shift+L — переключить язык (RU ⇄ EN).
 * SPDX-License-Identifier: AGPL-3.0-only */
(function () {
  'use strict'
  if (window.__scanrulerRuLoaded) return
  window.__scanrulerRuLoaded = true

  var LS = 'scanruler.lang'
  var lang = 'ru'
  try { lang = localStorage.getItem(LS) || 'ru' } catch (e) {}

  try {
    var requested = new URLSearchParams(location.search).get('lang')
    if (['en', 'ru', 'de'].includes(requested)) lang = requested
  } catch (e) {}
  function toggle() {
    if (lang !== 'de') { switchOverlay(lang === 'ru' ? 'en' : 'ru'); return }
    var select = document.querySelector('select[data-test="language"]')
    if (select) {
      select.value = 'ru'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    } else {
      try { localStorage.setItem(LS, 'ru') } catch (e) {}
      location.reload()
    }
  }
  document.addEventListener('keydown', function (e) {
    if (e.altKey && e.shiftKey && (e.code === 'KeyL')) { e.preventDefault(); toggle() }
  }, true)
  var api = window.scanrulerRu = { lang: lang, toggle: toggle, missing: function () { return Array.from(missing) } }
  var missing = new Set()
  document.documentElement.lang = lang

  var DICT = window.__SCANRULER_RU_DICT || {}
  var exact = new Map()
  var tplByWord = new Map()   // first word of the literal head → [tpl]
  var tplLoose = []           // templates that start with a placeholder
  var norm = function (s) { return s.replace(/\s+/g, ' ').trim() }
  var esc = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }

  Object.keys(DICT).forEach(function (k) {
    var v = DICT[k]
    if (!v) return
    var key = norm(k)
    if (!/\{\d+\}/.test(key)) { exact.set(key, v); return }
    // a template needs real words of its own, or it would match anything
    if (key.replace(/\{\d+\}/g, '').replace(/[^A-Za-z]/g, '').length < 2) return
    var parts = key.split(/\{(\d+)\}/)  // lit, idx, lit, idx, lit
    // A count — "{0} points" → "Точек: {0}", "{0} element{1}" — takes a number
    // only, or "Redone: save element" would read as a count of elements.
    var numeric = {}
    var lead = /^\{(\d+)\}/.exec(key)
    if (lead && v.indexOf(': {' + lead[1] + '}') >= 0) numeric[lead[1]] = true
    key.replace(/\{(\d+)\} [a-z]+\{\d+\}/g, function (_, n) { numeric[n] = true })
    var re = '^', order = [], longest = ''
    for (var i = 0; i < parts.length; i++) {
      if (i % 2 === 0) { re += esc(parts[i]); if (parts[i].length > longest.length) longest = parts[i] }
      else { re += numeric[parts[i]] ? '([\\d−+-][\\d.,  ]*)' : '([\\s\\S]*?)'; order.push(+parts[i]) }
    }
    var t = { re: new RegExp(re + '$'), order: order, out: v, need: longest, generic: /^(and|of|on|at|by|in|the)$/.test(norm(key.replace(/\{\d+\}/g, ''))), lits: parts.filter(function (_, i) { return i % 2 === 0 }).join('').length }
    var head = parts[0]
    if (head.length >= 2) {
      var w = head.split(' ')[0] || head
      if (!tplByWord.has(w)) tplByWord.set(w, [])
      tplByWord.get(w).push(t)
    } else tplLoose.push(t)
  })
  var sortT = function (a, b) { return b.lits - a.lits }
  tplByWord.forEach(function (l) { l.sort(sortT) }); tplLoose.sort(sortT)
  api.size = exact.size

  function applyTpl(list, s) {
    for (var i = 0; i < list.length; i++) {
      var t = list[i]
      if (t.need && s.indexOf(t.need) < 0) continue
      var m = t.re.exec(s)
      if (!m) continue
      var vals = {}, incomplete = false
      for (var j = 0; j < t.order.length; j++) {
        var g = m[j + 1]
        var translated = g && g !== s ? trCore(g, true) : null
        // A bare preposition must not turn an unknown sentence into mixed RU/EN.
        if (t.generic && /[A-Za-z]{2}/.test(g) && translated == null) incomplete = true
        vals[t.order[j]] = translated || g
      }
      if (incomplete) continue
      return t.out.replace(/\{(\d+)\}/g, function (_, n) { return vals[n] != null ? vals[n] : '' })
    }
    return null
  }
  var cache = new Map()
  function trCore(s, inner) {
    if (!s || !/[A-Za-z]{2}/.test(s)) return null
    var cacheKey = (inner ? 'inner:' : 'outer:') + s
    if (cache.has(cacheKey)) return cache.get(cacheKey)
    var r = exact.get(s)
    if (r == null) {
      var w = s.split(' ')[0]
      var l = tplByWord.get(w)
      // a head literal can end mid-word: "Fit {0}" is keyed "Fit", "Ø{0}" by "Ø{0}"
      if (l) r = applyTpl(l, s)
      if (r == null) {
        for (var k = Math.min(w.length, 12); r == null && k >= 2; k--) {
          var l2 = tplByWord.get(w.slice(0, k)); if (l2 && l2 !== l) r = applyTpl(l2, s)
        }
      }
      if (r == null) r = applyTpl(tplLoose, s)
      // "3D Measure: save element" — a label made of labels
      if (r == null && inner && s.indexOf(': ') > 0) {
        var bits = s.split(': '), any = false
        for (var b = 0; b < bits.length; b++) { var tb = exact.get(bits[b]); if (tb != null) { bits[b] = tb; any = true } }
        if (any) r = bits.join(': ')
      }
      // "Text." / "Text:" when only "Text" is known
      if (r == null) {
        var p = /^(.*?)([.:…,;!?]+)$/.exec(s)
        if (p && exact.has(p[1])) r = exact.get(p[1]) + p[2]
      }
      // Capitalised variant of a known lowercase fragment and the reverse
      if (r == null) {
        var lc = s.charAt(0).toLowerCase() + s.slice(1), uc = s.charAt(0).toUpperCase() + s.slice(1)
        if (lc !== s && exact.has(lc)) { r = exact.get(lc); r = r.charAt(0).toUpperCase() + r.slice(1) }
        else if (uc !== s && exact.has(uc)) { r = exact.get(uc); r = r.charAt(0).toLowerCase() + r.slice(1) }
      }
    }
    if (r == null && !inner && s.length < 300) missing.add(s)
    if (cache.size > 20000) cache.clear()
    cache.set(cacheKey, r)
    return r
  }
  function tr(raw) {
    if (!raw || !/[A-Za-z]{2}/.test(raw)) return null
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw)
    var core = norm(m[2])
    var r = structuredText(m[2]) || trCore(core, false)
    if (r && /^(Centre [−+\d.-]+ (?:mm|in) off the datum axis$|Scaled ×|Put [−+\d.-]+ (?:mm|in) in at [XYZ] )/.test(core)) r = displayLength(r)
    if (r && /^(Free fit Ø |The surface here fits a (?:cylinder|sphere) of Ø |Cut from STEP to |Islands, under )/.test(core)) {
      r = displayLength(r).replace(/ µm/g, ' мкм')
    }
    if (r && /^Mirrored the part across (XY|YZ|XZ) plane, /.test(core)) r = r.replace(/(XY|YZ|XZ) plane,/, 'плоскости $1,')
    if (r && /^(?:The file holds )?[\d.]+ (?:mm|in)³(?: of solid.*)?$/.test(core)) {
      r = r.replace(/(\d)\.(\d+)(?= (?:мм|дюйм)³)/g, '$1,$2')
    }
    if (r && /^(?:[\d, ]+ triangles? · STEP at |Reference loaded — |×[\d.e+-]+ — the part |A factor of |The lengths disagree by up to )/.test(core)) r = displayLength(r)
    if (r && /^(?:Reference loaded — |[\d,]+ points (?:selected —|— too few))/.test(core)) {
      r = r.replace(/(Треугольников: |точек: |Точек: )([\d,]+)/, function (_, label, count) {
        return label + count.replace(/,/g, '\u00a0')
      })
    }
    if (r && core.endsWith('. Settings → Agents.')) r = r.replace('.. Настройки', '. Настройки')
    if (r && core.includes('saved fit') && core.includes('could not be found again')) r = r.replace(/\.\)\./g, ').')
    return r == null ? null : m[1] + r + m[3]
  }
  api.tr = tr

  // ScanRuler builds these messages outside the DOM. File names are opaque.
  function confirmation(s) {
    if (typeof s !== 'string') return s
    if (s === 'Start a new project? The changes in this one that are not saved are lost.' ||
        s === 'Opening a project replaces the measurements in this session. Continue?') return exact.get(s) || s
    var m = /^Opening ([\s\S]+) replaces the scan, and the (?:measurement|(\d+) measurements) on it — elements, dimensions and sections — go with it\. Continue\?$/.exec(s)
    if (m) return 'Заменить текущий скан файлом «' + m[1] + '»? Будут удалены связанные элементы, размеры и сечения. Измерений: ' + (m[2] || '1') + '.'
    m = /^Opening ([\s\S]+) replaces the image, and the (?:item|(\d+) items) measured on it — elements, dimensions, counts and notes — go with it\. Continue\?$/.exec(s)
    if (m) return 'Заменить изображение файлом «' + m[1] + '»? Будут удалены связанные элементы, размеры, результаты подсчёта и заметки. Измерений: ' + (m[2] || '1') + '.'
    m = /^Opening ([\s\S]+) replaces the reference part\. Lost with it: (the best-fit alignment to it)?(?: and )?(?:(the pin|(\d+) pins) on its map)?\. Continue\?$/.exec(s)
    if (m && (m[2] || m[3])) {
      var lost = []
      if (m[2]) lost.push('выравнивание методом наилучшего совмещения')
      if (m[3]) lost.push('метки на карте отклонений (' + (m[4] || '1') + ')')
      return 'Заменить эталон файлом «' + m[1] + '»? Будут потеряны следующие результаты: ' + lost.join(' и ') + '.'
    }
    m = /^Delete all (\d+) notes? for the agent\? This cannot be undone\.$/.exec(s)
    return m ? 'Удалить все заметки для агента (' + m[1] + ')? Это действие нельзя отменить.' : s
  }
  var nativeConfirm = window.confirm
  function confirmRu(message) { return nativeConfirm.call(window, confirmation(message)) }
  if (lang === 'ru' && typeof nativeConfirm === 'function') window.confirm = confirmRu

  // The expression grammar has its own vocabulary. A parameter or function
  // name may coincide with a UI label, such as Shell, and must stay literal.
  var expressionDict = window.__SCANRULER_RU_EXPRESSIONS || {}
  var expressionRules = Object.keys(expressionDict).filter(function (key) { return key.includes('{') }).map(function (key) {
    var parts = key.split(/\{\d+\}/g)
    return { key: key, re: new RegExp('^' + parts.map(esc).join('(.*?)') + '$'),
      length: parts.join('').length }
  }).sort(function (a, b) { return b.length - a.length })
  function expressionText(s) {
    if (Object.hasOwn(expressionDict, s)) return expressionDict[s]
    for (var rule of expressionRules) {
      var m = rule.re.exec(s)
      if (!m) continue
      return expressionDict[rule.key].replace(/\{(\d+)\}/g, function (_, index) {
        var value = m[Number(index) + 1]
        if (rule.key.includes('“') || (index === '0' && rule.key.startsWith('{0}()'))) return value
        return expressionText(value.trim()) || value
      }).trimEnd()
    }
    return null
  }

  function displayName(s) {
    return /^(Plane|Sphere|Circle|Point|Line|Cylinder|Cone|Slot|Section|Axis|Ellipse|Arc|Distance|Angle) \d+$/.test(s) ? (trCore(s, true) || s) : s
  }
  function displayLength(s) {
    return s.replace(/(\d)\.(\d)/g, '$1,$2').replace(/ mm$/, ' мм').replace(/ in$/, ' дюйм.')
  }
  function locationName(s) {
    var axis = /^(XY|XZ|YZ) plane$/.exec(s)
    return axis ? 'плоскости ' + axis[1] : 'элемента «' + displayName(s) + '»'
  }
  // The kernel combines several findings, trial results and the original
  // failure in one warning. Keep feature names opaque while formatting values.
  function shellReport(s) {
    var names = []
    function keep(name) {
      names.push(name)
      return '\uE000' + (names.length - 1) + '\uE001'
    }
    var surfaces = {
      plane: 'плоскость', cylinder: 'цилиндр', cone: 'конус', sphere: 'сфера', torus: 'тор',
      'B-spline': 'B-сплайн', 'Bézier': 'поверхность Безье', 'offset surface': 'эквидистантная поверхность',
      'surface of revolution': 'поверхность вращения', 'extruded surface': 'поверхность выдавливания'
    }
    return s
      .replace(/None of the faces this shell opens is found on (.+?) now — every pick is optional and missed\. Shelled so, it would be closed and hollow: pick the faces to open again, or give no faces for a closed hollow body\./g,
        function (_, name) { return 'На теле «' + keep(name) + '» не найдена ни одна из граней, выбранных для удаления. Все условия выбора были необязательными. Выберите грани заново или очистите выбор, чтобы получить замкнутое полое тело.' })
      .replace(/made by (.+?) \(feature (\d+)\)/g, function (_, name, id) { return 'операция «' + keep(name) + '» № ' + id })
      .replace(/made by feature (\d+)/g, 'операция № $1')
      .replace(/face (\d+|\?)(?: \(([^,()]+))?/g, function (_, id, kind) {
        return 'грань ' + id + (kind ? ' (' + (surfaces[kind] || kind) : '')
      })
      .replace(/Read off the body before any shell was tried — outlined red on the part — where a wall of ([\d.]+) mm is likeliest to fail: /,
        'Участки, на которых возможны ошибки при построении оболочки толщиной $1 мм, выделены красным до начала расчёта. ')
      .replace(/(?:two faces meet|(\d+) times two faces meet) at a few degrees where they would run on tangent — /g,
        function (_, n) { return 'Стыков с небольшим отклонением от касательности: ' + (n || '1') + '. ' })
      .replace(': pieces of a profile joined but not held tangent, as a refit leaves them. Hold them tangent in the sketch (its answer lists them under kinks), and the crease goes, and with it the short edge a round leaves there',
        '. Элементы профиля соединены без касательности. Задайте касательность в эскизе в местах из списка kinks. Это устранит излом и короткое ребро, возникающее при скруглении')
      .replace(/(?:an edge is|(\d+) edges are) under a tenth of the wall — /g,
        function (_, n) { return 'Рёбер короче десятой доли толщины стенки: ' + (n || '1') + '. ' })
      .replace(": what a round leaves where it runs into a crease, or a sliver of a boolean — the wall's faces meet in a knot there",
        '. Короткие рёбра возникают при скруглении излома или после булевой операции. При смещении грани стенки здесь пересекаются')
      .replace(/(?:a face is|(\d+) faces are) under a tenth of the wall wide — /g,
        function (_, n) { return 'Граней шириной менее десятой доли толщины стенки: ' + (n || '1') + '. ' })
      .replace(": a round's run-out or a boolean's sliver, which the wall's offset loses — take it out where it was made, or round less",
        '. Узкая грань в конце скругления или после булевой операции исчезает при смещении. Устраните её в исходной операции или уменьшите радиус скругления')
      .replace("What the shell's tries found: ", 'Результаты пробного построения оболочки. ')
      .replace(/A wall of ([\d.]+) mm does not fit the body( even with no face opened)?: /g, function (_, size, closed) {
        return 'Не удалось построить оболочку толщиной ' + size + ' мм' + (closed ? ' даже без удаления граней' : '') + '. '
      })
      .replace(/the kernel's offset failed(.*?), no thin spot found, and every face of it offsets inward by ([\d.]+) mm alone/g,
        'Ядро не смогло сместить грани$1. Тонких участков не найдено. Каждая грань по отдельности смещается внутрь на $2 мм')
      .replace(' — so it fails where faces meet: an edge or a corner the offset faces cannot be joined at, or a face narrower than the wall.',
        '. Проверьте стыки граней. После смещения грани могут не соединяться на ребре или в вершине. Ширина грани также может оказаться меньше толщины стенки.')
      .replace(/ \(the first (\d+) of its (\d+) curved faces tried\)/g, ' (проверено криволинейных граней: $1 из $2)')
      .replace(/(?:a face of it offsets|(\d+) faces of it offset) inward by less than the wall alone/g,
        function (_, n) { return 'Граней, которые нельзя сместить внутрь на толщину стенки: ' + (n || '1') })
      .replace(/ by ([\d.]+) mm at most — /g, ' — предельное смещение $1 мм. ')
      .replace(/it curves tighter than that at (.+?), where its offset folds over itself/g, 'В точке $1 радиус кривизны меньше смещения, поэтому поверхность пересекает сама себя')
      .replace(/the kernel refuses its offset past that/g, 'При большем смещении ядро не может построить поверхность')
      .replace(/ — outlined red on the part/g, ' — выделено красным на детали')
      .replace(/the body is thinner than two walls \(([\d.]+) mm\) at /g, 'Толщина тела меньше удвоенной толщины стенки ($1 мм) в точке ')
      .replace(/, and at /g, ', а также в точке ')
      .replace(/, ([\d.]+) mm thick/g, ', толщина $1 мм')
      .replace(/ — marked red on the part/g, ' — отмечено красным на детали')
      .replace(/It hollows at a wall of up to ([\d.]+) mm\./g, 'Оболочку можно построить при толщине стенки до $1 мм.')
      .replace('It does not hollow at any wall.', 'Ни при одной из проверенных толщин построить оболочку не удалось.')
      .replace(/It hollows at a wall of ([\d.]+) mm at least — not bisected further: /g, 'Оболочку удалось построить при толщине стенки $1 мм. Верхнюю границу не уточняли. ')
      .replace(/Not bisected: /g, 'Предельную толщину не определяли. ')
      .replace(/over budget \(a try takes about (\d+) (m?s), the diagnosis (\d+) (m?s) at most\)/g, function (_, trial, unit, total, limit) {
        return 'Превышено время диагностики (одна попытка занимает около ' + trial + (unit === 'ms' ? ' мс' : ' с') +
          ', лимит на всю диагностику ' + total + (limit === 'ms' ? ' мс' : ' с') + ')'
      })
      .replace(/No wall of ([\d.]+) mm fits where the body is under ([\d.]+) mm: /g, 'Стенку толщиной $1 мм нельзя построить там, где толщина тела меньше $2 мм. ')
      .replace(/(?:shell before (.+?), or )?cut an inner body \(a sketch's inset, offsetBody\) from it instead\./g, function (_, before) {
        return (before ? 'Постройте оболочку до операции ' + before + ' или вычтите' : 'Вычтите') +
          ' внутреннее тело, построенное по смещённому контуру эскиза или командой offsetBody.'
      })
      .replace("Shelling: the kernel's offset of the body inward by the wall failed (offset: operation failed, with no result)", 'При построении оболочки ядру не удалось сместить поверхность тела внутрь на толщину стенки. Операция не дала результата.')
      .replace('Shelling: the wall is as thick as the body — nothing is left inside to take away', 'Толщина стенки равна толщине тела. Внутри не остаётся материала для удаления.')
      .replace(/\. грань /g, '. Грань ')
      .replace(/; and (\d+) more/g, ', ещё $1').replace(/; and /g, '. ')
      .replace(/ between грань (.+?) and грань /g, ' между гранями $1 и ').replace(/ on грань /g, ' на грани ')
      .replace(/ and грань /g, ' и грань ').replace(/, ([\d.]+) mm wide at /g, ', ширина $1 мм в точке ')
      .replace(/ at ([\d.]+)° at /g, ' под углом $1° в точке ').replace(/ mm at /g, ' мм в точке ')
      .replace(/\(([-\d.]+), ([-\d.]+), ([-\d.]+)\)/g, '($1; $2; $3)')
      .replace(/(\d)\.(\d)/g, '$1,$2')
      .replace(/\uE000(\d+)\uE001/g, function (_, i) { return names[i] })
  }
  function buildMessage(s) {
    if (/^(Read off the body before any shell was tried|A wall of [\d.]+ mm does not fit the body|None of the faces this shell opens is found on )/.test(s)) return shellReport(s)
    if (s.startsWith('The cut takes the whole of ')) {
      return s.replace(/The cut takes the whole of (.+?): nothing of it is left, and a feature after this one that works on it fails\./g,
        'Вырез полностью удаляет тело «$1». Последующие операции, использующие это тело, завершатся ошибкой.')
    }
    var chain = /^(?:(?:Building the sketch face|Making the sheet|Extruding): )*(\d+) of the (\d+) pieces of a chain(?: \(the pieces ([\d, ]+) in that order\))? do not meet the pieces before them end to end — the chain has a gap or is out of order\.$/.exec(s)
    if (chain) return 'Элементов, не соединённых с предыдущими по концам: ' + chain[1] + ' из ' + chain[2] + '. ' +
      (chain[3] ? 'Порядок элементов: ' + chain[3] + '. ' : '') + 'В цепочке есть разрыв или нарушен порядок элементов.'
    return null
  }
  function featureName(s) {
    return /^[A-Z][a-zA-Z ]* \d+$/.test(s) ? (trCore(s, true) || s) : s
  }
  function bodyName(s) {
    return /^Solid \d+$/.test(s) ? 'Тело ' + s.slice(6) : s
  }
  function featureMessage(s) {
    var move = /^A Move face on the body: the faces round (?:them|it) run on or are cut back to meet (?:them|it), and a round on (?:their rims|its rim) stays where it is(.*)$/.exec(s)
    if (move) return 'Операция «Сдвиг грани» продлевает или обрезает соседние грани до новой границы. Скругление на кромке остаётся на месте.' + move[1]
      .replace(/ — tick the box to change (.+?) instead, and they do\./, ' Чтобы скругления тоже сместились, установите флажок для изменения операции «$1».')
      .replace(/ — what made (?:them|it) cannot be changed instead, since (.+)\.$/, function (_, reason) { return ' Нельзя изменить исходную операцию. Причина — ' + (trCore(reason, true) || reason) + '.' })
    var count = /^([\d,]+) points? marked$/.exec(s)
    if (count) return 'Размечено точек: ' + count[1].replace(/,/g, ' ')
    var fitting = /^Fitting ((?:Plane|Sphere|Circle|Point|Line|Cylinder|Cone|Torus) \d+)$/.exec(s)
    if (fitting) return 'Вписывание элемента «' + (trCore(fitting[1], true) || fitting[1]) + '»'
    if (/^σ [\d.]+ (mm|in) · /.test(s)) {
      var labels = {cylindricity:'цилиндричность', flatness:'плоскостность', sphericity:'сферичность', circularity:'круглость', length:'длина', arc:'дуга', min:'мин.', max:'макс.', ring:'кольцо', tube:'трубка', round:'скругление', 'free Ø':'свободный Ø', 'Ø held':'Ø зафиксирован'}
      return s.replace(/([\d,]+) of ([\d,]+) points?$/, function (_, used, total) {
        return (used + ' из ' + total).replace(/,/g, ' ') + ' точек'
      }).replace(/\b(cylindricity|flatness|sphericity|circularity|length|arc|min|max|ring|tube|round)\b|free Ø|Ø held/g, function (k) { return labels[k] })
        .replace(/ mm\b/g, ' мм').replace(/ in\b/g, ' дюйм.').replace(/(\d)\.(\d)/g, '$1,$2')
    }
    var m = /^Project saved: (.+) — ([\d.]+) MB\.$/.exec(s)
    if (m) return 'Проект сохранён: ' + m[1] + ' — ' + displayLength(m[2]) + ' МБ.'
    m = /^Closed solid of (.+) from (\d+) of the (\d+) cut faces\.$/.exec(s)
    if (m) return 'Замкнутое тело объёмом ' + m[1].replace('mm³', 'мм³').replace('in³', 'дюйм³') + '. Использовано граней после обрезки: ' + m[2] + ' из ' + m[3] + '.'
    m = /^⚠ Not closed\. (?:Red marks (.+?)\. )?(\d+) of (\d+) cut faces were kept\. Create saves them as a surface body\.$/.exec(s)
    if (m) return '⚠ Оболочка не замкнута. ' + (m[1] ? 'Красным выделены проблемные рёбра. ' + m[1].replace(/(\d+) open edges?/, 'Граничных рёбер: $1').replace(' and ', '. ').replace(/(\d+) edges? shared by more than two faces/, 'Рёбер, общих более чем для двух граней: $1') + '. ' : '') + 'После обрезки оставлено граней: ' + m[2] + ' из ' + m[3] + '. Нажмите «Создать», чтобы сохранить их как поверхностное тело.'
    m = /^(?:⚠ )?Moving (?:this face|these faces) would move (a face|\d+ faces) not picked with (?:it|them): (.+)\. A face tangent .+/.exec(s)
    var kernel = /^(?:⚠ )?Moving the faces: (a face|\d+ faces) not picked would move with (?:it|them) — the kernel .+/.exec(s)
    if (m || kernel) {
      var count = (m || kernel)[1].split(' ')[0]
      return (s.startsWith('⚠') ? '⚠ ' : '') + 'Сместятся также невыбранные грани (' + (count === 'a' ? '1' : count) + ')' + (m ? ': ' + (trCore(m[2], true) || m[2]) : '') + '. Вместе с выбранной гранью смещаются касательные к ней поверхности, включая скругление и стенку за ним. Выберите их тоже или сместите отдельно плоскую грань либо весь цилиндр.'
    }
    m = /^(?:[+−\d.-]+ (?:mm|in) · \d+ faces — )?(\d+) faces of (.+?) offset by (.+?) — cylinders in radius, the rest along their outward normals: (.+)$/.exec(s)
    if (m) return 'Смещено граней тела «' + bodyName(m[2]) + '»: ' + m[1] + '. Смещение на ' + displayLength(m[3]) + ' для цилиндров по радиусу, для остальных граней вдоль внешней нормали. ' + (trCore(m[4], true) || m[4])
    return null
  }
  // scanImport joins file, conversion, measurement and scale notices in one
  // node. Match complete clauses so dots in filenames and decimals survive.
  function scanStatus(s) {
    var ready = 'Pick an element type in the panel to start measuring.'
    if (!s.includes(ready) && !s.includes('triangles) — fits may take a moment.')) return null
    var m = /^(.*?)(Pick an element type in the panel to start measuring\.|Large mesh \(([\d,]+) triangles\) — fits may take a moment\. Pick an element type to start\.)(.*)$/.exec(s)
    if (!m) return null
    var prefix = m[1].trim(), parts = []
    function consume(pattern, render) {
      var found = pattern.exec(prefix)
      if (!found) return
      parts.push(render(found))
      prefix = prefix.slice(found[0].length).trim()
    }
    consume(/^Read in (.+?) and converted to millimetres\./, function (x) {
      var unit = {metres: 'м', centimetres: 'см', inches: 'дюймы'}[x[1]] || x[1]
      return 'Исходные единицы — ' + unit + '. Размеры переведены в миллиметры.'
    })
    consume(/^Coloured from (.+)\.$/, function (x) { return 'Цвета загружены из файлов: ' + x[1] + '.' })
    consume(/^This OBJ has a texture \((.+)\) that did not come with it — open the OBJ, its \.mtl and the image together \(select all three, or drop their folder\) to see the scan in colour\./, function (x) {
      return 'Не загружена текстура OBJ (' + x[1] + '). Чтобы увидеть скан в цвете, откройте вместе OBJ, его файл .mtl и изображение или перетащите папку с ними.'
    })
    consume(/^Cut from STEP to ([\d.]+ (?:mm|in|µm))\./, function (x) { return 'Сетка построена по STEP с допуском ' + displayLength(x[1]).replace(' µm', ' мкм') + '.' })
    consume(/^(?:(\d[\d,]*) surfaces? did not convert|The conversion is incomplete)(?: — the part is open at (one|[\d,]+) places?)?\./, function (x) {
      return (x[1] ? 'Не удалось преобразовать поверхностей: ' + x[1].replace(/,/g, ' ') + '.' : 'Преобразование выполнено не полностью.') +
        (x[2] ? ' Незамкнутых участков: ' + (x[2] === 'one' ? '1' : x[2].replace(/,/g, ' ')) + '.' : '')
    })
    if (prefix) return null
    parts.push(m[3] ? 'Крупная сетка (' + m[3].replace(/,/g, ' ') + ' треугольников). Вписывание может занять некоторое время. Выберите тип элемента, чтобы начать.' : exact.get(ready))
    if (m[4]) {
      var rest = m[4].trim()
      var warning = /^Sharp edges are shaded smooth: .*?try a larger angle\./.exec(rest)
      if (warning) { parts.push(trCore(warning[0], true) || warning[0]); rest = rest.slice(warning[0].length).trim() }
      if (rest) {
        var size = /^It is (.+?) across — its units look off: /.exec(rest)
        if (size) rest = rest.replace(size[1], displayLength(size[1]))
        parts.push(trCore(rest, true) || rest)
      }
    }
    return parts.join(' ')
  }
  function boreText(s) {
    var m = /^(Hole|Boss) made ([\d.]+ (?:mm|in)) across, from ([\d.]+ (?:mm|in))(?:, by a boolean|; the surface round it followed at ([\d,\s]+) points)\.(?: (Ctrl\+Z|⌘Z) puts it back\.)?$/.exec(s)
    if (m) {
      var result = 'Диаметр ' + (m[1] === 'Hole' ? 'отверстия' : 'выступа') + ' изменён с ' + displayLength(m[3]) + ' до ' + displayLength(m[2])
      if (m[4]) result = result.replace(/\.$/, '') + '. Смещено точек прилегающей поверхности: ' + m[4].replace(/,/g, '\u00a0') + '.'
      else result += ' булевой операцией.'
      return result + (m[5] ? ' Для отмены нажмите ' + m[5] + '.' : '')
    }
    m = /^(Hole|Boss) Ø([\d.]+ (?:mm|in)) made Ø([\d.]+ (?:mm|in))( by a boolean)?$/.exec(s)
    if (m) return (m[1] === 'Hole' ? 'Отверстие' : 'Выступ') + ' Ø' + displayLength(m[2]) + ' → Ø' + displayLength(m[3]) + (m[4] ? ' (булева операция)' : '')
    if (/^Ø(?: [−+-])?[\d.]+ (?:mm|in)$/.test(s)) return displayLength(s)
    if (/^That would (?:run the (?:hole|boss) into|fold the surface round the (?:hole|boss) over)/.test(s)) {
      var size = / ([\d.]+ (?:mm|in)) is the (?:largest|smallest) it can be made\.$/.exec(s)
      if (size) return trCore(s.replace(size[1], displayLength(size[1]).replace(/\.$/, '')), true)
    }
    return null
  }
  // The marking toolbar appends counts, navigation and confirmation to one text node.
  function liveMarkHint(s) {
    var m = /^(Click a lit patch to take it for|Click a face to take it for|Drag a window over|Draw a lasso around|Drag the brush over|Drag a straight line over) the (plane|cylinder|cone|sphere|circle|round|point|line|element|surface to measure|surface to fit on)(?: · (Ctrl|⌘|Cmd)-drag draws (freehand|a straight line))?(?: · ([\d,]+) points? marked)? · (?:right|Alt)-drag rubs out · Shift-drag orbits · Esc to navigate, twice to (discard|close)(?: · Enter or middle-click (saves|creates) it)?$/.exec(s)
    if (!m) return null
    var actions = {
      'Click a lit patch to take it for': 'Щёлкните по подсвеченному участку',
      'Click a face to take it for': 'Щёлкните по грани',
      'Drag a window over': 'Выделите рамкой',
      'Draw a lasso around': 'Обведите лассо',
      'Drag the brush over': 'Проведите кистью',
      'Drag a straight line over': 'Проведите прямую'
    }
    var targets = {plane:'Плоскость', cylinder:'Цилиндр', cone:'Конус', sphere:'Сфера', circle:'Окружность', round:'Тор', point:'Точка', line:'Линия', element:'Элемент', 'surface to measure':'Измеряемая поверхность', 'surface to fit on':'Поверхность для совмещения'}
    var parts = [targets[m[2]] + ' — ' + actions[m[1]].toLowerCase()]
    if (m[3]) parts.push(m[3] + (m[4] === 'freehand' ? ' + перетаскивание — от руки' : ' + перетаскивание — прямая'))
    if (m[5]) parts.push('Отмечено точек: ' + m[5].replace(/,/g, '\u00a0'))
    var erase = 'ПКМ — стереть'
    if (s.includes(' · Alt-drag rubs out · ')) {
      erase = m[1].startsWith('Click ') ? 'Alt + ЛКМ или щелчок ПКМ — снять отметку' : 'Alt + ЛКМ — стереть'
    }
    parts.push(erase, 'Shift + перетаскивание — вращать', 'Esc — навигация, дважды — ' + (m[6] === 'close' ? 'закрыть' : 'отменить'))
    if (m[7]) parts.push('Enter или средняя кнопка мыши — ' + (m[7] === 'saves' ? 'сохранить' : 'создать'))
    return parts.join(' · ')
  }
  // The alignment panel renders several catalog messages in a single text node.
  function alignmentNote(s) {
    var symmetry = /^Settled on (.+): it is the (XY|XZ|YZ) plane now — ([XYZ]) turned ([\d.]+)° onto its normal, the zero point moved ([\d.]+ (?:mm|in)) onto it\. The steps below are this pose as points; change a side or a direction if it reads the part differently than you do\.$/.exec(s)
    if (symmetry) {
      var scan = /^the scan’s mirror plane \(σ ([\d.]+ (?:mm|in))(, a loose match)?\)$/.exec(symmetry[1])
      var base = scan ? 'плоскости симметрии скана (σ ' + displayLength(scan[1]) + (scan[2] ? ', низкая точность' : '') + ')' : 'плоскости «' + symmetry[1] + '»'
      return 'Деталь выровнена по ' + base + '. Теперь это плоскость ' + symmetry[2] + '. Ось ' + symmetry[3] +
        ' повёрнута на ' + displayLength(symmetry[4]) + '° до совмещения с нормалью. Начало координат перенесено в плоскость на ' +
        displayLength(symmetry[5]) + '. Ниже положение задано точками. При необходимости измените сторону или направление.'
    }
    var parts = /^(.+?\.)(?: ((?:Its largest face|Squared to its largest face) .+?by area\.))? (The part stands on .+?, its long side along X\.) (Change a side or a direction below if it reads the part differently than you do\.)$/.exec(s)
    if (!parts || !exact.has(parts[3]) || !exact.has(parts[4])) return null
    var read = trCore(parts[1], true)
    if (!read) return null
    var out = [read]
    if (parts[2]) {
      var face = /^(Its largest face|Squared to its largest face) \(square to ([XYZ]), ([\d., ]+) (mm|in)²\) (?:stands|— it stands) ([\d.]+°) off(?: square)?; the faces square to each axis lean off it by (.+), by area\.$/.exec(parts[2])
      if (!face) return null
      if (face[1] === 'Squared to its largest face') out.push('Деталь выровнена по наибольшей грани.')
      out.push('Отклонение наибольшей грани (' + displayLength(face[3]) + (face[4] === 'mm' ? ' мм²' : ' дюйм²') + ') от перпендикулярности к оси ' +
        face[2] + ' составляет ' + displayLength(face[5]) + '. Средние отклонения по осям с учётом площади граней: ' + displayLength(face[6]) + '.')
    }
    return out.concat(exact.get(parts[3]), exact.get(parts[4])).join(' ')
  }
  // Only the imprint can identify a custom tool. Do not feed its version
  // line into broad element templates such as "Plane {0}" elsewhere.
  function versionLine(s, inImprint) {
    var m = /^(.+ v\d+\.\d+\.\d+ )(— quote the number when reporting a problem\.)$/.exec(s)
    if (!m) return null
    if ((inImprint || m[1].startsWith('ScanRuler v')) && exact.has(m[2])) return m[1] + exact.get(m[2])
    return s
  }
  function structuredText(s) {
    var faces = /^([\d,]+) faces?( found)? on ([\d,]+) triangles?(?: · ([\d.]+) s|\.)$/.exec(s)
    if (faces) return (faces[2] ? 'Найдено граней: ' : 'Граней: ') + faces[1].replace(/,/g, '\u00a0') +
      ' · треугольников: ' + faces[3].replace(/,/g, '\u00a0') + (faces[4] ? ' · ' + displayLength(faces[4]) + ' с' : '.')
    // The status bar adds the warning sign before the same sample error.
    var sample = /^(⚠ )?The sample scan could not be fetched: (\d{3})(?: (.+))?\.$/.exec(s)
    if (sample) {
      var reasons = { 'Bad Request': 'неверный запрос', 'Forbidden': 'доступ запрещён', 'Not Found': 'файл не найден',
        'Request Timeout': 'время ожидания истекло', 'Too Many Requests': 'слишком много запросов',
        'Internal Server Error': 'внутренняя ошибка сервера', 'Bad Gateway': 'ошибка шлюза',
        'Service Unavailable': 'сервис недоступен', 'Gateway Timeout': 'шлюз не дождался ответа' }
      var reason = Object.prototype.hasOwnProperty.call(reasons, sample[3]) ? reasons[sample[3]] : sample[3]
      return (sample[1] || '') + 'Не удалось загрузить пример скана. Ошибка ' + sample[2] + (reason ? ' — ' + reason : '') + '.'
    }
    if (s === '⚠ The sample scan could not be fetched. Check the connection and try again.') return exact.has(s.slice(2)) ? '⚠ ' + exact.get(s.slice(2)) : null
    if (/^(?:Read off the scan:|The scan shows no face|Settled on )/.test(s)) return alignmentNote(s)
    if (/^[\d,]+ × [\d,]+ px$/.test(s)) return s.replace(/,/g, '\u00a0').replace(/ px$/, ' пикс.')
    if (/^(?:Calibrated: |Nominal, from the file: )/.test(s)) {
      var calibration = trCore(s, true)
      if (calibration) return displayLength(calibration)
    }
    var reading = /^On the scan ([\d.]+ (?:mm|in))(?: — asks for (×[\d.e+-]+)(?:, ([+−-]?[\d.]+ %) off the average)?)?$/.exec(s)
    if (reading) return 'На скане ' + displayLength(reading[1]) + (reading[2] ? ' — коэффициент ' + displayLength(reading[2]) : '') +
      (reading[3] ? ', отклонение от среднего ' + displayLength(reading[3]) : '')

    if (s.endsWith('— quote the number when reporting a problem.')) return versionLine(s, false)
    if (s.includes(' · right-drag rubs out · ') || s.includes(' · Alt-drag rubs out · ')) {
      var live = liveMarkHint(s)
      if (live) return live
    }
    var patch = /^([\d.]+ × [\d.]+ (?:mm|in)) patch(?: · flatness ([\d.]+ (?:mm|in)))?(?: · ([\d,]+) of ([\d,]+) points?)?$/.exec(s)
    if (patch && (patch[2] || patch[3])) return 'Участок ' + displayLength(patch[1]) +
      (patch[2] ? ' · Отклонение от плоскостности ' + displayLength(patch[2]) : '') +
      (patch[3] ? ' · Точек использовано: ' + (patch[3] + ' из ' + patch[4]).replace(/,/g, '\u00a0') : '')
    if (/^\d{1,3}(?:,\d{3})+ triangles$/.test(s)) return 'Треугольников: ' + s.split(' ')[0].replace(/,/g, '\u00a0')
    var bore = boreText(s)
    if (bore) return bore
    var thicken = /^Thicken ([\d.]+ (?:mm|in)) (inward|outward|to both sides)$/.exec(s)
    if (thicken) return 'Утолщить ' + ({inward: 'внутрь', outward: 'наружу', 'to both sides': 'в обе стороны'})[thicken[2]] + ' на ' + displayLength(thicken[1])
    var hollow = /^Hollow with a ([\d.]+ (?:mm|in)) wall$/.exec(s)
    if (hollow) return 'Создать оболочку со стенкой ' + displayLength(hollow[1])
    var metric = /^(Holes, under |Scan within ±)([\d.]+ (?:mm|in|µm))$/.exec(s)
    if (metric) return (metric[1] === 'Holes, under ' ? 'Отверстия меньше ' : 'Отклонение скана в пределах ±') + displayLength(metric[2]).replace(' µm', ' мкм')
    if (/^This scan is [\d.]+ (?:mm|in) across — /.test(s)) return trCore(s.replace(/([\d.]+ (?:mm|in)) across/, function (_, size) { return displayLength(size) + ' across' }), true)
    var status = scanStatus(s)
    if (status) return status
    var feature = featureMessage(s)
    if (feature) return feature
    if (/^Project opened — .+\.scanruler\.$/i.test(s)) return s.replace(/^Project opened — /, 'Проект открыт — ')
    // A warning may be one JSX node with its icon attached.
    var warning = s.startsWith('⚠ ') ? '⚠ ' : ''
    var build = buildMessage(s.slice(warning.length))
    if (build) return warning + build
    if (s.startsWith('⚠ ') && !exact.has(s) && exact.has(s.slice(2))) return '⚠ ' + exact.get(s.slice(2))
    var idle = /^Marking off — orbit and pan as usual · pick a tool in the panel to mark(?: · ([\d,]+) points? marked)? · Esc (discards the element|discards the changes|closes)(?: · Enter or middle-click (saves|creates) it)?$/.exec(s)
    if (idle) {
      var exit = {'discards the element':'отменить создание элемента', 'discards the changes':'отменить изменения', closes:'закрыть'}
      return 'Навигация — вращайте или перемещайте вид · Для разметки выберите инструмент на панели' +
        (idle[1] ? ' · Отмечено точек: ' + idle[1].replace(/,/g, '\u00a0') : '') + ' · Esc — ' + exit[idle[2]] +
        (idle[3] ? ' · Enter или средняя кнопка мыши — ' + (idle[3] === 'saves' ? 'сохранить' : 'создать') : '')
    }
    var m = /^(\d+) pieces?(?: · (\d+) relations?)? on (XY|XZ|YZ) plane at ([XYZ]) = ([+−\d.-]+)$/.exec(s)
    if (m) return 'Элементов эскиза: ' + m[1] + (m[2] ? ', связей: ' + m[2] : '') + '. Плоскость ' + m[3] + ', ' + m[4] + ' = ' + displayLength(m[5])
    m = /^([\d.]+ (?:mm|in)) wall — (.+?) hollowed to a \1 wall, (\d+) faces? opened:(.*)$/.exec(s)
    if (m) return 'Оболочка «' + bodyName(m[2]) + '» · толщина стенки: ' + displayLength(m[1]) + ' · удалено граней: ' + m[3] + (m[4] ? ' — ' + (trCore(m[4].trim(), true) || m[4].trim()) : '')
    m = /^(New body|Join|Cut|Cuts .+?|Joins .+?|Join · touches no body, a body of its own) · (between planes|to a plane|[+−\d.-]+ (?:mm|in)) · (\d+) profiles? of (.+)$/.exec(s)
    if (m) {
      var op = {'New body': 'Новое тело', Join: 'Объединение', Cut: 'Вырез', 'Join · touches no body, a body of its own': 'Нет контакта с другими телами. Создано отдельное тело'}[m[1]]
      if (!op) op = (m[1].startsWith('Cuts ') ? 'Вырез из ' : 'Объединение с ') + '«' + m[1].slice(m[1].indexOf(' ') + 1).split(', ').map(bodyName).join('», «') + '»'
      return op + ' · ' + (m[2] === 'between planes' ? 'между плоскостями' : m[2] === 'to a plane' ? 'до плоскости' : displayLength(m[2])) + ' · профилей: ' + m[3] + ' из эскиза «' + (/^Sketch \d+$/.test(m[4]) ? trCore(m[4], true) : m[4]) + '»'
    }
    m = /^(.+): ([+−-]?\d+(?:\.\d+)? (?:mm|in)) offset from (.+) — linked, it follows its sources\. Open it to unlink\.$/.exec(s)
    if (m) return displayName(m[1]) + ': смещение от ' + locationName(m[3]) + ' на ' + displayLength(m[2]) + '. Элемент связан с исходной геометрией. Связь можно разорвать в редакторе.'
    m = /^along (.+), ([+−-]?\d+(?:\.\d+)? (?:mm|in))(?:, tilted ([+−-]?\d+(?:\.\d+)?)°)?$/.exec(s)
    if (m) return (/^(XY|XZ|YZ) plane$/.test(m[1]) ? 'По ' + locationName(m[1]) : 'По элементу «' + displayName(m[1]) + '»') + ', смещение ' + displayLength(m[2]) + (m[3] ? ', наклон ' + displayLength(m[3]) + '°' : '')
    m = /^⚠ The mesh is not closed — (?:(\d+) open edges?)?(?: and )?(?:(\d+) edges? shared by more than two triangles)?\. A boolean needs a closed mesh: close it with Fill holes first\.$/.exec(s)
    if (m && (m[1] || m[2])) return '⚠ Сетка не замкнута.' + (m[1] ? ' Граничных рёбер: ' + m[1] + '.' : '') + (m[2] ? ' Рёбер, общих более чем для двух треугольников: ' + m[2] + '.' : '') + ' Для булевой операции нужна замкнутая сетка. Сначала примените «Заполнить отверстия».'
    m = /^(Undo|Redo) (sketch edit|network edit)( — (?:Ctrl|⌘)\+.+)$/.exec(s)
    if (m) return exact.get(m[1]) + ': ' + exact.get(m[2]) + m[3]
    m = /^(Undo|Redo|Undone|Redone): Mesh Tools: (add|subtract|intersect) (.+?)( — (?:Ctrl|⌘)\+.+|\.)?$/.exec(s)
    if (m) {
      var booleanEdit = {add: 'объединение сетки с телами', subtract: 'вычитание тел из сетки', intersect: 'пересечение сетки с телами'}
      return historyVerb(m[1]) + ': ' + booleanEdit[m[2]] + ' (' + m[3] + ')' + (m[4] || '')
    }
    m = /^(Undo|Redo|Undone|Redone): (.+?): (.+?)( — (?:Ctrl|⌘)[^—]+|\.)?$/.exec(s)
    if (m) {
      var operation = trCore(m[2] + ': ' + m[3], true) || m[3]
      return historyVerb(m[1]) + ': ' + operation + (m[4] || '')
    }
    return null
  }
  function historyVerb(verb) {
    return {Undo: 'Отменить', Redo: 'Повторить', Undone: 'Отменено', Redone: 'Повторено'}[verb]
  }


  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1, CODE: 1, PRE: 1, KBD: 1 }
  function skipEl(el) {
    for (var e = el; e && e.nodeType === 1; e = e.parentNode) {
      if (e.nodeName === 'CODE' && e.matches('[data-test="connector-bar-ask"] > code')) continue
      if (SKIP[e.nodeName] || e.isContentEditable || (e.hasAttribute && e.hasAttribute('data-ru-skip'))) return true
    }
    return false
  }

  // What we wrote, so a later React update can be told from our own write.
  var textState = new WeakMap() // TextNode → {src, out}
  var attrState = new WeakMap() // Element → {attr: {src, out}}
  var ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'data-tip', 'data-tooltip', 'label']
  var writing = false

  function srcOf(n) {
    var st = textState.get(n), cur = n.nodeValue
    return st && cur === st.out ? st.src : cur
  }
  function setText(n, src, out) {
    textState.set(n, { src: src, out: out })
    if (n.nodeValue !== out) n.nodeValue = out
  }
  var copyTimeout = new WeakMap()
  document.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-test="connector-bar-ask"] button')
    if (!button) return
    var code = button.parentNode.querySelector('code')
    if (!code || !code.firstChild) return
    var prompt = exact.get(srcOf(code.firstChild))
    if (!prompt) return
    event.stopPropagation()
    function feedback(label) {
      clearTimeout(copyTimeout.get(button))
      button.textContent = label
      copyTimeout.set(button, setTimeout(function () { button.textContent = exact.get('Copy') || 'Копировать' }, 2000))
    }
    if (navigator.clipboard) navigator.clipboard.writeText(prompt).then(function () { feedback('Скопировано ✓') }, function () { feedback('Выделите и скопируйте текст') })
    else feedback('Выделите и скопируйте текст')
  }, true)

  function rowName(row) {
    var label = row && row.querySelector('.name')
    return label && label.firstChild && srcOf(label.firstChild)
  }
  var menuName = null
  document.addEventListener('contextmenu', function (event) {
    menuName = rowName(event.target.closest && event.target.closest('[data-test="element-row"]'))
  }, true)

  function trText(el, s) {
    if (el.matches) {
      if (/^σ [\d.]+ (mm|in)$/.test(s) && el.matches('[data-test="element-row"] b')) return displayLength(s)
      if (s === 'Solid' && el.matches('.sec-head:has(+ [data-test="stl2cad-build"]), [data-test="stl2cad-view-solid"] + span')) return 'Тело'
      if (s === 'Smart' && el.matches('[data-test="stl2cad-tool-smart"]')) return 'Умный выбор'
      if (s === 'Remove' && el.matches('[data-test="stl2cad-tool-remove"]')) return 'Исключить'
      if (s === 'Merge' && el.matches('[data-test="stl2cad-tool-merge"]')) return 'Объединить'
      if ((s === 'An ' || s.trim() === 'instead.') && el.matches('.infocard p') &&
          el.querySelector && el.querySelector('b') && el.querySelector('b').textContent === 'STL') return s === 'An ' ? 'Файл ' : '.'
      // The toolbar can invert the left button without changing the English text.
      if (el.ownerDocument && (s.includes('Alt-drag') || s.startsWith('Left-click marks ') ||
          (s.startsWith('Drag over the ') && s.endsWith(' to mark it.')))) {
        if (s.startsWith('Left-drag selects,') && el.ownerDocument.querySelector('[data-test="pick-erase"][aria-pressed="true"]'))
          return 'ЛКМ — снять выделение, Alt + ЛКМ — добавить, Shift + перетаскивание — вращать. Затем нажмите «Выбрать точки».'
        if (el.ownerDocument.querySelector('[data-test="mark-erase"][aria-pressed="true"]')) {
          if (s === 'Left-click marks a face, right-click rubs one out.' ||
              s === 'Left-click marks the patch that is lit, right-click rubs it out.')
            return 'Щелчок ЛКМ или ПКМ снимает отметку. Alt + ЛКМ добавляет её.'
          if (s === 'Left-drag marks, Alt-drag rubs out.') return 'ЛКМ стирает разметку, Alt + ЛКМ добавляет точки.'
          if (s === 'Keep marking to add more; Alt-drag rubs out.' || s.startsWith('Drag over the '))
            return 'Включено стирание. Чтобы добавить точки, удерживайте Alt.'
          if (s.startsWith('Drag on the scan to mark the surface to fit on') || s.includes(' · Alt-drag rubs out · ')) {
            var marking = tr(s)
            if (marking) return marking.replace(/Alt \+ ЛКМ (?:или щелчок ПКМ — снять отметку|— стереть|— снять отметку)/, 'ЛКМ — стереть, Alt + ЛКМ — добавить')
          }
        }
      }
    }
    // In the 2D help these bold labels form a single sentence.
    if ((s === 'picked' || s === 'constructed') && el.matches && el.matches('.infocard p > b') &&
        el.parentNode && el.parentNode.firstChild && norm(srcOf(el.parentNode.firstChild)) === 'An element is') {
      return s === 'picked' ? 'по точкам' : 'построением'
    }
    // A project or a part may itself be named Smart.
    if (s === 'Smart' && el.matches && (el.matches('[data-test="mark-smart"]') ||
        el.matches('[data-test="pick-smart"]') || el.matches('.infocard p > b'))) return 'Умный выбор'
    // The workspace card already names the operation. Keep the full label in the status bar.
    if (s.startsWith('Wrapping — ') && el.matches && el.matches('[data-test="workspace-busy"] .busynote')) {
      var stage = tr(s)
      if (stage) return stage.replace(/^Построение оболочки — (.)/, function (_, first) { return first.toUpperCase() })
    }
    // A single-workspace build can supply its own brand and legal links.
    // Keep the site name opaque and translate the text around the two anchors.
    if (el.matches) {
      if (el.matches('[data-test="focus-bar"] .brand > b')) return s
      if (el.matches('[data-test="imprint-version"]')) return versionLine(s, true) || tr(s)
      if (el.matches('[data-test="imprint-site"]')) {
        var site = /^This tool is part of (.+)\. That site’s $/.exec(s)
        if (site) return 'Этот инструмент — часть сайта «' + site[1] + '». См. '
        if (s === ' and ') return ' и '
        if (s === ' cover it.') return ' сайта.'
      }
      if (el.matches('[data-test="imprint-site"] > a')) {
        if (s === 'imprint') return 'выходные данные'
        if (s === 'privacy policy') return 'политику конфиденциальности'
      }
      if (/^σ [\d.]+$/.test(s) && el.matches('[data-test="draft-status"] b')) return displayLength(s)
      if (/^(MM|IN)$/.test(s) && el.matches('[data-test="draft-status"] span')) return s === 'MM' ? 'мм' : 'дюйм.'
      if (el.matches('[data-test="feature-row"] > .name')) return featureName(s)
      if (s.trim() === 'against' && el.closest && el.closest('[data-test="re-map-stats"]')) return s.replace('against', 'относительно')
      if (el.matches('[data-test="sketch-plane"]')) {
        var plane = /^On (XY|XZ|YZ) plane at ([XYZ]) = (.+?)(?: · (\d+) slice chains?)?$/.exec(s)
        if (plane) return 'Плоскость ' + plane[1] + ' при ' + plane[2] + ' = ' + displayLength(plane[3]) +
          (plane[4] ? ' · Цепочек сечения: ' + plane[4] : '')
      }
      if (el.matches('[data-test="sketch-counts"]')) {
        var counts = /^(\d+) pieces? · (\d+) regions?$/.exec(s)
        if (counts) return 'Элементов: ' + counts[1] + ' · Областей: ' + counts[2]
      }
      if (el.matches('[data-test="sketch-status"] b')) {
        var solved = /^Solved · (?:(\d+) closed regions?|no closed region yet)$/.exec(s)
        if (solved) return 'Решено · Замкнутых областей: ' + (solved[1] || '0')
      }
      if (el.matches('[data-test="bore-current"] b') && /^[\d.]+ (?:mm|in)$/.test(s)) return displayLength(s)
      if (el.matches('[data-test="parameter-error"]')) return expressionText(s.trim()) || tr(s)
      if (el.matches('[data-test="sketch-constraints"] .name, [data-test="sketch-inferred-chip"]')) return sketchConstraint(s)
      if (el.matches('.viewport-label .label-title') && /^(XY|XZ|YZ) plane through the centre$/.test(s)) return tr(s)
      if (el.matches('[data-test="sketch-viewport"] .label-title') && /^(XY|XZ|YZ) plane$/.test(s)) return tr(s)
      if (el.matches('.label-title.tinted') && /^Sketch \d+$/.test(s)) return tr(s)
      if (el.matches('[data-test="element-row"] > .name, .element-label:not(.comb-label) > .label-title')) return displayName(s)
      if (el.matches('.ctx-head')) {
        el.toggleAttribute('data-ru-element-name', menuName === s)
        if (menuName === s) return displayName(s)
      }
      if (el.matches('footer .msg')) {
        var editing = /^Editing (.+?) — (.+)$/.exec(s)
        if (editing) {
          var instruction = tr('Editing \uE000 — ' + editing[2])
          if (instruction) return instruction.replace('\uE000', function () { return '«' + displayName(editing[1]) + '»' })
        }
        var status = /^(.+) (updated|created)\.$/.exec(s)
        if (status) return displayName(status[1]) + (status[2] === 'updated' ? ' — изменения сохранены.' : ' — построение завершено.')
        var created = /^(.+) created — the (.+) stays in hand for the next one; Esc or Cancel puts it down\.$/.exec(s)
        if (created) return displayName(created[1]) + ' — построение завершено. Инструмент «' + (tr(created[2]) || created[2]) + '» остаётся активным. Для выхода нажмите Esc или «Отмена».'
      }
      if (el.matches('.draftbox .sec-head') && s.startsWith('Edit ')) return 'Изменить: ' + displayName(s.slice(5))
      if (el.matches('select[data-test^="draft-ref-"] option') && Number(el.value) > 0) return displayName(s)
      if (s === 'RMS' && el.closest('[data-test="reduce-result"]')) return 'Среднеквадратичное расстояние до упрощённой сетки (RMS)'
    }

    // A help paragraph may start with an article outside its bold opening term.
    // Translate the pair together, keeping the original nodes for React.
    var block = el.nodeName === 'B' ? el.parentNode : el
    if (block && block.firstChild && block.firstChild.nodeType === 3) {
      var first = norm(srcOf(block.firstChild))
      if (el.nodeName === 'B' && first === 'The two are' && s.trim() === 'linked') return 'связаны'
      if (el.nodeName === 'B' && /^The (ball|cylinder)'s diameter as it is$/.test(first) && s.trim() === 'known') return 'известен'
      if (first.startsWith('The slider, there while the ends are linked')) {
        var piece = norm(s)
        if (piece === first) return 'При связанных границах доступен логарифмический ползунок. С ним удобно оценивать'
        if (piece === 'a 0.02 mm print and a 5 mm') return 'и погрешность печати 0,02 мм, и коробление 5 мм.'
        if (piece === 'a 0.001 in print and a 0.2 in') return 'и погрешность печати 0,001 дюйма, и коробление 0,2 дюйма.'
        if (piece === 'warp.') return ''
        if (piece === 'Bands') return 'Режим «Полосы»'
      }
      if (first === 'An element is either' && el.nodeName === 'B') {
        var verb = {fitted: 'построить', picked: 'выбрать точку', constructed: 'построить'}[s.trim()]
        if (verb) return verb
      }
      if (first.startsWith('What the CAD system on the other end takes.')) {
        if (el.nodeName === 'B') return s.replace(/^(10|500),000$/, '$1\u202f000')
        if (s.trim().startsWith('facets when')) return tr(s).trimStart()
      }
      if (first === 'The kind stays in hand after' && s.trim().startsWith('puts it down')) return tr(s).trimStart()
    }
    if (block && (block.nodeName === 'P' || block.nodeName === 'SMALL')) {
      var article = block.firstChild
      var term = article && article.nextSibling
      if (article && article.nodeType === 3 && term && term.nodeName === 'B' &&
          term.childNodes.length === 1 && term.firstChild.nodeType === 3) {
        var prefix = norm(srcOf(article))
        if (prefix === 'A' || prefix === 'An' || (prefix === 'The' && srcOf(term.firstChild) === 'tolerance')) {
          var opening = exact.get(prefix + ' ' + norm(srcOf(term.firstChild)))
          if (opening && el === term) return opening
          if (opening && el === block && s === srcOf(article)) return ''
        }
      }
    }
    var word = norm(s)
    if (word === ', a' && el.nodeName === 'P' && el.firstChild &&
        el.firstChild.nodeName === 'B' && srcOf(el.firstChild.firstChild) === 'Flip all') {
      return s.replace(', a', ',')
    }
    if (word === 'is' && el.nodeName === 'P' && el.firstChild && el.firstChild.nodeType === 3 &&
        srcOf(el.firstChild).trim().startsWith('Every point of the surface moved along its normal')) {
      return s.replace(word, 'диаметр увеличится до')
    }
    // In the Firefox recovery instructions these join code values; elsewhere
    // "in" can be the inch unit and must keep its usual translation.
    if ((word === 'is' || word === 'in') && el.nodeName === 'P' && el.querySelector('code') &&
        el.querySelector('code').textContent === 'webgl.disabled') {
      return s.replace(word, word === 'is' ? 'имеет значение' : 'на странице')
    }
    if ((word === 'The' || word === 'wall') && el.closest) {
      var scaleCard = el.closest('.infocard')
      var scaleHeading = scaleCard && scaleCard.querySelector('b')
      if (scaleHeading && scaleHeading.firstChild && srcOf(scaleHeading.firstChild) === 'Scaling a part, its walls kept printable') {
        return s.replace(word, word === 'The' ? 'Параметр' : '«Мин. толщина стенки»')
      }
    }
    // The repeat tool counts sections; the identically named setting selects measurement units.
    if (word === 'Units' && el.closest) {
      var card = el.closest('.infocard')
      var heading = card && card.querySelector('b')
      if (el.closest('[data-test="pattern-units"]') || (heading && srcOf(heading.firstChild) === 'Magic extend')) {
        return s.replace(word, 'Секции')
      }
    }
    if (el.getAttribute && el.getAttribute('data-test') === 'pattern-found') {
      if (word === 'every') return s.replace(word, 'с шагом')
      if (word === '— about') return s.replace(word, '— примерно')
      if (word === 'units') return s.replace(word, 'шт.')
    }
    if (/^Length \d+$/.test(s) && el.closest && el.closest('[data-test^="scale-ref-"]')) return 'Длина ' + s.slice(7)
    // "From" selects how a scale is defined here; elsewhere it is a range's start.
    if (norm(s) === 'From' && el.closest && el.closest('[data-test="scale-box"]')) {
      return s.replace('From', 'Способ задания')
    }
    return tr(s)
  }
  function doElementText(el) {
    if (!el || el.nodeType !== 1 || skipEl(el)) return
    var kids = el.childNodes, texts = [], onlyText = true
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i]
      if (k.nodeType === 3) texts.push(k)
      else if (k.nodeType === 1) onlyText = false
    }
    if (!texts.length) return
    writing = true
    try {
      if ((onlyText || el.matches('[data-test="sketch-counts"]')) && texts.length > 1) {
        var srcs = texts.map(srcOf), joined = srcs.join('')
        var whole = trText(el, joined)
        if (whole != null) {
          setText(texts[0], srcs[0], whole)
          for (var j = 1; j < texts.length; j++) setText(texts[j], srcs[j], '')
          return
        }
        texts.forEach(function (t, j) { var o = trText(el, srcs[j]); setText(t, srcs[j], o == null ? srcs[j] : o) })
        return
      }
      texts.forEach(function (t) {
        var s = srcOf(t), o = trText(el, s)
        if (o != null) setText(t, s, o)
        else if (textState.has(t) && t.nodeValue !== s) setText(t, s, s)
      })
    } finally { writing = false }
  }
  function sketchToolLabel(label) {
    if (label === 'Project') return 'Проецировать'
    if (label === 'Line (L)') return 'Отрезок (L)'
    return exact.get(label) || label
  }
  function sketchToolTitle(source) {
    // The description itself may contain more dashes.
    var split = source.indexOf(' — ')
    if (split < 0) return tr(source)
    var label = source.slice(0, split)
    var hint = source.slice(split + 3)
    return sketchToolLabel(label) + ' — ' + (exact.get(norm(hint)) || tr(hint) || hint)
  }
  function sketchConstraint(label) {
    var kinds = {line: 'отрезок', circle: 'окружность', arc: 'дуга', spline: 'сплайн', point: 'точка', On: 'На', about: 'относительно'}
    return label.replace(/\b[A-Za-z]+\b/g, function (word) {
      return kinds[word] || exact.get(word) || word
    })
  }
  function sketchStatusLine(line) {
    var residual = /^(.+) — off by ([−+\d.-]+)$/.exec(line)
    if (residual) return sketchConstraint(residual[1]) + ' — отклонение ' + displayLength(residual[2])
    return displayLength(tr(line) || line)
  }
  function doAttrs(el) {
    if (!el.getAttribute || skipEl(el)) return
    var st = attrState.get(el)
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i], cur = el.getAttribute(a)
      if (cur == null) continue
      if (a === 'title' && el.matches && el.matches('[data-test="focus-bar"] .brand')) continue
      var rec = st && st[a]
      var src = rec && cur === rec.out ? rec.src : cur
      var row = a === 'title' && el.closest && el.closest('[data-test="element-row"], [data-test="feature-row"]')
      var name = row && rowName(row)
      var out
      // Only replace the name slot of the button, even for names such as "Edit".
      if (name && el !== row && el.matches('button') && ['Edit ', 'Delete ', 'Hide ', 'Show '].some(function (prefix) { return src.startsWith(prefix + name) })) {
        var split = src.indexOf(' ') + 1
        var masked = src.slice(0, split) + '\uE000' + src.slice(split + name.length)
        var translated = tr(masked)
        out = translated && translated.replace('\uE000', function () { return row.matches('[data-test="feature-row"]') ? featureName(name) : displayName(name) })
      } else if ((a === 'title' || a === 'aria-label') && el.matches('[data-test^="sketch-tool-"], [data-test^="sketch-mode-"]')) {
        out = a === 'title' ? sketchToolTitle(src) : sketchToolLabel(src)
      } else if (a === 'title' && el.matches('[data-test="sketch-status"]')) {
        out = src.split('\n').map(sketchStatusLine).join('\n')
      } else if (a === 'title' && el.matches && el.matches('[data-test="parameter-value"]')) out = expressionText(src) || tr(src)
      else if (a === 'placeholder' && el.matches && el.matches('[data-test="import-name"]') && /^Import \d+$/.test(src)) out = 'Импорт ' + src.slice(7)
      else if (a === 'placeholder' && el.matches && el.matches('[data-test="draft-name"]') && /^[A-Za-z]+ undefined$/.test(src)) out = tr(src.split(' ')[0]) || src.split(' ')[0]
      else if (a === 'placeholder' && el.matches && el.matches('[data-test="known-diameter"]') && src === 'free') out = 'По скану'
      else out = tr(src)
      if (out == null || out === cur) continue
      if (!st) { st = {}; attrState.set(el, st) }
      st[a] = { src: src, out: out }
      writing = true
      try { el.setAttribute(a, out) } finally { writing = false }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { doElementText(root.parentNode); return }
    if (root.nodeType !== 1) return
    doElementText(root); doAttrs(root)
    var all = root.getElementsByTagName('*')
    for (var i = 0; i < all.length; i++) { doElementText(all[i]); doAttrs(all[i]) }
  }

  // React positions help before translation. Longer Russian text must remain
  // inside the viewport; very tall help cards can be scrolled independently.
  function fitHelpCards() {
    var cards = document.querySelectorAll('.infocard')
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i]
      card.style.maxHeight = 'calc(100vh - 16px)'
      card.style.overflowY = 'auto'
      var rect = card.getBoundingClientRect()
      var top = Math.max(8, Math.min(rect.top, window.innerHeight - rect.height - 8))
      if (Math.abs(rect.top - top) > 0.5) card.style.top = top + 'px'
    }
  }

  var pending = new Set(), scheduled = false
  function flush() {
    scheduled = false
    var list = Array.from(pending); pending.clear()
    for (var i = 0; i < list.length; i++) if (list[i].isConnected) walk(list[i])
    fitHelpCards()
  }
  function queue(n) {
    if (!n) return
    pending.add(n)
    if (!scheduled) { scheduled = true; Promise.resolve().then(flush) }
  }
  var mo = new MutationObserver(function (muts) {
    if (writing) return
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i]
      if (m.type === 'characterData') {
        var st = textState.get(m.target)
        if (st && m.target.nodeValue === st.out) continue
        queue(m.target.parentNode)
      } else if (m.type === 'attributes') {
        if (m.attributeName === 'aria-pressed') {
          if (m.target.matches('[data-test="mark-erase"], [data-test="pick-erase"]'))
            document.querySelectorAll('.hintchip, p.hint, .splitstep').forEach(queue)
          continue
        }
        var as = attrState.get(m.target), rec = as && as[m.attributeName]
        if (rec && m.target.getAttribute(m.attributeName) === rec.out) continue
        queue(m.target)
      } else {
        for (var j = 0; j < m.addedNodes.length; j++) {
          var a = m.addedNodes[j]
          queue(a.nodeType === 3 ? a.parentNode : a)
        }
        if (m.removedNodes.length) queue(m.target)
      }
    }
  })
  // The native picker controls React's language. Russian uses its English
  // source and an overlay, so changing languages must first restore the DOM.
  function syncPicker() {
    var select = document.querySelector('select[data-test="language"]')
    if (!select) return
    if (!select.querySelector('option[value="ru"]')) {
      var option = document.createElement('option')
      option.value = option.lang = 'ru'
      option.textContent = 'Русский'
      select.appendChild(option)
      // React may reset the controlled value without a DOM mutation.
      // Watch just this field while the settings dialog is mounted.
      function keepSelection() {
        if (!select.isConnected) return
        if (lang === 'ru' && select.value !== 'ru') select.value = 'ru'
        window.requestAnimationFrame(keepSelection)
      }
      window.requestAnimationFrame(keepSelection)
    }
    if (lang === 'ru' && select.value !== 'ru') select.value = 'ru'
  }
  function switchOverlay(next) {
    if (lang === 'ru' && next !== 'ru') {
      mo.disconnect()
      pending.clear()
      var nodes = document.createTreeWalker(document.documentElement, 5)
      while (nodes.nextNode()) {
        var n = nodes.currentNode, rec = textState.get(n), attrs = attrState.get(n)
        if (rec && n.nodeValue === rec.out) n.nodeValue = rec.src
        if (attrs) Object.keys(attrs).forEach(function (key) {
          if (n.getAttribute(key) === attrs[key].out) n.setAttribute(key, attrs[key].src)
        })
      }
      textState = new WeakMap()
      attrState = new WeakMap()
      if (window.confirm === confirmRu) window.confirm = nativeConfirm
    }
    api.lang = lang = next
    try { localStorage.setItem(LS, next) } catch (e) {}
    document.documentElement.lang = next
    if (next === 'ru') {
      if (typeof nativeConfirm === 'function') window.confirm = confirmRu
      translatePage()
    } else {
      var select = document.querySelector('select[data-test="language"]')
      if (select && next === 'en') select.value = 'en'
    }
  }
  document.addEventListener('change', function (e) {
    if (!e.target.matches || !e.target.matches('select[data-test="language"]')) return
    var next = e.target.value
    if (next === 'ru') {
      e.target.value = 'en'
      Promise.resolve().then(function () { switchOverlay('ru') })
    } else if (lang === 'ru') switchOverlay(next)
    else api.lang = lang = next
  }, true)
  function translatePage() {
    walk(document.documentElement)
    fitHelpCards()
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat('aria-pressed') })
    syncPicker()
  }
  function start() {
    document.documentElement.lang = lang
    if (lang === 'ru') translatePage()
    window.addEventListener('resize', function () { if (lang === 'ru') fitHelpCards() })
    syncPicker()
    new MutationObserver(syncPicker).observe(document.documentElement, { subtree: true, childList: true })
  }
  // The title lives in <head>, which exists already when this runs.
  if (document.body) start()
  else document.addEventListener('DOMContentLoaded', start)
  if (lang === 'ru' && !document.body) { var t = document.querySelector('title'); if (t) { var r = tr(t.textContent); if (r && t.firstChild) setText(t.firstChild, t.textContent, r) } }
})()
