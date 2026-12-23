import { readFileSync, writeFileSync } from "node:fs";

const USER = process.env.LB_USER;
const FILE = process.env.TARGET_FILE || "README.md";
const API = process.env.LB_API || "https://api.listenbrainz.org/1";
const LOGO = "🎧";
if (!USER) throw new Error("LB_USER is required");

const LABELS = { all_time: "All Time", year: "Past Year", half_yearly: "Past 6 Months",
  quarter: "Past 3 Months", month: "Past Month", week: "Past Week" };

const slug = (s) => encodeURIComponent(s).replace(/%20/g, "+").replace(/\(/g, "%28").replace(/\)/g, "%29");
const artistUrl = (name) => `https://www.last.fm/music/${slug(name)}`;
const trackUrl = (artist, track) => `https://www.last.fm/music/${slug(artist)}/_/${slug(track)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// GET JSON with retries. Returns:
//   { status: 204 }       -> no content (stats not calculated)
//   { data }              -> parsed JSON
//   null                  -> failed after retries (network error, 5xx, 429, or non-JSON/HTML body)
async function getJson(url, tries = 5) {
  for (let i = 0; i < tries; i++) {
    const last = i === tries - 1;
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(30000) });
      if (res.status === 204) return { status: 204 };
      const type = res.headers.get("content-type") ?? "";
      if (res.ok && type.includes("json")) return { data: await res.json() };

      const retryable = res.status === 429 || res.status >= 500 || (res.ok && !type.includes("json"));
      console.warn(`${url} -> ${res.status} ${type || "no content-type"}${retryable ? "" : " (not retrying)"}`);
      if (!retryable) return null;                      // e.g. 400/404: retrying won't help
      if (res.status === 429) await sleep((Number(res.headers.get("x-ratelimit-reset-in") ?? 5) + 1) * 1000);
    } catch (err) {
      console.warn(`${url} -> network error (${err.cause?.code ?? err.message})`);
    }
    if (!last) await sleep(2 ** i * 1000 + Math.random() * 500);
  }
  return null;
}

// Each render returns markdown, or null to leave the existing README block untouched.
async function renderArtists({ range = "all_time", rows = 6 }) {
  const order = [...new Set([range, "all_time", "year", "month"])];
  for (const r of order) {
    const res = await getJson(`${API}/stats/user/${USER}/artists?range=${r}&count=${rows}`);
    if (!res || res.status === 204) continue;           // failed or not calculated: try next range
    const artists = res.data.payload?.artists;
    if (!artists?.length) continue;
    return [
      `${LOGO} **Top Artists - ${LABELS[r] ?? r}**`,
      "",
      ...artists.map((a) => `> \`${a.listen_count} ▶️\` ∙ **[${a.artist_name}](${artistUrl(a.artist_name)})**<br/>`),
    ].join("\n");
  }
  console.warn("Top artists unavailable; keeping existing README block");
  return null;
}

async function renderRecent({ rows = 10 }) {
  const nowRes = await getJson(`${API}/user/${USER}/playing-now`);
  const now = nowRes?.data?.payload?.listens?.[0];

  const res = await getJson(`${API}/user/${USER}/listens?count=${now ? rows - 1 : rows}`);
  if (!res?.data) { console.warn("Recent listens unavailable; keeping existing README block"); return null; }
  const listens = res.data.payload.listens ?? [];

  const items = [...(now ? [{ ...now, live: true }] : []), ...listens];
  if (!items.length) return null;
  return [
    `${LOGO} **Recent Tracks**`,
    "",
    ...items.map((l) => {
      const { track_name: t, artist_name: a } = l.track_metadata;
      return `> ${l.live ? "🎶" : "∙"} **[${t}](${trackUrl(a, t)})** - ${a}<br/>`;
    }),
  ].join("\n");
}

async function replaceBlocks(src, name, render) {
  const re = new RegExp(`<!--START_LISTENBRAINZ_${name}:(\\{.*?\\})-->[\\s\\S]*?<!--END_LISTENBRAINZ_${name}-->`, "g");
  let out = "", last = 0, m;
  while ((m = re.exec(src))) {
    const body = await render(JSON.parse(m[1]));
    out += src.slice(last, m.index) + (body === null
      ? m[0]                                              // keep the old block as-is
      : `<!--START_LISTENBRAINZ_${name}:${m[1]}-->\n${body}\n<!--END_LISTENBRAINZ_${name}-->`);
    last = re.lastIndex;
  }
  return out + src.slice(last);
}

let readme = readFileSync(FILE, "utf8");
readme = await replaceBlocks(readme, "ARTISTS", renderArtists);
readme = await replaceBlocks(readme, "RECENT", renderRecent);
writeFileSync(FILE, readme);
