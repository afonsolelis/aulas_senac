/* Painel de TCCs: login e cadastro de alunos, projetos e professores orientadores por período.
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
    var maxAlunos = 3;
    var aba = 'alunos';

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
      dados = { alunos: r.alunos, projetos: r.projetos, professores: r.professores };
      maxAlunos = r.periodo.max_alunos;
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
      if (!window.confirm(pergunta)) return;
      var msg = await gravar('paineltcc_remover', { p_tipo: TIPOS[tipo].api, p_id: item.id });
      if (msg) window.alert(msg);
    }

    // ----- listas -----
    function colunas(tipo) {
      if (tipo === 'alunos') return ['Nome', 'E-mail', 'Projeto'];
      if (tipo === 'projetos') return ['Título', 'Alunos', 'Orientador'];
      return ['Nome', 'E-mail', 'Projetos'];
    }
    function celulas(tipo, item) {
      if (tipo === 'alunos') {
        var p = projetoDoAluno(item.id);
        return [item.nome, item.email || '—', p ? p.titulo : '—'];
      }
      if (tipo === 'projetos') {
        var nomes = item.alunos.map(function (id) { return nomeDe(dados.alunos, id); }).filter(Boolean);
        nomes.sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
        return [item.titulo, nomes.join(', ') || '—', nomeDe(dados.professores, item.orientador) || '—'];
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
        var tds = celulas(tipo, item).map(function (t, i) { return el(i === 0 ? 'th' : 'td', i === 0 ? { scope: 'row', class: 'fw-semibold', text: t } : { text: t }); });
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

    function desenhar() {
      var botoes = el('div', { class: 'd-flex flex-wrap gap-2 mb-4' }, ORDEM.map(function (tipo) {
        return el('button', { type: 'button', class: 'btn btn-dark rounded-pill', 'data-cadastrar': tipo, onclick: function () { abrir(tipo, null); } },
          [icone(TIPOS[tipo].icone), TIPOS[tipo].botao]);
      }));
      var abas = el('ul', { class: 'nav nav-tabs mb-2', role: 'tablist' }, ORDEM.map(function (tipo) {
        var ativa = tipo === aba;
        return el('li', { class: 'nav-item', role: 'presentation' }, [
          el('button', { type: 'button', class: 'nav-link text-dark' + (ativa ? ' active fw-bold' : ''), role: 'tab', 'aria-selected': ativa ? 'true' : 'false', 'data-aba': tipo,
            onclick: function () { aba = tipo; desenhar(); } }, [TIPOS[tipo].rotulo + ' (' + dados[tipo].length + ')'])
        ]);
      }));
      raiz.replaceChildren(botoes, abas, el('div', { role: 'tabpanel' }, [tabela(aba)]));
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
