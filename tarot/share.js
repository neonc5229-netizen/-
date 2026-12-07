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
      // 句号、逗号等标点不放在行首，宁可让这一行稍微超出一点。
      if (g.measureText(line + ch).width > maxW && line && !'，。、；：！？）」』”’,.;:!?)'.includes(ch)) {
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

/** 把 Markdown 拆成可绘制的块：{ type: 'h' | 'li' | 'p', text }。 */
function mdBlocks(md) {
  const out = []
  for (const raw of md.split('\n')) {
    const line = raw.trim().replace(/\*\*/g, '')
    if (!line) continue
    const h = line.match(/^#{1,4}\s+(.*)/)
    const li = line.match(/^(?:[-*]|\d+\.)\s+(.*)/)
    if (h) out.push({ type: 'h', text: h[1] })
    else if (li) out.push({ type: 'li', text: li[1], num: /^\d/.test(line) ? line.match(/^\d+/)[0] : null })
    else out.push({ type: 'p', text: line })
  }
  return out
}

/**
 * 生成分享图，返回 PNG Blob。有深入解析时会把完整内容画进去（图片会比较长）。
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

  /** 画整张图，返回总高度。第一次在小画布上跑一遍用来量高度，第二次真正绘制。 */
  function paint(g, H) {
    let y = pad
    const bg = g.createLinearGradient(0, 0, 0, Math.max(H, 1))
    bg.addColorStop(0, '#2c2145')
    bg.addColorStop(Math.min(1, 1600 / Math.max(H, 1600)), '#15111f')
    bg.addColorStop(1, '#15111f')
    g.fillStyle = bg
    g.fillRect(0, 0, W, H)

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

    // 文字部分
    g.textAlign = 'left'
    const title = (t) => {
      g.fillStyle = gold
      g.font = `600 36px ${font}`
      g.fillText(t, pad, y)
      y += 62
    }
    const lines = (body, x, width, size = 30, color = text, lh = 46) => {
      g.fillStyle = color
      g.font = `${size}px ${font}`
      for (const line of wrapText(g, body, width)) {
        g.fillText(line, x, y)
        y += lh
      }
    }

    if (deepText) {
      title('深入解析')
      for (const b of mdBlocks(deepText)) {
        if (b.type === 'h') {
          y += 14
          g.fillStyle = gold
          g.font = `600 32px ${font}`
          for (const line of wrapText(g, b.text, inner)) {
            g.fillText(line, pad, y)
            y += 46
          }
          y += 6
        } else if (b.type === 'li') {
          g.fillStyle = gold
          g.font = `30px ${font}`
          g.fillText(b.num ? `${b.num}.` : '•', pad + 4, y)
          lines(b.text, pad + 44, inner - 44)
          y += 8
        } else {
          lines(b.text, pad, inner)
          y += 14
        }
      }
      y += 20
    } else if (notes.length) {
      title('整体观察')
      for (const t of notes) {
        g.fillStyle = gold
        g.font = `30px ${font}`
        g.fillText('•', pad + 4, y)
        lines(t, pad + 44, inner - 44)
        y += 8
      }
      y += 20
    }

    g.textAlign = 'center'
    g.fillStyle = muted
    g.font = `26px ${font}`
    y += 10
    g.fillText('✦ 塔罗占卜 ✦', W / 2, y)
    return y + 40 + pad / 2
  }

  // 第一遍：量出总高度
  const probe = document.createElement('canvas')
  probe.width = W
  probe.height = 10
  const H = Math.ceil(paint(probe.getContext('2d'), 10))

  // 手机浏览器对画布大小有限制，太长时整体缩小一些。
  const scale = Math.min(1, 15000 / H)
  const out = document.createElement('canvas')
  out.width = Math.round(W * scale)
  out.height = Math.round(H * scale)
  const g = out.getContext('2d')
  g.scale(scale, scale)
  paint(g, H)

  return new Promise((resolve, reject) => {
    try {
      out.toBlob((b) => (b ? resolve(b) : reject(new Error('生成失败'))), 'image/png')
    } catch {
      // 直接双击打开本地文件时，浏览器不允许导出含图片的画布。
      reject(new Error('直接打开本地文件时无法生成图片，请通过网址打开后再试'))
    }
  })
}
