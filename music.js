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
  // 主配乐始终由原生播放器播放，Web Audio 只负责音效和备用旋律。
  const track=document.getElementById('soundtrack');
  const original=track.src;
  const notify=()=>document.dispatchEvent(new Event('sea-audio'));
  let hiddenPage=false, initiated=false, nativePlaying=false, fallback=false;
  let attempt=0, loading, pendingVolume;
  const active=()=>!muted && !hiddenPage && !document.hidden;
  const playing=()=>active() && (fallback ? ctx?.state==='running' && !!timer : nativePlaying && !track.paused);
  const gain=()=>level/100;
  const trackGain=()=>gain()*(quiet ? .6 : 1);
  function cancelTimeout() {
    clearTimeout(loading);
    loading=null;
  }

  // iPhone 的媒体音量可能只读。把单声道配乐按所选音量写成内存 WAV，
  // 仍走同一个 <audio>，不依赖实时 AudioContext 是否能出声。
  let scaleTrack=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  let recording, scaledURL, scaledGain, seekTo=0;
  function scaledWave(buffer, volume) {
    const samples=buffer.getChannelData(0);
    const bytes=samples.length*2;
    const data=new ArrayBuffer(44+bytes);
    const header=new DataView(data);
    const tag=(offset,text)=>{
      for(let i=0;i<text.length;i++)header.setUint8(offset+i,text.charCodeAt(i));
    };
    tag(0,'RIFF');header.setUint32(4,36+bytes,true);tag(8,'WAVEfmt ');
    header.setUint32(16,16,true);header.setUint16(20,1,true);header.setUint16(22,1,true);
    header.setUint32(24,buffer.sampleRate,true);header.setUint32(28,buffer.sampleRate*2,true);
    header.setUint16(32,2,true);header.setUint16(34,16,true);
    tag(36,'data');header.setUint32(40,bytes,true);
    const factor=32767*volume;
    for(let i=0;i<samples.length;i++) {
      header.setInt16(44+i*2,Math.max(-32768,Math.min(32767,samples[i]*factor)),true);
    }
    return URL.createObjectURL(new Blob([data],{type:'audio/wav'}));
  }
  function selectTrack(url,volume) {
    const previous=scaledURL;
    if(track.currentTime>0)seekTo=track.currentTime;
    attempt++;
    cancelTimeout();
    nativePlaying=false;
    scaledURL=url;
    scaledGain=volume;
    track.src=url||original;
    if(previous)URL.revokeObjectURL(previous);
  }
  track.addEventListener('loadedmetadata',()=>{
    if(seekTo>0 && seekTo<track.duration)track.currentTime=seekTo;
    seekTo=0;
  });
  function updateTrack() {
    if(!recording || !active() || fallback || scaledGain===trackGain())return;
    const volume=trackGain();
    const resume=initiated || !track.paused;
    try {
      selectTrack(scaledWave(recording,volume),volume);
    }catch{
      recording=null;
      return;
    }
    if(resume)playTrack();
  }
  async function prepareVolume() {
    if(!scaleTrack || location.protocol==='file:')return;
    try {
      const decoder=new OfflineAudioContext(1,1,44100);
      const response=await fetch(original);
      if(!response.ok)return;
      recording=await decoder.decodeAudioData(await response.arrayBuffer());
      updateTrack();
    }catch{} // 离线解码不可用时保留原始音轨。
  }

  function applyVolume(dragging=false) {
    if(!scaleTrack) {
      try {
        track.volume=trackGain();
        scaleTrack=Math.abs(track.volume-trackGain())>.001;
      } catch {scaleTrack=true}
    }
    clearTimeout(pendingVolume);
    if(dragging && !track.paused)pendingVolume=setTimeout(updateTrack,100);
    else updateTrack();
    if(ctx) {
      output.gain.setTargetAtTime(gain(),ctx.currentTime,.012);
      music.gain.setTargetAtTime(quiet?1.8:3.15,ctx.currentTime,.15);
    }
  }
  function initEffects() {
    try {
      if(!ctx) {
        const engine=new (window.AudioContext||window.webkitAudioContext)();
        output=engine.createGain();output.gain.value=gain();output.connect(engine.destination);
        music=engine.createGain();music.gain.value=quiet?1.8:3.15;music.connect(output);
        ctx=engine;
        ctx.onstatechange=notify;
        next=ctx.currentTime+.04;
      }
      if(ctx.state!=='running')ctx.resume().catch(notify);
    }catch{} // 合成器不可用不应打断原生配乐。
  }
  function synth() {
    if(!ctx || !active())return;
    cancelTimeout();
    fallback=true;
    track.pause();
    if(!timer) {
      schedule();
      timer=setInterval(schedule,90);
    }
    notify();
  }
  function failed(id,error) {
    if(id!==attempt || !active())return;
    cancelTimeout();
    nativePlaying=false;
    if(error?.name==='NotAllowedError')return notify();
    if(scaledURL) {
      recording=null;
      selectTrack(null);
      if(initiated)playTrack();
    }else if(initiated)synth();
    notify();
  }
  function playTrack() {
    if(!active() || fallback || (!track.paused && (nativePlaying || loading)))return;
    const id=++attempt;
    cancelTimeout();
    // 不等待网络、解码或 AudioContext，在用户手势中直接启动播放。
    try {
      track.play()?.catch(error=>failed(id,error));
      if(initiated)loading=setTimeout(()=>failed(id),5000);
    }catch(error){failed(id,error)}
  }
  track.addEventListener('playing',()=>{
    if(!active()||fallback){track.pause();return}
    cancelTimeout();
    nativePlaying=true;
    notify();
  });
  track.addEventListener('pause',()=>{
    if(track.paused){nativePlaying=false;notify()}
  });
  track.addEventListener('error',()=>{if(track.error)failed(attempt,track.error)});

  function start(userGesture=false) {
    if(!active())return;
    if(userGesture && !initiated) {
      initiated=true;
      try {if(navigator.audioSession)navigator.audioSession.type='playback'} catch {}
    }
    if(!fallback)playTrack();
    if(initiated)initEffects();
    if(fallback)synth();
  }
  function pause() {
    attempt++;
    cancelTimeout();
    clearTimeout(pendingVolume);
    clearInterval(timer);timer=null;
    track.pause();
    nativePlaying=false;
    ctx?.suspend().then(()=>{
      if(active() && ctx.state!=='running')return ctx.resume();
    }).catch(notify);
    notify();
  }
  function setVolume(value,dragging=false) {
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
      applyVolume(dragging);
      start(true);
    }
    notify();
  }
  function toggle() {
    setVolume(playing()?0:level);
  }
  function effect(hz) {
    if(!ctx||!active())return;
    voice(output,ctx.currentTime,hz,.15,.1,'sine',true);
  }
  function soften(value) {
    if(quiet===value)return;
    quiet=value;
    applyVolume();
  }
  const unlock=e=>{
    if(!e.target.closest?.('.sound-tools'))start(true);
  };
  document.addEventListener('click',unlock,true);
  document.addEventListener('keydown',unlock,true);
  function resume() {
    if(!active())return;
    applyVolume();
    start();
  }
  document.addEventListener('visibilitychange',()=>document.hidden ? pause() : resume());
  window.addEventListener('pagehide',()=>{hiddenPage=true;pause()});
  window.addEventListener('pageshow',()=>{hiddenPage=false;resume()});
  applyVolume();
  prepareVolume();
  return {toggle,setVolume,effect,soften,get volume(){return muted?0:level},
    get muted(){return muted},get playing(){return !!playing()}};
})();
