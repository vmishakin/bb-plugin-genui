import { expect, test, vi } from "vitest";
import { createWebLookups } from "./lookups";
import { safeGet } from "./net";

vi.mock("./net", () => ({ safeGet: vi.fn() }));

test("credential stays on the server and lookup opt-out wins", async () => {
  const settings = { webLookups: true, mapProvider: "yandex", yandexTilesKey: "test-only" };
  let change = (_next: typeof settings) => {};
  const web = createWebLookups({ settings: { define: () => ({
    get: async () => settings,
    onChange: (listener: typeof change) => { change = listener; },
  }) } } as unknown as Parameters<typeof createWebLookups>[0], () => { throw Error("unexpected disk cache"); });
  expect(await web.yandexEnabled()).toBe(true);
  vi.mocked(safeGet).mockRejectedValueOnce(new Error(settings.yandexTilesKey));
  expect(await web.tile(4, 1, 2, true)).toEqual({ ok: false, error: "Yandex tiles unavailable" });
  expect(safeGet).toHaveBeenCalledWith(tileUrl(settings.yandexTilesKey, 4, 1, 2), expect.objectContaining({noRedirect: true}));
  change({ ...settings, webLookups: false });
  expect(await web.yandexEnabled()).toBe(false);
  expect(await web.tile(4, 1, 2, true)).toMatchObject({ok: false, off: true});
  expect(safeGet).toHaveBeenCalledTimes(1);
});
import { signWithTTL, tileUrl, useYandex } from "./yandex";

const fixture = Buffer.from(Array.from({ length: 16 }, (_, i) => i)).toString("base64url") + "==";
test("WithTTL signs the exact path and query for the current UTC hour", () => {
  const url = "https://api-host/api?x=1&y=2&apikey=ffffffff-ffff-ffff-ffff-ffffffffffff";
  const sign = (time: string) => signWithTTL(url, fixture, new Date(time));
  // Yandex documentation URL; expected value computed independently with Python hmac.
  const expected = url + "&signature=iZWwD2Y5j_OwyUnRcW7FmzT9iaYdOABTWPXutkR9CcM=";
  expect(sign("2025-10-08T17:59:21+03:00")).toBe(expected);
  expect(sign("2025-10-08T14:00:00Z")).toBe(expected);
  expect(sign("2025-10-08T15:00:00Z")).not.toBe(expected);
  expect(() => signWithTTL(url, "invalid")).toThrow();
});

test("required mode never sends unsigned requests, including on credential changes", async () => {
  vi.mocked(safeGet).mockClear();
  const settings = { webLookups: true, mapProvider: "yandex", yandexTilesKey: "test-only",
    yandexWithTTL: true, yandexSigningSecret: "" };
  let change = (_next: typeof settings) => {};
  const web = createWebLookups({ settings: { define: () => ({
    get: async () => settings,
    onChange: (listener: typeof change) => { change = listener; },
  }) } } as unknown as Parameters<typeof createWebLookups>[0], () => { throw Error("unexpected disk cache"); });
  expect(await web.yandexEnabled()).toBe(false);
  await web.tile(4, 1, 2, true);
  expect(safeGet).not.toHaveBeenCalled();
  change({ ...settings, yandexSigningSecret: fixture });
  expect(await web.yandexEnabled()).toBe(true);
  vi.mocked(safeGet).mockRejectedValueOnce(new Error("unavailable"));
  await web.tile(4, 1, 2, true);
  expect(safeGet).toHaveBeenCalledTimes(1);
  expect(vi.mocked(safeGet).mock.calls[0]![0]).toMatch(/&signature=[A-Za-z0-9_-]{43}=$/);
  change(settings);
  expect(await web.yandexEnabled()).toBe(false);
});

test("Yandex needs both opt-in and a server credential", () => {
  expect(useYandex("osm", "test")).toBe(false);
  expect(useYandex("yandex", " ")).toBe(false);
  expect(useYandex("yandex", "test")).toBe(true);
});
test("tiles use the same projection as the pin layer", () => {
  const url = new URL(tileUrl("test&x=3", 12, 2548, 1269));
  expect(url.origin + url.pathname).toBe("https://tiles.api-maps.yandex.ru/v1/tiles/");
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    apikey: "test&x=3", projection: "web_mercator", lang: "ru_RU", l: "map",
    x: "2548", y: "1269", z: "12", maptype: "future_map",
  });
});
