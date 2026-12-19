/* 여름불교학교 신청·관리 - 관리자 페이지 스크립트 */
(function () {
  'use strict';

  var $ = TSS.$, $all = TSS.$all, show = TSS.show, hide = TSS.hide, esc = TSS.esc, comma = TSS.comma, fmt = TSS.fmt,
    pad2 = TSS.pad2, shortStamp = TSS.shortStamp, nowStampClient = TSS.nowStampClient,
    hasServer = TSS.hasServer, callApi = TSS.callApi,
    toast = TSS.toast, closeModal = TSS.closeModal, openModal = TSS.openModal, infoDialog = TSS.infoDialog, confirmDialog = TSS.confirmDialog;

  var TOKEN_KEY = 'tss_token_v1';

  var ALL_TABS = [
    { id: 'stats', label: '통계' },
    { id: 'list', label: '전체 명단' },
    { id: 'search', label: '통합 검색' },
    { id: 'payments', label: '입금내역서' },
    { id: 'waitlist', label: '대기자 명단' },
    { id: 'accounts', label: '계정 관리', adminOnly: true },
    { id: 'settings', label: '설정', adminOnly: true },
    { id: 'reports', label: '보고서 인쇄' }
  ];

  var state = {
    config: null,
    token: null,
    user: null,
    data: null,
    accounts: null,
    accountsLoading: false,
    tab: 'stats',
    listSort: 'apply',
    listMode: 'child',
    childSortCol: '',
    childSortDir: 'asc',
    rrnAll: false,
    shownRrn: {},
    hiddenRrn: {},
    payFilter: 'all',
    payQuery: '',
    payBusy: {},
    searchQuery: '',
    printShowRrn: false
  };

  // ---------------------------------------------------------------------------
  // 저장소·로그인 상태
  // ---------------------------------------------------------------------------

  function getStoredToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || null; } catch (e) { return state.token; }
  }

  function setStoredToken(t) {
    state.token = t || null;
    try {
      if (t) sessionStorage.setItem(TOKEN_KEY, t);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* 저장소를 쓸 수 없으면 메모리에만 둡니다 */ }
  }

  function isAdminRole() { return !!(state.user && state.user.role === '관리자'); }

  function getVisibleTabs() {
    var admin = isAdminRole();
    return ALL_TABS.filter(function (t) { return !t.adminOnly || admin; });
  }

  // ---------------------------------------------------------------------------
  // 로그인·로그아웃
  // ---------------------------------------------------------------------------

  function openLogin() {
    $('#loginAlert').hidden = true;
    $('#loginForm').reset();
    var btn = $('#loginSubmitBtn');
    if (btn) { btn.disabled = false; btn.textContent = '로그인'; }
    hide($('#staffView'));
    show($('#loginView'));
    setTimeout(function () { try { $('#loginId').focus(); } catch (e) { /* 무시 */ } }, 30);
  }

  function closeLogin() { hide($('#loginView')); }

  function onLoginSubmit(e) {
    if (e) e.preventDefault();
    var id = $('#loginId').value.trim();
    var pw = $('#loginPw').value;
    var alertEl = $('#loginAlert');
    alertEl.hidden = true;
    if (!hasServer()) {
      alertEl.hidden = false;
      alertEl.textContent = '구글 시트 연동 주소(config.js)가 아직 설정되지 않았습니다. 배포 안내에 따라 Apps Script /exec 주소를 넣어 주세요.';
      return;
    }
    if (!id || !pw) {
      alertEl.hidden = false;
      alertEl.textContent = '아이디와 비밀번호를 모두 입력해 주세요.';
      return;
    }
    var btn = $('#loginSubmitBtn');
    btn.disabled = true;
    btn.textContent = '확인 중...';
    callApi('login', { id: id, password: pw }).then(function (res) {
      btn.disabled = false;
      btn.textContent = '로그인';
      if (res && res.ok) {
        setStoredToken(res.token);
        state.user = res.user;
        closeLogin();
        enterStaff(res.user);
      } else {
        alertEl.hidden = false;
        alertEl.textContent = (res && res.message) || '로그인하지 못했습니다.';
      }
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = '로그인';
      alertEl.hidden = false;
      alertEl.textContent = '서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    });
  }

  function handleAuthExpired(msg) {
    setStoredToken(null);
    state.user = null;
    state.data = null;
    state.accounts = null;
    toast(msg || '로그인이 만료되었습니다. 다시 로그인해 주세요.', true);
    openLogin();
    window.scrollTo(0, 0);
  }

  function enterStaff(userHint) {
    if (!state.token) return;
    if (userHint) {
      $('#stUserName').textContent = userHint.name || userHint.id || '';
      var rb = $('#stUserRole');
      rb.textContent = userHint.role || '';
      rb.className = 'badge ' + (userHint.role === '관리자' ? 'badge-admin' : 'badge-staff');
    }
    callApi('getData', { token: state.token }).then(function (res) {
      if (!res || !res.ok) {
        if (!res || res.code === 'AUTH') {
          handleAuthExpired((res && res.message) || '다시 로그인해 주세요.');
          return;
        }
        toast((res && res.message) || '자료를 불러오지 못했습니다.', true);
        openLogin();
        return;
      }
      state.user = res.user;
      state.data = res.data;
      state.config = res.data.config;
      state.accounts = null;
      state.accountsLoading = false;
      state.tab = 'stats';
      state.rrnAll = false;
      state.shownRrn = {};
      state.hiddenRrn = {};
      state.searchQuery = '';
      state.payFilter = 'all';
      state.payQuery = '';
      state.payBusy = {};
      state.listSort = 'apply';
      state.listMode = 'child';
      state.childSortCol = '';
      state.childSortDir = 'asc';
      hide($('#loginView'));
      show($('#staffView'));
      renderStaff();
      if (isAdminRole()) {
        loadAccounts().then(function () { if (state.tab === 'accounts') renderTab(); });
      }
      window.scrollTo(0, 0);
    }).catch(function () {
      toast('서버와 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.', true);
      openLogin();
    });
  }

  function onLogout() {
    var token = state.token;
    setStoredToken(null);
    state.user = null;
    state.data = null;
    state.accounts = null;
    state.accountsLoading = false;
    state.payQuery = '';
    state.payBusy = {};
    hide($('#staffView'));
    openLogin();
    if (token && hasServer()) {
      try { callApi('logout', { token: token }).then(function () {}, function () {}); } catch (e) { /* 무시 */ }
    }
    window.scrollTo(0, 0);
  }

  // ---------------------------------------------------------------------------
  // 관리 화면: 머리글·탭
  // ---------------------------------------------------------------------------

  function renderStaff() {
    var cfg = state.config || {};
    var u = state.user || {};
    $('#stTemple').textContent = cfg.templeName || '';
    $('#stTitle').textContent = (cfg.eventName || '여름불교학교') + ' 신청 관리';
    document.title = (cfg.eventName || '여름불교학교') + ' 신청 관리';
    $('#stUserName').textContent = u.name + (u.id && u.id !== u.name ? ' (' + u.id + ')' : '');
    var rb = $('#stUserRole');
    rb.textContent = u.role || '';
    rb.className = 'badge ' + (u.role === '관리자' ? 'badge-admin' : 'badge-staff');
    var tabs = getVisibleTabs();
    if (!tabs.some(function (t) { return t.id === state.tab; })) state.tab = 'stats';
    renderTabs();
    renderTab();
  }

  function renderTabs() {
    var tabs = getVisibleTabs();
    $('#tabs').innerHTML = tabs.map(function (t) {
      var sel = t.id === state.tab;
      return '<button type="button" class="tab" role="tab" aria-selected="' + (sel ? 'true' : 'false') + '" data-tab="' + t.id + '">' + esc(t.label) + '</button>';
    }).join('');
  }

  function switchTab(id) {
    var tabs = getVisibleTabs();
    if (!tabs.some(function (t) { return t.id === id; })) return;
    state.tab = id;
    renderTabs();
    renderTab();
    window.scrollTo(0, 0);
  }

  function renderTab() {
    var el = $('#tabContent');
    if (!state.data) {
      el.innerHTML = '<div class="card loading-card">자료를 불러오는 중입니다.</div>';
      return;
    }
    var html = '';
    switch (state.tab) {
      case 'stats': html = renderStatsTab(); break;
      case 'list': html = renderListTab(); break;
      case 'search': html = renderSearchTab(); break;
      case 'payments': html = renderPaymentsTab(); break;
      case 'waitlist': html = renderWaitlistTab(); break;
      case 'accounts': html = renderAccountsTab(); break;
      case 'settings': html = renderSettingsTab(); break;
      case 'reports': html = renderReportsTab(); break;
      default: html = renderStatsTab();
    }
    el.innerHTML = html;
    if (state.tab === 'search') renderSearchResults();
    if (state.tab === 'accounts' && state.accounts === null && !state.accountsLoading && isAdminRole()) {
      state.accountsLoading = true;
      loadAccounts().then(function () {
        state.accountsLoading = false;
        if (state.tab === 'accounts') renderTab();
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 자료 계산 도우미
  // ---------------------------------------------------------------------------

  function allChildren(fams) {
    var list = [];
    (fams || []).forEach(function (f) {
      (f.children || []).forEach(function (c) {
        list.push({ f: f, c: c });
      });
    });
    return list;
  }

  function findChild(cid) {
    var fams = (state.data && state.data.families) || [];
    for (var i = 0; i < fams.length; i++) {
      var kids = fams[i].children || [];
      for (var j = 0; j < kids.length; j++) {
        if (kids[j].id === cid) return kids[j];
      }
    }
    return null;
  }

  function findFamily(fid) {
    var fams = (state.data && state.data.families) || [];
    for (var i = 0; i < fams.length; i++) {
      if (fams[i].id === fid) return fams[i];
    }
    return null;
  }

  function findAccount(id) {
    var list = state.accounts || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function computeStats() {
    var fams = (state.data && state.data.families) || [];
    var children = [];
    fams.forEach(function (f) {
      (f.children || []).forEach(function (c) { children.push(c); });
    });
    var totalFee = 0, confirmedFee = 0, confirmedFam = 0, todoFam = 0;
    fams.forEach(function (f) {
      totalFee += Number(f.fee) || 0;
      if (f.payment && f.payment.status === '확인') {
        confirmedFee += Number(f.fee) || 0;
        confirmedFam += 1;
      } else {
        todoFam += 1;
      }
    });
    var male = 0, female = 0;
    var bands = [['3~7세', 0], ['8~11세', 0], ['12~15세', 0]];
    var otherBand = 0;
    var perAge = {};
    children.forEach(function (c) {
      if (c.gender === '남') male += 1;
      else if (c.gender === '여') female += 1;
      var a = Number(c.age) || 0;
      perAge[a] = (perAge[a] || 0) + 1;
      if (a >= 3 && a <= 7) bands[0][1] += 1;
      else if (a >= 8 && a <= 11) bands[1][1] += 1;
      else if (a >= 12 && a <= 15) bands[2][1] += 1;
      else otherBand += 1;
    });
    var cfg = (state.data && state.data.config) || state.config || {};
    var cap = Number(cfg.capacity) || 0;
    return {
      families: fams.length,
      children: children.length,
      capacity: cap,
      remaining: Math.max(0, cap - children.length),
      isFull: children.length >= cap,
      waitlist: ((state.data && state.data.waitlist) || []).length,
      totalFee: totalFee,
      confirmedFee: confirmedFee,
      todoFee: totalFee - confirmedFee,
      confirmedFam: confirmedFam,
      todoFam: todoFam,
      male: male,
      female: female,
      bands: bands,
      otherBand: otherBand,
      perAge: perAge
    };
  }

  // ---------------------------------------------------------------------------
  // 탭: 통계
  // ---------------------------------------------------------------------------

  function statCard(label, value, note) {
    return '<div class="stat-card"><p class="stat-label">' + esc(label) + '</p><p class="stat-value">' + value + '</p>' + (note ? '<p class="stat-note">' + note + '</p>' : '') + '</div>';
  }

  function statCardBtn(label, value, note, filter, cls) {
    return '<button type="button" class="stat-card stat-card-btn ' + (cls || '') + '" data-act="go-pay-filter" data-filter="' + esc(filter) + '">' +
      '<p class="stat-label">' + esc(label) + '</p>' +
      '<p class="stat-value">' + value + '</p>' +
      (note ? '<p class="stat-note">' + note + '</p>' : '') +
      '<p class="stat-cta">' + (filter === 'todo' ? '미확인 명단 보기' : '확인 명단 보기') + '</p>' +
      '</button>';
  }

  function barRow(label, count, total, cls) {
    var p = total ? Math.round((count / total) * 1000) / 10 : 0;
    return '<div class="bar-row"><span class="bar-label">' + esc(label) + '</span>' +
      '<div class="bar ' + (cls || '') + '"><i style="width:' + p + '%"></i></div>' +
      '<span class="bar-val">' + comma(count) + '명 (' + fmt.pct(count, total) + ')</span></div>';
  }

  function payBadge(payment) {
    if (payment && payment.status === '확인') return '<span class="badge badge-ok">입금 확인</span>';
    return '<span class="badge badge-wait">입금 미확인</span>';
  }

  function renderStatsTab() {
    var s = computeStats();
    var capPct = s.capacity ? Math.min(100, Math.round((s.children / s.capacity) * 1000) / 10) : 0;
    var feePct = s.totalFee ? Math.round((s.confirmedFee / s.totalFee) * 1000) / 10 : 0;

    var bandBars = s.bands.map(function (b, i) {
      return barRow(b[0], b[1], s.children, i === 1 ? 'olive' : '');
    }).join('');
    if (s.otherBand) bandBars += barRow('기타', s.otherBand, s.children, 'gray');

    var bandTable = '<div class="table-scroll"><table class="tbl mini"><thead><tr><th>나이 구역</th><th class="num">인원</th><th class="num">비율</th></tr></thead><tbody>' +
      s.bands.map(function (b) {
        return '<tr><td>' + esc(b[0]) + '</td><td class="num">' + comma(b[1]) + '명</td><td class="num">' + fmt.pct(b[1], s.children) + '</td></tr>';
      }).join('') +
      (s.otherBand ? '<tr><td>기타(범위 밖)</td><td class="num">' + comma(s.otherBand) + '명</td><td class="num">' + fmt.pct(s.otherBand, s.children) + '</td></tr>' : '') +
      '<tr><td><strong>합계</strong></td><td class="num"><strong>' + comma(s.children) + '명</strong></td><td class="num"><strong>100.0%</strong></td></tr>' +
      '</tbody></table></div>';

    var chips = '';
    var a;
    for (a = 3; a <= 15; a++) {
      chips += '<div class="age-chip"><span>' + a + '세</span><strong>' + comma(s.perAge[a] || 0) + '명</strong></div>';
    }
    Object.keys(s.perAge).forEach(function (k) {
      var av = Number(k);
      if (av < 3 || av > 15) {
        chips += '<div class="age-chip"><span>' + esc(k) + '세(기타)</span><strong>' + comma(s.perAge[k]) + '명</strong></div>';
      }
    });

    return '' +
      '<div class="stat-grid">' +
        statCard('신청 가족', comma(s.families) + '가족', '접수된 가족 수') +
        statCard('신청 아동', comma(s.children) + '명', '정원 ' + comma(s.capacity) + '명 중 · 남은 자리 ' + comma(s.remaining) + '명') +
        statCard('대기자', comma(s.waitlist) + '가족', '정원 마감 뒤 등록된 대기자') +
        statCard('참가비 총예정액', fmt.won(s.totalFee), comma(s.families) + '가족 · ' + comma(s.children) + '명') +
        statCardBtn('입금 확인액', fmt.won(s.confirmedFee), comma(s.confirmedFam) + '가족 · ' + fmt.pct(s.confirmedFee, s.totalFee), 'done', 'is-done') +
        statCardBtn('미확인액', fmt.won(s.todoFee), comma(s.todoFam) + '가족 · ' + fmt.pct(s.todoFee, s.totalFee), 'todo', 'is-todo') +
      '</div>' +
      '<div class="card">' +
        '<h2 class="sec-title">정원 진행</h2>' +
        '<div class="progress-row big"><div class="progress" role="img" aria-label="정원 대비 신청 아동 수"><i style="width:' + capPct + '%"></i></div>' +
        '<span class="progress-text"><strong>' + comma(s.children) + '</strong> / ' + comma(s.capacity) + '명 (' + fmt.pct(s.children, s.capacity) + ')</span></div>' +
        '<p class="muted">' + (s.isFull ? '정원이 마감된 상태입니다. 관리자 [설정] 탭에서 정원을 늘리면 신청서가 다시 열립니다.' : '신청을 받고 있습니다. 남은 자리 ' + comma(s.remaining) + '명') + '</p>' +
      '</div>' +
      '<div class="card">' +
        '<h2 class="sec-title">남·여 분포</h2>' +
        barRow('남', s.male, s.children, '') +
        barRow('여', s.female, s.children, 'olive') +
        '<div class="table-scroll"><table class="tbl mini"><thead><tr><th>성별</th><th class="num">인원</th><th class="num">비율</th></tr></thead><tbody>' +
        '<tr><td>남</td><td class="num">' + comma(s.male) + '명</td><td class="num">' + fmt.pct(s.male, s.children) + '</td></tr>' +
        '<tr><td>여</td><td class="num">' + comma(s.female) + '명</td><td class="num">' + fmt.pct(s.female, s.children) + '</td></tr>' +
        '<tr><td><strong>합계</strong></td><td class="num"><strong>' + comma(s.children) + '명</strong></td><td class="num"><strong>100.0%</strong></td></tr>' +
        '</tbody></table></div>' +
      '</div>' +
      '<div class="card">' +
        '<h2 class="sec-title">나이 구역 분포</h2>' +
        bandBars + bandTable +
        '<h3 class="sub-title">나이별 인원</h3>' +
        '<div class="age-chips">' + chips + '</div>' +
      '</div>' +
      '<div class="card">' +
        '<h2 class="sec-title">참가비·입금 현황</h2>' +
        '<div class="progress-row big"><div class="progress" role="img" aria-label="입금 확인 비율"><i style="width:' + feePct + '%"></i></div>' +
        '<span class="progress-text">확인 <strong>' + fmt.pct(s.confirmedFee, s.totalFee) + '</strong></span></div>' +
        '<div class="pay-line"><span>총예정 ' + fmt.won(s.totalFee) + '</span><span>입금 확인 ' + fmt.won(s.confirmedFee) + '</span><span>미확인 ' + fmt.won(s.todoFee) + '</span></div>' +
      '</div>';
  }

  // ---------------------------------------------------------------------------
  // 탭: 전체 명단
  // ---------------------------------------------------------------------------

  function rrnShown(c) {
    return (state.rrnAll && !state.hiddenRrn[c.id]) || !!state.shownRrn[c.id];
  }

  function rrnCell(c) {
    if (rrnShown(c)) {
      return '<span class="rrn-val">' + esc(c.rrn) + '</span> <button type="button" class="btn btn-xs" data-act="toggle-rrn" data-cid="' + esc(c.id) + '">가리기</button>';
    }
    return '<span class="rrn-mask" aria-label="가려진 주민등록번호">******</span> <button type="button" class="btn btn-xs" data-act="toggle-rrn" data-cid="' + esc(c.id) + '">보기</button>';
  }

  function toggleRrn(cid) {
    var child = findChild(cid);
    if (!child) return;
    if (rrnShown(child)) {
      if (state.rrnAll) state.hiddenRrn[cid] = true;
      else state.shownRrn[cid] = false;
    } else {
      if (state.rrnAll) delete state.hiddenRrn[cid];
      else state.shownRrn[cid] = true;
    }
  }

  function toggleRrnAll() {
    state.rrnAll = !state.rrnAll;
    state.shownRrn = {};
    state.hiddenRrn = {};
  }

  function familyChildrenTable(f, sortByAge) {
    var kids = (f.children || []).slice();
    if (sortByAge) {
      kids.sort(function (a, b) { return (a.age - b.age) || String(a.name).localeCompare(String(b.name), 'ko'); });
    }
    var admin = isAdminRole();
    var head = '<tr><th>아동명</th><th>성별</th><th class="num">나이</th><th>소속</th><th>학년</th><th>아동 연락처</th>' + (admin ? '<th>주민등록번호</th>' : '') + '</tr>';
    var body = kids.map(function (c) {
      return '<tr>' +
        '<td><strong>' + esc(c.name) + '</strong></td>' +
        '<td>' + esc(c.gender) + '</td>' +
        '<td class="num">' + esc(c.age) + '세</td>' +
        '<td>' + esc(c.org || '-') + '</td>' +
        '<td>' + esc(c.grade || '-') + '</td>' +
        '<td>' + esc(c.phone || '-') + '</td>' +
        (admin ? '<td class="rrn-cell">' + rrnCell(c) + '</td>' : '') +
        '</tr>';
    }).join('');
    return '<div class="table-scroll"><table class="tbl fam-tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
  }

  function familyHead(f) {
    return '<div class="fam-head">' +
      '<div class="fam-id"><span class="id-chip">' + esc(f.id) + '</span><strong class="fam-name">' + esc(f.guardianName) + '</strong>' +
      '<span class="muted">' + esc(f.guardianPhone) + '</span></div>' +
      '<div class="badges"><span class="badge badge-muted">자녀 ' + comma(f.childCount) + '명</span>' +
      '<span class="badge badge-muted">참가비 ' + fmt.won(f.fee) + '</span>' + payToggleButton(f) +
      '<span class="badge badge-info">접수 ' + esc(shortStamp(f.appliedAt)) + '</span></div>' +
      '</div>';
  }

  function renderListTab() {
    var fams = (state.data.families || []).slice();
    var admin = isAdminRole();
    var sortAge = state.listSort === 'age';
    var view = state.listMode;
    var totalKids = allChildren(fams).length;

    var html = '<div class="toolbar">' +
      '<div class="seg-btns" role="group" aria-label="정렬 기준">' +
        '<button type="button" class="seg-btn' + (!sortAge ? ' active' : '') + '" data-act="set-sort" data-sort="apply" aria-pressed="' + (!sortAge) + '">신청순</button>' +
        '<button type="button" class="seg-btn' + (sortAge ? ' active' : '') + '" data-act="set-sort" data-sort="age" aria-pressed="' + sortAge + '">나이순</button>' +
      '</div>' +
      '<div class="seg-btns" role="group" aria-label="보기 방식">' +
        '<button type="button" class="seg-btn' + (view === 'child' ? ' active' : '') + '" data-act="set-view" data-view="child" aria-pressed="' + (view === 'child') + '">아동별 보기</button>' +
        '<button type="button" class="seg-btn' + (view === 'family' ? ' active' : '') + '" data-act="set-view" data-view="family" aria-pressed="' + (view === 'family') + '">가족별 보기</button>' +
      '</div>' +
      (admin ? '<button type="button" class="btn btn-sm" data-act="toggle-rrn-all">' + (state.rrnAll ? '주민등록번호 전체 가림' : '주민등록번호 전체 보기') + '</button>' : '') +
      '<span class="toolbar-info">총 ' + comma(fams.length) + '가족 · ' + comma(totalKids) + '명</span>' +
    '</div>';

    var note = sortAge ? '나이순: 어린 아동부터 차례대로 보여 드립니다.' : '신청순: 접수한 순서대로 보여 드립니다.';
    if (admin) note += ' 주민등록번호는 관리자에게만 보이며 기본은 ******로 가려집니다. [보기]를 눌러 한 명씩, [전체 보기]로 모두 펼칠 수 있습니다.';
    else note += ' 직원 화면에는 보험용 개인식별번호 칸이 없습니다.';
    html += '<p class="field-hint list-note">' + esc(note) + '</p>';

    if (view === 'family') {
      if (sortAge) {
        fams.sort(function (a, b) {
          var ma = (a.children || []).reduce(function (m, c) { return Math.min(m, Number(c.age) || 99); }, 99);
          var mb = (b.children || []).reduce(function (m, c) { return Math.min(m, Number(c.age) || 99); }, 99);
          return (ma - mb) || String(a.id).localeCompare(String(b.id));
        });
      }
      if (!fams.length) return html + '<div class="card empty-note">접수된 신청이 없습니다.</div>';
      html += fams.map(function (f) {
        return '<article class="fam-card" data-fid="' + esc(f.id) + '">' + familyHead(f) + familyChildrenTable(f, sortAge) + '</article>';
      }).join('');
    } else {
      var rows = allChildren(fams);
      var col = state.childSortCol;
      var dir = state.childSortDir === 'desc' ? -1 : 1;
      if (col) {
        rows.sort(function (x, y) {
          var cx = x.c, cy = y.c, fx = x.f, fy = y.f, cmp = 0;
          if (col === 'name') cmp = String(cx.name || '').localeCompare(String(cy.name || ''), 'ko');
          else if (col === 'gender') cmp = String(cx.gender || '').localeCompare(String(cy.gender || ''), 'ko');
          else if (col === 'age') cmp = (Number(cx.age) || 0) - (Number(cy.age) || 0);
          else if (col === 'org') cmp = String(cx.org || '').localeCompare(String(cy.org || ''), 'ko');
          else if (col === 'grade') cmp = String(cx.grade || '').localeCompare(String(cy.grade || ''), 'ko');
          else if (col === 'guardian') cmp = String(fx.guardianName || '').localeCompare(String(fy.guardianName || ''), 'ko');
          else if (col === 'phone') cmp = String(fx.guardianPhone || '').localeCompare(String(fy.guardianPhone || ''));
          else if (col === 'familyId') cmp = String(fx.id || '').localeCompare(String(fy.id || ''), 'ko', { numeric: true });
          else if (col === 'paid') {
            var px = payStatusOf(fx) === '확인' ? 1 : 0;
            var py = payStatusOf(fy) === '확인' ? 1 : 0;
            cmp = px - py;
          }
          if (cmp === 0) cmp = String(cx.id || '').localeCompare(String(cy.id || ''), 'ko', { numeric: true });
          return cmp * dir;
        });
      } else if (sortAge) {
        rows.sort(function (x, y) {
          return (x.c.age - y.c.age) || String(x.c.name).localeCompare(String(y.c.name), 'ko') || String(x.c.id).localeCompare(String(y.c.id));
        });
      }
      if (!rows.length) return html + '<div class="card empty-note">접수된 신청이 없습니다.</div>';
      var sortTh = function (key, label, cls) {
        var active = state.childSortCol === key;
        var ind = active ? (state.childSortDir === 'desc' ? ' ▼' : ' ▲') : '';
        var ariaSort = active ? (state.childSortDir === 'desc' ? 'descending' : 'ascending') : 'none';
        return '<th class="sortable' + (cls ? ' ' + cls : '') + '" aria-sort="' + ariaSort + '">' +
          '<button type="button" class="th-sort-btn' + (active ? ' is-active' : '') + '" data-act="sort-col" data-col="' + key + '">' +
          esc(label) + '<span class="sort-ind" aria-hidden="true">' + ind + '</span></button></th>';
      };
      var body = rows.map(function (r, i) {
        var c = r.c, f = r.f;
        return '<tr>' +
          '<td class="num">' + (i + 1) + '</td>' +
          '<td><strong>' + esc(c.name) + '</strong></td>' +
          '<td>' + esc(c.gender) + '</td>' +
          '<td class="num">' + esc(c.age) + '세</td>' +
          '<td>' + esc(c.org || '-') + '</td>' +
          '<td>' + esc(c.grade || '-') + '</td>' +
          '<td>' + esc(f.guardianName) + '</td>' +
          '<td>' + esc(f.guardianPhone) + '</td>' +
          (admin ? '<td class="rrn-cell">' + rrnCell(c) + '</td>' : '') +
          '<td>' + esc(f.id) + '</td>' +
          '<td class="c">' + payToggleButton(f) + '</td>' +
          '</tr>';
      }).join('');
      html += '<div class="table-scroll"><table class="tbl list-tbl"><thead><tr>' +
        '<th class="num">연번</th>' +
        sortTh('name', '아동명') +
        sortTh('gender', '성별') +
        sortTh('age', '나이', 'num') +
        sortTh('org', '소속') +
        sortTh('grade', '학년') +
        sortTh('guardian', '보호자') +
        sortTh('phone', '보호자 연락처') +
        (admin ? '<th>주민등록번호</th>' : '') +
        sortTh('familyId', '가족ID') +
        sortTh('paid', '입금', 'c') +
        '</tr></thead><tbody>' + body + '</tbody></table></div>';
    }
    return html;
  }

  // ---------------------------------------------------------------------------
  // 탭: 통합 검색
  // ---------------------------------------------------------------------------

  function renderSearchTab() {
    return '' +
      '<div class="card search-card">' +
        '<label class="label" for="searchInput">통합 검색</label>' +
        '<input id="searchInput" class="input input-lg" type="search" placeholder="보호자 이름 또는 아이 이름을 입력하세요" value="' + esc(state.searchQuery) + '" autocomplete="off">' +
        '<p class="field-hint" style="margin-top: 8px;">이름 일부만 입력해도 해당 가족의 신청 정보 전체를 보여 드립니다.</p>' +
      '</div>' +
      '<div id="searchResults"></div>';
  }

  function familyDetailCard(f) {
    var p = f.payment || { status: '미확인' };
    var payLine = p.status === '확인'
      ? '확인 완료 · ' + esc(p.confirmedBy || '') + ' · ' + esc(shortStamp(p.confirmedAt || ''))
      : '미확인';
    return '<article class="fam-card search-hit" data-fid="' + esc(f.id) + '">' +
      familyHead(f) +
      familyChildrenTable(f, false) +
      '<dl class="pay-facts">' +
        '<div><dt>총 참가비</dt><dd>' + fmt.won(f.fee) + ' (자녀 ' + comma(f.childCount) + '명)</dd></div>' +
        '<div><dt>입금자명</dt><dd>' + esc(f.depositor) + '</dd></div>' +
        '<div><dt>입금일자</dt><dd>' + esc(f.depositDate) + '</dd></div>' +
        '<div><dt>입금 확인</dt><dd>' + payLine + '</dd></div>' +
      '</dl>' +
      '</article>';
  }

  function renderSearchResults() {
    var box = $('#searchResults');
    if (!box) return;
    var q = String(state.searchQuery || '').trim();
    if (!q) {
      box.innerHTML = '<div class="card empty-note"><p>보호자 이름 또는 아이 이름을 검색해 보세요.</p></div>';
      return;
    }
    var norm = q.replace(/\s+/g, '').toLowerCase();
    var fams = (state.data && state.data.families) || [];
    var hits = fams.filter(function (f) {
      if (String(f.guardianName).replace(/\s+/g, '').toLowerCase().indexOf(norm) >= 0) return true;
      return (f.children || []).some(function (c) {
        return String(c.name).replace(/\s+/g, '').toLowerCase().indexOf(norm) >= 0;
      });
    });
    if (!hits.length) {
      box.innerHTML = '<div class="card empty-note"><p>검색 결과가 없습니다. 이름을 다시 확인해 주세요.</p></div>';
      return;
    }
    box.innerHTML = '<p class="result-count">검색 결과 ' + comma(hits.length) + '가족</p>' + hits.map(familyDetailCard).join('');
  }

  // ---------------------------------------------------------------------------
  // 탭: 입금내역서
  // ---------------------------------------------------------------------------

  function payStatusOf(f) {
    return (f.payment && f.payment.status === '확인') ? '확인' : '미확인';
  }

  function payChildNames(f) {
    return (f.children || []).map(function (c) { return c.name; }).join(', ');
  }

  function paySearchHit(f, norm) {
    if (!norm) return true;
    var fields = [f.guardianName, f.depositor, f.id];
    (f.children || []).forEach(function (c) { fields.push(c.name); });
    for (var i = 0; i < fields.length; i++) {
      if (String(fields[i] || '').replace(/\s+/g, '').toLowerCase().indexOf(norm) >= 0) return true;
    }
    return false;
  }

  /* 입금확인 토글 버튼: 미확인(연빨강) / 입금확인(초록). 저장 중에는 누를 수 없다. */
  function payToggleButton(f) {
    var paid = payStatusOf(f) === '확인';
    var busy = !!(state.payBusy && state.payBusy[f.id]);
    return '<button type="button" class="pay-toggle ' + (paid ? 'is-paid' : 'is-unpaid') + '" data-act="pay-toggle" data-fid="' + esc(f.id) + '"' +
      ' aria-pressed="' + (paid ? 'true' : 'false') + '"' +
      ' aria-label="' + esc(f.id) + ' ' + esc(f.guardianName) + ' 입금 ' + (paid ? '확인됨. 누르면 미확인으로 바꿉니다.' : '미확인. 누르면 입금확인으로 바꿉니다.') + '"' +
      (busy ? ' disabled' : '') + '>' +
      (busy ? '저장 중...' : (paid ? '입금확인' : '미확인')) + '</button>';
  }

  function payFilteredFamilies() {
    var fams = (state.data && state.data.families) || [];
    var norm = String(state.payQuery || '').replace(/\s+/g, '').toLowerCase();
    var list = fams.filter(function (f) {
      if (!paySearchHit(f, norm)) return false;
      var st = payStatusOf(f);
      if (state.payFilter === 'done') return st === '확인';
      if (state.payFilter === 'todo') return st !== '확인';
      return true;
    });
    list.sort(function (a, b) {
      if (a.depositDate !== b.depositDate) return a.depositDate < b.depositDate ? -1 : 1;
      return String(a.id) < String(b.id) ? -1 : 1;
    });
    return list;
  }

  function payListHtml() {
    var list = payFilteredFamilies();
    var q = String(state.payQuery || '').trim();
    if (!list.length) {
      return '<div class="card empty-note">' + (q ? '검색어에 맞는 입금 내역이 없습니다. 검색어를 지우거나 다른 이름으로 찾아보세요.' : '조건에 맞는 입금 내역이 없습니다.') + '</div>';
    }
    var rows = list.map(function (f) {
      var p = f.payment || { status: '미확인', confirmedBy: '', confirmedAt: '' };
      return '<tr>' +
        '<td class="c">' + payToggleButton(f) + '</td>' +
        '<td><strong>' + esc(f.id) + '</strong></td>' +
        '<td>' + esc(f.guardianName) + '</td>' +
        '<td>' + esc(payChildNames(f)) + '</td>' +
        '<td class="num">' + comma(f.childCount) + '명</td>' +
        '<td class="num">' + fmt.won(f.fee) + '</td>' +
        '<td>' + esc(f.depositor) + '</td>' +
        '<td>' + esc(f.depositDate) + '</td>' +
        '<td>' + esc(p.confirmedBy || '-') + '</td>' +
        '<td>' + esc(shortStamp(p.confirmedAt) || '-') + '</td>' +
        '</tr>';
    }).join('');
    return '<p class="result-count pay-result-count">' + (q ? '검색 결과 ' + comma(list.length) + '가족' : '표시 ' + comma(list.length) + '가족') + '</p>' +
      '<div class="table-scroll"><table class="tbl pay-tbl"><thead><tr><th class="c">입금확인</th><th>가족ID</th><th>보호자</th><th>아동</th><th class="num">자녀</th><th class="num">참가비</th><th>입금자명</th><th>입금일자</th><th>확인자</th><th>확인시각</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  /* 검색어를 입력하는 동안에는 목록 영역만 다시 그려 입력 칸의 초점을 잃지 않는다. */
  function updatePayListArea() {
    var area = $('#payListArea');
    if (area) area.innerHTML = payListHtml();
    var clr = $('#paySearchClear');
    if (clr) clr.hidden = !String(state.payQuery || '').trim();
  }

  function renderPaymentsTab() {
    var fams = (state.data.families || []).slice();
    var totals = { count: fams.length, confirmedFee: 0, todoFee: 0, confirmedCount: 0, todoCount: 0 };
    var byDate = {};
    fams.forEach(function (f) {
      var d = f.depositDate || '-';
      if (!byDate[d]) byDate[d] = { count: 0, confirmed: 0, todo: 0 };
      byDate[d].count += 1;
      if (f.payment && f.payment.status === '확인') {
        byDate[d].confirmed += Number(f.fee) || 0;
        totals.confirmedFee += Number(f.fee) || 0;
        totals.confirmedCount += 1;
      } else {
        byDate[d].todo += Number(f.fee) || 0;
        totals.todoFee += Number(f.fee) || 0;
        totals.todoCount += 1;
      }
    });
    var dates = Object.keys(byDate).sort();
    var totalFee = totals.confirmedFee + totals.todoFee;

    var dateRows = dates.map(function (d) {
      var x = byDate[d];
      return '<tr><td>' + esc(d) + '</td><td class="num">' + comma(x.count) + '건</td><td class="num">' + fmt.won(x.confirmed) + '</td><td class="num">' + fmt.won(x.todo) + '</td><td class="num"><strong>' + fmt.won(x.confirmed + x.todo) + '</strong></td></tr>';
    }).join('');

    var q = state.payQuery || '';

    return '' +
      '<div class="stat-grid">' +
        statCard('최종 참가비 총입금내역', fmt.won(totalFee), comma(totals.count) + '가족 · ' + comma(allChildren(fams).length) + '명 기준') +
        statCardBtn('입금 확인액', fmt.won(totals.confirmedFee), comma(totals.confirmedCount) + '가족 · ' + fmt.pct(totals.confirmedFee, totalFee), 'done', 'is-done') +
        statCardBtn('미확인액', fmt.won(totals.todoFee), comma(totals.todoCount) + '가족 · ' + fmt.pct(totals.todoFee, totalFee), 'todo', 'is-todo') +
      '</div>' +
      '<div class="card">' +
        '<h2 class="sec-title">날짜별 입금내역 및 일별 총금액</h2>' +
        '<div class="table-scroll"><table class="tbl date-tbl"><thead><tr><th>입금일자</th><th class="num">입금 건수</th><th class="num">확인액</th><th class="num">미확인액</th><th class="num">일별 합계</th></tr></thead>' +
        '<tbody>' + dateRows + '</tbody>' +
        '<tfoot><tr><td>합계</td><td class="num">' + comma(totals.count) + '건</td><td class="num">' + fmt.won(totals.confirmedFee) + '</td><td class="num">' + fmt.won(totals.todoFee) + '</td><td class="num">' + fmt.won(totalFee) + '</td></tr></tfoot></table></div>' +
      '</div>' +
      '<div class="card">' +
        '<h2 class="sec-title">건별 입금 확인표</h2>' +
        '<div class="pay-search">' +
          '<label class="label" for="paySearchInput">입금 확인 검색</label>' +
          '<div class="pay-search-row">' +
            '<input id="paySearchInput" class="input input-lg" type="search" placeholder="보호자 이름, 아동 이름, 입금자명을 입력하세요" value="' + esc(q) + '" autocomplete="off">' +
            '<button type="button" class="btn" id="paySearchClear" data-act="pay-search-clear"' + (String(q).trim() ? '' : ' hidden') + '>검색어 지우기</button>' +
          '</div>' +
          '<p class="field-hint" style="margin-top: 8px;">입력하는 대로 보호자 이름·아동 이름·입금자명이 맞는 가족만 걸러 보여 드립니다. 위 [전체/확인/미확인] 필터와 함께 적용되며, 걸러진 행에서도 색상 버튼을 바로 눌러 입금확인을 처리할 수 있습니다.</p>' +
        '</div>' +
        '<div class="toolbar">' +
          '<div class="seg-btns" role="group" aria-label="입금 확인 상태 필터">' +
            '<button type="button" class="seg-btn' + (state.payFilter === 'all' ? ' active' : '') + '" data-act="pay-filter" data-filter="all">전체 ' + comma(totals.count) + '</button>' +
            '<button type="button" class="seg-btn' + (state.payFilter === 'done' ? ' active' : '') + '" data-act="pay-filter" data-filter="done">확인 ' + comma(totals.confirmedCount) + '</button>' +
            '<button type="button" class="seg-btn' + (state.payFilter === 'todo' ? ' active' : '') + '" data-act="pay-filter" data-filter="todo">미확인 ' + comma(totals.todoCount) + '</button>' +
          '</div>' +
          '<span class="toolbar-info">[미확인] 버튼을 누르면 [입금확인]으로 바뀌고, 처리한 직원 이름과 시각이 기록됩니다. 다시 누르면 미확인으로 돌아갑니다.</span>' +
        '</div>' +
        '<div id="payListArea">' + payListHtml() + '</div>' +
      '</div>';
  }

  function onPayToggle(btn) {
    if (!btn) return;
    var fid = btn.getAttribute('data-fid');
    var fam = findFamily(fid);
    if (!fam) return;
    if (state.payBusy[fid]) return;
    var checked = payStatusOf(fam) !== '확인';
    state.payBusy[fid] = true;
    btn.disabled = true;
    btn.classList.add('is-busy');
    btn.textContent = '저장 중...';
    callApi('togglePayment', { token: state.token, familyId: fid, checked: checked }).then(function (res) {
      delete state.payBusy[fid];
      if (!res || !res.ok) {
        if (res && res.code === 'AUTH') { handleAuthExpired(res.message); return; }
        toast((res && res.message) || '처리하지 못했습니다.', true);
        renderTab();
        return;
      }
      fam.payment = res.payment;
      if (checked) {
        toast(fid + ' 입금 확인 완료 (' + res.payment.confirmedBy + ', ' + shortStamp(res.payment.confirmedAt) + ')');
      } else {
        toast(fid + ' 입금 확인을 해제했습니다 (' + res.payment.lastChangedBy + ')');
      }
      renderTab();
    }).catch(function () {
      delete state.payBusy[fid];
      toast('서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.', true);
      renderTab();
    });
  }

  // ---------------------------------------------------------------------------
  // 탭: 대기자 명단
  // ---------------------------------------------------------------------------

  function waitBadge(status) {
    if (status === '등록완료') return '<span class="badge badge-ok">등록완료</span>';
    if (status === '연락완료') return '<span class="badge badge-info">연락완료</span>';
    return '<span class="badge badge-wait">대기</span>';
  }

  function nextWaitStatus(status) {
    if (status === '대기') return '연락완료';
    if (status === '연락완료') return '등록완료';
    return '대기';
  }

  function renderWaitlistTab() {
    var list = (state.data.waitlist || []).slice();
    list.sort(function (a, b) { return String(a.waitNo).localeCompare(String(b.waitNo)); });
    var html = '<div class="toolbar"><span class="toolbar-info" style="margin-left:0;">대기자 총 ' + comma(list.length) + '가족</span></div>' +
      '<p class="field-hint list-note">정원 마감 뒤 신청 화면에서 보호자가 직접 등록한 대기자입니다. 전화로 안내한 뒤 [상태 변경]을 눌러 처리 상황을 바꿔 둘 수 있습니다.</p>';
    if (!list.length) {
      return html + '<div class="card empty-note">등록된 대기자가 없습니다. 정원이 마감되면 신청 화면에서 보호자가 대기자로 등록할 수 있습니다.</div>';
    }
    var rows = list.map(function (w) {
      return '<tr>' +
        '<td><strong>' + esc(w.waitNo) + '</strong></td>' +
        '<td>' + esc(shortStamp(w.at)) + '</td>' +
        '<td>' + esc(w.guardianName) + '</td>' +
        '<td>' + esc(w.phone) + '</td>' +
        '<td class="num">' + comma(w.childCount) + '명</td>' +
        '<td>' + esc(w.memo || '-') + '</td>' +
        '<td>' + waitBadge(w.status) + '</td>' +
        '<td>' + esc(w.handledBy || '-') + '</td>' +
        '<td>' + esc(shortStamp(w.handledAt) || '-') + '</td>' +
        '<td class="actions"><button type="button" class="btn btn-xs" data-act="wait-next" data-wno="' + esc(w.waitNo) + '">' + esc(nextWaitStatus(w.status)) + '(으)로 변경</button></td>' +
        '</tr>';
    }).join('');
    return html + '<div class="table-scroll"><table class="tbl wait-tbl"><thead><tr><th>대기번호</th><th>등록일시</th><th>보호자</th><th>연락처</th><th class="num">자녀수</th><th>아동 메모</th><th>상태</th><th>처리자</th><th>처리일시</th><th>처리</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function onWaitNext(waitNo) {
    var list = (state.data && state.data.waitlist) || [];
    var cur = null;
    for (var i = 0; i < list.length; i++) if (list[i].waitNo === waitNo) cur = list[i];
    if (!cur) return;
    var next = nextWaitStatus(cur.status);
    callApi('setWaitStatus', { token: state.token, waitNo: waitNo, status: next }).then(function (res) {
      if (!res || !res.ok) { toast((res && res.message) || '상태를 바꾸지 못했습니다.', true); return; }
      cur.status = res.status;
      cur.handledBy = res.handledBy;
      cur.handledAt = res.handledAt;
      toast(waitNo + ' 상태를 ' + res.status + '(으)로 바꿨습니다.');
      renderTab();
    }).catch(function () { toast('서버와 통신하지 못했습니다.', true); });
  }

  // ---------------------------------------------------------------------------
  // 탭: 계정 관리 (관리자 전용)
  // ---------------------------------------------------------------------------

  function loadAccounts() {
    if (!isAdminRole()) return Promise.resolve();
    return callApi('listAccounts', { token: state.token }).then(function (res) {
      if (res && res.ok) { state.accounts = res.accounts; return; }
      if (res && res.code === 'AUTH') { handleAuthExpired(res.message); return; }
      if (state.accounts === null) state.accounts = [];
      toast((res && res.message) || '계정 목록을 불러오지 못했습니다.', true);
    }).catch(function () {
      if (state.accounts === null) state.accounts = [];
      toast('계정 목록을 불러오지 못했습니다.', true);
    });
  }

  function refreshAccounts() {
    return loadAccounts().then(function () {
      if (state.tab === 'accounts') renderTab();
    });
  }

  function renderAccountsTab() {
    if (!state.accounts) return '<div class="card loading-card">계정 목록을 불러오는 중입니다.</div>';
    var selfId = state.user ? state.user.id : '';
    var accs = state.accounts.slice().sort(function (a, b) {
      if (a.id === selfId) return -1;
      if (b.id === selfId) return 1;
      if (a.role !== b.role) return a.role === '관리자' ? -1 : 1;
      return String(a.id).localeCompare(String(b.id), 'ko', { numeric: true });
    });
    var admin = isAdminRole();

    var html = '<form id="accAddForm" class="card" novalidate>' +
      '<h2 class="sec-title">새 계정 추가</h2>' +
      '<div class="form-grid">' +
        '<div class="field"><label for="accId">아이디 <span class="tag-req">필수</span></label><input class="input" id="accId" maxlength="20" placeholder="예: 직원11" autocomplete="off"></div>' +
        '<div class="field"><label for="accName">이름 <span class="tag-req">필수</span></label><input class="input" id="accName" maxlength="20" placeholder="화면에 표시할 이름" autocomplete="off"></div>' +
        '<div class="field"><label for="accRole">권한</label><select class="input" id="accRole"><option value="직원">직원</option><option value="관리자">관리자</option></select></div>' +
        '<div class="field"><label for="accPw">초기 비밀번호 <span class="tag-opt">선택</span></label><input class="input" id="accPw" type="text" maxlength="64" placeholder="비워 두면 기본 초기 비밀번호" autocomplete="off"></div>' +
      '</div>' +
      '<div id="accAlert" class="alert" role="alert" hidden></div>' +
      '<div class="submit-row"><button type="submit" class="btn btn-primary">계정 추가</button></div>' +
      '<p class="field-hint">비밀번호를 비워 두면 기본 초기 비밀번호(temple1234)로 만들어집니다. 첫 로그인 뒤 [비밀번호 변경]으로 바꾸도록 안내해 주세요.</p>' +
    '</form>';

    var rows = accs.map(function (a) {
      var isSelf = a.id === selfId;
      return '<tr>' +
        '<td><strong>' + esc(a.id) + '</strong>' + (isSelf ? ' <span class="badge badge-info">내 계정</span>' : '') + '</td>' +
        '<td>' + esc(a.name) + '</td>' +
        '<td><span class="badge ' + (a.role === '관리자' ? 'badge-admin' : 'badge-staff') + '">' + esc(a.role) + '</span></td>' +
        '<td>' + (a.status === '사용' ? '<span class="badge badge-ok">사용</span>' : '<span class="badge badge-full">중지</span>') + '</td>' +
        '<td>' + esc(shortStamp(a.createdAt) || '-') + '</td>' +
        '<td>' + esc(shortStamp(a.lastLogin) || '-') + '</td>' +
        '<td class="actions">' +
          '<button type="button" class="btn btn-xs" data-act="acc-edit" data-id="' + esc(a.id) + '">수정</button>' +
          '<button type="button" class="btn btn-xs" data-act="acc-reset" data-id="' + esc(a.id) + '"' + (isSelf ? ' disabled title="본인 비밀번호는 [비밀번호 변경]에서 바꿔 주세요."' : '') + '>비밀번호 초기화</button>' +
          '<button type="button" class="btn btn-xs ' + (a.status === '사용' ? 'btn-danger-soft' : '') + '" data-act="acc-toggle" data-id="' + esc(a.id) + '"' + (isSelf ? ' disabled title="본인 계정은 중지할 수 없습니다."' : '') + '>' + (a.status === '사용' ? '사용 중지' : '사용 시작') + '</button>' +
        '</td>' +
        '</tr>';
    }).join('');

    html += '<div class="card"><h2 class="sec-title">계정 목록 (' + comma(accs.length) + '개)</h2>' +
      '<p class="field-hint list-note">계정이 ' + (admin ? '' : '') + '중지되면 그 계정으로는 로그인하거나 업무를 볼 수 없습니다. 비밀번호를 잊은 직원은 [비밀번호 초기화]를 눌러 기본 초기 비밀번호로 되돌려 주세요.</p>' +
      '<div class="table-scroll"><table class="tbl acc-tbl"><thead><tr><th>아이디</th><th>이름</th><th>권한</th><th>상태</th><th>생성일</th><th>최종 로그인</th><th>관리</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
    return html;
  }

  function onAccAdd() {
    var id = $('#accId').value.trim();
    var name = $('#accName').value.trim();
    var role = $('#accRole').value;
    var pw = $('#accPw').value;
    var alertEl = $('#accAlert');
    alertEl.hidden = true;
    if (!id || !name) {
      alertEl.hidden = false;
      alertEl.textContent = '아이디와 이름을 입력해 주세요.';
      return;
    }
    callApi('createAccount', { token: state.token, id: id, name: name, role: role, password: pw }).then(function (res) {
      if (res && res.ok) {
        if (res.usedDefaultPassword) {
          toast('계정 ' + res.account.id + '을(를) 추가했습니다. 초기 비밀번호는 temple1234입니다.');
        } else {
          toast('계정 ' + res.account.id + '을(를) 추가했습니다.');
        }
        refreshAccounts();
        return;
      }
      alertEl.hidden = false;
      alertEl.textContent = (res && res.message) || '계정을 추가하지 못했습니다.';
    }).catch(function () {
      alertEl.hidden = false;
      alertEl.textContent = '서버와 통신하지 못했습니다.';
    });
  }

  function onAccEdit(id) {
    var acc = findAccount(id);
    if (!acc) return;
    var self = state.user && state.user.id === id;
    openModal({
      title: '계정 수정 (' + acc.id + ')',
      body: '<div class="field"><label for="editAccName">이름</label><input class="input" id="editAccName" maxlength="20" value="' + esc(acc.name) + '"></div>' +
        '<div class="field"><label for="editAccRole">권한</label><select class="input" id="editAccRole"' + (self ? ' disabled' : '') + '>' +
        '<option value="직원"' + (acc.role === '직원' ? ' selected' : '') + '>직원</option>' +
        '<option value="관리자"' + (acc.role === '관리자' ? ' selected' : '') + '>관리자</option></select>' +
        (self ? '<p class="field-hint">본인 계정의 권한은 바꿀 수 없습니다.</p>' : '') + '</div>' +
        '<p class="field-error" id="editAccError"></p>',
      actions: [
        { label: '취소', cls: 'btn-ghost', onClick: closeModal },
        { label: '저장', cls: 'btn-primary', onClick: function () { onSubmitAccEdit(id); } }
      ]
    });
  }

  function onSubmitAccEdit(id) {
    var name = $('#editAccName').value.trim();
    var roleEl = $('#editAccRole');
    var cur = findAccount(id);
    var role = roleEl.disabled ? (cur ? cur.role : '직원') : roleEl.value;
    callApi('updateAccount', { token: state.token, id: id, name: name, role: role }).then(function (res) {
      if (res && res.ok) {
        closeModal();
        toast('계정 정보를 수정했습니다.');
        refreshAccounts();
      } else {
        var e = $('#editAccError');
        if (e) e.textContent = (res && res.message) || '수정하지 못했습니다.';
      }
    }).catch(function () {
      var e2 = $('#editAccError');
      if (e2) e2.textContent = '서버와 통신하지 못했습니다.';
    });
  }

  function onAccReset(id) {
    if (!id) return;
    confirmDialog('비밀번호 초기화', id + ' 계정의 비밀번호를 기본 초기 비밀번호(temple1234)로 되돌립니다. 계속할까요?', '초기화', function () {
      callApi('resetPassword', { token: state.token, id: id }).then(function (res) {
        if (res && res.ok) {
          infoDialog('비밀번호 초기화 완료', '<p><strong>' + esc(id) + '</strong> 계정의 비밀번호를 초기화했습니다.</p><p style="margin-top:8px;">임시 비밀번호: <strong>' + esc(res.tempPassword) + '</strong></p><p class="field-hint" style="margin-top:8px;">로그인한 뒤 [비밀번호 변경]에서 새 비밀번호로 바꿔 주세요.</p>');
          refreshAccounts();
        } else {
          toast((res && res.message) || '초기화하지 못했습니다.', true);
        }
      }).catch(function () { toast('서버와 통신하지 못했습니다.', true); });
    });
  }

  function onAccToggle(id) {
    var acc = findAccount(id);
    if (!acc) return;
    var toStatus = acc.status === '사용' ? '중지' : '사용';
    var run = function () {
      callApi('toggleAccount', { token: state.token, id: id, status: toStatus }).then(function (res) {
        if (res && res.ok) {
          toast(id + ' 계정을 ' + toStatus + ' 상태로 바꿨습니다.');
          refreshAccounts();
        } else {
          toast((res && res.message) || '상태를 바꾸지 못했습니다.', true);
        }
      }).catch(function () { toast('서버와 통신하지 못했습니다.', true); });
    };
    if (toStatus === '중지') {
      confirmDialog('계정 사용 중지', id + ' 계정을 중지하면 그 계정으로는 로그인하거나 업무를 볼 수 없습니다. 계속할까요?', '사용 중지', run);
    } else {
      run();
    }
  }

  // ---------------------------------------------------------------------------
  // 탭: 설정 (관리자 전용)
  // ---------------------------------------------------------------------------

  function renderSettingsTab() {
    var st = state.data.settings || {};
    function v(k) { return esc(st[k] !== undefined && st[k] !== null ? st[k] : ''); }
    var s = computeStats();
    var stateNote = s.isFull
      ? '현재 신청 아동 ' + comma(s.children) + '명 · 정원 ' + comma(s.capacity) + '명으로 마감 상태입니다. 정원을 신청 아동 수보다 크게 저장하면 신청서가 다시 열립니다.'
      : '현재 신청 아동 ' + comma(s.children) + '명 · 정원 ' + comma(s.capacity) + '명으로 신청을 받고 있습니다.';

    function field(label, key, maxlen, type) {
      return '<div class="field"><label for="set_' + esc(key) + '">' + esc(label) + '</label>' +
        '<input class="input" id="set_' + esc(key) + '" data-setting="' + esc(key) + '" value="' + v(key) + '" maxlength="' + maxlen + '"' + (type ? ' type="' + type + '" inputmode="numeric"' : '') + '>' +
        '<p class="field-error" data-serror="' + esc(key) + '"></p></div>';
    }

    return '<form id="settingsForm" novalidate>' +
      '<div class="card"><h2 class="sec-title">행사 기본 정보</h2><div class="form-grid">' +
        field('사찰명', '사찰명', 40) +
        field('행사명', '행사명', 40) +
        field('행사 일시', '행사일시', 60) +
        field('행사 장소', '행사장소', 60) +
      '</div></div>' +
      '<div class="card"><h2 class="sec-title">입금 계좌와 참가비</h2><div class="form-grid">' +
        field('은행명', '은행명', 30) +
        field('계좌번호', '계좌번호', 60) +
        field('예금주', '예금주', 30) +
        field('참가비(1인, 원)', '참가비(1인)', 7, 'text') +
      '</div>' +
      '<div class="form-grid" style="margin-top:16px;">' +
        field('모집 정원(명)', '정원', 5, 'text') +
        '<div class="field"><span class="label">정원 빠른 입력</span><div class="seg-btns" role="group" aria-label="정원 빠른 입력">' +
          '<button type="button" class="seg-btn" data-act="cap-quick" data-cap="200">200명</button>' +
          '<button type="button" class="seg-btn" data-act="cap-quick" data-cap="250">250명</button>' +
          '<button type="button" class="seg-btn" data-act="cap-quick" data-cap="300">300명</button>' +
        '</div><p class="field-hint">빠른 입력을 누르면 위 모집 정원 칸에 숫자만 들어갑니다. [설정 저장]을 눌러야 반영됩니다. 모집 정원은 1명~10,000명 사이의 숫자로 입력해 주세요.</p></div>' +
      '</div>' +
      '<p class="field-hint" style="margin-top:10px;">' + esc(stateNote) + ' 신청 아동 수가 모집 정원에 닿으면 신청 화면은 자동으로 마감되고 대기자 등록으로 바뀝니다.</p>' +
      '<p class="field-error" data-serror="정원"></p><p class="field-error" data-serror="참가비(1인)"></p>' +
      '</div>' +
      '<div class="card"><h2 class="sec-title">안내 문구</h2>' +
        '<div class="field"><label for="set_입금안내">입금 안내</label><textarea class="input" id="set_입금안내" data-setting="입금안내" maxlength="500" rows="3">' + v('입금안내') + '</textarea><p class="field-error" data-serror="입금안내"></p></div>' +
        '<div class="field" style="margin-top:12px;"><label for="set_접수안내">접수 안내</label><textarea class="input" id="set_접수안내" data-setting="접수안내" maxlength="500" rows="3">' + v('접수안내') + '</textarea><p class="field-error" data-serror="접수안내"></p></div>' +
      '</div>' +
      '<div id="settingsAlert" class="alert" role="alert" hidden></div>' +
      '<div class="submit-row"><button type="submit" class="btn btn-primary btn-lg">설정 저장</button></div>' +
      '</form>';
  }

  function onSettingsSave() {
    var form = $('#settingsForm');
    if (!form) return;
    var settings = {};
    $all('[data-setting]', form).forEach(function (el) {
      settings[el.getAttribute('data-setting')] = el.value.trim();
    });
    $all('.field-error', form).forEach(function (el) { el.textContent = ''; });
    var alertEl = $('#settingsAlert');
    alertEl.hidden = true;
    var capVal = settings['정원'];
    if (capVal !== undefined && (!/^\d+$/.test(capVal) || Number(capVal) < 1 || Number(capVal) > 10000)) {
      var capErr = form.querySelector('[data-serror="정원"]');
      if (capErr) capErr.textContent = '모집 정원은 1명~10,000명 사이의 숫자로 입력해 주세요.';
      alertEl.hidden = false;
      alertEl.textContent = '모집 정원을 다시 확인해 주세요.';
      return;
    }
    callApi('updateSettings', { token: state.token, settings: settings }).then(function (res) {
      if (res && res.ok) {
        state.data.settings = res.settings;
        state.data.config = res.config;
        state.config = res.config;
        toast('설정을 저장했습니다.');
        renderTab();
        return;
      }
      if (res && res.errors) {
        Object.keys(res.errors).forEach(function (k) {
          var el = form.querySelector('[data-serror="' + k + '"]');
          if (el) el.textContent = res.errors[k];
        });
      }
      alertEl.hidden = false;
      alertEl.textContent = (res && res.message) || '설정을 저장하지 못했습니다.';
    }).catch(function () {
      alertEl.hidden = false;
      alertEl.textContent = '서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    });
  }

  // ---------------------------------------------------------------------------
  // 탭: 보고서 인쇄
  // ---------------------------------------------------------------------------

  function renderReportsTab() {
    var admin = isAdminRole();
    var sheetUrl = 'https://docs.google.com/spreadsheets/d/1ORgFZbWDfpOgq9e5qTsWeOpPjjMQohKzLlO3kgvubVE/edit';
    function card(kind, title, desc) {
      return '<div class="report-card"><h2>' + esc(title) + '</h2><p>' + esc(desc) + '</p>' +
        '<div class="report-actions">' +
          '<button type="button" class="btn btn-primary" data-act="preview-report" data-kind="' + kind + '">미리보기 · PDF</button>' +
          '<button type="button" class="btn" data-act="download-report-csv" data-kind="' + kind + '">구글시트·엑셀(CSV)</button>' +
          '<button type="button" class="btn btn-ghost" data-act="print-report" data-kind="' + kind + '">바로 인쇄</button>' +
        '</div></div>';
    }
    return '<div class="card sheet-link-card">' +
      '<div><strong>연결된 구글 시트 원본 보기</strong><p class="field-hint" style="margin:4px 0 0;">전체 신청·아동·입금·대기자 시트를 구글 시트 앱이나 브라우저에서 바로 열고 내려받을 수 있습니다.</p></div>' +
      '<a class="btn btn-primary" href="' + sheetUrl + '" target="_blank" rel="noopener noreferrer">구글 시트 열기</a>' +
      '</div>' +
      '<div class="report-grid">' +
      card('apply', '신청순 명단 (A4 세로)', '접수한 순서대로 가족과 자녀 정보를 정리합니다.') +
      card('age', '나이순 명단 (A4 세로)', '어린 아동부터 나이 순으로 정렬한 자녀 명단입니다.') +
      card('payments', '입금내역서 (A4 가로)', '날짜별 입금 합계와 건별 입금 확인표, 최종 참가비 총입금내역입니다.') +
      card('stats', '통계 요약 (A4 세로)', '신청·성별·나이 구역·참가비·입금 현황을 한 장에 정리합니다.') +
      '</div>' +
      (admin
        ? '<div class="card"><label class="check-row"><input type="checkbox" id="printShowRrn"' + (state.printShowRrn ? ' checked' : '') + '><span>명단에 주민등록번호를 그대로 표시해 출력·저장합니다. (관리자 전용)</span></label>' +
          '<p class="field-hint">꺼 두면 주민등록번호 칸이 ******로 가려집니다. 직원 계정 보고서에는 주민등록번호 칸 자체가 없습니다.</p></div>'
        : '<p class="field-hint list-note">직원 계정 보고서에는 보험용 개인식별번호가 들어가지 않습니다.</p>') +
      '<p class="field-hint">휴대폰에 프린터가 연결돼 있지 않아도 [미리보기 · PDF]에서 화면으로 보고 HTML로 저장하거나, 인쇄 창 대상 프린터에서 "PDF로 저장"을 고르실 수 있습니다. [구글시트·엑셀(CSV)]는 바로 파일로 저장됩니다.</p>';
  }

  function rptHeader(title, extra) {
    var cfg = state.data.config || state.config || {};
    var meta = '출력일시: ' + esc(nowStampClient()) + '<br>출력자: ' + esc(state.user ? state.user.name : '') + ' (' + esc(state.user ? state.user.role : '') + ')';
    if (extra) meta += '<br>' + extra;
    return '<div class="rpt-head"><div><p class="rpt-temple">' + esc(cfg.templeName) + ' · ' + esc(cfg.eventName) + '</p><h1 class="rpt-title">' + esc(title) + '</h1></div><div class="rpt-meta">' + meta + '</div></div>';
  }

  function rptFoot(adminWithRrn) {
    var cfg = state.data.config || state.config || {};
    var txt = "본 문서는 '" + esc(cfg.eventName) + "' 신청 관리 자료입니다. 개인정보가 포함되어 있으므로 보관과 폐기에 유의해 주세요.";
    if (adminWithRrn) txt += ' 주민등록번호가 포함된 인쇄물이므로 행사보험 가입 목적 외로 쓰지 말고 안전하게 보관한 뒤 파기해 주세요.';
    return '<p class="rpt-foot">' + txt + '</p>';
  }

  function rptTable(headers, bodyRows, footRow) {
    var h = '<thead><tr>' + headers.map(function (c) {
      return '<th' + (c.num ? ' class="num"' : '') + (c.c ? ' class="c"' : '') + (c.w ? ' style="width:' + c.w + '"' : '') + '>' + esc(c.label) + '</th>';
    }).join('') + '</tr></thead>';
    var b = '<tbody>' + bodyRows.join('') + '</tbody>';
    var f = footRow ? '<tfoot>' + footRow + '</tfoot>' : '';
    return '<table>' + h + b + f + '</table>';
  }

  function reportMasked(cellText) {
    return '<span class="rpt-mask">' + esc(cellText) + '</span>';
  }

  function buildReportApply() {
    var admin = isAdminRole();
    var showRrn = admin && state.printShowRrn;
    var fams = state.data.families || [];
    var rows = [];
    var order = 1;
    fams.forEach(function (f) {
      (f.children || []).forEach(function (c) {
        rows.push('<tr>' +
          '<td class="num">' + (order++) + '</td>' +
          '<td class="c">' + esc(String(f.appliedAt).slice(0, 10)) + '</td>' +
          '<td class="c">' + esc(f.id) + '</td>' +
          '<td>' + esc(f.guardianName) + '</td>' +
          '<td class="nw">' + esc(f.guardianPhone) + '</td>' +
          '<td>' + esc(c.name) + '</td>' +
          '<td class="c">' + esc(c.gender) + '</td>' +
          '<td class="num">' + esc(c.age) + '</td>' +
          '<td>' + esc(c.org || '') + (c.grade ? ' ' + esc(c.grade) : '') + '</td>' +
          '<td class="nw">' + esc(c.phone || '-') + '</td>' +
          (admin ? '<td class="c">' + (showRrn ? esc(c.rrn || '') : reportMasked('******')) + '</td>' : '') +
          '<td class="c">' + (f.payment && f.payment.status === '확인' ? '확인' : '미확인') + '</td>' +
          '</tr>');
      });
    });
    var headers = [
      { label: '연번', num: true, w: '5%' },
      { label: '접수일', c: true, w: '9%' },
      { label: '가족ID', c: true, w: '7%' },
      { label: '보호자', w: '7%' },
      { label: '보호자 연락처', c: true, w: '12%' },
      { label: '아동명', w: '7%' },
      { label: '성별', c: true, w: '5%' },
      { label: '나이', num: true, w: '4%' },
      { label: '소속·학년', w: '10%' },
      { label: '아동 연락처', c: true, w: '12%' }
    ];
    if (admin) headers.push({ label: '주민등록번호', c: true, w: '13%' });
    headers.push({ label: '입금', c: true, w: '7%' });
    return '<div class="rpt">' + rptHeader('신청 명단 (신청순)', '총 ' + comma(fams.length) + '가족 · ' + comma(order - 1) + '명') +
      rptTable(headers, rows) + rptFoot(showRrn) + '</div>';
  }

  function buildReportAge() {
    var admin = isAdminRole();
    var showRrn = admin && state.printShowRrn;
    var fams = state.data.families || [];
    var list = allChildren(fams);
    list.sort(function (x, y) {
      return (x.c.age - y.c.age) || String(x.c.name).localeCompare(String(y.c.name), 'ko') || String(x.c.id).localeCompare(String(y.c.id));
    });
    var rows = list.map(function (r, i) {
      var c = r.c, f = r.f;
      return '<tr>' +
        '<td class="num">' + (i + 1) + '</td>' +
        '<td>' + esc(c.name) + '</td>' +
        '<td class="c">' + esc(c.gender) + '</td>' +
        '<td class="num">' + esc(c.age) + '</td>' +
        '<td>' + esc(c.org || '') + '</td>' +
        '<td>' + esc(c.grade || '') + '</td>' +
        '<td>' + esc(f.guardianName) + '</td>' +
        '<td class="nw">' + esc(f.guardianPhone) + '</td>' +
        (admin ? '<td class="c">' + (showRrn ? esc(c.rrn || '') : reportMasked('******')) + '</td>' : '') +
        '<td class="c">' + esc(f.id) + '</td>' +
        '<td class="c">' + (f.payment && f.payment.status === '확인' ? '확인' : '미확인') + '</td>' +
        '</tr>';
    });
    var headers = [
      { label: '연번', num: true, w: '6%' },
      { label: '아동명', w: '9%' },
      { label: '성별', c: true, w: '5%' },
      { label: '나이', num: true, w: '5%' },
      { label: '소속', w: '10%' },
      { label: '학년', w: '8%' },
      { label: '보호자', w: '9%' },
      { label: '보호자 연락처', c: true, w: '13%' }
    ];
    if (admin) headers.push({ label: '주민등록번호', c: true, w: '14%' });
    headers.push({ label: '가족ID', c: true, w: '7%' });
    headers.push({ label: '입금', c: true, w: '5%' });
    return '<div class="rpt">' + rptHeader('신청 명단 (나이순)', '어린 아동부터 · 총 ' + comma(list.length) + '명') +
      rptTable(headers, rows) + rptFoot(showRrn) + '</div>';
  }

  function buildReportPayments() {
    var fams = state.data.families || [];
    var s = computeStats();
    var byDate = {};
    fams.forEach(function (f) {
      var d = f.depositDate || '-';
      if (!byDate[d]) byDate[d] = { count: 0, confirmed: 0, todo: 0 };
      byDate[d].count += 1;
      if (f.payment && f.payment.status === '확인') byDate[d].confirmed += Number(f.fee) || 0;
      else byDate[d].todo += Number(f.fee) || 0;
    });
    var dates = Object.keys(byDate).sort();
    var dateRows = dates.map(function (d) {
      var x = byDate[d];
      return '<tr><td class="c">' + esc(d) + '</td><td class="num">' + comma(x.count) + '</td><td class="num">' + comma(x.confirmed) + '</td><td class="num">' + comma(x.todo) + '</td><td class="num">' + comma(x.confirmed + x.todo) + '</td></tr>';
    });
    var dateFoot = '<tr><td class="c">합계</td><td class="num">' + comma(fams.length) + '</td><td class="num">' + comma(s.confirmedFee) + '</td><td class="num">' + comma(s.todoFee) + '</td><td class="num">' + comma(s.totalFee) + '</td></tr>';
    var dateHeaders = [
      { label: '입금일자', c: true, w: '20%' },
      { label: '입금 건수(건)', num: true, w: '20%' },
      { label: '확인액(원)', num: true, w: '20%' },
      { label: '미확인액(원)', num: true, w: '20%' },
      { label: '일별 합계(원)', num: true, w: '20%' }
    ];

    var sorted = fams.slice().sort(function (a, b) {
      if (a.depositDate !== b.depositDate) return a.depositDate < b.depositDate ? -1 : 1;
      return String(a.id) < String(b.id) ? -1 : 1;
    });
    var detailRows = sorted.map(function (f, i) {
      var p = f.payment || { status: '미확인', confirmedBy: '', confirmedAt: '' };
      return '<tr>' +
        '<td class="num">' + (i + 1) + '</td>' +
        '<td class="c">' + esc(f.id) + '</td>' +
        '<td>' + esc(f.guardianName) + '</td>' +
        '<td class="num">' + comma(f.childCount) + '</td>' +
        '<td class="num">' + comma(f.fee) + '</td>' +
        '<td>' + esc(f.depositor) + '</td>' +
        '<td class="c">' + esc(f.depositDate) + '</td>' +
        '<td class="c">' + (p.status === '확인' ? '확인' : '미확인') + '</td>' +
        '<td>' + esc(p.confirmedBy || '-') + '</td>' +
        '<td class="nw">' + esc(shortStamp(p.confirmedAt) || '-') + '</td>' +
        '</tr>';
    });
    var detailFoot = '<tr><td colspan="4" class="num">합계</td><td class="num">' + comma(s.totalFee) + '</td><td colspan="5">확인 ' + comma(s.confirmedFee) + '원 · 미확인 ' + comma(s.todoFee) + '원</td></tr>';
    var detailHeaders = [
      { label: '연번', num: true, w: '5%' },
      { label: '가족ID', c: true, w: '7%' },
      { label: '보호자', w: '11%' },
      { label: '자녀수', num: true, w: '6%' },
      { label: '참가비(원)', num: true, w: '11%' },
      { label: '입금자명', w: '11%' },
      { label: '입금일자', c: true, w: '10%' },
      { label: '상태', c: true, w: '6%' },
      { label: '확인자', w: '8%' },
      { label: '확인시각', w: '13%' }
    ];

    var sumBoxes = '<div class="rpt-sum">' +
      '<div class="rpt-box"><span>총 예정 참가비</span><b>' + comma(s.totalFee) + '원</b></div>' +
      '<div class="rpt-box"><span>입금 확인액 (' + comma(s.confirmedFam) + '가족)</span><b>' + comma(s.confirmedFee) + '원</b></div>' +
      '<div class="rpt-box"><span>미확인액 (' + comma(s.todoFam) + '가족)</span><b>' + comma(s.todoFee) + '원</b></div>' +
      '<div class="rpt-box"><span>신청 가족 / 아동</span><b>' + comma(s.families) + '가족 / ' + comma(s.children) + '명</b></div>' +
      '<div class="rpt-box"><span>대기자</span><b>' + comma(s.waitlist) + '가족</b></div>' +
      '</div>';

    return '<div class="rpt">' +
      rptHeader('입금내역서', '최종 참가비 총입금내역 · 신청 ' + comma(s.families) + '가족 · ' + comma(s.children) + '명') +
      '<div class="rpt-sec">1. 최종 참가비 총입금내역 요약</div>' + sumBoxes +
      '<div class="rpt-sec">2. 날짜별 입금내역 및 일별 총금액</div>' + rptTable(dateHeaders, dateRows, dateFoot) +
      '<div class="rpt-sec">3. 건별 입금 확인표</div>' + rptTable(detailHeaders, detailRows, detailFoot) +
      rptFoot(false) +
      '</div>';
  }

  function buildReportStats() {
    var s = computeStats();
    var cfg = state.data.config || state.config || {};

    var sumBoxes = '<div class="rpt-sum">' +
      '<div class="rpt-box"><span>신청 가족</span><b>' + comma(s.families) + '가족</b></div>' +
      '<div class="rpt-box"><span>신청 아동 / 정원</span><b>' + comma(s.children) + ' / ' + comma(s.capacity) + '명</b></div>' +
      '<div class="rpt-box"><span>남 / 여</span><b>' + comma(s.male) + ' / ' + comma(s.female) + '명</b></div>' +
      '<div class="rpt-box"><span>대기자</span><b>' + comma(s.waitlist) + '가족</b></div>' +
      '</div>' +
      '<div class="rpt-sum">' +
      '<div class="rpt-box"><span>참가비 총예정액</span><b>' + comma(s.totalFee) + '원</b></div>' +
      '<div class="rpt-box"><span>입금 확인액</span><b>' + comma(s.confirmedFee) + '원</b></div>' +
      '<div class="rpt-box"><span>미확인액</span><b>' + comma(s.todoFee) + '원</b></div>' +
      '<div class="rpt-box"><span>입금 확인 가족</span><b>' + comma(s.confirmedFam) + '가족</b></div>' +
      '</div>';

    var genderRows = [
      '<tr><td class="c">남</td><td class="num">' + comma(s.male) + '</td><td class="num">' + fmt.pct(s.male, s.children) + '</td></tr>',
      '<tr><td class="c">여</td><td class="num">' + comma(s.female) + '</td><td class="num">' + fmt.pct(s.female, s.children) + '</td></tr>',
      '<tr><td class="c">합계</td><td class="num">' + comma(s.children) + '</td><td class="num">100.0%</td></tr>'
    ];
    var bandRows = s.bands.map(function (b) {
      return '<tr><td class="c">' + esc(b[0]) + '</td><td class="num">' + comma(b[1]) + '</td><td class="num">' + fmt.pct(b[1], s.children) + '</td></tr>';
    });
    if (s.otherBand) bandRows.push('<tr><td class="c">기타(범위 밖)</td><td class="num">' + comma(s.otherBand) + '</td><td class="num">' + fmt.pct(s.otherBand, s.children) + '</td></tr>');
    bandRows.push('<tr><td class="c">합계</td><td class="num">' + comma(s.children) + '</td><td class="num">100.0%</td></tr>');

    var ageRows = [];
    for (var a = 3; a <= 15; a++) {
      ageRows.push('<tr><td class="c">' + a + '세</td><td class="num">' + comma(s.perAge[a] || 0) + '</td></tr>');
    }

    var byDate = {};
    (state.data.families || []).forEach(function (f) {
      var d = f.depositDate || '-';
      if (!byDate[d]) byDate[d] = { count: 0, confirmed: 0, todo: 0 };
      byDate[d].count += 1;
      if (f.payment && f.payment.status === '확인') byDate[d].confirmed += Number(f.fee) || 0;
      else byDate[d].todo += Number(f.fee) || 0;
    });
    var dateRows = Object.keys(byDate).sort().map(function (d) {
      var x = byDate[d];
      return '<tr><td class="c">' + esc(d) + '</td><td class="num">' + comma(x.count) + '</td><td class="num">' + comma(x.confirmed) + '</td><td class="num">' + comma(x.todo) + '</td><td class="num">' + comma(x.confirmed + x.todo) + '</td></tr>';
    });
    dateRows.push('<tr><td class="c">합계</td><td class="num">' + comma(s.families) + '</td><td class="num">' + comma(s.confirmedFee) + '</td><td class="num">' + comma(s.todoFee) + '</td><td class="num">' + comma(s.totalFee) + '</td></tr>');

    var capPct = s.capacity ? Math.min(100, Math.round((s.children / s.capacity) * 1000) / 10) : 0;
    var feePct = s.totalFee ? Math.min(100, Math.round((s.confirmedFee / s.totalFee) * 1000) / 10) : 0;

    return '<div class="rpt">' +
      rptHeader('통계 요약', '행사: ' + esc(cfg.eventName) + (cfg.eventWhen ? ' · ' + esc(cfg.eventWhen) : '')) +
      '<div class="rpt-sec">1. 전체 현황</div>' + sumBoxes +
      '<div class="rpt-sec">2. 정원 진행</div>' +
      '<div class="rpt-bar"><i style="width:' + capPct + '%"></i></div>' +
      '<p>신청 아동 ' + comma(s.children) + '명 / 정원 ' + comma(s.capacity) + '명 (' + fmt.pct(s.children, s.capacity) + ') · 남은 자리 ' + comma(s.remaining) + '명' + (s.isFull ? ' · 마감' : '') + '</p>' +
      '<div class="rpt-sec">3. 남·여 분포</div>' +
      rptTable([{ label: '성별', c: true, w: '34%' }, { label: '인원(명)', num: true, w: '33%' }, { label: '비율', num: true, w: '33%' }], genderRows) +
      '<div class="rpt-sec">4. 나이 구역 분포</div>' +
      rptTable([{ label: '나이 구역', c: true, w: '34%' }, { label: '인원(명)', num: true, w: '33%' }, { label: '비율', num: true, w: '33%' }], bandRows) +
      '<div class="rpt-sec">5. 나이별 인원</div>' +
      rptTable([{ label: '나이', c: true, w: '50%' }, { label: '인원(명)', num: true, w: '50%' }], ageRows) +
      '<div class="rpt-sec">6. 참가비 입금 현황</div>' +
      '<div class="rpt-bar"><i style="width:' + feePct + '%"></i></div>' +
      '<p>총예정 ' + comma(s.totalFee) + '원 · 입금 확인 ' + comma(s.confirmedFee) + '원 (' + fmt.pct(s.confirmedFee, s.totalFee) + ') · 미확인 ' + comma(s.todoFee) + '원 (' + fmt.pct(s.todoFee, s.totalFee) + ')</p>' +
      '<div class="rpt-sec">7. 날짜별 입금내역</div>' +
      rptTable([
        { label: '입금일자', c: true, w: '20%' },
        { label: '건수', num: true, w: '16%' },
        { label: '확인액(원)', num: true, w: '22%' },
        { label: '미확인액(원)', num: true, w: '22%' },
        { label: '합계(원)', num: true, w: '20%' }
      ], dateRows) +
      rptFoot(false) +
      '</div>';
  }

  function buildReport(kind) {
    if (kind === 'age') return buildReportAge();
    if (kind === 'payments') return buildReportPayments();
    if (kind === 'stats') return buildReportStats();
    return buildReportApply();
  }

  function setPageStyle(orientation) {
    var el = document.getElementById('pageStyle');
    if (!el) {
      el = document.createElement('style');
      el.id = 'pageStyle';
      document.head.appendChild(el);
    }
    el.textContent = '@page { size: A4 ' + orientation + '; margin: 12mm; }';
  }

  function reportLabel(kind) {
    if (kind === 'age') return '나이순_명단';
    if (kind === 'payments') return '입금내역서';
    if (kind === 'stats') return '통계_요약';
    return '신청순_명단';
  }

  function triggerDownload(filename, content, mime) {
    try {
      var blob = new Blob([content], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 250);
      toast(filename + ' 저장을 시작했습니다.');
    } catch (e) {
      toast('파일 저장을 시작하지 못했습니다.', true);
    }
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function downloadReportCsv(kind) {
    var fams = (state.data && state.data.families) || [];
    var admin = isAdminRole();
    var showRrn = admin && state.printShowRrn;
    var rows = [];
    if (kind === 'apply' || kind === 'age') {
      var header = ['연번', '접수일', '가족ID', '보호자', '보호자 연락처', '아동명', '성별', '나이', '소속', '학년', '아동 연락처'];
      if (admin) header.push('주민등록번호');
      header.push('입금상태');
      rows.push(header);
      var list = allChildren(fams);
      if (kind === 'age') {
        list.sort(function (x, y) {
          return (x.c.age - y.c.age) || String(x.c.name).localeCompare(String(y.c.name), 'ko') || String(x.c.id).localeCompare(String(y.c.id));
        });
      }
      list.forEach(function (r, idx) {
        var f = r.f, c = r.c;
        var line = [
          idx + 1,
          String(f.appliedAt || '').slice(0, 10),
          f.id,
          f.guardianName,
          f.guardianPhone,
          c.name,
          c.gender,
          c.age,
          c.org || '',
          c.grade || '',
          c.phone || ''
        ];
        if (admin) line.push(showRrn ? (c.rrn || '') : '******');
        line.push(payStatusOf(f) === '확인' ? '확인' : '미확인');
        rows.push(line);
      });
    } else if (kind === 'payments') {
      rows.push(['가족ID', '보호자', '아동', '자녀수', '참가비', '입금자명', '입금일자', '입금상태', '확인자', '확인시각']);
      fams.forEach(function (f) {
        var p = f.payment || { status: '미확인' };
        var childNames = (f.children || []).map(function (c) { return c.name; }).join(', ');
        rows.push([
          f.id, f.guardianName, childNames, f.childCount, f.fee,
          f.depositor, f.depositDate, p.status === '확인' ? '입금확인' : '미확인',
          p.confirmedBy || '', p.confirmedAt || ''
        ]);
      });
    } else {
      var s = computeStats();
      rows.push(['항목', '값', '비고']);
      rows.push(['신청 가족', s.families, '가족']);
      rows.push(['신청 아동', s.children, '정원 ' + s.capacity + '명 중']);
      rows.push(['남은 자리', s.remaining, '명']);
      rows.push(['대기자', s.waitlist, '가족']);
      rows.push(['참가비 총예정액', s.totalFee, '원']);
      rows.push(['입금 확인액', s.confirmedFee, s.confirmedFam + '가족']);
      rows.push(['미확인액', s.todoFee, s.todoFam + '가족']);
      rows.push(['남아', s.male, '명']);
      rows.push(['여아', s.female, '명']);
    }
    var csv = '\uFEFF' + rows.map(function (line) { return line.map(csvCell).join(','); }).join('\r\n');
    var stamp = nowStampClient().slice(0, 10).replace(/-/g, '');
    triggerDownload('여름불교학교_' + reportLabel(kind) + '_' + stamp + '.csv', csv, 'text/csv;charset=utf-8;');
  }

  function buildStandaloneReportHtml(kind) {
    var orientation = kind === 'payments' ? 'landscape' : 'portrait';
    var inner = buildReport(kind);
    return '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>여름불교학교 ' + esc(reportLabel(kind).replace(/_/g, ' ')) + '</title>' +
      '<style>@page{size:A4 ' + orientation + ';margin:12mm;}body{font-family:-apple-system,BlinkMacSystemFont,"Malgun Gothic",sans-serif;color:#222;margin:16px;font-size:13px;}' +
      '.rpt-head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #5A4A2A;padding-bottom:8px;margin-bottom:14px;gap:12px;}' +
      '.rpt-temple{margin:0;color:#666;font-size:12px;}.rpt-title{margin:2px 0 0;font-size:20px;}.rpt-meta{text-align:right;font-size:11px;color:#555;}' +
      'table{width:100%;border-collapse:collapse;margin:8px 0 14px;font-size:12px;}th,td{border:1px solid #C8C0AA;padding:6px 7px;text-align:left;}th{background:#F7F1DC;font-weight:700;}' +
      '.num{text-align:right;}.c{text-align:center;}.nw{white-space:nowrap;}.rpt-sum{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 14px;}.rpt-box{border:1px solid #D8CCA8;background:#FFFDF3;padding:8px 12px;border-radius:8px;min-width:130px;}.rpt-box span{display:block;font-size:11px;color:#666;}.rpt-box b{font-size:15px;}' +
      '.rpt-sec{font-weight:700;margin:14px 0 6px;font-size:14px;}.rpt-foot{font-size:11px;color:#666;border-top:1px solid #DDD;padding-top:8px;margin-top:16px;}' +
      '.no-print{margin-bottom:12px;text-align:right;}.no-print button{padding:8px 14px;font-size:14px;font-weight:700;border-radius:8px;border:1px solid #8A6A2F;background:#FFF8D6;cursor:pointer;}' +
      '@media print{.no-print{display:none!important;}body{margin:0;}}</style></head><body>' +
      '<div class="no-print"><button onclick="window.print()">PDF로 저장 / 인쇄</button></div>' +
      inner + '</body></html>';
  }

  function downloadReportHtml(kind) {
    var stamp = nowStampClient().slice(0, 10).replace(/-/g, '');
    triggerDownload('여름불교학교_' + reportLabel(kind) + '_' + stamp + '.html', buildStandaloneReportHtml(kind), 'text/html;charset=utf-8;');
  }

  function closeReportPreview() {
    var ov = document.getElementById('reportPreviewOverlay');
    if (ov) ov.parentNode.removeChild(ov);
  }

  function openReportPreview(kind) {
    closeReportPreview();
    var ov = document.createElement('div');
    ov.id = 'reportPreviewOverlay';
    ov.className = 'rpt-preview-overlay';
    ov.innerHTML =
      '<div class="rpt-preview-bar">' +
        '<strong>' + esc(reportLabel(kind).replace(/_/g, ' ')) + ' 미리보기</strong>' +
        '<div class="rpt-preview-btns">' +
          '<button type="button" class="btn btn-primary btn-sm" data-p-act="print">PDF로 저장 / 인쇄</button>' +
          '<button type="button" class="btn btn-sm" data-p-act="html">HTML 저장</button>' +
          '<button type="button" class="btn btn-sm" data-p-act="csv">CSV 저장</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-p-act="close">닫기</button>' +
        '</div>' +
      '</div>' +
      '<p class="rpt-preview-hint">휴대폰에 프린터가 없으면 [PDF로 저장 / 인쇄]를 누른 뒤 대상 프린터에서 "PDF로 저장"을 선택하거나, [HTML 저장]·[CSV 저장] 버튼으로 파일로 내려받으실 수 있습니다.</p>' +
      '<div class="rpt-preview-body">' + buildReport(kind) + '</div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', function (e) {
      var b = e.target.closest('[data-p-act]');
      if (!b) return;
      var a = b.getAttribute('data-p-act');
      if (a === 'close') closeReportPreview();
      else if (a === 'print') doPrint(kind);
      else if (a === 'html') downloadReportHtml(kind);
      else if (a === 'csv') downloadReportCsv(kind);
    });
  }

  function doPrint(kind) {
    var area = $('#printArea');
    area.innerHTML = buildReport(kind);
    setPageStyle(kind === 'payments' ? 'landscape' : 'portrait');
    setTimeout(function () {
      try { window.print(); } catch (e) { toast('인쇄 창을 열지 못했습니다. [HTML 저장] 또는 [CSV 저장]을 이용해 주세요.', true); }
    }, 80);
  }

  // ---------------------------------------------------------------------------
  // 비밀번호 변경 모달
  // ---------------------------------------------------------------------------

  function openPasswordModal() {
    openModal({
      title: '비밀번호 변경',
      body: '<div class="field"><label for="pwCurrent">현재 비밀번호</label><input class="input" type="password" id="pwCurrent" autocomplete="current-password"></div>' +
        '<div class="field"><label for="pwNew">새 비밀번호 (6자 이상)</label><input class="input" type="password" id="pwNew" autocomplete="new-password"></div>' +
        '<div class="field"><label for="pwNew2">새 비밀번호 확인</label><input class="input" type="password" id="pwNew2" autocomplete="new-password"></div>' +
        '<p class="field-error" id="pwError"></p>',
      actions: [
        { label: '취소', cls: 'btn-ghost', onClick: closeModal },
        { label: '변경', cls: 'btn-primary', onClick: submitPasswordChange }
      ]
    });
  }

  function submitPasswordChange() {
    var cur = $('#pwCurrent').value;
    var nw = $('#pwNew').value;
    var nw2 = $('#pwNew2').value;
    var err = $('#pwError');
    err.textContent = '';
    if (!cur) { err.textContent = '현재 비밀번호를 입력해 주세요.'; return; }
    if (nw.length < 6) { err.textContent = '새 비밀번호는 6자 이상 입력해 주세요.'; return; }
    if (nw !== nw2) { err.textContent = '새 비밀번호 확인이 일치하지 않습니다.'; return; }
    callApi('changePassword', { token: state.token, currentPassword: cur, newPassword: nw }).then(function (res) {
      if (res && res.ok) {
        closeModal();
        toast('비밀번호를 변경했습니다.');
      } else if (res && res.code === 'AUTH') {
        closeModal();
        handleAuthExpired(res.message);
      } else {
        err.textContent = (res && res.message) || '변경하지 못했습니다.';
      }
    }).catch(function () {
      err.textContent = '서버와 통신하지 못했습니다.';
    });
  }


  // ---------------------------------------------------------------------------
  // 이벤트 연결
  // ---------------------------------------------------------------------------

  function bindEvents() {
    $('#modal').addEventListener('click', function (e) { if (e.target === this) closeModal(); });

    $('#logoutBtn').addEventListener('click', onLogout);
    $('#pwBtn').addEventListener('click', openPasswordModal);
    $('#refreshBtn').addEventListener('click', function () {
      if (!state.token) return;
      callApi('getData', { token: state.token }).then(function (res) {
        if (!res || !res.ok) {
          if (!res || res.code === 'AUTH') handleAuthExpired(res && res.message);
          else toast((res && res.message) || '새로고침하지 못했습니다.', true);
          return;
        }
        state.user = res.user;
        state.data = res.data;
        state.config = res.data.config;
        if (isAdminRole()) {
          loadAccounts().then(function () { renderStaff(); toast('최신 자료로 새로 고쳤습니다.'); });
        } else {
          state.accounts = null;
          renderStaff();
          toast('최신 자료로 새로 고쳤습니다.');
        }
      }).catch(function () { toast('서버와 통신하지 못했습니다.', true); });
    });

    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (!form || !form.id) return;
      if (form.id === 'loginForm') { e.preventDefault(); onLoginSubmit(e); }
      else if (form.id === 'accAddForm') { e.preventDefault(); onAccAdd(); }
      else if (form.id === 'settingsForm') { e.preventDefault(); onSettingsSave(); }
    });

    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.matches) return;
      if (t.id === 'searchInput') { state.searchQuery = t.value; renderSearchResults(); return; }
      if (t.id === 'paySearchInput') { state.payQuery = t.value; updatePayListArea(); return; }
    });

    $('#tabs').addEventListener('click', function (e) {
      var btn = e.target.closest('.tab');
      if (!btn) return;
      switchTab(btn.getAttribute('data-tab'));
    });

    $('#tabContent').addEventListener('click', function (e) {
      var el = e.target.closest('[data-act]');
      if (!el || el.disabled) return;
      var act = el.getAttribute('data-act');
      if (act === 'pay-toggle') { onPayToggle(el); return; }
      if (act === 'pay-search-clear') {
        state.payQuery = '';
        var pinp = $('#paySearchInput');
        if (pinp) { pinp.value = ''; try { pinp.focus(); } catch (err) { /* 무시 */ } }
        updatePayListArea();
        return;
      }
      if (act === 'set-sort') { state.listSort = el.getAttribute('data-sort'); state.childSortCol = ''; renderTab(); }
      else if (act === 'sort-col') {
        var col = el.getAttribute('data-col');
        if (state.childSortCol === col) {
          state.childSortDir = state.childSortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.childSortCol = col;
          state.childSortDir = 'asc';
        }
        renderTab();
      }
      else if (act === 'go-pay-filter') {
        var fval = el.getAttribute('data-filter') || 'todo';
        state.payFilter = fval;
        state.payQuery = '';
        if (state.tab !== 'payments') {
          switchTab('payments');
        } else {
          renderTab();
        }
        setTimeout(function () {
          var target = $('#payListArea');
          if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      }
      else if (act === 'set-view') { state.listMode = el.getAttribute('data-view'); renderTab(); }
      else if (act === 'toggle-rrn') {
        toggleRrn(el.getAttribute('data-cid'));
        if (state.tab === 'search') renderSearchResults(); else renderTab();
      }
      else if (act === 'toggle-rrn-all') { toggleRrnAll(); renderTab(); }
      else if (act === 'pay-filter') { state.payFilter = el.getAttribute('data-filter'); renderTab(); }
      else if (act === 'wait-next') { onWaitNext(el.getAttribute('data-wno')); }
      else if (act === 'acc-edit') { onAccEdit(el.getAttribute('data-id')); }
      else if (act === 'acc-reset') { onAccReset(el.getAttribute('data-id')); }
      else if (act === 'acc-toggle') { onAccToggle(el.getAttribute('data-id')); }
      else if (act === 'cap-quick') {
        var inp = $('#set_정원');
        if (inp) { inp.value = el.getAttribute('data-cap'); inp.focus(); }
      }
      else if (act === 'preview-report') { openReportPreview(el.getAttribute('data-kind')); }
      else if (act === 'download-report-csv') { downloadReportCsv(el.getAttribute('data-kind')); }
      else if (act === 'print-report') { doPrint(el.getAttribute('data-kind')); }
    });

    $('#tabContent').addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.matches) return;
      if (t.id === 'printShowRrn') { state.printShowRrn = t.checked; return; }
    });
  }

  // ---------------------------------------------------------------------------
  // 시작
  // ---------------------------------------------------------------------------

  function init() {
    bindEvents();
    if (!hasServer()) {
      var banner = $('#gasUrlNotice');
      if (banner) banner.hidden = false;
      var alertEl = $('#loginAlert');
      if (alertEl) { alertEl.hidden = false; alertEl.textContent = '구글 시트 연동 주소(config.js)가 아직 설정되지 않았습니다. 배포 안내에 따라 Apps Script /exec 주소를 넣어 주세요.'; }
      show($('#loginView'));
      return;
    }
    callApi('bootstrap', {}).then(function (res) {
      if (res && res.ok && res.config) {
        var cfg = res.config;
        $('#loginTemple').textContent = cfg.templeName || '';
        document.title = (cfg.eventName || '여름불교학교') + ' 신청 관리';
      }
    }).catch(function () { /* 로그인 화면은 그대로 보여 줍니다 */ });
    var saved = getStoredToken();
    if (saved) {
      state.token = saved;
      enterStaff(null);
    } else {
      openLogin();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
