(() => {
  'use strict';

  const root = document.getElementById('training-root');
  const dailyRoot = document.getElementById('daily-root');
  if (!root || !dailyRoot) return;

  const storageKey = '.build-training-v1';
  const roundSize = 5;
  const recipeSeconds = 60;
  const modes = {
    recipe: {name: 'Рецепты', info: 'Собери пять предметов за 60 секунд.', goal: 3, xp: 35, objective: 'Собери 3 рецепта'},
    lore: {name: 'Истории героев', info: 'Узнай героя по эпизоду из его биографии.', goal: 3, xp: 25, objective: 'Ответь на 3 вопроса об историях героев'},
    sound: {name: 'Аудиозагадки', info: 'Узнай героя по звуковой зарисовке.', goal: 2, xp: 25, objective: 'Разгадай 2 аудиозагадки'}
  };
  const modeIds = Object.keys(modes);
  const fallbackItems = {
    bracer: ['Bracer', ['circlet', 'gauntlets', 'recipe']],
    wraith_band: ['Wraith Band', ['circlet', 'slippers', 'recipe']],
    null_talisman: ['Null Talisman', ['circlet', 'mantle', 'recipe']],
    blade_mail: ['Blade Mail', ['broadsword', 'splintmail', 'recipe']],
    force_staff: ['Force Staff', ['staff_of_wizardry', 'fluffy_hat', 'recipe']],
    sange_and_yasha: ['Sange and Yasha', ['sange', 'yasha']],
    greater_crit: ['Daedalus', ['lesser_crit', 'demon_edge', 'recipe']],
    black_king_bar: ['Black King Bar', ['mithril_hammer', 'ogre_axe', 'recipe']],
    manta: ['Manta Style', ['yasha', 'diadem', 'recipe']],
    nullifier: ['Nullifier', ['relic', 'splintmail']],
    hurricane_pike: ['Hurricane Pike', ['force_staff', 'dragon_lance', 'recipe']],
    mjollnir: ['Mjollnir', ['maelstrom', 'hyperstone', 'recipe']],
    circlet: ['Circlet'], gauntlets: ['Gauntlets of Strength'], slippers: ['Slippers of Agility'],
    mantle: ['Mantle of Intelligence'], broadsword: ['Broadsword'], splintmail: ['Splintmail'],
    staff_of_wizardry: ['Staff of Wizardry'], fluffy_hat: ['Fluffy Hat'], sange: ['Sange'], yasha: ['Yasha'],
    lesser_crit: ['Crystalys'], demon_edge: ['Demon Edge'], mithril_hammer: ['Mithril Hammer'],
    ogre_axe: ['Ogre Axe'], diadem: ['Diadem'], relic: ['Sacred Relic'], dragon_lance: ['Dragon Lance'],
    maelstrom: ['Maelstrom'], hyperstone: ['Hyperstone'], recipe: ['Свиток рецепта']
  };
  const recipeKeys = Object.keys(fallbackItems).filter(key => fallbackItems[key][1]);
  const lore = [
    ['Juggernaut', 'Этот мечник носит маску и хранит традицию воинов исчезнувшего острова. Кто он?',
      'Юрнеро пережил гибель Острова Масок и сохранил боевое искусство своего народа.', ['Anti-Mage', 'Phantom Assassin', 'Wraith King']],
    ['Axe', 'Какой герой пробился к командованию в армии Красного тумана?',
      'Могул Хан стал генералом Красного тумана и остался единственным бойцом своей армии.', ['Legion Commander', 'Centaur Warrunner', 'Sven']],
    ['Crystal Maiden', 'Кому пришлось покинуть дом, чтобы научиться управлять холодом, который замораживал всё вокруг?',
      'Рилай обучалась у ледяного мага в царстве Айсрак.', ['Lina', 'Drow Ranger', 'Winter Wyvern']],
    ['Lina', 'Чью огненную магию в детстве постоянно сталкивали с магией льда её младшей сестры?',
      'Лина и Рилай выросли вместе, но их магия проявлялась по-разному.', ['Crystal Maiden', 'Phoenix', 'Snapfire']],
    ['Pudge', 'Кто работал на Полях Вечной Бойни, разбирая тела павших?',
      'Мясник Пудж собирал останки на поле, где раз за разом падали воины.', ['Lifestealer', 'Necrophos', 'Undying']],
    ['Windranger', 'Какую лучницу, осиротевшую после бури, спас сам ветер?',
      'Лиралей осталась одна после ночной бури. Ветер перенёс младенца в безопасное место.', ['Drow Ranger', 'Mirana', 'Hoodwink']],
    ['Invoker', 'Какой маг сохранил множество заклинаний, полагаясь на память и собственное мастерство?',
      'Инвокер довёл искусство запоминания заклинаний до уровня, которого почти никто из магов не достиг.', ['Rubick', 'Oracle', 'Keeper of the Light']],
    ['Kunkka', 'Какой адмирал отправился в последний бой против флота демонов у Катаракты?',
      'Кункка командовал флотом Кладда и столкнулся с морскими демонами.', ['Tidehunter', 'Slardar', 'Slark']],
    ['Rubick', 'Кто заставил атаковавших его магов поверить, что они поражают друг друга собственными заклинаниями?',
      'Рубик воспроизводил заклинания нападавших и обращал их против других магов.', ['Invoker', 'Silencer', 'Skywrath Mage']],
    ['Clockwerk', 'Кто построил механические доспехи, чтобы воевать после гибели родной деревни?',
      'Ратлтрап применил навыки ремесленника и превратил доспехи в боевую машину.', ['Timbersaw', 'Tinker', 'Gyrocopter']]
  ];
  const sound = [
    ['Axe', 'Три тяжёлых металлических взмаха.', 'Резкие металлические удары изображают взмахи боевого топора.', ['Juggernaut', 'Sniper', 'Zeus'], 'cleave'],
    ['Crystal Maiden', 'Хруст льда, затем тихий звон кристаллов.', 'Высокий перезвон изображает появление ледяных кристаллов.', ['Lina', 'Pudge', 'Axe'], 'frost'],
    ['Zeus', 'Два разряда, за которыми прокатывается гром.', 'Низкий гул после разрядов изображает удар грома.', ['Storm Spirit', 'Drow Ranger', 'Crystal Maiden'], 'thunder'],
    ['Pudge', 'Длинная цепь дребезжит, затем цепляется за цель.', 'Дребезг цепи и глухой удар изображают бросок крюка.', ['Axe', 'Lina', 'Sniper'], 'hook'],
    ['Sniper', 'Один громкий выстрел и далёкое эхо.', 'Одиночный выстрел изображает попадание с дальней дистанции.', ['Drow Ranger', 'Windranger', 'Crystal Maiden'], 'shot'],
    ['Storm Spirit', 'Воздух гудит, электрические всплески быстро меняют высоту.', 'Скачки электрического гула изображают стремительное перемещение.', ['Zeus', 'Pudge', 'Juggernaut'], 'surge'],
    ['Juggernaut', 'Серия быстрых свистящих взмахов вокруг одной точки.', 'Быстрые взмахи изображают вращение мечника.', ['Axe', 'Crystal Maiden', 'Sniper'], 'spin'],
    ['Drow Ranger', 'Тетива щёлкает, стрела оставляет ледяной шлейф.', 'Щелчок тетивы и ледяной звон изображают морозную стрелу.', ['Windranger', 'Sniper', 'Juggernaut'], 'bow']
  ];

  const catalog = typeof itemInfo === 'undefined' ? new Map() : itemInfo;
  let mode = 'recipe';
  let round;
  let clock;
  let soundContext;
  let playingUntil = 0;
  let soundVersion = 0;
  let memory;
  let storageFailed = false;
  let renderedDate;

  function dateKey(offset = 0) {
    const now = new Date();
    now.setDate(now.getDate() + offset);
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map(part => String(part).padStart(2, '0')).join('-');
  }

  function counters() {
    return Object.fromEntries(modeIds.map(id => [id, 0]));
  }

  function getProgress() {
    let previous = memory;
    try {
      const stored = localStorage.getItem(storageKey);
      if (!storageFailed && stored) previous = JSON.parse(stored);
    } catch {
      storageFailed = true;
    }
    const today = dateKey();
    const progress = {
      date: today,
      daily: counters(),
      best: counters(),
      xp: Number.isSafeInteger(previous?.xp) && previous.xp >= 0 ? previous.xp : 0,
      streak: Number.isSafeInteger(previous?.streak) && previous.streak > 0 ? previous.streak : 0,
      lastComplete: typeof previous?.lastComplete === 'string' ? previous.lastComplete : null
    };
    for (const id of modeIds) {
      const best = previous?.best?.[id];
      if (Number.isInteger(best)) progress.best[id] = Math.min(roundSize, Math.max(0, best));
      const count = previous?.daily?.[id];
      if (previous?.date === today && Number.isInteger(count)) {
        progress.daily[id] = Math.min(modes[id].goal, Math.max(0, count));
      }
    }
    return progress;
  }

  function saveProgress(progress) {
    memory = progress;
    try {
      localStorage.setItem(storageKey, JSON.stringify(progress));
      storageFailed = false;
    } catch {
      storageFailed = true;
    }
    renderDaily();
  }

  function recordCorrect(id) {
    const progress = getProgress();
    const {goal, xp} = modes[id];
    if (progress.daily[id] < goal) {
      progress.daily[id]++;
      if (progress.daily[id] === goal) progress.xp += xp;
    }
    if (modeIds.every(key => progress.daily[key] >= modes[key].goal) && progress.lastComplete !== progress.date) {
      progress.streak = progress.lastComplete === dateKey(-1) ? progress.streak + 1 : 1;
      progress.lastComplete = progress.date;
    }
    saveProgress(progress);
  }

  function button(label, action, className = 'secondary') {
    const node = el('button', className, label);
    node.type = 'button';
    if (action) node.dataset.trainingAction = action;
    return node;
  }

  function renderDaily() {
    const progress = getProgress();
    renderedDate = progress.date;
    const level = Math.floor(progress.xp / 100) + 1;
    const streak = [progress.date, dateKey(-1)].includes(progress.lastComplete) ? progress.streak : 0;
    const summary = el('p', 'training-summary', 'Уровень ' + level + ' · ' + progress.xp + ' XP · Серия ' + streak);
    dailyRoot.replaceChildren(summary);
    const tasks = el('div', 'training-tasks');
    for (const [id, details] of Object.entries(modes)) {
      const count = progress.daily[id];
      const done = count >= details.goal;
      const task = el('article', 'training-card');
      const heading = el('h3', '', details.objective);
      const status = el('p', 'training-daily-status', done ? 'Выполнено · +' + details.xp + ' XP' :
        count + '/' + details.goal + ' · ' + details.xp + ' XP за выполнение');
      const bar = el('progress');
      bar.value = count;
      bar.max = details.goal;
      bar.setAttribute('aria-label', details.objective);
      const launch = button('Открыть тренировку', 'daily');
      launch.dataset.trainingMode = id;
      launch.onclick = () => {
        showPage('training');
        selectMode(id);
      };
      task.append(heading, status, bar, launch);
      tasks.append(task);
    }
    dailyRoot.append(tasks);
    if (storageFailed) dailyRoot.append(el('p', '', 'Прогресс хранится до закрытия приложения.'));
  }

  function shuffled(values) {
    const copy = [...values];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getRecipes() {
    return recipeKeys.flatMap(key => {
      const live = catalog.get(key);
      const parts = live ? live.components : fallbackItems[key][1];
      if (!Array.isArray(parts) || !parts.length || new Set(parts).size !== parts.length ||
          parts.some(part => !catalog.get(part)?.dname && !fallbackItems[part])) return [];
      const hasScroll = live && Number(catalog.get('recipe_' + key)?.cost) > 0;
      const correct = hasScroll ? [...parts, 'recipe'] : parts;
      return [{answer: key, correct, prompt: 'Из чего собирается ' + itemLabel(key) + '?'}];
    });
  }

  function itemLabel(key) {
    return catalog.get(key)?.dname || fallbackItems[key]?.[0] || key;
  }

  function addItemIcon(parent, key, label = '') {
    img(parent, CDN + 'items/' + encodeURIComponent(key) + '.png', label, 'training-item-image');
  }

  function questions(id) {
    if (id === 'recipe') {
      const recipes = getRecipes();
      const allParts = [...new Set(recipes.flatMap(question => question.correct))];
      return shuffled(recipes).slice(0, roundSize).map(question => {
        const candidates = shuffled(allParts.filter(part => !question.correct.includes(part) && part !== question.answer && part !== 'recipe'));
        const decoys = new Set(candidates.slice(0, 6 - question.correct.length));
        if (!question.correct.includes('recipe') && decoys.size) {
          decoys.delete(decoys.values().next().value);
          decoys.add('recipe');
        }
        return {...question, choices: shuffled([...question.correct, ...decoys])};
      });
    }
    const pool = id === 'lore' ? lore : sound;
    return shuffled(pool).slice(0, roundSize).map(([answer, prompt, explanation, alternatives, cue]) => ({
      answer, prompt, explanation, choices: shuffled([answer, ...alternatives]), cue
    }));
  }

  function stopAudio() {
    soundVersion++;
    playingUntil = 0;
    if (soundContext && soundContext.state !== 'closed') {
      soundContext.close().catch(() => {});
    }
    soundContext = undefined;
  }

  function selectMode(id) {
    if (round && !round.result && round.id !== id) finishRound();
    mode = id;
    renderTraining(true);
  }

  function startRound() {
    clearInterval(clock);
    stopAudio();
    round = {
      id: mode, questions: questions(mode), position: 0, score: 0, answered: 0, result: false,
      selected: new Set(), feedback: null, heard: false, hint: false,
      deadline: mode === 'recipe' ? Date.now() + recipeSeconds * 1000 : null
    };
    if (!round.questions.length) {
      round = undefined;
      renderTraining();
      root.append(el('p', '', 'Справочник рецептов временно недоступен.'));
      return;
    }
    renderTraining(true);
    if (round.deadline) clock = setInterval(updateClock, 200);
  }

  function timeRemaining() {
    return Math.max(0, Math.ceil((round.deadline - Date.now()) / 1000));
  }

  function updateClock() {
    if (!round?.deadline || round.result) return;
    const seconds = timeRemaining();
    if (!seconds) {
      finishRound(true);
      return;
    }
    const timer = root.querySelector('[data-training-timer]');
    if (timer) timer.textContent = seconds + ' с';
  }

  function finishRound(expired = false) {
    clearInterval(clock);
    stopAudio();
    if (!round || round.result) return;
    round.result = true;
    round.expired = expired;
    const progress = getProgress();
    if (round.score > progress.best[round.id]) {
      progress.best[round.id] = round.score;
      saveProgress(progress);
    }
    renderTraining(true);
  }

  function submit(answer) {
    if (!round || round.result || round.feedback !== null) return;
    if (round.deadline && !timeRemaining()) {
      finishRound(true);
      return;
    }
    const question = round.questions[round.position];
    const correct = round.id === 'recipe' ?
      round.selected.size === question.correct.length && question.correct.every(part => round.selected.has(part)) :
      answer === question.answer;
    round.feedback = {correct, answer};
    round.answered++;
    if (correct) {
      round.score++;
      recordCorrect(round.id);
    }
    stopAudio();
    renderTraining(true);
  }

  function next() {
    if (!round?.feedback || round.result) return;
    if (round.position + 1 >= round.questions.length) {
      finishRound();
      return;
    }
    round.position++;
    round.selected.clear();
    round.feedback = null;
    round.heard = false;
    round.hint = false;
    renderTraining(true);
  }

  function noise(context, time, duration, gain, filter, frequency) {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 29;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 2147483648 - 1) * (1 - i / data.length) ** 2;
    }
    const source = context.createBufferSource();
    const toneFilter = context.createBiquadFilter();
    const volume = context.createGain();
    source.buffer = buffer;
    toneFilter.type = filter;
    toneFilter.frequency.value = frequency;
    volume.gain.value = gain;
    source.connect(toneFilter).connect(volume).connect(context.destination);
    source.start(time);
  }

  function tone(context, time, duration, start, end, volume, type = 'sine') {
    const wave = context.createOscillator();
    const gain = context.createGain();
    wave.type = type;
    wave.frequency.setValueAtTime(start, time);
    wave.frequency.exponentialRampToValueAtTime(end, time + duration);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    wave.connect(gain).connect(context.destination);
    wave.start(time);
    wave.stop(time + duration + 0.01);
  }

  const cues = {
    cleave(context, time) {
      for (const offset of [0, 0.23, 0.52]) {
        noise(context, time + offset, 0.16, 0.35, 'bandpass', 850);
        tone(context, time + offset, 0.27, 210, 80, 0.12, 'triangle');
      }
    },
    frost(context, time) {
      for (const [index, frequency] of [790, 1319, 1109, 1760, 1480].entries()) {
        tone(context, time + index * 0.13, 0.27, frequency, frequency * 0.99, 0.12);
      }
      noise(context, time, 0.46, 0.07, 'highpass', 3000);
    },
    thunder(context, time) {
      for (const offset of [0, 0.24]) noise(context, time + offset, 0.15, 0.32, 'highpass', 1400);
      noise(context, time + 0.25, 0.95, 0.55, 'lowpass', 210);
      tone(context, time + 0.3, 0.85, 120, 38, 0.34, 'triangle');
    },
    hook(context, time) {
      for (const offset of [0, 0.095, 0.2, 0.31, 0.42, 0.57]) {
        noise(context, time + offset, 0.09, 0.24, 'bandpass', 2500);
        tone(context, time + offset, 0.09, 610, 510, 0.08, 'triangle');
      }
      tone(context, time + 0.7, 0.3, 145, 48, 0.31, 'triangle');
    },
    shot(context, time) {
      noise(context, time, 0.14, 0.7, 'lowpass', 4400);
      tone(context, time, 0.14, 200, 44, 0.3, 'triangle');
      for (const [i, offset] of [0.25, 0.46, 0.64].entries()) {
        noise(context, time + offset, 0.16, 0.22 / (i + 1), 'lowpass', 1000);
      }
    },
    surge(context, time) {
      for (const [i, offset] of [0, 0.19, 0.41].entries()) {
        tone(context, time + offset, 0.28, 90 + i * 50, 590 + i * 140, 0.095, 'sawtooth');
        noise(context, time + offset, 0.2, 0.12, 'highpass', 2200);
      }
    },
    spin(context, time) {
      for (const [index, offset] of [0, 0.17, 0.34, 0.51, 0.68].entries()) {
        noise(context, time + offset, 0.16, 0.31, 'bandpass', 1300 + 260 * index);
        tone(context, time + offset, 0.13, 800 + 40 * index, 310, 0.07);
      }
    },
    bow(context, time) {
      tone(context, time, 0.18, 190, 72, 0.24, 'triangle');
      noise(context, time + 0.09, 0.28, 0.18, 'bandpass', 1850);
      for (const [index, frequency] of [1510, 1190, 910].entries()) {
        tone(context, time + 0.34 + index * 0.09, 0.28, frequency, frequency * 0.96, 0.1);
      }
    }
  };

  function enableAudioAnswers() {
    for (const choice of root.querySelectorAll('[data-training-answer]')) choice.disabled = false;
  }

  async function playCue(question, feedback) {
    if (Date.now() < playingUntil) return;
    const version = ++soundVersion;
    playingUntil = Date.now() + 1300;
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) throw new Error('Web Audio unavailable');
      soundContext ??= new Context();
      if (soundContext.state !== 'running') await soundContext.resume();
      if (version !== soundVersion) return;
      cues[question.cue](soundContext, soundContext.currentTime + 0.035);
      feedback.textContent = 'Слушай звуковую подсказку.';
      round.heard = true;
      enableAudioAnswers();
    } catch {
      if (version !== soundVersion) return;
      round.hint = true;
      feedback.textContent = question.prompt;
      enableAudioAnswers();
    }
  }

  function renderQuestion(frame) {
    const question = round.questions[round.position];
    const meta = el('div', 'training-round-meta');
    meta.append(el('span', '', 'Задание ' + (round.position + 1) + '/' + round.questions.length));
    if (round.deadline) {
      const timer = el('strong', 'training-timer', timeRemaining() + ' с');
      timer.dataset.trainingTimer = 'true';
      meta.append(timer);
    }
    frame.append(meta);
    const heading = el('h3', '', round.id === 'sound' ? 'Чьё это действие?' : question.prompt);
    heading.tabIndex = -1;
    heading.dataset.trainingFocus = 'true';
    frame.append(heading);
    if (round.id === 'recipe') {
      addItemIcon(frame, question.answer);
      frame.append(el('p', '', 'Выбери нужные компоненты и свиток рецепта, если он нужен.'));
    }
    if (round.id === 'sound' && !round.feedback) {
      const play = button('Воспроизвести звук', 'play', '');
      const hint = button('Текстовая подсказка', 'hint');
      const audioStatus = el('p', 'training-audio-status', round.hint ? question.prompt : 'Оригинальная звуковая зарисовка по мотивам способностей.');
      audioStatus.setAttribute('aria-live', 'polite');
      play.onclick = () => playCue(question, audioStatus);
      hint.onclick = () => {
        round.hint = true;
        audioStatus.textContent = question.prompt;
        enableAudioAnswers();
      };
      frame.append(play, hint, audioStatus);
    }
    const choices = el('div', 'training-choices');
    const check = button('Проверить', 'check', '');
    for (const answer of question.choices) {
      const isRecipe = round.id === 'recipe';
      const correct = isRecipe ? question.correct.includes(answer) : question.answer === answer;
      const selected = isRecipe ? round.selected.has(answer) : round.feedback?.answer === answer;
      const choice = button(isRecipe ? itemLabel(answer) : answer, null);
      choice.dataset.trainingAnswer = answer;
      if (isRecipe) {
        const label = choice.textContent;
        choice.replaceChildren();
        addItemIcon(choice, answer);
        choice.append(el('span', '', label));
        choice.setAttribute('aria-pressed', String(selected));
      }
      if (round.feedback) {
        choice.disabled = true;
        choice.dataset.choiceResult = correct ? 'correct' : selected ? 'wrong' : 'neutral';
      } else if (isRecipe) {
        choice.onclick = () => {
          if (round.selected.has(answer)) round.selected.delete(answer);
          else round.selected.add(answer);
          choice.setAttribute('aria-pressed', String(round.selected.has(answer)));
          check.disabled = !round.selected.size;
        };
      } else {
        choice.disabled = round.id === 'sound' && !(round.heard || round.hint);
        choice.onclick = () => submit(answer);
      }
      choices.append(choice);
    }
    frame.append(choices);
    if (round.feedback) {
      const correctAnswer = round.id === 'recipe' ? question.correct.map(itemLabel).join(', ') :
        question.answer + '. ' + question.explanation;
      const text = (round.feedback.correct ? 'Верно. ' : 'Правильный ответ — ') + correctAnswer;
      const feedback = el('p', 'training-feedback', text);
      feedback.setAttribute('role', 'status');
      const advance = button(round.position + 1 === round.questions.length ? 'Показать результат' : 'Следующее задание', 'next', '');
      delete heading.dataset.trainingFocus;
      advance.dataset.trainingFocus = 'true';
      advance.onclick = next;
      frame.append(feedback, advance);
    } else if (round.id === 'recipe') {
      check.disabled = !round.selected.size;
      check.onclick = () => submit();
      frame.append(check);
    }
    const finish = button('Завершить раунд', 'finish');
    finish.onclick = () => finishRound();
    frame.append(finish);
  }

  function renderTraining(focus = false) {
    const selector = el('div', 'training-modes');
    selector.setAttribute('role', 'group');
    selector.setAttribute('aria-label', 'Упражнения');
    for (const [id, details] of Object.entries(modes)) {
      const tile = button(details.name, null);
      tile.dataset.trainingMode = id;
      tile.setAttribute('aria-pressed', String(id === mode));
      tile.onclick = () => selectMode(id);
      selector.append(tile);
    }

    const frame = el('div', 'training-card training-frame');
    root.replaceChildren(selector, frame);
    if (round?.id === mode && !round.result) {
      renderQuestion(frame);
    } else {
      const details = modes[mode];
      const best = getProgress().best[mode];
      const heading = el('h3', '', details.name);
      heading.tabIndex = -1;
      heading.dataset.trainingFocus = 'true';
      frame.append(heading);
      if (round?.id === mode && round.result) {
        frame.append(el('p', 'training-summary', 'Верно ' + round.score + '/' + round.questions.length +
          ' · Отвечено ' + round.answered));
        if (round.expired) frame.append(el('p', '', 'Время вышло.'));
      } else {
        frame.append(el('p', '', details.info));
      }
      frame.append(el('p', '', 'Лучший результат ' + best + '/' + roundSize));
      const start = button(round?.id === mode ? 'Сыграть ещё' : 'Начать', 'start', '');
      start.onclick = startRound;
      frame.append(start);
    }
    if (focus && !root.closest('[hidden]')) root.querySelector('[data-training-focus]')?.focus({preventScroll: true});
  }

  renderTraining();
  renderDaily();


  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAudio();
    else {
      if (renderedDate !== dateKey()) renderDaily();
      updateClock();
    }
  });
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) renderDaily();
  });
  const dailyPage = dailyRoot.closest('section');
  const trainingPage = root.closest('section');
  const watchPage = new MutationObserver(records => {
    for (const {target} of records) {
      if (target === trainingPage && target.hidden) stopAudio();
      if (target === dailyPage && !target.hidden && renderedDate !== dateKey()) renderDaily();
    }
  });
  for (const page of [dailyPage, trainingPage].filter(Boolean)) {
    watchPage.observe(page, {attributes: true, attributeFilter: ['hidden']});
  }
})();
