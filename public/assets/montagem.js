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

  // Mesma regra de src/lib/catalogo.js -> orcamento(). Valores em centésimos de crédito.
  function orcamento(cat, st) {
    var tipo = cat.tipos.filter(function (t) { return t.id === st.tipo; })[0] || cat.tipos[0];
    var finalMin = tipo.finalMin + st.minutosExtras;
    var itens = [{ id: tipo.id, nome: tipo.nome + ' (até ' + finalMin + ' min final)', custo: tipo.custo }];
    if (st.minutosExtras) itens.push({ id: 'minutos_extras', nome: st.minutosExtras + ' min final extra', custo: st.minutosExtras * cat.minutoExtra.custo });
    cat.adicionais.forEach(function (a) {
      var v = st.adicionais[a.id];
      if (!v) return;
      var c = a.cobranca === 'bloco' ? a.custo * v : a.cobranca === 'minuto' ? a.custo * finalMin : a.cobranca === '2min' ? a.custo * Math.ceil(finalMin / 2) : a.custo;
      itens.push({ id: a.id, nome: a.cobranca === 'bloco' ? a.nome + ' × ' + v : a.nome, custo: c });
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

  // Quantos créditos inteiros faltam e qual o menor pacote que cobre.
  function recomendar(pacotes, custoCenti, saldo) {
    var falta = Math.max(0, Math.ceil(custoCenti / 100 - (saldo || 0) - 1e-9));
    var ord = pacotes.slice().sort(function (a, b) { return a.creditos - b.creditos; });
    var ideal = ord.filter(function (p) { return p.creditos >= falta; })[0] || ord[ord.length - 1];
    return { falta: falta, pacote: falta ? ideal : null, videos: function (p) { return Math.floor((p.creditos + (saldo || 0)) / (custoCenti / 100) + 1e-9); } };
  }

  function salvar(st) { try { localStorage.setItem(CHAVE, JSON.stringify({ st: st, em: Date.now() })); } catch (e) { /* modo privado */ } }
  function ler() {
    try {
      var v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
      if (v && v.st && Date.now() - v.em < 30 * 86400000) return v.st;
    } catch (e) { /* nada salvo */ }
    return null;
  }
  // Formatos escolhidos pelo nome na página inicial C (ex.: "Orbit"). O pedido só guarda a categoria
  // ("Cards animados"), então os nomes seguem como sugestão de texto em /conta/novo/.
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
    padrao: padrao, normalizar: normalizar, orcamento: orcamento, precoExtra: precoExtra, recomendar: recomendar,
    salvar: salvar, ler: ler, limpar: limpar, salvarFormatos: salvarFormatos, lerFormatos: lerFormatos, modelos: modelos, carregarFontes: carregarFontes,
    FONTES_CSS: FONTES_CSS, FORMATO_NOME: FORMATO_NOME
  };
})();
