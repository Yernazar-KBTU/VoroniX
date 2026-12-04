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
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <b>Қазақша</b> · <a href="https://Yernazar-KBTU.github.io/VoroniX/"><b>Браузердегі демо</b></a>
</p>

# VoroniX

| | |
|---|---|
| **Дәріс уақыты** | Жұма, 9:00-ден 12:00-ге дейін |
| **Топ** | INFT3107 Basics of Information Systems |
| **Команда нөмірі** | 1 (тақырып: CRM for Small Business) |
| **Жоба** | VoroniX: жазылу арқылы жұмыс істейтін бизнеске арналған ЖИ-CRM |
| **Курс** | Basics of Information Systems, 2026 жылғы күз, End-term |

| Студент ID | GitHub |
|---|---|
| 24B031629 | [@Yernazar-KBTU](https://github.com/Yernazar-KBTU) |
| 24B031683 | [@kamilabalabatyr](https://github.com/kamilabalabatyr) |
| 24B032088 | [@alussena](https://github.com/alussena) |
| 24B031610 | [@Inzhu1](https://github.com/Inzhu1) |
| 24B030282 | [@AskarovaAkbota](https://github.com/AskarovaAkbota) |
| 24B031931 | [@nanimopopo](https://github.com/nanimopopo) |

Әр қатысушының үлесі [ағылшын нұсқасында](README.md) жазылған.

## Жүйе не істейді

**VoroniX** салондарға, барбершоптарға, клиникаларға және студияларға арналған CRM. Клиенттер **Telegram, WhatsApp немесе Instagram** арқылы жазады. ЖИ-әкімші **тек CRM дерекқорындағы мәліметтер бойынша** жауап береді: нақты қызметтер, бағалар және бос уақыт. Ол клиентті жазады, алдын ала төлем сілтемесін жібереді және мәмілені воронка бойынша жылжытады. Шағымдарды адамға береді. Қызметкерлер бір CRM-де жұмыс істейді: чаттар, воронка, күнтізбе, клиенттер, қызметтер, шеберлер, төлемдер, ЖИ білім қоры, аналитика және «Команда және рөлдер» панелі.

- **Жазылуда қате жоқ:** дерекқордың өзі бір уақытқа екі рет жазуға және бұл қызметті жасамайтын шеберге жазуға тыйым салады.
- **Рөлдер:** иесі, әкімші, бухгалтер және шебер тек өз рөліне рұқсат етілгенді көреді. Әр өзгеріс аудит журналына жазылады.
- **Үш тіл:** бүкіл интерфейс пен ЖИ жауаптары ағылшын, орыс және қазақ тілдерінде.
- **Бөлек деректер:** әр бизнестің өз PostgreSQL схемасы, уақыт белдеуі және валютасы бар.

<p align="center"><img src="docs/demo-ai-chat.webp" alt="VoroniX AI chat demo" width="100%"></p>

## Қалай іске қосу керек

**Node.js 20+** және **PostgreSQL 16** (немесе Docker) қажет.

```bash
git clone https://github.com/Yernazar-KBTU/VoroniX.git && cd VoroniX
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed
npm run build && npm start        # http://localhost:3000/app
```

Демо кіру: `demo@voronix.dev` / `demo-password` (иесі). Басқа рөлдердің логиндері [seed/README.md](seed/README.md) файлында.

## Демо компоненттер

| Компонент | Күйі | Не жасалды |
|---|---|---|
| **5+ функция** | Жұмыс істейді | ЖИ чатта жауап беріп, жазады, күнтізбе, сату воронкасы, клиенттер мен қызметтер, төлемдер мен қайтарулар, ЖИ білім қоры, Excel, CSV және Word файлдарынан импорт, аналитика, еске салғыштар |
| **Көп тілділік** | Жұмыс істейді | Интерфейс EN, RU және KZ тілдерінде, ауыстырғыш жоғарғы панельде |
| **Іздеу** | Жұмыс істейді | Іздеу жолы клиентті аты, телефоны немесе ID бойынша табады |
| **Әкімші панелі** | Жұмыс істейді | «Команда және рөлдер»: адамды рөлімен қосу, рөлін өзгерту, қолжетімділікті жабу. Серверде тексеріледі және аудит журналына жазылады |

Толығырақ, сызбалар, тесттер және құжаттама: [ағылшын тіліндегі README](README.md) және [docs/project.md](docs/project.md).
