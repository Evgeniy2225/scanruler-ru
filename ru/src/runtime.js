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

  function toggle() {
    try { localStorage.setItem(LS, lang === 'ru' ? 'en' : 'ru') } catch (e) {}
    location.reload()
  }
  document.addEventListener('keydown', function (e) {
    if (e.altKey && e.shiftKey && (e.code === 'KeyL')) { e.preventDefault(); toggle() }
  }, true)
  var api = window.scanrulerRu = { lang: lang, toggle: toggle, missing: function () { return Array.from(missing) } }
  var missing = new Set()
  if (lang !== 'ru') { document.documentElement.lang = 'en'; return }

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
  if (typeof window.confirm === 'function') {
    var nativeConfirm = window.confirm
    window.confirm = function (message) { return nativeConfirm.call(window, confirmation(message)) }
  }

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
  function structuredText(s) {
    // A warning may be one JSX node with its icon attached.
    if (s.startsWith('⚠ ') && !exact.has(s) && exact.has(s.slice(2))) return '⚠ ' + exact.get(s.slice(2))
    var marking = /^(Marking off — .+) · Enter or middle-click (saves|creates) it$/.exec(s)
    if (marking) {
      var hint = trCore(marking[1], true)
      if (hint) return hint + (marking[2] === 'saves' ? ' Enter или средняя кнопка мыши сохраняет изменения.' : ' Enter или средняя кнопка мыши создаёт элемент.')
    }
    var m = /^(\d+) pieces?(?: · (\d+) relations?)? on (XY|XZ|YZ) plane at ([XYZ]) = ([+−\d.-]+)$/.exec(s)
    if (m) return 'Элементов эскиза: ' + m[1] + (m[2] ? ', связей: ' + m[2] : '') + '. Плоскость ' + m[3] + ', ' + m[4] + ' = ' + displayLength(m[5])
    m = /^(New body|Join|Cut) · (to a plane|[+−\d.-]+ (?:mm|in)) · (\d+) profiles? of (.+)$/.exec(s)
    if (m) return (trCore(m[1], true) || m[1]) + ' · ' + (m[2] === 'to a plane' ? 'до плоскости' : displayLength(m[2])) + ' · профилей: ' + m[3] + ' из эскиза «' + (/^Sketch \d+$/.test(m[4]) ? trCore(m[4], true) : m[4]) + '»'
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
      var rec = st && st[a]
      var src = rec && cur === rec.out ? rec.src : cur
      var row = a === 'title' && el.closest && el.closest('[data-test="element-row"]')
      var name = row && rowName(row)
      var out
      // Only replace the name slot of the button, even for names such as "Edit".
      if (name && el !== row && el.matches('button') && ['Edit ', 'Delete ', 'Hide ', 'Show '].some(function (prefix) { return src.startsWith(prefix + name) })) {
        var split = src.indexOf(' ') + 1
        var masked = src.slice(0, split) + '\uE000' + src.slice(split + name.length)
        var translated = tr(masked)
        out = translated && translated.replace('\uE000', function () { return displayName(name) })
      } else if ((a === 'title' || a === 'aria-label') && el.matches('[data-test^="sketch-tool-"], [data-test^="sketch-mode-"]')) {
        out = a === 'title' ? sketchToolTitle(src) : sketchToolLabel(src)
      } else if (a === 'title' && el.matches('[data-test="sketch-status"]')) {
        out = src.split('\n').map(sketchStatusLine).join('\n')
      } else if (a === 'title' && el.matches && el.matches('[data-test="parameter-value"]')) out = expressionText(src) || tr(src)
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
  function start() {
    document.documentElement.lang = 'ru'
    walk(document.documentElement)
    fitHelpCards()
    window.addEventListener('resize', fitHelpCards)
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS })
  }
  // The title lives in <head>, which exists already when this runs.
  if (document.body) start()
  else document.addEventListener('DOMContentLoaded', start)
  if (!document.body) { var t = document.querySelector('title'); if (t) { var r = tr(t.textContent); if (r) t.textContent = r } }
})()
