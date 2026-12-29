// Envio de vídeo em partes (usado na página do pedido e no painel).
// O arquivo é dividido em partes de 25 MB, enviadas 3 por vez, com até 4 tentativas cada.
(function () {
  function fmtMB(bytes) { return (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0).replace('.', ',') + ' MB'; }
  // Tipo do arquivo. Alguns celulares não informam: nesse caso vale a extensão.
  var TIPOS = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif', svg: 'image/svg+xml',
    pdf: 'application/pdf', mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', '3gp': 'video/3gpp', avi: 'video/x-msvideo' };
  function tipoDe(f) {
    if (/^(video|image)\//.test(f.type) || f.type === 'application/pdf') return f.type;
    return !f.type || f.type === 'application/octet-stream' ? TIPOS[(f.name.split('.').pop() || '').toLowerCase()] || '' : f.type;
  }
  function fmtDur(s) { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

  // Lê a duração no próprio aparelho. Alguns formatos não abrem no navegador: devolve null.
  function duration(file) {
    return new Promise(function (resolve) {
      var v = document.createElement('video'), url = URL.createObjectURL(file), done = false;
      var finish = function (d) { if (done) return; done = true; URL.revokeObjectURL(url); resolve(d); };
      v.preload = 'metadata';
      v.muted = true;
      v.onloadedmetadata = function () { finish(isFinite(v.duration) && v.duration > 0 ? v.duration : null); };
      v.onerror = function () { finish(null); };
      setTimeout(function () { finish(null); }, 8000);
      v.src = url;
    });
  }

  function putPart(url, blob, headers, onProgress) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open('PUT', url);
      Object.keys(headers || {}).forEach(function (k) { x.setRequestHeader(k, headers[k]); });
      x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded); };
      x.onload = function () {
        var d = {}; try { d = JSON.parse(x.responseText); } catch (e) {}
        if (x.status >= 200 && x.status < 300 && d.etag) resolve(d);
        else { var err = new Error(d.error || 'Falha no envio (' + x.status + ')'); err.status = x.status; reject(err); }
      };
      x.onerror = function () { reject(new Error('Conexão interrompida')); };
      x.send(blob);
    });
  }

  function postJson(url, body, headers) {
    return fetch(url, {
      method: 'POST',
      headers: Object.assign({ 'content-type': 'application/json' }, headers || {}),
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var e = new Error(d.error || 'Erro ' + r.status); e.status = r.status; e.data = d; throw e; }
        return d;
      });
    });
  }

  // opts: file, start {url, body}, partUrl(n, respostaDoInicio), complete {url, body}, headers, onProgress(fração 0..1)
  function upload(opts) {
    var file = opts.file, headers = opts.headers || {};
    return postJson(opts.start.url, opts.start.body, headers).then(function (st) {
      var size = st.partSize, total = st.partes, loaded = {}, parts = [], next = 1;
      var report = function () {
        var sum = 0; Object.keys(loaded).forEach(function (k) { sum += loaded[k]; });
        if (opts.onProgress) opts.onProgress(Math.min(sum / file.size, 0.999));
      };
      function sendOne(n, attempt) {
        var blob = file.slice((n - 1) * size, Math.min(n * size, file.size));
        return putPart(opts.partUrl(n, st), blob, headers, function (b) { loaded[n] = b; report(); })
          .then(function (p) { loaded[n] = blob.size; report(); parts.push({ partNumber: p.partNumber, etag: p.etag }); })
          .catch(function (e) {
            if (attempt >= 4 || (e.status && e.status < 500 && e.status !== 408 && e.status !== 429)) throw e;
            loaded[n] = 0;
            return new Promise(function (r) { setTimeout(r, 1500 * attempt); }).then(function () { return sendOne(n, attempt + 1); });
          });
      }
      function worker() {
        if (next > total) return Promise.resolve();
        var n = next++;
        return sendOne(n, 1).then(worker);
      }
      var lanes = [];
      for (var i = 0; i < Math.min(3, total); i++) lanes.push(worker());
      return Promise.all(lanes).then(function () {
        var body = Object.assign({}, opts.complete.body, st.id ? { id: st.id } : {}, { parts: parts });
        return postJson(opts.complete.url, body, headers);
      }).then(function (d) { if (opts.onProgress) opts.onProgress(1); return d; });
    });
  }

  window.PEEnvio = { upload: upload, duration: duration, tipoDe: tipoDe, postJson: postJson, fmtMB: fmtMB, fmtDur: fmtDur };
})();
