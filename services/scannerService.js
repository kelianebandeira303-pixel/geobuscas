// SERVICE - percorre as pastas do computador e monta a lista de arquivos.
// apenas ler o disco e devolve a lista para o controller.

const fs = require('fs');
const path = require('path');

// Pastas que não vale a pena catalogar
const PASTAS_IGNORADAS = ['node_modules', '.git', '$RECYCLE.BIN', 'System Volume Information'];

function nomeEstaIgnorado(nome) {
  for (let i = 0; i < PASTAS_IGNORADAS.length; i++) {
    if (PASTAS_IGNORADAS[i] === nome) {
      return true;
    }
  }
  return false;
}

// Lê uma pasta e, para cada subpasta, chama a si mesma (recursão)
function varrerPasta(caminhoPasta, idPasta, lista) {
  let nomes;
  try {
    nomes = fs.readdirSync(caminhoPasta);
  } catch (erro) {
    return; // sem permissão: pula esta pasta
  }

  for (let i = 0; i < nomes.length; i++) {
    const nome = nomes[i];
    if (nomeEstaIgnorado(nome)) continue;

    const caminho = path.join(caminhoPasta, nome);
    let info;
    try {
      info = fs.lstatSync(caminho);
    } catch (erro) {
      continue;
    }

    if (info.isSymbolicLink()) continue;

    if (info.isDirectory()) {
      lista.push({
        idPasta: idPasta,
        nome: nome,
        caminho: caminho,
        extensao: '',
        tamanho: 0,
        modificado: info.mtimeMs,
        ehPasta: true
      });
      varrerPasta(caminho, idPasta, lista);
    } else if (info.isFile()) {
      lista.push({
        idPasta: idPasta,
        nome: nome,
        caminho: caminho,
        extensao: path.extname(nome).replace('.', '').toLowerCase(),
        tamanho: info.size,
        modificado: info.mtimeMs,
        ehPasta: false
      });
    }
  }
}

// pastas = lista de { id, caminho }
function varrer(pastas) {
  const lista = [];
  for (let i = 0; i < pastas.length; i++) {
    varrerPasta(pastas[i].caminho, pastas[i].id, lista);
  }
  return lista;
}

module.exports = { varrer };