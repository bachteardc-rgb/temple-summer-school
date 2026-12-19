/* 여름불교학교 신청 - 보호자 신청 페이지 스크립트 */
(function () {
  'use strict';

  var $ = TSS.$, $all = TSS.$all, show = TSS.show, hide = TSS.hide, esc = TSS.esc, comma = TSS.comma, fmt = TSS.fmt,
    pad2 = TSS.pad2, shortStamp = TSS.shortStamp, nowStampClient = TSS.nowStampClient,
    daysInMonth = TSS.daysInMonth, isValidDate = TSS.isValidDate,
    gasUrl = TSS.gasUrl, hasServer = TSS.hasServer, callServer = TSS.callServer, callApi = TSS.callApi,
    toast = TSS.toast;

  var MIN_CHILDREN = 1;
  var MAX_CHILDREN = 6;
  var AGE_RECOMMEND_MIN = 3;
  var AGE_RECOMMEND_MAX = 15;

  var state = {
    view: 'public',
    notConnected: false,
    config: null,
    initialized: true,
    publicMode: 'form',
    receipt: null,
    waitReceipt: null,
    closedMessage: '',
    childSeq: 0
  };

  function phoneDigits(input) {
    return String(input && input.value ? input.value : '').replace(/\D/g, '').slice(0, 8);
  }

  // ---------------------------------------------------------------------------
  // 공개 화면: 쪽지·안내
  // ---------------------------------------------------------------------------

  function offlineConfig() {
    return {
      templeName: '[사찰명]', eventName: '여름불교학교', eventWhen: '', eventPlace: '',
      bankName: '[은행명]', accountNumber: '[계좌번호]', accountHolder: '[예금주]',
      feePerChild: 20000, capacity: 200, payGuide: '', applyGuide: '',
      appliedFamilies: 0, appliedChildren: 0, remaining: 200, isFull: false
    };
  }

  /* config.js 에 구글 시트 연동 주소가 없을 때: 오류 없이 안내 띠와 빈 공개 화면만 보여 준다. */
  function renderNotConnected() {
    state.notConnected = true;
    state.config = offlineConfig();
    state.initialized = false;
    state.bootMessage = '관리자가 구글 시트 연동 주소(config.js)를 넣으면 이곳에 신청서가 열립니다.';
    var banner = $('#gasUrlNotice');
    if (banner) banner.hidden = false;
    if (state.view === 'public') renderPublic();
  }

  function loadBootstrap() {
    if (!hasServer()) { renderNotConnected(); return Promise.resolve(); }
    return callApi('bootstrap', {}).then(function (res) {
      if (!res || !res.ok) {
        toast('신청 정보를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.', true);
        return;
      }
      state.config = res.config;
      state.initialized = res.initialized !== false;
      state.bootMessage = res.message || '';
      if (state.view === 'public') renderPublic();
    }).catch(function () {
      toast('서버와 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.', true);
    });
  }

  function capacityHtml(cfg) {
    var pct = cfg.capacity > 0 ? Math.min(100, Math.round((cfg.appliedChildren / cfg.capacity) * 1000) / 10) : 0;
    var full = !!cfg.isFull;
    return '' +
      '<div class="status-top">' +
        '<span class="badge ' + (full ? 'badge-full' : 'badge-ok') + '">' + (full ? '신청 마감' : '신청 접수 중') + '</span>' +
        '<span class="status-event">' + esc(cfg.eventName) + (cfg.eventWhen ? ' · ' + esc(cfg.eventWhen) : '') + (cfg.eventPlace ? ' · ' + esc(cfg.eventPlace) : '') + '</span>' +
      '</div>' +
      '<p class="status-guide">' + esc(cfg.applyGuide) + '</p>' +
      '<div class="progress-row">' +
        '<div class="progress" role="img" aria-label="정원 대비 신청 아동 수"><i style="width:' + pct + '%"></i></div>' +
        '<span class="progress-text"><strong>' + comma(cfg.appliedChildren) + '</strong> / ' + comma(cfg.capacity) + '명</span>' +
      '</div>' +
      '<p class="status-sub">신청 가족 ' + comma(cfg.appliedFamilies) + '가족 · ' + (full ? '정원이 차서 지금은 대기자만 등록할 수 있습니다.' : '남은 자리 ' + comma(cfg.remaining) + '명') + '</p>';
  }

  function fillAccountBox(cfg) {
    $('#accTemple').textContent = cfg.templeName;
    $('#accBank').textContent = cfg.bankName;
    $('#accNumber').textContent = cfg.accountNumber;
    $('#accHolder').textContent = cfg.accountHolder;
    $('#accFee').textContent = '아동 1인당 ' + fmt.won(cfg.feePerChild);
    $('#accGuide').textContent = cfg.payGuide || '';
  }

  function renderPublic() {
    var cfg = state.config;
    if (!cfg) return;
    show($('#publicView'));
    $('#pubTemple').textContent = cfg.templeName || '';
    $('#pubEvent').textContent = cfg.eventName || '여름불교학교';
    document.title = (cfg.eventName || '여름불교학교') + ' 신청';
    fillAccountBox(cfg);
    updateFee();

    var initNotice = $('#initNotice');
    if (state.notConnected) {
      initNotice.hidden = false;
      initNotice.textContent = state.bootMessage;
      $('#capacityCard').innerHTML = '<div class="status-top"><span class="badge badge-full">서버 연결 전</span></div><p class="status-sub">구글 시트 연동 주소를 넣으면 신청 현황과 신청서가 여기에 나타납니다.</p>';
      hide($('#applyWrap'));
      hide($('#closedWrap'));
      hide($('#doneWrap'));
      return;
    }
    if (!state.initialized) {
      initNotice.hidden = false;
      initNotice.textContent = state.bootMessage || '초기 설정이 필요합니다. Apps Script 편집기에서 setupAll()을 한 번 실행해 주세요.';
      $('#capacityCard').innerHTML = '<div class="status-top"><span class="badge badge-full">초기 설정 전</span></div><p class="status-sub">관리자가 초기 설정을 마치면 신청서를 받을 수 있습니다.</p>';
      hide($('#applyWrap'));
      hide($('#closedWrap'));
      hide($('#doneWrap'));
      return;
    }
    initNotice.hidden = true;
    $('#capacityCard').innerHTML = capacityHtml(cfg);

    if (state.publicMode === 'done' && state.receipt) {
      hide($('#applyWrap'));
      hide($('#closedWrap'));
      var dw = $('#doneWrap');
      dw.innerHTML = renderReceipt(state.receipt);
      dw.hidden = false;
      return;
    }

    hide($('#doneWrap'));
    if (cfg.isFull) {
      hide($('#applyWrap'));
      $('#closedWrap').hidden = false;
      $('#closedMsg').textContent = state.closedMessage || '정원이 모두 차서 지금은 신청서를 받을 수 없습니다. 자리가 생기면 연락드릴 수 있도록 아래에서 대기자로 등록해 주세요.';
      $('#closedNumbers').textContent = '정원 ' + comma(cfg.capacity) + '명 · 신청 ' + comma(cfg.appliedChildren) + '명 · 신청 가족 ' + comma(cfg.appliedFamilies) + '가족';
      if (state.publicMode === 'waitDone' && state.waitReceipt) {
        hide($('#waitForm'));
        var wd = $('#waitDone');
        wd.innerHTML = renderWaitReceipt(state.waitReceipt);
        wd.hidden = false;
      } else {
        show($('#waitForm'));
        hide($('#waitDone'));
      }
    } else {
      show($('#applyWrap'));
      hide($('#closedWrap'));
    }
  }

  function renderReceipt(r) {
    var kidsHtml = (r.children || []).map(function (c) {
      return '<li>' + esc(c.name) + ' (' + esc(c.gender) + ', ' + c.age + '세)</li>';
    }).join('');
    return '' +
      '<div class="card done-card">' +
        '<div class="done-head"><span class="badge badge-ok">접수 완료</span><h2>신청이 접수되었습니다</h2></div>' +
        '<p class="done-lead">입금 확인은 직원이 확인한 뒤 처리됩니다. 아래 접수 내용을 확인해 주세요.</p>' +
        '<dl class="receipt-grid">' +
          '<div><dt>접수번호</dt><dd class="receipt-no">' + esc(r.familyId) + '</dd></div>' +
          '<div><dt>접수 일시</dt><dd>' + esc(shortStamp(r.appliedAt)) + '</dd></div>' +
          '<div><dt>보호자</dt><dd>' + esc(r.guardianName) + ' (' + esc(r.guardianPhone) + ')</dd></div>' +
          '<div><dt>자녀 수</dt><dd>' + comma(r.childCount) + '명</dd></div>' +
          '<div><dt>총 참가비</dt><dd><strong>' + fmt.won(r.fee) + '</strong></dd></div>' +
          '<div><dt>입금자명</dt><dd>' + esc(r.depositor) + '</dd></div>' +
          '<div><dt>입금일자</dt><dd>' + esc(r.depositDate) + '</dd></div>' +
        '</dl>' +
        '<ul class="receipt-kids">' + kidsHtml + '</ul>' +
        '<p class="field-hint">신청 내용을 바꾸려면 사찰 사무실로 연락해 주세요. 개인정보는 행사 운영과 보험 가입 목적으로만 사용하며 행사 종료 후 즉시 파기합니다.</p>' +
        '<div class="submit-row"><button type="button" class="btn btn-primary" id="newApplyBtn">새 신청서 작성</button></div>' +
      '</div>';
  }

  function renderWaitReceipt(r) {
    return '' +
      '<div class="card done-card">' +
        '<div class="done-head"><span class="badge badge-ok">대기자 등록 완료</span><h2>대기자로 등록되었습니다</h2></div>' +
        '<p class="done-lead">자리가 생기면 등록하신 연락처로 순서대로 연락드립니다.</p>' +
        '<dl class="receipt-grid">' +
          '<div><dt>대기번호</dt><dd class="receipt-no">' + esc(r.waitNo) + '</dd></div>' +
          '<div><dt>등록 일시</dt><dd>' + esc(shortStamp(r.at)) + '</dd></div>' +
        '</dl>' +
        '<div class="submit-row"><button type="button" class="btn btn-primary" id="waitBackBtn">확인</button></div>' +
      '</div>';
  }

  // ---------------------------------------------------------------------------
  // 공개 화면: 신청서
  // ---------------------------------------------------------------------------

  function childCardHtml(cid, num) {
    return '' +
    '<div class="child-card" data-cid="' + cid + '">' +
      '<div class="child-head"><h3 class="child-title">자녀 ' + num + '</h3>' +
        '<button type="button" class="btn btn-sm btn-ghost child-remove" data-remove="' + cid + '">삭제</button></div>' +
      '<div class="form-grid">' +
        '<div class="field"><label for="' + cid + '_name">아동 성명 <span class="tag-req">필수</span></label>' +
          '<input class="input" id="' + cid + '_name" data-field="name" maxlength="30" autocomplete="off" placeholder="아동 이름">' +
          '<p class="field-error" data-err="' + cid + '.name"></p></div>' +
        '<div class="field"><span class="label" id="' + cid + '_glabel">성별 <span class="tag-req">필수</span></span>' +
          '<div class="seg" role="radiogroup" aria-labelledby="' + cid + '_glabel">' +
            '<label class="seg-opt"><input type="radio" name="gender_' + cid + '" value="남"><span>남</span></label>' +
            '<label class="seg-opt"><input type="radio" name="gender_' + cid + '" value="여"><span>여</span></label>' +
          '</div><p class="field-error" data-err="' + cid + '.gender"></p></div>' +
        '<div class="field"><label for="' + cid + '_age">나이 <span class="tag-req">필수</span></label>' +
          '<div class="age-row"><input class="input" id="' + cid + '_age" type="number" inputmode="numeric" min="1" max="19" data-field="age" placeholder="3~15세 권장"><span class="age-unit">세</span></div>' +
          '<p class="field-hint">주민등록번호를 입력하면 생년월일로 만 나이를 자동으로 채웁니다. 직접 고쳐도 됩니다.</p>' +
          '<p class="field-warn" data-warn="' + cid + '.age"></p><p class="field-error" data-err="' + cid + '.age"></p></div>' +
        '<div class="field"><label for="' + cid + '_rrn">주민등록번호 <span class="tag-req">필수</span> <span class="tag-info">행사보험용</span></label>' +
          '<input class="input rrn-input" id="' + cid + '_rrn" inputmode="numeric" maxlength="14" data-field="rrn" placeholder="앞 6자리-뒷 7자리" autocomplete="off">' +
          '<p class="field-hint">앞 6자리를 입력하면 -가 자동으로 들어갑니다.</p><p class="field-error" data-err="' + cid + '.rrn"></p></div>' +
        '<div class="field"><label for="' + cid + '_org">소속 <span class="tag-opt">선택</span></label>' +
          '<input class="input" id="' + cid + '_org" data-field="org" list="orgList" maxlength="40" placeholder="예: 어린이집, 유치원, 초등학교" autocomplete="off"><p class="field-error" data-err="' + cid + '.org"></p></div>' +
        '<div class="field"><label for="' + cid + '_grade">학년 <span class="tag-opt">선택</span></label>' +
          '<input class="input" id="' + cid + '_grade" data-field="grade" maxlength="20" placeholder="예: 유아부, 1학년" autocomplete="off"><p class="field-error" data-err="' + cid + '.grade"></p></div>' +
        '<div class="field"><label for="' + cid + '_phone">아동 전화번호 <span class="tag-opt">선택</span></label>' +
          '<div class="phone-group"><span class="phone-prefix">010-</span><input id="' + cid + '_phone" class="phone-input" inputmode="numeric" maxlength="9" data-field="phone" placeholder="없으면 비워 두세요"></div>' +
          '<p class="field-hint">전화가 없는 아동은 비워 두어도 됩니다.</p><p class="field-error" data-err="' + cid + '.phone"></p></div>' +
      '</div>' +
    '</div>';
  }

  function addChildInternal(scrollToIt) {
    var list = $('#childrenList');
    var n = $all('.child-card', list).length;
    if (n >= MAX_CHILDREN) return false;
    state.childSeq += 1;
    var cid = 'c' + state.childSeq;
    list.insertAdjacentHTML('beforeend', childCardHtml(cid, n + 1));
    updateChildNumbers();
    updateFee();
    if (scrollToIt) {
      var card = list.querySelector('.child-card[data-cid="' + cid + '"]');
      if (card) { try { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* 무시 */ } }
    }
    return true;
  }

  function tryAddChild() {
    var n = $all('.child-card', $('#childrenList')).length;
    if (n >= MAX_CHILDREN) {
      var err = $('#applyForm').querySelector('[data-err="children"]');
      if (err) err.textContent = '자녀는 최대 6명까지 입력할 수 있습니다.';
      return false;
    }
    var errEl = $('#applyForm').querySelector('[data-err="children"]');
    if (errEl) errEl.textContent = '';
    return addChildInternal(true);
  }

  function updateChildNumbers() {
    var cards = $all('#childrenList .child-card');
    cards.forEach(function (card, i) {
      var t = card.querySelector('.child-title');
      if (t) t.textContent = '자녀 ' + (i + 1);
      var g = card.querySelector('.seg');
      if (g) g.setAttribute('aria-label', '자녀 ' + (i + 1) + ' 성별');
    });
    updateAddButton();
  }

  function updateAddButton() {
    var cards = $all('#childrenList .child-card');
    var n = cards.length;
    var btn = $('#addChildBtn');
    var hint = $('#addChildHint');
    if (btn) btn.disabled = n >= MAX_CHILDREN;
    if (hint) hint.textContent = n >= MAX_CHILDREN ? '현재 ' + n + '명 · 최대 6명까지 입력할 수 있습니다.' : '현재 ' + n + '명 / 최대 6명';
    cards.forEach(function (card) {
      var rm = card.querySelector('.child-remove');
      if (rm) {
        rm.disabled = n <= MIN_CHILDREN;
        rm.title = n <= MIN_CHILDREN ? '자녀는 최소 1명이어야 합니다.' : '';
      }
    });
  }

  function updateFee() {
    var n = $all('#childrenList .child-card').length || 1;
    var per = state.config ? state.config.feePerChild : 20000;
    var total = n * per;
    var ft = $('#feeTotal'), fc = $('#feeCalc');
    if (ft) ft.textContent = fmt.won(total);
    if (fc) fc.textContent = '자녀 ' + n + '명 × ' + fmt.won(per);
  }

  function updateAgeWarning(card) {
    if (!card) return;
    var ageInput = card.querySelector('[data-field="age"]');
    var warn = card.querySelector('.field-warn');
    if (!ageInput || !warn) return;
    var raw = ageInput.value.trim();
    var msg = '';
    if (raw !== '' && /^\d+$/.test(raw)) {
      var a = parseInt(raw, 10);
      if (a >= 1 && a <= 19 && (a < AGE_RECOMMEND_MIN || a > AGE_RECOMMEND_MAX)) {
        msg = '3~15세 권장 대상입니다. 나이를 다시 확인해 주세요.';
      }
    }
    warn.textContent = msg;
  }

  function calcAgeFromRrnDigits(digits) {
    if (digits.length < 6) return null;
    var yy = parseInt(digits.slice(0, 2), 10);
    var mm = parseInt(digits.slice(2, 4), 10);
    var dd = parseInt(digits.slice(4, 6), 10);
    if (mm < 1 || mm > 12) return null;
    var back = digits.charAt(6);
    var century = (back === '1' || back === '2') ? 1900 : 2000;
    var year = century + yy;
    if (!(dd >= 1 && dd <= daysInMonth(year, mm))) return null;
    var today = new Date();
    var age = today.getFullYear() - year;
    var m = today.getMonth() + 1, d = today.getDate();
    if (m < mm || (m === mm && d < dd)) age -= 1;
    return age;
  }

  function formatPhoneInput(input) {
    var digits = String(input.value || '').replace(/\D/g, '').slice(0, 8);
    var out = digits.length > 4 ? digits.slice(0, 4) + '-' + digits.slice(4) : digits;
    if (input.value !== out) input.value = out;
  }

  function formatRrnInput(input) {
    var prevDigits = String(input.dataset.prev || '').replace(/\D/g, '');
    var digits = String(input.value || '').replace(/\D/g, '').slice(0, 13);
    var out = digits;
    if (digits.length > 6) out = digits.slice(0, 6) + '-' + digits.slice(6);
    else if (digits.length === 6 && prevDigits.length === 5) out = digits + '-';
    input.dataset.prev = out;
    if (input.value !== out) input.value = out;

    var card = input.closest('.child-card');
    if (card && digits.length >= 6) {
      var age = calcAgeFromRrnDigits(digits);
      if (age !== null && age >= 0 && age <= 100) {
        var ageInput = card.querySelector('[data-field="age"]');
        if (ageInput) {
          ageInput.value = String(age);
          updateAgeWarning(card);
        }
      }
    }
  }

  function checkRrnDigits(raw) {
    var d = String(raw || '').replace(/\D/g, '');
    if (d.length !== 13) return { ok: false, message: '주민등록번호는 6자리-7자리, 숫자 13자리를 입력해 주세요.' };
    var yy = parseInt(d.slice(0, 2), 10), mm = parseInt(d.slice(2, 4), 10), dd = parseInt(d.slice(4, 6), 10);
    if (mm < 1 || mm > 12) return { ok: false, message: '생년월일의 월(01~12)이 올바르지 않습니다.' };
    var back = d.charAt(6);
    var year = ((back === '1' || back === '2') ? 1900 : 2000) + yy;
    if (!(dd >= 1 && dd <= daysInMonth(year, mm))) return { ok: false, message: '생년월일의 일자가 해당 월에 없습니다.' };
    if (!(back >= '1' && back <= '4')) return { ok: false, message: '주민등록번호 뒷자리 첫 숫자는 1~4만 입력할 수 있습니다.' };
    return { ok: true, value: d.slice(0, 6) + '-' + d.slice(6) };
  }

  function clearErrorForInput(t) {
    if (!t || !t.closest) return;
    var field = t.closest('.field');
    if (field) {
      var err = field.querySelector('.field-error');
      if (err) err.textContent = '';
      $all('.is-invalid', field).forEach(function (el) { el.classList.remove('is-invalid'); });
    }
    if (t.type === 'checkbox') {
      var ids = { consent1: 'consent1', consent2: 'consent2', paidConfirm: 'paidConfirm' };
      var form = t.closest('form');
      if (form && ids[t.id]) {
        var e = form.querySelector('[data-err="' + ids[t.id] + '"]');
        if (e) e.textContent = '';
      }
    }
    if (t.type === 'radio') {
      var card = t.closest('.child-card');
      if (card) {
        var ge = card.querySelector('.seg');
        if (ge) ge.classList.remove('is-invalid');
        var fe = card.querySelector('.field-error[data-err$=".gender"]');
        if (fe) fe.textContent = '';
      }
    }
  }

  function showApplyErrors(errors, invalidEls) {
    var form = $('#applyForm');
    $all('.field-error', form).forEach(function (el) { el.textContent = ''; });
    $all('.is-invalid', form).forEach(function (el) { el.classList.remove('is-invalid'); });
    Object.keys(errors).forEach(function (k) {
      var el = form.querySelector('[data-err="' + k + '"]');
      if (el) el.textContent = errors[k];
    });
    (invalidEls || []).forEach(function (el) {
      if (el && el.classList) el.classList.add('is-invalid');
    });
  }

  function collectApplyForm() {
    var errors = {};
    var invalidEls = [];
    var firstEl = null;
    function addErr(key, msg, el) {
      if (!errors[key]) errors[key] = msg;
      if (el) { invalidEls.push(el); if (!firstEl) firstEl = el; }
    }

    if (!$('#consent1').checked) addErr('consent1', '개인정보 수집·이용에 동의해 주세요.', $('#consent1'));
    if (!$('#consent2').checked) addErr('consent2', '만 14세 미만 아동의 법정대리인(보호자)임을 확인해 주세요.', $('#consent2'));

    var gName = $('#guardianName').value.trim();
    if (!gName) addErr('guardianName', '보호자 성명을 입력해 주세요.', $('#guardianName'));
    var gDigits = phoneDigits($('#guardianPhone'));
    if (gDigits.length !== 8) addErr('guardianPhone', '보호자 전화번호는 010 뒤 숫자 8자리를 모두 입력해 주세요.', $('#guardianPhone').closest('.phone-group'));

    var cards = $all('#childrenList .child-card');
    if (cards.length < MIN_CHILDREN) addErr('children', '자녀 정보를 최소 1명 입력해 주세요.', null);
    if (cards.length > MAX_CHILDREN) addErr('children', '자녀는 최대 6명까지 입력할 수 있습니다.', null);

    var children = [];
    cards.forEach(function (card) {
      var cid = card.getAttribute('data-cid');
      var nameEl = card.querySelector('[data-field="name"]');
      var name = nameEl.value.trim();
      if (!name) addErr(cid + '.name', '아동 성명을 입력해 주세요.', nameEl);

      var genderEl = card.querySelector('input[type="radio"]:checked');
      var gender = genderEl ? genderEl.value : '';
      if (!gender) addErr(cid + '.gender', '성별(남/여)을 선택해 주세요.', card.querySelector('.seg'));

      var ageEl = card.querySelector('[data-field="age"]');
      var ageRaw = ageEl.value.trim();
      var age = NaN;
      if (ageRaw === '') addErr(cid + '.age', '나이를 입력해 주세요.', ageEl);
      else if (!/^\d+$/.test(ageRaw)) addErr(cid + '.age', '나이는 숫자로 입력해 주세요.', ageEl);
      else {
        age = parseInt(ageRaw, 10);
        if (age < 1 || age > 19) addErr(cid + '.age', '나이는 1~19세 사이로 입력해 주세요. (3~15세 권장)', ageEl);
      }

      var org = card.querySelector('[data-field="org"]').value.trim();
      var grade = card.querySelector('[data-field="grade"]').value.trim();

      var cPhoneEl = card.querySelector('[data-field="phone"]');
      var cDigits = phoneDigits(cPhoneEl);
      if (cDigits.length !== 0 && cDigits.length !== 8) addErr(cid + '.phone', '전화번호는 숫자 8자리를 모두 입력하거나 비워 두세요.', cPhoneEl.closest('.phone-group'));

      var rrnEl = card.querySelector('.rrn-input');
      var rrnCheck = checkRrnDigits(rrnEl.value);
      if (!rrnCheck.ok) addErr(cid + '.rrn', rrnCheck.message, rrnEl);

      children.push({
        name: name,
        gender: gender,
        age: isNaN(age) ? '' : String(age),
        org: org,
        grade: grade,
        phone: cDigits.length === 8 ? ('010-' + cDigits.slice(0, 4) + '-' + cDigits.slice(4)) : '',
        rrn: rrnCheck.value || ''
      });
    });

    if (!$('#paidConfirm').checked) addErr('paidConfirm', '참가비를 입금한 뒤 확인해 주세요.', $('#paidConfirm'));
    var depositor = $('#depositor').value.trim();
    if (!depositor) addErr('depositor', '입금자명을 입력해 주세요.', $('#depositor'));
    var dDate = $('#depositDate').value;
    if (!dDate) addErr('depositDate', '입금일자를 선택해 주세요.', $('#depositDate'));
    else if (!isValidDate(dDate)) addErr('depositDate', '입금일자가 올바르지 않습니다.', $('#depositDate'));

    var payload = {
      guardianName: gName,
      guardianPhone: gDigits.length === 8 ? ('010-' + gDigits.slice(0, 4) + '-' + gDigits.slice(4)) : '',
      children: children,
      consent1: $('#consent1').checked,
      consent2: $('#consent2').checked,
      paidConfirm: $('#paidConfirm').checked,
      depositor: depositor,
      depositDate: dDate
    };
    return { errors: errors, invalidEls: invalidEls, payload: payload, firstEl: firstEl };
  }

  function mapServerErrors(errors) {
    var mapped = {};
    Object.keys(errors).forEach(function (k) {
      var ck = k;
      if (k.indexOf('child.') === 0) {
        var p = k.split('.');
        var cards = $all('#childrenList .child-card');
        var card = cards[parseInt(p[1], 10)];
        if (card) ck = card.getAttribute('data-cid') + '.' + p[2];
      }
      mapped[ck] = errors[k];
    });
    return mapped;
  }

  function onSubmitApply(e) {
    if (e) e.preventDefault();
    var v = collectApplyForm();
    showApplyErrors(v.errors, v.invalidEls);
    var keys = Object.keys(v.errors);
    var alertEl = $('#formAlert');
    if (keys.length > 0) {
      alertEl.hidden = false;
      alertEl.textContent = '입력하지 않았거나 잘못된 항목이 ' + keys.length + '개 있습니다. 붉게 표시된 칸을 확인해 주세요.';
      if (v.firstEl) {
        try { v.firstEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (err) { /* 무시 */ }
        try { v.firstEl.focus({ preventScroll: true }); } catch (err2) { v.firstEl.focus(); }
      }
      return;
    }
    alertEl.hidden = true;
    var btn = $('#applySubmitBtn');
    btn.disabled = true;
    btn.textContent = '접수 중...';
    callApi('submitApplication', v.payload).then(function (res) {
      btn.disabled = false;
      btn.textContent = '신청서 제출';
      if (res && res.ok) {
        state.receipt = res;
        state.publicMode = 'done';
        state.closedMessage = '';
        if (res.config) state.config = res.config;
        renderPublic();
        window.scrollTo(0, 0);
        return;
      }
      if (res && res.code === 'FULL') {
        state.publicMode = 'closed';
        state.closedMessage = res.message || '';
        if (res.config) state.config = res.config;
        renderPublic();
        window.scrollTo(0, 0);
        return;
      }
      if (res && res.code === 'CAPACITY_EXCEEDED') {
        if (res.config) state.config = res.config;
        renderPublic();
        alertEl.hidden = false;
        alertEl.textContent = res.message || '남은 자리가 부족합니다.';
        return;
      }
      if (res && res.code === 'VALIDATION' && res.errors) {
        var mapped = mapServerErrors(res.errors);
        showApplyErrors(mapped, []);
        alertEl.hidden = false;
        alertEl.textContent = res.message || '입력 내용을 다시 확인해 주세요.';
        return;
      }
      alertEl.hidden = false;
      alertEl.textContent = (res && res.message) || '신청을 접수하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = '신청서 제출';
      alertEl.hidden = false;
      alertEl.textContent = '서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    });
  }

  function showWaitErrors(errors) {
    var form = $('#waitForm');
    $all('.field-error', form).forEach(function (el) { el.textContent = ''; });
    Object.keys(errors).forEach(function (k) {
      var el = form.querySelector('[data-werr="' + k + '"]');
      if (el) el.textContent = errors[k];
    });
  }

  function onSubmitWait(e) {
    if (e) e.preventDefault();
    var errors = {};
    var name = $('#waitName').value.trim();
    if (!name) errors.guardianName = '보호자 성명을 입력해 주세요.';
    var digits = phoneDigits($('#waitPhone'));
    if (digits.length !== 8) errors.guardianPhone = '전화번호는 010 뒤 숫자 8자리를 모두 입력해 주세요.';
    showWaitErrors(errors);
    var wa = $('#waitAlert');
    wa.hidden = true;
    if (Object.keys(errors).length > 0) return;

    var btn = $('#waitSubmitBtn');
    btn.disabled = true;
    btn.textContent = '등록 중...';
    callApi('submitWaitlist', {
      guardianName: name,
      guardianPhone: '010-' + digits.slice(0, 4) + '-' + digits.slice(4),
      childCount: parseInt($('#waitCount').value, 10),
      memo: $('#waitMemo').value.trim()
    }).then(function (res) {
      btn.disabled = false;
      btn.textContent = '대기자 등록';
      if (res && res.ok) {
        state.waitReceipt = res;
        state.publicMode = 'waitDone';
        loadBootstrap().then(function () {
          if (state.publicMode === 'waitDone') renderPublic();
          window.scrollTo(0, 0);
        });
        return;
      }
      if (res && res.code === 'NOT_FULL') {
        state.publicMode = 'form';
        loadBootstrap().then(function () { renderPublic(); });
        toast(res.message || '아직 신청할 수 있습니다.', true);
        return;
      }
      if (res && res.errors) {
        showWaitErrors(res.errors);
        return;
      }
      wa.hidden = false;
      wa.textContent = (res && res.message) || '대기자로 등록하지 못했습니다.';
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = '대기자 등록';
      wa.hidden = false;
      wa.textContent = '서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    });
  }

  function clearApplyErrors() {
    var form = $('#applyForm');
    $all('.field-error', form).forEach(function (el) { el.textContent = ''; });
    $all('.field-warn', form).forEach(function (el) { el.textContent = ''; });
    $all('.is-invalid', form).forEach(function (el) { el.classList.remove('is-invalid'); });
  }

  function resetApplyDraft() {
    var form = $('#applyForm');
    if (form) form.reset();
    var list = $('#childrenList');
    if (list) list.innerHTML = '';
    state.childSeq = 0;
    if (list) addChildInternal(false);
    clearApplyErrors();
    var alertEl = $('#formAlert');
    if (alertEl) alertEl.hidden = true;
    updateFee();
    var wf = $('#waitForm');
    if (wf) wf.reset();
    var wa = $('#waitAlert');
    if (wa) wa.hidden = true;
    ['#guardianPhone', '#waitPhone'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.dataset.prev = '';
    });
  }


  // ---------------------------------------------------------------------------
  // 이벤트 연결
  // ---------------------------------------------------------------------------

  function bindEvents() {
    $('#addChildBtn').addEventListener('click', function () { tryAddChild(); });

    $('#childrenList').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-remove]');
      if (!btn || btn.disabled) return;
      var cards = $all('#childrenList .child-card');
      if (cards.length <= MIN_CHILDREN) return;
      var card = btn.closest('.child-card');
      if (card) card.remove();
      updateChildNumbers();
      updateFee();
      var err = $('#applyForm').querySelector('[data-err="children"]');
      if (err) err.textContent = '';
    });

    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.matches) return;
      if (t.matches('.phone-input')) formatPhoneInput(t);
      else if (t.matches('.rrn-input')) formatRrnInput(t);
      else if (t.matches('[data-field="age"]')) updateAgeWarning(t.closest('.child-card'));
      clearErrorForInput(t);
    });

    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (!form || !form.id) return;
      if (form.id === 'applyForm') { e.preventDefault(); onSubmitApply(e); }
      else if (form.id === 'waitForm') { e.preventDefault(); onSubmitWait(e); }
    });

    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.id === 'newApplyBtn') {
        state.publicMode = 'form';
        state.receipt = null;
        state.closedMessage = '';
        resetApplyDraft();
        loadBootstrap().then(function () { renderPublic(); });
        window.scrollTo(0, 0);
      } else if (t.id === 'waitBackBtn') {
        state.publicMode = 'closed';
        state.waitReceipt = null;
        renderPublic();
        window.scrollTo(0, 0);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 시작
  // ---------------------------------------------------------------------------

  function init() {
    bindEvents();
    resetApplyDraft();
    if (!hasServer()) {
      renderNotConnected();
      return;
    }
    loadBootstrap();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
