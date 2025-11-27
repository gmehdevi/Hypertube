/* Quick ad-hoc tester for torrent-search-api across multiple titles.
   Run with: node scripts/test-torrents.js
*/
const TorrentSearchApi = require('torrent-search-api');

const titles = [
  'Star Wars',
  'Star Wars A New Hope',
  'Star Wars 1977',
  'The Empire Strikes Back 1980',
  'The Matrix',
  'Inception 2010',
  'Lord of the Rings',
  'tt0133093', // The Matrix IMDb
  'tt0080684', // Empire Strikes Back IMDb
  'Interstellar 1080p',
];

async function ensureProviders() {
  try {
    TorrentSearchApi.enablePublicProviders();
    ['ThePirateBay', '1337x', 'Eztv', 'Limetorrents', 'Torrent9', 'Yts'].forEach((p) => {
      try {
        if (!TorrentSearchApi.isProviderActive(p)) TorrentSearchApi.enableProvider(p);
      } catch {
        /* ignore */
      }
    });
    const active = TorrentSearchApi.getActiveProviders();
    console.log(
      'Active providers:',
      active && active.length ? active.map((p) => p.name || p).join(', ') : 'none',
    );
  } catch (err) {
    console.error('Provider initialization failed:', err);
  }
}

async function searchTitle(title) {
  console.log('\n=== Searching for:', title, '===');
  try {
    const results = await TorrentSearchApi.search(title, 'All', 20);
    console.log(`Found ${results?.length || 0} results`);
    (results || [])
      .slice(0, 5)
      .forEach((r, idx) =>
        console.log(
          `${idx + 1}. [${r.provider}] ${r.title} | seeds=${r.seeds ?? '?'} | magnet:${
            r.magnet ? 'yes' : 'no'
          }`,
        ),
      );
    if (results && results[0]) {
      try {
        const magnet = await TorrentSearchApi.getMagnet(results[0]);
        console.log('First magnet:', magnet?.slice(0, 120), '...');
      } catch (err) {
        console.warn('Failed to get magnet for first result:', err);
      }
    }
  } catch (err) {
    console.error('Search failed:', err);
  }
}

async function main() {
  await ensureProviders();
  for (const title of titles) {
    // eslint-disable-next-line no-await-in-loop
    await searchTitle(title);
  }
  process.exit(0);
}

main();
