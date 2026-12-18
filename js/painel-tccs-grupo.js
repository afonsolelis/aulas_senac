/* Área do grupo do TCC (pages/tcc1/grupo.html), ligada ao Painel de TCCs.
 *
 * A página marca <body data-periodo="2027-1">. O grupo entra com o login (grupo01) e a senha
 * que o professor passou, e informa tema, resumo, orientador e membros do próprio projeto.
 * Orientador e membros saem das listas que o painel cadastrou no período; enquanto a lista
 * estiver vazia, o campo fica travado. O que o grupo grava aparece no painel, que pode editar.
 *
 * RPCs paineltcc_grupo_* em postgrest/paineltcc.sql, por js/api_aulas.js. O token de 12 h fica
 * no sessionStorage e só alcança o projeto do grupo. */
(function () {
  'use strict';

  var PERIODO = document.body.getAttribute('data-periodo');
  var CHAVE_TOKEN = 'painel-tccs-grupo-' + PERIODO;
  var PASSOS = ['tema', 'resumo', 'orientador', 'membros'];
  var db = window.aulasApi.cliente();
  var $ = function (id) { return document.getElementById(id); };

  var dados = null;            // resposta de paineltcc_grupo_dados
  var gravado = '';            // retrato do formulário como está no banco
  var acabouDeSalvar = false;

  function token() { return sessionStorage.getItem(CHAVE_TOKEN); }

  function el(tag, attrs, filhos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (filhos || []).forEach(function (f) { if (f) n.appendChild(typeof f === 'string' ? document.createTextNode(f) : f); });
    return n;
  }
  function dois(n) { return String(n).padStart(2, '0'); }
  function quando(iso) {
    var d = new Date(iso);
    return dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear() + ' às ' + dois(d.getHours()) + ':' + dois(d.getMinutes());
  }

  // Devolve { ok, erro, ... } sempre; nunca lança. Sessão vencida leva de volta ao login.
  async function chamar(fn, args) {
    var r = await db.rpc(fn, args);
    if (r.error) {
      var semBanco = r.error.code === 'PGRST202' || r.error.status === 404;
      return { ok: false, erro: semBanco
        ? 'A área do grupo ainda não está disponível. Avise o professor da disciplina.'
        : 'Não foi possível falar com o servidor. Tente de novo em instantes.' };
    }
    var d = r.data || { ok: false, erro: 'Resposta vazia do servidor.' };
    if (d.sessao === false) { sessionStorage.removeItem(CHAVE_TOKEN); mostrar('Sessão expirada. Entre de novo.'); }
    return d;
  }

  // ---------- formulário ----------
  function caixasDeMembros() { return Array.prototype.slice.call($('grupo-membros').querySelectorAll('input[type=checkbox]')); }
  function valores() {
    return {
      titulo: $('grupo-tema').value.trim(),
      resumo: $('grupo-resumo').value.trim(),
      orientador: $('grupo-orientador').value || null,
      alunos: caixasDeMembros().filter(function (c) { return c.checked; }).map(function (c) { return c.value; })
    };
  }
  function retrato(v) { return JSON.stringify([v.titulo, v.resumo, v.orientador, v.alunos.slice().sort()]); }
  function pendente() { return !!dados && retrato(valores()) !== gravado; }

  function recado(classe, texto) {
    $('grupo-recado').className = 'small ' + classe;
    $('grupo-recado').textContent = texto;
  }

  // Redesenha o que depende do que está digitado: estado de cada item, progresso, contadores,
  // o limite de membros e o aviso de alteração por salvar.
  function atualizar() {
    var v = valores();
    var max = dados.periodo.max_alunos;
    var feito = { tema: !!v.titulo, resumo: !!v.resumo, orientador: !!v.orientador, membros: v.alunos.length > 0 };
    var n = 0;
    PASSOS.forEach(function (p) {
      if (feito[p]) n++;
      document.querySelector('[data-passo="' + p + '"]').classList.toggle('ptcc-passo--ok', feito[p]);
      document.querySelector('[data-estado="' + p + '"]').replaceChildren(el('span', { class: 'ptcc-chip ptcc-chip--' + (feito[p] ? 'ok' : 'off') }, [
        el('i', { class: 'fas ' + (feito[p] ? 'fa-check' : 'fa-pen'), 'aria-hidden': 'true' }), feito[p] ? 'Preenchido' : 'A preencher']));
    });
    $('grupo-progresso-texto').textContent = n + ' de ' + PASSOS.length;
    $('grupo-progresso').setAttribute('aria-valuenow', String(n));
    $('grupo-progresso-barra').style.width = Math.round(100 * n / PASSOS.length) + '%';

    $('grupo-tema-conta').textContent = $('grupo-tema').value.length + '/300';
    $('grupo-resumo-conta').textContent = $('grupo-resumo').value.length + '/3000';

    // No limite, as caixas ainda livres ficam travadas até alguém ser desmarcado.
    caixasDeMembros().forEach(function (c) {
      c.disabled = c.hasAttribute('data-ocupado') || (!c.checked && v.alunos.length >= max);
    });
    $('grupo-membros-ajuda').textContent = !dados.alunos.length
      ? 'O professor ainda não cadastrou os alunos do período. Volte depois para marcar os membros.'
      : v.alunos.length + ' de ' + max + (max === 1 ? ' aluno marcado' : ' alunos marcados') +
        '. Quem já está em outro grupo aparece travado. Se faltar um nome na lista, avise o professor da disciplina.';

    if (pendente()) recado('text-muted', 'Há alterações ainda não salvas.');
    else if (acabouDeSalvar) recado('text-success', 'Cadastro salvo em ' + quando(dados.grupo.salvo_em) + '.');
    else if (dados.grupo.salvo_em) recado('text-muted', 'Última gravação do grupo em ' + quando(dados.grupo.salvo_em) + '.');
    else recado('', '');
  }

  function preencher(r) {
    dados = r;
    $('grupo-selo').textContent = r.grupo.rotulo;
    $('grupo-selo').hidden = false;
    $('grupo-tema').value = r.grupo.titulo || '';
    $('grupo-resumo').value = r.grupo.resumo || '';

    var sel = $('grupo-orientador');
    sel.replaceChildren(el('option', { value: '', text: r.professores.length ? 'Ainda não definido' : 'Lista ainda não disponível' }));
    r.professores.forEach(function (p) { sel.appendChild(el('option', { value: p.id, text: p.nome })); });
    sel.value = r.grupo.orientador || '';
    sel.disabled = !r.professores.length;
    $('grupo-orientador-ajuda').textContent = r.professores.length
      ? 'Escolha na lista o professor orientador do grupo.'
      : 'O professor ainda não cadastrou os orientadores do período. Volte depois para escolher.';

    $('grupo-membros').replaceChildren.apply($('grupo-membros'), r.alunos.map(function (a) {
      var id = 'grupo-aluno-' + a.id;
      return el('div', { class: 'form-check' }, [
        el('input', { class: 'form-check-input', type: 'checkbox', id: id, value: a.id, 'data-ocupado': !!a.ocupado,
          checked: r.grupo.alunos.indexOf(a.id) >= 0 }),
        el('label', { class: 'form-check-label', for: id, text: a.nome + (a.ocupado ? ' (em outro grupo)' : '') })
      ]);
    }));

    gravado = retrato(valores());
    $('grupo-carregando').hidden = true;
    $('grupo-form').hidden = false;
    atualizar();
  }

  // silencioso = recarga depois de salvar, sem esconder o formulário. Devolve se carregou.
  async function carregar(silencioso) {
    var aviso = $('grupo-carregando');
    if (!silencioso) {
      aviso.replaceChildren('Carregando…');
      aviso.className = 'text-muted small';
      aviso.hidden = false;
      $('grupo-form').hidden = true;
    }
    var r = await chamar('paineltcc_grupo_dados', { p_token: token() });
    if (r.ok) { preencher(r); return true; }
    if (r.sessao === false || silencioso) return false;
    var denovo = el('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary rounded-pill ms-2', text: 'Tentar de novo' });
    denovo.addEventListener('click', function () { carregar(); });
    aviso.replaceChildren(r.erro, denovo);
    aviso.className = 'text-danger small';
    return false;
  }

  // ---------- login e troca entre as duas telas ----------
  function mostrar(erroLogin) {
    var dentro = !!token();
    $('grupo-login').hidden = dentro;
    $('grupo-conteudo').hidden = !dentro;
    $('grupo-sair').hidden = !dentro;
    $('grupo-login-erro').textContent = erroLogin || '';
    $('grupo-login-erro').hidden = !erroLogin;
    if (dentro) { carregar(); return; }
    dados = null;
    gravado = '';
    acabouDeSalvar = false;
    $('grupo-selo').hidden = true;
    $('grupo-form').hidden = true;
    $('grupo-usuario').focus();
  }

  $('grupo-login-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var form = e.currentTarget;
    var entrar = form.querySelector('button[type=submit]');
    if (entrar.disabled) return;
    var usuario = $('grupo-usuario').value.trim();
    var senha = $('grupo-senha').value;
    if (!usuario || !senha) { mostrar('Informe o grupo e a senha.'); return; }
    entrar.disabled = true;
    var r = await chamar('paineltcc_grupo_entrar', { p_periodo: PERIODO, p_usuario: usuario, p_senha: senha });
    entrar.disabled = false;
    if (r.ok) {
      sessionStorage.setItem(CHAVE_TOKEN, r.token);
      form.reset();
      mostrar();
    } else {
      mostrar(r.erro || 'Grupo ou senha incorretos.');
      $('grupo-senha').select();
    }
  });

  $('grupo-sair').addEventListener('click', function () {
    if (pendente() && !window.confirm('Há alterações ainda não salvas. Sair mesmo assim?')) return;
    var t = token();
    sessionStorage.removeItem(CHAVE_TOKEN);
    if (t) db.rpc('paineltcc_grupo_sair', { p_token: t });
    mostrar();
  });

  $('grupo-form').addEventListener('input', function () { if (dados) atualizar(); });
  $('grupo-form').addEventListener('change', function () { if (dados) atualizar(); });

  $('grupo-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var salvar = $('grupo-salvar');
    if (salvar.disabled || !dados) return;
    var v = valores();
    salvar.disabled = true;
    recado('text-muted', 'Salvando…');
    var r = await chamar('paineltcc_grupo_salvar', {
      p_token: token(), p_titulo: v.titulo || null, p_resumo: v.resumo || null, p_alunos: v.alunos, p_orientador: v.orientador
    });
    if (r.sessao === false) { salvar.disabled = false; return; }
    if (!r.ok) {
      salvar.disabled = false;
      recado('text-danger', r.erro || 'Não foi possível salvar.');
      return;
    }
    acabouDeSalvar = true;
    var recarregou = await carregar(true);
    salvar.disabled = false;
    if (!recarregou && token()) recado('text-success', 'Cadastro salvo. Recarregue a página para ver a lista atualizada.');
  });

  window.addEventListener('beforeunload', function (e) {
    if (!token() || !pendente()) return;
    e.preventDefault();
    e.returnValue = '';
  });

  mostrar();
})();
