const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const TelegramBot = require('node-telegram-bot-api');
require('dotenv').config();

const DB_PATH = path.resolve(__dirname, 'db.json');
const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
  console.error('BOT_TOKEN not set in .env');
  process.exit(1);
}

const bot = new TelegramBot(BOT_TOKEN, { polling: true });

function readDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  } catch (e) {
    return { keys: [] };
  }
}

function writeDb(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  const answer = `Привет! Нажми кнопку, чтобы получить ключ для программы.`;
  const opts = {
    reply_markup: {
      inline_keyboard: [[{ text: 'Получить ключ', callback_data: 'get_key' }]]
    }
  };
  bot.sendMessage(chatId, answer, opts);
});

bot.on('callback_query', (query) => {
  const chatId = query.message.chat.id;
  if (query.data === 'get_key') {
    const db = readDb();
    // generate unique key
    const key = uuidv4();
    // store entry
    db.keys.push({ key, telegramId: chatId, registered: false, createdAt: new Date().toISOString() });
    writeDb(db);

    bot.sendMessage(chatId, `Ваш ключ: ${key}\nСохраните его. После регистрации он будет привязан к данным вашего ПК.`);
  }
});

// helper for server to notify user
module.exports = {
  sendNotification: (telegramId, text) => {
    return bot.sendMessage(telegramId, text).catch(err => console.error('Failed to send msg', err));
  }
};