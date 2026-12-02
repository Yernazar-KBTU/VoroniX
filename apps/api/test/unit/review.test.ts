import { describe, expect, it } from "vitest";
import { answerMarker, parseRating, requestMarker, reviewAnswer, reviewReplyText, reviewRequestText } from "../../src/services/review.js";

const client = (text: string) => ({ from: "client", text });
const ai = (text: string) => ({ from: "ai", text });
const sys = (text: string) => ({ from: "system", text });
const asked = [ai("Как вам стрижка? Оцените визит от 1 до 5"), sys(requestMarker("AP-1001", "ru"))];

describe("reading a rating", () => {
  it.each([
    ["5", 5, true],
    ["4", 4, true],
    ["3", 3, false],
    ["1", 1, false],
    ["Оценка 5", 5, true],
    ["5/5", 5, true],
    ["4 из 5", 4, true],
    ["2 звезды", 2, false],
    ["⭐⭐⭐⭐⭐", 5, true],
  ])("%s is %s", (text, score, good) => {
    expect(parseRating(text)).toEqual({ score, good });
  });

  it("understands a few clear words, and a negative is checked first", () => {
    expect(parseRating("Отлично, спасибо!")?.good).toBe(true);
    expect(parseRating("Great!")?.good).toBe(true);
    expect(parseRating("Ужасно, больше не приду")?.good).toBe(false);
    expect(parseRating("Не понравилось")?.good).toBe(false);
  });

  it("does not take a question or a stray number for a rating", () => {
    expect(parseRating("Сколько стоит стрижка?")).toBeNull();
    expect(parseRating("5 минут опоздаю")).toBeNull();
    expect(parseRating("")).toBeNull();
  });
});

describe("an answer to a review request", () => {
  it("is read when the request is open", () => {
    expect(reviewAnswer([...asked, client("5")])).toEqual({ appointment: "AP-1001", lang: "ru", score: 5, good: true });
  });
  it("tells a low rating from a high one", () => {
    expect(reviewAnswer([...asked, client("2")])?.good).toBe(false);
  });
  it("keeps the language of the request", () => {
    expect(reviewAnswer([ai("?"), sys(requestMarker("AP-7", "kk")), client("5")])?.lang).toBe("kk");
  });
  it("is ignored when nothing was asked", () => {
    expect(reviewAnswer([client("Привет"), ai("Здравствуйте"), client("5")])).toBeNull();
  });
  it("counts once: a second answer to the same request is not a rating", () => {
    const answered = [...asked, client("5"), sys(answerMarker("AP-1001", 5, true)), ai("Спасибо за оценку!")];
    expect(reviewAnswer([...answered, client("5")])).toBeNull();
  });
  it("is ignored when the client asks something else", () => {
    expect(reviewAnswer([...asked, client("А где вы находитесь?")])).toBeNull();
  });
  it("is ignored when the request is too old", () => {
    const filler = Array.from({ length: 10 }, (_, i) => (i % 2 ? ai("ок") : client("привет")));
    expect(reviewAnswer([...asked, ...filler, client("5")])).toBeNull();
  });
});

describe("texts", () => {
  it("asks for 1 to 5 in three languages and names the service", () => {
    expect(reviewRequestText("ru", "Адиль", "Мужская стрижка")).toMatch(/Адиль.*Мужская стрижка.*1 до 5/);
    expect(reviewRequestText("kk", "Адиль", "Шаш қию")).toMatch(/1-ден 5/);
    expect(reviewRequestText("en", "Adil", "Haircut")).toMatch(/1 to 5/);
  });
  it("hands a low rating to the administrator in the reply", () => {
    expect(reviewReplyText("ru", false)).toMatch(/администратору/);
    expect(reviewReplyText("ru", true)).not.toMatch(/администратору/);
  });
});
