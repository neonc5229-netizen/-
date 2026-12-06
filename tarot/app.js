// 页面流程：选择牌阵 → 洗牌 → 抽牌 → 翻牌与解析（自动保存记录）→ 深入解析 / 追问
// 另有：占卜记录列表、手动补录。

const app = document.getElementById('app')
const CARD_RATIO = 527 / 300 // 牌面图片的高宽比

const freshDeep = () => ({ status: 'idle', text: '', error: '', ctrl: null })

const state = {
  stage: 'select', // select → shuffle → draw → reveal；另有 history、manual、daily、library、card
  question: '',
  spread: null,
  deck: [], // 洗好的牌：{ card, reversed }
  picked: [], // 用户抽到的牌在 deck 中的下标
  flipped: [],
  recordId: null, // 当前这次占卜保存后的记录 id
  parentId: null, // 追问时：被追问的记录 id
  daily: false, // 这次是不是「每日一牌」
  domain: 'general', // 解析的领域：general / love / career / money
  editId: null, // 手动补录页面正在编辑的记录 id
  libraryFilter: 'all',
  cardId: null, // 牌义图鉴里正在看的牌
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
  Object.assign(state, { spread: null, deck: [], picked: [], flipped: [], recordId: null, daily: false, deep: freshDeep() })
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
    daily: !!r.daily,
    domain: detectDomain(r.question),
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
      ${followUp ? '' : `<nav class="quick">
        <button type="button" data-go="daily"><b>☀</b>今日一牌</button>
        <button type="button" data-go="library"><b>❖</b>牌义图鉴</button>
        <button type="button" data-go="history"><b>☰</b>占卜记录</button>
      </nav>`}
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
      state.domain = detectDomain(state.question)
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
  view.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)))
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
  playSound('shuffle')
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
  view.querySelector('.back-link').addEventListener('click', () => go(state.daily ? 'daily' : 'select'))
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
      <p class="sub strip-hint">← 左右滑动牌堆，凭直觉点选 →</p>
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
    b.style.setProperty('--tilt', `${(((i * 37) % 5) - 2) * 0.8}deg`)
    b.addEventListener('click', () => {
      if (state.picked.length >= need || b.classList.contains('taken')) return
      playSound('pick')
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
  // 从中间开始，左右都有牌可以滑。
  requestAnimationFrame(() => (fan.scrollLeft = (fan.scrollWidth - fan.clientWidth) / 2))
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
      ${saved ? `<p class="sub">${formatTime(saved.time)}${saved.daily ? ' · 每日一牌' : ''}${saved.manual ? ' · 手动补录' : ''} · <button class="link inline" id="edit-rec" type="button">编辑</button></p>` : ''}
      <div class="chain-slot"></div>
      <p class="sub hint-flip">点击牌面翻开，或者</p>
      <button class="btn small" id="flip-all" type="button">全部翻开</button>
      <div class="board"></div>
      <div class="reading"></div>
    </section>`)
  const cb = chainBox(chain, state.question || '（未写问题）')
  if (cb) view.querySelector('.chain-slot').append(cb)
  view.querySelector('#edit-rec')?.addEventListener('click', () => {
    state.editId = state.recordId
    go('manual')
  })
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
    playSound('flip')
    if (state.flipped.every(Boolean)) {
      setTimeout(() => playSound('reveal'), 500)
      showReading()
    }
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
        daily: state.daily,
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
      <div class="domain-tabs" role="tablist">
        ${[['general', '综合'], ['love', '感情'], ['career', '事业'], ['money', '财运']]
          .map(([id, name]) => `<button type="button" data-domain="${id}">${name}</button>`)
          .join('')}
      </div>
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
        <button class="btn ghost" id="share" type="button">生成分享图</button>
        <button class="btn ghost" id="restart" type="button">新的占卜</button>
        <button class="btn ghost" id="to-history" type="button">占卜记录</button>
      </div>
    </div>`)
  const list = view.querySelector('.per-card')
  const tabs = view.querySelectorAll('[data-domain]')
  const drawCards = () => {
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.domain === state.domain))
    list.replaceChildren()
    cards.forEach((d, i) => {
      const r = readCard(d.card, d.reversed, sp.positions[i])
      const dm = domainMeaning(d.card.id, state.domain, d.reversed)
      const item = el(`
        <article class="panel card-reading">
          <button class="thumb" type="button"><img src="${imgSrc(d.card)}" alt="" class="${d.reversed ? 'rev' : ''}" /></button>
          <div>
            <p class="pos">${i + 1}. ${esc(sp.positions[i].name)}</p>
            <h3>${esc(r.title)} <small>${esc(d.card.en)}</small></h3>
            <p class="kw">${esc(r.keywords)}</p>
            <p class="lead">${esc(r.lead)}</p>
            <p>${esc(r.text)}</p>
            ${dm ? `<p class="domain-line"><b>${DOMAINS[state.domain].name}：</b>${esc(dm)}</p>` : ''}
          </div>
        </article>`)
      item.querySelector('.thumb').addEventListener('click', () => openLightbox(d))
      list.append(item)
    })
  }
  tabs.forEach((t) =>
    t.addEventListener('click', () => {
      state.domain = t.dataset.domain
      drawCards()
    }),
  )
  drawCards()
  view.querySelector('#share').addEventListener('click', () => openShare(cards))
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
            <span class="rec-meta">${i ? '↳ 追问 · ' : ''}${formatTime(r.time)} · ${r.daily ? '每日一牌' : esc(sp.name)}${r.manual ? ' · 补录' : ''}${r.deepText ? ' · 有深入解析' : ''}</span>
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

  view.querySelector('#manual').addEventListener('click', () => {
    state.editId = null
    go('manual')
  })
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
  const editing = state.editId ? getRecord(state.editId) : null
  const toLocal = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  const view = el(`
    <section class="stage manual">
      <h1>${editing ? '编辑记录' : '手动补录'}</h1>
      <p class="sub">${editing ? '可以修改问题、时间、牌面，或者补上深入解析的内容。' : '把以前做过的占卜补记进来：选好牌阵，再逐个位置选出当时抽到的牌。'}</p>
      <form class="manual-form">
        <label>问题<textarea name="question" rows="2" maxlength="300" placeholder="当时问的问题（可以不填）"></textarea></label>
        <label>占卜时间<input name="time" type="datetime-local" /></label>
        <label>牌阵<select name="spread">${SPREADS.map((s) => `<option value="${s.id}">${s.name}（${s.positions.length} 张）</option>`).join('')}</select></label>
        <div class="positions"></div>
        <label>深入解析（可选）<textarea name="deep" rows="6" placeholder="如果当时做了深入解析，可以把内容复制粘贴到这里"></textarea></label>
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
  form.question.value = editing?.question || ''
  form.time.value = toLocal(editing?.time || Date.now())
  form.deep.value = editing?.deepText || ''
  if (editing) form.spread.value = editing.spreadId

  const drawPositions = (preset) => {
    const sp = SPREAD_BY_ID[form.spread.value]
    posBox.replaceChildren(
      ...sp.positions.map((p, i) => {
        const row = el(`
        <div class="pos-row">
          <span>${i + 1}. ${esc(p.name)}</span>
          <select name="card${i}"><option value="">选择牌…</option>${options}</select>
          <label class="rev-check"><input type="checkbox" name="rev${i}" />逆位</label>
        </div>`)
        if (preset?.[i]) {
          row.querySelector('select').value = preset[i].id
          row.querySelector('input').checked = !!preset[i].reversed
        }
        return row
      }),
    )
  }
  form.spread.addEventListener('change', () => drawPositions())
  drawPositions(editing?.cards)

  const leave = () => {
    const id = state.editId
    state.editId = null
    id ? openRecord(id) : go('history')
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const sp = SPREAD_BY_ID[form.spread.value]
    const cards = sp.positions.map((_, i) => ({ id: form[`card${i}`].value, reversed: form[`rev${i}`].checked }))
    const err = view.querySelector('.form-error')
    if (cards.some((c) => !c.id)) return (err.textContent = '请为每个位置选择一张牌。')
    if (new Set(cards.map((c) => c.id)).size !== cards.length) return (err.textContent = '同一张牌不能出现两次。')
    const data = {
      question: form.question.value.trim(),
      spreadId: sp.id,
      cards,
      time: form.time.value ? new Date(form.time.value).getTime() : Date.now(),
      deepText: form.deep.value.trim(),
    }
    let id = state.editId
    if (id) updateRecord(id, data)
    else id = addRecord({ ...data, manual: true })
    state.editId = null
    openRecord(id)
  })
  view.querySelector('#cancel').addEventListener('click', leave)
  return view
}

function cardOptions() {
  const groups = [['大阿尔卡那', DECK.filter((c) => c.arcana === 'major')]]
  for (const [suit, info] of Object.entries(SUIT_INFO)) groups.push([info.name, DECK.filter((c) => c.suit === suit)])
  return groups
    .map(([label, cards]) => `<optgroup label="${label}">${cards.map((c) => `<option value="${c.id}">${c.name}</option>`).join('')}</optgroup>`)
    .join('')
}

// ---------- 每日一牌 ----------

function startDaily() {
  clearReading()
  Object.assign(state, { question: '今日指引', parentId: null, daily: true, spread: SPREAD_BY_ID.single, domain: 'general' })
  go('shuffle')
}

function renderDaily() {
  const records = dailyRecords()
  const today = records[dayKey(Date.now())]
  const view = el(`
    <section class="stage daily">
      <h1>今日一牌</h1>
      <p class="sub">每天抽一张牌，作为今天的指引。</p>
      <div class="today"></div>
      <h2 class="cal-title"><button class="link" data-m="-1" type="button">‹</button><span></span><button class="link" data-m="1" type="button">›</button></h2>
      <div class="calendar"></div>
    </section>`)
  const box = view.querySelector('.today')
  if (today) {
    const { card, reversed } = recordCards(today)[0]
    const t = el(`
      <button class="today-card" type="button">
        <img src="${imgSrc(card)}" alt="" class="${reversed ? 'rev' : ''}" />
        <span><b>${esc(card.name)} · ${orientName(reversed)}</b><small>${esc(card.keywords[reversed ? 'rev' : 'up'])}</small><em>查看解析 ›</em></span>
      </button>`)
    t.addEventListener('click', () => openRecord(today.id))
    box.append(t)
  } else {
    const t = el(`<div class="panel today-empty"><p>今天还没有抽牌。</p><button class="btn" type="button">☀ 抽今天的牌</button></div>`)
    t.querySelector('button').addEventListener('click', startDaily)
    box.append(t)
  }

  // 月历
  let month = new Date()
  month = new Date(month.getFullYear(), month.getMonth(), 1)
  const cal = view.querySelector('.calendar')
  const title = view.querySelector('.cal-title span')
  const drawCal = () => {
    title.textContent = `${month.getFullYear()} 年 ${month.getMonth() + 1} 月`
    cal.replaceChildren(...'日一二三四五六'.split('').map((d) => el(`<span class="dow">${d}</span>`)))
    for (let i = 0; i < month.getDay(); i++) cal.append(document.createElement('span'))
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
    for (let d = 1; d <= days; d++) {
      const key = dayKey(new Date(month.getFullYear(), month.getMonth(), d))
      const r = records[key]
      const cell = el(`<button class="day${key === dayKey(Date.now()) ? ' is-today' : ''}" type="button" ${r ? '' : 'disabled'}><span>${d}</span></button>`)
      if (r) {
        const { card, reversed } = recordCards(r)[0]
        cell.prepend(el(`<img src="${imgSrc(card)}" alt="${esc(card.name)}" class="${reversed ? 'rev' : ''}" />`))
        cell.title = `${card.name} · ${orientName(reversed)}`
        cell.addEventListener('click', () => openRecord(r.id))
      }
      cal.append(cell)
    }
  }
  view.querySelectorAll('[data-m]').forEach((b) =>
    b.addEventListener('click', () => {
      month = new Date(month.getFullYear(), month.getMonth() + Number(b.dataset.m), 1)
      drawCal()
    }),
  )
  drawCal()
  return view
}

// ---------- 牌义图鉴 ----------

function renderLibrary() {
  const filters = [['all', '全部'], ['major', '大阿尔卡那'], ...Object.entries(SUIT_INFO).map(([k, v]) => [k, v.name])]
  const view = el(`
    <section class="stage library">
      <h1>牌义图鉴</h1>
      <p class="sub">78 张韦特塔罗牌，点开查看正逆位和各领域的含义。</p>
      <div class="domain-tabs filters">${filters.map(([id, n]) => `<button type="button" data-f="${id}">${n}</button>`).join('')}</div>
      <div class="lib-grid"></div>
    </section>`)
  const grid = view.querySelector('.lib-grid')
  const draw = () => {
    view.querySelectorAll('[data-f]').forEach((b) => b.classList.toggle('active', b.dataset.f === state.libraryFilter))
    const f = state.libraryFilter
    const list = DECK.filter((c) => f === 'all' || (f === 'major' ? c.arcana === 'major' : c.suit === f))
    grid.replaceChildren(
      ...list.map((c) => {
        const b = el(`<button class="lib-card" type="button"><img src="${imgSrc(c)}" alt="" loading="lazy" /><span>${esc(c.name)}</span></button>`)
        b.addEventListener('click', () => {
          state.cardId = c.id
          go('card')
        })
        return b
      }),
    )
  }
  view.querySelectorAll('[data-f]').forEach((b) =>
    b.addEventListener('click', () => {
      state.libraryFilter = b.dataset.f
      draw()
    }),
  )
  draw()
  return view
}

function renderCard() {
  const c = CARD_BY_ID[state.cardId]
  const idx = DECK.indexOf(c)
  const st = cardStats(c.id)
  const kind = c.arcana === 'major' ? `大阿尔卡那 · 第 ${c.number} 号` : `${SUIT_INFO[c.suit].name}牌组 · 元素${SUIT_INFO[c.suit].element} · ${SUIT_INFO[c.suit].theme}`
  const dom = (rev) =>
    ['love', 'career', 'money'].map((d) => `<li><b>${DOMAINS[d].name}</b>${esc(domainMeaning(c.id, d, rev))}</li>`).join('')
  const view = el(`
    <section class="stage card-detail">
      <button class="link back-link left" type="button">← 返回图鉴</button>
      <div class="detail-head">
        <button class="detail-img" type="button"><img src="${imgSrc(c)}" alt="${esc(c.name)}" /></button>
        <div>
          <h1>${esc(c.name)}</h1>
          <p class="en">${esc(c.en)}</p>
          <p class="kind">${esc(kind)}</p>
          <p class="stat">${
            st.total ? `在你的记录中出现过 ${st.total} 次（正位 ${st.up}、逆位 ${st.rev}）` : '还没有在你的记录中出现过'
          }</p>
        </div>
      </div>
      <div class="panel">
        <h3>正位 <small>${esc(c.keywords.up)}</small></h3>
        <p>${esc(c.meaning.up)}</p>
        <ul class="dom-list">${dom(false)}</ul>
      </div>
      <div class="panel">
        <h3>逆位 <small>${esc(c.keywords.rev)}</small></h3>
        <p>${esc(c.meaning.rev)}</p>
        <ul class="dom-list">${dom(true)}</ul>
      </div>
      ${st.last ? '<button class="btn ghost small" id="last" type="button">查看最近一次抽到它的占卜</button>' : ''}
      <div class="actions">
        <button class="btn ghost small" id="prev" type="button">‹ 上一张</button>
        <button class="btn ghost small" id="next" type="button">下一张 ›</button>
      </div>
    </section>`)
  view.querySelector('.back-link').addEventListener('click', () => go('library'))
  view.querySelector('.detail-img').addEventListener('click', () => openLightbox({ card: c, reversed: false }))
  view.querySelector('#last')?.addEventListener('click', () => openRecord(st.last.id))
  const step = (k) => {
    state.cardId = DECK[(idx + k + DECK.length) % DECK.length].id
    go('card')
  }
  view.querySelector('#prev').addEventListener('click', () => step(-1))
  view.querySelector('#next').addEventListener('click', () => step(1))
  return view
}

// ---------- 分享图 ----------

const shareBox = document.getElementById('share-box')
async function openShare(cards) {
  const preview = shareBox.querySelector('.share-preview')
  const status = shareBox.querySelector('.share-status')
  const actions = shareBox.querySelector('.share-actions')
  preview.replaceChildren()
  actions.classList.add('hidden')
  status.textContent = '正在生成图片……'
  shareBox.classList.remove('hidden')
  try {
    const saved = state.recordId ? getRecord(state.recordId) : null
    const blob = await makeShareImage({
      question: state.question.trim(),
      spread: state.spread,
      drawn: cards,
      time: saved?.time || Date.now(),
      notes: overview(state.spread, cards),
      deepText: state.deep.status === 'done' ? state.deep.text : '',
    })
    const url = URL.createObjectURL(blob)
    preview.append(el(`<img src="${url}" alt="分享图" />`))
    status.textContent = '手机上也可以长按图片保存。'
    actions.classList.remove('hidden')
    const file = new File([blob], `塔罗-${dayKey(Date.now())}.png`, { type: 'image/png' })
    actions.querySelector('#share-save').onclick = () => {
      const a = document.createElement('a')
      a.href = url
      a.download = file.name
      a.click()
    }
    const sys = actions.querySelector('#share-sys')
    sys.classList.toggle('hidden', !(navigator.canShare && navigator.canShare({ files: [file] })))
    sys.onclick = () => navigator.share({ files: [file], title: '塔罗占卜' }).catch(() => {})
  } catch (e) {
    status.textContent = e.message
  }
}
shareBox.querySelector('#share-close').addEventListener('click', () => shareBox.classList.add('hidden'))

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
const syncStatus = dialog.querySelector('.sync-status')
function openSettings() {
  const s = getSettings()
  const f = dialog.querySelector('form')
  f.baseUrl.value = s.baseUrl
  f.apiKey.value = s.apiKey
  f.model.value = s.model
  f.sound.checked = getPrefs().sound
  f.syncToken.value = getSync().token || ''
  const last = getSync().lastSync
  syncStatus.textContent = getSync().token ? (last ? `上次同步：${formatTime(last)}` : '还没有同步过') : ''
  syncStatus.className = 'sync-status'
  dialog.showModal()
}
function saveDialog() {
  const f = dialog.querySelector('form')
  saveSettings({
    baseUrl: f.baseUrl.value.trim() || 'https://api.quickrouter.ai/v1',
    apiKey: f.apiKey.value.trim(),
    model: f.model.value.trim() || 'gemini-3.5-flash',
  })
  setPrefs({ sound: f.sound.checked })
  const token = f.syncToken.value.trim()
  if (token !== (getSync().token || '')) setSync({ token, gistId: null, lastSync: null })
}
dialog.addEventListener('close', () => {
  if (dialog.returnValue !== 'save') return
  saveDialog()
  if (getSync().token) syncNow()
})
dialog.querySelector('#sync-now').addEventListener('click', () => {
  saveDialog()
  syncNow()
})
syncListeners.push((status, msg) => {
  syncStatus.textContent = msg
  syncStatus.className = `sync-status ${status}`
  if (status === 'ok' && ['history', 'daily', 'library'].includes(state.stage)) render()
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
    daily: renderDaily,
    library: renderLibrary,
    card: renderCard,
  }
  app.replaceChildren(views[state.stage]())
}

render()
syncNow()

// 通过网址打开时注册离线缓存（直接双击本地文件时浏览器不支持）。
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {})
}
