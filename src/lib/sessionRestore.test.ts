import { describe, expect, it } from "vitest";
import {
  forgetOpenModel,
  readOpenModelId,
  rememberOpenModel,
} from "./sessionRestore";

describe("sessionRestore", () => {
  it("remembers, reads and forgets the open model", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
    };
    expect(readOpenModelId(storage)).toBeNull();
    rememberOpenModel(storage, "model-1");
    expect(readOpenModelId(storage)).toBe("model-1");
    forgetOpenModel(storage);
    expect(readOpenModelId(storage)).toBeNull();
    expect(readOpenModelId(null)).toBeNull();
  });
});
