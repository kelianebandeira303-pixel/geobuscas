// SERVICE - indexação dos arquivos com SQLite.
// Guarda: pastas do escopo, arquivos do catálogo e o índice de busca (FTS5).
//
// A busca roda dentro do SQLite (FTS5), então ela não depende mais de varrer a
// lista inteira em JavaScript a cada tecla digitada. O SQLite que vem embutido
// no Electron (node:sqlite) já é compilado com FTS5 - confirmado no diagnóstico.

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const VERSAO_ESQUEMA = 2;

let db = null;
let caminhoBanco = null;
let ftsDisponivel = false;
let stmts = null;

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

// ---------------------------------------------------------------- abrir/fechar

function abrir(arquivoDb) {
  if (db) return db;

  caminhoBanco = arquivoDb;
  fs.mkdirSync(path.dirname(arquivoDb), { recursive: true });

  db = new DatabaseSync(arquivoDb);

  // WAL deixa o app mais rápido para ler enquanto escreve e sobrevive melhor a
  // quedas de energia (importante em HD externo). O "synchronous" normal já é seguro.
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -16000;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
  `);

  ftsDisponivel = true;
  try {
    db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS _teste_fts USING fts5(x)");
    db.exec("DROP TABLE IF EXISTS _teste_fts");
  } catch (erro) {
    ftsDisponivel = false;
  }

  criarEsquema();
  prepararComandos();
  return db;
}

function criarEsquema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pastas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      caminho TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS arquivos (
      id INTEGER PRIMARY KEY,
      id_pasta INTEGER NOT NULL,
      nome TEXT NOT NULL,
      caminho TEXT NOT NULL UNIQUE,
      extensao TEXT NOT NULL DEFAULT '',
      tamanho INTEGER NOT NULL DEFAULT 0,
      modificado REAL NOT NULL DEFAULT 0,
      eh_pasta INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_arquivos_pasta ON arquivos (id_pasta);
    -- Índices com termo ASC (e não DESC) e com o id no fim: assim o SQLite
    -- consegue atendê-los para ASC e DESC e devolve a linha inteira pelo índice
    -- (covering index), sem abrir a tabela. Isso é o que deixa a busca rápida.
    CREATE INDEX IF NOT EXISTS idx_arquivos_modificado ON arquivos (modificado, id);
    CREATE INDEX IF NOT EXISTS idx_arquivos_nome ON arquivos (nome, id);
    CREATE INDEX IF NOT EXISTS idx_arquivos_tamanho ON arquivos (tamanho, id);

    CREATE TABLE IF NOT EXISTS meta (
      chave TEXT PRIMARY KEY,
      valor TEXT
    );

    CREATE TABLE IF NOT EXISTS varredura (
      id_varredura INTEGER PRIMARY KEY AUTOINCREMENT,
      data_inicio TEXT NOT NULL,
      data_fim TEXT NOT NULL,
      status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS varredura_pasta (
      id_varredura INTEGER NOT NULL REFERENCES varredura (id_varredura) ON DELETE CASCADE,
      id_pasta INTEGER NOT NULL REFERENCES pastas (id) ON DELETE CASCADE,
      qtd_arquivos INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (id_varredura, id_pasta)
    );
  `);

  // Índice de busca. As colunas repetem o que já existe em "arquivos" e servem
  // para devolver o resultado sem precisar de JOIN (external content deixaria
  // tudo mais lento para inserir em massa).
  //
  // remove_diacritics 2 => "matricula" encontra "matrícula", "sao" encontra "são".
  if (ftsDisponivel) {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS arquivos_fts USING fts5(
        nome,
        caminho,
        tokenize = "unicode61 remove_diacritics 2"
      );
    `);
  }

  // Marca de versão para avisar quando o esquema mudar em uma atualização futura
  db.prepare("INSERT OR REPLACE INTO meta (chave, valor) VALUES ('esquema', ?)").run(String(VERSAO_ESQUEMA));
}

function prepararComandos() {
  stmts = {
    inserirArquivo: db.prepare(`
      INSERT INTO arquivos (id_pasta, nome, caminho, extensao, tamanho, modificado, eh_pasta)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `),
    inserirFts: ftsDisponivel
      ? db.prepare('INSERT INTO arquivos_fts (rowid, nome, caminho) VALUES (?, ?, ?)')
      : null,

    // Ids na ordem do FTS5 (usado só no modo simples/paginado, se necessário)
    idsFts: null,

    contar: db.prepare('SELECT COUNT(*) AS total FROM arquivos'),
    totalPastas: db.prepare('SELECT COUNT(*) AS total FROM pastas'),

    listarPastas: db.prepare('SELECT id, caminho FROM pastas ORDER BY id'),
    inserirPasta: db.prepare('INSERT OR IGNORE INTO pastas (caminho) VALUES (?)'),
    buscarPasta: db.prepare('SELECT id, caminho FROM pastas WHERE caminho = ?'),
    removerPasta: db.prepare('DELETE FROM pastas WHERE id = ?'),
    removerArquivosDaPasta: db.prepare('DELETE FROM arquivos WHERE id_pasta = ?'),
    removerFtsDaPasta: ftsDisponivel
      ? db.prepare('DELETE FROM arquivos_fts WHERE rowid IN (SELECT id FROM arquivos WHERE id_pasta = ?)')
      : null,

    limparArquivos: db.prepare('DELETE FROM arquivos'),
    limparFts: ftsDisponivel ? db.prepare('DELETE FROM arquivos_fts') : null,

    existeCaminho: db.prepare('SELECT 1 AS achou FROM arquivos WHERE caminho = ? LIMIT 1'),

    lerMeta: db.prepare('SELECT valor FROM meta WHERE chave = ?'),
    gravarMeta: db.prepare("INSERT OR REPLACE INTO meta (chave, valor) VALUES (?, ?)"),
    inserirVarredura: db.prepare(`
      INSERT INTO varredura (data_inicio, data_fim, status)
      VALUES (?, ?, 'concluida')
    `),
    inserirPastasVarredura: db.prepare(`
      INSERT INTO varredura_pasta (id_varredura, id_pasta, qtd_arquivos)
      SELECT ?, p.id, COUNT(a.id)
      FROM pastas p
      LEFT JOIN arquivos a ON a.id_pasta = p.id AND a.eh_pasta = 0
      GROUP BY p.id
    `)
  };
}

function fechar() {
  if (db) {
    try { db.close(); } catch (erro) { /* já fechado */ }
  }
  db = null;
  stmts = null;
}

function estaAberto() {
  return db !== null;
}

// ---------------------------------------------------------------- pastas

function listarPastas() {
  return stmts.listarPastas.all();
}

// Devolve a pasta (com id do banco) ou null se já existia
function adicionarPasta(caminho) {
  const jaExiste = stmts.buscarPasta.get(caminho);
  if (jaExiste) return { pasta: jaExiste, nova: false };

  stmts.inserirPasta.run(caminho);
  const criada = stmts.buscarPasta.get(caminho);
  return { pasta: criada, nova: true };
}

function removerPasta(id) {
  db.exec('BEGIN');
  try {
    stmts.removerFtsDaPasta && stmts.removerFtsDaPasta.run(id);
    stmts.removerArquivosDaPasta.run(id);
    stmts.removerPasta.run(id);
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

function existeCaminho(caminho) {
  return Boolean(stmts.existeCaminho.get(caminho));
}

// ---------------------------------------------------------------- escrita em massa

// Limpa o catálogo antigo e abre a transação da nova varredura.
// Uma transação só para tudo é o que deixe a indexação de um HD inteiro rápida.
function iniciarCarga() {
  stmts.limparFts && stmts.limparFts.run();
  stmts.limparArquivos.run();
  db.exec('BEGIN');
}

// Recebe os itens da varredura (vindos do scannerService) e grava em lotes.
// Devolve quantos foram gravados.
function inserirLote(itens) {
  for (let i = 0; i < itens.length; i++) {
    const item = itens[i];
    const resultado = stmts.inserirArquivo.run(
      item.idPasta,
      item.nome,
      item.caminho,
      item.extensao,
      item.tamanho,
      item.modificado,
      item.ehPasta ? 1 : 0
    );

    if (stmts.inserirFts) {
      stmts.inserirFts.run(resultado.lastInsertRowid, item.nome, item.caminho);
    }
  }
  return itens.length;
}

function finalizarCarga(quando) {
  // Aceita Date, número (ms) ou texto ISO. Normaliza para texto ISO antes de
  // gravar: SQLite converteria um JS number em REAL e ele voltaria como
  // "1796066113930.0", com casa decimal, quebrando o new Date() na tela.
  const dataFim = paraTextoIso(quando);
  const varredura = stmts.inserirVarredura.run(dataFim, dataFim);
  stmts.inserirPastasVarredura.run(varredura.lastInsertRowid);
  stmts.gravarMeta.run('ultima_atualizacao', dataFim);
  db.exec('COMMIT');

  // Atualiza as estatísticas que o SQLite usa para escolher os índices.
  // Sem isso, numa tabela FTS5 grande o SQLite pode varrer tudo em vez de usar
  // o índice de palavras - e a busca fica 10x a 30x mais lenta.
  // Roda fora da transação, então não pesa na gravação.
  try {
    db.exec('ANALYZE');
  } catch (erro) {
    // sem problema: a busca continua correta, só pode ficar mais lenta
  }
}

function abortarCarga() {
  try { db.exec('ROLLBACK'); } catch (erro) { /* transação já encerrada */ }
}

// ---------------------------------------------------------------- leitura

// Normaliza a marca de tempo da última atualização para texto ISO.
// Aceita Date, número (ms desde 1970) ou texto já pronto.
function paraTextoIso(quando) {
  if (quando instanceof Date) return quando.toISOString();
  if (typeof quando === 'number' && Number.isFinite(quando)) {
    return new Date(quando).toISOString();
  }
  if (typeof quando === 'string' && quando.trim() !== '') {
    const comoNumero = Number(quando);
    // Se veio "1796066113930" ou "1796066113930.0" (REAL do SQLite antigo)
    if (Number.isFinite(comoNumero) && /^\d+(\.\d+)?$/.test(quando.trim())) {
      return new Date(Math.trunc(comoNumero)).toISOString();
    }
    return quando;
  }
  return new Date().toISOString();
}

function resumo() {
  const total = stmts.contar.get();
  const pastasTotal = stmts.totalPastas.get();
  const meta = stmts.lerMeta.get('ultima_atualizacao');
  return {
    totalArquivos: Number(total.total),
    totalPastas: Number(pastasTotal.total),
    ultimaAtualizacao: meta ? meta.valor : null
  };
}

// Monta o filtro de extensão/tipo como trecho de SQL (os valores são fixos,
// vindos de um select — não vem texto do usuário daqui).
function filtroSql(filtros) {
  const condicoes = [];
  const params = [];

  if (filtros.tipo === 'arquivos') condicoes.push('a.eh_pasta = 0');
  else if (filtros.tipo === 'pastas') condicoes.push('a.eh_pasta = 1');

  if (filtros.extensao && filtros.extensao !== 'todas') {
    const lista = GRUPOS_EXTENSAO[filtros.extensao];
    if (lista && !(filtros.tipo === 'pastas')) {
      condicoes.push('a.eh_pasta = 0');
      condicoes.push('a.extensao IN (' + lista.map(() => '?').join(', ') + ')');
      for (let i = 0; i < lista.length; i++) params.push(lista[i]);
    }
  }

  return { sql: condicoes.length ? ' AND ' + condicoes.join(' AND ') : '', params: params };
}

// Ordena sempre terminando em a.id: assim a ordem é total (sem empate) e o
// SQLite pode usar o índice como "covering" e parar no fim da página.
// Devolve também o nome do índice, usado no INDEXED BY (ver buscarFts).
function ordenarSql(ordem) {
  if (ordem === 'nome-az') return { sql: 'a.nome ASC, a.id ASC', indice: 'idx_arquivos_nome' };
  if (ordem === 'nome-za') return { sql: 'a.nome DESC, a.id DESC', indice: 'idx_arquivos_nome' };
  if (ordem === 'maior') return { sql: 'a.tamanho DESC, a.id DESC', indice: 'idx_arquivos_tamanho' };
  if (ordem === 'menor') return { sql: 'a.tamanho ASC, a.id ASC', indice: 'idx_arquivos_tamanho' };
  return { sql: 'a.modificado DESC, a.id DESC', indice: 'idx_arquivos_modificado' };
}

const COLUNAS = `a.id, a.id_pasta AS idPasta, a.nome, a.caminho, a.extensao,
                 a.tamanho, a.modificado, a.eh_pasta AS ehPasta`;

// Monta o "MATCH" do FTS5 procurando todas as palavras (E entre elas).
// Cada palavra vira um prefixo ("faz" acha "fazenda"), como era no includes.
function montarConsultaFts(palavras) {
  const partes = [];
  for (let i = 0; i < palavras.length; i++) {
    // limpa aspas/pontuação que têm significado no FTS5
    const limpa = palavras[i].replace(/["'*():\-]/g, ' ').trim();
    if (limpa === '') continue;
    partes.push(limpa + '*');
  }
  return partes.join(' AND ');
}

let ultimoFts = true;

// O total mostrado na tela não precisa ser exato quando há milhares de
// resultados - e contar tudo é a parte mais cara da busca. Contamos até este
// limite e, quando encosta nele, avisamos na tela que há "mais de X".
const LIMITE_TOTAL = 10000;

// Quantos ids o FTS5 pode devolver para a página ser montada. A página tem no
// máximo 200 itens; 5000 é folga de sobra para os filtros de extensão/tipo
// descartarem alguns e ainda sobrar. Sem esse teto, o SQLite ordena a lista
// inteira (300 mil linhas) só para mostrar 200.
const LIMITE_CANDIDATOS = 5000;

// Consulta pronta para reutilizar em buscas seguidas (mesmo filtro, páginas
// diferentes). Montar o texto do SQL toda vez custa caro em tabela grande.
const cacheConsultas = new Map();
const TAMANHO_CACHE = 40;

function consultaPreparada(sql) {
  let consulta = cacheConsultas.get(sql);
  if (consulta) return consulta;

  consulta = db.prepare(sql);
  if (cacheConsultas.size >= TAMANHO_CACHE) cacheConsultas.clear();
  cacheConsultas.set(sql, consulta);
  return consulta;
}

// Quando o usuário usa filtro de extensão/tipo, o total precisa contar só o que
// passa no filtro. Sem filtro (o caso mais comum), o próprio FTS5 diz quantos
// arquivos casaram - e esse número é instantâneo.
function buscarFts(filtros, limite, deslocamento) {
  const palavras = (filtros.termo || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const consulta = montarConsultaFts(palavras);

  if (consulta === '' || !ftsDisponivel) {
    ultimoFts = false;
    return null;
  }

  const filtro = filtroSql(filtros);
  const ordem = ordenarSql(filtros.ordem);

  // OFFSET nunca passa do teto de candidatos
  const deslocamentoSeguro = Math.min(deslocamento, LIMITE_CANDIDATOS);

  // INDEXED BY: força o SQLite a percorrer a tabela de arquivos pelo índice de
  // ordenação. Sem a dica ele às vezes prefere buscar cada id direto e ordenar
  // tudo em memória (TEMP B-TREE), o que fica 3x a 5x mais lento.
  const sqlItens = `
    SELECT ${COLUNAS}
    FROM arquivos a INDEXED BY ${ordem.indice}
    WHERE a.id IN (
      SELECT rowid FROM arquivos_fts WHERE arquivos_fts MATCH ? LIMIT ${LIMITE_CANDIDATOS}
    )${filtro.sql}
    ORDER BY ${ordem.sql}
    LIMIT ? OFFSET ?
  `;

  const sqlTotal = `
    SELECT COUNT(*) AS total FROM (
      SELECT 1 FROM arquivos a
      WHERE a.id IN (
        SELECT rowid FROM arquivos_fts WHERE arquivos_fts MATCH ? LIMIT ${LIMITE_CANDIDATOS}
      )${filtro.sql}
      LIMIT ?
    )
  `;

  const sqlTotalSemFiltro = `
    SELECT COUNT(*) AS total FROM (
      SELECT rowid FROM arquivos_fts WHERE arquivos_fts MATCH ? LIMIT ?
    )
  `;

  const itens = consultaPreparada(sqlItens).all(consulta, ...filtro.params, limite, deslocamentoSeguro);

  // Se não veio nenhum item, o total é zero e nem vale consultar de novo.
  if (itens.length === 0) {
    ultimoFts = true;
    return { total: 0, totalParcial: false, itens: itens };
  }

  let total;
  if (filtro.sql === '') {
    // O próprio FTS5 devolve quantos arquivos casaram (instantâneo)
    const contado = consultaPreparada(sqlTotalSemFiltro).get(consulta, LIMITE_TOTAL + 1);
    total = Math.min(Number(contado.total), LIMITE_TOTAL);
  } else {
    const contado = consultaPreparada(sqlTotal).get(consulta, ...filtro.params, LIMITE_TOTAL);
    total = Number(contado.total);
  }

  // Se o termo casou com menos do que o teto, o total é exato; senão mostramos
  // "mais de X" na tela.
  const totalParcial = total >= LIMITE_TOTAL;

  ultimoFts = true;
  return { total: total, totalParcial: totalParcial, itens: itens };
}

// Rede de segurança: se o FTS5 não estiver disponível (ou der erro de sintaxe
// na consulta), a busca cai para este modo, que filtra com LIKE no SQLite.
// Só é usado como exceção - o caminho normal é o FTS5.
function buscarSql(filtros, limite, deslocamento) {
  const termo = (filtros.termo || '').trim().toLowerCase();
  const palavras = termo === '' ? [] : termo.split(/\s+/).filter(Boolean);
  const filtro = filtroSql(filtros);

  const condicoes = ['1 = 1' + filtro.sql];
  const params = filtro.params.slice();

  for (let i = 0; i < palavras.length; i++) {
    condicoes.push('(LOWER(a.nome) LIKE ? OR LOWER(a.caminho) LIKE ?)');
    params.push('%' + palavras[i] + '%', '%' + palavras[i] + '%');
  }

  const onde = condicoes.join(' AND ');
  const ordem = ordenarSql(filtros.ordem);

  const total = db
    .prepare(`SELECT COUNT(*) AS total FROM (SELECT 1 FROM arquivos a WHERE ${onde} LIMIT ?)`)
    .get(...params, LIMITE_TOTAL);

  const itens = consultaPreparada(
    `SELECT ${COLUNAS} FROM arquivos a INDEXED BY ${ordem.indice} WHERE ${onde} ORDER BY ${ordem.sql} LIMIT ? OFFSET ?`
  ).all(...params, limite, deslocamento);

  return {
    total: Number(total.total),
    totalParcial: Number(total.total) >= LIMITE_TOTAL,
    itens: itens
  };
}

// filtros = { termo, extensao, tipo, ordem, limite, deslocamento }
function buscar(filtrosBrutos) {
  const filtros = filtrosBrutos || {};
  const limite = Math.min(Number(filtros.limite) || 200, LIMITE_CANDIDATOS);
  const deslocamento = Number(filtros.deslocamento) || 0;

  const temTermo = (filtros.termo || '').trim() !== '';

  if (temTermo && ftsDisponivel) {
    try {
      return buscarFts(filtros, limite, deslocamento);
    } catch (erro) {
      // consulta mal formada: cai para o modo simples
      return buscarSql(filtros, limite, deslocamento);
    }
  }

  return buscarSql(filtros, limite, deslocamento);
}

// ---------------------------------------------------------------- diagnóstico

function diagnostico() {
  return {
    banco: caminhoBanco,
    fts5: ftsDisponivel,
    sqlite: String(db.prepare('select sqlite_version() as v').get().v),
    ultimaBuscaUsouFts: ultimoFts
  };
}

module.exports = {
  abrir,
  fechar,
  estaAberto,
  listarPastas,
  adicionarPasta,
  removerPasta,
  existeCaminho,
  iniciarCarga,
  inserirLote,
  finalizarCarga,
  abortarCarga,
  resumo,
  buscar,
  diagnostico,
  GRUPOS_EXTENSAO
};
