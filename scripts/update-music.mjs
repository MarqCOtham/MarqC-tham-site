import fs from "node:fs/promises";
import path from "node:path";

const clientId = process.env.SPOTIFY_CLIENT_ID;
const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
const artistQuery = process.env.ARTIST_QUERY || "MarqCÃ˜tham";

if (!clientId || !clientSecret) {
  console.error("SKIP: Missing SPOTIFY_CLIENT_ID or SPOTIFY_CLIENT_SECRET repository secrets — content.json was not changed.");
  process.exit(0);
}

const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
  method: "POST",
  headers: {
    Authorization:
      "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
    "Content-Type": "application/x-www-form-urlencoded",
  },
  body: "grant_type=client_credentials",
});
if (!tokenRes.ok) {
  const body = await tokenRes.text().catch(() => "");
  console.error(`SKIP: Spotify auth failed (${tokenRes.status}) ${body.slice(0, 200)} — check the SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET repository secrets. content.json was not changed.`);
  process.exit(0);
}
const { access_token: token } = await tokenRes.json();

const searchUrl = new URL("https://api.spotify.com/v1/search");
searchUrl.searchParams.set("q", `artist:${artistQuery}`);
searchUrl.searchParams.set("type", "album");
searchUrl.searchParams.set("limit", "50");

const spotifyRes = await fetch(searchUrl, {
  headers: { Authorization: `Bearer ${token}` },
});
if (!spotifyRes.ok) {
  console.error(`SKIP: Spotify search failed (${spotifyRes.status}). content.json was not changed.`);
  process.exit(0);
}
const spotifyData = await spotifyRes.json();

const itunesUrl = new URL("https://itunes.apple.com/search");
itunesUrl.searchParams.set("term", artistQuery);
itunesUrl.searchParams.set("entity", "album");
itunesUrl.searchParams.set("limit", "50");

const appleMap = new Map();
try {
  const appleRes = await fetch(itunesUrl);
  if (appleRes.ok) {
    const appleData = await appleRes.json();
    for (const item of appleData.results || []) {
      if (item.collectionName && item.collectionViewUrl) {
        appleMap.set(item.collectionName.toLowerCase(), item.collectionViewUrl);
      }
    }
  }
} catch {
  // Keep Spotify data even if Apple lookup fails
}

const slugify = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

// content.json is the site's live content file (index.html reads it on load and
// merges releases by slug). Only the fields this script owns are written; anything
// else already in the file (type, count, tracks, other platforms, announcements,
// videos, archive, visuals) is preserved.
const contentPath = path.join(process.cwd(), "content.json");
let content = {};
try {
  content = JSON.parse(await fs.readFile(contentPath, "utf8"));
} catch {
  content = {};
}
if (!content || typeof content !== "object" || Array.isArray(content)) content = {};

const existing = Array.isArray(content.releases) ? content.releases : [];
const bySlug = new Map(
  existing.filter((r) => r && typeof r === "object").map((r) => [r.slug, { ...r }])
);

let added = 0;
let updated = 0;
for (const album of spotifyData.albums?.items || []) {
  if (!album?.name || !album?.id) continue;
  const slug = slugify(album.name);
  if (!slug) continue;
  const prev = bySlug.get(slug) || {};
  const spotifyUrl = album.external_urls?.spotify || null;
  const appleMusicUrl = appleMap.get(album.name.toLowerCase()) || null;
  const next = { ...prev, slug };

  // Spotify is the source of truth for these three fields.
  if (album.name) next.title = album.name;
  if (album.release_date) next.releaseDate = album.release_date;
  if (album.album_type) {
    const t = String(album.album_type);
    next.type = t.charAt(0).toUpperCase() + t.slice(1);
  }
  if (album.total_tracks) next.count = album.total_tracks;
  if (spotifyUrl) next.spotify = spotifyUrl;
  if (appleMusicUrl) next.appleMusic = appleMusicUrl;
  // A release Spotify knows about is no longer a placeholder.
  if (next.status === "upcoming" && next.releaseDate) next.status = "released";

  if (!prev.slug) added++;
  else updated++;
  bySlug.set(slug, next);
}

content.releases = [...bySlug.values()];
content.updatedAt = new Date().toISOString();

await fs.writeFile(contentPath, JSON.stringify(content, null, 2) + "\n");
console.log(`content.json: ${content.releases.length} releases (${added} new, ${updated} updated)`);
