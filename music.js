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
  let ctx, output, music, timer, next, index=0, muted=false, quiet=false;
  let level=60;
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
  // 直接解码音轨，让配乐、备用合成器和音效都通过同一个总音量节点。
  const track=document.getElementById('soundtrack');
  const AudioEngine=window.AudioContext||window.webkitAudioContext;
  let source, loading=false, fallback=false, hiddenPage=false;
  const active=()=>!muted && !hiddenPage && !document.hidden;
  const playing=()=>active() && (AudioEngine ? ctx?.state==='running' : !track.paused);
  const notify=()=>document.dispatchEvent(new Event('sea-audio'));
  const volumeGain=()=>active() ? (level/100)**2 : 0;
  const musicGain=()=>fallback ? (quiet ? 1.8 : 3.15) : (quiet ? .6 : 1);

  function applyVolume() {
    if(!AudioEngine) {
      try {track.volume=volumeGain()*musicGain()} catch {}
      return;
    }
    if(!ctx)return;
    const now=ctx.currentTime;
    output.gain.setTargetAtTime(volumeGain(),now,.012);
    music.gain.setTargetAtTime(musicGain(),now,.15);
  }
  function synth() {
    if(!fallback) {
      fallback=true;
      music.gain.cancelScheduledValues(ctx.currentTime);
      music.gain.setValueAtTime(musicGain(),ctx.currentTime);
      const echo=ctx.createDelay(), wet=ctx.createGain();
      echo.delayTime.value=step*1.5;
      wet.gain.value=.13;
      music.connect(echo).connect(wet).connect(output);
      next=ctx.currentTime+.04;
    }
    if(active() && !timer) {
      schedule();
      timer=setInterval(schedule,90);
    }
  }
  async function loadRecording() {
    if(location.protocol==='file:')return synth();
    loading=true;
    const controller=new AbortController();
    const timeout=setTimeout(()=>{
      controller.abort();
      synth();
    },4000);
    try {
      const response=await fetch(track.src,{signal:controller.signal});
      if(!response.ok)throw Error('音轨加载失败');
      const buffer=await ctx.decodeAudioData(await response.arrayBuffer());
      if(fallback)return; // 解码超时后已经使用合成器，避免叠播。
      source=ctx.createBufferSource();
      source.buffer=buffer;
      source.loop=true;
      source.connect(music);
      source.start();
    }catch{
      synth();
    }finally{
      clearTimeout(timeout);
      loading=false;
      notify();
    }
  }
  function start(unlock=true) {
    if(!active())return;
    if(!AudioEngine) {
      applyVolume();
      if(track.paused)track.play().catch(notify);
      return;
    }
    if(!ctx) {
      ctx=new AudioEngine();
      output=ctx.createGain();
      output.gain.value=volumeGain();
      output.connect(ctx.destination);
      music=ctx.createGain();
      music.gain.value=musicGain();
      music.connect(output);
      ctx.onstatechange=notify;
    }
    // 手势回调内立即唤醒音频，加载或拖动期间只创建一条循环音轨。
    if(unlock && ctx.state!=='running')ctx.resume().catch(notify);
    if(fallback)synth();
    else if(!source && !loading)loadRecording();
  }
  if(!AudioEngine) {
    track.addEventListener('playing',notify);
    track.addEventListener('pause',notify);
  }
  function pause() {
    clearInterval(timer);
    timer=null;
    if(ctx) {
      output.gain.cancelScheduledValues(ctx.currentTime);
      output.gain.setValueAtTime(0,ctx.currentTime);
      // suspend 是异步的。若滑杆已经从 0 拉回，按最新状态重新唤醒。
      ctx.suspend().then(()=>{
        if(active() && ctx.state!=='running')return ctx.resume();
      }).catch(notify);
    }else track.pause();
    notify();
  }
  function setVolume(value) {
    if(!Number.isFinite(value))return;
    value=Math.max(0,Math.min(100,Math.round(value)));
    muted=value===0;
    if(!muted)level=value;
    try {
      localStorage.setItem(pref,muted?'yes':'no');
      localStorage.setItem(volumePref,String(level));
    } catch {}
    if(muted)pause();
    else {
      applyVolume();
      start();
    }
    notify();
  }
  function toggle() {
    // 静音时保留上一次非零音量，再按一下恢复。
    setVolume(playing()?0:level);
  }
  function effect(hz) {
    if(!ctx||!active())return;
    voice(output,ctx.currentTime,hz,.15,.1,'sine',true);
  }
  function soften(value) {
    quiet=value;
    applyVolume();
  }
  const unlock=e=>{
    if(!e.target.closest?.('.sound-tools'))start();
  };
  document.addEventListener('click',unlock,true);
  document.addEventListener('keydown',unlock,true);
  document.getElementById('volume').addEventListener('pointerup',()=>start());
  function resume() {
    if(!active())return;
    applyVolume();
    start(!!ctx);
  }
  document.addEventListener('visibilitychange',()=>document.hidden ? pause() : resume());
  window.addEventListener('pagehide',()=>{hiddenPage=true;pause()});
  window.addEventListener('pageshow',()=>{hiddenPage=false;resume()});
  return {toggle,setVolume,effect,soften,get volume(){return muted?0:level},
    get muted(){return muted},get playing(){return !!playing()}};
})();
