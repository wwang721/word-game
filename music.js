'use strict';

// 原创小曲《摇摇船》。6/8 拍，每小节六个八分音符，数字是 MIDI 音高，0 是休止。
const SeaAudio = (() => {
  const melody = [
    [74,78,81, 83,0,81], [78,0,76, 74,0,0], [71,0,74, 76,78,0], [76,0,0, 0,69,71],
    [74,0,78, 81,0,83], [85,0,83, 81,0,0], [78,76,74, 71,0,76], [74,0,0, 0,0,0],
    [0,71,74, 79,0,78], [76,0,74, 69,0,0], [71,0,74, 78,0,76], [81,0,0, 0,0,78],
    [79,0,78, 76,74,0], [78,0,76, 74,0,71], [69,0,71, 73,0,76], [74,0,0, 0,0,0],
    [83,0,81, 78,0,74], [76,0,0, 81,0,0], [79,78,76, 74,0,71], [69,0,0, 0,0,0],
    [71,0,74, 78,0,81], [76,0,73, 69,0,0], [71,74,76, 79,0,78], [76,0,0, 0,0,0],
    [74,0,78, 81,83,0], [78,0,76, 74,0,0], [71,0,74, 79,0,83], [81,0,0, 0,0,78],
    [79,0,76, 74,0,71], [69,0,74, 78,0,76], [74,0,73, 69,0,0], [74,0,0, 0,0,0]
  ];
  const chords = {
    D:[50,57,62,66,69], F:[42,57,61,66,69], G:[43,55,59,62,69],
    A:[45,57,61,64,71], B:[47,54,59,62,66], E:[40,55,59,64,67]
  };
  const harmony = 'DFGADAGD GDBAGFAD BAGDBAEA DFGAGFAD'.replaceAll(' ','');
  const step = 60 / (76 * 3);
  const pref = 'wordsea-muted';
  let ctx, output, music, echo, timer, next, index=0, muted=false, quiet=false;
  try { muted = localStorage.getItem(pref)==='yes' } catch {}

  function voice(bus, time, hz, duration, level, type='sine', slide=false) {
    const osc=ctx.createOscillator(), env=ctx.createGain();
    osc.type=type;
    osc.frequency.value=hz;
    if(slide)osc.frequency.exponentialRampToValueAtTime(hz*1.36,time+duration*.6);
    env.gain.setValueAtTime(0,time);
    env.gain.linearRampToValueAtTime(level,time+.012);
    env.gain.exponentialRampToValueAtTime(.0001,time+duration);
    osc.connect(env).connect(bus);
    osc.start(time);osc.stop(time+duration+.01);
  }
  const pitch = midi => 440 * 2 ** ((midi - 69)/12);
  function playStep(n,t) {
    const bar=Math.floor(n/6), beat=n%6, chord=chords[harmony[bar]];
    const lead=melody[bar][beat];
    if(lead) {
      const hz=pitch(lead);
      // 木琴的基音和短促泛音，弱拍放轻。
      voice(music,t,hz,1.55,beat%3===0 ? .085 : .061);
      voice(music,t,hz*2.003,.46,.017);
      voice(music,t,hz*4.01,.17,.006);
    }
    if(beat===0) voice(music,t,pitch(chord[0]),1.85,.069,'triangle');
    if(bar%8===7 && beat>=3) return;
    const string=(bar%2 ? [1,0,2,4,3,0] : [0,2,3,1,0,4])[beat];
    if(string) {
      const hz=pitch(chord[string]);
      voice(music,t+.015,hz,1.11,.033,'triangle');
      voice(music,t+.015,hz*2,.35,.009);
    }
  }
  function schedule() {
    if(ctx.state!=='running'||muted||document.hidden)return;
    next=Math.max(next,ctx.currentTime+.012);
    while(next<ctx.currentTime+.25) {
      playStep(index,next);
      next+=step;
      index=(index+1)%(melody.length*6);
    }
  }
  function start() {
    if(muted||document.hidden)return;
    try {
      if(!ctx) {
        ctx=new (window.AudioContext||window.webkitAudioContext)();
        output=ctx.createGain(); output.connect(ctx.destination);
        music=ctx.createGain(); music.gain.value=quiet ? .35 : .64; music.connect(output);
        echo=ctx.createDelay();echo.delayTime.value=step*1.5;
        const wet=ctx.createGain();wet.gain.value=.13;
        music.connect(echo).connect(wet).connect(output);
        next=ctx.currentTime+.04;
      }
      if(ctx.state!=='running')ctx.resume().catch(()=>{});
      if(!timer) {
        output.gain.setTargetAtTime(1,ctx.currentTime,.015);
        schedule();timer=setInterval(schedule,90);
      }
    }catch{} // 浏览器不支持音频时，仍能正常游戏。
  }
  function pause() {
    clearInterval(timer);timer=null;
    if(!ctx)return;
    output.gain.setTargetAtTime(0,ctx.currentTime,.006);
    ctx.suspend().catch(()=>{});
  }
  function toggle() {
    muted=!muted;
    try {localStorage.setItem(pref,muted?'yes':'no')}catch{}
    if(muted)pause();else start();
  }
  function effect(hz) {
    if(!ctx||muted||document.hidden)return;
    voice(output,ctx.currentTime,hz,.15,.043,'sine',true);
  }
  function soften(value) {
    quiet=value;
    if(music)music.gain.setTargetAtTime(quiet ? .35 : .64,ctx.currentTime,.22);
  }
  // 第一次交互时解锁手机浏览器音频。点静音键本身不会触发前奏。
  const unlock=e=>{if(!e.target.closest?.('[data-do="audio"]'))start()};
  document.addEventListener('click',unlock,true);
  document.addEventListener('keydown',unlock,true);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)pause();else if(ctx)start();
  });
  window.addEventListener('pagehide',pause);
  window.addEventListener('pageshow',()=>{if(ctx)start()});
  return {toggle,effect,soften,get muted(){return muted}};
})();
