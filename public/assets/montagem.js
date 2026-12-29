// Montagem do vídeo (o "totem"): mesma conta de créditos do servidor (src/lib/catalogo.js),
// pacote recomendado e a escolha guardada no navegador entre /montar/, o cadastro, o checkout e /conta/novo/.
(function () {
  var CHAVE = 'pe_montagem';

  // Fonte escolhida -> família CSS usada na prévia
  var FONTES_CSS = {
    'Padrão da equipe': "'Montserrat',Inter,sans-serif",
    'Inter': 'Inter,sans-serif',
    'Montserrat': "'Montserrat',sans-serif",
    'Poppins': "'Poppins',sans-serif",
    'Bebas Neue': "'Bebas Neue',Impact,sans-serif",
    'Space Grotesk': "'Space Grotesk',sans-serif",
    'Outra (descrevo no pedido)': 'Inter,sans-serif'
  };
  var FONTES_LINK = 'https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800&family=Poppins:wght@600;700&family=Bebas+Neue&display=swap';

  var FORMATO_NOME = { vertical: 'Vertical 9:16', horizontal: 'Horizontal 16:9', quadrado: 'Quadrado 1:1', manter: 'Formato original' };

  function padrao() {
    return { tipo: 'curto', minutosExtras: 0, adicionais: {}, formato: 'vertical', fonte: 'Padrão da equipe', cor: '', chamada: '', modelo: '' };
  }

  // Normaliza uma escolha qualquer (salva, de um modelo ou da URL) contra o catálogo.
  function normalizar(cat, x) {
    var st = padrao();
    x = x || {};
    if (cat.tipos.some(function (t) { return t.id === x.tipo; })) st.tipo = x.tipo;
    st.minutosExtras = Math.max(0, Math.min(cat.minutoExtra.max, Math.floor(Number(x.minutosExtras) || 0)));
    if (x.adicionais && typeof x.adicionais === 'object') {
      cat.adicionais.forEach(function (a) {
        var v = x.adicionais[a.id];
        if (!v) return;
        st.adicionais[a.id] = a.cobranca === 'bloco' ? Math.max(1, Math.min(a.max, Math.floor(Number(v) || 1))) : 1;
      });
    }
    if (cat.formatos.indexOf(x.formato) >= 0) st.formato = x.formato;
    if (cat.fontes.indexOf(x.fonte) >= 0) st.fonte = x.fonte;
    if (/^#[0-9a-f]{6}$/i.test(x.cor || '')) st.cor = x.cor.toUpperCase();
    st.chamada = String(x.chamada || '').slice(0, 300);
    st.modelo = String(x.modelo || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40);
    return st;
  }

  function custoDe(a, v, finalMin) {
    return a.cobranca === 'bloco' ? a.custo * v : a.cobranca === 'minuto' ? a.custo * finalMin : a.cobranca === '2min' ? a.custo * Math.ceil(finalMin / 2) : a.custo;
  }

  // Mesma regra de src/lib/catalogo.js -> orcamento(). Valores em centésimos de crédito.
  function orcamento(cat, st) {
    var tipo = cat.tipos.filter(function (t) { return t.id === st.tipo; })[0] || cat.tipos[0];
    var finalMin = tipo.finalMin + st.minutosExtras;
    var itens = [{ id: tipo.id, nome: tipo.nome + ' (até ' + finalMin + ' min final)', custo: tipo.custo }];
    if (st.minutosExtras) itens.push({ id: 'minutos_extras', nome: st.minutosExtras + ' min final extra', custo: st.minutosExtras * cat.minutoExtra.custo });
    cat.adicionais.forEach(function (a) {
      var v = st.adicionais[a.id];
      if (!v) return;
      itens.push({ id: a.id, nome: a.cobranca === 'bloco' ? a.nome + ' × ' + v : a.nome, custo: custoDe(a, v, finalMin) });
    });
    return {
      tipo: tipo, finalMin: finalMin, itens: itens,
      custo: itens.reduce(function (s, i) { return s + i.custo; }, 0),
      brutoMaxSeg: (tipo.brutoMin + st.minutosExtras * cat.minutoExtra.brutoMin) * 60,
      maxBytes: tipo.maxGB * 1073741824
    };
  }

  function precoExtra(a, finalMin) {
    var c = function (v) { return String(Math.round(v) / 100).replace('.', ','); };
    if (a.cobranca === 'bloco') return c(a.custo) + ' por ' + a.unidade;
    if (a.cobranca === 'minuto') return c(a.custo) + '/min → ' + c(a.custo * finalMin);
    if (a.cobranca === '2min') return c(a.custo) + ' a cada 2 min → ' + c(a.custo * Math.ceil(finalMin / 2));
    return c(a.custo);
  }

  // Quantidade exata: mesma regra de src/lib/credits.js -> exactPackage(). centi = centésimos de crédito.
  // null quando está abaixo do mínimo ou quando já existe um pacote com essa quantidade.
  function exato(pacotes, centi, min) {
    centi = Math.round(centi);
    if (!min || centi < min || pacotes.some(function (p) { return p.creditos * 100 === centi; })) return null;
    var base = pacotes.filter(function (p) { return p.creditos * 100 <= centi; }).sort(function (a, b) { return b.creditos - a.creditos; })[0];
    return base ? { id: 'exato', creditos: centi / 100, preco: Math.round(centi * base.preco / base.creditos) / 100 } : null;
  }

  // Quantos créditos faltam e a opção mais barata que cobre (pacote ou quantidade exata).
  function recomendar(pacotes, custoCenti, saldo, min) {
    var centi = Math.max(0, Math.round(custoCenti - (saldo || 0) * 100));
    var ex = exato(pacotes, centi, min);
    var ord = pacotes.concat(ex || []).filter(function (p) { return p.creditos * 100 >= centi; })
      .sort(function (a, b) { return a.preco - b.preco || b.creditos - a.creditos; });
    return { falta: centi / 100, exato: ex, pacote: centi ? ord[0] || null : null };
  }

  // Outro tipo que dá o mesmo tempo (ou mais) sem custar mais que o tipo atual com minutos extras.
  function tipoMelhor(cat, st) {
    var o = orcamento(cat, st), base = o.tipo.custo + st.minutosExtras * cat.minutoExtra.custo;
    return cat.tipos.filter(function (t) { return t.id !== st.tipo && t.finalMin >= o.finalMin && t.custo <= base; })[0] || null;
  }
  function dicaTipo(cat, st) {
    var t = tipoMelhor(cat, st);
    return t ? ' Dica: ' + t.nome + ' (até ' + t.finalMin + ' min) usa ' + t.custo / 100 + ' créditos e dá o mesmo tempo ou mais.' : '';
  }

  // Imagens de apoio e tela verde precisam de material: pelo menos 6 inserções por minuto final.
  var POR_MINUTO = 6, PEDEM = { broll: 1, tela: 1 };
  function minimo(id, finalMin) { return PEDEM[id] ? POR_MINUTO * finalMin : 0; }
  function notaMinimo(id, finalMin) {
    var n = minimo(id, finalMin);
    return n ? 'Separe pelo menos ' + n + ' fotos ou vídeos (' + POR_MINUTO + ' por minuto).' : '';
  }
  // Opções da montagem em abas que abrem, com exemplo em vídeo, preço e quantidade.
  // get() devolve a escolha atual; mudou() é chamado depois de cada toque. Devolve { atualizar(finalMin) }.
  function opcoes(el, cat, get, mudou) {
    var E = window.PE.esc, num = function (v) { return String(Math.round(v) / 100).replace('.', ','); };
    el.innerHTML = cat.grupos.map(function (g) {
      var as = cat.adicionais.filter(function (a) { return a.grupo === g.id; });
      return '<details class="aba" data-g="' + g.id + '"><summary><b>' + E(g.nome) + '</b><i></i><small>' + E(g.resumo) + '</small></summary><div class="ops">' + as.map(function (a) {
        return '<div class="op' + (a.clipe ? '' : ' larga') + '" data-id="' + a.id + '"><label><input type="checkbox" data-x="' + a.id + '">' +
          (a.clipe ? '<span class="ex"><video src="/midia/l/' + a.clipe + '.mp4" data-capa="/midia/p/' + a.clipe + '.jpg" muted loop playsinline preload="none" tabindex="-1" aria-hidden="true"></video></span>' : '') +
          '<b>' + E(a.nome) + '</b><small>' + E(a.descricao) + '</small><span class="c"></span></label>' +
          (a.cobranca === 'bloco' ? '<div class="qty" hidden><span>' + (/^bloco/.test(a.unidade) ? 'Blocos' : 'Quantas vezes') + '</span><span class="step"><button type="button" data-d="-1" aria-label="Menos: ' + E(a.nome) + '">−</button><span></span><button type="button" data-d="1" aria-label="Mais: ' + E(a.nome) + '">+</button></span></div>' : '') +
          '<small class="alerta" hidden></small></div>';
      }).join('') + '</div></details>';
    }).join('');
    var calmo = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var olho = 'IntersectionObserver' in window && !calmo ? new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) e.target.play().catch(function () {}); else e.target.pause(); });
    }, { threshold: 0.3 }) : null;
    el.querySelectorAll('.aba').forEach(function (d) {
      d.addEventListener('toggle', function () {
        d.querySelectorAll('video').forEach(function (v) { if (d.open && !v.poster) v.poster = v.dataset.capa; if (olho) d.open ? olho.observe(v) : olho.unobserve(v); if (!d.open) v.pause(); });
      });
    });
    cat.adicionais.forEach(function (a) {
      var op = el.querySelector('.op[data-id="' + a.id + '"]');
      op.querySelector('input').onchange = function () { if (this.checked) get().adicionais[a.id] = 1; else delete get().adicionais[a.id]; mudou(); };
      op.querySelectorAll('.step button').forEach(function (b) {
        b.onclick = function () { var ad = get().adicionais; ad[a.id] = Math.max(1, Math.min(a.max, (ad[a.id] || 1) + Number(b.dataset.d))); mudou(); };
      });
    });
    function atualizar(finalMin, abrir) {
      cat.grupos.forEach(function (g) {
        var n = 0, soma = 0, d = el.querySelector('.aba[data-g="' + g.id + '"]');
        cat.adicionais.forEach(function (a) {
          if (a.grupo !== g.id) return;
          var v = get().adicionais[a.id], op = d.querySelector('.op[data-id="' + a.id + '"]'), qt = op.querySelector('.qty'), al = op.querySelector('.alerta');
          op.querySelector('input').checked = !!v;
          op.querySelector('.c').textContent = '+' + precoExtra(a, finalMin);
          if (qt) { qt.hidden = !v; qt.querySelector('.step span').textContent = v || 1; }
          al.textContent = v ? notaMinimo(a.id, finalMin) : ''; al.hidden = !al.textContent;
          if (v) { n++; soma += custoDe(a, v, finalMin); }
        });
        d.querySelector('summary i').textContent = n ? n + (n > 1 ? ' escolhidos' : ' escolhido') + ' · +' + num(soma) : '';
        if (abrir) d.open = n > 0;
      });
    }
    return { atualizar: atualizar };
  }

  function salvar(st) { try { localStorage.setItem(CHAVE, JSON.stringify({ st: st, em: Date.now() })); } catch (e) { /* modo privado */ } }
  function ler() {
    try {
      var v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
      if (v && v.st && Date.now() - v.em < 30 * 86400000) return v.st;
    } catch (e) { /* nada salvo */ }
    return null;
  }
  // "Tela dividida" e "Tela verde" são um adicional só no pedido; o nome escolhido na opção A
  // segue como sugestão de texto em /conta/novo/.
  function salvarFormatos(nomes) { try { localStorage.setItem(CHAVE + '_formatos', JSON.stringify({ nomes: nomes, em: Date.now() })); } catch (e) { /* modo privado */ } }
  function lerFormatos() {
    try {
      var v = JSON.parse(localStorage.getItem(CHAVE + '_formatos') || 'null');
      if (v && Array.isArray(v.nomes) && Date.now() - v.em < 30 * 86400000) return v.nomes.map(String);
    } catch (e) { /* nada salvo */ }
    return [];
  }
  function limpar() { try { localStorage.removeItem(CHAVE); localStorage.removeItem(CHAVE + '_formatos'); } catch (e) { /* nada */ } }

  var modelosP = null;
  function modelos() {
    if (!modelosP) modelosP = fetch('/assets/modelos.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : { modelos: [] }; })
      .then(function (d) { return d.modelos || []; }).catch(function () { return []; });
    return modelosP;
  }

  function carregarFontes() {
    if (document.querySelector('link[data-pe-fontes]')) return;
    var l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = FONTES_LINK; l.setAttribute('data-pe-fontes', '');
    document.head.appendChild(l);
  }

  window.PEMontagem = {
    padrao: padrao, normalizar: normalizar, orcamento: orcamento, precoExtra: precoExtra, exato: exato, recomendar: recomendar, dicaTipo: dicaTipo, notaMinimo: notaMinimo, opcoes: opcoes,
    salvar: salvar, ler: ler, limpar: limpar, salvarFormatos: salvarFormatos, lerFormatos: lerFormatos, modelos: modelos, carregarFontes: carregarFontes,
    FONTES_CSS: FONTES_CSS, FORMATO_NOME: FORMATO_NOME
  };
})();
