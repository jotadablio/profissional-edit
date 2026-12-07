// Catálogo de consumo de créditos (planilha "Estimativa de custos e precificação").
// Internamente tudo é contado em CENTÉSIMOS de crédito: 1 crédito = 100.
// O mesmo catálogo vai para o navegador (/api/catalogo), e o servidor recalcula o custo
// de cada pedido; o valor mostrado ao cliente nunca é confiado sem conferência.

export const TIPOS = [
  { id: 'curto', nome: 'Vídeo curto', resumo: 'Reels, TikTok, Shorts', finalMin: 1, brutoMin: 6, maxGB: 3, custo: 100 },
  { id: 'medio', nome: 'Vídeo médio', resumo: 'Vídeos de até 3 minutos', finalMin: 3, brutoMin: 15, maxGB: 6, custo: 300 },
  { id: 'youtube', nome: 'YouTube / Aula', resumo: 'Vídeos de até 10 minutos', finalMin: 10, brutoMin: 30, maxGB: 10, custo: 1000 },
  { id: 'podcast', nome: 'Longo / Podcast', resumo: 'Vídeos de até 20 minutos', finalMin: 20, brutoMin: 60, maxGB: 20, custo: 2000 }
];

// Minuto final acima do limite do tipo: +1 crédito cada; libera +3 min de material bruto.
export const MINUTO_EXTRA = { custo: 100, brutoMin: 3, max: 10 };

// cobranca: 'minuto' = por minuto final | '2min' = a cada 2 minutos finais | 'bloco' = por bloco escolhido | 'fixo'
export const ADICIONAIS = [
  { id: 'pip', nome: 'Janela / PiP', descricao: 'Apresentador pequeno sobre tela ou imagem', cobranca: 'minuto', custo: 25 },
  { id: 'broll', nome: 'B-roll', descricao: 'Fotos ou vídeos que você envia, em blocos de até 7 inserções', cobranca: 'bloco', unidade: 'bloco de 7 inserções', max: 10, custo: 30 },
  { id: 'legendas', nome: 'Legendas dinâmicas', descricao: 'Destaque animado em template predefinido', cobranca: '2min', custo: 30 },
  { id: 'tela', nome: 'Tela dividida, verde ou gravação de tela', descricao: 'Dois quadros, recorte chroma ou tela com destaques', cobranca: 'minuto', custo: 40 },
  { id: 'motion_leve', nome: 'Motion leve', descricao: 'Tarjas, títulos e momentos animados, em blocos de 3', cobranca: 'bloco', unidade: 'bloco de 3 momentos', max: 10, custo: 50 },
  { id: 'cards', nome: 'Cards animados', descricao: 'Palestrantes, ofertas ou dados, em blocos de 3 cards', cobranca: 'bloco', unidade: 'bloco de 3 cards', max: 10, custo: 70 },
  { id: 'motion_inter', nome: 'Motion intermediário', descricao: 'Sequências em template mais elaborado', cobranca: 'bloco', unidade: 'bloco em template', max: 10, custo: 110 },
  { id: 'consultoria', nome: 'Consultoria com briefing', descricao: '30 a 45 minutos para entender marca, público e estilo. Agendamos pelo WhatsApp', cobranca: 'fixo', custo: 400 }
];

export const FORMATOS = ['vertical', 'horizontal', 'quadrado', 'manter'];
export const FONTES = ['Padrão da equipe', 'Inter', 'Montserrat', 'Poppins', 'Bebas Neue', 'Space Grotesk', 'Outra (descrevo no pedido)'];

export const catalogo = () => ({ tipos: TIPOS, minutoExtra: MINUTO_EXTRA, adicionais: ADICIONAIS, formatos: FORMATOS, fontes: FONTES });

// Valida a escolha do cliente e calcula o custo em centésimos. Devolve { error } ou o pedido normalizado.
export function orcamento(escolha = {}) {
  const tipo = TIPOS.find(t => t.id === escolha.tipo);
  if (!tipo) return { error: 'Escolha o tipo de vídeo.' };
  const minutosExtras = Math.max(0, Math.min(MINUTO_EXTRA.max, Math.floor(Number(escolha.minutosExtras) || 0)));
  const finalMin = tipo.finalMin + minutosExtras;
  const itens = [{ id: tipo.id, nome: `${tipo.nome} (até ${finalMin} min final)`, custo: tipo.custo }];
  if (minutosExtras) itens.push({ id: 'minutos_extras', nome: `${minutosExtras} minuto(s) final(is) extra(s)`, custo: minutosExtras * MINUTO_EXTRA.custo });
  const adicionais = [];
  const pedidos = escolha.adicionais && typeof escolha.adicionais === 'object' ? escolha.adicionais : {};
  for (const a of ADICIONAIS) {
    const raw = pedidos[a.id];
    if (!raw) continue;
    let qtd = 1, custo;
    if (a.cobranca === 'bloco') {
      qtd = Math.floor(Number(raw) || 0);
      if (qtd < 1) continue;
      if (qtd > a.max) return { error: `Máximo de ${a.max} ${a.unidade}s em ${a.nome}.` };
      custo = a.custo * qtd;
    } else if (a.cobranca === 'minuto') custo = a.custo * finalMin;
    else if (a.cobranca === '2min') custo = a.custo * Math.ceil(finalMin / 2);
    else custo = a.custo;
    adicionais.push({ id: a.id, qtd });
    itens.push({ id: a.id, nome: a.cobranca === 'bloco' ? `${a.nome} × ${qtd}` : a.nome, custo });
  }
  return {
    tipo: tipo.id,
    minutosExtras,
    finalMin,
    brutoMaxSeg: (tipo.brutoMin + minutosExtras * MINUTO_EXTRA.brutoMin) * 60,
    maxBytes: tipo.maxGB * 1024 ** 3,
    adicionais,
    itens,
    custo: itens.reduce((s, i) => s + i.custo, 0)
  };
}

// 155 -> "1,55"; 300 -> "3"
export function fmtCreditos(centi) {
  const v = Math.round(centi) / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '').replace('.', ',');
}
