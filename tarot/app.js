import { DECK } from './cards.js'
import { SPREADS } from './spreads.js'
import { overview, readCard, orientName } from './interpret.js'
import { deepReading, getSettings, saveSettings } from './llm.js'

const app = document.getElementById('app')
const CARD_RATIO = 527 / 300 // 牌面图片的高宽比

const state = {
  stage: 'select', // select → shuffle → draw → reveal
  question: '',
  spread: null,
  deck: [], // 洗好的牌：{ card, reversed }
  picked: [], // 用户抽到的牌在 deck 中的下标
  flipped: [],
  deep: { status: 'idle', text: '', error: '', ctrl: null },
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

function go(stage) {
  state.stage = stage
  render()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function reset() {
  state.deep.ctrl?.abort()
  Object.assign(state, {
    stage: 'select',
    spread: null,
    deck: [],
    picked: [],
    flipped: [],
    deep: { status: 'idle', text: '', error: '', ctrl: null },
  })
  render()
}

// ---------- 1. 选择牌阵 ----------

function renderSelect() {
  const view = el(`
    <section class="stage select">
      <h1>静下心来，想一个问题</h1>
      <p class="sub">问题越具体，解读越有针对性；不写也可以，系统会做整体解读。</p>
      <textarea id="question" rows="2" maxlength="200" placeholder="例如：我接下来三个月的工作发展会怎样？"></textarea>
      <h2>选择牌阵</h2>
      <div class="spread-list"></div>
    </section>`)
  const q = view.querySelector('#question')
  q.value = state.question
  q.addEventListener('input', () => (state.question = q.value))

  const list = view.querySelector('.spread-list')
  for (const sp of SPREADS) {
    const btn = el(`
      <button class="spread-item" type="button">
        <div class="spread-preview"></div>
        <div class="spread-info">
          <strong>${sp.name}<span class="count">${sp.positions.length} 张</span></strong>
          <span>${sp.desc}</span>
          <small>${sp.positions.map((p) => p.name).join(' · ')}</small>
        </div>
      </button>`)
    btn.querySelector('.spread-preview').append(miniLayout(sp))
    btn.addEventListener('click', () => {
      state.spread = sp
      go('shuffle')
    })
    list.append(btn)
  }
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
  view.querySelector(".back-link").addEventListener("click", reset)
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
      const slot = tray.children[state.picked.length]
      slot.classList.add('filled')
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
  const view = el(`
    <section class="stage reveal">
      <h1>${esc(sp.name)}</h1>
      ${state.question ? `<p class="question">「${esc(state.question)}」</p>` : ''}
      <p class="sub hint-flip">点击牌面翻开，或者</p>
      <button class="btn small" id="flip-all" type="button">全部翻开</button>
      <div class="board"></div>
      <div class="reading"></div>
    </section>`)
  const board = view.querySelector('.board')
  const cards = drawn()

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

  function labelFor(i) {
    const next = sp.positions[i + 1]
    return next?.cross ? `${i + 1} ${sp.positions[i].name} · ${i + 2} ${next.name}` : sp.positions[i].name
  }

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
      <h2>基础解析</h2>
      <div class="per-card"></div>
      <div class="panel overview">
        <h3>整体观察</h3>
        <ul>${overview(sp, cards).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      </div>
      <div class="deep"></div>
      <div class="actions">
        <button class="btn ghost" id="restart" type="button">重新占卜</button>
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
  view.querySelector('#restart').addEventListener('click', reset)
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
        <p>AI 会结合你的问题，把每张牌和牌之间的关系串起来，给出完整的解读和建议。</p>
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
  }
  box.append(v)
}

async function startDeep(box) {
  const d = state.deep
  d.ctrl?.abort()
  const ctrl = new AbortController()
  Object.assign(d, { status: 'loading', text: '', error: '', ctrl })
  renderDeep(box)
  let pending = false
  try {
    await deepReading({
      question: state.question.trim(),
      spread: state.spread,
      drawn: drawn(),
      signal: ctrl.signal,
      onText: (t) => {
        d.text = t
        if (pending) return
        pending = true
        requestAnimationFrame(() => {
          pending = false
          if (d.ctrl === ctrl) renderDeep(box)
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
  renderDeep(box)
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
document.getElementById('home-btn').addEventListener('click', reset)

// ---------- 渲染 ----------

function render() {
  window.onresize = null
  const views = { select: renderSelect, shuffle: renderShuffle, draw: renderDraw, reveal: renderReveal }
  app.replaceChildren(views[state.stage]())
}

render()
