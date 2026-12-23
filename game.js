// 同屏和局域网共用的规则。所有座次从 0 开始，0 号是房主。
const Game = (() => {
  const deck = typeof module === 'undefined' ? WordDeck : require('./words.js');
  const associations = typeof module === 'undefined' ? WordAssociations : require('./associations.js');
  const alternatives = typeof module === 'undefined' ? AlternativeWords : require('./alternatives.js');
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
  const extraExamples='投手 投中 选中 传球 传记 手记 引出 引水 喝汤 喝酒 汤水 酒水 用水 饮水 用料 饮料 选用 选材 取用 取材';
  for (const [x,y] of [...cards.flatMap(c => c.words), ...examples.split(' '), ...extraExamples.split(' ')]) link(partners,x,y);
  function shared(index,letters) {
    return [...(index.get(letters[0]) || [])].filter(b=>letters.every(x=>index.get(x)?.has(b)));
  }
  const publicBases=letters=>shared(partners,letters);
  const links = new Map([...partners].map(([x,set])=>[x,new Set(set)]));
  const risks = new Map();
  for(const item of associations) {
    const [strong,other]=item.split(':');
    const [x,...likely]=strong;
    risks.set(x,new Set(likely));
    for(const y of [...likely,...other])link(links,x,y);
  }
  // 从题卡上删去的词仍可能成为玩家的线索。例如「量子」不可作为题目，
  // 但「量」和「子」仍会让人联想到彼此。
  const excludedWords = '低云 雪线 土方 土建 石英 石门 叶芽 初叶 末叶 中叶 思春 字根 影业 米店 动用 江汉 临江 近岸 国有 热力 冬月 镇江 村委 村办 乡野 船东 美色 绿意 肉身 食油 性子 子宫 因子 量子 分子 蛋品 竹制 竹器 竹材 松石 情怀 低于 远东 近景 角球 现时'.split(' ');
  for(const [x,y] of excludedWords)link(links,x,y);

  // 玩家想到的答案可能在题库外。整组查重也纳入联想、退役词和补充搭配，
  // 但不让这些词抬高公共字的候选数，或改变隐字之间的冲突判断。
  const solutions=new Map([...links].map(([x,set])=>[x,new Set(set)]));
  for(const [x,y] of alternatives)link(solutions,x,y);
  const possibleBases=letters=>shared(solutions,letters);

  function compatible(xs) {
    return xs.every((x,i)=>xs.slice(i+1).every(y=>!links.get(x).has(y)));
  }
  // 预选题与临时换字都要保留四个日常词，其中至少两个能帮助联想底字。
  function clearGroup(card,xs) {
    let familiar=0, cues=0;
    for(const x of xs) {
      if(card.cues.includes(x))cues++;
      if(card.familiar.includes(x))familiar++;
    }
    return cues>=2 && familiar>=4;
  }
  function registerGroup(card,group) {
    const xs=[...group], pair=xs.slice(0,2), rest=xs.slice(2);
    if(!clearGroup(card,xs) || !compatible(pair) || possibleBases(xs).length!==1 ||
      excludedWords.some(([x,y])=>xs.includes(x)&&xs.includes(y)) ||
      pair.every(x=>risks.get(x).has(card.base)) ||
      rest.some(x=>risks.get(x).has(card.base)))return;
    // 另一答案已经能配上两个关键字和一个配字时，优先选区分度更高的题。
    const close=possibleBases(pair).filter(b=>b!==card.base && rest.some(x=>solutions.get(x).has(b))).length;
    const risk=pair.some(x=>risks.get(x).has(card.base));
    const add=(n,hidden,extra)=>{
      if(hidden.every(x=>card.hidden.includes(x)) && compatible(hidden)) {
        // 在有公共字的局里，优先让玩家仅凭自己看到的字仍有多种选择。
        const ambiguous=extra.length ? hidden.filter(x=>publicBases([x,...extra]).length>1).length : 0;
        card.plans[n].push({hidden,extra,ambiguous,close,risk});
      }
    };
    if(publicBases(rest).length>=3)add(2,pair,rest);
    for(const x of rest) {
      if(partners.get(x).size>=6)add(3,xs.filter(y=>y!==x),[x]);
    }
    add(4,xs,[]);
  }
  for(const card of cards) {
    const [easy,hard,groups,cues,other]=difficulty[card.base];
    card.easy=easy;
    card.hard=hard;
    card.cues=cues;
    card.familiar=cues+other;
    card.plans={2:[],3:[],4:[]};
    // 手选题可以带一个原先避开的联想字，只给玩家，且要有足够的其他组词。
    card.hidden=card.chars.filter(x=>links.get(x).size>=6 &&
      (!risks.get(x).has(card.base) || (easy.includes(x) && links.get(x).size>=8)));
    for(const group of groups.split(' '))registerGroup(card,group);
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
  function complete(card,free,n,initial,extra,preferred=[]) {
    const rest=free.filter(x=>!card.easy.includes(x) && !initial.includes(x) && initial.every(y=>!links.get(x).has(y)));
    rest.sort((x,y)=>Number(preferred.includes(y))-Number(preferred.includes(x)));
    const hand=initial.slice();
    function search(start,hard) {
      if(hand.length===n) {
        const all=[...hand,...extra];
        if(extra.length && excludedWords.some(([x,y])=>all.includes(x)&&all.includes(y)))return;
        if(!clearGroup(card,all) || possibleBases(all).length!==1)return;
        return {card,hidden:hand.slice(),extra};
      }
      for(let i=start;i<=rest.length-(n-hand.length);i++) {
        const x=rest[i], rare=card.hard.includes(x);
        if((hard && rare) || extra.includes(x) || hand.some(y=>links.get(x).has(y)))continue;
        hand.push(x);
        const result=search(i+1,hard || rare);
        if(result)return result;
        hand.pop();
      }
    }
    return search(0,[...initial,...extra].some(x=>card.hard.includes(x)));
  }
  function handFor(card,free,n,adapt=false,demand) {
    const plans=shuffle(card.plans[Math.min(n,4)].slice());
    if(demand?.size) {
      // 容易被直接写成线索的字，按占用两个高需求字的代价处理。
      const cost=p=>p.hidden.reduce((sum,x)=>sum+demand.get(x),p.risk?8:0);
      plans.sort((a,b)=>cost(a)-cost(b));
    }else plans.sort((a,b)=>a.risk-b.risk || a.close-b.close || b.ambiguous-a.ambiguous);
    if(!adapt) {
      for(const {hidden,extra} of plans) {
        if(!hidden.every(x=>free.includes(x)))continue;
        if(n<=4)return {card,hidden:hidden.slice(),extra};
        const match=complete(card,free,n,hidden,extra);
        if(match)return match;
      }
      return;
    }
    // 近期出过某个配字时，保留原题的两个关键字和公共字，优先补回其余原字。
    for(const {hidden,extra} of plans) {
      const pair=hidden.slice(0,2);
      if(!pair.every(x=>free.includes(x)))continue;
      const match=complete(card,free,n,pair,extra,hidden.slice(2));
      if(match)return match;
    }
    // 原组合都受限时，只在本题已挑选过的关键字之间换搭档。
    const anchors=free.filter(x=>card.easy.includes(x));
    for(let i=0;i<anchors.length;i++)for(const y of anchors.slice(i+1)) {
      const pair=[anchors[i],y];
      if(!compatible(pair) || pair.every(x=>risks.get(x).has(card.base)))continue;
      for(const {hidden,extra} of plans) {
        const match=complete(card,free,n,pair,extra,hidden.slice(2));
        if(match)return match;
      }
    }
  }
  // 一个字若有 k 张题卡能用，就给每张卡计 1/k。分别估算提示底字、分给玩家和补足题组的字有多少可选。
  const frequency=new Map();
  for(const card of cards)for(const x of card.hidden)frequency.set(x, (frequency.get(x)||0)+1);
  for(const card of cards) {
    card.cueSupply=card.anchorSupply=card.supportSupply=0;
    for(const x of card.hidden) {
      if(card.cues.includes(x))card.cueSupply+=1/frequency.get(x);
      if(card.easy.includes(x))card.anchorSupply+=1/frequency.get(x);
      else card.supportSupply+=1/frequency.get(x);
    }
  }
  function deal(s) {
    const n=s.players.length;
    const recent=s.recent || [];
    const blocked=new Set(recent.join(''));
    const last=s.used.at(-1);
    if (s.used.length===cards.length) s.used=[];
    const used=new Set(s.used);
    function choose(pool) {
      const choices=[];
      // 玩过首个去重窗口后，为剩余题卡保留较难替代的字。
      const reserve=pool.length<=cards.length-HISTORY;
      for(const card of pool) {
        const free=card.hidden.filter(x=>!blocked.has(x));
        if(free.length<n)continue;
        let easy=0, normal=0, cues=0;
        for(const x of free) {
          if(card.cues.includes(x))cues++;
          if(card.easy.includes(x))easy++;
          else if(!card.hard.includes(x))normal++;
        }
        // 公共字也能帮助联想，但两个关键隐字都要发给玩家。
        const slack=Math.min(cues+Math.max(0,4-n)-2,easy-2,normal-(n-3),free.length-easy-(n-2));
        if(slack<0)continue;
        const supply=Math.min(card.cueSupply/2,card.anchorSupply/2,card.supportSupply/Math.max(1,n-2));
        choices.push({card,free,priority:reserve ? slack+6*supply : Math.min(slack,1)});
      }
      // 优先发余量少的题。快抽完整副牌时，给剩下的题保留需要的字。
      shuffle(choices);
      choices.sort((a,b)=>a.priority-b.priority);
      const demand=new Map();
      if(reserve) {
        // 若一个字能帮助联想到其他题的底字，先尝试用普通配字代替它。
        for(const other of pool)for(const x of other.hidden) {
          demand.set(x,(demand.get(x)||0)+(other.cues.includes(x)?4:1));
        }
      }
      // 余题充足时先尝试所有完整题组。快抽完时分批尝试，避免把受限题全留到最后。
      const batch=pool.length<=2*HISTORY ? 3 : choices.length;
      for(let start=0;start<choices.length;start+=batch) {
        const subset=choices.slice(start,start+batch);
        for(const {free} of subset) {
          shuffle(free);
          if(demand.size)free.sort((x,y)=>demand.get(x)-demand.get(y)||frequency.get(x)-frequency.get(y));
        }
        for(const adapt of [false,true]) {
          for(const {card,free} of subset) {
            const match=handFor(card,free,n,adapt,demand);
            if(match)return match;
          }
        }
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
      // 只去掉词内位置，按第一行、第二行的顺序展示提示字。
      out.clues = Object.fromEntries(Object.entries(s.clues).map(([id, pair]) =>
        [id, pair.map(word => word.replace('_', ''))]));
      out.extra = s.words.slice(players.length).map(w => w.replace(s.base, ''));
    }
    if (phase === 'result') {
      const {clues, guesses, gains, base, words, finished} = s;
      Object.assign(out, {clues, guesses, gains, base, words, finished});
    }
    return out;
  }
  return {create, move, view, han, MAX_PLAYERS, ENDLESS, roundOptions, isFinal, publicBases, possibleBases};
})();
if (typeof module !== 'undefined') module.exports = Game;
