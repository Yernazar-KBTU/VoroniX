// "I paid": the AI does not confirm a payment on the client's word, it hands the chat to the administrator.
import { describe, expect, it } from "vitest";
import { augment, loadExamples } from "../src/data.js";
import { IntentModel } from "../src/model.js";
import { SETTINGS } from "../src/live/learner.js";
import { Live } from "../src/live/runtime.js";
import { MemoryStore } from "../src/live/store.js";

const seed = loadExamples();
const start = IntentModel.train(augment(seed), SETTINGS);
const now = () => new Date(2026, 10, 5, 12, 0);

async function ask(text: string) {
  const live = new Live(new MemoryStore(), seed, now, start);
  await live.start();
  return (await live.receive({ name: "Client", channel: "telegram", text })).outcome;
}

describe("the client says they paid", () => {
  it.each(["Оплатил по ссылке", "Я оплатила предоплату", "Перевёл деньги, проверьте"])("%s: hands over and promises a check", async (text) => {
    const o = await ask(text);
    expect(o.reply).toMatch(/администратор|әкімші|administrator/i);
    expect(o.reply).not.toMatch(/Не совсем понял|получена/);
    expect(o.actions.some((a) => a.type === "handoff")).toBe(true);
  });

  it("does not fire on a question about how to pay or on 'not paid yet'", async () => {
    for (const text of ["Как оплатить?", "Ещё не оплатил, пришлите ссылку"]) {
      const o = await ask(text);
      expect(o.reply).not.toMatch(/Оплату подтверждает/);
    }
  });
});
