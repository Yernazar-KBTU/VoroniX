import { describe, expect, it } from "vitest";
import { likePattern, phoneDigits } from "../../src/repositories/search.repo.js";

describe("search text helpers", () => {
  it("escapes LIKE wildcards so they match themselves", () => {
    expect(likePattern("50%_off")).toBe("%50\\%\\_off%");
    expect(likePattern("a\\b")).toBe("%a\\\\b%");
  });

  it("turns a typed phone into digits and drops the Kazakh leading 8", () => {
    expect(phoneDigits("8 701 555 12")).toBe("70155512");
    expect(phoneDigits("+7 (701) 555")).toBe("7701555");
    expect(phoneDigits("Арман")).toBeNull();
    expect(phoneDigits("12")).toBeNull();
  });
});
