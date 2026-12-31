// Build-time public metadata only. No credentials or media URLs go into the site.
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('assets/playlists/zvezdochkincore.json', root);
const api = 'https://api.soundcloud.com';
const playlistURL = /^https:\/\/soundcloud\.com\/[\w-]+\/sets\/[\w-]+\/?$/;
const trackURL = /^https:\/\/soundcloud\.com\/[\w-]+\/[\w-]+\/?$/;

async function readJSON(url) {
  return JSON.parse((await readFile(url, 'utf8')).replace(/^\uFEFF/, ''));
}

async function request(url, options) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: 'manual', ...options });
  if (!res.ok && !(res.status === 302 && url.pathname === '/resolve')) {
    throw new Error('SoundCloud HTTP ' + res.status + ' (' + url.pathname + ')');
  }
  return res;
}

async function getToken() {
  const { SOUNDCLOUD_ACCESS_TOKEN: token, SOUNDCLOUD_CLIENT_ID: id, SOUNDCLOUD_CLIENT_SECRET: secret } = process.env;
  if (token) return token;
  if (!id || !secret) throw new Error('Нужны переменные окружения SoundCloud. См. docs/playlist.md.');
  const res = await request(new URL('https://secure.soundcloud.com/oauth/token'), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64')
    },
    body: new URLSearchParams({ grant_type: 'client_credentials' })
  });
  const data = await res.json();
  if (!data.access_token) throw new Error('SoundCloud не выдал токен.');
  return data.access_token;
}

async function loadPlaylist(source) {
  const headers = { Accept: 'application/json', Authorization: 'OAuth ' + await getToken() };
  const resolve = new URL('/resolve', api);
  resolve.searchParams.set('url', source);
  let res = await request(resolve, { headers });
  if (res.status === 302) {
    const url = new URL(res.headers.get('location'), api);
    if (url.origin !== api || !/^\/playlists\/(?:soundcloud:playlists:)?\d+\/?$/.test(decodeURIComponent(url.pathname))) {
      throw new Error('SoundCloud не вернул адрес плейлиста.');
    }
    url.search = '?show_tracks=false';
    res = await request(url, { headers });
  }
  const playlist = await res.json();
  if (playlist.kind !== 'playlist' || playlist.sharing !== 'public' || !/^soundcloud:playlists:\d+$/.test(playlist.urn)) {
    throw new Error('Нужен публичный плейлист SoundCloud.');
  }

  const path = '/playlists/' + playlist.urn + '/tracks';
  let page = new URL(path + '?linked_partitioning=true', api);
  const tracks = [];
  const visited = new Set();
  while (page) {
    // Never forward the access token to another origin or another resource.
    if (page.origin !== api || decodeURIComponent(page.pathname) !== path || visited.has(page.href)) {
      throw new Error('Неверная ссылка на следующую страницу SoundCloud.');
    }
    visited.add(page.href);
    const result = await (await request(page, { headers })).json();
    for (const track of result.collection ?? result) {
      if (track.sharing !== 'public') continue;
      tracks.push({
        id: String(track.urn ?? track.id).replace(/^soundcloud:tracks:/, ''),
        title: track.title,
        artist: track.user?.username || track.metadata_artist,
        duration: track.duration / 1000,
        permalink: track.permalink_url
      });
    }
    page = result.next_href ? new URL(result.next_href, api) : null;
  }
  if (playlist.track_count && !tracks.length) throw new Error('Не удалось получить публичные треки.');
  return { source, title: playlist.title, tracks };
}

async function validate(data, source) {
  if (data.source !== source || !data.title?.trim() || !Array.isArray(data.tracks)) {
    throw new Error('Проверьте название, адрес плейлиста и список tracks.');
  }
  for (const track of data.tracks) {
    if (!/^\d+$/.test(track.id) || !track.title?.trim() || !track.artist?.trim() ||
        !Number.isFinite(track.duration) || track.duration <= 0 || !trackURL.test(track.permalink)) {
      throw new Error('Неполные метаданные трека ' + track.id);
    }
    if (track.file !== undefined) {
      const file = track.file;
      if (typeof file !== 'string' || /^(?:\s|\/)|[:\\%?#\x00-\x1f]|\s$|(?:^|\/)\.\.(?:\/|$)/.test(file) ||
          !(await stat(new URL(file, root))).isFile()) {
        throw new Error('Нужен относительный путь к локальному аудиофайлу для трека ' + track.id);
      }
    }
  }
}

async function main() {
  const { soundcloud_playlist_url: source } = await readJSON(new URL('config/site-config.json', root));
  if (!playlistURL.test(source)) throw new Error('Укажите публичный URL https://soundcloud.com/профиль/sets/плейлист');
  const check = process.argv[2] === '--check';
  if (process.argv.length > 2 && (!check || process.argv.length > 3)) {
    throw new Error('node scripts/update-playlist.mjs [--check]');
  }
  const prior = await readJSON(output).catch(error => {
    if (check || error.code !== 'ENOENT') throw error;
    return { tracks: [] };
  });
  let data = prior;
  if (!check) {
    data = await loadPlaylist(source);
    const files = new Map(prior.tracks.filter(t => t.file).map(t => [String(t.id), t.file]));
    for (const track of data.tracks) {
      if (files.has(track.id)) track.file = files.get(track.id);
    }
    for (const id of files.keys()) {
      if (!data.tracks.some(t => t.id === id)) {
        throw new Error('Трек ' + id + ' исчез из плейлиста. Сохраните его привязку и удалите поле file вручную.');
      }
    }
  }
  await validate(data, source);
  if (!check) {
    const temp = new URL(output.href + '.' + process.pid + '.tmp');
    try {
      await writeFile(temp, JSON.stringify(data, null, 2) + '\n');
      await rename(temp, output);
    } finally {
      await unlink(temp).catch(() => {});
    }
  }
  console.log((check ? 'Проверен ' : 'Обновлён ') + data.title + ' · треков ' + data.tracks.length);
}

await main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
