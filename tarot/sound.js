// 音效：用 Web Audio 现场合成，不需要音频文件。可在设置里关闭。

const PREFS_KEY = 'tarot-prefs'

function getPrefs() {
  try {
    return { sound: true, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }
  } catch {
    return { sound: true }
  }
}

function setPrefs(patch) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...getPrefs(), ...patch }))
  } catch {
    /* ignore */
  }
}

let audioCtx = null
function ctx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    audioCtx = new AC()
  }
  if (audioCtx.state === 'suspended') audioCtx.resume()
  return audioCtx
}

/** 一段经过滤波的白噪声，模拟纸牌摩擦。 */
function noise(c, at, dur, freq, gain) {
  const len = Math.max(1, Math.floor(c.sampleRate * dur))
  const buf = c.createBuffer(1, len, c.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len)
  const src = c.createBufferSource()
  src.buffer = buf
  const f = c.createBiquadFilter()
  f.type = 'bandpass'
  f.frequency.value = freq
  f.Q.value = 0.8
  const g = c.createGain()
  g.gain.value = gain
  src.connect(f).connect(g).connect(c.destination)
  src.start(at)
}

/** 柔和的钟声。 */
function chime(c, at, freq, gain = 0.08, dur = 1.2) {
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = 'sine'
  o.frequency.value = freq
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(gain, at + 0.02)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  o.connect(g).connect(c.destination)
  o.start(at)
  o.stop(at + dur)
}

function playSound(name) {
  if (!getPrefs().sound) return
  const c = ctx()
  if (!c) return
  const t = c.currentTime
  switch (name) {
    case 'shuffle':
      for (let i = 0; i < 18; i++) noise(c, t + i * 0.11 + Math.random() * 0.03, 0.06, 2500 + Math.random() * 1500, 0.25)
      break
    case 'pick':
      noise(c, t, 0.08, 1800, 0.3)
      chime(c, t + 0.02, 880, 0.03, 0.4)
      break
    case 'flip':
      noise(c, t, 0.14, 1200, 0.35)
      break
    case 'reveal':
      ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => chime(c, t + i * 0.12, f, 0.06, 1.6))
      break
  }
  if (name === 'pick' && navigator.vibrate) navigator.vibrate(10)
}
