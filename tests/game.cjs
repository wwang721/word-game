const assert = require('node:assert/strict');
const Game = require('../game.js');
const deck = require('../words.js');
const associations = require('../associations.js');
const alternatives = require('../alternatives.js');
const difficulty = require('../difficulty.js');
const risks=new Map(), links=new Map();
for(const item of associations) {
  assert.match(item,/^[\u3400-\u9fff]+:[\u3400-\u9fff]*$/u);
  const [preferred,other]=item.split(':');
  const [x,...strong]=preferred;
  assert.ok(!risks.has(x),'duplicate association: '+x);
  assert.equal(new Set(preferred+other).size,preferred.length+other.length,item);
  risks.set(x,new Set(strong));
  links.set(x,new Set(Game.publicBases([x])));
}
for(const item of associations) {
  const [x,...ys]=item.replace(':','');
  for(const y of ys) {
    links.get(x).add(y);
    links.get(y)?.add(x);
  }
}
function eligible(x,base) {
  return links.get(x).size>=6 && (!risks.get(x).has(base) ||
    (difficulty[base][0].includes(x) && links.get(x).size>=8));
}
for(const [x,b] of ['月明','亮明','壤土','焰火','脑电','伞雨'])assert.ok(!eligible(x,b));
for(const [x,y] of ['月亮','车灯','山水','河岸'])assert.ok(links.get(x).has(y));
assert.ok(deck.length >= 200);
assert.equal(new Set(deck.map(row=>row[0])).size,deck.length);
assert.equal(Object.keys(difficulty).length,deck.length);
const removed=new Set(['村办','初叶','中叶','末叶','现时','因子','性子']);
const groupsSeen=new Set();
const extraPairs=new Set();
for(const word of alternatives) {
  const [x,y]=word;
  assert.ok(word.length===2 && x!==y && Game.han.test(x) && Game.han.test(y),word);
  const key=[x,y].sort().join('');
  assert.ok(!extraPairs.has(key),word);
  extraPairs.add(key);
}
// 公共字只看出题词表，判断整组答案则要考虑额外搭配，包括反向组词。
for(const [letters,b1,b2] of [
  ['地药水青','草','山'],['地药海木','草','山'],['轮票厂客','船','车'],
  ['猫马色发','黑','白'],['天至立夜','夏','冬'],['毛群奶角','羊','牛']
]) {
  const answers=Game.possibleBases([...letters]);
  assert.ok(answers.includes(b1) && answers.includes(b2),letters);
  assert.deepEqual(Game.publicBases([...letters]),[b1]);
}
function checkGroup(base,all) {
  const [easy,hard,,cues,other]=difficulty[base];
  assert.equal(new Set(all).size,all.length);
  assert.ok(all.filter(x=>cues.includes(x)).length>=2,'缺少能引出底字的搭配 '+base+all.join(''));
  assert.ok(all.filter(x=>(cues+other).includes(x)).length>=4,'日常词不足四个 '+base+all.join(''));
  assert.equal(all.filter(x=>easy.includes(x)).length,2,base+all.join(''));
  assert.ok(all.filter(x=>hard.includes(x)).length<=1,base+all.join(''));
  assert.ok(all.filter(x=>risks.get(x).has(base)).length<=1,base+all.join(''));
  assert.ok(!all.includes('量') || !all.includes('子'));
  assert.deepEqual(Game.possibleBases(all),[base]);
}
assert.ok(difficulty.电[2].split(' ').includes('源站断通'));
assert.ok(difficulty.时[2].split(' ').includes('光钟小同'));
assert.ok(!difficulty.时[2].split(' ').includes('准空定长'));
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
  const [easy,hard,groups,cues,other]=difficulty[base];
  assert.ok(easy.length>=3,row);
  assert.ok(cues.length>=2,row);
  assert.equal(new Set(cues+other+hard).size,cues.length+other.length+hard.length,row);
  assert.ok([...(cues+other)].every(x=>chars.includes(x)&&eligible(x,base)),row);
  assert.equal(new Set(easy+hard).size,easy.length+hard.length,row);
  for(const x of easy+hard)assert.ok(chars.includes(x)&&eligible(x,base),base+x);
  const layouts=groups.split(' ');
  assert.ok(layouts.length>=3,row);
  let pairs=0;
  for(const layout of layouts) {
    const all=[...layout];
    assert.equal(all.length,4);
    assert.ok(all.every(x=>chars.includes(x)),layout);
    checkGroup(base,all);
    const key=all.slice().sort().join('');
    assert.ok(!groupsSeen.has(key),layout);
    groupsSeen.add(key);
    const [x,y]=all;
    assert.ok(easy.includes(x)&&easy.includes(y)&&!links.get(x).has(y),layout);
    assert.ok(all.slice(2).every(z=>!risks.get(z).has(base)),layout);
    if(Game.publicBases(all.slice(2)).length>=3)pairs++;
  }
  assert.ok(pairs>=2,'双人局题组不足 '+base);
}
assert.throws(()=>Game.create('0',-1));
// 固定洗牌顺序，使整副牌和换副的回归测试可重现。受限时推迟题卡的分支单独测试。
let seed=5511;
Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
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
    const [easy]=difficulty[s.base];
    checkGroup(s.base,all);
    assert.equal(hand.filter(x=>easy.includes(x)).length,2,'两个较易联想的字都要发给玩家');
    assert.ok(all.slice(count).every(x=>!risks.get(x).has(s.base)));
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
        assert.ok(Game.publicBases(v.extra).includes(s.base));
        assert.ok(Game.publicBases(v.extra).length>=(count===2?3:6));
      }
      for (const pair of Object.values(v.clues)) assert.deepEqual(pair,['甲','乙']);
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
// 最后一张「电」的易联想字全在近期记录中。先借一张旧题，待限制解除后再出「电」。
const blocked=difficulty.电[0];
const pending=Game.move(Game.create('甲',Game.ENDLESS,blocked.match(/.{1,2}/gu)),-1,'join',{name:'乙'});
pending.used=deck.map(row=>row[0]).filter(base=>base!=='电');
const borrowed=Game.move(pending,0,'start',{round:0});
assert.ok(pending.used.slice(0,-40).includes(borrowed.base));
assert.equal(borrowed.used.length,deck.length-1);
for(const i of [0,1])assert.ok(!blocked.includes(Game.view(borrowed,i).mine));
const resumed=Game.move({...pending,used:borrowed.used,recent:[]},0,'start',{round:0});
assert.equal(resumed.base,'电');
assert.equal(resumed.used.length,deck.length);
// 强制换字时，「草」只剩「地、药」能发。与本卡可用的公共字组合后仍可解作「山」，
// 所以必须先换题。测试同时覆盖上一局隐字记录引起的临时组合。
const grass=Game.move(Game.create('甲',Game.ENDLESS,['原丛','稻花']),-1,'join',{name:'乙'});
grass.used=deck.map(row=>row[0]).filter(base=>base!=='草');
const skipped=Game.move(grass,0,'start',{round:0});
assert.notEqual(skipped.base,'草');
assert.ok(grass.used.slice(0,-40).includes(skipped.base));
assert.deepEqual(Game.possibleBases(skipped.words.map(w=>w.replace(skipped.base,''))),[skipped.base]);
// 只有一人猜中对方隐字，双方各得一分。
let duel=Game.create('甲',1);
duel=Game.move(duel,-1,'join',{name:'乙'});
duel=Game.move(duel,0,'start',{round:0});
// 调换两行的顺序也要原样展示，不暴露提示字在词内的位置。
const ordered={...duel,base:'力',words:['动力','体力','风力','电力']};
for(const [pair,shown] of [[['运_','_物'],['运','物']],[['_物','运_'],['物','运']]]) {
  let s=Game.move(ordered,0,'clue',{pair,round:1});
  s=Game.move(s,1,'clue',{pair:['身_','_育'],round:1});
  assert.deepEqual(Game.view(s,1).clues[0],shown);
  assert.deepEqual(Game.view(s,0).clues[0],shown);
  assert.deepEqual(Game.view(s,0).myWords,pair.map(w=>w.replace('_','动')));
}
// 玩家仍可自由组词。碰巧写到底字或别人的隐字时不得以报错泄露答案。
const other=Game.view(duel,1).mine;
assert.doesNotThrow(()=>Game.move(duel,0,'clue',{round:1,pair:[duel.base+'_','_'+other]}));
for(const i of [0,1])duel=Game.move(duel,i,'clue',{round:1,pair:['甲_','_乙']});
duel=Game.move(duel,0,'guess',{round:1,a:{1:Game.view(duel,1).mine,base:''}});
duel=Game.move(duel,1,'guess',{round:1,a:{0:'',base:''}});
assert.deepEqual(duel.gains,[1,1]);
console.log('Deck, 2–6 players, endless scoring, deck rollover and settlement passed.');
