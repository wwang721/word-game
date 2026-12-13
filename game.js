// 同屏和局域网共用的规则。所有座次从 0 开始，0 号是房主。
const Game = (() => {
  const deck = typeof module === 'undefined' ? WordDeck : require('./words.js');
  const MAX_PLAYERS = 6;
  const ENDLESS = 0; // 轮数通过 JSON 同步和保存，用 0 表示不限轮数。
  const roundOptions = [1, 3, 5, ENDLESS];
  const han = /^[\u3400-\u4dbf\u4e00-\u9fff]$/u;
  function check(ok, message) {
    if (!ok) throw new Error(message);
  }
  function nameOf(name) {
    check(typeof name === 'string' && /^[^\x00-\x1f\x7f]{1,10}$/u.test(name.trim()), '昵称请填 1–10 个字');
    return name.trim();
  }
  function create(name, rounds) {
    check(roundOptions.includes(rounds), '轮数无效');
    return { rounds, round: 0, phase: 'lobby', players: [{name: nameOf(name), score: 0}], used: [], rev: 1 };
  }
  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }
  function deal(s) {
    // 每轮用过的底字只记到本副牌抽完。换牌时避开上一轮，分数和轮次照常累计。
    const used = new Set(s.used);
    let options = deck.filter(row => !used.has(row[0]));
    if (!options.length) {
      s.used = [];
      options = deck.filter(row => row[0] !== s.base);
    }
    const [base, ...words] = options[Math.floor(Math.random() * options.length)].split(' ');
    s.used.push(base);
    Object.assign(s, {round: s.round + 1, phase: 'clue', base, clues: {}, guesses: {},
      words: shuffle(words).slice(0, Math.max(4, s.players.length))});
  }
  function isFinal(s) {
    return s.rounds === ENDLESS ? !!s.finished : s.round >= s.rounds;
  }
  function charAt(s, i) { return s.words[i].replace(s.base, ''); }
  function score(s) {
    const gains = s.players.map(() => 0);
    for (const [i, {a}] of Object.entries(s.guesses)) {
      for (const [k, answer] of Object.entries(a)) {
        if (answer !== (k === 'base' ? s.base : charAt(s, k))) continue;
        gains[i] += k === 'base' ? 3 : 1;
        if (k !== 'base') gains[k]++;
      }
    }
    s.players.forEach((p, i) => p.score += gains[i]);
    Object.assign(s, {gains, phase: 'result'});
  }
  // 对局内动作带轮次，拒绝迟到的提交。每次生成新状态供调用方原子替换。
  function move(state, i, action, data = {}) {
    const s = structuredClone(state);
    const n = s.players.length;
    if (action === 'join') {
      check(s.phase === 'lobby', '游戏已经开始');
      check(n < MAX_PLAYERS, '房间已满');
      const name = nameOf(data.name);
      check(!s.players.some(p => p.name === name), '这个昵称已经有人用了');
      s.players.push({name, score: 0});
    } else {
      check(Number.isInteger(i) && s.players[i], '你不在房间中');
      if (action === 'leave' || action === 'reset') {
        if (action === 'reset') check(i === 0, '请由房主操作');
        if (action === 'leave') s.players.splice(i, 1);
        return {rev: s.rev + 1, rounds: s.rounds, round: 0, phase: 'lobby', used: [],
          players: s.players.map(p => ({name: p.name, score: 0}))};
      }
      check(data.round === s.round, '轮次已更新，请刷新');
      if (action === 'start' || action === 'next') {
        check(i === 0, '请由房主操作');
        check(n >= 2, '至少需要两位玩家');
        check(action === 'start' ? s.phase === 'lobby' : s.phase === 'result' && !isFinal(s), '当前不能发牌');
        deal(s);
      } else if (action === 'finish') {
        check(i === 0, '请由房主操作');
        check(s.rounds === ENDLESS && s.phase === 'result' && !isFinal(s), '当前不能结算');
        s.finished = true;
      } else if (action === 'clue') {
        check(s.phase === 'clue' && !s.clues[i], '不能重复提交');
        const {pair} = data;
        check(Array.isArray(pair) && pair.length === 2 && pair.every(c => typeof c === 'string' &&
          c.length === 2 && c.includes('_') && han.test(c.replace('_', ''))), '每条线索需填写一个汉字');
        const letters = pair.map(c => c.replace('_', ''));
        check(letters[0] !== letters[1] && !letters.includes(charAt(s,i)), '请用两个不同的字，不能直接写隐字');
        s.clues[i] = pair;
        if (Object.keys(s.clues).length === n) s.phase = 'guess';
      } else if (action === 'guess') {
        check(s.phase === 'guess' && !s.guesses[i], '不能重复提交');
        const {a} = data;
        const keys = [...Object.keys(s.players).filter(k => +k !== i), 'base'];
        check(a && !Array.isArray(a) && Object.keys(a).length === n && keys.every(k =>
          typeof a[k] === 'string' && (a[k] === '' || han.test(a[k]))), '每个答案只填一个汉字，可以留空');
        s.guesses[i] = {a};
        if (Object.keys(s.guesses).length === n) score(s);
      } else throw new Error('无效操作');
    }
    s.rev++;
    return s;
  }
  function view(s, me) {
    const {rev, phase, round, rounds, players} = s;
    const out = {rev, phase, round, rounds, players, me};
    if (phase === 'clue' || phase === 'guess') {
      out.mine = charAt(s, me);
      out.done = Object.keys(phase === 'clue' ? s.clues : s.guesses);
    }
    if (phase === 'guess') {
      // 完整组词只随本人视图发送，保留提交时的字序。
      out.myWords = s.clues[me].map(word => word.replace('_', out.mine));
      // 猜字时去掉词内位置，再按字排序，避免填写顺序暗示前后。
      out.clues = Object.fromEntries(Object.entries(s.clues).map(([id, pair]) =>
        [id, pair.map(word => word.replace('_', '')).sort()]));
      out.extra = s.words.slice(players.length).map(w => w.replace(s.base, ''));
    }
    if (phase === 'result') {
      const {clues, guesses, gains, base, words, finished} = s;
      Object.assign(out, {clues, guesses, gains, base, words, finished});
    }
    return out;
  }
  return {create, move, view, han, MAX_PLAYERS, ENDLESS, roundOptions, isFinal};
})();
if (typeof module !== 'undefined') module.exports = Game;
