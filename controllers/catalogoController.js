// CONTROLLER - recebe os pedidos da tela (via preload) e coordena
// o Model (dados) e o Service (leitura do disco).

const { ipcMain, dialog, shell, BrowserWindow } = require('electron');
const model = require('../models/catalogoModel');
const scanner = require('../services/scannerService');

// Para não travar a tela, devolvemos no máximo 200 resultados por busca
const LIMITE_RESULTADOS = 200;

function registrar() {
  // Abre a janela do sistema para escolher uma pasta
  ipcMain.handle('pasta:adicionar', async () => {
    const janela = BrowserWindow.getFocusedWindow();
    const escolha = await dialog.showOpenDialog(janela, { properties: ['openDirectory'] });

    if (escolha.canceled) {
      return { ok: false, motivo: 'cancelado' };
    }

    const pasta = model.adicionarPasta(escolha.filePaths[0]);
    if (pasta === null) {
      return { ok: false, motivo: 'repetida' };
    }
    return { ok: true, pasta: pasta };
  });

  ipcMain.handle('pasta:listar', () => {
    return model.listarPastas();
  });

  ipcMain.handle('pasta:remover', (evento, id) => {
    model.removerPasta(id);
    return model.resumo();
  });

  // "Atualizar catálogo": lê as pastas de novo e troca a lista
  ipcMain.handle('catalogo:atualizar', () => {
    const lista = scanner.varrer(model.listarPastas());
    model.substituirArquivos(lista);
    return model.resumo();
  });

  ipcMain.handle('catalogo:resumo', () => {
    return model.resumo();
  });

  ipcMain.handle('catalogo:buscar', (evento, filtros) => {
    const todos = model.buscar(filtros);
    return {
      total: todos.length,
      itens: todos.slice(0, LIMITE_RESULTADOS)
    };
  });

  // Só abre caminhos que estão no catálogo (segurança)
  ipcMain.handle('arquivo:abrir', async (evento, caminho) => {
    if (!model.existeCaminho(caminho)) return false;
    const erro = await shell.openPath(caminho);
    return erro === '';
  });

  ipcMain.handle('arquivo:mostrar', (evento, caminho) => {
    if (!model.existeCaminho(caminho)) return false;
    shell.showItemInFolder(caminho);
    return true;
  });
}

module.exports = { registrar };