<script setup>
import { computed } from 'vue'

const props = defineProps({
  records: { type: Array, required: true },
  plans: { type: Object, default: () => ({}) },
  goal: { type: Number, default: 6 },
  today: { type: String, required: true },
})

const DAYS = 7
const W = 840
const H = 200
const PAD_L = 28
const PAD_B = 26
const PAD_T = 12

function key(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']

const days = computed(() => {
  const counts = {}
  props.records.forEach((r) => (counts[r.date] = (counts[r.date] || 0) + 1))
  const [y, m, d] = props.today.split('-').map(Number)
  const out = []
  // текущая неделя: с понедельника по воскресенье
  const mondayOffset = (new Date(y, m - 1, d).getDay() + 6) % 7 // пн = 0 … вс = 6
  for (let i = 0; i < DAYS; i++) {
    const dt = new Date(y, m - 1, d - mondayOffset + i)
    const k = key(dt)
    out.push({ key: k, count: counts[k] || 0, plan: props.plans[k] ?? props.goal, label: `${dt.getDate()}`, wd: WEEKDAYS[dt.getDay()], isToday: k === props.today, isFuture: k > props.today })
  }
  return out
})

const max = computed(() => Math.max(props.goal + 2, ...days.value.map((d) => Math.max(d.count, d.plan + 1))))
const plotH = H - PAD_B - PAD_T
const slot = (W - PAD_L) / DAYS
const barW = slot * 0.4
const barX = (i) => PAD_L + i * slot + (slot - barW) / 2
const barH = (d) => PAD_T + plotH - y(d.count)
const y = (v) => PAD_T + plotH - (v / max.value) * plotH
const ticks = computed(() => {
  const step = max.value > 12 ? 4 : 2
  const t = []
  for (let v = 0; v <= max.value; v += step) t.push(v)
  return t
})
const avg = computed(() => {
  const active = days.value.filter((d) => d.count > 0)
  const sum = days.value.reduce((s, d) => s + d.count, 0)
  return { sum, active: active.length, hit: days.value.filter((d) => d.count >= d.plan).length }
})
</script>

<template>
  <div class="card">
    <svg :viewBox="`0 0 ${W} ${H}`" class="chart" role="img" aria-label="Помидоры по дням за текущую неделю">
      <g v-for="t in ticks" :key="t">
        <line :x1="PAD_L" :x2="W" :y1="y(t)" :y2="y(t)" class="grid" />
        <text :x="PAD_L - 8" :y="y(t) + 4" class="tick" text-anchor="end">{{ t }}</text>
      </g>
      <g v-for="(d, i) in days" :key="d.key">
        <rect
          v-if="d.count"
          :x="barX(i)"
          :y="y(d.count)"
          :width="barW"
          :height="barH(d)"
          rx="4"
          :class="['barr', { done: d.count >= d.plan }]"
        >
          <title>{{ d.key }}: {{ d.count }}</title>
        </rect>
        <text :x="PAD_L + i * slot + slot / 2" :y="H - 8" class="day" :class="{ today: d.isToday, future: d.isFuture }" text-anchor="middle">
          {{ d.wd }} {{ d.label }}
        </text>
      </g>
      <!-- линия плана: отрезок на каждый день, чтобы у каждого дня был свой план -->
      <line
        v-for="(d, i) in days"
        :key="'plan-' + d.key"
        :x1="PAD_L + i * slot"
        :x2="PAD_L + (i + 1) * slot"
        :y1="y(d.plan)"
        :y2="y(d.plan)"
        class="goal"
      />
      <!-- та же линия белым, но видна только внутри столбиков — иначе тёмная линия теряется на красном -->
      <clipPath id="plan-on-bars">
        <template v-for="(d, i) in days" :key="'clip-' + d.key">
          <rect v-if="d.count" :x="barX(i)" :y="y(d.count)" :width="barW" :height="barH(d)" />
        </template>
      </clipPath>
      <g clip-path="url(#plan-on-bars)">
        <line
          v-for="(d, i) in days"
          :key="'plan-w-' + d.key"
          :x1="PAD_L + i * slot"
          :x2="PAD_L + (i + 1) * slot"
          :y1="y(d.plan)"
          :y2="y(d.plan)"
          class="goal on-bar"
        />
      </g>
    </svg>
    <div class="summary">
      За неделю: <b>{{ avg.sum }}</b> помидоров · активных дней <b>{{ avg.active }}</b> · цель выполнена <b>{{ avg.hit }}</b> раз
    </div>
  </div>
</template>

<style scoped>
.card { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 16px 16px 12px; }
.chart { width: 100%; height: auto; display: block; }
.grid { stroke: var(--line); stroke-width: 1; }
.tick, .day { font-size: 11px; fill: var(--muted); }
.day.today { fill: var(--red); font-weight: 700; }
.day.future { opacity: 0.5; }
.barr { fill: #eea79f; }
.barr.done { fill: var(--red); }
.goal { stroke: var(--red-dark); stroke-width: 1.5; stroke-dasharray: 5 4; }
.goal.on-bar { stroke: #fff; stroke-width: 2; }
.summary { color: var(--muted); font-size: 0.85rem; margin-top: 6px; }
.summary b { color: var(--ink); }
</style>
