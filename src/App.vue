<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from "vue";
import { playSignal, unlockAudio } from "./sound.js";
import RecordsTable from "./components/RecordsTable.vue";
import DailyChart from "./components/DailyChart.vue";

// ?fast in the URL: short timers (10 s / 5 s) for testing
const FAST = new URLSearchParams(location.search).has("fast");
const WORK_MS = FAST ? 10_000 : 25 * 60_000;
const BREAK_MS = FAST ? 5_000 : 5 * 60_000;
const DAILY_GOAL = 6; // default plan for days without their own
const DEFAULT_CATEGORIES = ["Study", "Coding", "Administrative tasks"];
const STATE_KEY = "pomotodo-state";

// phase: idle | work | describe | break
const phase = ref("idle");
const endAt = ref(0);
const startedAt = ref(0);
const now = ref(Date.now());
const breakJustEnded = ref(false);

const records = ref([]);
const plans = ref({}); // { "2026-12-09": 8 }
const loadError = ref("");
const description = ref("");
const category = ref(
  localStorage.getItem("pomotodo-last-category") || DEFAULT_CATEGORIES[0],
);
const saving = ref(false);
const saveError = ref("");
const descInput = ref(null);

const categories = computed(() => {
  const set = new Set(DEFAULT_CATEGORIES);
  records.value.forEach((r) => set.add(r.category));
  return [...set];
});

const remaining = computed(() => Math.max(0, endAt.value - now.value));
const total = computed(() => (phase.value === "break" ? BREAK_MS : WORK_MS));
const progress = computed(() =>
  phase.value === "work" || phase.value === "break"
    ? 1 - remaining.value / total.value
    : 0,
);
const clock = computed(() => {
  const ms =
    phase.value === "work" || phase.value === "break"
      ? remaining.value
      : WORK_MS;
  // clamp to full duration so 25:01 doesn't flash on start
  const s = Math.ceil(Math.min(ms, total.value) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
});

const todayKey = computed(() => dateKey(new Date(now.value)));
const todayPlan = computed(() => plans.value[todayKey.value] ?? DAILY_GOAL);

// Week shown in the chart and records: 0 = current week, -1 = previous, ...
const weekOffset = ref(0);
function weekDay(i) {
  // Date of the i-th day (0 = Monday) of the selected week
  const [y, m, d] = todayKey.value.split("-").map(Number);
  const monday = d - ((new Date(y, m - 1, d).getDay() + 6) % 7);
  return new Date(y, m - 1, monday + weekOffset.value * 7 + i);
}
const weekStart = computed(() => dateKey(weekDay(0)));
const weekEnd = computed(() => dateKey(weekDay(6)));
const weekRecords = computed(() =>
  records.value.filter(
    (r) => r.date >= weekStart.value && r.date <= weekEnd.value,
  ),
);
const dayMonth = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
});
const weekLabel = computed(() => {
  const from = weekDay(0);
  const to = weekDay(6);
  // Same month: "14 – 20 декабря"; across months: "28 декабря – 3 января"
  const start =
    from.getMonth() === to.getMonth() ? from.getDate() : dayMonth.format(from);
  return `${start} – ${dayMonth.format(to)}`;
});

function dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function timeKey(d) {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function persist() {
  localStorage.setItem(
    STATE_KEY,
    JSON.stringify({
      phase: phase.value,
      endAt: endAt.value,
      startedAt: startedAt.value,
    }),
  );
}

function startWork() {
  unlockAudio();
  breakJustEnded.value = false;
  // same timestamp for now and startedAt, otherwise the timer showed 25:01
  now.value = Date.now();
  startedAt.value = now.value;
  endAt.value = startedAt.value + WORK_MS;
  phase.value = "work";
  persist();
}

function cancelWork() {
  if (!confirm("Отменить этот помидор? Он не будет засчитан.")) return;
  phase.value = "idle";
  persist();
}

function finishWork() {
  playSignal("work");
  phase.value = "describe";
  description.value = "";
  saveError.value = "";
  if (!categories.value.includes(category.value))
    category.value = categories.value[0];
  persist();
  nextTick(() => descInput.value?.focus());
}

function finishBreak() {
  playSignal("break");
  phase.value = "idle";
  breakJustEnded.value = true;
  persist();
}

async function save() {
  if (!description.value.trim() || !category.value.trim() || saving.value)
    return;
  saving.value = true;
  saveError.value = "";
  const d = new Date(startedAt.value || Date.now());
  try {
    const res = await fetch("/api/pomodoros", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: dateKey(d),
        time: timeKey(d),
        description: description.value.trim(),
        category: category.value.trim(),
      }),
    });
    if (!res.ok) throw new Error((await res.json()).error || res.statusText);
    records.value.push(await res.json());
    localStorage.setItem("pomotodo-last-category", category.value.trim());
    unlockAudio();
    now.value = Date.now();
    endAt.value = now.value + BREAK_MS;
    phase.value = "break";
    persist();
  } catch (e) {
    saveError.value = "Не удалось сохранить: " + e.message;
  } finally {
    saving.value = false;
  }
}

async function changePlan(delta) {
  const plan = Math.min(30, Math.max(1, todayPlan.value + delta));
  if (plan === todayPlan.value) return;
  const date = todayKey.value;
  plans.value = { ...plans.value, [date]: plan };
  try {
    const res = await fetch("/api/plans", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, plan }),
    });
    if (!res.ok) throw new Error();
    plans.value = await res.json();
  } catch {
    loadError.value = "Не удалось сохранить план";
  }
}

async function updateDescription({ id, description }) {
  const res = await fetch(`/api/pomodoros/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ description }),
  });
  if (!res.ok) throw new Error((await res.json()).error || res.statusText);
  const updated = await res.json();
  const i = records.value.findIndex((r) => r.id === id);
  if (i !== -1) records.value[i] = updated;
}

async function loadPlans() {
  try {
    const res = await fetch("/api/plans");
    plans.value = await res.json();
  } catch {}
}

async function loadRecords() {
  try {
    const res = await fetch("/api/pomodoros");
    records.value = await res.json();
  } catch {
    loadError.value = "Не удалось загрузить записи";
  }
}

let timer;
function tick() {
  now.value = Date.now();
  if (phase.value === "work" && now.value >= endAt.value) finishWork();
  else if (phase.value === "break" && now.value >= endAt.value) finishBreak();
}

watch([phase, clock], () => {
  const label = { work: "work", break: "break" }[phase.value];
  document.title = label
    ? `${label} ${clock.value} · pomotodo`
    : phase.value === "describe"
      ? "Что сделано? · pomotodo"
      : "pomotodo";
});

onMounted(() => {
  loadRecords();
  loadPlans();
  // Restore the timer after a page reload
  try {
    const s = JSON.parse(localStorage.getItem(STATE_KEY) || "null");
    if (s && ["work", "describe", "break"].includes(s.phase)) {
      phase.value = s.phase;
      endAt.value = s.endAt;
      startedAt.value = s.startedAt;
    }
  } catch {}
  tick();
  timer = setInterval(tick, 250);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <header class="hero" :class="phase">
    <div class="wrap hero-inner">
      <div class="brand">
        <span class="logo">●</span> pomotodo
        <span class="today">
          сегодня
          <span class="plan" title="План на сегодня">
            <button
              type="button"
              class="plan-btn"
              aria-label="Уменьшить план"
              :disabled="todayPlan <= 1"
              @click="changePlan(-1)"
            >
              −
            </button>
            <b>{{ todayPlan }}</b>
            <button
              type="button"
              class="plan-btn"
              aria-label="Увеличить план"
              :disabled="todayPlan >= 30"
              @click="changePlan(1)"
            >
              +
            </button>
          </span>
        </span>
      </div>

      <!-- Form shown after a pomodoro ends -->
      <form v-if="phase === 'describe'" class="describe" @submit.prevent="save">
        <p class="status">Помидор готов! Что вы сделали?</p>
        <input
          ref="descInput"
          v-model="description"
          class="desc"
          maxlength="300"
          placeholder="Одна строка о том, что сделано"
          required
        />
        <div class="row">
          <button
            class="btn-light"
            type="submit"
            :disabled="saving || !description.trim() || !category.trim()"
          >
            Сохранить
          </button>
          <button
            class="btn-ghost"
            type="button"
            :disabled="saving"
            @click="cancelWork"
          >
            Отменить
          </button>
        </div>
        <div class="chips">
          <button
            v-for="c in categories"
            :key="c"
            type="button"
            class="chip"
            :class="{ active: c === category }"
            @click="category = c"
          >
            {{ c }}
          </button>
        </div>
        <p v-if="saveError" class="err">{{ saveError }}</p>
      </form>

      <!-- Timer -->
      <template v-else>
        <p class="status">
          <template v-if="phase === 'work'">Фокус. Работаем.</template>
          <template v-else-if="phase === 'break'"
            >Перерыв. Отдохните пять минут.</template
          >
          <template v-else-if="breakJustEnded"
            >Перерыв окончен. Готовы к следующему?</template
          >
          <template v-else>Готовы начать?</template>
        </p>
        <div class="clock">{{ clock }}</div>
        <div class="bar">
          <div class="bar-fill" :style="{ width: progress * 100 + '%' }" />
        </div>
        <div class="actions">
          <button
            v-if="phase === 'idle'"
            class="btn-light big"
            @click="startWork"
          >
            Старт
          </button>
          <button
            v-else-if="phase === 'work'"
            class="btn-ghost big"
            @click="cancelWork"
          >
            Отменить
          </button>
          <span v-else-if="phase === 'break'" class="hint"
            >Новый помидор можно будет начать после перерыва</span
          >
        </div>
      </template>
    </div>
  </header>

  <main class="wrap">
    <p v-if="loadError" class="err-main">{{ loadError }}</p>
    <!-- min-height keeps the page from shrinking (and jumping) on weeks without records -->
    <section class="week">
      <div class="week-nav">
        <button
          type="button"
          class="week-btn"
          aria-label="Предыдущая неделя"
          @click="weekOffset--"
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M10 3 5 8l5 5" />
          </svg>
        </button>
        <span class="week-label">{{ weekLabel }}</span>
        <button
          type="button"
          class="week-btn"
          aria-label="Следующая неделя"
          :disabled="weekOffset === 0"
          @click="weekOffset++"
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="m6 3 5 5-5 5" />
          </svg>
        </button>
        <button
          v-if="weekOffset"
          type="button"
          class="week-today"
          @click="weekOffset = 0"
        >
          Эта неделя
        </button>
      </div>
      <DailyChart
        :records="weekRecords"
        :plans="plans"
        :goal="DAILY_GOAL"
        :today="todayKey"
        :week-start="weekStart"
      />
      <h2>Записи</h2>
      <RecordsTable
        :records="weekRecords"
        :plans="plans"
        :goal="DAILY_GOAL"
        :save-description="updateDescription"
      />
    </section>
  </main>
</template>

<style scoped>
.hero {
  background: var(--red);
  color: #fff;
  transition: background 0.4s ease;
}
.hero.break {
  background: var(--green);
}
.hero.break .btn-light {
  color: var(--green);
}
.hero-inner {
  padding: 22px 20px 44px;
  text-align: center;
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-align: left;
}
.logo {
  font-size: 1.1rem;
  color: #ffd2cc;
}
.break .logo {
  color: #c9f0da;
}
.today {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
  font-size: 0.85rem;
  background: rgba(255, 255, 255, 0.16);
  padding: 4px 6px 4px 12px;
  border-radius: 999px;
}
.plan {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.plan b {
  min-width: 1.2em;
  text-align: center;
}
.plan-btn {
  width: 20px;
  height: 20px;
  padding: 0;
  line-height: 20px;
  font-size: 0.9rem;
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
  opacity: 0.7;
}
.plan-btn:hover:not(:disabled) {
  opacity: 1;
  background: rgba(255, 255, 255, 0.28);
}
.plan-btn:disabled {
  opacity: 0.3;
}

.status {
  margin: 34px 0 4px;
  font-size: 1.05rem;
  opacity: 0.9;
}
.clock {
  font-size: clamp(5rem, 18vw, 9rem);
  font-weight: 200;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  line-height: 1.05;
}
.bar {
  height: 4px;
  max-width: 360px;
  margin: 14px auto 28px;
  background: rgba(255, 255, 255, 0.22);
  border-radius: 4px;
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  background: #fff;
  transition: width 0.25s linear;
}
.actions {
  min-height: 52px;
}
.big {
  font-size: 1.15rem;
  padding: 0.8em 2.6em;
}
.hint {
  opacity: 0.85;
  font-size: 0.95rem;
}

.describe {
  max-width: 560px;
  margin: 0 auto;
  padding-bottom: 6px;
}
.describe .status {
  margin-bottom: 18px;
  font-size: 1.3rem;
  opacity: 1;
  font-weight: 600;
}
.describe input {
  width: 100%;
  border: 0;
  border-radius: 12px;
  padding: 14px 16px;
  color: var(--ink);
  outline: none;
}
.describe input:focus {
  box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.45);
}
.desc {
  font-size: 1.1rem;
}
.row {
  display: flex;
  gap: 10px;
  margin-top: 10px;
}
.row .btn-light {
  flex: 1;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: center;
  margin-top: 14px;
}
.chip {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
  font-weight: 500;
  font-size: 0.85rem;
  padding: 0.35em 0.9em;
}
.chip.active {
  background: #fff;
  color: var(--red);
}
.err {
  background: rgba(0, 0, 0, 0.2);
  padding: 8px 12px;
  border-radius: 8px;
}
.week-nav {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 32px 0 14px;
}
.week-label {
  min-width: 11em;
  text-align: center;
  font-weight: 700;
}
.week {
  min-height: 100vh;
}
.week-btn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  background: #fff;
  color: var(--ink);
  box-shadow: inset 0 0 0 1px var(--line);
}
.week-btn svg {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.week-btn:hover:not(:disabled) {
  background: var(--red-soft);
}
.week-today {
  margin-left: auto;
  padding: 0.35em 0.9em;
  font-size: 0.85rem;
  background: var(--red-soft);
  color: var(--red-dark);
}
.err-main {
  color: var(--red);
  margin-top: 24px;
}
.foot {
  color: var(--muted);
  font-size: 0.8rem;
  padding-top: 30px;
  padding-bottom: 40px;
}

@media (max-width: 520px) {
  .row {
    flex-direction: column;
  }
}
</style>
