export function useYandex(provider?: string, key?: string): boolean {
  return provider === "yandex" && !!key?.trim();
}

export function tileUrl(apikey: string, z: number, x: number, y: number): string {
  const query = new URLSearchParams({
    apikey, lang: "ru_RU", projection: "web_mercator", l: "map", maptype: "future_map",
    x: String(x), y: String(y), z: String(z),
  });
  return `https://tiles.api-maps.yandex.ru/v1/tiles/?${query}`;
}
