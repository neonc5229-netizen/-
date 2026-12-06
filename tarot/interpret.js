// 系统自带的基础解析：完全离线，由牌义库和简单的规则拼出来。
import { SUIT_INFO } from './cards.js'

const NUMBER_THEMES = {
  1: '新的开始与潜力',
  2: '平衡、选择与伙伴',
  3: '成长、合作与表达',
  4: '稳定与停顿',
  5: '冲突与变动',
  6: '和谐与互助',
  7: '考验与反思',
  8: '行动与力量',
  9: '接近完成',
  10: '一个周期的结束',
}

export const orientName = (reversed) => (reversed ? '逆位' : '正位')

/** 单张牌在某个位置上的解读。 */
export function readCard(card, reversed, position) {
  const o = reversed ? 'rev' : 'up'
  return {
    title: `${card.name} · ${orientName(reversed)}`,
    keywords: card.keywords[o],
    text: card.meaning[o],
    lead: `「${position.name}」代表${position.meaning}。`,
  }
}

/** 整个牌阵的总体观察。 */
export function overview(spread, drawn) {
  const n = drawn.length
  const notes = []
  if (n === 1) {
    const { card, reversed } = drawn[0]
    notes.push(
      card.arcana === 'major'
        ? `抽到大阿尔卡那「${card.name}」，这是一个分量较重的提示，关乎更大的人生课题。`
        : `抽到「${card.name}」，属于${SUIT_INFO[card.suit].name}牌组，重点在${SUIT_INFO[card.suit].theme}。`,
    )
    notes.push(reversed ? '逆位提示能量受阻或需要向内反省，事情可能有些延迟。' : '正位说明这股能量正在顺畅地发挥作用。')
    return notes
  }

  const majors = drawn.filter((d) => d.card.arcana === 'major').length
  if (majors >= Math.ceil(n / 2)) {
    notes.push(`大阿尔卡那有 ${majors} 张，占了多数：这件事涉及人生中比较重要的课题，有些力量超出个人掌控，顺势而为比强求更好。`)
  } else if (majors === 0) {
    notes.push('没有大阿尔卡那：事情主要关乎日常层面，结果在很大程度上取决于你自己的选择和行动。')
  } else {
    notes.push(`大阿尔卡那有 ${majors} 张，命运的推动与个人的努力都在发挥作用。`)
  }

  const suitCount = {}
  for (const { card } of drawn) if (card.suit) suitCount[card.suit] = (suitCount[card.suit] || 0) + 1
  const ranked = Object.entries(suitCount).sort((a, b) => b[1] - a[1])
  if (ranked.length && ranked[0][1] >= 2 && (ranked.length === 1 || ranked[0][1] > ranked[1][1])) {
    const s = SUIT_INFO[ranked[0][0]]
    notes.push(`${s.name}牌最多（${ranked[0][1]} 张，元素为${s.element}）：主题集中在${s.theme}。`)
  }

  const rev = drawn.filter((d) => d.reversed).length
  if (rev === 0) notes.push('全部是正位：能量流动顺畅，局面整体比较明朗。')
  else if (rev === n) notes.push('全部是逆位：能量普遍受阻，事情可能进展缓慢，更需要向内寻找原因。')
  else if (rev > n / 2) notes.push(`逆位有 ${rev} 张，偏多：存在一些阻碍或延迟，要多留意内心的抗拒和尚未解决的问题。`)
  else notes.push(`正位 ${n - rev} 张、逆位 ${rev} 张：整体较为平稳，少数方面需要调整。`)

  const courts = drawn.filter((d) => d.card.arcana === 'minor' && d.card.number > 10).length
  if (courts >= 2) notes.push(`宫廷牌有 ${courts} 张：可能有多个人物牵涉其中，或者你需要扮演不同的角色。`)

  const numCount = {}
  for (const { card } of drawn) if (card.arcana === 'minor' && card.number <= 10) numCount[card.number] = (numCount[card.number] || 0) + 1
  for (const [num, c] of Object.entries(numCount)) {
    if (c >= 2) notes.push(`出现了 ${c} 张数字 ${num === '1' ? '王牌' : num} 的牌，强调「${NUMBER_THEMES[num]}」。`)
  }

  notes.push(...spreadNotes(spread, drawn))
  return notes
}

function label(d) {
  return `「${d.card.name}${orientName(d.reversed)}」`
}

function spreadNotes(spread, drawn) {
  switch (spread.id) {
    case 'three':
      return [`从过去的${label(drawn[0])}，到现在的${label(drawn[1])}，再走向未来的${label(drawn[2])}，可以看出事情演变的脉络。`]
    case 'choice': {
      const [, , , a, b] = drawn
      const out = [`选择 A 的结果是${label(a)}，选择 B 的结果是${label(b)}。`]
      if (a.reversed !== b.reversed) out.push(`单从正逆位看，选择 ${a.reversed ? 'B' : 'A'} 的结果更顺利一些，但也请结合两条路的过程牌一起考虑。`)
      return out
    }
    case 'relation':
      return [`你是${label(drawn[0])}，对方是${label(drawn[1])}；关系的走向为${label(drawn[4])}。`]
    case 'celtic':
      return [`核心局面是${label(drawn[0])}，挑战是${label(drawn[1])}，最终结果指向${label(drawn[9])}。`]
    default:
      return []
  }
}
