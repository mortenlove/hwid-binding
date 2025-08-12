const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const TelegramBot = require('node-telegram-bot-api');
require('dotenv').config();

const DB_PATH = path.resolve(__dirname, 'db.json');
const BOT_TOKEN = process.env.BOT_TOKEN;

if (!BOT_TOKEN) {
  console.error('❌ BOT_TOKEN not set in .env');
  process.exit(1);
}

const bot = new TelegramBot(BOT_TOKEN, { polling: true });

function readDb() {
  try {
    const data = fs.readFileSync(DB_PATH, 'utf8');
    return JSON.parse(data);
  } catch {
    return { keys: [] };
  }
}

function writeDb(db) {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
  } catch (err) {
    console.error('Failed to write DB:', err);
  }
}

bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  const opts = {
    reply_markup: {
      inline_keyboard: [[{ text: 'Получить ключ', callback_data: 'get_key' }]],
    },
  };
  bot.sendMessage(chatId, 'Привет! Нажми кнопку, чтобы получить ключ для программы.', opts);
});

bot.on('callback_query', (query) => {
  const chatId = query.message.chat.id;

  if (query.data === 'get_key') {
    const db = readDb();
    const existing = db.keys.find(entry => entry.telegramId === chatId);

    if (existing) {
      bot.sendMessage(
        chatId,
        `У вас уже есть ключ: ${existing.key}\nОн был создан ${existing.createdAt}`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: '🗑 Удалить ключ', callback_data: 'delete_key_confirm' }]
            ]
          }
        }
      );
      return;
    }

    // создание нового ключа
    const key = uuidv4();
    db.keys.push({
      key,
      telegramId: chatId,
      registered: false,
      createdAt: new Date().toISOString()
    });
    writeDb(db);

    bot.sendMessage(chatId, `Ваш ключ: ${key}\nСохраните его. После регистрации он будет привязан к данным вашего ПК.`);
  }

  // подтверждение удаления
  if (query.data === 'delete_key_confirm') {
    bot.sendMessage(chatId, 'Вы уверены, что хотите удалить ключ? Это действие нельзя будет отменить!', {
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ Да, удалить', callback_data: 'delete_key' },
            { text: '❌ Отмена', callback_data: 'cancel_delete' }
          ]
        ]
      }
    });
  }

  // удаление ключа
  if (query.data === 'delete_key') {
    let db = readDb();
    const beforeCount = db.keys.length;
    db.keys = db.keys.filter(entry => entry.telegramId !== chatId);
    writeDb(db);

    if (db.keys.length < beforeCount) {
      bot.sendMessage(chatId, 'Ваш ключ был удалён. Восстановить его невозможно.');
    } else {
      bot.sendMessage(chatId, 'Ключ не найден для удаления.');
    }
  }

  // отмена удаления
  if (query.data === 'cancel_delete') {
    bot.sendMessage(chatId, 'Удаление ключа отменено.');
  }
});

module.exports = {
  sendNotification: (telegramId, text) => {
    return bot.sendMessage(telegramId, text)
      .catch(err => console.error('Failed to send msg', err));
  }
};