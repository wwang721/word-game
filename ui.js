'use strict';
const $ = selector => document.querySelector(selector);
const dialog = $('dialog'), board = $('#board'), modal = $('#modal');
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const icon = id => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const btn = (label,action,cls='primary') => `<button class="btn ${cls}" ${action ? `type="button" data-do="${action}"` : 'type="submit"'}>${label}</button>`;
const tile = (c, small=false) => `<span class="tile ${small?'small':''}">${esc(c)}</span>`;
const avatar = i => `<span class="avatar a${i}">${+i+1}</span>`;
const preset = ['小鱼','海星','贝壳','海鸥','浪花','珊瑚'];
const key = 'wordsea-v1';
const read = () => {try{return JSON.parse(sessionStorage.getItem(key))}catch{return null}};
const historyKey='wordsea-recent-v1';
function recentLetters() {try {return JSON.parse(localStorage.getItem(historyKey))}catch{return []}}
function save(data) {
  try {if(data) sessionStorage.setItem(key,JSON.stringify(data)); else sessionStorage.removeItem(key)}catch{}
  const state=data?.local || data?.session?.state;
  if(state?.phase==='result' && state.recent) {
    try {localStorage.setItem(historyKey,JSON.stringify(state.recent))}catch{}
  }
}
let conn, local, view, gate, pending, lastPage, notifyTimer, trying=0, linkCode='';
const tone = (hz=520) => SeaAudio.effect(hz);
function updateAudioButton() {
  const button=$('#audio'), {muted,playing,volume}=SeaAudio;
  const label=playing?'静音':muted?'已静音':'播放音乐';
  button.innerHTML=icon(playing?'sound':muted?'mute':'song')+'<span>'+label+'</span>';
  button.title=playing?'关闭音乐和音效':'播放音乐和音效';
  button.setAttribute('aria-label',button.title);
  button.classList.toggle('muted',muted);
  button.classList.toggle('ready',!playing&&!muted);
  $('#volume').value=volume;
  $('#volume').setAttribute('aria-valuetext',volume+'%');
  $('#level').value=volume+'%';
}
const changeVolume=e=>SeaAudio.setVolume(e.currentTarget.valueAsNumber,e.type==='input');
$('#volume').addEventListener('input',changeVolume);
$('#volume').addEventListener('change',changeVolume);
document.addEventListener('sea-audio',updateAudioButton);
updateAudioButton();
function tell(message) {
  const el=$('#toast');
  el.textContent=message; el.className='visible'; el.showPopover?.();
  clearTimeout(notifyTimer);
  notifyTimer=setTimeout(()=>{el.hidePopover?.();el.className=''},3200);
}
function show(title,html) {
  modal.innerHTML=`<section class="stack"><h2 id="dialog-title">${title}</h2>${html}</section>`;
  if(!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
}
function help() {
  show('怎么玩？',`<div class="rules">
  <h3>一 · 留下两个线索</h3>
  <p>每人抽到一个隐字。假如你抽到「城」，可以组「城市」和「长城」。别人只会看到「市」和「长」，不知道隐字在前还是在后。点「换位」可调整自己组的词。</p>
  <h3>二 · 猜隐字，找底字</h3>
  <p>看其他人的线索，猜出他们的隐字。所有隐字都能分别和<b>同一个底字</b>组词，顺序不限。人数少时会补充公共字。</p>
  <p>例如隐字和公共字是「灯、脑、影、话」，底字就是「电」，能组成电灯、电脑、电影、电话。</p>
  <h3>三 · 揭晓与计分</h3>
  <p>每猜对一个隐字，你和出题人各得 <b>1 分</b>。猜中底字得 <b>3 分</b>。猜错不扣分，可以留空。</p>
  <p>按题库中的简体字判分，线索是否成词由大家在揭晓时核对。总分最高者获胜，同分并列。</p>
  <p><b>无限模式</b>每轮累加得分，题库用完自动重洗。想结束时，在任意一轮揭晓后点「结束并结算」。联机时由房主操作。</p></div>${btn('明白了','cancel') }`);
}
function choices(label,field,values,current,unit) {
  return `<fieldset><legend>${label}</legend><div class="choices">${values.map(n=>`<label><input type="radio" name="${field}" value="${n}" ${current===n?'checked':''}><span>${n===Game.ENDLESS?'无限':n+' '+unit}</span></label>`).join('')}</div></fieldset>`;
}
function names(count,old=[]) {
  return preset.slice(0,count).map((name,i)=>`<label>${avatar(i)}<input name="player" aria-label="玩家 ${i+1}" maxlength="10" placeholder="${name}" value="${esc(old[i]??'')}"></label>`).join('');
}
function setup(mode) {
  const offline=mode==='local',joining=mode==='join';
  show(offline?'同屏游玩':joining?'加入房间':'创建房间',`<form id="${mode}">
    ${offline?`<p class="hint">一台设备，轮流看牌。昵称留空可用默认名。</p>
      ${choices('玩家人数','count',Array.from({length:Game.MAX_PLAYERS-1},(_,i)=>i+2),2,'人')}<div class="names">${names(2)}</div>`:
      `<label>你的昵称<input required name="player" maxlength="10" placeholder="输入昵称" autocomplete="nickname"></label>`}
    ${joining?`<label>房间码<input name="code" placeholder="8 位字母或数字" autocapitalize="characters" autocomplete="off" required maxlength="12" value="${linkCode}"></label>`:choices('游戏轮数','rounds',Game.roundOptions,3,'轮')}
    ${offline?'':joining?'<p class="hint">断线后输入原昵称和房间码即可回座。换设备或浏览器时由房主确认。</p>':'<p class="hint">每人用自己的设备加入，房主需保持页面打开。</p>'}
    ${btn(offline?'开始游戏':joining?'加入房间':'创建房间')}
  </form>`);
}
function home(message) {
  SeaAudio.soften(false);
  trying++; conn?.stop();conn=null;local=view=lastPage=pending=null;gate=false;save(null);
  dialog.close(); board.replaceChildren();board.hidden=true;$('#leave').hidden=true;
  $('#brand').hidden=false;$('#home').hidden=false;document.body.className='';
  if(message) tell(message);
}
function error(msg) {
  pending=false;
  document.querySelectorAll('button[type=submit]').forEach(b=>b.disabled=false);
  tell(msg);
}
function cancel() {
  if($('#connecting')) { trying++;conn?.stop();conn=null; }
  dialog.close();
}
async function online(opts) {
  const id=++trying;
  show(opts.saved?'正在返回房间':'正在连接',`<p id="connecting">正在连接字海…</p>${btn('取消','cancel','')}`);
  try {
    const c=await Room.open({...opts,recent:recentLetters()},{
      state(v,s) {
        if(id!==trying)return;
        s.joined=true;save({session:s});
        if($('#connecting')) {dialog.close();modal.replaceChildren()}
        display(v);
      },
      status(t) {
        const e=$('#status') || $('#connecting');
        if(e){e.textContent=t;e.classList.toggle('wait',t!=='已连接')}
      },
      requestSeat(name,resolve) {
        const prompt=$('#seat-request');
        $('#seat-name').textContent=name;
        $('#seat-allow').onclick=()=>resolve(true);
        $('#seat-deny').onclick=()=>resolve(false);
        prompt.oncancel=()=>resolve(false);
        prompt.showModal();
      },
      closeRequest() {$('#seat-request').close()},
      error,end(msg) {if(id===trying) home(msg)}
    });
    if(id!==trying)c.stop();else conn=c;
  } catch(e) {home(e.message)}
}
function localShow() {
  const bucket=local.phase==='clue'?local.clues:local.phase==='guess'?local.guesses:null;
  const me=bucket?local.players.findIndex((p,i)=>!bucket[i]):0;
  gate=!!bucket;
  save({local});display(Game.view(local,me));
}
function act(action,data={}) {
  if(pending)return;
  data.round=view.round;
  try {
    if(local){
      local=Game.move(local,view.me,action,data);
      localShow();
    }else{
      if(view.me!==0) {pending=true;const b=$('#board button[type=submit]');if(b)b.disabled=true}
      conn.act(action,data);
    }
  }catch(e){error(e.message)}
}
const done = (v,i) => v.done?.includes(String(i));
function roster(v,waiting=false,result=false) {
  const ids=Object.keys(v.players);
  if(result)ids.sort((a,b)=>v.players[b].score-v.players[a].score);
  return `<div class="roster">${ids.map(k=>{
    const i=+k,p=v.players[i];
    const tag=local?'':i===v.me?' · 你':i===0?' · 房主':'';
    return `<div class="line">${avatar(i)}<b>${esc(p.name)}<small class="you">${tag}</small></b>
      ${result?`<span class="gain">+${v.gains[i]}</span><strong>${p.score} 分</strong>`:
       waiting?`<small>${done(v,i)?'已提交':'思考中'}</small>`:
       v.me===0&&i?`<button data-do="remove" data-seat="${i}" aria-label="移出玩家">${icon('close')}</button>`:''}</div>`;
  }).join('')}</div>`;
}
function lobby(v) {
  const code=conn.session.code;
  return `<div class="stack"><h2>等待好友上船</h2>
    <div><p class="hint">点击复制房间码</p><button class="room-code" data-do="copy">${code}${icon('copy')}</button>
    <div><button class="sub" data-do="invite">${icon('enter')}复制邀请链接</button></div></div>
    <div><h3>已入座 ${v.players.length} / ${Game.MAX_PLAYERS}</h3>${roster(v)}</div>
    ${v.me===0?`<p class="hint">请保持房主页面在前台。两人即可开局。</p>${btn('开始游戏','start')}`:'<p>等待房主开始游戏</p>'}
  </div>`;
}
// 只在本人看到出题页时播放。过渡字仅用于展示，发牌结果由房主确定。
function drawCard(form,mine) {
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const pool=WordDeck.map(row=>row[0]).filter(c=>c!==mine);
  const letters=[];
  for(let i=0;i<8;i++)letters.push(pool.splice(Math.floor(Math.random()*pool.length),1)[0]);
  letters.push(mine);
  const stage=document.createElement('div');
  stage.className='draw-stage';
  stage.setAttribute('role','status');
  stage.innerHTML=`<h2>正在抽取隐字</h2>
    <div class="draw-deck" aria-hidden="true">
      <span class="tile card-back">${icon('fish')}</span>
      <span class="tile card-back">${icon('fish')}</span>
      <span class="tile draw-face"><span class="reel">${letters.map(c=>`<span>${esc(c)}</span>`).join('')}</span></span>
    </div>`;
  form.inert=true;
  form.before(stage);
  setTimeout(()=>{
    if(!stage.isConnected)return;
    stage.remove();
    form.inert=false;
    form.classList.add('dealt');
    tone(695);
  },1150);
}
function clues(v) {
  return `<form id="clue"><h2>你的隐字</h2>${tile(v.mine)}
    <p>补全两个词，让别人猜到「${v.mine}」<br><small>对方只看到两个提示字，看不到前后位置</small></p>
    ${[0,1].map(i=>`<div class="cluebox"><div class="word ${i?'reverse':''}">
      <input required autocomplete="off" placeholder="填" aria-label="线索 ${i+1}"><b>${v.mine}</b></div>
      <button type="button" class="swap" data-do="swap">${icon('swap')}换位</button></div>`).join('')}
    ${btn('提交线索')}</form>`;
}
function myClues(v) {
  const hints=v.clues[v.me].map(c=>esc(c.replace('_',''))).join('、');
  const words=v.myWords?.map(esc).join('、');
  return `<div class="my-clues">${words?`<span>我组的词 <b>${words}</b></span>`:''}<span>别人看到 <b>${hints}</b></span></div>`;
}
function guesses(v) {
  const row=(k,content)=>`<div class="guess ${k==='base'?'base':''}">${content}
    <input name="${k}" placeholder="？" aria-label="${k==='base'?'底字':'玩家 '+(+k+1)+' 的隐字'}" autocomplete="off"></div>`;
  return `<form id="guess"><h2>谁藏着什么字？</h2>
    <div class="note">你的隐字 ${tile(v.mine,true)}${v.extra.length?'　公共字 '+v.extra.map(c=>tile(c,true)).join(''):''}</div>
    ${myClues(v)}
    <div class="guesses">${v.players.map((p,i)=>i===v.me?'':row(i,`<b class="who">${esc(p.name)}</b>
      <span class="pair">${v.clues[i].map(w=>`<span>${esc(w.replace('_',''))}</span>`).join('')}</span>`)).join('')}
    ${row('base','<div class="who"><b>共同底字</b><br><small>能与所有隐字和公共字组词</small></div>')}</div>
    <div class="hint">每格填一个汉字，可以留空</div>
    ${btn('提交答案')}</form>`;
}
function result(v) {
  const final=Game.isFinal(v);
  const canLead=local||v.me===0;
  const top=Math.max(...v.players.map(p=>p.score));
  const winners=v.players.filter(p=>p.score===top);
  const win=winners.map(p=>esc(p.name)).join('、')+(winners.length>1?' 并列第一':' 获胜');
  const answer=k=>k==='base'?v.base:v.words[k].replace(v.base,'');
  return `<section class="stack"><h2>${final?win:'本轮揭晓'}</h2>
    <div class="mine">共同底字 ${tile(v.base)}</div>
    <div class="reveal">${v.words.map(w=>`<span>${w.replace(v.base,`<b>${v.base}</b>`)}</span>`).join('')}</div>
    <div><strong>本轮加分 · 累计得分</strong>${roster(v,false,true)}</div>
    <details><summary>查看所有人的线索和答案</summary><div class="review">
    ${v.players.map((p,i)=>{
      const hidden=answer(i);
      return `<article>
        <div class="review-player">${avatar(i)}<strong>${esc(p.name)}</strong>
          <span class="review-word">隐字 ${tile(hidden,true)}</span>
        </div>
        <p>组词　<b>${v.clues[i].map(w=>esc(w.replace('_',hidden))).join('、')}</b></p>
        ${Object.entries(v.guesses[i].a).map(([k,a])=>{
          const correct=answer(k);
          return `<div class="review-guess"><span>猜${k==='base'?'共同底字':esc(v.players[k].name)+'的隐字'}</span>
            <span class="${a===correct?'hit':'miss'}">${esc(a||'未填')}${a===correct?' ✓':' → '+esc(correct)}</span></div>`;
        }).join('')}
      </article>`;
    }).join('')}</div></details>
    ${canLead?btn(final?'再来一局':'下一轮',final?'again':'next'):'<p class="hint">等待房主继续</p>'}
    ${canLead&&v.rounds===Game.ENDLESS&&!final?'<button data-do="finish" class="sub">结束并结算</button>':''}
    ${final?'<button data-do="leave" class="sub">返回首页</button>':''}</section>`;
}
function display(v,force=false) {
  view=v;
  SeaAudio.soften(v.phase==='clue'||v.phase==='guess');
  const page=[v.phase,v.round,v.me,gate,done(v,v.me),v.finished,v.phase==='lobby'||done(v,v.me)?v.rev:''].join('-');
  if(page===lastPage&&!force)return; // 他人提交时保留输入框和输入法状态
  lastPage=page;pending=false;
  $('#home').hidden=$('#brand').hidden=true;board.hidden=$('#leave').hidden=false;
  document.body.className='play';board.className=v.phase==='guess'?'wide':'';
  const name=esc(v.players[v.me].name);
  const label=v.rounds===Game.ENDLESS
    ? (v.phase==='lobby'?'无限模式':`第 ${v.round} 轮 · 无限`)
    : (v.phase==='lobby'?`${v.rounds} 轮游戏`:`第 ${v.round} / ${v.rounds} 轮`);
  let body;
  if(v.phase==='lobby')body=lobby(v);
  else if(v.phase==='result'){body=result(v);tone(800)}
  else if(gate)body=`<div class="stack pass">${icon('fish')}<p>请把设备交给</p><h2>${name}</h2><p class="hint">其他玩家请先移开视线</p>${btn(v.phase==='clue'?'查看我的隐字':'开始猜字','reveal')}</div>`;
  else if(done(v,v.me))body=`<div class="stack"><h2>已提交，等待其他玩家</h2>${roster(v,true)}<p class="hint">所有人提交后自动继续</p></div>`;
  else body=v.phase==='clue'?clues(v):guesses(v);
  board.innerHTML=`<div class="top"><span>${label}</span><span>${v.phase==='lobby'?'房间':local&&v.phase==='result'?'成绩单':name}</span><span id="status">${local?'同屏':'已连接'}</span></div>`+body;
  const form=board.querySelector('#clue');
  if(form)drawCard(form,v.mine);
  window.scrollTo(0,0);
}
function submitGuess(a) {
  dialog.close();act('guess',{a});
}
let draft;
document.addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.target, values=new FormData(form);
  const players=values.getAll('player').map((name,i)=>name.trim()||preset[i]);
  const rounds=Number(values.get('rounds'));
  tone();
  try {
    switch(form.id) {
      case 'local': {
        let s=Game.create(players[0],rounds,recentLetters());
        for(const name of players.slice(1))s=Game.move(s,-1,'join',{name});
        local=Game.move(s,0,'start',{round:0});
        dialog.close();localShow();break;
      }
      case 'create':case 'join': {
        const code=(values.get('code')||'').toUpperCase().replace(/[\s-]/g,'');
        if(form.id==='join'&&!/^[A-HJ-NP-Z2-9]{8}$/.test(code))return tell('请输入 8 位房间码，不含 I、O、0 和 1');
        if(!values.get('player').trim())return tell('请输入昵称');
        await online({name:players[0],code,rounds});break;
      }
      case 'clue': {
        const pair=[...form.querySelectorAll('.word')].map(w=>{
          const c=w.querySelector('input').value.trim();
          if(!Game.han.test(c)||c===view.mine)throw Error('每格填一个汉字，不能直接写隐字');
          return w.classList.contains('reverse')?'_'+c:c+'_';
        });
        if(pair[0].replace('_','')===pair[1].replace('_',''))return tell('请用两个不同的线索字');
        act('clue',{pair});break;
      }
      case 'guess': {
        const a=Object.fromEntries([...values].map(([k,v])=>[k,v.trim()]));
        if(Object.values(a).some(c=>c&&!Game.han.test(c)))return tell('每个答案只填一个汉字');
        if(Object.values(a).includes('')) {
          draft=a;
          show('还有空白答案',`<p>留空的题目将不得分。</p>${btn('继续填写','cancel')}${btn('确认提交','blank','')}`);
        }else submitGuess(a);
      }
    }
  }catch(e){error(e.message)}
});
document.addEventListener('change',e=>{
  if(e.target.name==='count')$('.names').innerHTML=names(+e.target.value,new FormData($('#local')).getAll('player'));
});
dialog.addEventListener('cancel',e=>{e.preventDefault();cancel()});
document.addEventListener('click',async e=>{
  const b=e.target.closest('button[data-do]');if(!b)return;
  const op=b.dataset.do;
  if(op!=='audio')tone(410);
  switch(op) {
    case 'audio':
      SeaAudio.toggle();break;
    case 'help':help();break;
    case 'cancel':cancel();break;
    case 'create':case 'join':case 'local':setup(op);break;
    case 'reveal':gate=false;display(view);break;
    case 'swap':b.previousElementSibling.classList.toggle('reverse');break;
    case 'blank':submitGuess(draft);break;
    case 'start':case 'next':act(op);break;
    case 'finish':
      show('结束并结算？',`<p>按这 ${view.round} 轮的累计得分揭晓最终排名。</p>${btn('继续游戏','cancel')}${btn('确认结算','confirm-finish','')}`);break;
    case 'confirm-finish':dialog.close();act('finish');break;
    case 'again':
      if(local){local=Game.move(Game.move(local,0,'reset'),0,'start',{round:0});localShow()}
      else act('reset');
      break;
    case 'copy':case 'invite':{
      const code=conn.session.code,link=op==='invite';
      const url=new URL(location.href);
      if(link&&url.protocol==='file:') {tell('本地文件无法分享链接，请分享房间码 '+code);break}
      url.hash=code;
      const content=link?url.href:code;
      try{await navigator.clipboard.writeText(content);tell(link?'邀请链接已复制':'房间码已复制')}
      catch{show('长按复制',`<input readonly value="${esc(content)}">`)}
      break;
    }
    case 'remove':conn.remove(+b.dataset.seat);break;
    case 'leave':
      if(!local && view.me!==0) {
        show('离开房间？',`<p>暂时离开会保留座位，其他人需要等你回来。用原昵称「${esc(conn.session.name)}」和房间码重新加入。</p>
          <button class="room-code" data-do="copy">${conn.session.code}${icon('copy')}</button>
          ${btn('继续游戏','cancel')}${btn('暂时离开，保留座位','away','')}
          <button class="sub" data-do="quit">退出座位，所有人重新开局</button>`);
      }else show('退出游戏？',`<p>${local?'本局进度将被清除。':'退出将解散房间，所有人都会回到首页。'}</p>${btn('继续游戏','cancel')}${btn('确认退出','quit','')}${!local&&view.phase!=='lobby'?'<button class="sub" data-do="reset">结束本局，返回房间</button>':''}`);
      break;
    case 'away':home('座位已保留，使用原昵称和房间码重新加入');break;
    case 'reset':dialog.close();act('reset');break;
    case 'quit':try{await conn?.leave()}finally{home()}break;
  }
});
const saved=read();
if(/^#[A-HJ-NP-Z2-9]{8}$/.test(location.hash)) {
  linkCode=location.hash.slice(1);
  history.replaceState(null,'',location.href.split('#')[0]);
}
if(linkCode&&saved?.session?.code!==linkCode)setup('join');
else if(saved?.local){local=saved.local;localShow()}
else if(saved?.session)online({saved:saved.session});
