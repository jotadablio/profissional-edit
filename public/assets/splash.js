// Abertura do site com a animação da marca (Opção 1 · "O corte", manual de identidade):
// o losango entra, a lâmina marca o corte, as metades saltam, surge o nome e a logo voa para o cabeçalho.
// Uma vez por sessão. Toque, clique ou tecla pula. Quem pede menos movimento não vê.
// Uso: <script src="/assets/splash.js" data-cor="#C6FF3D"></script> logo no começo do <body>.
// Em /conta/ só aparece depois do login (a página de entrar marca sessionStorage 'pe_splash_login').
(function () {
  var me = document.currentScript;
  var path = location.pathname;
  var ss = function (k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } };
  var reduzido = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var pedido = /[?&]splash=1/.test(location.search);
  if (!pedido) {
    if (/[?&]nosplash/.test(location.search) || reduzido) return;
    if (path.indexOf('/conta') === 0) { if (!ss('pe_splash_login')) return; }
    else if (ss('pe_splash_visto') || location.hash) return;
  }
  ss('pe_splash_visto', '1');
  try { sessionStorage.removeItem('pe_splash_login'); } catch (e) { /* nada */ }

  var cor = (me && me.getAttribute('data-cor')) || '#C6FF3D';
  var fundo = (me && me.getAttribute('data-fundo')) || '#06080C';
  var css = '' +
    '#pe-splash{position:fixed;inset:0;z-index:2147483000;background:' + fundo + ';display:flex;align-items:center;justify-content:center;cursor:pointer;' +
      'background-image:linear-gradient(rgba(255,255,255,.028) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.028) 1px,transparent 1px);background-size:48px 48px;background-position:center;transition:opacity .38s ease}' +
    '#pe-splash.sai{opacity:0;background-color:transparent;background-image:none;pointer-events:none}' +
    '#pe-splash.sai.rapido{transition-duration:.2s}' +
    '.sp-logo{display:flex;align-items:center;font:700 clamp(30px,7vw,56px)/1 "Space Grotesk",Inter,system-ui,sans-serif;color:#F2F5F9;letter-spacing:0;white-space:nowrap;will-change:transform}' +
    '.sp-sym{height:1.27em;width:1.03em;flex:none;overflow:visible;fill:' + cor + ';transform:scale(.12) rotate(-60deg);opacity:0;transition:transform .36s cubic-bezier(.2,1.25,.4,1),opacity .2s}' +
    '#pe-splash.f1 .sp-sym{transform:none;opacity:1}' +
    '.sp-sym path{transition:transform .17s cubic-bezier(.3,1.7,.5,1)}' +
    '.sp-sym .l{transform:translate(5px,20px)}.sp-sym .r{transform:translate(-5px,-20px)}' +
    '#pe-splash.f3 .sp-sym .l,#pe-splash.f3 .sp-sym .r{transform:none}' +
    '.sp-sym line{stroke:#fff;stroke-width:3;transform:scaleY(0);transform-box:fill-box;transform-origin:50% 0;opacity:0}' +
    '#pe-splash.f2 .sp-sym line{animation:sp-lamina .34s ease-out forwards}' +
    '@keyframes sp-lamina{0%{transform:scaleY(0);opacity:1}55%{transform:scaleY(1);opacity:1}100%{transform:scaleY(1);opacity:0}}' +
    '.sp-name{display:inline-flex;max-width:0;overflow:hidden;margin-left:0;transition:max-width .5s cubic-bezier(.2,.8,.2,1),margin-left .5s cubic-bezier(.2,.8,.2,1)}' +
    '#pe-splash.f4 .sp-name{max-width:9.5em;margin-left:.434em}' +
    '.sp-name span{display:inline-block;white-space:pre;opacity:0;filter:blur(6px);transform:translateX(-.12em);transition:opacity .32s ease,filter .32s ease,transform .32s ease}' +
    '#pe-splash.f4 .sp-name span{opacity:1;filter:none;transform:none}' +
    '.pe-brand-oculta{visibility:hidden}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var nome = 'Profissional Edit';
  var el = document.createElement('div');
  el.id = 'pe-splash';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div class="sp-logo"><svg class="sp-sym" viewBox="-65 -80 130 160" aria-hidden="true">' +
    '<path class="l" d="M-5-80-65-20-5 40Z"/><path class="r" d="M5-40 65 20 5 80Z"/><line x1="0" y1="-92" x2="0" y2="92"/></svg>' +
    '<span class="sp-name">' + nome.split('').map(function (c, i) { return '<span style="transition-delay:' + (120 + i * 26) + 'ms">' + c + '</span>'; }).join('') + '</span></div>';
  document.body.appendChild(el);
  var html = document.documentElement, overflow = html.style.overflow;
  html.style.overflow = 'hidden';

  var timers = [], acabou = false, brand = null;
  var depois = function (ms, fn) { timers.push(setTimeout(fn, ms)); };
  function marca() {
    var b = document.querySelector('.brand img');
    if (b && !brand) { brand = b.closest('.brand'); brand.classList.add('pe-brand-oculta'); }
    return b;
  }
  function limpar() {
    if (el.parentNode) el.parentNode.removeChild(el);
    if (brand) brand.classList.remove('pe-brand-oculta');
    html.style.overflow = overflow;
  }
  function fim(rapido) {
    if (acabou) return;
    acabou = true;
    timers.forEach(clearTimeout);
    if (rapido) el.classList.add('rapido');
    el.classList.add('sai');
    if (brand) brand.classList.remove('pe-brand-oculta');
    setTimeout(limpar, rapido ? 220 : 420);
  }
  // A logo voa até a marca do cabeçalho (mesmas proporções do manual, só muda a escala).
  function voar() {
    var alvo = marca();
    var logo = el.querySelector('.sp-logo');
    var r = alvo && alvo.getBoundingClientRect();
    if (!r || r.width === 0 || r.bottom < 0 || r.top > innerHeight) return fim(false);
    var lr = logo.getBoundingClientRect(), sym = logo.querySelector('.sp-sym').getBoundingClientRect();
    var s = r.height / sym.height;
    var ox = sym.left - lr.left, oy = sym.top + sym.height / 2 - lr.top;
    logo.style.transformOrigin = ox + 'px ' + oy + 'px';
    logo.style.transition = 'transform .55s cubic-bezier(.65,0,.25,1)';
    logo.style.transform = 'translate(' + (r.left - sym.left) + 'px,' + (r.top + r.height / 2 - (sym.top + sym.height / 2)) + 'px) scale(' + s + ')';
    depois(300, function () { el.style.transition = 'opacity .3s ease,background-color .3s ease'; el.style.backgroundColor = 'transparent'; el.style.backgroundImage = 'none'; });
    depois(560, function () { if (brand) brand.classList.remove('pe-brand-oculta'); fim(false); });
  }

  var fontes = document.fonts && document.fonts.load ? document.fonts.load('700 48px "Space Grotesk"').catch(function () {}) : Promise.resolve();
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      el.classList.add('f1');                                   // 0,00 o losango entra
      depois(380, function () { el.classList.add('f2'); });     // 0,38 a lâmina marca o corte
      depois(640, function () { el.classList.add('f3'); });     // 0,64 as metades saltam
      depois(900, function () {                                 // 0,90 corte seco: surge o nome
        Promise.race([fontes, new Promise(function (r) { setTimeout(r, 400); })]).then(function () { if (!acabou) el.classList.add('f4'); });
      });
      depois(1100, marca);
      depois(2250, voar);                                       // 2,25 vai para o cabeçalho
      depois(4200, function () { fim(false); });                // garantia
    });
  });
  el.addEventListener('click', function () { fim(true); });
  window.addEventListener('keydown', function () { fim(true); }, { once: true });
  document.addEventListener('visibilitychange', function () { if (document.hidden) fim(true); });
})();
