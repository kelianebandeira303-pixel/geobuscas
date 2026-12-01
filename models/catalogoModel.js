// MODEL - camada de dados do catálogo.
//
// Os dados ficam no SQLite (services/indiceService.js). Mantemos este Model
// como uma fachada para os Controllers que precisam usar as operações do índice.

const indice = require('../services/indiceService');

function listarPastas() {
  return indice.listarPastas();
}

function adicionarPasta(caminho) {
  return indice.adicionarPasta(caminho);
}

function removerPasta(id) {
  return indice.removerPasta(id);
}

function existeCaminho(caminho) {
  return indice.existeCaminho(caminho);
}

function resumo() {
  return indice.resumo();
}

// filtros = { termo, extensao, tipo, ordem, limite, deslocamento }
function buscar(filtros) {
  return indice.buscar(filtros);
}

function iniciarCarga() {
  return indice.iniciarCarga();
}

function inserirLote(itens) {
  return indice.inserirLote(itens);
}

function finalizarCarga(quando) {
  return indice.finalizarCarga(quando);
}

function abortarCarga() {
  return indice.abortarCarga();
}

module.exports = {
  listarPastas,
  adicionarPasta,
  removerPasta,
  existeCaminho,
  resumo,
  buscar,
  iniciarCarga,
  inserirLote,
  finalizarCarga,
  abortarCarga
};
