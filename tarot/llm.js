// 深入解析：通过 OpenAI 兼容接口调用大模型，流式返回文字。

const KEY = 'tarot-settings'
const SHARED_KEY = 'jr-settings' // 日语阅读应用的设置（同一网站下共享）
const DEFAULTS = { baseUrl: 'https://api.quickrouter.ai/v1', apiKey: '', model: 'gemini-3.5-flash' }

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}

function getSettings() {
  const own = readJson(KEY)
  if (own) return { ...DEFAULTS, ...own }
  const shared = readJson(SHARED_KEY)
  if (shared) {
    return {
      baseUrl: shared.baseUrl || DEFAULTS.baseUrl,
      apiKey: shared.apiKey || '',
      model: shared.deepModel || DEFAULTS.model,
    }
  }
  return { ...DEFAULTS }
}

function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* 存储不可用 */
  }
}

const SYSTEM = `你是一位经验丰富、温和而坦诚的塔罗占卜师，使用韦特塔罗体系。
根据用户的问题、牌阵和抽到的牌，给出一份深入、连贯的中文解读：
1. 先用一两句话点出整组牌的核心讯息；
2. 逐个位置解读，结合位置含义、正逆位，并说明这张牌与问题的具体联系；
3. 分析牌与牌之间的呼应、冲突与演变（元素、数字、大小阿尔卡那、人物牌等）；
4. 给出综合结论和切实可行的建议。
用 Markdown 输出，用 ### 作为小标题，语言自然、具体，避免空泛套话，不要做绝对化的预言，也不要提供医疗、法律、投资方面的确定性结论。`

const FOLLOW_UP_NOTE = `
这是一次追问：用户之前已经就同一件事占卜过（记录在「之前的占卜」里）。请把本次抽到的牌与之前的牌和解读联系起来，重点回答这次追问的问题，不要重复之前已经讲过的内容。`

function cardLines(spread, drawn) {
  return drawn
    .map(
      ({ card, reversed }, i) =>
        `${i + 1}. 位置「${spread.positions[i].name}」（${spread.positions[i].meaning}）：${card.name}（${card.en}）${orientName(reversed)}`,
    )
    .join('\n')
}

/** previous：同一条占卜链里之前的占卜 [{ question, spread, drawn, deepText }]，按时间顺序。 */
function buildPrompt(question, spread, drawn, previous = []) {
  const prev = previous.map((p, i) => {
    const summary = p.deepText ? `\n当时的深入解读（节选）：\n${p.deepText.slice(0, 1200)}` : ''
    return `【第 ${i + 1} 次】问题：${p.question || '（未写问题）'}\n牌阵：${p.spread.name}\n${cardLines(p.spread, p.drawn)}${summary}`
  })
  const head = prev.length ? `之前的占卜：\n${prev.join('\n\n')}\n\n——以下是本次追问——\n` : ''
  return `${head}问题：${question || '（未指定具体问题，请做整体运势的解读）'}
牌阵：${spread.name}（${spread.positions.length} 张）
抽到的牌：
${cardLines(spread, drawn)}`
}

/**
 * 请求深入解析。onText 每收到一段文字就以完整的累计文本回调一次。
 * 返回最终文本。
 */
async function deepReading({ question, spread, drawn, previous = [], onText, signal }) {
  const s = getSettings()
  if (!s.apiKey) throw new Error('请先点右上角 ⚙ 填写 API Key')
  const res = await fetch(`${s.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.apiKey}` },
    body: JSON.stringify({
      model: s.model,
      temperature: 0.8,
      max_tokens: 6000,
      stream: true,
      messages: [
        { role: 'system', content: previous.length ? SYSTEM + FOLLOW_UP_NOTE : SYSTEM },
        { role: 'user', content: buildPrompt(question, spread, drawn, previous) },
      ],
    }),
  })
  if (!res.ok) {
    let msg = `${res.status}`
    try {
      const j = await res.json()
      msg += ' ' + (j?.error?.message ?? '')
    } catch {
      /* ignore */
    }
    throw new Error(`请求失败：${msg}`)
  }

  // 有的接口会忽略 stream 参数，直接返回完整 JSON。
  if (!(res.headers.get('content-type') || '').includes('event-stream')) {
    const j = await res.json()
    const text = j?.choices?.[0]?.message?.content ?? ''
    if (!text) throw new Error('模型没有返回内容')
    onText(text)
    return text
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let nl
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') continue
      try {
        const delta = JSON.parse(data)?.choices?.[0]?.delta?.content
        if (delta) {
          text += delta
          onText(text)
        }
      } catch {
        /* 忽略不完整的行 */
      }
    }
  }
  if (!text) throw new Error('模型没有返回内容')
  return text
}
