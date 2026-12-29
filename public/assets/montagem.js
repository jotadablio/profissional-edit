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
  var POR_MINUTO = 6, PEDEM = { broll: 'o B-roll', tela: 'a tela dividida ou verde' };
  function minimo(id, finalMin) { return PEDEM[id] ? POR_MINUTO * finalMin : 0; }
  function notaMinimo(id, finalMin) {
    var n = minimo(id, finalMin);
    return n ? 'Separe pelo menos ' + n + ' fotos ou vídeos (' + POR_MINUTO + ' por minuto).' : '';
  }
  // Pergunta antes de somar o adicional. Devolve uma Promise: true = prosseguir.
  function avisar(id, finalMin) {
    var n = minimo(id, finalMin);
    if (!n || !window.HTMLDialogElement) return Promise.resolve(true);
    return new Promise(function (ok) {
      var d = document.createElement('dialog'), b = 'min-height:48px;padding:0 20px;border-radius:6px;font:600 16px Inter,system-ui,sans-serif;cursor:pointer;flex:1 1 auto;';
      d.setAttribute('aria-labelledby', 'pe-aviso-t');
      d.style.cssText = 'max-width:460px;width:calc(100vw - 32px);box-sizing:border-box;padding:24px;border:1px solid #3b475d;border-radius:10px;background:#0c1017;color:#f2f5f9;font:400 16px/1.5 Inter,system-ui,sans-serif';
      d.innerHTML = '<h2 id="pe-aviso-t" style="font:700 24px/1.15 \'Space Grotesk\',sans-serif;letter-spacing:-.02em;margin:0 0 12px">Você precisa de pelo menos ' + POR_MINUTO + ' inserções por minuto</h2>' +
        '<p style="margin:0 0 12px;color:#b4bdcb">Para ' + PEDEM[id] + ' funcionar bem, envie no mínimo ' + POR_MINUTO + ' fotos ou vídeos por minuto do vídeo final. O seu, de até ' + finalMin + (finalMin > 1 ? ' minutos' : ' minuto') + ', pede <b style="color:#f2f5f9">pelo menos ' + n + '</b>.' +
        (id === 'broll' && n > 7 ? ' Cada bloco de B-roll cobre até 7, então são ' + Math.ceil(n / 7) + ' blocos. Você ajusta a quantidade na montagem.' : '') + '</p>' +
        '<p style="margin:0 0 20px;font-weight:600;color:#f2f5f9">Deseja prosseguir?</p>' +
        '<div style="display:flex;flex-wrap:wrap;gap:10px"><button type="button" value="sim" style="' + b + 'border:0;background:#c6ff3d;color:#06080c">Sim, prosseguir</button>' +
        '<button type="button" value="" style="' + b + 'border:1px solid #3b475d;background:none;color:#f2f5f9">Não, voltar</button></div>';
      d.querySelectorAll('button').forEach(function (x) { x.onclick = function () { d.close(x.value); }; });
      d.onclose = function () { var r = d.returnValue === 'sim'; d.remove(); ok(r); };
      document.body.appendChild(d); d.showModal();
    });
  }

  function salvar(st) { try { localStorage.setItem(CHAVE, JSON.stringify({ st: st, em: Date.now() })); } catch (e) { /* modo privado */ } }
  function ler() {
    try {
      var v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
      if (v && v.st && Date.now() - v.em < 30 * 86400000) return v.st;
    } catch (e) { /* nada salvo */ }
    return null;
  }
  // Formatos escolhidos pelo nome na opção A (ex.: "Orbit"). O pedido só guarda a categoria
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
    padrao: padrao, normalizar: normalizar, orcamento: orcamento, precoExtra: precoExtra, exato: exato, recomendar: recomendar, dicaTipo: dicaTipo, notaMinimo: notaMinimo, avisar: avisar,
    salvar: salvar, ler: ler, limpar: limpar, salvarFormatos: salvarFormatos, lerFormatos: lerFormatos, modelos: modelos, carregarFontes: carregarFontes,
    FONTES_CSS: FONTES_CSS, FORMATO_NOME: FORMATO_NOME
  };
})();
