// Configuração da landing page. Edite só este arquivo.
window.LP_CONFIG = {
  // ID do seu Pixel do Meta (Gerenciador de Eventos > Fontes de dados). Deixe '' para desligar.
  pixelId: '',
  currency: 'BRL',
  // Pacotes mostrados enquanto a página carrega. Os valores de verdade vêm do servidor
  // (variável PACOTES em wrangler.jsonc), então basta mudar lá.
  pacotes: [
    { id: '1', creditos: 1, preco: 59 },
    { id: '10', creditos: 10, preco: 490 },
    { id: '20', creditos: 20, preco: 860 },
    { id: '30', creditos: 30, preco: 1140 },
    { id: '50', creditos: 50, preco: 1700 },
    { id: '100', creditos: 100, preco: 3000 }
  ]
};
