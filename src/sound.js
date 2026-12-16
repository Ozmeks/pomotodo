// Timer signals synthesized with the Web Audio API (no audio files).
let ctx = null

// Call from a user click: Safari only allows audio from a context created on a user gesture.
// A fresh context every time, because Safari breaks long-lived ones (sleep, output device change).
export function unlockAudio() {
  try {
    ctx?.close()
    ctx = new (window.AudioContext || window.webkitAudioContext)()
  } catch {
    // Audio unavailable: stay silent rather than throw.
  }
}

// Plays one sine note with a short fade in/out to avoid clicks.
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

// kind: 'work' — end of a pomodoro (two rising triplets, 6 notes),
//       'break' — end of a break (2 falling notes).
export function playSignal(kind = 'work') {
  // Don't recreate the context here: without a user gesture Safari would keep it muted.
  if (!ctx) unlockAudio()
  if (!ctx) return
  if (ctx.state !== 'running') ctx.resume()
  const t = ctx.currentTime + 0.05
  const notes = kind === 'work' ? [660, 880, 1100, 660, 880, 1100] : [880, 660]
  // 0.22 s between notes, plus a 0.3 s pause between the two triplets
  notes.forEach((f, i) => tone(f, t + i * 0.22 + (i >= 3 ? 0.3 : 0), 0.5))
}
