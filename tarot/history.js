// 占卜记录（保存在本机浏览器 localStorage）和根据问题推荐牌阵。
//
// 一条记录：{ id, time, updated, question, spreadId, cards: [{ id, reversed }], deepText, parentId, manual, daily }
// parentId 指向被追问的那条记录，同一个问题的多次追问组成一条「占卜链」。

const HISTORY_KEY = 'tarot-history'
const DELETED_KEY = 'tarot-deleted' // 已删除记录的 id，用于云同步时不让它们复活
const historyListeners = [] // 记录变化时的回调（云同步用）
const CARD_BY_ID = Object.fromEntries(DECK.map((c) => [c.id, c]))
const SPREAD_BY_ID = Object.fromEntries(SPREADS.map((s) => [s.id, s]))

function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    return Array.isArray(list) ? list.filter((r) => SPREAD_BY_ID[r.spreadId] && r.cards.every((c) => CARD_BY_ID[c.id])) : []
  } catch {
    return []
  }
}

function writeHistory(list) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list))
    historyListeners.forEach((f) => f())
    return true
  } catch {
    return false
  }
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

/** 新增一条记录，返回它的 id。 */
function addRecord(rec) {
  const list = loadHistory()
  const r = { id: newId(), time: Date.now(), deepText: '', parentId: null, manual: false, ...rec, updated: Date.now() }
  list.push(r)
  writeHistory(list)
  return r.id
}

function updateRecord(id, patch) {
  const list = loadHistory()
  const r = list.find((x) => x.id === id)
  if (!r) return
  Object.assign(r, patch, { updated: Date.now() })
  writeHistory(list)
}

function loadDeletedIds() {
  try {
    return JSON.parse(localStorage.getItem(DELETED_KEY) || '[]')
  } catch {
    return []
  }
}

function setDeletedIds(ids) {
  try {
    localStorage.setItem(DELETED_KEY, JSON.stringify([...new Set(ids)].slice(-2000)))
  } catch {
    /* ignore */
  }
}

/** 云同步：把另一处的记录合并进来（同 id 取较新的），返回合并后的 { records, deleted }。 */
function mergeHistory(remote) {
  const deleted = new Set([...loadDeletedIds(), ...(remote.deleted || [])])
  const byId = new Map()
  for (const r of [...loadHistory(), ...(remote.records || [])]) {
    if (!r || deleted.has(r.id) || !SPREAD_BY_ID[r.spreadId] || !Array.isArray(r.cards)) continue
    if (!r.cards.every((c) => CARD_BY_ID[c.id])) continue
    const old = byId.get(r.id)
    if (!old || (r.updated || r.time) > (old.updated || old.time)) byId.set(r.id, r)
  }
  const records = [...byId.values()].sort((a, b) => a.time - b.time)
  setDeletedIds([...deleted])
  return { records, deleted: [...deleted] }
}

/** 云同步：用合并后的结果覆盖本地（不触发同步回调，避免循环）。 */
function replaceHistoryQuietly(records) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(records))
  } catch {
    /* ignore */
  }
}

/** 某张牌在记录里出现的次数：{ total, up, rev, last }。 */
function cardStats(cardId) {
  const st = { total: 0, up: 0, rev: 0, last: null }
  for (const r of loadHistory()) {
    for (const c of r.cards) {
      if (c.id !== cardId) continue
      st.total++
      c.reversed ? st.rev++ : st.up++
      if (!st.last || r.time > st.last.time) st.last = r
    }
  }
  return st
}

/** 每日一牌：日期字符串（本地时间）。 */
function dayKey(t) {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 每日一牌记录：{ 'YYYY-MM-DD': record }。 */
function dailyRecords() {
  const out = {}
  for (const r of loadHistory()) if (r.daily) out[dayKey(r.time)] = out[dayKey(r.time)] || r
  return out
}

function getRecord(id) {
  return loadHistory().find((r) => r.id === id) || null
}

/** 删除一条记录及它之后的所有追问，返回删除的条数。 */
function deleteRecord(id) {
  const list = loadHistory()
  const gone = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const r of list) {
      if (r.parentId && gone.has(r.parentId) && !gone.has(r.id)) {
        gone.add(r.id)
        grew = true
      }
    }
  }
  setDeletedIds([...loadDeletedIds(), ...gone])
  writeHistory(list.filter((r) => !gone.has(r.id)))
  return gone.size
}

/** 从这条记录一直往上追溯到最初的问题，按时间顺序返回（不含它自己）。 */
function ancestors(id) {
  const list = loadHistory()
  const byId = Object.fromEntries(list.map((r) => [r.id, r]))
  const out = []
  let cur = byId[id]?.parentId
  while (cur && byId[cur] && out.length < 50) {
    out.unshift(byId[cur])
    cur = byId[cur].parentId
  }
  return out
}

/** 按占卜链分组：[{ root, items: [按时间排序的整条链] }]，最近有活动的排在前面。 */
function historyThreads() {
  const list = loadHistory()
  const byId = Object.fromEntries(list.map((r) => [r.id, r]))
  const rootOf = (r) => {
    let cur = r
    let guard = 0
    while (cur.parentId && byId[cur.parentId] && guard++ < 50) cur = byId[cur.parentId]
    return cur
  }
  const groups = new Map()
  for (const r of list) {
    const root = rootOf(r)
    if (!groups.has(root.id)) groups.set(root.id, { root, items: [] })
    groups.get(root.id).items.push(r)
  }
  const threads = [...groups.values()]
  for (const t of threads) t.items.sort((a, b) => a.time - b.time)
  threads.sort((a, b) => b.items[b.items.length - 1].time - a.items[a.items.length - 1].time)
  return threads
}

/** 把记录还原成 { card, reversed } 列表。 */
function recordCards(r) {
  return r.cards.map((c) => ({ card: CARD_BY_ID[c.id], reversed: !!c.reversed }))
}

function formatTime(t) {
  const d = new Date(t)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 导出全部记录为 JSON 文本。 */
function exportHistory() {
  return JSON.stringify({ app: 'tarot', version: 1, records: loadHistory() }, null, 2)
}

/** 导入 JSON 备份，与现有记录合并（同 id 跳过），返回新增条数。 */
function importHistory(text) {
  const data = JSON.parse(text)
  const incoming = Array.isArray(data) ? data : data.records
  if (!Array.isArray(incoming)) throw new Error('文件格式不对')
  const list = loadHistory()
  const have = new Set(list.map((r) => r.id))
  let added = 0
  for (const r of incoming) {
    if (!r || have.has(r.id) || !SPREAD_BY_ID[r.spreadId] || !Array.isArray(r.cards)) continue
    if (!r.cards.every((c) => CARD_BY_ID[c.id])) continue
    list.push(r)
    have.add(r.id)
    added++
  }
  writeHistory(list)
  return added
}

// ---------- 根据问题推荐牌阵 ----------

const RECOMMEND_RULES = [
  {
    id: 'choice',
    re: /还是|或者|要不要|该不该|应不应该|选哪|哪一个|哪个好|二选一|做选择|犹豫|去不去|换不换|辞不辞|接不接受/,
    reason: '问题里有两个选项需要比较，适合用「二选一」分别看两条路的过程和结果。',
  },
  {
    id: 'relation',
    re: /(?<!其)[他她]|对方|喜欢|感情|恋爱|恋人|男朋友|女朋友|男友|女友|伴侣|老公|老婆|丈夫|妻子|复合|暗恋|前任|相处|婚|桃花|朋友|同事|领导|上司|合伙|关系/,
    reason: '问题涉及两个人之间的关系，适合用「关系牌阵」分别看你、对方和关系的走向。',
  },
  {
    id: 'single',
    re: /今天|今日|明天|今晚|本周|这周|这一周|每日|日运|一句话|提示|指引/,
    reason: '短期或需要一个简单提示的问题，抽「单张牌」就够了。',
  },
  {
    id: 'celtic',
    re: /整体|全面|人生|未来一年|今年|明年|方向|迷茫|困惑|复杂|深入|详细/,
    reason: '问题比较复杂、需要全面分析，适合用经典的「凯尔特十字」。',
  },
  {
    id: 'three',
    re: /发展|未来|趋势|接下来|会怎样|会如何|怎么样|走向|前景|进展|结果|过去/,
    reason: '想了解事情的发展变化，适合用「时间之流」看过去、现在和未来。',
  },
  {
    id: 'single',
    re: /吗[？?]?$|是不是|会不会|能不能|可不可以|有没有/,
    reason: '这是一个是非题式的问题，抽「单张牌」直接看答案的倾向。',
  },
]

/** 返回 { id, reason }。followUp 为 true 时默认推荐单张牌。 */
function recommendSpread(question, followUp = false) {
  const q = (question || '').trim()
  if (!q) {
    return followUp
      ? { id: 'single', reason: '追问通常聚焦在一个具体的点上，「单张牌」就够了。' }
      : { id: 'three', reason: '没有写具体问题时，「时间之流」适合看整体运势。' }
  }
  for (const r of RECOMMEND_RULES) if (r.re.test(q)) return { id: r.id, reason: r.reason }
  if (q.length >= 40) return { id: 'celtic', reason: '问题描述比较详细复杂，适合用「凯尔特十字」全面分析。' }
  return followUp
    ? { id: 'single', reason: '追问通常聚焦在一个具体的点上，「单张牌」就够了。' }
    : { id: 'three', reason: '「时间之流」适合大多数问题，看清事情的来龙去脉。' }
}
