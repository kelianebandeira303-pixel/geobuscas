-- =====================================================
-- BuscaGeo - Script de criação do banco de dados
-- SGBD: SQLite (o mesmo usado pelo aplicativo)
-- No SQLite o banco é o próprio arquivo: catalogo.sqlite
-- (ele é criado ao abrir a conexão com esse nome).
-- =====================================================

PRAGMA foreign_keys = ON;

-- HD, SSD ou pendrive onde ficam as pastas
CREATE TABLE dispositivo (
    id_dispositivo  INTEGER PRIMARY KEY AUTOINCREMENT,
    nome            TEXT NOT NULL,
    tipo            TEXT NOT NULL DEFAULT 'HD'
                    CHECK (tipo IN ('HD', 'SSD', 'PENDRIVE', 'OUTRO')),
    ponto_montagem  TEXT
);

-- Pastas que o usuário escolheu para pesquisar
CREATE TABLE pasta_raiz (
    id_pasta        INTEGER PRIMARY KEY AUTOINCREMENT,
    id_dispositivo  INTEGER NOT NULL,
    caminho         TEXT NOT NULL UNIQUE,
    data_inclusao   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_dispositivo) REFERENCES dispositivo (id_dispositivo)
);

-- Tipos de arquivo: geo, docs, tables
CREATE TABLE categoria (
    id_categoria    INTEGER PRIMARY KEY AUTOINCREMENT,
    nome            TEXT NOT NULL UNIQUE
                    CHECK (nome IN ('geo', 'docs', 'tables'))
);

-- Extensões conhecidas (shp, pdf, xlsx...), cada uma em uma categoria
CREATE TABLE extensao (
    id_extensao     INTEGER PRIMARY KEY AUTOINCREMENT,
    id_categoria    INTEGER NOT NULL,
    extensao        TEXT NOT NULL UNIQUE,
    FOREIGN KEY (id_categoria) REFERENCES categoria (id_categoria)
);

-- Arquivos encontrados nas pastas (o catálogo)
CREATE TABLE arquivo (
    id_arquivo        INTEGER PRIMARY KEY AUTOINCREMENT,
    id_pasta          INTEGER NOT NULL,
    id_extensao       INTEGER NOT NULL,
    nome              TEXT NOT NULL,
    caminho           TEXT NOT NULL UNIQUE,
    tamanho_bytes     INTEGER NOT NULL DEFAULT 0,
    data_modificacao  TEXT NOT NULL,
    conteudo_texto    TEXT,
    FOREIGN KEY (id_pasta) REFERENCES pasta_raiz (id_pasta)
        ON DELETE CASCADE,
    FOREIGN KEY (id_extensao) REFERENCES extensao (id_extensao)
);

-- Cada vez que o usuário atualiza o catálogo
CREATE TABLE varredura (
    id_varredura    INTEGER PRIMARY KEY AUTOINCREMENT,
    data_inicio     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    data_fim        TEXT,
    status          TEXT NOT NULL DEFAULT 'em_andamento'
                    CHECK (status IN ('em_andamento', 'concluida', 'cancelada', 'erro'))
);

-- Tabela associativa (N:N): uma varredura passa por várias pastas
-- e uma pasta é varrida várias vezes
CREATE TABLE varredura_pasta (
    id_varredura    INTEGER NOT NULL,
    id_pasta        INTEGER NOT NULL,
    qtd_arquivos    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (id_varredura, id_pasta),
    FOREIGN KEY (id_varredura) REFERENCES varredura (id_varredura)
        ON DELETE CASCADE,
    FOREIGN KEY (id_pasta) REFERENCES pasta_raiz (id_pasta)
        ON DELETE CASCADE
);

-- Índices para deixar a busca rápida
CREATE INDEX idx_arquivo_nome ON arquivo (nome);
CREATE INDEX idx_arquivo_modificacao ON arquivo (data_modificacao);
CREATE INDEX idx_arquivo_pasta ON arquivo (id_pasta);
CREATE INDEX idx_arquivo_extensao ON arquivo (id_extensao);

-- Dados iniciais
INSERT INTO categoria (nome) VALUES ('geo'), ('docs'), ('tables');

INSERT INTO extensao (id_categoria, extensao) VALUES
    (1, 'shp'), (1, 'geojson'), (1, 'kml'), (1, 'kmz'), (1, 'gpx'), (1, 'tif'),
    (2, 'pdf'), (2, 'doc'), (2, 'docx'), (2, 'odt'), (2, 'txt'),
    (3, 'xls'), (3, 'xlsx'), (3, 'csv'), (3, 'ods');
