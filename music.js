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
  const pref = 'wordsea-muted', volumePref = 'wordsea-volume';
  let ctx, output, music, echo, timer, next, index=0, muted=false, quiet=false;
  let level=60, mediaGain;
  try {
    muted = localStorage.getItem(pref)==='yes';
    const stored=Number(localStorage.getItem(volumePref));
    if(Number.isInteger(stored) && stored>0 && stored<=100)level=stored;
  } catch {}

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
  // 优先用系统媒体播放器。文件缺失、解码失败或加载超时则改用上面的合成器。
  const track=document.getElementById('soundtrack');
  let nativePlaying=false, fallback=false, initiated=false, loading, attempt=0;
  const playing=()=>!muted && !document.hidden &&
    (fallback ? ctx?.state==='running' && !!timer : nativePlaying && !track.paused);
  const notify=()=>document.dispatchEvent(new Event('sea-audio'));
  function initEffects() {
    if(ctx) {
      if(ctx.state!=='running')ctx.resume().catch(()=>{});
      return;
    }
    try {
      ctx=new (window.AudioContext||window.webkitAudioContext)();
      output=ctx.createGain(); output.connect(ctx.destination);
      music=ctx.createGain(); music.connect(output);
      applyVolume();
      echo=ctx.createDelay(); echo.delayTime.value=step*1.5;
      const wet=ctx.createGain();wet.gain.value=.13;
      music.connect(echo).connect(wet).connect(output);
      next=ctx.currentTime+.04;
      ctx.onstatechange=notify;
      if(ctx.state!=='running')ctx.resume().catch(()=>{});
    }catch{} // 即使设备不支持 Web Audio，仍可以播放音轨。
  }
  function synth() {
    clearTimeout(loading);
    fallback=true;
    track.pause();
    if(ctx && !timer) {
      schedule();
      timer=setInterval(schedule,90);
    }
    notify();
  }
  function start(userGesture=false) {
    if(muted || document.hidden)return;
    if(userGesture) {
      initiated=true;
      initEffects();
    }
    if(playing())return;
    if(fallback || track.error) {
      if(initiated)synth();
      return;
    }
    const id=++attempt;
    clearTimeout(loading);
    // 启动播放必须直接发生在点击回调里，不能先等待网络加载。
    const request=track.play();
    if(initiated)loading=setTimeout(()=>{
      if(id===attempt && !playing())synth();
    },4000);
    request?.catch(()=>{
      if(id!==attempt || muted || document.hidden)return;
      if(initiated)synth();
      else notify();
    });
  }
  track.addEventListener('playing',()=>{
    if(fallback || muted || document.hidden) {track.pause();return}
    clearTimeout(loading);
    nativePlaying=true;
    notify();
  });
  track.addEventListener('pause',()=>{nativePlaying=false;notify()});
  track.addEventListener('error',()=>{
    if(initiated && !muted && !document.hidden)synth();
  });
  function pause() {
    attempt++;
    clearTimeout(loading);
    clearInterval(timer);timer=null;
    nativePlaying=false;
    track.pause();
    ctx?.suspend().catch(()=>{});
    notify();
  }
  function applyVolume() {
    const gain=level/100;
    const target=gain*(quiet ? .6 : 1);
    if(!mediaGain) {
      try {track.volume=target} catch {}
      // 部分手机不允许直接调节媒体元素音量，改用 Web Audio 控制。
      if(ctx && Math.abs(track.volume-target)>.001 && location.protocol!=='file:') {
        try {
          const node=ctx.createGain();
          ctx.createMediaElementSource(track).connect(node).connect(output);
          mediaGain=node;
          track.volume=1;
        } catch {}
      }
    }
    if(mediaGain)mediaGain.gain.setTargetAtTime(quiet ? .6 : 1,ctx.currentTime,.04);
    if(output)output.gain.setTargetAtTime(gain,ctx.currentTime,.015);
    if(music)music.gain.setTargetAtTime(quiet ? 1.8 : 3.15,ctx.currentTime,.22);
  }
  function setVolume(value) {
    muted=value===0;
    if(!muted)level=value;
    try {
      localStorage.setItem(pref,muted?'yes':'no');
      localStorage.setItem(volumePref,String(level));
    } catch {}
    if(muted)pause();
    else {
      applyVolume();
      start(true);
    }
    notify();
  }
  function toggle() {
    // 静音时保留上一次非零音量，再按一下恢复。
    setVolume(playing()?0:level);
  }
  function effect(hz) {
    if(!ctx||muted||document.hidden)return;
    voice(output,ctx.currentTime,hz,.15,.1,'sine',true);
  }
  function soften(value) {
    quiet=value;
    applyVolume();
  }
  const unlock=e=>{
    if(!e.target.closest?.('.sound-tools'))start(true);
  };
  document.addEventListener('click',unlock,true);
  document.addEventListener('keydown',unlock,true);
  function resume() {
    if(muted||document.hidden)return;
    if(ctx)ctx.resume().catch(()=>{});
    start();
  }
  document.addEventListener('visibilitychange',()=>document.hidden ? pause() : resume());
  window.addEventListener('pagehide',pause);
  window.addEventListener('pageshow',resume);
  soften(false);
  return {toggle,setVolume,effect,soften,get volume(){return muted?0:level},
    get muted(){return muted},get playing(){return !!playing()}};
})();
