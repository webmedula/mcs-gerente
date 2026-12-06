/* Chat "Perguntar à IA" dos painéis da MCS (Gerente IA v1.11.0).
   Abre dentro do painel lateral do mcs-menu.js (iframe, ?embed=1&tela=&nome=) ou sozinho em /chat. */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var tela = (params.get('tela') || '').slice(0, 60);
  var nomeTela = (params.get('nome') || '').slice(0, 80);
  var CHAVE = 'mcs_ia_token';
  var usuario = null;
  var ocupado = false;

  if (params.get('embed') === '1') document.body.classList.add('embed');

  var $ = function (id) { return document.getElementById(id); };
  function lerToken() { try { return localStorage.getItem(CHAVE) || ''; } catch (e) { return ''; } }
  function guardarToken(t) { try { if (t) localStorage.setItem(CHAVE, t); else localStorage.removeItem(CHAVE); } catch (e) { /* sem armazenamento */ } }

  // Quem pode avisar a tela aberta: os painéis da MCS (lista vem do servidor, CHAT_ORIGENS).
  var origens = (document.body.getAttribute('data-origens') || '').split(/\s+/).filter(Boolean).map(function (o) {
    return new RegExp('^' + o.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]+(\\.[a-z0-9-]+)*') + '$', 'i');
  });
  function origemPermitida(o) { return origens.some(function (re) { return re.test(o); }); }

  function api(caminho, corpo) {
    var h = { 'content-type': 'application/json' };
    var t = lerToken();
    if (t) h.authorization = 'Bearer ' + t;
    return fetch(caminho, { method: corpo ? 'POST' : 'GET', headers: h, body: corpo ? JSON.stringify(corpo) : undefined })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var e = new Error(j.erro || ('Erro ' + r.status)); e.status = r.status; throw e; }
          return j;
        });
      });
  }

  // ---------- markdown simples e seguro (escapa tudo antes) ----------
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  }
  function markdown(texto) {
    var linhas = String(texto || '').split(/\r?\n/);
    var html = '', lista = null, par = [];
    function fecharPar() { if (par.length) { html += '<p>' + par.map(inline).join('<br>') + '</p>'; par = []; } }
    function fecharLista() { if (lista) { html += '</' + lista + '>'; lista = null; } }
    linhas.forEach(function (l) {
      var m;
      if (/^\s*$/.test(l)) { fecharPar(); fecharLista(); return; }
      if ((m = /^\s*#{1,4}\s+(.*)$/.exec(l))) { fecharPar(); fecharLista(); html += '<h4>' + inline(m[1]) + '</h4>'; return; }
      if ((m = /^\s*[-*•]\s+(.*)$/.exec(l))) { fecharPar(); if (lista !== 'ul') { fecharLista(); html += '<ul>'; lista = 'ul'; } html += '<li>' + inline(m[1]) + '</li>'; return; }
      if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(l))) { fecharPar(); if (lista !== 'ol') { fecharLista(); html += '<ol>'; lista = 'ol'; } html += '<li>' + inline(m[1]) + '</li>'; return; }
      // linha recuada logo depois de um item continua o item
      if (lista && /^\s{2,}\S/.test(l) && /<\/li>$/.test(html)) { html = html.replace(/<\/li>$/, ' ' + inline(l.trim()) + '</li>'); return; }
      fecharLista(); par.push(l);
    });
    fecharPar(); fecharLista();
    return html;
  }

  // ---------- telas ----------
  function mostrar(qual) {
    $('entrar').hidden = qual !== 'entrar';
    $('chat').hidden = qual !== 'chat';
    if (qual === 'entrar') setTimeout(function () { $('email').focus(); }, 50);
    if (qual === 'chat') setTimeout(function () { $('pergunta').focus(); }, 50);
  }

  var EXTRAS = {
    'analytics#operacao': 'Quais anúncios precisam de atenção?',
    'analytics#promocoes': 'Vale a pena aderir a alguma promoção hoje?',
    'analytics#acompanhamento': 'Que promoção vence nos próximos dias?',
    'analytics#compras': 'O que preciso pedir na próxima importação?',
    'analytics#custos': 'Como digito um custo que não está no Tiny?',
    'analytics#hoje': 'Onde estou perdendo o Buy Box?',
    'analytics#radar': 'Qual produto novo parece mais promissor?',
    'ocorrencias#devolucoes': 'Como confiro uma devolução que chegou?',
    'ocorrencias#ocorrencias': 'Quais casos estão sem responsável?',
    'pedidos': 'Tem pedido com despacho vencendo hoje?',
    'etiquetas': 'Por que uma etiqueta não aparece aqui?',
    'bot': 'Quantas perguntas estão sem resposta?',
    'actions': 'Quando vale a pena recriar um anúncio?',
    'backup': 'O backup está em dia?'
  };
  function sugestoes() {
    var lista = ['Como funciona esta tela?', 'O que precisa de atenção aqui?', 'Me dá dicas para melhorar'];
    var extra = EXTRAS[tela] || EXTRAS[tela.split('#')[0]];
    if (extra) lista.splice(1, 0, extra);
    if (!tela) lista = ['Como a operação está hoje?', 'Quais são os sistemas da MCS?', 'O que preciso fazer agora?'];
    var caixa = $('sugestoes');
    caixa.innerHTML = '';
    lista.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.textContent = s;
      b.addEventListener('click', function () { enviar(s); });
      caixa.appendChild(b);
    });
  }
  function atualizarContexto() {
    $('contexto').innerHTML = tela
      ? 'Você está em: <b>' + esc(nomeTela || tela) + '</b>'
      : 'Pergunte sobre qualquer sistema da MCS.';
    sugestoes();
  }

  function adicionar(tipo, conteudo, html) {
    var d = document.createElement('div');
    d.className = 'msg ' + tipo;
    if (html) d.innerHTML = conteudo; else d.textContent = conteudo;
    $('mensagens').appendChild(d);
    $('mensagens').scrollTop = $('mensagens').scrollHeight;
    return d;
  }
  function boasVindas() {
    $('mensagens').innerHTML = '';
    var d = document.createElement('div');
    d.className = 'boas';
    d.innerHTML = 'Oi' + (usuario && usuario.nome ? ', <strong>' + esc(usuario.nome.split(' ')[0]) + '</strong>' : '') +
      '! Pergunte como funciona uma tela, como fazer um processo ou peça dicas com os dados de agora. Eu só leio os sistemas: não mudo nada.';
    $('mensagens').appendChild(d);
  }

  function enviar(texto) {
    texto = String(texto || '').trim();
    if (!texto || ocupado) return;
    ocupado = true;
    $('enviar').disabled = true;
    $('sugestoes').hidden = true;
    adicionar('eu', texto);
    $('pergunta').value = '';
    ajustarAltura();
    var espera = adicionar('ia pensando', 'Consultando os sistemas<span class="pontos"></span>', true);
    api('/chat/api/perguntar', { pergunta: texto, tela: tela, nome: nomeTela })
      .then(function (r) { espera.remove(); adicionar('ia', markdown(r.texto), true); })
      .catch(function (e) {
        espera.remove();
        if (e.status === 401) { guardarToken(''); usuario = null; mostrar('entrar'); $('erro-entrar').textContent = e.message; return; }
        adicionar('erro', e.message || 'Não consegui responder.');
      })
      .then(function () { ocupado = false; $('enviar').disabled = false; $('pergunta').focus(); });
  }

  function ajustarAltura() {
    var t = $('pergunta');
    t.style.height = 'auto';
    t.style.height = Math.min(140, t.scrollHeight + 2) + 'px';
  }

  // ---------- eventos ----------
  $('form-entrar').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var b = $('botao-entrar');
    $('erro-entrar').textContent = '';
    b.disabled = true; b.textContent = 'Entrando…';
    api('/chat/api/entrar', { email: $('email').value, senha: $('senha').value })
      .then(function (r) {
        guardarToken(r.token);
        usuario = r.usuario;
        $('senha').value = '';
        iniciarChat();
      })
      .catch(function (e) { $('erro-entrar').textContent = e.message; })
      .then(function () { b.disabled = false; b.textContent = 'Entrar'; });
  });
  $('form-pergunta').addEventListener('submit', function (ev) { ev.preventDefault(); enviar($('pergunta').value); });
  $('pergunta').addEventListener('input', ajustarAltura);
  $('pergunta').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); enviar($('pergunta').value); }
  });
  $('nova').addEventListener('click', function () {
    api('/chat/api/esquecer', {}).catch(function () { /* tanto faz */ });
    boasVindas(); $('sugestoes').hidden = false; $('pergunta').focus();
  });
  $('sair').addEventListener('click', function () { guardarToken(''); usuario = null; boasVindas(); mostrar('entrar'); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && window.parent !== window) window.parent.postMessage({ tipo: 'mcs-ia-fechar' }, '*');
  });
  // O painel avisa quando a pessoa troca de tela com o chat aberto.
  window.addEventListener('message', function (ev) {
    if (!origemPermitida(ev.origin) || !ev.data || ev.data.tipo !== 'mcs-tela') return;
    var nova = String(ev.data.tela || '').slice(0, 60);
    if (nova === tela && String(ev.data.nome || '') === nomeTela) return;
    tela = nova; nomeTela = String(ev.data.nome || '').slice(0, 80);
    atualizarContexto();
    $('sugestoes').hidden = false;
  });

  function iniciarChat() {
    $('quem').textContent = usuario ? usuario.nome + (usuario.perfil === 'gerente' ? ' · Gerente' : ' · Atendimento') : '';
    boasVindas();
    atualizarContexto();
    $('sugestoes').hidden = false;
    mostrar('chat');
  }

  if (!lerToken()) { mostrar('entrar'); return; }
  api('/chat/api/eu')
    .then(function (u) { usuario = u; iniciarChat(); })
    .catch(function () { guardarToken(''); mostrar('entrar'); });
})();
