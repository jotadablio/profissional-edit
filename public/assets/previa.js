// Prévia animada do estilo escolhido: proporção, fonte, cor, chamada e as camadas dos adicionais.
// Uso: var p = PEPrevia.criar(elemento, { legenda: true }); p.atualizar({ formato, fonte, cor, chamada, adicionais, video, poster });
// Com "video" (um exemplo real do modelo), mostra o vídeo no quadro em vez da simulação.
(function () {
  var CSS = '' +
    '.pv{display:flex;flex-direction:column;gap:10px;align-items:center;width:100%;--pv-max:520px;--pv-cor:#C6FF3D;--pv-fonte:Inter,sans-serif}' +
    '.pv-frame{position:relative;overflow:hidden;border-radius:16px;background:#0b0f17;border:1px solid #263042;box-shadow:0 20px 60px rgba(0,0,0,.45),0 0 0 6px #0C1017;transition:aspect-ratio .45s cubic-bezier(.2,.8,.2,1),width .45s cubic-bezier(.2,.8,.2,1);aspect-ratio:9/16;width:min(100%,calc(var(--pv-max)*9/16));isolation:isolate}' +
    '.pv[data-formato=horizontal] .pv-frame{aspect-ratio:16/9;width:100%}' +
    '.pv[data-formato=quadrado] .pv-frame{aspect-ratio:1/1;width:min(100%,var(--pv-max))}' +
    '.pv[data-formato=manter] .pv-frame{border-style:dashed}' +
    '.pv-frame>*{position:absolute}' +
    '.pv-room{inset:0;background:radial-gradient(60% 45% at 78% 18%,rgba(255,214,150,.30),transparent 70%),radial-gradient(70% 60% at 15% 100%,rgba(91,123,255,.22),transparent 70%),linear-gradient(160deg,#1a2233 0%,#111723 55%,#0b0f17 100%)}' +
    '.pv-room i{position:absolute;border-radius:50%;background:rgba(255,236,200,.16);filter:blur(1px)}' +
    '.pv-cam{inset:0;display:flex;align-items:flex-end;justify-content:center;animation:pv-jump 3.2s steps(1) infinite}' +
    '.pv-cam svg{width:78%;max-width:340px;height:auto;display:block}' +
    '.pv[data-formato=horizontal] .pv-cam svg{width:42%}' +
    '.pv[data-formato=quadrado] .pv-cam svg{width:60%}' +
    '@keyframes pv-jump{0%{transform:scale(1)}50%{transform:scale(1.09) translateY(2%)}}' +
    '.pv-screen{inset:0;display:none;background:linear-gradient(180deg,#f4f6fb,#e3e8f2);padding:9% 8%;flex-direction:column;gap:6%}' +
    '.pv-screen b{display:block;height:7%;width:62%;border-radius:4px;background:#1b2331}' +
    '.pv-screen s{display:block;height:3.4%;border-radius:3px;background:#b9c2d3;text-decoration:none}' +
    '.pv-bars{display:flex;align-items:flex-end;gap:6%;height:34%;margin-top:4%}' +
    '.pv-bars span{flex:1;background:var(--pv-cor);border-radius:3px 3px 0 0;animation:pv-grow 3s ease-in-out infinite alternate}' +
    '.pv-bars span:nth-child(2){animation-delay:.3s}.pv-bars span:nth-child(3){animation-delay:.6s}.pv-bars span:nth-child(4){animation-delay:.9s}' +
    '@keyframes pv-grow{from{transform:scaleY(.55);transform-origin:bottom}to{transform:scaleY(1);transform-origin:bottom}}' +
    // PiP: tela cheia + apresentador na janela
    '.pv.pip .pv-screen{display:flex}' +
    '.pv.pip .pv-room,.pv.pip .pv-cam{display:none}' +
    '.pv-pip{display:none;right:6%;top:6%;width:34%;aspect-ratio:1;border-radius:14px;overflow:hidden;border:3px solid var(--pv-cor);box-shadow:0 8px 24px rgba(0,0,0,.4);background:linear-gradient(160deg,#1a2233,#0b0f17)}' +
    '.pv[data-formato=horizontal] .pv-pip{width:22%;top:auto;bottom:22%}' +
    '.pv-pip svg{position:absolute;bottom:0;left:6%;width:88%}' +
    '.pv.pip .pv-pip{display:block}' +
    // Tela verde: outro fundo atrás de quem fala
    '.pv.verde .pv-room{background:linear-gradient(160deg,#6d2be0,#2a0f63)}' +
    '.pv.verde .pv-room i{background:rgba(255,255,255,.10)}' +
    // Tela dividida
    '.pv.tela .pv-screen{display:flex;inset:0 0 50% 0}' +
    '.pv.tela .pv-room,.pv.tela .pv-cam{top:50%}' +
    '.pv.tela .pv-cam svg{width:52%}' +
    '.pv.tela[data-formato=horizontal] .pv-screen{inset:0 50% 0 0}' +
    '.pv.tela[data-formato=horizontal] .pv-room,.pv.tela[data-formato=horizontal] .pv-cam{top:0;left:50%}' +
    '.pv.tela[data-formato=horizontal] .pv-cam svg{width:80%}' +
    '.pv.tela .pv-split{display:block}' +
    '.pv-split{display:none;left:0;right:0;top:50%;height:3px;margin-top:-1px;background:var(--pv-cor);z-index:2}' +
    '.pv.tela[data-formato=horizontal] .pv-split{top:0;bottom:0;left:50%;right:auto;width:3px;height:auto;margin:0 0 0 -1px}' +
    '.pv.pip.tela .pv-pip{display:none}' +
    // B-roll
    '.pv-broll{inset:0;opacity:0;z-index:3;background:linear-gradient(180deg,#7fb6ff 0%,#cfe5ff 45%,#9ccf8f 46%,#5e9a57 100%);animation:pv-broll 7s infinite}' +
    '.pv-broll:before{content:"";position:absolute;left:-10%;right:30%;top:30%;bottom:54%;background:#4f7f9e;clip-path:polygon(0 100%,35% 10%,60% 70%,80% 30%,100% 100%)}' +
    '.pv-broll:after{content:"B-ROLL";position:absolute;left:6%;top:6%;font:600 10px "JetBrains Mono",monospace;letter-spacing:.12em;background:rgba(0,0,0,.55);color:#fff;padding:3px 6px;border-radius:3px}' +
    '@keyframes pv-broll{0%,58%{opacity:0;transform:scale(1.08)}62%,80%{opacity:1;transform:scale(1)}84%,100%{opacity:0}}' +
    // Motion leve: tarja
    '.pv-lower{left:6%;bottom:30%;z-index:4;display:flex;flex-direction:column;gap:2px;font-family:var(--pv-fonte);animation:pv-lower 6s infinite;opacity:0}' +
    '.pv-lower b{background:var(--pv-cor);color:#06080C;padding:4px 10px;font-size:clamp(11px,3.2cqw,16px);font-weight:800;align-self:flex-start;border-radius:3px}' +
    '.pv-lower span{background:rgba(6,8,12,.85);color:#fff;padding:3px 10px;font:500 clamp(9px,2.4cqw,12px) Inter,sans-serif;align-self:flex-start;border-radius:3px}' +
    '@keyframes pv-lower{0%,8%{opacity:0;transform:translateX(-30%)}16%,58%{opacity:1;transform:none}66%,100%{opacity:0;transform:translateX(-10%)}}' +
    // Cards animados
    '.pv-card{right:6%;top:24%;z-index:4;background:#fff;color:#06080C;border-radius:10px;padding:8px 12px;font-family:var(--pv-fonte);box-shadow:0 10px 30px rgba(0,0,0,.35);opacity:0;animation:pv-card 7s 1.5s infinite;text-align:center;border-top:4px solid var(--pv-cor)}' +
    '.pv-card b{display:block;font-size:clamp(14px,5cqw,26px);font-weight:800;line-height:1}' +
    '.pv-card span{font:600 clamp(8px,2.2cqw,11px) Inter,sans-serif;text-transform:uppercase;letter-spacing:.06em;color:#4b5567}' +
    '@keyframes pv-card{0%,10%{opacity:0;transform:scale(.6) rotate(-6deg)}16%,50%{opacity:1;transform:none}58%,100%{opacity:0;transform:scale(.9)}}' +
    // Motion intermediário: varredura em formas
    '.pv-shapes{inset:0;z-index:5;pointer-events:none;overflow:hidden}' +
    '.pv-shapes i{position:absolute;top:-20%;bottom:-20%;width:26%;background:var(--pv-cor);transform:skewX(-18deg) translateX(-160%);animation:pv-sweep 5s infinite}' +
    '.pv-shapes i:nth-child(2){background:#5B7BFF;animation-delay:.08s;width:14%}' +
    '.pv-shapes i:nth-child(3){background:#fff;animation-delay:.16s;width:8%}' +
    '@keyframes pv-sweep{0%,70%{transform:skewX(-18deg) translateX(-200%)}86%,100%{transform:skewX(-18deg) translateX(700%)}}' +
    // Chamada e legenda
    '.pv-chamada{left:50%;top:7%;transform:translateX(-50%);z-index:6;max-width:86%;background:var(--pv-cor);color:#06080C;font-family:var(--pv-fonte);font-weight:800;font-size:clamp(11px,3.6cqw,18px);padding:6px 12px;border-radius:999px;text-align:center;line-height:1.15;animation:pv-pulse 2.4s ease-in-out infinite;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.pv.pip:not([data-formato=horizontal]) .pv-chamada{top:auto;bottom:34%}' +
    '@keyframes pv-pulse{50%{transform:translateX(-50%) scale(1.05)}}' +
    '.pv-cap{left:6%;right:6%;bottom:9%;z-index:6;text-align:center;font-family:var(--pv-fonte);font-weight:800;color:#fff;font-size:clamp(13px,5.6cqw,30px);line-height:1.1;text-shadow:0 2px 0 rgba(0,0,0,.65),0 0 14px rgba(0,0,0,.6);text-transform:uppercase;letter-spacing:.01em}' +
    '.pv[data-formato=horizontal] .pv-cap{font-size:clamp(12px,3.2cqw,26px);bottom:7%}' +
    '.pv-cap span{display:inline-block;margin:0 .06em;transition:transform .18s,color .18s}' +
    '.pv-cap span.on{color:var(--pv-cor);transform:scale(1.16) rotate(-2deg)}' +
    '.pv.simples .pv-cap{text-transform:none;font-weight:600;font-family:Inter,sans-serif;font-size:clamp(11px,3.8cqw,18px)}' +
    '.pv.simples .pv-cap span{background:rgba(0,0,0,.55);padding:2px 6px;border-radius:4px;margin:0;text-shadow:none}' +
    '.pv.simples .pv-cap span.on{color:#fff;transform:none}' +
    '.pv-tag{right:8px;bottom:8px;z-index:7;font:500 9px "JetBrains Mono",monospace;letter-spacing:.12em;color:rgba(255,255,255,.65);background:rgba(0,0,0,.4);padding:3px 6px;border-radius:3px}' +
    '.pv-video{inset:0;width:100%;height:100%;object-fit:cover;z-index:8;background:#000}' +
    '.pv-legend{display:flex;flex-wrap:wrap;gap:6px;justify-content:center}' +
    '.pv-legend span{font:500 11px "JetBrains Mono",monospace;color:#B4BDCB;border:1px solid #263042;border-radius:999px;padding:4px 9px}' +
    '.pv-legend span.c{border-color:var(--pv-cor);color:var(--pv-cor)}' +
    '.pv-frame{container-type:inline-size}' +
    '.pv.parado *,.pv.parado *:before{animation-play-state:paused!important}' +
    '@media (prefers-reduced-motion:reduce){.pv *,.pv *:before{animation:none!important;transition:none!important}.pv-broll,.pv-shapes i{display:none}.pv-lower,.pv-card{opacity:1}}';

  var PESSOA = '<svg viewBox="0 0 200 190" aria-hidden="true"><defs><linearGradient id="pvg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4a66"/><stop offset="1" stop-color="#1c2435"/></linearGradient></defs>' +
    '<circle cx="100" cy="62" r="38" fill="#c9a38a"/><path d="M62 52c4-26 24-38 44-36 22 2 36 18 34 40-10-12-28-18-44-16-14 2-26 6-34 12z" fill="#2a1f1a"/>' +
    '<path d="M20 190c4-48 36-74 80-74s76 26 80 74z" fill="url(#pvg)"/><path d="M84 116l16 22 16-22z" fill="#e9edf3"/></svg>';
  var FRASES = [['Seu', 'vídeo'], ['editado', 'do'], ['jeito', 'da'], ['sua', 'marca']];
  var NOMES = { pip: 'Janela / PiP', broll: 'B-roll', legendas: 'Legendas dinâmicas', tela: 'Tela dividida', verde: 'Tela verde', gravacao: 'Gravação de tela', motion_leve: 'Motion leve', cards: 'Cards animados', motion_inter: 'Motion intermediário', consultoria: 'Consultoria', orbit: 'Orbit', painel: 'Painel de app', grafico: 'Gráfico', recua: 'Câmera recua', linha: 'Linha do tempo', palavras: 'Zoom com palavras', atravessa: 'Zoom que atravessa', matchcut: 'Match-cut', glitch: 'Glitch', gigante: 'Legenda gigante', parede: 'Parede de vídeos', moldura: 'Moldura quebrada', manchetes: 'Manchetes', papel: 'Papel recortado', doodle: 'Doodle', capa: 'Capa de revista', vidro: 'Palavra de vidro', holofote: 'Holofote' };
  var FORMATOS = { vertical: '9:16', horizontal: '16:9', quadrado: '1:1', manter: 'original' };

  function injetar() {
    if (document.getElementById('pv-css')) return;
    var s = document.createElement('style'); s.id = 'pv-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  var reduzido = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function criar(el, opts) {
    injetar();
    opts = opts || {};
    if (window.PEMontagem) PEMontagem.carregarFontes();
    var root = document.createElement('div');
    root.className = 'pv';
    if (opts.max) root.style.setProperty('--pv-max', opts.max + 'px');
    root.innerHTML = '<div class="pv-frame" role="img" aria-label="Prévia do estilo do vídeo">' +
      '<div class="pv-room"><i style="width:9%;aspect-ratio:1;left:12%;top:14%"></i><i style="width:5%;aspect-ratio:1;left:30%;top:24%"></i><i style="width:7%;aspect-ratio:1;left:70%;top:40%"></i></div>' +
      '<div class="pv-screen"><b></b><s style="width:80%"></s><s style="width:68%"></s><div class="pv-bars"><span style="height:40%"></span><span style="height:70%"></span><span style="height:55%"></span><span style="height:95%"></span></div></div>' +
      '<div class="pv-cam">' + PESSOA + '</div>' +
      '<div class="pv-split"></div>' +
      '<div class="pv-pip">' + PESSOA + '</div>' +
      '<div class="pv-broll" hidden></div>' +
      '<div class="pv-lower" hidden><b>Ana Souza</b><span>Fundadora · Studio Ana</span></div>' +
      '<div class="pv-card" hidden><span>Oferta</span><b>-20%</b></div>' +
      '<div class="pv-shapes" hidden><i></i><i></i><i></i></div>' +
      '<div class="pv-chamada" hidden></div>' +
      '<div class="pv-cap"></div>' +
      '<span class="pv-tag">PRÉVIA</span>' +
      '</div>' + (opts.legenda === false ? '' : '<div class="pv-legend"></div>');
    el.innerHTML = '';
    el.appendChild(root);
    var q = function (s) { return root.querySelector(s); };
    var frase = 0, palavra = 0, timer = null, visivel = true, ativo = !opts.controlado, cfgAtual = {};

    function tick() {
      var cap = q('.pv-cap');
      var f = FRASES[frase];
      cap.innerHTML = f.map(function (w, i) { return '<span' + (i === palavra ? ' class="on"' : '') + '>' + w + '</span>'; }).join(' ');
      palavra++;
      if (palavra >= f.length) { palavra = 0; frase = (frase + 1) % FRASES.length; }
    }
    function ligar() {
      if (timer || reduzido || !visivel || !ativo || cfgAtual.video) return;
      timer = setInterval(tick, 420);
    }
    function desligar() { clearInterval(timer); timer = null; }
    tick();

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        visivel = es[0].isIntersecting;
        aplicar();
      }, { threshold: 0.15 }).observe(root);
    }

    function aplicar() {
      var rodar = visivel && ativo;
      root.classList.toggle('parado', !rodar);
      var v = q('.pv-video');
      if (rodar) { ligar(); if (v && !reduzido && opts.autoplay !== false) v.play().catch(function () {}); }
      else { desligar(); if (v) v.pause(); }
    }
    function atualizar(cfg) {
      cfg = cfg || {};
      cfgAtual = cfg;
      var ad = cfg.adicionais || {};
      var cor = /^#[0-9a-f]{6}$/i.test(cfg.cor || '') ? cfg.cor : '#C6FF3D';
      var fontes = (window.PEMontagem && PEMontagem.FONTES_CSS) || {};
      root.dataset.formato = FORMATOS[cfg.formato] ? cfg.formato : 'vertical';
      root.style.setProperty('--pv-cor', cor);
      root.style.setProperty('--pv-fonte', fontes[cfg.fonte] || "'Montserrat',Inter,sans-serif");
      root.classList.toggle('pip', !!ad.pip);
      root.classList.toggle('tela', !!ad.tela || (!!ad.gravacao && !ad.pip));
      root.classList.toggle('verde', !!ad.verde);
      root.classList.toggle('simples', !ad.legendas);
      q('.pv-broll').hidden = !ad.broll;
      q('.pv-lower').hidden = !ad.motion_leve;
      q('.pv-card').hidden = !ad.cards;
      q('.pv-shapes').hidden = !ad.motion_inter;
      var ch = q('.pv-chamada');
      ch.hidden = !cfg.chamada;
      ch.textContent = cfg.chamada || '';
      q('.pv-tag').textContent = cfg.formato === 'manter' ? 'PRÉVIA · PROPORÇÃO DO SEU VÍDEO' : 'PRÉVIA';

      // Vídeo real do modelo (carrossel)
      var v = q('.pv-video');
      if (cfg.video) {
        if (!v || v.getAttribute('data-src') !== cfg.video) {
          if (v) v.remove();
          v = document.createElement('video');
          v.className = 'pv-video'; v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'metadata';
          v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('data-src', cfg.video);
          if (cfg.poster) v.poster = cfg.poster;
          v.src = cfg.video;
          v.onerror = function () { v.remove(); cfgAtual = Object.assign({}, cfgAtual, { video: '' }); aplicar(); };
          q('.pv-frame').appendChild(v);
        }
        desligar();
      } else if (v) v.remove();
      aplicar();

      var lg = q('.pv-legend');
      if (lg) {
        var chips = ['<span>' + (cfg.formato === 'manter' ? 'Formato original' : (window.PEMontagem ? PEMontagem.FORMATO_NOME[root.dataset.formato] : root.dataset.formato)) + '</span>',
          '<span>' + (cfg.fonte || 'Padrão da equipe') + '</span>',
          '<span class="c">' + (cfg.cor ? cfg.cor : 'cor da equipe') + '</span>'];
        Object.keys(ad).forEach(function (k) { if (ad[k] && NOMES[k]) chips.push('<span>' + NOMES[k] + '</span>'); });
        lg.innerHTML = chips.join('');
      }
    }
    return {
      el: root, atualizar: atualizar,
      tocar: function () { ativo = true; aplicar(); },
      pausar: function () { ativo = false; aplicar(); }
    };
  }

  window.PEPrevia = { criar: criar };
})();
