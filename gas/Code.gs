/**
 * 여름불교학교 신청·관리 웹앱 - 구글 시트 + Apps Script 서버 코드
 *
 * 구성
 *  - 시트 6개를 자동으로 만들고 예시 데이터(100가족, 아동 200명, 직원 계정 10개, 관리자 1개)를 넣습니다.
 *  - 웹앱(신청 화면)은 index.html 이고, 모든 통신은 api(action, payload) 한 곳으로 들어옵니다.
 *  - 로그인 세션은 CacheService에 6시간 동안 보관합니다.
 *  - 직원 계정에는 주민등록번호(rrn) 값을 서버 응답에서 아예 만들지 않습니다.
 *
 * 처음 설치할 때 Apps Script 편집기에서 실행하는 함수
 *  - setupAll()          : 시트와 예시 데이터를 처음 상태로 되돌립니다(기존 자료 모두 지워짐).
 *  - clearApplications() : 예시 신청 자료(가족·아동·입금확인·대기자)만 지웁니다. 계정과 설정은 남습니다.
 */

var TSS = (function () {
  'use strict';

  var TZ = 'Asia/Seoul';
  var DEFAULT_PASSWORD = 'temple1234';
  var SESSION_TTL_SEC = 21600; // 6시간
  var MAX_CHILDREN = 6;
  var AGE_RECOMMEND_MIN = 3;
  var AGE_RECOMMEND_MAX = 15;
  var AGE_HARD_MIN = 1;
  var AGE_HARD_MAX = 19;
  var SEED = 20270715;
  var SESSION_PREFIX = 'TSS_SES_';

  var SHEETS = {
    FAMILY: '가족신청',
    CHILD: '아동명단',
    PAY: '입금확인',
    WAIT: '대기자명단',
    ACCOUNT: '계정관리',
    SETTING: '설정'
  };

  var HEADERS = {
    FAMILY: ['가족ID', '접수일시', '보호자성명', '보호자연락처', '자녀수', '참가비', '입금자명', '입금일자', '동의서동의', '법정대리인확인'],
    CHILD: ['아동ID', '가족ID', '보호자성명', '아동성명', '성별', '나이', '소속', '학년', '아동연락처', '주민등록번호', '접수일시'],
    PAY: ['가족ID', '보호자성명', '입금자명', '입금일자', '참가비', '확인상태', '확인자', '확인시각', '최종변경자', '최종변경시각'],
    WAIT: ['대기번호', '접수일시', '보호자성명', '연락처', '자녀수', '아동메모', '상태', '처리자', '처리일시'],
    ACCOUNT: ['아이디', '이름', '권한', '비밀번호해시', '소금값', '상태', '생성일', '최종로그인'],
    SETTING: ['항목', '값', '설명']
  };

  // 설정 시트의 기본 항목. 값은 배포 후 [설정] 탭이나 설정 시트에서 바꿀 수 있습니다.
  var SETTING_DEFAULTS = [
    ['사찰명', '[사찰명]', '신청 화면과 인쇄물에 표시되는 사찰 이름'],
    ['행사명', '여름불교학교', '행사 이름'],
    ['행사일시', '2027년 여름 (일정 확정 후 입력)', '행사 일시'],
    ['행사장소', '[장소]', '행사 장소'],
    ['은행명', '[은행명]', '입금 받는 은행'],
    ['계좌번호', '[계좌번호]', '입금 받는 계좌번호'],
    ['예금주', '[예금주]', '계좌 예금주'],
    ['참가비(1인)', '20000', '아동 1인당 참가비(원)'],
    ['정원', '200', '신청 받을 아동 정원(명). 신청 아동 수가 이 수에 닿으면 마감되고 대기자로 등록됩니다.'],
    ['입금안내', '참가비를 위 계좌로 먼저 입금하신 뒤 신청서를 작성해 주세요. 입금자명과 입금일자를 정확히 적어 주시면 확인이 빠릅니다.', '신청 화면의 입금 안내 문구'],
    ['접수안내', '여름불교학교에 참가할 아동을 신청받습니다. 개인정보 수집·이용 및 법정대리인 동의 후 신청서를 제출해 주세요.', '신청 화면의 접수 안내 문구']
  ];

  var SETTING_LIMITS = {
    '사찰명': 40,
    '행사명': 40,
    '행사일시': 60,
    '행사장소': 60,
    '은행명': 30,
    '계좌번호': 60,
    '예금주': 30,
    '입금안내': 500,
    '접수안내': 500
  };

  var ROLE_ADMIN = '관리자';
  var ROLE_STAFF = '직원';

  // ---------------------------------------------------------------------------
  // 기본 도우미
  // ---------------------------------------------------------------------------

  function getSS_() {
    return SpreadsheetApp.getActiveSpreadsheet();
  }

  function padLeft_(str, len) {
    var s = String(str);
    while (s.length < len) s = '0' + s;
    return s;
  }

  function pad2_(n) {
    return padLeft_(n, 2);
  }

  function trimStr_(v) {
    return String(v === null || v === undefined ? '' : v).trim();
  }

  function normalizeDigits_(v) {
    return String(v === null || v === undefined ? '' : v).replace(/[^0-9]/g, '');
  }

  function nowStamp_() {
    return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
  }

  function isInitialized_() {
    var ss = getSS_();
    if (!ss) return false;
    var keys = ['FAMILY', 'CHILD', 'PAY', 'WAIT', 'ACCOUNT', 'SETTING'];
    for (var i = 0; i < keys.length; i++) {
      if (!ss.getSheetByName(SHEETS[keys[i]])) return false;
    }
    return true;
  }

  function initError_() {
    return {
      ok: false,
      code: 'NOT_INITIALIZED',
      message: '초기 설정이 필요합니다. Apps Script 편집기에서 setupAll()을 한 번 실행해 주세요.'
    };
  }

  function sheet_(key) {
    return getSS_().getSheetByName(SHEETS[key]);
  }

  function readSheetRaw_(key) {
    var sh = sheet_(key);
    if (!sh) return [];
    var lr = sh.getLastRow();
    if (lr < 2) return [];
    return sh.getRange(2, 1, lr - 1, HEADERS[key].length).getValues();
  }

  function readRows_(key) {
    return readSheetRaw_(key).filter(function (r) {
      return trimStr_(r[0]) !== '';
    });
  }

  function padRow_(row, len) {
    var out = [];
    for (var i = 0; i < len; i++) {
      out.push(row[i] === null || row[i] === undefined ? '' : String(row[i]));
    }
    return out;
  }

  function writeTable_(sh, header, rows) {
    var lc = header.length;
    var matrix = [header];
    rows.forEach(function (r) {
      matrix.push(padRow_(r, lc));
    });
    var rng = sh.getRange(1, 1, matrix.length, lc);
    rng.setNumberFormat('@');
    rng.setValues(matrix);
    var hr = sh.getRange(1, 1, 1, lc);
    hr.setBackground('#FAF3CC');
    hr.setFontWeight('bold');
    hr.setHorizontalAlignment('center');
    sh.setFrozenRows(1);
  }

  // ---------------------------------------------------------------------------
  // 비밀번호·세션
  // ---------------------------------------------------------------------------

  function bytesToHex_(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
      out += ('0' + b.toString(16)).slice(-2);
    }
    return out;
  }

  function hashPassword_(password, salt) {
    var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password));
    return bytesToHex_(digest);
  }

  function newSalt_() {
    var raw = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    return raw.slice(0, 24);
  }

  function createSession_(accountId) {
    var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    CacheService.getScriptCache().put(SESSION_PREFIX + token, JSON.stringify({ id: accountId }), SESSION_TTL_SEC);
    return token;
  }

  // ---------------------------------------------------------------------------
  // 시트 읽고 쓰기: 설정·계정
  // ---------------------------------------------------------------------------

  function readSettings_() {
    var rows = readRows_('SETTING');
    var map = {};
    rows.forEach(function (r) {
      var k = trimStr_(r[0]);
      if (k) map[k] = String(r[1] === null || r[1] === undefined ? '' : r[1]);
    });
    SETTING_DEFAULTS.forEach(function (d) {
      if (!(d[0] in map) || map[d[0]] === '') map[d[0]] = d[1];
    });
    return map;
  }

  function buildConfig_(s) {
    var fee = parseInt(s['참가비(1인)'], 10);
    if (!(fee >= 0)) fee = 20000;
    var cap = parseInt(s['정원'], 10);
    if (!(cap >= 1)) cap = 200;
    return {
      templeName: String(s['사찰명'] || '[사찰명]'),
      eventName: String(s['행사명'] || '여름불교학교'),
      eventWhen: String(s['행사일시'] || ''),
      eventPlace: String(s['행사장소'] || ''),
      bankName: String(s['은행명'] || '[은행명]'),
      accountNumber: String(s['계좌번호'] || '[계좌번호]'),
      accountHolder: String(s['예금주'] || '[예금주]'),
      feePerChild: fee,
      capacity: cap,
      payGuide: String(s['입금안내'] || ''),
      applyGuide: String(s['접수안내'] || '')
    };
  }

  function defaultConfig_() {
    var s = {};
    SETTING_DEFAULTS.forEach(function (d) { s[d[0]] = d[1]; });
    var cfg = buildConfig_(s);
    cfg.appliedFamilies = 0;
    cfg.appliedChildren = 0;
    cfg.remaining = cfg.capacity;
    cfg.isFull = false;
    return cfg;
  }

  function getPublicConfig_() {
    var cfg = buildConfig_(readSettings_());
    var families = readRows_('FAMILY');
    var children = readRows_('CHILD');
    cfg.appliedFamilies = families.length;
    cfg.appliedChildren = children.length;
    cfg.remaining = Math.max(0, cfg.capacity - children.length);
    cfg.isFull = children.length >= cfg.capacity;
    return cfg;
  }

  function findAccount_(id) {
    var raw = readSheetRaw_('ACCOUNT');
    for (var i = 0; i < raw.length; i++) {
      if (trimStr_(raw[i][0]) === id) {
        return {
          id: trimStr_(raw[i][0]),
          name: trimStr_(raw[i][1]),
          role: trimStr_(raw[i][2]) === ROLE_ADMIN ? ROLE_ADMIN : ROLE_STAFF,
          hash: trimStr_(raw[i][3]),
          salt: trimStr_(raw[i][4]),
          status: trimStr_(raw[i][5]) === '중지' ? '중지' : '사용',
          createdAt: trimStr_(raw[i][6]),
          lastLogin: trimStr_(raw[i][7]),
          rowIndex: i + 2
        };
      }
    }
    return null;
  }

  function publicAccount_(acc) {
    return {
      id: acc.id,
      name: acc.name,
      role: acc.role,
      status: acc.status,
      createdAt: acc.createdAt,
      lastLogin: acc.lastLogin
    };
  }

  function listAccountsInternal_() {
    return readRows_('ACCOUNT').map(function (r) {
      return publicAccount_({
        id: trimStr_(r[0]),
        name: trimStr_(r[1]),
        role: trimStr_(r[2]) === ROLE_ADMIN ? ROLE_ADMIN : ROLE_STAFF,
        status: trimStr_(r[5]) === '중지' ? '중지' : '사용',
        createdAt: trimStr_(r[6]),
        lastLogin: trimStr_(r[7])
      });
    });
  }

  function requireInit_() {
    if (!isInitialized_()) return initError_();
    return null;
  }

  function authUser_(payload) {
    var token = payload && payload.token ? String(payload.token) : '';
    if (!token) return { error: { ok: false, code: 'AUTH', message: '로그인이 필요합니다. 다시 로그인해 주세요.' } };
    var cached = null;
    try {
      cached = CacheService.getScriptCache().get(SESSION_PREFIX + token);
    } catch (e) {
      cached = null;
    }
    if (!cached) return { error: { ok: false, code: 'AUTH', message: '로그인이 만료되었습니다. 다시 로그인해 주세요.' } };
    var session;
    try {
      session = JSON.parse(cached);
    } catch (e2) {
      return { error: { ok: false, code: 'AUTH', message: '로그인이 만료되었습니다. 다시 로그인해 주세요.' } };
    }
    var acc = findAccount_(session.id);
    if (!acc || acc.status !== '사용') {
      return { error: { ok: false, code: 'AUTH', message: '사용할 수 없는 계정입니다. 다시 로그인해 주세요.' } };
    }
    return { user: { id: acc.id, name: acc.name, role: acc.role } };
  }

  function withAuth_(payload, handler) {
    var a = authUser_(payload);
    if (a.error) return a.error;
    return handler(a.user);
  }

  function withAdmin_(payload, handler) {
    var a = authUser_(payload);
    if (a.error) return a.error;
    if (a.user.role !== ROLE_ADMIN) {
      return { ok: false, code: 'FORBIDDEN', message: '관리자만 사용할 수 있는 기능입니다.' };
    }
    return handler(a.user);
  }

  function withLock_(fn) {
    var lock = LockService.getScriptLock();
    var locked = false;
    try {
      lock.waitLock(30000);
      locked = true;
    } catch (e) {
      return { ok: false, code: 'BUSY', message: '지금 처리 요청이 많습니다. 잠시 후 다시 시도해 주세요.' };
    }
    try {
      return fn();
    } finally {
      if (locked) lock.releaseLock();
    }
  }

  // ---------------------------------------------------------------------------
  // 검증 도우미
  // ---------------------------------------------------------------------------

  function daysInMonth_(year, month) {
    var table = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month < 1 || month > 12) return 0;
    if (month === 2) {
      var leap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
      return leap ? 29 : 28;
    }
    return table[month - 1];
  }

  function isValidDateStr_(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m) return false;
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
    if (y < 2000 || y > 2100) return false;
    if (mo < 1 || mo > 12) return false;
    if (d < 1 || d > daysInMonth_(y, mo)) return false;
    return true;
  }

  // 공개 신청서로 들어온 값이 시트 수식으로 실행될 수 있는지 확인합니다(=, +, -, @ 로 시작하는 값).
  function startsUnsafe_(str) {
    return /^[=+\-@]/.test(String(str || ''));
  }

  function validatePhone_(raw, required) {
    var digits = normalizeDigits_(raw);
    if (digits.length === 11 && digits.slice(0, 3) === '010') digits = digits.slice(3);
    if (!digits) {
      return required ? { ok: false, message: '전화번호를 입력해 주세요.' } : { ok: true, value: '' };
    }
    if (digits.length !== 8) {
      return { ok: false, message: '전화번호는 010 뒤 숫자 8자리를 입력해 주세요.' };
    }
    return { ok: true, value: '010-' + digits.slice(0, 4) + '-' + digits.slice(4, 8) };
  }

  function validateRrn_(raw) {
    var digits = normalizeDigits_(raw);
    if (digits.length !== 13) {
      return { ok: false, message: '주민등록번호는 6자리-7자리, 숫자 13자리를 입력해 주세요.' };
    }
    var yy = parseInt(digits.slice(0, 2), 10);
    var mm = parseInt(digits.slice(2, 4), 10);
    var dd = parseInt(digits.slice(4, 6), 10);
    var back = digits.charAt(6);
    if (mm < 1 || mm > 12) {
      return { ok: false, message: '주민등록번호 앞 6자리의 생년월일 중 월(01~12)이 올바르지 않습니다.' };
    }
    var century = (back === '1' || back === '2') ? 1900 : 2000;
    var maxDay = daysInMonth_(century + yy, mm);
    if (dd < 1 || dd > maxDay) {
      return { ok: false, message: '주민등록번호 앞 6자리의 생년월일 중 일자가 올바르지 않습니다.' };
    }
    if (!(back >= '1' && back <= '4')) {
      return { ok: false, message: '주민등록번호 뒷자리 첫 숫자는 1~4만 입력할 수 있습니다.' };
    }
    return { ok: true, value: digits.slice(0, 6) + '-' + digits.slice(6) };
  }

  // ---------------------------------------------------------------------------
  // 예시 데이터 만들기(항상 같은 결과가 나오는 고정 시드)
  // ---------------------------------------------------------------------------

  function mulberry32_(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle_(arr, rnd) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function addDaysStr_(dateStr, plusDays) {
    var p = dateStr.split('-');
    var d = new Date(Date.UTC(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10) + plusDays));
    return d.getUTCFullYear() + '-' + pad2_(d.getUTCMonth() + 1) + '-' + pad2_(d.getUTCDate());
  }

  function buildSeed_() {
    var rnd = mulberry32_(SEED);

    // 가짜 이름에 쓰는 성과 이름 글자 목록(모두 지어낸 조합으로만 사용)
    var surnames = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '전', '홍', '유', '고', '문', '양', '손', '배', '백', '노', '하'];
    var maleGiven = ['민준', '서준', '도윤', '시우', '하준', '주원', '지훈', '건우', '우진', '선우', '연우', '정우', '승현', '지환', '성민', '재원', '민재', '현우', '준서', '유준', '은찬', '해준', '도현', '시윤', '수호', '태윤', '영준', '진우', '동현', '규민', '재민', '태현', '승우', '윤호', '건희', '지성', '찬영', '하람'];
    var femaleGiven = ['서연', '지우', '하은', '서윤', '지민', '수아', '하윤', '예은', '시은', '채원', '유나', '다은', '소율', '아린', '하린', '예린', '나은', '가은', '윤서', '서아', '지아', '수빈', '유주', '다인', '채윤', '은서', '소은', '하연', '세아', '미소', '채아', '서현', '예나', '유빈', '라온', '시현'];
    var parentGiven = maleGiven.concat(femaleGiven);

    function pickName(surname, givenPool, usedMap, avoidName) {
      for (var t = 0; t < 300; t++) {
        var nm = surname + givenPool[Math.floor(rnd() * givenPool.length)];
        if (!usedMap[nm] && nm !== avoidName) {
          usedMap[nm] = true;
          return nm;
        }
      }
      for (var j = 0; j < givenPool.length; j++) {
        var nm2 = surname + givenPool[j];
        if (!usedMap[nm2] && nm2 !== avoidName) {
          usedMap[nm2] = true;
          return nm2;
        }
      }
      return surname + '아이' + Object.keys(usedMap).length;
    }

    function makeBirthAndRrn(age, gender) {
      var year = 2027 - age; // 아동 나이 3~15세이므로 2012~2024년생
      var month = 1 + Math.floor(rnd() * 6); // 1~6월(7월 행사 기준 생일이 지난 만 나이와 맞춤)
      var day = 1 + Math.floor(rnd() * 28); // 1~28일(모든 달에서 유효)
      var backFirst = gender === '남' ? '3' : '4';
      var rest = '';
      for (var k = 0; k < 6; k++) rest += String(Math.floor(rnd() * 10));
      return {
        birth: year + '-' + pad2_(month) + '-' + pad2_(day),
        rrn: pad2_(year % 100) + pad2_(month) + pad2_(day) + '-' + backFirst + rest
      };
    }

    function schoolForAge(age) {
      if (age <= 5) return { org: rnd() < 0.5 ? '어린이집' : '유치원', grade: '유아부' };
      if (age === 6) return { org: '유치원', grade: '7세반' };
      if (age <= 12) return { org: '초등학교', grade: (age - 6) + '학년' };
      return { org: '중학교', grade: (age - 12) + '학년' };
    }

    // 1) 자녀 수 배분: 1명 35가족(35명) + 2명 35가족(70명) + 3명 25가족(75명) + 4명 5가족(20명) = 100가족, 200명
    var sizes = [];
    [[1, 35], [2, 35], [3, 25], [4, 5]].forEach(function (pair) {
      for (var n = 0; n < pair[1]; n++) sizes.push(pair[0]);
    });
    shuffle_(sizes, rnd);

    // 2) 아동 나이·성별 200명 풀
    //    3~7세 67명(남 34, 여 33) + 8~11세 67명(남 33, 여 34) + 12~15세 66명(남 33, 여 33)
    //    결과: 남 100명, 여 100명, 세 구역 고르게 분포
    var profiles = [];
    function addBand(minAge, maxAge, maleCount, femaleCount) {
      var span = maxAge - minAge + 1;
      var i;
      for (i = 0; i < maleCount; i++) profiles.push({ age: minAge + (i % span), gender: '남' });
      for (i = 0; i < femaleCount; i++) profiles.push({ age: minAge + (i % span), gender: '여' });
    }
    addBand(3, 7, 34, 33);
    addBand(8, 11, 33, 34);
    addBand(12, 15, 33, 33);
    shuffle_(profiles, rnd);

    // 3) 입금일 슬롯: 2027-07-01 ~ 2027-07-14 열나흘에 고르게(하루 7~8가족)
    var daySlots = [];
    for (var ds = 0; ds < 112; ds++) daySlots.push((ds % 14) + 1);
    daySlots = daySlots.slice(0, 100);
    shuffle_(daySlots, rnd);

    // 4) 가족·아동 만들기
    var families = [];
    var usedGuardianNames = {};
    var usedChildNames = {};
    var childPhoneSeq = 0;
    var childSeq = 0;
    var pIdx = 0;

    for (var i = 0; i < 100; i++) {
      var surname = surnames[Math.floor(rnd() * surnames.length)];
      var gName = pickName(surname, parentGiven, usedGuardianNames, null);
      var gPhone = '010-0000-' + padLeft_(String(i + 1), 4);

      var day = 1 + Math.floor((i * 30) / 100); // 6월 1일 ~ 6월 30일
      var minute = 9 * 60 + ((i * 53) % 480);
      var appliedAt = '2027-06-' + pad2_(day) + ' ' + pad2_(Math.floor(minute / 60)) + ':' + pad2_(minute % 60) + ':00';

      var depositDate = '2027-07-' + pad2_(daySlots[i]);
      var depositor = gName;
      if (rnd() < 0.2) {
        // 20%는 다른 가족 이름으로 입금(입금자명이 보호자 이름과 다른 경우)
        depositor = surname + parentGiven[Math.floor(rnd() * parentGiven.length)];
      }

      var famId = 'F' + padLeft_(String(i + 1), 3);
      var kids = [];
      for (var k = 0; k < sizes[i]; k++) {
        var prof = profiles[pIdx++];
        var cId = 'C' + padLeft_(String(++childSeq), 3);
        var cName = pickName(surname, prof.gender === '남' ? maleGiven : femaleGiven, usedChildNames, gName);
        var birth = makeBirthAndRrn(prof.age, prof.gender);
        var sch = schoolForAge(prof.age);
        var cPhone = '';
        if (prof.age >= 8 && rnd() < 0.7) {
          cPhone = '010-9900-' + padLeft_(String(++childPhoneSeq), 4);
        }
        kids.push({
          id: cId,
          name: cName,
          gender: prof.gender,
          age: prof.age,
          org: sch.org,
          grade: sch.grade,
          phone: cPhone,
          rrn: birth.rrn,
          birth: birth.birth
        });
      }
      families.push({
        id: famId,
        appliedAt: appliedAt,
        guardianName: gName,
        guardianPhone: gPhone,
        depositDate: depositDate,
        depositor: depositor,
        children: kids
      });
    }

    if (sizes.length !== 100 || profiles.length !== 200 || pIdx !== 200) {
      throw new Error('예시 데이터 수량이 맞지 않습니다.');
    }

    // 5) 입금 확인 상태: 가족 수 기준 정확히 70가족 확인, 30가족 미확인
    //    1명 가족 30/35, 2명 가족 15/35, 3명 가족 20/25, 4명 가족 5/5
    //    결과: 확인 70가족 = 아동 140명 = 2,800,000원, 미확인 30가족 = 아동 60명 = 1,200,000원
    var bySize = { 1: [], 2: [], 3: [], 4: [] };
    families.forEach(function (f, idx) {
      bySize[f.children.length].push(idx);
    });
    var confirmedIdx = {};
    [[1, 30], [2, 15], [3, 20], [4, 5]].forEach(function (pair) {
      var idxs = bySize[pair[0]].slice();
      shuffle_(idxs, rnd);
      for (var c = 0; c < pair[1]; c++) confirmedIdx[idxs[c]] = true;
    });
    var confirmedList = [];
    families.forEach(function (f, idx) {
      if (confirmedIdx[idx]) confirmedList.push(idx);
    });
    shuffle_(confirmedList, rnd);
    var confirmOrder = {};
    confirmedList.forEach(function (idx, k) {
      confirmOrder[idx] = k;
    });

    var familyRows = [];
    var childRows = [];
    var payRows = [];
    var checkers = {};
    var totalFee = 0;
    var confirmedAmount = 0;
    var confirmedFamilies = 0;

    families.forEach(function (f, idx) {
      var fee = f.children.length * 20000;
      totalFee += fee;
      var status = '미확인';
      var cBy = '', cAt = '', lastBy = '', lastAt = '';
      if (confirmedIdx[idx]) {
        var order = confirmOrder[idx];
        var staffNo = 1 + (order % 5); // 직원1 ~ 직원5가 확인
        cBy = '직원' + staffNo;
        checkers[cBy] = (checkers[cBy] || 0) + 1;
        var plusDay = rnd() < 0.5 ? 0 : 1;
        var hour = 9 + Math.floor(rnd() * 9); // 09시 ~ 17시
        var min = Math.floor(rnd() * 60);
        var sec = Math.floor(rnd() * 60);
        cAt = addDaysStr_(f.depositDate, plusDay) + ' ' + pad2_(hour) + ':' + pad2_(min) + ':' + pad2_(sec);
        lastBy = cBy;
        lastAt = cAt;
        status = '확인';
        confirmedAmount += fee;
        confirmedFamilies++;
      }

      familyRows.push([
        f.id, f.appliedAt, f.guardianName, f.guardianPhone, String(f.children.length), String(fee),
        f.depositor, f.depositDate, '동의', '확인'
      ]);
      f.children.forEach(function (c) {
        childRows.push([
          c.id, f.id, f.guardianName, c.name, c.gender, String(c.age), c.org, c.grade, c.phone, c.rrn, f.appliedAt
        ]);
      });
      payRows.push([
        f.id, f.guardianName, f.depositor, f.depositDate, String(fee), status, cBy, cAt, lastBy, lastAt
      ]);
    });

    // 6) 대기자 예시 3가족(마감 뒤 대기자 화면 예시)
    var waitDefs = [
      { count: 2, memo: '초등학교 1학년 여아, 4학년 남아', at: '2027-07-15 10:12:00' },
      { count: 1, memo: '유치원 7세반 남아', at: '2027-07-16 14:30:00' },
      { count: 2, memo: '초등학교 2학년 남아, 5세 여아', at: '2027-07-18 09:05:00' }
    ];
    var waitRows = waitDefs.map(function (w, wi) {
      var ws = surnames[Math.floor(rnd() * surnames.length)];
      var wName = pickName(ws, parentGiven, usedGuardianNames, null);
      return [
        'W' + padLeft_(String(wi + 1), 3),
        w.at,
        wName,
        '010-0000-0' + padLeft_(String(201 + wi), 3),
        String(w.count),
        w.memo,
        '대기',
        '',
        ''
      ];
    });

    // 7) 계정: 관리자 1개 + 직원 10개
    var accDefs = [{ id: 'admin', name: '관리자', role: ROLE_ADMIN }];
    for (var s = 1; s <= 10; s++) accDefs.push({ id: '직원' + s, name: '직원' + s, role: ROLE_STAFF });
    var created = '2027-06-01 09:00:00';
    var accountRows = accDefs.map(function (a) {
      var salt = newSalt_();
      return [a.id, a.name, a.role, hashPassword_(DEFAULT_PASSWORD, salt), salt, '사용', created, ''];
    });

    return {
      familyRows: familyRows,
      childRows: childRows,
      payRows: payRows,
      waitRows: waitRows,
      accountRows: accountRows,
      summary: {
        families: familyRows.length,
        children: childRows.length,
        staffAccounts: 10,
        adminAccounts: 1,
        confirmedFamilies: confirmedFamilies,
        confirmedAmount: confirmedAmount,
        unconfirmedAmount: totalFee - confirmedAmount,
        totalFee: totalFee,
        waitlist: waitRows.length,
        sizeDistribution: { '1명': 35, '2명': 35, '3명': 25, '4명': 5 },
        checkers: checkers,
        initialPassword: DEFAULT_PASSWORD
      }
    };
  }

  // ---------------------------------------------------------------------------
  // setupAll / clearApplications
  // ---------------------------------------------------------------------------

  function setupAllInternal_() {
    var ss = getSS_();
    if (!ss) {
      throw new Error('스프레드시트에 연결된 Apps Script가 아닙니다. 스프레드시트 메뉴의 확장 프로그램에서 Apps Script를 열어 주세요.');
    }
    var keys = ['FAMILY', 'CHILD', 'PAY', 'WAIT', 'ACCOUNT', 'SETTING'];
    keys.forEach(function (k) {
      var sh = ss.getSheetByName(SHEETS[k]);
      if (!sh) sh = ss.insertSheet(SHEETS[k]);
      sh.clear();
    });

    var seed = buildSeed_();
    writeTable_(ss.getSheetByName(SHEETS.SETTING), HEADERS.SETTING, SETTING_DEFAULTS.map(function (d) { return [d[0], d[1], d[2]]; }));
    writeTable_(ss.getSheetByName(SHEETS.ACCOUNT), HEADERS.ACCOUNT, seed.accountRows);
    writeTable_(ss.getSheetByName(SHEETS.FAMILY), HEADERS.FAMILY, seed.familyRows);
    writeTable_(ss.getSheetByName(SHEETS.CHILD), HEADERS.CHILD, seed.childRows);
    writeTable_(ss.getSheetByName(SHEETS.PAY), HEADERS.PAY, seed.payRows);
    writeTable_(ss.getSheetByName(SHEETS.WAIT), HEADERS.WAIT, seed.waitRows);

    Logger.log('setupAll 완료: ' + JSON.stringify(seed.summary));
    return seed.summary;
  }

  function clearApplicationsInternal_() {
    var ss = getSS_();
    if (!ss) throw new Error('스프레드시트에 연결된 Apps Script가 아닙니다.');
    var cleared = {};
    ['FAMILY', 'CHILD', 'PAY', 'WAIT'].forEach(function (k) {
      var sh = ss.getSheetByName(SHEETS[k]);
      if (!sh) return;
      var lr = sh.getLastRow();
      var count = Math.max(0, lr - 1);
      if (count > 0) {
        var lc = HEADERS[k].length;
        var blank = [];
        for (var i = 0; i < count; i++) {
          var row = [];
          for (var j = 0; j < lc; j++) row.push('');
          blank.push(row);
        }
        sh.getRange(2, 1, count, lc).setValues(blank);
      }
      cleared[k] = count;
    });
    Logger.log('clearApplications 완료: ' + JSON.stringify(cleared));
    return cleared;
  }

  // ---------------------------------------------------------------------------
  // 로그인·계정
  // ---------------------------------------------------------------------------

  function login_(payload) {
    var initErr = requireInit_();
    if (initErr) return initErr;
    var id = trimStr_(payload && payload.id);
    var pw = String((payload && payload.password) || '');
    var fail = { ok: false, code: 'AUTH_FAILED', message: '아이디 또는 비밀번호가 올바르지 않거나 사용 중지된 계정입니다.' };
    if (!id || !pw) return { ok: false, code: 'AUTH_FAILED', message: '아이디와 비밀번호를 모두 입력해 주세요.' };
    var acc = findAccount_(id);
    if (!acc || acc.status !== '사용') return fail;
    if (hashPassword_(pw, acc.salt) !== acc.hash) return fail;
    var token = createSession_(acc.id);
    var sh = sheet_('ACCOUNT');
    if (sh) sh.getRange(acc.rowIndex, 8).setValue(nowStamp_());
    return { ok: true, token: token, user: { id: acc.id, name: acc.name, role: acc.role } };
  }

  function logout_(payload) {
    var token = payload && payload.token ? String(payload.token) : '';
    if (token) {
      try {
        CacheService.getScriptCache().remove(SESSION_PREFIX + token);
      } catch (e) {
        // 이미 지워졌거나 캐시를 쓸 수 없어도 로그아웃은 성공으로 처리
      }
    }
    return { ok: true };
  }

  function listAccounts_(user) {
    return { ok: true, accounts: listAccountsInternal_() };
  }

  function createAccount_(user, payload) {
    var id = trimStr_(payload && payload.id);
    var name = trimStr_(payload && payload.name);
    var role = payload && payload.role === ROLE_ADMIN ? ROLE_ADMIN : ROLE_STAFF;
    var pw = String((payload && payload.password) || '');
    if (!/^[A-Za-z0-9가-힣_]{2,20}$/.test(id)) {
      return { ok: false, code: 'VALIDATION', message: '아이디는 한글·영문·숫자·밑줄로 2~20자여야 합니다.', field: 'id' };
    }
    if (!name || name.length > 20) {
      return { ok: false, code: 'VALIDATION', message: '이름은 1~20자로 입력해 주세요.', field: 'name' };
    }
    if (!pw) pw = DEFAULT_PASSWORD;
    if (pw.length < 6 || pw.length > 64) {
      return { ok: false, code: 'VALIDATION', message: '비밀번호는 6자 이상 64자 이하로 입력해 주세요.', field: 'password' };
    }
    if (findAccount_(id)) {
      return { ok: false, code: 'DUPLICATE', message: '같은 아이디가 이미 있습니다. 다른 아이디를 입력해 주세요.', field: 'id' };
    }
    var salt = newSalt_();
    var sh = sheet_('ACCOUNT');
    sh.appendRow([id, name, role, hashPassword_(pw, salt), salt, '사용', nowStamp_(), '']);
    return { ok: true, account: publicAccount_({ id: id, name: name, role: role, status: '사용', createdAt: nowStamp_(), lastLogin: '' }), usedDefaultPassword: String((payload && payload.password) || '') === '' };
  }

  function updateAccount_(user, payload) {
    var id = trimStr_(payload && payload.id);
    var name = trimStr_(payload && payload.name);
    var role = payload && payload.role === ROLE_ADMIN ? ROLE_ADMIN : ROLE_STAFF;
    var acc = findAccount_(id);
    if (!acc) return { ok: false, code: 'NOT_FOUND', message: '해당 계정을 찾을 수 없습니다.' };
    if (!name || name.length > 20) {
      return { ok: false, code: 'VALIDATION', message: '이름은 1~20자로 입력해 주세요.', field: 'name' };
    }
    if (id === user.id && role !== acc.role) {
      return { ok: false, code: 'VALIDATION', message: '본인 계정의 권한은 바꿀 수 없습니다.', field: 'role' };
    }
    var sh = sheet_('ACCOUNT');
    sh.getRange(acc.rowIndex, 2, 1, 2).setValues([[name, role]]);
    return { ok: true, account: publicAccount_({ id: acc.id, name: name, role: role, status: acc.status, createdAt: acc.createdAt, lastLogin: acc.lastLogin }) };
  }

  function resetPassword_(user, payload) {
    var id = trimStr_(payload && payload.id);
    var acc = findAccount_(id);
    if (!acc) return { ok: false, code: 'NOT_FOUND', message: '해당 계정을 찾을 수 없습니다.' };
    if (id === user.id) {
      return { ok: false, code: 'VALIDATION', message: '본인 비밀번호는 [비밀번호 변경]에서 바꿔 주세요.' };
    }
    var salt = newSalt_();
    var sh = sheet_('ACCOUNT');
    sh.getRange(acc.rowIndex, 4, 1, 2).setValues([[hashPassword_(DEFAULT_PASSWORD, salt), salt]]);
    return { ok: true, id: id, tempPassword: DEFAULT_PASSWORD };
  }

  function toggleAccount_(user, payload) {
    var id = trimStr_(payload && payload.id);
    var status = payload && payload.status === '중지' ? '중지' : '사용';
    var acc = findAccount_(id);
    if (!acc) return { ok: false, code: 'NOT_FOUND', message: '해당 계정을 찾을 수 없습니다.' };
    if (id === user.id) {
      return { ok: false, code: 'VALIDATION', message: '본인 계정은 중지할 수 없습니다.' };
    }
    if (status === '중지' && acc.role === ROLE_ADMIN) {
      var activeAdmins = listAccountsInternal_().filter(function (a) { return a.role === ROLE_ADMIN && a.status === '사용'; });
      // 자기 자신은 항상 활성 관리자이므로 다른 활성 관리자가 0명이 되는 경우는 없지만 한 번 더 막습니다.
      if (activeAdmins.length <= 1) {
        return { ok: false, code: 'VALIDATION', message: '마지막 관리자 계정은 중지할 수 없습니다.' };
      }
    }
    var sh = sheet_('ACCOUNT');
    sh.getRange(acc.rowIndex, 6).setValue(status);
    return { ok: true, account: publicAccount_({ id: acc.id, name: acc.name, role: acc.role, status: status, createdAt: acc.createdAt, lastLogin: acc.lastLogin }) };
  }

  function changePassword_(user, payload) {
    var current = String((payload && payload.currentPassword) || '');
    var next = String((payload && payload.newPassword) || '');
    var acc = findAccount_(user.id);
    if (!acc) return { ok: false, code: 'NOT_FOUND', message: '계정을 찾을 수 없습니다.' };
    if (hashPassword_(current, acc.salt) !== acc.hash) {
      return { ok: false, code: 'AUTH_FAILED', message: '현재 비밀번호가 올바르지 않습니다.' };
    }
    if (next.length < 6 || next.length > 64) {
      return { ok: false, code: 'VALIDATION', message: '새 비밀번호는 6자 이상 64자 이하로 입력해 주세요.' };
    }
    if (next === current) {
      return { ok: false, code: 'VALIDATION', message: '새 비밀번호가 현재 비밀번호와 같습니다. 다른 비밀번호를 입력해 주세요.' };
    }
    var salt = newSalt_();
    var sh = sheet_('ACCOUNT');
    sh.getRange(acc.rowIndex, 4, 1, 2).setValues([[hashPassword_(next, salt), salt]]);
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // 신청 데이터
  // ---------------------------------------------------------------------------

  function readWaitlist_() {
    return readRows_('WAIT').map(function (r) {
      return {
        waitNo: trimStr_(r[0]),
        at: trimStr_(r[1]),
        guardianName: trimStr_(r[2]),
        phone: trimStr_(r[3]),
        childCount: parseInt(r[4], 10) || 0,
        memo: trimStr_(r[5]),
        status: trimStr_(r[6]) || '대기',
        handledBy: trimStr_(r[7]),
        handledAt: trimStr_(r[8])
      };
    });
  }

  function getData_(user) {
    var isAdmin = user.role === ROLE_ADMIN;
    var famRows = readRows_('FAMILY');
    var childRows = readRows_('CHILD');
    var payRows = readRows_('PAY');

    var payByFamily = {};
    payRows.forEach(function (r) {
      payByFamily[trimStr_(r[0])] = {
        status: trimStr_(r[5]) === '확인' ? '확인' : '미확인',
        confirmedBy: trimStr_(r[6]),
        confirmedAt: trimStr_(r[7]),
        lastChangedBy: trimStr_(r[8]),
        lastChangedAt: trimStr_(r[9])
      };
    });

    var childrenByFamily = {};
    childRows.forEach(function (r) {
      var child = {
        id: trimStr_(r[0]),
        familyId: trimStr_(r[1]),
        guardianName: trimStr_(r[2]),
        name: trimStr_(r[3]),
        gender: trimStr_(r[4]),
        age: parseInt(r[5], 10) || 0,
        org: trimStr_(r[6]),
        grade: trimStr_(r[7]),
        phone: trimStr_(r[8]),
        appliedAt: trimStr_(r[10])
      };
      // 주민등록번호는 관리자에게만 내려보냅니다. 직원 응답에는 rrn 필드 자체가 없습니다.
      if (isAdmin) child.rrn = trimStr_(r[9]);
      var fid = child.familyId;
      if (!childrenByFamily[fid]) childrenByFamily[fid] = [];
      childrenByFamily[fid].push(child);
    });

    var families = famRows.map(function (r) {
      var id = trimStr_(r[0]);
      return {
        id: id,
        appliedAt: trimStr_(r[1]),
        guardianName: trimStr_(r[2]),
        guardianPhone: trimStr_(r[3]),
        childCount: parseInt(r[4], 10) || 0,
        fee: parseInt(r[5], 10) || 0,
        depositor: trimStr_(r[6]),
        depositDate: trimStr_(r[7]),
        consent: trimStr_(r[8]),
        guardianConfirm: trimStr_(r[9]),
        children: childrenByFamily[id] || [],
        payment: payByFamily[id] || { status: '미확인', confirmedBy: '', confirmedAt: '', lastChangedBy: '', lastChangedAt: '' }
      };
    });

    var data = {
      families: families,
      waitlist: readWaitlist_(),
      config: getPublicConfig_()
    };
    if (isAdmin) data.settings = readSettings_();
    return { ok: true, user: { id: user.id, name: user.name, role: user.role }, data: data };
  }

  function togglePayment_(user, payload) {
    var familyId = trimStr_(payload && payload.familyId);
    var checked = payload && payload.checked === true;
    if (!familyId) return { ok: false, code: 'VALIDATION', message: '가족ID가 없습니다.' };
    return withLock_(function () {
      var raw = readSheetRaw_('PAY');
      for (var i = 0; i < raw.length; i++) {
        if (trimStr_(raw[i][0]) === familyId) {
          var rowIndex = i + 2;
          var now = nowStamp_();
          var status = checked ? '확인' : '미확인';
          var confirmedBy = checked ? user.name : '';
          var confirmedAt = checked ? now : '';
          var sh = sheet_('PAY');
          sh.getRange(rowIndex, 6, 1, 5).setValues([[status, confirmedBy, confirmedAt, user.name, now]]);
          return {
            ok: true,
            familyId: familyId,
            payment: { status: status, confirmedBy: confirmedBy, confirmedAt: confirmedAt, lastChangedBy: user.name, lastChangedAt: now }
          };
        }
      }
      return { ok: false, code: 'NOT_FOUND', message: '해당 신청 가족을 찾을 수 없습니다.' };
    });
  }

  function setWaitStatus_(user, payload) {
    var waitNo = trimStr_(payload && payload.waitNo);
    var status = trimStr_(payload && payload.status);
    if (['대기', '연락완료', '등록완료'].indexOf(status) < 0) {
      return { ok: false, code: 'VALIDATION', message: '대기자 상태 값이 올바르지 않습니다.' };
    }
    return withLock_(function () {
      var raw = readSheetRaw_('WAIT');
      for (var i = 0; i < raw.length; i++) {
        if (trimStr_(raw[i][0]) === waitNo) {
          var rowIndex = i + 2;
          var now = nowStamp_();
          sheet_('WAIT').getRange(rowIndex, 7, 1, 3).setValues([[status, user.name, now]]);
          return { ok: true, waitNo: waitNo, status: status, handledBy: user.name, handledAt: now };
        }
      }
      return { ok: false, code: 'NOT_FOUND', message: '해당 대기자를 찾을 수 없습니다.' };
    });
  }

  // ---------------------------------------------------------------------------
  // 신청서 접수(정원 확인·검증)
  // ---------------------------------------------------------------------------

  function validateApplication_(payload, feePerChild) {
    var errors = {};
    var clean = {};

    var guardianName = trimStr_(payload && payload.guardianName);
    if (!guardianName) errors.guardianName = '보호자 성명을 입력해 주세요.';
    else if (guardianName.length > 30) errors.guardianName = '보호자 성명은 30자 이하로 입력해 주세요.';
    else if (startsUnsafe_(guardianName)) errors.guardianName = '보호자 성명은 =, +, -, @ 로 시작할 수 없습니다.';
    clean.guardianName = guardianName;

    var gPhone = validatePhone_(payload && payload.guardianPhone, true);
    if (!gPhone.ok) errors.guardianPhone = gPhone.message;
    clean.guardianPhone = gPhone.value || '';

    if (!(payload && payload.consent1 === true)) errors.consent1 = '개인정보 수집·이용 동의가 필요합니다.';
    if (!(payload && payload.consent2 === true)) errors.consent2 = '법정대리인(보호자) 확인이 필요합니다.';
    if (!(payload && payload.paidConfirm === true)) errors.paidConfirm = '참가비 입금 후 신청해 주세요. 입금 완료 여부에 체크해 주세요.';

    var depositor = trimStr_(payload && payload.depositor);
    if (!depositor) errors.depositor = '입금자명을 입력해 주세요.';
    else if (depositor.length > 30) errors.depositor = '입금자명은 30자 이하로 입력해 주세요.';
    else if (startsUnsafe_(depositor)) errors.depositor = '입금자명은 =, +, -, @ 로 시작할 수 없습니다.';
    clean.depositor = depositor;

    var depositDate = trimStr_(payload && payload.depositDate);
    if (!depositDate) errors.depositDate = '입금일자를 입력해 주세요.';
    else if (!isValidDateStr_(depositDate)) errors.depositDate = '입금일자가 올바르지 않습니다.';
    clean.depositDate = depositDate;

    var kids = payload && Array.isArray(payload.children) ? payload.children : [];
    if (kids.length < 1 || kids.length > MAX_CHILDREN) {
      errors.children = '자녀 정보는 최소 1명, 최대 6명까지 입력할 수 있습니다.';
    }
    clean.children = [];
    for (var i = 0; i < kids.length && i < MAX_CHILDREN; i++) {
      var k = kids[i] || {};
      var key = 'child.' + i + '.';
      var name = trimStr_(k.name);
      if (!name) errors[key + 'name'] = '아동 성명을 입력해 주세요.';
      else if (name.length > 30) errors[key + 'name'] = '아동 성명은 30자 이하로 입력해 주세요.';
      else if (startsUnsafe_(name)) errors[key + 'name'] = '아동 성명은 =, +, -, @ 로 시작할 수 없습니다.';

      var gender = trimStr_(k.gender);
      if (gender !== '남' && gender !== '여') errors[key + 'gender'] = '성별(남/여)을 선택해 주세요.';

      var ageDigits = normalizeDigits_(k.age);
      var age = ageDigits === '' ? NaN : parseInt(ageDigits, 10);
      if (!(age >= AGE_HARD_MIN && age <= AGE_HARD_MAX)) {
        errors[key + 'age'] = '나이는 1~19세 사이의 숫자로 입력해 주세요. (3~15세 권장)';
      }

      var org = trimStr_(k.org);
      if (org.length > 40) errors[key + 'org'] = '소속은 40자 이하로 입력해 주세요.';
      else if (startsUnsafe_(org)) errors[key + 'org'] = '소속은 =, +, -, @ 로 시작할 수 없습니다.';
      var grade = trimStr_(k.grade);
      if (grade.length > 20) errors[key + 'grade'] = '학년은 20자 이하로 입력해 주세요.';
      else if (startsUnsafe_(grade)) errors[key + 'grade'] = '학년은 =, +, -, @ 로 시작할 수 없습니다.';

      var cPhone = validatePhone_(k.phone, false);
      if (!cPhone.ok) errors[key + 'phone'] = cPhone.message;

      var rrn = validateRrn_(k.rrn);
      if (!rrn.ok) errors[key + 'rrn'] = rrn.message;

      clean.children.push({
        name: name,
        gender: gender,
        age: isNaN(age) ? 0 : age,
        org: org,
        grade: grade,
        phone: cPhone.value || '',
        rrn: rrn.value || ''
      });
    }

    return { errors: errors, clean: clean };
  }

  function nextNo_(rows, prefix, width) {
    var max = 0;
    rows.forEach(function (r) {
      var id = trimStr_(r[0]);
      if (id.indexOf(prefix) === 0) {
        var n = parseInt(id.slice(prefix.length), 10);
        if (n > max) max = n;
      }
    });
    return prefix + padLeft_(String(max + 1), width);
  }

  function submitApplication_(payload) {
    var initErr = requireInit_();
    if (initErr) return initErr;
    return withLock_(function () {
      var s = readSettings_();
      var cfg = buildConfig_(s);

      var famRows = readSheetRaw_('FAMILY').filter(function (r) { return trimStr_(r[0]) !== ''; });
      var childRows = readSheetRaw_('CHILD').filter(function (r) { return trimStr_(r[0]) !== ''; });
      var payRows = readSheetRaw_('PAY').filter(function (r) { return trimStr_(r[0]) !== ''; });

      var current = childRows.length;
      if (current >= cfg.capacity) {
        return {
          ok: false,
          code: 'FULL',
          message: '정원(' + cfg.capacity + '명)이 마감되었습니다. 대기자로 등록해 주세요.',
          config: getPublicConfig_()
        };
      }

      var v = validateApplication_(payload, cfg.feePerChild);
      var errKeys = Object.keys(v.errors);
      if (errKeys.length > 0) {
        return {
          ok: false,
          code: 'VALIDATION',
          message: '입력 내용을 다시 확인해 주세요.',
          errors: v.errors
        };
      }

      var clean = v.clean;
      var want = clean.children.length;
      var remaining = cfg.capacity - current;
      if (current + want > cfg.capacity) {
        return {
          ok: false,
          code: 'CAPACITY_EXCEEDED',
          message: '남은 자리가 ' + remaining + '명인데 신청 아동이 ' + want + '명입니다. 대기자로 등록해 주세요.',
          remaining: remaining,
          config: getPublicConfig_()
        };
      }

      var ss = getSS_();
      var appliedAt = nowStamp_();
      var familyId = nextNo_(famRows, 'F', 3);
      var fee = want * cfg.feePerChild;

      ss.getSheetByName(SHEETS.FAMILY).appendRow([
        familyId, appliedAt, clean.guardianName, clean.guardianPhone, String(want), String(fee),
        clean.depositor, clean.depositDate, '동의', '확인'
      ]);

      var childSh = ss.getSheetByName(SHEETS.CHILD);
      var outChildren = [];
      clean.children.forEach(function (c, idx) {
        var childId = nextNo_(childRows, 'C', 3); // 아래에서 childRows에 한 줄씩 추가함
        var row = [childId, familyId, clean.guardianName, c.name, c.gender, String(c.age), c.org, c.grade, c.phone, c.rrn, appliedAt];
        childSh.appendRow(row);
        childRows.push(row);
        outChildren.push({ id: childId, name: c.name, gender: c.gender, age: c.age });
      });

      ss.getSheetByName(SHEETS.PAY).appendRow([
        familyId, clean.guardianName, clean.depositor, clean.depositDate, String(fee), '미확인', '', '', '', ''
      ]);

      return {
        ok: true,
        familyId: familyId,
        appliedAt: appliedAt,
        childCount: want,
        fee: fee,
        depositor: clean.depositor,
        depositDate: clean.depositDate,
        guardianName: clean.guardianName,
        guardianPhone: clean.guardianPhone,
        children: outChildren,
        config: getPublicConfig_()
      };
    });
  }

  function submitWaitlist_(payload) {
    var initErr = requireInit_();
    if (initErr) return initErr;
    return withLock_(function () {
      var cfg = buildConfig_(readSettings_());
      var childCount = readSheetRaw_('CHILD').filter(function (r) { return trimStr_(r[0]) !== ''; }).length;
      if (childCount < cfg.capacity) {
        return { ok: false, code: 'NOT_FULL', message: '아직 신청할 수 있습니다. 대기자 등록 대신 신청서를 작성해 주세요.' };
      }

      var errors = {};
      var name = trimStr_(payload && payload.guardianName);
      if (!name) errors.guardianName = '보호자 성명을 입력해 주세요.';
      else if (name.length > 30) errors.guardianName = '보호자 성명은 30자 이하로 입력해 주세요.';
      else if (startsUnsafe_(name)) errors.guardianName = '보호자 성명은 =, +, -, @ 로 시작할 수 없습니다.';

      var ph = validatePhone_(payload && payload.guardianPhone, true);
      if (!ph.ok) errors.guardianPhone = ph.message;

      var cnt = parseInt(payload && payload.childCount, 10);
      if (!(cnt >= 1 && cnt <= MAX_CHILDREN)) errors.childCount = '대기 자녀 수는 1~6명에서 골라 주세요.';

      var memo = trimStr_(payload && payload.memo);
      if (memo.length > 200) errors.memo = '아동 정보 메모는 200자 이하로 입력해 주세요.';
      else if (startsUnsafe_(memo)) errors.memo = '아동 정보 메모는 =, +, -, @ 로 시작할 수 없습니다.';

      if (Object.keys(errors).length > 0) {
        return { ok: false, code: 'VALIDATION', message: '입력 내용을 다시 확인해 주세요.', errors: errors };
      }

      var raw = readSheetRaw_('WAIT').filter(function (r) { return trimStr_(r[0]) !== ''; });
      var waitNo = nextNo_(raw, 'W', 3);
      var at = nowStamp_();
      sheet_('WAIT').appendRow([waitNo, at, name, ph.value, String(cnt), memo, '대기', '', '']);
      return { ok: true, waitNo: waitNo, at: at };
    });
  }

  // ---------------------------------------------------------------------------
  // 설정 변경(관리자 전용)
  // ---------------------------------------------------------------------------

  function updateSettings_(user, payload) {
    var rawInput = (payload && payload.settings) || {};
    // 설정 항목 이름은 한글 키를 쓰고, 영문 별칭 capacity도 모집 정원(정원)으로 받아 줍니다.
    var input = {};
    Object.keys(rawInput).forEach(function (k) {
      var key = (k === 'capacity') ? '정원' : k;
      if (k === 'capacity' && ('정원' in rawInput)) return;
      input[key] = rawInput[k];
    });
    var allowed = Object.keys(SETTING_LIMITS).concat(['참가비(1인)', '정원']);
    var unknown = Object.keys(input).filter(function (k) { return allowed.indexOf(k) < 0; });
    if (unknown.length > 0) {
      return { ok: false, code: 'VALIDATION', message: '알 수 없는 설정 항목이 있습니다: ' + unknown.join(', ') };
    }

    var next = readSettings_();
    var errors = {};
    var i;
    for (i = 0; i < allowed.length; i++) {
      var key = allowed[i];
      if (!(key in input)) continue;
      var val = trimStr_(input[key]);
      if (key === '참가비(1인)') {
        if (!/^\d+$/.test(val) || parseInt(val, 10) < 0 || parseInt(val, 10) > 1000000) {
          errors[key] = '참가비는 0원~1,000,000원 사이의 숫자로 입력해 주세요.';
          continue;
        }
        next[key] = String(parseInt(val, 10));
      } else if (key === '정원') {
        if (!/^\d+$/.test(val) || parseInt(val, 10) < 1 || parseInt(val, 10) > 10000) {
          errors[key] = '모집 정원은 1명~10,000명 사이의 숫자로 입력해 주세요.';
          continue;
        }
        next[key] = String(parseInt(val, 10));
      } else {
        var limit = SETTING_LIMITS[key] || 200;
        if (!val) {
          errors[key] = '내용을 입력해 주세요.';
          continue;
        }
        if (val.length > limit) {
          errors[key] = limit + '자 이하로 입력해 주세요.';
          continue;
        }
        next[key] = val;
      }
    }
    if (Object.keys(errors).length > 0) {
      return { ok: false, code: 'VALIDATION', message: '설정 값을 다시 확인해 주세요.', errors: errors };
    }

    var sh = sheet_('SETTING');
    var raw = readSheetRaw_('SETTING');
    var rowOf = {};
    for (i = 0; i < raw.length; i++) {
      var k = trimStr_(raw[i][0]);
      if (k) rowOf[k] = i + 2;
    }
    for (i = 0; i < allowed.length; i++) {
      var key2 = allowed[i];
      if (!(key2 in input)) continue;
      if (rowOf[key2]) {
        sh.getRange(rowOf[key2], 2).setValue(next[key2]);
      } else {
        sh.appendRow([key2, next[key2], '']);
      }
    }
    return { ok: true, config: getPublicConfig_(), settings: readSettings_() };
  }

  // ---------------------------------------------------------------------------
  // 한 곳으로 들어오는 API 창구
  // ---------------------------------------------------------------------------

  function apiInternal_(action, payload) {
    payload = payload || {};
    try {
      switch (action) {
        case 'bootstrap': {
          if (!isInitialized_()) {
            return { ok: true, initialized: false, config: defaultConfig_(), message: '초기 설정이 필요합니다. Apps Script 편집기에서 setupAll()을 한 번 실행해 주세요.' };
          }
          return { ok: true, initialized: true, config: getPublicConfig_() };
        }
        case 'login': return login_(payload);
        case 'logout': return logout_(payload);
        case 'submitApplication': return submitApplication_(payload);
        case 'submitWaitlist': return submitWaitlist_(payload);
        case 'getData':
          return withAuth_(payload, function (user) { return getData_(user); });
        case 'togglePayment':
          return withAuth_(payload, function (user) { return togglePayment_(user, payload); });
        case 'setWaitStatus':
          return withAuth_(payload, function (user) { return setWaitStatus_(user, payload); });
        case 'changePassword':
          return withAuth_(payload, function (user) { return changePassword_(user, payload); });
        case 'listAccounts':
          return withAdmin_(payload, function (user) { return listAccounts_(user); });
        case 'createAccount':
          return withAdmin_(payload, function (user) { return createAccount_(user, payload); });
        case 'updateAccount':
          return withAdmin_(payload, function (user) { return updateAccount_(user, payload); });
        case 'resetPassword':
          return withAdmin_(payload, function (user) { return resetPassword_(user, payload); });
        case 'toggleAccount':
          return withAdmin_(payload, function (user) { return toggleAccount_(user, payload); });
        case 'updateSettings':
          return withAdmin_(payload, function (user) { return updateSettings_(user, payload); });
        default:
          return { ok: false, code: 'UNKNOWN', message: '알 수 없는 요청입니다.' };
      }
    } catch (err) {
      Logger.log('api 오류(' + action + '): ' + (err && err.stack ? err.stack : err));
      return { ok: false, code: 'ERROR', message: '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
    }
  }

  function doGetInternal_() {
    var out = HtmlService.createHtmlOutputFromFile('index');
    out.setTitle('여름불교학교 신청·관리');
    out.addMetaTag('viewport', 'width=device-width, initial-scale=1');
    return out;
  }

  return {
    api: apiInternal_,
    doGet: doGetInternal_,
    setupAll: setupAllInternal_,
    clearApplications: clearApplicationsInternal_
  };
})();

// Apps Script 편집기에서 실행하거나 google.script.run이 부를 수 있는 최상위 함수들
function doGet(e) {
  // 화면은 Vercel에 따로 배포하고, 이 주소(/exec)는 서버(API)로 씁니다.
  // 이 프로젝트에 index HTML 파일을 함께 넣었다면 예전처럼 그 화면을 보여 줍니다.
  try {
    return TSS.doGet(e);
  } catch (e1) {
    return jsonOut_({ ok: true, service: '여름불교학교 신청·관리 서버', message: '이 주소는 화면이 아니라 서버(API) 주소입니다. 화면은 Vercel에 배포한 주소에서 열어 주세요.' });
  }
}

function api(action, payload) {
  return TSS.api(action, payload);
}

function setupAll() {
  return TSS.setupAll();
}

function clearApplications() {
  return TSS.clearApplications();
}

/* ============================================================
   Vercel 화면용 JSON API 라우터 (doPost)
   ------------------------------------------------------------
   Vercel에 배포한 화면은 아래 형식의 JSON을 POST(text/plain)로 보냅니다.
     { "action": "api", "args": ["bootstrap", {}] }
   응답은 { "ok": true, "data": ... } 또는 { "ok": false, "error": ... } 입니다.
   화이트리스트(PUBLIC_API_)에는 공개 창구인 api 하나만 둡니다.
   setupAll / clearApplications 같은 편집기 전용 함수는 절대 넣지 않습니다.
   ============================================================ */

var PUBLIC_API_ = {
  api: function (action, payload) { return TSS.api(action, payload); }
};

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) body = JSON.parse(e.postData.contents);
    if (!body || typeof body !== 'object') body = {};
    var action = String(body.action || '');
    if (!Object.prototype.hasOwnProperty.call(PUBLIC_API_, action)) {
      return jsonOut_({ ok: false, error: '허용되지 않은 요청입니다.', code: 'FORBIDDEN' });
    }
    var args = Object.prototype.toString.call(body.args) === '[object Array]' ? body.args : [];
    var result = PUBLIC_API_[action].apply(null, args);
    if (result && result.ok === true) {
      return jsonOut_({ ok: true, data: result });
    }
    var errOut = { ok: false, error: (result && (result.message || result.error)) ? String(result.message || result.error) : '요청을 처리하지 못했습니다.' };
    if (result && result.code) errOut.code = result.code;
    if (result && result.message) errOut.message = result.message;
    if (result && result.errors) errOut.errors = result.errors;
    return jsonOut_(errOut);
  } catch (err) {
    return jsonOut_({ ok: false, error: '처리 중 오류가 났습니다: ' + (err && err.message ? err.message : err), code: 'ERROR' });
  }
}
