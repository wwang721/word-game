// Supabase 仅转发实时事件。这里仅可放公开的 publishable key。
const SUPABASE_URL = 'https://jjjzijxwggkzlqwbusvb.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_EhH_mQU_SkY9lUhz6M7-tw_OBKPVpG3';
const Room = (() => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  const curve = {name: 'ECDH', namedCurve: 'P-256'};
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  // 每个浏览器只保留近期的回座凭证，不保存房主密钥或题目。
  const seatKey='wordsea-seats-v1';
  function seatTicket(code,name,ticket) {
    try {
      const entries=JSON.parse(localStorage.getItem(seatKey)||'[]').filter(e=>e.expires>Date.now());
      const match=entries.find(e=>e.code===code && e.name===name);
      if(ticket===undefined)return match?.ticket;
      if(match?.ticket===ticket)return;
      const rest=entries.filter(e=>e!==match);
      if(ticket)rest.push({code,name,ticket,expires:Date.now()+24*3600000});
      localStorage.setItem(seatKey,JSON.stringify(rest.slice(-12)));
    }catch{} // 禁用本地存储时，仍可请房主确认。
  }
  async function roomCode(id) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', decode(id)));
    return [...digest.slice(0, 8)].map(n => alphabet[n % 32]).join('');
  }
  async function identity(saved) {
    if (!globalThis.crypto?.subtle) throw new Error('联机需要 HTTPS 或 localhost，请用安全链接打开');
    if (saved) return saved;
    const pair = await crypto.subtle.generateKey(curve, true, ['deriveKey']);
    return {
      id: encode(await crypto.subtle.exportKey('raw', pair.publicKey)),
      secret: await crypto.subtle.exportKey('jwk', pair.privateKey)
    };
  }

  // 一个房主负责发牌和判分，每个玩家只收到自己的加密视图。
  // sessionStorage 限于当前标签页，刷新后复用密钥，不把密钥放入邀请链接。
  class Connection {
    static async open({name, rounds, code, saved, recent}, callbacks) {
      const who = await identity(saved?.who);
      const owner = saved ? saved.owner : !code;
      const session = saved || {who, owner, name:name.trim(), code: code || await roomCode(who.id)};
      if(!owner && !saved)session.ticket=seatTicket(session.code,session.name);
      if (owner && !saved) Object.assign(session, {
        state: Game.create(name, rounds, recent), ids: [who.id], epoch: crypto.randomUUID()
      });
      const conn = new Connection(session, callbacks);
      conn.key = await crypto.subtle.importKey('jwk', who.secret, curve, false, ['deriveKey']);
      conn.connect();
      return conn;
    }
    constructor(session, callbacks) {
      this.session = session;
      this.cb = callbacks;
      this.topic = 'realtime:word-sea-v1-' + session.code;
      this.keys = new Map();
      this.serial = 0;
      this.lastSeen = new Map();
      this.started = Date.now();
      this.initial = true;
      this.timer = setInterval(() => this.tick(), 2000);
      this.wake = () => {
        if (document.hidden || this.closed) return;
        if (!this.ready || Date.now() - this.lastReply > 32000) this.connect();
        else if (this.session.owner) this.publish();
        else this.sync();
      };
      document.addEventListener('visibilitychange', this.wake);
      window.addEventListener('online', this.wake);
    }
    connect() {
      if (this.closed) return;
      this.socket?.close();
      this.ready = false;
      this.lastReply = this.lastBeat = Date.now();
      const ws = this.socket = new WebSocket(SUPABASE_URL.replace('https:', 'wss:') +
        '/realtime/v1/websocket?apikey=' + SUPABASE_PUBLISHABLE_KEY + '&vsn=1.0.0');
      ws.onopen = () => {
        if (this.socket !== ws) return;
        this.joinRef = String(++this.serial);
        this.send(this.topic, 'phx_join', {config: {private: false, broadcast: {self: false, ack: false},
          presence: {enabled: false, key: ''}, postgres_changes: []}}, this.joinRef);
      };
      ws.onmessage = e => {
        if (this.socket !== ws || this.closed || typeof e.data !== 'string' || e.data.length > 20000) return;
        const msg = JSON.parse(e.data);
        if (msg.event === 'phx_reply') {
          this.lastReply = Date.now();
          if (msg.ref !== this.joinRef) return;
          if (msg.payload.status !== 'ok') return this.fail('联机频道不可用，请检查项目的 Realtime 公开频道设置');
          this.ready = true;
          if (this.session.owner) {
            this.present();
            this.publish();
          } else this.sync();
        }
        if (msg.event === 'phx_error' || msg.event === 'phx_close') ws.close();
        if (msg.topic === this.topic && msg.event === 'broadcast' && msg.payload.event === 'sea') {
          // 公共频道上的无关数据、无效公钥和无法通过认证的密文一律忽略。
          this.receive(msg.payload.payload).catch(() => {});
        }
      };
      ws.onclose = () => {
        if (this.socket !== ws || this.closed) return;
        this.ready = false;
        this.cb.status('正在重连');
        clearTimeout(this.retry);
        this.retry = setTimeout(() => this.connect(), 2500);
      };
    }
    send(topic, event, payload, ref = String(++this.serial)) {
      if (!this.closed && this.socket?.readyState === 1)
        this.socket.send(JSON.stringify({topic, event, payload, ref, join_ref: topic === 'phoenix' ? null : this.joinRef}));
    }
    broadcast(body) {
      if (this.ready) this.send(this.topic, 'broadcast', {type: 'broadcast', event: 'sea',
        payload: {...body, from: this.session.who.id}});
    }
    async shared(id) {
      if (this.keys.has(id)) return this.keys.get(id);
      const pub = await crypto.subtle.importKey('raw', decode(id), curve, false, []);
      const key = await crypto.subtle.deriveKey({name: 'ECDH', public: pub}, this.key,
        {name: 'AES-GCM', length: 256}, false, ['encrypt','decrypt']);
      if (this.keys.size > 24) this.keys.clear();
      this.keys.set(id, key);
      return key;
    }
    async transmit(to, msg) {
      const key = await this.shared(to);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const bytes = encoder.encode(JSON.stringify({...msg, from: this.session.who.id, at: Date.now()}));
      const box = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, bytes);
      this.broadcast({to, iv: encode(iv), box: encode(box)});
    }
    async receive(packet) {
      const s = this.session;
      const {from, to, iv, box, hello} = packet;
      if (typeof from !== 'string' || from.length !== 88 || from === s.who.id) return;
      if (hello && s.owner) return this.broadcast({to: from, host: true});
      if (to !== s.who.id) return;
      if (packet.host && !s.owner && await roomCode(from) === s.code) {
        this.host = from;
        return this.sync();
      }
      if (!box || (!s.owner && from !== this.host)) return;
      const key = await this.shared(from);
      const msg = JSON.parse(decoder.decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: decode(iv)}, key, decode(box))));
      if (msg.from !== from || this.closed) return;
      if (s.owner) return this.handle(from, msg);
      this.lastHost = Date.now();
      if (msg.end) return this.fail(msg.end);
      if (msg.waiting && this.initial) {
        this.waiting=true;
        this.cb.status('等待房主确认回座');
        return;
      }
      if (msg.error && this.initial) return this.fail(msg.error);
      if (msg.error) this.cb.error(msg.error);
      if (msg.view && (!this.view || msg.view.rev >= this.view.rev)) {
        if(msg.ticket && s.ticket!==msg.ticket) {
          s.ticket=msg.ticket;
          seatTicket(s.code,s.name,s.ticket);
        }
        this.view = msg.view;
        this.epoch = msg.epoch;
        this.present();
      }
      if (msg.receipt === this.pending?.id || (this.pending && this.pending.rev < this.view?.rev &&
        this.view?.done?.includes(String(this.view.me)))) this.pending = null;
      this.cb.status('已连接');
    }
    // 重绑原座位，不走 leave / join，不重置分数、线索、猜测或其他玩家的轮次。
    reclaim(from, old) {
      const s=this.session, i=s.ids.indexOf(old);
      if(i<1 || this.closed || s.ids.includes(from))return;
      if(this.request?.old===old) {
        this.transmit(this.request.from,{error:'原玩家已恢复座位'});
        this.clearRequest();
      }
      s.ids[i]=from;
      this.lastSeen.delete(old);
      this.lastSeen.set(from,Date.now());
      this.receipts?.delete(old);
      delete s.tickets[old];
      s.tickets[from]=crypto.randomUUID();
      this.transmit(old,{end:'你的座位已在其他页面恢复'});
      this.update();
    }
    requestSeat(from,old,name) {
      if(this.request) {
        return this.transmit(from,this.request.from===from ? {waiting:true} : {error:'房主正在确认另一位玩家，请稍后重试'});
      }
      if(!this.cb.requestSeat)return this.transmit(from,{error:'这个昵称已经有人用了'});
      const request=this.request={from,old};
      const resolve=ok=>{
        if(this.request!==request)return;
        this.clearRequest();
        if(ok && this.session.ids.includes(old))this.reclaim(from,old);
        else this.transmit(from,{error:'未获房主确认，请核对昵称后重试'});
      };
      request.timer=setTimeout(()=>resolve(false),30000);
      this.transmit(from,{waiting:true});
      this.cb.requestSeat(name,resolve);
    }
    clearRequest() {
      if(!this.request)return;
      clearTimeout(this.request.timer);
      this.request=null;
      this.cb.closeRequest?.();
    }
    handle(from, msg) {
      const s = this.session;
      const i = s.ids.indexOf(from);
      const reply = body => this.transmit(from, {...body, receipt: msg.id});
      const snapshot = () => ({view: Game.view(s.state, i), epoch: s.epoch, ticket:s.tickets?.[from]});
      if (msg.action === 'sync') {
        s.tickets ||= {};
        if (i < 0) {
          if (msg.returning) return reply({end: '你已离开房间'});
          const seat=s.state.players.findIndex(p=>p.name===msg.name);
          if(seat===0)return reply({error:'房主请回到原来的游戏标签页'});
          if(seat>0) {
            const old=s.ids[seat];
            if(msg.ticket && msg.ticket===s.tickets[old])return this.reclaim(from,old);
            return this.requestSeat(from,old,s.state.players[seat].name);
          }
          try { s.state = Game.move(s.state, -1, 'join', {name: msg.name}); }
          catch (e) { return reply({error: e.message}); }
          s.ids.push(from);
          s.tickets[from]=crypto.randomUUID();
          this.lastSeen.set(from, Date.now());
          return this.update();
        }
        s.tickets[from] ||= crypto.randomUUID();
        this.lastSeen.set(from, Date.now());
        return reply(msg.rev === s.state.rev ? {} : snapshot());
      }
      if (i < 1) return;
      if (msg.action === 'leave') return this.remove(i);
      if (!['clue','guess'].includes(msg.action) || msg.epoch !== s.epoch) return reply(snapshot());
      if (this.receipts?.get(from) === msg.id) return reply(snapshot());
      try {
        s.state = Game.move(s.state, i, msg.action, msg.data);
        (this.receipts ||= new Map()).set(from, msg.id);
        this.update();
      } catch (e) { return reply({...snapshot(), error: e.message}); }
    }
    present() {
      const s = this.session;
      if (s.owner) this.view = Game.view(s.state, 0);
      this.initial = false;
      this.cb.state(this.view, s);
      this.cb.status('已连接');
    }
    publish() {
      const s = this.session;
      return Promise.all(s.ids.slice(1).map((id, k) =>
        this.transmit(id, {view: Game.view(s.state, k+1), epoch: s.epoch, ticket:s.tickets?.[id], receipt: this.receipts?.get(id)})));
    }
    update() {
      this.present();
      this.publish();
    }
    sync() {
      const s = this.session;
      this.lastSync = Date.now();
      if (!this.host) return this.broadcast({hello: true});
      this.transmit(this.host, {action: 'sync', name: s.name, rev: this.view?.rev, returning: !!s.joined, ticket:s.ticket});
    }
    tick() {
      const now = Date.now();
      if (this.initial && now - this.started > (this.waiting?45000:16000)) {
        if(this.waiting)return this.fail('回座确认超时，请重新加入');
        return this.fail(this.ready ? '没找到房间，请核对房间码，确认房主已打开游戏' : '连接超时，请检查网络或 Supabase 项目状态');
      }
      if (now - this.lastReply > 40000) return this.connect();
      if (!this.ready) return;
      if (now - this.lastBeat > 18000) {
        this.lastBeat = now;
        this.send('phoenix', 'heartbeat', {});
      }
      if (this.session.owner) return;
      if (!this.initial && now - this.lastHost > 28000) this.cb.status('等待房主重连');
      if (!this.host || now - this.lastSync > (this.initial || now - this.lastHost > 28000 ? 1500 : 12000)) this.sync();
      if (this.pending) {
        if (now - this.pending.sent > 14000) {
          this.pending = null;
          this.cb.error('尚未收到房主确认，请保持房主页面在前台并重试');
        } else this.transmit(this.host, this.pending);
      }
    }
    act(action, data) {
      const s = this.session;
      if (!this.ready) throw new Error('正在重连，请稍后再试');
      if (s.owner) {
        s.state = Game.move(s.state, 0, action, data);
        if (action === 'reset') s.epoch = crypto.randomUUID();
        this.update();
      } else {
        this.pending = {id: crypto.randomUUID(), sent: Date.now(), rev: this.view.rev, epoch: this.epoch, action, data};
        this.transmit(this.host, this.pending);
      }
    }
    remove(i) {
      const s = this.session;
      if (!s.owner || i < 1 || i >= s.ids.length) return;
      s.state = Game.move(s.state, i, 'leave');
      s.epoch = crypto.randomUUID();
      const id = s.ids.splice(i,1)[0];
      if(s.tickets)delete s.tickets[id];
      if(this.request?.old===id)this.clearRequest();
      this.transmit(id, {end: '已离开房间'});
      this.update();
    }
    async leave() {
      const s = this.session;
      if (s.owner) await Promise.all(s.ids.slice(1).map(id => this.transmit(id, {end: '房主已解散房间'})));
      else if (this.host) {
        seatTicket(s.code,s.name,null);
        await this.transmit(this.host, {action: 'leave'});
      }
      this.stop();
    }
    fail(message) {
      this.stop();
      this.cb.end(message);
    }
    stop() {
      this.closed = true;
      this.clearRequest();
      clearInterval(this.timer);
      clearTimeout(this.retry);
      document.removeEventListener('visibilitychange', this.wake);
      window.removeEventListener('online', this.wake);
      this.socket?.close();
    }
  }
  return Connection;
})();
