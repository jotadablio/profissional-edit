// Catálogo de consumo de créditos (planilha "Estimativa de custos e precificação").
// Internamente tudo é contado em CENTÉSIMOS de crédito: 1 crédito = 100.
// O mesmo catálogo vai para o navegador (/api/catalogo), e o servidor recalcula o custo
// de cada pedido; o valor mostrado ao cliente nunca é confiado sem conferência.

export const TIPOS = [
  { id: 'curto', nome: 'Vídeo curto', resumo: 'Reels, TikTok, Shorts', finalMin: 1, brutoMin: 6, maxGB: 3, custo: 100 },
  { id: 'medio', nome: 'Vídeo médio', resumo: 'Vídeos de até 5 minutos', finalMin: 5, brutoMin: 15, maxGB: 6, custo: 400 },
  { id: 'youtube', nome: 'YouTube / Aula', resumo: 'Vídeos de até 10 minutos', finalMin: 10, brutoMin: 30, maxGB: 10, custo: 700 }
];

// Minuto final acima do limite do tipo: +1 crédito cada; libera +3 min de material bruto.
export const MINUTO_EXTRA = { custo: 100, brutoMin: 3, max: 10 };

// Grupos em que os adicionais aparecem (abas da montagem e da página inicial).
export const GRUPOS = [
  { id: 'montagem', nome: 'Montagem e legenda', resumo: 'Tela dividida, tela verde, gravação de tela, imagens e legenda' },
  { id: 'cards', nome: 'Cards animados', resumo: 'Listas, painéis, gráficos e fotos em volta de quem fala' },
  { id: 'leve', nome: 'Motion leve', resumo: 'Títulos, zoom, transições e palavras grandes' },
  { id: 'inter', nome: 'Motion intermediário', resumo: 'Cenas com recorte e fundo animado' },
  { id: 'consultoria', nome: 'Consultoria', resumo: 'Conversa para entender a sua marca' }
];

// cobranca: 'minuto' = por minuto final | '2min' = a cada 2 minutos finais | 'bloco' = por unidade escolhida | 'fixo'
// clipe = exemplo em /midia/l/<clipe>.mp4 e /midia/p/<clipe>.jpg
export const ADICIONAIS = [
  { id: 'tela', grupo: 'montagem', clipe: 'doddle', nome: 'Tela dividida', descricao: 'Quem fala embaixo, imagem ou animação em cima', cobranca: 'minuto', custo: 15 },
  { id: 'verde', grupo: 'montagem', clipe: 'f-verde', nome: 'Tela verde', descricao: 'A pessoa recortada sobre outro fundo', cobranca: 'minuto', custo: 15 },
  { id: 'gravacao', grupo: 'montagem', clipe: 'f-gravacao', nome: 'Gravação de tela', descricao: 'A tela do seu app, site ou sistema, com destaques', cobranca: 'minuto', custo: 15 },
  { id: 'pip', grupo: 'montagem', clipe: 'q3', nome: 'Janela / PiP', descricao: 'Quem fala aparece pequeno sobre a tela', cobranca: 'minuto', custo: 10 },
  { id: 'broll', grupo: 'montagem', clipe: 'broll', nome: 'Imagens de apoio (B-roll)', descricao: 'Fotos ou vídeos que você envia, em blocos de até 7', cobranca: 'bloco', unidade: 'bloco de 7 inserções', max: 10, custo: 15 },
  { id: 'legendas', grupo: 'montagem', clipe: 'legenda', nome: 'Legendas dinâmicas', descricao: 'A palavra importante ganha cor na hora em que é dita', cobranca: '2min', custo: 15 },

  { id: 'cards', grupo: 'cards', clipe: 'q1', nome: 'Cards e checklist', descricao: 'Lista que vai sendo marcada, oferta ou dados', cobranca: 'bloco', unidade: 'bloco de 3 cards', max: 10, custo: 30 },
  { id: 'orbit', grupo: 'cards', clipe: 'f-orbit', nome: 'Orbit', descricao: 'Fotos girando em volta de quem fala', cobranca: 'bloco', unidade: 'cena', max: 10, custo: 30 },
  { id: 'painel', grupo: 'cards', clipe: 'f-painel', nome: 'Painel de app', descricao: 'Um aplicativo funcionando na parte de cima', cobranca: 'bloco', unidade: 'tela', max: 10, custo: 20 },
  { id: 'grafico', grupo: 'cards', clipe: 'f-grafico', nome: 'Gráfico crescendo', descricao: 'A linha sobe atrás da pessoa', cobranca: 'bloco', unidade: 'gráfico', max: 10, custo: 25 },
  { id: 'recua', grupo: 'cards', clipe: 'f-recua', nome: 'Câmera recua', descricao: 'O vídeo vira uma janela dentro de outra tela', cobranca: 'bloco', unidade: 'cena', max: 10, custo: 20 },
  { id: 'linha', grupo: 'cards', clipe: 'f-linha', nome: 'Linha do tempo', descricao: 'As etapas passam na ordem da fala', cobranca: 'bloco', unidade: 'inserção', max: 10, custo: 15 },

  { id: 'motion_leve', grupo: 'leve', clipe: 'titulos', nome: 'Títulos animados', descricao: 'Um título ou tarja entra junto com a fala', cobranca: 'bloco', unidade: 'bloco de 3 momentos', max: 10, custo: 20 },
  { id: 'palavras', grupo: 'leve', clipe: 'f-palavras', nome: 'Zoom com palavras', descricao: 'Zoom lento com palavras grandes', cobranca: 'bloco', unidade: 'trecho', max: 10, custo: 10 },
  { id: 'atravessa', grupo: 'leve', clipe: 'f-atravessa', nome: 'Zoom que atravessa', descricao: 'A câmera passa de uma cena para a outra', cobranca: 'bloco', unidade: 'transição', max: 10, custo: 15 },
  { id: 'matchcut', grupo: 'leve', clipe: 'f-matchcut', nome: 'Match-cut', descricao: 'A palavra fica parada enquanto as páginas trocam', cobranca: 'bloco', unidade: 'cartão', max: 10, custo: 15 },
  { id: 'glitch', grupo: 'leve', clipe: 'f-glitch', nome: 'Glitch', descricao: 'Uma falha rápida de imagem marca a virada', cobranca: 'bloco', unidade: 'transição', max: 10, custo: 10 },
  { id: 'gigante', grupo: 'leve', clipe: 'f-gigante', nome: 'Legenda gigante', descricao: 'A frase toma conta da tela', cobranca: 'bloco', unidade: 'trecho', max: 10, custo: 10 },

  { id: 'parede', grupo: 'inter', clipe: 'f-parede', nome: 'Parede de vídeos', descricao: 'Vários vídeos enchem a parede atrás', cobranca: 'bloco', unidade: 'cena', max: 10, custo: 30 },
  { id: 'moldura', grupo: 'inter', clipe: 'f-moldura', nome: 'Moldura quebrada', descricao: 'A pessoa sai para fora do celular', cobranca: 'bloco', unidade: 'cena', max: 10, custo: 20 },
  { id: 'manchetes', grupo: 'inter', clipe: 'f-manchetes', nome: 'Parede de manchetes', descricao: 'Manchetes se acumulam atrás de quem fala', cobranca: 'bloco', unidade: 'cena', max: 10, custo: 30 },
  { id: 'papel', grupo: 'inter', clipe: 'f-papel', nome: 'Papel recortado', descricao: 'Recorte de papel com letras coladas', cobranca: 'bloco', unidade: 'cena', max: 10, custo: 35 },
  { id: 'doodle', grupo: 'inter', clipe: 'f-doodle', nome: 'Doodle', descricao: 'Contorno e rabiscos feitos à mão', cobranca: 'bloco', unidade: 'cena', max: 10, custo: 35 },
  { id: 'capa', grupo: 'inter', clipe: 'f-capa', nome: 'Capa de revista', descricao: 'Um título gigante atrás da cabeça', cobranca: 'bloco', unidade: 'cena', max: 10, custo: 20 },
  { id: 'vidro', grupo: 'inter', clipe: 'f-vidro', nome: 'Palavra de vidro', descricao: 'Palavra transparente em 3D atrás da pessoa', cobranca: 'bloco', unidade: 'cena', max: 10, custo: 20 },
  { id: 'holofote', grupo: 'inter', clipe: 'f-holofote', nome: 'Holofote', descricao: 'Fundo escuro e luz só em quem fala', cobranca: 'bloco', unidade: 'cena', max: 10, custo: 25 },
  { id: 'motion_inter', grupo: 'inter', clipe: 'st', nome: 'Animação sob medida', descricao: 'Uma sequência criada para o seu tema', cobranca: 'bloco', unidade: 'sequência', max: 10, custo: 45 },

  { id: 'consultoria', grupo: 'consultoria', nome: 'Consultoria com briefing', descricao: '30 a 45 minutos para entender marca, público e estilo. Agendamos pelo WhatsApp', cobranca: 'fixo', custo: 400 }
];

export const FORMATOS = ['vertical', 'horizontal', 'quadrado', 'manter'];
export const FONTES = ['Padrão da equipe', 'Inter', 'Montserrat', 'Poppins', 'Bebas Neue', 'Space Grotesk', 'Outra (descrevo no pedido)'];

export const catalogo = () => ({ tipos: TIPOS, minutoExtra: MINUTO_EXTRA, grupos: GRUPOS, adicionais: ADICIONAIS, formatos: FORMATOS, fontes: FONTES });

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
      if (qtd > a.max) return { error: `Máximo de ${a.max} em ${a.nome}.` };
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
