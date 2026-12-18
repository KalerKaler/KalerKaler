import { readFileSync, writeFileSync } from "node:fs";

const USER = process.env.LB_USER;
const FILE = process.env.TARGET_FILE || "README.md";
const API = "https://api.listenbrainz.org/1";
const COUNT = 5;

// Try ranges in order: some may return 204 (not calculated yet)
async function stats(entity, ranges = ["all_time", "year", "month"]) {
  for (const range of ranges) {
    const res = await fetch(`${API}/stats/user/${USER}/${entity}?range=${range}&count=${COUNT}`);
    if (res.status === 204 || !res.ok) continue;
    return (await res.json()).payload[entity];
  }
  return [];
}

const [artists, tracks] = await Promise.all([stats("artists"), stats("recordings")]);

const recentRes = await fetch(`${API}/user/${USER}/listens?count=${COUNT}`);
const recent = recentRes.ok ? (await recentRes.json()).payload.listens : [];

const artistLink = (a) => {
  const mbid = a.artist_mbid ?? a.artist_mbids?.[0];
  return mbid
    ? `https://listenbrainz.org/artist/${mbid}`
    : `https://www.last.fm/music/${encodeURIComponent(a.artist_name)}`;
};

const md = [
  "### 🎤 Top Artists",
  ...artists.map((a, i) => `${i + 1}. [${a.artist_name}](${artistLink(a)}) — ${a.listen_count} plays`),
  "",
  "### 🎵 Top Tracks",
  ...tracks.map((t, i) => `${i + 1}. ${t.track_name} — ${t.artist_name} (${t.listen_count} plays)`),
  "",
  "### 🕒 Recently Played",
  ...recent.map((l) => `- ${l.track_metadata.track_name} — ${l.track_metadata.artist_name}`),
  "",
  `<sub>Updated ${new Date().toISOString().slice(0, 10)} · data from [ListenBrainz](https://listenbrainz.org/user/${USER}/)</sub>`,
].join("\n");

const START = "<!--LISTENBRAINZ:START-->";
const END = "<!--LISTENBRAINZ:END-->";
const src = readFileSync(FILE, "utf8");
const re = new RegExp(`${START}[\\s\\S]*?${END}`);
if (!re.test(src)) throw new Error(`Markers not found in ${FILE}`);

writeFileSync(FILE, src.replace(re, `${START}\n${md}\n${END}`));
