// BuscaGeo - Interações da tela (VIEW).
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

  // ---------- Pastas escolhidas ----------

  function desenharPastas(pastas) {
    listaPastas.textContent = '';

    if (pastas.length === 0) {
      listaPastas.appendChild(criar('div', 'empty-box', 'Nenhuma pasta adicionada.'));
      return;
    }

    for (let i = 0; i < pastas.length; i++) {
      const pasta = pastas[i];
      const linha = criar('div', 'pasta-item');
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

  async function carregarPastas() {
    const pastas = await window.api.listarPastas();
    desenharPastas(pastas);
    document.getElementById('stat-pastas').textContent = pastas.length;
  }

  async function adicionarPasta() {
    const resposta = await window.api.adicionarPasta();
    if (resposta.ok) {
      await carregarPastas();
    } else if (resposta.motivo === 'repetida') {
      window.alert('Essa pasta já está na lista.');
    }
  }

  async function removerPasta(id) {
    const resumo = await window.api.removerPasta(id);
    await carregarPastas();
    mostrarResumo(resumo);
    await buscar();
  }

  // ---------- Resumo e status do catálogo ----------

  function mostrarResumo(resumo) {
    document.getElementById('stat-catalogo').textContent = resumo.totalArquivos;
    document.getElementById('stat-pastas').textContent = resumo.totalPastas;

    if (resumo.ultimaAtualizacao) {
      textoStatus.textContent = 'Catálogo atualizado em ' + formatarData(resumo.ultimaAtualizacao);
    } else {
      textoStatus.textContent = 'Catálogo ainda não atualizado';
    }
  }

  async function atualizarCatalogo() {
    btnAtualizar.disabled = true;
    btnAtualizar.textContent = 'Atualizando...';

    const resumo = await window.api.atualizarCatalogo();
    mostrarResumo(resumo);
    await buscar();

    btnAtualizar.disabled = false;
    btnAtualizar.textContent = 'Atualizar catálogo';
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

  function desenharResultados(resposta, catalogoVazio) {
    areaResultados.textContent = '';
    document.getElementById('stat-resultados').textContent = resposta.total;

    if (catalogoVazio) {
      areaResultados.appendChild(
        mensagemVazia('Catálogo vazio', 'Adicione pastas e clique em "Atualizar catálogo".')
      );
      return;
    }

    if (resposta.total === 0) {
      areaResultados.appendChild(
        mensagemVazia('Nenhum resultado', 'Tente outras palavras ou mude os filtros.')
      );
      return;
    }

    for (let i = 0; i < resposta.itens.length; i++) {
      areaResultados.appendChild(criarItemResultado(resposta.itens[i]));
    }

    if (resposta.total > resposta.itens.length) {
      areaResultados.appendChild(
        criar('div', 'resultados-aviso',
          'Mostrando ' + resposta.itens.length + ' de ' + resposta.total + ' resultados. Refine a busca para ver os outros.')
      );
    }
  }

  async function buscar() {
    const filtros = {
      termo: campoBusca.value,
      extensao: filtroExtensao.value,
      tipo: filtroTipo.value,
      ordem: filtroOrdenar.value
    };

    const resumo = await window.api.resumoCatalogo();
    const resposta = await window.api.buscar(filtros);
    desenharResultados(resposta, resumo.ultimaAtualizacao === null);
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

  // ---------- Início ----------
  async function iniciar() {
    await carregarPastas();
    mostrarResumo(await window.api.resumoCatalogo());
    await buscar();
  }
  iniciar();
});
