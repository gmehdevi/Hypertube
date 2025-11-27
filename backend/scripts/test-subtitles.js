/* Quick tester for OpenSubtitles fetch flow.
   Prereq: set OPEN_SUBTITLES_API_KEY in environment.
   Run: node scripts/test-subtitles.js
*/
const axios = require('axios');
const fs = require('fs');
const path = require('path');

const imdbIds = ['tt0133093', 'tt0080684', 'tt0313990', 'tt11518196']; // Matrix, Empire Strikes Back, Shrek 2, example
const languages = ['en', 'fr', 'es'];
const apiKey = process.env.OPEN_SUBTITLES_API_KEY;

if (!apiKey) {
  console.error('Missing OPEN_SUBTITLES_API_KEY env variable');
  process.exit(1);
}

async function fetchSubtitle(imdbId, lang) {
  try {
    const search = await axios.get('https://api.opensubtitles.com/api/v1/subtitles', {
      headers: { 'Api-Key': apiKey },
      params: { imdb_id: imdbId.replace('tt', ''), languages: lang, order_by: 'download_count' },
    });
    const result = search.data?.data?.[0];
    const fileUrl =
      result?.attributes?.url ||
      result?.attributes?.files?.[0]?.file_url ||
      result?.attributes?.files?.[0]?.file?.url;
    if (!fileUrl) {
      console.log(`No subtitle URL for ${imdbId} ${lang}`);
      return;
    }
    const fileRes = await axios.get(fileUrl, { responseType: 'arraybuffer' });
    const target = path.join(__dirname, `subtitle-${imdbId}-${lang}.vtt`);
    await fs.promises.writeFile(target, fileRes.data);
    console.log(`Saved ${lang} subtitle for ${imdbId} -> ${target}`);
  } catch (err) {
    console.error(`Subtitle fetch failed for ${imdbId} ${lang}:`, err.response?.status, err.message);
  }
}

async function main() {
  for (const imdbId of imdbIds) {
    for (const lang of languages) {
      // eslint-disable-next-line no-await-in-loop
      await fetchSubtitle(imdbId, lang);
    }
  }
}

main();
