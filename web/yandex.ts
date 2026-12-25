import { createHmac } from "node:crypto";

export function validSecret(value: string): boolean {
  return /^[A-Za-z0-9_-]{22}(?:==)?$/.test(value) &&
    Buffer.from(value, "base64url").toString("base64url") === value.slice(0, 22);
}

// https://yandex.ru/maps-api/docs/common/security/signature_usage.html
export function signWithTTL(url: string, secret: string, now = new Date()): string {
  if (!validSecret(secret)) throw new Error("Invalid Yandex signing secret");
  const { pathname, search } = new URL(url);
  const hour = now.toISOString().slice(0, 13) + ":00:00Z";
  const hourly = createHmac("sha256", Buffer.from(secret, "base64url")).update(hour).digest();
  const signature = createHmac("sha256", hourly).update(pathname + search).digest("base64url");
  return `${url}&signature=${signature}=`;
}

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
