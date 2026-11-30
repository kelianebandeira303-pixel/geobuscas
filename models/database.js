// models/database.js
// Banco SQLite (arquivo catalogo.sqlite) usando sql.js: não precisa compilar nada.
// O arquivo fica na pasta de dados do usuário, então continua existindo
// mesmo depois de fechar o aplicativo.

const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const initSqlJs = require('sql.js');

let db = null;
let arquivoBanco = null;

// Chame UMA vez quando o app abrir (veja o main.js): await banco.iniciar()
async function iniciar() {
  if (db) return;

  const SQL = await initSqlJs({
    locateFile: (arquivo) =>
      path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', arquivo),
  });

  arquivoBanco = path.join(app.getPath('userData'), 'catalogo.sqlite');
  const jaExistia = fs.existsSync(arquivoBanco);

  db = jaExistia ? new SQL.Database(fs.readFileSync(arquivoBanco)) : new SQL.Database();
  db.run('PRAGMA foreign_keys = ON');

  // Primeira vez: cria as tabelas a partir do script do banco
  if (!jaExistia) {
    const caminhoSql = path.join(__dirname, '..', 'banco', 'BuscaGeo-schema.sql');
    db.exec(fs.readFileSync(caminhoSql, 'utf-8'));
    salvar();
  }
}

// Grava o banco no arquivo (é isso que faz os dados ficarem salvos)
function salvar() {
  fs.writeFileSync(arquivoBanco, Buffer.from(db.export()));
  db.run('PRAGMA foreign_keys = ON'); // o export() desliga, então ligamos de novo
}

function garantirIniciado() {
  if (!db) throw new Error('Banco não iniciado. Chame await banco.iniciar() ao abrir o app.');
}

// SELECT: devolve uma lista de objetos
function consultar(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const linhas = [];
  while (stmt.step()) linhas.push(stmt.getAsObject());
  stmt.free();
  return linhas;
}

// INSERT/DELETE: executa, salva no arquivo e devolve { changes, lastId }
function executar(sql, params = []) {
  db.run(sql, params);
  const changes = db.getRowsModified();
  const lastId = consultar('SELECT last_insert_rowid() AS id')[0].id;
  salvar();
  return { changes, lastId };
}

// Cada pasta pertence a um dispositivo (HD, pendrive...).
// Aqui o dispositivo é identificado pela raiz do caminho (ex.: C:\ ou E:\).
function obterOuCriarDispositivo(caminho) {
  const raiz = path.parse(caminho).root || '/';

  const existente = consultar(
    'SELECT id_dispositivo FROM dispositivo WHERE ponto_montagem = ?',
    [raiz]
  )[0];
  if (existente) return existente.id_dispositivo;

  return executar(
    "INSERT INTO dispositivo (nome, tipo, ponto_montagem) VALUES (?, 'HD', ?)",
    [raiz, raiz]
  ).lastId;
}

// Retorna a pasta salva, ou null se ela já estava cadastrada
function adicionarPasta(caminho) {
  garantirIniciado();

  const repetida = consultar('SELECT 1 AS x FROM pasta_raiz WHERE caminho = ?', [caminho])[0];
  if (repetida) return null;

  const idDispositivo = obterOuCriarDispositivo(caminho);
  const { lastId } = executar(
    'INSERT INTO pasta_raiz (id_dispositivo, caminho) VALUES (?, ?)',
    [idDispositivo, caminho]
  );

  return { id: lastId, caminho };
}

// Lista todas as pastas salvas (use ao abrir o app para recarregar a tela)
function listarPastas() {
  garantirIniciado();
  return consultar(
    'SELECT id_pasta AS id, caminho, data_inclusao FROM pasta_raiz ORDER BY id_pasta'
  );
}

// Remove a pasta (os arquivos dela somem junto, por causa do ON DELETE CASCADE)
function removerPasta(idPasta) {
  garantirIniciado();
  return executar('DELETE FROM pasta_raiz WHERE id_pasta = ?', [idPasta]).changes > 0;
}


// ===================== CATÁLOGO DE ARQUIVOS =====================
// Grava o resultado do "Atualizar catálogo" nas tabelas do modelo:
//   arquivo, extensao (extensões novas são cadastradas na hora),
//   varredura e varredura_pasta (histórico de cada atualização).

const EXT_GEO = ['shp', 'geojson', 'kml', 'kmz', 'gpx', 'tif', 'tiff', 'dwg', 'dxf', 'gpkg'];
const EXT_TABELAS = ['xls', 'xlsx', 'csv', 'ods', 'tsv'];
const SEM_EXTENSAO = 'sem_ext'; // arquivo sem extensão (ex.: LICENSE)

// A tabela categoria só aceita geo, docs e tables
function categoriaDaExtensao(ext) {
  if (EXT_GEO.includes(ext)) return 'geo';
  if (EXT_TABELAS.includes(ext)) return 'tables';
  return 'docs';
}

function mapaDeExtensoes() {
  const mapa = {};
  const linhas = consultar('SELECT id_extensao, extensao FROM extensao');
  for (let i = 0; i < linhas.length; i++) {
    mapa[linhas[i].extensao] = linhas[i].id_extensao;
  }
  return mapa;
}

// Devolve o id da extensão; se ela ainda não existe no banco, cadastra
function idDaExtensao(mapa, ext) {
  const nome = ext === '' ? SEM_EXTENSAO : ext;
  if (mapa[nome] !== undefined) return mapa[nome];

  const categoria = consultar('SELECT id_categoria FROM categoria WHERE nome = ?', [
    categoriaDaExtensao(nome),
  ])[0].id_categoria;
  db.run('INSERT INTO extensao (id_categoria, extensao) VALUES (?, ?)', [categoria, nome]);
  mapa[nome] = consultar('SELECT last_insert_rowid() AS id')[0].id;
  return mapa[nome];
}

function dataIso(milissegundos) {
  const d = new Date(milissegundos);
  return isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
}

// Troca TODOS os arquivos do banco pelo resultado da última varredura.
// itens = lista do scanner (as subpastas são ignoradas: o modelo não tem tabela para elas)
function salvarCatalogo(itens, dataFim) {
  garantirIniciado();

  db.run('BEGIN');
  try {
    db.run('DELETE FROM arquivo');

    const mapa = mapaDeExtensoes();
    const insere = db.prepare(
      'INSERT OR IGNORE INTO arquivo ' +
        '(id_pasta, id_extensao, nome, caminho, tamanho_bytes, data_modificacao) ' +
        'VALUES (?, ?, ?, ?, ?, ?)'
    );
    const contagem = {};

    for (let i = 0; i < itens.length; i++) {
      const a = itens[i];
      if (a.ehPasta) continue;

      insere.run([
        a.idPasta,
        idDaExtensao(mapa, a.extensao),
        a.nome,
        a.caminho,
        a.tamanho,
        dataIso(a.modificado),
      ]);
      if (db.getRowsModified() > 0) {
        contagem[a.idPasta] = (contagem[a.idPasta] || 0) + 1;
      }
    }
    insere.free();

    // Registra a varredura e quantos arquivos cada pasta teve
    db.run("INSERT INTO varredura (data_inicio, data_fim, status) VALUES (?, ?, 'concluida')", [
      dataFim,
      dataFim,
    ]);
    const idVarredura = consultar('SELECT last_insert_rowid() AS id')[0].id;

    const pastas = consultar('SELECT id_pasta FROM pasta_raiz');
    for (let i = 0; i < pastas.length; i++) {
      db.run(
        'INSERT INTO varredura_pasta (id_varredura, id_pasta, qtd_arquivos) VALUES (?, ?, ?)',
        [idVarredura, pastas[i].id_pasta, contagem[pastas[i].id_pasta] || 0]
      );
    }

    db.run('COMMIT');
  } catch (erro) {
    db.run('ROLLBACK');
    throw erro;
  }

  salvar(); // grava no arquivo catalogo.sqlite
}

// Lê os arquivos salvos (usado quando o app abre) no mesmo formato do scanner
function carregarCatalogo() {
  garantirIniciado();
  const linhas = consultar(
    'SELECT a.id_pasta, a.nome, a.caminho, e.extensao, a.tamanho_bytes, a.data_modificacao ' +
      'FROM arquivo a JOIN extensao e ON e.id_extensao = a.id_extensao'
  );

  const lista = [];
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    lista.push({
      idPasta: l.id_pasta,
      nome: l.nome,
      caminho: l.caminho,
      extensao: l.extensao === SEM_EXTENSAO ? '' : l.extensao,
      tamanho: l.tamanho_bytes,
      modificado: Date.parse(l.data_modificacao),
      ehPasta: false,
    });
  }
  return lista;
}

// Data da última atualização concluída (ou null se nunca atualizou)
function ultimaAtualizacao() {
  garantirIniciado();
  const l = consultar("SELECT MAX(data_fim) AS fim FROM varredura WHERE status = 'concluida'")[0];
  return l && l.fim ? l.fim : null;
}

module.exports = {
  iniciar,
  adicionarPasta,
  listarPastas,
  removerPasta,
  salvarCatalogo,
  carregarCatalogo,
  ultimaAtualizacao,
};