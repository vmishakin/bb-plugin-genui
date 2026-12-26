import { z } from "zod";
import { foundImageSchema, type FoundImage } from "./commons";

const https = z.string().url().refine(value => {
  const url = URL.parse(value);
  return url?.protocol === "https:" && !url.username && !url.password;
});
const dimensions = { width: z.number().int().positive(), height: z.number().int().positive() };
const pin = foundImageSchema.pick({creator:true}).extend({url:https, sourceUrl:https, license:z.string().min(1).default("©"), licenseUrl:https.nullable().default(null), ...dimensions});
export function readPins(raw = "{}") {
  const pins = new Map<string, FoundImage>();
  try {
    const parsed = z.record(z.string(), pin).parse(JSON.parse(raw));
    for (const [title, item] of Object.entries(parsed)) {
      pins.set(title.trim().replace(/\s+/g, " ").toLowerCase(), {...item, title});
    }
  } catch { /* Invalid user settings must not break other lookups. */ }
  return pins;
}

const candidate = z.object({url:https, foreign_landing_url:https, ...dimensions,
  title:z.string().optional().nullable(), creator:z.string().trim().min(1),
  license:z.enum(["by","by-sa","cc0","pdm"]), license_version:z.string().regex(/^\d\.\d$/),
  license_url:https.nullish(), mature:z.literal(false).optional()});
export function openPhotos(data: unknown, query: string): FoundImage[] | null {
  const parsed = z.object({results:z.array(z.unknown())}).safeParse(data);
  if (!parsed.success) return null;
  return parsed.data.results.flatMap(raw => {
    const result = candidate.safeParse(raw);
    if (!result.success) return [];
    const item = result.data;
    const license = item.license === "pdm" ? "Public domain" : item.license === "cc0" ? "CC0" : `CC ${item.license.toUpperCase()} ${item.license_version}`;
    return [{url:item.url, sourceUrl:item.foreign_landing_url, title:item.title || query,
      width:item.width, height:item.height, creator:item.creator, license, licenseUrl:item.license_url ?? null}];
  });
}
// Only the explicitly enabled, fixed loopback search endpoint is trusted.
// Result links are untrusted: the caller downloads through safeGet, never fetch.
const localHit = z.object({url:https, img_src:https, title:z.string().optional(), resolution:z.string()});
export async function localPhotos(query: string): Promise<FoundImage[] | null> {
  const url = new URL("http://127.0.0.1:8080/search");
  url.search = new URLSearchParams({q:query.replace(/[!<>]/g, " ").trim(), categories:"images", format:"json", safesearch:"2"}).toString();
  try {
    const response = await fetch(url, {redirect:"error", signal:AbortSignal.timeout(6000), credentials:"omit"});
    if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("application/json")) {
      await response.body?.cancel();
      return null;
    }
    const reader = response.body.getReader();
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!Array.isArray(data?.results)) return null;
    if (!data.results.length) return data.unresponsive_engines?.length ? null : [];
    const hits: FoundImage[] = [];
    for (const raw of data.results.slice(0, 30)) {
      const hit = localHit.safeParse(raw);
      if (!hit.success) continue;
      const {img_src, url:sourceUrl, resolution, title} = hit.data;
      const match = /^(\d{1,5})\s*[x×]\s*(\d{1,5})$/i.exec(resolution.trim());
      if (!match || img_src.length > 2048 || sourceUrl.length > 2048 || hits.some(item => item.url === img_src)) continue;
      const width = Number(match[1]), height = Number(match[2]);
      if (width < 320 || height < 160 || width * height > 40000000) continue;
      hits.push({url:img_src, sourceUrl, width, height, title:title?.slice(0,240) || query,
        creator:"SearXNG", license:"Права у владельца", licenseUrl:null});
      if (hits.length === 3) break;
    }
    return hits.length ? hits : null;
  } catch { return null; }
}
