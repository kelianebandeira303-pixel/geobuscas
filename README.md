# BuscaGeo

## Sobre o projeto

O BuscaGeo é um sistema desenvolvido para facilitar a localização, organização e gerenciamento de arquivos relacionados a projetos rurais e georreferenciamento.

A aplicação permite adicionar pastas e HDs, catalogar documentos e realizar pesquisas por nomes, caminhos, extensões e conteúdo dos arquivos, tornando mais simples a localização de informações.

O projeto é desenvolvido como trabalho acadêmico das disciplinas de **Banco de Dados** e **Programação Web II**.

## Problema que o sistema busca resolver

A grande quantidade de documentos armazenados em diferentes pastas, computadores e dispositivos pode dificultar a localização de arquivos importantes.

O BuscaGeo busca solucionar esse problema oferecendo uma ferramenta que centraliza a catalogação e facilita a pesquisa de documentos, contribuindo para uma melhor organização das informações.

## Protótipos

Os protótipos das telas foram desenvolvidos no Canva.

### Tela inicial

![Tela inicial do BuscaGeo](img/tela%20inicial.png)

### Tela principal

![Tela principal do BuscaGeo](img/tela%20principal.png)

## Funcionalidades

- Adicionar pastas e HDs ao escopo de catalogação.
- Atualizar o catálogo de documentos com **barra de carregamento** (com contador de arquivos, pastas lidas e botão de cancelar).
- Pesquisar arquivos por nome, caminho e extensão.
- Pesquisar documentos pelo conteúdo.
- Gerenciar referências e apelidos.
- Visualizar informações e localização dos arquivos.

## Tecnologias

- **JavaScript**: linguagem principal da aplicação.
- **Electron 37** e **Node.js 22**: plataforma da aplicação.
- **HTML5** e **CSS3**: interface.
- **SQLite** (via `node:sqlite`): banco de dados para armazenamento das informações.
- **FTS5** (Full Text Search): índice de busca por palavras.
- **Git e GitHub**: controle de versão e compartilhamento do código.

> **Por que o Electron 37?** A partir da versão 37, o Electron vem com o Node 22,
> que já traz o módulo `node:sqlite` — e esse SQLite é compilado com **FTS5**,
> o índice de busca em texto completo. Isso dispensa compilar qualquer módulo
> nativo (sem `node-gyp`, sem `better-sqlite3`) e mantém a instalação simples:
> basta `npm install`.

## Arquitetura — MVC

A aplicação está sendo organizada segundo o padrão **MVC (Model, View e Controller)**:

- **Models (`models/`)**: acesso aos dados e operações relacionadas aos arquivos, pastas e referências.
- **Views (`views/`)**: interface apresentada ao usuário.
- **Controllers (`controllers/`)**: recebem as ações da interface e coordenam as respostas dos Models e Views.
- **Services (`services/`)**: serviços auxiliares e regras compartilhadas da aplicação.

O Electron mantém seus arquivos de processo fora dessas camadas: `main.js` será responsável pelo processo principal, e `preload.js` fará a comunicação controlada entre o processo principal e a interface.

As pastas escolhidas e o catálogo ficam salvos em um banco SQLite na pasta de
dados do aplicativo e continuam disponíveis quando o sistema é reaberto.

### Services

| Service | Responsabilidade |
| --- | --- |
| `scannerService.js` | Percorre as pastas do disco (assíncrono, em paralelo) e devolve os arquivos em lotes. Também conta os itens (`contar`) para a barra de progresso em porcentagem. |
| `indiceService.js` | Grava o catálogo no SQLite, mantém o índice FTS5 e executa as buscas. |

## Banco de dados

O catálogo fica em um arquivo SQLite dentro da pasta de dados do aplicativo
(`%APPDATA%/geobuscas/geobuscas.db` no Windows).

### Tabelas

- `pastas` — as pastas/HDs escolhidos como escopo da busca.
- `arquivos` — os arquivos catalogados (nome, caminho, extensão, tamanho, data).
- `arquivos_fts` — tabela virtual **FTS5** com o índice de busca por nome e caminho.
- `meta` — informações de controle (data da última catalogação, versão do esquema).
- `varredura` e `varredura_pasta` — histórico de catalogação e quantidade de arquivos por pasta.

### Busca com FTS5

O FTS5 foi confirmado como **ativo** no SQLite embarcado do Electron:

```text
SQLite 3.50.4 | compile_options: ENABLE_FTS5
```

A busca monta uma consulta `MATCH` no FTS5, com **todas as palavras** do termo
(unidas por `AND`) e **busca por prefixo** (`faz` encontra `fazenda`). O
tokenizador `unicode61 remove_diacritics 2` faz a busca ignorar acentos:
`matricula` encontra `matrícula`.

### Decisões de performance

- **Índices `covering`**: `modificado`, `nome` e `tamanho` têm índice próprio com o
  `id` no fim, e as consultas usam `INDEXED BY` para obrigar o SQLite a usar
  esses índices. Sem essa dica ele ordenava a tabela inteira em memória.
- **Limite de candidatos**: o FTS5 devolve no máximo 5.000 ids por busca. Sem
  esse teto, uma palavra muito comum fazia o SQLite ordenar 300 mil linhas
  para mostrar 200 resultados.
- **Total com teto**: a contagem de resultados para o "x de y" da tela para em
  10.000 (a tela mostra "mais de 10.000" quando o número é maior).
- **Transação única**: a catalogação inteira é gravada em uma transação só, com
  `PRAGMA journal_mode = WAL` — é o que torna a indexação de um HD grande rápida.

### Barra de carregamento em porcentagem

O total de arquivos de um disco é desconhecido antes de varrer, então a
catalogação acontece em **duas fases**:

1. **Contando** (`scannerService.contar`) — só `readdir`, sem `lstat`: não lê
   tamanho nem data de nenhum arquivo. Serve para descobrir quantos itens
   existem e assim ter uma porcentagem real. É rápido: ~3 ms para 232 itens e
   ~170 ms para 4.000 itens em árvore de 1.300 pastas.
2. **Catalogando** (`scannerService.varrer`) — a varredura de verdade, que lê
   os dados de cada arquivo e grava no SQLite. Agora com o total conhecido, a
   barra mostra a porcentagem real.

Detalhes que evitam susto na tela:

- A contagem é uma **estimativa** (pula entradas de tipo "desconhecido", comum
  em FAT32/HD externo), então o total real pode ser 1 ou 2 itens maior. O
  número exibido é limitado ao total contado — nunca aparece "826 de 825".
- A porcentagem **fica em 99%** até o fim real; o 100% só aparece quando a
  fase termina. Assim a barra não "trava" no fim.
- Assim que o primeiro item é lido a barra mostra **1%**, para não ficar
  encostada em 0% no começo de um catálogo grande.
- Durante a contagem a barra é **animada** (total ainda desconhecido) e o
  contador mostra os itens encontrados até aqui.

### Robustez

- **Busca sem acento**: o índice usa `tokenize = "unicode61 remove_diacritics 2"`,
  então `acao` acha `ação` e `AÇÃO`, `orcamento` acha `ORÇAMENTO`.
- **Data da última atualização em texto ISO**: um `number` gravado no SQLite
  volta como REAL (`"1796066113930.0"`), com casa decimal, e o `new Date()` da
  tela quebrava. A data é normalizada para ISO antes de gravar.
- **Banco fechado ao encerrar**: no evento `will-quit` o app pede a parada da
  varredura (desfazendo a transação) e chama `indice.fechar()`, para o WAL fazer
  checkpoint e não sobrar `.db-wal` travado na próxima abertura.
- **Cancelamento imediato**: o botão Cancelar é checado por item durante a
  varredura (não só entre lotes), então não é preciso esperar o lote terminar.

### Medições

Comparação com um catálogo de **300.000 arquivos** (20.000 pastas):

| | Antes (lista em memória) | Depois (SQLite + FTS5) |
| --- | --- | --- |
| Tempo médio por busca | ~105 ms | ~37 ms |
| Busca mais pesada (palavra comum) | ~98 ms | ~55 ms |

A catalogação de 24.000 arquivos em 122 pastas levou **2,0 s** (SSD).

## Estrutura atual do projeto

```text
geobuscas/
├── assets/
├── controllers/
│   └── catalogoController.js
├── img/
│   ├── tela inicial.png
│   └── tela principal.png
├── models/
│   └── catalogoModel.js
├── services/
│   ├── scannerService.js
│   └── indiceService.js
├── views/
│   ├── index.html
│   ├── renderer.js
│   └── styles.css
├── main.js
├── preload.js
├── package.json
├── package-lock.json
├── .gitignore
└── README.md
```

## Equipe

- **Thaísa Venâncio** — Desenvolvimento do backend e do banco de dados.
- **Keliane Bandeira** — Desenvolvimento do backend e do banco de dados.
- **Maria de Jesus Lima** — Desenvolvimento do backend e do banco de dados.
- **Júlia Emile** — Desenvolvimento do front-end.

## Instalação e execução

### Pré-requisitos

- Node.js instalado.
- Git instalado.

### 1. Clonar o repositório

```bash
git clone https://github.com/kelianebandeira303-pixel/geobuscas.git
```

### 2. Entrar na pasta do projeto

```bash
cd geobuscas
```

### 3. Instalar as dependências

```bash
npm install
```

### 4. Executar o sistema

```bash
npm start
```
