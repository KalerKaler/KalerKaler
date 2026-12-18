import { readFileSync, writeFileSync } from "node:fs";

const USER = process.env.LB_USER;
const FILE = process.env.TARGET_FILE || "README.md";
const API = "https://api.listenbrainz.org/1";
const LOGO = "🎧"; // I don't have a ListenBrainz logo URL, so I used an emoji

const LABELS = { all_time: "All Time", year: "Past Year", half_yearly: "Past 6 Months",
  quarter: "Past 3 Months", month: "Past Month", week: "Past Week" };

// Last.fm-style URL slug: spaces -> +, parentheses escaped for markdown
const slug = (s) => encodeURIComponent(s).replace(/%20/g, "+").replace(/\(/g, "%28").replace(/\)/g, "%29");
const artistUrl = (name) => `https://www.last.fm/music/${slug(name)}`;
const trackUrl = (artist, track) => `https://www.last.fm/music/${slug(artist)}/_/${slug(track)}`;

async function renderArtists({ range = "all_time", rows = 6 }) {
  // Fall back to other ranges if the requested one returns 204 (not calculated yet)
  const order = [...new Set([range, "all_time", "year", "month"])];
  for (const r of order) {
    const res = await fetch(`${API}/stats/user/${USER}/artists?range=${r}&count=${rows}`);
    if (res.status === 204 || !res.ok) continue;
    const { artists } = (await res.json()).payload;
    if (!artists?.length) continue;
    return [
      `${LOGO} **Top Artists - ${LABELS[r] ?? r}**`,
      "",
      ...artists.map((a) => `> \`${a.listen_count} ▶️\` ∙ **[${a.artist_name}](${artistUrl(a.artist_name)})**<br/>`),
    ].join("\n");
  }
  return `${LOGO} **Top Artists**\n\n> No stats available yet.`;
}

async function renderRecent({ rows = 10 }) {
  const nowRes = await fetch(`${API}/user/${USER}/playing-now`);
  const now = nowRes.ok ? (await nowRes.json()).payload.listens?.[0] : null;

  const res = await fetch(`${API}/user/${USER}/listens?count=${now ? rows - 1 : rows}`);
  const listens = res.ok ? (await res.json()).payload.listens : [];

  const items = [...(now ? [{ ...now, live: true }] : []), ...listens];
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
    out += src.slice(last, m.index) +
      `<!--START_LISTENBRAINZ_${name}:${m[1]}-->\n${body}\n<!--END_LISTENBRAINZ_${name}-->`;
    last = re.lastIndex;
  }
  return out + src.slice(last);
}

let readme = readFileSync(FILE, "utf8");
readme = await replaceBlocks(readme, "ARTISTS", renderArtists);
readme = await replaceBlocks(readme, "RECENT", renderRecent);
writeFileSync(FILE, readme);
