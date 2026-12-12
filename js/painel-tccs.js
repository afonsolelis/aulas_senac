/* Painel de TCCs: login e, por período, cadastros (alunos, projetos, professores orientadores),
 * painel de controle (orientação e bancas) e abertura das entregas dos alunos.
 *
 * Fala com o PostgREST do Senac pelas RPCs paineltcc_* (postgrest/paineltcc.sql), usando
 * js/api_aulas.js. A senha não fica aqui: paineltcc_login a confere no banco e devolve um
 * token de sessão de 12 h, guardado no sessionStorage. Cada .painel-periodo[data-periodo]
 * da página vira um bloco de cadastros daquele período. */
(function () {
  'use strict';

  var CHAVE_TOKEN = 'painel-tccs-token';

  var TIPOS = {
    alunos: { rotulo: 'Alunos', um: 'aluno', api: 'aluno', botao: 'Cadastrar aluno', icone: 'fa-user-graduate', vazio: 'Nenhum aluno cadastrado.' },
    projetos: { rotulo: 'Projetos', um: 'projeto', api: 'projeto', botao: 'Cadastrar projeto', icone: 'fa-diagram-project', vazio: 'Nenhum projeto cadastrado.' },
    professores: { rotulo: 'Professores orientadores', um: 'professor orientador', api: 'professor', botao: 'Cadastrar professor orientador', icone: 'fa-chalkboard-user', vazio: 'Nenhum professor orientador cadastrado.' }
  };
  var ORDEM = ['alunos', 'projetos', 'professores'];
  var ENTREGAS = [{ tipo: 'parcial', rotulo: 'Entrega parcial', curto: 'Parcial' }, { tipo: 'final', rotulo: 'Entrega final', curto: 'Final' }];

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
  function dois(n) { return String(n).padStart(2, '0'); }
  function diaHora(iso) {
    var d = new Date(iso);
    return dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + ' ' + dois(d.getHours()) + ':' + dois(d.getMinutes());
  }
  // ISO do banco <-> valor de <input type="datetime-local">, no fuso do navegador.
  function paraCampoData(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate()) + 'T' + dois(d.getHours()) + ':' + dois(d.getMinutes());
  }
  function minutos(hhmm) { var p = hhmm.split(':'); return Number(p[0]) * 60 + Number(p[1]); }
  function hhmm(min) { return dois(Math.floor(min / 60) % 24) + ':' + dois(min % 60); }

  // Datas de banca: 'AAAA-MM-DD' do banco, tratadas no fuso local para não escorregar um dia.
  var SEMANA = [{ n: 1, curto: 'seg', longo: 'segundas' }, { n: 2, curto: 'ter', longo: 'terças' }, { n: 3, curto: 'qua', longo: 'quartas' },
    { n: 4, curto: 'qui', longo: 'quintas' }, { n: 5, curto: 'sex', longo: 'sextas' }, { n: 6, curto: 'sáb', longo: 'sábados' }, { n: 7, curto: 'dom', longo: 'domingos' }];
  function deData(aaaammdd) { var p = aaaammdd.split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); }
  function paraData(d) { return d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate()); }
  function diaIso(d) { return ((d.getDay() + 6) % 7) + 1; }
  function dataCurta(aaaammdd) { var d = deData(aaaammdd); return SEMANA[diaIso(d) - 1].curto + ' ' + dois(d.getDate()) + '/' + dois(d.getMonth() + 1); }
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
    var salvar = el('button', { type: 'submit', class: 'btn btn-dark', text: 'Salvar' });
    var form = el('form', { novalidate: true }, [
      el('div', { class: 'modal-header' }, [titulo,
        el('button', { type: 'button', class: 'btn-close', 'data-bs-dismiss': 'modal', 'aria-label': 'Fechar' })]),
      corpo,
      el('div', { class: 'modal-footer' }, [erro,
        el('button', { type: 'button', class: 'btn btn-outline-secondary', 'data-bs-dismiss': 'modal', text: 'Cancelar' }),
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

  // ---------- cadastros de um período ----------
  function montar(raiz) {
    var periodo = raiz.getAttribute('data-periodo');
    var dados = null;
    var per = null;
    var maxAlunos = 3;
    var aba = 'alunos';
    var abaControle = 'orientacao';
    var editandoPeriodoBancas = false;
    var formularios = { parcial: raiz.getAttribute('data-form-parcial'), final: raiz.getAttribute('data-form-final') };

    async function carregar() {
      if (!dados) raiz.replaceChildren(el('p', { class: 'text-muted small mb-0', text: 'Carregando…' }));
      var r = await autenticado('paineltcc_dados', { p_periodo: periodo });
      if (!r.ok) {
        if (r.sessao === false) return;
        raiz.replaceChildren(
          el('p', { class: 'text-danger small', role: 'alert', text: r.erro }),
          el('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', text: 'Tentar de novo', onclick: carregar }));
        return;
      }
      dados = { alunos: r.alunos, projetos: r.projetos, professores: r.professores, bancas: r.bancas };
      per = r.periodo;
      maxAlunos = per.max_alunos;
      desenhar();
    }

    // Grava, recarrega do banco e devolve a mensagem de erro (ou null).
    async function gravar(fn, args, abaDepois) {
      var r = await autenticado(fn, args);
      if (!r.ok) return r.erro || 'Não foi possível salvar.';
      if (abaDepois) aba = abaDepois;
      await carregar();
      return null;
    }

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
    function projetoPorId(id) { return dados.projetos.filter(function (p) { return p.id === id; })[0]; }
    function bancaDoProjeto(id) { return dados.bancas.filter(function (b) { return b.projeto === id; })[0]; }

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
        }, tipo);
      };
      m.bs.show();
    }

    function abrirProjeto(item) {
      var m = garantirModal();
      m.titulo.textContent = (item ? 'Editar ' : 'Cadastrar ') + 'projeto';
      m.erro.hidden = true;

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
        campoTexto('ptcc-titulo', 'Título do projeto', item && item.titulo, 'text', true, 300),
        el('fieldset', { class: 'mb-3' }, [
          el('legend', { class: 'form-label fs-6', text: 'Alunos (até ' + maxAlunos + ')' })
        ].concat(caixas.length ? caixas : [el('p', { class: 'small text-muted mb-0', text: 'Cadastre os alunos antes para vinculá-los ao projeto.' })])),
        el('div', { class: 'mb-1' }, [
          el('label', { class: 'form-label', for: 'ptcc-orientador', text: 'Professor orientador' }), select,
          dados.professores.length ? null : el('p', { class: 'small text-muted mt-1 mb-0', text: 'Nenhum professor orientador cadastrado ainda.' })
        ])
      );
      m.aoSalvar = function () {
        var titulo = m.corpo.querySelector('#ptcc-titulo').value.trim();
        var alunos = Array.prototype.map.call(m.corpo.querySelectorAll('.form-check-input:checked'), function (c) { return c.value; });
        if (!titulo) return 'Informe o título do projeto.';
        if (alunos.length > maxAlunos) return 'Um projeto tem no máximo ' + maxAlunos + ' alunos.';
        return gravar('paineltcc_projeto_salvar', {
          p_periodo: periodo, p_id: item ? item.id : null, p_titulo: titulo, p_alunos: alunos, p_orientador: select.value || null
        }, 'projetos');
      };
      m.bs.show();
    }

    function abrir(tipo, item) { if (tipo === 'projetos') abrirProjeto(item); else abrirPessoa(tipo, item); }

    async function excluir(tipo, item) {
      var pergunta = 'Excluir ' + TIPOS[tipo].um + ' "' + (item.nome || item.titulo) + '"?';
      var ligados = tipo === 'alunos' ? dados.projetos.filter(function (p) { return p.alunos.indexOf(item.id) >= 0; })
        : tipo === 'professores' ? dados.projetos.filter(function (p) { return p.orientador === item.id; }) : [];
      if (ligados.length) pergunta += '\n\nEle também sai de ' + ligados.length + (ligados.length === 1 ? ' projeto.' : ' projetos.');
      if (tipo === 'projetos' && (item.entregas.length || bancaDoProjeto(item.id))) {
        pergunta += '\n\nA banca e as entregas deste projeto também são apagadas.';
      }
      if (!window.confirm(pergunta)) return;
      var msg = await gravar('paineltcc_remover', { p_tipo: TIPOS[tipo].api, p_id: item.id });
      if (msg) window.alert(msg);
    }

    // ----- listas -----
    function colunas(tipo) {
      if (tipo === 'alunos') return ['Nome', 'E-mail', 'Projeto'];
      if (tipo === 'projetos') return ['Título', 'Alunos', 'Orientador', 'Entregas'];
      return ['Nome', 'E-mail', 'Projetos'];
    }
    function celulas(tipo, item) {
      if (tipo === 'alunos') {
        var p = projetoDoAluno(item.id);
        return [item.nome, item.email || '—', p ? p.titulo : '—'];
      }
      if (tipo === 'projetos') {
        return [item.titulo, nomesDosAlunos(item) || '—', nomeDe(dados.professores, item.orientador) || '—', entregasDoProjeto(item)];
      }
      var n = dados.projetos.filter(function (p) { return p.orientador === item.id; }).length;
      return [item.nome, item.email || '—', String(n)];
    }

    function tabela(tipo) {
      var itens = dados[tipo];
      if (!itens.length) return el('p', { class: 'text-muted small mb-0 py-3', text: TIPOS[tipo].vazio });
      var cab = colunas(tipo).map(function (c) { return el('th', { scope: 'col', text: c }); });
      cab.push(el('th', { scope: 'col', class: 'text-end', text: 'Ações' }));
      var linhas = itens.map(function (item) {
        var tds = celulas(tipo, item).map(function (t, i) {
          if (typeof t !== 'string') return el('td', {}, [t]);
          return el(i === 0 ? 'th' : 'td', i === 0 ? { scope: 'row', class: 'fw-semibold', text: t } : { text: t });
        });
        var rotulo = item.nome || item.titulo;
        tds.push(el('td', { class: 'text-end text-nowrap' }, [
          el('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary me-1', 'aria-label': 'Editar ' + rotulo, onclick: function () { abrir(tipo, item); } }, [icone('fa-pen'), 'Editar']),
          el('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', 'aria-label': 'Excluir ' + rotulo, onclick: function () { excluir(tipo, item); } }, [icone('fa-trash'), 'Excluir'])
        ]));
        return el('tr', {}, tds);
      });
      return el('div', { class: 'table-responsive' }, [
        el('table', { class: 'table table-hover align-middle mb-0' }, [
          el('thead', {}, [el('tr', {}, cab)]), el('tbody', {}, linhas)])
      ]);
    }

    // ----- painel de controle: orientação -----
    function tabelaOrientacao() {
      if (!dados.projetos.length) return el('p', { class: 'text-muted small mb-0 py-3', text: 'Cadastre os projetos para definir os orientadores.' });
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
          el('td', { text: nomesDosAlunos(proj) || '—' }),
          el('td', { style: 'min-width: 240px;' }, [select])
        ]);
      });
      return el('div', { class: 'table-responsive' }, [
        el('table', { class: 'table align-middle mb-0' }, [
          el('thead', {}, [el('tr', {}, ['Projeto', 'Alunos', 'Orientador'].map(function (c) { return el('th', { scope: 'col', text: c }); }))]),
          el('tbody', {}, linhas)])
      ]);
    }

    // ----- painel de controle: bancas -----
    function abrirBanca(item) {
      var m = garantirModal();
      m.titulo.textContent = item ? 'Editar banca' : 'Marcar banca';
      m.erro.hidden = true;

      var livres = dados.projetos.filter(function (p) { return !bancaDoProjeto(p.id) || (item && item.projeto === p.id); });
      var selProjeto = el('select', { class: 'form-select', id: 'ptcc-banca-projeto', required: true },
        [el('option', { value: '', text: livres.length ? 'Escolha o projeto' : 'Todos os projetos já têm banca' })].concat(livres.map(function (p) {
          return el('option', { value: p.id, text: p.titulo, selected: !!item && item.projeto === p.id });
        })));

      // Sugestão para banca nova: logo depois da última marcada, com a mesma duração.
      var datas = datasDeBanca(per);
      var ultima = dados.bancas[dados.bancas.length - 1];
      var sug = item || (ultima
        ? { data: ultima.data, inicio: ultima.fim, fim: hhmm(2 * minutos(ultima.fim) - minutos(ultima.inicio)) }
        : { data: datas[0], inicio: '', fim: '' });
      if (!item && ultima && minutos(sug.fim) <= minutos(sug.inicio)) sug = { data: ultima.data, inicio: '', fim: '' };
      var selData = el('select', { class: 'form-select', id: 'ptcc-banca-data', required: true }, datas.map(function (d) {
        return el('option', { value: d, text: dataCurta(d), selected: d === sug.data });
      }));

      var avaliadores = el('div', {});
      function desenharAvaliadores() {
        var proj = projetoPorId(selProjeto.value);
        var marcados = Array.prototype.map.call(avaliadores.querySelectorAll('input:checked'), function (c) { return c.value; });
        if (!avaliadores.childNodes.length && item) marcados = item.professores;
        avaliadores.replaceChildren.apply(avaliadores, dados.professores.length ? dados.professores.map(function (pr) {
          var orienta = !!proj && proj.orientador === pr.id;
          var id = 'ptcc-av-' + pr.id;
          return el('div', { class: 'form-check' }, [
            el('input', { class: 'form-check-input', type: 'checkbox', id: id, value: pr.id, checked: !orienta && marcados.indexOf(pr.id) >= 0, disabled: orienta }),
            el('label', { class: 'form-check-label', for: id, text: pr.nome + (orienta ? ' (orientador do projeto)' : '') })
          ]);
        }) : [el('p', { class: 'small text-muted mb-0', text: 'Cadastre os professores antes para montar a banca.' })]);
      }
      selProjeto.addEventListener('change', desenharAvaliadores);
      desenharAvaliadores();

      m.corpo.replaceChildren(
        el('div', { class: 'mb-3' }, [el('label', { class: 'form-label', for: 'ptcc-banca-projeto', text: 'Projeto' }), selProjeto]),
        el('div', { class: 'row g-3 mb-3' }, [
          el('div', { class: 'col-4' }, [
            el('label', { class: 'form-label', for: 'ptcc-banca-data', text: 'Data' }), selData]),
          el('div', { class: 'col-4' }, [
            el('label', { class: 'form-label', for: 'ptcc-banca-inicio', text: 'Início' }),
            el('input', { class: 'form-control', id: 'ptcc-banca-inicio', type: 'time', value: sug.inicio, required: true })]),
          el('div', { class: 'col-4' }, [
            el('label', { class: 'form-label', for: 'ptcc-banca-fim', text: 'Fim' }),
            el('input', { class: 'form-control', id: 'ptcc-banca-fim', type: 'time', value: sug.fim, required: true })])
        ]),
        el('fieldset', { class: 'mb-1' }, [el('legend', { class: 'form-label fs-6', text: 'Professores avaliadores' }), avaliadores])
      );
      m.aoSalvar = function () {
        var inicio = m.corpo.querySelector('#ptcc-banca-inicio').value;
        var fim = m.corpo.querySelector('#ptcc-banca-fim').value;
        if (!selProjeto.value) return 'Escolha o projeto.';
        if (!selData.value) return 'Escolha a data.';
        if (!inicio || !fim) return 'Informe o início e o fim.';
        if (minutos(fim) <= minutos(inicio)) return 'O horário de fim precisa ser depois do início.';
        return gravar('paineltcc_banca_salvar', {
          p_periodo: periodo, p_id: item ? item.id : null, p_projeto: selProjeto.value, p_data: selData.value, p_inicio: inicio, p_fim: fim,
          p_professores: Array.prototype.map.call(avaliadores.querySelectorAll('input:checked'), function (c) { return c.value; })
        });
      };
      m.bs.show();
    }

    async function excluirBanca(banca, titulo) {
      if (!window.confirm('Desmarcar a banca de "' + titulo + '"?')) return;
      var msg = await gravar('paineltcc_remover', { p_tipo: 'banca', p_id: banca.id });
      if (msg) window.alert(msg);
    }

    // Primeiro passo da aba: quando as bancas começam, quando terminam e em que dias da semana.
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
      var salvar = el('button', { type: 'button', class: 'btn btn-dark btn-sm rounded-pill', 'data-bancas-salvar': true, text: 'Salvar período' });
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
      if (per.bancas_inicio) acoes.push(el('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm rounded-pill', text: 'Cancelar',
        onclick: function () { editandoPeriodoBancas = false; desenhar(); } }));
      return el('div', { class: 'border rounded p-3 bg-light' }, [
        el('h4', { class: 'h6 fw-bold', text: 'Período das bancas' }),
        el('p', { class: 'small text-muted', text: 'Informe quando as bancas começam, quando terminam e em que dias da semana acontecem. As bancas só podem ser marcadas nessas datas.' }),
        el('div', { class: 'row g-3 mb-3' }, [
          el('div', { class: 'col-sm-6 col-md-4' }, [el('label', { class: 'form-label', for: inicio.id, text: 'Começam em' }), inicio]),
          el('div', { class: 'col-sm-6 col-md-4' }, [el('label', { class: 'form-label', for: fim.id, text: 'Terminam em' }), fim])]),
        el('fieldset', { class: 'mb-3' }, [el('legend', { class: 'form-label fs-6', text: 'Dias da semana' }), dias]),
        el('div', { class: 'd-flex flex-wrap align-items-center gap-2' }, acoes.concat([erro]))
      ]);
    }

    function tabelaBancas() {
      if (!per.bancas_inicio || editandoPeriodoBancas) return formPeriodoBancas();
      var nomesDias = SEMANA.filter(function (d) { return per.bancas_dias.indexOf(d.n) >= 0; }).map(function (d) { return d.longo; });
      var resumo = el('p', { class: 'small mb-3', 'data-bancas-resumo': true }, [
        'Bancas de ' + diaMes(per.bancas_inicio) + ' a ' + diaMes(per.bancas_fim) + ', às ' +
          (nomesDias.length > 1 ? nomesDias.slice(0, -1).join(', ') + ' e ' + nomesDias[nomesDias.length - 1] : nomesDias[0]) +
          ' (' + datasDeBanca(per).length + ' dias). ',
        el('button', { type: 'button', class: 'btn btn-link btn-sm p-0 align-baseline', 'data-bancas-alterar': true, text: 'Alterar período',
          onclick: function () { editandoPeriodoBancas = true; desenhar(); } })
      ]);
      var topo = el('div', { class: 'd-flex flex-wrap align-items-center gap-2 mb-3' }, [
        el('button', { type: 'button', class: 'btn btn-dark btn-sm rounded-pill', 'data-banca-nova': true, onclick: function () { abrirBanca(null); } },
          [icone('fa-calendar-plus'), 'Marcar banca']),
        el('span', { class: 'small text-muted', text: dados.bancas.length + ' de ' + dados.projetos.length + (dados.projetos.length === 1 ? ' projeto' : ' projetos') + ' com banca marcada' })
      ]);
      if (!dados.bancas.length) return el('div', {}, [resumo, topo, el('p', { class: 'text-muted small mb-0', text: 'Nenhuma banca marcada.' })]);
      var linhas = dados.bancas.map(function (b) {
        var proj = projetoPorId(b.projeto) || { titulo: '—', orientador: null };
        var nomes = b.professores.map(function (id) { return nomeDe(dados.professores, id); }).filter(Boolean);
        nomes.sort(function (x, y) { return x.localeCompare(y, 'pt-BR'); });
        return el('tr', {}, [
          el('th', { scope: 'row', class: 'text-nowrap', text: dataCurta(b.data) }),
          el('td', { class: 'text-nowrap', text: b.inicio + ' às ' + b.fim }),
          el('td', { class: 'fw-semibold', text: proj.titulo }),
          el('td', { text: nomeDe(dados.professores, proj.orientador) || '—' }),
          el('td', { text: nomes.join(', ') || '—' }),
          el('td', { class: 'text-end text-nowrap' }, [
            el('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary me-1', 'aria-label': 'Editar banca de ' + proj.titulo, onclick: function () { abrirBanca(b); } }, [icone('fa-pen'), 'Editar']),
            el('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', 'aria-label': 'Desmarcar banca de ' + proj.titulo, onclick: function () { excluirBanca(b, proj.titulo); } }, [icone('fa-trash'), 'Desmarcar'])
          ])
        ]);
      });
      return el('div', {}, [resumo, topo, el('div', { class: 'table-responsive' }, [
        el('table', { class: 'table table-hover align-middle mb-0' }, [
          el('thead', {}, [el('tr', {}, ['Data', 'Horário', 'Projeto', 'Orientador', 'Avaliadores'].map(function (c) { return el('th', { scope: 'col', text: c }); })
            .concat([el('th', { scope: 'col', class: 'text-end', text: 'Ações' })]))]),
          el('tbody', {}, linhas)])
      ])]);
    }

    // ----- entregas dos alunos: abrir, fechar e prazo -----
    function blocoEntregas() {
      var recado = el('span', { class: 'small', role: 'status' });
      var linhas = ENTREGAS.map(function (e) {
        var idAberta = 'ptcc-' + periodo + '-' + e.tipo + '-aberta';
        var idPrazo = 'ptcc-' + periodo + '-' + e.tipo + '-prazo';
        var entregaram = dados.projetos.filter(function (p) { return p.entregas.some(function (x) { return x.tipo === e.tipo; }); }).length;
        return el('div', { class: 'row g-2 align-items-center mb-2' }, [
          el('div', { class: 'col-md-4' }, [el('div', { class: 'form-check form-switch mb-0' }, [
            el('input', { class: 'form-check-input', type: 'checkbox', role: 'switch', id: idAberta, 'data-entrega-aberta': e.tipo, checked: !!per[e.tipo + '_aberta'] }),
            el('label', { class: 'form-check-label', for: idAberta, text: e.rotulo + ' aberta' })])]),
          el('div', { class: 'col-md-4' }, [el('div', { class: 'input-group input-group-sm' }, [
            el('label', { class: 'input-group-text', for: idPrazo, text: 'Prazo' }),
            el('input', { class: 'form-control', type: 'datetime-local', id: idPrazo, 'data-entrega-prazo': e.tipo, value: paraCampoData(per[e.tipo + '_prazo']) })])]),
          el('div', { class: 'col-md-4 small text-muted' }, [
            entregaram + ' de ' + dados.projetos.length + ' entregaram',
            formularios[e.tipo] ? ' · ' : null,
            formularios[e.tipo] ? el('a', { href: formularios[e.tipo], target: '_blank', rel: 'noopener', text: 'abrir o formulário' }) : null])
        ]);
      });
      var salvar = el('button', { type: 'button', class: 'btn btn-dark btn-sm rounded-pill', 'data-entregas-salvar': true, text: 'Salvar entregas' });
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
      return el('div', {}, linhas.concat([
        el('p', { class: 'small text-muted', text: 'Sem prazo, a entrega fica aberta até você fechar. Os PDFs recebidos aparecem na lista de projetos.' }),
        el('div', { class: 'd-flex align-items-center gap-3' }, [salvar, recado])]));
    }
    var avisoEntregas = '';

    // ----- montagem -----
    function secao(titulo, filhos, primeira) {
      return el('section', { class: primeira ? '' : 'border-top mt-4 pt-4' },
        [el('h3', { class: 'h6 fw-bold text-uppercase text-muted mb-3', text: titulo })].concat(filhos));
    }
    function abas(itens, atual, atributo, aoTrocar) {
      return el('ul', { class: 'nav nav-tabs mb-3', role: 'tablist' }, itens.map(function (it) {
        var ativa = it.id === atual;
        var attrs = { type: 'button', class: 'nav-link text-dark' + (ativa ? ' active fw-bold' : ''), role: 'tab', 'aria-selected': ativa ? 'true' : 'false',
          onclick: function () { aoTrocar(it.id); desenhar(); } };
        attrs[atributo] = it.id;
        return el('li', { class: 'nav-item', role: 'presentation' }, [el('button', attrs, [it.rotulo])]);
      }));
    }

    function desenhar() {
      var botoes = el('div', { class: 'd-flex flex-wrap gap-2 mb-4' }, ORDEM.map(function (tipo) {
        return el('button', { type: 'button', class: 'btn btn-dark rounded-pill', 'data-cadastrar': tipo, onclick: function () { abrir(tipo, null); } },
          [icone(TIPOS[tipo].icone), TIPOS[tipo].botao]);
      }));
      var abasCadastro = abas(ORDEM.map(function (tipo) { return { id: tipo, rotulo: TIPOS[tipo].rotulo + ' (' + dados[tipo].length + ')' }; }),
        aba, 'data-aba', function (id) { aba = id; });
      var abasControle = abas([{ id: 'orientacao', rotulo: 'Orientação' }, { id: 'bancas', rotulo: 'Bancas (' + dados.bancas.length + ')' }],
        abaControle, 'data-controle', function (id) { abaControle = id; });

      raiz.replaceChildren(
        secao('Cadastros', [botoes, abasCadastro, el('div', { role: 'tabpanel' }, [tabela(aba)])], true),
        secao('Painel de controle', [abasControle, el('div', { role: 'tabpanel' }, [abaControle === 'bancas' ? tabelaBancas() : tabelaOrientacao()])]),
        secao('Entregas dos alunos', [blocoEntregas()])
      );
    }

    return { carregar: carregar, limpar: function () { dados = null; raiz.replaceChildren(); } };
  }

  // ---------- login e troca entre as duas telas ----------
  function iniciar() {
    var login = document.getElementById('painel-login');
    var conteudo = document.getElementById('painel-conteudo');
    var form = document.getElementById('painel-login-form');
    var erro = document.getElementById('painel-login-erro');
    var entrar = form.querySelector('button[type=submit]');
    var campoUsuario = document.getElementById('painel-usuario');
    var campoSenha = document.getElementById('painel-senha');
    var periodos = Array.prototype.map.call(document.querySelectorAll('.painel-periodo[data-periodo]'), montar);

    function mostrar() {
      var dentro = !!token();
      login.hidden = dentro;
      conteudo.hidden = !dentro;
      if (dentro) periodos.forEach(function (p) { p.carregar(); });
      else { periodos.forEach(function (p) { p.limpar(); }); campoUsuario.focus(); }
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

    document.getElementById('painel-sair').addEventListener('click', function () {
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
