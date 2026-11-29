import {writeFile} from 'node:fs/promises';

const output = process.argv[2];
if (!output) throw new Error('Usage: node tools/collect-guide-matches.mjs <output.json>');

const base = 'https://api.opendota.com/api/';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let lastRequest = 0;

async function request(path, retry = true) {
  await sleep(Math.max(0, 1150 - (Date.now() - lastRequest)));
  lastRequest = Date.now();
  const response = await fetch(base + path, {signal: AbortSignal.timeout(15000)});
  if (response.status === 429 && retry) {
    const advertised = Number(response.headers.get('retry-after'));
    await sleep(Math.max(Number.isFinite(advertised) ? advertised * 1000 : 0, 60000));
    return request(path, false);
  }
  if (!response.ok) throw new Error('OpenDota HTTP ' + response.status);
  return response.json();
}

const listing = await request('parsedMatches');
const ids = [...new Set(listing.map(match => match.match_id).filter(Number.isSafeInteger))].slice(0, 100);
const results = [];
for (const id of ids) {
  try {
    const match = await request('matches/' + id);
    if (Array.isArray(match.players) && match.players.length === 10) {
      const {match_id, start_time, game_mode, lobby_type} = match;
      const players = match.players.map(({hero_id, purchase_log}) => ({
        hero_id, purchase_log: Array.isArray(purchase_log)
          ? purchase_log.filter(event => event && typeof event.key === 'string' && Number.isFinite(event.time))
            .map(({key, time}) => ({key, time}))
          : null
      }));
      results.push({match_id, start_time, game_mode, lobby_type, players});
    }
  } catch (error) {
    console.error(id + ': ' + error.message);
  }
}
if (!results.length) throw new Error('No parsed matches were available.');
await writeFile(output, JSON.stringify(results));
console.log(results.length + ' parsed matches written to ' + output);
