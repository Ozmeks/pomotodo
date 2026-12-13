// Звуковой сигнал через Web Audio API, без внешних файлов.
let ctx = null

// Вызывать по клику пользователя, чтобы браузер разрешил звук позже.
export function unlockAudio() {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume()
  } catch {
    /* звук недоступен — не страшно */
  }
}

function tone(freq, start, duration) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(0.35, start + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  osc.connect(gain).connect(ctx.destination)
  osc.start(start)
  osc.stop(start + duration + 0.05)
}

// kind: 'work' — конец помидора (три ноты вверх), 'break' — конец перерыва (две ноты)
export function chime(kind = 'work') {
  unlockAudio()
  if (!ctx) return
  const t = ctx.currentTime + 0.05
  const notes = kind === 'work' ? [660, 880, 1100, 660, 880, 1100] : [880, 660]
  notes.forEach((f, i) => tone(f, t + i * 0.22 + (i >= 3 ? 0.3 : 0), 0.5))
}
