// 同屏和局域网共用的规则。所有座次从 0 开始，0 号是房主。
const Game = (() => {
  const deck = typeof module === 'undefined' ? WordDeck : require('./words.js');
  const associations = typeof module === 'undefined' ? WordAssociations : require('./associations.js');
  const difficulty = typeof module === 'undefined' ? WordDifficulty : require('./difficulty.js');
  const MAX_PLAYERS = 6;
  const ENDLESS = 0; // 轮数通过 JSON 同步和保存，用 0 表示不限轮数。
  const roundOptions = [1, 3, 5, ENDLESS];
  const HISTORY = 40;
  const han = /^[\u3400-\u4dbf\u4e00-\u9fff]$/u;
  const cards = deck.map(row => {
    const [base, ...words] = row.split(' ');
    return {base, words, chars: words.map(w => w.replace(base, ''))};
  });
  // 公共字只按题卡和完整示例词计算候选底字。
  const partners = new Map();
  const examples = '生火 开火 开水 房间 空房 车间 空车 送报 送信 报道 信道 文件 件数 天日 天气 白水 白糖 年初 月初 手工 画工 手法 画法 手笔 画笔 出手 手球 出水 水球 情趣 情意 意气 趣味 校门 家门 茶叶 叶面 大会 会场 大战 战场 名家 画家 画作 名作 汉人 人文 名人 行人 出名 出行 公文 发文 公告 告发 公车 发车 品德 美德 美酒 品酒 水电 水瓶 电气 气瓶 枫林 枫叶 松林 松叶 会见 会话 遇见 遇到 小心 心法 满天 天球 满地 地球 好人 真人 好话 真话 相识 认识 互相 互认 电信 来电';
  function link(index,x,y) {
    if (!index.has(x)) index.set(x, new Set());
    if (!index.has(y)) index.set(y, new Set());
    index.get(x).add(y);
    index.get(y).add(x);
  }
  for (const [x,y] of [...cards.flatMap(c => c.words), ...examples.split(' ')]) link(partners,x,y);
  function possibleBases(letters) {
    return [...(partners.get(letters[0]) || [])].filter(b=>letters.every(x=>partners.get(x)?.has(b)));
  }
  const links = new Map([...partners].map(([x,set])=>[x,new Set(set)]));
  const risks = new Map();
  for(const item of associations) {
    const [strong,other]=item.split(':');
    const [x,...likely]=strong;
    risks.set(x,new Set(likely));
    for(const y of [...likely,...other])link(links,x,y);
  }
  for (const card of cards) {
    const {chars} = card;
    const [easy,hard]=difficulty[card.base];
    card.easy=easy;
    card.hard=hard;
    // 过强联想完全排除。较容易联想的字留给玩家，公共字只能补适中或偏难的词。
    const safe=chars.filter(x=>risks.has(x) && !risks.get(x).has(card.base));
    card.hidden=safe.filter(x=>links.get(x).size>=6);
    const hints=safe.filter(x=>!easy.includes(x));
    card.pairs = hints.flatMap((x,i) => hints.slice(i+1).map(y => [x,y]))
      .filter(([x,y])=>!(hard.includes(x) && hard.includes(y)) && possibleBases([x,y]).length >= 3);
    card.singles = hints.filter(x => partners.get(x).size >= 6).map(x => [x]);
  }
  function check(ok, message) {
    if (!ok) throw new Error(message);
  }
  function nameOf(name) {
    check(typeof name === 'string' && /^[^\x00-\x1f\x7f]{1,10}$/u.test(name.trim()), '昵称请填 1–10 个字');
    return name.trim();
  }
  function create(name, rounds, recent=[]) {
    check(roundOptions.includes(rounds), '轮数无效');
    const history=Array.isArray(recent) ? recent.filter(s=>typeof s==='string' && s.length<=MAX_PLAYERS && [...s].every(c=>han.test(c))).slice(-HISTORY) : [];
    return { rounds, round: 0, phase: 'lobby', players: [{name: nameOf(name), score: 0}], used: [], recent: history, rev: 1 };
  }
  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }
  // 揭晓全部隐字后应只剩一个底字。猜字前，尽量让每个人仅凭自己的
  // 隐字和公共字仍有多种解。选项已打乱，分数相同时保留随机顺序。
  function publicLetters(card,hand,hints,hasHard) {
    const answers=possibleBases(hand);
    if(hand.length>=4)return answers.length===1 ? [] : null;
    let best=null, bestScore=-1;
    for(const xs of hints) {
      if(xs.some(x=>hand.includes(x) || (hasHard && card.hard.includes(x))))continue;
      if(answers.some(b=>b!==card.base && xs.every(x=>partners.get(x).has(b))))continue;
      const score=hand.filter(x=>possibleBases([x,...xs]).length>1).length;
      if(score>bestScore) {
        best=xs;
        bestScore=score;
        if(score===hand.length)break;
      }
    }
    return best;
  }
  // 先选一个较容易联想的隐字，再凑齐整桌。偏难的词（含公共字）最多一个。
  function handFor(card,free,n) {
    const hints=n===2 ? shuffle(card.pairs.slice()) : n===3 ? shuffle(card.singles.slice()) : [];
    const rest=free.filter(x=>!card.easy.includes(x));
    const hand=[];
    function search(start,hasHard) {
      if(hand.length===n) {
        const extra=publicLetters(card,hand,hints,hasHard);
        return extra && {card, hidden:hand.slice(), extra};
      }
      for(let j=start;j<=rest.length-(n-hand.length);j++) {
        const x=rest[j], hard=card.hard.includes(x);
        if(hard && hasHard)continue;
        if(hand.some(y=>links.get(x).has(y)))continue;
        hand.push(x);
        const match=search(j+1,hasHard || hard);
        if(match)return match;
        hand.pop();
      }
    }
    for(const x of free) {
      if(!card.easy.includes(x))continue;
      hand.push(x);
      const match=search(0,false);
      if(match)return match;
      hand.pop();
    }
  }
  // 一个字若有 k 张题卡能用，就给每张卡计 1/k。总和小的卡更依赖大家都要用的字。
  const frequency=new Map();
  for(const card of cards)for(const x of card.hidden)frequency.set(x, (frequency.get(x)||0)+1);
  for(const card of cards)card.supply=card.hidden.reduce((sum,x)=>sum+1/frequency.get(x),0);
  function deal(s) {
    const n=s.players.length;
    const recent=s.recent || [];
    const blocked=new Set(recent.join(''));
    const last=s.used.at(-1);
    if (s.used.length===cards.length) s.used=[];
    const used=new Set(s.used);
    function choose(pool) {
      const choices=[];
      // 六人局一轮要用掉六个字，过完首个去重窗口就开始为后面的题留字。
      const reserve=pool.length<=(n===6 ? cards.length-HISTORY : n===5 ? 3*HISTORY : HISTORY);
      for(const card of pool) {
        const free=card.hidden.filter(x=>!blocked.has(x));
        if(free.length<n)continue;
        let easy=0, normal=0;
        for(const x of free) {
          if(card.easy.includes(x))easy++;
          else if(!card.hard.includes(x))normal++;
        }
        // 至少一个易联想字、n-2 个适中字，除易联想字外还要凑满 n-1 个座位。
        const slack=Math.min(easy-1,normal-(n-2),free.length-easy-(n-1));
        if(slack>=0)choices.push({card,free,priority:reserve ? slack+1.5*card.supply : Math.min(slack,2)});
      }
      // 优先发余量少的题。快抽完整副牌时，给剩下的题保留需要的字。
      shuffle(choices);
      choices.sort((a,b)=>a.priority-b.priority);
      const demand=new Map();
      if(reserve) {
        for(const other of pool)for(const x of other.hidden)demand.set(x,(demand.get(x)||0)+1);
      }
      for(const {card,free} of choices) {
        shuffle(free);
        if(demand.size)free.sort((x,y)=>demand.get(x)-demand.get(y)||frequency.get(x)-frequency.get(y));
        const match=handFor(card,free,n);
        if(match)return match;
      }
    }
    let choice=choose(cards.filter(c=>c.base!==last && !used.has(c.base)));
    if(!choice) {
      // 剩余题卡暂时受限时，借用较早的底字，仍然保留全桌的隐字间隔。
      const skip=new Set(s.used.slice(-HISTORY));
      choice=choose(cards.filter(c=>!skip.has(c.base) && c.base!==last));
      check(choice,'暂时没有符合条件的题，请换一组玩家人数');
      const index=s.used.indexOf(choice.card.base);
      if(index>=0)s.used.splice(index,1);
    }
    const {card:{base,chars,words},hidden,extra}=choice;
    shuffle(hidden);
    s.recent=[...recent,hidden.join('')].slice(-HISTORY);
    s.used.push(base);
    Object.assign(s, {round: s.round + 1, phase: 'clue', base, clues: {}, guesses: {},
      words: [...hidden,...shuffle(extra.slice())].map(x=>words[chars.indexOf(x)])});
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
        return {rev: s.rev + 1, rounds: s.rounds, round: 0, phase: 'lobby', used: s.used, recent: s.recent,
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
  return {create, move, view, han, MAX_PLAYERS, ENDLESS, roundOptions, isFinal, possibleBases};
})();
if (typeof module !== 'undefined') module.exports = Game;
