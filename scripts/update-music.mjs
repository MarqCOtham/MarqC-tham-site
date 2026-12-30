import fs from "node:fs/promises";
import path from "node:path";

const clientId = process.env.SPOTIFY_CLIENT_ID;
const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
const artistQuery = process.env.ARTIST_QUERY || "MarqCØtham";

if (!clientId || !clientSecret) {
  throw new Error("Missing SPOTIFY_CLIENT_ID or SPOTIFY_CLIENT_SECRET");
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
if (!tokenRes.ok) throw new Error(`Spotify auth failed: ${tokenRes.status}`);
const { access_token: token } = await tokenRes.json();

const searchUrl = new URL("https://api.spotify.com/v1/search");
searchUrl.searchParams.set("q", `artist:${artistQuery}`);
searchUrl.searchParams.set("type", "album");
searchUrl.searchParams.set("limit", "20");

const spotifyRes = await fetch(searchUrl, {
  headers: { Authorization: `Bearer ${token}` },
});
if (!spotifyRes.ok) throw new Error(`Spotify search failed: ${spotifyRes.status}`);
const spotifyData = await spotifyRes.json();

const itunesUrl = new URL("https://itunes.apple.com/search");
itunesUrl.searchParams.set("term", artistQuery);
itunesUrl.searchParams.set("entity", "album");
itunesUrl.searchParams.set("limit", "20");

let appleMap = new Map();
try {
  const appleRes = await fetch(itunesUrl);
  if (appleRes.ok) {
    const appleData = await appleRes.json();
    for (const item of appleData.results || []) {
      appleMap.set(item.collectionName?.toLowerCase(), item.collectionViewUrl);
    }
  }
} catch {
  // Keep Spotify data even if Apple lookup fails
}

const releases = (spotifyData.albums?.items || []).map((album) => ({
  id: album.id,
  title: album.name,
  type: album.album_type,
  releaseDate: album.release_date,
  coverUrl: album.images?.[0]?.url || null,
  spotifyUrl: album.external_urls?.spotify || null,
  appleMusicUrl: appleMap.get(album.name.toLowerCase()) || null,
}));

const outPath = path.join(process.cwd(), "src/data/releases.json");
await fs.mkdir(path.dirname(outPath), { recursive: true });
await fs.writeFile(
  outPath,
  JSON.stringify({ updatedAt: new Date().toISOString(), releases }, null, 2) + "\n"
);
console.log(`Saved ${releases.length} releases to ${outPath}`);
