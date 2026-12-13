import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

// Где хранятся данные. Обычные JSON-файлы, их можно открыть и поправить руками.
const DATA_DIR = path.resolve(process.env.POMOTODO_DATA_DIR || path.join(process.cwd(), 'data'))
const DATA_FILE = path.join(DATA_DIR, 'pomodoros.json')
const PLANS_FILE = path.join(DATA_DIR, 'plans.json') // план помидоров по дням: { "2026-12-09": 8 }

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
  fs.renameSync(tmp, file)
}

const readRecords = () => readJson(DATA_FILE, [])
const writeRecords = (records) => writeJson(DATA_FILE, records)

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => resolve(body))
    req.on('error', reject)
  })
}

function send(res, status, data) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(data))
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

// План на день: GET /api/plans, PUT /api/plans { date, plan }
function plansApi(req, res) {
  if (req.method === 'GET') return send(res, 200, readJson(PLANS_FILE, {}))
  if (req.method === 'PUT') {
    readBody(req)
      .then((raw) => {
        const b = JSON.parse(raw || '{}')
        const plan = Math.round(Number(b.plan))
        if (!DATE_RE.test(String(b.date)) || !(plan >= 1 && plan <= 30)) {
          return send(res, 400, { error: 'План должен быть от 1 до 30' })
        }
        const plans = readJson(PLANS_FILE, {})
        plans[b.date] = plan
        writeJson(PLANS_FILE, plans)
        send(res, 200, plans)
      })
      .catch(() => send(res, 400, { error: 'Некорректный запрос' }))
    return
  }
  send(res, 405, { error: 'Метод не поддерживается' })
}

// Маленький API прямо внутри сервера Vite:
// GET и POST /api/pomodoros, PATCH /api/pomodoros/:id { description }
function apiMiddleware(req, res, next) {
  if (req.url.startsWith('/api/plans')) return plansApi(req, res)
  if (!req.url.startsWith('/api/pomodoros')) return next()

  const id = decodeURIComponent(req.url.split('?')[0].slice('/api/pomodoros/'.length))

  if (req.method === 'PATCH' && id) {
    readBody(req)
      .then((raw) => {
        const description = String(JSON.parse(raw || '{}').description || '').trim()
        if (!description) return send(res, 400, { error: 'Описание не может быть пустым' })
        const records = readRecords()
        const record = records.find((r) => r.id === id)
        if (!record) return send(res, 404, { error: 'Запись не найдена' })
        record.description = description.slice(0, 300)
        writeRecords(records)
        send(res, 200, record)
      })
      .catch(() => send(res, 400, { error: 'Некорректный запрос' }))
    return
  }

  if (req.method === 'GET') return send(res, 200, readRecords())

  if (req.method === 'POST') {
    readBody(req)
      .then((raw) => {
        const b = JSON.parse(raw || '{}')
        const description = String(b.description || '').trim()
        const category = String(b.category || '').trim()
        if (!description || !category) {
          return send(res, 400, { error: 'Нужны описание и категория' })
        }
        const record = {
          id: randomUUID(),
          date: String(b.date),
          time: String(b.time),
          description: description.slice(0, 300),
          category: category.slice(0, 60),
        }
        const records = readRecords()
        records.push(record)
        writeRecords(records)
        send(res, 201, record)
      })
      .catch(() => send(res, 400, { error: 'Некорректный запрос' }))
    return
  }

  send(res, 405, { error: 'Метод не поддерживается' })
}

const pomodoroApi = {
  name: 'pomodoro-api',
  configureServer(server) {
    server.middlewares.use(apiMiddleware)
  },
  configurePreviewServer(server) {
    server.middlewares.use(apiMiddleware)
  },
}

export default defineConfig({
  plugins: [vue(), pomodoroApi],
  server: { port: 5173, watch: { ignored: ['**/data/**'] } },
  preview: { port: 4173 },
})
