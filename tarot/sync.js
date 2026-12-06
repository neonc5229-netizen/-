// 云同步：把占卜记录保存到你自己 GitHub 账号下的一个私密 Gist，
// 在手机、电脑、本地文件等不同地方填同一个 Token，就能共享同一份记录。

const SYNC_KEY = 'tarot-sync' // { token, gistId, lastSync }
const GIST_FILE = 'tarot-history.json'
const GIST_DESC = '塔罗占卜记录（tarot-history）'

function getSync() {
  try {
    return JSON.parse(localStorage.getItem(SYNC_KEY) || '{}')
  } catch {
    return {}
  }
}

function setSync(patch) {
  try {
    localStorage.setItem(SYNC_KEY, JSON.stringify({ ...getSync(), ...patch }))
  } catch {
    /* ignore */
  }
}

async function gh(path, token, opts = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...opts,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  if (res.status === 401) throw new Error('Token 无效或已过期')
  if (res.status === 403 || res.status === 404) {
    if (path.startsWith('/gists/')) return null
    throw new Error('Token 没有 gist 权限')
  }
  if (!res.ok) throw new Error(`GitHub 返回 ${res.status}`)
  return res.json()
}

/** 找到用来存记录的 Gist（没有就返回 null）。 */
async function findGist(token) {
  for (let page = 1; page <= 5; page++) {
    const list = await gh(`/gists?per_page=100&page=${page}`, token)
    const hit = list.find((g) => g.files && g.files[GIST_FILE])
    if (hit) return hit.id
    if (list.length < 100) break
  }
  return null
}

async function readGist(token, id) {
  const g = await gh(`/gists/${id}`, token)
  if (!g) return null
  const f = g.files[GIST_FILE]
  if (!f) return { records: [], deleted: [] }
  const text = f.truncated ? await (await fetch(f.raw_url)).text() : f.content
  try {
    return JSON.parse(text)
  } catch {
    return { records: [], deleted: [] }
  }
}

let syncing = null
const syncListeners = [] // (status, message) => void

function notifySync(status, msg) {
  syncListeners.forEach((f) => f(status, msg))
}

/** 与 Gist 双向合并一次。没有配置 Token 时什么也不做。 */
async function syncNow() {
  const { token } = getSync()
  if (!token) return false
  if (syncing) return syncing
  syncing = (async () => {
    notifySync('syncing', '正在同步……')
    try {
      let { gistId } = getSync()
      let remote = gistId ? await readGist(token, gistId) : null
      if (!remote) {
        gistId = await findGist(token)
        remote = gistId ? await readGist(token, gistId) : { records: [], deleted: [] }
      }
      const merged = mergeHistory(remote || {})
      replaceHistoryQuietly(merged.records)
      const content = JSON.stringify({ app: 'tarot', version: 1, ...merged })
      if (gistId) {
        const ok = await gh(`/gists/${gistId}`, token, { method: 'PATCH', body: JSON.stringify({ files: { [GIST_FILE]: { content } } }) })
        if (!ok) throw new Error('无法写入 Gist，请检查 Token 的 gist 权限')
      } else {
        const g = await gh('/gists', token, {
          method: 'POST',
          body: JSON.stringify({ description: GIST_DESC, public: false, files: { [GIST_FILE]: { content } } }),
        })
        gistId = g.id
      }
      setSync({ gistId, lastSync: Date.now() })
      notifySync('ok', `已同步 · ${formatTime(Date.now())}`)
      return true
    } catch (e) {
      notifySync('error', `同步失败：${e.message}`)
      return false
    } finally {
      syncing = null
    }
  })()
  return syncing
}

// 记录有变化时，稍等片刻自动同步。
let syncTimer = null
historyListeners.push(() => {
  if (!getSync().token) return
  clearTimeout(syncTimer)
  syncTimer = setTimeout(syncNow, 1500)
})
