// Título adaptável ao anúncio, links de checkout e eventos do Pixel.
(function () {
  var cfg = window.LP_CONFIG || {};
  var params = new URLSearchParams(location.search);

  // 1. Pixel do Meta
  if (cfg.pixelId) {
    !function (f, b, e, v, n, t, s) {
      if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments) };
      if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = [];
      t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s)
    }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    fbq('init', cfg.pixelId);
    fbq('track', 'PageView');
  }
  function track(name, data, opts) {
    if (window.fbq) fbq('track', name, data || {}, opts || {});
  }
  window.LP_TRACK = track;

  // Páginas sem título adaptável (obrigado, termos) param aqui.
  var page = document.body.getAttribute('data-page');
  if (!page) return;

  // 2. Título conforme o anúncio: ?v=jump-cut | cenario | iluminacao | som
  var copy = window.LP_COPY || {};
  var v = (params.get('v') || '').toLowerCase();
  if (!copy[v]) v = 'geral';
  var c = copy[v];
  if (c) {
    Object.keys(c).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.textContent = c[id];
    });
  }

  // 3. Pacotes e links de compra. Os pacotes vêm do servidor (/api/pacotes), a mesma fonte do checkout.
  //    Todo link com data-buy="<id do pacote>" vai para o checkout levando a página, o vídeo e as UTMs.
  var q = new URLSearchParams();
  q.set('src', page);
  q.set('v', v);
  ['utm_source', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (k) {
    if (params.get(k)) q.set(k, params.get(k).slice(0, 60));
  });
  var pacotes = cfg.pacotes || [];
  var brl = function (n) { return 'R$ ' + Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  // Os botões de pacote levam para a montagem do vídeo (/montar/), que calcula os créditos e segue para conta e pagamento.
  var urlFor = function (id) { return '/montar/?pacote=' + encodeURIComponent(id) + '&' + q.toString(); };
  function wireBuy() {
    document.querySelectorAll('a[data-montar]').forEach(function (a) { a.setAttribute('href', '/montar/?' + q.toString()); });
    document.querySelectorAll('a[data-buy]').forEach(function (a) {
      var id = a.getAttribute('data-buy') || (pacotes[0] && pacotes[0].id) || '1';
      a.setAttribute('href', urlFor(id));
      if (a.__wired) return;
      a.__wired = true;
      a.addEventListener('click', function () {
        var p = pacotes.filter(function (x) { return x.id === id; })[0];
        track('AddToCart', { value: p ? p.preco : undefined, currency: cfg.currency, content_name: 'Profissional Edit', num_items: p ? p.creditos : 1 });
      });
    });
  }
  function renderPacotes() {
    if (!pacotes.length) return;
    var porVideo = Math.min.apply(null, pacotes.map(function (p) { return p.preco / p.creditos; }));
    document.querySelectorAll('[data-a-partir]').forEach(function (el) { el.textContent = brl(porVideo); });
    var maxC = Math.max.apply(null, pacotes.map(function (p) { return p.creditos; }));
    document.querySelectorAll('[data-pacotes]').forEach(function (box) {
      box.innerHTML = pacotes.map(function (p) {
        var best = p.creditos === maxC && pacotes.length > 1;
        return '<a class="pkg' + (best ? ' best' : '') + '" data-buy="' + p.id + '" href="' + urlFor(p.id) + '">' +
          (best ? '<span class="pkg-tag">MAIS VANTAJOSO</span>' : '') +
          '<span class="pkg-n">' + p.creditos + (p.creditos === 1 ? ' crédito' : ' créditos') + '</span>' +
          '<span class="pkg-p">' + brl(p.preco) + '</span>' +
          '<span class="pkg-e">' + (p.creditos > 1 ? brl(p.preco / p.creditos) + '/crédito' : 'para experimentar') + '</span>' +
          '<span class="pkg-b">Escolher</span></a>';
      }).join('');
    });
    wireBuy();
  }
  wireBuy();
  renderPacotes();
  // Tabela de consumo de créditos (mesma fonte do pedido e do servidor)
  function renderCatalogo(c) {
    var box = document.querySelector('[data-catalogo]');
    if (!box || !c) return;
    var num = function (centi) { return String(Math.round(centi) / 100).replace('.', ','); };
    var row = function (nome, sub, val) { return '<div class="cat-row"><span>' + nome + (sub ? '<small>' + sub + '</small>' : '') + '</span><b>' + val + '</b></div>'; };
    var un = { minuto: ' / min', '2min': ' / 2 min', bloco: ' / bloco', fixo: '' };
    // Os efeitos cobrados por cena viram uma linha só, para a tabela não ficar enorme.
    var porCena = function (a) { return a.cobranca === 'bloco' && !/^bloco/.test(a.unidade) && a.id !== 'motion_inter'; };
    var cenas = c.adicionais.filter(porCena).map(function (a) { return a.custo; });
    box.innerHTML = '<div class="cat-col"><h3>Tipos de vídeo</h3>' +
      c.tipos.map(function (t) { return row(t.nome, 'Final até ' + t.finalMin + ' min · bruto até ' + t.brutoMin + ' min', num(t.custo) + (t.custo === 100 ? ' crédito' : ' créditos')); }).join('') +
      row('Minuto final extra', 'Acima do limite do tipo', '+' + num(c.minutoExtra.custo) + ' crédito') + '</div>' +
      '<div class="cat-col"><h3>Adicionais</h3>' +
      c.adicionais.filter(function (a) { return !porCena(a); }).map(function (a) { return row(a.nome, '', a.cobranca === 'fixo' ? num(a.custo) + ' créditos' : num(a.custo) + un[a.cobranca]); }).join('') +
      (cenas.length ? row('Efeitos por cena', 'Orbit, Glitch, Doodle e outros ' + (cenas.length - 3), num(Math.min.apply(null, cenas)) + ' a ' + num(Math.max.apply(null, cenas))) : '') + '</div>';
  }
  fetch('/api/pacotes').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (d && d.pacotes && d.pacotes.length) { pacotes = d.pacotes; renderPacotes(); }
    if (d && d.catalogo) renderCatalogo(d.catalogo);
  }).catch(function () {});

  // 4. Barra fixa de compra no celular aparece depois que o primeiro botão sai da tela
  var sticky = document.querySelector('.sticky');
  if (sticky) {
    var onScroll = function () { sticky.classList.toggle('show', window.scrollY > 700); };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  track('ViewContent', { currency: cfg.currency, content_name: 'Profissional Edit' });
})();
