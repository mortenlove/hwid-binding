const express = require('express');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const { sendNotification } = require('./bot');

const DB_PATH = path.resolve(__dirname, 'db.json');
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true })); // для POST-форм

// Настройка pug
app.set('view engine', 'pug');
app.set('views', path.join(__dirname, 'views'));

// --- вспомогательные функции ---
function errorResponse(res, status, error) {
  return res.status(status).json({ ok: false, error });
}

function readDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  } catch {
    return { keys: [] };
  }
}

function writeDb(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

function stableStringify(obj) {
  if (Array.isArray(obj)) {
    return '[' + obj.map(stableStringify).join(',') + ']';
  } 
  if (obj && typeof obj === 'object') {
    return '{' + Object.keys(obj).sort().map(key => 
      JSON.stringify(key) + ':' + stableStringify(obj[key])
    ).join(',') + '}';
  }
  return JSON.stringify(obj);
}

// --- API роуты ---
app.get('/', (req, res) => res.send('Hello World!'));

app.post('/validate-key', (req, res) => {
  const { key } = req.body || {};
  if (!key) return errorResponse(res, 400, 'Missing key');

  const db = readDb();
  const entry = db.keys.find(k => k.key === key);
  if (!entry) return errorResponse(res, 404, 'Key not found');
  if (entry.banned) return errorResponse(res, 403, 'Key is banned');

  res.json({
    ok: true,
    registered: !!entry.registered,
    message: entry.registered ? 'Ключ уже зарегистрирован' : 'Зарегистрировать ключ?',
    data: entry
  });
});

app.post('/register-key', async (req, res) => {
  const { key, pcData } = req.body || {};
  if (!key || !pcData) return errorResponse(res, 400, 'Missing key or pcData');

  const db = readDb();
  const entry = db.keys.find(k => k.key === key);
  if (!entry) return errorResponse(res, 404, 'Key not found');
  if (entry.registered) return errorResponse(res, 400, 'Key already registered');
  if (entry.banned) return errorResponse(res, 403, 'Key is banned');

  const password = Math.random().toString(36).slice(2, 14);

  Object.assign(entry, {
    registered: true,
    pcData,
    password,
    registeredAt: new Date().toISOString(),
  });

  writeDb(db);

  const tgId = entry.telegramId;
  const text = `Ваш ключ успешно зарегистрирован!\nКлюч: ${entry.key}\nПароль: ${password}\nДанные ПК: ${JSON.stringify(pcData, null, 2)}`;

  try {
    await sendNotification(tgId, text);
  } catch (err) {
    console.error('Notify error', err);
  }

  res.json({ ok: true, message: 'Registered', password, telegramId: tgId });
});

app.post('/check-key', (req, res) => {
  const { key, pcData } = req.body || {};
  if (!key || !pcData) return errorResponse(res, 400, 'Missing key or pcData');

  const db = readDb();
  const entry = db.keys.find(k => k.key === key);
  if (!entry) return errorResponse(res, 404, 'Key not found');
  if (!entry.registered) return errorResponse(res, 400, 'Key not registered');
  if (entry.banned) return errorResponse(res, 403, 'Key is banned');

  if (stableStringify(entry.pcData) !== stableStringify(pcData)) {
    return errorResponse(res, 403, 'PC data does not match registered device');
  }

  res.json({ ok: true, message: 'Key and PC data verified', data: entry });
});

app.post('/auth', (req, res) => {
  const { telegramId, password } = req.body || {};
  if (!telegramId || !password) return errorResponse(res, 400, 'Missing telegramId or password');

  const db = readDb();
  const entry = db.keys.find(k => k.telegramId == telegramId && k.password === password);
  if (!entry) return errorResponse(res, 401, 'Invalid credentials');
  if (entry.banned) return errorResponse(res, 403, 'Key is banned');

  res.json({ ok: true, message: 'Authorized', data: entry });
});

// --- Веб-интерфейс ---
app.get('/keys', (req, res) => {
  const db = readDb();
  res.render('keys', { keys: db.keys });
});

app.get('/keys/:key', (req, res) => {
  const { key } = req.params;
  const db = readDb();
  const entry = db.keys.find(k => k.key === key);
  if (!entry) return res.status(404).send('Key not found');
  res.render('key-details', { entry });
});

// Бан/разбан ключа
app.post('/keys/:key/ban', async (req, res) => {
  const { key } = req.params;
  const db = readDb();
  const entry = db.keys.find(k => k.key === key);
  if (!entry) return res.status(404).send('Key not found');

  entry.banned = !entry.banned;
  writeDb(db);

  // уведомление владельца
  if (entry.telegramId) {
    const statusText = entry.banned
      ? 'Ваш ключ был забанен и больше не будет работать.'
      : 'Ваш ключ был разблокирован и снова доступен.';
    try {
      await sendNotification(entry.telegramId, statusText);
    } catch (err) {
      console.error('Notify error', err);
    }
  }

  res.redirect(`/keys/${key}`);
});

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT}`);
});
