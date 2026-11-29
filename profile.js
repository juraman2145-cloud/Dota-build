(() => {
  'use strict';

  const root = document.getElementById('profile-root');
  if (!root) return;

  const apiBase = 'https://api.opendota.com/api/';
  const assetBase = 'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/';
  const storageKey = 'dotbuild.profile.account.v1';
  const steamIdBase = 76561197960265728n;
  const maxAccountId = 4294967294n;
  const medals = ['', 'Рекрут', 'Страж', 'Рыцарь', 'Герой', 'Легенда', 'Властелин', 'Божество', 'Титан'];
  const laneNames = {1: 'Лёгкая линия', 2: 'Мид', 3: 'Сложная линия', 4: 'Лес'};
  const integerFormat = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 0});
  const percentFormat = new Intl.NumberFormat('ru-RU', {style: 'percent', maximumFractionDigits: 1});
  const dateFormat = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
  const matchCache = new Map();
  const historyCache = new Map();
  const baselineMin = 3;
  let profileRequest;
  let detailRequest;
  let currentProfile;
  let currentDetail;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function numeric(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function integer(value) {
    const number = numeric(value);
    return number === null ? '—' : integerFormat.format(number);
  }

  function parseAccountId(value) {
    let digits = value.trim();
    if (digits.includes('://')) {
      try {
        const url = new URL(digits);
        if (url.protocol !== 'https:' || !['steamcommunity.com', 'www.steamcommunity.com'].includes(url.hostname)) return null;
        digits = /^\/profiles\/(\d{17})\/?$/.exec(url.pathname)?.[1] || '';
      } catch {
        return null;
      }
    }
    if (!/^\d{1,10}$|^\d{17}$/.test(digits)) return null;
    const number = BigInt(digits);
    const accountId = digits.length === 17 ? number - steamIdBase : number;
    return accountId > 0n && accountId <= maxAccountId ? String(accountId) : null;
  }

  function picture(src, className, alt = '') {
    const image = element('img', className);
    image.src = src;
    image.alt = alt;
    image.loading = 'lazy';
    image.onerror = () => { image.hidden = true; };
    return image;
  }

  function avatarSource(profile) {
    try {
      const url = new URL(profile?.avatarfull || profile?.avatarmedium || profile?.avatar);
      if (url.protocol === 'https:' && /(^|\.)(steamstatic\.com|steamusercontent\.com|akamaihd\.net)$/.test(url.hostname)) return url.href;
    } catch {}
    return null;
  }

  function heroInfo(id) {
    const heroId = Number(id);
    const name = typeof heroIds === 'undefined' ? null : [...heroIds].find(([, value]) => Number(value) === heroId)?.[0];
    const key = name && typeof heroes !== 'undefined' ? heroes[name] : null;
    return {name: name || (heroId > 0 ? 'Герой #' + heroId : 'Герой'), key};
  }

  function itemInfo(id) {
    const name = typeof itemNames === 'undefined' ? null : itemNames.get(String(id));
    const key = name && typeof items !== 'undefined' ? items[name] : null;
    return {name: name || 'Предмет #' + id, key};
  }

  function metric(value, label) {
    const node = element('div', 'pb-metric');
    node.append(element('strong', '', value), element('span', '', label));
    return node;
  }

  function externalLink(href, text) {
    const link = element('a', 'pb-external', text);
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  function modeLabel(match) {
    if (match.game_mode === 23) return 'Turbo';
    if (match.lobby_type === 7) return 'Рейтинговый';
    if (match.lobby_type === 1) return 'Тренировочный';
    return 'Матч';
  }

  function durationLabel(value) {
    const seconds = numeric(value);
    if (seconds === null || seconds < 0) return '—';
    return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
  }

  function dateLabel(value) {
    const seconds = numeric(value);
    if (!seconds) return '';
    const date = new Date(seconds * 1000);
    return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
  }

  function matchOutcome(match) {
    const slot = numeric(match.player_slot);
    if (slot === null || typeof match.radiant_win !== 'boolean') return null;
    return (slot < 128) === match.radiant_win;
  }

  function outcomeBadge(won) {
    const label = won === null ? 'Итог неизвестен' : won ? 'Победа' : 'Поражение';
    const style = won === null ? '' : won ? ' pb-win' : ' pb-loss';
    return element('span', 'pb-outcome' + style, label);
  }

  function kda(match) {
    return [match.kills, match.deaths, match.assists].map(integer).join(' / ');
  }

  async function fetchData(path, signal) {
    const response = await fetch(apiBase + path, {signal});
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }

  function timedRequest() {
    const controller = new AbortController();
    const abortTimer = setTimeout(() => controller.abort(), 12000);
    return {
      signal: controller.signal,
      abort() { controller.abort(); },
      done() { clearTimeout(abortTimer); }
    };
  }

  function resultValue(result, fallback) {
    return result.status === 'fulfilled' ? result.value ?? fallback : fallback;
  }

  function apiError(result) {
    if (result?.reason?.message === '429') return 'Лимит OpenDota исчерпан. Попробуй чуть позже.';
    if (result?.reason?.message === '404') return 'OpenDota не нашла данные по этому ID.';
    return 'OpenDota временно недоступна. Попробуй ещё раз.';
  }

  function validMatches(value, limit = 20) {
    if (!Array.isArray(value)) return [];
    return value.filter(match => /^\d+$/.test(String(match?.match_id))).slice(0, limit);
  }

  function earlierMatches(records, reviewed) {
    const referenceTime = numeric(reviewed.start_time);
    const matchId = BigInt(reviewed.match_id);
    const recorded = new Map();
    for (const match of records) {
      const id = BigInt(match.match_id);
      const startTime = numeric(match.start_time);
      if (id >= matchId || (referenceTime !== null && startTime !== null && startTime > referenceTime)) continue;
      if (numeric(match.hero_id) !== reviewed.hero_id || numeric(match.game_mode) !== reviewed.game_mode) continue;
      if (reviewed.lobby_type !== null && numeric(match.lobby_type) !== reviewed.lobby_type) continue;
      if (numeric(match.leaver_status) >= 2) continue;
      recorded.set(String(id), match);
    }
    return [...recorded.values()];
  }

  async function matchedHistory(accountId, reviewed, signal) {
    const query = new URLSearchParams({
      hero_id: reviewed.hero_id,
      game_mode: reviewed.game_mode,
      significant: 0,
      limit: 40
    });
    if (reviewed.lobby_type !== null) query.set('lobby_type', reviewed.lobby_type);
    for (const field of ['hero_id', 'game_mode', 'lobby_type', 'start_time', 'duration', 'gold_per_min', 'last_hits', 'hero_damage', 'leaver_status']) {
      query.append('project', field);
    }
    const path = 'players/' + accountId + '/matches?' + query;
    if (!historyCache.has(path)) {
      const records = await fetchData(path, signal);
      if (!Array.isArray(records)) throw new Error('Unexpected history payload');
      if (historyCache.size >= 20) historyCache.delete(historyCache.keys().next().value);
      historyCache.set(path, validMatches(records, 40));
    }
    return historyCache.get(path);
  }

  function renderProfile() {
    if (!currentProfile) return;
    const {accountId, player, wl, matches, recentError} = currentProfile;
    const profile = player?.profile;
    const header = element('div', 'pb-person');
    const avatar = avatarSource(profile);
    if (avatar) header.append(picture(avatar, 'pb-avatar'));
    const identity = element('div', 'pb-identity');
    identity.append(element('h3', '', profile?.personaname || profile?.name || 'Игрок Dota 2'));
    const rank = numeric(player?.rank_tier);
    const medal = rank === null ? '' : medals[Math.floor(rank / 10)];
    const stars = medal && rank % 10 > 0 && rank < 80 ? ' ' + rank % 10 + '★' : '';
    const leaderboard = numeric(player?.leaderboard_rank);
    const ladder = leaderboard > 0 ? ' · #' + integer(leaderboard) : '';
    identity.append(element('p', '', ['Steam32 ' + accountId, medal ? medal + stars + ladder : ''].filter(Boolean).join(' · ')));
    header.append(identity);

    const wins = numeric(wl?.win);
    const losses = numeric(wl?.lose);
    const hasWinLoss = wins !== null && losses !== null && wins >= 0 && losses >= 0;
    const total = hasWinLoss ? wins + losses : 0;
    const mmr = numeric(player?.computed_mmr);
    const stats = element('div', 'pb-stats');
    stats.append(
      metric(total ? percentFormat.format(wins / total) : '—', 'Победы'),
      metric(hasWinLoss ? integer(total) : '—', 'Матчи в OpenDota'),
      metric(mmr > 0 ? integer(mmr) : '—', 'Оценка MMR')
    );
    summary.replaceChildren(header, stats);
    if (total || mmr > 0) {
      const explanation = [];
      if (total) explanation.push(integer(wins) + ' побед · ' + integer(losses) + ' поражений в выборке OpenDota.');
      if (mmr > 0) explanation.push('Оценка MMR рассчитана OpenDota.');
      summary.append(element('p', 'pb-caption', explanation.join(' ')));
    }
    if (!profile && !total) {
      summary.append(element('p', 'pb-caption', 'У OpenDota нет публичных данных для этого аккаунта. Проверь ID и настройку Dota 2 «Общедоступная история матчей».'));
    }
    summary.append(externalLink('https://www.opendota.com/players/' + accountId, 'Открыть профиль в OpenDota'));

    if (!matches.length) {
      matchList.replaceChildren(element('p', 'pb-caption', recentError ? apiError(recentError) : 'В OpenDota пока нет недавних матчей.'));
      return;
    }

    const latest = matchButton(matches[0]);
    latest.classList.add('pb-latest');
    matchList.replaceChildren(element('h3', '', 'Последний матч'), latest);

    const decided = matches.map(matchOutcome).filter(won => won !== null);
    if (decided.length) {
      const victories = decided.filter(Boolean).length;
      const record = integer(victories) + ' побед из ' + integer(decided.length);
      matchList.append(element('p', 'pb-caption', 'Недавние матчи · ' + record + ' · ' + percentFormat.format(victories / decided.length)));
    }

    if (matches.length > 1) {
      const previous = element('details', 'pb-recent');
      previous.open = matchList.dataset.open === 'true';
      previous.ontoggle = () => { matchList.dataset.open = String(previous.open); };
      previous.append(element('summary', '', 'Другие недавние матчи · ' + (matches.length - 1)));
      matches.slice(1).forEach(match => previous.append(matchButton(match)));
      matchList.append(previous);
    }

    renderLaneStats(matches);
  }

  function renderLaneStats(matches) {
    const lanes = new Map();
    for (const match of matches) {
      const lane = laneNames[match.lane_role];
      const result = matchOutcome(match);
      if (!lane || result === null) continue;
      const stats = lanes.get(lane) || {games: 0, wins: 0};
      stats.games++;
      if (result) stats.wins++;
      lanes.set(lane, stats);
    }
    if (!lanes.size) return;
    const wrapper = element('div', 'pb-lane');
    wrapper.append(element('h3', '', 'По линиям'), element('p', 'pb-caption', 'Только недавние матчи, где OpenDota определила линию.'));
    for (const [lane, {games, wins}] of lanes) {
      const row = element('div', 'pb-lane-row');
      row.append(element('span', '', lane), element('strong', '', wins + ' / ' + games + ' побед'));
      wrapper.append(row);
    }
    matchList.append(wrapper);
  }

  function matchButton(match) {
    const button = element('button', 'pb-match');
    button.type = 'button';
    button.dataset.matchId = String(match.match_id);
    const title = heroInfo(match.hero_id);
    if (title.key) button.append(picture(assetBase + 'heroes/' + title.key + '.png', 'pb-thumb'));
    const identity = element('span', 'pb-match-label');
    identity.append(element('strong', '', title.name));
    identity.append(element('small', '', [modeLabel(match), dateLabel(match.start_time), durationLabel(match.duration)].filter(Boolean).join(' · ')));
    const result = element('span', 'pb-match-result');
    result.append(outcomeBadge(matchOutcome(match)), element('small', '', kda(match)));
    button.append(identity, result);
    button.onclick = () => { void loadMatch(match); };
    return button;
  }

  function displayInventory(player) {
    const contents = Array.from({length: 6}, (_, slot) => numeric(player['item_' + slot]));
    if (!contents.some(value => value !== null)) return;
    const grid = element('div', 'pb-items');
    contents.forEach(id => {
      const cell = element('div', 'pb-item');
      const {name, key} = id > 0 ? itemInfo(id) : {name: 'Свободно', key: null};
      if (key) cell.append(picture(assetBase + 'items/' + key + '.png', ''));
      cell.append(element('span', '', name));
      grid.append(cell);
    });
    detail.append(element('h4', '', 'Итоговый инвентарь'), grid);
  }

  function displayBenchmarks(player) {
    const sources = [
      ['gold_per_min', 'Золото в минуту'],
      ['last_hits_per_min', 'Добивания в минуту'],
      ['hero_damage_per_min', 'Урон героям в минуту'],
      ['tower_damage', 'Урон строениям']
    ];
    const rows = sources.flatMap(([key, label]) => {
      const position = numeric(player.benchmarks?.[key]?.pct);
      return position !== null && position >= 0 && position <= 1 ? [[label, position]] : [];
    });
    if (!rows.length) return;
    detail.append(element('h4', '', 'Сравнение на этом герое'), element('p', 'pb-caption', 'Положение в выборке OpenDota для этого героя. Чем выше процентиль, тем выше показатель.'));
    for (const [label, position] of rows) {
      const row = element('div', 'pb-benchmark');
      const heading = element('div', 'pb-lane-row');
      heading.append(element('span', '', label), element('strong', '', percentFormat.format(position)));
      const progress = element('progress');
      progress.max = 1;
      progress.value = position;
      progress.setAttribute('aria-label', label);
      row.append(heading, progress);
      detail.append(row);
    }
  }

  function perMinute(match, field) {
    const duration = numeric(match.duration);
    const value = numeric(match[field]);
    return duration > 0 && value !== null ? value * 60 / duration : null;
  }

  function displayBaseline(personal, baseline) {
    const box = element('div', 'pb-baseline');
    box.id = 'profile-baseline';
    box.append(element('h4', '', 'Сравнение с твоими матчами'));
    if (baseline.records.length < baselineMin) {
      let text = 'Для сравнения нужны хотя бы 3 предыдущих матча на этом герое в том же режиме.';
      if (baseline.pending) text = 'Ищем предыдущие матчи на этом герое в том же режиме…';
      if (baseline.unavailable) text = 'OpenDota временно не отдаёт историю для сравнения.';
      box.append(element('p', 'pb-caption', text));
      detail.append(box);
      return;
    }
    const metrics = [
      ['Золото / мин', match => numeric(match.gold_per_min)],
      ['Добивания / мин', match => perMinute(match, 'last_hits')],
      ['Урон героям / мин', match => perMinute(match, 'hero_damage')]
    ];
    const table = element('table');
    const header = table.createTHead().insertRow();
    for (const label of ['Показатель', 'В матче', 'Медиана']) {
      const cell = element('th', '', label);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = table.createTBody();
    for (const [label, measure] of metrics) {
      const matchValue = measure(personal);
      const values = baseline.records.map(measure).filter(value => value !== null).sort((a, b) => a - b);
      if (matchValue === null || values.length < baselineMin) continue;
      const middle = Math.floor(values.length / 2);
      const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
      const row = body.insertRow();
      const cell = element('th', '', label);
      cell.scope = 'row';
      row.append(cell, element('td', '', integer(matchValue)), element('td', '', integer(median)));
    }
    if (!body.rows.length) {
      box.append(element('p', 'pb-caption', 'В предыдущих матчах недостаточно сопоставимых показателей.'));
    } else {
      box.append(element('p', 'pb-caption', 'Выборка: ' + baseline.records.length + ' предыдущих матчей на том же герое в том же режиме.'), table);
    }
    detail.append(box);
  }

  function renderDetail() {
    if (!currentDetail) return;
    const {match, recent, baseline} = currentDetail;
    const players = Array.isArray(match.players) ? match.players : [];
    const slot = numeric(recent.player_slot);
    const player = players.find(entry => String(entry?.account_id) === currentProfile.accountId) ||
      (slot === null ? null : players.find(entry => numeric(entry?.player_slot) === slot));
    const personal = {...recent, ...player, duration: match.duration ?? recent.duration};
    const outcome = matchOutcome({player_slot: personal.player_slot, radiant_win: match.radiant_win ?? recent.radiant_win});
    const hero = heroInfo(personal.hero_id);
    const title = element('div', 'pb-person');
    if (hero.key) title.append(picture(assetBase + 'heroes/' + hero.key + '.png', 'pb-thumb'));
    const identity = element('div', 'pb-identity');
    identity.append(element('h3', '', 'Разбор · ' + hero.name));
    identity.append(element('p', '', [modeLabel(recent), dateLabel(recent.start_time), durationLabel(match.duration ?? recent.duration)].filter(Boolean).join(' · ')));
    title.append(identity, outcomeBadge(outcome));
    detail.replaceChildren(title);

    const radiantScore = numeric(match.radiant_score);
    const direScore = numeric(match.dire_score);
    if (radiantScore !== null && direScore !== null) {
      detail.append(element('p', 'pb-score', 'Radiant ' + integer(radiantScore) + ' : ' + integer(direScore) + ' Dire'));
    }
    const personalMetrics = element('div', 'pb-stats');
    personalMetrics.append(metric(kda(personal), 'У / С / П'), metric(integer(personal.gold_per_min), 'Золото / мин'), metric(integer(personal.xp_per_min), 'Опыт / мин'));
    const extraMetrics = element('div', 'pb-stats');
    extraMetrics.append(metric(integer(personal.hero_damage), 'Урон героям'), metric(integer(personal.tower_damage), 'Урон строениям'), metric(integer(personal.last_hits), 'Добивания'));
    detail.append(personalMetrics, extraMetrics);

    const side = numeric(personal.player_slot);
    const teamKills = side === null ? null : side < 128 ? radiantScore : direScore;
    const kills = numeric(personal.kills);
    const assists = numeric(personal.assists);
    if (teamKills > 0 && kills !== null && assists !== null && kills + assists <= teamKills) {
      detail.append(element('p', 'pb-caption', 'Участие в убийствах команды · ' + percentFormat.format((kills + assists) / teamKills)));
    }
    const lane = laneNames[personal.lane_role ?? recent.lane_role];
    if (lane) detail.append(element('p', 'pb-caption', 'Линия по данным OpenDota · ' + lane));
    if (baseline) displayBaseline(personal, baseline);
    if (player) {
      displayInventory(player);
      displayBenchmarks(player);
    } else {
      detail.append(element('p', 'pb-caption', 'В ответе OpenDota нет подробной строки игрока. Показана сводка из списка матчей.'));
    }
    detail.append(externalLink('https://www.opendota.com/matches/' + recent.match_id, 'Открыть матч в OpenDota'));
  }

  async function loadMatch(recent) {
    detailRequest?.abort();
    const request = timedRequest();
    detailRequest = request;
    currentDetail = null;
    detail.hidden = false;
    detail.setAttribute('aria-busy', 'true');
    detail.replaceChildren(element('p', 'pb-caption', 'Загружаем разбор матча…'));
    detail.scrollIntoView({block: 'start'});
    const matchId = String(recent.match_id);
    try {
      let match = matchCache.get(matchId);
      if (!match) {
        match = await fetchData('matches/' + matchId, request.signal);
        if (!match || !Array.isArray(match.players)) throw new Error('Unexpected match payload');
        if (matchCache.size >= 20) matchCache.delete(matchCache.keys().next().value);
        matchCache.set(matchId, match);
      }
      if (request !== detailRequest) return;
      const reviewed = {
        ...recent,
        hero_id: numeric(recent.hero_id),
        game_mode: numeric(match.game_mode ?? recent.game_mode),
        lobby_type: numeric(match.lobby_type ?? recent.lobby_type)
      };
      const usable = reviewed.hero_id > 0 && reviewed.game_mode > 0;
      const baseline = usable ? {records: earlierMatches(currentProfile.matches, reviewed), pending: false} : null;
      if (baseline) baseline.pending = baseline.records.length < baselineMin;
      currentDetail = {match, recent, baseline};
      renderDetail();
      detail.removeAttribute('aria-busy');
      if (baseline?.pending) {
        try {
          const older = await matchedHistory(currentProfile.accountId, reviewed, request.signal);
          if (request !== detailRequest) return;
          baseline.records = earlierMatches([...older, ...currentProfile.matches], reviewed);
        } catch {
          baseline.unavailable = true;
        }
        if (request !== detailRequest) return;
        baseline.pending = false;
        renderDetail();
      }
    } catch (error) {
      if (request !== detailRequest) return;
      detail.replaceChildren(element('p', 'pb-caption', apiError({reason: error})));
      const retry = element('button', 'pb-retry', 'Повторить');
      retry.type = 'button';
      retry.onclick = () => { void loadMatch(recent); };
      detail.append(retry);
    } finally {
      request.done();
      if (request === detailRequest) detail.removeAttribute('aria-busy');
    }
  }

  async function submitProfile(event) {
    event.preventDefault();
    const accountId = parseAccountId(input.value);
    if (!accountId) {
      status.textContent = 'Введи Steam32, Steam64 или ссылку Steam на числовой профиль.';
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    input.removeAttribute('aria-invalid');
    profileRequest?.abort();
    detailRequest?.abort();
    detailRequest = null;
    const request = timedRequest();
    profileRequest = request;
    currentProfile = null;
    currentDetail = null;
    summary.replaceChildren();
    matchList.replaceChildren();
    delete matchList.dataset.open;
    detail.replaceChildren();
    detail.removeAttribute('aria-busy');
    detail.hidden = true;
    status.textContent = 'Загружаем профиль и матчи…';
    const path = 'players/' + accountId;
    const [playerResult, wlResult, recentResult] = await Promise.allSettled([
      fetchData(path, request.signal),
      fetchData(path + '/wl', request.signal),
      fetchData(path + '/recentMatches', request.signal)
    ]);
    request.done();
    if (request !== profileRequest) return;
    if ([playerResult, wlResult, recentResult].every(result => result.status === 'rejected')) {
      status.textContent = apiError(playerResult);
      return;
    }

    currentProfile = {
      accountId,
      player: resultValue(playerResult, null),
      wl: resultValue(wlResult, null),
      matches: validMatches(resultValue(recentResult, [])),
      recentError: recentResult.status === 'rejected' ? recentResult : null
    };
    status.textContent = [playerResult, wlResult, recentResult].some(result => result.status === 'rejected')
      ? 'Часть данных не загрузилась. Повтори поиск, чтобы обновить профиль.'
      : '';
    if (currentProfile.player?.profile || currentProfile.matches.length || currentProfile.wl?.win || currentProfile.wl?.lose) {
      try { localStorage.setItem(storageKey, accountId); } catch {}
    }
    renderProfile();
  }

  const style = element('style', '', `
    #profile-root {min-width:0}
    #profile-root .pb-form {display:grid;gap:8px;margin:12px 0}
    #profile-root .pb-form label {font-size:.86rem;color:#d7cced}
    #profile-root .pb-form input, #profile-root .pb-form button {margin:0}
    #profile-root input[aria-invalid=true] {outline:1px solid #fa9caf}
    #profile-root .pb-status:empty, #profile-root .pb-summary:empty {display:none}
    #profile-root .pb-status, #profile-root .pb-caption {font-size:.82rem;line-height:1.45}
    #profile-root .pb-person {display:flex;align-items:center;gap:10px;min-width:0}
    #profile-root .pb-person h3, #profile-root .pb-identity p {margin:0}
    #profile-root .pb-identity {flex:1;min-width:0;overflow-wrap:anywhere}
    #profile-root .pb-identity p {font-size:.8rem;margin-top:4px}
    #profile-root .pb-avatar {width:48px;height:48px;border-radius:12px;object-fit:cover}
    #profile-root .pb-summary, #profile-root .pb-detail {padding:12px;border:1px solid #9d7bfa44;border-radius:16px;background:#1c1727;margin:14px 0}
    #profile-root .pb-detail {scroll-margin-top:16px}
    #profile-root .pb-stats, #profile-root .pb-items {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:12px 0}
    #profile-root .pb-metric, #profile-root .pb-item {background:#ffffff0b;border-radius:9px;min-width:0;padding:7px}
    #profile-root .pb-metric strong, #profile-root .pb-metric span {display:block;overflow-wrap:anywhere}
    #profile-root .pb-metric strong {font-size:clamp(.85rem,3.4vw,1.12rem)}
    #profile-root .pb-metric span, #profile-root .pb-item span {font-size:.72rem;color:#d7cced}
    #profile-root .pb-item img {width:100%;margin-bottom:3px;display:block;border-radius:4px}
    #profile-root .pb-item {overflow-wrap:anywhere}
    #profile-root a.pb-external {font-size:.82rem;color:#dbc7ff;text-underline-offset:3px;display:inline-block;margin-top:4px}
    #profile-root .pb-match {display:flex;align-items:center;gap:8px;text-align:left;background:#ffffff0b;border:1px solid #ffffff19;color:#f5efff;font-weight:400;padding:8px}
    #profile-root .pb-match.pb-latest {background:#2c2040;border-color:#a17dff65}
    #profile-root .pb-thumb {width:54px;aspect-ratio:16/9;object-fit:cover;border-radius:6px;flex:none}
    #profile-root .pb-match-label {flex:1;min-width:0;overflow-wrap:anywhere}
    #profile-root .pb-match-label strong {font-size:.91rem}
    #profile-root .pb-match small {display:block;font-size:.72rem;color:#d7cced}
    #profile-root .pb-match-result {text-align:right;font-size:.78rem;flex:none}
    #profile-root .pb-outcome {display:block;font-size:.78rem;color:#e0d5ec;line-height:1.35}
    #profile-root .pb-outcome.pb-win {color:#a5efc8}
    #profile-root .pb-outcome.pb-loss {color:#ff9ead}
    #profile-root .pb-recent {border:1px solid #ffffff24;border-radius:12px;padding:8px;margin:10px 0}
    #profile-root .pb-recent summary {cursor:pointer;padding:4px;color:#e2d5ff;font-size:.88rem}
    #profile-root .pb-lane-row {display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:.8rem;margin:7px 0}
    #profile-root .pb-benchmark progress {width:100%;height:9px;accent-color:#ab80fa}
    #profile-root .pb-baseline table {border-collapse:collapse;width:100%;font-size:.78rem}
    #profile-root .pb-baseline th, #profile-root .pb-baseline td {padding:7px 3px;border-bottom:1px solid #ffffff17;text-align:right}
    #profile-root .pb-baseline th:first-child {text-align:left;font-weight:500}
    #profile-root .pb-score {font-weight:600}
  `);

  const form = element('form', 'pb-form');
  form.id = 'profile-form';
  const label = element('label', '', 'Steam32, Steam64 или числовая ссылка на Steam');
  label.htmlFor = 'profile-input';
  const input = element('input');
  input.id = 'profile-input';
  input.name = 'steam-id';
  input.type = 'text';
  input.autocomplete = 'off';
  input.autocapitalize = 'none';
  input.spellcheck = false;
  input.placeholder = 'Например, 70388657';
  input.setAttribute('aria-describedby', 'profile-status');
  try { input.value = localStorage.getItem(storageKey) || ''; } catch {}
  const submit = element('button', '', 'Найти профиль');
  submit.type = 'submit';
  form.append(label, input, submit);
  form.onsubmit = submitProfile;

  const status = element('p', 'pb-status');
  status.id = 'profile-status';
  status.setAttribute('role', 'status');
  const summary = element('div', 'pb-summary');
  summary.id = 'profile-summary';
  const matchList = element('div');
  matchList.id = 'profile-matches';
  const detail = element('div', 'pb-detail');
  detail.id = 'profile-detail';
  detail.hidden = true;
  detail.setAttribute('aria-live', 'polite');

  root.append(style, form, status, summary, matchList, detail);
  if (typeof catalogs !== 'undefined') {
    void catalogs.then(() => {
      if (currentProfile) renderProfile();
      if (currentDetail) renderDetail();
    }).catch(() => {});
  }
})();
