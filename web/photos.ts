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
