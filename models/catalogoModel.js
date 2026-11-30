// MODEL - guarda as pastas escolhidas e os arquivos do catálogo.
// As PASTAS e os ARQUIVOS do catálogo ficam salvos no banco SQLite (models/database.js).
// A lista em memória é só uma cópia para a busca ficar rápida.

const banco = require('./database');

let catalogoEmMemoria = null; // null = ainda não leu do banco
let ultimaAtualizacao = null;

// Devolve os arquivos. Na primeira vez, lê do banco (é isso que traz
// de volta o catálogo depois de fechar e abrir o app).
function lista() {
  if (catalogoEmMemoria === null) {
    catalogoEmMemoria = banco.carregarCatalogo();
    ultimaAtualizacao = banco.ultimaAtualizacao();
  }
  return catalogoEmMemoria;
}

// Grupos de extensões usados no filtro da tela
const GRUPOS_EXTENSAO = {
  shp: ['shp'],
  kml: ['kml'],
  dwg: ['dwg'],
  pdf: ['pdf'],
  planilhas: ['xlsx', 'xls', 'ods'],
  texto: ['txt', 'csv', 'xml', 'rtf'],
  documentos: ['docx', 'odt']
};

// Pastas

function listarPastas() {
  return banco.listarPastas();
}

// Devolve a pasta criada, ou null se ela já estava salva
function adicionarPasta(caminho) {
  return banco.adicionarPasta(caminho);
}

// Remove a pasta do banco (os arquivos dela somem do banco junto,
// por causa do ON DELETE CASCADE) e também da lista em memória
function removerPasta(id) {
  banco.removerPasta(id);

  const arquivos = lista();
  const arquivosRestantes = [];
  for (let i = 0; i < arquivos.length; i++) {
    if (arquivos[i].idPasta !== id) {
      arquivosRestantes.push(arquivos[i]);
    }
  }
  catalogoEmMemoria = arquivosRestantes;
}

//  Arquivos

// Troca o catálogo inteiro pelo resultado da última varredura
// e grava no banco (tabelas arquivo, varredura e varredura_pasta)
function substituirArquivos(novosArquivos) {
  const agora = new Date().toISOString();
  banco.salvarCatalogo(novosArquivos, agora);
  catalogoEmMemoria = novosArquivos;
  ultimaAtualizacao = agora;
}

function existeCaminho(caminho) {
  const arquivos = lista();
  for (let i = 0; i < arquivos.length; i++) {
    if (arquivos[i].caminho === caminho) {
      return true;
    }
  }
  return false;
}

function resumo() {
  const arquivos = lista();
  let totalArquivos = 0;
  for (let i = 0; i < arquivos.length; i++) {
    if (!arquivos[i].ehPasta) {
      totalArquivos = totalArquivos + 1;
    }
  }
  return {
    totalArquivos: totalArquivos,
    totalPastas: banco.listarPastas().length,
    ultimaAtualizacao: ultimaAtualizacao
  };
}

// Busca

function compararRecentes(a, b) {
  return b.modificado - a.modificado;
}
function compararNomeAZ(a, b) {
  return a.nome.toLowerCase().localeCompare(b.nome.toLowerCase());
}
function compararNomeZA(a, b) {
  return b.nome.toLowerCase().localeCompare(a.nome.toLowerCase());
}
function compararMaior(a, b) {
  return b.tamanho - a.tamanho;
}
function compararMenor(a, b) {
  return a.tamanho - b.tamanho;
}

function achouTodasAsPalavras(arquivo, palavras) {
  const texto = (arquivo.nome + ' ' + arquivo.caminho).toLowerCase();
  for (let i = 0; i < palavras.length; i++) {
    if (!texto.includes(palavras[i])) {
      return false;
    }
  }
  return true;
}

function extensaoCombina(arquivo, grupo) {
  if (grupo === 'todas') {
    return true;
  }
  if (arquivo.ehPasta) {
    return false;
  }
  const lista = GRUPOS_EXTENSAO[grupo];
  if (!lista) {
    return true;
  }
  return lista.includes(arquivo.extensao);
}

// filtros = { termo, extensao, tipo, ordem }
function buscar(filtros) {
  const termo = (filtros.termo || '').trim().toLowerCase();
  const palavras = termo === '' ? [] : termo.split(/\s+/);
  const resultados = [];
  const arquivos = lista();

  for (let i = 0; i < arquivos.length; i++) {
    const item = arquivos[i];

    if (filtros.tipo === 'arquivos' && item.ehPasta) continue;
    if (filtros.tipo === 'pastas' && !item.ehPasta) continue;
    if (!extensaoCombina(item, filtros.extensao)) continue;
    if (!achouTodasAsPalavras(item, palavras)) continue;

    resultados.push(item);
  }

  if (filtros.ordem === 'nome-az') resultados.sort(compararNomeAZ);
  else if (filtros.ordem === 'nome-za') resultados.sort(compararNomeZA);
  else if (filtros.ordem === 'maior') resultados.sort(compararMaior);
  else if (filtros.ordem === 'menor') resultados.sort(compararMenor);
  else resultados.sort(compararRecentes);

  return resultados;
}

module.exports = {
  listarPastas,
  adicionarPasta,
  removerPasta,
  substituirArquivos,
  existeCaminho,
  resumo,
  buscar
};