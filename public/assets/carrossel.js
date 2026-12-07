// Carrossel de modelos da página inicial. Lê /assets/modelos.json e desenha em [data-modelos].
// Cada modelo: descrição do estilo em cima, vídeo (ou prévia animada) no meio, "Usar este modelo" embaixo.
(function () {
  var box = document.querySelector('[data-modelos]');
  if (!box || !window.PEMontagem || !window.PEPrevia) return;
  var M = window.PEMontagem;
  var reduzido = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var css = '' +
    '.mc{position:relative;display:flex;flex-direction:column;gap:18px}' +
    '.mc-track{display:flex;gap:20px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-behavior:smooth;padding:12px calc(50% - 170px) 18px;scrollbar-width:none;outline:none;-webkit-overflow-scrolling:touch}' +
    '.mc-track::-webkit-scrollbar{display:none}' +
    '.mc-track.arrasto{cursor:grab}.mc-track.arrastando{cursor:grabbing;scroll-snap-type:none;scroll-behavior:auto;user-select:none}' +
    '.mc-track.arrastando *{pointer-events:none}' +
    '.mc-track:focus-visible{box-shadow:inset 0 0 0 2px #5B7BFF;border-radius:14px}' +
    '.mc-item{flex:0 0 340px;scroll-snap-align:center;display:flex;flex-direction:column;gap:14px;background:var(--card,#0C1017);border:1px solid var(--line2,#263042);border-radius:16px;padding:20px;' +
      'opacity:.42;transform:scale(.9) translateY(10px);filter:saturate(.4);transition:opacity .55s cubic-bezier(.2,.8,.2,1),transform .55s cubic-bezier(.2,.8,.2,1),filter .55s,border-color .3s,box-shadow .3s}' +
    '.mc-item.on{opacity:1;transform:none;filter:none;border-color:var(--acc,#C6FF3D);box-shadow:0 0 60px rgba(198,255,61,.12)}' +
    '.mc-item.on .mc-head>*{animation:mc-in .6s cubic-bezier(.2,.8,.2,1) both}' +
    '.mc-item.on .mc-head>*:nth-child(2){animation-delay:.06s}.mc-item.on .mc-head>*:nth-child(3){animation-delay:.12s}' +
    '@keyframes mc-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}' +
    '.mc-head{display:flex;flex-direction:column;gap:6px;min-height:128px}' +
    '.mc-head .k{font:500 12px "JetBrains Mono",monospace;letter-spacing:.14em;color:var(--acc,#C6FF3D);text-transform:uppercase}' +
    '.mc-head h3{font:700 22px "Space Grotesk",sans-serif;margin:0}' +
    '.mc-head p{color:var(--mute,#B4BDCB);font-size:15px;line-height:1.45;margin:0}' +
    '.mc-media{height:430px;display:flex;align-items:center;justify-content:center}' +
    '.mc-media .pv{--pv-max:430px}' +
    '.mc-foot{display:flex;flex-direction:column;gap:10px}' +
    '.mc-meta{display:flex;justify-content:space-between;align-items:center;gap:8px;font:500 12px "JetBrains Mono",monospace;color:var(--dim,#8E98A8)}' +
    '.mc-meta b{color:var(--acc,#C6FF3D);font:700 15px "Space Grotesk",sans-serif}' +
    '.mc-use{display:flex;align-items:center;justify-content:center;gap:10px;background:var(--acc,#C6FF3D);color:#06080C;font:700 17px "Space Grotesk",sans-serif;text-decoration:none;border-radius:8px;padding:14px 18px;min-height:52px;transition:transform .15s,box-shadow .15s}' +
    '.mc-use:hover{transform:translateY(-2px);box-shadow:0 0 36px rgba(198,255,61,.4)}' +
    '.mc-item:not(.on) .mc-use{pointer-events:none}' +
    '.mc-nav{display:flex;align-items:center;justify-content:center;gap:16px}' +
    '.mc-nav button.ar{width:46px;height:46px;border-radius:50%;border:1px solid var(--line2,#263042);background:var(--card,#0C1017);color:var(--ink,#F2F5F9);cursor:pointer;display:grid;place-items:center;transition:border-color .2s}' +
    '.mc-nav button.ar:hover{border-color:var(--acc,#C6FF3D)}' +
    '.mc-nav button.ar[disabled]{opacity:.3;cursor:default}' +
    '.mc-dots{display:flex;gap:8px}' +
    '.mc-dots button{width:9px;height:9px;border-radius:999px;border:0;padding:0;background:#33405A;cursor:pointer;transition:width .35s,background .35s}' +
    '.mc-dots button{position:relative}.mc-dots button:after{content:"";position:absolute;inset:-12px -4px}' +
    '.mc-dots button[aria-current=true]{width:28px;background:var(--acc,#C6FF3D)}' +
    '@media(max-width:600px){.mc-track{padding:8px 8vw 14px;gap:12px}.mc-item{flex-basis:84vw;padding:16px;gap:12px}.mc-media{height:min(104vw,400px)}.mc-media .pv{--pv-max:min(104vw,400px)}.mc-head{min-height:0;gap:4px}.mc-head h3{font-size:20px}.mc-head p{font-size:14px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.mc-nav{gap:12px}.mc-nav button.ar{width:44px;height:44px}}' +
    // Computador em telas: o cartão cabe na altura da tela e as setas ficam ao lado do cartão ativo
    'html.telas .mc{gap:0}' +
    'html.telas .mc-track{padding-top:8px;padding-bottom:12px}' +
    'html.telas .mc-head{min-height:0;gap:4px}' +
    'html.telas .mc-head p{font-size:14px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}' +
    'html.telas .mc-item{gap:12px;padding:18px}' +
    'html.telas .mc-media{height:clamp(220px,calc(100vh - 500px),430px)}' +
    'html.telas .mc-media .pv{--pv-max:clamp(220px,calc(100vh - 500px),430px)}' +
    'html.telas .mc-nav{position:absolute;left:50%;top:50%;width:min(100%,480px);transform:translate(-50%,-50%);justify-content:space-between;pointer-events:none;z-index:3}' +
    'html.telas .mc-nav .ar{pointer-events:auto}' +
    'html.telas .mc-dots{position:absolute;left:50%;top:calc(50% + clamp(220px,calc(100vh - 500px),430px)/2 + 150px);transform:translateX(-50%);pointer-events:auto;display:none}' +
    '@media (prefers-reduced-motion:reduce){.mc-item,.mc-item.on .mc-head>*{transition:none;animation:none}.mc-track{scroll-behavior:auto}}';
  var s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);

  var seta = function (d) { return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (d < 0 ? '<path d="M15 6l-6 6 6 6"/>' : '<path d="M9 6l6 6-6 6"/>') + '</svg>'; };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var cred = function (c) { var v = Math.round(c) / 100; return String(v).replace('.', ',') + (v < 2 ? ' crédito' : ' créditos'); };

  Promise.all([
    M.modelos(),
    fetch('/api/catalogo').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
  ]).then(function (r) {
    var modelos = r[0], cat = r[1] && r[1].catalogo;
    if (!modelos.length) { (box.closest('[data-modelos-sec]') || box).hidden = true; return; }
    var extra = new URLSearchParams(location.search), keep = new URLSearchParams();
    keep.set('src', document.body.getAttribute('data-page') || 'a');
    ['v', 'utm_source', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (k) { if (extra.get(k)) keep.set(k, extra.get(k).slice(0, 60)); });

    box.innerHTML = '<div class="mc"><div class="mc-track" tabindex="0" role="region" aria-roledescription="carrossel" aria-label="Modelos de edição">' +
      modelos.map(function (m, i) {
        var st = cat ? M.normalizar(cat, m.config) : null;
        var custo = st ? M.orcamento(cat, st).custo : null;
        return '<article class="mc-item" role="group" aria-roledescription="slide" aria-label="' + (i + 1) + ' de ' + modelos.length + ': ' + esc(m.titulo) + '" data-i="' + i + '">' +
          '<div class="mc-head"><span class="k">Modelo ' + String(i + 1).padStart(2, '0') + '</span><h3>' + esc(m.titulo) + '</h3><p>' + esc(m.estilo) + '</p></div>' +
          '<div class="mc-media"></div>' +
          '<div class="mc-foot"><div class="mc-meta"><span>' + esc((M.FORMATO_NOME[(m.config || {}).formato] || '')) + '</span>' + (custo ? '<span>a partir de <b>' + cred(custo) + '</b></span>' : '') + '</div>' +
          '<a class="mc-use" href="/montar/?modelo=' + encodeURIComponent(m.id) + '&' + keep.toString() + '" tabindex="-1">Usar este modelo' + seta(1) + '</a></div></article>';
      }).join('') +
      '</div><div class="mc-nav"><button type="button" class="ar" data-d="-1" aria-label="Modelo anterior">' + seta(-1) + '</button>' +
      '<div class="mc-dots">' + modelos.map(function (m, i) { return '<button type="button" data-go="' + i + '" aria-label="Ir para ' + esc(m.titulo) + '"></button>'; }).join('') + '</div>' +
      '<button type="button" class="ar" data-d="1" aria-label="Próximo modelo">' + seta(1) + '</button></div></div>';

    var track = box.querySelector('.mc-track'), items = [].slice.call(box.querySelectorAll('.mc-item'));
    var dots = [].slice.call(box.querySelectorAll('.mc-dots button'));
    var previas = items.map(function (it, i) {
      var m = modelos[i];
      var p = PEPrevia.criar(it.querySelector('.mc-media'), { legenda: false, controlado: true });
      p.atualizar(Object.assign({}, m.config, { video: m.video || '', poster: m.poster || '' }));
      p.pausar();
      return p;
    });
    var atual = -1, auto = null, mexeu = false;

    function ativar(i) {
      if (i === atual) return;
      atual = i;
      items.forEach(function (it, k) {
        var on = k === i;
        it.classList.toggle('on', on);
        it.setAttribute('aria-hidden', String(!on));
        it.querySelector('.mc-use').tabIndex = on ? 0 : -1;
        if (on) previas[k].tocar(); else previas[k].pausar();
      });
      dots.forEach(function (d, k) { d.setAttribute('aria-current', String(k === i)); });
      box.querySelector('[data-d="-1"]').disabled = i === 0;
      box.querySelector('[data-d="1"]').disabled = i === items.length - 1;
    }
    function ir(i) {
      i = Math.max(0, Math.min(items.length - 1, i));
      var it = items[i];
      track.scrollTo({ left: it.offsetLeft - (track.clientWidth - it.offsetWidth) / 2, behavior: reduzido ? 'auto' : 'smooth' });
      ativar(i);
    }
    // O cartão mais perto do centro é o ativo (funciona com dedo, mouse e teclado)
    var raf = null;
    track.addEventListener('scroll', function () {
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = null;
        var c = track.scrollLeft + track.clientWidth / 2, best = 0, dist = Infinity;
        items.forEach(function (it, k) { var d = Math.abs(it.offsetLeft + it.offsetWidth / 2 - c); if (d < dist) { dist = d; best = k; } });
        ativar(best);
      });
    }, { passive: true });
    var parar = function () { mexeu = true; clearInterval(auto); auto = null; };
    box.querySelectorAll('[data-d]').forEach(function (b) { b.onclick = function () { parar(); ir(atual + Number(b.dataset.d)); }; });
    dots.forEach(function (d) { d.onclick = function () { parar(); ir(Number(d.dataset.go)); }; });
    items.forEach(function (it, k) { it.addEventListener('click', function (e) { if (k !== atual) { e.preventDefault(); parar(); ir(k); } }); });
    track.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); parar(); ir(atual + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); parar(); ir(atual - 1); }
    });
    ['pointerdown', 'wheel', 'touchstart'].forEach(function (ev) { track.addEventListener(ev, parar, { passive: true }); });

    // Arrastar com o mouse (no celular o dedo já arrasta pela rolagem nativa, com encaixe)
    var drag = null, arrastou = false;
    if (window.matchMedia && matchMedia('(pointer: fine)').matches) track.classList.add('arrasto');
    track.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { x: e.clientX, s: track.scrollLeft, t: Date.now(), i: atual, id: e.pointerId };
      arrastou = false;
    });
    track.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x;
      if (!arrastou && Math.abs(dx) > 6) {
        arrastou = true;
        track.classList.add('arrastando');
        try { track.setPointerCapture(drag.id); } catch (x) { /* ok */ }
      }
      if (arrastou) { e.preventDefault(); track.scrollLeft = drag.s - dx; }
    });
    function soltar(e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, rapido = Math.abs(dx) / Math.max(1, Date.now() - drag.t) > 0.5;
      var ini = drag.i;
      drag = null;
      if (!arrastou) return;
      track.classList.remove('arrastando');
      // Um puxão rápido ou longo passa para o vizinho; senão, encaixa no mais perto do centro.
      var alvo = atual;
      if (alvo === ini && (rapido || Math.abs(dx) > 60)) alvo = ini + (dx < 0 ? 1 : -1);
      ir(alvo);
    }
    track.addEventListener('pointerup', soltar);
    track.addEventListener('pointercancel', soltar);
    track.addEventListener('click', function (e) { if (arrastou) { e.preventDefault(); e.stopPropagation(); arrastou = false; } }, true);
    track.addEventListener('dragstart', function (e) { e.preventDefault(); });
    box.addEventListener('mouseenter', function () { clearInterval(auto); auto = null; });
    box.addEventListener('mouseleave', function () { if (!mexeu) comecar(); });
    function comecar() {
      if (reduzido || auto || mexeu) return;
      auto = setInterval(function () { ir(atual + 1 >= items.length ? 0 : atual + 1); }, 6500);
    }
    // Começa centralizado no primeiro e só anda sozinho quando o carrossel está na tela
    requestAnimationFrame(function () { ir(0); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        if (es[0].isIntersecting) { comecar(); if (atual >= 0) previas[atual].tocar(); }
        else { clearInterval(auto); auto = null; previas.forEach(function (p) { p.pausar(); }); }
      }, { threshold: 0.35 }).observe(box);
    }
    items.forEach(function (it, k) {
      it.querySelector('.mc-use').addEventListener('click', function () {
        if (window.LP_TRACK) window.LP_TRACK('CustomizeProduct', { content_name: modelos[k].titulo });
      });
    });
  });
})();
