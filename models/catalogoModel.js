// MODEL - guarda as pastas escolhidas e os arquivos do catálogo.
// Por enquanto, em MEMÓRIA 

let pastas = [];
let arquivos = [];
let proximoIdPasta = 1;
let ultimaAtualizacao = null;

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
  return pastas;
}

// Devolve a pasta criada, ou null se ela já estava na lista
function adicionarPasta(caminho) {
  for (let i = 0; i < pastas.length; i++) {
    if (pastas[i].caminho === caminho) {
      return null;
    }
  }
  const pasta = { id: proximoIdPasta, caminho: caminho };
  proximoIdPasta = proximoIdPasta + 1;
  pastas.push(pasta);
  return pasta;
}

// Remove a pasta e também os arquivos que vieram dela
function removerPasta(id) {
  const pastasRestantes = [];
  for (let i = 0; i < pastas.length; i++) {
    if (pastas[i].id !== id) {
      pastasRestantes.push(pastas[i]);
    }
  }
  pastas = pastasRestantes;

  const arquivosRestantes = [];
  for (let i = 0; i < arquivos.length; i++) {
    if (arquivos[i].idPasta !== id) {
      arquivosRestantes.push(arquivos[i]);
    }
  }
  arquivos = arquivosRestantes;
}

//  Arquivos 

// Troca o catálogo inteiro pelo resultado da última varredura
function substituirArquivos(novosArquivos) {
  arquivos = novosArquivos;
  ultimaAtualizacao = new Date().toISOString();
}

function existeCaminho(caminho) {
  for (let i = 0; i < arquivos.length; i++) {
    if (arquivos[i].caminho === caminho) {
      return true;
    }
  }
  return false;
}

function resumo() {
  let totalArquivos = 0;
  for (let i = 0; i < arquivos.length; i++) {
    if (!arquivos[i].ehPasta) {
      totalArquivos = totalArquivos + 1;
    }
  }
  return {
    totalArquivos: totalArquivos,
    totalPastas: pastas.length,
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