/* Área do grupo do TCC (pages/tcc1/grupo.html), ligada ao Painel de TCCs.
 *
 * A página marca <body data-periodo="2027-1">. O grupo entra com o login (grupo01) e a senha
 * que o professor passou e faz duas coisas:
 *
 *   1. Informa o tema e o resumo do próprio projeto. O que o grupo grava aparece no painel,
 *      que pode editar.
 *   2. Envia os PDFs dos dois depósitos (intermediário e final), cada um só enquanto o
 *      professor o mantém aberto no painel. Só PDF, até 150 MB, em partes de 8 MB.
 *
 * Orientador e membros aparecem só para consulta: quem escolhe o orientador e põe e tira
 * aluno de um grupo é o professor, no painel, e paineltcc_grupo_salvar nem recebe esses dados.
 *
 * RPCs paineltcc_grupo_* em postgrest/paineltcc.sql, por js/api_aulas.js. O token de 12 h fica
 * no sessionStorage e só alcança o projeto do grupo. */
(function () {
  'use strict';

  var PERIODO = document.body.getAttribute('data-periodo');
  var CHAVE_TOKEN = 'painel-tccs-grupo-' + PERIODO;
  var PASSOS = ['tema', 'resumo'];
  var LIMITE_MB = 150;
  var INTERVALO = 60 * 1000;
  // 'parcial' e 'final' são os tipos gravados em paineltcc_entregas.
  var DEPOSITOS = { parcial: 'Depósito intermediário', final: 'Depósito final' };
  var ESTADOS = {
    aberta: { chip: 'ok', icone: 'fa-lock-open', texto: 'Aberto para envio' },
    entregue: { chip: 'off', icone: 'fa-check', texto: 'Entregue' },
    perdida: { chip: 'danger', icone: 'fa-xmark', texto: 'Prazo perdido' },
    fechada: { chip: 'off', icone: 'fa-lock', texto: 'Ainda não aberto' }
  };
  var db = window.aulasApi.cliente();
  var $ = function (id) { return document.getElementById(id); };

  var dados = null;            // resposta de paineltcc_grupo_dados
  var gravado = '';            // retrato do formulário como está no banco
  var acabouDeSalvar = false;
  var retratoDepositos = '';   // o que está desenhado nos depósitos, para só redesenhar quando muda
  var recadoDeposito = null;   // { tipo, classe, texto } mostrado no cartão do depósito
  var enviando = false;        // há um PDF subindo agora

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
  function icone(nome) { return el('i', { class: 'fas ' + nome, 'aria-hidden': 'true' }); }
  function dois(n) { return String(n).padStart(2, '0'); }
  function quando(iso) {
    var d = new Date(iso);
    return dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear() + ' às ' + dois(d.getHours()) + ':' + dois(d.getMinutes());
  }
  function emMB(bytes) { return (bytes / (1024 * 1024)).toFixed(1).replace('.', ','); }

  function sessaoVencida() {
    sessionStorage.removeItem(CHAVE_TOKEN);
    mostrar('Sessão expirada. Entre de novo.');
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
    if (d.sessao === false) sessaoVencida();
    return d;
  }

  // ---------- cadastro: tema e resumo ----------
  function valores() {
    return { titulo: $('grupo-tema').value.trim(), resumo: $('grupo-resumo').value.trim() };
  }
  function retrato(v) { return JSON.stringify([v.titulo, v.resumo]); }
  function pendente() { return !!dados && retrato(valores()) !== gravado; }

  function recado(classe, texto) {
    $('grupo-recado').className = 'small ' + classe;
    $('grupo-recado').textContent = texto;
  }

  // Redesenha o que depende do que está digitado: estado de cada item, progresso, contadores
  // e o aviso de alteração por salvar.
  function atualizar() {
    var v = valores();
    var feito = { tema: !!v.titulo, resumo: !!v.resumo };
    var n = 0;
    PASSOS.forEach(function (p) {
      if (feito[p]) n++;
      document.querySelector('[data-passo="' + p + '"]').classList.toggle('ptcc-passo--ok', feito[p]);
      document.querySelector('[data-estado="' + p + '"]').replaceChildren(el('span', { class: 'ptcc-chip ptcc-chip--' + (feito[p] ? 'ok' : 'off') }, [
        icone(feito[p] ? 'fa-check' : 'fa-pen'), feito[p] ? 'Preenchido' : 'A preencher']));
    });
    $('grupo-progresso-texto').textContent = n + ' de ' + PASSOS.length;
    $('grupo-progresso').setAttribute('aria-valuenow', String(n));
    $('grupo-progresso-barra').style.width = Math.round(100 * n / PASSOS.length) + '%';

    $('grupo-tema-conta').textContent = $('grupo-tema').value.length + '/300';
    $('grupo-resumo-conta').textContent = $('grupo-resumo').value.length + '/3000';

    if (pendente()) recado('text-muted', 'Há alterações ainda não salvas.');
    else if (acabouDeSalvar) recado('text-success', 'Cadastro salvo em ' + quando(dados.grupo.salvo_em) + '.');
    else if (dados.grupo.salvo_em) recado('text-muted', 'Última gravação do grupo em ' + quando(dados.grupo.salvo_em) + '.');
    else recado('', '');
  }

  // Orientador e membros: só consulta, definidos pelo professor no painel. Não mexe no que
  // o grupo está digitando, então pode ser redesenhado a qualquer momento.
  function desenharFixos(grupo) {
    var orientador = $('grupo-orientador');
    orientador.textContent = grupo.orientador || 'Ainda não definido';
    orientador.className = grupo.orientador ? '' : 'ptcc-fixos__falta';

    var membros = grupo.membros || [];
    $('grupo-membros').replaceChildren.apply($('grupo-membros'), membros.map(function (nome) { return el('li', { text: nome }); }));
    $('grupo-membros').hidden = !membros.length;
    $('grupo-membros-vazio').hidden = !!membros.length;
  }

  function preencher(r) {
    dados = r;
    $('grupo-selo').textContent = r.grupo.rotulo;
    $('grupo-selo').hidden = false;
    $('grupo-tema').value = r.grupo.titulo || '';
    $('grupo-resumo').value = r.grupo.resumo || '';
    desenharFixos(r.grupo);

    gravado = retrato(valores());
    $('grupo-carregando').hidden = true;
    $('grupo-form').hidden = false;
    atualizar();
    desenharDepositos();
    $('grupo-depositos').hidden = false;
  }

  // silencioso = recarga depois de salvar, sem esconder o formulário. Devolve se carregou.
  async function carregar(silencioso) {
    var aviso = $('grupo-carregando');
    if (!silencioso) {
      aviso.replaceChildren('Carregando…');
      aviso.className = 'text-muted small';
      aviso.hidden = false;
      $('grupo-form').hidden = true;
      $('grupo-depositos').hidden = true;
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

  // ---------- depósitos: intermediário e final ----------
  function prazoDoDeposito(d) {
    if (d.prazo) return 'Prazo: ' + quando(d.prazo) + '.';
    if (d.estado === 'aberta') return 'Sem prazo definido. O depósito fica aberto até o professor fechar.';
    if (d.estado === 'fechada') return 'Prazo ainda não definido.';
    return 'Depósito fechado pelo professor.';
  }

  function blocoDoEnvio(d) {
    var e = d.envio;
    return el('div', { class: 'ptcc-deposito__envio' }, [
      icone('fa-file-pdf'),
      el('div', {}, [
        el('strong', { text: e.nome_arquivo }),
        el('span', { class: 'ptcc-sub', text: 'Enviado em ' + quando(e.enviado_em) + (e.versao > 1 ? ', versão ' + e.versao : '') + '.' })]),
      el('a', { class: 'btn btn-sm btn-outline-secondary rounded-pill', href: window.aulasApi.urlPdf(e.arquivo, 'paineltcc_pdf'),
        target: '_blank', rel: 'noopener' }, [icone('fa-arrow-up-right-from-square'), ' Abrir o PDF'])
    ]);
  }

  function formularioDeEnvio(d) {
    var id = 'grupo-deposito-' + d.tipo;
    var arquivo = el('input', { type: 'file', class: 'form-control', id: id, accept: 'application/pdf,.pdf', 'aria-describedby': id + '-ajuda' });
    var barra = el('div', { class: 'ptcc-progresso__barra', style: 'width:0%' });
    var trilho = el('div', { class: 'ptcc-progresso__trilho', role: 'progressbar', 'aria-label': 'Envio do PDF',
      'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0', hidden: true }, [barra]);
    var enviar = el('button', { type: 'submit', class: 'btn btn-ptcc' }, [icone('fa-upload'), ' Enviar PDF']);
    var aviso = el('p', { class: 'small mb-0 mt-2', role: 'status' });
    var form = el('form', { class: 'ptcc-deposito__form', novalidate: true, 'data-deposito-form': d.tipo }, [
      el('label', { class: 'form-label', for: id, text: d.envio ? 'Enviar nova versão' : 'PDF do trabalho' }),
      arquivo,
      el('div', { class: 'ptcc-sub mt-1', id: id + '-ajuda',
        text: 'Só PDF, com até ' + LIMITE_MB + ' MB.' + (d.envio ? ' O novo envio passa a valer no lugar do anterior.' : '') }),
      trilho, enviar, aviso
    ]);

    function avisar(classe, texto) { aviso.className = 'small mb-0 mt-2 ' + classe; aviso.textContent = texto; }
    function progresso(pct) {
      trilho.hidden = false;
      trilho.setAttribute('aria-valuenow', String(pct));
      barra.style.width = pct + '%';
    }
    function liberar(erro) {
      enviando = false;
      travarEnvios(false);
      trilho.hidden = true;
      avisar('text-danger', erro);
    }

    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      if (enviando) return;
      var pdf = arquivo.files[0];
      if (!pdf) { avisar('text-danger', 'Escolha o arquivo em PDF.'); return; }
      if (pdf.type !== 'application/pdf' && !/\.pdf$/i.test(pdf.name)) { avisar('text-danger', 'O arquivo precisa ser um PDF.'); return; }
      if (!pdf.size) { avisar('text-danger', 'O arquivo está vazio.'); return; }
      if (pdf.size > LIMITE_MB * 1024 * 1024) {
        avisar('text-danger', 'O PDF tem ' + emMB(pdf.size) + ' MB e o limite é ' + LIMITE_MB + ' MB. Comprima o arquivo e tente de novo.');
        return;
      }

      enviando = true;
      recadoDeposito = null;
      travarEnvios(true);
      progresso(0);
      avisar('text-muted', 'Enviando o PDF. Não feche a página.');

      var caminho = PERIODO + '/' + crypto.randomUUID() + '.pdf';
      var envio = await db.storage.from('painel-tcc').upload(caminho, pdf, {
        token: token(),
        aoProgresso: function (n, total) {
          var pct = Math.round(100 * n / total);
          progresso(pct);
          avisar('text-muted', 'Enviando o PDF: ' + pct + '%. Não feche a página.');
        }
      });
      if (envio.error) {
        if (/^Sessão expirada/.test(envio.error.message || '')) { enviando = false; sessaoVencida(); return; }
        liberar(envio.error.status ? envio.error.message : 'O envio foi interrompido. Confira a conexão e envie de novo.');
        return;
      }

      var r = await chamar('paineltcc_grupo_entregar', { p_token: token(), p_tipo: d.tipo, p_arquivo: caminho, p_nome_arquivo: pdf.name });
      if (r.sessao === false) { enviando = false; return; }
      if (!r.ok) { liberar(r.erro || 'Não foi possível registrar o depósito.'); return; }

      enviando = false;
      recadoDeposito = { tipo: d.tipo, classe: 'text-success', texto: 'PDF recebido em ' + quando(r.enviado_em) + '.' };
      var novo = await chamar('paineltcc_grupo_dados', { p_token: token() });
      if (novo.ok) { dados.entregas = novo.entregas; desenharFixos(novo.grupo); }
      else if (novo.sessao === false) return;
      else recadoDeposito.texto += ' Recarregue a página para ver o envio.';
      desenharDepositos();
    });
    return form;
  }

  // Durante um envio, os controles dos dois depósitos ficam travados.
  function travarEnvios(sim) {
    Array.prototype.forEach.call($('grupo-depositos-lista').querySelectorAll('input, button'), function (c) { c.disabled = sim; });
  }

  function cartaoDeposito(d) {
    var estado = ESTADOS[d.estado] || ESTADOS.fechada;
    var corpo = [el('p', { class: 'ptcc-deposito__prazo' }, [icone('fa-clock'), el('span', { text: prazoDoDeposito(d) })])];
    if (d.estado === 'perdida') {
      corpo.push(el('p', { class: 'ptcc-deposito__alerta' }, [icone('fa-triangle-exclamation'),
        el('span', { text: 'O grupo perdeu o prazo deste depósito. Nenhum PDF foi enviado enquanto ele esteve aberto.' })]));
    }
    if (d.estado === 'fechada') {
      corpo.push(el('p', { class: 'ptcc-sub mb-0', text: 'O professor ainda não abriu este depósito. Quando ele abrir, o envio aparece aqui.' }));
    }
    if (d.estado === 'aberta' && !d.envio) corpo.push(el('p', { class: 'ptcc-sub', text: 'Nenhum PDF enviado ainda.' }));
    if (d.envio) corpo.push(blocoDoEnvio(d));
    if (d.estado === 'entregue') corpo.push(el('p', { class: 'ptcc-sub mb-0', text: 'O depósito está fechado e não recebe novo envio.' }));
    if (d.estado === 'aberta') corpo.push(formularioDeEnvio(d));
    if (recadoDeposito && recadoDeposito.tipo === d.tipo && d.estado === 'aberta') {
      corpo.push(el('p', { class: 'small mb-0 mt-2 ' + recadoDeposito.classe, role: 'status', text: recadoDeposito.texto }));
    }
    return el('section', { class: 'ptcc-card ptcc-deposito ptcc-deposito--' + d.estado, 'data-deposito': d.tipo, 'data-estado-deposito': d.estado }, [
      el('header', { class: 'ptcc-card__head' }, [
        el('h3', { class: 'ptcc-card__titulo', text: DEPOSITOS[d.tipo] || d.tipo }),
        el('span', { class: 'ptcc-chip ptcc-chip--' + estado.chip }, [icone(estado.icone), estado.texto])]),
      el('div', { class: 'ptcc-card__body' }, corpo)
    ]);
  }

  // Só redesenha quando algo mudou, para não derrubar o arquivo que o grupo já escolheu.
  function desenharDepositos() {
    if (enviando) return;   // o cartão em uso guarda o andamento do envio
    var lista = (dados && dados.entregas) || [];
    var novo = JSON.stringify([lista, recadoDeposito]);
    if (novo === retratoDepositos) return;
    retratoDepositos = novo;
    $('grupo-depositos-lista').replaceChildren.apply($('grupo-depositos-lista'), lista.map(cartaoDeposito));
  }

  // O professor abre, fecha e muda o prazo no painel, e também define orientador e membros:
  // a página confere de tempos em tempos, sem mexer no tema e no resumo que estão na tela.
  async function conferir() {
    if (!token() || !dados || enviando || document.hidden) return;
    var r = await chamar('paineltcc_grupo_dados', { p_token: token() });
    if (!r.ok || !dados || enviando) return;
    dados.entregas = r.entregas;
    desenharFixos(r.grupo);
    desenharDepositos();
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
    retratoDepositos = '';
    recadoDeposito = null;
    enviando = false;
    $('grupo-selo').hidden = true;
    $('grupo-form').hidden = true;
    $('grupo-depositos').hidden = true;
    $('grupo-depositos-lista').replaceChildren();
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
    if (enviando && !window.confirm('O envio do PDF ainda não terminou. Sair mesmo assim?')) return;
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
    var r = await chamar('paineltcc_grupo_salvar', { p_token: token(), p_titulo: v.titulo || null, p_resumo: v.resumo || null });
    if (r.sessao === false) { salvar.disabled = false; return; }
    if (!r.ok) {
      salvar.disabled = false;
      recado('text-danger', r.erro || 'Não foi possível salvar.');
      return;
    }
    acabouDeSalvar = true;
    var recarregou = await carregar(true);
    salvar.disabled = false;
    if (!recarregou && token()) recado('text-success', 'Cadastro salvo. Recarregue a página para ver os dados atualizados.');
  });

  window.addEventListener('beforeunload', function (e) {
    if (!token() || !(pendente() || enviando)) return;
    e.preventDefault();
    e.returnValue = '';
  });

  document.addEventListener('visibilitychange', conferir);
  setInterval(conferir, INTERVALO);

  mostrar();
})();
