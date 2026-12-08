import { describe, expect, it } from "vitest";
import { hasNewInput } from "../../src/ai/queue.js";

describe("queued AI run", () => {
  it("runs again when the client wrote after the AI's reply", () => {
    expect(hasNewInput([{ from: "client" }, { from: "ai" }, { from: "client" }])).toBe(true);
  });
  it("runs again for a CRM note that came after the reply (payment received)", () => {
    expect(hasNewInput([{ from: "ai" }, { from: "pay" }, { from: "system" }])).toBe(true);
  });
  it("does not run again when the chat already ends with the AI's reply", () => {
    expect(hasNewInput([{ from: "client" }, { from: "client" }, { from: "system" }, { from: "ai" }])).toBe(false);
  });
  it("does not run again right after the AI sent a payment button", () => {
    expect(hasNewInput([{ from: "client" }, { from: "ai" }, { from: "pay" }])).toBe(false);
  });
  it("does not run for an empty chat", () => {
    expect(hasNewInput([])).toBe(false);
  });
});
