/* 여름불교학교 신청·관리 - 공통 스크립트 (신청 페이지와 관리자 페이지가 함께 씁니다) */
(function () {
  'use strict';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function show(el) { if (el) el.hidden = false; }
  function hide(el) { if (el) el.hidden = true; }

  function esc(v) {
    return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (ch) {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  }

  function comma(n) {
    var v = Math.round(Number(n) || 0);
    var neg = v < 0;
    var s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + s;
  }

  var fmt = {
    num: function (n) { return comma(n); },
    won: function (n) { return comma(n) + '원'; },
    pct: function (part, total) {
      if (!total) return '0%';
      return (Math.round(part / total * 1000) / 10).toFixed(1) + '%';
    }
  };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function shortStamp(s) {
    var str = String(s || '');
    return str.replace(/:\d{2}$/, '');
  }

  function nowStampClient() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function daysInMonth(year, month) {
    var table = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month < 1 || month > 12) return 0;
    if (month === 2) {
      var leap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
      return leap ? 29 : 28;
    }
    return table[month - 1];
  }

  function isValidDate(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m) return false;
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
    if (mo < 1 || mo > 12) return false;
    return d >= 1 && d <= daysInMonth(y, mo);
  }

  function gasUrl() {
    return String(window.TSS_GAS_URL || '').trim();
  }

  function hasServer() {
    return !!gasUrl() || (typeof google !== 'undefined' && google && google.script && google.script.run);
  }

  /* 공통 서버 어댑터: window.TSS_GAS_URL(config.js)이 있으면 fetch POST,
     없으면 google.script.run 폴백(Apps Script 안에서 열었을 때) */
  function callServer(fnName) {
    var args = Array.prototype.slice.call(arguments, 1);
    var url = gasUrl();
    if (url) {
      return fetch(url, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: fnName, args: args })
      }).then(function (resp) {
        if (!resp.ok) throw new Error('서버 응답이 올바르지 않습니다 (HTTP ' + resp.status + ').');
        return resp.text();
      }).then(function (txt) {
        var data = null;
        try { data = JSON.parse(txt); } catch (e1) { data = null; }
        if (!data || typeof data !== 'object') throw new Error('서버 응답을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.');
        if (data.ok === true) return data.data;
        return { ok: false, code: data.code, message: data.message || data.error || '요청을 처리하지 못했습니다.', errors: data.errors };
      });
    }
    if (typeof google !== 'undefined' && google && google.script && google.script.run) {
      return new Promise(function (resolve, reject) {
        try {
          google.script.run
            .withSuccessHandler(function (res) { resolve(res); })
            .withFailureHandler(function (err) { reject(err || new Error('서버 오류')); })
            .api(args[0], args[1] || {});
        } catch (e) {
          reject(e);
        }
      });
    }
    return Promise.reject(new Error('구글 시트 연동 주소가 아직 설정되지 않았습니다. config.js에 Apps Script 웹 앱 주소(/exec)를 넣어 주세요.'));
  }

  function callApi(action, payload) {
    return callServer('api', action, payload || {});
  }

  // ---------------------------------------------------------------------------
  // 알림·모달
  // ---------------------------------------------------------------------------

  var toastTimer = null;
  function toast(msg, isErr) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast ' + (isErr ? 'err' : 'ok');
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3600);
  }

  function closeModal() {
    var m = $('#modal');
    if (!m) return;
    m.hidden = true;
    $('#modalBody').innerHTML = '';
    $('#modalActions').innerHTML = '';
  }

  function openModal(opts) {
    $('#modalTitle').textContent = opts.title || '';
    $('#modalBody').innerHTML = opts.body || '';
    var actions = $('#modalActions');
    actions.innerHTML = '';
    (opts.actions || []).forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + (a.cls || 'btn-ghost');
      b.textContent = a.label;
      b.addEventListener('click', function () { if (a.onClick) a.onClick(); });
      actions.appendChild(b);
    });
    $('#modal').hidden = false;
    if (opts.onOpen) opts.onOpen();
  }

  function infoDialog(title, bodyHtml) {
    openModal({
      title: title,
      body: bodyHtml,
      actions: [{ label: '확인', cls: 'btn-primary', onClick: closeModal }]
    });
  }

  function confirmDialog(title, message, okLabel, onOk) {
    openModal({
      title: title,
      body: '<p>' + esc(message) + '</p>',
      actions: [
        { label: '취소', cls: 'btn-ghost', onClick: closeModal },
        { label: okLabel || '확인', cls: 'btn-primary', onClick: function () { closeModal(); onOk(); } }
      ]
    });
  }


  window.TSS = {
    $: $, $all: $all, show: show, hide: hide, esc: esc, comma: comma, fmt: fmt,
    pad2: pad2, shortStamp: shortStamp, nowStampClient: nowStampClient,
    daysInMonth: daysInMonth, isValidDate: isValidDate,
    gasUrl: gasUrl, hasServer: hasServer, callServer: callServer, callApi: callApi,
    toast: toast, closeModal: closeModal, openModal: openModal, infoDialog: infoDialog, confirmDialog: confirmDialog
  };
})();
