// La cache delle anteprime di Documenti: una richiesta per id, poche in volo,
// riuso al rimontaggio e indirizzi liberati.
import { afterEach, beforeEach, describe as suite, expect, it, vi } from "vitest";
import { createPreviewCache } from "./usePreview";

/** Letture che finiscono quando lo dice il test */
function loader() {
  const pending = new Map<string, { resolve: (b: ArrayBuffer) => void; reject: (e: unknown) => void }>();
  const load = vi.fn(
    (id: string) =>
      new Promise<ArrayBuffer>((resolve, reject) => {
        pending.set(id, { resolve, reject });
      }),
  );
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return {
    load,
    ok: async (id: string) => {
      pending.get(id)!.resolve(new ArrayBuffer(4));
      pending.delete(id);
      await settle();
    },
    fail: async (id: string) => {
      pending.get(id)!.reject(new Error("no"));
      pending.delete(id);
      await settle();
    },
  };
}

let made = 0;
const revoked: string[] = [];
beforeEach(() => {
  made = 0;
  revoked.length = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++made}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void revoked.push(url));
});
afterEach(() => vi.restoreAllMocks());

const noop = () => {};

suite("createPreviewCache", () => {
  it("chiede ogni id una volta sola, anche a più schede insieme, e avvisa quando è letta", async () => {
    const l = loader();
    const cache = createPreviewCache({ load: l.load });
    const changed = vi.fn();
    cache.acquire("a", changed);
    cache.acquire("a", noop);
    expect(l.load).toHaveBeenCalledTimes(1);
    expect(cache.get("a")).toBeNull();
    await l.ok("a");
    expect(cache.get("a")).toBe("blob:1");
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("tiene al più maxInFlight richieste in volo e passa alle altre quando finiscono", async () => {
    const l = loader();
    const cache = createPreviewCache({ load: l.load, maxInFlight: 2 });
    for (const id of ["a", "b", "c", "d"]) cache.acquire(id, noop);
    expect(l.load.mock.calls.map(([id]) => id)).toEqual(["a", "b"]);
    await l.ok("a");
    expect(l.load.mock.calls.map(([id]) => id)).toEqual(["a", "b", "c"]);
    await l.fail("b");
    expect(l.load.mock.calls.map(([id]) => id)).toEqual(["a", "b", "c", "d"]);
  });

  it("riusa l'anteprima di una scheda smontata e rimontata, senza chiederla di nuovo", async () => {
    const l = loader();
    const cache = createPreviewCache({ load: l.load });
    const release = cache.acquire("a", noop);
    await l.ok("a");
    release();
    cache.acquire("a", noop);
    expect(l.load).toHaveBeenCalledTimes(1);
    expect(cache.get("a")).toBe("blob:1");
    expect(revoked).toEqual([]);
  });

  it("non chiede le anteprime in coda che nessuno aspetta più", async () => {
    const l = loader();
    const cache = createPreviewCache({ load: l.load, maxInFlight: 1 });
    cache.acquire("a", noop);
    const release = cache.acquire("b", noop);
    release();
    await l.ok("a");
    expect(l.load.mock.calls.map(([id]) => id)).toEqual(["a"]);
  });

  it("libera le anteprime che nessuno mostra oltre maxIdle, dalla meno recente", async () => {
    const l = loader();
    const cache = createPreviewCache({ load: l.load, maxIdle: 1 });
    const releases = ["a", "b", "c"].map((id) => cache.acquire(id, noop));
    for (const id of ["a", "b", "c"]) await l.ok(id);
    releases.forEach((release) => release());
    expect(revoked).toEqual([]); // si pota dopo il commit, non dentro il rilascio
    await Promise.resolve();
    expect(revoked).toEqual(["blob:1", "blob:2"]);
    expect(cache.get("a")).toBeNull();
    expect(cache.get("c")).toBe("blob:3");
  });

  it("non ricorda un errore: rimontata, la scheda riprova", async () => {
    const l = loader();
    const cache = createPreviewCache({ load: l.load });
    const release = cache.acquire("a", noop);
    await l.fail("a");
    expect(cache.get("a")).toBeNull();
    release();
    cache.acquire("a", noop);
    expect(l.load).toHaveBeenCalledTimes(2);
  });

  it("drop dimentica l'anteprima e libera il suo indirizzo; una lettura in corso non la rimette", async () => {
    const l = loader();
    const cache = createPreviewCache({ load: l.load });
    cache.acquire("a", noop);
    cache.acquire("b", noop);
    await l.ok("a");
    cache.drop("a");
    cache.drop("b");
    expect(cache.get("a")).toBeNull();
    expect(revoked).toEqual(["blob:1"]);
    await l.ok("b");
    expect(cache.get("b")).toBeNull();
    expect(made).toBe(1);
  });
});
