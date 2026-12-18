/* Painel de TCCs: login, grade de períodos e o painel de cada período.
 *
 * Duas páginas usam este arquivo, com o mesmo formulário de login:
 *   pages/painel_tccs.html             um cartão a.ptcc-periodo[data-periodo] por período, com o resumo dele;
 *   pages/painel_tccs_<ano>_<sem>.html  um .painel-periodo[data-periodo], que vira o painel completo:
 *                                       visão geral, alunos, projetos, professores, salas, orientação, bancas e entregas.
 * As bancas são organizadas num calendário de horários, por arrastar e soltar, e cada movimento é gravado na hora.
 * Cada projeto é um grupo, com login próprio: o que o grupo grava em pages/tcc1/grupo.html (tema, resumo,
 * orientador e membros) aparece aqui, e o painel continua podendo editar tudo.
 * A seção aberta do painel fica no hash da URL (#bancas), então recarregar e voltar funcionam.
 *
 * Fala com o PostgREST do Senac pelas RPCs paineltcc_* (postgrest/paineltcc.sql), usando
 * js/api_aulas.js. A senha não fica aqui: paineltcc_login a confere no banco e devolve um
 * token de sessão de 12 h, guardado no sessionStorage e válido nas duas páginas. */
(function () {
  'use strict';

  var CHAVE_TOKEN = 'painel-tccs-token';

  var TIPOS = {
    alunos: { rotulo: 'Alunos', um: 'aluno', api: 'aluno', botao: 'Cadastrar aluno', icone: 'fa-user-graduate',
      vazio: 'Nenhum aluno cadastrado.', descricao: 'Cada aluno entra em no máximo um projeto.' },
    projetos: { rotulo: 'Projetos', um: 'projeto', api: 'projeto', botao: 'Criar grupo', icone: 'fa-diagram-project',
      vazio: 'Nenhum grupo criado.',
      descricao: 'Cada projeto é um grupo com login próprio. O grupo informa tema, resumo, orientador e membros na página dele, e você ajusta aqui.' },
    professores: { rotulo: 'Professores orientadores', um: 'professor orientador', api: 'professor', botao: 'Cadastrar professor',
      icone: 'fa-chalkboard-user', vazio: 'Nenhum professor orientador cadastrado.', descricao: 'Quem orienta projetos e compõe as bancas do período.' },
    salas: { rotulo: 'Salas', um: 'sala', api: 'sala', botao: 'Cadastrar sala', icone: 'fa-door-open',
      vazio: 'Nenhuma sala cadastrada.', descricao: 'Onde as bancas acontecem. Uma sala recebe uma banca por horário.' }
  };
  var ENTREGAS = [{ tipo: 'parcial', rotulo: 'Entrega parcial', curto: 'Parcial' }, { tipo: 'final', rotulo: 'Entrega final', curto: 'Final' }];

  // Navegação do painel: itens com `grupo` são só rótulos.
  var SECOES = [
    { id: 'visao', rotulo: 'Visão geral', icone: 'fa-gauge-high' },
    { grupo: 'Cadastros' },
    { id: 'alunos', rotulo: 'Alunos', icone: 'fa-user-graduate' },
    { id: 'projetos', rotulo: 'Projetos', icone: 'fa-diagram-project' },
    { id: 'professores', rotulo: 'Professores', icone: 'fa-chalkboard-user' },
    { id: 'salas', rotulo: 'Salas', icone: 'fa-door-open' },
    { grupo: 'Acompanhamento' },
    { id: 'orientacao', rotulo: 'Orientação', icone: 'fa-people-arrows' },
    { id: 'bancas', rotulo: 'Bancas', icone: 'fa-calendar-days' },
    { id: 'entregas', rotulo: 'Entregas', icone: 'fa-file-arrow-up' }
  ];
  function secaoValida(id) { return SECOES.some(function (s) { return s.id === id; }); }

  // ---------- API ----------
  var db = window.aulasApi.cliente();
  var aoPerderSessao = function () {};

  function token() { return sessionStorage.getItem(CHAVE_TOKEN); }

  // Devolve { ok, erro, ... } sempre; nunca lança.
  async function chamar(fn, args) {
    var r = await db.rpc(fn, args);
    if (r.error) {
      var semBanco = r.error.code === 'PGRST202' || r.error.status === 404;
      return { ok: false, erro: semBanco
        ? 'O banco do painel ainda não foi instalado (postgrest/paineltcc.sql).'
        : 'Não foi possível falar com o servidor. Tente de novo.' };
    }
    var d = r.data || { ok: false, erro: 'Resposta vazia do servidor.' };
    if (d.sessao === false) { sessionStorage.removeItem(CHAVE_TOKEN); aoPerderSessao(); }
    return d;
  }
  function autenticado(fn, args) {
    return chamar(fn, Object.assign({ p_token: token() }, args));
  }

  // ---------- DOM ----------
  function el(tag, attrs, filhos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'onclick') n.addEventListener('click', attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (filhos || []).forEach(function (f) { if (f) n.appendChild(typeof f === 'string' ? document.createTextNode(f) : f); });
    return n;
  }
  function icone(nome) { return el('i', { class: 'fas ' + nome + ' me-1', 'aria-hidden': 'true' }); }
  function soIcone(nome) { return el('i', { class: 'fas ' + nome, 'aria-hidden': 'true' }); }
  function chip(tipo, texto, nomeIcone) {
    return el('span', { class: 'ptcc-chip ptcc-chip--' + tipo }, [nomeIcone ? soIcone(nomeIcone) : null, texto]);
  }
  function plural(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }
  function semAcento(s) { return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function dois(n) { return String(n).padStart(2, '0'); }
  function diaHora(iso) {
    var d = new Date(iso);
    return dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + ' ' + dois(d.getHours()) + ':' + dois(d.getMinutes());
  }
  function dataHora(iso) {
    var d = new Date(iso);
    return dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear() + ' às ' + dois(d.getHours()) + ':' + dois(d.getMinutes());
  }
  // ISO do banco <-> valor de <input type="datetime-local">, no fuso do navegador.
  function paraCampoData(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate()) + 'T' + dois(d.getHours()) + ':' + dois(d.getMinutes());
  }
  function minutos(hhmm) { var p = hhmm.split(':'); return Number(p[0]) * 60 + Number(p[1]); }

  // Horários de banca: três turnos por dia, dois horários por turno. Cada horário é uma janela
  // fixa de 1h30. O banco guarda data, início e fim (paineltcc_bancas); o painel grava a janela
  // do horário e nunca mostra o relógio. Duas bancas na mesma janela são paralelas.
  var TURNOS = [{ rotulo: 'Manhã', icone: 'fa-sun' }, { rotulo: 'Tarde', icone: 'fa-cloud-sun' }, { rotulo: 'Noite', icone: 'fa-moon' }];
  var SLOTS = [
    { turno: 0, ordem: 1, inicio: '08:00', fim: '09:30' }, { turno: 0, ordem: 2, inicio: '09:30', fim: '11:00' },
    { turno: 1, ordem: 1, inicio: '14:00', fim: '15:30' }, { turno: 1, ordem: 2, inicio: '15:30', fim: '17:00' },
    { turno: 2, ordem: 1, inicio: '19:00', fim: '20:30' }, { turno: 2, ordem: 2, inicio: '20:30', fim: '22:00' }
  ];
  function rotuloSlot(i) { return TURNOS[SLOTS[i].turno].rotulo + ', ' + SLOTS[i].ordem + 'º horário'; }
  // As mensagens de conflito do banco citam o relógio ("(14/06, 19:00 às 20:30)"); o painel fala em turno e horário.
  function semRelogio(msg) {
    return (msg || '').replace(/\((\d\d\/\d\d), (\d\d:\d\d) às \d\d:\d\d\)/, function (tudo, dia, inicio) {
      return '(' + dia + ', ' + rotuloSlot(slotDaBanca({ inicio: inicio })).toLowerCase() + ')';
    });
  }
  // Banca gravada fora das janelas (dado antigo) cai no horário de início mais próximo.
  function slotDaBanca(b) {
    var m = minutos(b.inicio), melhor = 0;
    SLOTS.forEach(function (s, i) {
      if (Math.abs(minutos(s.inicio) - m) < Math.abs(minutos(SLOTS[melhor].inicio) - m)) melhor = i;
    });
    return melhor;
  }

  // Datas de banca: 'AAAA-MM-DD' do banco, tratadas no fuso local para não escorregar um dia.
  var SEMANA = [{ n: 1, curto: 'seg', nome: 'segunda-feira', longo: 'segundas' }, { n: 2, curto: 'ter', nome: 'terça-feira', longo: 'terças' },
    { n: 3, curto: 'qua', nome: 'quarta-feira', longo: 'quartas' }, { n: 4, curto: 'qui', nome: 'quinta-feira', longo: 'quintas' },
    { n: 5, curto: 'sex', nome: 'sexta-feira', longo: 'sextas' }, { n: 6, curto: 'sáb', nome: 'sábado', longo: 'sábados' },
    { n: 7, curto: 'dom', nome: 'domingo', longo: 'domingos' }];
  function deData(aaaammdd) { var p = aaaammdd.split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); }
  function paraData(d) { return d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate()); }
  function diaIso(d) { return ((d.getDay() + 6) % 7) + 1; }
  function dataCurta(aaaammdd) { var d = deData(aaaammdd); return SEMANA[diaIso(d) - 1].curto + ' ' + dois(d.getDate()) + '/' + dois(d.getMonth() + 1); }
  function dataLonga(aaaammdd) {
    var d = deData(aaaammdd), nome = SEMANA[diaIso(d) - 1].nome;
    return nome.charAt(0).toUpperCase() + nome.slice(1) + ', ' + dois(d.getDate()) + '/' + dois(d.getMonth() + 1);
  }
  function diaMes(aaaammdd) { var d = deData(aaaammdd); return dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear(); }
  // Todas as datas do período de bancas que caem nos dias da semana escolhidos.
  function datasDeBanca(per) {
    var datas = [];
    if (!per.bancas_inicio) return datas;
    for (var d = deData(per.bancas_inicio), fim = deData(per.bancas_fim); d <= fim; d.setDate(d.getDate() + 1)) {
      if (per.bancas_dias.indexOf(diaIso(d)) >= 0) datas.push(paraData(d));
    }
    return datas;
  }

  // ---------- modal único, reaproveitado por todos os formulários ----------
  var modal = null;
  function garantirModal() {
    if (modal) return modal;
    var titulo = el('h2', { class: 'modal-title h5', id: 'ptcc-modal-titulo' });
    var corpo = el('div', { class: 'modal-body' });
    var erro = el('p', { class: 'small text-danger mb-0 me-auto', role: 'alert', hidden: true });
    var salvar = el('button', { type: 'submit', class: 'btn btn-ptcc', text: 'Salvar' });
    var form = el('form', { novalidate: true }, [
      el('div', { class: 'modal-header' }, [titulo,
        el('button', { type: 'button', class: 'btn-close', 'data-bs-dismiss': 'modal', 'aria-label': 'Fechar' })]),
      corpo,
      el('div', { class: 'modal-footer' }, [erro,
        el('button', { type: 'button', class: 'btn btn-outline-secondary rounded-pill', 'data-bs-dismiss': 'modal', text: 'Cancelar' }),
        salvar])
    ]);
    var raiz = el('div', { class: 'modal fade', tabindex: '-1', 'aria-labelledby': 'ptcc-modal-titulo', 'aria-hidden': 'true' }, [
      el('div', { class: 'modal-dialog modal-dialog-centered modal-dialog-scrollable' }, [
        el('div', { class: 'modal-content' }, [form])])
    ]);
    document.body.appendChild(raiz);
    modal = { raiz: raiz, titulo: titulo, corpo: corpo, erro: erro, bs: new bootstrap.Modal(raiz), aoSalvar: null };
    // aoSalvar devolve (ou resolve em) a mensagem de erro, ou null quando gravou.
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (salvar.disabled || !modal.aoSalvar) return;
      salvar.disabled = true;
      salvar.textContent = 'Salvando…';
      var msg = await modal.aoSalvar();
      salvar.disabled = false;
      salvar.textContent = 'Salvar';
      if (msg) { erro.textContent = msg; erro.hidden = false; } else { modal.bs.hide(); }
    });
    raiz.addEventListener('shown.bs.modal', function () {
      var primeiro = corpo.querySelector('input, select');
      if (primeiro) primeiro.focus();
    });
    return modal;
  }

  function campoTexto(id, rotulo, valor, tipo, obrigatorio, max) {
    return el('div', { class: 'mb-3' }, [
      el('label', { class: 'form-label', for: id, text: rotulo + (obrigatorio ? '' : ' (opcional)') }),
      el('input', { class: 'form-control', id: id, type: tipo || 'text', value: valor || '', maxlength: String(max || 200), required: !!obrigatorio })
    ]);
  }

  // ---------- painel de um período ----------
  function montarPainel(raiz) {
    var periodo = raiz.getAttribute('data-periodo');
    var dados = null;
    var per = null;
    var maxAlunos = 3;
    var secao = secaoValida(location.hash.slice(1)) ? location.hash.slice(1) : 'visao';
    var filtro = { alunos: '', projetos: '', professores: '', salas: '' };
    var editandoPeriodoBancas = false;
    var arrastando = null;       // id do projeto cujo cartão está sendo arrastado
    var salvandoBanca = false;   // uma gravação de banca por vez
    var ultimoLugar = null;      // { data, slot } da última banca marcada, sugerido na próxima
    var recadoBancas = null;     // { erro, texto } mostrado no quadro de bancas
    var avisoEntregas = '';
    var formularios = { parcial: raiz.getAttribute('data-form-parcial'), final: raiz.getAttribute('data-form-final'),
      grupo: raiz.getAttribute('data-form-grupo'), bancas: raiz.getAttribute('data-form-bancas') };

    async function carregar() {
      if (!dados) raiz.replaceChildren(el('p', { class: 'text-muted small mb-0', text: 'Carregando…' }));
      var r = await autenticado('paineltcc_dados', { p_periodo: periodo });
      if (!r.ok) {
        if (r.sessao === false) return;
        raiz.replaceChildren(
          el('p', { class: 'text-danger small', role: 'alert', text: r.erro }),
          el('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary rounded-pill', text: 'Tentar de novo', onclick: carregar }));
        return;
      }
      dados = { alunos: r.alunos, projetos: r.projetos, professores: r.professores, salas: r.salas || [], bancas: r.bancas };
      per = r.periodo;
      maxAlunos = per.max_alunos;
      desenhar();
    }

    // Grava, recarrega do banco e devolve a mensagem de erro (ou null).
    async function gravar(fn, args) {
      var r = await autenticado(fn, args);
      if (!r.ok) return semRelogio(r.erro) || 'Não foi possível salvar.';
      await carregar();
      return null;
    }

    // Troca de seção pelo hash: o botão Voltar do navegador percorre as seções.
    function ir(id) {
      if (location.hash.slice(1) === id) return;
      location.hash = id;
    }
    window.addEventListener('hashchange', function () {
      var id = location.hash.slice(1);
      if (!secaoValida(id) || id === secao) return;
      secao = id;
      recadoBancas = null;
      if (!dados) return;
      var focoNaNavegacao = raiz.contains(document.activeElement) && document.activeElement.hasAttribute('data-secao');
      desenhar();
      var layout = raiz.firstElementChild;
      if (layout && layout.getBoundingClientRect().top < 0) layout.scrollIntoView();
      if (focoNaNavegacao) raiz.querySelector('[data-secao="' + id + '"]').focus();
    });

    // ----- consultas sobre os dados carregados -----
    function projetoDoAluno(id, ignorar) {
      return dados.projetos.filter(function (p) { return p.id !== ignorar && p.alunos.indexOf(id) >= 0; })[0];
    }
    function nomeDe(lista, id) {
      var x = lista.filter(function (i) { return i.id === id; })[0];
      return x ? x.nome : null;
    }
    function nomesDosAlunos(projeto) {
      var nomes = projeto.alunos.map(function (id) { return nomeDe(dados.alunos, id); }).filter(Boolean);
      nomes.sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
      return nomes.join(', ');
    }
    function nomesDosAvaliadores(banca) {
      var nomes = banca.professores.map(function (id) { return nomeDe(dados.professores, id); }).filter(Boolean);
      nomes.sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
      return nomes.join(', ');
    }
    function projetoPorId(id) { return dados.projetos.filter(function (p) { return p.id === id; })[0]; }
    function bancaDoProjeto(id) { return dados.bancas.filter(function (b) { return b.projeto === id; })[0]; }
    // "seg 14/06, noite, 1º horário, Sala 204": onde e quando a banca acontece, em uma linha.
    function lugarDaBanca(b, dataPorExtenso) {
      var sala = nomeDe(dados.salas, b.sala);
      return (dataPorExtenso ? dataLonga(b.data) : dataCurta(b.data)) + ', ' + rotuloSlot(slotDaBanca(b)).toLowerCase() + (sala ? ', ' + sala : '');
    }
    function projetosSemBanca() { return dados.projetos.filter(function (p) { return !bancaDoProjeto(p.id); }); }
    function entregaram(tipo) {
      return dados.projetos.filter(function (p) { return p.entregas.some(function (x) { return x.tipo === tipo; }); }).length;
    }
    function estadoEntrega(e) {
      var prazo = per[e.tipo + '_prazo'];
      if (!per[e.tipo + '_aberta']) return { tipo: 'off', texto: 'Fechada', icone: 'fa-lock', recebendo: false };
      if (prazo && new Date(prazo) < new Date()) return { tipo: 'warn', texto: 'Prazo encerrado', icone: 'fa-clock', recebendo: false };
      return { tipo: 'ok', texto: 'Recebendo envios', icone: 'fa-lock-open', recebendo: true };
    }

    // O que falta resolver no período, na ordem em que se monta um semestre.
    function pendencias() {
      var lista = [];
      function mais(n, um, varios, id) { if (n > 0) lista.push({ n: n, texto: n === 1 ? um : varios, secao: id }); }
      if (!dados.alunos.length) lista.push({ texto: 'Cadastrar os alunos do período', secao: 'alunos' });
      if (!dados.professores.length) lista.push({ texto: 'Cadastrar os professores orientadores', secao: 'professores' });
      if (!dados.projetos.length) lista.push({ texto: 'Criar os grupos', secao: 'projetos' });
      mais(dados.projetos.filter(function (p) { return !p.tema; }).length, 'grupo sem tema informado', 'grupos sem tema informado', 'projetos');
      mais(dados.alunos.filter(function (a) { return !projetoDoAluno(a.id); }).length, 'aluno sem projeto', 'alunos sem projeto', 'alunos');
      mais(dados.projetos.filter(function (p) { return !p.alunos.length; }).length, 'projeto sem aluno vinculado', 'projetos sem aluno vinculado', 'projetos');
      mais(dados.projetos.filter(function (p) { return !p.orientador; }).length, 'projeto sem orientador', 'projetos sem orientador', 'orientacao');
      if (dados.projetos.length && !per.bancas_inicio) lista.push({ texto: 'Definir o período das bancas', secao: 'bancas' });
      else mais(projetosSemBanca().length, 'projeto sem banca marcada', 'projetos sem banca marcada', 'bancas');
      mais(dados.bancas.filter(function (b) { return !b.professores.length; }).length, 'banca sem avaliador', 'bancas sem avaliador', 'bancas');
      if (dados.bancas.length && !dados.salas.length) lista.push({ texto: 'Cadastrar as salas das bancas', secao: 'salas' });
      else mais(dados.bancas.filter(function (b) { return !b.sala; }).length, 'banca sem sala', 'bancas sem sala', 'bancas');
      ENTREGAS.forEach(function (e) {
        if (!per[e.tipo + '_aberta']) return;
        mais(dados.projetos.length - entregaram(e.tipo), 'projeto ainda não enviou a entrega ' + e.tipo,
          'projetos ainda não enviaram a entrega ' + e.tipo, 'entregas');
      });
      return lista;
    }

    // ----- peças de layout -----
    function topo(titulo, descricao, acoes) {
      return el('div', { class: 'ptcc-topo' }, [
        el('div', {}, [el('h2', { class: 'ptcc-topo__titulo', text: titulo }), descricao ? el('p', { class: 'ptcc-topo__desc', text: descricao }) : null]),
        acoes && acoes.length ? el('div', { class: 'ptcc-topo__acoes' }, acoes) : null
      ]);
    }
    // corpo: lista de nós. rente = sem padding, para tabela e lista encostarem na borda.
    function cartao(titulo, acoes, corpo, rente) {
      var cabecalho = titulo ? el('header', { class: 'ptcc-card__head' }, [
        el('h3', { class: 'ptcc-card__titulo', text: titulo }),
        acoes && acoes.length ? el('div', { class: 'ptcc-card__acoes' }, acoes) : null]) : null;
      return el('section', { class: 'ptcc-card' }, [cabecalho, el('div', { class: 'ptcc-card__body' + (rente ? ' ptcc-card__body--rente' : '') }, corpo)]);
    }
    function vazio(nomeIcone, texto, acao) {
      return el('div', { class: 'ptcc-vazio' }, [soIcone(nomeIcone), el('p', { text: texto }), acao || null]);
    }
    function progresso(n, total, rotulo) {
      return el('div', { class: 'ptcc-progresso' }, [
        el('div', { class: 'ptcc-progresso__texto' }, [el('span', { text: rotulo }), el('span', { text: n + ' de ' + total })]),
        el('div', { class: 'ptcc-progresso__trilho', role: 'progressbar', 'aria-label': rotulo, 'aria-valuemin': '0',
          'aria-valuemax': String(total), 'aria-valuenow': String(n) }, [
          el('div', { class: 'ptcc-progresso__barra', style: 'width:' + (total ? Math.round(100 * n / total) : 0) + '%' })])
      ]);
    }
    function botaoIr(texto, id) {
      return el('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary rounded-pill', onclick: function () { ir(id); } }, [texto]);
    }
    function acao(nomeIcone, rotulo, aoClicar, perigo) {
      return el('button', { type: 'button', class: 'ptcc-acao' + (perigo ? ' ptcc-acao--perigo' : ''), 'aria-label': rotulo, title: rotulo, onclick: aoClicar },
        [soIcone(nomeIcone)]);
    }

    // Link para o PDF mais recente de cada entrega do projeto (a lista já vem da mais nova para a mais antiga).
    function entregasDoProjeto(projeto) {
      var caixa = el('div', { class: 'small' });
      ENTREGAS.forEach(function (e) {
        var envios = projeto.entregas.filter(function (x) { return x.tipo === e.tipo; });
        if (!envios.length) return;
        var ultimo = envios[0];
        caixa.appendChild(el('div', {}, [
          el('a', { href: window.aulasApi.urlPdf(ultimo.arquivo, 'paineltcc_pdf'), target: '_blank', rel: 'noopener',
            title: 'Enviado por ' + ultimo.enviado_por, text: e.curto }),
          ' ' + diaHora(ultimo.enviado_em) + (envios.length > 1 ? ' (' + envios.length + ' versões)' : '')
        ]));
      });
      if (!caixa.childNodes.length) caixa.textContent = '—';
      return caixa;
    }

    // ----- formulários -----
    function abrirPessoa(tipo, item) {
      var m = garantirModal();
      m.titulo.textContent = (item ? 'Editar ' : 'Cadastrar ') + TIPOS[tipo].um;
      m.erro.hidden = true;
      if (tipo === 'salas') {
        m.corpo.replaceChildren(campoTexto('ptcc-nome', 'Nome da sala', item && item.nome, 'text', true, 100));
        m.aoSalvar = function () {
          var sala = m.corpo.querySelector('#ptcc-nome').value.trim();
          if (!sala) return 'Informe o nome da sala.';
          return gravar('paineltcc_sala_salvar', { p_periodo: periodo, p_id: item ? item.id : null, p_nome: sala });
        };
        m.bs.show();
        return;
      }
      m.corpo.replaceChildren(
        campoTexto('ptcc-nome', 'Nome completo', item && item.nome, 'text', true),
        campoTexto('ptcc-email', 'E-mail', item && item.email, 'email', false)
      );
      m.aoSalvar = function () {
        var nome = m.corpo.querySelector('#ptcc-nome').value.trim();
        var campoEmail = m.corpo.querySelector('#ptcc-email');
        var email = campoEmail.value.trim();
        if (!nome) return 'Informe o nome.';
        if (email && !campoEmail.checkValidity()) return 'E-mail inválido.';
        return gravar('paineltcc_pessoa_salvar', {
          p_tipo: TIPOS[tipo].api, p_periodo: periodo, p_id: item ? item.id : null, p_nome: nome, p_email: email || null
        });
      };
      m.bs.show();
    }

    function abrirProjeto(item) {
      var m = garantirModal();
      m.titulo.textContent = item ? 'Editar grupo ' + item.login.slice(5) : 'Criar grupo';
      m.erro.hidden = true;

      var acesso = el('p', { class: 'ptcc-sub', text: item
        ? 'O grupo entra com o login ' + item.login + ' e a senha ' + item.senha + '.'
        : 'O grupo recebe o próximo número, que define o login e a senha. O que ficar em branco, o grupo preenche na página dele.' });
      var resumo = el('textarea', { class: 'form-control', id: 'ptcc-resumo', rows: '4', maxlength: '3000' });
      resumo.value = (item && item.resumo) || '';

      var marcados = (item && item.alunos) || [];
      var caixas = dados.alunos.map(function (a) {
        var outro = projetoDoAluno(a.id, item && item.id);
        var id = 'ptcc-al-' + a.id;
        return el('div', { class: 'form-check' }, [
          el('input', { class: 'form-check-input', type: 'checkbox', id: id, value: a.id, checked: marcados.indexOf(a.id) >= 0, disabled: !!outro }),
          el('label', { class: 'form-check-label', for: id, text: a.nome + (outro ? ' (já em "' + outro.titulo + '")' : '') })
        ]);
      });
      var select = el('select', { class: 'form-select', id: 'ptcc-orientador' },
        [el('option', { value: '', text: 'Sem orientador definido' })].concat(
          dados.professores.map(function (p) {
            return el('option', { value: p.id, text: p.nome, selected: !!item && item.orientador === p.id });
          })));

      m.corpo.replaceChildren(
        acesso,
        campoTexto('ptcc-titulo', 'Tema do TCC', item && item.tema, 'text', false, 300),
        el('div', { class: 'mb-3' }, [el('label', { class: 'form-label', for: 'ptcc-resumo', text: 'Resumo (opcional)' }), resumo]),
        el('fieldset', { class: 'mb-3' }, [
          el('legend', { class: 'form-label fs-6', text: 'Alunos (até ' + maxAlunos + ')' })
        ].concat(caixas.length ? caixas : [el('p', { class: 'small text-muted mb-0', text: 'Cadastre os alunos antes para vinculá-los ao grupo.' })])),
        el('div', { class: 'mb-1' }, [
          el('label', { class: 'form-label', for: 'ptcc-orientador', text: 'Professor orientador' }), select,
          dados.professores.length ? null : el('p', { class: 'small text-muted mt-1 mb-0', text: 'Nenhum professor orientador cadastrado ainda.' })
        ])
      );
      m.aoSalvar = function () {
        var titulo = m.corpo.querySelector('#ptcc-titulo').value.trim();
        var alunos = Array.prototype.map.call(m.corpo.querySelectorAll('.form-check-input:checked'), function (c) { return c.value; });
        if (alunos.length > maxAlunos) return 'Um grupo tem no máximo ' + maxAlunos + ' alunos.';
        return gravar('paineltcc_projeto_salvar', {
          p_periodo: periodo, p_id: item ? item.id : null, p_titulo: titulo || null, p_resumo: resumo.value.trim() || null,
          p_alunos: alunos, p_orientador: select.value || null
        });
      };
      m.bs.show();
    }

    function abrir(tipo, item) { if (tipo === 'projetos') abrirProjeto(item); else abrirPessoa(tipo, item); }

    async function excluir(tipo, item) {
      var pergunta = 'Excluir ' + TIPOS[tipo].um + ' "' + (item.nome || item.titulo) + '"?';
      var ligados = tipo === 'alunos' ? dados.projetos.filter(function (p) { return p.alunos.indexOf(item.id) >= 0; })
        : tipo === 'professores' ? dados.projetos.filter(function (p) { return p.orientador === item.id; }) : [];
      if (ligados.length) pergunta += '\n\nEle também sai de ' + ligados.length + (ligados.length === 1 ? ' projeto.' : ' projetos.');
      var naSala = tipo === 'salas' ? dados.bancas.filter(function (b) { return b.sala === item.id; }).length : 0;
      if (naSala) pergunta += '\n\n' + plural(naSala, 'banca fica', 'bancas ficam') + ' sem sala.';
      if (tipo === 'projetos') {
        pergunta += '\n\nO login ' + item.login + ' deixa de funcionar.';
        if (item.entregas.length || bancaDoProjeto(item.id)) pergunta += ' A banca e as entregas deste projeto também são apagadas.';
      }
      if (!window.confirm(pergunta)) return;
      var msg = await gravar('paineltcc_remover', { p_tipo: TIPOS[tipo].api, p_id: item.id });
      if (msg) window.alert(msg);
    }

    // ----- visão geral -----
    function indicador(id, nomeIcone, valor, rotulo, detalhe, atencao) {
      return el('button', { type: 'button', class: 'ptcc-kpi', 'data-ir': id, onclick: function () { ir(id); } }, [
        el('span', { class: 'ptcc-kpi__icone' }, [soIcone(nomeIcone)]),
        el('span', { class: 'ptcc-kpi__valor', text: valor }),
        el('span', { class: 'ptcc-kpi__rotulo', text: rotulo }),
        el('span', { class: 'ptcc-kpi__detalhe' + (atencao ? ' ptcc-kpi__detalhe--atencao' : ''), text: detalhe })
      ]);
    }

    function linhaAgenda(b) {
      var proj = projetoPorId(b.projeto) || { titulo: '—' };
      return el('li', { class: 'ptcc-linha' }, [
        el('div', {}, [
          el('div', { class: 'ptcc-linha__titulo', text: proj.titulo }),
          el('div', { class: 'ptcc-sub', text: lugarDaBanca(b, true) })])
      ]);
    }

    function visaoGeral() {
      var semProjeto = dados.alunos.filter(function (a) { return !projetoDoAluno(a.id); }).length;
      var semOrientador = dados.projetos.filter(function (p) { return !p.orientador; }).length;
      var orientando = dados.professores.filter(function (pr) { return dados.projetos.some(function (p) { return p.orientador === pr.id; }); }).length;
      var hoje = paraData(new Date());
      var proximas = dados.bancas.filter(function (b) { return b.data >= hoje; });
      var lista = pendencias();

      var kpis = el('div', { class: 'ptcc-kpis' }, [
        indicador('alunos', 'fa-user-graduate', String(dados.alunos.length), 'Alunos',
          !dados.alunos.length ? 'Nenhum cadastrado' : semProjeto ? semProjeto + ' sem projeto' : 'Todos em projeto', semProjeto > 0),
        indicador('projetos', 'fa-diagram-project', String(dados.projetos.length), 'Projetos',
          !dados.projetos.length ? 'Nenhum cadastrado' : semOrientador ? semOrientador + ' sem orientador' : 'Todos com orientador', semOrientador > 0),
        indicador('professores', 'fa-chalkboard-user', String(dados.professores.length), 'Professores',
          dados.professores.length ? orientando + ' orientando' : 'Nenhum cadastrado', false),
        indicador('bancas', 'fa-calendar-days', dados.bancas.length + '/' + dados.projetos.length, 'Bancas marcadas',
          !per.bancas_inicio ? 'Período não definido' : proximas.length ? 'Próxima em ' + dataCurta(proximas[0].data) : 'Nenhuma por vir',
          !per.bancas_inicio && dados.projetos.length > 0)
      ]);

      var cartaoPendencias = cartao('Pendências', null, [lista.length
        ? el('ul', { class: 'ptcc-lista', 'data-pendencias': true }, lista.map(function (p) {
          return el('li', {}, [el('button', { type: 'button', class: 'ptcc-pend', onclick: function () { ir(p.secao); } }, [
            el('span', { class: 'ptcc-pend__n' }, [p.n ? String(p.n) : soIcone('fa-plus')]),
            el('span', { class: 'ptcc-pend__texto', text: p.texto }),
            soIcone('fa-chevron-right')])]);
        }))
        : vazio('fa-circle-check', 'Nada pendente neste período.')], true);

      var cartaoBancas = cartao('Próximas bancas', [botaoIr('Ver bancas', 'bancas')], [proximas.length
        ? el('ul', { class: 'ptcc-lista' }, proximas.slice(0, 5).map(linhaAgenda))
        : vazio('fa-calendar-days', dados.bancas.length ? 'As bancas marcadas já aconteceram.' : 'Nenhuma banca marcada.')], true);

      var cartaoEntregas = cartao('Entregas dos alunos', [botaoIr('Abrir e fechar', 'entregas')], ENTREGAS.map(function (e) {
        var estado = estadoEntrega(e);
        var prazo = per[e.tipo + '_prazo'];
        return el('div', { class: 'ptcc-entrega__bloco' }, [
          el('div', { class: 'ptcc-entrega__resumo' }, [
            el('div', {}, [el('div', { class: 'ptcc-linha__titulo', text: e.rotulo }),
              el('div', { class: 'ptcc-sub', text: prazo ? 'Prazo: ' + dataHora(prazo) : 'Sem prazo definido' })]),
            chip(estado.tipo, estado.texto, estado.icone)]),
          progresso(entregaram(e.tipo), dados.projetos.length, 'Projetos que enviaram')
        ]);
      }));

      return [
        topo('Visão geral', 'O estado do período e o que ainda falta resolver.'),
        kpis,
        el('div', { class: 'ptcc-grade' }, [cartaoPendencias, cartaoBancas]),
        cartaoEntregas
      ];
    }

    // ----- cadastros: alunos, projetos e professores -----
    function colunas(tipo) {
      if (tipo === 'alunos') return ['Nome', 'E-mail', 'Projeto'];
      if (tipo === 'projetos') return ['Grupo', 'Tema', 'Alunos', 'Orientador', 'Banca', 'Entregas'];
      if (tipo === 'salas') return ['Sala', 'Bancas'];
      return ['Nome', 'E-mail', 'Orienta', 'Avalia'];
    }
    function celulas(tipo, item) {
      if (tipo === 'alunos') {
        var p = projetoDoAluno(item.id);
        return [item.nome, item.email || '—', p ? p.titulo : chip('warn', 'Sem projeto')];
      }
      if (tipo === 'projetos') {
        var banca = bancaDoProjeto(item.id);
        return [
          el('div', {}, [el('span', { class: 'ptcc-login', text: item.login }), el('span', { class: 'ptcc-sub', text: 'senha ' + item.senha })]),
          el('div', { class: 'ptcc-tema' }, [
            item.tema ? el('span', { class: 'fw-semibold', text: item.tema }) : chip('warn', 'Sem tema'),
            item.resumo ? el('span', { class: 'ptcc-sub ptcc-tema__resumo', title: item.resumo, text: item.resumo }) : null,
            item.grupo_em ? el('span', { class: 'ptcc-sub', text: 'Gravado pelo grupo em ' + diaHora(item.grupo_em) }) : null]),
          nomesDosAlunos(item) || chip('warn', 'Sem alunos'),
          nomeDe(dados.professores, item.orientador) || chip('warn', 'Sem orientador'),
          banca ? lugarDaBanca(banca) : chip('off', 'Sem banca'),
          entregasDoProjeto(item)];
      }
      if (tipo === 'salas') {
        return [item.nome, plural(dados.bancas.filter(function (b) { return b.sala === item.id; }).length, 'banca', 'bancas')];
      }
      var orienta = dados.projetos.filter(function (x) { return x.orientador === item.id; }).length;
      var avalia = dados.bancas.filter(function (b) { return b.professores.indexOf(item.id) >= 0; }).length;
      return [item.nome, item.email || '—', plural(orienta, 'projeto', 'projetos'), plural(avalia, 'banca', 'bancas')];
    }
    function textoDeBusca(tipo, item) {
      if (tipo === 'projetos') return semAcento(item.login + ' ' + item.titulo + ' ' + nomesDosAlunos(item) + ' ' + (nomeDe(dados.professores, item.orientador) || ''));
      var p = tipo === 'alunos' ? projetoDoAluno(item.id) : null;
      return semAcento(item.nome + ' ' + (item.email || '') + ' ' + (p ? p.titulo : ''));
    }

    function tabela(tipo, itens) {
      var cab = colunas(tipo).map(function (c) { return el('th', { scope: 'col', text: c }); });
      cab.push(el('th', { scope: 'col', class: 'text-end', text: 'Ações' }));
      var linhas = itens.map(function (item) {
        var tds = celulas(tipo, item).map(function (t, i) {
          return el(i === 0 ? 'th' : 'td', i === 0 ? { scope: 'row', class: 'fw-semibold' } : {}, [t]);
        });
        var rotulo = item.nome || item.titulo;
        tds.push(el('td', { class: 'text-end text-nowrap' }, [
          acao('fa-pen', 'Editar ' + rotulo, function () { abrir(tipo, item); }),
          acao('fa-trash', 'Excluir ' + rotulo, function () { excluir(tipo, item); }, true)
        ]));
        return el('tr', {}, tds);
      });
      return el('div', { class: 'table-responsive' }, [
        el('table', { class: 'table table-hover align-middle ptcc-table' }, [
          el('thead', {}, [el('tr', {}, cab)]), el('tbody', {}, linhas)])
      ]);
    }

    function secaoLista(tipo) {
      var cfg = TIPOS[tipo];
      var cadastrar = el('button', { type: 'button', class: 'btn btn-ptcc', 'data-cadastrar': tipo, onclick: function () { abrir(tipo, null); } },
        [icone('fa-plus'), cfg.botao]);
      if (!dados[tipo].length) {
        return [topo(cfg.rotulo, cfg.descricao), cartao(null, null, [vazio(cfg.icone, cfg.vazio, cadastrar)], true)];
      }

      // A busca redesenha só a tabela, para o campo não perder o foco a cada tecla.
      var caixa = el('div', {});
      function preencher() {
        var q = semAcento(filtro[tipo]).trim();
        var itens = dados[tipo].filter(function (i) { return !q || textoDeBusca(tipo, i).indexOf(q) >= 0; });
        // Os projetos chegam em ordem de título; aqui valem na ordem dos logins (grupo01, grupo02...).
        if (tipo === 'projetos') itens.sort(function (a, b) { return a.numero - b.numero; });
        caixa.replaceChildren(itens.length ? tabela(tipo, itens) : vazio('fa-magnifying-glass', 'Nada encontrado para "' + filtro[tipo].trim() + '".'));
      }
      var busca = el('input', { class: 'form-control', type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar em ' + cfg.rotulo.toLowerCase(),
        value: filtro[tipo], 'data-busca': tipo });
      busca.addEventListener('input', function () { filtro[tipo] = busca.value; preencher(); });
      preencher();

      var paginaDoGrupo = tipo === 'projetos' && formularios.grupo
        ? el('a', { class: 'btn btn-outline-secondary rounded-pill', href: formularios.grupo, target: '_blank', rel: 'noopener', 'data-pagina-grupo': true },
          [icone('fa-arrow-up-right-from-square'), 'Página do grupo'])
        : null;
      return [
        topo(cfg.rotulo + ' (' + dados[tipo].length + ')', cfg.descricao,
          [el('div', { class: 'ptcc-busca' }, [soIcone('fa-magnifying-glass'), busca]), paginaDoGrupo, cadastrar]),
        cartao(null, null, [caixa], true)
      ];
    }

    // ----- orientação -----
    function secaoOrientacao() {
      var cabecalho = topo('Orientação', 'Escolha o orientador de cada projeto. O número ao lado do nome é quantos projetos o professor já orienta.');
      if (!dados.projetos.length) {
        return [cabecalho, cartao(null, null, [vazio('fa-people-arrows', 'Crie os grupos para definir os orientadores.', botaoIr('Ir para projetos', 'projetos'))], true)];
      }
      var linhas = dados.projetos.map(function (proj) {
        var select = el('select', { class: 'form-select form-select-sm', 'aria-label': 'Orientador de ' + proj.titulo, 'data-orientador-de': proj.id },
          [el('option', { value: '', text: 'Sem orientador definido' })].concat(dados.professores.map(function (pr) {
            var n = dados.projetos.filter(function (x) { return x.orientador === pr.id; }).length;
            return el('option', { value: pr.id, text: pr.nome + ' (' + n + (n === 1 ? ' projeto)' : ' projetos)'), selected: proj.orientador === pr.id });
          })));
        select.addEventListener('change', async function () {
          select.disabled = true;
          var msg = await gravar('paineltcc_orientador_definir', { p_projeto: proj.id, p_professor: select.value || null });
          if (msg) { window.alert(msg); desenhar(); }
        });
        return el('tr', {}, [
          el('th', { scope: 'row', class: 'fw-semibold', text: proj.titulo }),
          el('td', {}, [nomesDosAlunos(proj) || chip('warn', 'Sem alunos')]),
          el('td', { style: 'min-width: 240px;' }, [select])
        ]);
      });
      return [cabecalho, cartao(null, null, [el('div', { class: 'table-responsive' }, [
        el('table', { class: 'table align-middle ptcc-table' }, [
          el('thead', {}, [el('tr', {}, ['Projeto', 'Alunos', 'Orientador'].map(function (c) { return el('th', { scope: 'col', text: c }); }))]),
          el('tbody', {}, linhas)])
      ])], true)];
    }

    // ----- bancas -----
    // Professores presentes na banca de um projeto: o orientador e os avaliadores.
    function pessoasDe(projId) {
      var proj = projetoPorId(projId), banca = bancaDoProjeto(projId);
      return (proj && proj.orientador ? [proj.orientador] : []).concat(banca ? banca.professores : []);
    }
    // O professor já está em outra banca (que não a do projeto) naquele dia e horário?
    function professorOcupado(profId, projId, data, slot) {
      return dados.bancas.some(function (b) {
        return b.projeto !== projId && b.data === data && slotDaBanca(b) === slot && pessoasDe(b.projeto).indexOf(profId) >= 0;
      });
    }
    // A sala já recebe outra banca (que não a do projeto) naquele dia e horário?
    function salaOcupada(salaId, projId, data, slot) {
      return !!salaId && dados.bancas.some(function (b) {
        return b.projeto !== projId && b.sala === salaId && b.data === data && slotDaBanca(b) === slot;
      });
    }
    // Mensagem de conflito se o projeto fosse para aquele dia e horário, ou null. É a mesma regra
    // de paineltcc_banca_salvar, antecipada na tela; quem decide é o banco. Sem `pessoas`, vale a
    // banca inteira do projeto: orientador, avaliadores e a sala em que ela está.
    function conflitoNoSlot(projId, data, slot, pessoas) {
      var nomes = (pessoas || pessoasDe(projId)).filter(function (id) { return professorOcupado(id, projId, data, slot); })
        .map(function (id) { return nomeDe(dados.professores, id); }).filter(Boolean);
      if (nomes.length) return nomes.join(' e ') + (nomes.length > 1 ? ' já estão' : ' já está') + ' em outra banca neste horário';
      var banca = pessoas ? null : bancaDoProjeto(projId);
      if (banca && salaOcupada(banca.sala, projId, data, slot)) return nomeDe(dados.salas, banca.sala) + ' já recebe outra banca neste horário';
      return null;
    }

    // Formulário da banca: o caminho sem arrastar (teclado e celular) e onde se escolhem a sala e os avaliadores.
    function abrirBanca(item, projetoInicial) {
      var m = garantirModal();
      m.titulo.textContent = item ? 'Editar banca' : 'Marcar banca';
      m.erro.hidden = true;

      var escolhido = item ? item.projeto : projetoInicial;
      var livres = dados.projetos.filter(function (p) { return !bancaDoProjeto(p.id) || (item && item.projeto === p.id); });
      var selProjeto = el('select', { class: 'form-select', id: 'ptcc-banca-projeto', required: true },
        [el('option', { value: '', text: livres.length ? 'Escolha o projeto' : 'Todos os projetos já têm banca' })].concat(livres.map(function (p) {
          return el('option', { value: p.id, text: p.titulo, selected: escolhido === p.id });
        })));

      var datas = datasDeBanca(per);
      var lugar = item ? { data: item.data, slot: slotDaBanca(item) } : (ultimoLugar || { data: datas[0], slot: 0 });
      var selData = el('select', { class: 'form-select', id: 'ptcc-banca-data', required: true }, datas.map(function (d) {
        return el('option', { value: d, text: dataCurta(d), selected: d === lugar.data });
      }));
      var selSlot = el('select', { class: 'form-select', id: 'ptcc-banca-slot', required: true }, SLOTS.map(function (x, i) {
        return el('option', { value: String(i), text: rotuloSlot(i), selected: i === lugar.slot });
      }));

      var aviso = el('p', { class: 'small text-danger', role: 'alert', hidden: true });
      var avaliadores = el('div', {});
      var selSala = el('select', { class: 'form-select', id: 'ptcc-banca-sala', disabled: !dados.salas.length });
      var primeiraVez = true;
      function desenharAvaliadores() {
        var proj = projetoPorId(selProjeto.value);
        var slot = Number(selSlot.value);
        var marcados = Array.prototype.map.call(avaliadores.querySelectorAll('input:checked'), function (c) { return c.value; });
        if (primeiraVez && item) marcados = item.professores;
        // A sala ocupada no dia e horário escolhidos fica indisponível; a que estava escolhida e ficou ocupada sai.
        var salaAtual = primeiraVez ? (item ? item.sala : null) : selSala.value;
        selSala.replaceChildren.apply(selSala, [el('option', { value: '', text: dados.salas.length ? 'Sem sala definida' : 'Nenhuma sala cadastrada' })]
          .concat(dados.salas.map(function (sl) {
            var ocupada = salaOcupada(sl.id, proj ? proj.id : null, selData.value, slot);
            return el('option', { value: sl.id, text: sl.nome + (ocupada ? ' (ocupada neste horário)' : ''), disabled: ocupada,
              selected: !ocupada && salaAtual === sl.id });
          })));
        primeiraVez = false;
        var conflito = proj && proj.orientador ? conflitoNoSlot(proj.id, selData.value, slot, [proj.orientador]) : null;
        aviso.textContent = conflito ? 'O orientador não pode: ' + conflito + '.' : '';
        aviso.hidden = !conflito;
        avaliadores.replaceChildren.apply(avaliadores, dados.professores.length ? dados.professores.map(function (pr) {
          var orienta = !!proj && proj.orientador === pr.id;
          var ocupado = !orienta && professorOcupado(pr.id, proj ? proj.id : null, selData.value, slot);
          var id = 'ptcc-av-' + pr.id;
          return el('div', { class: 'form-check' }, [
            el('input', { class: 'form-check-input', type: 'checkbox', id: id, value: pr.id,
              checked: !orienta && !ocupado && marcados.indexOf(pr.id) >= 0, disabled: orienta || ocupado }),
            el('label', { class: 'form-check-label', for: id,
              text: pr.nome + (orienta ? ' (orientador do projeto)' : ocupado ? ' (em outra banca neste horário)' : '') })
          ]);
        }) : [el('p', { class: 'small text-muted mb-0', text: 'Cadastre os professores antes para montar a banca.' })]);
      }
      [selProjeto, selData, selSlot].forEach(function (c) { c.addEventListener('change', desenharAvaliadores); });
      desenharAvaliadores();

      m.corpo.replaceChildren(
        el('div', { class: 'mb-3' }, [el('label', { class: 'form-label', for: 'ptcc-banca-projeto', text: 'Projeto' }), selProjeto]),
        el('div', { class: 'row g-3 mb-3' }, [
          el('div', { class: 'col-sm-5' }, [el('label', { class: 'form-label', for: 'ptcc-banca-data', text: 'Dia' }), selData]),
          el('div', { class: 'col-sm-7' }, [el('label', { class: 'form-label', for: 'ptcc-banca-slot', text: 'Horário' }), selSlot])
        ]),
        el('div', { class: 'mb-3' }, [
          el('label', { class: 'form-label', for: 'ptcc-banca-sala', text: 'Sala (opcional)' }), selSala,
          dados.salas.length ? null : el('p', { class: 'small text-muted mt-1 mb-0', text: 'Cadastre as salas na seção Salas para escolher onde a banca acontece.' })]),
        aviso,
        el('fieldset', { class: 'mb-1' }, [el('legend', { class: 'form-label fs-6', text: 'Professores avaliadores' }), avaliadores])
      );
      m.aoSalvar = async function () {
        var slot = Number(selSlot.value);
        if (!selProjeto.value) return 'Escolha o projeto.';
        if (!selData.value) return 'Escolha o dia.';
        var msg = await gravar('paineltcc_banca_salvar', {
          p_periodo: periodo, p_id: item ? item.id : null, p_projeto: selProjeto.value, p_data: selData.value,
          p_inicio: SLOTS[slot].inicio, p_fim: SLOTS[slot].fim,
          p_professores: Array.prototype.map.call(avaliadores.querySelectorAll('input:checked'), function (c) { return c.value; }),
          p_sala: selSala.value || null
        });
        if (!msg) { ultimoLugar = { data: selData.value, slot: slot }; recadoBancas = { texto: 'Banca salva.' }; desenhar(); }
        return msg;
      };
      m.bs.show();
    }

    // Arrastar e soltar: mostra a banca no lugar novo na hora, grava e recarrega do banco.
    // Se o banco recusar (conflito de professor, por exemplo), a recarga desfaz o movimento.
    async function alocar(projId, data, slot) {
      var banca = bancaDoProjeto(projId);
      if (salvandoBanca || (banca && banca.data === data && slotDaBanca(banca) === slot)) return;
      var args = { p_periodo: periodo, p_id: banca ? banca.id : null, p_projeto: projId, p_data: data,
        p_inicio: SLOTS[slot].inicio, p_fim: SLOTS[slot].fim, p_professores: banca ? banca.professores : [], p_sala: banca ? banca.sala : null };
      if (banca) { banca.data = data; banca.inicio = SLOTS[slot].inicio; banca.fim = SLOTS[slot].fim; }
      else dados.bancas.push({ id: null, projeto: projId, data: data, inicio: SLOTS[slot].inicio, fim: SLOTS[slot].fim, professores: [], sala: null });
      salvandoBanca = true;
      recadoBancas = { texto: 'Salvando…' };
      desenhar();
      var r = await autenticado('paineltcc_banca_salvar', args);
      salvandoBanca = false;
      if (r.sessao === false) return;
      if (r.ok) ultimoLugar = { data: data, slot: slot };
      recadoBancas = r.ok ? { texto: 'Banca salva em ' + dataCurta(data) + ', ' + rotuloSlot(slot).toLowerCase() + '.' }
        : { erro: true, texto: (semRelogio(r.erro) || 'Não foi possível salvar.') + ' A banca voltou para onde estava.' };
      await carregar();
    }

    async function excluirBanca(banca, titulo) {
      if (salvandoBanca || !window.confirm('Desmarcar a banca de "' + titulo + '"?' +
        (banca.professores.length || banca.sala ? '\n\nA sala e os avaliadores escolhidos também saem.' : ''))) return;
      var msg = await gravar('paineltcc_remover', { p_tipo: 'banca', p_id: banca.id });
      recadoBancas = msg ? { erro: true, texto: msg } : { texto: 'Banca desmarcada.' };
      desenhar();
    }

    // Primeiro passo da seção: quando as bancas começam, quando terminam e em que dias da semana.
    function formPeriodoBancas() {
      var marcados = per.bancas_inicio ? per.bancas_dias : [1, 2, 3, 4, 5];
      var inicio = el('input', { class: 'form-control', type: 'date', id: 'ptcc-' + periodo + '-bancas-inicio', 'data-bancas-inicio': true, value: per.bancas_inicio || '', required: true });
      var fim = el('input', { class: 'form-control', type: 'date', id: 'ptcc-' + periodo + '-bancas-fim', 'data-bancas-fim': true, value: per.bancas_fim || '', required: true });
      var dias = el('div', { class: 'd-flex flex-wrap gap-3' }, SEMANA.map(function (d) {
        var id = 'ptcc-' + periodo + '-bancas-dia-' + d.n;
        return el('div', { class: 'form-check mb-0' }, [
          el('input', { class: 'form-check-input', type: 'checkbox', id: id, value: String(d.n), 'data-bancas-dia': true, checked: marcados.indexOf(d.n) >= 0 }),
          el('label', { class: 'form-check-label', for: id, text: d.curto })]);
      }));
      var erro = el('p', { class: 'small text-danger mb-0', role: 'alert', hidden: true });
      var salvar = el('button', { type: 'button', class: 'btn btn-ptcc', 'data-bancas-salvar': true, text: 'Salvar período' });
      salvar.addEventListener('click', async function () {
        var escolhidos = Array.prototype.map.call(dias.querySelectorAll('input:checked'), function (c) { return Number(c.value); });
        var msg = !inicio.value || !fim.value ? 'Informe o primeiro e o último dia das bancas.'
          : fim.value < inicio.value ? 'O último dia precisa ser igual ou posterior ao primeiro.'
          : !escolhidos.length ? 'Marque ao menos um dia da semana.' : null;
        if (!msg) {
          salvar.disabled = true;
          editandoPeriodoBancas = false;
          msg = await gravar('paineltcc_bancas_config', { p_periodo: periodo, p_inicio: inicio.value, p_fim: fim.value, p_dias: escolhidos });
          if (msg) { editandoPeriodoBancas = true; salvar.disabled = false; }
        }
        if (msg) { erro.textContent = msg; erro.hidden = false; }
      });
      var acoes = [salvar];
      if (per.bancas_inicio) acoes.push(el('button', { type: 'button', class: 'btn btn-outline-secondary rounded-pill', text: 'Cancelar',
        onclick: function () { editandoPeriodoBancas = false; desenhar(); } }));
      return cartao('Período das bancas', null, [
        el('p', { class: 'ptcc-sub', text: 'Informe quando as bancas começam, quando terminam e em que dias da semana acontecem. As bancas só podem ser marcadas nessas datas.' }),
        el('div', { class: 'row g-3 mb-3' }, [
          el('div', { class: 'col-sm-6 col-md-4' }, [el('label', { class: 'form-label', for: inicio.id, text: 'Começam em' }), inicio]),
          el('div', { class: 'col-sm-6 col-md-4' }, [el('label', { class: 'form-label', for: fim.id, text: 'Terminam em' }), fim])]),
        el('fieldset', { class: 'mb-3' }, [el('legend', { class: 'form-label fs-6', text: 'Dias da semana' }), dias]),
        el('div', { class: 'ptcc-salvar mt-0' }, acoes.concat([erro]))
      ]);
    }

    // Enquanto um cartão é arrastado, cada horário mostra se pode recebê-lo.
    function marcarSlots(projId) {
      var quadro = raiz.querySelector('.ptcc-quadro');
      if (!quadro) return;
      quadro.classList.add('ptcc-quadro--arrastando');
      Array.prototype.forEach.call(quadro.querySelectorAll('.ptcc-slot[data-data]'), function (td) {
        var conflito = conflitoNoSlot(projId, td.getAttribute('data-data'), Number(td.getAttribute('data-slot')));
        td.classList.add(conflito ? 'ptcc-slot--conflito' : 'ptcc-slot--livre');
        if (conflito) td.setAttribute('data-conflito', conflito);
      });
    }
    function limparSlots() {
      arrastando = null;
      var quadro = raiz.querySelector('.ptcc-quadro');
      if (!quadro) return;
      quadro.classList.remove('ptcc-quadro--arrastando');
      Array.prototype.forEach.call(quadro.querySelectorAll('.ptcc-slot, .ptcc-bandeja'), function (n) {
        n.classList.remove('ptcc-slot--conflito', 'ptcc-slot--livre', 'ptcc-slot--sobre', 'ptcc-bandeja--sobre');
        n.removeAttribute('data-conflito');
      });
    }

    // Cartão arrastável de um projeto: na bandeja (sem banca) ou num horário do calendário.
    function cartaoBanca(proj, banca) {
      var pendente = !!banca && !banca.id;
      var corpo = [el('div', { class: 'ptcc-bcard__titulo', text: proj.titulo })];
      if (banca) {
        var avaliadores = nomesDosAvaliadores(banca);
        corpo.push(el('div', { class: 'ptcc-bcard__linha' }, [soIcone('fa-user-tie'), el('span', { class: 'visually-hidden', text: 'Orientador: ' }),
          el('span', { text: nomeDe(dados.professores, proj.orientador) || 'Sem orientador' })]));
        corpo.push(el('div', { class: 'ptcc-bcard__linha' + (avaliadores ? '' : ' ptcc-bcard__linha--falta') }, [soIcone('fa-users'),
          el('span', { class: 'visually-hidden', text: 'Avaliadores: ' }), el('span', { text: avaliadores || 'Sem avaliadores' })]));
        var sala = nomeDe(dados.salas, banca.sala);
        corpo.push(el('div', { class: 'ptcc-bcard__linha' + (sala ? '' : ' ptcc-bcard__linha--falta') }, [soIcone('fa-door-open'),
          el('span', { class: 'visually-hidden', text: 'Sala: ' }), el('span', { text: sala || 'Sem sala' })]));
        if (!pendente) corpo.push(el('div', { class: 'ptcc-bcard__acoes' }, [
          acao('fa-user-pen', 'Sala, avaliadores e horário da banca de ' + proj.titulo, function () { abrirBanca(banca); }),
          acao('fa-trash', 'Desmarcar banca de ' + proj.titulo, function () { excluirBanca(banca, proj.titulo); }, true)]));
      } else {
        corpo.push(el('div', { class: 'ptcc-bcard__linha' }, [soIcone('fa-user-graduate'), el('span', { text: nomesDosAlunos(proj) || 'Sem alunos vinculados' })]));
        corpo.push(el('div', { class: 'ptcc-bcard__acoes' }, [
          el('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary rounded-pill', 'data-banca-para': proj.id,
            'aria-label': 'Marcar banca de ' + proj.titulo, onclick: function () { abrirBanca(null, proj.id); } }, [icone('fa-calendar-plus'), 'Marcar'])]));
      }
      var podeArrastar = !pendente && !salvandoBanca;
      var card = el('article', { class: 'ptcc-bcard' + (pendente ? ' ptcc-bcard--salvando' : ''), draggable: podeArrastar ? 'true' : 'false',
        'data-projeto': proj.id, title: proj.titulo }, corpo);
      card.addEventListener('dragstart', function (e) {
        if (!podeArrastar) { e.preventDefault(); return; }
        arrastando = proj.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', proj.id);
        // Mexer no DOM dentro do dragstart cancela o arrasto no Chrome: fica para o próximo ciclo.
        setTimeout(function () { if (arrastando !== proj.id) return; card.classList.add('ptcc-bcard--arrastando'); marcarSlots(proj.id); }, 0);
      });
      card.addEventListener('dragend', function () { card.classList.remove('ptcc-bcard--arrastando'); limparSlots(); });
      return card;
    }

    function celulaSlot(data, slot) {
      var aqui = dados.bancas.filter(function (b) { return b.data === data && slotDaBanca(b) === slot; });
      var td = el('td', { class: 'ptcc-slot', 'data-data': data, 'data-slot': String(slot), 'aria-label': dataCurta(data) + ', ' + rotuloSlot(slot) },
        (aqui.length > 1 ? [el('div', { class: 'ptcc-slot__paralelo', text: aqui.length + ' em paralelo' })] : []).concat(aqui.map(function (b) {
          return cartaoBanca(projetoPorId(b.projeto) || { id: b.projeto, titulo: '—', orientador: null, alunos: [] }, b);
        })));
      td.addEventListener('dragover', function (e) {
        if (!arrastando || td.classList.contains('ptcc-slot--conflito')) return;   // sem preventDefault o navegador não deixa soltar
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        td.classList.add('ptcc-slot--sobre');
      });
      td.addEventListener('dragleave', function (e) { if (!td.contains(e.relatedTarget)) td.classList.remove('ptcc-slot--sobre'); });
      td.addEventListener('drop', function (e) {
        e.preventDefault();
        var projId = arrastando;
        limparSlots();
        if (projId) alocar(projId, data, slot);
      });
      return td;
    }

    // Semanas do período de bancas. Toda semana tem as mesmas colunas (os dias da semana
    // escolhidos); o dia que cai antes do início ou depois do fim aparece desativado.
    function semanasDeBanca() {
      var inicio = deData(per.bancas_inicio), fim = deData(per.bancas_fim);
      var segunda = new Date(inicio);
      segunda.setDate(segunda.getDate() - (diaIso(segunda) - 1));
      var colunas = per.bancas_dias.slice().sort(function (a, b) { return a - b; });
      var semanas = [];
      for (; segunda <= fim; segunda.setDate(segunda.getDate() + 7)) {
        var dias = colunas.map(function (n) {
          var d = new Date(segunda);
          d.setDate(d.getDate() + n - 1);
          return { data: paraData(d), fora: d < inicio || d > fim };
        });
        if (dias.some(function (d) { return !d.fora; })) semanas.push(dias);
      }
      return semanas;
    }

    function calendarioDaSemana(dias, indice) {
      var hoje = paraData(new Date());
      var validos = dias.filter(function (d) { return !d.fora; });
      var naSemana = dados.bancas.filter(function (b) { return validos.some(function (d) { return d.data === b.data; }); }).length;
      var cab = [el('th', { class: 'ptcc-cal__canto', colspan: '2' }, [el('span', { class: 'visually-hidden', text: 'Turno e horário' })])].concat(dias.map(function (d) {
        var dt = deData(d.data);
        return el('th', { scope: 'col', class: 'ptcc-cal__dia' + (d.fora ? ' ptcc-cal__dia--fora' : '') + (d.data === hoje ? ' ptcc-cal__dia--hoje' : '') }, [
          el('span', { class: 'ptcc-cal__semana', text: SEMANA[diaIso(dt) - 1].curto }),
          el('span', { class: 'ptcc-cal__data', text: dois(dt.getDate()) + '/' + dois(dt.getMonth() + 1) }),
          d.fora ? el('span', { class: 'visually-hidden', text: ' (fora do período)' }) : null]);
      }));
      var linhas = SLOTS.map(function (s, i) {
        var turno = TURNOS[s.turno];
        var celulas = [];
        if (s.ordem === 1) celulas.push(el('th', { scope: 'rowgroup', rowspan: '2', class: 'ptcc-cal__turno' }, [soIcone(turno.icone), el('span', { text: turno.rotulo })]));
        celulas.push(el('th', { scope: 'row', class: 'ptcc-cal__ordem' }, [s.ordem + 'º', el('span', { class: 'visually-hidden', text: ' horário' })]));
        dias.forEach(function (d) { celulas.push(d.fora ? el('td', { class: 'ptcc-slot ptcc-slot--fora' }) : celulaSlot(d.data, i)); });
        return el('tr', { class: s.ordem === 1 ? 'ptcc-cal__turno-inicio' : false }, celulas);
      });
      return el('section', { class: 'ptcc-semana' }, [
        el('h3', { class: 'ptcc-semana__titulo' }, [
          el('span', { text: 'Semana de ' + dataCurta(validos[0].data) + (validos.length > 1 ? ' a ' + dataCurta(validos[validos.length - 1].data) : '') }),
          el('span', { class: 'ptcc-semana__qtd', text: plural(naSemana, 'banca', 'bancas') })]),
        el('div', { class: 'ptcc-semana__rolagem', 'data-rolagem': 'semana-' + indice }, [
          el('table', { class: 'ptcc-cal', style: '--ptcc-dias:' + dias.length }, [
            el('colgroup', {}, [el('col', { class: 'ptcc-cal__col-turno' }), el('col', { class: 'ptcc-cal__col-ordem' })]),
            el('thead', {}, [el('tr', {}, cab)]), el('tbody', {}, linhas)])])
      ]);
    }

    // Projetos ainda sem banca. Soltar aqui uma banca do calendário desmarca.
    function bandejaDeProjetos() {
      var semBanca = projetosSemBanca();
      var recado = recadoBancas
        ? el('span', { class: 'ptcc-bandeja__recado' + (recadoBancas.erro ? ' ptcc-bandeja__recado--erro' : ''), role: recadoBancas.erro ? 'alert' : 'status', text: recadoBancas.texto })
        : null;
      var conteudo = semBanca.length ? semBanca.map(function (p) { return cartaoBanca(p, null); })
        : [el('p', { class: 'ptcc-sub mb-0', text: dados.projetos.length
          ? 'Todos os projetos têm banca. Para desmarcar, arraste a banca do calendário para cá.'
          : 'Crie os grupos para marcar as bancas.' })];
      var bandeja = el('section', { class: 'ptcc-bandeja', 'data-bandeja': true }, [
        el('div', { class: 'ptcc-bandeja__topo' }, [
          el('h3', { class: 'ptcc-card__titulo', text: 'Projetos sem banca (' + semBanca.length + ')' }),
          el('span', { class: 'ptcc-sub', text: 'Arraste para um horário do calendário.' }),
          recado]),
        el('div', { class: 'ptcc-bandeja__lista' }, conteudo)
      ]);
      bandeja.addEventListener('dragover', function (e) {
        if (!arrastando || !bancaDoProjeto(arrastando)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        bandeja.classList.add('ptcc-bandeja--sobre');
      });
      bandeja.addEventListener('dragleave', function (e) { if (!bandeja.contains(e.relatedTarget)) bandeja.classList.remove('ptcc-bandeja--sobre'); });
      bandeja.addEventListener('drop', function (e) {
        e.preventDefault();
        var banca = arrastando && bancaDoProjeto(arrastando);
        var proj = arrastando && projetoPorId(arrastando);
        limparSlots();
        if (banca && banca.id && proj) excluirBanca(banca, proj.titulo);
      });
      return bandeja;
    }

    function secaoBancas() {
      var descricao = 'Cada dia tem manhã, tarde e noite, com dois horários por turno. Bancas no mesmo horário acontecem em paralelo, ' +
        'cada uma em sua sala, e um professor não entra em duas delas: o orientador conta como presente na banca do próprio projeto.';
      if (!per.bancas_inicio || editandoPeriodoBancas) return [topo('Bancas', descricao), formPeriodoBancas()];

      var nomesDias = SEMANA.filter(function (d) { return per.bancas_dias.indexOf(d.n) >= 0; }).map(function (d) { return d.longo; });
      var resumo = el('div', { class: 'ptcc-entrega__resumo', 'data-bancas-resumo': true }, [
        el('div', {}, [
          el('div', { class: 'ptcc-linha__titulo', text: 'De ' + diaMes(per.bancas_inicio) + ' a ' + diaMes(per.bancas_fim) }),
          el('div', { class: 'ptcc-sub', text: 'Às ' + (nomesDias.length > 1 ? nomesDias.slice(0, -1).join(', ') + ' e ' + nomesDias[nomesDias.length - 1] : nomesDias[0]) +
            ', ' + plural(datasDeBanca(per).length, 'dia', 'dias') + ' no total' })]),
        el('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary rounded-pill', 'data-bancas-alterar': true,
          onclick: function () { editandoPeriodoBancas = true; desenhar(); } }, [icone('fa-pen'), 'Alterar período'])
      ]);
      var marcar = el('button', { type: 'button', class: 'btn btn-ptcc', 'data-banca-nova': true, onclick: function () { abrirBanca(null); } },
        [icone('fa-calendar-plus'), 'Marcar banca']);

      var cronograma = formularios.bancas
        ? el('a', { class: 'btn btn-outline-secondary rounded-pill', href: formularios.bancas, target: '_blank', rel: 'noopener', 'data-pagina-bancas': true },
          [icone('fa-arrow-up-right-from-square'), 'Cronograma público'])
        : null;

      return [
        topo('Bancas', descricao, [cronograma, marcar]),
        cartao('Período das bancas', null, [resumo, progresso(dados.bancas.length, dados.projetos.length, 'Projetos com banca marcada')]),
        el('div', { class: 'ptcc-quadro' }, [bandejaDeProjetos()].concat(semanasDeBanca().map(calendarioDaSemana)))
      ];
    }

    // ----- entregas dos alunos: abrir, fechar, prazo e o que chegou -----
    function celulaEntrega(projeto, tipo) {
      var envios = projeto.entregas.filter(function (x) { return x.tipo === tipo; });
      if (!envios.length) return chip('off', 'Não enviou');
      var ultimo = envios[0];
      return el('div', {}, [
        el('a', { href: window.aulasApi.urlPdf(ultimo.arquivo, 'paineltcc_pdf'), target: '_blank', rel: 'noopener' }, [icone('fa-file-pdf'), 'Abrir o PDF']),
        el('span', { class: 'ptcc-sub', text: diaHora(ultimo.enviado_em) + ', por ' + ultimo.enviado_por + (envios.length > 1 ? ' (' + envios.length + ' versões)' : '') })
      ]);
    }

    function secaoEntregas() {
      var recado = el('span', { class: 'small', role: 'status' });
      var cartoes = ENTREGAS.map(function (e) {
        var idAberta = 'ptcc-' + periodo + '-' + e.tipo + '-aberta';
        var idPrazo = 'ptcc-' + periodo + '-' + e.tipo + '-prazo';
        var estado = estadoEntrega(e);
        return cartao(e.rotulo, [chip(estado.tipo, estado.texto, estado.icone)], [
          el('div', { class: 'form-check form-switch mb-3' }, [
            el('input', { class: 'form-check-input', type: 'checkbox', role: 'switch', id: idAberta, 'data-entrega-aberta': e.tipo, checked: !!per[e.tipo + '_aberta'] }),
            el('label', { class: 'form-check-label', for: idAberta, text: 'Aberta para envio' })]),
          el('div', { class: 'mb-3' }, [
            el('label', { class: 'form-label', for: idPrazo, text: 'Prazo (opcional)' }),
            el('input', { class: 'form-control', type: 'datetime-local', id: idPrazo, 'data-entrega-prazo': e.tipo, value: paraCampoData(per[e.tipo + '_prazo']) })]),
          progresso(entregaram(e.tipo), dados.projetos.length, 'Projetos que enviaram'),
          formularios[e.tipo] ? el('p', { class: 'small mt-3 mb-0' }, [
            el('a', { href: formularios[e.tipo], target: '_blank', rel: 'noopener' }, [icone('fa-arrow-up-right-from-square'), 'Abrir o formulário do aluno'])]) : null
        ]);
      });

      var salvar = el('button', { type: 'button', class: 'btn btn-ptcc', 'data-entregas-salvar': true, text: 'Salvar entregas' });
      salvar.addEventListener('click', async function () {
        var args = { p_periodo: periodo };
        ENTREGAS.forEach(function (e) {
          var prazo = raiz.querySelector('[data-entrega-prazo=' + e.tipo + ']').value;
          args['p_' + e.tipo + '_aberta'] = raiz.querySelector('[data-entrega-aberta=' + e.tipo + ']').checked;
          args['p_' + e.tipo + '_prazo'] = prazo ? new Date(prazo).toISOString() : null;
        });
        salvar.disabled = true;
        var msg = await gravar('paineltcc_periodo_salvar', args);
        if (msg) { salvar.disabled = false; recado.className = 'small text-danger'; recado.textContent = msg; }
        else { avisoEntregas = 'Entregas salvas.'; desenhar(); }
      });
      if (avisoEntregas) { recado.className = 'small text-success'; recado.textContent = avisoEntregas; avisoEntregas = ''; }

      var recebidos = dados.projetos.length
        ? el('div', { class: 'table-responsive' }, [el('table', { class: 'table align-middle ptcc-table' }, [
          el('thead', {}, [el('tr', {}, ['Projeto', 'Parcial', 'Final'].map(function (c) { return el('th', { scope: 'col', text: c }); }))]),
          el('tbody', {}, dados.projetos.map(function (p) {
            return el('tr', {}, [
              el('th', { scope: 'row', class: 'fw-semibold' }, [p.titulo, el('span', { class: 'ptcc-sub', text: nomesDosAlunos(p) || 'Sem alunos vinculados' })]),
              el('td', {}, [celulaEntrega(p, 'parcial')]),
              el('td', {}, [celulaEntrega(p, 'final')])]);
          }))])])
        : vazio('fa-file-arrow-up', 'Crie os grupos para receber as entregas.', botaoIr('Ir para projetos', 'projetos'));

      return [
        topo('Entregas', 'Os alunos só veem o formulário com a entrega aberta. Sem prazo, ela fica aberta até você fechar. Cada envio vira uma versão nova, e vale a mais recente.'),
        el('div', { class: 'ptcc-grade' }, cartoes),
        el('div', { class: 'ptcc-salvar mb-4' }, [salvar, recado]),
        cartao('Recebidos por projeto', null, [recebidos], true)
      ];
    }

    // ----- montagem -----
    function navegacao() {
      var semOrientador = dados.projetos.filter(function (p) { return !p.orientador; }).length;
      var contas = {
        alunos: { texto: String(dados.alunos.length) },
        projetos: { texto: String(dados.projetos.length) },
        professores: { texto: String(dados.professores.length) },
        salas: { texto: String(dados.salas.length) },
        orientacao: semOrientador ? { texto: String(semOrientador), alerta: true, titulo: plural(semOrientador, 'projeto', 'projetos') + ' sem orientador' } : null,
        bancas: { texto: dados.bancas.length + '/' + dados.projetos.length, titulo: 'Bancas marcadas de ' + plural(dados.projetos.length, 'projeto', 'projetos') }
      };
      return el('nav', { class: 'ptcc-nav', 'aria-label': 'Seções do painel' }, SECOES.map(function (s) {
        if (s.grupo) return el('span', { class: 'ptcc-nav__grupo', text: s.grupo });
        var conta = contas[s.id];
        return el('button', { type: 'button', class: 'ptcc-nav__item', 'data-secao': s.id, 'aria-current': s.id === secao ? 'page' : false,
          onclick: function () { ir(s.id); } }, [
          soIcone(s.icone), el('span', { text: s.rotulo }),
          conta ? el('span', { class: 'ptcc-nav__conta' + (conta.alerta ? ' ptcc-nav__conta--alerta' : ''), title: conta.titulo || false, text: conta.texto }) : null
        ]);
      }));
    }

    function desenhar() {
      var vistas = {
        visao: visaoGeral,
        alunos: function () { return secaoLista('alunos'); },
        projetos: function () { return secaoLista('projetos'); },
        professores: function () { return secaoLista('professores'); },
        salas: function () { return secaoLista('salas'); },
        orientacao: secaoOrientacao,
        bancas: secaoBancas,
        entregas: secaoEntregas
      };
      arrastando = null;
      var rolagens = Array.prototype.map.call(raiz.querySelectorAll('[data-rolagem]'), function (n) { return [n.getAttribute('data-rolagem'), n.scrollLeft]; });
      raiz.replaceChildren(el('div', { class: 'ptcc-layout' }, [
        navegacao(),
        el('div', { class: 'ptcc-vista', 'data-vista': secao }, vistas[secao]())
      ]));
      rolagens.forEach(function (r) {
        var n = raiz.querySelector('[data-rolagem="' + r[0] + '"]');
        if (n) n.scrollLeft = r[1];
      });
      // No celular a navegação rola na horizontal: a seção aberta fica no meio da faixa.
      var nav = raiz.querySelector('.ptcc-nav');
      var atual = nav.querySelector('[aria-current]');
      if (nav.scrollWidth > nav.clientWidth) {
        nav.scrollLeft += atual.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - atual.offsetWidth) / 2;
      }
    }

    return { carregar: carregar, limpar: function () { dados = null; raiz.replaceChildren(); } };
  }

  // ---------- cartão de um período na página de entrada ----------
  function montarResumo(cartao) {
    var periodo = cartao.getAttribute('data-periodo');
    var alvo = cartao.querySelector('[data-resumo]');

    async function carregar() {
      alvo.replaceChildren(el('div', { class: 'ptcc-periodo__recado', text: 'Carregando…' }));
      var r = await autenticado('paineltcc_dados', { p_periodo: periodo });
      if (!r.ok) {
        if (r.sessao === false) return;
        alvo.replaceChildren(el('div', { class: 'ptcc-periodo__recado', role: 'alert', text: r.erro }));
        return;
      }
      var numeros = [['Alunos', r.alunos.length], ['Projetos', r.projetos.length], ['Professores', r.professores.length], ['Bancas marcadas', r.bancas.length]];
      alvo.replaceChildren.apply(alvo, numeros.map(function (x) {
        return el('div', { class: 'ptcc-periodo__num' }, [el('dt', { text: x[0] }), el('dd', { text: String(x[1]) })]);
      }));
    }

    return { carregar: carregar, limpar: function () { alvo.replaceChildren(); } };
  }

  // ---------- login e troca entre as duas telas ----------
  function iniciar() {
    var login = document.getElementById('painel-login');
    var conteudo = document.getElementById('painel-conteudo');
    var form = document.getElementById('painel-login-form');
    var erro = document.getElementById('painel-login-erro');
    var sair = document.getElementById('painel-sair');
    var entrar = form.querySelector('button[type=submit]');
    var campoUsuario = document.getElementById('painel-usuario');
    var campoSenha = document.getElementById('painel-senha');
    var blocos = Array.prototype.map.call(document.querySelectorAll('.painel-periodo[data-periodo]'), montarPainel)
      .concat(Array.prototype.map.call(document.querySelectorAll('.ptcc-periodo[data-periodo]'), montarResumo));

    function mostrar() {
      var dentro = !!token();
      login.hidden = dentro;
      conteudo.hidden = !dentro;
      sair.hidden = !dentro;
      if (dentro) blocos.forEach(function (b) { b.carregar(); });
      else { blocos.forEach(function (b) { b.limpar(); }); campoUsuario.focus(); }
    }

    aoPerderSessao = function () {
      if (modal) modal.bs.hide();
      erro.textContent = 'Sessão expirada. Entre de novo.';
      erro.hidden = false;
      mostrar();
    };

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (entrar.disabled) return;
      entrar.disabled = true;
      var r = await chamar('paineltcc_login', { p_usuario: campoUsuario.value.trim(), p_senha: campoSenha.value });
      entrar.disabled = false;
      if (r.ok) {
        sessionStorage.setItem(CHAVE_TOKEN, r.token);
        erro.hidden = true;
        form.reset();
        mostrar();
      } else {
        erro.textContent = r.erro || 'Usuário ou senha incorretos.';
        erro.hidden = false;
        campoSenha.select();
      }
    });

    sair.addEventListener('click', function () {
      var t = token();
      sessionStorage.removeItem(CHAVE_TOKEN);
      if (t) chamar('paineltcc_sair', { p_token: t });
      erro.hidden = true;
      mostrar();
    });

    mostrar();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
