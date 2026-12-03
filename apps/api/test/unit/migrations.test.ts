// Migrations run in file-name order and are remembered by file name, so two
// files with the same number make the order depend on the rest of the name.
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dir = (name: string) => readdirSync(new URL(`../../../../db/migrations/${name}/`, import.meta.url)).filter((f) => f.endsWith(".sql"));

describe("migration files", () => {
  for (const name of ["core", "tenant"]) {
    it(`${name}: every file has its own three-digit number`, () => {
      const numbers = dir(name).map((f) => /^(\d{3})_/.exec(f)?.[1]);
      expect(numbers).not.toContain(undefined);
      expect(new Set(numbers).size).toBe(numbers.length);
    });
  }
});
