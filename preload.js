// Preload: ponte segura entre a tela (renderer) e o processo principal.
// A tela só enxerga o que está listado aqui, dentro de window.api.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  adicionarPasta: () => ipcRenderer.invoke('pasta:adicionar'),
  listarPastas: () => ipcRenderer.invoke('pasta:listar'),
  removerPasta: (id) => ipcRenderer.invoke('pasta:remover', id),
  atualizarCatalogo: () => ipcRenderer.invoke('catalogo:atualizar'),
  cancelarAtualizacao: () => ipcRenderer.invoke('catalogo:cancelar'),
  resumoCatalogo: () => ipcRenderer.invoke('catalogo:resumo'),
  buscar: (filtros) => ipcRenderer.invoke('catalogo:buscar', filtros),
  diagnostico: () => ipcRenderer.invoke('catalogo:diagnostico'),
  abrirArquivo: (caminho) => ipcRenderer.invoke('arquivo:abrir', caminho),
  mostrarNaPasta: (caminho) => ipcRenderer.invoke('arquivo:mostrar', caminho),

  // Avisos de andamento enviados pelo processo principal (barra de carregamento).
  // Devolve uma função para cancelar a inscrição.
  aoProgredirCatalogo: (callback) => {
    const ouvinte = (evento, dados) => callback(dados);
    ipcRenderer.on('catalogo:progresso', ouvinte);
    return () => ipcRenderer.removeListener('catalogo:progresso', ouvinte);
  }
});
