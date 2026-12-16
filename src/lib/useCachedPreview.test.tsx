// @vitest-environment happy-dom
// La cache delle anteprime montata in React: schede che si smontano e si
// rimontano nello stesso commit non devono mai mostrare un indirizzo liberato.
import { act, cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createPreviewCache, type PreviewCache, useCachedPreview } from "./usePreview";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Thumb({ cache, id, shown }: { cache: PreviewCache; id: string; shown: string[] }) {
  const url = useCachedPreview(cache, id);
  if (url) shown.push(url);
  return url ? <img alt={id} src={url} /> : <span>{id}</span>;
}

it("schede che rientrano mentre altre escono: nessun indirizzo liberato a schermo, nessuna lettura ripetuta", async () => {
  let n = 0;
  const revoked = new Set<string>();
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++n}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((u) => void revoked.add(u));
  const loads: string[] = [];
  const cache = createPreviewCache({
    maxIdle: 2,
    maxInFlight: 10,
    load: async (id) => {
      loads.push(id);
      return new ArrayBuffer(1);
    },
  });
  const shown: string[] = [];
  let show!: (ids: string[]) => void;
  function List() {
    const [ids, setIds] = useState(["a", "b"]);
    show = setIds;
    return (
      <>
        {ids.map((id) => (
          <Thumb key={id} cache={cache} id={id} shown={shown} />
        ))}
      </>
    );
  }

  render(<List />);
  await act(async () => {});
  act(() => show(["c", "d"]));
  await act(async () => {});
  // a e b rientrano mentre c e d escono: quattro anteprime inattive con posto per due
  shown.length = 0;
  act(() => show(["a", "b"]));
  await act(async () => {});

  expect(shown.filter((u) => revoked.has(u))).toEqual([]);
  expect(loads).toEqual(["a", "b", "c", "d"]);
  // Inattive restano solo c e d, nei due posti: niente da liberare
  expect([...revoked]).toEqual([]);
  // Uscite altre due, si liberano le meno recenti (c e d), non quelle a schermo
  act(() => show(["e", "f"]));
  await act(async () => {});
  expect([...revoked].sort()).toEqual(["blob:3", "blob:4"]);
  expect(shown.filter((u) => revoked.has(u))).toEqual([]);
});
