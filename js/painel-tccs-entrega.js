/* Formulário de entrega do TCC (parcial ou final), ligado ao Painel de TCCs.
 *
 * A página marca <body data-periodo="2027-1" data-entrega="parcial|final">. O aluno escolhe o
 * projeto cadastrado no painel, informa o nome e envia o PDF. Não há login: quem abre e fecha
 * a entrega é o painel. RPCs em postgrest/paineltcc.sql; o PDF vai em partes por js/api_aulas.js. */
(function () {
  'use strict';

  var PERIODO = document.body.getAttribute('data-periodo');
  var TIPO = document.body.getAttribute('data-entrega');
  var db = window.aulasApi.cliente();
  var $ = function (id) { return document.getElementById(id); };

  function quando(iso) {
    return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function avisar(texto, tipo) {
    $('recado').textContent = texto;
    $('recado').className = 'alert ' + (!texto ? 'd-none' : tipo === 'ok' ? 'alert-info' : 'alert-danger');
  }
  function travar(sim) {
    Array.prototype.forEach.call($('form-entrega').elements, function (c) { c.disabled = sim; });
  }
  function opcao(valor, texto) {
    var o = document.createElement('option');
    o.value = valor;
    o.textContent = texto;
    return o;
  }

  async function chamar(fn, args) {
    var r = await db.rpc(fn, args);
    if (r.error) return { ok: false, erro: 'Não foi possível falar com o servidor. Tente de novo em instantes.' };
    return r.data || { ok: false, erro: 'Resposta vazia do servidor.' };
  }

  async function carregar() {
    travar(true);
    var f = await chamar('paineltcc_formulario', { p_periodo: PERIODO, p_tipo: TIPO });
    var sel = $('projeto');
    if (!f.ok) { sel.replaceChildren(opcao('', 'Lista indisponível')); avisar(f.erro, 'erro'); return; }
    if (!f.aberta) {
      sel.replaceChildren(opcao('', 'Entrega fechada'));
      $('situacao').textContent = 'A entrega está fechada no momento.';
      $('situacao').className = 'alert alert-warning';
      return;
    }
    if (f.prazo) {
      $('situacao').textContent = 'Prazo: ' + quando(f.prazo) + '.';
      $('situacao').className = 'alert alert-info';
    }
    sel.replaceChildren(opcao('', f.projetos.length ? 'Escolha o projeto' : 'Nenhum projeto cadastrado'));
    f.projetos.forEach(function (p) {
      sel.appendChild(opcao(p.id, p.titulo + (p.alunos.length ? ' (' + p.alunos.join(', ') + ')' : '')));
    });
    travar(false);
  }

  $('form-entrega').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var form = $('form-entrega');
    if (!form.reportValidity()) return;
    var arquivo = $('arquivo').files[0];
    var projeto = $('projeto').value;
    var nome = $('nome').value.trim();
    travar(true);
    avisar('Enviando o PDF. Não feche a página.', 'ok');

    var caminho = PERIODO + '/' + crypto.randomUUID() + '.pdf';
    var envio = await db.storage.from('painel-tcc').upload(caminho, arquivo, {
      aoProgresso: function (n, total) {
        if (total > 1) avisar('Enviando o PDF: ' + Math.round(100 * n / total) + '%. Não feche a página.', 'ok');
      }
    });
    if (envio.error) { avisar(envio.error.message, 'erro'); travar(false); return; }

    var d = await chamar('paineltcc_entregar', {
      p_periodo: PERIODO, p_tipo: TIPO, p_projeto: projeto,
      p_arquivo: caminho, p_nome_arquivo: arquivo.name, p_enviado_por: nome
    });
    if (!d.ok) { avisar(d.erro, 'erro'); travar(false); return; }

    avisar('', 'ok');
    var dl = $('comprovante-dados');
    dl.replaceChildren();
    [['Projeto', d.titulo], ['Enviado por', d.enviado_por], ['Arquivo', d.nome_arquivo],
     ['Versão', String(d.versao)], ['Enviado em', quando(d.enviado_em)]].forEach(function (par) {
      var dt = document.createElement('dt'); dt.className = 'col-sm-4'; dt.textContent = par[0];
      var dd = document.createElement('dd'); dd.className = 'col-sm-8 text-break'; dd.textContent = par[1];
      dl.append(dt, dd);
    });
    $('secao-form').classList.add('d-none');
    $('comprovante').classList.remove('d-none');
    $('comprovante').scrollIntoView({ behavior: 'smooth' });
  });

  carregar();
})();
