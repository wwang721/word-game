const assert = require('node:assert/strict');
const Game = require('../game.js');
const deck = require('../words.js');
const associations = require('../associations.js');
const difficulty = require('../difficulty.js');
const risks=new Map(), links=new Map();
for(const item of associations) {
  assert.match(item,/^[\u3400-\u9fff]+:[\u3400-\u9fff]*$/u);
  const [preferred,other]=item.split(':');
  const [x,...strong]=preferred;
  assert.ok(!risks.has(x),'duplicate association: '+x);
  assert.equal(new Set(preferred+other).size,preferred.length+other.length,item);
  risks.set(x,new Set(strong));
  links.set(x,new Set(Game.possibleBases([x])));
}
for(const item of associations) {
  const [x,...ys]=item.replace(':','');
  for(const y of ys) {
    links.get(x).add(y);
    links.get(y)?.add(x);
  }
}
function eligible(x,base) {
  return !risks.get(x).has(base) && links.get(x).size>=6;
}
for(const [x,b] of ['月明','亮明','壤土','焰火','脑电','伞雨'])assert.ok(!eligible(x,b));
for(const [x,y] of ['月亮','车灯','山水','河岸'])assert.ok(links.get(x).has(y));
assert.ok(deck.length >= 200);
assert.equal(new Set(deck.map(row=>row[0])).size,deck.length);
assert.equal(Object.keys(difficulty).length,deck.length);
const removed=new Set(['村办','初叶','中叶','末叶','现时','因子','性子']);
for (const row of deck) {
  const [base,...words] = row.split(' ');
  assert.ok(words.every(word=>!removed.has(word)),row);
  assert.ok(Game.han.test(base),row);
  assert.ok(words.length>=12,row);
  assert.ok(words.every(word=>word.length===2 && word.includes(base)),row);
  const chars = words.map(word=>word.replace(base,''));
  assert.equal(new Set(chars).size,words.length,row);
  assert.ok(chars.every(c=>Game.han.test(c)&&c!==base&&risks.has(c)),row);
  assert.ok(chars.filter(x=>eligible(x,base)).length>=12,row);
  const [easy,hard]=difficulty[base];
  assert.ok(easy.length>=3,row);
  assert.equal(new Set(easy+hard).size,easy.length+hard.length,row);
  for(const x of easy+hard)assert.ok(chars.includes(x)&&eligible(x,base),base+x);
}
assert.throws(()=>Game.create('0',-1));
for (const [count,rounds] of [[2,5],[3,5],[4,5],[5,5],[6,5],...[2,3,4,5,6].map(n=>[n,Game.ENDLESS])]) {
  const endless=rounds===Game.ENDLESS;
  const limit=endless ? 2*deck.length+1 : rounds;
  let s = Game.create('0',rounds);
  const previousHands=[];
  const play = (i,action,data={}) => {s=Game.move(s,i,action,{round:s.round,...data})};
  assert.throws(()=>play(0,'start'));
  for (let j=1;j<count;j++) play(-1,'join',{name:String(j)});
  assert.throws(()=>play(-1,'join',{name:'0'}));
  if(count===6)assert.throws(()=>play(-1,'join',{name:'6'}),/房间已满/);
  assert.throws(()=>play(1,'start'));
  for (let round=1;round<=limit;round++) {
    const previous=s.base;
    play(0,round===1?'start':'next');
    assert.equal(s.round,round);
    assert.notEqual(s.base,previous);
    assert.equal(s.used.length,1+(round-1)%deck.length);
    assert.equal(new Set(s.used).size,s.used.length);
    const seen=new Set(previousHands.slice(-40).join(''));
    const hand=s.players.map((_,i)=>Game.view(s,i).mine);
    assert.equal(new Set(hand).size,count);
    for(const x of hand) {
      assert.ok(!seen.has(x),'recent hidden letter: '+x);
      assert.ok(eligible(x,s.base),'strong association or too few alternatives: '+x+s.base);
      for(const y of hand)assert.ok(!links.get(x).has(y),'conflicting hidden characters: '+x+y);
    }
    const all=s.words.map(w=>w.replace(s.base,''));
    const [easy,hard]=difficulty[s.base];
    assert.equal(all.filter(x=>easy.includes(x)).length,1,s.words.join(' '));
    assert.ok(hand.some(x=>easy.includes(x)),'不要把较易联想的字用作公共字');
    assert.ok(all.filter(x=>hard.includes(x)).length<=1,s.words.join(' '));
    assert.ok(all.every(x=>!risks.get(x).has(s.base)),s.words.join(' '));
    assert.deepEqual(Game.possibleBases(all),[s.base]);
    previousHands.push(hand.join(''));
    assert.deepEqual(s.recent,previousHands.slice(-40));
    if(round===1)assert.throws(()=>play(0,'finish'));
    const clue={pair:['甲_','_乙']};
    assert.throws(()=>play(0,'clue',{pair:['甲_','_甲']}));
    assert.throws(()=>play(0,'clue',{...clue,round:0}));
    for (let i=0;i<count;i++) {
      const v=Game.view(s,i);
      assert.equal(v.phase,'clue');
      assert.ok(!v.words&&!v.base&&!v.clues&&!v.recent);
      play(i,'clue',clue);
      assert.throws(()=>play(i,'clue',clue));
    }
    for (let i=0;i<count;i++) {
      const v=Game.view(s,i);
      assert.deepEqual(v.myWords,['甲'+v.mine,v.mine+'乙']);
      assert.equal(v.extra.length,Math.max(0,4-count));
      if(i===0 && count<=3) {
        assert.ok(v.extra.every(c=>!hand.includes(c)));
        assert.ok(Game.possibleBases(v.extra).includes(s.base));
        assert.ok(Game.possibleBases(v.extra).length>=(count===2?3:6));
      }
      for (const pair of Object.values(v.clues)) assert.deepEqual(pair,['乙','甲']);
      assert.ok(!v.guesses&&!v.base&&!v.words);
      const a={base:s.base};
      for(let j=0;j<count;j++) if(i!==j)a[j]=Game.view(s,j).mine;
      play(i,'guess',{a});
    }
    assert.equal(s.phase,'result');
    assert.equal(Game.isFinal(Game.view(s,1)),!endless && round===limit);
    assert.deepEqual(Game.view(s,0).clues[0],clue.pair);
    for(const player of s.players)assert.equal(player.score,(2*(count-1)+3)*round);
    if(round===deck.length)s=JSON.parse(JSON.stringify(s));
  }
  if(endless) {
    assert.throws(()=>play(1,'finish'),/房主/);
    const scores=s.players.map(p=>p.score);
    play(0,'finish');
    assert.ok(Game.isFinal(Game.view(s,5)));
    assert.deepEqual(s.players.map(p=>p.score),scores);
    assert.throws(()=>play(0,'finish'));
  } else {
    assert.throws(()=>play(0,'finish'));
  }
  assert.throws(()=>play(0,'next'));
  play(0,'reset');
  assert.equal(s.phase,'lobby');
  assert.equal(s.rounds,rounds);
  assert.equal(s.round,0);
  assert.ok(!Game.isFinal(s));
  assert.ok(s.players.every(p=>!p.score));
  const usedLetters=new Set(previousHands.slice(-40).join(''));
  play(0,'start');
  assert.ok(s.players.every((_,i)=>!usedLetters.has(Game.view(s,i).mine)));
  const copy=Game.create('0',rounds,previousHands);
  assert.deepEqual(copy.recent,previousHands.slice(-40));
}
// 只有一人猜中对方隐字，双方各得一分。
let duel=Game.create('甲',1);
duel=Game.move(duel,-1,'join',{name:'乙'});
duel=Game.move(duel,0,'start',{round:0});
// 玩家仍可自由组词。碰巧写到底字或别人的隐字时不得以报错泄露答案。
const other=Game.view(duel,1).mine;
assert.doesNotThrow(()=>Game.move(duel,0,'clue',{round:1,pair:[duel.base+'_','_'+other]}));
for(const i of [0,1])duel=Game.move(duel,i,'clue',{round:1,pair:['甲_','_乙']});
duel=Game.move(duel,0,'guess',{round:1,a:{1:Game.view(duel,1).mine,base:''}});
duel=Game.move(duel,1,'guess',{round:1,a:{0:'',base:''}});
assert.deepEqual(duel.gains,[1,1]);
console.log('Deck, 2–6 players, endless scoring, deck rollover and settlement passed.');
