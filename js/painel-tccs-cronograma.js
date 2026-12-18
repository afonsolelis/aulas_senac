/* Cronograma público das bancas do TCC (pages/tcc1/bancas.html), ligado ao Painel de TCCs.
 *
 * A página marca <body data-periodo="2027-1"> e não pede login. Mostra, por dia, cada banca
 * com horário, sala, trabalho, alunos, orientador e avaliadores, como estão marcados no painel.
 * Consulta paineltcc_cronograma (postgrest/paineltcc.sql) ao abrir, a cada minuto e quando a
 * aba volta a ficar visível, então o que o professor marca ou muda aparece sem recarregar. */
(function () {
  'use strict';

  var PERIODO = document.body.getAttribute('data-periodo');
  var INTERVALO = 60 * 1000;
  var DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  var db = window.aulasApi.cliente();
  var $ = function (id) { return document.getElementById(id); };

  var dados = null;      // última resposta boa do servidor
  var retrato = '';      // a mesma resposta em texto, para só redesenhar quando algo mudou
  var lidoEm = null;     // quando ela chegou
  var buscando = false;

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
  function plural(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }
  function semAcento(s) { return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  // Datas 'AAAA-MM-DD' do banco, tratadas no fuso local para não escorregar um dia.
  function deData(aaaammdd) { var p = aaaammdd.split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); }
  function hoje() { var d = new Date(); return d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate()); }
  function diaMes(aaaammdd) { var d = deData(aaaammdd); return dois(d.getDate()) + '/' + dois(d.getMonth() + 1); }
  function diaPorExtenso(aaaammdd) { return DIAS[deData(aaaammdd).getDay()] + ', ' + diaMes(aaaammdd); }
  function hora(d) { return dois(d.getHours()) + ':' + dois(d.getMinutes()); }

  function textoDeBusca(b) {
    return semAcento([b.titulo, b.grupo, b.sala, b.orientador].concat(b.alunos, b.avaliadores).filter(Boolean).join(' '));
  }

  function linha(rotulo, valor) {
    return [el('dt', { text: rotulo }), el('dd', { text: valor })];
  }

  function cartao(b) {
    var dadosDaBanca = linha(b.alunos.length === 1 ? 'Aluno' : 'Alunos', b.alunos.join(', ') || 'A definir')
      .concat(linha('Orientador', b.orientador || 'A definir'))
      .concat(linha('Avaliadores', b.avaliadores.join(', ') || 'A definir'));
    return el('li', { class: 'ptcc-card ptcc-crono__banca' }, [
      el('div', { class: 'ptcc-crono__hora' }, [
        el('strong', { text: b.inicio }),
        el('span', { text: 'às ' + b.fim }),
        el('span', { class: 'ptcc-crono__sala' + (b.sala ? '' : ' ptcc-crono__sala--falta') }, [icone('fa-door-open'), b.sala || 'Sala a definir'])
      ]),
      el('div', { class: 'ptcc-crono__corpo' }, [
        el('h3', { class: 'ptcc-crono__titulo', text: b.titulo || b.grupo }),
        b.titulo ? el('span', { class: 'ptcc-sub', text: b.grupo }) : null,
        el('dl', { class: 'ptcc-crono__dados' }, dadosDaBanca)
      ])
    ]);
  }

  function vazio(nomeIcone, texto) {
    return el('div', { class: 'ptcc-card' }, [el('div', { class: 'ptcc-vazio' }, [icone(nomeIcone), el('p', { text: texto })])]);
  }

  function desenhar() {
    var lista = $('crono-lista');
    var q = semAcento($('crono-busca').value).trim();
    var bancas = dados.bancas.filter(function (b) { return !q || textoDeBusca(b).indexOf(q) >= 0; });

    $('crono-periodo').textContent = dados.inicio
      ? 'Bancas de ' + diaMes(dados.inicio) + ' a ' + diaMes(dados.fim) + '/' + deData(dados.fim).getFullYear()
      : 'Dia, horário e sala de cada banca';

    if (!dados.bancas.length) {
      lista.replaceChildren(vazio('fa-calendar-days', 'As bancas ainda não foram marcadas. Quando o cronograma sair, ele aparece nesta página.'));
      return;
    }
    if (!bancas.length) {
      lista.replaceChildren(vazio('fa-magnifying-glass', 'Nenhuma banca encontrada para "' + $('crono-busca').value.trim() + '".'));
      return;
    }

    var dias = [];
    bancas.forEach(function (b) {
      var ultimo = dias[dias.length - 1];
      if (!ultimo || ultimo.data !== b.data) dias.push(ultimo = { data: b.data, bancas: [] });
      ultimo.bancas.push(b);
    });
    var agora = hoje();
    lista.replaceChildren.apply(lista, dias.map(function (d) {
      var selo = d.data === agora ? el('span', { class: 'ptcc-chip ptcc-chip--ok', text: 'Hoje' })
        : d.data < agora ? el('span', { class: 'ptcc-chip ptcc-chip--off', text: 'Já aconteceu' }) : null;
      return el('section', { class: 'ptcc-crono__dia' + (d.data < agora ? ' ptcc-crono__dia--passado' : '') }, [
        el('h2', { class: 'ptcc-crono__data' }, [
          el('span', { text: diaPorExtenso(d.data) }), selo,
          el('span', { class: 'ptcc-semana__qtd', text: plural(d.bancas.length, 'banca', 'bancas') })]),
        el('ol', { class: 'ptcc-crono__bancas' }, d.bancas.map(cartao))
      ]);
    }));
  }

  function estado(texto, erro) {
    $('crono-estado').textContent = texto;
    $('crono-estado').className = 'ptcc-sub' + (erro ? ' text-danger' : '');
  }

  async function buscar() {
    if (buscando) return;
    buscando = true;
    var r = await db.rpc('paineltcc_cronograma', { p_periodo: PERIODO });
    buscando = false;
    var d = r.data;
    if (r.error || !d || !d.ok) {
      // Falha passageira não apaga o que já está na tela.
      var motivo = d && d.erro ? d.erro : 'Não foi possível consultar o cronograma.';
      estado(dados ? motivo + ' Mostrando a consulta das ' + hora(lidoEm) + '.' : motivo + ' Nova tentativa em um minuto.', true);
      return;
    }
    lidoEm = new Date();
    estado('Atualizado às ' + hora(lidoEm));
    var novo = JSON.stringify(d);
    if (novo === retrato) return;
    retrato = novo;
    dados = d;
    desenhar();
  }

  $('crono-busca').addEventListener('input', function () { if (dados) desenhar(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) buscar(); });
  setInterval(function () { if (!document.hidden) buscar(); }, INTERVALO);
  buscar();
})();
