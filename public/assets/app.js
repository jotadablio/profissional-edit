// Funções comuns da área do cliente.
(function () {
  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || (opts.json ? 'POST' : 'GET'), headers: {}, credentials: 'same-origin', cache: 'no-store' };
    if (opts.json) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(opts.json); }
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401 && d.login && !opts.noRedirect) {
          location.replace('/entrar/?volta=' + encodeURIComponent(location.pathname + location.search));
          throw new Error('login');
        }
        if (!r.ok) { var e = new Error(d.error || 'Erro ' + r.status); e.status = r.status; e.data = d; throw e; }
        return d;
      });
    });
  }
  var brl = function (v) { return 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var date = function (iso) { return iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'; };
  var dateTime = function (iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function logout() {
    api('/api/sair', { json: {}, noRedirect: true }).catch(function () {}).then(function () { location.href = '/'; });
  }
  // 8.1 -> "8,1"; 1 -> "1"
  var cred = function (n) { var v = Math.round(Number(n) * 100) / 100; return String(v).replace('.', ','); };
  var credTxt = function (n) { return cred(n) + (Math.abs(n) < 2 ? ' crédito' : ' créditos'); };
  window.PE = { api: api, brl: brl, date: date, dateTime: dateTime, esc: esc, logout: logout, cred: cred, credTxt: credTxt };
})();
