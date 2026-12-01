// GeoBuscas - Interações da tela (VIEW).
// Este arquivo só mexe na tela. Os dados vêm do controller por window.api.

document.addEventListener('DOMContentLoaded', () => {
  const telas = {
    inicial: document.getElementById('tela-inicial'),
    principal: document.getElementById('tela-principal')
  };

  const listaPastas = document.getElementById('lista-pastas');
  const areaResultados = document.getElementById('area-resultados');
  const textoStatus = document.getElementById('texto-status');
  const campoBusca = document.getElementById('campo-busca');
  const btnBuscar = document.getElementById('btn-buscar');
  const btnAtualizar = document.getElementById('btn-atualizar');
  const filtroExtensao = document.getElementById('filtro-extensao');
  const filtroTipo = document.getElementById('filtro-tipo');
  const filtroOrdenar = document.getElementById('filtro-ordenar');

  // Barra de carregamento (sidebar)
  const progresso = document.getElementById('progresso-catalogo');
  const progressoTitulo = document.getElementById('progresso-titulo');
  const progressoContagem = document.getElementById('progresso-contagem');
  const progressoPreenchimento = document.getElementById('progresso-preenchimento');
  const progressoDetalhe = document.getElementById('progresso-detalhe');
  const btnCancelar = document.getElementById('btn-cancelar-atualizacao');

  // Barra de carregamento (topo da área principal)
  const mainProgresso = document.getElementById('main-progresso');
  const mainProgressoContagem = document.getElementById('main-progresso-contagem');
  const mainProgressoPreenchimento = document.getElementById('main-progresso-preenchimento');

  // Quantos resultados são desenhados por vez e qual página já foi carregada
  const TAMANHO_PAGINA = 200;

  let atualizando = false;
  let totalEncontrado = 0;
  let jaDesenhados = 0;
  let buscaAtual = 0; // número da busca para descartar respostas atrasadas

  // ---------- Funções auxiliares ----------

  function mostrarTela(nome) {
    Object.values(telas).forEach((tela) => tela.classList.remove('ativa'));
    telas[nome].classList.add('ativa');
  }

  // Cria um elemento já com classe e texto (textContent evita HTML perigoso)
  function criar(tag, classe, texto) {
    const elemento = document.createElement(tag);
    if (classe) elemento.className = classe;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
  }

  function formatarTamanho(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
  }

  function formatarData(valor) {
    return new Date(valor).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatarNumero(valor) {
    return Number(valor).toLocaleString('pt-BR');
  }

  // ---------- Pastas escolhidas ----------

  let pastaEmLeitura = null;

  function desenharPastas(pastas) {
    listaPastas.textContent = '';

    if (pastas.length === 0) {
      listaPastas.appendChild(criar('div', 'empty-box', 'Nenhuma pasta adicionada.'));
      return;
    }

    for (let i = 0; i < pastas.length; i++) {
      const pasta = pastas[i];
      const linha = criar('div', 'pasta-item');
      linha.dataset.pastaId = pasta.id;
      const caminho = criar('span', 'pasta-caminho', pasta.caminho);
      caminho.title = pasta.caminho;

      const botaoRemover = criar('button', 'btn-remover', '×');
      botaoRemover.title = 'Remover pasta';
      botaoRemover.addEventListener('click', () => removerPasta(pasta.id));

      linha.appendChild(caminho);
      linha.appendChild(botaoRemover);
      listaPastas.appendChild(linha);
    }
  }

  // Destaca na sidebar a pasta que está sendo lida agora.
// O caminho que chega é da subpasta sendo lida; basta ver em qual pasta do
// escopo ela está contida.
  function destacarPasta(caminhoAtual) {
    if (pastaEmLeitura === caminhoAtual) return;
    pastaEmLeitura = caminhoAtual;

    const linhas = document.querySelectorAll('.pasta-item');
    for (let i = 0; i < linhas.length; i++) {
      const caminho = linhas[i].querySelector('.pasta-caminho');
      const texto = caminho ? caminho.textContent : '';
      const ehAtual = Boolean(texto) && caminhoAtual && caminhoAtual.indexOf(texto) === 0;
      linhas[i].classList.toggle('pasta-lendo', ehAtual);
    }
  }

  async function carregarPastas() {
    const pastas = await window.api.listarPastas();
    desenharPastas(pastas);
    document.getElementById('stat-pastas').textContent = pastas.length;
  }

  async function adicionarPasta() {
    const resposta = await window.api.adicionarPasta();
    if (resposta.ok) {
      await carregarPastas();
      // Pasta nova ainda não está no catálogo: já sugere atualizar
      if (!atualizando) {
        textoStatus.textContent = 'Pasta adicionada. Clique em "Atualizar catálogo" para indexar.';
      }
    } else if (resposta.motivo === 'repetida') {
      window.alert('Essa pasta já está na lista.');
    }
  }

  async function removerPasta(id) {
    if (atualizando) {
      window.alert('Espere a catalogação terminar para remover uma pasta.');
      return;
    }
    const resumo = await window.api.removerPasta(id);
    await carregarPastas();
    mostrarResumo(resumo);
    await buscar();
  }

  // ---------- Resumo e status do catálogo ----------

  function mostrarResumo(resumo) {
    document.getElementById('stat-catalogo').textContent = formatarNumero(resumo.totalArquivos);
    document.getElementById('stat-pastas').textContent = resumo.totalPastas;

    if (resumo.ultimaAtualizacao) {
      textoStatus.textContent = 'Catálogo atualizado em ' + formatarData(resumo.ultimaAtualizacao);
    } else {
      textoStatus.textContent = 'Catálogo ainda não atualizado';
    }
  }

  // ---------- Barra de carregamento ----------

  // Barra do topo: enche na proporção quando há porcentagem, senão fica
  // animada (não dá para saber o total do disco).
  function atualizarBarraTopo(percentual, arquivos) {
    if (typeof percentual === 'number') {
      mainProgressoPreenchimento.classList.add('determinado');
      mainProgressoPreenchimento.style.width = percentual + '%';
      mainProgressoContagem.textContent = percentual + '% · ' + arquivos;
    } else {
      mainProgressoPreenchimento.classList.remove('determinado');
      mainProgressoPreenchimento.style.width = '';
      mainProgressoContagem.textContent = arquivos;
    }
  }

  function abrirProgresso() {
    atualizando = true;
    btnAtualizar.disabled = true;
    btnAtualizar.textContent = 'Catalogando...';

    progresso.hidden = false;
    progressoPreenchimento.className = 'progresso-preenchimento indeterminada';
    progressoPreenchimento.style.width = '35%';
    progressoContagem.textContent = '0%';
    progressoTitulo.textContent = 'Preparando varredura...';
    progressoDetalhe.textContent = 'Contando os arquivos das pastas escolhidas';
    btnCancelar.hidden = false;
    btnCancelar.disabled = false;

    mainProgresso.classList.add('ativa');
    mainProgressoPreenchimento.classList.remove('determinado');
    mainProgressoPreenchimento.style.width = '';
    mainProgressoContagem.textContent = '0 arquivos';
  }

  function fecharProgresso() {
    atualizando = false;
    btnAtualizar.disabled = false;
    btnAtualizar.textContent = 'Atualizar catálogo';
    mainProgresso.classList.remove('ativa');
    destacarPasta(null);

    // A barra fica visível um instante no estado final e depois some
    setTimeout(() => {
      if (!atualizando) progresso.hidden = true;
    }, 2200);
  }

  function atualizarProgresso(dados) {
    if (!dados) return;

    // Fase 1: contando os itens. Ainda não há total, então a barra fica
    // indeterminada - mas o contador já mostra o que está sendo encontrado.
    if (dados.fase === 'contando') {
      progressoTitulo.textContent = 'Contando arquivos...';
      progressoContagem.textContent = formatarNumero(dados.lidos || 0) + ' itens';
      atualizarBarraTopo(null, formatarNumero(dados.lidos || 0) + ' arquivos');
      progressoDetalhe.textContent = dados.pastasVisitadas
        ? formatarNumero(dados.pastasVisitadas) + ' pastas verificadas'
        : 'Preparando a catalogação';
      return;
    }

    if (dados.fase === 'varrendo') {
      const percentual = typeof dados.percentual === 'number' ? dados.percentual : null;

      progressoTitulo.textContent = 'Catalogando arquivos...';

      if (percentual === null) {
        // Sem total conhecido: barra animada e contagem simples
        progressoPreenchimento.className = 'progresso-preenchimento indeterminada';
        progressoPreenchimento.style.width = '35%';
        progressoContagem.textContent = formatarNumero(dados.lidos || 0) + ' itens';
      } else {
        // Com total: barra proporcional e porcentagem em destaque
        progressoPreenchimento.className = 'progresso-preenchimento';
        progressoPreenchimento.style.width = percentual + '%';
        progressoContagem.textContent = percentual + '%';
      }

      atualizarBarraTopo(
        percentual,
        formatarNumero(dados.lidos || 0) + ' arquivos'
      );

      const detalhe = [];
      if (dados.total) {
        detalhe.push(
          formatarNumero(dados.lidos || 0) + ' de ' + formatarNumero(dados.total) + ' itens'
        );
      } else if (dados.lidos) {
        detalhe.push(formatarNumero(dados.lidos) + ' itens');
      }
      if (dados.pastasVisitadas) {
        detalhe.push(formatarNumero(dados.pastasVisitadas) + ' pastas lidas');
      }
      if (detalhe.length) progressoDetalhe.textContent = detalhe.join(' · ');

      destacarPasta(dados.pastaAtual);
      return;
    }

    if (dados.fase === 'concluido') {
      progressoPreenchimento.className = 'progresso-preenchimento concluida';
      progressoPreenchimento.style.width = '100%';
      progressoTitulo.textContent = 'Catálogo atualizado';
      progressoContagem.textContent = '100%';
      progressoDetalhe.textContent =
        formatarNumero(dados.totalArquivos || 0) + ' arquivos · ' +
        formatarNumero(dados.pastasVisitadas || 0) + ' pastas lidas em ' +
        ((dados.duracaoMs || 0) / 1000).toFixed(1) + 's';
      atualizarBarraTopo(100, formatarNumero(dados.totalArquivos || 0) + ' arquivos');
      btnCancelar.hidden = true;
      return;
    }

    if (dados.fase === 'erro') {
      progressoPreenchimento.className = 'progresso-preenchimento erro';
      progressoPreenchimento.style.width = '100%';
      progressoTitulo.textContent = 'Falha ao catalogar';
      progressoDetalhe.textContent = dados.mensagem || 'Erro inesperado';
      btnCancelar.hidden = true;
    }
  }

  async function cancelarAtualizacao() {
    if (!atualizando) return;
    btnCancelar.disabled = true;
    btnCancelar.textContent = 'Cancelando...';
    progressoTitulo.textContent = 'Cancelando...';
    progressoDetalhe.textContent = 'Interrompendo a varredura (o catálogo anterior é mantido)';
    await window.api.cancelarAtualizacao();
  }

  async function atualizarCatalogo() {
    if (atualizando) return;

    const pastas = await window.api.listarPastas();
    if (pastas.length === 0) {
      window.alert('Adicione pelo menos uma pasta antes de atualizar o catálogo.');
      return;
    }

    abrirProgresso();

    const resposta = await window.api.atualizarCatalogo();

    if (!resposta.ok) {
      if (resposta.motivo === 'cancelado') {
        progressoTitulo.textContent = 'Cancelado';
        progressoDetalhe.textContent = 'O catálogo anterior foi mantido.';
        progressoPreenchimento.className = 'progresso-preenchimento';
        progressoPreenchimento.style.width = '0%';
        btnCancelar.hidden = true;
      } else if (resposta.motivo === 'em_andamento') {
        progressoTitulo.textContent = 'Já existe uma catalogação em andamento';
      } else {
        progressoTitulo.textContent = 'Falha ao catalogar';
        progressoDetalhe.textContent = resposta.mensagem || 'Erro inesperado';
      }
      fecharProgresso();
      return;
    }

    atualizarProgresso({ fase: 'concluido', ...resposta });
    mostrarResumo(resposta);
    await buscar();
    fecharProgresso();
  }

  // ---------- Busca e resultados ----------

  function mensagemVazia(titulo, subtitulo) {
    const caixa = criar('div', 'empty-results');
    caixa.appendChild(criar('p', 'empty-title', titulo));
    caixa.appendChild(criar('p', 'empty-subtitle', subtitulo));
    return caixa;
  }

  function criarItemResultado(item) {
    const linha = criar('div', 'resultado-item');
    const info = criar('div', 'resultado-info');

    info.appendChild(criar('div', 'resultado-nome', item.nome));
    const caminho = criar('div', 'resultado-caminho', item.caminho);
    caminho.title = item.caminho;
    info.appendChild(caminho);

    let meta = formatarData(item.modificado);
    if (item.ehPasta) {
      meta = 'Pasta · ' + meta;
    } else {
      meta = formatarTamanho(item.tamanho) + ' · ' + meta;
      if (item.extensao !== '') meta = '.' + item.extensao + ' · ' + meta;
    }
    info.appendChild(criar('div', 'resultado-meta', meta));

    const acoes = criar('div', 'resultado-acoes');

    if (!item.ehPasta) {
      const botaoAbrir = criar('button', 'btn btn-primary btn-pequeno', 'Abrir');
      botaoAbrir.addEventListener('click', () => window.api.abrirArquivo(item.caminho));
      acoes.appendChild(botaoAbrir);
    }

    const botaoPasta = criar('button', 'btn btn-secondary btn-pequeno', 'Mostrar na pasta');
    botaoPasta.addEventListener('click', () => window.api.mostrarNaPasta(item.caminho));
    acoes.appendChild(botaoPasta);

    linha.appendChild(info);
    linha.appendChild(acoes);
    return linha;
  }

  function filtrosDaTela() {
    return {
      termo: campoBusca.value,
      extensao: filtroExtensao.value,
      tipo: filtroTipo.value,
      ordem: filtroOrdenar.value
    };
  }

  function botaoCarregarMais() {
    const botao = criar('button', 'btn btn-outline carregar-mais', 'Carregar mais resultados');
    botao.addEventListener('click', async () => {
      botao.disabled = true;
      botao.textContent = 'Carregando...';
      await desenharPagina(jaDesenhados);
    });
    return botao;
  }

  // Pede uma página de resultados e acrescenta na lista
  async function desenharPagina(deslocamento) {
    const numeroBusca = buscaAtual;
    const filtros = filtrosDaTela();
    filtros.limite = TAMANHO_PAGINA;
    filtros.deslocamento = deslocamento;

    const resposta = await window.api.buscar(filtros);

    // Se outra busca começou enquanto esta respondia, descarta
    if (numeroBusca !== buscaAtual) return;

    totalEncontrado = resposta.total;
    const totalTexto = resposta.totalParcial
      ? 'mais de ' + formatarNumero(resposta.total)
      : formatarNumero(resposta.total);

    document.getElementById('stat-resultados').textContent = totalTexto;

    if (deslocamento === 0) areaResultados.textContent = '';

    const aviso = areaResultados.querySelector('.resultados-carregar-mais');
    if (aviso) aviso.remove();

    const fragmento = document.createDocumentFragment();
    for (let i = 0; i < resposta.itens.length; i++) {
      fragmento.appendChild(criarItemResultado(resposta.itens[i]));
    }
    areaResultados.appendChild(fragmento);
    jaDesenhados = deslocamento + resposta.itens.length;

    if (totalEncontrado > jaDesenhados) {
      const rodape = criar('div', 'resultados-carregar-mais');
      const texto = (resposta.totalParcial ? 'mais de ' : '') + formatarNumero(totalEncontrado);
      rodape.appendChild(
        criar('span', 'resultados-aviso-texto',
          'Mostrando ' + formatarNumero(jaDesenhados) + ' de ' + texto + ' resultados.')
      );
      rodape.appendChild(botaoCarregarMais());
      areaResultados.appendChild(rodape);
    }
  }

  async function buscar() {
    buscaAtual = buscaAtual + 1;
    jaDesenhados = 0;

    const resumo = await window.api.resumoCatalogo();
    mostrarResumo(resumo);

    if (!resumo.ultimaAtualizacao) {
      areaResultados.textContent = '';
      document.getElementById('stat-resultados').textContent = '0';
      areaResultados.appendChild(
        mensagemVazia('Catálogo vazio', 'Adicione pastas e clique em "Atualizar catálogo".')
      );
      return;
    }

    await desenharPagina(0);

    if (totalEncontrado === 0 && jaDesenhados === 0) {
      areaResultados.textContent = '';
      areaResultados.appendChild(
        mensagemVazia('Nenhum resultado', 'Tente outras palavras ou mude os filtros.')
      );
    }
  }

  // ---------- Eventos ----------

  document.getElementById('btn-comecar').addEventListener('click', () => mostrarTela('principal'));

  document.getElementById('btn-adicionar-inicio').addEventListener('click', () => {
    mostrarTela('principal');
    adicionarPasta();
  });

  document.getElementById('link-inicio').addEventListener('click', (event) => {
    event.preventDefault();
    mostrarTela('inicial');
  });

  document.querySelectorAll('.btn-add-folder').forEach((botao) => {
    botao.addEventListener('click', adicionarPasta);
  });

  btnAtualizar.addEventListener('click', atualizarCatalogo);
  btnCancelar.addEventListener('click', cancelarAtualizacao);
  btnBuscar.addEventListener('click', buscar);

  campoBusca.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') buscar();
  });

  document.getElementById('limpar-busca').addEventListener('click', () => {
    campoBusca.value = '';
    campoBusca.focus();
    buscar();
  });

  // Mudou um filtro: busca de novo na hora
  filtroExtensao.addEventListener('change', buscar);
  filtroTipo.addEventListener('change', buscar);
  filtroOrdenar.addEventListener('change', buscar);

  // Avisos de andamento vindos do processo principal
  window.api.aoProgredirCatalogo((dados) => atualizarProgresso(dados));

  // ---------- Início ----------
  async function iniciar() {
    await carregarPastas();
    mostrarResumo(await window.api.resumoCatalogo());
    await buscar();

    // Confirma no console se o índice FTS5 está ativo (útil na apresentação)
    try {
      const d = await window.api.diagnostico();
      console.log('[GeoBuscas] SQLite', d.sqlite, '| FTS5:', d.fts5 ? 'ativo' : 'INDISPONÍVEL', '|', d.banco);
    } catch (erro) {
      console.warn('[GeoBuscas] diagnóstico indisponível', erro);
    }
  }
  iniciar();
});
