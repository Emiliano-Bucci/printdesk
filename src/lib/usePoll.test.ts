// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe as suite, expect, it, vi } from "vitest";
import { usePoll } from "./usePoll";

const MS = 10_000;

/** Una lettura che finisce quando lo dice il test */
function pending() {
  let finish = () => {};
  const read = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  return { read, finish: () => finish() };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

suite("una lettura in corso quando il giro riparte", () => {
  it("con un read nuovo, rilegge appena la lettura finisce", async () => {
    const first = pending();
    const second = pending();
    const { rerender } = renderHook(({ read }) => usePoll(read, MS), { initialProps: { read: first.read } });
    expect(first.read).toHaveBeenCalledTimes(1);

    rerender({ read: second.read });
    expect(second.read).not.toHaveBeenCalled();

    first.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(second.read).toHaveBeenCalledTimes(1);
    expect(first.read).toHaveBeenCalledTimes(1);
  });

  it("fermato e ripartito durante la lettura, rilegge appena finisce", async () => {
    const { read, finish } = pending();
    const { rerender } = renderHook(({ active }) => usePoll(read, MS, active), { initialProps: { active: true } });
    rerender({ active: false });
    rerender({ active: true });
    expect(read).toHaveBeenCalledTimes(1);

    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("senza cambiamenti, la prossima lettura aspetta il suo turno", async () => {
    const { read, finish } = pending();
    const { rerender } = renderHook(({ active }) => usePoll(read, MS, active), { initialProps: { active: true } });
    rerender({ active: true });

    finish();
    await vi.advanceTimersByTimeAsync(MS - 1);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
