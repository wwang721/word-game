// 手动联机冒烟测试。Node 22+，使用一次性房间和虚拟昵称，不写入数据库。
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {setTimeout: wait} = require('node:timers/promises');
global.Game = require('../game.js');
global.window = global.document = new EventTarget();
const Room = Function(fs.readFileSync(__dirname+'/../network.js','utf8')+';return Room;')();
const all = [];
const errors = [];
function callbacks(p) {
  return {
    status() {},
    state(view, session) { p.v = view; session.joined = true; p.save = structuredClone(session); },
    end(msg) {errors.push(msg);}, error(msg) {errors.push(msg);}
  };
}
async function open(p, opts) {
  p.c = await Room.open(opts, callbacks(p));
  all.push(p.c);
}
async function until(fn) {
  for (let i = 0; i < 380; ++i) {
    assert.deepEqual(errors, []);
    if (fn()) return;
    await wait(50);
  }
  throw Error('Timeout');
}
(async () => {
  const a={}, b={};
  await open(a,{name:'甲',rounds:1});
  await until(()=>a.v);
  console.log('host online');
  await open(b,{name:'乙',code:a.save.code});
  await until(()=>b.v && a.v.players.length === 2);
  console.log('two seats');
  a.c.act('start',{round:0});
  await until(()=>b.v.phase==='clue');
  assert.equal(b.v.base,undefined);
  assert.notEqual(b.v.mine,a.v.mine);
  const mine=b.v.mine;
  b.c.stop(); b.v=null;
  await open(b,{saved:b.save});
  await until(()=>b.v?.mine===mine);
  console.log('guest reconnected');
  for (const p of [a,b]) p.c.act('clue',{round:1,pair:['甲_','_乙']});
  await until(()=>b.v.phase==='guess'&&a.v.phase==='guess');
  for (const p of [a,b]) {
    assert.deepEqual(p.v.myWords,['甲'+p.v.mine,p.v.mine+'乙']);
    assert.deepEqual(p.v.clues[1-p.v.me],['乙','甲']);
  }
  a.c.stop(); a.v=null;
  await open(a,{saved:a.save});
  await until(()=>a.v?.phase==='guess');
  console.log('host reconnected');
  a.c.act('guess',{round:1,a:{1:mine,base:''},hook:'1'});
  b.c.act('guess',{round:1,a:{0:a.v.mine,base:''},hook:''});
  await until(()=>a.v.phase==='result'&&b.v.phase==='result');
  assert.deepEqual(a.v.gains,[4,2]);
  assert.deepEqual(b.v.gains,a.v.gains);
  assert.deepEqual(b.v.guesses,a.v.guesses);
  console.log('two-client results match');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>all.forEach(c=>c.stop()));
