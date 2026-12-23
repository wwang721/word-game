// 在内存中转发消息。使用实际的加密、同步和回座代码，不连接线上房间。
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {setTimeout: wait} = require('node:timers/promises');
global.Game = require('../game.js');
global.window = global.document = new EventTarget();
const sockets = new Set();
global.WebSocket = class {
  constructor() {
    sockets.add(this);
    this.readyState=1;
    setTimeout(()=>this.onopen(),1);
  }
  send(data) {
    const msg=JSON.parse(data);
    if(msg.event==='phx_join') {
      const reply={...msg,event:'phx_reply',payload:{status:'ok'}};
      queueMicrotask(()=>this.onmessage({data:JSON.stringify(reply)}));
    }else if(msg.event==='broadcast') {
      for(const peer of sockets)if(peer!==this)queueMicrotask(()=>peer.onmessage({data}));
    }
  }
  close() {sockets.delete(this);this.readyState=3}
};
const store=new Map();
global.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
const Room=Function(fs.readFileSync(__dirname+'/../network.js','utf8')+';return Room;')();
const clients=[];
async function open(opts) {
  const p={};
  p.c=await Room.open(opts,{
    state(v,s){p.v=v;s.joined=true;p.saved=structuredClone(s)},
    status(t){p.status=t},end(msg){p.ended=msg},error(msg){p.error=msg},
    requestSeat(name,resolve){p.prompt={name,resolve}},closeRequest(){p.prompt=null}
  });
  clients.push(p.c);
  return p;
}
async function until(predicate) {
  for(let i=0;i<400;i++) {
    if(predicate())return;
    await wait(5);
  }
  throw Error('Timed out: '+predicate);
}
(async()=>{
  let host=await open({name:'船长',rounds:0});
  await until(()=>host.v);
  const join={name:'小鱼',code:host.saved.code};
  const original=await open(join);
  await until(()=>original.v);
  host.c.act('start',{round:0});
  await until(()=>original.v.mine);
  const first=original.v.mine;
  original.c.act('clue',{pair:['甲_','_乙'],round:1});
  await until(()=>host.v.done.includes('1'));
  original.c.stop();
  const back=await open(join);
  await until(()=>back.v);
  assert.equal(back.v.mine,first);
  assert.deepEqual(back.v.done,['1']);
  assert.equal(back.v.me,1);
  assert.equal(host.v.players.length,2);
  assert.notEqual(back.saved.ticket,original.saved.ticket);
  const stale=await open({saved:original.saved});
  await until(()=>stale.ended);
  assert.ok(!stale.v);
  host.c.act('clue',{pair:['甲_','_乙'],round:1});
  await until(()=>back.v.phase==='guess');
  assert.deepEqual(host.v.clues[1],['甲','乙']);
  assert.deepEqual(back.v.clues[0],['甲','乙']);
  host.c.act('guess',{a:{1:first,base:''},round:1});
  back.c.act('guess',{a:{0:'',base:''},round:1});
  await until(()=>back.v.phase==='result');
  host.c.act('next',{round:1});
  await until(()=>back.v.round===2);
  const second=back.v.mine;
  host.c.stop();
  host=await open({saved:host.saved});
  await until(()=>host.v);
  store.clear();
  const denied=await open(join);
  await until(()=>host.prompt && denied.status==='等待房主确认回座');
  assert.equal(host.prompt.name,join.name);
  assert.ok(!denied.v);
  host.prompt.resolve(false);
  await until(()=>denied.ended);
  assert.ok(!denied.v);
  assert.equal(host.saved.ids[1],back.saved.who.id);
  const otherDevice=await open(join);
  await until(()=>host.prompt);
  host.prompt.resolve(true);
  await until(()=>otherDevice.v && back.ended);
  assert.equal(otherDevice.v.mine,second);
  assert.equal(otherDevice.v.players[1].score,1);
  assert.equal(otherDevice.v.round,2);
  assert.equal(otherDevice.v.phase,'clue');
  const unexpected=await open({...join,name:'新人'});
  await until(()=>unexpected.ended);
  assert.ok(!unexpected.v);
  otherDevice.c.act('clue',{pair:['甲_','_乙'],round:2});
  await until(()=>host.v.done.includes('1'));
  console.log('Browser rejoin, host refresh, new-device approval, denial and stale seats passed.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>clients.forEach(c=>c.stop()));
