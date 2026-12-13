const assert = require('node:assert/strict');
const Game = require('../game.js');
const deck = require('../words.js');
assert.equal(new Set(deck.map(row=>row[0])).size,deck.length);
for (const row of deck) {
  const [base,...words] = row.split(' ');
  const chars = words.map(word=>word.replace(base,''));
  assert.equal(new Set(chars).size,12);
  assert.ok(chars.every(c=>Game.han.test(c)&&c!==base));
}
for (const count of [2,3,4,5]) {
  let s = Game.create('0',5);
  const play = (i,action,data={}) => {s=Game.move(s,i,action,{round:s.round,...data})};
  assert.throws(()=>play(0,'start'));
  for (let j=1;j<count;j++) play(-1,'join',{name:String(j)});
  assert.throws(()=>play(-1,'join',{name:'0'}));
  assert.throws(()=>play(1,'start'));
  for (let round=1;round<=5;round++) {
    play(0,round===1?'start':'next');
    const clue={pair:['甲_','_乙']};
    assert.throws(()=>play(0,'clue',{pair:['甲_','_甲']}));
    assert.throws(()=>play(0,'clue',{...clue,round:0}));
    for (let i=0;i<count;i++) {
      const v=Game.view(s,i);
      assert.equal(v.phase,'clue');
      assert.ok(!v.words&&!v.base&&!v.clues);
      play(i,'clue',clue);
      assert.throws(()=>play(i,'clue',clue));
    }
    for (let i=0;i<count;i++) {
      const v=Game.view(s,i);
      assert.deepEqual(v.myWords,['甲'+v.mine,v.mine+'乙']);
      assert.equal(v.extra.length,Math.max(0,4-count));
      for (const pair of Object.values(v.clues)) assert.deepEqual(pair,['乙','甲']);
      assert.ok(!v.guesses&&!v.base&&!v.words);
      const a={base:s.base};
      for(let j=0;j<count;j++) if(i!==j)a[j]=Game.view(s,j).mine;
      play(i,'guess',{a,hook:'base'});
    }
    assert.equal(s.phase,'result');
    assert.deepEqual(Game.view(s,0).clues[0],clue.pair);
    for(const player of s.players)assert.equal(player.score,(3*(count-1)+5)*round);
  }
  assert.equal(new Set(s.used).size,5);
  assert.throws(()=>play(0,'next'));
  play(0,'reset');
  assert.equal(s.phase,'lobby');
  assert.ok(s.players.every(p=>!p.score));
}
console.log('Deck and full games with 2–5 players passed.');
