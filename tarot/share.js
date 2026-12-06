// 生成分享图：牌面 + 问题 + 简短解读，画在 canvas 上导出为 PNG。

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = src
  })
}

/** 按字符折行（适合中文），返回行数组。 */
function wrapText(g, text, maxW) {
  const lines = []
  for (const para of String(text).split('\n')) {
    let line = ''
    for (const ch of para) {
      if (g.measureText(line + ch).width > maxW && line) {
        lines.push(line)
        line = ch
      } else line += ch
    }
    lines.push(line)
  }
  return lines
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

/** 去掉 Markdown 标记，取前 limit 个字。 */
function plainExcerpt(md, limit) {
  const t = md
    .split('\n')
    .map((l) => l.replace(/^#{1,4}\s+/, '').replace(/^[-*]\s+/, '· ').replace(/\*\*/g, '').trim())
    .filter(Boolean)
    .join('\n')
  return t.length > limit ? t.slice(0, limit) + '……' : t
}

/**
 * 生成分享图，返回 PNG Blob。
 * opts: { question, spread, drawn, time, notes: string[], deepText }
 */
async function makeShareImage({ question, spread, drawn, time, notes, deepText }) {
  const W = 1080
  const pad = 72
  const inner = W - pad * 2
  const font = '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif'
  const gold = '#e8c878'
  const text = '#ece6f5'
  const muted = '#a99fbd'

  const imgs = await Promise.all(drawn.map((d) => loadImage(imgSrc(d.card))))

  const c = document.createElement('canvas')
  c.width = W
  c.height = 6000
  const g = c.getContext('2d')
  let y = pad

  // 背景先铺满，最后再裁剪高度
  const bg = g.createLinearGradient(0, 0, 0, c.height)
  bg.addColorStop(0, '#2c2145')
  bg.addColorStop(0.25, '#15111f')
  bg.addColorStop(1, '#15111f')
  g.fillStyle = bg
  g.fillRect(0, 0, W, c.height)

  g.textAlign = 'center'
  g.textBaseline = 'top'
  g.fillStyle = gold
  g.font = `600 52px ${font}`
  g.fillText(`✦ ${spread.name} ✦`, W / 2, y)
  y += 80
  g.fillStyle = muted
  g.font = `30px ${font}`
  g.fillText(formatTime(time), W / 2, y)
  y += 60

  if (question) {
    g.fillStyle = text
    g.font = `38px ${font}`
    for (const line of wrapText(g, `「${question}」`, inner)) {
      g.fillText(line, W / 2, y)
      y += 54
    }
    y += 20
  }

  // 牌面网格
  const n = drawn.length
  const perRow = n <= 3 ? n : n <= 6 ? 3 : 5
  const gap = 28
  const cw = Math.min(n === 1 ? 360 : 280, (inner - gap * (perRow - 1)) / perRow)
  const ch = cw * (527 / 300)
  const labelH = 96
  for (let row = 0; row * perRow < n; row++) {
    const items = drawn.slice(row * perRow, row * perRow + perRow)
    const rowW = items.length * cw + (items.length - 1) * gap
    let x = (W - rowW) / 2
    items.forEach((d, k) => {
      const i = row * perRow + k
      g.save()
      roundRect(g, x, y, cw, ch, 12)
      g.clip()
      if (d.reversed) {
        g.translate(x + cw / 2, y + ch / 2)
        g.rotate(Math.PI)
        g.drawImage(imgs[i], -cw / 2, -ch / 2, cw, ch)
      } else g.drawImage(imgs[i], x, y, cw, ch)
      g.restore()
      g.fillStyle = gold
      g.font = `${n > 6 ? 22 : 26}px ${font}`
      g.fillText(`${i + 1}. ${spread.positions[i].name}`, x + cw / 2, y + ch + 12, cw + gap)
      g.fillStyle = text
      g.font = `600 ${n > 6 ? 24 : 28}px ${font}`
      g.fillText(`${d.card.name}·${d.reversed ? '逆' : '正'}`, x + cw / 2, y + ch + 48, cw + gap)
      x += cw + gap
    })
    y += ch + labelH
  }
  y += 10

  // 文字解读
  const block = (title, body) => {
    g.textAlign = 'left'
    g.fillStyle = gold
    g.font = `600 34px ${font}`
    g.fillText(title, pad, y)
    y += 56
    g.fillStyle = text
    g.font = `30px ${font}`
    for (const line of wrapText(g, body, inner)) {
      g.fillText(line, pad, y)
      y += 46
    }
    y += 26
  }
  if (deepText) block('解读摘要', plainExcerpt(deepText, 220))
  else if (notes.length) block('整体观察', notes.slice(0, 3).map((t) => `· ${t}`).join('\n'))

  g.textAlign = 'center'
  g.fillStyle = muted
  g.font = `26px ${font}`
  y += 10
  g.fillText('✦ 塔罗占卜 ✦', W / 2, y)
  y += 40 + pad / 2

  const out = document.createElement('canvas')
  out.width = W
  out.height = Math.ceil(y)
  out.getContext('2d').drawImage(c, 0, 0)
  return new Promise((resolve, reject) => {
    try {
      out.toBlob((b) => (b ? resolve(b) : reject(new Error('生成失败'))), 'image/png')
    } catch {
      // 直接双击打开本地文件时，浏览器不允许导出含图片的画布。
      reject(new Error('直接打开本地文件时无法生成图片，请通过网址打开后再试'))
    }
  })
}
