// Afilia — aba "Edição" > Narração (texto -> voz profissional)
// Arquivo independente: não altera app.js. Usa API e SESSION do app.js e os helpers hideAllCards/setActiveNav.
(function () {
  'use strict';
  if (window.__narradorLoaded) return;
  window.__narradorLoaded = true;

  var KEY = 'wa_narrador';
  var PRESETS = {
    natural:   { a: 0,  q: 0,  u: 0,  v: 1 },
    vendedora: { a: 65, q: 0,  u: 20, v: 1.05 },
    gancho:    { a: 0,  q: 75, u: 25, v: 1 },
    urgente:   { a: 30, q: 0,  u: 85, v: 1.1 }
  };
  var S = { gender: 'F', voice: 'Kore', a: 0, q: 0, u: 0, v: 1, text: '', voices: null, history: [], busy: false, tick: null };
  var player = null;

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function load() { try { var d = JSON.parse(localStorage.getItem(KEY) || '{}'); ['gender', 'voice', 'a', 'q', 'u', 'v', 'text'].forEach(function (k) { if (d[k] !== undefined) S[k] = d[k]; }); } catch (e) {} }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ gender: S.gender, voice: S.voice, a: S.a, q: S.q, u: S.u, v: S.v, text: S.text })); } catch (e) {} }
  function auth() { return { 'Authorization': 'Bearer ' + SESSION.token, 'Content-Type': 'application/json' }; }
  function lastNarration() { var t = window._currentNarration; if (!t) { try { t = localStorage.getItem('wa_last_narration') || ''; } catch (e) { t = ''; } } return String(t || '').trim(); }

  function b64ToBlob(b64, mime) {
    var bin = atob(b64), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: mime || 'audio/wav' });
  }
  // ==MP3 BEGIN== Se o servidor mandar WAV, o app converte para MP3 aqui no celular.
  function loadLame() {
    if (window.lamejs && window.lamejs.Mp3Encoder) return Promise.resolve(true);
    return new Promise(function (res) {
      var sc = document.createElement('script'); sc.src = 'lame.min.js?v=20261129c';
      sc.onload = function () { res(!!(window.lamejs && window.lamejs.Mp3Encoder)); };
      sc.onerror = function () { res(false); };
      document.head.appendChild(sc);
    });
  }
  function wavBlobToMp3(blob) {
    return Promise.all([blob.arrayBuffer(), loadLame()]).then(function (r) {
      var buf = r[0]; if (!r[1] || buf.byteLength < 44) return null;
      var dv = new DataView(buf);
      if (dv.getUint32(0, false) !== 0x52494646) return null; // 'RIFF'
      var off = 12, fmt = null, dataOff = -1, dataLen = 0;
      while (off + 8 <= buf.byteLength) {
        var id = dv.getUint32(off, false), size = dv.getUint32(off + 4, true);
        if (id === 0x666d7420) { fmt = { ch: dv.getUint16(off + 10, true), sr: dv.getUint32(off + 12, true), bits: dv.getUint16(off + 22, true) }; }
        else if (id === 0x64617461) { dataOff = off + 8; dataLen = Math.min(size, buf.byteLength - dataOff); break; }
        off += 8 + size + (size % 2);
      }
      if (!fmt || dataOff < 0 || fmt.bits !== 16 || fmt.ch !== 1) return null;
      var pcm = new Int16Array(buf.slice(dataOff, dataOff + dataLen - (dataLen % 2)));
      var enc = new window.lamejs.Mp3Encoder(1, fmt.sr, 128), parts = [], BLOCK = 1152, i = 0;
      return new Promise(function (resolve, reject) {
        (function step() {
          try {
            var end = Math.min(i + BLOCK * 200, pcm.length); // cede o controle a cada ~14 s de áudio
            for (; i < end; i += BLOCK) { var b = enc.encodeBuffer(pcm.subarray(i, Math.min(i + BLOCK, pcm.length))); if (b.length) parts.push(new Uint8Array(b)); }
            if (i < pcm.length) return setTimeout(step, 0);
            var t = enc.flush(); if (t.length) parts.push(new Uint8Array(t));
            resolve(parts.length ? new Blob(parts, { type: 'audio/mpeg' }) : null);
          } catch (e) { reject(e); }
        })();
      });
    });
  }
  // ==MP3 END==
  // ==EXTRACT BEGIN== Extrai o áudio de um vídeo (tudo no aparelho) e entrega em MP3.
  function decodeAudioFile(buf) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return Promise.reject(new Error('NO_AUDIOCONTEXT'));
    var ctx = new AC();
    return new Promise(function (resolve, reject) {
      var done = false;
      function ok(ab) { if (done) return; done = true; try { ctx.close(); } catch (e) {} resolve(ab); }
      function bad(err) { if (done) return; done = true; try { ctx.close(); } catch (e) {} reject(err || new Error('DECODE')); }
      try {
        var pr = ctx.decodeAudioData(buf, ok, bad); // aceita as duas formas (Safari antigo usa callback)
        if (pr && pr.then) pr.then(ok, bad);
      } catch (e) { bad(e); }
    });
  }
  function toInt16(f32, peakRef) {
    var out = new Int16Array(f32.length), pk = peakRef.v;
    for (var i = 0; i < f32.length; i++) {
      var x = f32[i]; if (x > 1) x = 1; else if (x < -1) x = -1;
      var a = x < 0 ? -x : x; if (a > pk) pk = a;
      out[i] = x < 0 ? x * 32768 : x * 32767;
    }
    peakRef.v = pk; return out;
  }
  function audioBufferToMp3(ab, onProgress) {
    return loadLame().then(function (ready) {
      if (!ready) throw new Error('NO_LAME');
      var ch = Math.min(ab.numberOfChannels, 2), sr = ab.sampleRate, peak = { v: 0 };
      var L = toInt16(ab.getChannelData(0), peak), R = ch === 2 ? toInt16(ab.getChannelData(1), peak) : null;
      var enc = new window.lamejs.Mp3Encoder(ch, sr, 128), parts = [], BLOCK = 1152, i = 0, total = L.length;
      return new Promise(function (resolve, reject) {
        (function step() {
          try {
            var end = Math.min(i + BLOCK * 150, total);
            for (; i < end; i += BLOCK) {
              var l = L.subarray(i, Math.min(i + BLOCK, total));
              var b = ch === 2 ? enc.encodeBuffer(l, R.subarray(i, Math.min(i + BLOCK, total))) : enc.encodeBuffer(l);
              if (b.length) parts.push(new Uint8Array(b));
            }
            if (onProgress) onProgress(Math.min(100, Math.round(i / total * 100)));
            if (i < total) return setTimeout(step, 0);
            var t = enc.flush(); if (t.length) parts.push(new Uint8Array(t));
            if (!parts.length) return reject(new Error('EMPTY'));
            resolve({ blob: new Blob(parts, { type: 'audio/mpeg' }), duration: ab.duration || total / sr, channels: ch, silent: peak.v < 0.0005 });
          } catch (e) { reject(e); }
        })();
      });
    });
  }
  function extractAudioFromFile(file, onStage, onProgress) {
    if (onStage) onStage('read');
    return file.arrayBuffer().then(function (buf) {
      if (onStage) onStage('decode');
      return decodeAudioFile(buf);
    }).then(function (ab) {
      if (onStage) onStage('encode');
      return audioBufferToMp3(ab, onProgress);
    });
  }
  // ==EXTRACT END==
  // Nome do arquivo = começo do texto da narração (sem acento, minúsculas, com hifens)
  function nomeDoTexto(t) {
    var base = String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 5).join('-');
    if (base.length > 40) base = base.slice(0, 40).replace(/-[^-]*$/, '') || base.slice(0, 40);
    return base || 'narracao';
  }
  function fmtDur(s) { s = Math.round(s); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }

  // ── estilo da tela ────────────────────────────────────────────────────────
  function injectStyle() {
    if ($('narStyle')) return;
    var st = document.createElement('style'); st.id = 'narStyle';
    st.textContent =
      '#narradorSection .nar-card{background:#151515;border:1px solid rgba(255,255,255,.07);border-radius:20px;padding:16px;margin-bottom:14px;}' +
      '#narradorSection .nar-h{font-size:.95rem;font-weight:700;color:#fff;margin:0 0 4px;}' +
      '#narradorSection .nar-sub{font-size:.82rem;color:rgba(255,255,255,.5);margin:0 0 12px;line-height:1.4;}' +
      '#narradorSection textarea{width:100%;box-sizing:border-box;min-height:140px;border-radius:12px;padding:12px;font-size:.95rem;line-height:1.5;background:#1a1a1a;color:#fff;border:1px solid #333;resize:vertical;font-family:inherit;}' +
      '#narradorSection .nar-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center;}' +
      '#narradorSection .nar-chip{padding:8px 14px;border-radius:999px;background:rgba(255,255,255,.08);color:#fff;font-size:.85rem;font-weight:600;border:1px solid transparent;cursor:pointer;}' +
      '#narradorSection .nar-chip.on{background:rgba(255,29,29,.18);border-color:#ff1d1d;}' +
      '#narradorSection .nar-btn{display:block;width:100%;padding:14px;border-radius:12px;border:none;background:#ff1d1d;color:#fff;font-weight:700;font-size:1rem;cursor:pointer;margin-top:10px;text-align:center;text-decoration:none;box-sizing:border-box;}' +
      '#narradorSection .nar-btn.sec{background:rgba(255,255,255,.08);font-weight:600;}' +
      '#narradorSection .nar-btn:disabled{opacity:.5;}' +
      '#narradorSection .nar-voice{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:#1a1a1a;border:1px solid #2a2a2a;margin-top:8px;cursor:pointer;}' +
      '#narradorSection .nar-voice.on{border-color:#ff1d1d;background:rgba(255,29,29,.08);}' +
      '#narradorSection .nar-voice b{color:#fff;font-size:.95rem;}#narradorSection .nar-voice span{color:rgba(255,255,255,.5);font-size:.8rem;}' +
      '#narradorSection .nar-play{margin-left:auto;width:38px;height:38px;border-radius:50%;border:none;background:rgba(255,255,255,.1);color:#fff;font-size:15px;cursor:pointer;flex:none;}' +
      '#narradorSection .nar-sl{margin-top:12px;}' +
      '#narradorSection .nar-sl label{display:flex;justify-content:space-between;font-size:.85rem;color:#fff;font-weight:600;}' +
      '#narradorSection .nar-sl label i{font-style:normal;color:rgba(255,255,255,.55);font-weight:500;}' +
      '#narradorSection input[type=range]{width:100%;accent-color:#ff1d1d;margin-top:6px;}' +
      '#narradorSection audio{width:100%;margin-top:6px;}' +
      '#narradorSection .nar-msg{font-size:.88rem;margin-top:10px;line-height:1.4;}' +
      '#narradorSection .nar-bad{color:#f44336;}#narradorSection .nar-dim{color:rgba(255,255,255,.55);}#narradorSection .nar-ok{color:#4caf50;}' +
      '#narradorSection .nar-bar{height:8px;border-radius:99px;background:#2a2a2a;overflow:hidden;margin-top:12px;}#narradorSection .nar-bar i{display:block;height:100%;width:0;background:#ff1d1d;transition:width .2s;}' +
      '#narradorSection .nar-file{position:absolute;opacity:0;width:1px;height:1px;overflow:hidden;}' +
      '#narradorSection .mg-clip{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.06);margin-top:8px;font-size:.82rem;color:#fff;}#narradorSection .mg-clip b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;}#narradorSection .mg-clip button{flex:none;width:34px;height:34px;border:none;border-radius:8px;background:rgba(255,255,255,.1);color:#fff;font-size:.95rem;cursor:pointer;}' +
      '#narradorSection .mg-sel{width:100%;margin-top:8px;padding:12px;border-radius:12px;background:#1b1b1b;color:#fff;border:1px solid rgba(255,255,255,.12);font-size:.95rem;box-sizing:border-box;}' +
      '#narradorSection .mg-check{display:flex;align-items:center;gap:10px;margin-top:14px;font-size:.88rem;color:#fff;font-weight:600;cursor:pointer;}#narradorSection .mg-check input{width:20px;height:20px;accent-color:#ff1d1d;}' +
      '#narradorSection #mgResult video{width:100%;max-height:60vh;border-radius:12px;margin-top:12px;background:#000;}' +
      '#narradorSection .nar-hist{display:flex;align-items:center;gap:8px;padding:8px 0;border-top:1px solid rgba(255,255,255,.06);font-size:.82rem;color:rgba(255,255,255,.7);}' +
      '#narradorSection .nar-hist a,#narradorSection .nar-hist button{color:#ff6b6b;background:none;border:none;font-size:.82rem;cursor:pointer;text-decoration:underline;padding:0;}';
    document.head.appendChild(st);
  }

  function ensureSection() {
    var sec = $('narradorSection');
    if (sec) return sec;
    injectStyle();
    sec = document.createElement('div');
    sec.id = 'narradorSection';
    sec.style.display = 'none';
    sec.innerHTML =
      '<div class="inner-header">' +
        '<div class="inner-header-btn" id="narBack" title="Voltar"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg></div>' +
        '<span class="inner-header-title">Edição de vídeos</span>' +
      '</div>' +
      '<div class="shell" style="margin-top:12px;padding-bottom:110px;">' +
        '<div class="nar-card">' +
          '<p class="nar-h">Extrair áudio do vídeo</p>' +
          '<p class="nar-sub">Escolha um vídeo do celular e receba só o áudio em MP3. O vídeo não sai do seu aparelho.</p>' +
          '<input type="file" id="exaFile" class="nar-file" accept="video/*">' +
          '<label class="nar-btn" id="exaPick" for="exaFile" style="margin-top:0;">Escolher vídeo</label>' +
          '<div class="nar-bar" id="exaBar" style="display:none;"><i id="exaBarI"></i></div>' +
          '<div id="exaMsg" class="nar-msg"></div>' +
          '<div id="exaResult"></div>' +
        '</div>' +
        '<div class="nar-card">' +
          '<p class="nar-h">Narração</p>' +
          '<p class="nar-sub">Escreva ou cole o texto, escolha a voz e o tom. O áudio sai pronto para colocar por cima dos vídeos na sua edição.</p>' +
          '<textarea id="narText" placeholder="Digite o texto da narração..." maxlength="3500"></textarea>' +
          '<div class="nar-row"><span class="nar-dim" id="narCount" style="font-size:.8rem;"></span></div>' +
          '<div class="nar-row">' +
            '<button class="nar-chip" id="narUseLast" style="display:none;">Usar narração do último conteúdo</button>' +
            '<button class="nar-chip" id="narClear">Limpar</button>' +
          '</div>' +
        '</div>' +
        '<div class="nar-card">' +
          '<p class="nar-h">Voz</p>' +
          '<div class="nar-row" style="margin-top:0;">' +
            '<button class="nar-chip" data-g="F">Feminina</button><button class="nar-chip" data-g="M">Masculina</button>' +
          '</div>' +
          '<div id="narVoices"><p class="nar-sub" style="margin-top:10px;">Carregando vozes...</p></div>' +
        '</div>' +
        '<div class="nar-card">' +
          '<p class="nar-h">Tom da voz</p>' +
          '<div class="nar-row" style="margin-top:0;" id="narPresets">' +
            '<button class="nar-chip" data-p="natural">Natural</button><button class="nar-chip" data-p="vendedora">Vendedora</button>' +
            '<button class="nar-chip" data-p="gancho">Gancho (pergunta)</button><button class="nar-chip" data-p="urgente">Urgência</button>' +
          '</div>' +
          '<div class="nar-sl"><label>Afirmação <i id="narAv"></i></label><input type="range" id="narA" min="0" max="100" step="5"></div>' +
          '<div class="nar-sl"><label>Questionamento <i id="narQv"></i></label><input type="range" id="narQ" min="0" max="100" step="5"></div>' +
          '<div class="nar-sl"><label>Urgência <i id="narUv"></i></label><input type="range" id="narU" min="0" max="100" step="5"></div>' +
          '<div class="nar-sl"><label>Velocidade <i id="narVv"></i></label><input type="range" id="narV" min="0.8" max="1.3" step="0.05"></div>' +
        '</div>' +
        '<button class="nar-btn" id="narGo">Gerar narração</button>' +
        '<div id="narMsg" class="nar-msg"></div>' +
        '<div id="narResult"></div>' +
        '<div class="nar-card" id="narHistCard" style="display:none;margin-top:14px;"><p class="nar-h">Geradas agora há pouco</p><div id="narHist"></div></div>' +
        '<div class="nar-card" id="mgCard" style="margin-top:14px;">' +
          '<p class="nar-h">Juntar vídeos e colocar a narração</p>' +
          '<p class="nar-sub">Escolha os vídeos na ordem em que devem aparecer, escolha a narração e receba um vídeo único em 9:16. A montagem é feita no servidor, então você pode minimizar o app enquanto espera.</p>' +
          '<input type="file" id="mgFiles" class="nar-file" accept="video/*" multiple>' +
          '<label class="nar-btn" id="mgPick" for="mgFiles" style="margin-top:0;">Escolher vídeos</label>' +
          '<div id="mgClips"></div>' +
          '<div id="mgInfo" class="nar-msg nar-dim"></div>' +
          '<p class="nar-sub" style="margin:14px 0 0;">Narração</p>' +
          '<select id="mgNar" class="mg-sel"></select>' +
          '<input type="file" id="mgNarFile" class="nar-file" accept="audio/*">' +
          '<div class="nar-sl"><label>Volume da narração <i id="mgNvV"></i></label><input type="range" id="mgNv" min="0" max="150" step="5" value="100"></div>' +
          '<label class="mg-check"><input type="checkbox" id="mgKeep" checked> Manter o som original dos vídeos</label>' +
          '<div class="nar-sl" id="mgOvBox"><label>Volume do som original <i id="mgOvV"></i></label><input type="range" id="mgOv" min="0" max="100" step="5" value="20"></div>' +
          '<label class="mg-check"><input type="checkbox" id="mgFit"> Preencher a tela (corta as bordas)</label>' +
          '<button class="nar-btn" id="mgGo">Juntar vídeos</button>' +
          '<div class="nar-bar" id="mgBar" style="display:none;"><i id="mgBarI"></i></div>' +
          '<div id="mgMsg" class="nar-msg"></div>' +
          '<div id="mgResult"></div>' +
        '</div>' +
      '</div>';
    var anchor = $('appsSection');
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(sec, anchor.nextSibling); else document.body.appendChild(sec);
    bind(sec);
    return sec;
  }

  // ── extrair áudio: tela ────────────────────────────────────────────────
  function exaMsg(t, kind) { var m = $('exaMsg'); m.className = 'nar-msg' + (kind ? ' nar-' + kind : ''); m.textContent = t || ''; }
  function exaBar(p) { var b = $('exaBar'); if (p === null) { b.style.display = 'none'; return; } b.style.display = 'block'; $('exaBarI').style.width = p + '%'; }
  function fmtSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function onVideoPicked(ev) {
    var input = ev.target, file = input.files && input.files[0];
    input.value = ''; // permite escolher o mesmo vídeo de novo
    if (!file || S.exaBusy) return;
    S.exaBusy = true; $('exaResult').innerHTML = '';
    $('exaPick').style.opacity = '.5'; $('exaPick').style.pointerEvents = 'none';
    var tmo = null;
    exaBar(5); exaMsg('Lendo "' + file.name + '" (' + fmtSize(file.size) + ')...', 'dim');
    extractAudioFromFile(file, function (stage) {
      if (stage === 'decode') { exaBar(25); exaMsg('Extraindo o áudio do vídeo... (pode levar alguns segundos)', 'dim'); }
      if (stage === 'encode') { exaBar(50); exaMsg('Convertendo para MP3...', 'dim'); }
    }, function (p) { exaBar(50 + Math.round(p / 2)); }).then(function (r) {
      var base = nomeDoTexto(file.name.replace(/\.[^.]+$/, '')), name = base + '-audio.mp3';
      var item = { url: URL.createObjectURL(r.blob), blob: r.blob, name: name, ext: 'mp3', mime: 'audio/mpeg', dur: r.duration, when: new Date(), preview: file.name };
      if (S.exaItem) { try { URL.revokeObjectURL(S.exaItem.url); } catch (e) {} }
      S.exaItem = item;
      exaBar(100);
      if (r.silent) exaMsg('Pronto, mas o áudio está em silêncio. Esse vídeo pode ter sido gravado sem som.', 'bad');
      else exaMsg('Áudio extraído! Duração ' + fmtDur(r.duration) + ' · MP3' + (r.channels === 2 ? ' estéreo' : '') + ' · ' + fmtSize(r.blob.size) + '.', 'ok');
      var box = $('exaResult');
      box.innerHTML = '<audio controls src="' + item.url + '"></audio>' + actions(item);
      var sh = box.querySelector('[data-share]');
      if (sh) sh.onclick = function () {
        try { navigator.share({ files: [new File([item.blob], item.name, { type: item.mime })], title: 'Áudio do vídeo' }).catch(function () {}); } catch (e) {}
      };
      tmo = setTimeout(function () { exaBar(null); }, 800);
      mgRefreshNar();
    }).catch(function (e) {
      exaBar(null);
      var m = String((e && e.message) || '');
      if (m === 'NO_LAME') exaMsg('Não consegui carregar o conversor de MP3. Confira a internet e tente de novo.', 'bad');
      else exaMsg('Não consegui tirar o áudio deste vídeo. Ele pode estar sem som, ser muito grande para este aparelho ou estar num formato que o celular não lê. Tente um vídeo menor, em MP4.', 'bad');
    }).then(function () {
      S.exaBusy = false; $('exaPick').style.opacity = ''; $('exaPick').style.pointerEvents = '';
    });
  }

  // ── juntar vídeos e colocar a narração ──────────────────────────────────
  var MG_MAX_CLIPS = 8, MG_MAX_SEC = 180, MG_MAX_FILE = 250 * 1024 * 1024, MG_KEY = 'wa_merge_job';
  var MG = { clips: [], narKey: 'none', narFile: null, narFileDur: 0, busy: false, item: null };
  function mgTotal() { return MG.clips.reduce(function (t, c) { return t + (c.dur || 0); }, 0); }
  function mgAuthH() { return { 'Authorization': 'Bearer ' + SESSION.token }; }
  function mgMsg(t, kind) { var m = $('mgMsg'); if (!m) return; m.className = 'nar-msg' + (kind ? ' nar-' + kind : ''); m.textContent = t || ''; }
  function mgBar(p) { var b = $('mgBar'); if (!b) return; if (p === null) { b.style.display = 'none'; return; } b.style.display = 'block'; $('mgBarI').style.width = p + '%'; }
  function mgNarInfo() {
    var k = MG.narKey;
    if (k === 'file' && MG.narFile) return { blob: MG.narFile, name: MG.narFile.name, dur: MG.narFileDur, text: MG.narFile.name.replace(/\.[^.]+$/, '') };
    if (k === 'exa' && S.exaItem) return { blob: S.exaItem.blob, name: S.exaItem.name, dur: S.exaItem.dur, text: S.exaItem.preview.replace(/\.[^.]+$/, '') };
    if (k.charAt(0) === 'h' && S.history[Number(k.slice(1))]) { var h = S.history[Number(k.slice(1))]; return { blob: h.blob, name: h.name, dur: h.dur, text: h.preview }; }
    return null;
  }
  function mgRefreshNar() {
    var sel = $('mgNar'); if (!sel) return;
    var opts = [['none', 'Sem narração']];
    S.history.forEach(function (h, i) { opts.push(['h' + i, 'Narração: ' + h.preview + '… (' + fmtDur(h.dur) + ')']); });
    if (S.exaItem) opts.push(['exa', 'Áudio extraído: ' + S.exaItem.preview + ' (' + fmtDur(S.exaItem.dur) + ')']);
    opts.push(['file', MG.narFile ? 'Arquivo: ' + MG.narFile.name : 'Escolher um áudio do celular...']);
    if (!opts.some(function (o) { return o[0] === MG.narKey; })) MG.narKey = 'none';
    sel.innerHTML = opts.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === MG.narKey ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
    mgRender();
  }
  function mgRender() {
    var box = $('mgClips'); if (!box) return;
    box.innerHTML = MG.clips.map(function (c, i) {
      return '<div class="mg-clip"><span class="nar-dim">' + (i + 1) + '</span><b>' + esc(c.name) + '</b><span class="nar-dim">' + (c.dur ? fmtDur(c.dur) : '?') + ' · ' + fmtSize(c.size) + '</span>' +
        '<button data-mgup="' + i + '" title="Subir">▲</button><button data-mgdn="' + i + '" title="Descer">▼</button><button data-mgrm="' + i + '" title="Remover">✕</button></div>';
    }).join('');
    var n = MG.clips.length, tot = mgTotal(), nar = mgNarInfo(), info = $('mgInfo'), bad = false, txt = '';
    if (!n) txt = 'Nenhum vídeo escolhido ainda.';
    else {
      txt = n + (n > 1 ? ' vídeos' : ' vídeo') + ' · total ' + fmtDur(tot);
      if (tot > MG_MAX_SEC) { txt += '. O máximo é ' + MG_MAX_SEC + ' s no total: remova algum vídeo.'; bad = true; }
      else if (nar && nar.dur && nar.dur > tot + 0.5) txt += '. A narração (' + fmtDur(nar.dur) + ') é maior que os vídeos: o final dela será cortado.';
    }
    info.className = 'nar-msg ' + (bad ? 'nar-bad' : 'nar-dim'); info.textContent = txt;
    $('mgNvV').textContent = $('mgNv').value + '%'; $('mgOvV').textContent = $('mgOv').value + '%';
    $('mgOvBox').style.opacity = $('mgKeep').checked ? '' : '.4';
    $('mgGo').disabled = MG.busy || !n || bad;
  }
  function mgLoadDur(c) {
    try {
      var v = document.createElement('video'), u = URL.createObjectURL(c.file);
      var done = function () { try { URL.revokeObjectURL(u); } catch (e) {} mgRender(); };
      v.preload = 'metadata'; v.muted = true;
      v.onloadedmetadata = function () { c.dur = isFinite(v.duration) ? v.duration : 0; done(); };
      v.onerror = done; v.src = u;
    } catch (e) {}
  }
  function mgSetBusy(b) { MG.busy = b; $('mgPick').style.opacity = b ? '.5' : ''; $('mgPick').style.pointerEvents = b ? 'none' : ''; mgRender(); }
  function mgFail(text) { try { localStorage.removeItem(MG_KEY); } catch (e) {} mgBar(null); mgMsg(text, 'bad'); mgSetBusy(false); }
  function mgOnPick(ev) {
    var input = ev.target, files = Array.prototype.slice.call(input.files || []); input.value = '';
    var skipped = '';
    files.forEach(function (f) {
      if (MG.clips.length >= MG_MAX_CLIPS) { skipped = 'Máximo de ' + MG_MAX_CLIPS + ' vídeos.'; return; }
      if (!/^video\//.test(f.type) && !/\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(f.name)) { skipped = '"' + f.name + '" não parece ser um vídeo.'; return; }
      if (f.size > MG_MAX_FILE) { skipped = '"' + f.name + '" passa de 250 MB.'; return; }
      var c = { file: f, name: f.name, size: f.size, dur: 0 }; MG.clips.push(c); mgLoadDur(c);
    });
    mgMsg(skipped, skipped ? 'bad' : ''); mgRender();
  }
  function mgOnList(ev) {
    var t = ev.target, i;
    if ((i = t.getAttribute && t.getAttribute('data-mgup')) !== null && i !== undefined) { i = Number(i); if (i > 0) { var a = MG.clips[i]; MG.clips[i] = MG.clips[i - 1]; MG.clips[i - 1] = a; } mgRender(); }
    else if ((i = t.getAttribute && t.getAttribute('data-mgdn')) !== null && i !== undefined) { i = Number(i); if (i < MG.clips.length - 1) { var b = MG.clips[i]; MG.clips[i] = MG.clips[i + 1]; MG.clips[i + 1] = b; } mgRender(); }
    else if ((i = t.getAttribute && t.getAttribute('data-mgrm')) !== null && i !== undefined) { MG.clips.splice(Number(i), 1); mgRender(); }
  }
  function mgOnNar() {
    var v = $('mgNar').value; MG.narKey = v;
    if (v === 'file') { $('mgNarFile').click(); }
    mgRender();
  }
  function mgOnNarFile(ev) {
    var input = ev.target, f = input.files && input.files[0]; input.value = '';
    if (!f) return;
    MG.narFile = f; MG.narFileDur = 0; MG.narKey = 'file';
    try {
      var a = document.createElement('audio'), u = URL.createObjectURL(f);
      a.preload = 'metadata';
      a.onloadedmetadata = function () { MG.narFileDur = isFinite(a.duration) ? a.duration : 0; try { URL.revokeObjectURL(u); } catch (e) {} mgRender(); };
      a.onerror = function () { try { URL.revokeObjectURL(u); } catch (e) {} };
      a.src = u;
    } catch (e) {}
    mgRefreshNar();
  }
  function mgStart() {
    if (MG.busy || !MG.clips.length) return;
    if (mgTotal() > MG_MAX_SEC) return;
    if (MG.narKey === 'file' && !MG.narFile) { mgMsg('Escolha o arquivo de áudio ou mude para "Sem narração".', 'bad'); return; }
    var nar = mgNarInfo(), fd = new FormData();
    MG.clips.forEach(function (c) { fd.append('videos', c.file, c.name); });
    if (nar) fd.append('narration', nar.blob, nar.name);
    fd.append('opts', JSON.stringify({ keepOriginal: $('mgKeep').checked, originalVolume: Number($('mgOv').value), narrationVolume: Number($('mgNv').value), fit: $('mgFit').checked ? 'cover' : 'contain' }));
    var base = nomeDoTexto(nar ? nar.text : MG.clips[0].name.replace(/\.[^.]+$/, '')) + '-final';
    fd.append('name', base);
    $('mgResult').innerHTML = '';
    mgSetBusy(true); mgBar(2); mgMsg('Enviando os vídeos...', 'dim');
    var xhr = new XMLHttpRequest();
    xhr.open('POST', API + '/api/videoedit/merge');
    xhr.setRequestHeader('Authorization', 'Bearer ' + SESSION.token);
    xhr.upload.onprogress = function (e) {
      if (!e.lengthComputable) return;
      var p = Math.round(e.loaded / e.total * 100); mgBar(Math.max(2, Math.round(p * 0.35))); mgMsg('Enviando os vídeos... ' + p + '%', 'dim');
    };
    xhr.onload = function () {
      var d = {}; try { d = JSON.parse(xhr.responseText); } catch (e) {}
      if (xhr.status === 202 && d.jobId) {
        try { localStorage.setItem(MG_KEY, JSON.stringify({ id: d.jobId, name: base, at: Date.now() })); } catch (e) {}
        mgPoll(d.jobId, base);
      } else mgFail(d.error || 'Não consegui enviar os vídeos. Tente de novo.');
    };
    xhr.onerror = function () { mgFail('Sem conexão. Confira a internet e tente de novo.'); };
    xhr.onabort = xhr.onerror;
    xhr.send(fd);
  }
  function mgPoll(jobId, base) {
    var fails = 0, t0 = Date.now();
    (function tick() {
      if (Date.now() - t0 > 15 * 60 * 1000) return mgFail('A montagem demorou demais. Tente de novo com menos vídeos.');
      fetch(API + '/api/videoedit/merge/' + jobId, { headers: mgAuthH() })
        .then(function (r) { return r.json().then(function (d) { return { status: r.status, ok: r.ok, d: d }; }); })
        .then(function (res) {
          fails = 0; var d = res.d || {};
          if (res.status === 404) return mgFail(d.error || 'A montagem expirou. Monte de novo.');
          if (res.status === 401) return mgFail('Sua sessão expirou. Entre de novo e repita.');
          if (!res.ok) throw new Error('http');
          if (d.status === 'error') return mgFail(d.error || 'Não consegui juntar os vídeos.');
          if (d.status === 'done') return mgDone(jobId, base);
          if (d.status === 'queued') { mgBar(36); mgMsg('Na fila... posição ' + d.position + '. Pode minimizar o app.', 'dim'); }
          else { mgBar(35 + Math.round((d.progress || 0) * 0.65)); mgMsg('Montando o vídeo... ' + (d.progress || 0) + '%', 'dim'); }
          setTimeout(tick, 3000);
        })
        .catch(function () {
          if (++fails > 20) return mgFail('Sem conexão com o servidor. Abra a tela de novo para retomar.');
          mgMsg('Sem conexão, tentando de novo...', 'dim'); setTimeout(tick, 4000);
        });
    })();
  }
  function mgDone(jobId, base) {
    mgBar(98); mgMsg('Baixando o vídeo pronto...', 'dim');
    fetch(API + '/api/videoedit/merge/' + jobId + '/download', { headers: mgAuthH() })
      .then(function (r) { if (!r.ok) throw new Error('http'); return r.blob(); })
      .then(function (blob) {
        try { localStorage.removeItem(MG_KEY); } catch (e) {}
        if (MG.item) { try { URL.revokeObjectURL(MG.item.url); } catch (e) {} }
        var item = { url: URL.createObjectURL(blob), blob: blob, name: base + '.mp4', mime: 'video/mp4' };
        MG.item = item; mgBar(100);
        mgMsg('Vídeo pronto! ' + fmtSize(blob.size) + ' · MP4 9:16.', 'ok');
        var canShare = false;
        try { canShare = !!(navigator.canShare && navigator.canShare({ files: [new File([blob], item.name, { type: item.mime })] })); } catch (e) {}
        var box = $('mgResult');
        box.innerHTML = '<video controls playsinline src="' + item.url + '"></video>' +
          '<a class="nar-btn" href="' + item.url + '" download="' + esc(item.name) + '">Baixar vídeo (.mp4)</a>' +
          (canShare ? '<button class="nar-btn sec" data-mgshare="1">Compartilhar</button>' : '');
        var sh = box.querySelector('[data-mgshare]');
        if (sh) sh.onclick = function () { try { navigator.share({ files: [new File([blob], item.name, { type: item.mime })], title: 'Vídeo pronto' }).catch(function () {}); } catch (e) {} };
        setTimeout(function () { mgBar(null); }, 800);
        mgSetBusy(false);
      })
      .catch(function () { mgFail('O vídeo ficou pronto, mas não consegui baixar. Abra a tela de novo para tentar outra vez.'); });
  }
  // se o app foi fechado no meio, retoma a montagem que continuou no servidor
  function mgResume() {
    if (MG.busy) return;
    var raw = null; try { raw = JSON.parse(localStorage.getItem(MG_KEY) || 'null'); } catch (e) {}
    if (!raw || !raw.id) return;
    if (Date.now() - (raw.at || 0) > 19 * 60 * 1000) { try { localStorage.removeItem(MG_KEY); } catch (e) {} return; }
    mgSetBusy(true); mgBar(40); mgMsg('Retomando a montagem que ficou em andamento...', 'dim');
    mgPoll(raw.id, raw.name || 'video-final');
  }
  function bindMerge() {
    $('mgFiles').addEventListener('change', mgOnPick);
    $('mgClips').addEventListener('click', mgOnList);
    $('mgNar').addEventListener('change', mgOnNar);
    $('mgNarFile').addEventListener('change', mgOnNarFile);
    $('mgNv').addEventListener('input', mgRender); $('mgOv').addEventListener('input', mgRender);
    $('mgKeep').addEventListener('change', mgRender);
    $('mgGo').addEventListener('click', mgStart);
    mgRefreshNar();
  }

  // ── eventos ──────────────────────────────────────────────────────────────
  function bind(sec) {
    $('narBack').onclick = function () { if (typeof showDash === 'function') showDash(); };
    $('exaFile').addEventListener('change', onVideoPicked);
    bindMerge();
    $('narText').addEventListener('input', function () { S.text = this.value; save(); counter(); });
    $('narClear').onclick = function () { S.text = ''; $('narText').value = ''; save(); counter(); };
    $('narUseLast').onclick = function () { var t = lastNarration(); if (t) { S.text = t; $('narText').value = t; save(); counter(); } };
    sec.addEventListener('click', function (e) {
      var g = e.target.closest && e.target.closest('[data-g]');
      if (g) { S.gender = g.getAttribute('data-g'); ensureVoiceForGender(); save(); renderVoices(); chips(); return; }
      var p = e.target.closest && e.target.closest('[data-p]');
      if (p) { var pr = PRESETS[p.getAttribute('data-p')]; S.a = pr.a; S.q = pr.q; S.u = pr.u; S.v = pr.v; save(); sliders(); return; }
      var pl = e.target.closest && e.target.closest('[data-sample]');
      if (pl) { e.stopPropagation(); playSample(pl.getAttribute('data-sample'), pl); return; }
      var vc = e.target.closest && e.target.closest('[data-voice]');
      if (vc) { S.voice = vc.getAttribute('data-voice'); save(); renderVoices(); }
    });
    [['narA', 'a'], ['narQ', 'q'], ['narU', 'u'], ['narV', 'v']].forEach(function (x) {
      $(x[0]).addEventListener('input', function () { S[x[1]] = Number(this.value); save(); sliderLabels(); });
    });
    $('narGo').onclick = generate;
  }

  function counter() { var n = (S.text || '').length; $('narCount').textContent = n ? n + ' / 3500 caracteres' : ''; }
  function chips() {
    var els = document.querySelectorAll('#narradorSection [data-g]');
    for (var i = 0; i < els.length; i++) els[i].classList.toggle('on', els[i].getAttribute('data-g') === S.gender);
  }
  function sliderLabels() {
    $('narAv').textContent = S.a + '%'; $('narQv').textContent = S.q + '%'; $('narUv').textContent = S.u + '%'; $('narVv').textContent = Number(S.v).toFixed(2).replace(/0$/, '') + 'x';
  }
  function sliders() { $('narA').value = S.a; $('narQ').value = S.q; $('narU').value = S.u; $('narV').value = S.v; sliderLabels(); }

  // ── vozes ────────────────────────────────────────────────────────────────
  function voicesOf(g) {
    if (!S.voices) return { rec: [], lib: [] };
    return { rec: S.voices.recomendadas.filter(function (v) { return v.genero === g; }), lib: S.voices.biblioteca.filter(function (v) { return v.genero === g; }) };
  }
  function ensureVoiceForGender() {
    var vs = voicesOf(S.gender), all = vs.rec.concat(vs.lib);
    if (all.length && !all.some(function (v) { return v.id === S.voice; })) S.voice = all[0].id;
  }
  function voiceRow(v) {
    return '<div class="nar-voice' + (v.id === S.voice ? ' on' : '') + '" data-voice="' + esc(v.id) + '"><div><b>' + esc(v.nome) + '</b><br><span>' + esc(v.desc || '') + '</span></div>' +
      '<button class="nar-play" data-sample="' + esc(v.id) + '" title="Ouvir amostra">▶</button></div>';
  }
  function renderVoices() {
    var box = $('narVoices');
    if (!S.voices) { box.innerHTML = '<p class="nar-sub" style="margin-top:10px;">Carregando vozes...</p>'; return; }
    var vs = voicesOf(S.gender), html = '';
    html += vs.rec.map(voiceRow).join('');
    if (vs.lib.length) html += '<p class="nar-sub" style="margin:14px 0 0;">Mais vozes em português do Brasil</p>' + vs.lib.map(voiceRow).join('');
    box.innerHTML = html || '<p class="nar-sub" style="margin-top:10px;">Nenhuma voz disponível agora.</p>';
  }
  function loadVoices() {
    if (S.voices) { renderVoices(); return; }
    fetch(API + '/api/narration/voices', { headers: auth() }).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Erro'); return d; }); })
      .then(function (d) { S.voices = { recomendadas: d.recomendadas || [], biblioteca: d.biblioteca || [] }; ensureVoiceForGender(); chips(); renderVoices(); })
      .catch(function () { $('narVoices').innerHTML = '<p class="nar-sub nar-bad" style="margin-top:10px;">Não consegui carregar as vozes. <a href="#" id="narRetry" style="color:#ff6b6b;">Tentar de novo</a></p>'; var r = $('narRetry'); if (r) r.onclick = function (e) { e.preventDefault(); loadVoices(); }; });
  }

  function toneBody() { return { afirmacao: S.a, questionamento: S.q, urgencia: S.u, velocidade: S.v }; }

  function playBlob(blob) {
    if (player) { try { player.pause(); } catch (e) {} }
    player = new Audio(URL.createObjectURL(blob));
    var p = player.play(); if (p && p.catch) p.catch(function () {});
  }
  function playSample(voice, btn) {
    var old = btn.textContent; btn.textContent = '…'; btn.disabled = true;
    var body = toneBody(); body.voice = voice;
    fetch(API + '/api/narration/sample', { method: 'POST', headers: auth(), body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Erro'); return d; }); })
      .then(function (d) { playBlob(b64ToBlob(d.audio, d.mime)); })
      .catch(function (e) { msg(e.message, 'bad'); })
      .then(function () { btn.textContent = old; btn.disabled = false; });
  }

  // ── gerar ────────────────────────────────────────────────────────────────
  function msg(t, kind) { var m = $('narMsg'); m.className = 'nar-msg' + (kind ? ' nar-' + kind : ''); m.textContent = t || ''; }
  function generate() {
    if (S.busy) return;
    var text = (S.text || '').trim();
    if (!text) { msg('Escreva o texto da narração primeiro.', 'bad'); return; }
    S.busy = true; var btn = $('narGo'); btn.disabled = true; btn.textContent = 'Gerando...';
    var t0 = Date.now();
    msg('Gerando narração...', 'dim');
    S.tick = setInterval(function () {
      var s = Math.round((Date.now() - t0) / 1000);
      msg('Gerando narração... ' + s + ' s' + (s > 20 ? ' (o servidor pode estar acordando, aguarde)' : ''), 'dim');
    }, 1000);
    var body = toneBody(); body.text = text; body.voice = S.voice;
    fetch(API + '/api/narration/generate', { method: 'POST', headers: auth(), body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Erro ao gerar a narração'); return d; }); })
      .then(function (d) {
        var blob = b64ToBlob(d.audio, d.mime);
        var ext = d.ext || (/mpeg|mp3/i.test(d.mime || '') ? 'mp3' : 'wav');
        if (ext !== 'wav') return { d: d, blob: blob, ext: ext };
        msg('Convertendo para MP3...', 'dim');
        return wavBlobToMp3(blob).catch(function () { return null; }).then(function (mp3) {
          return mp3 ? { d: d, blob: mp3, ext: 'mp3' } : { d: d, blob: blob, ext: 'wav' };
        });
      })
      .then(function (r) {
        var d = r.d, blob = r.blob, ext = r.ext;
        var stamp = new Date(); var baseName = nomeDoTexto(text), name = baseName + '.' + ext, k = 2;
        while (S.history.some(function (h) { return h.name === name; })) { name = baseName + '-' + k + '.' + ext; k++; }
        var item = { url: URL.createObjectURL(blob), blob: blob, name: name, ext: ext, mime: blob.type || (ext === 'mp3' ? 'audio/mpeg' : 'audio/wav'), dur: d.durationSec, when: stamp, preview: text.slice(0, 40) };
        S.history.unshift(item); S.history = S.history.slice(0, 5);
        msg('Pronta! Duração ' + fmtDur(d.durationSec) + ' · ' + ext.toUpperCase() + '.', 'ok');
        renderResult(item); renderHistory(); mgRefreshNar();
      })
      .catch(function (e) { msg(e.message || 'Erro ao gerar a narração', 'bad'); })
      .then(function () { clearInterval(S.tick); S.busy = false; btn.disabled = false; btn.textContent = 'Gerar narração'; });
  }

  function actions(item) {
    var canShare = false;
    try { canShare = !!(navigator.canShare && navigator.canShare({ files: [new File([item.blob], item.name, { type: item.mime })] })); } catch (e) {}
    return '<a class="nar-btn" href="' + item.url + '" download="' + esc(item.name) + '">Baixar áudio (.' + (item.ext || 'mp3') + ')</a>' +
      (canShare ? '<button class="nar-btn sec" data-share="' + esc(item.name) + '">Compartilhar com o editor</button>' : '');
  }
  function renderResult(item) {
    var box = $('narResult');
    box.innerHTML = '<div class="nar-card" style="margin-top:12px;"><p class="nar-h">Sua narração</p><audio controls src="' + item.url + '"></audio>' + actions(item) + '</div>';
    var sh = box.querySelector('[data-share]');
    if (sh) sh.onclick = function () {
      try { navigator.share({ files: [new File([item.blob], item.name, { type: item.mime })], title: 'Narração' }).catch(function () {}); } catch (e) {}
    };
  }
  function renderHistory() {
    var card = $('narHistCard'), box = $('narHist');
    if (S.history.length < 2) { card.style.display = 'none'; return; }
    card.style.display = 'block';
    box.innerHTML = S.history.map(function (h, i) {
      return '<div class="nar-hist"><span style="flex:1;min-width:0;">' + esc(h.preview) + '… · ' + fmtDur(h.dur) + '</span><button data-hplay="' + i + '">Ouvir</button><a href="' + h.url + '" download="' + esc(h.name) + '">Baixar</a></div>';
    }).join('');
    var bs = box.querySelectorAll('[data-hplay]');
    for (var i = 0; i < bs.length; i++) bs[i].onclick = function () { playBlob(S.history[Number(this.getAttribute('data-hplay'))].blob); };
  }

  // ── navegação ────────────────────────────────────────────────────────────
  window.showNarradorScreen = function () {
    if (typeof SESSION === 'undefined' || !SESSION) return;
    var sec = ensureSection();
    hideAllCards();
    var sub = $('pageSubtitle'); if (sub) { sub.style.display = 'block'; sub.textContent = 'Edição de vídeos'; }
    sec.style.display = 'block';
    $('bottomNav').style.display = 'flex'; $('headerActions').style.display = 'flex';
    setActiveNav('navExplorar');
    $('narText').value = S.text || ''; counter(); sliders(); chips();
    $('narUseLast').style.display = lastNarration() ? 'inline-block' : 'none';
    loadVoices();
    mgRefreshNar(); mgResume();
  };

  // hideAllCards também esconde esta tela
  var _hide = window.hideAllCards;
  if (typeof _hide === 'function') {
    window.hideAllCards = function () { _hide.apply(this, arguments); var s = $('narradorSection'); if (s) s.style.display = 'none'; };
  }
  // guarda a narração do último conteúdo gerado (link ou print)
  var _show = window.waShowPrompt;
  if (typeof _show === 'function') {
    window.waShowPrompt = function (st, prompt, narration) {
      try { if (narration) { window._currentNarration = narration; localStorage.setItem('wa_last_narration', narration); } } catch (e) {}
      return _show.apply(this, arguments);
    };
  }
  load();
})();
