// 内置牌阵。positions 里的 x / y 是牌面在牌阵中的网格坐标（以一张牌的宽 / 高为单位），
// cross: true 表示这张牌横放压在前一张牌上（凯尔特十字的第 2 张）。

export const SPREADS = [
  {
    id: 'single',
    name: '单张牌',
    desc: '最简单的牌阵，适合每日指引或回答一个明确的问题。',
    positions: [{ name: '指引', meaning: '对当前问题最核心的提示', x: 0, y: 0 }],
  },
  {
    id: 'three',
    name: '时间之流',
    desc: '过去、现在、未来，看清事情的来龙去脉。',
    positions: [
      { name: '过去', meaning: '造成现状的原因与经历', x: 0, y: 0 },
      { name: '现在', meaning: '当前的处境与状态', x: 1, y: 0 },
      { name: '未来', meaning: '照目前趋势发展的可能结果', x: 2, y: 0 },
    ],
  },
  {
    id: 'choice',
    name: '二选一',
    desc: '在两个选项之间犹豫时，比较各自的发展与结果。',
    positions: [
      { name: '现状', meaning: '你目前的处境与心态', x: 1, y: 2 },
      { name: '选择 A 的过程', meaning: '选择 A 之后会经历什么', x: 0, y: 1 },
      { name: '选择 B 的过程', meaning: '选择 B 之后会经历什么', x: 2, y: 1 },
      { name: '选择 A 的结果', meaning: '选择 A 最终可能的结果', x: 0, y: 0 },
      { name: '选择 B 的结果', meaning: '选择 B 最终可能的结果', x: 2, y: 0 },
    ],
  },
  {
    id: 'relation',
    name: '关系牌阵',
    desc: '用于恋爱、友情、合作等两人关系。',
    positions: [
      { name: '我', meaning: '你在这段关系中的状态与想法', x: 0, y: 1 },
      { name: '对方', meaning: '对方在这段关系中的状态与想法', x: 2, y: 1 },
      { name: '关系现状', meaning: '这段关系目前的样子', x: 1, y: 1 },
      { name: '阻碍', meaning: '关系中存在的问题或挑战', x: 1, y: 2 },
      { name: '未来发展', meaning: '关系接下来可能的走向', x: 1, y: 0 },
    ],
  },
  {
    id: 'celtic',
    name: '凯尔特十字',
    desc: '经典的十张牌阵，全面分析一个复杂的问题。',
    positions: [
      { name: '现状', meaning: '问题的核心与当前处境', x: 1.4, y: 1 },
      { name: '阻碍', meaning: '横在面前的挑战或助力', x: 1.4, y: 1, cross: true },
      { name: '根基', meaning: '问题的深层原因、潜意识', x: 1.4, y: 2 },
      { name: '过去', meaning: '正在离去的影响', x: 0, y: 1 },
      { name: '目标', meaning: '你意识中追求的目标或最好的可能', x: 1.4, y: 0 },
      { name: '近期未来', meaning: '即将到来的发展', x: 2.8, y: 1 },
      { name: '自我', meaning: '你对这件事的态度', x: 4.2, y: 3 },
      { name: '环境', meaning: '周围的人与外部影响', x: 4.2, y: 2 },
      { name: '希望与恐惧', meaning: '内心的期待或担忧', x: 4.2, y: 1 },
      { name: '最终结果', meaning: '事情最可能的结局', x: 4.2, y: 0 },
    ],
  },
]
