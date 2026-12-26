import { expect, test, vi } from "vitest";
import { createWebLookups } from "./lookups";
import { safeGet } from "./net";
vi.mock("./net", async importOriginal => ({ ...await importOriginal<typeof import("./net")>(), safeGet: vi.fn() }));
function service(extra = {}) {
  return createWebLookups({ log: { warn: vi.fn() }, settings: { define: () => ({
    get: async () => ({ webLookups: true, ...extra }), onChange: vi.fn(),
  }) } } as unknown as Parameters<typeof createWebLookups>[0], () => { throw Error("disk disabled"); });
}
const reply = (data: unknown) => ({ ok: true, status: 200, headers: {}, url: "https://example.org", body: Buffer.from(JSON.stringify(data)) } as const);
test("busy HTTP 200 retries without poisoning the cache", async () => {
  const web = service();
  const get = vi.mocked(safeGet).mockReset().mockResolvedValue(reply({error:{code:"cirrussearch-too-busy-error"}}));
  expect(await web.search("piano")).toMatchObject({ok:false,error:expect.stringContaining("недоступен")});
  expect(get).toHaveBeenCalledTimes(2);
  get.mockResolvedValue(reply({batchcomplete:true}));
  expect(await web.search("piano")).toMatchObject({ok:false,error:expect.stringContaining("no photo")});
  expect(get).toHaveBeenCalledTimes(3);
});
test("Openverse fallback credits author and ignores insecure landing pages", async () => {
  const web = service({openverseFallback:true});
  const record = {url:"https://example.org/a.jpg", foreign_landing_url:"https://example.org/source", title:"Piano", creator:"Jane", license:"by", license_version:"4.0", width:900, height:600};
  const get = vi.mocked(safeGet).mockReset().mockResolvedValueOnce(reply({batchcomplete:true})).mockResolvedValueOnce(reply({results:[{...record,foreign_landing_url:"javascript:bad",creator:"Bad"},record]})).mockResolvedValue({...reply({}),headers:{"content-type":"image/png"},body:Buffer.from("89504e470d0a1a0a00000000","hex")});
  expect(await web.search("piano")).toMatchObject({ok:true,image:{creator:"Jane",license:"CC BY 4.0"}});
  expect(get.mock.calls[1]?.[0]).toContain("https://api.openverse.org/");
});
test("verified images take priority and respect web opt-out", async () => {
  const pin = {url:"https://example.org/a.jpg",sourceUrl:"https://example.org/",creator:"Brand",width:700,height:400};
  const photoOverrides = JSON.stringify({"piano":pin});
  const get = vi.mocked(safeGet).mockReset().mockResolvedValue(reply({batchcomplete:true}));
  expect(await service({photoOverrides}).search(" Piano ")).toMatchObject({ok:true,image:pin});
  expect(await service({photoOverrides,webLookups:false}).search("piano")).toMatchObject({ok:false,off:true});
  expect(get).not.toHaveBeenCalled();
});
test("Wikimedia images keep the default contact UA, even with cached metadata", async () => {
  const get = vi.mocked(safeGet).mockReset().mockResolvedValue({ok:false,error:"offline"});
  await service().image("https://upload.wikimedia.org/example.jpg");
  expect(get.mock.calls[0]?.[1].headers?.["user-agent"]).toBeUndefined();
});
test("verified photos retain credits and license links", async () => {
  const pin = {url:"https://example.org/a.jpg",sourceUrl:"https://example.org/",creator:"Artist",width:700,height:400,license:"CC BY 2.0",licenseUrl:"https://creativecommons.org/licenses/by/2.0/"};
  const web = service({photoOverrides:JSON.stringify({piano:pin})});
  expect(await web.search("piano")).toMatchObject({ok:true,image:pin});
});
test("image requests identify the plugin without a URL, unlike API calls", async () => {
  const get = vi.mocked(safeGet).mockReset().mockResolvedValue({ok:false,error:"offline"});
  await service().image("https://example.org/photo.jpg");
  expect(get.mock.calls[0]?.[1].headers?.["user-agent"]).toMatch(/^bb-plugin-genui\/[\d.]+$/);
});
const hit = {title:"Piano bench",url:"https://example.org/posture",img_src:"https://example.org/a.png",resolution:"900×600"};
test("opted-in local image search uses a fixed endpoint, skips broken images and caches the winner", async () => {
  const request = vi.fn(async (_url: URL, _options: RequestInit) => Response.json({results:[
    {...hit,url:"javascript:alert(1)"}, {...hit,img_src:"file:///bad"}, hit, {...hit,img_src:"https://example.org/b.png"},
  ]}));
  vi.stubGlobal("fetch",request);
  try {
    const web = service({localImageSearch:true});
    const get = vi.mocked(safeGet).mockReset().mockResolvedValueOnce({ok:false,error:"bad"})
      .mockResolvedValue({...reply({}),headers:{"content-type":"image/png"},body:Buffer.from("89504e470d0a1a0a00000000","hex")});
    const query = "Piano bench &safesearch=0";
    const result = await web.search(query);
    expect(result).toMatchObject({ok:true,image:{url:"https://example.org/b.png",sourceUrl:hit.url,width:900,height:600}});
    expect(await web.search(query)).toEqual(result);
    expect(request).toHaveBeenCalledOnce();
    const [url, options] = request.mock.calls[0]!;
    expect(url.origin + url.pathname).toBe("http://127.0.0.1:8080/search");
    expect(url.searchParams.getAll("safesearch")).toEqual(["2"]);
    expect(options.redirect).toBe("error");
    expect(get).toHaveBeenCalledTimes(2);
  } finally { vi.unstubAllGlobals(); }
});
test("local search is opt-in, respects global opt-out and falls back without caching an outage", async () => {
  const request = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch",request);
  try {
    const get = vi.mocked(safeGet).mockReset().mockResolvedValue(reply({batchcomplete:true}));
    await service({webLookups:false,localImageSearch:true}).search("bench");
    expect(get).not.toHaveBeenCalled();
    await service().search("bench");
    expect(request).not.toHaveBeenCalled();
    const web = service({localImageSearch:true});
    await web.search("bench"); await web.search("bench");
    expect(request).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledTimes(3);
  } finally { vi.unstubAllGlobals(); }
});
