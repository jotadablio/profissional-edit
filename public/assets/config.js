// Configuração da landing page. Edite só este arquivo.
window.LP_CONFIG = {
  // ID do seu Pixel do Meta (Gerenciador de Eventos > Fontes de dados). Deixe '' para desligar.
  pixelId: '',
  currency: 'BRL',
  // Pacotes mostrados enquanto a página carrega. Os valores de verdade vêm do servidor
  // (variável PACOTES em wrangler.jsonc), então basta mudar lá.
  pacotes: [
    { id: '1', creditos: 1, preco: 29.9 },
    { id: '5', creditos: 5, preco: 119 },
    { id: '10', creditos: 10, preco: 199 }
  ]
};
