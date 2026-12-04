// A review after a visit: the request text, the marker lines that keep track of it in the chat,
// and the reading of the client's answer. Pure functions, no database.

export type ReviewLang = "ru" | "kk" | "en";
type Msg = { from: string; text: string };

const REQUESTED = /^Review requested for (\S+) \((ru|kk|en)\)\.$/;
const ANSWERED = /^Review answered for [^\s:]+:/;
/** An answer counts only while the request is among the latest messages of the chat. */
const WINDOW = 8;

export const requestMarker = (appointment: string, lang: ReviewLang) => `Review requested for ${appointment} (${lang}).`;
export const answerMarker = (appointment: string, score: number | null, good: boolean) =>
  `Review answered for ${appointment}: ${score ? `${score}/5` : good ? "positive" : "negative"}.`;

const GOOD = /отлично|супер|прекрасно|замечательно|великолепно|понравилось|рекомендую|хорошо|керемет|өте жақсы|ұнады|great|excellent|awesome|amazing|perfect|loved|good/i;
const BAD = /ужасно|плохо|отвратительно|кошмар|разочарован|не понравилось|не очень|жаман|нашар|ұнамады|terrible|awful|horrible|worst|disappointed|bad/i;
const NUMBER = /^(?:оценка|рейтинг|rating|score)?\s*([1-5])\s*(?:\/\s*5|из\s*5|звезд\S*|звёзд\S*|stars?|балл\S*)?[\s!.)]*$/i;

/** Reads a rating from a reply: 1-5, stars, or a few clear words. Anything else is not a rating. */
export function parseRating(text: string): { score: number | null; good: boolean } | null {
  const t = text.trim();
  if (!t) return null;
  if (/^[⭐★\s]+$/u.test(t)) {
    const n = Math.min(5, (t.match(/[⭐★]/gu) ?? []).length);
    return n ? { score: n, good: n >= 4 } : null;
  }
  const num = t.match(NUMBER);
  if (num) {
    const n = Number(num[1]);
    return { score: n, good: n >= 4 };
  }
  if (t.length > 80) return null;
  if (BAD.test(t)) return { score: null, good: false }; // checked first: "не понравилось" contains "понравилось"
  if (GOOD.test(t)) return { score: null, good: true };
  return null;
}

/** Is the last message of the chat an answer to a review request that is still open? */
export function reviewAnswer(messages: Msg[]): { appointment: string; lang: ReviewLang; score: number | null; good: boolean } | null {
  const last = messages[messages.length - 1];
  if (!last || last.from !== "client") return null;
  const rating = parseRating(last.text);
  if (!rating) return null;
  let requested = -1;
  let answered = -1;
  let found: RegExpMatchArray | null = null;
  for (let i = 0; i < messages.length - 1; i++) {
    const m = messages[i];
    if (m.from !== "system") continue;
    const r = m.text.match(REQUESTED);
    if (r) {
      requested = i;
      found = r;
    } else if (ANSWERED.test(m.text)) {
      answered = i;
    }
  }
  if (!found || answered > requested) return null;
  if (messages.length - 1 - requested > WINDOW) return null;
  return { appointment: found[1], lang: found[2] as ReviewLang, ...rating };
}

export function reviewRequestText(lang: ReviewLang, name: string, service: string): string {
  if (lang === "kk") return `${name}, бізге келгеніңіз үшін рахмет! «${service}» қалай болды? Визитті 1-ден 5-ке дейін бағалаңыз, біз үшін пікіріңіз маңызды.`;
  if (lang === "ru") return `${name}, спасибо, что были у нас! Как вам «${service}»? Оцените визит от 1 до 5, нам важно ваше мнение.`;
  return `Hi ${name}, thank you for visiting us! How was your ${service}? Please rate the visit from 1 to 5, your opinion matters to us.`;
}

export function reviewReplyText(lang: ReviewLang, good: boolean): string {
  const t = {
    ru: { good: "Спасибо за оценку! Рады, что вам понравилось. Будем ждать вас снова.", bad: "Спасибо, что сказали честно, и простите, что так вышло. Я передал ваш отзыв администратору: он свяжется с вами и постарается всё исправить." },
    kk: { good: "Бағаңыз үшін рахмет! Ұнағанына қуаныштымыз. Сізді қайта күтеміз.", bad: "Шынайы айтқаныңыз үшін рахмет, жағдай осылай болғаны үшін кешіріңіз. Пікіріңізді әкімшіге бердім: ол сізбен байланысып, барлығын түзетуге тырысады." },
    en: { good: "Thank you for the rating! We are glad you liked it. See you again.", bad: "Thank you for being honest, and I am sorry it went like this. I have passed your feedback to the administrator, who will contact you and try to make it right." },
  };
  return t[lang][good ? "good" : "bad"];
}
