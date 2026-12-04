<p align="center">
  <img src="docs/readme-banner.jpg" alt="VoroniX: the AI administrator for businesses that work by appointment" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Yernazar-KBTU/VoroniX/actions/workflows/ci.yml"><img src="https://github.com/Yernazar-KBTU/VoroniX/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/tests-353%20passing-2ea44f" alt="353 tests passing">
  <img src="https://img.shields.io/badge/languages-EN%20%7C%20RU%20%7C%20KZ-0b8fd6" alt="EN, RU, KZ">
  <img src="https://img.shields.io/badge/Node.js-20-339933?logo=node.js&logoColor=white" alt="Node.js 20">
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?logo=postgresql&logoColor=white" alt="PostgreSQL 16">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0d3a6e" alt="MIT license"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <b>Русский</b> · <a href="README.kk.md">Қазақша</a> · <a href="https://Yernazar-KBTU.github.io/VoroniX/"><b>Демо в браузере</b></a>
</p>

# VoroniX

| | |
|---|---|
| **Время лекции** | Пятница, с 9:00 до 12:00 |
| **Группа** | INFT3107 Basics of Information Systems |
| **Номер команды** | 1 (тема: CRM for Small Business) |
| **Проект** | VoroniX: ИИ-CRM для бизнеса, который работает по записи |
| **Курс** | Basics of Information Systems, осень 2026, End-term |

| ID студента | GitHub |
|---|---|
| 24B031629 | [@Yernazar-KBTU](https://github.com/Yernazar-KBTU) |
| 24B031683 | [@kamilabalabatyr](https://github.com/kamilabalabatyr) |
| 24B032088 | [@alussena](https://github.com/alussena) |
| 24B031610 | [@Inzhu1](https://github.com/Inzhu1) |
| 24B030282 | [@AskarovaAkbota](https://github.com/AskarovaAkbota) |
| 24B031931 | [@nanimopopo](https://github.com/nanimopopo) |

Вклад каждого участника расписан в [английской версии](README.md).

## Что делает система

**VoroniX** это CRM для салонов, барбершопов, клиник и студий. Клиенты пишут в **Telegram, WhatsApp или Instagram**. ИИ-администратор отвечает **только по данным из базы CRM**: настоящие услуги, цены и свободное время. Он записывает клиента, отправляет ссылку на предоплату и двигает сделку по воронке. Жалобы передаёт человеку. Сотрудники работают в одной CRM: чаты, воронка, календарь, клиенты, услуги, мастера, оплаты, база знаний ИИ, аналитика и панель «Команда и роли».

- **Без ошибок в записи:** база данных сама запрещает двойную запись и визит к мастеру, который не делает эту услугу.
- **Роли:** владелец, администратор, бухгалтер и мастер видят только своё. Каждое изменение попадает в журнал аудита.
- **Три языка:** весь интерфейс и ответы ИИ на английском, русском и казахском.
- **Отдельные данные:** у каждого бизнеса своя схема PostgreSQL, часовой пояс и валюта.

<p align="center"><img src="docs/demo-ai-chat.webp" alt="VoroniX AI chat demo" width="100%"></p>

## Как запустить

Нужны **Node.js 20+** и **PostgreSQL 16** (или Docker).

```bash
git clone https://github.com/Yernazar-KBTU/VoroniX.git && cd VoroniX
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed
npm run build && npm start        # http://localhost:3000/app
```

Вход для демо: `demo@voronix.dev` / `demo-password` (владелец). Логины для остальных ролей перечислены в [seed/README.md](seed/README.md).

## Демо-компоненты

| Компонент | Статус | Что сделано |
|---|---|---|
| **5+ функций** | Работает | ИИ отвечает и записывает в чатах, календарь, воронка продаж, клиенты и услуги, оплаты и возвраты, база знаний ИИ, импорт из Excel, CSV и Word, аналитика, напоминания |
| **Мультиязычность** | Работает | Интерфейс на EN, RU и KZ, переключатель в верхней панели |
| **Поиск** | Работает | Строка поиска находит клиента по имени, телефону или ID |
| **Админ-панель** | Работает | «Команда и роли»: добавить человека с ролью, сменить роль, закрыть доступ. Проверяется на сервере и пишется в журнал аудита |

Подробности, схемы, тесты и документация: [README на английском](README.md) и [docs/project.md](docs/project.md).
