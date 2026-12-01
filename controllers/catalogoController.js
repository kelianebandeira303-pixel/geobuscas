// CONTROLLER - recebe os pedidos da tela (via preload) e coordena
// o Model (dados) e o Service (leitura do disco).

const { ipcMain, dialog, shell, BrowserWindow, app } = require('electron');
const path = require('path');
const scanner = require('../services/scannerService');
const indice = require('../services/indiceService');

// Para não travar a tela, devolvemos no máximo 200 resultados por busca
const LIMITE_RESULTADOS = 200;

let indexacaoEmAndamento = false;
let cancelarPedido = false;

function caminhoDoBanco() {
  return path.join(app.getPath('userData'), 'geobuscas.db');
}

function garantirBanco() {
  if (!indice.estaAberto()) {
    indice.abrir(caminhoDoBanco());
  }
}

// Porcentagem inteira de 0 a 100. Nunca chega a 100 antes de terminar de fato:
// fica em 99 até a fase final, para a barra não "travar" no fim.
function calcularPercentual(lidos, total) {
  if (!total || total <= 0) return null;
  const bruto = Math.floor((lidos / total) * 100);
  if (bruto >= 100) return 99;
  // Já começou a ler: mostra pelo menos 1% para a barra sair do zero e dar
  // sinal de vida em catálogos grandes (senão ela "encosta" em 0 por um tempo).
  if (bruto <= 0) return lidos > 0 ? 1 : 0;
  return bruto;
}

// A contagem é uma estimativa (não lê cada arquivo), então o total real pode
// ficar 1 ou 2 itens acima. Mostrar "826 de 825" entrega o mecanismo e parece
// defeito: limitamos o número exibido ao total contado.
function limitarAoTotal(lidos, total) {
  if (!total || total <= 0) return lidos;
  return Math.min(lidos, total);
}

// Manda o andamento para a tela (a barra de carregamento)
function avisarProgresso(janela, dados) {
  if (!janela || janela.isDestroyed()) return;
  janela.webContents.send('catalogo:progresso', dados);
}

// Pedido de parada vindo do encerramento do app (não da tela): a varredura
// desiste no próximo item e a transação é desfeita, deixando o catálogo anterior.
function cancelarIndexacao() {
  if (indexacaoEmAndamento) cancelarPedido = true;
}

function registrar() {
  // Abre a janela do sistema para escolher uma pasta
  ipcMain.handle('pasta:adicionar', async () => {
    const janela = BrowserWindow.getFocusedWindow();
    const escolha = await dialog.showOpenDialog(janela, { properties: ['openDirectory'] });

    if (escolha.canceled) {
      return { ok: false, motivo: 'cancelado' };
    }

    garantirBanco();
    const resultado = indice.adicionarPasta(escolha.filePaths[0]);
    if (!resultado.nova) {
      return { ok: false, motivo: 'repetida' };
    }
    return { ok: true, pasta: resultado.pasta };
  });

  ipcMain.handle('pasta:listar', () => {
    garantirBanco();
    return indice.listarPastas();
  });

  ipcMain.handle('pasta:remover', (evento, id) => {
    garantirBanco();
    indice.removerPasta(id);
    return indice.resumo();
  });

  // "Atualizar catálogo": lê as pastas de novo e troca a lista.
  // A tela recebe 'catalogo:progresso' enquanto a varredura acontece.
  ipcMain.handle('catalogo:atualizar', async (evento) => {
    if (indexacaoEmAndamento) {
      return { ok: false, motivo: 'em_andamento' };
    }

    garantirBanco();
    const janela = BrowserWindow.fromWebContents(evento.sender);
    const pastas = indice.listarPastas();

    indexacaoEmAndamento = true;
    cancelarPedido = false;

    const iniciado = Date.now();
    avisarProgresso(janela, {
      fase: 'contando', lidos: 0, pastasVisitadas: 0, total: 0, percentual: 0, pastaAtual: ''
    });

    try {
      // Fase 1 - contar o que existe, para a barra ter uma porcentagem real.
      // Só readdir, sem lstat: é muito mais leve que a varredura e costuma
      // levar uma fração do tempo.
      const contagem = await scanner.contar(
        pastas,
        (lidos, pastasVisitadas) => {
          avisarProgresso(janela, {
            fase: 'contando',
            lidos: lidos,
            pastasVisitadas: pastasVisitadas,
            total: lidos,
            percentual: null, // total ainda está subindo
            pastaAtual: ''
          });
        },
        () => cancelarPedido
      );

      if (cancelarPedido || contagem.cancelado) {
        return { ok: false, motivo: 'cancelado' };
      }

      // O total contado é a meta. Os lotes podem render um pouco mais (a
      // contagem pula entradas "desconhecidas"), por isso limitamos a 100%.
      const totalEstimado = contagem.total;

      avisarProgresso(janela, {
        fase: 'varrendo',
        lidos: 0,
        pastasVisitadas: 0,
        total: totalEstimado,
        percentual: 0,
        pastaAtual: ''
      });

      indice.iniciarCarga();

      const resultado = await scanner.varrer(
        pastas,
        async (lote) => {
          if (cancelarPedido) return;
          indice.inserirLote(lote);
        },
        (lidos, pastasVisitadas, pastaAtual) => {
          const exibidos = limitarAoTotal(lidos, totalEstimado);
          avisarProgresso(janela, {
            fase: 'varrendo',
            lidos: exibidos,
            pastasVisitadas: pastasVisitadas,
            total: totalEstimado,
            percentual: calcularPercentual(lidos, totalEstimado),
            pastaAtual: pastaAtual ? pastaAtual.caminho : ''
          });
        },
        () => cancelarPedido
      );

      if (cancelarPedido || resultado.cancelado) {
        indice.abortarCarga();
        return { ok: false, motivo: 'cancelado' };
      }

      const quando = new Date().toISOString();
      indice.finalizarCarga(quando);

      const resumo = indice.resumo();
      resumo.itensLidos = resultado.total;
      resumo.pastasVisitadas = resultado.pastasVisitadas;
      resumo.duracaoMs = Date.now() - iniciado;

      avisarProgresso(janela, { fase: 'concluido', percentual: 100, ...resumo });
      return { ok: true, ...resumo };
    } catch (erro) {
      indice.abortarCarga();
      avisarProgresso(janela, { fase: 'erro', mensagem: String(erro && erro.message) });
      return { ok: false, motivo: 'erro', mensagem: String(erro && erro.message) };
    } finally {
      indexacaoEmAndamento = false;
      cancelarPedido = false;
    }
  });

  // Botão "cancelar" da barra de carregamento
  ipcMain.handle('catalogo:cancelar', () => {
    if (indexacaoEmAndamento) cancelarPedido = true;
    return true;
  });

  ipcMain.handle('catalogo:resumo', () => {
    garantirBanco();
    return indice.resumo();
  });

  ipcMain.handle('catalogo:buscar', (evento, filtros) => {
    garantirBanco();
    return indice.buscar(filtros);
  });

  // Diagnóstico rápido (útil para o relatório do trabalho): mostra se o FTS5
  // está ativo e qual banco está sendo usado.
  ipcMain.handle('catalogo:diagnostico', () => {
    garantirBanco();
    return indice.diagnostico();
  });

  // Só abre caminhos que estão no catálogo (segurança)
  ipcMain.handle('arquivo:abrir', async (evento, caminho) => {
    garantirBanco();
    if (!indice.existeCaminho(caminho)) return false;
    const erro = await shell.openPath(caminho);
    return erro === '';
  });

  ipcMain.handle('arquivo:mostrar', (evento, caminho) => {
    garantirBanco();
    if (!indice.existeCaminho(caminho)) return false;
    shell.showItemInFolder(caminho);
    return true;
  });
}

module.exports = { registrar, caminhoDoBanco, cancelarIndexacao };
