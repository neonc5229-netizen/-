// 页面流程：选择牌阵 → 洗牌 → 抽牌 → 翻牌与解析（自动保存记录）→ 深入解析 / 追问
// 另有：占卜记录列表、手动补录。

const app = document.getElementById('app')
const CARD_RATIO = 527 / 300 // 牌面图片的高宽比

const freshDeep = () => ({ status: 'idle', text: '', error: '', ctrl: null })

const state = {
  stage: 'select', // select → shuffle → draw → reveal；另有 history、manual
  question: '',
  spread: null,
  deck: [], // 洗好的牌：{ card, reversed }
  picked: [], // 用户抽到的牌在 deck 中的下标
  flipped: [],
  recordId: null, // 当前这次占卜保存后的记录 id
  parentId: null, // 追问时：被追问的记录 id
  deep: freshDeep(),
}

// ---------- 工具 ----------

function el(html) {
  const t = document.createElement('template')
  t.innerHTML = html.trim()
  return t.content.firstElementChild
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

const imgSrc = (card) => `img/${card.id}.webp`

/** 用加密安全的随机数洗牌，每张牌各自随机决定正逆位。 */
function shuffleDeck() {
  const rand = (n) => {
    const a = new Uint32Array(1)
    crypto.getRandomValues(a)
    return a[0] % n
  }
  const cards = DECK.slice()
  for (let i = cards.length - 1; i > 0; i--) {
    const j = rand(i + 1)
    ;[cards[i], cards[j]] = [cards[j], cards[i]]
  }
  return cards.map((card) => ({ card, reversed: rand(2) === 1 }))
}

const drawn = () => state.picked.map((i) => state.deck[i])

const cardsText = (list) => list.map(({ card, reversed }) => `${card.name}${reversed ? '(逆)' : ''}`).join('、')

function go(stage) {
  state.stage = stage
  render()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function clearReading() {
  state.deep.ctrl?.abort()
  Object.assign(state, { spread: null, deck: [], picked: [], flipped: [], recordId: null, deep: freshDeep() })
}

/** 回到首页，开始一次全新的占卜。 */
function reset() {
  clearReading()
  state.question = ''
  state.parentId = null
  go('select')
}

/** 针对某条记录追问。 */
function startFollowUp(parentId) {
  clearReading()
  state.question = ''
  state.parentId = parentId
  go('select')
}

/** 打开一条保存的记录。 */
function openRecord(id) {
  const r = getRecord(id)
  if (!r) return
  clearReading()
  Object.assign(state, {
    question: r.question,
    spread: SPREAD_BY_ID[r.spreadId],
    deck: recordCards(r),
    picked: r.cards.map((_, i) => i),
    flipped: r.cards.map(() => true),
    recordId: r.id,
    parentId: r.parentId,
    deep: { ...freshDeep(), status: r.deepText ? 'done' : 'idle', text: r.deepText || '' },
  })
  go('reveal')
}

/** 「占卜链」：这次之前的每一次占卜（问题 + 牌）。 */
function chainBox(chain, current) {
  if (!chain.length) return null
  const box = el(`<div class="panel chain"><h3>占卜链</h3><ol></ol></div>`)
  const ol = box.querySelector('ol')
  for (const r of chain) {
    const li = el(`
      <li><button class="chain-item" type="button">
        <span class="q">${esc(r.question || '（未写问题）')}</span>
        <small>${esc(SPREAD_BY_ID[r.spreadId].name)} · ${esc(cardsText(recordCards(r)))}</small>
      </button></li>`)
    li.querySelector('button').addEventListener('click', () => openRecord(r.id))
    ol.append(li)
  }
  if (current) ol.append(el(`<li class="current"><span class="q">${esc(current)}</span><small>本次</small></li>`))
  return box
}

// ---------- 1. 选择牌阵（含推荐） ----------

function renderSelect() {
  const followUp = !!state.parentId
  const chain = followUp ? [...ancestors(state.parentId), getRecord(state.parentId)].filter(Boolean) : []
  const view = el(`
    <section class="stage select">
      <h1>${followUp ? '继续追问' : '静下心来，想一个问题'}</h1>
      <p class="sub">${
        followUp
          ? '针对上一次占卜中还不明白的地方再问一次，深入解析时 AI 会结合之前的牌一起解读。'
          : '问题越具体，解读越有针对性；不写也可以，系统会做整体解读。'
      }</p>
      <div class="chain-slot"></div>
      <textarea id="question" rows="2" maxlength="200" placeholder="${
        followUp ? '例如：那我具体应该在哪方面多努力？' : '例如：我接下来三个月的工作发展会怎样？'
      }"></textarea>
      <h2>选择牌阵</h2>
      <p class="recommend"></p>
      <div class="spread-list"></div>
      ${followUp ? '<button class="link back-link" type="button">← 不追问了，开始新的占卜</button>' : ''}
    </section>`)
  const cb = chainBox(chain)
  if (cb) view.querySelector('.chain-slot').append(cb)

  const q = view.querySelector('#question')
  q.value = state.question

  const list = view.querySelector('.spread-list')
  const items = {}
  for (const sp of SPREADS) {
    const btn = el(`
      <button class="spread-item" type="button">
        <div class="spread-preview"></div>
        <div class="spread-info">
          <strong>${sp.name}<span class="count">${sp.positions.length} 张</span><span class="rec-badge">推荐</span></strong>
          <span>${sp.desc}</span>
          <small>${sp.positions.map((p) => p.name).join(' · ')}</small>
        </div>
      </button>`)
    btn.querySelector('.spread-preview').append(miniLayout(sp))
    btn.addEventListener('click', () => {
      state.spread = sp
      go('shuffle')
    })
    items[sp.id] = btn
    list.append(btn)
  }

  const recP = view.querySelector('.recommend')
  const updateRec = () => {
    const rec = recommendSpread(q.value, followUp)
    recP.textContent = `✦ ${rec.reason}`
    for (const [id, btn] of Object.entries(items)) btn.classList.toggle('recommended', id === rec.id)
  }
  q.addEventListener('input', () => {
    state.question = q.value
    updateRec()
  })
  updateRec()
  view.querySelector('.back-link')?.addEventListener('click', reset)
  return view
}

/** 牌阵的缩略示意图。 */
function miniLayout(sp) {
  const w = 12
  const h = w * CARD_RATIO
  const g = 3
  const cols = Math.max(...sp.positions.map((p) => p.x)) + 1
  const rows = Math.max(...sp.positions.map((p) => p.y)) + 1
  const box = el(`<div class="mini" style="width:${cols * w + (cols - 1) * g}px;height:${rows * h + (rows - 1) * g}px"></div>`)
  for (const p of sp.positions) {
    const d = document.createElement('i')
    d.style.cssText = `left:${p.x * (w + g)}px;top:${p.y * (h + g)}px;width:${w}px;height:${h}px`
    if (p.cross) d.className = 'cross'
    box.append(d)
  }
  return box
}

// ---------- 2. 系统洗牌 ----------

function renderShuffle() {
  state.deck = shuffleDeck()
  state.picked = []
  const view = el(`
    <section class="stage shuffle">
      <h1>${esc(state.spread.name)}</h1>
      <p class="sub status">正在洗牌……</p>
      <div class="shuffle-stack"></div>
      <div class="actions hidden">
        <button class="btn" id="to-draw" type="button">开始抽牌</button>
        <button class="btn ghost" id="again" type="button">再洗一次</button>
      </div>
      <button class="link back-link" type="button">← 重新选择牌阵</button>
    </section>`)
  const stack = view.querySelector('.shuffle-stack')
  for (let i = 0; i < 12; i++) {
    const c = el(`<div class="back shuffling" style="--i:${i}"></div>`)
    c.style.animationDelay = `${(i % 6) * 0.06}s`
    stack.append(c)
  }
  setTimeout(() => {
    if (!view.isConnected) return
    stack.classList.add('done')
    view.querySelector('.status').textContent = `洗好了。78 张牌，正逆位已随机。请默念你的问题，准备抽 ${state.spread.positions.length} 张牌。`
    view.querySelector('.actions').classList.remove('hidden')
  }, 2200)
  view.querySelector('#to-draw').addEventListener('click', () => go('draw'))
  view.querySelector('#again').addEventListener('click', () => render())
  view.querySelector('.back-link').addEventListener('click', () => go('select'))
  return view
}

// ---------- 3. 用户抽牌 ----------

function renderDraw() {
  const need = state.spread.positions.length
  const view = el(`
    <section class="stage draw">
      <h1>凭直觉抽牌</h1>
      <p class="sub">已抽 <b class="n">0</b> / ${need} 张，下一张：<b class="next"></b></p>
      <div class="tray"></div>
      <div class="fan"></div>
    </section>`)
  const tray = view.querySelector('.tray')
  state.spread.positions.forEach((p, i) => {
    tray.append(el(`<div class="slot" data-i="${i}"><div class="slot-card"></div><span>${i + 1}. ${esc(p.name)}</span></div>`))
  })

  const update = () => {
    const k = state.picked.length
    view.querySelector('.n').textContent = k
    view.querySelector('.next').textContent = k < need ? state.spread.positions[k].name : '抽牌完成'
  }

  const fan = view.querySelector('.fan')
  state.deck.forEach((_, i) => {
    const b = el(`<button class="back pick" type="button" aria-label="第 ${i + 1} 张"></button>`)
    b.style.setProperty('--tilt', `${((i * 37) % 7) - 3}deg`)
    b.addEventListener('click', () => {
      if (state.picked.length >= need || b.classList.contains('taken')) return
      b.classList.add('taken')
      tray.children[state.picked.length].classList.add('filled')
      state.picked.push(i)
      update()
      if (state.picked.length === need) {
        fan.classList.add('locked')
        setTimeout(() => {
          state.flipped = state.picked.map(() => false)
          go('reveal')
        }, 700)
      }
    })
    fan.append(b)
  })
  update()
  return view
}

// ---------- 4. 呈现牌面 + 5. 系统解析 ----------

function renderReveal() {
  const sp = state.spread
  const saved = state.recordId ? getRecord(state.recordId) : null
  const chain = state.recordId ? ancestors(state.recordId) : state.parentId ? [...ancestors(state.parentId), getRecord(state.parentId)].filter(Boolean) : []
  const view = el(`
    <section class="stage reveal">
      <h1>${esc(sp.name)}</h1>
      ${state.question ? `<p class="question">「${esc(state.question)}」</p>` : ''}
      ${saved ? `<p class="sub">${formatTime(saved.time)}${saved.manual ? ' · 手动补录' : ''}</p>` : ''}
      <div class="chain-slot"></div>
      <p class="sub hint-flip">点击牌面翻开，或者</p>
      <button class="btn small" id="flip-all" type="button">全部翻开</button>
      <div class="board"></div>
      <div class="reading"></div>
    </section>`)
  const cb = chainBox(chain, state.question || '（未写问题）')
  if (cb) view.querySelector('.chain-slot').append(cb)
  const board = view.querySelector('.board')
  const cards = drawn()

  const labelFor = (i) => {
    const next = sp.positions[i + 1]
    return next?.cross ? `${i + 1} ${sp.positions[i].name} · ${i + 2} ${next.name}` : sp.positions[i].name
  }

  const nodes = cards.map((d, i) => {
    const p = sp.positions[i]
    const node = el(`
      <div class="slot3d${p.cross ? ' cross' : ''}" style="z-index:${p.cross ? 2 : 1}">
        <button class="card3d${state.flipped[i] ? ' flipped' : ''}" type="button" aria-label="${i + 1}. ${esc(p.name)}">
          <span class="face back"></span>
          <span class="face front"><img src="${imgSrc(d.card)}" alt="${esc(d.card.name)}" class="${d.reversed ? 'rev' : ''}" /></span>
          <em class="badge">${i + 1}</em>
        </button>
        ${p.cross ? '' : `<span class="pos-label">${esc(labelFor(i))}</span>`}
      </div>`)
    node.querySelector('.card3d').addEventListener('click', () => {
      if (state.flipped[i]) return openLightbox(d)
      flip(i)
    })
    board.append(node)
    return node
  })

  function layout() {
    const cols = Math.max(...sp.positions.map((p) => p.x)) + 1
    const rows = Math.max(...sp.positions.map((p) => p.y)) + 1
    const gap = 10
    const labelH = 22
    const avail = Math.min(board.parentElement.clientWidth, 680)
    const w = Math.min(130, (avail - gap * (Math.ceil(cols) - 1)) / cols)
    const h = w * CARD_RATIO
    board.style.width = `${(cols - 1) * (w + gap) + w}px`
    board.style.height = `${(rows - 1) * (h + gap + labelH) + h + labelH}px`
    nodes.forEach((n, i) => {
      const p = sp.positions[i]
      Object.assign(n.style, {
        left: `${p.x * (w + gap)}px`,
        top: `${p.y * (h + gap + labelH)}px`,
        width: `${w}px`,
        height: `${h}px`,
      })
    })
  }

  function flip(i) {
    state.flipped[i] = true
    nodes[i].querySelector('.card3d').classList.add('flipped')
    if (state.flipped.every(Boolean)) showReading()
  }

  view.querySelector('#flip-all').addEventListener('click', () => {
    state.flipped.forEach((f, i) => {
      if (!f) setTimeout(() => flip(i), 180 * i)
    })
  })

  const reading = view.querySelector('.reading')
  function showReading() {
    view.querySelector('#flip-all').classList.add('hidden')
    view.querySelector('.hint-flip').textContent = '点击牌面可以放大查看'
    // 全部翻开后自动保存这次占卜。
    if (!state.recordId) {
      state.recordId = addRecord({
        question: state.question.trim(),
        spreadId: sp.id,
        cards: cards.map(({ card, reversed }) => ({ id: card.id, reversed })),
        parentId: state.parentId,
      })
    }
    if (!reading.childElementCount) reading.append(renderReading())
  }

  requestAnimationFrame(layout)
  window.onresize = layout
  if (state.flipped.every(Boolean)) setTimeout(showReading)
  return view
}

function renderReading() {
  const sp = state.spread
  const cards = drawn()
  const view = el(`
    <div class="reading-inner">
      <p class="saved-tip">✓ 已保存到占卜记录</p>
      <h2>基础解析</h2>
      <div class="per-card"></div>
      <div class="panel overview">
        <h3>整体观察</h3>
        <ul>${overview(sp, cards).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      </div>
      <div class="deep"></div>
      <div class="panel follow">
        <h3>还有不明白的地方？</h3>
        <p>可以延续这个问题继续追问，再抽一次牌。深入解析时 AI 会把之前的牌和解读一起考虑。</p>
        <button class="btn" id="follow" type="button">追问</button>
      </div>
      <div class="actions">
        <button class="btn ghost" id="restart" type="button">新的占卜</button>
        <button class="btn ghost" id="to-history" type="button">占卜记录</button>
      </div>
    </div>`)
  const list = view.querySelector('.per-card')
  cards.forEach((d, i) => {
    const r = readCard(d.card, d.reversed, sp.positions[i])
    const item = el(`
      <article class="panel card-reading">
        <button class="thumb" type="button"><img src="${imgSrc(d.card)}" alt="" class="${d.reversed ? 'rev' : ''}" /></button>
        <div>
          <p class="pos">${i + 1}. ${esc(sp.positions[i].name)}</p>
          <h3>${esc(r.title)} <small>${esc(d.card.en)}</small></h3>
          <p class="kw">${esc(r.keywords)}</p>
          <p class="lead">${esc(r.lead)}</p>
          <p>${esc(r.text)}</p>
        </div>
      </article>`)
    item.querySelector('.thumb').addEventListener('click', () => openLightbox(d))
    list.append(item)
  })
  view.querySelector('#follow').addEventListener('click', () => startFollowUp(state.recordId))
  view.querySelector('#restart').addEventListener('click', reset)
  view.querySelector('#to-history').addEventListener('click', () => go('history'))
  renderDeep(view.querySelector('.deep'))
  return view
}

// ---------- 6. 深入解析（可选） ----------

function renderDeep(box) {
  const d = state.deep
  box.innerHTML = ''
  if (d.status === 'idle') {
    const v = el(`
      <div class="panel deep-ask">
        <h3>需要深入解析吗？</h3>
        <p>AI 会结合你的问题，把每张牌和牌之间的关系串起来，给出完整的解读和建议。${
          state.parentId ? '这是一次追问，AI 会同时参考之前的占卜。' : ''
        }</p>
        <button class="btn" type="button">✦ 深入解析</button>
      </div>`)
    v.querySelector('button').addEventListener('click', () => startDeep(box))
    box.append(v)
    return
  }
  const v = el(`
    <div class="panel deep-result">
      <h2>深入解析</h2>
      <div class="md"></div>
      <p class="deep-status"></p>
      <div class="row-end"></div>
    </div>`)
  const md = v.querySelector('.md')
  const status = v.querySelector('.deep-status')
  const row = v.querySelector('.row-end')
  md.innerHTML = markdown(d.text)
  if (d.status === 'loading') {
    status.textContent = d.text ? '' : '正在解读，请稍候……'
    v.classList.add('loading')
    const stop = el('<button class="btn ghost small" type="button">停止</button>')
    stop.addEventListener('click', () => d.ctrl?.abort())
    row.append(stop)
  } else if (d.status === 'error') {
    status.textContent = d.error
    status.classList.add('error')
    const retry = el('<button class="btn small" type="button">重试</button>')
    retry.addEventListener('click', () => startDeep(box))
    row.append(retry)
  } else if (d.status === 'done') {
    const again = el('<button class="btn ghost small" type="button">重新解析</button>')
    again.addEventListener('click', () => startDeep(box))
    row.append(again)
  }
  box.append(v)
}

async function startDeep(box) {
  const d = state.deep
  d.ctrl?.abort()
  const ctrl = new AbortController()
  Object.assign(d, { status: 'loading', text: '', error: '', ctrl })
  renderDeep(box)
  const recordId = state.recordId
  const previous = (recordId ? ancestors(recordId) : []).map((r) => ({
    question: r.question,
    spread: SPREAD_BY_ID[r.spreadId],
    drawn: recordCards(r),
    deepText: r.deepText,
  }))
  let pending = false
  try {
    await deepReading({
      question: state.question.trim(),
      spread: state.spread,
      drawn: drawn(),
      previous,
      signal: ctrl.signal,
      onText: (t) => {
        d.text = t
        if (pending) return
        pending = true
        requestAnimationFrame(() => {
          pending = false
          if (d.ctrl === ctrl && box.isConnected) renderDeep(box)
        })
      },
    })
    if (d.ctrl !== ctrl) return
    d.status = 'done'
  } catch (e) {
    if (d.ctrl !== ctrl) return
    if (e.name === 'AbortError') {
      d.status = d.text ? 'done' : 'idle'
    } else {
      d.status = 'error'
      d.error = e.message
      if (e.message.includes('API Key')) openSettings()
    }
  }
  d.ctrl = null
  if (d.status === 'done' && recordId) updateRecord(recordId, { deepText: d.text })
  if (box.isConnected) renderDeep(box)
}

/** 极简 Markdown：标题、粗体、列表、段落。 */
function markdown(src) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  const out = []
  let list = null
  for (const raw of src.split('\n')) {
    const line = raw.trim()
    const li = line.match(/^(?:[-*]|\d+\.)\s+(.*)/)
    if (li) {
      if (!list) {
        list = []
        out.push(list)
      }
      list.push(`<li>${inline(li[1])}</li>`)
      continue
    }
    list = null
    if (!line) continue
    const h = line.match(/^(#{1,4})\s+(.*)/)
    if (h) out.push(`<h4>${inline(h[2])}</h4>`)
    else out.push(`<p>${inline(line)}</p>`)
  }
  return out.map((x) => (Array.isArray(x) ? `<ul>${x.join('')}</ul>` : x)).join('')
}

// ---------- 占卜记录 ----------

function renderHistory() {
  const threads = historyThreads()
  const view = el(`
    <section class="stage history">
      <h1>占卜记录</h1>
      <p class="sub">记录只保存在这台设备的这个浏览器里。换设备或清理浏览器数据前，记得先导出备份。</p>
      <div class="actions">
        <button class="btn small" id="manual" type="button">＋ 手动补录</button>
        <button class="btn ghost small" id="export" type="button">导出备份</button>
        <button class="btn ghost small" id="import" type="button">导入备份</button>
        <input type="file" id="import-file" accept=".json,application/json" hidden />
      </div>
      <div class="thread-list"></div>
    </section>`)
  const listBox = view.querySelector('.thread-list')
  if (!threads.length) listBox.append(el('<p class="empty">还没有记录。完成一次占卜后会自动保存在这里。</p>'))

  for (const t of threads) {
    const box = el('<div class="panel thread"></div>')
    t.items.forEach((r, i) => {
      const sp = SPREAD_BY_ID[r.spreadId]
      const row = el(`
        <div class="rec${i ? ' follow-up' : ''}">
          <button class="rec-main" type="button">
            <span class="rec-meta">${i ? '↳ 追问 · ' : ''}${formatTime(r.time)} · ${esc(sp.name)}${r.manual ? ' · 补录' : ''}${r.deepText ? ' · 有深入解析' : ''}</span>
            <span class="q">${esc(r.question || '（未写问题）')}</span>
            <small>${esc(cardsText(recordCards(r)))}</small>
          </button>
          <button class="rec-del" type="button" aria-label="删除">✕</button>
        </div>`)
      row.querySelector('.rec-main').addEventListener('click', () => openRecord(r.id))
      row.querySelector('.rec-del').addEventListener('click', () => {
        const later = t.items.filter((x) => x.time > r.time).length
        const msg = later ? `删除这条记录，以及之后的追问记录？（可能一共 ${later + 1} 条）` : '删除这条记录？'
        if (!confirm(msg)) return
        deleteRecord(r.id)
        render()
      })
      box.append(row)
    })
    listBox.append(box)
  }

  view.querySelector('#manual').addEventListener('click', () => go('manual'))
  view.querySelector('#export').addEventListener('click', () => {
    const blob = new Blob([exportHistory()], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `塔罗记录-${formatTime(Date.now()).slice(0, 10)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  })
  const file = view.querySelector('#import-file')
  view.querySelector('#import').addEventListener('click', () => file.click())
  file.addEventListener('change', async () => {
    const f = file.files[0]
    if (!f) return
    try {
      const n = importHistory(await f.text())
      alert(`导入完成，新增 ${n} 条记录。`)
      render()
    } catch (e) {
      alert(`导入失败：${e.message}`)
    }
  })
  return view
}

// ---------- 手动补录 ----------

function renderManual() {
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  const view = el(`
    <section class="stage manual">
      <h1>手动补录</h1>
      <p class="sub">把以前做过的占卜补记进来：选好牌阵，再逐个位置选出当时抽到的牌。</p>
      <form class="manual-form">
        <label>问题<textarea name="question" rows="2" maxlength="200" placeholder="当时问的问题（可以不填）"></textarea></label>
        <label>占卜时间<input name="time" type="datetime-local" value="${now}" /></label>
        <label>牌阵<select name="spread">${SPREADS.map((s) => `<option value="${s.id}">${s.name}（${s.positions.length} 张）</option>`).join('')}</select></label>
        <div class="positions"></div>
        <label>深入解析（可选）<textarea name="deep" rows="5" placeholder="如果当时做了深入解析，可以把内容复制粘贴到这里"></textarea></label>
        <p class="form-error"></p>
        <div class="actions">
          <button class="btn" type="submit">保存</button>
          <button class="btn ghost" type="button" id="cancel">取消</button>
        </div>
      </form>
    </section>`)
  const form = view.querySelector('form')
  const posBox = view.querySelector('.positions')
  const options = cardOptions()

  const drawPositions = () => {
    const sp = SPREAD_BY_ID[form.spread.value]
    posBox.replaceChildren(
      ...sp.positions.map((p, i) =>
        el(`
        <div class="pos-row">
          <span>${i + 1}. ${esc(p.name)}</span>
          <select name="card${i}"><option value="">选择牌…</option>${options}</select>
          <label class="rev-check"><input type="checkbox" name="rev${i}" />逆位</label>
        </div>`),
      ),
    )
  }
  form.spread.addEventListener('change', drawPositions)
  drawPositions()

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const sp = SPREAD_BY_ID[form.spread.value]
    const cards = sp.positions.map((_, i) => ({ id: form[`card${i}`].value, reversed: form[`rev${i}`].checked }))
    const err = view.querySelector('.form-error')
    if (cards.some((c) => !c.id)) return (err.textContent = '请为每个位置选择一张牌。')
    if (new Set(cards.map((c) => c.id)).size !== cards.length) return (err.textContent = '同一张牌不能出现两次。')
    const time = form.time.value ? new Date(form.time.value).getTime() : Date.now()
    const id = addRecord({
      question: form.question.value.trim(),
      spreadId: sp.id,
      cards,
      time,
      deepText: form.deep.value.trim(),
      manual: true,
    })
    openRecord(id)
  })
  view.querySelector('#cancel').addEventListener('click', () => go('history'))
  return view
}

function cardOptions() {
  const groups = [['大阿尔卡那', DECK.filter((c) => c.arcana === 'major')]]
  for (const [suit, info] of Object.entries(SUIT_INFO)) groups.push([info.name, DECK.filter((c) => c.suit === suit)])
  return groups
    .map(([label, cards]) => `<optgroup label="${label}">${cards.map((c) => `<option value="${c.id}">${c.name}</option>`).join('')}</optgroup>`)
    .join('')
}

// ---------- 放大查看 / 设置 ----------

const lightbox = document.getElementById('lightbox')
function openLightbox({ card, reversed }) {
  const img = lightbox.querySelector('img')
  img.src = imgSrc(card)
  img.alt = card.name
  img.className = reversed ? 'rev' : ''
  lightbox.querySelector('.lightbox-caption').textContent = `${card.name} · ${orientName(reversed)}  ${card.en}`
  lightbox.classList.remove('hidden')
}
lightbox.addEventListener('click', () => lightbox.classList.add('hidden'))

const dialog = document.getElementById('settings')
function openSettings() {
  const s = getSettings()
  const f = dialog.querySelector('form')
  f.baseUrl.value = s.baseUrl
  f.apiKey.value = s.apiKey
  f.model.value = s.model
  dialog.showModal()
}
dialog.addEventListener('close', () => {
  if (dialog.returnValue !== 'save') return
  const f = dialog.querySelector('form')
  saveSettings({
    baseUrl: f.baseUrl.value.trim() || 'https://api.quickrouter.ai/v1',
    apiKey: f.apiKey.value.trim(),
    model: f.model.value.trim() || 'gemini-3.5-flash',
  })
})
document.getElementById('settings-btn').addEventListener('click', openSettings)
document.getElementById('history-btn').addEventListener('click', () => {
  state.deep.ctrl?.abort()
  go('history')
})
document.getElementById('home-btn').addEventListener('click', reset)

// ---------- 渲染 ----------

function render() {
  window.onresize = null
  const views = {
    select: renderSelect,
    shuffle: renderShuffle,
    draw: renderDraw,
    reveal: renderReveal,
    history: renderHistory,
    manual: renderManual,
  }
  app.replaceChildren(views[state.stage]())
}

render()
