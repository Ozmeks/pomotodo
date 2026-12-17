<script setup>
import { computed, ref, nextTick } from 'vue'

const props = defineProps({
  records: { type: Array, required: true },
  plans: { type: Object, default: () => ({}) },
  goal: { type: Number, default: 6 },
  saveDescription: { type: Function, required: true },
})

// Inline editing of a description: click → input, Enter/blur saves, Esc cancels.
const editingId = ref(null)
const draft = ref('')
const editError = ref('')
const busy = ref(false)

function startEdit(r) {
  editingId.value = r.id
  draft.value = r.description
  editError.value = ''
  nextTick(() => document.querySelector('.edit-input')?.focus())
}

function cancelEdit() {
  editingId.value = null
  editError.value = ''
}

async function commitEdit(r) {
  if (busy.value || editingId.value !== r.id) return
  const text = draft.value.trim()
  if (!text) return (editError.value = 'Описание не может быть пустым')
  if (text === r.description) return cancelEdit()
  busy.value = true
  try {
    await props.saveDescription({ id: r.id, description: text })
    cancelEdit()
  } catch (e) {
    editError.value = 'Не удалось сохранить: ' + e.message
  } finally {
    busy.value = false
  }
}

const fmt = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

const groups = computed(() => {
  const byDay = {}
  props.records.forEach((r) => (byDay[r.date] ||= []).push(r))
  return Object.keys(byDay)
    .sort()
    .reverse()
    .map((date) => {
      const [y, m, d] = date.split('-').map(Number)
      const items = byDay[date].sort((a, b) => a.time.localeCompare(b.time))
      const cats = {}
      items.forEach((r) => (cats[r.category] = (cats[r.category] || 0) + 1))
      const plan = props.plans[date] ?? props.goal
      return { date, label: fmt.format(new Date(y, m - 1, d)), items, cats, plan }
    })
})
</script>

<template>
  <div v-if="!groups.length" class="empty">За эту неделю записей нет.</div>
  <section v-for="g in groups" :key="g.date" class="day">
    <header>
      <span class="date">{{ g.label }}</span>
      <span class="tomatoes" :title="`${g.items.length} из ${g.plan}`">
        <i v-for="n in Math.max(g.plan, g.items.length)" :key="n" :class="{ on: n <= g.items.length, extra: n > g.plan, first: n === g.plan + 1 }" />
      </span>
      <span class="count" :class="{ done: g.items.length >= g.plan }">{{ g.items.length }} / {{ g.plan }}</span>
    </header>
    <table>
      <tbody>
        <tr v-for="r in g.items" :key="r.id">
          <td class="time">{{ r.time }}</td>
          <td v-if="editingId === r.id" class="desc">
            <input
              v-model="draft"
              class="edit-input"
              maxlength="300"
              :disabled="busy"
              @keydown.enter.prevent="commitEdit(r)"
              @keydown.esc.prevent="cancelEdit"
              @blur="commitEdit(r)"
            />
            <div v-if="editError" class="edit-err">{{ editError }}</div>
          </td>
          <td v-else class="desc editable" title="Нажмите, чтобы изменить" @click="startEdit(r)">
            {{ r.description }}<span class="pen" aria-hidden="true">✎</span>
          </td>
          <td class="cat"><span>{{ r.category }}</span></td>
        </tr>
      </tbody>
    </table>
    <div class="cats">
      <span v-for="(n, c) in g.cats" :key="c">{{ c }} · {{ n }}</span>
    </div>
  </section>
</template>

<style scoped>
.empty { color: var(--muted); padding: 24px; text-align: center; background: #fff; border: 1px dashed var(--line); border-radius: 14px; }
.day { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; margin-bottom: 12px; }
header { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
.date { display: inline-block; font-weight: 700; } /* inline-block: ::first-letter needs a block box */
.date::first-letter { text-transform: uppercase; }
.tomatoes { display: flex; gap: 4px; margin-left: auto; }
.tomatoes i { width: 10px; height: 10px; border-radius: 50%; background: var(--line); }
.tomatoes i.on { background: var(--red); }
.tomatoes i.extra { background: var(--red-dark); }
/* plan boundary: gap and thin divider before the first over-plan dot */
.tomatoes i.first { position: relative; margin-left: 8px; }
.tomatoes i.first::before { content: ''; position: absolute; left: -6.75px; top: -1px; width: 1.5px; height: 12px; border-radius: 1px; background: var(--muted); opacity: 0.5; }
.count { font-size: 0.85rem; color: var(--muted); font-weight: 600; min-width: 40px; text-align: right; }
.count.done { color: var(--red); }
table { width: 100%; border-collapse: collapse; }
td { padding: 8px 6px; border-top: 1px solid var(--line); vertical-align: top; }
.time { width: 56px; color: var(--muted); font-variant-numeric: tabular-nums; }
.desc { word-break: break-word; }
.editable { cursor: text; }
.pen { margin-left: 8px; color: var(--muted); opacity: 0; font-size: 0.85em; transition: opacity 0.15s; }
tr:hover .pen { opacity: 1; }
.edit-input {
  width: 100%;
  font: inherit;
  color: var(--ink);
  border: 1px solid var(--red);
  border-radius: 8px;
  padding: 5px 8px;
  margin: -6px 0;
  outline: none;
  box-shadow: 0 0 0 3px var(--red-soft);
}
.edit-err { color: var(--red); font-size: 0.8rem; margin-top: 8px; }
.cat { width: 1%; white-space: nowrap; text-align: right; }
.cat span { background: var(--red-soft); color: var(--red-dark); font-size: 0.78rem; font-weight: 600; padding: 3px 10px; border-radius: 999px; }
.cats { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 8px; font-size: 0.8rem; color: var(--muted); }
</style>
