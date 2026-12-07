// Rolagem por telas: no computador, cada rolada do mouse (ou seta, Page Down, espaço) leva à próxima seção inteira,
// como slides, com bolinhas de navegação na lateral. No celular e no tablet a rolagem continua livre,
// com um encaixe suave no começo de cada seção. As seções são os elementos com data-tela="Nome".
// Seção mais alta que a tela (ex.: muitas perguntas abertas): rola normal dentro dela e só depois pula.
(function () {
  var secoes = [].slice.call(document.querySelectorAll('[data-tela]'));
  if (secoes.length < 2) return;
  var html = document.documentElement;
  var reduzido = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var mq = window.matchMedia('(min-width: 1024px) and (min-height: 600px) and (hover: hover) and (pointer: fine)');

  var css = '' +
    'html.telas{scroll-behavior:auto!important}' +
    'html.telas [data-tela]{min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;justify-content:center;box-sizing:border-box}' +
    '.tl-nav{position:fixed;right:20px;top:50%;transform:translateY(-50%);z-index:60;display:none;flex-direction:column;align-items:flex-end;gap:4px}' +
    'html.telas .tl-nav{display:flex}' +
    '.tl-nav button{all:unset;display:flex;align-items:center;justify-content:flex-end;gap:12px;cursor:pointer;padding:6px 0;min-height:20px}' +
    '.tl-nav i{display:block;width:8px;height:8px;border-radius:999px;background:#33405A;transition:height .3s cubic-bezier(.2,.8,.2,1),background .3s}' +
    '.tl-nav button:hover i{background:#8E98A8}' +
    '.tl-nav button[aria-current=true] i{height:24px;background:var(--acc,#C6FF3D)}' +
    '.tl-nav span{font:500 11px "JetBrains Mono",monospace;letter-spacing:.12em;text-transform:uppercase;color:#B4BDCB;background:rgba(6,8,12,.85);padding:4px 8px;border-radius:4px;opacity:0;transform:translateX(6px);transition:opacity .2s,transform .2s;white-space:nowrap}' +
    '.tl-nav button:hover span,.tl-nav button:focus-visible span{opacity:1;transform:none}' +
    '.tl-nav button:focus-visible i{outline:2px solid #5B7BFF;outline-offset:3px}' +
    '.tl-dica{display:none}' +
    'html.telas .tl-dica{all:unset;position:absolute;left:50%;bottom:22px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;cursor:pointer;color:#8E98A8;font:500 11px "JetBrains Mono",monospace;letter-spacing:.14em;text-transform:uppercase;transition:opacity .3s}' +
    'html.telas .tl-dica svg{animation:tl-pula 1.8s ease-in-out infinite}' +
    'html.telas .tl-dica:hover{color:var(--acc,#C6FF3D)}' +
    'html.telas.tl-andou .tl-dica{opacity:0;pointer-events:none}' +
    '@keyframes tl-pula{0%,100%{transform:translateY(0)}50%{transform:translateY(5px)}}' +
    '@media (prefers-reduced-motion:reduce){html.telas .tl-dica svg{animation:none}}' +
    // Celular e tablet: encaixe suave
    '@media (max-width:1023px),(hover:none),(pointer:coarse){html{scroll-snap-type:y proximity}[data-tela]{scroll-snap-align:start}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // Bolinhas de navegação
  var nav = document.createElement('nav');
  nav.className = 'tl-nav';
  nav.setAttribute('aria-label', 'Seções da página');
  nav.innerHTML = secoes.map(function (s, i) {
    return '<button type="button" data-i="' + i + '"><span>' + s.getAttribute('data-tela') + '</span><i></i></button>';
  }).join('');
  document.body.appendChild(nav);
  var botoes = [].slice.call(nav.querySelectorAll('button'));
  botoes.forEach(function (b) { b.addEventListener('click', function () { ir(Number(b.dataset.i)); }); });

  // Dica "role" no fim da primeira tela
  var dica = document.createElement('button');
  dica.type = 'button'; dica.className = 'tl-dica';
  dica.innerHTML = 'Role<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  dica.setAttribute('aria-label', 'Ir para a próxima seção');
  dica.addEventListener('click', function () { ir(1); });
  if (getComputedStyle(secoes[0]).position === 'static') secoes[0].style.position = 'relative';
  secoes[0].appendChild(dica);

  var ativo = false, animando = false, travado = false, ultimaRoda = 0, acumulado = 0, raf = null;

  function topo(el) { return Math.round(el.getBoundingClientRect().top + window.scrollY); }
  function fimPagina() { return Math.max(0, document.documentElement.scrollHeight - innerHeight); }
  // Paradas: o topo de cada seção e, se sobrar (rodapé), o fim da página.
  function paradas() {
    var p = secoes.map(function (s) { return Math.min(topo(s), fimPagina()); });
    if (fimPagina() > p[p.length - 1] + 8) p.push(fimPagina());
    return p;
  }
  function atual() {
    var y = window.scrollY + innerHeight * 0.4, i = 0;
    secoes.forEach(function (s, k) { if (topo(s) <= y) i = k; });
    return i;
  }
  function marcar() {
    var i = atual();
    botoes.forEach(function (b, k) { b.setAttribute('aria-current', String(k === i)); });
    html.classList.toggle('tl-andou', window.scrollY > 40);
  }

  function animar(alvo, dur) {
    cancelAnimationFrame(raf);
    var ini = window.scrollY, dist = alvo - ini;
    if (Math.abs(dist) < 2) { animando = false; return; }
    if (reduzido) { window.scrollTo(0, alvo); animando = false; marcar(); return; }
    var t0 = performance.now();
    dur = dur || Math.min(900, 520 + Math.abs(dist) * 0.12);
    animando = true;
    (function passo(t) {
      var k = Math.min(1, (t - t0) / dur);
      var e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; // easeInOutCubic
      window.scrollTo(0, ini + dist * e);
      if (k < 1) raf = requestAnimationFrame(passo);
      else { animando = false; marcar(); }
    })(t0);
  }
  function ir(i) {
    var p = paradas();
    i = Math.max(0, Math.min(p.length - 1, i));
    animar(p[i]);
  }
  // Próximo passo a partir da posição atual (direção +1 / -1).
  function passo(dir) {
    var p = paradas(), y = window.scrollY;
    var i = atual(), s = secoes[i], r = s.getBoundingClientRect();
    // Seção mais alta que a tela: primeiro percorre o conteúdo dela.
    if (dir > 0 && r.bottom > innerHeight + 4 && r.top <= 4) return animar(y + Math.min(innerHeight * 0.85, r.bottom - innerHeight), 450);
    if (dir < 0 && r.top < -4 && y > p[i] + 4) return animar(Math.max(p[i], y - innerHeight * 0.85), 450);
    var alvo = null;
    if (dir > 0) { for (var k = 0; k < p.length; k++) if (p[k] > y + 4) { alvo = p[k]; break; } }
    else { for (var j = p.length - 1; j >= 0; j--) if (p[j] < y - 4) { alvo = p[j]; break; } }
    if (alvo !== null) animar(alvo);
  }

  function bloqueado() { return !ativo || document.getElementById('pe-splash'); }
  function rolavelDentro(el, dy) {
    for (; el && el !== document.body && el !== html; el = el.parentElement) {
      var cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) {
        if (dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
        if (dy < 0 && el.scrollTop > 0) return true;
      }
    }
    return false;
  }

  window.addEventListener('wheel', function (e) {
    if (bloqueado() || e.ctrlKey) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // gesto lateral (carrossel)
    if (rolavelDentro(e.target, e.deltaY)) return;
    e.preventDefault();
    var agora = performance.now(), intervalo = agora - ultimaRoda;
    ultimaRoda = agora;
    // Depois de um pulo, ignora o "embalo" do trackpad até a roda parar um instante.
    if (animando || (travado && intervalo < 220)) return;
    travado = false;
    acumulado += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    if (Math.abs(acumulado) < 24) return;
    var dir = acumulado > 0 ? 1 : -1;
    acumulado = 0;
    travado = true;
    passo(dir);
  }, { passive: false });

  window.addEventListener('keydown', function (e) {
    if (bloqueado() || e.altKey || e.ctrlKey || e.metaKey) return;
    var t = e.target, tag = (t && t.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || (t && t.isContentEditable)) return;
    var k = e.key, dir = 0;
    if (k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) dir = 1;
    else if (k === 'ArrowUp' || k === 'PageUp' || (k === ' ' && e.shiftKey)) dir = -1;
    else if (k === 'Home') { e.preventDefault(); return ir(0); }
    else if (k === 'End') { e.preventDefault(); return animar(fimPagina()); }
    if (!dir) return;
    if (k === ' ' && /BUTTON|A|SUMMARY/.test(tag)) return;
    e.preventDefault();
    if (!animando) passo(dir);
  });

  // Links internos (#oferta, #modelos) também deslizam até a seção.
  document.addEventListener('click', function (e) {
    if (bloqueado()) return;
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a || a.getAttribute('href').length < 2) return;
    var alvo = document.getElementById(a.getAttribute('href').slice(1));
    if (!alvo) return;
    e.preventDefault();
    var sec = alvo.closest('[data-tela]') || alvo;
    var i = secoes.indexOf(sec);
    if (i >= 0) ir(i); else animar(Math.min(topo(alvo), fimPagina()));
  });

  // Rolagem com a barra lateral ou arrastando: só atualiza as bolinhas.
  var tick = null;
  window.addEventListener('scroll', function () { if (!tick) tick = requestAnimationFrame(function () { tick = null; marcar(); }); }, { passive: true });

  function ligar() {
    ativo = mq.matches;
    html.classList.toggle('telas', ativo);
    marcar();
  }
  var rz = null;
  window.addEventListener('resize', function () {
    clearTimeout(rz);
    rz = setTimeout(function () { ligar(); if (ativo && !animando) { var p = paradas(), i = atual(); if (Math.abs(window.scrollY - p[i]) < innerHeight * 0.5) window.scrollTo(0, p[i]); } }, 150);
  });
  if (mq.addEventListener) mq.addEventListener('change', ligar);
  ligar();
})();
