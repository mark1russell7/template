import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dropRejection, memoizePromise, memoizePromiseByKey } from "./memoize-promise.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("memoizePromise", () => {
  it("starts nothing before the first call, and then gives the same promise", async () => {
    const load = vi.fn(() => Promise.resolve("text"));
    const read = memoizePromise(load);
    expect(load).not.toHaveBeenCalled();
    const first = read();
    expect(read()).toBe(first);
    await expect(first).resolves.toBe("text");
    expect(read()).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("keeps a rejection for one second for each caller, and then the next call tries again", async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error("no network")).mockResolvedValue("text");
    const read = memoizePromise(load);
    const [first, second] = [read(), read()];
    expect(second).toBe(first);
    await expect(first).rejects.toThrow("no network");
    await vi.advanceTimersByTimeAsync(999);
    expect(read()).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    const next = read();
    expect(next).not.toBe(first);
    expect(read()).toBe(next);
    await expect(next).resolves.toBe("text");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("drops the rejection of an error at once, and the time of that rejection does not end the next attempt", async () => {
    const error = new Error("no network");
    const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(error).mockResolvedValue("text");
    const read = memoizePromise(load);
    await expect(read()).rejects.toThrow("no network");
    dropRejection(new Error("another error"));
    dropRejection("no network");
    expect(load).toHaveBeenCalledTimes(1);
    await expect(read()).rejects.toBe(error);
    dropRejection(error);
    const next = read();
    await vi.advanceTimersByTimeAsync(2000);
    dropRejection(error);
    expect(read()).toBe(next);
    await expect(next).resolves.toBe("text");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keeps no promise when `load` throws before it gives one", async () => {
    const load = vi.fn<() => Promise<string>>().mockImplementationOnce(() => {
      throw new Error("no name");
    }).mockResolvedValue("text");
    const read = memoizePromise(load);
    expect(() => read()).toThrow("no name");
    await expect(read()).resolves.toBe("text");
  });
});

describe("memoizePromiseByKey", () => {
  it("keeps one promise for each key, and the rejection of one key does not change the others", async () => {
    const failed = new Set(["b"]);
    const load = vi.fn((name: string) => (failed.delete(name) ? Promise.reject(new Error(`no ${name}`)) : Promise.resolve(`text of ${name}`)));
    const read = memoizePromiseByKey(load);
    const a = read("a");
    await expect(read("b")).rejects.toThrow("no b");
    await vi.advanceTimersByTimeAsync(1000);
    expect(read("a")).toBe(a);
    await expect(a).resolves.toBe("text of a");
    await expect(read("b")).resolves.toBe("text of b");
    expect(load.mock.calls).toEqual([["a"], ["b"], ["b"]]);
  });

  it("takes a key of another type, and a key with no type is a text", async () => {
    await expect(memoizePromiseByKey((page: number) => Promise.resolve(page + 1))(1)).resolves.toBe(2);
    await expect(memoizePromiseByKey((name) => Promise.resolve(name.toUpperCase()))("a")).resolves.toBe("A");
  });
});
