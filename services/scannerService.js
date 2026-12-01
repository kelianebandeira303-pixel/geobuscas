// SERVICE - percorre as pastas do computador e monta a lista de arquivos.
// Apenas lê o disco e devolve a lista para o controller.
//
// Regras de velocidade que valem aqui:
//  - usa fs.promises (assíncrono): enquanto espera o HD responder, o app respira;
//  - lê várias pastas em paralelo (POR_PASTA) para não ficar refém da latência
//    de cada chamada em HDs externos;
//  - usa readdir com withFileTypes: nome + tipo vêm numa leitura só. Só chama
//    lstat quando precisa do tamanho/data (arquivo) ou do link (symlink);
//  - devolve em lotes para o controller já gravar no SQLite enquanto continua
//    varrendo o resto do disco.

const fsp = require('fs/promises');
const path = require('path');

// Pastas que não vale a pena catalogar
const PASTAS_IGNORADAS = ['node_modules', '.git', '$RECYCLE.BIN', 'System Volume Information'];

// Abre um monte de pastas do disco de uma vez. 16 é um bom equilíbrio: em HD
// externo a latência domina, então paralelizar ajuda muito; em SSD não atrapalha.
const PASTAS_EM_PARALELO = 16;

const TAMANHO_LOTE = 1000;

function nomeEstaIgnorado(nome) {
  for (let i = 0; i < PASTAS_IGNORADAS.length; i++) {
    if (PASTAS_IGNORADAS[i] === nome) {
      return true;
    }
  }
  return false;
}

// Executa "tarefa" para cada item, mantendo no máximo "limite" rodando juntas.
async function mapearComLimite(itens, limite, tarefa) {
  const resultado = new Array(itens.length);
  let proximo = 0;

  async function operario() {
    while (true) {
      const indice = proximo;
      proximo = proximo + 1;
      if (indice >= itens.length) return;
      resultado[indice] = await tarefa(itens[indice], indice);
    }
  }

  const operarios = [];
  for (let i = 0; i < Math.min(limite, itens.length); i++) {
    operarios.push(operario());
  }
  await Promise.all(operarios);
  return resultado;
}

// Lê UMA pasta (sem descer nas subpastas) e devolve itens + subpastas.
// Se deveParar() retornar true, a leitura é interrompida na hora.
async function lerPasta(caminhoPasta, idPasta, deveParar) {
  let entradas;
  try {
    entradas = await fsp.readdir(caminhoPasta, { withFileTypes: true });
  } catch (erro) {
    return { itens: [], subpastas: [] }; // sem permissão: pula esta pasta
  }

  const itens = [];
  const subpastas = [];

  // Confere o tipo de cada entrada que precisa de dados extras
  await mapearComLimite(entradas, PASTAS_EM_PARALELO, async (entrada) => {
    if (deveParar && deveParar()) return; // cancelou: para tudo

    const nome = entrada.name;
    if (nomeEstaIgnorado(nome)) return;

    const caminho = path.join(caminhoPasta, nome);
    let ehPasta = entrada.isDirectory();
    let ehArquivo = entrada.isFile();
    const ehLink = entrada.isSymbolicLink();

    if (ehLink) return; // atalho: não segue, evita loop

    // Dirent pode vir "desconhecido" em alguns sistemas de arquivos (ex.: FAT32
    // de HD externo ou rede). Aí precisa perguntar ao disco.
    if (!ehPasta && !ehArquivo) {
      let info;
      try {
        info = await fsp.lstat(caminho);
      } catch (erro) {
        return;
      }
      if (info.isSymbolicLink()) return;
      ehPasta = info.isDirectory();
      ehArquivo = info.isFile();
    }

    if (ehPasta) {
      subpastas.push({ nome: nome, caminho: caminho });
      return;
    }

    if (!ehArquivo) return;

    // Só arquivos pagam o custo do stat (tamanho e data)
    let info;
    try {
      info = await fsp.lstat(caminho);
    } catch (erro) {
      return;
    }

    itens.push({
      idPasta: idPasta,
      nome: nome,
      caminho: caminho,
      extensao: path.extname(nome).replace('.', '').toLowerCase(),
      tamanho: info.size,
      modificado: info.mtimeMs,
      ehPasta: false
    });
  });

  return { itens: itens, subpastas: subpastas };
}

// Varre uma pasta inteira (com as subpastas), em largura, sem recursão profunda.
// deveParar(): se retornar true, a varredura para na hora.
async function varrerPastaRaiz(caminhoRaiz, idPasta, aoReceberLote, aoProgredir, deveParar) {
  let fila = [{ caminho: caminhoRaiz, nome: path.basename(caminhoRaiz) || caminhoRaiz }];

  let total = 0;
  let pastasVisitadas = 0;
  let pendentes = [];
  let cancelado = false;

  while (fila.length > 0 && !cancelado) {
    // Lê a fila atual (nível) em paralelo
    const nivel = fila;
    fila = [];

    const resultados = await mapearComLimite(nivel, PASTAS_EM_PARALELO, async (pasta) => {
      if (deveParar && deveParar()) return null;
      const lido = await lerPasta(pasta.caminho, idPasta, deveParar);
      return { pasta: pasta, lido: lido };
    });

    for (let i = 0; i < resultados.length; i++) {
      const resultado = resultados[i];
      if (!resultado) { cancelado = true; break; }

      const { pasta, lido } = resultado;
      pastasVisitadas = pastasVisitadas + 1;

      // registra a subpasta como item do catálogo
      pendentes.push({
        idPasta: idPasta,
        nome: pasta.nome,
        caminho: pasta.caminho,
        extensao: '',
        tamanho: 0,
        modificado: 0,
        ehPasta: true
      });

      for (let j = 0; j < lido.itens.length; j++) pendentes.push(lido.itens[j]);
      for (let j = 0; j < lido.subpastas.length; j++) fila.push(lido.subpastas[j]);

      if (pendentes.length >= TAMANHO_LOTE) {
        await aoReceberLote(pendentes);
        total = total + pendentes.length;
        pendentes = [];
        // cede o controle para a tela respirar
        await new Promise((resolver) => setImmediate(resolver));
      }

      // Avisa a tela a cada pasta lida (não só a cada 1000 itens). Sem isso, um
      // catálogo pequeno emitia só um evento e a porcentagem pulava de 0 a 99.
      // É só um envio de IPC, barato perto da gravação em lote.
      aoProgredir(total + pendentes.length, pastasVisitadas, pasta);
    }

    if (cancelado) break;
    aoProgredir(total + pendentes.length, pastasVisitadas, nivel[nivel.length - 1]);
  }

  if (!cancelado && pendentes.length > 0) {
    await aoReceberLote(pendentes);
    total = total + pendentes.length;
    aoProgredir(total, pastasVisitadas, { caminho: caminhoRaiz });
  }

  return { total: total, pastasVisitadas: pastasVisitadas, cancelado: cancelado };
}

// Conta quantos itens existem na árvore, SEM ler tamanho/data de arquivo.
// Serve só para a barra de carregamento saber o total e mostrar porcentagem.
// É bem mais leve que a varredura real: usa apenas readdir (com withFileTypes),
// nenhum lstat por arquivo, e não grava nada.
async function contarPastaRaiz(caminhoRaiz, aoProgredir, deveParar) {
  let fila = [caminhoRaiz];
  let total = 0;
  let pastasVisitadas = 0;

  while (fila.length > 0) {
    if (deveParar && deveParar()) return { total: total, pastasVisitadas: pastasVisitadas, cancelado: true };

    const nivel = fila;
    fila = [];

    const listas = await mapearComLimite(nivel, PASTAS_EM_PARALELO, async (caminhoPasta) => {
      try {
        return await fsp.readdir(caminhoPasta, { withFileTypes: true });
      } catch (erro) {
        return null; // sem permissão: ignora
      }
    });

    for (let i = 0; i < listas.length; i++) {
      const entradas = listas[i];
      pastasVisitadas = pastasVisitadas + 1;
      if (!entradas) continue;

      for (let j = 0; j < entradas.length; j++) {
        const entrada = entradas[j];
        if (nomeEstaIgnorado(entrada.name)) continue;
        if (entrada.isSymbolicLink()) continue;

        const filho = path.join(nivel[i], entrada.name);

        // Dirent "desconhecido" (FAT32/HD externo/rede) conta como item mas não
        // é seguido como pasta na contagem - a varredura real resolve depois.
        if (entrada.isDirectory()) {
          fila.push(filho);
        }
        total = total + 1;
      }
    }

    if (aoProgredir) aoProgredir(total, pastasVisitadas);
    await new Promise((resolver) => setImmediate(resolver));
  }

  return { total: total, pastasVisitadas: pastasVisitadas, cancelado: false };
}

// Conta o total de itens de todas as pastas escolhidas (fase de preparação).
// pastas = lista de { id, caminho }
async function contar(pastas, aoProgredir, deveParar) {
  const progredir = aoProgredir || (() => {});
  const parar = deveParar || (() => false);

  let total = 0;
  let pastasVisitadas = 0;

  for (let i = 0; i < pastas.length; i++) {
    if (parar()) return { total: total, pastasVisitadas: pastasVisitadas, cancelado: true };

    const antes = total;
    const parcial = await contarPastaRaiz(
      pastas[i].caminho,
      (lidos, visitadas) => progredir(antes + lidos, pastasVisitadas + visitadas),
      parar
    );

    total = total + parcial.total;
    pastasVisitadas = pastasVisitadas + parcial.pastasVisitadas;
    if (parcial.cancelado) return { total: total, pastasVisitadas: pastasVisitadas, cancelado: true };
  }

  return { total: total, pastasVisitadas: pastasVisitadas, cancelado: false };
}

// pastas = lista de { id, caminho }
// aoReceberLote(itens) é chamado a cada ~1000 itens para ir gravando
// aoProgredir(quantidadeLida, pastasVisitadas, pastaAtual) para a barra de carregamento
// deveParar() faz a varredura parar quando retornar true (botão cancelar)
async function varrer(pastas, aoReceberLote, aoProgredir, deveParar) {
  const receber = aoReceberLote || (async () => {});
  const progredir = aoProgredir || (() => {});
  const parar = deveParar || (() => false);

  let total = 0;
  let pastasVisitadas = 0;
  let cancelado = false;

  for (let i = 0; i < pastas.length; i++) {
    if (parar()) { cancelado = true; break; }

    const resultado = await varrerPastaRaiz(
      pastas[i].caminho,
      pastas[i].id,
      receber,
      (lidos, visitadas, pastaAtual) => {
        // A pasta "atual" é a subpasta sendo lida; se não houver, a raiz escolhida
        const emLeitura = pastaAtual && pastaAtual.caminho ? pastaAtual : pastas[i];
        progredir(total + lidos, pastasVisitadas + visitadas, emLeitura);
      },
      parar
    );

    total = total + resultado.total;
    pastasVisitadas = pastasVisitadas + resultado.pastasVisitadas;
    if (resultado.cancelado) { cancelado = true; break; }
  }

  return { total: total, pastasVisitadas: pastasVisitadas, cancelado: cancelado };
}

module.exports = { varrer, contar };
