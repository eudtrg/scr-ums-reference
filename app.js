(function () {
  'use strict';

  var DEATHS_BASE = 0x58A364;
  var BATCH_SIZE = 150;
  var MOBILE_BTNSET_PAGE = 20;
  var HIDDEN_SIDEBAR_GROUPS = new Set(['units-dat', 'weapons-dat', 'art-dat', 'orders-dat']);

  var PERM_META = {
    'RW':  { cls: 'badge-perm-rw',  rank: 8, tip: '게임 값 읽기 · 쓰면 게임 반영' },
    'RW*': { cls: 'badge-perm-rwc', rank: 7, tip: '게임 값 읽기 · 조건부 쓰기 (범위·유효값·유닛 조건 밖 무시)' },
    'RO':  { cls: 'badge-perm-ro',  rank: 6, tip: '게임 값 읽기 전용' },
    'RO!': { cls: 'badge-perm-rod', rank: 5, tip: '게임 값 읽기 전용 · 쓰면 크래시 또는 값 파괴' },
    'VAR': { cls: 'badge-perm-var', rank: 4, tip: '게임과 분리된 저장 칸 · SetTo·Add·Subtract 정상' },
    'DMY': { cls: 'badge-perm-dmy', rank: 3, tip: '실제 필드 아님 · 게임 값 안 읽힘·안 바뀜 · 마스크 없는 Add·Subtract는 준 값으로 덮어씀' },
    'FIX': { cls: 'badge-perm-fix', rank: 2, tip: '게임 미연결 · 고정값만 읽힘 (쓰기 무시)' },
    'N/A': { cls: 'badge-perm-na',  rank: 1, tip: 'SC:R 미지원 (접근 불가 · EUD 오류)' }
  };

  var PERM_FILTER_LABEL = {
    'RW':  'RW (자유 쓰기)',
    'RW*': 'RW* (조건부 쓰기)',
    'RO':  'RO (읽기 전용)',
    'VAR': 'VAR (변수 저장 가능)',
    'DMY': 'DMY (실제 필드 아님)',
    'FIX': 'FIX (고정값)',
    'N/A': 'N/A (미지원)'
  };

  // Sections: PC header tabs, the mobile section sheet and the URL hash (= id) all come from this list.
  // Adding a section = one entry here + its render function.
  //   label: tab / sheet name · summary(): the sheet's one line under the name
  //   items(): all entries · match(pq, own): entries hit by a parsed query (own = the section's own filter box)
  //   render(list, pq): body HTML · barExtra(): optional HTML at the right of the filter bar
  //   narrow(list): optional extra cut applied after the filter · noPaging: no mobile 'more' paging
  //   ownFilterOnly: only the section's own filter box looks at it (the dictionary search never counts it)
  //   'dict' is the address dictionary itself; with one section the tab row is not drawn.
  //   Button sets / button functions open from the 0x515BE8 row detail (openButtonsModal),
  //   the 18 unit-info functions from the 0x5193A0 row detail (openUnitInfoModal).
  var SECTIONS = [
    { id: 'dict', label: 'EUD Dictionary', summary: dictSectionSummary },
    { id: 'triggers', label: 'Triggers', summary: trgSectionSummary, items: trgItems, match: trgMatch, render: trgRender, sidebar: trgSidebar, noPaging: true, ownFilterOnly: true, filterLabel: '번호 · 이름 검색' },
    { id: 'dat', label: 'DAT', summary: datSectionSummary, items: datItems, match: datMatch, render: datRender, afterRender: datAfterRender, sidebar: datSidebar, noPaging: true, ownFilterOnly: true, filterLabel: '번호 · 이름 검색' },
    { id: 'chk', label: 'CHK', summary: chkSectionSummary, items: chkItems, match: chkMatch, narrow: chkNarrow, render: chkRender, sidebar: chkSidebar, noPaging: true, ownFilterOnly: true, filterLabel: '구역 · 설명 검색' },
    { id: 'tbl', label: 'TBL', summary: tblSectionSummary, items: tblItems, match: tblMatch, render: tblRender, afterRender: tblAfterRender, noPaging: true, ownFilterOnly: true, filterLabel: '번호 · 글 검색' },
    { id: 'iscript', label: 'Iscript', summary: iscSectionSummary, items: iscItems, match: iscMatch, render: iscRender, sidebar: iscSidebar, noPaging: true, ownFilterOnly: true, filterLabel: '번호 · 이름 검색' },
    { id: 'ai', label: 'AI Script', summary: aiSectionSummary, items: aiItems, match: aiMatch, render: aiRender, sidebar: aiSidebar, noPaging: true, ownFilterOnly: true, filterLabel: '번호 · 이름 검색' },
    { id: 'engine', label: 'Engine', summary: engSummary, items: engItems, render: engRender, afterRender: engAfterRender, sidebar: engSidebar, noPaging: true },
    { id: 'download', label: 'Download', summary: dlSectionSummary, items: dlItems, render: dlRender, noPaging: true }
  ];

  // DAT section: list batches like the dictionary table (long tables such as images 999 stay light)
  var DAT_BATCH = 150;

  // Shared viewport breakpoints (matching style.css: <= 720px phone, 721..859px drawer, >= 860px pinned sidebar)
  var MOBILE_MAX_W = 720;
  var SIDEBAR_MIN_W = 860;
  var TRG_KIND_LABEL = { cond: '조건', act: '액션' };
  var TRG_COMPACT_MAX = MOBILE_MAX_W;
  var TRG_VALUES_FILTER_MIN = 20;  // value lists longer than this get one filter box (units, AI scripts)

  var CUNIT_UNION_GROUPS = [
    { id: 'all',      label: '전체' },
    { id: 'building', label: '건물' },
    { id: 'worker',   label: '일꾼' },
    { id: 'resource', label: '자원' },
    { id: 'carrier',  label: '캐리어·리버' },
    { id: 'child',    label: '스캐럽·인터셉터' },
    { id: 'special',  label: '특수' }
  ];

  var CUNIT_UNION_ROWS = [
    {
      off: 0xC0, end: 0xC4, sizeLabel: '4B (+0xC0~+0xC3)',
      rowIds: ['cunit-c0', 'cunit-c1'],
      cols: {
        building: 'Addon (CUnit*) — 애드온 건물 포인터',
        worker:   'Powerup Unit (CUnit*) — 운반 파워업 포인터',
        resource: '',
        carrier:  'In Hangar (CUnit*) — 격납고 내 첫 유닛 포인터',
        child:    'Parent Unit (CUnit*) — 부모 캐리어·리버 포인터',
        special:  '벌처: Spider Mines (1B, +0xC0) · 비콘: Unknown +00 (4B)'
      }
    },
    {
      off: 0xC4, end: 0xC6, sizeLabel: '2B (+0xC4~+0xC5)',
      rowIds: ['cunit-c4'],
      cols: {
        building: 'Addon Building Type (2B) — 건설 중 애드온 유닛 ID',
        worker:   'Target Resource Coord (4B, +0xC4~+0xC7) — 목표 자원 X/Y',
        resource: '',
        carrier:  'Out Hangar (CUnit*, 4B, +0xC4~+0xC7) — 출격 중 첫 유닛',
        child:    'Previous (CUnit*, 4B, +0xC4~+0xC7) — 이전 형제 포인터',
        special:  '비콘: Unknown +04 (4B, +0xC4~+0xC7)'
      }
    },
    {
      off: 0xC6, end: 0xC8, sizeLabel: '2B (+0xC6~+0xC7)',
      rowIds: ['cunit-c6'],
      cols: {
        building: 'Upgrade/Research Time (2B) — 업그레이드·연구 남은 시간',
        worker:   '↳ +0xC4 Target Resource Coord (Y)',
        resource: '',
        carrier:  '↳ +0xC4 Out Hangar (상위 2B)',
        child:    '↳ +0xC4 Previous (상위 2B)',
        special:  '↳ +0xC4 비콘 Unknown +04 (상위 2B)'
      }
    },
    {
      off: 0xC8, end: 0xC9, sizeLabel: '1B (+0xC8)',
      rowIds: ['cunit-c8'],
      cols: {
        building: 'Tech Type (1B) — 연구 중 기술 ID',
        worker:   'Target Resource Unit (CUnit*, 4B, +0xC8~+0xCB) — 목표 자원',
        resource: '',
        carrier:  'In Hangar Count (1B) — 격납고 내 유닛 수',
        child:    'Next (CUnit*, 4B, +0xC8~+0xCB) — 다음 형제 포인터',
        special:  '비콘: Flag Spawn Frame (4B, +0xC8~+0xCB)'
      }
    },
    {
      off: 0xC9, end: 0xCA, sizeLabel: '1B (+0xC9)',
      rowIds: ['cunit-c9'],
      cols: {
        building: 'Upgrade Type (1B) — 진행 중 업그레이드 ID',
        worker:   '↳ +0xC8 Target Resource Unit (2nd B)',
        resource: '',
        carrier:  'Out Hangar Count (1B) — 출격 중 유닛 수',
        child:    '↳ +0xC8 Next (2nd B)',
        special:  '↳ +0xC8 비콘 Flag Spawn Frame (2nd B)'
      }
    },
    {
      off: 0xCA, end: 0xCB, sizeLabel: '1B (+0xCA)',
      rowIds: ['cunit-ca'],
      cols: {
        building: 'Larva Spawn Timer (1B) — 해처리 라바 생성 타이머',
        worker:   '↳ +0xC8 Target Resource Unit (3rd B)',
        resource: '',
        carrier:  '',
        child:    '↳ +0xC8 Next (3rd B)',
        special:  '↳ +0xC8 비콘 Flag Spawn Frame (3rd B)'
      }
    },
    {
      off: 0xCB, end: 0xCC, sizeLabel: '1B (+0xCB)',
      rowIds: ['cunit-cb'],
      cols: {
        building: 'Landing Timer (1B) — 건물 착륙 타이머',
        worker:   '↳ +0xC8 Target Resource Unit (4th B)',
        resource: '',
        carrier:  '',
        child:    '↳ +0xC8 Next (4th B)',
        special:  '↳ +0xC8 비콘 Flag Spawn Frame (4th B)'
      }
    },
    {
      off: 0xCC, end: 0xCD, sizeLabel: '1B (+0xCC)',
      rowIds: ['cunit-cc'],
      cols: {
        building: 'Creep Timer (1B) — 점막 확장 타이머',
        worker:   'Repair/Resource Timer (2B, +0xCC~+0xCD) — 수리·채취 타이머',
        resource: '',
        carrier:  '',
        child:    'Outside Hangar (1B) — 격납고 안팎 상태 (1=밖)',
        special:  ''
      }
    },
    {
      off: 0xCD, end: 0xCE, sizeLabel: '1B (+0xCD)',
      rowIds: ['cunit-cd'],
      cols: {
        building: 'Upgrade Level (1B) — 진행 중 업그레이드 단계',
        worker:   '↳ +0xCC Repair/Resource Timer (상위 1B)',
        resource: '',
        carrier:  '',
        child:    '',
        special:  ''
      }
    },
    {
      off: 0xCE, end: 0xCF, sizeLabel: '1B (+0xCE)',
      rowIds: ['cunit-ce'],
      cols: {
        building: '',
        worker:   'Is Harvesting (1B) — 채취 중인지',
        resource: '',
        carrier:  '',
        child:    '',
        special:  ''
      }
    },
    {
      off: 0xCF, end: 0xD0, sizeLabel: '1B (+0xCF)',
      rowIds: ['cunit-cf'],
      cols: {
        building: '',
        worker:   'Resource Carry Count (1B) — 운반 중인 자원량',
        resource: '',
        carrier:  '',
        child:    '',
        special:  ''
      }
    },
    {
      off: 0xD0, end: 0xD2, sizeLabel: '2B (+0xD0~+0xD1)',
      rowIds: ['cunit-d0'],
      cols: {
        building: '파일런: Power Overlay (CSprite*, 4B) · 나이더스: Exit (CUnit*, 4B) · 사일로: Attached Nuke (CUnit*, 4B) · 해처리: Harvest Value (4B)',
        worker:   'Harvest Target Unit (CUnit*, 4B, +0xD0~+0xD3) — 채취 대상 자원',
        resource: 'Resource Count (2B) — 남은 자원량 (0~65535)',
        carrier:  '',
        child:    '',
        special:  '고스트: Nuke Dot (CSprite*, 4B) · 파워업: Origin Coord (4B)'
      }
    },
    {
      off: 0xD2, end: 0xD3, sizeLabel: '1B (+0xD2)',
      rowIds: ['cunit-d2'],
      cols: {
        building: '↳ +0xD0 포인터/값 (3rd B)',
        worker:   '↳ +0xD0 Harvest Target Unit (3rd B)',
        resource: 'Resource IScript (1B) — 잔량 단계 외형',
        carrier:  '',
        child:    '',
        special:  '↳ +0xD0 고스트/파워업 (3rd B)'
      }
    },
    {
      off: 0xD3, end: 0xD4, sizeLabel: '1B (+0xD3)',
      rowIds: ['cunit-d3'],
      cols: {
        building: '↳ +0xD0 포인터/값 (4th B)',
        worker:   '↳ +0xD0 Harvest Target Unit (4th B)',
        resource: 'Is Being Harvested (1B) — 채취 중인 일꾼 유무',
        carrier:  '',
        child:    '',
        special:  '↳ +0xD0 고스트/파워업 (4th B)'
      }
    },
    {
      off: 0xD4, end: 0xD8, sizeLabel: '4B (+0xD4~+0xD7)',
      rowIds: ['cunit-d4', 'cunit-d5'],
      cols: {
        building: '사일로: Ready (4B, +0xD4) — 핵 준비 완료 여부',
        worker:   'Previous Harvest Unit (CUnit*) — 이전 채취 일꾼 포인터',
        resource: 'Next Gatherer (CUnit*) — 다음 채취 일꾼 포인터',
        carrier:  '',
        child:    '',
        special:  ''
      }
    },
    {
      off: 0xD8, end: 0xDC, sizeLabel: '4B (+0xD8~+0xDB)',
      rowIds: ['cunit-d8', 'cunit-d9', 'cunit-da'],
      cols: {
        building: '',
        worker:   'Next Harvest Unit (CUnit*) — 다음 채취 일꾼 포인터',
        resource: 'Resource Group (1B, +0xD8) · Belongs to AI (1B, +0xD9)',
        carrier:  '',
        child:    '',
        special:  ''
      }
    }
  ];

  var PROBE_META = {
    'clean-zero': { label: '변수 저장용 (초기값 0)', cls: 'probe-clean' },
    'zero-rw': { label: '읽기·쓰기 확인 (초기값 0)', cls: 'probe-clean' },
    'nonzero-rw': { label: '읽기·쓰기 확인 (초기값 있음)', cls: 'probe-rw' },
    'visual-rwe': { label: '게임 효과 확인', cls: 'probe-visual' },
    'read-prev-we': { label: '읽기·쓰기·효과 확인', cls: 'probe-clean' },
    'readonly': { label: '읽기 전용 (쓰기 무시)', cls: 'probe-ro' },
    'engine-live': { label: '엔진 자동 덮어쓰기 (매 프레임)', cls: 'probe-live' },
    'union-guard': { label: '유닛 종류별 공용 칸 (실기 확인)', cls: 'probe-live' },
    'quirk-clear': { label: '어떤 쓰기든(마스크 0·Add 0 포함) +0x10~+0x13 4B가 0이 됨 (복원 불가)', cls: 'probe-quirk' },
    'crash-write': { label: '쓰기 금지 (게임 크래시)', cls: 'probe-danger' }
  };

  // DMY cells are not storage: show the plain round-trip label instead of the storage label
  function probeMetaFor(probe, perm) {
    var key = (probe.cls === 'clean-zero' && perm === 'DMY') ? 'zero-rw' : probe.cls;
    return PROBE_META[key] || null;
  }

  var KIND_LABEL = {
    'named': '기본',
    'eud-internal': '가상·더미',
    'undefined': '빈 공간',
    'unknown': '용도 미상',
    'unsupported': 'SC:R 미지원',
    'legacy-unsupported': 'SC:R 미지원 (EUDDB 전용)'
  };

  var KIND_SHORT = {
    'named': '기본',
    'eud-internal': '가상·더미',
    'undefined': '빈 공간',
    'unknown': '미상',
    'unsupported': '미지원',
    'legacy-unsupported': 'SC:R 미지원'
  };

  var CAT_LABEL = {
    'game': '기본',
    'non-engine': '가상·더미',
    'undefined': '빈 공간',
    'unsupported': 'SC:R 미지원'
  };

  var EUDDB_LABEL = {
    'both': '둘 다 있음',
    'scr-only': 'EUDDB 없음',
    'euddb-only': 'SC:R 미지원 (EUDDB 전용)',
    'upgraded': 'EUDDB 교정'
  };

  var PTR_FILTER_LABEL = {
    'any': '포인터',
    'object': '객체 (→구조체)',
    'data': '데이터 (ptr)',
    'dyn': '동적 힙'
  };

  var SYNC_FILTER_LABEL = {
    'local': '로컬 (PC별 다름)'
  };

  var PTR_KIND_LABEL = {
    'object': '객체 포인터',
    'data': '데이터 포인터'
  };

  var SORT_CYCLE = [
    { key: 'addr', dir: 'asc', label: '주소 ▲' },
    { key: 'addr', dir: 'desc', label: '주소 ▼' },
    { key: 'size', dir: 'desc', label: '크기 ▼' },
    { key: 'name', dir: 'asc', label: '이름 ▲' },
    { key: 'perm', dir: 'desc', label: '권한 ▼' },
    { key: 'v', dir: 'desc', label: 'V ▼' }
  ];

  var state = {
    data: null,
    isFull: false,
    rows: [],
    rowById: new Map(),
    groupMap: new Map(),
    structMap: new Map(),
    structLowerMap: new Map(),
    datMap: new Map(),
    datList: [],
    buttonSets: [],
    fnWhitelist: { buttonFuncs: [], unitInfoFuncs: [] },
    fnWhitelistMap: new Map(),
    fnList: [],            // 127 button functions (fnInfo.button)
    fnByAddr: new Map(),
    fnUses: new Map(),     // function address -> [{ bs, btn }]
    unitInfoFns: [],       // 18 unit-info functions (fnInfo.unitInfo)
    buttonSetById: new Map(),

    navType: 'all', // 'all' | 'struct' | 'dat' | 'group'
    navId: '',
    viewMode: 'table', // 'table' | 'bytemap'
    bmColsPref: 'auto', // 'auto' | 8 | 16
    lastBmCols: 16,

    // Orthogonal Filter Model
    cats: new Set(['game']), // empty Set = all 4 categories
    perms: new Set(),        // 'RW' | 'RW*' | 'RO' | 'VAR' | 'FIX' | 'N/A' (multi-select OR)
    storageOnly: false,      // row.cleanZero
    cautionOnly: false,      // warn | RO! | probe caution
    effectOnly: false,       // v includes 'e' (full edition only)
    dynOnly: false,          // probe.dyn === true (full edition only)
    unverifiedOnly: false,   // internal.unverified.length > 0 (full edition only)
    ptrFilter: 'all',        // 'all' | 'any' | 'object' | 'data' | 'dyn'
    minSize: 0,              // 0 | 4 | 64 | 256 | 1024
    syncFilter: 'all',       // 'all' | 'local'
    euddbFilter: 'all',      // 'all' | 'both' | 'scr-only' | 'upgraded' | 'euddb-only' (full edition only)
    autoSortForStorage: false,
    autoExpandedCatsForStorage: false,

    query: '',
    modalDraft: null,
    commonModalOnClose: null,
    commonModalOnBack: null,
    btnModal: null,        // button modal: { stack: [screen], tab: 'sets' | 'fns', query, fnUse, listScroll }
    dwin: null,            // the window's line: { line: [{ key, title, y, show }] } while a window is open (v3.29)
    winMore: null,         // the item window shown: draws its long list in full

    sortKey: 'addr',
    sortDir: 'asc',

    filteredRows: [],
    hitMetaMap: new Map(),
    akaMatchMap: new Map(),
    sectionHits: {},       // section id -> match count for the dictionary search query
    parsedQuery: { type: 'empty' },
    bannerInfo: null, // { kind: 'outside' | 'extra-cats', count: number }
    renderedCount: 0,

    selectedId: null,
    focusedId: null,
    detailJumpCount: 0,
    mobileCtxOpen: false,
    section: 'dict',
    sectionQuery: {},      // section id -> own filter text
    sectionLimit: {},      // section id -> mobile page size
    sectionList: {},       // section id -> current filtered list in screen order
    sectionFocus: {},      // section id -> keyboard-focused item key
    // Triggers: 'cond' | 'act' | 'layout', selected 'kind:code', panel view (-1 detail,
    // else the argument whose value list it shows) + that list's filter
    trg: { mode: 'cond', sel: '', view: -1, vq: '' },
    trgOps: new Map(),     // 'kind:code' -> condition / action
    trgLayoutRows: [],     // record fields of both kinds (the 구조 view)
    trgValues: {},         // value tables by kind (triggers.values): { label, items: [[v, name] | [lo, hi, name]] }
    // DAT: chosen table, detail stack ([{ t, i }], first = the list's selected row), rendered list state
    // (base = the filtered items, list = the same in the order shown); chosen columns by table ({ id: [name] }), the header sort
    dat: { table: 'units', stack: [], base: [], list: [], shown: 0, compact: false, cols: null, sort: null },
    datTables: new Map(),  // table id -> dat table (names, cols, groups)
    datLists: {},          // value-name lists by file (icons, drawing functions, remappings)
    // TBL: selected string number (0 = none; PC panel / phone sheet), rendered list state
    tbl: { sel: 0, list: [], shown: 0, compact: false },
    // CHK: selected group ('' = 전체), selected section id ('' = none; PC panel / phone sheet), list form drawn last
    chk: { group: '', sel: '', compact: false },
    // Iscript: list toggle, detail stack ([{ k: 'script' | 'anim' | 'at' | 'op', s, a, o, op }]), 쓰는 스크립트 opened in full
    isc: { mode: 'scripts', stack: [], compact: false, more: false },
    // AI Script: list toggle, detail stack ([{ k: 'script' | 'at' | 'op', i, o, op }]), long lists opened in full
    ai: { mode: 'scripts', stack: [], compact: false, more: false },
    eng: { doc: '', y: 0, shut: {}, en: {}, ro: null, bound: false },  // v3.37: the open document, how far it was read, folded groups, documents in English
    aiData: {}, aiOps: [], aiScripts: [], aiByCode: {}, aiCode: [],
    iscData: {}, iscOps: [], iscScripts: [], iscById: new Map(), iscCode: new Map(), iscBands: {}, iscUse: null,
    chkSections: [],       // chk_text.txt sections in file order: { id, group, desc, size, skip, fields, read }
    tblItems: [],          // stat_txt strings: { n, key, en (raw English), enD (screen text) }
    tblUses: new Map(),    // string number -> DAT items using it [{ t, i, col }]
    unitNames: new Map(),  // unit ID -> editor name (from triggers.values.unit)

    overlayStack: [],
    scrollLocked: false,
    savedScrollY: 0,
    wasMobile: window.innerWidth <= MOBILE_MAX_W
  };

  var els = {};
  var observer = null;
  var stickyObserver = null;
  var toastTimer = null;
  var searchTimer = null;

  function $(id) {
    return document.getElementById(id);
  }

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* v3.16 English screen. One way to change text: tr(Korean text[, values]) = the English text from en.json when English
     is on and the text is there, else the Korean text as it is. A text that carries values is looked up by its template
     ('{n}건' style keys in TR_TEMPLATES; the English side uses the same {names}). en.json holds one table per section and
     the common table (ui): a drawn text is looked up in its own section's table (the section pane it sits in, else the
     section open now, so a modal follows the section that opened it), then the common table, then the other sections.
     An element marked data-tr-tpl (e.g. the Triggers detail tag 조건 {n}) is changed as a whole. English is fetched once when chosen
     (Korean readers never fetch en.json); everything drawn is passed through tr: text nodes and the placeholder / title /
     aria-label attributes, once on switching and then for every node the page adds (MutationObserver). Each changed node
     keeps its Korean text, so switching back restores it. Korean name lines next to an English name are hidden by CSS
     (html[lang="en"]). Full-edition-only text is not carried over yet. */
  var TR_TEMPLATES = [
    '셋 #{n} · 버튼[{b}]{o}', '객체 포인터 ({s})', '{a}B(실제 {b}B)×{n}', 'iscript {n} · 동작 {s}', '명령 0x{h} · {f}', '동작 {a} · 이미지 {b}', '· 버튼 {n}', '{h} · 묶음 {a} · 버튼 {b}', '{h} · {u} · 버튼 {n}', '{h} · 버튼 {n}', '현재 필터 밖에서 {n}건 일치', '가상·더미·미지원 항목 {n}건 추가 일치', '미등록/빈 구간 ({n}B)', '{o} (실제 {q})', '엔진 실제 추가 필드 (논리 {n}B 범위 밖)', '(엔진 실제 {o})', 'dict.json 불러오기 실패 ({e}). 로컬 웹 서버에서 열기 필요', '{n}줄', '값 {n}개', '{d} · 항목 {n}개', '팔레트 {n}개', '{a}B × {n}개 (간격 {b}B)', '{s} 구조체 미리보기',
    '{n}개 (순수 {b}B)', '{n}B · 4B 정렬 틈 포함', '{n}개 (간격 {b}B)', '{n}개 (총 {b}B)', '{a}B × {n}개 (총 {b}B)',
    '전체 {a}건 중 현재 표시 {b}건', '전체 {n}건', '{n}건', '{n}건 표시', '전체 {a}건 중 {b}건 표시', '일치 {n}건', '일치 {n}건 적용',
    '구조체 ({n})', 'DAT 표 ({n})', '분류 ({n})', '{n}개 필드', '{n}개 항목', '주소 {n} · 구조체 · DAT 표',
    '주소 {n}', '조건 {n}', '액션 {n}', '조건 {a} · 액션 {b}', '표 {n}', '구역 {n}', '문자열 {n}', '스크립트 {n}', '스크립트 {a} · 명령 {b}',
    'JSON {n}개 · {s}', '명령 {n}', '인자 {n}', '쓰는 스크립트 {n}', '더 보기 (+{n}건)', '{n}건 더', '연관 주소 ({n})', '공용체 · 별칭 ({n})',
    '셋 #{n} · 버튼[{b}]', '{s} 외', '유닛 {n}', '복사됨: {s}', 'stat_txt {n}', 'Fastest {n}초', '인구 {n}', '{n}칸', '{n} px/프레임',
    'Dict', '{s}에서 열기 ›', '하드 코딩 {n}'
  ];
  var I18N = { lang: 'ko', en: null, loading: false, maps: {}, re: {}, busy: false };
  var TR_SECTIONS = ['quirks', 'orders', 'buttons', 'tags', 'topics', 'dict', 'triggers', 'dat', 'chk', 'tbl', 'iscript', 'ai', 'download'];
  var TR_ATTRS = ['placeholder', 'title', 'aria-label'];
  var HANGUL = /[가-힣]/;

  // The section a node is drawn in: its section pane, else the section open now (body data-section)
  function trSection(el) {
    // an element may name its own table (data-tr-sec, e.g. the op tags' words), else its section pane / the open section
    var host = el && el.closest ? el.closest('[data-tr-sec], [data-section]') : null;
    if (host && host.hasAttribute('data-tr-sec')) return host.getAttribute('data-tr-sec');
    return (host || document.body).getAttribute('data-section') || 'dict';
  }

  function trMap(sec) {
    if (!I18N.en) return null;
    if (!I18N.maps[sec]) {
      var m = {};
      for (var i = 0; i < TR_SECTIONS.length; i++) {
        if (TR_SECTIONS[i] !== sec) Object.assign(m, I18N.en[TR_SECTIONS[i]] || {});
      }
      Object.assign(m, I18N.en.ui || {}, I18N.en[sec] || {});
      I18N.maps[sec] = m;
    }
    return I18N.maps[sec];
  }

  function tr(ko, vals, sec) {
    var s = ko;
    var map = I18N.lang === 'en' ? trMap(sec || trSection(null)) : null;
    if (map && Object.prototype.hasOwnProperty.call(map, ko) && map[ko] !== '') s = map[ko];
    if (vals) s = String(s).replace(/\{(\w+)\}/g, function (m, k) { return Object.prototype.hasOwnProperty.call(vals, k) ? vals[k] : m; });
    return s;
  }

  // A whole drawn text: the exact text, or a template with its values (only templates that have English)
  function trText(t, sec) {
    var map = trMap(sec);
    if (!map || !HANGUL.test(t)) return t;
    // an empty English text in the section's own table (or ui) means: known here, not written yet -> stays Korean
    if (Object.prototype.hasOwnProperty.call(map, t)) return map[t] === '' ? t : map[t];
    if (sec === 'buttons') {
      var own = trOwner(t, map);
      if (own !== null) return own;
    }
    var res = compileTemplates(sec);
    for (var i = 0; i < res.length; i++) {
      var m = res[i].re.exec(t);
      if (m) {
        var vals = {};
        for (var k = 0; k < res[i].names.length; k++) vals[res[i].names[k]] = m[k + 1];
        return tr(res[i].key, vals, sec);
      }
    }
    return t;
  }

  // A button set name (data-tr-sec="buttons"): 'English (한글)' -> the English name, '<base> 229' -> the base's English +
  // the number, a short name 'A 외 2종 · 공용 247' part by part ('외 {n}종' after the name); null while a part has no English
  function trOwnerName(p, map) {
    if (!HANGUL.test(p)) return p;
    if (map[p]) return map[p];
    var m = /^(.*\S) \(([^()]*)\)$/.exec(p);
    if (m && !HANGUL.test(m[1]) && HANGUL.test(m[2])) return m[1];
    m = /^(.*\S) (\d+)$/.exec(p);
    if (m && map[m[1]]) return map[m[1]] + ' ' + m[2];
    return null;
  }

  function trOwner(t, map) {
    var pre = t.indexOf('‹ ') === 0 ? '‹ ' : '';
    var parts = t.slice(pre.length).split(' · ');
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      var more = '';
      var m = /^(.*\S) 외 (\d+)종$/.exec(p);
      if (m) {
        if (!map["외 {n}종"]) return null;
        p = m[1];
        more = ' ' + map["외 {n}종"].replace('{n}', m[2]);
      }
      var e = trOwnerName(p, map);
      if (e === null) return null;
      out.push(e + more);
    }
    return pre + out.join(' · ');
  }

  // An element template: data-tr-tpl="조건 {n}" over 'label <span>value</span>'; the English text keeps the value element
  // (label + one .mono value: the value element is kept; a sentence split by markup: the whole text from the template)
  function trTemplateElement(el, sec) {
    var key = el.getAttribute('data-tr-tpl');
    var map = trMap(sec);
    if (!map || !map[key] || el.__koHtml !== undefined) return;
    var vals = el.querySelectorAll('.mono');
    if (vals.length === 1 && key.split('{').length === 2 && key.indexOf('{n}') !== -1) {
      var parts = String(map[key]).split('{n}');
      el.__koHtml = el.innerHTML;
      el.innerHTML = esc(parts[0]) + vals[0].outerHTML + esc(parts.slice(1).join('{n}'));
      return;
    }
    var names = [];
    var src = key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{(\w+)\\?\}/g, function (m, k) { names.push(k); return trPh(k); });
    var m = new RegExp('^' + src + '$').exec(el.textContent.replace(/\s+/g, ' ').trim());
    if (!m) return;
    var v = {};
    for (var i = 0; i < names.length; i++) v[names[i]] = m[i + 1];
    el.__koHtml = el.innerHTML;
    el.innerHTML = esc(tr(key, v, sec));
  }

  // A text drawn with links inside (data-tr-whole, its Korean text in data-ko): the English of the whole text, links redrawn
  function trWholeElement(el, sec) {
    var map = trMap(sec);
    var key = el.getAttribute('data-ko');
    if (!map || !map[key] || el.__koHtml !== undefined) return;
    el.__koHtml = el.innerHTML;
    el.innerHTML = el.getAttribute('data-tr-whole') === 'orders' ? datOrderLinks(map[key]) : esc(map[key]);
  }

  function trNode(root) {
    if (I18N.lang !== 'en' || !I18N.en || !root) return;
    I18N.busy = true;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    var n = root;
    do {
      if (n.nodeType === 3) {
        var raw = n.nodeValue;
        var t = raw.trim();
        // data-tr-skip: a text kept as written on both screens (the 한국어 language choice)
        if (t && HANGUL.test(t) && !(n.parentElement && n.parentElement.closest('[data-tr-skip]'))) {
          var en = trText(t, trSection(n.parentElement));
          if (en !== t) {
            if (n.__ko === undefined) n.__ko = raw;
            n.nodeValue = raw.replace(t, en);
            n.__en = n.nodeValue;
          }
        }
      } else if (n.nodeType === 1) {
        if (n.hasAttribute('data-tr-tpl')) trTemplateElement(n, trSection(n));
        if (n.hasAttribute('data-tr-whole')) trWholeElement(n, trSection(n));
        for (var a = 0; a < TR_ATTRS.length; a++) {
          var v = n.getAttribute(TR_ATTRS[a]);
          if (v && HANGUL.test(v)) {
            var ev = trText(v.trim(), trSection(n));
            if (ev !== v.trim()) {
              if (!n.__koAttr) n.__koAttr = {};
              if (n.__koAttr[TR_ATTRS[a]] === undefined) n.__koAttr[TR_ATTRS[a]] = v;
              n.setAttribute(TR_ATTRS[a], ev);
              if (!n.__enAttr) n.__enAttr = {};
              n.__enAttr[TR_ATTRS[a]] = ev;
            }
          }
        }
      }
    } while ((n = w.nextNode()));
    I18N.busy = false;
  }

  function untrNode(root) {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    var n = root;
    do {
      if (n.nodeType === 3 && n.__ko !== undefined) {
        n.nodeValue = n.__ko;
        n.__ko = undefined;
        n.__en = undefined;
      } else if (n.nodeType === 1 && n.__koHtml !== undefined) {
        n.innerHTML = n.__koHtml;
        n.__koHtml = undefined;
      } else if (n.nodeType === 1 && n.__koAttr) {
        for (var k in n.__koAttr) n.setAttribute(k, n.__koAttr[k]);
        n.__koAttr = null;
        n.__enAttr = null;
      }
    } while ((n = w.nextNode()));
  }

  var trObserver = typeof MutationObserver === 'function' ? new MutationObserver(function (list) {
    if (I18N.busy || I18N.lang !== 'en') return;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m.type === 'childList') {
        for (var j = 0; j < m.addedNodes.length; j++) trNode(m.addedNodes[j]);
      } else if (m.type === 'characterData') {
        if (m.target.__en === m.target.nodeValue) continue;  // our own change
        m.target.__ko = undefined;
        trNode(m.target);
      } else {
        var cur = m.target.getAttribute(m.attributeName);
        if (m.target.__enAttr && m.target.__enAttr[m.attributeName] === cur) continue;  // our own change
        if (m.target.__koAttr) m.target.__koAttr[m.attributeName] = undefined;
        trNode(m.target);
      }
    }
  }) : null;

  // What a template placeholder may take: n a b a number (with , and .), h a hex number, o q an offset or nothing, else any text
  function trPh(k) {
    if (k === 'n' || k === 'a' || k === 'b') return '([0-9][0-9,.]*)';
    if (k === 'h') return '((?:0x)?[0-9A-Fa-f]+)';
    if (k === 'o' || k === 'q') return '(\\S*)';
    return '(.+?)';
  }

  function compileTemplates(sec) {
    if (I18N.re[sec]) return I18N.re[sec];
    var map = trMap(sec) || {};
    var out = [];
    for (var i = 0; i < TR_TEMPLATES.length; i++) {
      var key = TR_TEMPLATES[i];
      if (!map[key]) continue;
      var names = [];
      var src = key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{(\w+)\\?\}/g, function (m, k) { names.push(k); return trPh(k); });
      out.push({ key: key, names: names, re: new RegExp('^' + src + '$') });
    }
    I18N.re[sec] = out;
    return out;
  }

  function syncLangButton() {
    document.documentElement.setAttribute('lang', I18N.lang);
    var b = document.getElementById('lang-toggle');
    if (!b) return;
    var halves = b.querySelectorAll('.lang-half');
    for (var i = 0; i < halves.length; i++) {
      var on = halves[i].getAttribute('data-lang') === I18N.lang;
      halves[i].classList.toggle('on', on);
    }
    b.setAttribute('aria-pressed', I18N.lang === 'en' ? 'true' : 'false');
    datFit();  // the headers are the other language's now
    engRelang();
  }

  // First visit: the browser's first language decides (ko... = Korean, else English); a choice made with the button stays
  function firstLang() {
    try {
      var saved = localStorage.getItem('eud-dict-lang');
      if (saved === 'ko' || saved === 'en') return saved;
    } catch (e) {}
    var langs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || ''];
    return String(langs[0] || '').toLowerCase().indexOf('ko') === 0 ? 'ko' : 'en';
  }

  function setLang(lang, save) {
    if (save) {
      try { localStorage.setItem('eud-dict-lang', lang); } catch (e) {}
    }
    if (lang === 'ko') {
      I18N.lang = 'ko';
      if (trObserver) trObserver.disconnect();
      untrNode(document.body);
      if (state.rows.length) renderFilterState();
      syncLangButton();
      return;
    }
    var go = function () {
      I18N.lang = 'en';
      syncLangButton();
      if (state.rows.length) renderFilterState();
      trNode(document.body);
      if (trObserver) trObserver.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: TR_ATTRS });
    };
    if (I18N.en) { go(); return; }
    if (I18N.loading) return;
    I18N.loading = true;
    fetch('./en.json')
      .then(function (res) { return res.ok ? res.json() : {}; })
      .catch(function () { return {}; })
      .then(function (data) {
        I18N.loading = false;
        I18N.en = data || {};
        I18N.maps = {};
        I18N.re = {};
        if (I18N.want === 'en') go();
      });
  }

  function initLang() {
    var b = document.getElementById('lang-toggle');
    if (b) {
      b.addEventListener('click', function () {
        I18N.want = I18N.lang === 'en' || (I18N.loading && I18N.want === 'en') ? 'ko' : 'en';
        setLang(I18N.want, true);
      });
    }
    I18N.want = firstLang();
    syncLangButton();
    if (I18N.want === 'en') setLang('en', false);
  }

  /* v3.17 player colors window: one common modal over the screen the reader is on (closing returns there). Three groups
     from dict.json colors (color_text.txt + colors/*.tsv): numbers 0~21, the default color table (16 slots x 8 shades,
     palette numbers, minimap number), the 256-color palette of a tileset (indices that differ between tilesets outlined,
     a cell shows its number and its color in all eight tilesets). Swatches are data colors (inline); the frame uses the
     page variables. */
  var CLR = { tab: 'numbers', tileset: 'badlands', pick: -1 };

  function clrHex(v) {
    return ('0' + Number(v).toString(16).toUpperCase()).slice(-2);
  }

  function clrSwatch(rgb, cls) {
    return '<span class="clr-sw' + (cls ? ' ' + cls : '') + '" style="background:#' + clrHex(rgb[0]) + clrHex(rgb[1]) + clrHex(rgb[2]) + '"></span>';
  }

  function clrRgb(rgb) {
    return '<span class="mono">' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + '</span>';
  }

  function clrNotes(id) {
    var notes = ((state.data.colors.text.notes || {})[id]) || [];
    return notes.length ? '<div class="trg-card clr-notes">' + notes.map(function (n) { return '<p class="trg-p">' + chkText(n) + '</p>'; }).join('') + '</div>' : '';
  }

  function clrHead(id) {
    return ((state.data.colors.text.heads || {})[id] || []).map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('');
  }

  function clrBody() {
    var c = state.data.colors;
    var pal = c.palettes[CLR.tileset] || c.palettes[c.tilesets[0]];
    var base = c.palettes.badlands;
    if (CLR.tab === 'numbers') {
      return '<table class="trg-layout-table clr-table"><thead><tr>' + clrHead('numbers') + '</tr></thead><tbody>' +
        c.numbers.map(function (n) {
          return '<tr><td class="mono">' + n[0] + '</td><td>' + clrSwatch(n.slice(1)) + '</td><td>' + clrRgb(n.slice(1)) + '</td></tr>';
        }).join('') + '</tbody></table>' + clrNotes('numbers');
    }
    if (CLR.tab === 'slots') {
      return '<table class="trg-layout-table clr-table"><thead><tr>' + clrHead('slots') + '</tr></thead><tbody>' +
        c.slots.map(function (s) {
          return '<tr><td class="mono">' + s[0] + '</td><td class="clr-shades">' +
            s[1].map(function (ix, k) { return clrSwatch(base[ix], k === 0 ? 'clr-sw-first' : ''); }).join('') + clrSwatch(base[s[2]], 'clr-sw-mini') +
            '</td><td class="mono clr-ix">' + s[1].join(' ') + ' · ' + s[2] + '</td></tr>';
        }).join('') + '</tbody></table>' + clrNotes('slots');
    }
    var cells = '';
    for (var i = 0; i < 256; i++) {
      var diff = c.differing.indexOf(i) !== -1;
      cells += '<button type="button" class="clr-cell' + (diff ? ' clr-diff' : '') + (CLR.pick === i ? ' clr-on' : '') + '" data-clr-pick="' + i + '" aria-label="' + i + '"' +
        ' style="background:#' + clrHex(pal[i][0]) + clrHex(pal[i][1]) + clrHex(pal[i][2]) + '"></button>';
    }
    var info = '';
    if (CLR.pick >= 0) {
      info = '<div class="trg-card clr-pick"><div class="clr-pick-head mono">' + CLR.pick + ' · 0x' + clrHex(CLR.pick) + ' · ' + clrRgb(pal[CLR.pick]).replace(/<[^>]+>/g, '') + '</div>' +
        c.tilesets.map(function (t) {
          return '<div class="clr-pick-row">' + clrSwatch(c.palettes[t][CLR.pick]) + '<span class="mono">' + esc(t) + '</span>' + clrRgb(c.palettes[t][CLR.pick]) + '</div>';
        }).join('') + '</div>';
    }
    return '<div class="clr-grid">' + cells + '</div>' + info + clrNotes('palette');
  }

  function clrToolbar() {
    var c = state.data.colors;
    var tabs = '<div class="segmented trg-seg clr-tabs" role="group">' + c.text.tabs.map(function (t) {
      var on = CLR.tab === t[0];
      return '<button type="button" class="segmented-btn' + (on ? ' active' : '') + '" data-clr-tab="' + esc(t[0]) + '" aria-pressed="' + on + '">' + esc(t[1]) + '</button>';
    }).join('') + '</div>';
    if (CLR.tab !== 'palette') return tabs;
    return tabs + '<div class="segmented clr-sets" role="group">' + c.tilesets.map(function (t) {
      var on = CLR.tileset === t;
      return '<button type="button" class="segmented-btn' + (on ? ' active' : '') + '" data-clr-set="' + esc(t) + '" aria-pressed="' + on + '">' + esc(t) + '</button>';
    }).join('') + '</div>';
  }

  function clrRedraw() {
    if (!els.commonModalToolbar || els.commonModal.hidden) return;
    els.commonModalToolbar.innerHTML = clrToolbar();
    els.commonModalBody.innerHTML = clrBody();
  }

  function openColorsModal(tab, opener) {
    if (!state.data || !state.data.colors) return;
    CLR.tab = tab || 'numbers';
    CLR.pick = -1;
    openModal({ title: state.data.colors.text.title, toolbar: clrToolbar(), body: clrBody(), size: 'lg', tall: true, opener: opener });
    els.commonModalDialog.classList.add('clr-modal');
  }

  // The link that opens it (CHK COLR / CRGB detail, dictionary rows 0x581D76 / 0x581DD6); the text comes from color_text.txt
  function clrLink(where, cls) {
    var c = state.data && state.data.colors;
    // v3.24: 0x58F442 (the players' color numbers) opens the numbers
    var label = c && c.text.opens[where];
    if (!label) return '';
    var tab = where.indexOf('eud:') === 0 && where !== 'eud:0x58F442' ? 'slots' : 'numbers';
    return '<button type="button" class="' + cls + '" data-open-colors="' + tab + '">' + esc(label) + '</button>';
  }

  function initColors() {
    document.addEventListener('click', function (e) {
      var dl = e.target.closest('[data-dl-open], [data-dl-lang], [data-dl-all], [data-dl-go]');
      if (dl) {
        if (dl.hasAttribute('data-dl-open')) {
          dlOpen(dl);
        } else if (state.dlPick && dl.hasAttribute('data-dl-lang')) {
          var lg = dl.getAttribute('data-dl-lang');
          var other = lg === 'ko' ? 'en' : 'ko';
          if (!state.dlPick.langs[lg] || state.dlPick.langs[other]) state.dlPick.langs[lg] = !state.dlPick.langs[lg];  // the last one stays
          state.dlPick.failed = false;
          dlPaint();
        } else if (state.dlPick && dl.hasAttribute('data-dl-all')) {
          state.dlPick.files = state.dlPick.files.length === dlJsonFiles().length ? [] : dlJsonFiles();
          state.dlPick.failed = false;
          dlPaint();
        } else if (state.dlPick && dl.hasAttribute('data-dl-go')) {
          dlGo();
        }
        return;
      }
      var topic = e.target.closest('[data-open-topic]');
      if (topic) {
        e.preventDefault();
        dwinGo('topic:' + topic.getAttribute('data-open-topic'), function () { openTopicModal(topic.getAttribute('data-open-topic'), topic); });
        return;
      }
      var open = e.target.closest('[data-open-colors]');
      if (open) {
        e.preventDefault();
        dwinGo('colors', function () { openColorsModal(open.getAttribute('data-open-colors'), open); });
        return;
      }
      if (!e.target.closest('#common-modal')) return;
      var tab = e.target.closest('[data-clr-tab]');
      var set = e.target.closest('[data-clr-set]');
      var pick = e.target.closest('[data-clr-pick]');
      if (tab) CLR.tab = tab.getAttribute('data-clr-tab');
      else if (set) CLR.tileset = set.getAttribute('data-clr-set');
      else if (pick) CLR.pick = parseInt(pick.getAttribute('data-clr-pick'), 10);
      else return;
      clrRedraw();
    });
  }


  /* v3.18 topics (topic_text.txt in dict.json triggers.topics): a title link on each detail the topic is at (Triggers
     condition / action detail: bottom of the argument card; dictionary row / CHK section: next to the player color link),
     a common modal with the lines, an optional table and the tips; closing returns to the same place. */
  /* v3.25 the key table window (key_text.txt; the dictionary row 0x596A18): its notes, one filter over the key names and
     offsets, a table of offset · key · address · EPD · mask (address, EPD and mask copy on click). The key names are the
     file's own: Korean, or its English column on the English screen (not the en/ tables). */
  function keysLink(where, cls) {
    var k = state.data && state.data.keys;
    var label = k && k.text.opens[where];
    return label ? '<button type="button" class="' + cls + '" data-open-keys="' + esc(where) + '">' + esc(label) + '</button>' : '';
  }

  function keysMask(m) {
    return '0x' + ('00000000' + m.toString(16).toUpperCase()).slice(-8);
  }

  function keysRows(q) {
    var en = I18N.lang === 'en';
    var tokens = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    return state.data.keys.keys.filter(function (k) {
      var h = iscHex2(k[0]);
      var hay = [k[1], k[2], h, '0x' + h, '+0x' + h].join('\n').toLowerCase();
      return tokens.every(function (t) { return hay.indexOf(t) !== -1; });
    }).map(function (k) {
      var addr = fmtHex(k[3]);
      return '<tr data-key-off="' + k[0] + '"><td class="mono">+0x' + iscHex2(k[0]) + '</td><td class="keys-name" data-tr-skip>' + esc(en ? k[2] : k[1]) + '</td>' +
        '<td class="mono"><button type="button" class="copy-inline" data-copy="' + addr + '">' + addr + '</button></td>' +
        '<td class="mono"><button type="button" class="copy-inline" data-copy="' + k[4] + '">EPD ' + k[4] + '</button></td>' +
        '<td class="mono"><button type="button" class="copy-inline" data-copy="' + keysMask(k[5]) + '">' + keysMask(k[5]) + '</button></td></tr>';
    }).join('');
  }

  function openKeysModal(opener) {
    var k = state.data && state.data.keys;
    if (!k) return;
    var body = '<div class="trg-card topic-lines">' + k.text.notes.map(function (n) { return '<p class="trg-p">' + esc(n) + '</p>'; }).join('') + '</div>' +
      '<input type="search" class="btnsets-filter keys-filter" placeholder="검색" aria-label="' + esc(k.text.title) + '" autocomplete="off" spellcheck="false">' +
      '<div class="topic-table-wrap"><table class="trg-layout-table topic-table keys-table"><thead><tr>' +
      k.text.head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + keysRows('') + '</tbody></table></div>';
    openModal({ title: k.text.title, body: body, size: 'md', opener: opener });
    els.commonModalDialog.classList.add('keys-modal');
    var f = els.commonModalBody.querySelector('.keys-filter');
    f.addEventListener('input', function () {
      els.commonModalBody.querySelector('.keys-table tbody').innerHTML = keysRows(f.value);
    });
  }

  function keysInit() {
    document.addEventListener('click', function (e) {
      var open = e.target.closest('[data-open-keys]');
      if (open) dwinGo('keys', function () { openKeysModal(open); });
    });
  }

  function topicList() {
    var t = state.data && state.data.triggers;
    return (t && t.topics) || [];
  }

  function topicLinks(where) {
    var hit = topicList().filter(function (t) { return t.at.indexOf(where) !== -1; });
    if (!hit.length) return '';
    return '<div class="topic-links" data-tr-sec="topics">' + hit.map(function (t) {
      return '<button type="button" class="trg-val-link topic-link" data-open-topic="' + esc(t.id) + '">' + esc(t.title) + '</button>';
    }).join('') + '</div>';
  }

  // a topic text: English from en/topics.txt first (the window's own table), an address as a link
  function topicText(t) {
    return esc(tr(t, null, 'topics')).replace(/0x[0-9A-Fa-f]{6,8}\b/g, function (hex) { return trgAddr(hex); });
  }

  function openTopicModal(id, opener) {
    var t = topicList().filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    var body = '<div class="trg-card topic-lines">' + t.lines.map(function (l) { return '<p class="trg-p">' + topicText(l) + '</p>'; }).join('') + '</div>';
    if (t.head && t.head.length) {
      body += '<div class="topic-table-wrap"><table class="trg-layout-table topic-table"><thead><tr>' +
        t.head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        t.rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + topicText(c) + '</td>'; }).join('') + '</tr>'; }).join('') +
        '</tbody></table></div>';
    }
    if (t.tips && t.tips.length) {
      body += '<div class="trg-card topic-tips">' + t.tips.map(function (l) { return '<p class="trg-p">' + topicText(l) + '</p>'; }).join('') + '</div>';
    }
    openModal({ title: t.title, body: body, size: 'md', opener: opener });
    els.commonModalDialog.classList.add('topic-modal');
    els.commonModalDialog.setAttribute('data-tr-sec', 'topics');  // the window's text from en/topics.txt first
  }

  /* v3.24 전체 검색: one window over every section from the data already read (dict.json · en.json). The entries of the
     sections are indexed once per language when the window first opens; a query runs 120ms after the last key. In a
     section: a name equals the query > starts with it > holds it > its text holds it (a number token: the item's own
     number); the dictionary keeps its own search and order (address · EPD · name · body). The first five of each section,
     then '{n}건 더' (that section with the same filter). */
  var GS_SECS = ['dict', 'triggers', 'dat', 'chk', 'tbl', 'iscript', 'ai'];
  var GS_TOP = 5;
  var GS_HINT = '주소 · 이름 · 낱말 검색';  // the input's hint (a text of its own for the English table)
  var GS = { index: {}, timer: 0, q: '', res: null, shown: [], active: -1 };

  function gsSub(t, cls) {
    return t ? '<span class="' + cls + '">' + esc(t) + '</span>' : '';
  }

  function gsRuleLabel(r, sec) {
    var text = I18N.lang === 'en' ? trText(r[1], sec) : r[1];
    return '<span class="gs-tag">' + esc(r[0]) + '</span>' + esc(String(text).replace(/`/g, ''));
  }

  function gsIndex() {
    var lang = I18N.lang === 'en' ? 'en' : 'ko';
    if (GS.index[lang]) return GS.index[lang];
    var t0 = performance.now();
    var out = [];
    var chars = 0;
    function uniq(list) {
      return list.filter(function (x, k) { return list.indexOf(x) === k; });
    }
    function add(sec, names, texts, num, label, go, trSec) {
      var nm = names.filter(Boolean).map(String);
      var tx = texts.filter(Boolean).map(String);
      if (lang === 'en') {  // the English screen finds the English text too
        nm = uniq(nm.concat(nm.map(function (x) { return trText(x, trSec); })));
        tx = uniq(tx.concat(tx.map(function (x) { return trText(x, trSec); })));
      }
      var low = nm.map(function (x) { return x.toLowerCase(); });
      var hay = low.concat(tx.map(function (x) { return x.toLowerCase(); })).join('\n');
      chars += hay.length;
      out.push({ sec: sec, names: low, hay: hay, num: num, label: label, go: go });
    }
    var t = trgData() || {};
    ['cond', 'act'].forEach(function (kind) {
      (t[kind] || []).forEach(function (op) {
        add('triggers', [op.name, op.ko], [op.does, op.caution], op.code,
          '<span class="gs-tag">' + TRG_KIND_LABEL[kind] + '</span>' + esc(op.name) + gsSub(op.ko, 'gs-sub'),
          { sec: 'triggers', mode: kind, sel: op._key, view: -1 }, 'triggers');
      });
    });
    topicList().forEach(function (tp) {
      add('triggers', [tp.title], [].concat(tp.lines || [], tp.tips || [], tp.head || [], [].concat.apply([], tp.rows || [])), undefined,
        '<span class="gs-tag">주제</span><span data-tr-sec="topics">' + esc(tp.title) + '</span>', { topic: tp.id }, 'topics');
    });
    state.datTables.forEach(function (tb) {
      add('dat', [tb.id, tb.id + '.dat'], [], undefined, '<span class="mono">' + esc(tb.id) + '</span>', { sec: 'dat', table: tb.id, dat: [] }, 'dat');
      tb.cols.forEach(function (c) {
        add('dat', [c.en, c.ko, c.name], [fmtHex(c.address)], undefined,
          '<span class="mono">' + esc(tb.id) + '</span> · ' + esc(c.en) + gsSub(c.ko, 'gs-sub'),
          { sec: 'dat', dat: [{ t: tb.id, i: c.first }], col: c.name }, 'dat');
      });
      for (var i = 0; i < tb.rows; i++) {
        var o = tb.id === 'orders' && Array.isArray(tb.orders) ? tb.orders[i] : null;
        add('dat', [tb.names[i]], o ? [o[1], o[2]] : [], i,
          '<span class="mono">' + esc(tb.id) + '</span> · <span class="mono">' + i + '</span> ' + esc(tb.names[i]), { sec: 'dat', dat: [{ t: tb.id, i: i }] }, 'orders');
      }
    });
    state.chkSections.forEach(function (s) {
      add('chk', [s.id.trim()], [s.desc].concat(s.fields.map(function (f) { return f.name; })), undefined,
        '<span class="mono">' + esc(s.id) + '</span>' + gsSub(s.desc, 'gs-desc'), { sec: 'chk', chk: s.id }, 'chk');
    });
    state.tblItems.forEach(function (it) {
      add('tbl', [it.enD], [it.key], it.n, '<span class="mono">' + it.n + '</span> ' + esc(it.enD), { sec: 'tbl', tbl: it.n }, 'tbl');
    });
    state.iscScripts.forEach(function (s) {
      add('iscript', [s.name], [], s.id, '<span class="mono">' + s.id + '</span> ' + esc(s.name),
        { sec: 'iscript', mode: 'scripts', isc: [{ k: 'script', s: s.id }] }, 'iscript');
    });
    state.iscOps.forEach(function (op) {
      add('iscript', [op.name], ['0x' + iscHex2(op.code)].concat(op.does), undefined, '<span class="mono">0x' + iscHex2(op.code) + '</span> ' + esc(op.name),
        { sec: 'iscript', mode: 'ops', isc: [{ k: 'op', op: op.code }] }, 'iscript');
    });
    ((state.iscData && state.iscData.rules) || []).forEach(function (r) {
      add('iscript', [], [r[0], r[1]], undefined, gsRuleLabel(r, 'iscript'), { sec: 'iscript', mode: 'rules', isc: [] }, 'iscript');
    });
    state.aiScripts.forEach(function (s) {
      add('ai', [s.code, s.name], [], undefined, '<span class="mono">' + esc(s.code) + '</span> ' + esc(s.name),
        { sec: 'ai', mode: 'scripts', ai: [{ k: 'script', i: s.idx }] }, 'ai');
    });
    state.aiOps.forEach(function (op) {
      add('ai', [op.name], op.does, op.num, '<span class="mono">' + op.num + '</span> ' + esc(op.name), { sec: 'ai', mode: 'ops', ai: [{ k: 'op', op: op.num }] }, 'ai');
    });
    ((state.aiData && state.aiData.rules) || []).forEach(function (r) {
      add('ai', [], [r[0], r[1]], undefined, gsRuleLabel(r, 'ai'), { sec: 'ai', mode: 'rules', ai: [] }, 'ai');
    });
    try {
      performance.measure('gs-index', { start: t0, detail: { lang: lang, entries: out.length, chars: chars } });
    } catch (e) {}
    GS.index[lang] = out;
    return out;
  }

  // The dictionary part: the dictionary's own search over 전체 (the default range; everything when that finds nothing)
  function gsDictRows(q) {
    var pq = parseSearchQuery(q);
    if (pq.type === 'empty') return [];
    var f = defaultFiltersForScope('all');
    var inScope = [];
    var all = [];
    for (var i = 0; i < state.rows.length; i++) {
      var r = state.rows[i];
      if (!applyQueryToRow(r, pq, null, false)) continue;
      all.push(r);
      if (matchesFiltersWith(r, f)) inScope.push(r);
    }
    return (inScope.length ? inScope : all).sort(function (a, b) { return searchRank(a, pq) - searchRank(b, pq) || compareByAddr(a, b); });
  }

  function gsHit(e, tokens) {
    for (var k = 0; k < tokens.length; k++) {
      var tok = tokens[k];
      if (/^\d+$/.test(tok)) {  // a number: the item's own number, else a name holding it (not an address in the text)
        if (e.num !== undefined ? e.num !== parseInt(tok, 10) : !e.names.some(function (x) { return x.indexOf(tok) !== -1; })) return false;
      } else if (e.hay.indexOf(tok) === -1) {
        return false;
      }
    }
    return true;
  }

  function gsRank(e, q) {
    if (e.num !== undefined && /^\d+$/.test(q)) return 1;
    var k;
    for (k = 0; k < e.names.length; k++) if (e.names[k] === q) return 1;
    for (k = 0; k < e.names.length; k++) if (e.names[k].indexOf(q) === 0) return 2;
    for (k = 0; k < e.names.length; k++) if (e.names[k].indexOf(q) !== -1) return 3;
    return 4;
  }

  function gsSearch(q) {
    var low = q.toLowerCase();
    var tokens = low.split(' ');
    var res = { dict: gsDictRows(q).map(function (r) { return { sec: 'dict', row: r }; }) };
    var idx = gsIndex();
    var hits = {};
    for (var i = 0; i < idx.length; i++) {
      if (!gsHit(idx[i], tokens)) continue;
      (hits[idx[i].sec] = hits[idx[i].sec] || []).push({ e: idx[i], r: gsRank(idx[i], low), i: i });
    }
    Object.keys(hits).forEach(function (s) {
      res[s] = hits[s].sort(function (a, b) { return a.r - b.r || a.i - b.i; }).map(function (x) { return x.e; });
    });
    return res;
  }

  function gsLabel(x) {
    if (!x.row) return x.label;
    var r = x.row;
    return '<span class="mono">' + esc(r._addr !== null ? fmtHex(r._addr) : r.id) + '</span> ' + esc(r.n) + gsSub(r.ko, 'gs-sub');
  }

  function gsRender() {
    var html = '';
    var shown = [];
    var res = GS.res;
    if (res) {
      GS_SECS.forEach(function (s) {
        var list = res[s];
        if (!list || !list.length) return;
        var rows = list.slice(0, GS_TOP).map(function (x) {
          shown.push(x);
          return '<button type="button" class="isc-row gs-row" data-gs-i="' + (shown.length - 1) + '"><span class="isc-row-name gs-main">' + gsLabel(x) +
            '</span>' + (x.go && x.go.topic ? '' : '<span class="isc-row-go">›</span>') + '</button>';
        }).join('');
        var more = list.length - GS_TOP;
        html += '<section class="gs-group" data-tr-sec="' + s + '"><div class="detail-sec-title">' + esc(getSection(s).label) + '</div>' +
          '<div class="trg-card gs-list">' + rows +
          (more > 0 ? '<button type="button" class="isc-row gs-row gs-more" data-gs-more="' + s + '">' + more.toLocaleString() + '건 더</button>' : '') +
          '</div></section>';
      });
      if (!html) html = '<p class="gs-none">결과 없음</p>';
    }
    GS.shown = shown;
    GS.active = -1;
    els.commonModalBody.innerHTML = html;
    els.commonModalBody.scrollTop = 0;
  }

  function gsRun() {
    clearTimeout(GS.timer);
    GS.timer = 0;
    var inp = els.commonModalToolbar.querySelector('.gs-input');
    if (!inp) return;
    var q = inp.value.trim().replace(/\s+/g, ' ');
    GS.q = q;
    GS.res = (q.length >= 2 || /^\d$/.test(q)) ? gsSearch(q) : null;  // two letters, or a number / address from one
    gsRender();
  }

  function gsMove(d) {
    var rows = els.commonModalBody.querySelectorAll('.gs-row');
    if (!rows.length) return;
    GS.active = Math.max(0, Math.min(rows.length - 1, GS.active + d));
    for (var k = 0; k < rows.length; k++) rows[k].classList.toggle('gs-active', k === GS.active);
    rows[GS.active].scrollIntoView({ block: 'nearest' });
  }

  function gsOpen(opener) {
    if (!state.data || !els.commonModal) return;
    if (!els.commonModal.hidden) {
      var cur = els.commonModalToolbar.querySelector('.gs-input');
      if (cur) cur.focus();
      return;
    }
    for (var k = 0; k < state.overlayStack.length; k++) if (state.overlayStack[k].type !== 'detail' && state.overlayStack[k].type !== 'sec-detail') return;  // a sheet or menu is open
    gsIndex();
    GS.q = '';
    GS.res = null;
    openModal({
      title: '전체 검색',
      toolbar: '<input type="search" class="u-modal-search gs-input" placeholder="' + esc(GS_HINT) + '" aria-label="전체 검색" autocomplete="off" spellcheck="false" enterkeyhint="search">',
      body: '', size: 'md', tall: true, opener: opener,
      onClose: function () { clearTimeout(GS.timer); GS.timer = 0; }
    });
    els.commonModalDialog.classList.add('gs-modal');
    var inp = els.commonModalToolbar.querySelector('.gs-input');
    inp.addEventListener('input', function () {
      clearTimeout(GS.timer);
      GS.timer = setTimeout(gsRun, 120);
    });
    inp.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (GS.timer) gsRun();
        gsMove(e.key === 'ArrowDown' ? 1 : -1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (GS.timer) gsRun();
        var rows = els.commonModalBody.querySelectorAll('.gs-row');
        var pick = rows[GS.active >= 0 ? GS.active : 0];
        if (pick) pick.click();
      }
    });
    inp.focus();
  }

  // The dictionary list 전체 with the query (the dictionary's 더 보기)
  function gsGoDict(q) {
    state.navType = 'all';
    state.navId = '';
    state.viewMode = 'table';
    state.cats = new Set(['game']);
    state.perms = new Set();
    state.storageOnly = false;
    state.cautionOnly = false;
    state.effectOnly = false;
    state.dynOnly = false;
    state.unverifiedOnly = false;
    state.ptrFilter = 'all';
    state.minSize = 0;
    state.syncFilter = 'all';
    state.euddbFilter = 'all';
    state.autoSortForStorage = false;
    state.autoExpandedCatsForStorage = false;
    state.sortBeforeQuery = null;
    state.query = q;
    els.searchInput.value = q;
    if (!els.detailPanel.hidden) closeOverlayDirect('detail', false);
    setSection('dict', { replaceHash: true });
    renderSidebar();
    recomputeAndRender();
    if (!state.scrollLocked) window.scrollTo(0, 0);
  }

  // '{n}건 더': the window closes, the section opens with the query in its filter (the view of its first result)
  function gsMore(s) {
    var fromSec = state.section;
    var q = GS.q;
    var list = (GS.res && GS.res[s]) || [];
    closeOverlayDirect('common', false);
    if (s === 'dict') {
      gsGoDict(q);
      if (fromSec !== 'dict') setXsecBack('dict');
      return;
    }
    var first = list.length ? list[0].go : null;
    if (s === 'triggers' && first) {
      var mode = first.topic ? 'topics' : first.mode;
      if (!state.isFull && mode === 'topics') {
        var nonTopic = list.filter(function (x) { return x.go && !x.go.topic; })[0];
        mode = nonTopic ? nonTopic.go.mode : 'layout';
      }
      if (mode !== state.trg.mode) {
        state.trg.mode = mode;
        state.trg.sel = '';
      }
    } else if (s === 'dat' && first) {
      var item = list.filter(function (x) { return x.go.dat && x.go.dat.length && !x.go.col; })[0] || list[0];
      var tid = item.go.dat && item.go.dat.length ? item.go.dat[0].t : item.go.table;
      if (tid && state.datTables.has(tid)) state.dat.table = tid;
    } else if ((s === 'iscript' || s === 'ai') && first) {
      var st = s === 'ai' ? state.ai : state.isc;
      if (first.mode !== st.mode) {
        st.mode = first.mode;
        st.stack = [];
      }
    }
    setSection(s, { query: q, replaceHash: true });
    if (fromSec !== s) setXsecBack(s);
  }

  function gsGo(x, el) {
    if (x.row) {
      trgOpenDictRow(x.row.id, el);
      return;
    }
    if (x.go.topic) {
      dwinGo('topic:' + x.go.topic, function () { openTopicModal(x.go.topic, null); });
      return;
    }
    xsecGo(x.go, el);
    if (x.go.col) datFocusCol(x.go.col);
  }

  /* v3.24 links between the dictionary and DAT: a dictionary row and the DAT column at its address (one each way) */
  function datColLinks() {
    if (state.datColLinks) return state.datColLinks;
    var byAddr = new Map();
    state.rows.forEach(function (r) {
      if (r.dat && r._addr !== null) byAddr.set(r._addr, r.id);
    });
    var toCol = new Map();
    var toRow = new Map();
    state.datTables.forEach(function (t) {
      t.cols.forEach(function (c) {
        var id = byAddr.get(c.address);
        if (!id) return;
        toCol.set(id, { t: t.id, col: c.name });
        toRow.set(t.id + ':' + c.name, id);
      });
    });
    state.datColLinks = { toCol: toCol, toRow: toRow };
    return state.datColLinks;
  }

  // The DAT item where the column starts, its line marked; no column: the table's list
  function datGotoCol(tid, colName, el) {
    var t = state.datTables.get(tid);
    if (!t) return;
    var col = colName ? t._col[colName] : null;
    var opener = (el && els.commonModal && els.commonModal.contains(el)) ? null : el;
    xsecGo(col ? { sec: 'dat', dat: [{ t: tid, i: col.first }], col: col.name } : { sec: 'dat', table: tid, dat: [] }, opener);
    if (col) datFocusCol(col.name);
  }

  // The column's dictionary row in a DAT item detail (at the end of the address line): v3.29 opens the dictionary window.
  // The text has no Korean, so the English screen changes it as an element template (Dictionary)
  function datDictLink(t, col) {
    var id = datColLinks().toRow.get(t.id + ':' + col.name);
    return id ? '<button type="button" class="trg-val-link dat-dict-link" data-open-dict="' + esc(id) + '" data-tr-tpl="Dict">Dict</button>' : '';
  }

  function datFocusCol(name) {
    var host = document.querySelector('#section-dat .dat-aside');
    var cell = host ? host.querySelector('[data-dat-col="' + name + '"]') : null;
    if (!cell) return;
    cell.parentElement.classList.add('dat-col-hit');
    cell.parentElement.scrollIntoView({ block: 'nearest' });
  }

  /* v3.26.1 DAT column values window: opened from a DAT dictionary row's 'DAT에서 보기' button, a CHK field that is a DAT column */
  function datColCanModal(t, col) {
    return Boolean(t && col && Array.isArray(col.values) && col.width > 0 && col.values.length === col.last - col.first + 1);
  }

  function datColValueHtml(col, v) {
    if (col.kind === 'link' || col.to) {
      var named = datValueName(col, v);
      if (named) return '<span class="dat-ln mono">' + v + '</span> ' + datNameHtml(named);
      var to = state.datTables.get(col.to);
      var nm = datItemName(to, v);
      return '<span class="dat-ln mono">' + v + '</span>' + (nm ? ' ' + datNameHtml(nm) : '');
    }
    if (col.isc) {
      var isc = state.iscById.get(Number(v));
      if (!isc) return esc(String(v));
      return '<span class="dat-ln mono">' + isc.id + '</span>' + (isc.name ? ' ' + datNameHtml(isc.name) : '');
    }
    if (col.tbl) {
      var str = tblItem(v);
      if (!str) return esc(String(v));
      return '<span class="dat-ln mono">' + v + '</span> ' + esc(str.enD);
    }
    return datValueHtml(col, v);
  }

  function datColValueSearch(col, v) {
    var en = I18N.lang === 'en';
    if (col.kind === 'link' || col.to) {
      var named = datValueName(col, v);
      if (named) return v + ' ' + named + (en ? ' ' + trText(named, 'dat') : '');
      var nm = datItemName(state.datTables.get(col.to), v);
      return v + (nm ? ' ' + nm : '');
    }
    if (col.isc) {
      var isc = state.iscById.get(Number(v));
      return isc ? (isc.id + (isc.name ? ' ' + isc.name : '')) : String(v);
    }
    if (col.tbl) {
      var str = tblItem(v);
      return str ? (v + ' ' + str.enD) : String(v);
    }
    if (col.kind === 'flags') return datHex(v) + ' ' + v;
    if (col.kind === 'group') {
      var whole = BigInt(v);
      var shift = 0n;
      return (col.parts || []).map(function (p) {
        var bits = BigInt(p[1] * 8);
        var part = (whole >> shift) & ((1n << bits) - 1n);
        shift += bits;
        return p[2] + (p[3] ? ' ' + p[3] : '') + ' ' + part.toString();
      }).join(' ');
    }
    if (col.type === 'Hp8') return datPlain(col, v) + ' ' + v;
    var nm2 = datValueName(col, v);
    if (nm2) return v + ' ' + nm2 + (en ? ' ' + trText(nm2, 'dat') : '');
    if (col.unit) {
      var cv = datConvert(col.unit, Number(v));
      return v + ' ' + cv + (en ? ' ' + trText(cv, 'ui') : '');
    }
    return String(v);
  }

  function datColEntries(t, col) {
    var out = [];
    for (var i = col.first; i <= col.last; i++) {
      var v = datRaw(col, i);
      if (v === null) continue;
      var name = datItemName(t, i);
      var addr = col.address + (i - col.first) * col.width;
      var hex = fmtHex(addr);
      var ep = toEpd(addr);
      var epdText = 'EPD ' + ep.epd + (ep.rem ? ' (+' + ep.rem + 'B)' : '');
      var valHtml = datColValueHtml(col, v);
      var hay = [i, name, datColValueSearch(col, v)].join('\n').toLowerCase();
      out.push({ i: i, name: name, valHtml: valHtml, hex: hex, epd: ep.epd, epdText: epdText, hay: hay });
    }
    return out;
  }

  function datColRowsHtml(entries, q) {
    var tokens = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    var rows = entries.filter(function (e) {
      return tokens.every(function (tk) { return e.hay.indexOf(tk) !== -1; });
    });
    if (!rows.length) return '';
    return rows.map(function (e) {
      return '<tr>' +
        '<td class="mono dat-col-idx">' + e.i + '</td>' +
        '<td class="dat-col-name" data-tr-skip>' + datNameHtml(e.name) + '</td>' +
        '<td class="dat-col-val" data-tr-sec="dat">' + e.valHtml + '</td>' +
        '<td class="mono dat-col-addr"><button type="button" class="copy-inline" data-copy="' + e.hex + '">' + e.hex + '</button></td>' +
        '<td class="mono dat-col-epd"><button type="button" class="copy-inline" data-copy="' + e.epd + '">' + esc(e.epdText) + '</button></td>' +
      '</tr>';
    }).join('');
  }

  function openDatColModal(tid, colName, opener) {
    var t = state.datTables.get(tid);
    var col = t && colName ? t._col[colName] : null;
    if (!datColCanModal(t, col)) {
      datGotoCol(tid, colName, opener);
      return;
    }
    var rowId = datColLinks().toRow.get(t.id + ':' + col.name);
    var row = rowId ? state.rowById.get(rowId) : null;
    var title = (row && row.n) ? row.n : (t.id + '.dat - ' + col.en);
    var ko = (row && row.ko) ? row.ko : (col.ko || '');
    var entries = datColEntries(t, col);
    var renderBody = function (q) {
      var trs = datColRowsHtml(entries, q);
      if (!trs) return '<div class="u-modal-empty">일치 없음</div>';
      return '<div class="topic-table-wrap"><table class="trg-layout-table topic-table dat-col-table">' +
        '<thead><tr><th>번호</th><th>이름</th><th>값</th><th>주소</th><th>EPD</th></tr></thead>' +
        '<tbody>' + trs + '</tbody></table></div>';
    };
    openModal({
      title: title,
      subtitleHtml: ko ? '<span class="dat-ko">' + esc(ko) + '</span>' : '',
      toolbar: '<input type="search" class="u-modal-search dat-col-filter" placeholder="번호 · 이름 · 값 검색" aria-label="' + esc(title) + '" autocomplete="off" spellcheck="false">',
      body: renderBody(''),
      footer: winFoot('dat', 'data-goto-dat="' + esc(t.id + ':' + col.name) + '"'),
      size: 'md',
      opener: opener
    });
    els.commonModalDialog.classList.add('dat-col-modal');
    var f = els.commonModalToolbar.querySelector('.dat-col-filter');
    if (f) {
      f.addEventListener('input', function () {
        els.commonModalBody.innerHTML = renderBody(f.value);
        els.commonModalBody.scrollTop = 0;
      });
    }
  }

  /* v3.34 where a link opens. An item of the open tab is the next step of its detail panel; an item of another tab opens in
     the common window over the screen; inside a window either one is the window's next step. Only a link that ends in '›'
     leaves the screen: a window's foot, a link to a whole table or view. An item link carries its item in one attribute per
     tab (ITEM_LINK); linkItem reads it as the entry xsecGo takes. */
  var ITEM_LINK = '[data-trg-row], [data-dat-go], [data-tbl-go], [data-isc-go], [data-ai-go]';

  function linkItem(el) {
    var go = el.getAttribute('data-trg-row');
    if (go) return { sec: 'dict', row: go };
    go = el.getAttribute('data-dat-go');
    if (go) return { sec: 'dat', dat: [datParseGo(go)] };
    go = el.getAttribute('data-tbl-go');
    if (go) return { sec: 'tbl', tbl: parseInt(go, 10) };
    go = el.getAttribute('data-isc-go');
    if (go) return iscGoItem(go.split(':'));
    return aiGoItem(el.getAttribute('data-ai-go').split(':'));
  }

  function openLink(el) {
    var x = linkItem(el);
    if (els.commonModal.contains(el) || x.sec !== state.section) openItemModal(x, el);
    else panelStep(x.sec, x.sec === 'dat' ? x.dat[0] : x.sec === 'iscript' ? x.isc[x.isc.length - 1] : x.ai[x.ai.length - 1]);
  }

  // One step in a detail panel: into a linked item, or (no entry: '‹') back to the one before, as it was left
  function panelStep(secId, entry) {
    var st = secId === 'dat' ? state.dat : secId === 'iscript' ? state.isc : state.ai;
    var pane = state.sectionPanes[secId].body;
    if (entry) {
      var top = st.stack[st.stack.length - 1];
      top.y = pane.querySelector('.trg-aside-body').scrollTop;
      top.more = st.more;
      st.stack.push(entry);
    } else {
      st.stack.pop();
    }
    var now = st.stack[st.stack.length - 1];
    st.more = Boolean(now.more);
    panelDraw(secId, now.y || 0);
  }

  // The panel drawn again, read to y
  function panelDraw(secId, y) {
    secRefreshPanel(secId);
    state.sectionPanes[secId].body.querySelector('.trg-aside-body').scrollTop = y;
  }

  // An item as its tab's detail panel shows it: its key in the window's line, where it is from, title, the lines under it, body
  function itemView(x) {
    if (x.sec === 'triggers') {
      var op = state.trgOps.get(x.sel);
      return op && { key: op._key, from: 'Triggers', title: op.name, sub: trgHeadSub(op), body: function () { return trgDetailBody(op); } };
    }
    if (x.sec === 'dat') {
      var d = x.dat[0];
      var t = state.datTables.get(d.t);
      return { key: 'dat:' + d.t + ':' + d.i, from: d.t, title: datItemName(t, d.i), sub: datHeadTag(d), body: function () { return datDetailBody(t, d.i); } };
    }
    if (x.sec === 'chk') {
      var s = chkSection(x.chk);
      return s && { key: 'chk:' + s.id, from: 'CHK', title: s.id, sub: chkHeadSub(s), body: function () { return chkDetailBody(s); } };
    }
    if (x.sec === 'tbl') {
      var it = tblItem(x.tbl);
      return it && { key: 'tbl:' + it.n, from: 'stat_txt', title: it.enD, sub: '<div class="trg-tag mono">stat_txt ' + it.n + ' · ' + esc(it.key) + '</div>',
        body: function () { return tblDetailBody(it); } };
    }
    var isc = x.sec === 'iscript';
    var e = isc ? x.isc[x.isc.length - 1] : x.ai[x.ai.length - 1];
    return { key: x.sec + ':' + JSON.stringify(e), from: getSection(x.sec).label,
      title: isc ? iscScreenName(e) : aiScreenName(e), sub: isc ? iscHeadSub(e) : aiHeadSub(e),
      body: function (more) { return isc ? iscBody(e, more) : aiBody(e, more); } };
  }

  // The foot of a window that shows something of a tab: the link that leaves the screen for it
  function winFoot(secId, attr) {
    return '<button type="button" class="trg-val-link dat-col-open-sec" ' + attr + '>' + esc(getSection(secId).label) + '에서 열기 ›</button>';
  }

  // A link to a whole table or view of another tab (x as xsecGo takes it); its label ends in '›'
  function xsecLink(x, cls, label) {
    return '<button type="button" class="' + cls + '" data-xsec-go="' + esc(JSON.stringify(x)) + '">' + esc(label) + '</button>';
  }

  function openItemModal(x, opener) {
    if (x.sec === 'dict') {
      openDictModal(x.row, opener);
      return;
    }
    var v = itemView(x);
    if (!v) return;
    var more = false;  // 더 보기 pressed on this screen
    dwinGo(v.key, function () {
      openModal({
        title: v.title, subtitleHtml: v.sub, body: '<div class="dict-win-body">' + v.body(more) + '</div>',
        footer: winFoot(x.sec, 'data-xsec-go="' + esc(JSON.stringify(x)) + '"'), size: 'md', opener: opener, from: v.from
      });
      els.commonModalDialog.classList.add('item-win');
      els.commonModalDialog.setAttribute('data-tr-sec', x.sec);  // the item's text from its tab's own tables
      state.winMore = function () {
        more = true;
        els.commonModalBody.innerHTML = '<div class="dict-win-body">' + v.body(more) + '</div>';
      };
    });
  }

  /* v3.29 the window's line: what is opened inside a window (another item, a topic, a table ...) is the next step of the same
     window ('‹ <the screen before>', one browser back each). state.dwin = { line: [{ key, title, y, show }] } holds the
     screens from the first to the one shown. A screen already in the line is returned to instead of added; closing the
     window ends the line. */
  function openDictModal(rowId, opener) {
    var row = state.rowById.get(rowId);
    dwinGo('row:' + rowId, function () {
      openModal({
        title: detailTitle(row),
        subtitleHtml: row._secondary ? '<span class="dat-ko">' + esc(row._secondary) + '</span>' : '',
        body: '<div class="dict-win-body">' + detailContentHtml(row, true) + '</div>',
        footer: winFoot('dict', 'data-goto-dict="' + esc(row.id) + '"'),
        size: 'md',
        opener: opener
      });
      els.commonModalDialog.classList.add('dict-win');
      els.commonModalDialog.setAttribute('data-tr-sec', 'dict');  // the row's text from the dictionary's own tables
    });
  }

  // A screen of the window: the step it already has, or the next step (openModal adds it to the line)
  function dwinGo(key, show) {
    var w = state.dwin || (state.dwin = { line: [] });
    for (var i = 0; i < w.line.length; i++) {
      if (w.line[i].key === key) {
        if (i < w.line.length - 1) history.go(i + 1 - w.line.length);
        return;
      }
    }
    w.next = { key: key, show: show };
    show();
    w.next = null;
  }

  // One step back in the window: the screen before, where it was left
  function dwinBack() {
    var w = state.dwin;
    if (state.commonModalOnClose) state.commonModalOnClose();  // what the screen left would do on closing
    w.line.pop();
    var prev = w.line[w.line.length - 1];
    prev.show();
    els.commonModalBody.scrollTop = prev.y || 0;
  }

  // Leave the window for a section: the modal closes with all its steps first (through history when it has entries)
  function dwinLeave(go) {
    closeCommonModal();
    if (els.commonModal.hidden) go();
    else window.addEventListener('popstate', function () { go(); }, { once: true });
  }

  /* v3.26.1 cross-section back button: shown at the top-left of the arrived section after an in-page link */
  function setXsecBack(secId) {
    state.xsecBackSec = secId || '';
    if (els.dictXsecBack) els.dictXsecBack.hidden = state.xsecBackSec !== 'dict';
    var panes = state.sectionPanes || {};
    for (var id in panes) {
      if (!Object.prototype.hasOwnProperty.call(panes, id)) continue;
      var on = state.xsecBackSec === id;
      if (panes[id].xsecBack) panes[id].xsecBack.hidden = !on;
      panes[id].pane.classList.toggle('has-xsec-back', on);
    }
    updateStickyOffsets();
  }

  function gsInit() {
    if (els.gsToggle) {
      els.gsToggle.addEventListener('click', function () { gsOpen(els.gsToggle); });
    }
    els.commonModalBody.addEventListener('click', function (e) {
      if (!els.commonModalDialog.classList.contains('gs-modal')) return;
      var row = e.target.closest('[data-gs-i]');
      if (row) {
        var x = GS.shown[parseInt(row.getAttribute('data-gs-i'), 10)];
        if (x) gsGo(x, row);
        return;
      }
      var more = e.target.closest('[data-gs-more]');
      if (more) gsMore(more.getAttribute('data-gs-more'));
    });
    document.addEventListener('click', function (e) {
      var xback = e.target.closest('[data-xsec-back]');
      if (xback) {
        setXsecBack('');
        history.back();
        return;
      }
      var openDict = e.target.closest('[data-open-dict]');
      if (openDict) {
        openDictModal(openDict.getAttribute('data-open-dict'), openDict);
        return;
      }
      var openDat = e.target.closest('[data-open-dat-col]');
      if (openDat) {
        var dp = openDat.getAttribute('data-open-dat-col').split(':');
        dwinGo('datcol:' + dp[0] + ':' + dp[1], function () { openDatColModal(dp[0], dp[1], openDat); });
        return;
      }
      var toDat = e.target.closest('[data-goto-dat]');
      if (toDat) {
        var p = toDat.getAttribute('data-goto-dat').split(':');
        if (state.dwin) dwinLeave(function () { datGotoCol(p[0], p[1], null); });
        else datGotoCol(p[0], p[1], toDat);
        return;
      }
      // a window's foot, a whole table or view: leaves the screen
      var toSec = e.target.closest('[data-xsec-go]');
      if (toSec) {
        var x = JSON.parse(toSec.getAttribute('data-xsec-go'));
        if (state.dwin) dwinLeave(function () { xsecGo(x, null); });
        else xsecGo(x, toSec);
        return;
      }
      var hard = e.target.closest('[data-dat-hard]');
      if (hard) {
        openHardcodedModal(hard.getAttribute('data-dat-hard').split(':'), hard);
        return;
      }
      // the dictionary window's foot: that row in the EUD Dictionary section
      var toDict = e.target.closest('[data-goto-dict]');
      if (toDict) dwinLeave(function () { trgOpenDictRow(toDict.getAttribute('data-goto-dict'), null); });
    });
  }

  // A text drawn from pieces ('명령 62 · 인자 1B · 유닛'): each Korean word in its own span, so the English screen can change
  // the words one by one; the Korean screen reads the same
  function trSplit(text) {
    return esc(text).replace(/[가-힣][가-힣 ]*[가-힣]|[가-힣]/g, function (w) { return '<span>' + w + '</span>'; });
  }

  // A word of an op tag ('명령 0x03 · 인자 1B'): its English is the tag's own (singular) word from en/tags.txt
  function trTagWord(w) {
    return '<span data-tr-sec="tags">' + w + '</span>';
  }

  function isMobileLayout() {
    return window.innerWidth <= MOBILE_MAX_W;
  }

  function isSidebarPinned() {
    return window.innerWidth >= SIDEBAR_MIN_W;
  }

  var DETAIL_DEFAULT_W = 440;
  var DETAIL_MIN_W = 360;
  var DETAIL_MAX_W = 720;
  var DETAIL_LIST_MIN_W = 480;
  var DETAIL_RESIZER_HTML = '<div class="detail-resizer" role="separator" aria-orientation="vertical" aria-label="상세 패널 폭 조절"></div>';

  function getDetailWidth() {
    var v = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--detail-w'), 10);
    return Number.isFinite(v) ? v : DETAIL_DEFAULT_W;
  }

  function isDetailOverlay() {
    if (isMobileLayout()) return true;
    var sideW = (isSidebarPinned() && !document.body.classList.contains('sidebar-collapsed')) ? 224 : 0;
    return (window.innerWidth - sideW - getDetailWidth()) < DETAIL_LIST_MIN_W;
  }

  function syncSectionDetailOverlay() {
    var panes = state.sectionPanes || {};
    var wide = !isMobileLayout();
    var dw = getDetailWidth();
    var sidePinned = isSidebarPinned() && !document.body.classList.contains('sidebar-collapsed');
    for (var id in panes) {
      if (!Object.prototype.hasOwnProperty.call(panes, id)) continue;
      var pane = panes[id].pane;
      var split = panes[id].body ? panes[id].body.querySelector('.trg-split') : null;
      if (!split) continue;
      if (!wide || !split.classList.contains('has-detail')) {
        split.classList.remove('trg-detail-overlay');
        continue;
      }
      var sideW = (pane.classList.contains('has-side') && sidePinned) ? 224 : 0;
      split.classList.toggle('trg-detail-overlay', (window.innerWidth - sideW - dw) < DETAIL_LIST_MIN_W);
    }
  }

  function parseHexVal(val) {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    var s = String(val).trim().replace(/^0x/i, '').replace(/h$/i, '');
    if (!s || !/^[0-9a-f]+$/i.test(s)) return null;
    var n = parseInt(s, 16);
    return Number.isFinite(n) ? n : null;
  }

  function parseOffsetVal(val) {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    var s = String(val).trim();
    if (/^\+?0x[0-9a-f]+$/i.test(s)) return parseInt(s.replace(/^\+/, ''), 16);
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    return null;
  }

  function fmtHex(n, pad) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '';
    var p = pad || 6;
    return '0x' + n.toString(16).toUpperCase().padStart(p, '0');
  }

  function fmtOffset(o, pad) {
    if (o === null || o === undefined || !Number.isFinite(o)) return '';
    var p = pad || 2;
    return '+0x' + o.toString(16).toUpperCase().padStart(p, '0');
  }

  function toEpd(addr) {
    var rem = ((addr % 4) + 4) % 4;
    var epd = (addr - rem - DEATHS_BASE) / 4;
    return { epd: epd, rem: rem };
  }

  function fromEpd(epd) {
    return DEATHS_BASE + epd * 4;
  }

  function fmtSizeCompact(row) {
    var s = row.s || row.tot || 0;
    var c = row.c || 1;
    if (state.navType === 'struct' && row.sg === state.navId) {
      var stMeta = state.structMap.get(state.navId);
      if (stMeta && stMeta.items > 1 && c === stMeta.items) {
        return s.toLocaleString() + 'B';
      }
    }
    if (c > 1) return s + 'B×' + c.toLocaleString();
    return s.toLocaleString() + 'B';
  }

  function fmtSizeDetailed(row) {
    var s = row.s || row.tot || 0;
    var c = row.c || 1;
    var st = row.st || 0;
    if (c > 1) {
      if (row.spanBytes && row.spanEnd) {
        var pureTot = row.tot || s * c;
        var spanEndNum = parseHexVal(row.spanEnd);
        var spanRange = (row._hex && spanEndNum !== null) ? (', ' + row._hex + '..' + fmtHex(spanEndNum)) : '';
        return s.toLocaleString() + 'B × ' + c.toLocaleString() + '개 (순수 ' +
          pureTot.toLocaleString() + 'B · 4B 정렬 틈 포함 ' +
          row.spanBytes.toLocaleString() + 'B' + spanRange + ')';
      }
      if (st > 0 && st !== s) {
        return s.toLocaleString() + 'B × ' + c.toLocaleString() + '개 (간격 ' + st.toLocaleString() + 'B)';
      }
      var tot = row.tot || s * c;
      return s.toLocaleString() + 'B × ' + c.toLocaleString() + '개 (총 ' + tot.toLocaleString() + 'B)';
    }
    return s.toLocaleString() + 'B';
  }

  function fmtStrideCompact(struct) {
    var st = struct.stride || 0;
    return st.toLocaleString() + 'B×' + (struct.items || 1).toLocaleString();
  }

  function fmtMinSize(n) {
    if (n >= 1024) return (n / 1024) + 'KB+';
    return n + 'B+';
  }

  function derivePerm(row) {
    if (row.permUi && PERM_META[row.permUi]) return row.permUi;
    if (row.perm && PERM_META[row.perm]) return row.perm;
    var k = row.k || 'unknown';
    var r = row.r || '';
    var w = row.w || '';
    if (k === 'legacy-unsupported' || !r) return 'N/A';
    if (r === 'r' && w === 'w') return 'VAR';
    if (r === 'r' && w === '0') return 'FIX';
    if (row.probe && row.probe.cls === 'crash-write') return 'RO!';
    if (r === 'R' && (w === '0' || w === 'w')) return 'RO';
    if (r === 'R' && w === '?') return 'RW*';
    if (row.unionGuard) return 'RW*';
    return 'RW';
  }

  function renderPermBadge(perm) {
    var p = (perm && PERM_META[perm]) ? perm : 'N/A';
    var meta = PERM_META[p];
    return '<span class="badge badge-perm ' + meta.cls + '" title="' + esc(meta.tip) + '">' + esc(p) + '</span>';
  }

  function renderVBadge(v, inTable) {
    if (!v) return '<span class="badge badge-none" title="SC:R 실기 확인 미기록">-</span>';
    var strong = v.indexOf('e') !== -1;
    var parts = [];
    if (v.indexOf('r') !== -1) parts.push('Read');
    if (v.indexOf('w') !== -1) parts.push('Write');
    if (v.indexOf('e') !== -1) parts.push('Effect');
    var tip = 'SC:R 실기 확인: ' + parts.join(' · ');
    if (strong) {
      return '<span class="badge badge-v badge-v-strong" title="' + esc(tip) + '">' + esc(v) + '</span>';
    }
    if (inTable) {
      return '<span class="badge badge-v-quiet" title="' + esc(tip) + '">' + esc(v) + '</span>';
    }
    return '<span class="badge badge-v" title="' + esc(tip) + '">' + esc(v) + '</span>';
  }

  function renderLBadge(l) {
    if (l === 'local') return '<span class="badge badge-l-local">로컬</span>';
    return '';
  }

  function renderPtrPill(ptr) {
    if (!ptr || ptr.kind === 'exec') return '';
    if (ptr.kind === 'object') {
      var label = ptr.target ? ('→' + ptr.target) : '→객체';
      return '<span class="ptr-pill ptr-obj" title="객체 포인터 (' + esc(ptr.target || '') + ')">' + esc(label) + '</span>';
    }
    if (ptr.kind === 'data') {
      if (ptr.dyn) {
        return '<span class="ptr-pill ptr-dyn" title="동적 힙 포인터 (실행마다 주소 변동)' + (ptr.target ? ' · ' + esc(ptr.target) : '') + '">ptr·동적</span>';
      }
      return '<span class="ptr-pill ptr-data" title="데이터 포인터' + (ptr.target ? ' (' + esc(ptr.target) + ')' : '') + '">ptr</span>';
    }
    return '';
  }

  function renderDiffPill(euddbSrc) {
    if (euddbSrc === 'scr-only') {
      return '<span class="diff-pill diff-scr-only" title="기존 EUDDB에 없으며 SC:R 지원표에만 있음">EUDDB 없음</span>';
    }
    if (euddbSrc === 'upgraded') {
      return '<span class="diff-pill diff-upgraded" title="기존 EUDDB에서 Unsupported였으나 SC:R에서 작동">EUDDB 교정</span>';
    }
    if (euddbSrc === 'euddb-only') {
      return '<span class="diff-pill diff-euddb-only" title="기존 EUDDB 전용 · SC:R에서 미지원">SC:R 미지원</span>';
    }
    return '';
  }

  function renderNonEnginePill(nonEngine) {
    if (!nonEngine) return '';
    return '<span class="non-engine-pill">더미</span>';
  }

  var WARN_LABEL = { bug: 'SC:R 버그', clobber: '쓰기 금지', align: '포인터 정렬' };

  function warnLabel(warn) {
    return WARN_LABEL[warn && warn.type] || WARN_LABEL.align;
  }

  function renderWarnPill(warn) {
    if (!warn || !warn.msg) return '';
    if (warn.type === 'bug' || warn.type === 'clobber') {
      return '<span class="warn-pill warn-pill-bug" title="' + esc(warn.msg) + '">' + esc(warnLabel(warn)) + '</span>';
    }
    return '<span class="warn-pill warn-pill-align" title="' + esc(warn.msg) + '">포인터 정렬</span>';
  }

  function renderWarnCallout(warn) {
    if (!warn || !warn.msg) return '';
    var isBug = warn.type === 'bug' || warn.type === 'clobber';
    var cls = isBug ? 'warn-callout warn-callout-bug' : 'warn-callout warn-callout-align';
    var heading = warn.type === 'bug' ? 'SC:R 버그'
      : (warn.type === 'clobber' ? '쓰면 값 파괴' : '4B 공용체 포인터 정렬 주의');
    return (
      '<div class="' + cls + '" role="alert">' +
        '<div class="warn-callout-head">' +
          '<svg class="warn-callout-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
            '<path d="M8 1.75L14.5 13.25H1.5L8 1.75Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' +
            '<path d="M8 6V9.25M8 11.4V11.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
          '</svg>' +
          '<span>' + esc(heading) + '</span>' +
        '</div>' +
        '<p class="warn-callout-msg">' + esc(warn.msg) + '</p>' +
      '</div>'
    );
  }

  function describeV(v) {
    if (!v) return '확인 기록 없음';
    var parts = [];
    if (v.indexOf('r') !== -1) parts.push('읽기 확인 (r)');
    if (v.indexOf('w') !== -1) parts.push('쓰기 확인 (w)');
    if (v.indexOf('e') !== -1) parts.push('게임 효과 확인 (e)');
    return parts.join(' · ') || v;
  }

  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.hidden = true;
    }, 1700);
  }

  // v3.23: a copy button says 복사됨 for 1.2 seconds
  function copyFrom(el) {
    copyText(el.getAttribute('data-copy'));
    if (el.__copyTimer) clearTimeout(el.__copyTimer);
    else el.__copyHtml = el.innerHTML;
    el.textContent = '복사됨';
    el.__copyTimer = setTimeout(function () { el.innerHTML = el.__copyHtml; el.__copyTimer = null; }, 1200);
  }

  function copyText(text) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast('복사됨: ' + text);
      }).catch(function () {
        fallbackCopy(text);
      });
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast('복사됨: ' + text);
    } catch (e) {
      showToast('복사 실패');
    }
    document.body.removeChild(ta);
  }

  /* Sticky Offsets, Body Scroll Lock & Overlay History Stack */
  function updateStickyOffsets() {
    var backH = (els.dictXsecBack && !els.dictXsecBack.hidden) ? els.dictXsecBack.offsetHeight : 0;
    var panes = state.sectionPanes || {};
    var mobSec = isMobileLayout();
    for (var sid in panes) {
      if (!Object.prototype.hasOwnProperty.call(panes, sid)) continue;
      var sRefs = panes[sid];
      if (!sRefs || !sRefs.pane || !sRefs.bar) continue;
      if (mobSec && !sRefs.pane.hidden) {
        var topHSec = (sRefs.bar.offsetHeight || 0) + (sRefs.scopeBar ? sRefs.scopeBar.offsetHeight : 0);
        if (topHSec > 0) sRefs.pane.style.setProperty('--sec-top-h', topHSec + 'px');
        else sRefs.pane.style.removeProperty('--sec-top-h');
      } else {
        sRefs.pane.style.removeProperty('--sec-top-h');
      }
    }
    if (mobSec) {
      // header row (50px) + sticky search row (56px) + scope bar (36px)
      var srH = (els.searchRow && els.searchRow.offsetHeight) || 56;
      var scH = (els.mobileScopeBar && els.mobileScopeBar.offsetHeight) || 36;
      var mTop = ((els.topbar && els.topbar.offsetHeight) || 50) + srH + scH;
      document.documentElement.style.setProperty('--sticky-context-top', mTop + 'px');
      document.documentElement.style.setProperty('--sticky-back-top', mTop + 'px');
      document.documentElement.style.setProperty('--sticky-thead-top', (mTop + backH) + 'px');
      return;
    }
    var topH = (els.topbar && els.topbar.offsetHeight) || 44;
    var ctrlH = (els.controlsBar && els.controlsBar.offsetHeight) || 0;
    var ctxH = (els.contextBar && !els.contextBar.hidden) ? els.contextBar.offsetHeight : 0;
    document.documentElement.style.setProperty('--sticky-context-top', (topH + ctrlH) + 'px');
    document.documentElement.style.setProperty('--sticky-back-top', (topH + ctrlH + ctxH) + 'px');
    document.documentElement.style.setProperty('--sticky-thead-top', (topH + ctrlH + ctxH + backH) + 'px');
  }

  function syncScrollTopBtn() {
    var show = !state.scrollLocked && (datBox() ? datBox().scrollTop : window.scrollY) > 800;
    if (els.scrollTopBtn) els.scrollTopBtn.hidden = !show;
    if (els.mobileScrollTopBtn) els.mobileScrollTopBtn.hidden = !show;
    var panes = state.sectionPanes || {};
    for (var sid in panes) {
      if (Object.prototype.hasOwnProperty.call(panes, sid) && panes[sid].topBtn) {
        panes[sid].topBtn.hidden = !show;
      }
    }
  }

  function syncBodyScrollLock() {
    if (document.body.classList.contains('detail-resizing')) return;
    var mobileDetailOpen = ((state.section === 'dict' && !els.detailPanel.hidden) ||
      (state.section !== 'dict' && state.section !== 'tbl' && secHasDetail(state.section))) && isMobileLayout();
    var needsLock =
      !els.filterModal.hidden ||
      Boolean(els.commonModal && !els.commonModal.hidden) ||
      Boolean(els.scopeSheet && !els.scopeSheet.hidden) ||
      Boolean(els.sectionSheet && !els.sectionSheet.hidden) ||
      Boolean(els.datSheet && !els.datSheet.hidden) ||
      (!els.legendPopover.hidden && isMobileLayout()) ||
      isSidebarOpen() ||
      mobileDetailOpen;

    if (needsLock && !state.scrollLocked) {
      state.savedScrollY = window.scrollY || window.pageYOffset || 0;
      document.body.classList.add('scroll-locked');
      document.body.style.top = (-state.savedScrollY) + 'px';
      state.scrollLocked = true;
    } else if (!needsLock && state.scrollLocked) {
      document.body.classList.remove('scroll-locked');
      document.body.style.top = '';
      state.scrollLocked = false;
      window.scrollTo(0, state.savedScrollY);
    }
    syncScrollTopBtn();
  }

  function syncLayoutClasses() {
    var overlay = isDetailOverlay();
    var dictOpen = state.section === 'dict' && !els.detailPanel.hidden;
    var splitOpen = dictOpen && !overlay;
    var commonOpen = Boolean(els.commonModal && !els.commonModal.hidden);
    var sideW = (isSidebarPinned() && !document.body.classList.contains('sidebar-collapsed')) ? 224 : 0;
    var listW = window.innerWidth - sideW - (splitOpen ? getDetailWidth() : 0);
    document.body.classList.toggle('detail-split-open', splitOpen);
    document.body.classList.toggle('detail-overlay', dictOpen && overlay && !isMobileLayout());
    document.body.classList.toggle('has-common-modal', commonOpen);
    document.body.classList.toggle('list-compact', splitOpen && listW < 720);
    if (dictOpen) {
      // Keep list visible and interactive on PC overlay; suppress backdrop under common modal
      els.detailBackdrop.hidden = !(overlay && isMobileLayout() && !commonOpen);
    } else {
      els.detailBackdrop.hidden = true;
    }
    if (els.legendBackdrop) {
      els.legendBackdrop.hidden = els.legendPopover.hidden || !isMobileLayout();
    }
    syncSectionDetailOverlay();
    syncBodyScrollLock();
  }

  function getNavHash() {
    if (state.navType === 'struct') return 's-' + state.navId + (state.viewMode === 'bytemap' ? ':map' : '');
    if (state.navType === 'dat') return 'd-' + state.navId;
    if (state.navType === 'group') return 'g-' + state.navId;
    return '';
  }

  function pushOverlayEntry(type, opener, hashValue) {
    if (state.overlayStack.length > 0 && state.overlayStack[state.overlayStack.length - 1].type === type) {
      if (hashValue) {
        try {
          history.replaceState({ eudOverlay: type, depth: state.overlayStack.length }, '', '#' + hashValue);
        } catch (e) {}
      }
      return;
    }
    var entry = { type: type, opener: opener || document.activeElement, pushed: false };
    state.overlayStack.push(entry);
    var depth = state.overlayStack.length;
    var targetUrl = hashValue
      ? ('#' + hashValue)
      : (window.location.pathname + window.location.search + window.location.hash);
    try {
      history.pushState({ eudOverlay: type, depth: depth }, '', targetUrl);
      entry.pushed = true;
    } catch (e) {
      if (hashValue) window.location.hash = '#' + hashValue;
    }
  }

  function restoreFocus(opener) {
    if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
      try { opener.focus({ preventScroll: true }); } catch (e) { try { opener.focus(); } catch (_) {} }
    }
  }

  function closeOverlayDirect(type, restoreOpener) {
    var opener = null;
    var closedEntry = null;
    for (var i = state.overlayStack.length - 1; i >= 0; i--) {
      if (state.overlayStack[i].type === type) {
        closedEntry = state.overlayStack[i];
        opener = closedEntry.opener;
        state.overlayStack.splice(i, 1);
        break;
      }
    }
    var closedRowId = '';
    var closedSecId = '';
    var closedSecKey = '';
    if (type === 'filter') {
      els.filterModal.hidden = true;
      state.modalDraft = null;
    } else if (type === 'common') {
      if (els.commonModal) els.commonModal.hidden = true;
      state.modalSteps = [];
      state.dwin = null;
      if (typeof state.commonModalOnClose === 'function') {
        var cb = state.commonModalOnClose;
        state.commonModalOnClose = null;
        try { cb(); } catch (e) {}
      }
    } else if (type === 'scope') {
      if (els.scopeSheet) els.scopeSheet.hidden = true;
    } else if (type === 'section') {
      if (els.sectionSheet) els.sectionSheet.hidden = true;
    } else if (type === 'datsheet') {
      if (els.datSheet) els.datSheet.hidden = true;
    } else if (type === 'legend') {
      els.legendPopover.hidden = true;
      positionLegendPopover();
      els.legendToggle.setAttribute('aria-expanded', 'false');
    } else if (type === 'sidebar') {
      els.sidebar.classList.remove('open');
      var sPanes = state.sectionPanes || {};
      for (var sKey in sPanes) {
        if (Object.prototype.hasOwnProperty.call(sPanes, sKey) && sPanes[sKey].sideEl) {
          sPanes[sKey].sideEl.classList.remove('open');
        }
      }
      els.sidebarBackdrop.hidden = true;
      els.sidebarToggle.setAttribute('aria-expanded', 'false');
    } else if (type === 'detail') {
      closedRowId = state.selectedId || '';
      state.selectedId = null;
      state.focusedId = null;
      state.detailJumpCount = 0;
      els.detailPanel.hidden = true;
      syncRowSelectionUI();
    } else if (type === 'sec-detail') {
      closedSecId = (closedEntry && closedEntry.sec) || (state.section !== 'dict' ? state.section : '');
      if (closedSecId) {
        closedSecKey = secSelectedKey(closedSecId);
        secClearDetail(closedSecId);
      }
    }
    syncLayoutClasses();
    if (type === 'detail' && closedRowId && restoreOpener !== false && state.section === 'dict') {
      ensureRowRenderedAndScroll(closedRowId, 'nearest');
    }
    if (type === 'sec-detail' && closedSecId && closedSecKey !== '' && restoreOpener !== false && state.section === closedSecId) {
      secEnsureRowVisible(closedSecId, closedSecKey);
    }
    if (restoreOpener !== false) restoreFocus(opener);
  }

  function requestCloseOverlay(type) {
    var top = state.overlayStack.length > 0 ? state.overlayStack[state.overlayStack.length - 1] : null;
    // A cross-section detail that owns its section entry closes in place (the entry stays the section's)
    if (top && top.type === type && top.xsec) {
      var xsecId = (type === 'sec-detail' && top.sec) ? top.sec : state.section;
      closeOverlayDirect(type, true);
      replaceUrlHash(secNavHash(xsecId));
      return;
    }
    // v3.23: a detail reached from another section closes in place (the section the link came from stays behind)
    if (top && top.type === 'detail' && type === 'detail' && top.fromOther) {
      closeOverlayDirect('detail', true);
      replaceUrlHash(getNavHash());
      return;
    }
    if (top && top.type === 'sec-detail' && type === 'sec-detail' && top.fromOther) {
      var foSec = top.sec || state.section;
      closeOverlayDirect('sec-detail', true);
      replaceUrlHash(secNavHash(foSec));
      return;
    }
    // v3.23: a common modal with stepped screens (‹ back) goes back past all of its steps
    if (top && top.type === 'common' && type === 'common' && top.pushed && state.modalSteps && state.modalSteps.length) {
      var mSteps = 1 + state.modalSteps.length;
      state.modalSteps = [];
      history.go(-mSteps);
      return;
    }
    if (top && top.type === type && top.pushed) {
      if (type === 'detail' && state.detailJumpCount > 0) {
        var steps = 1 + state.detailJumpCount;
        state.detailJumpCount = 0;
        history.go(-steps);
        return;
      }
      history.back();
      return;
    }
    closeOverlayDirect(type, true);
    if (type === 'detail') {
      replaceUrlHash(getNavHash());
    } else if (type === 'sec-detail') {
      replaceUrlHash(secNavHash(state.section));
    }
  }

  function setUrlHash(hashValue) {
    var desired = hashValue ? '#' + hashValue : '';
    if (window.location.hash === desired) return;
    try {
      if (desired) history.pushState({ depth: 0 }, '', desired);
      else history.pushState({ depth: 0 }, '', window.location.pathname + window.location.search);
    } catch (e) {
      window.location.hash = desired;
    }
  }

  function replaceUrlHash(hashValue) {
    var desired = hashValue ? '#' + hashValue : '';
    try {
      var st = { depth: state.overlayStack.length };
      if (desired) history.replaceState(st, '', desired);
      else history.replaceState(st, '', window.location.pathname + window.location.search);
    } catch (e) {
      window.location.hash = desired;
    }
  }

  /* Theme & Desktop Sidebar Collapse */
  // Light unless the visitor chose dark (the head script writes data-theme from the saved choice, light by default)
  function getEffectiveTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function syncThemeButton() {
    var cur = getEffectiveTheme();
    els.themeLabel.textContent = cur === 'dark' ? '라이트' : '다크';
    els.themeToggle.setAttribute('aria-label', cur === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
    if (els.themeIconMoon) els.themeIconMoon.toggleAttribute('hidden', cur === 'dark');
    if (els.themeIconSun) els.themeIconSun.toggleAttribute('hidden', cur !== 'dark');
  }

  function toggleTheme() {
    var next = getEffectiveTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('eud-dict-theme', next); } catch (e) {}
    syncThemeButton();
  }

  function setDesktopSidebarCollapsed(collapsed) {
    document.documentElement.classList.remove('sidebar-collapsed-init');
    document.body.classList.toggle('sidebar-collapsed', collapsed);
    if (els.desktopSidebarToggle) {
      els.desktopSidebarToggle.setAttribute('aria-expanded', String(!collapsed));
    }
    try { localStorage.setItem('eud-dict-sidebar-collapsed', collapsed ? '1' : '0'); } catch (e) {}
    syncLayoutClasses();
    updateStickyOffsets();
    if (state.navType === 'struct' && state.viewMode === 'bytemap') {
      requestAnimationFrame(renderByteMap);
    }
  }

  function applyEditionMode() {
    var full = Boolean(state.data && state.data.edition === 'full');
    state.isFull = full;
    document.body.classList.toggle('edition-full', full);
    document.body.classList.toggle('edition-public', !full);
    if (els.editionBadge) els.editionBadge.hidden = !full;
    if (els.featEffectOnly) els.featEffectOnly.hidden = !full;
    if (els.featDynOnly) els.featDynOnly.hidden = !full;
    if (els.featUnverifiedOnly) els.featUnverifiedOnly.hidden = !full;
    if (els.modalEuddbDetails) els.modalEuddbDetails.hidden = !full;
    applyLegendNotes();
    if (!full) {
      state.effectOnly = false;
      state.dynOnly = false;
      state.unverifiedOnly = false;
      state.euddbFilter = 'all';
      if (state.sortKey === 'v') {
        state.sortKey = 'addr';
        state.sortDir = 'asc';
      }
    }
  }

  // Extra legend lines shipped only in the full edition's dict.json (legendNotes: { perm: text })
  function applyLegendNotes() {
    var notes = (state.data && state.data.legendNotes && typeof state.data.legendNotes === 'object') ? state.data.legendNotes : {};
    var dds = document.querySelectorAll('[data-perm-legend]');
    for (var i = 0; i < dds.length; i++) {
      var dd = dds[i];
      var old = dd.querySelector('.legend-extra');
      if (old) old.parentNode.removeChild(old);
      var txt = notes[dd.getAttribute('data-perm-legend')];
      if (typeof txt === 'string' && txt) {
        var sp = document.createElement('span');
        sp.className = 'legend-extra';
        sp.textContent = txt;
        dd.appendChild(sp);
      }
    }
  }

  /* Data Normalization */
  function preprocessData(data) {
    state.data = data;
    state.isFull = Boolean(data && data.edition === 'full');
    preprocessDat(data.dat);
    preprocessTriggers(data.triggers);
    preprocessTbl(data.tbl);
    preprocessChk(data.chk);
    preprocessIscript(data.iscript);
    preprocessAi(data.ai);
    state.groupMap.clear();
    state.structMap.clear();
    state.structLowerMap.clear();
    state.datMap.clear();
    state.rowById.clear();

    var groups = Array.isArray(data.groups) ? data.groups : [];
    for (var i = 0; i < groups.length; i++) {
      state.groupMap.set(groups[i].id, groups[i].name);
    }

    var structs = Array.isArray(data.structs) ? data.structs : [];
    for (var j = 0; j < structs.length; j++) {
      var st = structs[j];
      st._base = parseHexVal(st.base);
      state.structMap.set(st.id, st);
      state.structLowerMap.set(st.id.toLowerCase(), st);
    }

    var dats = Array.isArray(data.dats) ? data.dats : [];
    state.datList = dats;
    for (var di = 0; di < dats.length; di++) {
      state.datMap.set(dats[di].id, dats[di]);
    }

    state.fnWhitelistMap.clear();
    var rawWl = data.fnWhitelist && typeof data.fnWhitelist === 'object' ? data.fnWhitelist : {};
    var normWlList = function (arr, kind) {
      if (!Array.isArray(arr)) return [];
      var out = [];
      for (var wi = 0; wi < arr.length; wi++) {
        var num = parseHexVal(arr[wi]);
        if (num === null) continue;
        var hex = fmtHex(num);
        out.push(hex);
        state.fnWhitelistMap.set(num, { kind: kind, hex: hex });
      }
      return out;
    };
    state.fnWhitelist = {
      buttonFuncs: normWlList(rawWl.buttonFuncs, 'button'),
      unitInfoFuncs: normWlList(rawWl.unitInfoFuncs, 'unitinfo')
    };
    // Function usage (fnInfo): button functions live in the button modal, unit-info functions in their own modal
    var rawFi = data.fnInfo && typeof data.fnInfo === 'object' ? data.fnInfo : {};
    state.fnList = (Array.isArray(rawFi.button) ? rawFi.button : []).map(function (f) {
      var names = Array.isArray(f.names) ? f.names : [];
      var nameText = names.map(function (p) { return p[0]; }).join('\n').toLowerCase();
      var addr = parseHexVal(f.a);
      return {
        hex: fmtHex(addr),
        addr: addr,
        use: f.use === 'cond' ? 'cond' : 'act',
        count: f.count || 0,
        names: names,
        code: state.isFull ? (f.code || '') : '',
        _search: fmtHex(addr).toLowerCase() + '\n' + nameText
      };
    });
    state.fnByAddr = new Map();
    for (var fi2 = 0; fi2 < state.fnList.length; fi2++) state.fnByAddr.set(state.fnList[fi2].addr, state.fnList[fi2]);
    state.unitInfoFns = (Array.isArray(rawFi.unitInfo) ? rawFi.unitInfo : []).map(function (f) {
      var addr = parseHexVal(f.a);
      // Unit names come from the one unit table (triggers.values.unit); unused units keep their number
      var units = (Array.isArray(f.units) ? f.units : []).map(function (uid) {
        return [uid, state.unitNames.get(uid) || ''];
      });
      return {
        hex: fmtHex(addr),
        addr: addr,
        use: f.use === 'display' ? 'display' : 'check',
        units: units,
        code: state.isFull ? (f.code || '') : ''
      };
    });

    var rawBs = Array.isArray(data.buttonSets) ? data.buttonSets : [];
    state.buttonSets = rawBs.map(function (bs, idx) {
      var start = parseHexVal(bs.a);
      var end = parseHexVal(bs.end);
      var hexStart = start !== null ? fmtHex(start) : '';
      var hexEnd = end !== null ? fmtHex(end) : '';
      var owners = Array.isArray(bs.owners) ? bs.owners.filter(Boolean) : [];
      var ownerShort = bs.ownerShort || owners[0] || '';
      var icons = bs.icons || '';
      var unitIds = Array.isArray(bs.unitIds) ? bs.unitIds : [];
      // Text search looks at names only (owner units / cards, icons); addresses match by range, unit IDs and #index whole
      var searchStr = [ownerShort, owners.join(' '), icons].join('\n').toLowerCase();
      var wholeTokens = new Set(['#' + (idx + 1)]);
      for (var ui = 0; ui < unitIds.length; ui++) wholeTokens.add(String(unitIds[ui]));

      return {
        id: bs.id || ('btn-' + idx),
        _idx: idx + 1,
        _start: start,
        _end: end !== null ? end : (start !== null ? start + (bs.size || 0) : null),
        _hexStart: hexStart,
        _hexEnd: hexEnd,
        count: bs.count || 0,
        size: bs.size || 0,
        firstPosBit0Write: Boolean(bs.firstPosBit0Write),
        ownerType: bs.ownerType || '',
        unitIds: unitIds,
        owners: owners,
        ownerShort: ownerShort,
        icons: icons,
        buttons: Array.isArray(bs.buttons) ? bs.buttons.map(function (b) {
          return {
            pos: b.pos || 0,
            name: b.name || '',
            icon: b.icon || 0,
            cond: parseHexVal(b.cond),
            act: parseHexVal(b.act),
            condVar: b.condVar || 0,
            actVar: b.actVar || 0,
            enaStr: b.enaStr || 0,
            reqStr: b.reqStr || 0
          };
        }) : [],
        _search: searchStr,
        _whole: wholeTokens,
        r: bs.r !== undefined ? bs.r : 'R',
        w: bs.w !== undefined ? bs.w : '?',
        perm: bs.perm || 'RW*',
        v: state.isFull ? (bs.v !== undefined ? bs.v : (bs.V !== undefined ? bs.V : '')) : ''
      };
    });
    // Function address -> every button that uses it (set order, button order)
    state.fnUses = new Map();
    state.buttonSetById = new Map();
    for (var bsi = 0; bsi < state.buttonSets.length; bsi++) {
      var bsItem = state.buttonSets[bsi];
      state.buttonSetById.set(bsItem.id, bsItem);
      for (var bti = 0; bti < bsItem.buttons.length; bti++) {
        var btn = bsItem.buttons[bti];
        var slots = [btn.cond, btn.act];
        for (var sl = 0; sl < slots.length; sl++) {
          if (slots[sl] === null) continue;
          if (!state.fnUses.has(slots[sl])) state.fnUses.set(slots[sl], []);
          state.fnUses.get(slots[sl]).push({ bs: bsItem, btn: btn });
        }
      }
    }

    var rawRows = Array.isArray(data.rows) ? data.rows : [];
    state.rows = rawRows.map(function (row, idx) {
      var addrNum = parseHexVal(row.a);
      var offNum = parseOffsetVal(row.o);
      var natOff = parseOffsetVal(row.nativeOffset);
      var aka = Array.isArray(row.aka) ? row.aka.filter(Boolean) : [];
      var vals = Array.isArray(row.vals) ? row.vals : [];
      var n = row.n || '';
      var ko = row.ko || '';
      var primary = n || ko || '';
      var secondary = (n && ko && n !== ko) ? ko : '';
      var r = row.r || '';
      var w = row.w || '';
      var v = state.isFull ? (row.v || '') : '';
      var l = row.l === 'local' ? 'local' : '';
      var lk = state.isFull ? (row.lk || '') : '';
      var ln = state.isFull ? (row.ln || '') : '';
      var lp = Boolean(state.isFull && row.lp);
      var lsv = (state.isFull && row.lsv && typeof row.lsv === 'object') ? row.lsv : null;
      var g = row.g || '';
      var sg = row.sg || '';
      var dat = row.dat || '';
      var euddbSrc = state.isFull ? (row.euddbSrc || (row.k === 'legacy-unsupported' ? 'euddb-only' : 'both')) : '';
      var euddbType = state.isFull ? (row.euddbType || '') : '';
      var k = row.k || 'unknown';
      var tot = Number(row.tot) || 0;
      var s = Number(row.s) || 0;
      var c = Number(row.c) || 1;
      var stride = Number(row.st) || 0;
      var sortSize = tot > 0 ? tot : (c > 1 && (stride === 0 || stride === s) ? s * c : s);

      var valTexts = [];
      for (var vi = 0; vi < vals.length; vi++) {
        var item = vals[vi];
        if (Array.isArray(item)) {
          valTexts.push(String(item[0] !== undefined ? item[0] : ''), String(item[1] !== undefined ? item[1] : ''));
        } else if (item && typeof item === 'object') {
          valTexts.push(String(item.value !== undefined ? item.value : (item.val || '')), String(item.desc || item.label || item.meaning || ''));
        }
      }

      var hexStr = addrNum !== null ? fmtHex(addrNum) : '';
      var offHex = offNum !== null ? fmtOffset(offNum) : '';
      var groupName = state.groupMap.get(g) || '';
      var datMeta = dat ? state.datMap.get(dat) : null;
      var rawProbe = (row.probe && typeof row.probe === 'object') ? row.probe : null;
      var probe = state.isFull ? rawProbe : null;
      var probeMeta = probe && probe.cls ? probeMetaFor(probe, derivePerm(row)) : null;
      var ptr = (row.ptr && typeof row.ptr === 'object') ? row.ptr : null;

      var initVal = row.init || (rawProbe && rawProbe.init) || '';
      var cleanZero = Boolean(row.cleanZero || (rawProbe && rawProbe.cls === 'clean-zero'));
      var unionGuard = Boolean(row.unionGuard);
      var perm = derivePerm(row);
      var permRank = (PERM_META[perm] && PERM_META[perm].rank) || 0;

      var ptrKeywords = '';
      if (ptr) {
        ptrKeywords = [
          'ptr', '포인터', ptr.kind || '', ptr.target || '',
          ptr.target ? ('→' + ptr.target) : '',
          ptr.kind === 'object' ? '객체 포인터' : '데이터 포인터',
          ptr.dyn ? '동적 힙' : ''
        ].join(' ');
      }

      var nonEngine = Boolean(row.nonEngine);
      var warn = (row.warn && typeof row.warn === 'object' && row.warn.msg) ? row.warn : null;
      var spanEnd = row.spanEnd || '';
      var spanBytes = Number(row.spanBytes) || 0;
      var tech = state.isFull ? (row.tech || '') : '';
      var detail = (row.detail && typeof row.detail === 'object') ? row.detail : null;
      var internal = (state.isFull && row.internal && typeof row.internal === 'object') ? row.internal : null;

      var detailTexts = [];
      if (detail) {
        if (detail.summary) detailTexts.push(detail.summary);
        if (Array.isArray(detail.behavior)) detailTexts.push(detail.behavior.join(' '));
        if (Array.isArray(detail.caveats)) detailTexts.push(detail.caveats.join(' '));
        if (Array.isArray(detail.uses)) detailTexts.push(detail.uses.join(' '));
        if (detail.table && Array.isArray(detail.table.rows)) {
          for (var dti = 0; dti < detail.table.rows.length; dti++) {
            var dtr = detail.table.rows[dti];
            if (Array.isArray(dtr)) detailTexts.push(dtr.join(' '));
          }
        }
      }

      // Exact 4-way mutually exclusive category partition
      var cat;
      if (k === 'unsupported' || k === 'legacy-unsupported' || perm === 'N/A') cat = 'unsupported';
      else if (k === 'undefined') cat = 'undefined';
      else if (nonEngine || perm === 'VAR' || perm === 'DMY' || perm === 'FIX' || r === 'r') cat = 'non-engine';
      else cat = 'game';

      var searchParts = [
        row.id || '', row.a || '', hexStr, offHex, perm, initVal,
        n, ko, aka.join(' '), state.isFull ? (row.scrlang || '') : '',
        sg, sg && offHex ? (sg + offHex) : '',
        dat, datMeta ? datMeta.ko : '',
        g, groupName,
        KIND_LABEL[k] || '',
        CAT_LABEL[cat] || '',
        warn ? ((warn.type === 'bug' ? 'SC:R 버그 ' : warnLabel(warn) + ' ') + warn.msg) : '',
        row.note || '', row.info || '', row.accessNote || '', ln,
        detailTexts.join(' '),
        tech,
        state.isFull ? (EUDDB_LABEL[euddbSrc] || '') : '',
        state.isFull ? euddbType : '',
        ptrKeywords,
        probe ? (probe.note || '') : '',
        probeMeta ? probeMeta.label : '',
        (cleanZero && perm !== 'DMY') ? '변수 저장용 clean-zero' : '',
        valTexts.join(' ')
      ];

      var vRank = (!state.isFull || !v) ? 0 : (v === 'rwe' ? 5 : (v === 'rw' ? 4 : (v.indexOf('e') !== -1 ? 3 : (v.length === 2 ? 3 : 2))));

      var obj = {
        id: row.id || ('row-' + idx),
        a: row.a || '',
        s: s,
        c: c,
        st: stride,
        tot: tot,
        spanEnd: spanEnd,
        spanBytes: spanBytes,
        g: g,
        sg: sg,
        dat: dat,
        euddbSrc: euddbSrc,
        o: row.o,
        n: n,
        ko: ko,
        aka: aka,
        k: k,
        r: r,
        w: w,
        perm: perm,
        v: v,
        l: l,
        lk: lk,
        ln: ln,
        lp: lp,
        lsv: lsv,
        init: initVal,
        cleanZero: cleanZero,
        unionGuard: unionGuard,
        note: row.note || '',
        tech: tech,
        detail: detail,
        internal: internal,
        info: row.info || '',
        vals: vals,
        accessNote: row.accessNote || '',
        euddbType: euddbType,
        scrlang: state.isFull ? (row.scrlang || '') : '',
        maps: state.isFull ? (Number(row.maps) || 0) : 0,
        nativeOnly: Boolean(row.nativeOnly),
        nativeOffset: row.nativeOffset,
        nonEngine: nonEngine,
        warn: warn,
        probe: probe,
        ptr: ptr,

        _idx: idx,
        _cat: cat,
        _addr: addrNum,
        _hex: hexStr,
        _offset: offNum,
        _nativeOffset: natOff,
        _sortSize: sortSize,
        _permRank: permRank,
        _vRank: vRank,
        _primary: primary,
        _secondary: secondary,
        _groupName: groupName,
        _search: searchParts.join('\n').toLowerCase()
      };

      state.rowById.set(obj.id, obj);
      return obj;
    });
  }

  /* Smart Query Parser */
  function parseSearchQuery(raw) {
    var q = (raw || '').trim();
    if (!q) return { type: 'empty', raw: '' };

    var mStruct = /^([a-zA-Z]+)\s*\+\s*(?:0x)?([0-9a-fA-F]+)h?$/.exec(q);
    if (mStruct) {
      var st = state.structLowerMap.get(mStruct[1].toLowerCase());
      if (st) {
        var off = parseInt(mStruct[2], 16);
        var addr = st._base !== null ? st._base + off : null;
        return { type: 'struct-offset', raw: q, struct: st, offset: off, addr: addr };
      }
    }

    var mOff = /^\+\s*(?:0x)?([0-9a-fA-F]{1,5})h?$/.exec(q);
    if (mOff) {
      return { type: 'bare-offset', raw: q, offset: parseInt(mOff[1], 16) };
    }

    var mEpdHex = /^epd\s*\(\s*(?:0x([0-9a-fA-F]{1,8})|([0-9a-fA-F]{5,8})h)\s*\)$/i.exec(q);
    if (mEpdHex) {
      return { type: 'address', raw: q, addr: parseInt(mEpdHex[1] || mEpdHex[2], 16), source: 'epd-addr' };
    }

    var mEpdBareHex = /^epd\s*\(\s*([0-9a-fA-F]{6,8})\s*\)$/i.exec(q);
    if (mEpdBareHex && /[a-fA-F]/.test(mEpdBareHex[1])) {
      var bhAddr = parseInt(mEpdBareHex[1], 16);
      if (bhAddr >= 0x100000 && bhAddr <= 0x20000000) {
        return { type: 'address', raw: q, addr: bhAddr, source: 'epd-addr' };
      }
    }

    var mEpdNum = /^epd\s*(?:\(\s*([+-]?\d+)\s*\)|[\s:]+([+-]?\d+))$/i.exec(q);
    if (mEpdNum) {
      var rawNum = parseInt(mEpdNum[1] || mEpdNum[2], 10);
      if (Number.isFinite(rawNum)) {
        var epdVal = rawNum > 0x80000000 ? (rawNum | 0) : rawNum;
        var calcAddr = fromEpd(epdVal);
        if (calcAddr >= 0 && calcAddr <= 0xFFFFFFFF) {
          return { type: 'address', raw: q, addr: calcAddr, fromEpd: epdVal, source: 'epd' };
        }
      }
    }

    var mNegEpd = /^(-\d{1,9})$/.exec(q);
    if (mNegEpd) {
      var negEpd = parseInt(mNegEpd[1], 10);
      var negAddr = fromEpd(negEpd);
      if (negAddr >= 0 && negAddr <= 0xFFFFFFFF) {
        return { type: 'address', raw: q, addr: negAddr, fromEpd: negEpd, source: 'epd' };
      }
    }

    var mHex = /^(?:0x([0-9a-fA-F]{1,8})|([0-9a-fA-F]{1,8})h)$/i.exec(q);
    if (mHex) {
      var hx = parseInt(mHex[1] || mHex[2], 16);
      if (hx >= 0x100000) return { type: 'address', raw: q, addr: hx, source: 'hex' };
      return { type: 'hex-small', raw: q, val: hx };
    }

    if (/^\d{7,10}$/.test(q)) {
      var dec = parseInt(q, 10);
      if (dec >= 0x100000 && dec <= 0x7FFFFFFF) {
        return { type: 'address', raw: q, addr: dec, source: 'dec' };
      }
    }

    if (/^[0-9a-fA-F]{6,8}$/.test(q) && /[0-9]/.test(q)) {
      var bare = parseInt(q, 16);
      if (bare >= 0x100000 && bare <= 0x20000000) {
        return { type: 'address', raw: q, addr: bare, source: 'hex' };
      }
    }

    var tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    // v3.23: a bare decimal number (up to 6 digits) also searches the EPD numbers
    if (/^\d{1,6}$/.test(q)) return { type: 'text', raw: q, tokens: tokens, epd: parseInt(q, 10) };
    return { type: 'text', raw: q, tokens: tokens };
  }

  // v3.23 search relevance: 1 address / EPD, 2 a name equals the query, 3 a name starts with it, 4 a name holds it, 5 the rest
  function searchRank(row, pq) {
    if (pq.type === 'address' || pq.type === 'struct-offset' || pq.type === 'bare-offset') return 1;
    if (pq.epd !== undefined && row._addr !== null && matchRowAddress(row, fromEpd(pq.epd))) return 1;
    var q = String(pq.raw || '').toLowerCase().trim();
    var names = [row.n, row.ko].concat(row.aka || []).filter(Boolean).map(function (x) { return String(x).toLowerCase(); });
    if (names.some(function (x) { return x === q; })) return 2;
    if (names.some(function (x) { return x.indexOf(q) === 0; })) return 3;
    if (names.some(function (x) { return x.indexOf(q) !== -1; })) return 4;
    return 5;
  }

  function matchRowAddress(row, targetAddr) {
    if (row._addr === null) return null;
    var start = row._addr;
    var s = row.s || row.tot || 1;
    var c = Math.max(1, row.c || 1);
    var st = row.st || 0;

    if (c <= 1) {
      var len = Math.max(s, row.tot || 0);
      if (targetAddr >= start && targetAddr < start + len) {
        return { exact: targetAddr === start, index: null, offset: targetAddr - start };
      }
      return null;
    }

    var stride = st > 0 ? st : s;
    var end = start + (c - 1) * stride + s;
    if (targetAddr >= start && targetAddr < end) {
      var delta = targetAddr - start;
      var idx = Math.floor(delta / stride);
      var inElem = delta % stride;
      if (idx < c && inElem < s) {
        return { exact: targetAddr === start, index: idx, offset: inElem };
      }
    }
    return null;
  }

  function matchStructAddress(targetAddr) {
    var structs = state.data && state.data.structs ? state.data.structs : [];
    for (var i = 0; i < structs.length; i++) {
      var st = structs[i];
      if (st._base === null || !st.stride) continue;
      var totalLen = st.stride * Math.max(1, st.items || 1);
      if (targetAddr >= st._base && targetAddr < st._base + totalLen) {
        var delta = targetAddr - st._base;
        return { struct: st, index: Math.floor(delta / st.stride), offset: delta % st.stride };
      }
    }
    return null;
  }

  function matchButtonSetAddress(targetAddr) {
    for (var i = 0; i < state.buttonSets.length; i++) {
      var bs = state.buttonSets[i];
      if (bs._start === null || bs._end === null) continue;
      if (targetAddr >= bs._start && targetAddr < bs._end) {
        var delta = targetAddr - bs._start;
        var btnIdx = Math.floor(delta / 20);
        var btnOff = delta % 20;
        var fieldLabel = '';
        if (btnOff < 2) fieldLabel = '위치 (Position)';
        else if (btnOff < 4) fieldLabel = '아이콘 프레임 (Icon)';
        else if (btnOff < 16) fieldLabel = '조건·액션 함수 포인터 · 인자';
        else if (btnOff < 18) fieldLabel = '툴팁 문자열 (Tooltip)';
        else fieldLabel = '툴팁 보조값 (Tooltip Aux)';
        return { bs: bs, btnIdx: btnIdx, btnOff: btnOff, fieldLabel: fieldLabel };
      }
    }
    return null;
  }

  function matchButtonSetsByText(tokens) {
    if (!tokens || tokens.length === 0) return [];
    var hits = [];
    for (var i = 0; i < state.buttonSets.length; i++) {
      var bs = state.buttonSets[i];
      var ok = true;
      for (var t = 0; t < tokens.length; t++) {
        if (!bs._whole.has(tokens[t]) && bs._search.indexOf(tokens[t]) === -1) {
          ok = false;
          break;
        }
      }
      if (ok) hits.push(bs);
    }
    return hits;
  }

  /* Button sets & button / unit-info functions (row-detail modals only; the dictionary search does not look here) */
  var FN_KIND_ROW = { button: 'buttons-sets-summary', unitinfo: 'eud-5193a0' };
  var FN_USE_LABEL = { cond: '조건', act: '액션', check: '갱신 검사', display: '표시 갱신' };

  // Button modal filter, set list: an address hits the set it lies in; text compares names (no address substrings)
  function matchButtonSetsQuery(pq) {
    if (pq.type === 'address') {
      var hit = matchButtonSetAddress(pq.addr);
      return hit ? [hit.bs] : [];
    }
    if (pq.type === 'text') return matchButtonSetsByText(pq.tokens);
    return [];
  }

  // Button modal filter, function list: an address hits only its own function; text compares the address
  // text (0x4233, 4233f0) and the button names
  function matchFunctionsQuery(pq) {
    var out = [];
    var tokens = pq.type !== 'address' && pq.raw ? pq.raw.toLowerCase().split(/\s+/).filter(Boolean) : null;
    for (var i = 0; i < state.fnList.length; i++) {
      var fn = state.fnList[i];
      if (pq.type === 'address') {
        if (fn.addr === pq.addr) out.push(fn);
        continue;
      }
      if (!tokens || tokens.length === 0) continue;
      var ok = true;
      for (var t = 0; t < tokens.length; t++) {
        var tok = tokens[t].replace(/^0x/, '').replace(/h$/, '');
        if (!tok || fn._search.indexOf(tok) === -1) {
          ok = false;
          break;
        }
      }
      if (ok) out.push(fn);
    }
    return out;
  }

  // Lead names for a function: the 1-3 most used button names + '외 N'
  function fnLeadNames(fn) {
    var names = fn.names || [];
    var shown = names.slice(0, 3).map(function (p) { return p[0]; }).join(' · ');
    return names.length > 3 ? shown + ' 외 ' + (names.length - 3) : shown;
  }

  // Lead units for a unit-info function: named units first, 1-3 + '외 N' (unnamed units read '유닛 ID')
  function unitLeadNames(units) {
    var named = [];
    var unnamed = [];
    for (var i = 0; i < units.length; i++) {
      if (units[i][1]) named.push(units[i][1]);
      else unnamed.push('유닛 ' + units[i][0]);
    }
    var all = named.concat(unnamed);
    var shown = all.slice(0, 3).join(' · ');
    return all.length > 3 ? shown + ' 외 ' + (all.length - 3) : shown;
  }

  function fmtHitLabel(hit) {
    if (!hit) return '';
    if (hit.exact) return '정확 일치';
    if (hit.index !== null) {
      return hit.offset > 0 ? '[' + hit.index + ']+' + hit.offset + 'B' : '[' + hit.index + ']';
    }
    return '+' + hit.offset + 'B';
  }

  /* Orthogonal Filter Snapshots & Pure Matching */
  function snapshotFilters() {
    return {
      cats: new Set(state.cats),
      perms: new Set(state.perms),
      storageOnly: state.storageOnly,
      cautionOnly: state.cautionOnly,
      effectOnly: state.effectOnly,
      dynOnly: state.dynOnly,
      unverifiedOnly: state.unverifiedOnly,
      ptrFilter: state.ptrFilter,
      minSize: state.minSize,
      syncFilter: state.syncFilter,
      euddbFilter: state.euddbFilter
    };
  }

  function cloneFilters(f) {
    return {
      cats: new Set(f.cats),
      perms: new Set(f.perms),
      storageOnly: f.storageOnly,
      cautionOnly: Boolean(f.cautionOnly),
      effectOnly: f.effectOnly,
      dynOnly: f.dynOnly,
      unverifiedOnly: Boolean(f.unverifiedOnly),
      ptrFilter: f.ptrFilter,
      minSize: f.minSize,
      syncFilter: f.syncFilter,
      euddbFilter: f.euddbFilter
    };
  }

  function defaultFiltersForScope(navType) {
    return {
      cats: navType === 'all' ? new Set(['game']) : new Set(),
      perms: new Set(),
      storageOnly: false,
      cautionOnly: false,
      effectOnly: false,
      dynOnly: false,
      unverifiedOnly: false,
      ptrFilter: 'all',
      minSize: 0,
      syncFilter: 'all',
      euddbFilter: 'all'
    };
  }

  function hasOnlyNoExtraFilters() {
    return (
      state.perms.size === 0 &&
      !state.storageOnly &&
      !state.cautionOnly &&
      !state.effectOnly &&
      !state.dynOnly &&
      !state.unverifiedOnly &&
      state.ptrFilter === 'all' &&
      state.minSize === 0 &&
      state.syncFilter !== 'local' &&
      state.euddbFilter === 'all'
    );
  }

  function matchesScope(row) {
    if (state.navType === 'group') return row.g === state.navId;
    if (state.navType === 'struct') return row.sg === state.navId;
    if (state.navType === 'dat') return row.dat === state.navId;
    return true;
  }

  function matchesPermFilterKey(row, key) {
    if (key === 'RO') return row.perm === 'RO' || row.perm === 'RO!';
    return row.perm === key;
  }

  function isCautionRow(row) {
    return Boolean(row.warn) || row.perm === 'RO!' || Boolean(
      row.probe && (
        row.probe.cls === 'crash-write' ||
        row.probe.cls === 'quirk-clear' ||
        row.probe.cls === 'engine-live'
      )
    );
  }

  function matchesFiltersWith(row, f) {
    if (f.cats.size > 0 && !f.cats.has(row._cat)) return false;

    if (f.perms.size > 0) {
      var permOk = false;
      f.perms.forEach(function (k) {
        if (!permOk && matchesPermFilterKey(row, k)) permOk = true;
      });
      if (!permOk) return false;
    }

    if (f.storageOnly && (!row.cleanZero || row.perm === 'DMY')) return false;
    if (f.cautionOnly && !isCautionRow(row)) return false;
    if (f.effectOnly && (!state.isFull || row.v.indexOf('e') === -1)) return false;
    if (f.dynOnly && (!state.isFull || !(row.probe && row.probe.dyn))) return false;
    if (f.unverifiedOnly && !(state.isFull && row.internal && Array.isArray(row.internal.unverified) && row.internal.unverified.length > 0)) return false;

    if (f.ptrFilter !== 'all') {
      if (f.ptrFilter === 'any' && !row.ptr) return false;
      if (f.ptrFilter === 'object' && !(row.ptr && row.ptr.kind === 'object')) return false;
      if (f.ptrFilter === 'data' && !(row.ptr && row.ptr.kind === 'data')) return false;
      if (f.ptrFilter === 'dyn' && !(row.ptr && row.ptr.dyn)) return false;
    }

    if (f.minSize > 0 && row._sortSize < f.minSize) return false;
    if (f.syncFilter === 'local' && row.l !== 'local') return false;
    if (state.isFull && f.euddbFilter !== 'all' && row.euddbSrc !== f.euddbFilter) return false;

    return true;
  }

  function applyQueryToRow(row, pq, hitMeta, trackAka) {
    if (pq.type === 'empty') return true;

    if (pq.type === 'address') {
      // Button function addresses only move the tab count; unit-info function addresses tag the 0x5193A0 row
      var fnHit = state.fnWhitelistMap.get(pq.addr);
      if (fnHit && fnHit.kind === 'unitinfo' && FN_KIND_ROW.unitinfo === row.id) {
        if (hitMeta) hitMeta.set(row.id, '유닛 정보 함수 값');
        return true;
      }
      if (row.id === 'buttons-sets-summary') {
        var bsh = matchButtonSetAddress(pq.addr);
        if (bsh) {
          if (hitMeta) hitMeta.set(row.id, '셋 #' + bsh.bs._idx + ' · 버튼[' + bsh.btnIdx + ']' + fmtOffset(bsh.btnOff));
          return true;
        }
        return false;
      }
      var m = matchRowAddress(row, pq.addr);
      if (m) {
        if (hitMeta) hitMeta.set(row.id, fmtHitLabel(m));
        return true;
      }
      return false;
    }

    if (pq.type === 'struct-offset') {
      if (row.sg === pq.struct.id && row._offset !== null) {
        var fLen = Math.max(1, row.s || 1);
        if (pq.offset >= row._offset && pq.offset < row._offset + fLen) {
          var rem = pq.offset - row._offset;
          if (hitMeta) hitMeta.set(row.id, rem === 0 ? '정확 일치' : '+' + rem + 'B');
          return true;
        }
      }
      if (pq.addr !== null) {
        var am = matchRowAddress(row, pq.addr);
        if (am) {
          if (hitMeta) hitMeta.set(row.id, fmtHitLabel(am));
          return true;
        }
      }
      return false;
    }

    if (pq.type === 'bare-offset') {
      if (row._offset !== null) {
        var bLen = Math.max(1, row.s || 1);
        if (pq.offset >= row._offset && pq.offset < row._offset + bLen) {
          var bRem = pq.offset - row._offset;
          if (hitMeta) hitMeta.set(row.id, bRem === 0 ? '오프셋 일치' : '+' + bRem + 'B');
          return true;
        }
      }
      return false;
    }

    if (pq.type === 'hex-small') {
      if (row._offset !== null) {
        var hLen = Math.max(1, row.s || 1);
        if (pq.val >= row._offset && pq.val < row._offset + hLen) {
          if (hitMeta) hitMeta.set(row.id, pq.val === row._offset ? '오프셋 일치' : '+' + (pq.val - row._offset) + 'B');
          return true;
        }
      }
      return row._search.indexOf(pq.raw.toLowerCase()) !== -1;
    }

    if (pq.epd !== undefined && row._addr !== null && matchRowAddress(row, fromEpd(pq.epd))) {
      if (hitMeta) hitMeta.set(row.id, 'EPD ' + pq.epd);
      return true;
    }
    for (var i = 0; i < pq.tokens.length; i++) {
      if (row._search.indexOf(pq.tokens[i]) === -1) return false;
    }
    if (trackAka && row.aka.length > 0 && pq.tokens.length > 0) {
      var primLow = (row._primary + ' ' + row._secondary).toLowerCase();
      var allInMain = true;
      for (var t = 0; t < pq.tokens.length; t++) {
        if (primLow.indexOf(pq.tokens[t]) === -1) {
          allInMain = false;
          break;
        }
      }
      if (!allInMain) {
        for (var a = 0; a < row.aka.length; a++) {
          if (row.aka[a].toLowerCase().indexOf(pq.tokens[0]) !== -1) {
            state.akaMatchMap.set(row.id, row.aka[a]);
            break;
          }
        }
      }
    }
    return true;
  }

  function getScopeQueryRows() {
    var pq = state.parsedQuery;
    var out = [];
    for (var i = 0; i < state.rows.length; i++) {
      var r = state.rows[i];
      if (!matchesScope(r)) continue;
      if (!applyQueryToRow(r, pq, null, false)) continue;
      out.push(r);
    }
    return out;
  }

  function isDefaultCats(cats) {
    return cats.size === 1 && cats.has('game');
  }

  function countMatchesIn(baseRows, draft) {
    var cnt = 0;
    for (var i = 0; i < baseRows.length; i++) {
      if (matchesFiltersWith(baseRows[i], draft)) cnt++;
    }
    return cnt;
  }

  function compareRows(a, b) {
    var dir = state.sortDir === 'asc' ? 1 : -1;
    var cmp = 0;

    if (state.sortKey === 'addr') {
      if (state.navType === 'struct') {
        var ao = a._offset !== null ? a._offset : Number.MAX_SAFE_INTEGER;
        var bo = b._offset !== null ? b._offset : Number.MAX_SAFE_INTEGER;
        cmp = ao - bo;
      }
      if (cmp === 0) {
        var aa = a._addr !== null ? a._addr : Number.MAX_SAFE_INTEGER;
        var ba = b._addr !== null ? b._addr : Number.MAX_SAFE_INTEGER;
        cmp = aa - ba;
      }
      if (cmp === 0) {
        var ao2 = a._offset !== null ? a._offset : Number.MAX_SAFE_INTEGER;
        var bo2 = b._offset !== null ? b._offset : Number.MAX_SAFE_INTEGER;
        cmp = ao2 - bo2;
      }
    } else if (state.sortKey === 'size') {
      cmp = a._sortSize - b._sortSize;
    } else if (state.sortKey === 'name') {
      var an = (a._primary || '\uFFFF').toLowerCase();
      var bn = (b._primary || '\uFFFF').toLowerCase();
      cmp = an < bn ? -1 : (an > bn ? 1 : 0);
    } else if (state.sortKey === 'group') {
      var ag = a._groupName || a.g || '\uFFFF';
      var bg = b._groupName || b.g || '\uFFFF';
      cmp = ag < bg ? -1 : (ag > bg ? 1 : 0);
    } else if (state.sortKey === 'perm') {
      cmp = a._permRank - b._permRank;
    } else if (state.sortKey === 'v') {
      cmp = a._vRank - b._vRank;
    }

    if (cmp !== 0) return cmp * dir;
    var ta = a._addr !== null ? a._addr : Number.MAX_SAFE_INTEGER;
    var tb = b._addr !== null ? b._addr : Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return a._idx - b._idx;
  }

  function recomputeAndRender() {
    var pq = parseSearchQuery(state.query);
    state.parsedQuery = pq;
    state.hitMetaMap = new Map();
    state.akaMatchMap = new Map();
    state.sectionHits = computeSectionHits(pq);
    state.bannerInfo = null;

    var curFilters = snapshotFilters();
    var hasQuery = pq.type !== 'empty';
    var list = [];

    for (var i = 0; i < state.rows.length; i++) {
      var row = state.rows[i];
      if (!matchesScope(row)) continue;
      if (!matchesFiltersWith(row, curFilters)) continue;
      if (!applyQueryToRow(row, pq, state.hitMetaMap, true)) continue;
      list.push(row);
    }

    // Transparent Search Fallback
    if (hasQuery && list.length === 0) {
      var relaxed = [];
      for (var j = 0; j < state.rows.length; j++) {
        var r2 = state.rows[j];
        if (!applyQueryToRow(r2, pq, state.hitMetaMap, true)) continue;
        relaxed.push(r2);
      }
      if (relaxed.length > 0) {
        list = relaxed;
        state.bannerInfo = { kind: 'outside', count: relaxed.length };
      } else if (pq.type === 'address' && !hasSectionHits()) {
        var hexNeedle = pq.raw.toLowerCase().replace(/h$/, '');
        if (hexNeedle.indexOf('0x') !== 0) hexNeedle = '0x' + hexNeedle;
        var techIn = [];
        var techOut = [];
        for (var tj = 0; tj < state.rows.length; tj++) {
          var rt = state.rows[tj];
          var inTech = rt.tech && rt.tech.toLowerCase().indexOf(hexNeedle) !== -1;
          var inInit = rt.init && rt.init.toLowerCase().indexOf(hexNeedle) !== -1;
          if (!inTech && !inInit) continue;
          state.hitMetaMap.set(rt.id, inInit ? '초기값 일치' : '근거 일치');
          if (matchesScope(rt) && matchesFiltersWith(rt, curFilters)) techIn.push(rt);
          else techOut.push(rt);
        }
        if (techIn.length > 0) {
          list = techIn;
        } else if (techOut.length > 0) {
          list = techOut;
          state.bannerInfo = { kind: 'outside', count: techOut.length };
        }
      }
    } else if (hasQuery && list.length > 0 && state.cats.size === 1 && state.cats.has('game')) {
      var allCatFilters = cloneFilters(curFilters);
      allCatFilters.cats = new Set();
      var extraCount = 0;
      for (var k = 0; k < state.rows.length; k++) {
        var r3 = state.rows[k];
        if (r3._cat === 'game') continue;
        if (!matchesScope(r3)) continue;
        if (!matchesFiltersWith(r3, allCatFilters)) continue;
        if (!applyQueryToRow(r3, pq, null, false)) continue;
        extraCount++;
      }
      if (extraCount > 0) {
        state.bannerInfo = { kind: 'extra-cats', count: extraCount };
      }
    }

    // v3.23: while a query is on, relevance first (ties by address) unless the reader picked a sort header;
    // clearing the query brings back the sort from before it
    if (hasQuery && !state.sortBeforeQuery) state.sortBeforeQuery = { key: state.sortKey, dir: state.sortDir, picked: false };
    if (!hasQuery && state.sortBeforeQuery) {
      state.sortKey = state.sortBeforeQuery.key;
      state.sortDir = state.sortBeforeQuery.dir;
      state.sortBeforeQuery = null;
    }
    if (hasQuery && !state.sortBeforeQuery.picked) {
      list.sort(function (a, b) { return searchRank(a, pq) - searchRank(b, pq) || compareByAddr(a, b); });
    } else {
      list.sort(compareRows);
    }
    state.filteredRows = list;

    if (state.focusedId && !list.some(function (r) { return r.id === state.focusedId; })) {
      state.focusedId = null;
    }

    renderCalcStrip();
    updateSidebarAllCount();
    renderFilterState();
    renderActiveChips();
    renderContextBar();
    renderMobileScopeBar();
    syncControlsSubVisibility();
    renderSectionTabs();
    renderActiveView();
    updateDetailPosition();
    updateStickyOffsets();
  }

  /* Sidebar & Unified Mobile Scope Bar / Sheet */
  // v3.23: the rows 전체 shows: away from 전체 with no extra filter, choosing 전체 brings the default scope back
  function allViewCount() {
    var cats = (state.navType !== 'all' && state.cats.size === 0 && hasOnlyNoExtraFilters()) ? new Set(['game']) : state.cats;
    var n = 0;
    for (var i = 0; i < state.rows.length; i++) if (!cats.size || cats.has(state.rows[i]._cat)) n++;
    return n;
  }

  function computeSidebarCounts() {
    var groupCounts = new Map();
    var datCounts = new Map();
    var catTotal = 0;
    var hasCatFilter = state.cats.size > 0;
    for (var i = 0; i < state.rows.length; i++) {
      var row = state.rows[i];
      if (!hasCatFilter || state.cats.has(row._cat)) catTotal++;
      if (row.g) groupCounts.set(row.g, (groupCounts.get(row.g) || 0) + 1);
      if (row.dat) datCounts.set(row.dat, (datCounts.get(row.dat) || 0) + 1);
    }
    return { total: state.rows.length, catTotal: catTotal, groups: groupCounts, dats: datCounts };
  }

  function updateSidebarAllCount() {
    if (!state.data || !els.navAllCount) return;
    var catTotal = 0;
    var hasCatFilter = state.cats.size > 0;
    for (var i = 0; i < state.rows.length; i++) {
      if (!hasCatFilter || state.cats.has(state.rows[i]._cat)) catTotal++;
    }
    els.navAllCount.textContent = allViewCount().toLocaleString();  // v3.23: what 전체 shows
    if (els.navAll) {
      els.navAll.title = hasCatFilter
        ? ('전체 ' + state.rows.length.toLocaleString() + '건 중 현재 표시 ' + catTotal.toLocaleString() + '건')
        : ('전체 ' + state.rows.length.toLocaleString() + '건');
    }
  }

  function renderSidebar() {
    if (!state.data) return;
    var counts = computeSidebarCounts();

    els.navAllCount.textContent = allViewCount().toLocaleString();
    els.navAll.classList.toggle('active', state.navType === 'all');
    els.navAll.title = state.cats.size > 0
      ? ('전체 ' + counts.total.toLocaleString() + '건 중 현재 표시 ' + counts.catTotal.toLocaleString() + '건')
      : ('전체 ' + counts.total.toLocaleString() + '건');

    var structsHtml = '';
    var structs = state.data.structs || [];
    for (var i = 0; i < structs.length; i++) {
      var st = structs[i];
      var active = state.navType === 'struct' && state.navId === st.id;
      structsHtml +=
        '<button type="button" class="nav-item' + (active ? ' active' : '') + '" data-nav-type="struct" data-nav-id="' + esc(st.id) + '">' +
          '<span class="nav-label mono">' + esc(st.name || st.id) + '</span>' +
          '<span class="nav-count">' + esc(fmtStrideCompact(st)) + '</span>' +
        '</button>';
    }
    els.navStructs.innerHTML = structsHtml;

    if (state.datList.length > 0) {
      var datsHtml = '';
      for (var d = 0; d < state.datList.length; d++) {
        var dat = state.datList[d];
        var dCnt = counts.dats.get(dat.id);
        if (dCnt === undefined) dCnt = dat.count || 0;
        var dActive = state.navType === 'dat' && state.navId === dat.id;
        datsHtml +=
          '<button type="button" class="nav-item' + (dActive ? ' active' : '') + '" data-nav-type="dat" data-nav-id="' + esc(dat.id) + '" title="' + esc(dat.ko || dat.name) + '">' +
            '<span class="nav-label mono">' + esc(dat.name || dat.id) + '</span>' +
            '<span class="nav-count">' + dCnt.toLocaleString() + '</span>' +
          '</button>';
      }
      els.navDats.innerHTML = datsHtml;
      els.navDatsSection.hidden = false;
    } else {
      els.navDatsSection.hidden = true;
    }

    var groupsHtml = '';
    var groups = state.data.groups || [];
    for (var j = 0; j < groups.length; j++) {
      var g = groups[j];
      if (state.datList.length > 0 && HIDDEN_SIDEBAR_GROUPS.has(g.id)) continue;
      var cnt = counts.groups.get(g.id) || 0;
      var gActive = state.navType === 'group' && state.navId === g.id;
      groupsHtml +=
        '<button type="button" class="nav-item' + (gActive ? ' active' : '') + '" data-nav-type="group" data-nav-id="' + esc(g.id) + '">' +
          '<span class="nav-label">' + esc(g.name) + '</span>' +
          '<span class="nav-count">' + cnt.toLocaleString() + '</span>' +
        '</button>';
    }
    els.navGroups.innerHTML = groupsHtml;
  }

  function renderMobileScopeBar() {
    if (!els.mobileScopeBar || !state.data) return;
    var count = state.filteredRows.length;
    var isAll = state.navType === 'all';
    var isStruct = state.navType === 'struct';
    var stForBar = isStruct ? state.structMap.get(state.navId) : null;
    var canByteMap = Boolean(isStruct && stForBar && !stForBar.noByteMap);
    var isDat = state.navType === 'dat';

    if (els.mobileScopeBack) els.mobileScopeBack.hidden = isAll;
    if (els.mobileScopeSlash) els.mobileScopeSlash.hidden = isAll;
    if (els.mobileViewSeg) {
      els.mobileViewSeg.hidden = !canByteMap;
      if (canByteMap) {
        var vBtns = els.mobileViewSeg.querySelectorAll('[data-view]');
        for (var vi = 0; vi < vBtns.length; vi++) {
          var vMode = vBtns[vi].getAttribute('data-view');
          var vAct = vMode === state.viewMode;
          vBtns[vi].classList.toggle('active', vAct);
          vBtns[vi].setAttribute('aria-selected', String(vAct));
        }
      }
    }
    if (els.mobileSortBtn) {
      els.mobileSortBtn.hidden = isStruct;
      els.mobileSortBtn.textContent = getSortButtonLabel();
    }

    var drawerHtml = '';
    if (isAll) {
      els.mobileScopeLabel.textContent = '전체';
      els.mobileScopeLabel.classList.remove('mono');
      els.mobileScopeCount.textContent = '(' + count.toLocaleString() + ')';
      state.mobileCtxOpen = false;
    } else if (isStruct) {
      var st = stForBar;
      els.mobileScopeLabel.textContent = st ? (st.name || st.id) : state.navId;
      els.mobileScopeLabel.classList.add('mono');
      els.mobileScopeCount.textContent = '';
      if (st) {
        var mParts = [];
        if (st._base !== null) mParts.push(fmtHex(st._base));
        if (st.nativeStride && st.nativeStride !== st.stride) {
          mParts.push(st.stride + 'B(실제 ' + st.nativeStride + 'B)×' + (st.items || 1).toLocaleString());
        } else {
          mParts.push(st.stride.toLocaleString() + 'B×' + (st.items || 1).toLocaleString());
        }
        var sNote = st.note || '';
        if (!sNote && st.id === 'CSprite') {
          sNote = '논리 간격 36B · SC:R 엔진 실제 40B (+0x14 Position 8B 확장으로 이후 오프셋 +4B 이동)';
        }
        drawerHtml =
          '<div class="mobile-ctx-drawer-meta">' +
            '<span>' + esc(mParts.join(' · ')) + '</span>' +
          '</div>' +
          (sNote ? '<div class="mobile-ctx-drawer-note">' + esc(sNote) + '</div>' : '');
      }
    } else if (isDat) {
      var dat = state.datMap.get(state.navId);
      els.mobileScopeLabel.textContent = dat ? (dat.name || dat.id) : state.navId;
      els.mobileScopeLabel.classList.add('mono');
      els.mobileScopeCount.textContent = '(' + count.toLocaleString() + ')';
      if (dat && (dat.ko || dat.items)) {
        drawerHtml =
          '<div class="mobile-ctx-drawer-meta">' +
            '<span>' + esc(dat.ko || dat.name) + '</span>' +
            (dat.items ? '<span class="muted">항목 ' + dat.items.toLocaleString() + '개</span>' : '') +
          '</div>';
      }
    } else {
      var gName = state.groupMap.get(state.navId) || state.navId;
      els.mobileScopeLabel.textContent = gName;
      els.mobileScopeLabel.classList.remove('mono');
      els.mobileScopeCount.textContent = '(' + count.toLocaleString() + ')';
      state.mobileCtxOpen = false;
    }

    if (els.mobileCtxInfoBtn) {
      var hasInfo = Boolean(drawerHtml);
      els.mobileCtxInfoBtn.hidden = !hasInfo;
      els.mobileCtxInfoBtn.setAttribute('aria-expanded', String(hasInfo && state.mobileCtxOpen));
    }
    if (els.mobileCtxDrawer) {
      if (drawerHtml && state.mobileCtxOpen && isMobileLayout()) {
        els.mobileCtxDrawer.innerHTML = drawerHtml;
        els.mobileCtxDrawer.hidden = false;
      } else {
        els.mobileCtxDrawer.hidden = true;
        els.mobileCtxDrawer.innerHTML = '';
      }
    }
  }

  function syncControlsSubVisibility() {
    if (!els.controlsSub) return;
    var hasCalc = els.calcStrip && !els.calcStrip.hidden;
    var hasChips = els.activeChips && !els.activeChips.hidden;
    var hasDrawer = els.mobileCtxDrawer && !els.mobileCtxDrawer.hidden;
    els.controlsSub.hidden = !(hasCalc || hasChips || hasDrawer);
  }

  function renderScopeSheet() {
    if (!els.scopeSheetBody || !state.data) return;
    var counts = computeSidebarCounts();
    var html = [];

    html.push(
      '<button type="button" class="scope-all-btn' + (state.navType === 'all' ? ' active' : '') + '" data-scope-type="all" data-scope-id="">' +
        '<span>전체 사전</span>' +
        '<span class="mono">' + counts.catTotal.toLocaleString() + '건</span>' +
      '</button>'
    );

    var structs = state.data.structs || [];
    if (structs.length > 0) {
      var sItems = '';
      for (var i = 0; i < structs.length; i++) {
        var st = structs[i];
        var sAct = state.navType === 'struct' && state.navId === st.id;
        sItems +=
          '<button type="button" class="scope-chip' + (sAct ? ' active' : '') + '" data-scope-type="struct" data-scope-id="' + esc(st.id) + '">' +
            '<span class="scope-chip-name mono">' + esc(st.name || st.id) + '</span>' +
            '<span class="scope-chip-meta">' + esc(fmtStrideCompact(st)) + '</span>' +
          '</button>';
      }
      html.push(
        '<div class="scope-sec">' +
          '<div class="scope-sec-title">구조체 (' + structs.length + ')</div>' +
          '<div class="scope-grid">' + sItems + '</div>' +
        '</div>'
      );
    }

    if (state.datList.length > 0) {
      var dItems = '';
      for (var d = 0; d < state.datList.length; d++) {
        var dat = state.datList[d];
        var dCnt = counts.dats.get(dat.id);
        if (dCnt === undefined) dCnt = dat.count || 0;
        var dAct = state.navType === 'dat' && state.navId === dat.id;
        dItems +=
          '<button type="button" class="scope-chip' + (dAct ? ' active' : '') + '" data-scope-type="dat" data-scope-id="' + esc(dat.id) + '">' +
            '<span class="scope-chip-name mono">' + esc(dat.name || dat.id) + '</span>' +
            '<span class="scope-chip-meta">' + dCnt.toLocaleString() + '</span>' +
          '</button>';
      }
      html.push(
        '<div class="scope-sec">' +
          '<div class="scope-sec-title">DAT 표 (' + state.datList.length + ')</div>' +
          '<div class="scope-grid">' + dItems + '</div>' +
        '</div>'
      );
    }

    var groups = state.data.groups || [];
    var visGroups = [];
    for (var j = 0; j < groups.length; j++) {
      if (state.datList.length > 0 && HIDDEN_SIDEBAR_GROUPS.has(groups[j].id)) continue;
      visGroups.push(groups[j]);
    }
    if (visGroups.length > 0) {
      var gItems = '';
      for (var gIdx = 0; gIdx < visGroups.length; gIdx++) {
        var g = visGroups[gIdx];
        var gCnt = counts.groups.get(g.id) || 0;
        var gAct = state.navType === 'group' && state.navId === g.id;
        gItems +=
          '<button type="button" class="scope-chip' + (gAct ? ' active' : '') + '" data-scope-type="group" data-scope-id="' + esc(g.id) + '">' +
            '<span class="scope-chip-name">' + esc(g.name) + '</span>' +
            '<span class="scope-chip-meta">' + gCnt.toLocaleString() + '</span>' +
          '</button>';
      }
      html.push(
        '<div class="scope-sec">' +
          '<div class="scope-sec-title">분류 (' + visGroups.length + ')</div>' +
          '<div class="scope-grid">' + gItems + '</div>' +
        '</div>'
      );
    }

    els.scopeSheetBody.innerHTML = html.join('');
  }

  function openScopeSheet() {
    if (!els.scopeSheet) return;
    renderScopeSheet();
    els.scopeSheet.hidden = false;
    pushOverlayEntry('scope', els.mobileScopeBtn, null);
    syncLayoutClasses();
    if (els.scopeSheetClose) els.scopeSheetClose.focus();
  }

  function closeScopeSheet() {
    requestCloseOverlay('scope');
  }

  /* Calculator Strip */
  function renderCalcStrip() {
    var pq = state.parsedQuery;
    var targetAddr = null;
    if (pq.type === 'address') targetAddr = pq.addr;
    else if (pq.type === 'struct-offset' && pq.addr !== null) targetAddr = pq.addr;

    if (targetAddr === null) {
      els.calcStrip.hidden = true;
      els.calcStrip.innerHTML = '';
      return;
    }

    var hex = fmtHex(targetAddr);
    var epdInfo = toEpd(targetAddr);
    var stHit = matchStructAddress(targetAddr);

    var parts = [
      '<span class="calc-item"><button type="button" class="copy-chip" data-copy="' + esc(hex) + '" title="주소 복사">' + esc(hex) + '</button></span>',
      '<span class="calc-sep">&middot;</span>',
      '<span class="calc-item"><button type="button" class="copy-chip" data-copy="' + esc(String(epdInfo.epd)) + '" title="EPD 복사">EPD ' + epdInfo.epd + '</button></span>',
      '<span class="calc-sep">&middot;</span>',
      '<span class="calc-item mono">+' + epdInfo.rem + 'B</span>'
    ];

    if (stHit) {
      parts.push('<span class="calc-sep">&middot;</span>');
      parts.push('<span class="calc-struct-hit">' + esc(stHit.struct.id + '[' + stHit.index + ']' + fmtOffset(stHit.offset)) + '</span>');
    } else if (pq.type === 'struct-offset') {
      parts.push('<span class="calc-sep">&middot;</span>');
      parts.push('<span class="calc-struct-hit">' + esc(pq.struct.id + fmtOffset(pq.offset)) + '</span>');
    }

    els.calcStrip.innerHTML = parts.join('');
    els.calcStrip.hidden = false;
  }

  /* Active Filter Chips (Single Source of Truth — 1:1 with Filter Badge) */
  function getActiveFilterChips() {
    var chips = [];
    var isDefaultLandingCat = state.navType === 'all' && state.cats.size === 1 && state.cats.has('game');
    if (state.navType === 'all' && state.cats.size === 0 && !state.autoExpandedCatsForStorage) {
      chips.push({ key: 'cat:__all__', label: '종류: 전체' });
    } else if (state.cats.size > 0 && !isDefaultLandingCat) {
      var catOrder = ['game', 'non-engine', 'undefined', 'unsupported'];
      for (var ci = 0; ci < catOrder.length; ci++) {
        var ck = catOrder[ci];
        if (state.cats.has(ck)) {
          chips.push({ key: 'cat:' + ck, label: CAT_LABEL[ck] || ck });
        }
      }
    }

    var permOrder = ['RW', 'RW*', 'RO', 'VAR', 'DMY', 'FIX', 'N/A'];
    for (var ai = 0; ai < permOrder.length; ai++) {
      var ak = permOrder[ai];
      if (state.perms.has(ak)) {
        chips.push({ key: 'perm:' + ak, label: PERM_FILTER_LABEL[ak] || ak });
      }
    }

    if (state.storageOnly) chips.push({ key: 'storageOnly', label: '변수 저장용 (초기값 0)' });
    if (state.cautionOnly) chips.push({ key: 'cautionOnly', label: '주의·위험' });
    if (state.isFull && state.effectOnly) chips.push({ key: 'effectOnly', label: '게임 효과 확인 (e)' });
    if (state.isFull && state.dynOnly) chips.push({ key: 'dynOnly', label: '관측 중 값 변동 (실측)' });
    if (state.isFull && state.unverifiedOnly) chips.push({ key: 'unverifiedOnly', label: '실측 대기 있음' });
    if (state.ptrFilter !== 'all') chips.push({ key: 'ptr', label: PTR_FILTER_LABEL[state.ptrFilter] || state.ptrFilter });
    if (state.minSize > 0) chips.push({ key: 'minSize', label: fmtMinSize(state.minSize) });
    if (state.syncFilter === 'local') chips.push({ key: 'sync', label: SYNC_FILTER_LABEL.local });
    if (state.isFull && state.euddbFilter !== 'all') chips.push({ key: 'euddb', label: EUDDB_LABEL[state.euddbFilter] || state.euddbFilter });

    return chips;
  }

  // v3.23: a query on and no sort picked since: the list is in relevance order (ties by address)
  function relevanceOn() {
    return Boolean(state.sortBeforeQuery && !state.sortBeforeQuery.picked);
  }

  function compareByAddr(a, b) {
    var aa = a._addr !== null ? a._addr : Number.MAX_SAFE_INTEGER;
    var ba = b._addr !== null ? b._addr : Number.MAX_SAFE_INTEGER;
    var ao = a._offset !== null ? a._offset : Number.MAX_SAFE_INTEGER;
    var bo = b._offset !== null ? b._offset : Number.MAX_SAFE_INTEGER;
    return (aa - ba) || (ao - bo) || compareRows(a, b);
  }

  function getSortButtonLabel() {
    if (relevanceOn()) return '관련도';
    var nameMap = { addr: '주소', size: '크기', name: '이름', group: '유형', perm: '권한', v: 'V' };
    return (nameMap[state.sortKey] || '주소') + ' ' + (state.sortDir === 'asc' ? '▲' : '▼');
  }

  function renderFilterState() {
    var count = state.filteredRows.length;
    var chips = getActiveFilterChips();
    var suffix = '';

    if (state.navType === 'all' && !state.query && chips.length === 0 && state.cats.size === 1 && state.cats.has('game')) {
      suffix = ' ' + tr('· 기본', null, 'ui');
    }

    var countStr = count.toLocaleString();
    els.resultCount.textContent = tr('{n}건', { n: countStr }, 'ui') + suffix;
    els.resultCount.title = state.navType === 'all'
      ? tr('전체 {a}건 중 {b}건 표시', { a: state.rows.length.toLocaleString(), b: countStr }, 'ui')
      : '';
    els.searchClear.hidden = !state.query;
    if (els.mobileSortBtn) {
      els.mobileSortBtn.textContent = getSortButtonLabel();
    }

    var mf = chips.length;
    els.filterBadge.textContent = String(mf);
    els.filterBadge.hidden = mf === 0;
    els.filterModalOpen.classList.toggle('has-filters', mf > 0);

    var sortBtns = document.querySelectorAll('.sort-btn');
    for (var j = 0; j < sortBtns.length; j++) {
      var btn = sortBtns[j];
      var key = btn.getAttribute('data-sort');
      var active = key === state.sortKey && !relevanceOn();  // v3.23: no arrow while the list is in relevance order
      btn.classList.toggle('active', active);
      var ind = btn.querySelector('.sort-ind');
      if (ind) ind.textContent = active ? (state.sortDir === 'asc' ? '▲' : '▼') : '';
    }

    els.addrTable.classList.toggle('struct-mode', state.navType === 'struct');
    els.addrTable.classList.toggle('hide-group-col', state.navType !== 'all');
  }

  function renderActiveChips() {
    var chips = getActiveFilterChips();
    if (chips.length === 0) {
      els.activeChips.hidden = true;
      els.activeChips.innerHTML = '';
      return;
    }

    var html = '';
    for (var i = 0; i < chips.length; i++) {
      html +=
        '<span class="active-chip">' +
          '<span>' + esc(chips[i].label) + '</span>' +
          '<button type="button" class="chip-x" data-clear-filter="' + esc(chips[i].key) + '" aria-label="' + esc(chips[i].label) + ' 제거">&times;</button>' +
        '</span>';
    }
    html += '<button type="button" class="link-btn" data-clear-filter="__all__">필터 지우기</button>';
    els.activeChips.innerHTML = html;
    els.activeChips.hidden = false;
  }

  function clearFiltersKeepingScope() {
    var def = defaultFiltersForScope(state.navType);
    state.cats = def.cats;
    state.perms = def.perms;
    state.storageOnly = false;
    state.cautionOnly = false;
    state.effectOnly = false;
    state.dynOnly = false;
    state.unverifiedOnly = false;
    state.ptrFilter = 'all';
    state.minSize = 0;
    state.syncFilter = 'all';
    state.euddbFilter = 'all';
    if (state.autoSortForStorage) {
      state.sortKey = 'addr';
      state.sortDir = 'asc';
      state.autoSortForStorage = false;
    }
    state.autoExpandedCatsForStorage = false;
    recomputeAndRender();
  }

  function clearSingleFilter(key) {
    if (key === '__all__') {
      clearFiltersKeepingScope();
      return;
    }
    if (key === 'cat:__all__') {
      state.cats = state.navType === 'all' ? new Set(['game']) : new Set();
      state.autoExpandedCatsForStorage = false;
    } else if (key.indexOf('cat:') === 0) {
      state.cats.delete(key.slice(4));
      if (state.navType === 'all' && state.cats.size === 0) {
        state.cats = new Set(['game']);
      }
      state.autoExpandedCatsForStorage = false;
    } else if (key.indexOf('perm:') === 0) {
      state.perms.delete(key.slice(5));
    } else if (key === 'storageOnly') {
      state.storageOnly = false;
      if (state.autoExpandedCatsForStorage) {
        if (state.cats.size === 0 && state.navType === 'all') {
          state.cats = new Set(['game']);
        }
        state.autoExpandedCatsForStorage = false;
      }
      if (state.autoSortForStorage) {
        state.sortKey = 'addr';
        state.sortDir = 'asc';
        state.autoSortForStorage = false;
      }
    } else if (key === 'cautionOnly') {
      state.cautionOnly = false;
    } else if (key === 'effectOnly') {
      state.effectOnly = false;
    } else if (key === 'dynOnly') {
      state.dynOnly = false;
    } else if (key === 'unverifiedOnly') {
      state.unverifiedOnly = false;
    } else if (key === 'ptr') {
      state.ptrFilter = 'all';
    } else if (key === 'minSize') {
      state.minSize = 0;
    } else if (key === 'sync') {
      state.syncFilter = 'all';
    } else if (key === 'euddb') {
      state.euddbFilter = 'all';
    }
    recomputeAndRender();
  }

  /* Filter Modal (4 Orthogonal Sections + Live Expected Counts) */
  function openFilterModal() {
    state.modalDraft = snapshotFilters();
    state.modalDraft._autoExpandedCats = state.autoExpandedCatsForStorage;
    if (els.modalEuddbDetails) {
      els.modalEuddbDetails.open = state.modalDraft.euddbFilter !== 'all';
    }
    syncModalUI();
    els.filterModal.hidden = false;
    pushOverlayEntry('filter', els.filterModalOpen, null);
    syncLayoutClasses();
    els.filterModalClose.focus();
  }

  function closeFilterModal() {
    requestCloseOverlay('filter');
  }

  function setModalPillState(btn, isActive, count) {
    btn.classList.toggle('active', isActive);
    btn.classList.toggle('m-pill-zero', count === 0);
    var cntEl = btn.querySelector('.m-cnt');
    if (cntEl) cntEl.textContent = count.toLocaleString();
  }

  function syncModalUI() {
    var d = state.modalDraft;
    if (!d) return;

    var baseRows = getScopeQueryRows();

    // ① 종류 (explicit 전체 + multi-select)
    var catBtns = els.filterModalBody.querySelectorAll('[data-filter-group="cats"] .m-pill');
    for (var ci = 0; ci < catBtns.length; ci++) {
      var cb = catBtns[ci];
      var cv = cb.getAttribute('data-val');
      var testCat = cloneFilters(d);
      if (cv === '__all__') {
        testCat.cats = new Set();
        setModalPillState(cb, d.cats.size === 0, countMatchesIn(baseRows, testCat));
      } else {
        testCat.cats = new Set([cv]);
        setModalPillState(cb, d.cats.has(cv), countMatchesIn(baseRows, testCat));
      }
    }

    // ② 권한
    var permBtns = els.filterModalBody.querySelectorAll('[data-filter-group="perms"] .m-pill');
    for (var ai = 0; ai < permBtns.length; ai++) {
      var ab = permBtns[ai];
      var av = ab.getAttribute('data-val');
      var testPerm = cloneFilters(d);
      testPerm.perms = new Set([av]);
      var permCnt = countMatchesIn(baseRows, testPerm);
      // Default '기본' scope hides VAR/DMY/FIX/N/A rows: count them in all categories (picking one widens the scope)
      if (permCnt === 0 && isDefaultCats(d.cats)) {
        testPerm.cats = new Set();
        permCnt = countMatchesIn(baseRows, testPerm);
      }
      setModalPillState(ab, d.perms.has(av), permCnt);
    }

    // ③ 특성 toggles
    var featBtns = els.filterModalBody.querySelectorAll('[data-filter-group="feats"] .m-pill');
    for (var fi = 0; fi < featBtns.length; fi++) {
      var fb = featBtns[fi];
      var fv = fb.getAttribute('data-val');
      var testFeat = cloneFilters(d);
      testFeat[fv] = true;
      // 변수 저장용 counts over every 종류 (turning it on widens the default 기본 scope, see the click handler)
      if (fv === 'storageOnly') testFeat.cats = new Set();
      setModalPillState(fb, Boolean(d[fv]), countMatchesIn(baseRows, testFeat));
    }

    // ③ 포인터
    var ptrBtns = els.filterModalBody.querySelectorAll('[data-filter-group="ptr"] .m-pill');
    for (var pi = 0; pi < ptrBtns.length; pi++) {
      var pb = ptrBtns[pi];
      var pv = pb.getAttribute('data-val');
      var testPtr = cloneFilters(d);
      testPtr.ptrFilter = pv;
      setModalPillState(pb, d.ptrFilter === pv, countMatchesIn(baseRows, testPtr));
    }

    // ③ 최소 크기
    var szBtns = els.filterModalBody.querySelectorAll('[data-filter-group="minSize"] .m-pill');
    for (var si = 0; si < szBtns.length; si++) {
      var sb = szBtns[si];
      var sv = parseInt(sb.getAttribute('data-val'), 10) || 0;
      var testSz = cloneFilters(d);
      testSz.minSize = sv;
      setModalPillState(sb, d.minSize === sv, countMatchesIn(baseRows, testSz));
    }

    // ③ 동기화
    var syncBtns = els.filterModalBody.querySelectorAll('[data-filter-group="sync"] .m-pill');
    for (var sy = 0; sy < syncBtns.length; sy++) {
      var syb = syncBtns[sy];
      var syv = syb.getAttribute('data-val');
      var testSync = cloneFilters(d);
      testSync.syncFilter = syv;
      setModalPillState(syb, d.syncFilter === syv, countMatchesIn(baseRows, testSync));
    }

    // ④ EUDDB 비교
    var euddbOnlyCount = 0;
    var euddbOnlyBtn = null;
    var euddbBtns = els.filterModalBody.querySelectorAll('[data-filter-group="euddb"] .m-pill');
    for (var ei = 0; ei < euddbBtns.length; ei++) {
      var eb = euddbBtns[ei];
      var ev = eb.getAttribute('data-val');
      var testEuddb = cloneFilters(d);
      testEuddb.euddbFilter = ev;
      var eCnt = countMatchesIn(baseRows, testEuddb);
      if (ev === 'euddb-only') {
        euddbOnlyCount = eCnt;
        euddbOnlyBtn = eb;
      }
      setModalPillState(eb, d.euddbFilter === ev, eCnt);
    }

    if (els.modalEuddbActiveTag) {
      if (d.euddbFilter !== 'all') {
        els.modalEuddbActiveTag.textContent = EUDDB_LABEL[d.euddbFilter] || d.euddbFilter;
        els.modalEuddbActiveTag.hidden = false;
      } else {
        els.modalEuddbActiveTag.hidden = true;
      }
    }

    var showHint = euddbOnlyCount === 0 && d.cats.size > 0 && !d.cats.has('unsupported');
    if (euddbOnlyBtn) {
      euddbOnlyBtn.disabled = showHint && d.euddbFilter !== 'euddb-only';
    }
    if (els.modalEuddbHint) {
      if (showHint) {
        els.modalEuddbHint.innerHTML =
          "<span>※ 위 '종류'에 'SC:R 미지원' 포함 시 표시</span>" +
          '<button type="button" class="compact-btn" id="modal-include-unsupported" style="margin-left:8px;padding:2px 8px;font-size:11px;min-height:24px;vertical-align:middle;">SC:R 미지원 포함</button>';
        els.modalEuddbHint.hidden = false;
      } else {
        els.modalEuddbHint.hidden = true;
        els.modalEuddbHint.innerHTML = '';
      }
    }

    var totalMatch = countMatchesIn(baseRows, d);
    els.modalMatchCount.textContent = '일치 ' + totalMatch.toLocaleString() + '건';
    els.filterModalApply.textContent = isMobileLayout()
      ? ('일치 ' + totalMatch.toLocaleString() + '건 적용')
      : '적용';
  }

  function applyModalDraft() {
    if (!state.modalDraft) return;
    var d = state.modalDraft;
    var wasStorage = state.storageOnly;
    state.cats = new Set(d.cats);
    state.perms = new Set(d.perms);
    state.storageOnly = d.storageOnly;
    state.cautionOnly = Boolean(d.cautionOnly);
    state.effectOnly = state.isFull ? d.effectOnly : false;
    state.dynOnly = state.isFull ? d.dynOnly : false;
    state.unverifiedOnly = state.isFull ? Boolean(d.unverifiedOnly) : false;
    state.ptrFilter = d.ptrFilter;
    state.minSize = d.minSize;
    state.syncFilter = d.syncFilter === 'local' ? 'local' : 'all';
    state.euddbFilter = state.isFull ? d.euddbFilter : 'all';
    state.autoExpandedCatsForStorage = Boolean(d._autoExpandedCats && d.storageOnly && d.cats.size === 0);

    if (state.storageOnly && !wasStorage) {
      if (state.sortKey === 'addr' && state.sortDir === 'asc') {
        state.sortKey = 'size';
        state.sortDir = 'desc';
        state.autoSortForStorage = true;
      }
    } else if (!state.storageOnly) {
      state.autoExpandedCatsForStorage = false;
      if (state.autoSortForStorage) {
        state.sortKey = 'addr';
        state.sortDir = 'asc';
        state.autoSortForStorage = false;
      }
    }
    state.savedScrollY = 0;
    closeFilterModal();
    recomputeAndRender();
    if (!state.scrollLocked) window.scrollTo(0, 0);
  }

  /* Context Header Bar (Desktop Struct / DAT / Group — Compact Single Line) */
  function renderContextBar() {
    if (state.navType === 'struct') {
      var st = state.structMap.get(state.navId);
      if (!st) {
        els.contextBar.hidden = true;
        return;
      }
      var metaParts = [];
      if (st._base !== null) metaParts.push(fmtHex(st._base));
      if (st.nativeStride && st.nativeStride !== st.stride) {
        metaParts.push(st.stride + 'B(실제 ' + st.nativeStride + 'B)×' + (st.items || 1).toLocaleString());
      } else {
        metaParts.push(st.stride.toLocaleString() + 'B×' + (st.items || 1).toLocaleString());
      }

      var noteText = st.note || '';
      if (!noteText && st.id === 'CSprite') {
        noteText = '논리 간격 36B · SC:R 엔진 실제 40B (+0x14 Position 8B 확장으로 이후 오프셋 +4B 이동)';
      }

      var viewToggleHtml = st.noByteMap
        ? ''
        : (
          '<div class="segmented" role="tablist" aria-label="구조체 보기 전환">' +
            '<button type="button" class="segmented-btn' + (state.viewMode === 'table' ? ' active' : '') + '" data-view="table" role="tab" aria-selected="' + (state.viewMode === 'table') + '">표 보기</button>' +
            '<button type="button" class="segmented-btn' + (state.viewMode === 'bytemap' ? ' active' : '') + '" data-view="bytemap" role="tab" aria-selected="' + (state.viewMode === 'bytemap') + '">바이트 배치도</button>' +
          '</div>'
        );

      els.contextBar.innerHTML =
        '<div class="context-info">' +
          '<div class="context-title-line">' +
            '<span class="context-title mono">' + esc(st.name || st.id) + '</span>' +
            '<span class="context-meta">' + esc(metaParts.join(' · ')) + '</span>' +
            (noteText ? '<span class="context-note" title="' + esc(noteText) + '">' + esc(noteText) + '</span>' : '') +
          '</div>' +
        '</div>' +
        viewToggleHtml;
      els.contextBar.hidden = false;
      return;
    }

    if (state.navType === 'dat') {
      var dat = state.datMap.get(state.navId);
      var dName = dat ? (dat.name || dat.id) : state.navId;
      var dKo = dat && dat.ko ? dat.ko : '';
      var dMeta = state.filteredRows.length.toLocaleString() + '개 필드' +
        (dat && dat.items ? (' · 항목 ' + dat.items.toLocaleString() + '개') : '');
      els.contextBar.innerHTML =
        '<div class="context-info">' +
          '<div class="context-title-line">' +
            '<span class="context-title mono">' + esc(dName) + '</span>' +
            (dKo ? '<span class="context-note">' + esc(dKo) + '</span>' : '') +
            '<span class="context-meta">' + esc(dMeta) + '</span>' +
          '</div>' +
        '</div>';
      els.contextBar.hidden = false;
      return;
    }

    if (state.navType === 'group') {
      var gName = state.groupMap.get(state.navId) || state.navId;
      els.contextBar.innerHTML =
        '<div class="context-info">' +
          '<div class="context-title-line">' +
            '<span class="context-title">' + esc(gName) + '</span>' +
            '<span class="context-meta">' + state.filteredRows.length.toLocaleString() + '건</span>' +
          '</div>' +
        '</div>';
      els.contextBar.hidden = false;
      return;
    }

    els.contextBar.hidden = true;
    els.contextBar.innerHTML = '';
  }

  /* Sections: PC header tabs (EUD Dictionary · Triggers), mobile section name + sheet */
  function getSection(id) {
    for (var i = 0; i < SECTIONS.length; i++) {
      if (SECTIONS[i].id === id) return SECTIONS[i];
    }
    return null;
  }

  function computeSectionHits(pq) {
    var hits = {};
    if (!pq || pq.type === 'empty') return hits;
    for (var i = 0; i < SECTIONS.length; i++) {
      var sec = SECTIONS[i];
      if (!sec.match || sec.ownFilterOnly) continue;
      var n = sec.match(pq, false).length;
      if (n > 0) hits[sec.id] = n;
    }
    return hits;
  }

  function hasSectionHits() {
    for (var k in state.sectionHits) {
      if (Object.prototype.hasOwnProperty.call(state.sectionHits, k) && state.sectionHits[k] > 0) return true;
    }
    return false;
  }

  function renderSectionTabs() {
    if (!els.sectionTabs) return;
    var cur = getSection(state.section) || SECTIONS[0];
    if (els.sectionSwitchLabel) els.sectionSwitchLabel.textContent = cur.label;
    if (els.sectionMenuLabel) els.sectionMenuLabel.textContent = cur.label;
    // One section (the dictionary) = no tab row at all
    var single = SECTIONS.length < 2;
    document.documentElement.classList.toggle('no-section-tabs', single);
    els.sectionTabs.hidden = single;
    if (single) {
      els.sectionTabs.innerHTML = '';
      return;
    }
    // Tabs carry the section name only (no counts); the mobile header hides them and uses the section sheet
    var html = '';
    for (var i = 0; i < SECTIONS.length; i++) {
      var sec = SECTIONS[i];
      var active = state.section === sec.id;
      html +=
        '<button type="button" class="section-tab" role="tab" data-section="' + esc(sec.id) + '"' +
        ' aria-selected="' + active + '">' +
          '<span class="section-tab-label" data-label="' + esc(sec.label) + '">' + esc(sec.label) + '</span>' +
        '</button>';
    }
    els.sectionTabs.innerHTML = html;
  }

  function dictSectionSummary() {
    var n = state.data && Array.isArray(state.data.rows) ? state.data.rows.length : 0;
    return '주소 ' + n.toLocaleString() + ' · 구조체 · DAT 표';
  }

  function renderSectionSheet() {
    if (!els.sectionSheetBody) return;
    var html = '';
    for (var i = 0; i < SECTIONS.length; i++) {
      var sec = SECTIONS[i];
      var on = state.section === sec.id;
      html +=
        '<button type="button" class="section-sheet-item' + (on ? ' active' : '') + '" data-pick-section="' + esc(sec.id) + '"' +
        (on ? ' aria-current="true"' : '') + '>' +
          '<span class="section-sheet-text">' +
            '<span class="section-sheet-name">' + esc(sec.label) + '</span>' +
            (sec.summary ? '<span class="section-sheet-sum">' + esc(sec.summary()) + '</span>' : '') +
          '</span>' +
          (on
            ? '<svg class="section-sheet-check" width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
                '<path d="M3.2 8.4l3.1 3.1 6.5-6.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
              '</svg>'
            : '') +
        '</button>';
    }
    els.sectionSheetBody.innerHTML = html;
  }

  function openSectionSheet() {
    if (!els.sectionSheet) return;
    renderSectionSheet();
    els.sectionSheet.hidden = false;
    pushOverlayEntry('section', els.sectionSwitch, null);
    syncLayoutClasses();
    var curBtn = els.sectionSheetBody.querySelector('.section-sheet-item.active');
    if (curBtn) curBtn.focus();
  }

  function closeSectionSheet() {
    requestCloseOverlay('section');
  }

  // The sheet's own history entry becomes the new section's, so one back returns to the section before
  function pickSectionFromSheet(id) {
    if (id === state.section) {
      closeSectionSheet();
      return;
    }
    var top = state.overlayStack.length > 0 ? state.overlayStack[state.overlayStack.length - 1] : null;
    var reuse = Boolean(top && top.type === 'section' && top.pushed);
    closeOverlayDirect('section', false);
    openSectionFromTab(id, reuse);
  }

  // v3.26.2 narrow-PC section dropdown (721..1119px): button under topbar, attached menu in SECTIONS order
  function renderSectionMenu() {
    if (!els.sectionMenu) return;
    var html = '';
    for (var i = 0; i < SECTIONS.length; i++) {
      var sec = SECTIONS[i];
      var on = state.section === sec.id;
      html +=
        '<button type="button" class="section-menu-item' + (on ? ' active' : '') + '" role="menuitemradio"' +
        ' aria-checked="' + (on ? 'true' : 'false') + '" data-pick-section="' + esc(sec.id) + '">' +
          '<span class="section-menu-item-label">' + esc(sec.label) + '</span>' +
          (on
            ? '<svg class="section-menu-check" width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
                '<path d="M3.2 8.4l3.1 3.1 6.5-6.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
              '</svg>'
            : '') +
        '</button>';
    }
    els.sectionMenu.innerHTML = html;
  }

  function openSectionMenu(focusLast) {
    if (!els.sectionMenu || !els.sectionMenuBtn) return;
    if (els.legendPopover && !els.legendPopover.hidden) closeLegend();
    renderSectionMenu();
    els.sectionMenu.hidden = false;
    els.sectionMenuBtn.setAttribute('aria-expanded', 'true');
    var items = els.sectionMenu.querySelectorAll('.section-menu-item');
    var target = focusLast
      ? items[items.length - 1]
      : (els.sectionMenu.querySelector('.section-menu-item.active') || items[0]);
    if (target) target.focus();
  }

  function closeSectionMenu(restore) {
    if (!els.sectionMenu || els.sectionMenu.hidden) return;
    els.sectionMenu.hidden = true;
    if (els.sectionMenuBtn) els.sectionMenuBtn.setAttribute('aria-expanded', 'false');
    if (restore) restoreFocus(els.sectionMenuBtn);
  }

  function pickSectionFromMenu(id, restore) {
    closeSectionMenu(restore);
    openSectionFromTab(id);
  }

  function attachSearchClear(root) {
    if (!root || !root.querySelectorAll) return;
    var inputs = root.querySelectorAll('input.u-modal-search, input.keys-filter');
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      if (!inp.parentNode || inp.parentNode.classList.contains('filter-input-wrap')) continue;
      var wrap = document.createElement('div');
      wrap.className = 'filter-input-wrap ' + (inp.classList.contains('keys-filter') ? 'keys-filter-wrap' : 'modal-search-wrap');
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'search-clear input-clear-btn';
      btn.setAttribute('aria-label', '검색어 지우기');
      btn.innerHTML = '&times;';
      btn.hidden = !inp.value;
      wrap.appendChild(btn);
      (function (field, clearBtn) {
        field.addEventListener('input', function () {
          clearBtn.hidden = !field.value;
        });
        clearBtn.addEventListener('click', function () {
          field.value = '';
          clearBtn.hidden = true;
          field.dispatchEvent(new Event('input', { bubbles: true }));
          field.focus();
        });
      })(inp, btn);
    }
  }

  function buildSectionPanes() {
    state.sectionPanes = {};
    var anchor = els.appShell;
    for (var i = 0; i < SECTIONS.length; i++) {
      var sec = SECTIONS[i];
      if (!sec.render) continue;
      var pane = document.createElement('main');
      pane.className = 'section-pane';
      pane.id = 'section-' + sec.id;
      pane.setAttribute('data-section', sec.id);
      pane.hidden = true;
      pane.innerHTML =
        (sec.sidebar
          ? '<aside class="sec-side" aria-label="' + esc(sec.label) + '">' +
              '<div class="sidebar-mobile-head mobile-only">' +
                '<span>' + esc(sec.label) + '</span>' +
                '<button type="button" class="icon-btn" data-sec-side-close aria-label="목록 닫기">' +
                  '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
                    '<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
                  '</svg>' +
                '</button>' +
              '</div>' +
              '<nav class="sidebar-nav"><div class="nav-list"></div></nav>' +
            '</aside><div class="sec-main">'
          : '') +
        '<div class="section-bar">' +
          (sec.match
            ? '<div class="filter-input-wrap section-filter-wrap">' +
                '<svg class="search-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
                  '<circle cx="7" cy="7" r="4.75" stroke="currentColor" stroke-width="1.5"/>' +
                  '<path d="M10.6 10.6L14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
                '</svg>' +
                '<input type="search" class="btnsets-filter section-filter" data-section-filter="' + esc(sec.id) + '"' +
                  ' placeholder="' + esc(sec.filterLabel || '검색') + '" aria-label="' + esc(sec.filterLabel || sec.label) + '" autocomplete="off" spellcheck="false">' +
                '<button type="button" class="search-clear input-clear-btn" data-section-clear="' + esc(sec.id) + '" aria-label="검색어 지우기" hidden>&times;</button>' +
                '<kbd class="search-kbd" aria-hidden="true">/</kbd>' +
              '</div>' +
              (sec.id === 'dat'
                ? '<button type="button" class="compact-btn filter-open-btn" data-dat-cols aria-label="컬럼 고르기" aria-haspopup="dialog" aria-controls="common-modal">' +
                    '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
                      '<path d="M2.5 3h11v10h-11zM6.2 3v10M9.8 3v10" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' +
                    '</svg>' +
                    '<span class="filter-btn-label">컬럼</span><span class="filter-badge" hidden></span>' +
                  '</button>'
                : '') +
              '<span class="context-title section-bar-title" hidden></span>'
            : '') +
          '<span class="result-count section-count"></span>' +
          (sec.match
            ? '<button type="button" class="inline-top-btn" data-scroll-top title="맨 위로" aria-label="맨 위로 이동" hidden>' +
                '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
                  '<path d="M8 12.5V3.5M4 7.2L8 3.2l4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>' +
                '</svg>' +
              '</button>'
            : '') +
          '<span class="section-bar-extra"></span>' +
        '</div>' +
        (sec.sidebar
          ? '<div class="mobile-scope-bar sec-scope-bar" aria-label="탐색 범위">' +
              '<div class="mobile-scope-left">' +
                '<button type="button" class="mobile-scope-btn" data-sec-scope="' + esc(sec.id) + '" aria-haspopup="dialog" aria-controls="dat-sheet">' +
                  '<span class="mobile-scope-label"></span>' +
                  '<span class="mobile-scope-count mono"></span>' +
                  '<span class="scope-caret" aria-hidden="true">▾</span>' +
                '</button>' +
              '</div>' +
            '</div>'
          : '') +
        '<div class="xsec-back-bar" hidden><button type="button" class="compact-btn xsec-back-btn" data-xsec-back>‹ 돌아가기</button></div>' +
        '<div class="section-body"></div>' +
        '<div class="btnsets-more-bar section-more" hidden>' +
          '<button type="button" class="compact-btn" data-section-more="' + esc(sec.id) + '">더 보기</button>' +
        '</div>' +
        (sec.sidebar ? '</div>' : '');
      if (sec.sidebar) pane.classList.add('has-side');
      anchor.parentNode.insertBefore(pane, anchor.nextSibling);
      anchor = pane;
      state.sectionPanes[sec.id] = {
        pane: pane,
        bar: pane.querySelector('.section-bar'),
        filterWrap: pane.querySelector('.section-filter-wrap'),
        filter: pane.querySelector('.section-filter'),
        filterClear: pane.querySelector('[data-section-clear]'),
        barTitle: pane.querySelector('.section-bar-title'),
        count: pane.querySelector('.section-count'),
        cols: pane.querySelector('[data-dat-cols]'),
        topBtn: pane.querySelector('[data-scroll-top]'),
        body: pane.querySelector('.section-body'),
        more: pane.querySelector('.section-more'),
        extra: pane.querySelector('.section-bar-extra'),
        sideEl: pane.querySelector('.sec-side'),
        side: pane.querySelector('.sec-side .nav-list'),
        scopeBar: pane.querySelector('.sec-scope-bar'),
        scopeBtn: pane.querySelector('[data-sec-scope]'),
        scopeLabel: pane.querySelector('.mobile-scope-label'),
        scopeCount: pane.querySelector('.mobile-scope-count'),
        xsecBack: pane.querySelector('.xsec-back-bar')
      };
    }
  }

  function renderSection(sec) {
    var refs = state.sectionPanes && state.sectionPanes[sec.id];
    if (!refs || !sec.render) return;
    if (sec.id === 'triggers' && !state.isFull && state.trg.mode === 'topics') state.trg.mode = 'layout';
    var q = (state.sectionQuery[sec.id] || '').trim();
    var pq = parseSearchQuery(q);
    var list = (pq.type === 'empty' || !sec.match) ? sec.items() : sec.match(pq, true);
    if (sec.narrow) list = sec.narrow(list);
    var limitBase = state.sectionLimit[sec.id] || MOBILE_BTNSET_PAGE;
    var limit = isMobileLayout() && !sec.noPaging ? Math.min(list.length, limitBase) : list.length;
    state.sectionList[sec.id] = list;
    refs.body.innerHTML = sec.render(list.slice(0, limit), pq);
    var hideFilter = (sec.id === 'triggers' && state.trg.mode === 'layout') ||
      sec.id === 'engine' ||
      (sec.id === 'iscript' && state.isc.mode === 'rules') ||
      (sec.id === 'ai' && state.ai.mode === 'rules');
    refs.count.textContent = hideFilter ? '' : list.length.toLocaleString() + '건';
    if (refs.filterWrap) refs.filterWrap.hidden = hideFilter;
    if (refs.filter) refs.filter.hidden = hideFilter;
    if (refs.barTitle) {
      refs.barTitle.textContent = hideFilter ? (sec.id === 'triggers' ? '구조' : '규칙') : '';
      refs.barTitle.hidden = !hideFilter;
    }
    if (refs.filterClear && refs.filter) refs.filterClear.hidden = !refs.filter.value;
    if (refs.pane) refs.pane.classList.toggle('bar-hidden', hideFilter);
    refs.extra.innerHTML = sec.barExtra ? sec.barExtra() : '';
    if (refs.side) refs.side.innerHTML = sec.sidebar();
    if (refs.scopeBar) renderSecScopeBar(sec.id);
    if (sec.afterRender) sec.afterRender(refs);
    attachSearchClear(refs.body);
    secSyncFocusUI(sec.id);
    syncSectionDetailOverlay();
    updateStickyOffsets();
    syncScrollTopBtn();
    var remaining = list.length - limit;
    refs.more.hidden = remaining <= 0;
  }

  function applySectionVisibility() {
    document.body.setAttribute('data-section', state.section);
    if (els.appShell) els.appShell.hidden = state.section !== 'dict';
    var panes = state.sectionPanes || {};
    for (var id in panes) {
      if (Object.prototype.hasOwnProperty.call(panes, id)) panes[id].pane.hidden = id !== state.section;
    }
  }

  // opts.query: filter text to open the section with · opts.updateHash: false when driven by the URL
  // opts.replaceHash: write the hash over the current history entry (the section sheet's)
  function setSection(id, opts) {
    var options = opts || {};
    var sec = getSection(id) || SECTIONS[0];
    var changed = state.section !== sec.id;
    if (els.sectionMenu && !els.sectionMenu.hidden) closeSectionMenu(false);
    if (els.legendPopover && !els.legendPopover.hidden) closeOverlayDirect('legend', false);
    if (changed) detachDetailOverlays();
    if (isSidebarOpen()) closeOverlayDirect('sidebar', false);
    if (sec.id !== 'dict') {
      if (options.query !== undefined) state.sectionQuery[sec.id] = options.query;
      state.sectionLimit[sec.id] = MOBILE_BTNSET_PAGE;
      var refs = state.sectionPanes && state.sectionPanes[sec.id];
      if (refs && refs.filter) refs.filter.value = state.sectionQuery[sec.id] || '';
    }
    state.section = sec.id;
    if (state.xsecBackSec && state.xsecBackSec !== sec.id) setXsecBack('');
    applySectionVisibility();
    if (sec.id !== 'dict') renderSection(sec);
    renderSectionTabs();
    if (options.updateHash !== false) {
      var nextHash = secItemHash(sec.id);
      if (options.replaceHash) replaceUrlHash(nextHash);
      else setUrlHash(nextHash);
    }
    if (changed && !state.scrollLocked) pageToTop();
    syncLayoutClasses();
    updateStickyOffsets();
  }

  function openSectionFromTab(id, replaceHash) {
    setXsecBack('');
    if (id === state.section) return;
    if (id === 'dict') {
      setSection('dict', { replaceHash: replaceHash });
      return;
    }
    var hit = state.sectionHits[id] || 0;
    var opts = { replaceHash: replaceHash };
    if (hit > 0) opts.query = state.query.trim();
    setSection(id, opts);
  }

  /* PC sidebar (>= 860px pinned, 721..859px drawer) & phone scope bar/sheet (<= 720px): one source of truth */
  function sideItems(items, attr, cur) {
    var lblCls = arguments[3] ? 'nav-label mono' : 'nav-label';
    return items.map(function (it) {
      var on = it[0] === cur;
      var cnt = typeof it[2] === 'number' ? it[2].toLocaleString() : esc(String(it[2]));
      return '<button type="button" class="nav-item' + (on ? ' active' : '') + '" ' + attr + '="' + esc(it[0]) + '" aria-pressed="' + on + '">' +
        '<span class="' + lblCls + '">' + esc(it[1]) + '</span>' + (it.length > 2 ? '<span class="nav-count">' + cnt + '</span>' : '') +
      '</button>';
    }).join('');
  }

  function secScopeItems(secId) {
    if (secId === 'triggers') {
      var items = [['layout', '구조'], ['cond', '조건', trgCount('cond')], ['act', '액션', trgCount('act')]];
      if (state.isFull) items.push(['topics', '주제', topicList().length]);
      return { title: '탐색 범위', attr: 'data-trg-mode', cur: state.trg.mode, mono: false, items: items };
    }
    if (secId === 'dat') {
      var dItems = [];
      state.datTables.forEach(function (t) { dItems.push([t.id, t.id + '.dat', t.rows]); });
      return { title: '표', attr: 'data-dat-table', cur: state.dat.table, mono: true, items: dItems };
    }
    if (secId === 'chk') {
      var groups = chkGroups(state.chkSections);
      var cItems = [['', '전체', state.chkSections.length]];
      for (var k = 0; k < groups.length; k++) {
        cItems.push([groups[k].title, groups[k].title, groups[k].items.length]);
      }
      return { title: '탐색 범위', attr: 'data-chk-group', cur: state.chk.group, mono: false, items: cItems };
    }
    if (secId === 'iscript') {
      return {
        title: '탐색 범위', attr: 'data-isc-mode', cur: state.isc.mode, mono: false,
        items: [['scripts', '스크립트', state.iscScripts.length], ['ops', '명령', state.iscOps.length], ['rules', '규칙']]
      };
    }
    if (secId === 'ai') {
      return {
        title: '탐색 범위', attr: 'data-ai-mode', cur: state.ai.mode, mono: false,
        items: [['scripts', '스크립트', state.aiScripts.length], ['ops', '명령', state.aiOps.length], ['rules', '규칙']]
      };
    }
    if (secId === 'engine') return engScope();
    return null;
  }

  function trgSidebar() {
    var cfg = secScopeItems('triggers');
    return sideItems(cfg.items, cfg.attr, cfg.cur);
  }

  function datSidebar() {
    var cfg = secScopeItems('dat');
    return sideItems(cfg.items, cfg.attr, cfg.cur, true);
  }

  function chkSidebar() {
    var cfg = secScopeItems('chk');
    return sideItems(cfg.items, cfg.attr, cfg.cur);
  }

  function iscSidebar() {
    var cfg = secScopeItems('iscript');
    return sideItems(cfg.items, cfg.attr, cfg.cur);
  }

  function aiSidebar() {
    var cfg = secScopeItems('ai');
    return sideItems(cfg.items, cfg.attr, cfg.cur);
  }

  function renderSecScopeBar(secId) {
    var refs = state.sectionPanes && state.sectionPanes[secId];
    if (!refs || !refs.scopeLabel) return;
    var cfg = secScopeItems(secId);
    if (!cfg) return;
    var curItem = null;
    for (var i = 0; i < cfg.items.length; i++) {
      if (cfg.items[i][0] === cfg.cur) { curItem = cfg.items[i]; break; }
    }
    if (!curItem) curItem = cfg.items[0];
    refs.scopeLabel.textContent = curItem ? curItem[1] : '';
    refs.scopeLabel.classList.toggle('mono', Boolean(cfg.mono));
    if (refs.scopeCount) {
      refs.scopeCount.textContent = (curItem && curItem.length > 2)
        ? '(' + (typeof curItem[2] === 'number' ? curItem[2].toLocaleString() : curItem[2]) + ')'
        : '';
    }
  }

  function renderSecScopeSheet(secId) {
    if (!els.datSheetBody) return;
    var cfg = secScopeItems(secId);
    if (!cfg) return;
    if (els.datSheetTitle) els.datSheetTitle.textContent = cfg.title;
    var nameCls = cfg.mono ? 'section-sheet-name mono' : 'section-sheet-name';
    els.datSheetBody.innerHTML = cfg.items.map(function (it) {
      var on = it[0] === cfg.cur;
      var cnt = it.length > 2 ? (typeof it[2] === 'number' ? it[2].toLocaleString() : esc(String(it[2]))) : '';
      return (
        (cfg.heads && cfg.heads[it[0]] ? '<div class="eng-sheet-group">' + esc(cfg.heads[it[0]]) + '</div>' : '') +
        '<button type="button" class="section-sheet-item dat-sheet-item' + (on ? ' active' : '') + '" ' +
          'data-sec-scope-sec="' + esc(secId) + '" data-sec-scope-val="' + esc(it[0]) + '" ' + cfg.attr + '="' + esc(it[0]) + '"' +
          (on ? ' aria-current="true"' : '') + '>' +
          '<span class="' + nameCls + '">' + esc(it[1]) + '</span>' +
          (cnt ? '<span class="dat-sheet-n mono">' + cnt + '</span>' : '') +
        '</button>'
      );
    }).join('');
  }

  function openSecScopeSheet(secId, opener) {
    if (!els.datSheet) return;
    renderSecScopeSheet(secId);
    els.datSheet.hidden = false;
    pushOverlayEntry('datsheet', opener || null, null);
    syncLayoutClasses();
    var cur = els.datSheetBody.querySelector('.dat-sheet-item.active');
    if (cur) cur.focus();
  }

  function secPickScope(secId, val, opts) {
    if (secId === 'triggers') {
      var mode = (!state.isFull && val === 'topics') ? 'layout' : val;
      if (mode === state.trg.mode) return false;
      secSetSidebar('triggers', function () {
        state.trg.mode = mode;
        state.trg.sel = '';
        state.trg.view = -1;
      }, opts);
      return true;
    }
    if (secId === 'dat') {
      if (!state.datTables.has(val) || val === state.dat.table) return false;
      secSetSidebar('dat', function () {
        state.dat.table = val;
        state.dat.stack = [];
      }, opts);
      return true;
    }
    if (secId === 'chk') {
      if (val === state.chk.group) return false;
      secSetSidebar('chk', function () {
        state.chk.group = val;
        state.chk.sel = '';
      }, opts);
      return true;
    }
    if (secId === 'iscript') {
      if (val === state.isc.mode) return false;
      secSetSidebar('iscript', function () {
        state.isc.mode = val;
        state.isc.stack = [];
      }, opts);
      return true;
    }
    if (secId === 'ai') {
      if (val === state.ai.mode) return false;
      secSetSidebar('ai', function () {
        state.ai.mode = val;
        state.ai.stack = [];
      }, opts);
      return true;
    }
    if (secId === 'engine') {
      if (!engData().docs[val] || val === state.eng.doc) return false;
      secSetSidebar('engine', function () {
        state.eng.doc = val;
        state.eng.y = 0;
      }, opts);
      return true;
    }
    return false;
  }

  function secHandleSidePick(secId, val) {
    var sideOpen = isSidebarOpen();
    var sTop = state.overlayStack.length > 0 ? state.overlayStack[state.overlayStack.length - 1] : null;
    var reuse = Boolean(sideOpen && sTop && sTop.type === 'sidebar' && sTop.pushed);
    var cfg = secScopeItems(secId);
    if (cfg && val === cfg.cur) {
      if (sideOpen) closeMobileSidebar();
      return;
    }
    if (sideOpen) closeOverlayDirect('sidebar', false);
    secPickScope(secId, val, { replaceHash: reuse });
  }

  /* Unified section detail panel helpers: shared header bar (PC & mobile), item hashes, keyboard nav */
  var CHK_GROUP_SLUGS = ['info', 'terrain', 'place', 'strings', 'allow', 'stats', 'triggers'];

  function chkGroupTitles() {
    return chkGroups(state.chkSections).map(function (g) { return g.title; });
  }

  function chkGroupSlug(title) {
    var idx = chkGroupTitles().indexOf(title);
    return idx >= 0 ? (CHK_GROUP_SLUGS[idx] || ('g' + (idx + 1))) : '';
  }

  function chkGroupFromSlug(slug) {
    var titles = chkGroupTitles();
    var idx = CHK_GROUP_SLUGS.indexOf(slug);
    if (idx >= 0 && idx < titles.length) return titles[idx];
    var m = /^g(\d+)$/.exec(slug || '');
    if (m) {
      var k = parseInt(m[1], 10) - 1;
      if (k >= 0 && k < titles.length) return titles[k];
    }
    return null;
  }

  function detachDetailOverlays() {
    for (var i = state.overlayStack.length - 1; i >= 0; i--) {
      var t = state.overlayStack[i].type;
      if (t === 'detail' || t === 'sec-detail') state.overlayStack.splice(i, 1);
    }
  }

  function secHasDetail(secId) {
    if (secId === 'triggers') return Boolean(state.trg.sel && state.trgOps.has(state.trg.sel));
    if (secId === 'dat') return state.dat.stack.length > 0;
    if (secId === 'chk') return Boolean(state.chk.sel && chkSection(state.chk.sel));
    if (secId === 'tbl') return Boolean(state.tbl.sel > 0 && tblItem(state.tbl.sel));
    if (secId === 'iscript') return state.isc.stack.length > 0;
    if (secId === 'ai') return state.ai.stack.length > 0;
    return false;
  }

  function secSelectedKey(secId) {
    if (secId === 'triggers') return state.trg.sel || '';
    if (secId === 'dat') {
      var ds = state.dat.stack;
      return ds.length && ds[0].t === state.dat.table ? String(ds[0].i) : '';
    }
    if (secId === 'chk') return state.chk.sel || '';
    if (secId === 'tbl') return state.tbl.sel > 0 ? String(state.tbl.sel) : '';
    if (secId === 'iscript') {
      var is0 = state.isc.stack[0];
      if (!is0) return '';
      if (state.isc.mode === 'ops') return is0.k === 'op' ? String(is0.op) : '';
      return is0.k === 'script' ? String(is0.s) : '';
    }
    if (secId === 'ai') {
      var ai0 = state.ai.stack[0];
      if (!ai0) return '';
      if (state.ai.mode === 'ops') return ai0.k === 'op' ? String(ai0.op) : '';
      return ai0.k === 'script' ? String(ai0.i) : '';
    }
    return '';
  }

  function secItemKey(secId, item) {
    if (!item) return '';
    if (secId === 'triggers') return item._key || '';
    if (secId === 'dat') return String(item.i);
    if (secId === 'chk') return item.id || '';
    if (secId === 'tbl') return String(item.n);
    if (secId === 'iscript') return state.isc.mode === 'ops' ? String(item.code) : String(item.id);
    if (secId === 'ai') return state.ai.mode === 'ops' ? String(item.num) : String(item.idx);
    return '';
  }

  function secActiveList(secId) {
    if (secId === 'triggers' && (state.trg.mode === 'layout' || state.trg.mode === 'topics')) return [];
    if (secId === 'iscript' && state.isc.mode === 'rules') return [];
    if (secId === 'ai' && state.ai.mode === 'rules') return [];
    if (secId === 'engine') return [];  // a page to read: the arrow keys scroll it
    return (state.sectionList && state.sectionList[secId]) || [];
  }

  function secItemPos(secId) {
    var list = secActiveList(secId);
    var key = secSelectedKey(secId);
    if (!key || !list.length) return { idx: -1, total: list.length };
    for (var i = 0; i < list.length; i++) {
      if (secItemKey(secId, list[i]) === key) return { idx: i, total: list.length };
    }
    return { idx: -1, total: list.length };
  }

  function secDetailHead(opts) {
    var pos = opts.pos || { idx: -1, total: 0 };
    var prevDis = pos.idx <= 0;
    var nextDis = pos.idx === -1 || pos.idx >= pos.total - 1;
    var posDesktop = pos.idx === -1 ? '' : ((pos.idx + 1).toLocaleString() + ' / ' + pos.total.toLocaleString());
    var posMobile = pos.idx === -1 ? '' : ((pos.idx + 1).toLocaleString() + '/' + pos.total.toLocaleString());
    var backLabel = opts.backLabel || '';
    var leftHtml;
    if (backLabel) {
      leftHtml =
        '<div class="detail-nav desktop-detail-nav sec-step-nav">' +
          '<button type="button" class="u-modal-back" ' + opts.backAttr + '>‹ ' + esc(backLabel) + '</button>' +
        '</div>' +
        '<button type="button" class="detail-back-btn mobile-only" ' + opts.backAttr + '>' +
          '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
            '<path d="M10 3.5L5.5 8 10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
          '</svg>' +
          '<span class="sec-back-label">' + esc(backLabel) + '</span>' +
        '</button>';
    } else {
      leftHtml =
        '<div class="detail-nav desktop-detail-nav">' +
          '<button type="button" class="icon-btn" data-sec-prev title="이전 행 (↑)" aria-label="이전 행"' + (prevDis ? ' disabled' : '') + '>' +
            '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
              '<path d="M4 10l4-4 4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>' +
          '</button>' +
          '<button type="button" class="icon-btn" data-sec-next title="다음 행 (↓)" aria-label="다음 행"' + (nextDis ? ' disabled' : '') + '>' +
            '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
              '<path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>' +
          '</button>' +
          '<span class="detail-pos">' + esc(posDesktop) + '</span>' +
        '</div>' +
        '<button type="button" class="detail-back-btn mobile-only" ' + opts.closeAttr + ' aria-label="목록으로 돌아가기">' +
          '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
            '<path d="M10 3.5L5.5 8 10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
          '</svg>' +
          '<span>목록</span>' +
        '</button>' +
        '<div class="detail-mobile-pager mobile-only">' +
          '<button type="button" class="detail-pager-btn" data-sec-prev aria-label="이전 행"' + (prevDis ? ' disabled' : '') + '>' +
            '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
              '<path d="M10 3.5L5.5 8 10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>' +
          '</button>' +
          '<span class="detail-pager-pos mono">' + esc(posMobile) + '</span>' +
          '<button type="button" class="detail-pager-btn" data-sec-next aria-label="다음 행"' + (nextDis ? ' disabled' : '') + '>' +
            '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
              '<path d="M6 3.5L10.5 8 6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>' +
          '</button>' +
        '</div>';
    }
    return (
      '<div class="detail-header trg-aside-head">' +
        leftHtml +
        '<button type="button" class="icon-btn desktop-detail-close" ' + opts.closeAttr + ' title="닫기 (Esc)" aria-label="상세 패널 닫기">' +
          '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
            '<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
          '</svg>' +
        '</button>' +
      '</div>'
    );
  }

  function secDetailTitleBlock(title, subHtml) {
    return (
      '<div class="detail-title-block trg-aside-title">' +
        '<h2 class="detail-title trg-detail-title">' + esc(title) + '</h2>' +
        (subHtml || '') +
      '</div>'
    );
  }

  function secNavHash(secId) {
    if (secId === 'dict') return getNavHash();
    if (secId === 'triggers') return 'triggers-' + state.trg.mode;
    if (secId === 'dat') return 'dat-' + state.dat.table;
    if (secId === 'chk') {
      var slug = state.chk.group ? chkGroupSlug(state.chk.group) : '';
      return slug ? ('chk-' + slug) : 'chk';
    }
    if (secId === 'tbl') return 'tbl';
    if (secId === 'iscript') return 'iscript-' + state.isc.mode;
    if (secId === 'ai') return 'ai-' + state.ai.mode;
    if (secId === 'engine') return 'engine-' + state.eng.doc;
    return secId;
  }

  function secItemHash(secId) {
    if (secId === 'dict') return (!els.detailPanel.hidden && state.selectedId) ? state.selectedId : getNavHash();
    if (secId === 'triggers') {
      var op = state.trg.sel ? state.trgOps.get(state.trg.sel) : null;
      return op ? ('triggers-' + op._kind + '-' + op.code) : secNavHash('triggers');
    }
    if (secId === 'dat') {
      var ds = state.dat.stack;
      return ds.length ? ('dat-' + ds[0].t + '-' + ds[0].i) : secNavHash('dat');
    }
    if (secId === 'chk') {
      var cs = chkSection(state.chk.sel);
      if (!cs) return secNavHash('chk');
      var slug = state.chk.group ? chkGroupSlug(state.chk.group) : '';
      return slug ? ('chk-' + slug + '-' + cs.id) : ('chk-' + cs.id);
    }
    if (secId === 'tbl') {
      return (state.tbl.sel > 0 && tblItem(state.tbl.sel)) ? ('tbl-' + state.tbl.sel) : 'tbl';
    }
    if (secId === 'iscript') {
      var ie = state.isc.stack[0];
      if (!ie) return secNavHash('iscript');
      if (ie.k === 'op') return 'iscript-ops-0x' + iscHex2(ie.op);
      return 'iscript-scripts-' + ie.s;
    }
    if (secId === 'ai') {
      var ae = state.ai.stack[0];
      if (!ae) return secNavHash('ai');
      if (ae.k === 'op') return 'ai-ops-' + ae.op;
      var sc = state.aiScripts[ae.i];
      return sc ? ('ai-scripts-' + sc.code) : secNavHash('ai');
    }
    if (secId === 'engine') return secNavHash('engine');
    return secId;
  }

  function parseSectionHash(raw) {
    if (!raw) return null;
    var exact = getSection(raw);
    if (exact && exact.id !== 'dict') return { sec: exact.id, bare: true };
    if (raw.indexOf('triggers-') === 0) {
      var tr = raw.slice(9);
      if (tr === 'layout' || tr === 'cond' || tr === 'act' || tr === 'topics') {
        return { sec: 'triggers', mode: (!state.isFull && tr === 'topics') ? 'layout' : tr, sel: '' };
      }
      var tm = /^(cond|act)-(\d+)$/.exec(tr);
      if (tm) {
        var tk = tm[1] + ':' + parseInt(tm[2], 10);
        return { sec: 'triggers', mode: tm[1], sel: state.trgOps.has(tk) ? tk : '' };
      }
      if (tr.indexOf('cond-') === 0) return { sec: 'triggers', mode: 'cond', sel: '' };
      if (tr.indexOf('act-') === 0) return { sec: 'triggers', mode: 'act', sel: '' };
      return { sec: 'triggers', sel: '' };
    }
    if (raw.indexOf('dat-') === 0) {
      var dr = raw.slice(4);
      var dd = dr.indexOf('-');
      var dt = dd < 0 ? dr : dr.slice(0, dd);
      var di = dd < 0 ? '' : dr.slice(dd + 1);
      if (!state.datTables.has(dt)) return { sec: 'dat', item: -1 };
      if (!di) return { sec: 'dat', table: dt, item: -1 };
      if (/^\d+$/.test(di)) {
        var dn = parseInt(di, 10);
        var tblObj = state.datTables.get(dt);
        return { sec: 'dat', table: dt, item: (dn >= 0 && dn < tblObj.rows) ? dn : -1 };
      }
      return { sec: 'dat', table: dt, item: -1 };
    }
    if (raw.indexOf('chk-') === 0) {
      var cr = raw.slice(4);
      var cd = cr.indexOf('-');
      if (cd >= 0) {
        var cg = chkGroupFromSlug(cr.slice(0, cd));
        var cid = cr.slice(cd + 1);
        if (cg !== null) {
          var cs = chkSection(cid);
          return { sec: 'chk', group: cg, sel: (cs && cs.group === cg) ? cs.id : '' };
        }
        return { sec: 'chk', group: '', sel: '' };
      }
      var cgOnly = chkGroupFromSlug(cr);
      if (cgOnly !== null) return { sec: 'chk', group: cgOnly, sel: '' };
      return { sec: 'chk', group: '', sel: chkSection(cr) ? cr : '' };
    }
    if (raw.indexOf('tbl-') === 0) {
      var tbr = raw.slice(4);
      if (/^\d+$/.test(tbr)) {
        var tn = parseInt(tbr, 10);
        return { sec: 'tbl', sel: tblItem(tn) ? tn : 0 };
      }
      return { sec: 'tbl', sel: 0 };
    }
    if (raw.indexOf('iscript-') === 0) {
      var ir = raw.slice(8);
      if (ir === 'scripts' || ir === 'ops' || ir === 'rules') return { sec: 'iscript', mode: ir, entry: null };
      if (ir.indexOf('scripts-') === 0) {
        var isStr = ir.slice(8);
        var isId = /^\d+$/.test(isStr) ? parseInt(isStr, 10) : -1;
        return { sec: 'iscript', mode: 'scripts', entry: state.iscById.has(isId) ? { k: 'script', s: isId } : null };
      }
      if (ir.indexOf('ops-') === 0) {
        var ioStr = ir.slice(4);
        var ioNum = /^0x[0-9a-f]+$/i.test(ioStr) ? parseInt(ioStr, 16) : (/^\d+$/.test(ioStr) ? parseInt(ioStr, 10) : -1);
        return { sec: 'iscript', mode: 'ops', entry: (ioNum >= 0 && state.iscOps[ioNum]) ? { k: 'op', op: ioNum } : null };
      }
      return { sec: 'iscript', entry: null };
    }
    if (raw.indexOf('ai-') === 0) {
      var ar = raw.slice(3);
      if (ar === 'scripts' || ar === 'ops' || ar === 'rules') return { sec: 'ai', mode: ar, entry: null };
      if (ar.indexOf('scripts-') === 0) {
        var asCode = ar.slice(8);
        var aSc = state.aiByCode[asCode];
        return { sec: 'ai', mode: 'scripts', entry: aSc ? { k: 'script', i: aSc.idx } : null };
      }
      if (ar.indexOf('ops-') === 0) {
        var aoStr = ar.slice(4);
        var aoNum = /^\d+$/.test(aoStr) ? parseInt(aoStr, 10) : -1;
        return { sec: 'ai', mode: 'ops', entry: (aoNum >= 0 && state.aiOps[aoNum]) ? { k: 'op', op: aoNum } : null };
      }
      return { sec: 'ai', entry: null };
    }
    if (raw.indexOf('engine-') === 0) return { sec: 'engine', doc: engData().docs[raw.slice(7)] ? raw.slice(7) : '' };
    return null;
  }

  // The panel narrows the list, rows wrap to other heights: the row in hand (else the first one in view) keeps its place on the
  // screen. DAT rows keep one height and its list has a scroll box of its own (datFit)
  function secHoldRow(secId) {
    var refs = state.sectionPanes && state.sectionPanes[secId];
    if (secId === 'dat' || trgIsCompact() || state.scrollLocked || state.section !== secId || !refs || !refs.body) return null;
    var inView = function (r) {
      var b = r.getBoundingClientRect();
      return b.bottom > 160 && b.top < window.innerHeight;
    };
    var key = state.sectionFocus && state.sectionFocus[secId];
    var row = key === '' || key === null || key === undefined ? null : refs.body.querySelector(secRowSelector(secId, key, false));
    if (!row) row = refs.body.querySelector('.trg-main tr.selected');  // closing: the key is gone by now
    if (!row || !inView(row)) row = Array.prototype.find.call(refs.body.querySelectorAll('.trg-main tbody > tr'), inView);
    if (!row) return null;
    var y = row.getBoundingClientRect().top;
    var place = function () {
      var d = row.isConnected ? row.getBoundingClientRect().top - y : 0;
      if (d) window.scrollBy(0, d);
    };
    return function () {
      place();
      if (!secHasDetail(secId)) requestAnimationFrame(place);  // closing goes back in history: the browser puts its old scroll place after this
    };
  }

  function secRefreshPanel(secId) {
    var hold = secHoldRow(secId);
    if (secId === 'triggers') trgRefreshPanel();
    else if (secId === 'dat') datRefreshPanel();
    else if (secId === 'chk') chkRefreshPanel();
    else if (secId === 'tbl') tblRefreshPanel();
    else if (secId === 'iscript') iscRefreshPanel();
    else if (secId === 'ai') aiRefreshPanel();
    syncLayoutClasses();
    if (hold) hold();
  }

  function secClearDetail(secId) {
    if (secId === 'triggers') { state.trg.sel = ''; state.trg.view = -1; }
    else if (secId === 'dat') { state.dat.stack = []; }
    else if (secId === 'chk') { state.chk.sel = ''; }
    else if (secId === 'tbl') { state.tbl.sel = 0; }
    else if (secId === 'iscript') { state.isc.stack = []; }
    else if (secId === 'ai') { state.ai.stack = []; }
    if (state.sectionFocus) state.sectionFocus[secId] = '';
    secRefreshPanel(secId);
    secSyncFocusUI(secId);
  }

  function secRowSelector(secId, key, compact) {
    var ek = CSS.escape(String(key));
    if (secId === 'triggers') return (compact ? '.trg-item' : 'tr') + '[data-trg-op="' + ek + '"]';
    if (secId === 'dat') return (compact ? '.dat-item' : 'tr') + '[data-dat-row="' + ek + '"]';
    if (secId === 'chk') return (compact ? '.chk-item' : 'tr') + '[data-chk-sec="' + ek + '"]';
    if (secId === 'tbl') return (compact ? '.tbl-item' : 'tr') + '[data-tbl-row="' + ek + '"]';
    if (secId === 'iscript') {
      var iAttr = state.isc.mode === 'ops' ? 'data-isc-opl' : 'data-isc-script';
      return (compact ? '.isc-item' : 'tr') + '[' + iAttr + '="' + ek + '"]';
    }
    if (secId === 'ai') {
      var aAttr = state.ai.mode === 'ops' ? 'data-ai-opl' : 'data-ai-script';
      return (compact ? '.isc-item' : 'tr') + '[' + aAttr + '="' + ek + '"]';
    }
    return '';
  }

  function secEnsureRowVisible(secId, key) {
    if (key === '' || key === null || key === undefined) return;
    var refs = state.sectionPanes && state.sectionPanes[secId];
    if (!refs || !refs.body) return;
    var sk = String(key);
    if (secId === 'dat') {
      var dIdx = -1;
      for (var i = 0; i < state.dat.list.length; i++) {
        if (String(state.dat.list[i].i) === sk) { dIdx = i; break; }
      }
      if (dIdx !== -1) {
        while (dIdx >= state.dat.shown && state.dat.shown < state.dat.list.length) datAppendBatch();
      }
    } else if (secId === 'tbl') {
      var tIdx = -1;
      for (var j = 0; j < state.tbl.list.length; j++) {
        if (String(state.tbl.list[j].n) === sk) { tIdx = j; break; }
      }
      if (tIdx !== -1) {
        while (tIdx >= state.tbl.shown && state.tbl.shown < state.tbl.list.length) tblAppendBatch();
      }
    }
    var sel = secRowSelector(secId, sk, trgIsCompact());
    var el = sel ? refs.body.querySelector(sel) : null;
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }

  function secSyncFocusUI(secId) {
    var refs = state.sectionPanes && state.sectionPanes[secId];
    if (!refs || !refs.body) return;
    var prev = refs.body.querySelectorAll('tr.kbd-focus');
    for (var i = 0; i < prev.length; i++) prev[i].classList.remove('kbd-focus');
    var fk = state.sectionFocus && state.sectionFocus[secId];
    if (!fk || fk === secSelectedKey(secId)) return;
    var sel = secRowSelector(secId, fk, false);
    var tr = sel ? refs.body.querySelector(sel) : null;
    if (tr) tr.classList.add('kbd-focus');
  }

  function secOpenItem(secId, spec, pushHistory, opener) {
    var fromOther = state.section !== secId;
    var wasOpen = !fromOther && secHasDetail(secId);
    var modeChanged = false;
    if (secId === 'triggers') {
      var op = state.trgOps.get(spec);
      if (!op) return;
      if (state.trg.mode !== op._kind) { state.trg.mode = op._kind; modeChanged = true; }
      state.trg.sel = op._key;
      state.trg.view = -1;
      state.trg.vq = '';
    } else if (secId === 'dat') {
      var dStack = Array.isArray(spec) ? spec : [spec];
      if (!dStack.length || !state.datTables.has(dStack[0].t)) return;
      if (state.dat.table !== dStack[0].t) { state.dat.table = dStack[0].t; modeChanged = true; }
      state.dat.stack = dStack;
    } else if (secId === 'chk') {
      var cs = chkSection(spec);
      if (!cs) return;
      if (state.chk.group && cs.group !== state.chk.group) { state.chk.group = ''; modeChanged = true; }
      state.chk.sel = cs.id;
    } else if (secId === 'tbl') {
      if (!tblItem(spec)) return;
      state.tbl.sel = spec;
    } else if (secId === 'iscript') {
      var iStack = Array.isArray(spec) ? spec : [spec];
      if (!iStack.length) return;
      var iMode = iStack[0].k === 'op' ? 'ops' : 'scripts';
      if (state.isc.mode !== iMode) { state.isc.mode = iMode; modeChanged = true; }
      state.isc.more = false;
      state.isc.stack = iStack;
    } else if (secId === 'ai') {
      var aStack = Array.isArray(spec) ? spec : [spec];
      if (!aStack.length) return;
      var aMode = aStack[0].k === 'op' ? 'ops' : 'scripts';
      if (state.ai.mode !== aMode) { state.ai.mode = aMode; modeChanged = true; }
      state.ai.more = false;
      state.ai.stack = aStack;
    } else {
      return;
    }

    state.sectionFocus[secId] = secSelectedKey(secId);
    if (fromOther) {
      setSection(secId, { updateHash: false });
    } else if (modeChanged) {
      renderSection(getSection(secId));
    } else {
      secRefreshPanel(secId);
    }
    secSyncFocusUI(secId);

    var hashVal = secItemHash(secId);
    if (pushHistory !== false) {
      if (!wasOpen) {
        pushOverlayEntry('sec-detail', opener || document.activeElement, hashVal);
        var dTop = state.overlayStack[state.overlayStack.length - 1];
        if (dTop && dTop.type === 'sec-detail') {
          dTop.sec = secId;
          if (fromOther) dTop.fromOther = true;
        }
      } else {
        replaceUrlHash(hashVal);
      }
    }
    syncLayoutClasses();
  }

  function closeSecDetail(secId, useHistory) {
    if (!secHasDetail(secId)) return;
    if (useHistory !== false) requestCloseOverlay('sec-detail');
    else closeOverlayDirect('sec-detail', false);
  }

  function secItemToSpec(secId, item) {
    if (secId === 'triggers') return item._key;
    if (secId === 'dat') return [{ t: state.dat.table, i: item.i }];
    if (secId === 'chk') return item.id;
    if (secId === 'tbl') return item.n;
    if (secId === 'iscript') return [state.isc.mode === 'ops' ? { k: 'op', op: item.code } : { k: 'script', s: item.id }];
    if (secId === 'ai') return [state.ai.mode === 'ops' ? { k: 'op', op: item.num } : { k: 'script', i: item.idx }];
    return null;
  }

  function secNavigateDetail(secId, delta) {
    var list = secActiveList(secId);
    if (!list.length) return;
    var pos = secItemPos(secId);
    if (pos.idx === -1) return;
    var nextIdx = pos.idx + delta;
    if (nextIdx < 0 || nextIdx >= list.length) return;
    var target = list[nextIdx];
    var spec = secItemToSpec(secId, target);
    if (spec === null) return;
    secOpenItem(secId, spec, true);
    secEnsureRowVisible(secId, secItemKey(secId, target));
  }

  function secMoveKeyboardFocus(secId, delta) {
    var list = secActiveList(secId);
    if (!list.length) return;
    if (secHasDetail(secId)) {
      secNavigateDetail(secId, delta);
      return;
    }
    var fk = (state.sectionFocus && state.sectionFocus[secId]) || '';
    var curIdx = -1;
    if (fk) {
      for (var i = 0; i < list.length; i++) {
        if (secItemKey(secId, list[i]) === fk) { curIdx = i; break; }
      }
    }
    var nextIdx = curIdx === -1
      ? (delta > 0 ? 0 : list.length - 1)
      : Math.max(0, Math.min(list.length - 1, curIdx + delta));
    var target = list[nextIdx];
    var nextKey = secItemKey(secId, target);
    state.sectionFocus[secId] = nextKey;
    secEnsureRowVisible(secId, nextKey);
    secSyncFocusUI(secId);
  }

  function secSetSidebar(secId, changeFn, opts) {
    var options = opts || {};
    detachDetailOverlays();
    changeFn();
    state.sectionFocus[secId] = '';
    var sec = getSection(secId);
    if (sec && state.section === secId) renderSection(sec);
    if (!state.scrollLocked) pageToTop();
    if (options.updateHash !== false) {
      var h = secNavHash(secId);
      if (options.replaceHash) replaceUrlHash(h);
      else setUrlHash(h);
    }
    syncLayoutClasses();
  }

  function applySectionHash(p) {
    var secId = p.sec;
    var secChanged = state.section !== secId;
    var sideChanged = false;
    var itemChanged = false;
    var hasItem = false;

    if (secId === 'triggers') {
      var trgMode = p.mode || (p.bare ? 'cond' : state.trg.mode);
      if (trgMode !== state.trg.mode) { state.trg.mode = trgMode; sideChanged = true; }
      var nextTrgSel = p.sel || '';
      if (nextTrgSel !== state.trg.sel || state.trg.view !== -1) {
        state.trg.sel = nextTrgSel;
        state.trg.view = -1;
        state.trg.vq = '';
        itemChanged = true;
      }
      hasItem = Boolean(state.trg.sel);
    } else if (secId === 'dat') {
      var defDat = state.datTables.has('units') ? 'units' : state.dat.table;
      var datTbl = p.table || (p.bare ? defDat : state.dat.table);
      if (datTbl !== state.dat.table) { state.dat.table = datTbl; sideChanged = true; }
      var nextDat = (p.table && p.item >= 0) ? [{ t: p.table, i: p.item }] : [];
      var curDatKey = secSelectedKey('dat');
      var nextDatKey = nextDat.length ? String(nextDat[0].i) : '';
      if (curDatKey !== nextDatKey || state.dat.stack.length !== nextDat.length) {
        state.dat.stack = nextDat;
        itemChanged = true;
      }
      hasItem = nextDat.length > 0;
    } else if (secId === 'chk') {
      var chkGrp = p.group !== undefined ? p.group : (p.bare ? '' : state.chk.group);
      if (chkGrp !== state.chk.group) { state.chk.group = chkGrp; sideChanged = true; }
      var nextChkSel = p.sel || '';
      if (nextChkSel !== state.chk.sel) { state.chk.sel = nextChkSel; itemChanged = true; }
      hasItem = Boolean(state.chk.sel);
    } else if (secId === 'tbl') {
      var nextTblSel = p.sel || 0;
      if (nextTblSel !== state.tbl.sel) { state.tbl.sel = nextTblSel; itemChanged = true; }
      hasItem = state.tbl.sel > 0;
    } else if (secId === 'iscript') {
      var iscMode = p.mode || (p.bare ? 'scripts' : state.isc.mode);
      if (iscMode !== state.isc.mode) { state.isc.mode = iscMode; sideChanged = true; }
      var nextIsc = p.entry ? [p.entry] : [];
      var curIsc = state.isc.stack[0];
      var iscDiff = (nextIsc.length !== state.isc.stack.length) ||
        (nextIsc.length && (!curIsc || curIsc.k !== nextIsc[0].k || curIsc.s !== nextIsc[0].s || curIsc.op !== nextIsc[0].op));
      if (iscDiff) { state.isc.stack = nextIsc; state.isc.more = false; itemChanged = true; }
      hasItem = nextIsc.length > 0;
    } else if (secId === 'ai') {
      var aiMode = p.mode || (p.bare ? 'scripts' : state.ai.mode);
      if (aiMode !== state.ai.mode) { state.ai.mode = aiMode; sideChanged = true; }
      var nextAi = p.entry ? [p.entry] : [];
      var curAi = state.ai.stack[0];
      var aiDiff = (nextAi.length !== state.ai.stack.length) ||
        (nextAi.length && (!curAi || curAi.k !== nextAi[0].k || curAi.i !== nextAi[0].i || curAi.op !== nextAi[0].op));
      if (aiDiff) { state.ai.stack = nextAi; state.ai.more = false; itemChanged = true; }
      hasItem = nextAi.length > 0;
    } else if (secId === 'engine') {
      if (p.doc && p.doc !== state.eng.doc) { state.eng.doc = p.doc; state.eng.y = 0; sideChanged = true; }
    }

    if (secChanged) {
      setSection(secId, { updateHash: false });
      if (secId === 'engine') engKeepPlace(state.eng.y);
    } else if (sideChanged) {
      detachDetailOverlays();
      renderSection(getSection(secId));
    } else if (itemChanged) {
      if (!hasItem) detachDetailOverlays();
      secRefreshPanel(secId);
    } else {
      return;
    }
    if (hasItem) {
      var selKey = secSelectedKey(secId);
      state.sectionFocus[secId] = selKey;
      secEnsureRowVisible(secId, selKey);
    }
    syncLayoutClasses();
  }

  /* v3.37 Engine section on the site: the documents of engine_text.txt (engineDocs) in the language of the screen, and the
     full edition's evidence. The figures are the block after this one. en.json has one table per document (engine-pool: a
     Korean word may read otherwise in another document) and the tab's common one (engine); a document is turned into English
     as data before it is drawn, so every figure is laid out for the words it shows. */
  // A step holds only what it changed: the rest is the step's before it
  function engData() {
    var d = state.data && state.data.engineDocs;
    if (!d) return { groups: [], docs: {} };
    if (!state.eng.doc) {
      state.eng.doc = d.groups[0].docs[0];
      Object.keys(d.docs).forEach(function (slug) {
        d.docs[slug].scenes.forEach(function (s) {
          var states = (s.fig && s.fig.states) || [];
          for (var i = 1; i < states.length; i++) states[i] = Object.assign({}, states[i - 1], states[i]);
        });
      });
    }
    return d;
  }

  function engDoc() {
    var doc = engData().docs[state.eng.doc] || null;
    if (!doc || I18N.lang !== 'en' || !I18N.en) return doc;
    if (!state.eng.en[doc.slug]) state.eng.en[doc.slug] = engEnglish(doc);
    return state.eng.en[doc.slug];
  }

  // A text of the open document in the screen's language: its own table, the common one, a name of two parts (box/field) part by part
  function engTr(ko, vals) {
    var s = ko;
    if (I18N.lang === 'en' && I18N.en && HANGUL.test(ko)) {
      s = (I18N.en['engine-' + state.eng.doc] || {})[ko] || (I18N.en.engine || {})[ko] || ko;
      var cut = s === ko ? ko.indexOf('/') : -1;
      if (cut > 0) s = engTr(ko.slice(0, cut)) + '/' + engTr(ko.slice(cut + 1));
    }
    return tr(s, vals, 'engine');
  }

  // Every text of a document, names and what points at them alike (the evidence is the full edition's and stays as written)
  function engEnglish(x) {
    if (typeof x === 'string') return engTr(x);
    if (Array.isArray(x)) return x.map(engEnglish);
    if (!x || typeof x !== 'object') return x;
    var out = {};
    Object.keys(x).forEach(function (k) { out[engTr(k)] = k === 'src' ? x[k] : engEnglish(x[k]); });
    return out;
  }

  // The language changed: the open document is drawn again, every figure at its step, the scene that was read in its place
  function engRelang() {
    var pane = state.section === 'engine' && state.sectionPanes ? state.sectionPanes.engine.pane : null;
    if (!pane || !state.data) return;
    var top = function (el) { return el.getBoundingClientRect().top; };
    var steps = [].map.call(pane.querySelectorAll('[data-eng-scene]'), function (el) { return el.getAttribute('data-eng-at'); });
    var read = [].filter.call(pane.querySelectorAll('.eng-scene'), function (el) { return top(el) <= 120; }).length - 1;
    var was = read < 0 ? 0 : top(pane.querySelectorAll('.eng-scene')[read]);
    renderSection(getSection('engine'));
    pane.querySelectorAll('[data-eng-scene]').forEach(function (el, i) {
      if (!steps[i]) return;
      el.setAttribute('data-eng-at', steps[i]);
      engDraw(el, engDoc().scenes[i], false);
    });
    if (read >= 0) window.scrollBy(0, top(pane.querySelectorAll('.eng-scene')[read]) - was);
  }

  // Full edition: where every sentence of a scene comes from, folded. src = [sentence, level, ledger numbers and engine places]
  function engEvidence(scene) {
    if (!state.isFull || !scene.src) return '';
    return '<details class="internal-details eng-src" data-tr-skip><summary class="internal-summary">' + engData().levels[3] +
        ' <span class="internal-cnt mono">(' + scene.src.length + ')</span></summary><div class="eng-src-list">' +
      scene.src.map(function (s) {
        return '<div class="eng-src-row"><span class="eng-src-l is-' + s[1] + '">' + esc(engData().levels[s[1]]) + '</span><span>' + esc(s[0]) + '</span><span class="eng-src-id mono">' + esc(s[2]) + '</span></div>';
      }).join('') + '</div></details>';
  }

  /* Engine section: how the engine works, one document at a time (engine_text.txt). A document is a list of scenes, a
     scene is one figure and its text. The figures are drawn here from the data, one function per kind; a figure with steps
     redraws its state and lights what the step changed. Links open the dictionary window over the document. */
  var ENG_KIND_FN = { chain: engDrawChain, cells: engDrawCells, strip: engDrawStrip, gate: engDrawGate, map: engDrawMap, calc: engDrawCalc, link: engDrawLink, grid: engDrawGrid, stack: engDrawStack, check: engDrawDolmen };
  var ENG_SIZES = [
    { nw: 92, nh: 46, gap: 52, chip: 90, cg: 34, ell: 28, tags: true },
    { nw: 80, nh: 44, gap: 44, chip: 86, cg: 30, ell: 26, tags: true },
    { nw: 66, nh: 42, gap: 38, chip: 80, cg: 24, ell: 22, tags: true },
    { nw: 54, nh: 40, gap: 20, chip: 74, cg: 18, ell: 16, tags: false },
    { nw: 46, nh: 40, gap: 17, chip: 70, cg: 15, ell: 12, tags: false }
  ];

  function engItems() {
    var out = [];
    engData().groups.forEach(function (g) { g.docs.forEach(function (s) { out.push(engData().docs[s]); }); });
    return out;
  }

  function engSummary() {
    return engTr('{n}편', { n: engItems().length });
  }

  function engScope() {
    var heads = {};
    var items = [];
    engData().groups.forEach(function (g) {
      g.docs.forEach(function (s, i) {
        if (!i) heads[s] = g.title;
        items.push([s, engData().docs[s].title]);
      });
    });
    return { title: 'Engine', attr: 'data-eng-doc', cur: state.eng.doc, mono: false, items: items, heads: heads };
  }

  // A group's title folds its documents; all are open at first
  function engSidebar() {
    return engData().groups.map(function (g) {
      var shut = Boolean(state.eng.shut[g.title]);
      return '<button type="button" class="nav-section-title eng-side-group" data-eng-fold="' + esc(g.title) + '" aria-expanded="' + !shut + '">' +
          '<span>' + esc(g.title) + '</span><span class="scope-caret" aria-hidden="true">▾</span></button>' +
        (shut ? '' : sideItems(g.docs.map(function (s) { return [s, engData().docs[s].title]; }), 'data-eng-doc', state.eng.doc));
    }).join('');
  }

  // The document on screen is always in sight in the list: its group open, the list scrolled to it
  function engShowInSide(refs) {
    var g = engData().groups.filter(function (x) { return x.docs.indexOf(state.eng.doc) !== -1; })[0];
    if (g && state.eng.shut[g.title]) {
      state.eng.shut[g.title] = false;
      refs.side.innerHTML = engSidebar();
    }
    var on = refs.side.querySelector('.nav-item.active');
    var box = refs.sideEl.querySelector('.sidebar-nav');
    if (!on || !box.clientHeight) return;
    var a = on.getBoundingClientRect();
    var b = box.getBoundingClientRect();
    if (a.top < b.top + 40) box.scrollTop -= b.top + 40 - a.top;
    else if (a.bottom > b.bottom - 16) box.scrollTop += a.bottom - b.bottom + 16;
  }

  // 0x628438 and CUnit+0x04 become links to their dictionary rows; `…` stays plain
  function engFieldId(t) {
    var m = /^(CUnit|CSprite|CImage|CBullet|COrder)\+0x([0-9A-F]+)$/.exec(t);
    if (m) {
      var id = m[1].toLowerCase() + '-' + m[2].toLowerCase();
      return state.rowById.has(id) ? id : '';
    }
    var a = t.replace(/^0x/i, '').toLowerCase();
    for (var i = 0; i < state.rows.length; i++) if (state.rows[i].a === a) return state.rows[i].id;
    return '';
  }

  function engLink(t, cls) {
    var id = engFieldId(t);
    return id
      ? '<button type="button" class="trg-addr' + (cls ? ' ' + cls : '') + '" data-eng-row="' + esc(id) + '">' + esc(t) + '</button>'
      : '<span class="mono' + (cls ? ' ' + cls : '') + '">' + esc(t) + '</span>';
  }

  function engText(t) {
    return engTr(t).split('`').map(function (part, i) {
      if (i % 2) return '<span class="mono">' + esc(part.replace(/ ÷ /g, '\u00a0÷\u00a0')) + '</span>';
      return esc(part).replace(/(\(?)((?:CUnit|CSprite|CImage|CBullet|COrder)\+0x[0-9A-F]+|0x[0-9A-Fa-f]{6,8}\b)([^\s0(]*)/g, function (_, a, m, z) {
        return a || z ? '<span class="eng-nb">' + a + engLink(m) + z + '</span>' : engLink(m);
      });
    }).join('');
  }

  // A small table among the text; its first row names the columns
  function engRowsTable(rows) {
    return '<table class="eng-rows">' + rows.map(function (r, i) {
      return '<tr>' + r.map(function (c) { return (i ? '<td>' : '<th>') + engText(c) + (i ? '</td>' : '</th>'); }).join('') + '</tr>';
    }).join('') + '</table>';
  }

  // A picture of the screen among the text, never over its own size
  function engPic(p) {
    return '<figure class="eng-pic"><img src="pic/' + esc(p.pic) + '" width="' + p.w + '" height="' + p.h + '" alt="' + esc(engTr(p.text)) + '" loading="lazy"><figcaption>' + engText(p.text) + '</figcaption></figure>';
  }

  function engRefs(doc) {
    var seen = {};
    var out = [];
    var add = function (t) {
      var id = t ? engFieldId(t) : '';
      if (id && !seen[id]) { seen[id] = true; out.push(id); }
    };
    var scan = function (t) {
      t.split('`').forEach(function (part, i) {
        if (!(i % 2)) (part.match(/(CUnit|CSprite|CImage|CBullet|COrder)\+0x[0-9A-F]+|0x[0-9A-Fa-f]{6,8}\b/g) || []).forEach(add);
      });
    };
    doc.scenes.forEach(function (sc) {
      if (sc.fig && sc.fig.kind === 'chain') sc.fig.states.forEach(function (st) {
        st.lanes.forEach(function (l) { add(l.head); add(l.tail); });
        if (st.text) scan(st.text);
      });
      else if (sc.fig && sc.fig.kind === 'cells') sc.fig.cells.forEach(function (c) { add(c.f); });
      else if (sc.fig) scan(JSON.stringify(sc.fig));
      sc.text.forEach(function (t) { scan(typeof t === 'string' ? t : t.pic ? t.text : t.join('|')); });
    });
    return out;
  }

  // The documents that speak of a dictionary row (its detail links back to them)
  function engLinks(rowId) {
    if (state.section === 'engine') return '';
    return engItems().filter(function (d) { return engRefs(d).indexOf(rowId) !== -1; }).map(function (d) {
      return '<button type="button" class="trg-val-link topic-link" data-tr-sec="engine" data-eng-go="' + esc(d.slug) + '">' + esc(d.title) + '<span class="topic-arrow"> ›</span></button>';
    }).join('');
  }

  function engRender() {
    var doc = engDoc();
    if (!doc) return '';
    var ready = doc.scenes.some(function (s) { return s.fig; });
    if (!ready) {
      return '<article class="eng-doc"><h2 class="eng-title">' + esc(doc.title) + '</h2><div class="trg-card eng-plan">' +
        doc.scenes.map(function (s) {
          return '<div class="eng-plan-row"><span>' + esc(s.title) + '</span><span class="eng-plan-kind">' + esc(s.kind) + '</span></div>';
        }).join('') + '</div></article>';
    }
    var html = '<article class="eng-doc"><h2 class="eng-title">' + esc(doc.title) + '</h2>';
    doc.scenes.forEach(function (s, i) {
      var steps = s.fig && s.fig.states && s.fig.states.length > 1 ? s.fig.states : null;
      var body = '';
      if (steps) {
        body += '<ol class="eng-steps">' + steps.map(function (st, k) {
          return '<li class="eng-step" data-eng-step="' + k + '" tabindex="0" role="button"><span class="trg-num">' + (k + 1) + '</span><span>' + engText(st.text) + '</span></li>';
        }).join('') + '</ol>';
      }
      body += s.text.map(function (t) { return typeof t === 'string' ? '<p class="eng-p">' + engText(t) + '</p>' : t.pic ? engPic(t) : engRowsTable(t); }).join('');
      html +=
        '<section class="eng-scene" id="eng-' + esc(doc.slug) + '-' + (i + 1) + '" data-eng-scene="' + i + '">' +
          '<h3 class="eng-scene-title">' + esc(s.title) + '</h3>' +
          '<div class="eng-scene-body">' +
            '<div class="eng-fig" role="group" aria-label="' + esc(s.title) + '"><div class="eng-canvas"></div>' +
              (steps
                ? '<div class="eng-pager"><button type="button" class="icon-btn" data-eng-move="-1" aria-label="이전 단계"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8 10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
                  '<span class="eng-pager-n"></span><button type="button" class="icon-btn" data-eng-move="1" aria-label="다음 단계"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>'
                : '') +
            '</div>' +
            '<div class="eng-side">' + body + '</div>' +
          '</div>' + engEvidence(s) +
        '</section>';
    });
    return html + '</article>';
  }

  function engScene(el) {
    var sec = el.closest('[data-eng-scene]');
    return sec ? { el: sec, i: parseInt(sec.getAttribute('data-eng-scene'), 10) } : null;
  }

  function engAfterRender(refs) {
    engBind();
    engShowInSide(refs);
    var doc = engDoc();
    if (state.eng.ro) state.eng.ro.disconnect();
    state.eng.ro = new ResizeObserver(function (list) {
      list.forEach(function (en) {
        var sc = engScene(en.target);
        if (sc && en.target._w !== en.target.clientWidth) engDraw(sc.el, doc.scenes[sc.i], false);
      });
    });
    refs.body.querySelectorAll('.eng-canvas').forEach(function (c) {
      var sc = engScene(c);
      engDraw(sc.el, doc.scenes[sc.i], false);
      state.eng.ro.observe(c);
    });
  }

  function engDraw(el, scene, animate) {
    var canvas = el.querySelector('.eng-canvas');
    var k = parseInt(el.getAttribute('data-eng-at') || '0', 10);
    canvas._w = canvas.clientWidth;
    if (!canvas._w || !scene.fig) return;
    ENG_KIND_FN[scene.fig.kind](canvas, scene.fig, k, animate);
    el.querySelectorAll('.eng-step').forEach(function (li, i) {
      li.classList.toggle('is-on', i === k);
      li.setAttribute('aria-pressed', String(i === k));
    });
    var n = el.querySelector('.eng-pager-n');
    if (n) {
      n.textContent = (k + 1) + ' / ' + scene.fig.states.length;
      el.querySelector('[data-eng-move="-1"]').disabled = k === 0;
      el.querySelector('[data-eng-move="1"]').disabled = k === scene.fig.states.length - 1;
    }
  }

  function engStep(el, k) {
    var doc = engDoc();
    var scene = doc.scenes[engScene(el).i];
    var sec = engScene(el).el;
    var last = scene.fig.states.length - 1;
    k = Math.max(0, Math.min(last, k));
    if (k === parseInt(sec.getAttribute('data-eng-at') || '0', 10)) return;
    sec.setAttribute('data-eng-at', String(k));
    engDraw(sec, scene, true);
  }

  function engArrow(x1, y1, x2, y2, cls) {
    var len = Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1));
    var ux = (x2 - x1) / len;
    var uy = (y2 - y1) / len;
    var bx = x2 - ux * 6;
    var by = y2 - uy * 6;
    return '<g class="eng-arrow' + (cls ? ' ' + cls : '') + '"><line x1="' + x1 + '" y1="' + y1 + '" x2="' + bx + '" y2="' + by + '"/>' +
      '<polygon points="' + x2 + ',' + y2 + ' ' + (bx - uy * 3.5) + ',' + (by + ux * 3.5) + ' ' + (bx + uy * 3.5) + ',' + (by - ux * 3.5) + '"/></g>';
  }

  // Every pointer of a state: who points to whom
  function engPointers(st) {
    var out = {};
    st.lanes.forEach(function (l, li) {
      if (l.head) out['h' + li + '>' + (l.nodes.length ? l.nodes[0] : '0')] = true;
      if (l.tail) out['t' + li + '>' + (l.nodes.length ? l.nodes[l.nodes.length - 1] : '0')] = true;
      for (var i = 0; i + 1 < l.nodes.length; i++) {
        out['n' + l.nodes[i] + '>' + l.nodes[i + 1]] = true;
        out['p' + l.nodes[i + 1] + '>' + l.nodes[i]] = true;
      }
    });
    return out;
  }

  // Where every slot of a state is: its list, or '~' between the lists
  function engPlaces(st) {
    var out = {};
    st.lanes.forEach(function (l) { l.nodes.forEach(function (n) { if (n !== '…') out[n] = l.name; }); });
    if (st.float) out[st.float.slot] = '~';
    return out;
  }

  /* What a step changed: the pointers the engine wrote and the slots that went to another list. A slot that only came
     out of the '…' was linked all along, so its pointers are not new. */
  function engChanges(was, st) {
    if (!was) return { moved: {}, fresh: function () { return ''; } };
    var old = engPointers(was);
    var before = engPlaces(was);
    var now = engPlaces(st);
    var moved = {};
    Object.keys(now).forEach(function (n) { if (before[n] !== undefined && before[n] !== now[n]) moved[n] = true; });
    return {
      moved: moved,
      fresh: function (key, a, b) {
        if (old[key]) return '';
        if ([a, b].some(function (n) { return n && n !== '…' && n !== '0' && before[n] === undefined; })) return '';
        if (a === '…' || b === '…') return moved[a] || moved[b] ? 'is-new' : '';
        return 'is-new';
      }
    };
  }

  function engLaneWidth(l, z) {
    var w = z.chip + z.cg;
    if (l.head && l.tail) w += z.chip + z.cg;
    l.nodes.forEach(function (n, i) { w += (n === '…' ? z.ell : z.nw) + (i ? z.gap : 0); });
    return w;
  }

  /* One state of a chain figure: the place of every slot, the arrows, the addresses. Wide: one row per list; narrow with
     two lists: one column per list. */
  function engChainLayout(fig, k, z, tall, W) {
    var st = fig.states[k];
    var hasFloat = fig.states.some(function (s) { return s.float; });
    var ch = engChanges(k > 0 ? fig.states[k - 1] : fig.before, st);
    var pos = {};
    var svg = '';
    var over = '';
    var top = fig.table ? 74 : 0;
    var H = 0;
    var tagged = !z.tags && !tall;
    var chip = function (t, x, y) {
      over += '<span class="eng-chip" style="left:' + x + 'px;top:' + y + 'px;width:' + z.chip + 'px">' + engLink(t) + '</span>';
    };
    var zero = function (x, y) { over += '<span class="eng-zero" style="left:' + x + 'px;top:' + (y - 8) + 'px">0</span>'; };
    var tag = function (t, cls, x, y) {
      over += '<span class="eng-tag' + cls + '" style="left:' + x + 'px;top:' + y + 'px">' + engLink(t).replace('CUnit+', '+') + '</span>';
    };
    var title = function (l, x, y, mid) {
      over += '<span class="eng-lane-name' + (mid ? ' is-mid' : '') + '" style="left:' + x + 'px;top:' + y + 'px">' + esc(l.name) +
        (l.note ? '<span class="eng-lane-note">' + esc(l.note) + '</span>' : '') + '</span>';
    };
    if (!tall) {
      var y0 = top;
      st.lanes.forEach(function (l, li) {
        var cy = y0 + 24 + z.nh / 2;
        var x = z.chip + z.cg;
        var first = l.nodes[0];
        var last = l.nodes[l.nodes.length - 1];
        title(l, 0, y0, false);
        // a list known only by its last slot keeps that address in front
        chip(l.head || l.tail, 0, cy - 13);
        svg += engArrow(z.chip + 4, cy, x - 4, cy, st.point === l.name ? 'is-new' : l.head ? ch.fresh('h' + li + '>' + (first || '0'), '', first) : ch.fresh('t' + li + '>' + (last || '0'), '', last));
        if (!l.nodes.length) zero(x + 2, cy);
        l.nodes.forEach(function (n, i) {
          var w = n === '…' ? z.ell : z.nw;
          var nx = l.nodes[i + 1];
          pos[n === '…' ? '…' + li : n] = { x: x, y: cy - z.nh / 2, w: w, h: z.nh, tint: l.tint, ell: n === '…' };
          if (nx !== undefined) {
            svg += engArrow(x + w + 4, cy - 6, x + w + z.gap - 4, cy - 6, ch.fresh('n' + n + '>' + nx, n, nx));
            svg += engArrow(x + w + z.gap - 4, cy + 6, x + w + 4, cy + 6, ch.fresh('p' + nx + '>' + n, n, nx));
            if (!tagged) {
              tagged = true;
              tag('CUnit+0x04', '', x + w + z.gap / 2, cy - 25);
              tag('CUnit+0x00', '', x + w + z.gap / 2, cy + 10);
            }
          }
          x += w + z.gap;
        });
        if (l.head && l.tail && l.nodes.length) {
          x += z.cg - z.gap;
          chip(l.tail, x, cy - 13);
          svg += engArrow(x - 4, cy, x - z.cg + 4, cy, ch.fresh('t' + li + '>' + last, '', last));
        }
        y0 += 24 + z.nh + (hasFloat && !li ? 38 : 20);
      });
      H = y0 - 20;
      if (st.float) {
        pos[st.float.slot] = { x: z.chip + z.cg + z.nw + z.gap, y: top + 24 + z.nh + 9, w: z.nw, h: z.nh, tint: st.float.tint, note: st.float.text };
      }
      return { pos: pos, svg: svg, over: over, H: H, moved: ch.moved };
    }
    var cw = Math.floor((W - 16) / 2);
    var vg = 26;
    var nh = 38;
    var nw = Math.min(100, cw);
    st.lanes.forEach(function (l, li) {
      var cx = li * (cw + 16) + Math.floor(cw / 2);
      var y = top;
      var last = l.nodes[l.nodes.length - 1];
      title({ name: l.name }, cx, y, true);
      y += 22;
      chip(l.head, cx - z.chip / 2, y);
      y += 26 + vg;
      svg += engArrow(cx, y - vg + 4, cx, y - 4, st.point === l.name ? 'is-new' : ch.fresh('h' + li + '>' + (l.nodes[0] || '0'), '', l.nodes[0]));
      l.nodes.forEach(function (n, i) {
        var h = n === '…' ? 16 : nh;
        var nx = l.nodes[i + 1];
        pos[n === '…' ? '…' + li : n] = { x: cx - nw / 2, y: y, w: nw, h: h, tint: l.tint, ell: n === '…' };
        if (nx !== undefined) {
          svg += engArrow(cx - 6, y + h + 3, cx - 6, y + h + vg - 3, ch.fresh('n' + n + '>' + nx, n, nx));
          svg += engArrow(cx + 6, y + h + vg - 3, cx + 6, y + h + 3, ch.fresh('p' + nx + '>' + n, n, nx));
          if (!tagged) {
            tagged = true;
            tag('CUnit+0x04', ' is-left', cx - 14, y + h + vg / 2 - 8);
            tag('CUnit+0x00', ' is-right', cx + 14, y + h + vg / 2 - 8);
          }
        }
        y += h + vg;
      });
      if (l.tail) {
        chip(l.tail, cx - z.chip / 2, y);
        svg += engArrow(cx, y - 4, cx, y - vg + 4, ch.fresh('t' + li + '>' + last, '', last));
        y += 26;
      } else y -= vg;
      H = Math.max(H, y);
    });
    if (hasFloat) {
      var most = Math.max.apply(null, fig.states.map(function (s) { return s.lanes[0].nodes.length; }));
      var fy = top + 48 + vg + most * (nh + vg);
      if (st.float) pos[st.float.slot] = { x: Math.floor(cw / 2) - nw / 2, y: fy, w: nw, h: nh, tint: st.float.tint, note: st.float.text, under: true };
      H = Math.max(H, fy + nh + 20);
    }
    return { pos: pos, svg: svg, over: over, H: H, moved: ch.moved };
  }

  function engTable(fig, W) {
    if (!fig.table) return '';
    var slots = W < 560 ? fig.table.slots.slice(0, 2).concat(['…'], fig.table.slots.slice(-4)) : fig.table.slots;
    var used = {};
    fig.states[0].lanes.forEach(function (l) { if (l.tint !== 'free') l.nodes.forEach(function (n) { used[n] = true; }); });
    return '<div class="eng-table"><div class="eng-table-name">' + esc(fig.table.name) + '<span class="mono">' + esc(fig.table.base) + '</span></div><div class="eng-table-row">' +
      slots.map(function (n) { return '<span class="eng-slot' + (n === '…' ? ' is-ell' : used[n] ? ' is-use' : '') + '">' + esc(n) + '</span>'; }).join('') + '</div></div>';
  }

  /* Linked lists. The size of the slots follows the width alone, so every figure of a page has the same slots. A slot is
     kept by its number: a step moves the slot itself. */
  function engDrawChain(canvas, fig, k, animate) {
    var W = canvas.clientWidth;
    var st = fig.states[k];
    var need = Math.max.apply(null, fig.states.map(function (s) { return s.lanes.length; }));
    var z = ENG_SIZES.filter(function (s) { return 2 * s.chip + 2 * s.cg + 4 * s.nw + s.ell + 4 * s.gap <= W; })[0];
    var tall = !z && need <= 2;
    if (!z) {
      z = tall ? ENG_SIZES[2] : ENG_SIZES.filter(function (s) {
        return fig.states.every(function (x) { return x.lanes.every(function (l) { return engLaneWidth(l, s) <= W; }); });
      })[0] || ENG_SIZES[ENG_SIZES.length - 1];
    }
    var cur = engChainLayout(fig, k, z, tall, W);
    // the figure keeps the height of its tallest state
    var H = Math.max.apply(null, fig.states.map(function (_, i) { return engChainLayout(fig, i, z, tall, W).H; }));
    if (!animate || !canvas._nodes) {
      var all = {};
      fig.states.forEach(function (s) {
        s.lanes.forEach(function (l, li) { l.nodes.forEach(function (n) { all[n === '…' ? '…' + li : n] = true; }); });
        if (s.float) all[s.float.slot] = true;
      });
      canvas.innerHTML = '<div class="eng-static"></div><svg class="eng-svg" aria-hidden="true"></svg><div class="eng-nodes"></div><div class="eng-over"></div>';
      canvas._nodes = {};
      Object.keys(all).forEach(function (n) {
        var d = document.createElement('div');
        d.className = 'eng-node';
        canvas.querySelector('.eng-nodes').appendChild(d);
        canvas._nodes[n] = d;
      });
    }
    canvas.style.height = H + 'px';
    canvas.classList.toggle('is-tall', tall);
    canvas.querySelector('.eng-static').innerHTML = engTable(fig, W);
    canvas.querySelector('.eng-over').innerHTML = cur.over;
    var s = canvas.querySelector('.eng-svg');
    s.setAttribute('width', W);
    s.setAttribute('height', H);
    s.innerHTML = cur.svg;
    if (animate) {
      s.classList.remove('is-in');
      void s.getBoundingClientRect();
      s.classList.add('is-in');
    }
    Object.keys(canvas._nodes).forEach(function (n) {
      var d = canvas._nodes[n];
      var p = cur.pos[n];
      if (!p) {
        d.classList.add('is-off');
        return;
      }
      var unit = p.tint !== 'free' && fig.units[n] ? fig.units[n] : '';
      var mark = st.marks[n] || '';
      d.className = 'eng-node is-' + p.tint + (p.ell ? ' is-ell' : '') + (cur.moved[n] || mark ? ' is-on' : '');
      d.style.width = p.w + 'px';
      d.style.height = p.h + 'px';
      d.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
      d.innerHTML = p.ell ? '…'
        : '<span class="eng-node-n mono">' + esc(n) + '</span>' + (unit ? '<span class="eng-node-u">' + esc(unit) + '</span>' : '') +
          (mark ? '<span class="eng-mark">' + esc(mark) + '</span>' : '') +
          (p.note ? '<span class="eng-note' + (p.under ? ' is-under' : '') + '">' + esc(p.note) + '</span>' : '');
    });
  }

  /* Fields of one record at two moments: the same fields side by side, what became of each under it */
  function engDrawCells(canvas, fig) {
    var W = canvas.clientWidth;
    var head = function (c) {
      var id = engFieldId(c.f);
      var r = id ? state.rowById.get(id) : null;
      return '<div class="eng-c-head">' + engLink(c.f).replace('CUnit+', '+') + '<span>' + esc(r ? (I18N.lang === 'en' ? r.n : r.ko || r.n) : '') + '</span></div>';
    };
    if (W < 620) {
      canvas.innerHTML = '<div class="eng-c-list"><div class="eng-c-row is-top"><span></span><span>' + esc(fig.rows[0].split(', ').pop()) + '</span><span>' + esc(fig.rows[1].split(', ').pop()) + '</span></div>' +
        fig.cells.map(function (c) {
          return '<div class="eng-c-row">' + head(c) + '<div class="eng-c is-use">' + esc(c.a) + '</div><div class="eng-c is-' + c.s + '">' + esc(c.b) + '<small>' + esc(c.t) + '</small></div></div>';
        }).join('') + '</div>';
      return;
    }
    var off = fig.cells.map(function (c) { return parseInt(c.f.split('0x')[1], 16); });
    var cols = ['92px'];
    var line = function (fn, first, dots) {
      return first + fig.cells.map(function (c, i) { return (i && off[i] !== off[i - 1] + 4 ? '<div class="eng-c-gap">' + (dots || '') + '</div>' : '') + fn(c); }).join('');
    };
    fig.cells.forEach(function (c, i) {
      if (i && off[i] !== off[i - 1] + 4) cols.push('18px');
      cols.push('minmax(0,1fr)');
    });
    var name = function (t) { return '<div class="eng-c-name">' + esc(t.split(', ')[0]) + '<b>' + esc(t.split(', ')[1] || '') + '</b></div>'; };
    canvas.innerHTML = '<div class="eng-c-grid" style="grid-template-columns:' + cols.join(' ') + '">' +
      line(head, '<div></div>', '⋯') +
      line(function (c) { return '<div class="eng-c is-use">' + esc(c.a) + '</div>'; }, name(fig.rows[0])) +
      line(function (c) { return '<div class="eng-c is-' + c.s + '">' + esc(c.b) + '</div>'; }, name(fig.rows[1])) +
      line(function (c) { return '<div class="eng-c-t is-' + c.s + '">' + esc(c.t) + '</div>'; }, '<div></div>') + '</div>';
  }

  /* The strip, the gate, the map, the boxes and the plates: a layout gives the boxes of a state by key, the lines under and over them and the
     free text; the boxes stay the same elements from step to step, so a step moves them. */
  function engPaint(canvas, cur, H, animate) {
    if (!animate || !canvas._items) {
      canvas.innerHTML = '<svg class="eng-svg eng-under" aria-hidden="true"></svg><svg class="eng-svg eng-lines" aria-hidden="true"></svg><div class="eng-nodes"></div><div class="eng-over"></div>';
      canvas._items = {};
    }
    canvas.style.height = H + 'px';
    [['.eng-under', cur.under], ['.eng-lines', cur.svg]].forEach(function (x) {
      var s = canvas.querySelector(x[0]);
      s.setAttribute('width', canvas.clientWidth);
      s.setAttribute('height', H);
      s.innerHTML = x[1] || '';
    });
    canvas.querySelector('.eng-over').innerHTML = cur.over || '';
    if (animate) {
      canvas.querySelectorAll('.eng-lines, .eng-over').forEach(function (s) {
        s.classList.remove('is-in');
        void s.getBoundingClientRect();
        s.classList.add('is-in');
      });
    }
    Object.keys(canvas._items).forEach(function (key) { if (!cur.items[key]) canvas._items[key].classList.add('is-off'); });
    Object.keys(cur.items).forEach(function (key) {
      var it = cur.items[key];
      var d = canvas._items[key];
      var fresh = !d;
      if (fresh) {
        d = canvas._items[key] = document.createElement('div');
        canvas.querySelector('.eng-nodes').appendChild(d);
      }
      d.style.width = it.w === undefined ? '' : it.w + 'px';
      d.style.height = it.h === undefined ? '' : it.h + 'px';
      d.style.transform = 'translate(' + it.x + 'px,' + it.y + 'px)';
      d.style.zIndex = it.z || '';
      d.innerHTML = it.html;
      if (fresh && animate) {
        d.className = it.cls + ' is-off';
        void d.getBoundingClientRect();
      }
      d.className = it.cls;
    });
  }

  // The size a box takes at a width (none: its own), measured where it will stand, and the middle of each line in it
  function engSize(canvas, cls, html, w) {
    var d = document.createElement('div');
    d.className = cls;
    d.style.cssText = 'position:absolute;visibility:hidden;height:auto;' + (w ? 'width:' + w + 'px' : 'width:max-content');
    d.innerHTML = html;
    canvas.appendChild(d);
    var r = {
      w: Math.ceil(d.getBoundingClientRect().width), h: d.offsetHeight, over: d.scrollWidth > d.clientWidth,
      at: [].map.call(d.children, function (c) { return d.clientTop + c.offsetTop + c.offsetHeight / 2; })
    };
    d.remove();
    return r;
  }

  // A line with corners and an arrowhead: the first parts as one path, the last part as an arrow
  function engWire(pts, cls) {
    var p = pts.filter(function (q, i) { return !i || Math.abs(q[0] - pts[i - 1][0]) + Math.abs(q[1] - pts[i - 1][1]) > 0.5; });
    var d = '';
    var from = p[0];
    for (var i = 1; i + 1 < p.length; i++) {
      var a = Math.hypot(p[i][0] - from[0], p[i][1] - from[1]);
      var b = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
      // the arrowhead keeps a straight part of its own
      var r = Math.min(6, a, i + 2 < p.length ? b / 2 : Math.max(0, b - 8));
      var out = [p[i][0] + (p[i + 1][0] - p[i][0]) * r / b, p[i][1] + (p[i + 1][1] - p[i][1]) * r / b];
      d += (d ? '' : 'M' + from.join(' ')) + 'L' + (p[i][0] - (p[i][0] - from[0]) * r / a) + ' ' + (p[i][1] - (p[i][1] - from[1]) * r / a) + 'Q' + p[i].join(' ') + ' ' + out.join(' ');
      from = out;
    }
    var end = p[p.length - 1];
    return (d ? '<path class="eng-pin eng-wire' + (cls ? ' ' + cls : '') + '" d="' + d + '"/>' : '') + engArrow(from[0], from[1], end[0], end[1], cls);
  }

  function engSegHtml(s) {
    return '<span class="eng-seg-n">' + esc(s.text) + '</span>' + (s.note ? '<span class="eng-node-u">' + engText(s.note) + '</span>' : '');
  }

  function engLine(x1, y1, x2, y2, cls) {
    return '<line class="' + cls + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>';
  }

  function engRowName(r, x, y) {
    return '<span class="eng-lane-name" style="left:' + x + 'px;top:' + y + 'px">' + esc(r.name) + (r.note ? '<span class="eng-lane-note">' + engText(r.note) + '</span>' : '') + '</span>';
  }

  function engSpan(r) {
    return Math.max.apply(null, r.segs.map(function (s) { return s.at + s.len; }).concat(r.pins.map(function (p) { return p.at; })));
  }

  // The rows of a strip: every row, and the rows that open one part of it
  function engStripRows(st) {
    return st.rows.filter(function (r) { return !r.of; }).map(function (r) {
      return {
        row: r,
        open: st.rows.filter(function (o) { return o.of && r.segs.some(function (s) { return s.text === o.of; }); }).sort(function (a, b) {
          var at = function (o) { return r.segs.filter(function (s) { return s.text === o.of; })[0].at; };
          return at(a) - at(b);
        })
      };
    });
  }

  function engStripPart(st, r, s, seen, box) {
    var key = r.name + '|' + s.text;
    seen[key] = (seen[key] || 0) + 1;
    var on = [s.text, r.name, r.name + '/' + s.text].some(function (n) { return st.on.indexOf(n) !== -1; });
    box.key = key + '|' + seen[key];
    box.cls = 'eng-node eng-seg is-' + s.tint + (on ? ' is-on' : '');
    box.on = on;
    return box;
  }

  // The boxes of a row's parts side by side over a width, or null when the words of one do not fit
  function engStripLine(canvas, r, x0, w, h, gap) {
    var u = (w + gap) / engSpan(r);
    var fit = true;
    var out = r.segs.map(function (s) {
      var b = { x: Math.round(x0 + s.at * u), w: Math.round(s.len * u - gap), h: h, html: engSegHtml(s) };
      var size = engSize(canvas, 'eng-node eng-seg', b.html, b.w);
      if (size.over || size.h > h) fit = false;
      return b;
    });
    return fit ? out : null;
  }

  /* Without a ruler: a chain of parts. A part that is opened has its own parts in a panel under it. Wide: left to right;
     when the words do not fit: top to bottom, a panel right under its part. null = the words do not fit. */
  function engStripOrder(canvas, st, W, tall) {
    var out = { items: {}, under: '', svg: '', over: '', H: 0 };
    var SH = 46;
    var seen = {};
    var y = 0;
    var ok = true;
    // puts the boxes of a row and the arrows between them; gives them back by the words of their part
    var put = function (r, boxes, y0, gap) {
      var by = {};
      boxes.forEach(function (b, i) {
        var nx = r.segs[i + 1];
        b.y = b.y === undefined ? y0 : b.y;
        engStripPart(st, r, r.segs[i], seen, b);
        out.items[b.key] = by[r.segs[i].text] = b;
        if (gap && nx && nx.at <= r.segs[i].at + r.segs[i].len) out.svg += engArrow(b.x + b.w + 3, y0 + b.h / 2, b.x + b.w + gap - 3, y0 + b.h / 2);
      });
      return by;
    };
    var panel = function (o, x, y0, w, h, from) {
      out.under += '<path class="eng-open' + (from.on || st.on.indexOf(o.name) !== -1 ? ' is-on' : '') + '" d="M' + from.x + ' ' + (from.y + from.h) + 'H' + (from.x + from.w) +
        'L' + (x + w) + ' ' + y0 + 'V' + (y0 + h) + 'H' + x + 'V' + y0 + 'Z"/>';
    };
    engStripRows(st).forEach(function (g) {
      var r = g.row;
      if (r.name) out.over += engRowName(r, 0, y);
      y += r.name ? 24 : 0;
      if (tall) {
        r.segs.forEach(function (s, i) {
          var html = engSegHtml(s);
          var b = { x: 0, w: W, h: Math.max(38, engSize(canvas, 'eng-node eng-seg', html, W).h), html: html };
          put({ name: r.name, segs: [s] }, [b], y, 0);
          y += b.h;
          g.open.filter(function (o) { return o.of === s.text; }).forEach(function (o) {
            var top = y;
            var side = engStripLine(canvas, o, 8, W - 16, SH, 14);
            if (side) put(o, side, y + 8, 14);
            else {
              // too many for one line: one under the other
              side = o.segs.map(function (q, j) {
                if (j) out.svg += engArrow(W / 2, y + 8 + j * 54 - 14, W / 2, y + 8 + j * 54 - 2);
                return { x: 20, y: y + 8 + j * 54, w: W - 40, h: 38, html: engSegHtml(q) };
              });
              put(o, side, y, 0);
            }
            y = side[side.length - 1].y + side[side.length - 1].h + 8;
            panel(o, 0, top, W, y - top, b);
          });
          if (i + 1 < r.segs.length) out.svg += engArrow(W / 2, y + 3, W / 2, y + 17);
          y += 20;
        });
        return;
      }
      var main = engStripLine(canvas, r, 0, W, SH, 18);
      if (!main) { ok = false; return; }
      main = put(r, main, y, 18);
      y += SH;
      if (g.open.length) {
        var all = g.open.reduce(function (n, o) { return n + engSpan(o); }, 0);
        var x = 0;
        y += 26;
        g.open.forEach(function (o) {
          var w = Math.round((W - 16 * (g.open.length - 1)) * engSpan(o) / all);
          var boxes = engStripLine(canvas, o, x + 10, w - 20, SH, 18);
          if (!boxes) { ok = false; return; }
          panel(o, x, y, w, SH + 42, main[o.of]);
          out.over += engRowName(o, x + 10, y + 8);
          put(o, boxes, y + 32, 18);
          x += w + 16;
        });
        y += SH + 42;
      }
      y += 20;
    });
    out.H = y - 20;
    return ok ? out : null;
  }

  /* With a ruler: every row is a track of the same time. A part too short for its words and every point has them under the
     track, on as many lines as they need. */
  function engStripTime(canvas, fig, st, W) {
    var out = { items: {}, under: '', svg: '', over: '', H: 0 };
    var parts = fig.parts.length || 1;
    var u = W / (fig.ruler.length * parts);
    var TH = 40;
    var seen = {};
    var col = Math.floor(parts * u) - 6;
    var fold = fig.ruler.some(function (t) { return engSize(canvas, 'eng-tick', esc(t)).w > col; });
    var tickH = fold ? Math.max.apply(null, fig.ruler.map(function (t) { return engSize(canvas, 'eng-tick is-fold', esc(t), col).h; })) : 18;
    var y = (fig.parts.length ? 28 : 10) + tickH;
    var low = fig.parts.some(function (t) { return engSize(canvas, 'eng-tick is-part', esc(t)).w > u; });
    if (low) y += 16;
    fig.ruler.forEach(function (t, i) {
      var mid = (i + 0.5) * parts * u;
      out.over += '<span class="eng-tick' + (fold ? ' is-fold' : '') + '" style="left:' + mid + 'px;top:0' + (fold ? ';width:' + col + 'px' : '') + '">' + esc(t) + '</span>';
      fig.parts.forEach(function (p, j) { out.over += '<span class="eng-tick is-part" style="left:' + (i * parts + j + 0.5) * u + 'px;top:' + (tickH + 1 + (low && j % 2 ? 16 : 0)) + 'px">' + esc(p) + '</span>'; });
      if (i) out.under += engLine(i * parts * u, 2, i * parts * u, y - 10, 'eng-rule');
    });
    st.rows.forEach(function (r) {
      var flags = [];
      var ends = [];
      if (r.name) out.over += engRowName(r, 0, y);
      y += r.name ? 22 : 0;
      out.under += '<rect class="eng-track" x="0.5" y="' + (y + 0.5) + '" width="' + (W - 1) + '" height="' + (TH - 1) + '" rx="6"/>';
      for (var i = 1; i < fig.ruler.length * parts; i++) out.under += engLine(i * u, y + 1, i * u, y + TH - 1, 'eng-rule' + (i % parts ? ' is-part' : ''));
      r.segs.forEach(function (s) {
        var html = engSegHtml(s);
        var bw = s.len * u - 4;
        var size = engSize(canvas, 'eng-node eng-seg', html, bw);
        var fit = !size.over && size.h <= TH - 6;
        var b = engStripPart(st, r, s, seen, { x: s.at * u + 2, y: y + 3, w: bw, h: TH - 6, html: fit ? html : '' });
        out.items[b.key] = b;
        if (!fit) flags.push({ x: s.at * u + 2 + Math.min(bw / 2, 8), html: esc(s.text) + (s.note ? '<span class="eng-lane-note">' + engText(s.note) + '</span>' : ''), on: b.on });
      });
      r.pins.forEach(function (p) {
        flags.push({ x: p.at * u, html: esc(p.text), on: [p.text, r.name, r.name + '/' + p.text].some(function (n) { return st.on.indexOf(n) !== -1; }), pin: true });
      });
      // from the right: a label never lies on the line of the one before it
      flags.sort(function (a, b) { return b.x - a.x; }).forEach(function (f) {
        var cls = 'eng-flag' + (f.pin ? ' is-pin' : '') + (f.on ? ' is-on' : '');
        var w = engSize(canvas, cls, f.html).w;
        var x = Math.max(0, Math.min(W - w, f.x - 6));
        var j = 0;
        while (ends[j] !== undefined && x + w + 6 > ends[j]) j++;
        ends[j] = x;
        var fy = y + TH + 7 + j * 20;
        out.svg += engLine(f.x, f.pin ? y - 3 : y + TH - 3, f.x, fy, 'eng-pin' + (f.on ? ' is-new' : ''));
        if (f.pin) out.svg += '<circle class="eng-pin-dot' + (f.on ? ' is-new' : '') + '" cx="' + f.x + '" cy="' + (y + TH / 2) + '" r="4"/>';
        out.over += '<span class="' + cls + '" style="left:' + x + 'px;top:' + fy + 'px">' + f.html + '</span>';
      });
      y += TH + (ends.length ? 7 + ends.length * 20 : 0) + 14;
    });
    out.H = y - 14;
    return out;
  }

  function engDrawStrip(canvas, fig, k, animate) {
    var W = canvas.clientWidth;
    var draw = function (st) { return engStripTime(canvas, fig, st, W); };
    if (!fig.ruler.length) {
      var tall = !fig.states.every(function (st) { return engStripOrder(canvas, st, W, false); });
      draw = function (st) { return engStripOrder(canvas, st, W, tall); };
    }
    var all = fig.states.map(draw);
    engPaint(canvas, all[k], Math.max.apply(null, all.map(function (x) { return x.H; })), animate);
  }

  /* Checks from the top down: what fails one leaves to the right, what is left comes out at the foot. The example of the
     step stands on the check that stops it. */
  function engDrawGate(canvas, fig, k, animate) {
    var W = canvas.clientWidth;
    var st = fig.states[k] || { who: '', out: null };
    var wide = W >= 560;
    var aw = wide ? 56 : 24;
    var bw = Math.round(wide ? Math.min(460, W * 0.6) : W * 0.62);
    var rw = Math.min(wide ? 240 : 400, W - bw - aw);
    var out = { items: {}, svg: '', over: '' };
    var stop = st.out === null ? -1 : st.out || fig.asks.length + 1;
    var y = 0;
    var VG = 24;
    var put = function (key, x, w, h, cls, html) { out.items[key] = { x: x, y: y, w: w, h: h, cls: 'eng-node ' + cls, html: html }; };
    var down = function (n) { out.svg += engArrow(18, y - VG + 3, 18, y - 3, stop >= n ? 'is-new' : ''); };
    var one = function (t, least) { return Math.max(least, engSize(canvas, 'eng-node eng-gate', '<span class="eng-seg-n">' + esc(t) + '</span>', bw).h); };
    var inH = one(fig['in'], 32);
    var endH = one(fig.end, 38);
    put('in', 0, bw, inH, 'eng-gate is-free', '<span class="eng-seg-n">' + esc(fig['in']) + '</span>');
    y += inH + VG;
    fig.asks.forEach(function (a, i) {
      var n = i + 1;
      var html = '<span class="eng-seg-n">' + esc(a.q) + '</span>' + (a.val ? '<span class="eng-gate-v">' + engText(a.val) + '</span>' : '');
      var no = '<span class="eng-seg-n">' + esc(a.no) + '</span>';
      var h = Math.max(38, engSize(canvas, 'eng-node eng-gate', html, bw).h, engSize(canvas, 'eng-node eng-gate', no, rw).h);
      down(n);
      put('ask' + n, 0, bw, h, 'eng-gate ' + (n < stop ? 'is-use' : 'is-free') + (n === stop ? ' is-on' : ''), html);
      put('no' + n, bw + aw, rw, h, 'eng-gate ' + (n === stop ? 'is-die is-on' : 'is-free is-no'), no);
      out.svg += engArrow(bw + 4, y + h / 2, bw + aw - 4, y + h / 2, n === stop ? 'is-new' : '');
      if (n === stop) out.at = y;
      y += h + VG;
    });
    down(fig.asks.length + 1);
    put('end', 0, bw, endH, 'eng-gate ' + (stop > fig.asks.length ? 'is-use is-on' : 'is-free'), '<span class="eng-seg-n">' + esc(fig.end) + '</span>');
    if (stop > fig.asks.length) out.at = y;
    if (st.who) out.items.who = { x: 34, y: out.at - 13, cls: 'eng-who', html: esc(st.who) };
    engPaint(canvas, out, y + endH, animate);
  }

  // What a step of boxes and arrows lights: what it names, and what the step before did not have
  function engLinkLit(fig, k) {
    var st = fig.states[k];
    var was = k ? fig.states[k - 1] : null;
    var old = {};
    if (was) {
      was.boxes.forEach(function (b) {
        old[b.name] = '=' + b.tint;
        old[b.name + '/'] = '=' + b.note;
        b.fields.forEach(function (f) { old[b.name + '/' + f.name] = '=' + f.val; });
      });
      was.links.forEach(function (l) { old[l.from + '>' + l.to] = true; });
    }
    return function (id, val) {
      if (st.on.indexOf(id.split('>')[0]) !== -1) return ' is-on';
      if (!was || (id.indexOf('/') !== -1 && val !== undefined && !old[id.split('/')[0]])) return '';
      return (val === undefined ? !old[id] : old[id] !== '=' + val) ? ' is-on' : '';
    };
  }

  // Field addresses stand under the name of their box: +0x0C, not CUnit+0x0C
  function engShort(t) {
    return engText(t).replace(/>(?:CUnit|CSprite|CImage|CBullet|COrder)\+/g, '>+');
  }

  // A box: its name, then its fields. In one column the words of an arrow stand in the line it leaves from.
  function engBoxHtml(st, b, lit, tall) {
    var say = function (id) {
      var t = tall ? st.links.filter(function (l) { return l.from === id && l.text; })[0] : null;
      return t ? '<span class="eng-f-say' + lit(t.from + '>' + t.to) + '">' + esc(t.text) + '</span>' : '';
    };
    return '<div class="eng-box-h"><span class="eng-seg-n">' + esc(b.name) + '</span>' + (b.note ? '<span class="eng-node-u' + lit(b.name + '/', b.note) + '">' + engText(b.note) + '</span>' : '') + say(b.name) + '</div>' +
      b.fields.map(function (f) {
        var id = b.name + '/' + f.name;
        return '<div class="eng-box-f' + lit(id, f.val) + '"><span class="eng-f-n">' + esc(f.name) + '</span>' + (f.addr ? '<span class="eng-f-a">' + engShort(f.addr) + '</span>' : '') +
          (f.val ? '<b class="eng-f-v">' + engText(f.val) + '</b>' : '') + say(id) + '</div>';
      }).join('');
  }

  /* The way of every arrow of a state: the sides it leaves and enters by, the gutters it turns in, and for one that passes a
     column the height it passes at. An arrow turns only in a gutter; the arrows to one place share a lane. */
  function engLinkWays(st, plan) {
    var place = function (t) {
      var e = t.split('/');
      var b = st.boxes.filter(function (x) { return x.name === e[0]; })[0];
      var i = b.fields.map(function (f) { return f.name; }).indexOf(e[1]) + 1;
      var s = plan.spot(b);
      return { box: b, c: s.c, top: s.y, y: s.y + s.at[i] };
    };
    var shown = st.boxes.map(function (b) { var s = plan.spot(b); return { c: s.c, y: s.y, end: s.y + s.h }; });
    var ways = st.links.map(function (l) {
      var a = place(l.from);
      var b = place(l.to);
      var w = { l: l, a: a, b: b, y1: a.y, y2: b.y, self: a.box === b.box };
      var lo = Math.min(a.top, b.top);
      var hi = Math.max(a.top, b.top);
      w.drop = a.c === b.c && !w.self && (l.from + l.to).indexOf('/') === -1 && !shown.some(function (s) { return s.c === a.c && s.y > lo && s.y < hi; });
      w.out = b.c > a.c || (b.c === a.c && b.top >= a.top) ? 'r' : 'l';
      w.into = b.c === a.c ? w.out : w.out === 'r' ? 'l' : 'r';
      w.g = [w.out === 'r' ? a.c + 1 : a.c, w.into === 'r' ? b.c + 1 : b.c];
      return w;
    });
    var wires = ways.filter(function (w) { return !w.drop; });
    // one line both in and out by the same side: the way in goes above, the way out below
    var ins = {};
    wires.forEach(function (w) { ins[w.l.to + w.into] = w.y2; });
    var both = wires.filter(function (w) { return ins[w.l.from + w.out] !== undefined; }).map(function (w) { return w.l.from + w.out; });
    wires.forEach(function (w) {
      if (both.indexOf(w.l.from + w.out) !== -1) { w.y1 += 6; w.under = true; }
      if (both.indexOf(w.l.to + w.into) !== -1) w.y2 -= 7;
    });
    var said = wires.filter(function (w) { return w.l.text && !plan.tall; });
    var lanes = {};
    wires.filter(function (w) { return w.g[0] !== w.g[1]; }).forEach(function (w) {
      var key = w.l.to + w.into;
      var right = w.out === 'r';
      var from = right ? w.a.c + 1 : w.b.c + 1;
      var to = right ? w.b.c - 1 : w.a.c - 1;
      if (lanes[key] === undefined) {
        var walls = shown.filter(function (s) { return s.c >= from && s.c <= to; }).map(function (s) { return [s.y - 9, s.end + 9]; });
        var top = Math.min.apply(null, walls.map(function (s) { return s[0]; })) - 4;
        var end = Math.max.apply(null, walls.map(function (s) { return s[1]; })) + 4;
        // the words of other arrows in the gutters it passes
        said.forEach(function (o) {
          var left = o.out === 'r';
          if (o !== w && o.g[0] >= from && o.g[0] <= to + 1 && !(o.g[0] === from && left) && !(o.g[0] === to + 1 && !left)) walls.push(o.under ? [o.y1 - 3, o.y1 + 20] : [o.y1 - 18, o.y1 + 3]);
        });
        ways.forEach(function (o) { if (o.drop && o.a.c >= from && o.a.c <= to) walls.push([Math.min(o.y1, o.y2), Math.max(o.y1, o.y2)]); });
        var used = Object.keys(lanes).map(function (x) { return lanes[x]; });
        var tries = [w.y2, w.y1];
        walls.forEach(function (s) { tries.push(s[0] - 1, s[1] + 1); });
        for (var i = 0; i < 4; i++) tries.push(top - i * 10, end + i * 10);
        var cost = function (y) {
          return Math.abs(w.y1 - y) + Math.abs(w.y2 - y) + (walls.some(function (s) { return y > s[0] && y < s[1]; }) ? 1e5 : 0) + (used.some(function (u) { return Math.abs(u - y) < 8; }) ? 1e4 : 0) +
            (wires.some(function (o) { return o !== w && o.l.to !== w.l.to && Math.abs(o.y1 - y) < 5; }) ? 300 : 0);
        };
        lanes[key] = tries.sort(function (a, b) { return cost(a) - cost(b); })[0];
      }
      w.y = lanes[key];
    });
    // the lanes of every gutter, each with the lines that end in it
    var tracks = {};
    var put = function (g, key, y, side) {
      var all = tracks[g] = tracks[g] || [];
      var t = all.filter(function (x) { return x.key === key; })[0];
      if (!t) all.push(t = { key: key, ports: [] });
      t.ports.push({ y: y, side: side });
    };
    wires.forEach(function (w) {
      var here = w.out === 'r' ? 'l' : 'r';
      var there = w.into === 'l' ? 'r' : 'l';
      var to = w.l.to + w.into;
      var mid = w.y === undefined ? w.y1 : w.y;
      // a step too small to see is no step
      if (w.out !== w.into && Math.abs(mid - w.y2) < 7) { if (w.y === undefined) w.y1 = mid = w.y2; else w.y = mid = w.y2; }
      if (w.y !== undefined && Math.abs(w.y1 - mid) >= 2) { put(w.g[0], 'by ' + to, w.y1, here); put(w.g[0], 'by ' + to, mid, there); }
      if (w.out === w.into || Math.abs(mid - w.y2) >= 2) { put(w.g[1], to, mid, here); put(w.g[1], to, w.y2, there); }
    });
    Object.keys(tracks).forEach(function (g) { tracks[g] = engLaneOrder(tracks[g]); });
    return { ways: ways, tracks: tracks };
  }

  // The order of the lanes of a gutter in which the fewest lines cross and none lie on each other
  function engLaneOrder(all) {
    all.forEach(function (t) {
      var ys = t.ports.map(function (p) { return p.y; });
      t.lo = Math.min.apply(null, ys);
      t.hi = Math.max.apply(null, ys);
    });
    all.sort(function (a, b) { return (b.hi - b.lo) - (a.hi - a.lo); });
    if (all.length > 6) return all;
    var best = all;
    var least = Infinity;
    var cost = function (row) {
      var n = 0;
      row.forEach(function (p, i) {
        row.forEach(function (q, j) {
          if (i === j) return;
          p.ports.forEach(function (a) {
            if ((a.side === 'l' ? j < i : j > i) && a.y > q.lo - 3 && a.y < q.hi + 3) n += 1;
            if (a.side === 'l' && j < i) q.ports.forEach(function (b) { if (b.side === 'r' && Math.abs(a.y - b.y) < 4) n += 20; });
          });
        });
      });
      return n;
    };
    (function walk(row, left) {
      if (!left.length) {
        var n = cost(row);
        if (n < least) { least = n; best = row; }
        return;
      }
      left.forEach(function (t, i) { walk(row.concat([t]), left.filter(function (_, j) { return j !== i; })); });
    })([], all);
    return best;
  }

  /* Where the boxes stand at this width, the same through all the steps: a box that comes later has its place kept. row: fields
     in one line; two: the address under the name; tall: all boxes in one column. null = too wide. */
  function engLinkPlan(canvas, fig, W, mode) {
    var tall = mode === 'tall';
    var cls = 'eng-node eng-box is-' + mode;
    var plain = function () { return ''; };
    var spots = {};
    var cols = [];
    var sizes = {};
    var plan = { mode: mode, tall: tall, cls: cls, spots: spots };
    var id = function (b) { return b.name + '|' + b.col; };
    var measure = function (st, b, w) {
      var html = engBoxHtml(st, b, plain, tall);
      return sizes[w + html] = sizes[w + html] || engSize(canvas, cls, html, w);
    };
    var width;
    plan.spot = function (b, st) {
      var s = spots[id(b)];
      var z = measure(plan.now, b, width);
      return { c: s.c, x: s.x, y: s.y, w: tall ? width : s.w, h: z.h, at: z.at };
    };
    fig.states.forEach(function (st) {
      st.boxes.forEach(function (b) {
        if (!spots[id(b)]) spots[id(b)] = { col: b.col, at: b.at || 100 + Object.keys(spots).length, w: 0, h: 0 };
        if (!tall) spots[id(b)].w = Math.max(spots[id(b)].w, Math.min(I18N.lang === 'en' ? W : 230, measure(st, b).w + 1), 84);
      });
    });
    var order = Object.keys(spots).map(function (x) { return spots[x]; }).sort(function (a, b) { return a.col - b.col || a.at - b.at; });
    order.forEach(function (s) { if (cols.indexOf(s.col) === -1) cols.push(s.col); });
    order.forEach(function (s) { s.c = tall ? 0 : cols.indexOf(s.col); });
    var n = tall ? 1 : cols.length;
    var ws = [];
    for (var c = 0; c < n; c++) ws.push(Math.max.apply(null, order.filter(function (s) { return s.c === c; }).map(function (s) { return s.w; })));
    order.forEach(function (s) { s.w = ws[s.c]; });
    var gut;
    // the height of every box, then the room every gutter needs over all the steps
    var settle = function () {
      order.forEach(function (s) { s.h = 0; });
      fig.states.forEach(function (st) { st.boxes.forEach(function (b) { var s = spots[id(b)]; s.h = Math.max(s.h, measure(st, b, width || s.w).h); }); });
      var ends = ws.map(function () { return 0; });
      order.forEach(function (s) { s.y = ends[s.c]; ends[s.c] += s.h + 26; });
      var most = Math.max.apply(null, ends);
      order.forEach(function (s) { s.y += Math.round((most - ends[s.c]) / 2); });
      gut = ws.concat([0]).map(function () { return { l: 0, r: 0, n: 0, used: false }; });
      plan.lo = 0;
      plan.H = most - 26;
      fig.states.forEach(function (st) {
        plan.now = st;
        var it = engLinkWays(st, plan);
        it.ways.forEach(function (w) {
          if (w.drop) return;
          var a = gut[w.g[0]];
          var b = gut[w.g[1]];
          var said = w.l.text && !tall ? engSize(canvas, 'eng-link-n', esc(w.l.text)).w + 12 : 0;
          a.used = b.used = true;
          if (w.out === 'r') a.l = Math.max(a.l, said, 8); else a.r = Math.max(a.r, said, 8);
          if (w.into === 'l') b.r = Math.max(b.r, 20); else b.l = Math.max(b.l, 20);
          if (w.y !== undefined) { plan.lo = Math.min(plan.lo, w.y - 6); plan.H = Math.max(plan.H, w.y + 6); }
        });
        Object.keys(it.tracks).forEach(function (g) { gut[g].n = Math.max(gut[g].n, it.tracks[g].length); });
      });
      gut.forEach(function (g, i) {
        g.w = g.used ? g.l + g.r + Math.max(0, g.n - 1) * 10 + (i && i < n ? 0 : 3) : 0;
        if (i && i < n) g.w = Math.max(g.w, 34);
      });
      return gut.reduce(function (s, g) { return s + g.w; }, 0);
    };
    if (tall) {
      width = W - 40;
      for (c = 0; c < 2; c++) width = W - settle();
      settle();
      if (width < 150) width = 150;
    } else {
      var need = settle() + ws.reduce(function (a, b) { return a + b; }, 0);
      if (need > W) return null;
      // room left over: a little to every box and gutter, the rest around the figure
      var more = Math.min(64, Math.floor((W - need) / (2 * n - 1)));
      ws = ws.map(function (w) { return w + more; });
      order.forEach(function (s) { s.w = ws[s.c]; });
      gut.forEach(function (g, i) { if (i && i < n) g.w += more; });
      need += more * (2 * n - 1);
    }
    var x = tall ? 0 : Math.floor((W - need) / 2);
    gut.forEach(function (g, i) {
      g.x = x;
      x += g.w;
      order.forEach(function (s) { if (s.c === i) { s.x = x; s.w = tall ? width : ws[i]; } });
      x += tall ? width : ws[i] || 0;
    });
    order.forEach(function (s) { s.y -= plan.lo; });
    plan.H -= plan.lo;
    plan.gut = gut;
    plan.n = n;
    return plan;
  }

  function engDrawLink(canvas, fig, k, animate) {
    var W = canvas.clientWidth;
    var st = fig.states[k];
    var plan = engLinkPlan(canvas, fig, W, 'row') || engLinkPlan(canvas, fig, W, 'two') || engLinkPlan(canvas, fig, W, 'tall');
    var lit = engLinkLit(fig, k);
    var out = { items: {}, svg: '', over: '' };
    var wires = [];
    plan.now = st;
    st.boxes.forEach(function (b) {
      var s = plan.spot(b);
      out.items[b.name] = { x: s.x, y: s.y, w: s.w, h: s.h, cls: plan.cls + ' is-' + b.tint + lit(b.name, b.tint), html: engBoxHtml(st, b, lit, plan.tall) };
    });
    var it = engLinkWays(st, plan);
    var say = function (w, x, y, on) {
      if (w.l.text && !plan.tall || w.l.text && w.drop) out.over += '<span class="eng-link-n' + on + '" style="left:' + x + 'px;top:' + y + 'px">' + esc(w.l.text) + '</span>';
    };
    var laneX = function (g, key) {
      var all = it.tracks[g] || [];
      var i = all.map(function (t) { return t.key; }).indexOf(key);
      var z = plan.gut[g];
      if (i < 0) return null;
      var last = Math.max(0, all.length - 1) * 10;
      return z.x + z.l + (g && g < plan.n ? (z.w - z.l - z.r - last) / 2 : g ? 0 : 3) + i * 10;
    };
    it.ways.forEach(function (w) {
      var on = lit(w.l.from + '>' + w.l.to);
      var a = plan.spot(w.a.box);
      var b = plan.spot(w.b.box);
      if (w.drop) {
        var down = b.y > a.y;
        var back = it.ways.some(function (o) { return o.drop && o.l.from === w.l.to && o.l.to === w.l.from; });
        var x = a.x + a.w / 2 + (back ? (down ? -6 : 6) : 0);
        wires.push([on, [[x, down ? a.y + a.h + 2 : a.y - 2], [x, down ? b.y - 3 : b.y + b.h + 3]]]);
        say(w, x + 9, (down ? a.y + a.h + b.y : b.y + b.h + a.y) / 2 - 8, on);
        return;
      }
      var x1 = w.out === 'r' ? a.x + a.w + 1 : a.x - 1;
      var x2 = w.into === 'r' ? b.x + b.w + 3 : b.x - 3;
      var pts = [[x1, w.y1]];
      var mid = w.y === undefined ? w.y1 : w.y;
      var l1 = w.y === undefined ? null : laneX(w.g[0], 'by ' + w.l.to + w.into);
      var l2 = laneX(w.g[1], w.l.to + w.into);
      if (l1 !== null && Math.abs(w.y1 - mid) >= 2) pts.push([l1, w.y1], [l1, mid]);
      if (l2 !== null && (w.out === w.into || Math.abs(mid - w.y2) >= 2)) pts.push([l2, mid], [l2, w.y2]);
      pts.push([x2, w.y2]);
      wires.push([on, pts]);
      if (w.l.text && !plan.tall) say(w, w.out === 'r' ? x1 + 6 : x1 - 6 - engSize(canvas, 'eng-link-n', esc(w.l.text)).w, w.under ? w.y1 + 3 : w.y1 - 16, on);
    });
    // what the step lights lies over the rest
    [false, true].forEach(function (now) {
      wires.forEach(function (w) { if (Boolean(w[0]) === now) out.svg += engWire(w[1], now ? 'is-new' : ''); });
    });
    engPaint(canvas, out, plan.H, animate);
  }

  /* A table with names on both sides. The colors are the lanes'; a value the step changed is lit. Too narrow for its columns:
     the values of a line stand under its name, each with the name of its column. */
  function engDrawGrid(canvas, fig, k, animate) {
    var cols = fig.cols.slice(1);
    var html = function (i, tall) {
      var st = fig.states[i];
      var was = i ? fig.states[i - 1] : null;
      var cell = function (l, j) {
        var old = was && was.lines.filter(function (x) { return x.name === l.name; })[0];
        var paint = st.paint.filter(function (p) { return (!p.line || p.line === l.name) && (!p.col || p.col === cols[j]); }).pop();
        var on = [l.name, cols[j], l.name + '/' + cols[j]].some(function (n) { return st.on.indexOf(n) !== -1; }) || (was && (!old || old.vals[j] !== l.vals[j]));
        return '<div class="eng-c is-' + (paint ? paint.tint : 'free') + (on ? ' is-on' + (animate ? ' is-in' : '') : '') + '">' + engText(l.vals[j]) + '</div>';
      };
      var name = function (l) { return '<div class="eng-c-name"><b>' + esc(l.name) + '</b>' + (l.note ? '<span>' + engText(l.note) + '</span>' : '') + '</div>'; };
      if (tall) {
        return '<div class="eng-g-list">' + st.lines.map(function (l) {
          return '<div class="eng-g-line">' + name(l) + '<div class="eng-g-cells">' + cols.map(function (c, j) { return '<div class="eng-g-cell"><small>' + esc(c) + '</small>' + cell(l, j) + '</div>'; }).join('') + '</div></div>';
        }).join('') + '</div>';
      }
      return '<div class="eng-c-grid eng-g" style="grid-template-columns:minmax(80px,auto) repeat(' + cols.length + ',minmax(0,1fr))"><div class="eng-c-name">' + esc(fig.cols[0]) + '</div>' +
        cols.map(function (c) { return '<div class="eng-c-head">' + esc(c) + '</div>'; }).join('') +
        st.lines.map(function (l) { return name(l) + cols.map(function (_, j) { return cell(l, j); }).join(''); }).join('') + '</div>';
    };
    var tall = false;
    var H = 0;
    var tries = fig.states.map(function (_, i) { return i; });
    canvas.style.minHeight = '';
    tries.forEach(function (i) {
      canvas.innerHTML = html(i, false);
      if ([].some.call(canvas.querySelectorAll('.eng-c, .eng-c-head, .eng-c-name'), function (e) { return e.scrollWidth > e.clientWidth + 1 || e.offsetHeight > 76; })) tall = true;
    });
    // the figure keeps the height of its tallest state
    tries.forEach(function (i) {
      canvas.innerHTML = html(i, tall);
      H = Math.max(H, canvas.offsetHeight);
    });
    canvas.innerHTML = html(k, tall);
    canvas.style.minHeight = H + 'px';
  }

  // The sample pictures of the plates, drawn around 0,0 in a square of about 80
  var ENG_SAMPLES = {
    man: '<circle cy="-25" r="7"/><path d="M-10-18h20q7 1 7 8V1l-6 4 1 29H3L0 14l-3 20h-9l1-29-6-4v-11q0-7 7-8z"/><path class="is-line" d="M-5-26h10M-13-1L20-11"/>',
    ship: '<path d="M0-36l9 20 5 14 24 12v9l-24-4-3 11H-11l-3-11-24 4v-9l24-12 5-14z"/><path class="is-line" d="M0-26v22M-14 8h28"/>',
    fire: '<path d="M-9 27q9 6 0 24-9-18 0-24zM9 27q9 6 0 24-9-18 0-24z"/>',
    dot: '<circle r="18"/>',
    land: ''
  };

  /* One sample picture in one way of drawing it. w and h are the ground it stands on */
  function engLook(l, tint, w, h, id) {
    // the ground with its lines, seen through a shape; by moves the lines to the side
    var land = function (clip, by) {
      var lines = '';
      for (var i = -h - 14 + by; i < w; i += 14) lines += 'M' + i + ' ' + h + 'l' + h + ' ' + -h;
      return clip + '<g class="eng-look is-land is-' + tint + ' is-m-' + l.mode + '" clip-path="url(#' + id + ')"><rect width="' + w + '" height="' + h + '"/><path class="is-line" d="' + lines + '"/></g>';
    };
    if (l.shape === 'land') return land('<clipPath id="' + id + '"><rect width="' + w + '" height="' + h + '"/></clipPath>', 0);
    var z = h / 128;
    var x = w / 2 + l.at[0] * 26 * z;
    // the flame of a ship stands at its tail, a shadow falls a little below
    var y = h / 2 + (l.at[1] * 15 - 4 + (l.mode === 'shadow' ? 15 : 0)) * z;
    var put = 'transform="translate(' + x + ' ' + y + ') scale(' + z + ')"';
    // a ripple has no colors of its own: inside its shape the ground is drawn from a little to the side
    if (l.mode === 'ripple') return land('<clipPath id="' + id + '" ' + put + '>' + ENG_SAMPLES[l.shape].replace(/<path class="is-line"[^>]*>/g, '') + '</clipPath>', 7);
    return '<g class="eng-look is-' + tint + ' is-m-' + l.mode + '" ' + put + '>' + ENG_SAMPLES[l.shape] + '</g>';
  }

  /* Plates on each other, seen from the side: the first is the lowest. The same pictures seen from the front, all in one
     place, stand beside them: what is drawn later covers what was drawn before. */
  function engDrawStack(canvas, fig, k, animate) {
    var W = canvas.clientWidth;
    var st = fig.states[k];
    var was = k ? fig.states[k - 1] : null;
    var orderOf = function (s) { return s.order.length ? s.order : s.plates.map(function (p) { return p.name; }); };
    var order = orderOf(st);
    var most = Math.max.apply(null, fig.states.map(function (s) { return orderOf(s).length; }));
    var looks = fig.states.some(function (s) { return s.looks.length; });
    var wide = W >= 560;
    var fw = wide ? 190 : Math.min(150, Math.round(W * 0.5));
    var fh = Math.round(fw * 0.72);
    var lean = Math.round(fw * 0.3);
    var ph = Math.round(fh * 0.46);
    var tw = fw + lean;
    var out = { items: {}, over: '' };
    var words = function (p, old) {
      var on = old && (old.note !== p.note || old.addr !== p.addr) ? ' is-on' : '';
      return '<span class="eng-seg-n">' + esc(p.name) + '</span>' + (p.addr || p.note ? '<span class="eng-plate-v' + on + '">' + engText([p.addr, p.note].filter(Boolean).join(' · ')) + '</span>' : '');
    };
    var gap = wide ? 56 : 24;
    var x0 = looks && wide ? fw + gap : 0;
    var lw = W - x0 - tw - 14;
    var tallest = 0;
    var widest = 0;
    fig.states.forEach(function (s) {
      s.plates.forEach(function (p) {
        widest = Math.max(widest, Math.min(lw, engSize(canvas, 'eng-plate-t', words(p)).w));
        tallest = Math.max(tallest, engSize(canvas, 'eng-plate-t', words(p), lw).h);
      });
    });
    var vs = Math.max(Math.round(ph * 0.92), tallest + 8);
    var side = 20;
    var y0 = looks && !wide ? fh + side + gap : 0;
    var H = ph + (most - 1) * vs;
    // the width left over goes around the figure
    var fx = wide ? Math.floor((W - x0 - tw - 14 - widest) / 2) : 0;
    x0 += fx;
    var fy = (wide ? Math.max(0, Math.round((H - fh - side) / 2)) : 0) + side;
    var before = was ? orderOf(was) : [];
    // a plate that went over or under another
    var moved = function (n) {
      if (!was) return false;
      if (before.indexOf(n) === -1) return true;
      return order.some(function (o) { return before.indexOf(o) !== -1 && (order.indexOf(o) < order.indexOf(n)) !== (before.indexOf(o) < before.indexOf(n)) && o !== n; });
    };
    if (looks) {
      out.over += '<span class="eng-lane-name" style="left:' + fx + 'px;top:' + (fy - side) + 'px">' + engTr('겹친 모습') + '</span>';
      out.under = '<rect class="eng-land" x="' + fx + '" y="' + fy + '" width="' + fw + '" height="' + fh + '" rx="6"/>';
    }
    // beside sample pictures a plate without one has a round mark, each next one a little aside, to see which covers which
    var bare = st.plates.filter(function (x) { return !st.looks.some(function (y) { return y.name === x.name; }); }).map(function (x) { return x.name; });
    order.forEach(function (n, i) {
      var p = st.plates.filter(function (x) { return x.name === n; })[0];
      var old = was && was.plates.filter(function (x) { return x.name === n; })[0];
      var l = st.looks.filter(function (x) { return x.name === n; })[0];
      if (!l && looks) l = { mode: 'body', shape: 'dot', at: [bare.indexOf(n) - (bare.length - 1) / 2, (bare.indexOf(n) - (bare.length - 1) / 2) * 0.6] };
      var on = st.on.indexOf(n) !== -1 || moved(n);
      var y = y0 + (H - ph) - i * vs;
      var pts = [[lean, 0], [tw, 0], [fw, ph], [0, ph]].map(function (q) { return q.join(','); }).join(' ');
      var pid = 'eng-lk-' + fig.states.length + '-' + most + '-' + i + '-';
      out.items['plate|' + n] = {
        x: x0, y: y, w: tw, h: ph, z: i + 1, cls: 'eng-plate is-' + p.tint + (on ? ' is-on' : ''),
        html: '<svg width="' + tw + '" height="' + ph + '"><polygon points="' + pts + '"/>' +
          (l ? '<g transform="matrix(1 0 ' + -lean / fh + ' ' + ph / fh + ' ' + lean + ' 0)">' + engLook(l, p.tint, fw, fh, pid + 'p') + '</g>' : '') +
          '<line x1="' + (fw + lean / 2) + '" y1="' + ph / 2 + '" x2="' + (tw + 8) + '" y2="' + ph / 2 + '"/></svg>' +
          '<div class="eng-plate-t" style="left:' + (tw + 14) + 'px;width:max-content;max-width:' + lw + 'px;top:' + ph / 2 + 'px">' + words(p, old) + '</div>'
      };
      if (l) {
        // its place is the box's, so a step moves it
        out.items['front|' + n] = {
          x: fx + l.at[0] * 26 * fh / 128, y: fy + l.at[1] * 15 * fh / 128, w: fw, h: fh, z: i + 1, cls: 'eng-front',
          html: '<svg width="' + fw + '" height="' + fh + '">' + engLook({ mode: l.mode, shape: l.shape, at: [0, 0] }, p.tint, fw, fh, pid + 'f') + '</svg>'
        };
      }
    });
    engPaint(canvas, out, Math.max(y0 + H, looks ? fy + fh : 0), animate);
  }

  // The engine's distance between two boxes, from the empty pixels between them on each axis
  function engDist(dx, dy) {
    var L = Math.max(dx, dy);
    var S = Math.min(dx, dy);
    if (S <= Math.floor(L / 4)) return L;
    var T = S + Math.floor(S / 2);
    return L + Math.floor(T / 4) + Math.floor(T / 128) - Math.floor(L / 64) - Math.floor(L / 16);
  }

  // The line around a box that another box touches from exactly that far
  function engReach(b, r, z) {
    var pts = [];
    for (var dy = 0; dy <= r; dy++) {
      for (var dx = r; dx >= 0 && engDist(dx, dy) > r;) dx--;
      if (dx < 0) break;
      // the last row of every width: the corners of the pixel steps
      if (dy > 1 && pts[pts.length - 1][0] === dx) pts.pop();
      pts.push([dx, dy]);
    }
    var side = function (sx, sy) { return pts.map(function (p) { return [sx > 0 ? b.r + p[0] : b.l - p[0], sy > 0 ? b.b + p[1] : b.t - p[1]]; }); };
    return 'M' + side(1, 1).concat(side(-1, 1).reverse(), side(-1, -1), side(1, -1).reverse()).map(function (p) { return (p[0] * z).toFixed(1) + ' ' + (p[1] * z).toFixed(1); }).join('L') + 'Z';
  }

  // The outline of an area made of rectangles, without the lines between them
  function engUnion(rects, z) {
    var cut = function (i) {
      var out = [];
      rects.forEach(function (r) { [r[i], r[i] + r[i + 2]].forEach(function (v) { if (out.indexOf(v) === -1) out.push(v); }); });
      return out.sort(function (a, b) { return a - b; });
    };
    var xs = cut(0);
    var ys = cut(1);
    var has = function (i, j) {
      return rects.some(function (r) { return xs[i] >= r[0] && xs[i] < r[0] + r[2] && ys[j] >= r[1] && ys[j] < r[1] + r[3] && i + 1 < xs.length && j + 1 < ys.length; });
    };
    var fill = '';
    var edge = '';
    var line = function (a, b, c, d) { edge += 'M' + a * z + ' ' + b * z + 'L' + c * z + ' ' + d * z; };
    for (var j = 0; j + 1 < ys.length; j++) {
      for (var i = 0; i + 1 < xs.length; i++) {
        if (!has(i, j)) continue;
        fill += 'M' + xs[i] * z + ' ' + ys[j] * z + 'H' + xs[i + 1] * z + 'V' + ys[j + 1] * z + 'H' + xs[i] * z + 'Z';
        if (!has(i - 1, j)) line(xs[i], ys[j], xs[i], ys[j + 1]);
        if (!has(i + 1, j)) line(xs[i + 1], ys[j], xs[i + 1], ys[j + 1]);
        if (!has(i, j - 1)) line(xs[i], ys[j], xs[i + 1], ys[j]);
        if (!has(i, j + 1)) line(xs[i], ys[j + 1], xs[i + 1], ys[j + 1]);
      }
    }
    return { fill: fill, edge: edge };
  }

  /* The map from above, in game pixels. Boxes stand at their real size; the reach and the distances are worked out here.
     With tiles, areas, ways and spots are given in tiles. */
  function engDrawMap(canvas, fig, k, animate) {
    var full = canvas.clientWidth;
    var z = Math.min(full / fig.view[0], 440 / fig.view[1]);
    var W = Math.round(fig.view[0] * z);
    var H = Math.round(fig.view[1] * z);
    var x0 = Math.floor((full - W) / 2);
    var st = fig.states[k];
    var was = k ? fig.states[k - 1] : null;
    var out = { items: {}, under: '', svg: '', over: '' };
    var at = {};
    var id = 'eng-clip-' + Math.round(fig.view[0]) + '-' + Math.round(fig.view[1]);
    var tile = fig.tile ? 32 * z : z;
    var names = [];
    var lit = function (n) { return st.on.indexOf(n) !== -1; };
    // on a large map one square of the grid is several tiles
    var grid = 32;
    while (grid * z < 7) grid *= 2;
    var legend = '<span class="eng-key"><i class="is-tile"></i>' + engTr(grid === 32 ? '{a}픽셀(1타일)' : '{a}픽셀({b}타일)', { a: grid, b: grid / 32 }) + '</span>' +
      fig.keys.map(function (q) { return '<span class="eng-key"><i class="is-area is-' + q.tint + '"></i>' + esc(q.text) + '</span>'; }).join('');
    st.bodies.forEach(function (b) {
      at[b.name] = { l: b.x - b.box[0], t: b.y - b.box[1], r: b.x + b.box[2] + 1, b: b.y + b.box[3] + 1, x: b.x + 0.5, y: b.y + 0.5 };
      var p = at[b.name];
      var old = was && was.bodies.filter(function (o) { return o.name === b.name; })[0];
      var w = engSize(canvas, 'eng-body-n', esc(b.name)).w;
      var name = { x: (p.l + p.r) / 2 * z - w / 2, y: p.t * z - 18, w: w, h: 15 };
      var shift = 0;
      st.bodies.forEach(function (o) {
        var l = (o.x - o.box[0]) * z;
        var r = (o.x + o.box[2] + 1) * z;
        if (o === b || name.y >= (o.y + o.box[3] + 1) * z || name.y + 15 <= (o.y - o.box[1]) * z || name.x >= r || name.x + w <= l) return;
        var by = o.x > b.x ? l - name.x - w - 2 : r - name.x + 2;
        if (Math.abs(by) < w / 3) shift = by;
      });
      name.x += shift;
      names.forEach(function (o) { if (name.x < o.x + o.w && o.x < name.x + w && Math.abs(name.y - o.y) < 15) name.y = o.y - 16; });
      names.push(name);
      out.items[b.name] = {
        x: x0 + p.l * z, y: p.t * z, w: (p.r - p.l) * z, h: (p.b - p.t) * z,
        cls: 'eng-node eng-body is-' + b.tint + (lit(b.name) || (old && (old.x !== b.x || old.y !== b.y)) ? ' is-on' : ''),
        html: '<span class="eng-body-n" style="bottom:calc(100% + ' + (p.t * z - 15 - name.y) + 'px)' + (shift ? ';transform:translateX(' + shift + 'px)' : '') + '">' + esc(b.name) + '</span><i style="left:' + (p.x - p.l) * z + 'px;top:' + (p.y - p.t) * z + 'px"></i>'
      };
    });
    var g = '<rect class="eng-land" width="' + W + '" height="' + H + '" rx="6"/>';
    var edges = '';
    st.areas.forEach(function (a) {
      var u = engUnion(a.rects, tile);
      g += '<path class="eng-area is-' + a.tint + '" d="' + u.fill + '"/>';
      edges += '<path class="eng-area-e is-' + a.tint + (lit(a.name) ? ' is-new' : '') + '" d="' + u.edge + '"/>';
    });
    for (var i = grid; i < fig.view[0]; i += grid) g += engLine(i * z, 0, i * z, H, 'eng-rule is-part');
    for (i = grid; i < fig.view[1]; i += grid) g += engLine(0, i * z, W, i * z, 'eng-rule is-part');
    g += edges;
    st.reach.slice().sort(function (a, b) { return a.round - b.round; }).forEach(function (r) {
      var b = at[r.of];
      g += r.round
        ? '<rect class="eng-round" x="' + (b.l - r.r) * z + '" y="' + (b.t - r.r) * z + '" width="' + (b.r - b.l + 2 * r.r) * z + '" height="' + (b.b - b.t + 2 * r.r) * z + '" rx="' + r.r * z + '"/>'
        : '<path class="eng-reach" d="' + engReach(b, r.r, z) + '"/>';
      if (r.text) legend += '<span class="eng-key"><i class="' + (r.round ? 'is-round' : 'is-reach') + '"></i>' + esc(r.text) + '</span>';
    });
    out.under = '<defs><clipPath id="' + id + '"><rect width="' + W + '" height="' + H + '" rx="6"/></clipPath></defs><g transform="translate(' + x0 + ' 0)"><g clip-path="url(#' + id + ')">' + g + '</g></g>';
    // a label keeps inside the map and goes under the ones already there
    var taken = st.bodies.map(function (b) { var p = at[b.name]; return { x: p.l * z, y: p.t * z - 18, w: (p.r - p.l) * z, h: (p.b - p.t) * z + 18 }; });
    taken = taken.concat(names);
    var label = function (cls, html, x, y, side) {
      var s = engSize(canvas, cls, html);
      x = Math.round(Math.max(2, Math.min(W - s.w - 2, side === 'r' ? x : x - s.w / 2)));
      taken.forEach(function (o) { if (x < o.x + o.w && o.x < x + s.w && y < o.y + o.h && o.y < y + s.h) y = o.y + o.h + 2; });
      y = Math.round(Math.max(2, Math.min(H - s.h - 2, y)));
      taken.push({ x: x, y: y, w: s.w, h: s.h });
      out.over += '<span class="' + cls + '" style="left:' + (x0 + x) + 'px;top:' + y + 'px">' + html + '</span>';
    };
    var bar = function (x1, y1, x2, y2) {
      var flat = y1 === y2;
      return engLine(x0 + x1 * z, y1 * z, x0 + x2 * z, y2 * z, 'eng-gauge') +
        [[x1, y1], [x2, y2]].map(function (p) { return engLine(x0 + p[0] * z - (flat ? 0 : 4), p[1] * z - (flat ? 4 : 0), x0 + p[0] * z + (flat ? 0 : 4), p[1] * z + (flat ? 4 : 0), 'eng-gauge'); }).join('');
    };
    st.areas.forEach(function (a) {
      a.rects.forEach(function (r) { if (r[4]) label('eng-area-n is-' + a.tint, esc(r[4]), (r[0] + r[2] / 2) * tile, (r[1] + r[3] / 2) * tile - 8); });
    });
    st.paths.forEach(function (p) {
      var pts = p.pts.map(function (q) { return [x0 + q[0] * tile, q[1] * tile]; });
      out.svg += engWire(pts, lit(p.name) ? 'is-new' : '');
      if (!p.text) return;
      // the words stand at the middle of the longest part
      var best = 0;
      var len = function (n) { return Math.hypot(pts[n + 1][0] - pts[n][0], pts[n + 1][1] - pts[n][1]); };
      for (var n = 1; n + 1 < pts.length; n++) if (len(n) > len(best)) best = n;
      label('eng-gauge-n' + (lit(p.name) ? '' : ' is-plain'), esc(p.text), (pts[best][0] + pts[best + 1][0]) / 2 - x0, (pts[best][1] + pts[best + 1][1]) / 2 + 4);
    });
    st.spots.forEach(function (p) {
      out.svg += '<circle class="eng-pin-dot' + (lit(p.name) ? ' is-new' : '') + '" cx="' + (x0 + p.x * tile) + '" cy="' + p.y * tile + '" r="4"/>';
      if (p.text) label('eng-gauge-n' + (lit(p.name) ? '' : ' is-plain'), esc(p.text), p.x * tile + 8, p.y * tile - 8, 'r');
    });
    st.gauges.forEach(function (q) {
      var a = at[q.a];
      var b = at[q.b];
      if (q.center) {
        // over the boxes: it runs from center to center
        out.over += '<svg class="eng-over" width="' + full + '" height="' + H + '">' + engLine(x0 + a.x * z, a.y * z, x0 + b.x * z, b.y * z, 'eng-center') + '</svg>';
        var far = Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
        label('eng-gauge-n is-plain', esc(q.text) + ' ' + Math.round(far * 10) / 10, (a.x + b.x) / 2 * z, (a.y + b.y) / 2 * z - 19);
        return;
      }
      var dx = Math.max(0, b.l - a.r, a.l - b.r);
      var dy = Math.max(0, b.t - a.b, a.t - b.b);
      var d = engDist(dx, dy);
      var near = st.reach.filter(function (r) { return r.of === q.a && !r.round; })[0];
      // down (or up) from the side of the first box, then across to the second
      var gx = dx ? (b.l > a.r ? a.r : a.l) : Math.min(a.r, b.r);
      var gy = dy ? (b.t > a.b ? b.t : b.b) : Math.min(a.b, b.b);
      if (dy) {
        out.svg += bar(gx, b.t > a.b ? a.b : a.t, gx, gy);
        label('eng-gauge-n', engTr('세로') + ' ' + dy, gx * z + 6, (gy + (b.t > a.b ? a.b : a.t)) / 2 * z - 8, 'r');
      }
      if (dx) {
        out.svg += bar(gx, gy, b.l > a.r ? b.l : b.r, gy);
        label('eng-gauge-n', engTr('가로') + ' ' + dx, (gx + (b.l > a.r ? b.l : b.r)) / 2 * z, gy * z + (dy && b.t > a.b ? -21 : 5));
      }
      label('eng-far ' + (!near || d <= near.r ? 'is-use' : 'is-die'), engTr('거리') + ' ' + d + (q.text ? '<b>' + esc(q.text) + '</b>' : ''), b.x * z, b.b * z + 6);
    });
    out.over += '<div class="eng-keys" style="top:' + (H + 10) + 'px;left:' + x0 + 'px;width:' + W + 'px">' + legend + '</div>';
    engPaint(canvas, out, H + 10 + engSize(canvas, 'eng-keys', legend, W).h, animate);
  }

  /* A value worked out line by line. A name inside a line stands with the value it has at this step. */
  function engDrawCalc(canvas, fig, k, animate) {
    var st = fig.states[k];
    var was = k ? fig.states[k - 1] : null;
    var now = {};
    var old = {};
    st.vals.concat(st.calcs).forEach(function (v) { now[v.name] = v.val; });
    if (was) was.vals.concat(was.calcs).forEach(function (v) { old[v.name] = v.val; });
    var on = function (n) { return was && old[n] !== now[n] ? ' is-on' + (animate ? ' is-in' : '') : ''; };
    var names = Object.keys(now).sort(function (a, b) { return b.length - a.length; });
    var expr = function (t, self) {
      var out = '';
      while (t) {
        var n = names.filter(function (x) { return x !== self && t.indexOf(x) === 0; })[0];
        if (n) out += '<span class="eng-x' + on(n) + '"><small>' + esc(n) + '</small><b>' + esc(now[n]) + '</b></span>';
        else out += esc(t.charAt(0));
        t = t.slice(n ? n.length : 1);
      }
      // a division stays on one line
      return out.replace(/ ÷ /g, '\u00a0÷\u00a0');
    };
    canvas.innerHTML = '<div class="eng-vals">' + st.vals.map(function (v) {
      return '<div class="eng-val"><span class="eng-val-n">' + esc(v.name) + '</span><span class="eng-val-a">' + engText(v.addr || '') + '</span><div class="eng-c is-use' + on(v.name) + '">' + esc(v.val) + '</div></div>';
    }).join('') + '</div><div class="eng-calcs">' + st.calcs.map(function (c, i) {
      return '<div class="eng-calc' + (i === st.calcs.length - 1 ? ' is-last' : '') + '"><span class="eng-calc-n">' + esc(c.name) + '</span>' +
        '<div class="eng-calc-x"><div>' + expr(c.expr, c.name) + '</div>' + (c.note ? '<small>' + engText(c.note) + '</small>' : '') + '</div>' +
        '<div class="eng-c' + on(c.name) + '">' + esc(c.val) + '</div></div>';
    }).join('') + '</div>';
  }

  // Back in the document: the place it was read at. The browser puts its own remembered place after the event, so once more after it.
  function engKeepPlace(y) {
    window.scrollTo(0, y);
    requestAnimationFrame(function () { if (state.section === 'engine') window.scrollTo(0, y); });
  }

  function engGo(slug, scene) {
    var x = { sec: 'engine', doc: slug, scene: scene || 0 };
    if (state.dwin) dwinLeave(function () { xsecGo(x, null); });
    else xsecGo(x, null);
  }

  function engBind() {
    if (state.eng.bound) return;
    state.eng.bound = true;
    document.addEventListener('click', function (e) {
      var go = e.target.closest('[data-eng-go]');
      if (go) { engGo(go.getAttribute('data-eng-go')); return; }
      if (state.section !== 'engine') return;
      var row = e.target.closest('[data-eng-row]');
      if (row) { openDictModal(row.getAttribute('data-eng-row'), row); return; }
      var fold = e.target.closest('[data-eng-fold]');
      if (fold) {
        var g = fold.getAttribute('data-eng-fold');
        state.eng.shut[g] = !state.eng.shut[g];
        state.sectionPanes.engine.side.innerHTML = engSidebar();
        var again = state.sectionPanes.engine.side.querySelector('[data-eng-fold="' + g + '"]');
        if (again) again.focus({ preventScroll: true });
        return;
      }
      var pick = e.target.closest('.sec-side [data-eng-doc]');
      if (pick) { secHandleSidePick('engine', pick.getAttribute('data-eng-doc')); return; }
      var move = e.target.closest('[data-eng-move]');
      if (move) {
        var sec = engScene(move).el;
        engStep(move, parseInt(sec.getAttribute('data-eng-at') || '0', 10) + parseInt(move.getAttribute('data-eng-move'), 10));
        return;
      }
      var step = e.target.closest('[data-eng-step]');
      if (step) engStep(step, parseInt(step.getAttribute('data-eng-step'), 10));
    });
    document.addEventListener('keydown', function (e) {
      if (state.section !== 'engine' || state.dwin) return;
      var li = e.target.closest ? e.target.closest('[data-eng-step]') : null;
      if (li && (e.key === 'Enter' || e.key === ' ') && e.target === li) {
        e.preventDefault();
        engStep(li, parseInt(li.getAttribute('data-eng-step'), 10));
      }
    });
    window.addEventListener('scroll', function () {
      if (state.section === 'engine' && !state.scrollLocked) state.eng.y = window.scrollY;
    }, { passive: true });
  }

  /* The pair check (scene check|dolmen): pick a unit, or another image or Iscript for it, and see what each request for an animation
     meets. The way there: units -> flingy -> sprites -> images -> Iscript. A script's list is filled up with one 0 to an even number
     of slots; in the original scripts a list that is not filled up ends in a used slot, so a 0 at the end is no slot, but a request
     for it still finds that 0. */

  /* What a script does from one offset on as a unit's main image: whether it reaches `end`, and the largest frame it picks (`frame` as
     written, `faced` with the direction added). Both ways of a jump are followed but two: a main image never takes pwrupcondjmp, and
     randcondjmp 255 always jumps. The unit's facing counts as 16 until setfldirect names it. */
  function engPairRun(start, turns) {
    var memo = state.eng.runs || (state.eng.runs = {});
    var key = (turns ? 't' : '') + start;
    if (memo[key]) return memo[key];
    var run = memo[key] = { end: false, frame: 0, faced: 0, tiles: [], sets: [] };
    var side = function (face) {
      if (!turns) return 0;
      if (face < 0) return 16;
      var q = (face + 4) >> 3;
      return q > 16 ? 32 - q : q;
    };
    var seen = {};
    var todo = [[start, 0, 0, -1]];  // offset, where `return` goes, base frame (-1: past the list or by tileset), facing 0~255 (-1: not known)
    while (todo.length) {
      var at = todo.pop();
      var c = state.iscCode.get(at[0]);
      if (seen[at] || !c) continue;
      seen[at] = true;
      var op = state.iscOps[c[1]].name;
      var next = at[0] + iscSize(c);
      var back = at[1];
      var base = at[2];
      var faces = [at[3]];
      var turn = function (by) { return at[3] < 0 ? -1 : (at[3] + 8 * by) & 255; };
      if (op === 'end') { run.end = true; continue; }
      if (op === 'goto') next = c[2];
      else if (op === 'call') { back = next; next = c[2]; }
      else if (op === 'return') next = back;
      else if (op === 'playfram' || op === 'engframe') base = c[2];
      else if (op === 'playframtile') { run.tiles.push([c[2], side(at[3])]); base = -1; }
      else if (op === 'engset' && c[2]) { run.sets.push([Math.max(base, 0), c[2]]); base = -1; }
      else if (op === 'setfldirect') faces = [(8 * c[2]) & 255];
      else if (op === 'turnccwise') faces = [turn(-c[2])];
      else if (op === 'turncwise') faces = [turn(c[2])];
      else if (op === 'turnrand') faces = [turn(-c[2]), turn(c[2])];
      else if (op === 'turn1cwise') faces = [at[3], turn(1)];
      else if (/condjmp$/.test(op) && op !== 'pwrupcondjmp') {
        todo.push([c[c.length - 1], back, base, at[3]]);
        if (op === 'randcondjmp' && c[2] === 255) continue;
      }
      faces.forEach(function (face) {
        if (base >= 0) {
          run.frame = Math.max(run.frame, base);
          run.faced = Math.max(run.faced, base + side(face));
        }
        todo.push([next, back, base, face]);
      });
    }
    return run;
  }

  // What animation n meets when this script runs on this image: { kind, and the number its reason names }
  function engPairMeets(image, script, n) {
    var get = function (col) { return datRaw(state.datTables.get('images')._col[col], image) & 1; };
    var slots = state.iscById.get(script).slots;
    var count = slots.length - (slots[slots.length - 1] ? 0 : 1);
    if (n > 1 && !get('usesFullIscript')) return { kind: 'skip' };
    if (n >= slots.length) return { kind: 'far', count: count };
    if (!slots[n]) return { kind: 'rock', at: 0 };
    var run = engPairRun(slots[n], get('hasDirections'));
    if (n === 1 && !run.end) return { kind: 'stay', at: slots[n] };
    if (n !== 1 && run.end) return { kind: 'gone', at: slots[n] };
    var frames = state.iscData.imageFrames[image];
    var plain = [run.frame].concat(run.sets.map(function (s) { return s[0] + s[1] * frames; }));
    // playframtile keeps the picture when its number with the tileset (0~7) is past the last frame; the direction comes on top
    var faced = [run.faced].concat(run.tiles.map(function (t) { return t[0] < frames ? Math.min(t[0] + 7, frames - 1) + t[1] : 0; }));
    var most = Math.max.apply(null, plain);
    var turned = most < frames;
    if (turned) most = Math.max.apply(null, faced);
    return most < frames ? { kind: 'play', at: slots[n] } : { kind: 'hidden', at: slots[n], frames: frames, most: most, turned: turned };
  }

  function engDrawDolmen(canvas, fig, k, animate) {
    // what happens, the animations it asks for (attacks: the first shot, then the next ones), a short note
    var ASKS = [
      ['생성', [0], '만들어질 때'],
      ['걷기', [11], '움직이기 시작할 때'],
      ['비비다 멈춤', [12], '도착해서 멈출 때도'],
      ['지상 공격', [2, 5], '첫 발 2, 다음 발 5'],
      ['공중 공격', [3, 6], '첫 발 3, 다음 발 6'],
      ['죽음', [1], ''],
      ['건물 완성', [16], '건물만']
    ];
    // the worst first: of the two animations of an attack the worse is shown
    var KINDS = {
      gone: ['사라짐', 'die', function () { return engTr('end에 닿아 그림이 없어짐'); }],
      rock: ['바위', 'die', function (m, n) { return engTr(n === 1 ? '칸의 값이 0, 유닛 칸도 안 돌아옴' : '칸의 값이 0'); }],
      stay: ['안 끝남', 'die', function () { return engTr('end가 없어 유닛 칸이 안 돌아옴'); }],
      far: ['알 수 없음', 'hide', function (m, n) { return engTr('목록은 {a}칸인데 {b}번을 요청', { a: m.count, b: n }); }],
      hidden: ['안 보임', 'hide', function (m) { return engTr(m.turned ? '그림은 {a}장인데 방향을 더해 {b}번까지 고름' : '그림은 {a}장인데 {b}번까지 고름', { a: m.frames, b: m.most }); }],
      skip: ['무시', 'free', function () { return engTr('전체 스크립트가 0이라 안 받음'); }],
      play: ['있음', 'use']
    };
    var ROCK = '<svg class="eng-d-rock" viewBox="0 0 16 12" aria-hidden="true"><path d="M1 3.6 3.2 1h9.6L15 3.6 14 5H2zM3.8 6h2.6v5.2H3.8zM9.6 6h2.6v5.2H9.6z"/></svg>';
    var units = state.datTables.get('units');
    var images = state.datTables.get('images');
    var get = function (table, col, i) { return datRaw(state.datTables.get(table)._col[col], i); };
    var ownImage = function (unit) { return get('sprites', 'image', get('flingy', 'sprite', get('units', 'flingy', unit))); };
    var ownScript = function (image) { return get('images', 'iscript', image); };
    var part = function (name) { return canvas.querySelector('[data-eng-d="' + name + '"]'); };

    // a unit brings its own image and Iscript, an image its own Iscript
    var choose = function (what, id) {
      var p = state.eng.pair || (state.eng.pair = {});
      p[what] = id;
      if (what === 'unit') p.image = ownImage(id);
      if (what !== 'script') p.script = ownScript(p.image);
    };

    var paint = function () {
      var p = state.eng.pair;
      var own = { image: ownImage(p.unit), script: ownScript(p.image) };
      part('unit').firstChild.textContent = datItemName(units, p.unit);
      part('reset').hidden = p.image === own.image && p.script === own.script;
      ['image', 'script'].forEach(function (what) {
        part(what).firstChild.textContent = p[what];
        part(what).classList.toggle('is-new', p[what] !== own[what]);
        part(what + '-own').textContent = p[what] === own[what] ? '' : engTr('원래 {n}', { n: own[what] });
      });
      part('image-link').innerHTML = '<button type="button" class="eng-d-go" data-dat-go="images:' + p.image + '" data-tr-skip>' + datNameHtml(datItemName(images, p.image)) + '</button>';
      part('script-link').innerHTML = '<button type="button" class="eng-d-go" data-isc-go="script:' + p.script + '" data-tr-skip>' + datNameHtml(iscScriptName(p.script)) + '</button>';
      part('full').textContent = get('images', 'usesFullIscript', p.image) & 1;
      part('frames').textContent = state.iscData.imageFrames[p.image];

      var bad = 0;
      var rows = ASKS.filter(function (a) {
        return a[1][0] !== 16 || get('units', 'traitFlags', p.unit) & 1;
      }).map(function (a) {
        var met = a[1].map(function (n) { return engPairMeets(p.image, p.script, n); });
        var kind = Object.keys(KINDS).filter(function (w) { return met.some(function (m) { return m.kind === w; }); })[0];
        var i = met.findIndex(function (m) { return m.kind === kind; });
        var why = KINDS[kind][2] ? KINDS[kind][2](met[i], a[1][i]) : engTr(a[2]);
        var at = met.map(function (m) { return m.at ? iscPos(m.at) : m.at === 0 ? '0' : ''; });
        if (at[0] === at[1]) at.pop();
        if (kind !== 'play') bad++;
        return '<div class="eng-d-row"><div class="eng-d-ask"><b>' + esc(engTr(a[0])) + '</b><span class="eng-d-no">' + a[1].join(' · ') + '</span>' + (why ? '<small>' + esc(why) + '</small>' : '') + '</div>' +
          '<span class="eng-d-at mono">' + at.filter(Boolean).join('<br>') + '</span>' +
          '<div class="eng-c is-' + KINDS[kind][1] + '"><span>' + (kind === 'rock' ? ROCK : '') + esc(engTr(KINDS[kind][0])) + '</span></div></div>';
      });
      part('rows').innerHTML = '<div class="eng-d-row is-top">' + ['요청하는 동작', '칸의 값', '결과'].map(function (t) { return '<span>' + esc(engTr(t)) + '</span>'; }).join('') + '</div>' + rows.join('');
      part('sum').textContent = bad ? engTr('요청받으면 탈 나는 행동 {n}', { n: bad }) : engTr('탈 없음');
      part('sum').className = 'eng-d-sum' + (bad ? '' : ' is-fine');
    };

    var pick = function (what, title, all, button) {
      var list = function (q) {
        var words = q.toLowerCase().split(/\s+/).filter(Boolean);
        var rows = all.map(function (x) {
          var hit = words.every(function (w) { return /^\d+$/.test(w) ? Number(w) === x[0] : x[1].toLowerCase().indexOf(w) !== -1; });
          return hit ? '<button type="button" class="trg-vrow trg-vlink' + (x[0] === state.eng.pair[what] ? ' is-on' : '') + '" data-eng-pick="' + x[0] + '"><span class="trg-vno mono">' + x[0] + '</span><span class="trg-vname" data-tr-skip>' + esc(x[1]) + '</span></button>' : '';
        }).join('');
        return rows ? '<div class="trg-card trg-vlist">' + rows + '</div>' : '<div class="u-modal-empty">일치 없음</div>';
      };
      openModal({
        title: engTr(title),
        toolbar: '<input type="search" class="u-modal-search" placeholder="번호 · 이름 검색" aria-label="번호 · 이름 검색" autocomplete="off" spellcheck="false">',
        body: list(''),
        size: 'md',
        tall: true,
        opener: button,
        onMount: function (bar, body) {
          var show = function (html) {
            if (html) { body.innerHTML = html; body.scrollTop = 0; }
            var rows = body.querySelector('.trg-vlist');
            if (rows) rows.onclick = function (e) {
              var row = e.target.closest('[data-eng-pick]');
              if (!row) return;
              rows.onclick = null;  // a second click while the window closes would step back once more
              choose(what, Number(row.getAttribute('data-eng-pick')));
              paint();
              requestCloseOverlay('common');
            };
          };
          var input = bar.querySelector('input');
          input.addEventListener('input', function () { show(list(input.value)); });
          show('');
          body.querySelector('.is-on').scrollIntoView({ block: 'center' });
        }
      });
    };

    if (!state.eng.pair) choose('unit', 162);
    if (!canvas.querySelector('.eng-d-pick')) {
      // drawn once: the buttons stay, so the focus comes back to the one that opened the window
      var opens = function (what, cls) { return '<button type="button" class="' + cls + '" data-eng-d="' + what + '" aria-haspopup="dialog" aria-controls="common-modal"><span data-tr-skip></span><span class="scope-caret" aria-hidden="true">▾</span></button>'; };
      var val = function (name, addr, box, more) {
        return '<div class="eng-val"><div><span class="eng-val-n">' + esc(engTr(name)) + '</span><span class="eng-val-a">' + engText(addr) + '</span></div>' + box + '<div class="eng-d-under">' + (more || '') + '</div></div>';
      };
      var under = function (what) { return '<span data-eng-d="' + what + '-link"></span><small data-eng-d="' + what + '-own"></small>'; };
      canvas.innerHTML = '<div class="eng-d-top">' + opens('unit', 'compact-btn eng-d-pick') + '<button type="button" class="compact-btn" data-eng-d="reset">' + esc(engTr('되돌리기')) + '</button></div>' +
        '<div class="eng-vals">' +
          val('주 이미지', '0x666160', opens('image', 'eng-c eng-d-set'), under('image')) +
          val('Iscript', '0x66EC48', opens('script', 'eng-c eng-d-set'), under('script')) +
          val('전체 스크립트', '0x66D4D8', '<div class="eng-c" data-eng-d="full"></div>') +
          val('그림 장수', '', '<div class="eng-c" data-eng-d="frames"></div>') +
        '</div><div data-eng-d="sum"></div><div class="eng-d-rows" data-eng-d="rows"></div>';
      var named = function (t) { return t.names.map(function (name, i) { return [i, name]; }); };
      part('unit').onclick = function () { pick('unit', '유닛', named(units), part('unit')); };
      part('image').onclick = function () { pick('image', '주 이미지', named(images), part('image')); };
      part('script').onclick = function () { pick('script', 'Iscript', state.iscScripts.map(function (s) { return [s.id, iscScriptName(s.id)]; }), part('script')); };
      part('reset').onclick = function () {
        choose('unit', state.eng.pair.unit);
        paint();
        part('unit').focus();  // the button is gone
      };
    }
    paint();
  }

  /* Download section: one card (zip name, the screen language's JSON count and size, 받기); 받기 opens the 받을 파일 window
     (common modal): eight data rows (tab names, all on), the README row that cannot be turned off, the languages
     (한국어 · English, the screen's first; the last one cannot be turned off), JSON count · size, 전체 선택, 받기. The
     browser packs the zip from data/<file>.json · data/en/<file>.json and the README pieces (data/readme.json): one
     language at the top; both = Korean at the top and English in en/. Deflate by CompressionStream when there is one,
     else stored. */
  var DL_LABELS = {
    'README.md': function () { return '파일 설명'; },
    'eud.json': function (n) { return '주소 ' + n[0].toLocaleString(); },
    'triggers.json': function (n) { return '조건 ' + n[0] + ' · 액션 ' + n[1]; },
    'dat.json': function (n) { return '표 ' + n[0]; },
    'chk.json': function (n) { return '구역 ' + n[0]; },
    'tbl.json': function (n) { return '문자열 ' + n[0].toLocaleString(); },
    'iscript.json': function (n) { return '스크립트 ' + n[0] + ' · 명령 ' + n[1]; },
    'aiscript.json': function (n) { return '스크립트 ' + n[0] + ' · 명령 ' + n[1]; },
    'colors.json': function (n) { return '팔레트 ' + n[0] + '개'; }
  };
  // the row names: the section tabs' text; colors.json is the player colors window's
  var DL_SECTION = { 'eud.json': 'dict', 'triggers.json': 'triggers', 'dat.json': 'dat', 'chk.json': 'chk', 'tbl.json': 'tbl',
                     'iscript.json': 'iscript', 'aiscript.json': 'ai' };

  function dlData() {
    return (state.data && state.data.download) || null;
  }

  function dlSize(bytes) {
    return bytes >= 104858 ? (bytes / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(bytes / 1024)) + 'KB';
  }

  function dlJsonFiles() {
    var d = dlData();
    return d ? d.files.map(function (f) { return f[0]; }).filter(function (n) { return /\.json$/.test(n); }) : [];
  }

  // JSON count and packed size of a choice (the build's deflated sizes; README once per language)
  function dlTotal(files, langs) {
    var d = dlData();
    var bytes = 0;
    langs.forEach(function (l) {
      var k = l === 'en' ? 1 : 0;
      bytes += d.sizes['README.md'][k];
      files.forEach(function (f) { bytes += d.sizes[f][k]; });
    });
    return 'JSON ' + files.length * langs.length + '개 · ' + dlSize(bytes);
  }

  function dlSectionSummary() {
    var d = dlData();
    return d ? dlTotal(dlJsonFiles(), [I18N.lang === 'en' ? 'en' : 'ko']) : '';
  }

  function dlItems() {
    var d = dlData();
    return d ? d.files : [];
  }

  function dlRender() {
    var d = dlData();
    if (!d) return '';
    return (
      '<div class="dl-wrap">' +
        '<div class="trg-card dl-card">' +
          '<div class="dl-name mono">' + esc(d.file) + '</div>' +
          '<div class="dl-sub mono">' + esc(dlSectionSummary()) + '</div>' +
          '<button type="button" class="dl-btn" data-dl-open>받기</button>' +
        '</div>' +
        '<p class="dl-credit"><span>주소 이름 · 1.16.1 미지원 참고: </span><span data-tr-skip>EUDDB (FaRTy1billion)</span></p>' +
      '</div>'
    );
  }

  function dlRowName(f) {
    if (f === 'colors.json') return '플레이어 색';
    var sec = SECTIONS.filter(function (x) { return x.id === DL_SECTION[f]; })[0];
    return sec ? sec.label : f;
  }

  function dlPickBody() {
    var d = dlData();
    var p = state.dlPick;
    var rows = d.files.filter(function (f) { return /\.json$/.test(f[0]); }).map(function (f) {
      var on = p.files.indexOf(f[0]) !== -1;
      return '<label class="dl-pick-row' + (on ? '' : ' is-off') + '">' +
        '<input type="checkbox" data-dl-file="' + esc(f[0]) + '"' + (on ? ' checked' : '') + '>' +
        '<span class="dl-pick-name">' + esc(dlRowName(f[0])) + '</span>' +
        '<span class="dl-pick-file mono">' + esc(f[0]) + '</span>' +
        '<span class="dl-pick-count">' + esc(DL_LABELS[f[0]](f.slice(1))) + '</span>' +
      '</label>';
    }).join('');
    rows += '<label class="dl-pick-row is-locked"><input type="checkbox" checked disabled>' +
      '<span class="dl-pick-name">README</span><span class="dl-pick-file mono">README.md</span>' +
      '<span class="dl-pick-count">고른 파일의 설명</span></label>';
    return '<div class="trg-card dl-pick">' + rows + '</div>' +
      '<div class="dl-langs"><span class="dl-langs-label">언어</span>' +
        '<button type="button" class="m-pill' + (p.langs.ko ? ' active' : '') + '" data-dl-lang="ko" aria-pressed="' + p.langs.ko + '" data-tr-skip>한국어</button>' +
        '<button type="button" class="m-pill' + (p.langs.en ? ' active' : '') + '" data-dl-lang="en" aria-pressed="' + p.langs.en + '">English</button>' +
      '</div>';
  }

  function dlPickFoot() {
    var p = state.dlPick;
    var langs = ['ko', 'en'].filter(function (l) { return p.langs[l]; });
    var files = dlJsonFiles().filter(function (f) { return p.files.indexOf(f) !== -1; });
    return '<span class="mono dl-total">' + esc(p.failed ? '받지 못했음' : dlTotal(files, langs)) + '</span>' +
      '<div class="modal-foot-btns">' +
        '<button type="button" class="compact-btn" data-dl-all>' + (files.length === dlJsonFiles().length ? '전체 해제' : '전체 선택') + '</button>' +
        '<button type="button" class="compact-btn primary-btn" data-dl-go' + (files.length && !p.busy ? '' : ' disabled') + '>' +
          (p.busy ? '묶는 중' : '받기') + '</button>' +
      '</div>';
  }

  function dlPaint() {
    if (!state.dlPick || els.commonModal.hidden) return;
    els.commonModalBody.innerHTML = dlPickBody();
    els.commonModalFooter.innerHTML = dlPickFoot();
  }

  function dlOpen(opener) {
    if (!dlData()) return;
    state.dlPick = { files: dlJsonFiles(), langs: { ko: I18N.lang !== 'en', en: I18N.lang === 'en' }, busy: false, failed: false };
    openModal({ title: '받을 파일', body: dlPickBody(), footer: dlPickFoot(), size: 'md', opener: opener,
                onClose: function () { state.dlPick = null; } });
    els.commonModalDialog.classList.add('dl-modal');
  }

  var DL_CRC = null;

  function dlCrc(u8) {
    if (!DL_CRC) {
      DL_CRC = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        DL_CRC[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) crc = DL_CRC[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function dlDeflate(u8) {
    if (typeof CompressionStream !== 'function') return Promise.resolve(null);
    try {
      var out = new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return new Response(out).arrayBuffer().then(function (b) { return new Uint8Array(b); }, function () { return null; });
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  // A zip (UTF-8 names, the build date, deflate or stored) of [{ name, data: Uint8Array }]
  function dlZip(entries, date) {
    var enc = new TextEncoder();
    var dosDate = ((date[0] - 1980) << 9) | (date[1] << 5) | date[2];
    return Promise.all(entries.map(function (e) { return dlDeflate(e.data); })).then(function (packed) {
      var parts = [];
      var central = [];
      var offset = 0;
      entries.forEach(function (e, i) {
        var name = enc.encode(e.name);
        var crc = dlCrc(e.data);
        var deflated = packed[i] && packed[i].length < e.data.length ? packed[i] : null;
        var body = deflated || e.data;
        var h = new DataView(new ArrayBuffer(30));
        h.setUint32(0, 0x04034b50, true);
        h.setUint16(4, 20, true);
        h.setUint16(6, 0x0800, true);
        h.setUint16(8, deflated ? 8 : 0, true);
        h.setUint16(10, 0, true);
        h.setUint16(12, dosDate, true);
        h.setUint32(14, crc, true);
        h.setUint32(18, body.length, true);
        h.setUint32(22, e.data.length, true);
        h.setUint16(26, name.length, true);
        parts.push(new Uint8Array(h.buffer), name, body);
        var c = new DataView(new ArrayBuffer(46));
        c.setUint32(0, 0x02014b50, true);
        c.setUint16(4, 20, true);
        c.setUint16(6, 20, true);
        c.setUint16(8, 0x0800, true);
        c.setUint16(10, deflated ? 8 : 0, true);
        c.setUint16(12, 0, true);
        c.setUint16(14, dosDate, true);
        c.setUint32(16, crc, true);
        c.setUint32(20, body.length, true);
        c.setUint32(24, e.data.length, true);
        c.setUint16(28, name.length, true);
        c.setUint32(42, offset, true);
        central.push(new Uint8Array(c.buffer), name);
        offset += 30 + name.length + body.length;
      });
      var cdSize = central.reduce(function (n, x) { return n + x.length; }, 0);
      var end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true);
      end.setUint16(8, entries.length, true);
      end.setUint16(10, entries.length, true);
      end.setUint32(12, cdSize, true);
      end.setUint32(16, offset, true);
      return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: 'application/zip' });
    });
  }

  // The README of a choice from its pieces ([conditions, text]): file:x.json, any:a.json b.json, both
  function dlReadme(pieces, files, both) {
    var text = pieces.filter(function (pc) {
      return pc[0].every(function (c) {
        if (c === 'both') return both;
        if (c.indexOf('file:') === 0) return files.indexOf(c.slice(5)) !== -1;
        return c.slice(4).split(' ').some(function (w) { return files.indexOf(w) !== -1; });
      });
    }).map(function (pc) { return pc[1]; }).join('');
    return text.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '') + '\n';
  }

  function dlFetch(path) {
    return fetch(path).then(function (r) {
      if (!r.ok) throw new Error(path);
      return r.arrayBuffer();
    }).then(function (b) { return new Uint8Array(b); });
  }

  // 받을 파일 window: a data row's box
  document.addEventListener('change', function (e) {
    var box = e.target && e.target.closest ? e.target.closest('input[data-dl-file]') : null;
    if (!box || !state.dlPick) return;
    var f = box.getAttribute('data-dl-file');
    var at = state.dlPick.files.indexOf(f);
    if (box.checked && at === -1) state.dlPick.files.push(f);
    if (!box.checked && at !== -1) state.dlPick.files.splice(at, 1);
    state.dlPick.files = dlJsonFiles().filter(function (x) { return state.dlPick.files.indexOf(x) !== -1; });
    state.dlPick.failed = false;
    dlPaint();
  });

  function dlGo() {
    var p = state.dlPick;
    var d = dlData();
    if (!p || p.busy || !d) return;
    var files = dlJsonFiles().filter(function (f) { return p.files.indexOf(f) !== -1; });
    var langs = ['ko', 'en'].filter(function (l) { return p.langs[l]; });
    if (!files.length || !langs.length) return;
    p.busy = true;
    p.failed = false;
    dlPaint();
    var both = langs.length === 2;
    var enc = new TextEncoder();
    var readme = state.dlReadmeData
      ? Promise.resolve(state.dlReadmeData)
      : dlFetch('./data/readme.json').then(function (b) { return (state.dlReadmeData = JSON.parse(new TextDecoder().decode(b))); });
    readme.then(function (rd) {
      var jobs = [];
      langs.forEach(function (l) {
        var prefix = both && l === 'en' ? 'en/' : '';
        jobs.push(Promise.resolve({ name: prefix + 'README.md', data: enc.encode(dlReadme(rd[l], files, both)) }));
        files.forEach(function (f) {
          jobs.push(dlFetch('./data/' + (l === 'en' ? 'en/' : '') + f).then(function (b) { return { name: prefix + f, data: b }; }));
        });
      });
      return Promise.all(jobs).then(function (entries) { return dlZip(entries, rd.date); });
    }).then(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = d.file;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      p.busy = false;
      dlPaint();
    }).catch(function () {
      p.busy = false;
      p.failed = true;
      dlPaint();
    });
  }

  /* Triggers section: 24 conditions · 60 actions · the two record layouts (구조).
     Compact screens (<= 720px): list rows, a row opens a bottom sheet (#common-modal).
     Wider screens: table + right detail panel inside the section. */
  function preprocessTriggers(t) {
    state.trgOps = new Map();
    state.trgLayoutRows = [];
    state.trgValues = (t && t.values) || {};
    state.unitNames = new Map();
    // The unit table's names 0..228 are the DAT units names (one copy in dict.json); groups 229.. follow
    var ut = state.trgValues.unit;
    var baseTable = ut && ut.base ? state.datTables.get(ut.base) : null;
    if (baseTable && !ut._expanded) {
      ut.items = baseTable.names.map(function (n, i) { return [i, n]; }).concat(ut.items);
      ut._expanded = true;
    }
    var uItems = ut ? ut.items : [];
    for (var u = 0; u < uItems.length; u++) state.unitNames.set(uItems[u][0], uItems[u][1]);
    if (!t) return;
    var kinds = ['cond', 'act'];
    for (var k = 0; k < kinds.length; k++) {
      var kind = kinds[k];
      var list = Array.isArray(t[kind]) ? t[kind] : [];
      for (var i = 0; i < list.length; i++) {
        var op = list[i];
        op._kind = kind;
        op._key = kind + ':' + op.code;
        op._argNames = op.args.map(function (a) { return a.name; });
        op._hay = [op.name, op.ko].concat(op._argNames).join('\n').toLowerCase();
        state.trgOps.set(op._key, op);
      }
      var lay = t.layout && t.layout[kind];
      var fields = lay && Array.isArray(lay.fields) ? lay.fields : [];
      for (var f = 0; f < fields.length; f++) {
        var fld = fields[f];
        fld._kind = kind;
        fld._hay = [trgOff(fld.off), fld.size + 'b', fld.name].concat(fld.args).join('\n').toLowerCase();
        state.trgLayoutRows.push(fld);
      }
    }
  }

  function trgData() {
    return (state.data && state.data.triggers) || null;
  }

  function trgCount(kind) {
    var t = trgData();
    return t && Array.isArray(t[kind]) ? t[kind].length : 0;
  }

  function trgSectionSummary() {
    return '조건 ' + trgCount('cond') + ' · 액션 ' + trgCount('act');
  }

  function trgItems() {
    var t = trgData();
    if (!t) return [];
    if (state.trg.mode === 'layout') return state.trgLayoutRows;
    if (state.trg.mode === 'topics') {  // v3.23: the topics, found by their title and text
      return topicList().map(function (tp) {
        if (!tp._hay) tp._hay = [tp.title].concat(tp.lines, tp.tips, [].concat.apply([], tp.rows || []), tp.head || []).join(' ').toLowerCase();
        return tp;
      });
    }
    return Array.isArray(t[state.trg.mode]) ? t[state.trg.mode] : [];
  }

  // Number = whole-token code match; other tokens = substring of name / Korean subtitle / argument names.
  // v3.24.1: a condition / action also by its text (동작 · 주의; on the English screen its English too); the name matches first
  function trgMatch(pq) {
    var tokens = String(pq.raw || '').toLowerCase().split(/\s+/).filter(Boolean);
    var items = trgItems();
    var isLayout = state.trg.mode === 'layout' || state.trg.mode === 'topics';
    var byName = [];
    var byText = [];
    items.forEach(function (it) {
      var name = true;
      var any = true;
      for (var i = 0; i < tokens.length; i++) {
        var tok = tokens[i];
        if (!isLayout && /^\d+$/.test(tok)) {
          if (it.code !== parseInt(tok, 10)) name = any = false;
        } else if (it._hay.indexOf(tok) === -1) {
          name = false;
          if (isLayout || trgOpText(it).indexOf(tok) === -1) any = false;
        }
      }
      if (name) byName.push(it);
      else if (any) byText.push(it);
    });
    return byName.concat(byText);
  }

  function trgOpText(op) {
    var lang = I18N.lang === 'en' ? 'en' : 'ko';
    if (!op._txt) op._txt = {};
    if (op._txt[lang] === undefined) {
      var parts = [op.does, op.caution].filter(Boolean);
      if (lang === 'en') parts = parts.concat(parts.map(function (x) { return trText(x, 'triggers'); }));
      op._txt[lang] = parts.join('\n').toLowerCase();
    }
    return op._txt[lang];
  }

  function trgOff(n) {
    var h = n.toString(16).toUpperCase();
    return '+0x' + (h.length < 2 ? '0' + h : h);
  }

  function trgIsCompact() {
    return isMobileLayout();
  }

  // Row marks are the exceptions only: CP (effect on current player's PC only) and 대기 (waits)
  function trgMarks(op) {
    return (op.local ? '<span class="trg-mark trg-mark-local">CP</span>' : '') +
      (op.wait ? '<span class="trg-mark trg-mark-wait">대기</span>' : '');
  }

  function trgTicks(text) {
    return esc(text).replace(/`([^`]+)`/g, '<span class="mono">$1</span>');
  }

  function trgHeadSub(op) {
    return '<div class="detail-subtitle trg-ko">' + esc(op.ko) + '</div>' +
      '<div class="trg-tag" data-tr-tpl="' + TRG_KIND_LABEL[op._kind] + ' {n}">' + TRG_KIND_LABEL[op._kind] + ' <span class="mono">' + op.code + '</span></div>';
  }

  // Named values: one shared table per kind (triggers.values); an argument points at it by `list`
  // (`hi` cuts the unit table to 0..227 for unit-type arguments)
  function trgValueTable(arg) {
    return arg && arg.list ? (state.trgValues[arg.list] || null) : null;
  }

  function trgValueItems(arg) {
    var t = trgValueTable(arg);
    if (!t) return [];
    if (arg.hi === undefined) return t.items;
    return t.items.filter(function (it) { return it[0] <= arg.hi; });
  }

  function trgValueCount(arg) {
    var items = trgValueItems(arg);
    var n = 0;
    for (var i = 0; i < items.length; i++) n += items[i].length === 3 ? items[i][1] - items[i][0] + 1 : 1;
    return n;
  }

  // One value per row: number (or code) + editor name; '' = not used. Digits match the number, words the name.
  function trgValuesList(arg, q) {
    var items = trgValueItems(arg);
    var tokens = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    var rows = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var ranged = it.length === 3;
      var num = ranged ? it[0] + '~' + it[1] : String(it[0]);
      var name = it[it.length - 1];
      var ok = true;
      for (var t = 0; t < tokens.length && ok; t++) {
        var tok = tokens[t];
        if (/^\d+$/.test(tok) && typeof it[0] === 'number') {
          var nv = parseInt(tok, 10);
          ok = ranged ? (nv >= it[0] && nv <= it[1]) : nv === it[0];
        } else {
          ok = (num + '\n' + name).toLowerCase().indexOf(tok) !== -1;
        }
      }
      if (!ok) continue;
      if (arg.list === 'aiScript' && state.aiByCode[num]) {
        rows +=
          '<button type="button" class="trg-vrow trg-vlink" data-ai-go="script:' + state.aiByCode[num].idx + '">' +
            '<span class="trg-vno mono">' + esc(num) + '</span>' +
            '<span class="trg-vname">' + esc(name) + '</span>' +
          '</button>';
        continue;
      }
      rows +=
        '<div class="trg-vrow' + (name ? '' : ' is-unused') + '">' +
          '<span class="trg-vno mono">' + esc(num) + '</span>' +
          '<span class="trg-vname">' + esc(name || '안 씀') + '</span>' +
        '</div>';
    }
    return rows ? '<div class="trg-card trg-vlist">' + rows + '</div>' : '<div class="u-modal-empty">일치 없음</div>';
  }

  // Detail body shared by the PC panel and the mobile sheet: 인자 · 동작 · EUD (two rows)
  function trgDetailBody(op) {
    var html = '';
    if (op.args.length) {
      var trs = '';
      for (var i = 0; i < op.args.length; i++) {
        var a = op.args[i];
        var vt = trgValueTable(a);
        var val = vt
          ? '<button type="button" class="trg-val-link" data-trg-arg="' + esc(op._key + ':' + i) + '">' +
              esc(vt.label) + ' <span class="mono">' + trgValueCount(a) + '</span>' +
            '</button>'
          : esc(a.value);
        trs +=
          '<tr>' +
            '<td class="trg-arg-name">' + esc(a.name) + '</td>' +
            '<td class="trg-arg-slot mono">' + trgOff(a.off) + ' · ' + a.size + 'B</td>' +
            '<td class="trg-arg-val">' + val + '</td>' +
          '</tr>';
      }
      html +=
        '<div class="detail-section">' +
          '<div class="detail-sec-title">인자</div>' +
          '<div class="trg-card"><table class="trg-arg-table"><tbody>' + trs + '</tbody></table>' + topicLinks(op._kind + ':' + op.code) + '</div>' +
        '</div>';
    }
    html +=
      '<div class="detail-section">' +
        '<div class="detail-sec-title">동작</div>' +
        '<div class="trg-card">' +
          '<p class="trg-p">' + esc(op.does) + '</p>' +
          (op.caution ? '<p class="trg-p trg-caution">' + esc(op.caution) + '</p>' : '') +
        '</div>' +
        (op.args.length ? '' : topicLinks(op._kind + ':' + op.code)) +
      '</div>';
    if (op.eud) {
      var row = state.rowById.get(op.eud.row);
      html +=
        '<div class="detail-section">' +
          '<div class="detail-sec-title">EUD</div>' +
          '<div class="trg-card">' +
            '<p class="trg-p">' + esc(op.eud.line) + '<br><span class="mono">' + esc(op.eud.expr) + '</span></p>' +
            (op.eud.mask ? '<p class="trg-p">' + trgTicks(op.eud.mask) + '</p>' : '') +
            (row
              ? '<button type="button" class="trg-p trg-link" data-trg-row="' + esc(row.id) + '">' +
                  '<span class="mono">' + esc(row._hex) + '</span> ' + esc(row.n) +
                '</button>'
              : '') +
          '</div>' +
        '</div>';
    }
    return html;
  }

  function trgValuesHeadSub(arg) {
    return '<div class="trg-tag" data-tr-tpl="값 {n}개">값 <span class="mono">' + trgValueCount(arg) + '</span>개</div>';
  }

  // Filter only for lists longer than 20 rows (units, AI scripts); Player's 27 values fit in 11 rows
  function trgValuesFilterNeeded(arg) {
    return trgValueItems(arg).length > TRG_VALUES_FILTER_MIN;
  }

  // Detail panel (PC docked / mobile full-screen): the detail, or (on PC after a value cell) that argument's value list
  function trgPanel(op) {
    var arg = !trgIsCompact() && state.trg.view >= 0 ? op.args[state.trg.view] : null;
    if (!trgValueTable(arg)) arg = null;
    var titleBlock = arg
      ? secDetailTitleBlock(arg.name, trgValuesHeadSub(arg) + topicLinks('list:' + arg.list))
      : secDetailTitleBlock(op.name, trgHeadSub(op));
    var body = arg
      ? (trgValuesFilterNeeded(arg)
          ? '<input type="search" class="u-modal-search trg-vfilter" data-trg-vfilter placeholder="검색" aria-label="검색"' +
            ' autocomplete="off" spellcheck="false" value="' + esc(state.trg.vq) + '">'
          : '') +
        '<div class="trg-vbody">' + trgValuesList(arg, state.trg.vq) + '</div>'
      : trgDetailBody(op);
    return (
      '<aside class="trg-aside" aria-label="' + esc(arg ? arg.name : op.name) + '">' +
        DETAIL_RESIZER_HTML +
        secDetailHead({
          closeAttr: 'data-trg-close',
          backAttr: 'data-trg-back',
          backLabel: arg ? op.name : '',
          pos: secItemPos('triggers')
        }) +
        '<div class="trg-aside-body detail-body">' + titleBlock + body + '</div>' +
      '</aside>'
    );
  }

  // Address in the 구조 text: a link to its dictionary row when the row exists, plain text otherwise
  function trgAddr(hex) {
    var a = hex.replace(/^0x/i, '').toLowerCase();
    var row = null;
    for (var i = 0; i < state.rows.length; i++) {
      if (state.rows[i].a === a) {
        row = state.rows[i];
        break;
      }
    }
    return row
      ? '<button type="button" class="trg-addr" data-trg-row="' + esc(row.id) + '">' + esc(hex) + '</button>'
      : '<span class="mono">' + esc(hex) + '</span>';
  }

  function trgLegendRow(color, off, name, desc) {
    return '<div class="trg-lg"><span class="trg-sw trg-c-' + color + '"></span><span class="trg-lg-off mono">' + off + '</span>' +
      '<span><b>' + name + '</b>' + (desc ? ' <span class="trg-d">' + desc + '</span>' : '') + '</span></div>';
  }

  function trgBitRow(bit, name, desc) {
    return '<div class="trg-lg no-sw"><span class="trg-lg-off mono">' + bit + '</span>' +
      '<span><b>' + name + '</b>' + (desc ? ' <span class="trg-d">' + desc + '</span>' : '') + '</span></div>';
  }

  function trgFlowRow(num, head, sub) {
    return '<li><span class="trg-num">' + num + '</span><span><b>' + head + '</b><span class="trg-flow-sub">' + sub + '</span></span></li>';
  }

  // 구조: the blocks of trigger_structure.txt (triggers.structure, shared with the zip); addresses link to their rows
  var TRG_STRIP = [['link', '2.5'], ['cond', '13'], ['act', '78'], ['flag', '2'], ['own', '3'], ['idx', '1.5']];

  function trgHowText(t) {
    return esc(tr(t)).replace(/0x[0-9A-Fa-f]{6,8}\b/g, function (hex) { return trgAddr(hex); });
  }

  function trgHowHtml() {
    var blocks = (trgData() || {}).structure || [];
    return blocks.map(function (b) {
      var tag = !b.tag ? '' : /^0x[0-9A-Fa-f]{6,8}$/.test(b.tag) ? trgAddr(b.tag) : '<span class="mono">' + esc(b.tag) + '</span>';
      var body = '';
      var open = '';
      b.rows.forEach(function (r) {
        var kind = r[0];
        var group = kind === 'flow' ? 'flow' : kind === 'slot' ? 'slot' : '';
        if (open && open !== group) {
          body += open === 'flow' ? '</ol>' : '</div>';
          open = '';
        }
        if (group && !open) {
          body += group === 'flow' ? '<ol class="trg-flow">' : '<div class="trg-slots">';
          open = group;
        }
        if (kind === 'strip') {
          body += '<div class="trg-strip" aria-hidden="true">' +
            TRG_STRIP.map(function (s) { return '<div class="trg-c-' + s[0] + '" style="width:' + s[1] + '%"></div>'; }).join('') + '</div>';
        } else if (kind === 'legend') {
          body += trgLegendRow(r[1], esc(r[2]), esc(r[3]), trgHowText(r[4]));
        } else if (kind === 'bit') {
          body += trgBitRow(esc(r[1]), esc(r[2]), trgHowText(r[3]));
        } else if (kind === 'flow') {
          body += trgFlowRow(esc(r[1]), trgHowText(r[2]), trgHowText(r[3]));
        } else if (kind === 'slot') {
          body += '<div class="trg-slot is-' + r[1] + '">' + (r[2] ? '<b>' + esc(r[2]) + '</b>' : '') + esc(r[3]) + '</div>';
        } else if (kind === 'head') {
          body += '<div class="trg-lg-head">' + esc(r[1]) + ' <span class="mono">' + esc(r[2]) + '</span></div>';
        } else if (kind === 'cap') {
          body += '<p class="trg-cap">' + trgHowText(r[1]) + '</p>';
        }
      });
      if (open) body += open === 'flow' ? '</ol>' : '</div>';
      return '<h3 class="trg-how-title">' + esc(b.title) + tag + '</h3><div class="trg-card trg-how-card">' + body + topicLinks('how:' + b.title) + '</div>';
    }).join('');
  }

  function trgLayoutHtml(list) {
    var t = trgData();
    // Without a filter the explanation comes first; a filter narrows the two field tables only
    var html = (state.sectionQuery.triggers || '').trim() ? '' : trgHowHtml();
    var tables = '';
    var kinds = ['cond', 'act'];
    for (var k = 0; k < kinds.length; k++) {
      var kind = kinds[k];
      var trs = '';
      for (var i = 0; i < list.length; i++) {
        var f = list[i];
        if (f._kind !== kind) continue;
        var isSlot = /^[a-z0-9]+$/.test(f.name);
        trs +=
          '<tr>' +
            '<td class="mono">' + trgOff(f.off) + '</td>' +
            '<td class="mono">' + f.size + 'B</td>' +
            '<td' + (isSlot ? ' class="mono"' : '') + '>' + esc(f.name) + '</td>' +
            '<td>' + esc(f.args.join(' · ')) + '</td>' +
          '</tr>';
      }
      if (!trs) continue;
      tables +=
        '<h3 class="trg-how-title trg-tbl-title">' + TRG_KIND_LABEL[kind] + '<span class="mono">' + t.layout[kind].size + 'B</span></h3>' +
        '<div class="trg-card trg-layout-wrap">' +
          '<table class="trg-layout-table">' +
            '<thead><tr><th>자리</th><th>크기</th><th>칸 이름</th><th>쓰는 인자</th></tr></thead>' +
            '<tbody>' + trs + '</tbody>' +
          '</table>' +
        '</div>';
    }
    if (!html && !tables) return '<div class="trg-layout"><div class="u-modal-empty">일치 없음</div></div>';
    return '<div class="trg-layout"><div class="trg-how">' + html + tables + '</div></div>';
  }

  function trgRender(list) {
    if (state.trg.mode === 'layout') return trgLayoutHtml(list);
    if (state.trg.mode === 'topics') {  // v3.23: one line per topic title; a line opens its window
      if (!list.length) return '<div class="empty-state">일치 없음</div>';
      return '<div class="trg-card trg-topic-list" data-tr-sec="topics">' + list.map(function (tp) {
        return '<button type="button" class="isc-row" data-open-topic="' + esc(tp.id) + '"><span class="isc-row-name">' + esc(tp.title) + '</span></button>';
      }).join('') + '</div>';
    }
    var cards = '';
    var trs = '';
    for (var i = 0; i < list.length; i++) {
      var op = list[i];
      var on = state.trg.sel === op._key;
      var args = op._argNames.join(' · ');
      var marks = trgMarks(op);
      cards +=
        '<button type="button" class="trg-item" data-trg-op="' + esc(op._key) + '">' +
          '<span class="trg-no mono">' + op.code + '</span>' +
          '<span class="trg-mid">' +
            '<span class="trg-name">' + esc(op.name) + '</span>' +
            '<span class="trg-ko">' + esc(op.ko) + '</span>' +
            (args ? '<span class="trg-args mono">' + esc(args) + '</span>' : '') +
          '</span>' +
          (marks ? '<span class="trg-marks">' + marks + '</span>' : '') +
        '</button>';
      trs +=
        '<tr class="trg-tr' + (on ? ' selected' : '') + '" data-trg-op="' + esc(op._key) + '" tabindex="0">' +
          '<td class="trg-no mono">' + op.code + '</td>' +
          '<td><span class="trg-name" title="' + esc(op.name) + '">' + esc(op.name) + '</span> <span class="trg-ko"' + (op.ko ? ' title="' + esc(op.ko) + '"' : '') + '>' + esc(op.ko) + '</span></td>' +
          '<td class="trg-args mono">' + esc(args) + '</td>' +
          '<td class="trg-marks">' + marks + '</td>' +
        '</tr>';
    }
    var sel = state.trg.sel ? state.trgOps.get(state.trg.sel) : null;
    return (
      '<div class="trg-split' + (sel ? ' has-detail' : '') + '">' +
        '<div class="trg-main">' +
          (list.length ? '<div class="trg-list">' + cards + '</div>' : '') +
          '<div class="section-table-wrap trg-table-wrap">' +
            '<table class="sec-table trg-table">' +
              '<thead><tr><th>번호</th><th>이름</th><th>인자</th><th></th></tr></thead>' +
              '<tbody>' + trs + '</tbody>' +
            '</table>' +
          '</div>' +
          (!list.length ? '<div class="empty-state">일치 없음</div>' : '') +
        '</div>' +
        (sel ? trgPanel(sel) : '') +
      '</div>'
    );
  }

  function trgRerender() {
    var sec = getSection('triggers');
    if (sec && state.section === 'triggers') renderSection(sec);
  }

  // Redraw only the detail panel and row mark so scroll and selection stay put
  function trgRefreshPanel() {
    var refs = state.sectionPanes && state.sectionPanes.triggers;
    var split = refs ? refs.body.querySelector('.trg-split') : null;
    if (!split) {
      trgRerender();
      return;
    }
    var old = split.querySelector('.trg-aside');
    var sel = state.trg.sel ? state.trgOps.get(state.trg.sel) : null;
    if (old) old.remove();
    if (sel) {
      split.insertAdjacentHTML('beforeend', trgPanel(sel));
      var aside = split.querySelector('.trg-aside');
      if (aside) attachSearchClear(aside);
    }
    split.classList.toggle('has-detail', Boolean(sel));
    syncSectionDetailOverlay();
    var trs = split.querySelectorAll('tr[data-trg-op]');
    for (var k = 0; k < trs.length; k++) {
      trs[k].classList.toggle('selected', trs[k].getAttribute('data-trg-op') === state.trg.sel);
    }
    var body = split.querySelector('.trg-aside .trg-aside-body');
    if (body) body.scrollTop = 0;
  }

  // An argument's value list: a step of the PC panel; on a phone, and inside a window, a window screen
  function trgOpenArg(el) {
    var m = /^(.+):(\d+)$/.exec(el.getAttribute('data-trg-arg'));
    var op = state.trgOps.get(m[1]);
    var argIdx = parseInt(m[2], 10);
    if (trgIsCompact() || els.commonModal.contains(el)) {
      trgOpenValues(op, argIdx, el);
      return;
    }
    state.trg.view = argIdx;
    state.trg.vq = '';
    trgRefreshPanel();
  }

  function trgOpenValues(op, argIdx, opener) {
    var arg = op.args[argIdx];
    var withFilter = trgValuesFilterNeeded(arg);
    var q = '';  // kept for coming back to the list
    dwinGo('values:' + op._key + ':' + argIdx, function () {
      openModal({
        title: arg.name,
        subtitleHtml: trgValuesHeadSub(arg) + topicLinks('list:' + arg.list),
        toolbar: withFilter
          ? '<input type="search" class="u-modal-search" id="u-trg-vfilter" placeholder="검색" aria-label="검색" autocomplete="off" spellcheck="false" value="' + esc(q) + '">'
          : '',
        body: trgValuesList(arg, q),
        size: 'md',
        tall: true,
        opener: opener,
        onMount: function (tb, bd) {
          var inp = tb.querySelector('#u-trg-vfilter');
          if (!inp) return;
          inp.addEventListener('input', function () {
            q = inp.value;
            bd.innerHTML = trgValuesList(arg, q);
            bd.scrollTop = 0;
          });
        }
      });
    });
  }

  // The dictionary section on a row (a window's foot, a search result). From the search window, the window's history entry
  // becomes the detail's, so one back returns to the screen before either way.
  function trgOpenDictRow(rowId, opener) {
    if (!state.rowById.has(rowId)) return;
    var fromSec = state.section;
    var top = state.overlayStack.length > 0 ? state.overlayStack[state.overlayStack.length - 1] : null;
    if (top && top.type === 'common' && top.pushed) {
      closeOverlayDirect('common', false);
      openDetail(rowId, false);
      state.overlayStack.push({ type: 'detail', opener: opener, pushed: true, fromOther: true });
      try {
        history.replaceState({ eudOverlay: 'detail', depth: state.overlayStack.length }, '', '#' + rowId);
      } catch (e) {}
      syncLayoutClasses();
    } else {
      openDetail(rowId, true, opener);
    }
    if (fromSec !== 'dict') setXsecBack('dict');
    if (state.filteredRows.some(function (r) { return r.id === rowId; })) {
      ensureRowRenderedAndScroll(rowId, 'nearest');
    }
  }

  // Clicks inside the Triggers pane; true when handled
  function trgHandleClick(e) {
    var modeBtn = e.target.closest('[data-trg-mode]');
    if (modeBtn) {
      secHandleSidePick('triggers', modeBtn.getAttribute('data-trg-mode'));
      return true;
    }
    if (e.target.closest('[data-trg-close]')) {
      closeSecDetail('triggers', true);
      return true;
    }
    if (e.target.closest('[data-trg-back]')) {
      state.trg.view = -1;
      trgRefreshPanel();
      return true;
    }
    var argBtn = e.target.closest('[data-trg-arg]');
    if (argBtn) {
      trgOpenArg(argBtn);
      return true;
    }
    var opEl = e.target.closest('[data-trg-op]');
    if (opEl) {
      var op = state.trgOps.get(opEl.getAttribute('data-trg-op'));
      if (!op) return true;
      secOpenItem('triggers', op._key, true, opEl);
      return true;
    }
    return false;
  }

  /* DAT section: eight game data tables. Filter + table picker (mobile sheet / PC toggle), list in batches,
     detail = one item's columns grouped by dat_text (column · own address · size · original value);
     a link value steps into that table's item in the same detail place ('‹ <previous>' steps back). */
  function preprocessDat(d) {
    state.datTables = new Map();
    state.datLists = (d && d.lists) || {};
    var tables = d && Array.isArray(d.tables) ? d.tables : [];
    for (var ti = 0; ti < tables.length; ti++) {
      var t = tables[ti];
      t._col = {};
      for (var c = 0; c < t.cols.length; c++) t._col[t.cols[c].name] = t.cols[c];
      t._items = [];
      for (var i = 0; i < t.rows; i++) {
        t._items.push({ i: i, name: t.names[i], _hay: t.names[i].toLowerCase() });
      }
      state.datTables.set(t.id, t);
    }
    if (!state.datTables.has(state.dat.table) && tables.length) state.dat.table = tables[0].id;
  }

  function datCurrent() {
    return state.datTables.get(state.dat.table) || null;
  }

  function datSectionSummary() {
    return '표 ' + state.datTables.size;
  }

  function datItems() {
    var t = datCurrent();
    return t ? t._items : [];
  }

  // Number = whole-token row match; other tokens = substring of the item name. v3.24: orders.dat also by its text (하는 일 ·
  // 끝나는 때, on the English screen its English too); the name matches first
  function datMatch(pq) {
    var tokens = String(pq.raw || '').toLowerCase().split(/\s+/).filter(Boolean);
    var text = datOrderHay(datCurrent());
    var byName = [];
    var byText = [];
    datItems().forEach(function (it) {
      var name = true;
      var any = true;
      for (var k = 0; k < tokens.length; k++) {
        var tok = tokens[k];
        if (/^\d+$/.test(tok)) {
          if (it.i !== parseInt(tok, 10)) name = any = false;
        } else if (it._hay.indexOf(tok) === -1) {
          name = false;
          if (!text || (text[it.i] || '').indexOf(tok) === -1) any = false;
        }
      }
      if (name) byName.push(it);
      else if (any) byText.push(it);
    });
    return byName.concat(byText);
  }

  function datOrderHay(t) {
    if (!t || t.id !== 'orders' || !Array.isArray(t.orders)) return null;
    var lang = I18N.lang === 'en' ? 'en' : 'ko';
    if (!t._ohay) t._ohay = {};
    if (!t._ohay[lang]) {
      t._ohay[lang] = t.orders.map(function (o) {
        var parts = [o[1], o[2]].filter(Boolean);
        if (lang === 'en') parts = parts.concat(parts.map(function (x) { return trText(x, 'orders'); }));
        return parts.join('\n').toLowerCase();
      });
    }
    return t._ohay[lang];
  }

  function datRaw(col, i) {
    if (i < col.first || i > col.last) return null;
    return col.values[i - col.first];
  }

  function datHex(v) {
    return '0x' + Number(v).toString(16).toUpperCase();
  }

  // Plain display value: Hp8 as the 1/256 unit, the rest decimal
  function datPlain(col, v) {
    if (col.type !== 'Hp8') return String(v);
    if (v % 256 === 0) return String(v / 256);
    return v < 256 ? '<1' : String(Math.round(v / 256 * 100) / 100);
  }

  // Column name cell: the English name, the Korean name under it small and dim (no line when empty); keys stay hidden
  function datColNameHtml(col) {
    return '<span class="dat-en">' + esc(col.en) + '</span>' + (col.ko ? '<span class="dat-ko">' + esc(col.ko) + '</span>' : '');
  }

  // Names that are file paths may wrap after each separator
  function datNameHtml(nm) {
    return esc(nm).replace(/\\/g, '\\<wbr>');
  }

  function datItemName(t, i) {
    return t && i >= 0 && i < t.names.length ? t.names[i] : '';
  }

  function datValueHtml(col, v) {
    if (col.kind === 'link' || col.to) {
      // A value the column names (dat_text enum, e.g. construction image 0 = none) is shown by its name, not linked
      var named = datValueName(col, v);
      if (named) return '<span class="dat-ln mono">' + v + '</span> ' + datNameHtml(named);
      var to = state.datTables.get(col.to);
      var nm = datItemName(to, v);
      if (to && v >= 0 && v < to.rows) {
        return '<button type="button" class="trg-val-link dat-link" data-dat-go="' + esc(col.to + ':' + v) + '">' +
          '<span class="dat-ln mono">' + v + '</span> ' + datNameHtml(nm) + '</button>';
      }
      return '<span class="dat-ln mono">' + v + '</span>' + (nm ? ' ' + datNameHtml(nm) : '');
    }
    // stat_txt number (dat_text `tbl` line): the TBL detail of that string; 0 / out of range = the value only
    // images.iscript: the Iscript script detail (the number when no such script)
    if (col.isc) {
      var isc = state.iscById.get(Number(v));
      if (!isc) return esc(String(v));
      return '<button type="button" class="trg-val-link dat-link" data-isc-go="script:' + isc.id + '">' +
        '<span class="dat-ln mono">' + isc.id + '</span>' + (isc.name ? ' ' + datNameHtml(isc.name) : '') + '</button>';
    }
    if (col.tbl) {
      var str = tblItem(v);
      if (!str) return esc(String(v));
      return '<button type="button" class="trg-val-link dat-link" data-tbl-go="' + v + '">' +
        '<span class="dat-ln mono">' + v + '</span> ' + esc(str.enD) + '</button>';
    }
    if (col.kind === 'flags') return '<span class="mono">' + datHex(v) + '</span>';
    if (col.kind === 'group') {
      var whole = BigInt(v);
      var shift = 0n;
      return (col.parts || []).map(function (p) {
        var bits = BigInt(p[1] * 8);
        var part = (whole >> shift) & ((1n << bits) - 1n);
        shift += bits;
        return '<span class="dat-part">' + esc(p[2]) + (p[3] ? ' <span class="dat-ko">' + esc(p[3]) + '</span>' : '') + ' <span class="mono">' + part.toString() + '</span></span>';
      }).join(' · ');
    }
    if (col.type === 'Hp8') return esc(datPlain(col, v)) + ' <span class="dat-raw mono">' + v + '</span>';
    // Value readings from dat_text.txt: a name (enum / list file) after the value, or a conversion after it
    var nm2 = datValueName(col, v);
    if (nm2) return '<span class="dat-ln mono">' + v + '</span> ' + datNameHtml(nm2);
    if (col.unit) return esc(String(v)) + ' <span class="dat-raw mono">' + esc(datConvert(col.unit, Number(v))) + '</span>';
    return esc(String(v));
  }

  function datValueName(col, v) {
    if (col.enum) {
      for (var k = 0; k < col.enum.length; k++) {
        if (col.enum[k][0] === v) return col.enum[k][1];
      }
      return '';
    }
    if (col.list) {
      var lst = state.datLists[col.list] || (state.datTables.get(col.list) || {}).names || [];
      return v >= 0 && v < lst.length ? lst[v] : '';
    }
    return '';
  }

  // Round to at most `d` decimals, no trailing zeros
  function datRound(x, d) {
    var f = Math.pow(10, d);
    return String(Math.round(x * f) / f);
  }

  function datConvert(kind, v) {
    if (kind === 'frames') return 'Fastest ' + datRound(v * 0.042, 1) + '초';
    if (kind === 'supply') return '인구 ' + datRound(v / 2, 1);
    if (kind === 'px32') return datRound(v / 32, 3) + '칸';
    if (kind === 'angle256') return datRound(v * 360 / 256, 3) + '°';
    if (kind === 'speed256') return datRound(v / 256, 3) + ' px/프레임';
    return '';
  }

  // Address cell: the dictionary row's screen symbol at the column address (col.perm, set by the build).
  // RW = address only, N/A = the badge only, other symbols = address + the badge (dictionary badge, small)
  function datSlotHtml(col, addr, dictLink) {
    // v3.23: the address and its EPD (the dictionary's way of writing a non-4B-aligned one), each copies on click;
    // v3.24.1: the dictionary link at the end of the address line (alone on the next line when the line is full)
    var ep = toEpd(addr);
    var epdText = 'EPD ' + ep.epd + (ep.rem ? ' (+' + ep.rem + 'B)' : '');
    var link = dictLink ? ' <span class="dat-dict-at">· ' + dictLink + '</span>' : '';
    var slot = '<button type="button" class="copy-inline" data-copy="' + esc(fmtHex(addr)) + '">' + esc(fmtHex(addr)) + '</button> · ' + col.width + 'B' + link +
      ' <span class="dat-epd"><button type="button" class="copy-inline" data-copy="' + ep.epd + '">' + esc(epdText) + '</button></span>';
    if (!col.perm || col.perm === 'RW') return slot;
    var badge = '<span class="dat-perm">' + renderPermBadge(col.perm) + '</span>';
    return col.perm === 'N/A' ? badge + (dictLink ? ' ' + dictLink : '') : slot + ' ' + badge;
  }

  /* v3.21 orders.dat item notes (order_text.txt): 하는 일 with the cycle tag, 끝나는 때 (when there is one), the rule lines;
     an 'Order name(number)' run of the table's names is a link to that item */
  var DAT_ORDER_RUNS = { a: '한 번', b: '프레임마다', c: '9프레임마다', '-': '처리 없음' };

  function datOrderLinks(text) {
    var t = state.datTables.get('orders');
    if (!t) return esc(text);
    if (!t._links) {
      t._links = t.names.map(function (n, i) { return [n ? n + '(' + i + ')' : '', i]; }).filter(function (x) { return x[0]; })
        .sort(function (a, b) { return b[0].length - a[0].length; });
    }
    var out = '';
    var plain = '';
    var pos = 0;
    while (pos < text.length) {
      var hit = null;
      for (var k = 0; k < t._links.length; k++) {
        if (text.substr(pos, t._links[k][0].length) === t._links[k][0]) { hit = t._links[k]; break; }
      }
      if (hit) {
        out += esc(plain) + '<button type="button" class="trg-val-link dat-link" data-dat-go="orders:' + hit[1] + '">' + esc(hit[0]) + '</button>';
        plain = '';
        pos += hit[0].length;
      } else {
        plain += text.charAt(pos);
        pos += 1;
      }
    }
    return out + esc(plain);
  }

  function datOrderText(text) {
    return '<span data-tr-whole="orders" data-ko="' + esc(text) + '">' + datOrderLinks(text) + '</span>';
  }

  function datOrderHtml(t, i) {
    var o = t.orders[i];
    return '<div class="dat-order" data-tr-sec="orders">' +
      '<div class="detail-section">' +
        '<div class="detail-sec-title dat-order-head"><span>하는 일</span><span class="trg-tag">' + esc(DAT_ORDER_RUNS[o[0]] || '') + '</span></div>' +
        '<div class="trg-card"><p class="trg-p">' + datOrderText(o[1]) + '</p></div>' +
      '</div>' +
      (o[2]
        ? '<div class="detail-section"><div class="detail-sec-title">끝나는 때</div><div class="trg-card"><p class="trg-p">' + datOrderText(o[2]) + '</p></div></div>'
        : '') +
    '</div>';
  }

  // Expand a table's hardcoded quirks once on first use: item index -> [rule, ...] in file order
  function datHardcodedFor(t, i) {
    if (!Array.isArray(t.hardcoded) || !t.hardcoded.length) return null;
    if (!t._hardById) {
      var map = new Array(t.rows);
      for (var r = 0; r < t.hardcoded.length; r++) {
        var rule = t.hardcoded[r];
        var parts = String(rule[0]).split(',');
        for (var p = 0; p < parts.length; p++) {
          var dash = parts[p].indexOf('-');
          var lo = dash < 0 ? parseInt(parts[p], 10) : parseInt(parts[p].slice(0, dash), 10);
          var hi = dash < 0 ? lo : parseInt(parts[p].slice(dash + 1), 10);
          for (var id = lo; id <= hi; id++) {
            if (!map[id]) map[id] = [];
            map[id].push(rule);
          }
        }
      }
      t._hardById = map;
    }
    var list = t._hardById[i];
    return list && list.length ? list : null;
  }

  // v3.34 an item's hardcoded notes by kind. Notes of a few items come before those most of the table shares (more than a
  // quarter of it), kinds with more of the former first; a crash before anything
  function datHardKinds(t, list) {
    var by = new Map();
    list.forEach(function (r) { by.set(r[1], (by.get(r[1]) || []).concat([r])); });
    var items = function (r) {
      return String(r[0]).split(',').reduce(function (n, x) { var d = x.split('-'); return n + (d[1] ? d[1] - d[0] : 0) + 1; }, 0);
    };
    var own = function (k) { return k[1].filter(function (r) { return items(r) <= t.rows / 4; }).length; };
    return Array.from(by).sort(function (a, b) {
      return (b[0] === '크래시') - (a[0] === '크래시') || own(b) - own(a) || b[1].length - a[1].length;
    }).map(function (k) { return [k[0], k[1].sort(function (a, b) { return items(a) - items(b); })]; });
  }

  // The window of those notes ([table, item]): the kinds as choices on top when there is much to read, the kind's name beside its notes
  function openHardcodedModal(p, opener) {
    var t = state.datTables.get(p[0]);
    var i = parseInt(p[1], 10);
    var list = datHardcodedFor(t, i);
    var kinds = datHardKinds(t, list);
    var many = kinds.length > 1 && list.length > 5;
    var pick = '';  // the kind shown, '' = all
    var chips = function () {
      return [['', '전체', list.length]].concat(kinds.map(function (k) { return [k[0], k[0], k[1].length]; })).map(function (c) {
        return '<button type="button" class="u-modal-chip' + (c[0] === pick ? ' active' : '') + '" data-hard-kind="' + esc(c[0]) + '" aria-pressed="' + (c[0] === pick) + '">' +
          '<span>' + esc(c[1]) + '</span>' + (c[2] > 1 ? '<span class="m-cnt">' + c[2] + '</span>' : '') + '</button>';
      }).join('');
    };
    var body = function () {
      return kinds.filter(function (k) { return !pick || k[0] === pick; }).map(function (k) {
        return '<section class="hard-kind"><h3 class="hard-name">' + esc(k[0]) + '</h3><div class="hard-notes">' + k[1].map(function (r) {
          return '<div><h4 class="hard-title">' + esc(r[2]) + '</h4><p class="hard-text">' + esc(r[3]) + '</p></div>';
        }).join('') + '</div></section>';
      }).join('');
    };
    dwinGo('hard:' + p.join(':'), function () {
      openModal({
        title: '하드 코딩',
        subtitleHtml: '<div class="trg-tag">' + esc(datItemName(t, i)) + ' · <span class="mono">' + esc(t.id) + ' ' + i + '</span></div>',
        toolbar: many ? '<div class="u-modal-chips">' + chips() + '</div>' : '',
        body: body(),
        size: 'md',
        tall: many,
        opener: opener,
        onMount: function (tb, bd) {
          var row = tb.querySelector('.u-modal-chips');
          if (row) row.addEventListener('click', function (e) {
            var chip = e.target.closest('[data-hard-kind]');
            if (!chip) return;
            pick = chip.getAttribute('data-hard-kind');
            row.innerHTML = chips();
            bd.innerHTML = body();
            bd.scrollTop = 0;
          });
        }
      });
      els.commonModalDialog.setAttribute('data-tr-sec', 'quirks');
    });
  }

  function datDetailBody(t, i) {
    var html = t.id === 'orders' && Array.isArray(t.orders) && t.orders[i] ? datOrderHtml(t, i) : '';
    for (var g = 0; g < t.groups.length; g++) {
      var trs = '';
      var names = t.groups[g][1];
      for (var k = 0; k < names.length; k++) {
        var col = t._col[names[k]];
        var v = col ? datRaw(col, i) : null;
        if (v === null) continue;
        var addr = col.address + (i - col.first) * col.width;
        trs +=
          '<tr>' +
            '<td class="trg-arg-name" data-dat-col="' + esc(col.name) + '">' + datColNameHtml(col) + '</td>' +
            '<td class="trg-arg-slot mono">' + datSlotHtml(col, addr, datDictLink(t, col)) + '</td>' +
            '<td class="dat-val">' + datValueHtml(col, v) + '</td>' +
          '</tr>';
        if (col.kind === 'flags') {
          // Named bits from the column definition plus the names dat_text adds, in mask order
          var on = (col.bits || []).concat(col.extraBits || []).filter(function (b) { return (Number(v) & b[0]) !== 0; })
            .sort(function (a, b2) { return a[0] - b2[0]; });
          if (on.length) {
            trs += '<tr class="dat-bits"><td colspan="3">' + on.map(function (b) {
              return '<div class="dat-bit"><span class="mono">' + datHex(b[0]) + '</span> ' + esc(b[1]) + '</div>';
            }).join('') + '</td></tr>';
          }
        }
      }
      if (trs) {
        html +=
          '<div class="detail-section">' +
            '<div class="detail-sec-title">' + esc(t.groups[g][0]) + '</div>' +
            '<div class="trg-card"><table class="trg-arg-table dat-dtable"><tbody>' + trs + '</tbody></table></div>' +
          '</div>';
      }
    }
    return html;
  }

  function datTop() {
    var s = state.dat.stack;
    return s.length ? s[s.length - 1] : null;
  }

  function datHeadTag(entry) {
    var hard = datHardcodedFor(state.datTables.get(entry.t), entry.i);
    return '<div class="trg-tag"><span class="mono">' + esc(entry.t) + ' ' + entry.i + '</span>' +
      (hard ? ' · <button type="button" class="trg-val-link" data-dat-hard="' + esc(entry.t) + ':' + entry.i + '">하드 코딩 ' + hard.length + '</button>' : '') + '</div>';
  }

  function datPrevName() {
    var s = state.dat.stack;
    if (s.length < 2) return '';
    var p = s[s.length - 2];
    var top = datTop();
    var name = datItemName(state.datTables.get(p.t), p.i);
    return (name === datItemName(state.datTables.get(top.t), top.i) ? p.t + ' · ' : '') + name;  // Marine of flingy, of sprites
  }

  function datPanelHead() {
    return secDetailHead({ closeAttr: 'data-dat-close', backAttr: 'data-dat-back', backLabel: datPrevName(), pos: secItemPos('dat') });
  }

  // Detail panel (PC docked / mobile full-screen)
  function datPanel() {
    var top = datTop();
    var t = top ? state.datTables.get(top.t) : null;
    if (!t) return '';
    var name = datItemName(t, top.i);
    return (
      '<aside class="trg-aside dat-aside" aria-label="' + esc(name) + '">' +
        DETAIL_RESIZER_HTML +
        datPanelHead() +
        '<div class="trg-aside-body detail-body">' +
          secDetailTitleBlock(name, datHeadTag(top)) +
          datDetailBody(t, top.i) +
        '</div>' +
      '</aside>'
    );
  }

  function datSelectedRow() {
    var s = state.dat.stack;
    return s.length && s[0].t === state.dat.table ? s[0].i : -1;
  }

  /* v3.34 the list's columns: none at first (names only), then what is ticked in the 컬럼 window. The choice is kept per table
     in the browser. Pressing a header sorts; columns too many for the list slide sideways under the number and the name. A
     phone writes the values under the name. */
  var DAT_COLS_KEY = 'eud-dict-dat-cols';
  var DAT_NO_W = 60;

  // The chosen columns in the order of the table's groups
  function datCols(t) {
    if (!state.dat.cols) {
      try { state.dat.cols = JSON.parse(localStorage.getItem(DAT_COLS_KEY)); } catch (e) {}
      state.dat.cols = state.dat.cols || {};
    }
    var on = state.dat.cols[t.id] || [];
    return [].concat.apply([], t.groups.map(function (g) { return g[1]; }))
      .filter(function (n) { return on.indexOf(n) !== -1; }).map(function (n) { return t._col[n]; });
  }

  function datSetCols(names) {
    state.dat.cols[datCurrent().id] = names;
    try { localStorage.setItem(DAT_COLS_KEY, JSON.stringify(state.dat.cols)); } catch (e) {}
    datRedraw();
  }

  // The 컬럼 window: every column of the table by its group. A group's box takes them all, 이것만 leaves that group alone and
  // closes; the list follows each box at once
  function openDatColsModal(opener) {
    var t = datCurrent();
    openModal({
      title: '컬럼',
      subtitleHtml: '<div class="trg-tag mono">' + esc(t.id) + '.dat</div>',
      body: '<div class="dat-pick">' + t.groups.map(function (g, k) {
        return '<div class="dat-pick-group">' +
          '<div class="dat-pick-head"><label class="dat-pick-row"><input type="checkbox" data-dat-pick-group="' + k + '"><span>' + esc(g[0]) + '</span></label>' +
            '<button type="button" class="link-btn dat-pick-only" data-dat-pick-only="' + k + '">이것만</button></div>' +
          g[1].map(function (n) {
            return '<label class="dat-pick-row"><input type="checkbox" data-dat-pick="' + esc(n) + '"><span>' + datColNameHtml(t._col[n]) + '</span></label>';
          }).join('') + '</div>';
      }).join('') + '</div>',
      footer: '<button type="button" class="compact-btn" data-dat-pick-none>전체 해제</button>',
      size: 'lg',
      opener: opener
    });
    els.commonModalDialog.classList.add('cols-modal');
    datPickSync();
  }

  // The boxes as the list stands
  function datPickSync() {
    var t = datCurrent();
    var on = datCols(t).map(function (c) { return c.name; });
    els.commonModalBody.querySelectorAll('[data-dat-pick]').forEach(function (b) { b.checked = on.indexOf(b.getAttribute('data-dat-pick')) !== -1; });
    els.commonModalBody.querySelectorAll('[data-dat-pick-group]').forEach(function (b) {
      var g = t.groups[parseInt(b.getAttribute('data-dat-pick-group'), 10)][1];
      var n = g.filter(function (x) { return on.indexOf(x) !== -1; }).length;
      b.checked = n === g.length;
      b.indeterminate = n > 0 && n < g.length;
    });
  }

  function datPickChange(box) {
    var t = datCurrent();
    var hit = box.hasAttribute('data-dat-pick') ? [box.getAttribute('data-dat-pick')] : t.groups[parseInt(box.getAttribute('data-dat-pick-group'), 10)][1];
    datSetCols(datCols(t).map(function (c) { return c.name; }).filter(function (n) { return hit.indexOf(n) === -1; }).concat(box.checked ? hit : []));
    datPickSync();
  }

  // A column whose values have names (another item, a text, a word); the rest are numbers
  function datNamed(col) {
    return Boolean(col.kind === 'link' || col.to || col.isc || col.tbl || col.enum || col.list);
  }

  // A value as the list shows it: { n: the number, nm: its name (a file by its last part), tip: what the detail says besides }
  function datCell(col, i) {
    var v = datRaw(col, i);
    if (v === null) return { n: '', nm: '', tip: '' };
    if (col.kind === 'flags') {
      return { n: datHex(v), nm: '', tip: (col.bits || []).concat(col.extraBits || []).filter(function (b) { return (Number(v) & b[0]) !== 0; })
        .map(function (b) { return b[1]; }).join(' · ') };
    }
    if (col.kind === 'group') {
      var parts = datParts(col, v);
      return { n: parts.join(' · '), nm: '', tip: col.parts.map(function (p, k) { return p[2] + ' ' + parts[k]; }).join(' · ') };
    }
    if (!datNamed(col)) return { n: datPlain(col, v), nm: '', tip: col.unit ? datConvert(col.unit, Number(v)) : '' };
    var nm = datValueName(col, v) || (col.to && datItemName(state.datTables.get(col.to), v)) ||
      (col.isc && (state.iscById.get(Number(v)) || {}).name) || (col.tbl && (tblItem(v) || {}).enD) || '';
    return { n: String(v), nm: nm.split('\\').pop(), tip: nm };
  }

  function datParts(col, v) {
    var whole = BigInt(v);
    return col.parts.map(function (p) {
      var bits = BigInt(p[1] * 8);
      var part = whole & ((1n << bits) - 1n);
      whole >>= bits;
      return Number(part);
    });
  }

  // The order shown: { key: '#' number | '@' name | a chosen column, dir }; null = the filter's own order
  function datSortNow(cols) {
    var s = state.dat.sort;
    if (s && s.t === state.dat.table && (s.key === '#' || s.key === '@' || cols.some(function (c) { return c.name === s.key; }))) return s;
    return (state.sectionQuery.dat || '').trim() ? null : { key: '#', dir: 1 };
  }

  // By the stored value (a value of parts: part by part); items the column does not cover go last
  function datSorted(t, cols, list) {
    var s = datSortNow(cols);
    if (!s || (s.key === '#' && s.dir === 1)) return list;
    var col = t._col[s.key];
    var val = {};
    list.forEach(function (it) {
      var v = s.key === '#' ? it.i : s.key === '@' ? it._hay : datRaw(col, it.i);
      val[it.i] = v !== null && col && col.kind === 'group' ? datParts(col, v).reduce(function (a, p) { return a * 65536 + p; }, 0) : v;
    });
    return list.slice().sort(function (a, b) {
      var x = val[a.i];
      var y = val[b.i];
      if (x === null || y === null) return x === y ? a.i - b.i : x === null ? 1 : -1;
      return (x < y ? -s.dir : x > y ? s.dir : 0) || a.i - b.i;
    });
  }

  // Numbers start from the largest, names and numbers of items from the first
  function datSortBy(key) {
    var t = datCurrent();
    var now = datSortNow(datCols(t));
    var col = t._col[key];
    state.dat.sort = { t: t.id, key: key, dir: now && now.key === key ? -now.dir : col && !datNamed(col) ? -1 : 1 };
    var box = datBox();
    var x = box ? box.scrollLeft : 0;  // the column pressed stays in sight
    datRedraw();
    pageToTop();
    if (box) box.scrollLeft = x;
  }

  function datHeadHtml(cols) {
    var s = datSortNow(cols);
    var cell = function (key, label, attrs) {
      var on = s && s.key === key;
      return '<th' + attrs + (on ? ' aria-sort="' + (s.dir > 0 ? 'ascending' : 'descending') + '"' : '') + '>' +
        '<button type="button" class="sort-btn' + (on ? ' active' : '') + '" data-dat-sort="' + esc(key) + '"><span class="dat-lbl">' + label + '</span>' +
        '<span class="sort-ind" aria-hidden="true">' + (on ? (s.dir > 0 ? '▲' : '▼') : '') + '</span></button></th>';
    };
    return cell('#', '번호', ' class="dat-num"') + cell('@', '이름', '') + cols.map(function (c) {
      return cell(c.name, datColNameHtml(c), ' class="' + (datNamed(c) ? 'dat-txt' : 'dat-num') + '" title="' + esc(c.en) + '"');
    }).join('') + (cols.length ? '<th class="dat-fill"></th>' : '');
  }

  function datRowHtml(cols, it, compact, sel) {
    if (compact) {
      var line = cols.map(function (c) {
        var x = datCell(c, it.i);
        return x.n === '' ? '' : '<span class="dat-lbl">' + datColNameHtml(c) + ' <b>' + esc(x.n + (x.nm ? ' ' + x.nm : '')) + '</b></span>';
      }).join('');
      return (
        '<button type="button" class="trg-item dat-item" data-dat-row="' + it.i + '">' +
          '<span class="trg-no mono">' + it.i + '</span>' +
          '<span class="trg-mid">' +
            '<span class="trg-name">' + datNameHtml(it.name) + '</span>' +
            (line ? '<span class="dat-line">' + line + '</span>' : '') +
          '</span>' +
        '</button>'
      );
    }
    return (
      '<tr class="trg-tr' + (it.i === sel ? ' selected' : '') + '" data-dat-row="' + it.i + '" tabindex="0">' +
        '<td class="trg-no mono">' + it.i + '</td>' +
        '<td><span class="trg-name" title="' + esc(it.name) + '">' + datNameHtml(it.name) + '</span></td>' +
        cols.map(function (c) {
          var x = datCell(c, it.i);
          var tip = x.tip ? ' title="' + esc(x.tip) + '"' : '';
          return datNamed(c)
            ? '<td class="dat-txt"' + tip + '>' + (x.n === '' ? '' : '<span class="dat-ln mono">' + x.n + '</span> ' + esc(x.nm)) + '</td>'
            : '<td class="dat-num mono"' + tip + '>' + esc(x.n) + '</td>';
        }).join('') +
        (cols.length ? '<td class="dat-fill"></td>' : '') +
      '</tr>'
    );
  }

  // The list from state.dat.base: the rows drawn so far (one batch at first), the table's head
  function datListHtml() {
    var t = datCurrent();
    var cols = datCols(t);
    var compact = state.dat.compact;
    var list = datSorted(t, cols, state.dat.base);
    state.dat.list = state.sectionList.dat = list;
    var first = list.slice(0, Math.max(DAT_BATCH, state.dat.shown));
    state.dat.shown = first.length;
    var sel = datSelectedRow();
    var rows = first.map(function (it) { return datRowHtml(cols, it, compact, sel); }).join('');
    var tail = list.length ? '<div class="dat-sentinel" aria-hidden="true"></div>' : '<div class="empty-state">일치 없음</div>';
    if (compact) return (list.length ? '<div class="trg-list dat-list" data-dat-rows>' + rows + '</div>' : '') + tail;
    return '<div class="section-table-wrap trg-table-wrap">' +
        '<table class="sec-table trg-table dat-grid">' +
          '<colgroup><col><col>' + cols.map(function () { return '<col>'; }).join('') + (cols.length ? '<col class="dat-fill">' : '') + '</colgroup>' +
          '<thead><tr>' + datHeadHtml(cols) + '</tr></thead>' +
          '<tbody data-dat-rows>' + rows + '</tbody>' +
        '</table>' +
      '</div>' + tail;
  }

  function datRender(list) {
    state.dat.base = list;
    state.dat.compact = trgIsCompact();
    state.dat.shown = 0;
    if (!datCurrent()) return '';
    var listHtml = datListHtml();
    var panel = state.dat.stack.length ? datPanel() : '';
    return (
      '<div class="trg-split' + (panel ? ' has-detail' : '') + '">' +
        '<div class="trg-main">' + listHtml + '</div>' +
        panel +
      '</div>'
    );
  }

  // Columns or order changed: the list alone is drawn again, the panel and the place in the list stay
  function datRedraw() {
    var refs = state.sectionPanes.dat;
    refs.body.querySelector('.trg-main').innerHTML = datListHtml();
    var head = refs.body.querySelector('.dat-aside .detail-header');
    if (head) head.outerHTML = datPanelHead();
    datAfterRender(refs);
  }

  var datPen = null;

  function datTextWidth(text, font) {
    if (!datPen) datPen = document.createElement('canvas').getContext('2d');
    datPen.font = font + ' ' + getComputedStyle(document.body).fontFamily;
    return datPen.measureText(text).width;
  }

  // What a column needs: its header or its longest value, up to 220px
  function datColWidth(col) {
    if (!col._w) {
      var seen = new Set();
      for (var i = col.first; i <= col.last; i++) {
        var x = datCell(col, i);
        seen.add(x.n + (x.nm ? ' ' + x.nm : ''));
      }
      seen.forEach(function (s) { col._w = Math.max(col._w || 0, datTextWidth(s, '13px')); });
    }
    var head = datTextWidth(I18N.lang === 'en' ? col.en : col.ko || col.en, '600 11px');
    return Math.ceil(Math.min(220, Math.max(col._w, head))) + 18;
  }

  /* Column widths. When the list has no room for all of them the names and the named values give way first; past that the list
     becomes its own scroll box (.is-wide). Its top is where the page's list starts, so the place in the list carries over. */
  function datFit() {
    var main = document.querySelector('#section-dat .trg-main');
    var table = main ? main.querySelector('.dat-grid') : null;
    if (!table || !main.offsetWidth) return;
    var t = datCurrent();
    var cols = datCols(t);
    if (!t._nw) t._nw = Math.ceil(Math.min(300, Math.max.apply(null, t.names.map(function (n) { return datTextWidth(n, '600 13px'); })))) + 30;
    var w = [DAT_NO_W, t._nw].concat(cols.map(datColWidth));
    var give = w.map(function (x, k) { return k === 1 ? Math.max(0, x - 150) : k > 1 && datNamed(cols[k - 2]) ? Math.max(0, x - 96) : 0; });
    var sum = function (a) { return a.reduce(function (x, y) { return x + y; }, 0); };
    var over = sum(w) - main.offsetWidth;
    var wide = cols.length > 0 && over > sum(give);
    if (wide) w[1] = Math.min(w[1], Math.max(150, Math.round(main.offsetWidth * 0.36)));  // the held names leave room for the rest
    else if (over > 0) w = w.map(function (x, k) { return x - Math.ceil(give[k] * over / sum(give)); });
    table.querySelectorAll('col:not(.dat-fill)').forEach(function (c, k) { c.style.width = cols.length || !k ? w[k] + 'px' : ''; });
    table.style.width = wide ? sum(w) + 'px' : '';
    if (wide === main.classList.contains('is-wide')) return;
    var y = wide ? (state.scrollLocked ? state.savedScrollY : window.scrollY) : main.scrollTop;
    main.classList.toggle('is-wide', wide);
    if (state.scrollLocked) {
      state.savedScrollY = wide ? 0 : y;
      document.body.style.top = -state.savedScrollY + 'px';
    } else {
      window.scrollTo(0, wide ? 0 : y);
    }
    main.scrollTop = wide ? y : 0;
    datWatch(main);
  }

  // The list's own scroll box while it has one
  function datBox() {
    return state.section === 'dat' ? document.querySelector('#section-dat .trg-main.is-wide') : null;
  }

  function pageToTop() {
    window.scrollTo(0, 0);
    var box = datBox();
    if (box) box.scrollTop = 0;
  }

  var datObserver = null;
  var datSizer = null;

  function datAppendBatch() {
    var refs = state.sectionPanes && state.sectionPanes.dat;
    var box = refs ? refs.body.querySelector('[data-dat-rows]') : null;
    var t = datCurrent();
    if (!box || !t || state.dat.shown >= state.dat.list.length) return;
    var cols = datCols(t);
    var next = state.dat.list.slice(state.dat.shown, state.dat.shown + DAT_BATCH);
    var sel = datSelectedRow();
    box.insertAdjacentHTML('beforeend', next.map(function (it) { return datRowHtml(cols, it, state.dat.compact, sel); }).join(''));
    state.dat.shown += next.length;
  }

  // The next batch when the end of the list comes near
  function datWatch(main) {
    var sentinel = main.querySelector('.dat-sentinel');
    if (datObserver) datObserver.disconnect();
    if (!sentinel) return;
    datObserver = new IntersectionObserver(function (entries) {
      for (var e = 0; e < entries.length; e++) {
        if (entries[e].isIntersecting && state.section === 'dat') datAppendBatch();
      }
    }, { root: main.classList.contains('is-wide') ? main : null, rootMargin: '600px 0px' });
    datObserver.observe(sentinel);
  }

  function datAfterRender(refs) {
    var main = refs.body.querySelector('.trg-main');
    if (!main) return;
    var n = datCols(datCurrent()).length;  // the 컬럼 button says how many, as the dictionary's 필터 does
    var badge = refs.cols.querySelector('.filter-badge');
    badge.textContent = n;
    badge.hidden = !n;
    refs.cols.classList.toggle('has-filters', n > 0);
    datFit();
    datWatch(main);
    if (!datSizer) datSizer = new ResizeObserver(datFit);
    datSizer.disconnect();
    datSizer.observe(main);
  }

  // Detail changes redraw only the panel and the row mark, so the long list keeps its place
  function datRefreshPanel() {
    var refs = state.sectionPanes && state.sectionPanes.dat;
    var split = refs ? refs.body.querySelector('.trg-split') : null;
    if (!split) return;
    var old = split.querySelector('.dat-aside');
    var html = state.dat.stack.length ? datPanel() : '';
    if (old) old.remove();
    if (html) split.insertAdjacentHTML('beforeend', html);
    split.classList.toggle('has-detail', Boolean(html));
    syncSectionDetailOverlay();
    datFit();
    var sel = datSelectedRow();
    var trs = split.querySelectorAll('tr[data-dat-row]');
    for (var k = 0; k < trs.length; k++) {
      trs[k].classList.toggle('selected', parseInt(trs[k].getAttribute('data-dat-row'), 10) === sel);
    }
  }

  function datParseGo(s) {
    var m = /^([a-z]+):(\d+)$/.exec(s || '');
    return m && state.datTables.has(m[1]) ? { t: m[1], i: parseInt(m[2], 10) } : null;
  }

  function closeDatSheet() {
    requestCloseOverlay('datsheet');
  }

  // Clicks inside the DAT pane; true when handled
  function datHandleClick(e) {
    var tbl = e.target.closest('[data-dat-table]');
    if (tbl) {
      secHandleSidePick('dat', tbl.getAttribute('data-dat-table'));
      return true;
    }
    var cols = e.target.closest('[data-dat-cols]');
    if (cols) {
      openDatColsModal(cols);
      return true;
    }
    var sort = e.target.closest('[data-dat-sort]');
    if (sort) {
      datSortBy(sort.getAttribute('data-dat-sort'));
      return true;
    }
    if (e.target.closest('[data-dat-close]')) {
      closeSecDetail('dat', true);
      return true;
    }
    if (e.target.closest('[data-dat-back]')) {
      panelStep('dat');
      return true;
    }
    var row = e.target.closest('[data-dat-row]');
    if (row) {
      secOpenItem('dat', [{ t: state.dat.table, i: parseInt(row.getAttribute('data-dat-row'), 10) }], true, row);
      return true;
    }
    return false;
  }

  /* CHK section: the Scenario.chk sections of chk_text.txt in file order, grouped by runs of one group title.
     Filter only; a section opens its fields (name · offset · size · value) and how the game reads it. */
  function preprocessChk(d) {
    state.chkSections = d && Array.isArray(d.sections) ? d.sections : [];
    state.chkById = new Map();
    state.chkSections.forEach(function (s) {
      s._hay = [s.id, s.desc].concat(s.fields.map(function (f) { return f.name; })).join('\n').toLowerCase();
      state.chkById.set(s.id, s);
    });
  }

  function chkSection(id) {
    return (state.chkById && state.chkById.get(id)) || null;
  }

  function chkSectionSummary() {
    return '구역 ' + state.chkSections.length;
  }

  function chkItems() {
    return state.chkSections;
  }

  function chkNarrow(list) {
    return state.chk.group ? list.filter(function (s) { return s.group === state.chk.group; }) : list;
  }

  // Every token must be in the section name, its meaning or one of its field names
  function chkMatch(pq) {
    var tokens = String(pq.raw || '').toLowerCase().split(/\s+/).filter(Boolean);
    return state.chkSections.filter(function (s) {
      for (var k = 0; k < tokens.length; k++) {
        if (s._hay.indexOf(tokens[k]) === -1) return false;
      }
      return true;
    });
  }

  function chkMark(s) {
    return s.skip ? '<span class="trg-mark trg-mark-skip">게임이 안 읽음</span>' : '';
  }

  // Addresses with a dictionary row link to it (as in Triggers 구조); the rest of the text stays as written
  function chkText(text) {
    return esc(tr(text)).replace(/0x[0-9A-Fa-f]{6,8}\b/g, function (hex) { return trgAddr(hex); });
  }

  function chkValueHtml(f) {
    if (f.dat) {
      var ct = state.datTables.get(f.dat);
      var cc = f.col && ct ? ct._col[f.col] : null;
      return cc
        ? '<button type="button" class="trg-val-link chk-link" data-open-dat-col="' + esc(f.dat + ':' + cc.name) + '">' + esc(f.dat + ' ' + cc.en) + '</button>'
        : xsecLink({ sec: 'dat', table: f.dat, dat: [] }, 'trg-val-link chk-link', f.dat + ' ›');
    }
    if (f.trg) return xsecLink({ sec: 'triggers', mode: f.trg }, 'trg-val-link chk-link', 'Triggers 구조 ›');
    return f.text ? chkText(f.text) : '';
  }

  function chkHeadSub(s) {
    return '<div class="detail-subtitle trg-ko">' + esc(s.desc) + '</div>' +
      '<div class="trg-tag chk-tag"><span class="mono">' + esc(s.size) + '</span>' + (s.skip ? ' ' + chkMark(s) : '') + '</div>';
  }

  function chkDetailBody(s) {
    var trs = s.fields.map(function (f) {
      return (
        '<tr>' +
          '<td class="trg-arg-name">' + esc(f.name).replace(/([a-z])([A-Z])/g, '$1<wbr>$2') + '</td>' +
          '<td class="trg-arg-slot mono">' + (f.at ? esc(f.at + ' · ' + f.size) : '') + '</td>' +
          '<td class="chk-val">' + chkValueHtml(f) + '</td>' +
        '</tr>'
      );
    }).join('');
    var html = trs
      ? '<div class="detail-section">' +
          '<div class="detail-sec-title">칸</div>' +
          '<div class="trg-card"><table class="trg-arg-table dat-dtable chk-dtable"><tbody>' + trs + '</tbody></table></div>' +
        '</div>'
      : '';
    if (s.read && s.read.length) {
      html +=
        '<div class="detail-section">' +
          '<div class="detail-sec-title">읽는 방식</div>' +
          '<div class="trg-card">' + s.read.map(function (p) { return '<p class="trg-p">' + chkText(p) + '</p>'; }).join('') + '</div>' +
        '</div>';
    }
    if (s.id === 'COLR' || s.id === 'CRGB') html += '<div class="detail-section">' + clrLink('chk:' + s.id, 'trg-val-link chk-link') + '</div>';
    if (topicLinks('chk:' + s.id)) html += '<div class="detail-section">' + topicLinks('chk:' + s.id) + '</div>';
    return html;
  }

  // Detail panel (PC docked / mobile full-screen)
  function chkPanel(s) {
    return (
      '<aside class="trg-aside chk-aside" aria-label="' + esc(s.id) + '">' +
        DETAIL_RESIZER_HTML +
        secDetailHead({
          closeAttr: 'data-chk-close',
          pos: secItemPos('chk')
        }) +
        '<div class="trg-aside-body detail-body">' +
          secDetailTitleBlock(s.id, chkHeadSub(s)) +
          chkDetailBody(s) +
        '</div>' +
      '</aside>'
    );
  }

  // Runs of one group title in the (filtered) list; a group with no section left is not drawn
  function chkGroups(list) {
    var groups = [];
    for (var k = 0; k < list.length; k++) {
      var g = groups.length ? groups[groups.length - 1] : null;
      if (!g || g.title !== list[k].group) {
        g = { title: list[k].group, items: [] };
        groups.push(g);
      }
      g.items.push(list[k]);
    }
    return groups;
  }

  function chkRender(list) {
    var compact = trgIsCompact();
    state.chk.compact = compact;
    var groups = chkGroups(list);
    var listHtml;
    if (compact) {
      listHtml = list.length
        ? groups.map(function (g) {
            return (
              '<div class="chk-group-title">' + esc(g.title) + '</div>' +
              '<div class="trg-list chk-list">' +
                g.items.map(function (s) {
                  return (
                    '<button type="button" class="trg-item chk-item" data-chk-sec="' + esc(s.id) + '">' +
                      '<span class="trg-mid">' +
                        '<span class="chk-head"><span class="trg-name">' + esc(s.id) + '</span>' + chkMark(s) + '</span>' +
                        '<span class="trg-ko">' + esc(s.desc) + '</span>' +
                        '<span class="trg-args mono">' + esc(s.size) + '</span>' +
                      '</span>' +
                    '</button>'
                  );
                }).join('') +
              '</div>'
            );
          }).join('')
        : '<div class="empty-state">일치 없음</div>';
    } else {
      listHtml =
        '<div class="section-table-wrap trg-table-wrap">' +
          '<table class="sec-table trg-table chk-table">' +
            '<thead><tr><th>구역</th><th>뜻</th><th>크기</th></tr></thead>' +
            '<tbody>' +
              groups.map(function (g) {
                return '<tr class="chk-group-row"><td colspan="3">' + esc(g.title) + '</td></tr>' +
                  g.items.map(function (s) {
                    return (
                      '<tr class="trg-tr' + (s.id === state.chk.sel ? ' selected' : '') + '" data-chk-sec="' + esc(s.id) + '" tabindex="0">' +
                        '<td class="chk-id"><span class="chk-head"><span class="trg-name" title="' + esc(s.id) + '">' + esc(s.id) + '</span>' + chkMark(s) + '</span></td>' +
                        '<td class="trg-ko">' + esc(s.desc) + '</td>' +
                        '<td class="chk-size mono">' + esc(s.size) + '</td>' +
                      '</tr>'
                    );
                  }).join('');
              }).join('') +
            '</tbody>' +
          '</table>' +
        '</div>' +
        (!list.length ? '<div class="empty-state">일치 없음</div>' : '');
    }
    var sel = chkSection(state.chk.sel);
    return (
      '<div class="trg-split' + (sel ? ' has-detail' : '') + '">' +
        '<div class="trg-main">' + listHtml + '</div>' +
        (sel ? chkPanel(sel) : '') +
      '</div>'
    );
  }

  // Redraw only the detail panel and the row mark
  function chkRefreshPanel() {
    var refs = state.sectionPanes && state.sectionPanes.chk;
    var split = refs ? refs.body.querySelector('.trg-split') : null;
    if (!split) return;
    var old = split.querySelector('.chk-aside');
    var sel = chkSection(state.chk.sel);
    if (old) old.remove();
    if (sel) split.insertAdjacentHTML('beforeend', chkPanel(sel));
    split.classList.toggle('has-detail', Boolean(sel));
    syncSectionDetailOverlay();
    var trs = split.querySelectorAll('tr[data-chk-sec]');
    for (var k = 0; k < trs.length; k++) {
      trs[k].classList.toggle('selected', trs[k].getAttribute('data-chk-sec') === state.chk.sel);
    }
  }

  // Clicks inside the CHK pane; true when handled
  function chkHandleClick(e) {
    var grp = e.target.closest('[data-chk-group]');
    if (grp) {
      secHandleSidePick('chk', grp.getAttribute('data-chk-group'));
      return true;
    }
    if (e.target.closest('[data-chk-close]')) {
      closeSecDetail('chk', true);
      return true;
    }
    var row = e.target.closest('[data-chk-sec]');
    if (row) {
      secOpenItem('chk', row.getAttribute('data-chk-sec'), true, row);
      return true;
    }
    return false;
  }

  /* TBL section: the stat_txt strings (number from 1 · English text · key). Filter only, list in batches,
     detail = the raw text (control codes as hex chips) and the DAT items whose value is this number. */
  // Screen text: a control code as the second character drops the first two characters,
  // the text ends at the first NUL, a line break becomes one space, the other codes below 0x20 go
  function tblShow(s) {
    var t = String(s || '');
    if (t.length >= 2 && t.charCodeAt(1) < 0x08) t = t.slice(2);
    var z = t.indexOf('\u0000');
    if (z >= 0) t = t.slice(0, z);
    return t.replace(/\s*\n\s*/g, ' ').replace(/[\u0000-\u001f]/g, '').trim();
  }

  function preprocessTbl(d) {
    var lines = d && Array.isArray(d.stat_txt) ? d.stat_txt : [];
    state.tblItems = lines.map(function (ln, k) {
      var en = tblShow(ln[1]);
      return { n: k + 1, key: ln[0], en: ln[1], enD: en, _hay: (ln[0] + '\n' + en).toLowerCase() };
    });
    // Number -> the DAT items using it, in table · item · column order
    state.tblUses = new Map();
    state.datTables.forEach(function (t) {
      var cols = t.cols.filter(function (c) { return c.tbl; });
      for (var i = 0; i < t.rows && cols.length; i++) {
        for (var c = 0; c < cols.length; c++) {
          var v = datRaw(cols[c], i);
          if (v === null || v < 1 || v > state.tblItems.length) continue;
          if (!state.tblUses.has(v)) state.tblUses.set(v, []);
          state.tblUses.get(v).push({ t: t.id, i: i, col: cols[c] });
        }
      }
    });
  }

  function tblItem(n) {
    return n >= 1 && n <= state.tblItems.length ? state.tblItems[n - 1] : null;
  }

  function tblSectionSummary() {
    return 'stat_txt ' + state.tblItems.length;
  }

  function tblItems() {
    return state.tblItems;
  }

  // Number = whole-token string number; other tokens = substring of the key or the screen text
  function tblMatch(pq) {
    var tokens = String(pq.raw || '').toLowerCase().split(/\s+/).filter(Boolean);
    return state.tblItems.filter(function (it) {
      for (var k = 0; k < tokens.length; k++) {
        var tok = tokens[k];
        if (/^\d+$/.test(tok) ? it.n !== parseInt(tok, 10) : it._hay.indexOf(tok) === -1) return false;
      }
      return true;
    });
  }

  // Raw text with every code below 0x20 as a two-digit hex chip
  function tblRawHtml(s) {
    return esc(s).replace(/[\u0000-\u001f]/g, function (ch) {
      var h = ch.charCodeAt(0).toString(16).toUpperCase();
      return '<span class="tbl-cc mono">' + (h.length < 2 ? '0' + h : h) + '</span>';
    });
  }

  function tblRawTitle(s) {
    return String(s || '').replace(/[\u0000-\u001f]/g, function (ch) {
      var h = ch.charCodeAt(0).toString(16).toUpperCase();
      return '[' + (h.length < 2 ? '0' + h : h) + ']';
    });
  }

  function tblDetailBody(it) {
    var html =
      '<div class="detail-section">' +
        '<div class="detail-sec-title">원문</div>' +
        '<div class="trg-card"><p class="trg-p tbl-raw">' + tblRawHtml(it.en) + '</p></div>' +
      '</div>';
    var uses = state.tblUses.get(it.n) || [];
    if (!uses.length) return html;
    var trs = uses.map(function (u) {
      return (
        '<tr>' +
          '<td class="trg-arg-name" data-dat-col="' + esc(u.col.name) + '">' + datColNameHtml(u.col) + '</td>' +
          '<td class="dat-val">' +
            '<button type="button" class="trg-val-link dat-link" data-dat-go="' + esc(u.t + ':' + u.i) + '">' +
              '<span class="dat-ln mono">' + esc(u.t) + ' ' + u.i + '</span> ' + datNameHtml(datItemName(state.datTables.get(u.t), u.i)) +
            '</button>' +
          '</td>' +
        '</tr>'
      );
    }).join('');
    return html +
      '<div class="detail-section">' +
        '<div class="detail-sec-title">쓰는 곳</div>' +
        '<div class="trg-card"><table class="trg-arg-table dat-dtable tbl-uses"><tbody>' + trs + '</tbody></table></div>' +
      '</div>';
  }

  function tblRowHtml(it, compact) {
    var sel = it.n === state.tbl.sel;
    var tip = tblRawTitle(it.en);
    if (compact) {
      return (
        '<button type="button" class="trg-item tbl-item' + (sel ? ' selected' : '') + '" data-tbl-row="' + it.n + '" title="' + esc(tip) + '">' +
          '<span class="trg-no mono">' + it.n + '</span>' +
          '<span class="trg-mid">' +
            '<span class="trg-name tbl-raw-inline">' + tblRawHtml(it.en) + '</span>' +
          '</span>' +
        '</button>'
      );
    }
    return (
      '<tr class="trg-tr' + (sel ? ' selected' : '') + '" data-tbl-row="' + it.n + '" tabindex="0">' +
        '<td class="trg-no mono">' + it.n + '</td>' +
        '<td class="tbl-str-cell" title="' + esc(tip) + '"><span class="trg-name tbl-raw-inline">' + tblRawHtml(it.en) + '</span></td>' +
        '<td class="tbl-key mono" title="' + esc(it.key) + '">' + esc(it.key) + '</td>' +
      '</tr>'
    );
  }

  function tblRender(list) {
    var compact = trgIsCompact();
    state.tbl.list = list;
    state.tbl.compact = compact;
    state.tbl.shown = 0;
    var first = list.slice(0, DAT_BATCH);
    state.tbl.shown = first.length;
    var rows = first.map(function (it) { return tblRowHtml(it, compact); }).join('');
    var listHtml = compact
      ? (list.length ? '<div class="trg-list tbl-list" data-tbl-rows>' + rows + '</div>' : '<div class="empty-state">일치 없음</div>')
      : '<div class="section-table-wrap trg-table-wrap">' +
          '<table class="sec-table trg-table tbl-table">' +
            '<thead><tr><th>번호</th><th>문자열</th><th>키</th></tr></thead>' +
            '<tbody data-tbl-rows>' + rows + '</tbody>' +
          '</table>' +
        '</div>' +
        (!list.length ? '<div class="empty-state">일치 없음</div>' : '');
    return '<div class="trg-main">' + listHtml + (list.length ? '<div class="tbl-sentinel" aria-hidden="true"></div>' : '') + '</div>';
  }

  var tblObserver = null;

  function tblAppendBatch() {
    var refs = state.sectionPanes && state.sectionPanes.tbl;
    var box = refs ? refs.body.querySelector('[data-tbl-rows]') : null;
    if (!box || state.tbl.shown >= state.tbl.list.length) return;
    var next = state.tbl.list.slice(state.tbl.shown, state.tbl.shown + DAT_BATCH);
    box.insertAdjacentHTML('beforeend', next.map(function (it) { return tblRowHtml(it, state.tbl.compact); }).join(''));
    state.tbl.shown += next.length;
  }

  function tblSyncExpand() {
    var refs = state.sectionPanes && state.sectionPanes.tbl;
    if (!refs || !refs.body) return;
    var oldExp = refs.body.querySelectorAll('.tbl-expand-row');
    for (var i = 0; i < oldExp.length; i++) oldExp[i].remove();
    var allRows = refs.body.querySelectorAll('[data-tbl-row]');
    for (var k = 0; k < allRows.length; k++) {
      var isSel = parseInt(allRows[k].getAttribute('data-tbl-row'), 10) === state.tbl.sel;
      allRows[k].classList.toggle('selected', isSel);
      allRows[k].removeAttribute('aria-expanded');
    }
    var it = tblItem(state.tbl.sel);
    if (!it) return;
    var rowEl = refs.body.querySelector(secRowSelector('tbl', String(it.n), state.tbl.compact));
    if (!rowEl) return;
    var uses = state.tblUses.get(it.n) || [];
    var rawEl = rowEl.querySelector('.tbl-raw-inline');
    var overflows = Boolean(rawEl && rawEl.scrollWidth > rawEl.clientWidth + 1);
    if (!uses.length && !overflows) return;
    rowEl.setAttribute('aria-expanded', 'true');
    var expHtml = state.tbl.compact
      ? '<div class="tbl-expand-row" data-tbl-expand="' + it.n + '"><div class="tbl-expand-body detail-body">' + tblDetailBody(it) + '</div></div>'
      : '<tr class="tbl-expand-row" data-tbl-expand="' + it.n + '"><td colspan="3"><div class="tbl-expand-body detail-body">' + tblDetailBody(it) + '</div></td></tr>';
    rowEl.insertAdjacentHTML('afterend', expHtml);
  }

  function tblAfterRender(refs) {
    if (state.tbl.sel > 0) {
      secEnsureRowVisible('tbl', String(state.tbl.sel));
      tblSyncExpand();
    }
    var sentinel = refs.body.querySelector('.tbl-sentinel');
    if (!sentinel) return;
    if (!('IntersectionObserver' in window)) {
      while (state.tbl.shown < state.tbl.list.length) tblAppendBatch();
      return;
    }
    if (tblObserver) tblObserver.disconnect();
    tblObserver = new IntersectionObserver(function (entries) {
      for (var e = 0; e < entries.length; e++) {
        if (entries[e].isIntersecting && state.section === 'tbl') tblAppendBatch();
      }
    }, { rootMargin: '600px 0px' });
    tblObserver.observe(sentinel);
  }

  // Redraw only the inline expanded row and row selection mark
  function tblRefreshPanel() {
    if (state.tbl.sel > 0) secEnsureRowVisible('tbl', String(state.tbl.sel));
    tblSyncExpand();
  }

  // Clicks inside the TBL pane; true when handled
  function tblHandleClick(e) {
    var row = e.target.closest('[data-tbl-row]');
    if (row) {
      var n = parseInt(row.getAttribute('data-tbl-row'), 10);
      if (n === state.tbl.sel) closeSecDetail('tbl', true);
      else secOpenItem('tbl', n, true, row);
      return true;
    }
    return false;
  }

  /* Steps between the CHK, TBL and DAT details (and CHK -> Triggers 구조) keep browser back: the view being left
     writes its detail into its own history entry (xsec), the new view gets a new entry, and popstate redraws
     whichever entry it lands on. On phones the detail sheet shares that entry; its close button stays in the
     section (no step back). x = { sec, dat: [{ t, i }], table } | { sec: 'tbl', tbl } | { sec: 'chk', chk } | { sec: 'triggers', mode } */
  function xsecSnapshot() {
    if (state.section === 'dict') return { sec: 'dict', row: !els.detailPanel.hidden && state.selectedId ? state.selectedId : '' };  // v3.24
    if (state.section === 'dat') {
      return { sec: 'dat', table: state.dat.table, dat: state.dat.stack.map(function (s) { return { t: s.t, i: s.i }; }) };
    }
    if (state.section === 'tbl') return { sec: 'tbl', tbl: state.tbl.sel };
    if (state.section === 'chk') return { sec: 'chk', group: state.chk.group, chk: state.chk.sel };
    if (state.section === 'ai') {
      return { sec: 'ai', mode: state.ai.mode, ai: state.ai.stack.map(function (e) { return Object.assign({}, e); }) };
    }
    // Triggers (an AI script value row): the open detail / value list
    if (state.section === 'triggers') {
      return { sec: 'triggers', mode: state.trg.mode, sel: state.trg.sel, view: state.trg.view };
    }
    if (state.section === 'iscript') {
      return { sec: 'iscript', mode: state.isc.mode, isc: state.isc.stack.map(function (e) { return Object.assign({}, e); }) };
    }
    if (state.section === 'engine') return { sec: 'engine', doc: state.eng.doc };
    return null;
  }

  function xsecShow(x, opener, push, landed) {
    while (state.overlayStack.length) {
      var ov = state.overlayStack[state.overlayStack.length - 1];
      if (ov.type === 'detail' || ov.type === 'sec-detail') state.overlayStack.pop();
      else closeOverlayDirect(ov.type, false);
    }
    if (x.sec === 'dict') {  // v3.24: back to the dictionary a link left, with the detail it showed
      setSection('dict', { updateHash: false });
      if (x.row && state.rowById.has(x.row)) {
        openDetail(x.row, false);
        state.overlayStack.push({ type: 'detail', opener: null, pushed: false });
      }
      syncLayoutClasses();
      return;
    }
    var has = false;
    var trgOp = null;
    if (x.sec === 'dat') {
      state.dat.stack = (x.dat || []).filter(function (s) { return state.datTables.has(s.t); }).map(function (s) { return { t: s.t, i: s.i }; });
      if (x.table && state.datTables.has(x.table)) state.dat.table = x.table;
      if (state.dat.stack.length) state.dat.table = state.dat.stack[0].t;
      has = state.dat.stack.length > 0;
    } else if (x.sec === 'tbl') {
      state.tbl.sel = tblItem(x.tbl) ? x.tbl : 0;
      has = state.tbl.sel > 0;
      if (has && state.sectionQuery.tbl) {
        var tblCur = tblMatch(parseSearchQuery(state.sectionQuery.tbl.trim()));
        if (!tblCur.some(function (it) { return it.n === state.tbl.sel; })) state.sectionQuery.tbl = '';
      }
    } else if (x.sec === 'chk') {
      state.chk.sel = chkSection(x.chk) ? x.chk : '';
      if (x.group !== undefined) state.chk.group = x.group;
      else if (state.chk.sel) {
        var cs = chkSection(state.chk.sel);
        if (cs && state.chk.group && cs.group !== state.chk.group) state.chk.group = '';
      }
      has = Boolean(state.chk.sel);
    } else if (x.sec === 'iscript') {
      if (x.mode) state.isc.mode = x.mode;
      state.isc.more = false;
      state.isc.stack = (x.isc || []).filter(function (e) { return e.k === 'op' ? Boolean(state.iscOps[e.op]) : state.iscById.has(e.s); })
        .map(function (e) { return Object.assign({}, e); });
      has = state.isc.stack.length > 0;
    } else if (x.sec === 'ai') {
      if (x.mode) state.ai.mode = x.mode;
      state.ai.more = false;
      state.ai.stack = (x.ai || []).filter(function (e) { return e.k === 'op' ? Boolean(state.aiOps[e.op]) : Boolean(state.aiScripts[e.i]); })
        .map(function (e) { return Object.assign({}, e); });
      has = state.ai.stack.length > 0;
    } else if (x.sec === 'triggers') {
      if (x.mode) state.trg.mode = (!state.isFull && x.mode === 'topics') ? 'layout' : x.mode;
      trgOp = x.sel ? state.trgOps.get(x.sel) : null;
      state.trg.sel = trgOp ? x.sel : '';
      state.trg.view = trgOp && !trgIsCompact() && typeof x.view === 'number' ? x.view : -1;
      state.trg.vq = '';
      has = Boolean(trgOp);
    } else if (x.sec === 'engine') {
      if (x.doc && x.doc !== state.eng.doc) { state.eng.doc = x.doc; state.eng.y = 0; }
    }
    setSection(x.sec, { updateHash: false });
    if (has) {
      var own = push || !landed || !landed.depth || Boolean(landed.arrived);
      state.overlayStack.push({ type: 'sec-detail', sec: x.sec, opener: opener || null, pushed: true, xsec: own });
      secEnsureRowVisible(x.sec, secSelectedKey(x.sec));
    }
    if (push) {
      var destHash = secItemHash(x.sec);
      try {
        history.pushState({ depth: state.overlayStack.length, xsec: x, arrived: true }, '', '#' + destHash);
      } catch (e) {}
    }
    syncLayoutClasses();
  }

  function xsecGo(x, opener) {
    var fromSec = state.section;
    var cur = xsecSnapshot();
    if (cur) {
      try {
        var st = Object.assign({}, history.state || {}, { xsec: cur });
        history.replaceState(st, '', window.location.hash || ('#' + cur.sec));
      } catch (e) {}
    }
    xsecShow(x, opener, true, null);
    if (fromSec !== x.sec) setXsecBack(x.sec);
  }

  /* AI Script section: the aiscript.bin / bwscript.bin scripts (aiscript/ tables) with the text of ai_text.txt.
     Toggle 스크립트 | 명령 | 규칙. A script opens its command lines from the body, an op its text and the scripts
     reaching it, a jump position the run from there; all in the same detail place ('‹' steps back one screen). */
  var AI_USE_PAGE = 60;
  var AI_LINE_PAGE = 300;
  var AI_ARG_LABEL = { B: '1B', W: '2B', D: '4B', L: '자리', U: '유닛', G: '업그레이드', T: '기술', S: '글', X: '2B 건너뜀' };
  var AI_DAT_ARGS = { U: 'units', G: 'upgrades', T: 'techdata' };

  function preprocessAi(d) {
    var ai = d || {};
    state.aiData = ai;
    var loc = {};
    (ai.loc || []).forEach(function (n) { loc[n] = true; });
    state.aiOps = (ai.ops || []).map(function (o, k) {
      var does = (ai.does || {})[String(k)] || [];
      return { num: k, name: o[0], letters: o[1] ? o[1].split(' ') : [], end: Boolean(o[2]), does: does, loc: Boolean(loc[k]),
        _hay: (o[0] + '\n' + does.join('\n')).toLowerCase() };
    });
    state.aiCode = (ai.code || []).map(function (lines) {
      var m = new Map();
      lines.forEach(function (c) { m.set(c[0], c); });
      return m;
    });
    // Long names: the Triggers AI script value table (the one copy of the name list)
    var names = {};
    var vt = state.trgValues && state.trgValues.aiScript;
    (vt ? vt.items : []).forEach(function (it) { names[it[0]] = it[it.length - 1]; });
    state.aiScripts = (ai.scripts || []).map(function (s, k) {
      var name = names[s[0]] || '';
      return { idx: k, code: s[0], file: s[1], body: s[2], n: s[3], loc: Boolean(s[4]), name: name,
        _hay: (s[0] + '\n' + name).toLowerCase() };
    });
    state.aiByCode = {};
    state.aiScripts.forEach(function (s) { state.aiByCode[s.code] = s; });
  }

  function aiSectionSummary() {
    return '스크립트 ' + state.aiScripts.length;
  }

  function aiItems() {
    if (state.ai.mode === 'ops') return state.aiOps;
    if (state.ai.mode === 'rules') return state.aiData.rules || [];
    return state.aiScripts;
  }

  // Scripts: part of the code or the name. Ops: a number token is the op number, other tokens part of the name / text.
  function aiMatch(pq) {
    var tokens = String(pq.raw || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (state.ai.mode === 'rules') return state.aiData.rules || [];
    if (state.ai.mode === 'ops') {
      return state.aiOps.filter(function (o) {
        return tokens.every(function (t) { return /^\d+$/.test(t) ? o.num === parseInt(t, 10) : o._hay.indexOf(t) !== -1; });
      });
    }
    return state.aiScripts.filter(function (s) {
      return tokens.every(function (t) { return s._hay.indexOf(t) !== -1; });
    });
  }

  function aiArgForm(op) {
    var form = op.letters.length ? op.letters.map(function (l) { return AI_ARG_LABEL[l]; }).join(' · ') : '인자 없음';
    return form + (op.loc ? ' · 로케이션' : '');
  }

  function aiSize(c) {
    var op = state.aiOps[c[1]];
    if (!op) return 1;
    var n = 1;
    op.letters.forEach(function (l, k) { n += l === 'S' ? c[2 + k] : l === 'D' ? 4 : l === 'B' ? 1 : 2; });
    return n;
  }

  // One run: ops from `start` in file order up to an `end` op or an op number above 112
  function aiRun(file, start) {
    var map = state.aiCode[file];
    var out = [];
    var pos = start;
    while (map && map.has(pos)) {
      var c = map.get(pos);
      out.push(c);
      var op = state.aiOps[c[1]];
      if (!op || op.end) break;
      pos += aiSize(c);
    }
    return out;
  }

  // The entry xsecGo takes for a data-ai-go link: 'script:<i>' | 'at:<i>:<position>' | 'op:<number>'; a position under its script
  function aiGoItem(p) {
    var n = parseInt(p[1], 10);
    if (p[0] === 'op') return { sec: 'ai', mode: 'ops', ai: [{ k: 'op', op: n }] };
    var st = [{ k: 'script', i: n }];
    if (p[0] === 'at') st.push({ k: 'at', i: n, o: parseInt(p[2], 10) });
    return { sec: 'ai', mode: 'scripts', ai: st };
  }

  function aiLineHtml(s, c, inView) {
    var op = state.aiOps[c[1]];
    if (!op) return '<span class="isc-op mono">' + c[1] + '</span>';
    var parts = [];
    var names = [];
    op.letters.forEach(function (l, k) {
      var v = c[2 + k];
      if (l === 'S' || l === 'X') return;
      if (l === 'L') {
        parts.push(inView[v] || !state.aiCode[s.file].has(v)
          ? esc(iscPos(v))
          : '<button type="button" class="isc-jump" data-ai-go="at:' + s.idx + ':' + v + '">' + esc(iscPos(v)) + '</button>');
        return;
      }
      parts.push(String(v));
      if (AI_DAT_ARGS[l]) {
        var nm = datItemName(state.datTables.get(AI_DAT_ARGS[l]), v);
        if (nm) names.push(datNameHtml(nm));
      }
    });
    return '<button type="button" class="isc-op mono" data-ai-go="op:' + op.num + '">' + esc(op.name) + '</button>' +
      (parts.length ? ' <span class="isc-args mono">' + parts.join(' ') + '</span>' : '') +
      (names.length ? ' <span class="isc-ref">' + names.join(' · ') + '</span>' : '');
  }

  function aiLinesHtml(s, start, more) {
    var run = aiRun(s.file, start);
    var inView = {};
    run.forEach(function (c) { inView[c[0]] = true; });
    var tagged = {};
    run.forEach(function (c) {
      var op = state.aiOps[c[1]];
      (op ? op.letters : []).forEach(function (l, k) { if (l === 'L' && inView[c[2 + k]]) tagged[c[2 + k]] = true; });
    });
    var shown = more ? run : run.slice(0, AI_LINE_PAGE);
    var hasTags = shown.some(function (c) { return Boolean(tagged[c[0]]); });
    return (
      '<div class="detail-section">' +
        '<div class="detail-sec-title">명령</div>' +
        '<div class="trg-card isc-ticks ai-lines' + (hasTags ? ' has-tags' : '') + '"><div class="isc-grp">' +
          shown.map(function (c) {
            return (
              '<div class="isc-ln">' +
                '<span class="isc-tick ai-tag mono">' + (tagged[c[0]] ? iscPos(c[0]) : '') + '</span>' +
                '<span class="isc-code">' + aiLineHtml(s, c, inView) + '</span>' +
              '</div>'
            );
          }).join('') +
        '</div></div>' +
        (shown.length < run.length ? '<button type="button" class="compact-btn isc-more" data-ai-more>더 보기</button>' : '') +
      '</div>'
    );
  }

  function aiTop() {
    var st = state.ai.stack;
    return st.length ? st[st.length - 1] : null;
  }

  function aiScreenName(e) {
    if (!e) return '';
    if (e.k === 'op') {
      var op = state.aiOps[e.op];
      return op ? op.name : '';
    }
    if (e.k === 'at') return iscPos(e.o);
    var s = state.aiScripts[e.i];
    return s ? (s.name || s.code) : '';
  }

  function aiHeadSub(e) {
    if (e.k === 'op') {
      var op = state.aiOps[e.op];
      return '<div class="trg-tag mono">' + trTagWord('명령') + ' ' + esc(String(e.op)) + ' · ' + (op ? (op.letters.length ? trTagWord('인자') + ' ' : '') + trSplit(aiArgForm(op)) : '') + '</div>';
    }
    var s = state.aiScripts[e.i];
    if (!s) return '';
    var file = s.file >= 0 ? state.aiData.files[s.file] : '';
    return '<div class="trg-tag mono">' + esc(s.code) + ' · ' + esc(file) + ' · ' +
      (e.k === 'at' ? iscPos(e.o) : trSplit('명령 ' + s.n + (s.loc ? ' · 로케이션' : ''))) + '</div>';
  }

  function aiOpBody(op, more) {
    var html = op.does.length
      ? '<div class="detail-section"><div class="detail-sec-title">동작</div><div class="trg-card">' +
          op.does.map(function (t) { return '<p class="trg-p">' + chkText(t) + '</p>'; }).join('') +
        '</div></div>'
      : '';
    var users = (state.aiData.opUsers || [])[op.num] || [];
    if (!users.length) return html;
    var shown = more ? users : users.slice(0, AI_USE_PAGE);
    return html +
      '<div class="detail-section">' +
        '<div class="detail-sec-title">쓰는 스크립트 ' + users.length.toLocaleString() + '</div>' +
        '<div class="trg-card">' +
          shown.map(function (k) {
            var s = state.aiScripts[k];
            return (
              '<button type="button" class="isc-row" data-ai-go="script:' + k + '">' +
                '<span class="isc-row-name">' + esc(s.name || s.code) + '</span>' +
                '<span class="isc-row-meta mono">' + esc(s.code) + '</span>' +
              '</button>'
            );
          }).join('') +
        '</div>' +
        (shown.length < users.length ? '<button type="button" class="compact-btn isc-more" data-ai-more>더 보기</button>' : '') +
      '</div>';
  }

  function aiBody(e, more) {
    if (e.k === 'op') {
      var op = state.aiOps[e.op];
      return op ? aiOpBody(op, more) : '';
    }
    var s = state.aiScripts[e.i];
    if (!s || s.file < 0) return '';
    return aiLinesHtml(s, e.k === 'at' ? e.o : s.body, more);
  }

  function aiPanel() {
    var top = aiTop();
    if (!top) return '';
    var st = state.ai.stack;
    var prev = st.length > 1 ? aiScreenName(st[st.length - 2]) : '';
    var name = aiScreenName(top);
    return (
      '<aside class="trg-aside ai-aside" aria-label="' + esc(name) + '">' +
        DETAIL_RESIZER_HTML +
        secDetailHead({
          closeAttr: 'data-ai-close',
          backAttr: 'data-ai-back',
          backLabel: prev,
          pos: secItemPos('ai')
        }) +
        '<div class="trg-aside-body detail-body">' +
          secDetailTitleBlock(name, aiHeadSub(top)) +
          aiBody(top, state.ai.more) +
        '</div>' +
      '</aside>'
    );
  }

  function aiRefreshPanel() {
    var refs = state.sectionPanes && state.sectionPanes.ai;
    var split = refs ? refs.body.querySelector('.trg-split') : null;
    if (!split) return;
    var old = split.querySelector('.ai-aside');
    var html = state.ai.stack.length ? aiPanel() : '';
    if (old) old.remove();
    if (html) split.insertAdjacentHTML('beforeend', html);
    split.classList.toggle('has-detail', Boolean(html));
    syncSectionDetailOverlay();
    var first = state.ai.stack[0];
    var marks = split.querySelectorAll('tr[data-ai-script], tr[data-ai-opl]');
    for (var k = 0; k < marks.length; k++) {
      var on = first && ((first.k === 'script' && marks[k].getAttribute('data-ai-script') === String(first.i)) ||
        (first.k === 'op' && marks[k].getAttribute('data-ai-opl') === String(first.op)));
      marks[k].classList.toggle('selected', Boolean(on));
    }
    var body = split.querySelector('.ai-aside .trg-aside-body');
    if (body) body.scrollTop = 0;
  }

  function aiRulesHtml() {
    var html = '';
    var rules = state.aiData.rules || [];
    for (var k = 0; k < rules.length; k++) {
      if (k === 0 || rules[k - 1][0] !== rules[k][0]) {
        if (k) html += '</div>';
        html += '<h3 class="trg-how-title">' + esc(rules[k][0]) + '</h3><div class="trg-card">';
      }
      html += '<p class="trg-p">' + chkText(tr(rules[k][1]).replace(/`/g, '')) + '</p>';
    }
    if (rules.length) html += '</div>';
    return '<div class="trg-layout"><div class="trg-how">' + html + '</div></div>';
  }

  function aiRender(list) {
    var compact = trgIsCompact();
    state.ai.compact = compact;
    if (state.ai.mode === 'rules') return aiRulesHtml();
    var first = state.ai.stack[0];
    var listHtml;
    if (state.ai.mode === 'ops') {
      listHtml = compact
        ? (list.length
            ? '<div class="trg-list isc-list">' + list.map(function (o) {
                return (
                  '<button type="button" class="trg-item isc-item" data-ai-opl="' + o.num + '">' +
                    '<span class="trg-no mono">' + o.num + '</span>' +
                    '<span class="trg-mid">' +
                      '<span class="trg-name">' + esc(o.name) + '</span>' +
                      (o.does[0] ? '<span class="trg-ko">' + esc(o.does[0]) + '</span>' : '') +
                      '<span class="trg-args mono">' + trSplit(aiArgForm(o)) + '</span>' +
                    '</span>' +
                  '</button>'
                );
              }).join('') + '</div>'
            : '<div class="empty-state">일치 없음</div>')
        : '<div class="section-table-wrap trg-table-wrap"><table class="sec-table trg-table isc-table ai-table">' +
            '<thead><tr><th>번호</th><th>이름</th><th>인자</th><th>동작</th></tr></thead><tbody>' +
            list.map(function (o) {
              var sel = first && first.k === 'op' && first.op === o.num;
              return (
                '<tr class="trg-tr' + (sel ? ' selected' : '') + '" data-ai-opl="' + o.num + '" tabindex="0">' +
                  '<td class="trg-no mono">' + o.num + '</td>' +
                  '<td><span class="trg-name" title="' + esc(o.name) + '">' + esc(o.name) + '</span></td>' +
                  '<td class="isc-argc mono">' + trSplit(aiArgForm(o)) + '</td>' +
                  '<td class="trg-ko">' + esc(o.does[0] || '') + '</td>' +
                '</tr>'
              );
            }).join('') +
          '</tbody></table></div>' +
          (!list.length ? '<div class="empty-state">일치 없음</div>' : '');
    } else {
      listHtml = compact
        ? (list.length
            ? '<div class="trg-list isc-list">' + list.map(function (s) {
                return (
                  '<button type="button" class="trg-item isc-item" data-ai-script="' + s.idx + '">' +
                    '<span class="trg-no mono">' + esc(s.code) + '</span>' +
                    '<span class="trg-mid">' +
                      '<span class="trg-name">' + esc(s.name) + '</span>' +
                      '<span class="trg-args mono">명령 ' + s.n + (s.loc ? ' · 로케이션' : '') + '</span>' +
                    '</span>' +
                  '</button>'
                );
              }).join('') + '</div>'
            : '<div class="empty-state">일치 없음</div>')
        : '<div class="section-table-wrap trg-table-wrap"><table class="sec-table trg-table dat-table isc-table ai-table">' +
            '<thead><tr><th>코드</th><th>이름</th><th class="dat-num">명령</th><th>로케이션</th></tr></thead><tbody>' +
            list.map(function (s) {
              var sel = first && first.k === 'script' && first.i === s.idx;
              return (
                '<tr class="trg-tr' + (sel ? ' selected' : '') + '" data-ai-script="' + s.idx + '" tabindex="0">' +
                  '<td class="trg-no mono">' + esc(s.code) + '</td>' +
                  '<td><span class="trg-name" title="' + esc(s.name) + '">' + esc(s.name) + '</span></td>' +
                  '<td class="dat-num mono">' + s.n + '</td>' +
                  '<td class="trg-ko">' + (s.loc ? '로케이션' : '') + '</td>' +
                '</tr>'
              );
            }).join('') +
          '</tbody></table></div>' +
          (!list.length ? '<div class="empty-state">일치 없음</div>' : '');
    }
    var panel = state.ai.stack.length ? aiPanel() : '';
    return '<div class="trg-split' + (panel ? ' has-detail' : '') + '"><div class="trg-main">' + listHtml + '</div>' + panel + '</div>';
  }

  // Clicks inside the AI Script pane; true when handled
  function aiHandleClick(e) {
    var modeBtn = e.target.closest('[data-ai-mode]');
    if (modeBtn) {
      secHandleSidePick('ai', modeBtn.getAttribute('data-ai-mode'));
      return true;
    }
    if (e.target.closest('[data-ai-close]')) {
      closeSecDetail('ai', true);
      return true;
    }
    if (e.target.closest('[data-ai-back]')) {
      panelStep('ai');
      return true;
    }
    if (e.target.closest('[data-ai-more]')) {
      state.ai.more = true;
      panelDraw('ai', e.target.closest('.trg-aside-body').scrollTop);
      return true;
    }
    var row = e.target.closest('[data-ai-script], [data-ai-opl]');
    if (row) {
      secOpenItem('ai', [row.hasAttribute('data-ai-script')
        ? { k: 'script', i: parseInt(row.getAttribute('data-ai-script'), 10) }
        : { k: 'op', op: parseInt(row.getAttribute('data-ai-opl'), 10) }], true, row);
      return true;
    }
    return false;
  }

  /* Iscript section: the iscript.bin scripts (iscript/ tables) with the text of iscript_text.txt.
     Toggle 스크립트 | 명령 | 규칙. A script opens its animations, an animation its tick lines, an op its text and
     the scripts using it; the detail place keeps a stack ('‹ <previous>' steps back one screen). */
  var ISC_USE_PAGE = 60;
  var ISC_ARG_LABEL = { B: '1B', W: '2B', L: '자리', N: '개수 + 2B × 개수' };
  var ISC_VIEW_ENDS = { goto: 1, end: 1, 'return': 1, ignorerest: 1 };

  function preprocessIscript(d) {
    var isc = d || {};
    state.iscData = isc;
    state.iscOps = (isc.ops || []).map(function (o, k) {
      var does = (isc.does || {})[o[0]] || [];
      return { code: k, name: o[0], letters: o[1] ? o[1].split(' ') : [], group: o[2], does: does,
        _hay: (o[0] + '\n' + does.join('\n')).toLowerCase() };
    });
    state.iscBands = {};
    (isc.bands || []).forEach(function (b) { state.iscBands[b[0]] = { end: b[1], text: b[2] }; });
    state.iscCode = new Map();
    (isc.code || []).forEach(function (c) { state.iscCode.set(c[0], c); });
    // Script -> the images.dat items using it (DAT images.iscript); its name is the lowest such item's name
    var img = state.datTables.get('images');
    var col = img ? img._col.iscript : null;
    var users = new Map();
    if (col) {
      for (var i = col.first; i <= col.last; i++) {
        var v = col.values[i - col.first];
        if (!users.has(v)) users.set(v, []);
        users.get(v).push(i);
      }
    }
    state.iscScripts = (isc.scripts || []).map(function (s) {
      var imgs = users.get(s[0]) || [];
      var name = imgs.length ? datItemName(img, imgs[0]) : '';
      return { id: s[0], slots: s[1], images: imgs, name: name, anims: s[1].filter(Boolean).length, _hay: name.toLowerCase() };
    });
    state.iscById = new Map();
    state.iscScripts.forEach(function (s) { state.iscById.set(s.id, s); });
    state.iscUse = null;
  }

  function iscSectionSummary() {
    return '스크립트 ' + state.iscScripts.length;
  }

  function iscHex2(n) {
    var h = n.toString(16).toUpperCase();
    return h.length < 2 ? '0' + h : h;
  }

  function iscPos(n) {
    var h = n.toString(16).toUpperCase();
    return '+0x' + ('0000' + h).slice(-Math.max(4, h.length));
  }

  function iscAnimName(a) {
    return (state.iscData.anims || [])[a] || String(a);
  }

  function iscArgForm(op) {
    return op.letters.length ? op.letters.map(function (l) { return ISC_ARG_LABEL[l]; }).join(' · ') : '인자 없음';
  }

  function iscItems() {
    if (state.isc.mode === 'ops') return state.iscOps;
    if (state.isc.mode === 'rules') return state.iscData.rules || [];
    return state.iscScripts;
  }

  // Scripts: a number token is the script number, other tokens part of the name. Ops: 0x25 is the op number,
  // a short hex token (25) the number or part of the name / text, other tokens part of the name / text.
  // 규칙 is shown whole.
  function iscMatch(pq) {
    var tokens = String(pq.raw || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (state.isc.mode === 'rules') return state.iscData.rules || [];
    if (state.isc.mode === 'ops') {
      return state.iscOps.filter(function (o) {
        return tokens.every(function (t) {
          if (/^0x[0-9a-f]+$/.test(t)) return o.code === parseInt(t, 16);
          if (/^[0-9a-f]{1,2}$/.test(t) && o.code === parseInt(t, 16)) return true;
          return o._hay.indexOf(t) !== -1;
        });
      });
    }
    return state.iscScripts.filter(function (s) {
      return tokens.every(function (t) { return /^\d+$/.test(t) ? s.id === parseInt(t, 10) : s._hay.indexOf(t) !== -1; });
    });
  }

  function iscSlotAt(s) {
    if (!s._at) {
      s._at = new Map();
      s.slots.forEach(function (p, a) {
        if (!p) return;
        if (!s._at.has(p)) s._at.set(p, []);
        s._at.get(p).push(a);
      });
    }
    return s._at;
  }

  function iscSize(c) {
    var op = state.iscOps[c[1]];
    if (!op) return 1;
    var n = 1;
    var k = 2;
    op.letters.forEach(function (l) {
      if (l === 'N') {
        n += 1 + 2 * c[k];
        k += 1 + c[k];
      } else {
        n += l === 'B' ? 1 : 2;
        k += 1;
      }
    });
    return n;
  }

  // One view: ops from `start` in file order. After goto / end / return / ignorerest the count stops; if the next
  // position starts another animation of the script, that one follows once (ticks from 0) up to its first ending op.
  // Running into another animation's start without an ending op adds its title and the ticks go on.
  function iscView(s, start) {
    var at = iscSlotAt(s);
    var out = [];
    var pos = start;
    var seg = 0;
    var lo = 0;
    var hi = 0;
    var main = 0;
    while (state.iscCode.has(pos)) {
      if (pos !== start && at.has(pos)) out.push({ title: at.get(pos)[0] });
      var c = state.iscCode.get(pos);
      out.push({ c: c, seg: seg, lo: lo, hi: hi });
      if (seg === 0) main++;
      var op = state.iscOps[c[1]];
      var name = op ? op.name : '';
      if (name === 'wait') {
        var n = c[2] || 256;
        lo += n;
        hi += n;
      } else if (name === 'waitrand') {
        lo += c[2];
        hi += c[3];
      }
      var nxt = pos + iscSize(c);
      if (ISC_VIEW_ENDS[name]) {
        if (seg === 0 && at.has(nxt) && nxt !== start) {
          seg = 1;
          lo = 0;
          hi = 0;
          pos = nxt;
          continue;
        }
        break;
      }
      pos = nxt;
    }
    return { lines: out, main: main };
  }

  // Values of one op line by argument letter: [{ letter, value | list }]
  function iscArgs(c) {
    var op = state.iscOps[c[1]];
    var out = [];
    var k = 2;
    (op ? op.letters : []).forEach(function (l) {
      if (l === 'N') {
        out.push({ l: l, list: c.slice(k + 1, k + 1 + c[k]) });
        k += 1 + c[k];
      } else {
        out.push({ l: l, v: c[k] });
        k += 1;
      }
    });
    return out;
  }

  // Op -> [[script, animation]] whose own run (first segment, flow-ins included) holds it
  function iscUses() {
    if (state.iscUse) return state.iscUse;
    var use = new Map();
    state.iscScripts.forEach(function (s) {
      s.slots.forEach(function (p, a) {
        if (!p) return;
        var seen = {};
        iscView(s, p).lines.forEach(function (x) {
          if (!x.c || x.seg !== 0 || seen[x.c[1]]) return;
          seen[x.c[1]] = true;
          if (!use.has(x.c[1])) use.set(x.c[1], []);
          use.get(x.c[1]).push([s.id, a]);
        });
      });
    });
    state.iscUse = use;
    return use;
  }

  // The entry xsecGo takes for a data-isc-go link: 'script:<id>' | 'anim:<id>:<animation>' | 'at:<id>:<position>' | 'op:<number>';
  // an animation or a position under its script
  function iscGoItem(p) {
    var n = parseInt(p[1], 10);
    var v = parseInt(p[2], 10);
    if (p[0] === 'op') return { sec: 'iscript', mode: 'ops', isc: [{ k: 'op', op: n }] };
    var st = [{ k: 'script', s: n }];
    if (p[0] === 'anim') st.push({ k: 'anim', s: n, a: v });
    else if (p[0] === 'at') st.push({ k: 'at', s: n, o: v });
    return { sec: 'iscript', mode: 'scripts', isc: st };
  }

  // A jump position: the animation it starts (lowest number) or +0x…; outside the view it opens there
  function iscJumpHtml(s, t, inView) {
    var at = iscSlotAt(s);
    var label = at.has(t) ? iscAnimName(at.get(t)[0]) : iscPos(t);
    if (inView[t] || !state.iscCode.has(t)) return esc(label);
    return at.has(t)
      ? '<button type="button" class="isc-jump" data-isc-go="anim:' + s.id + ':' + at.get(t)[0] + '">' + esc(label) + '</button>'
      : '<button type="button" class="isc-jump" data-isc-go="at:' + s.id + ':' + t + '">' + esc(label) + '</button>';
  }

  function iscLineHtml(s, c, inView) {
    var op = state.iscOps[c[1]];
    if (!op) return '<span class="isc-op mono">0x' + iscHex2(c[1]) + '</span>';
    var args = iscArgs(c);
    var parts = [];
    args.forEach(function (a) {
      if (a.l === 'N') parts.push(String(a.list.length), a.list.join(' '));
      else if (a.l === 'L') parts.push(iscJumpHtml(s, a.v, inView));
      else parts.push(op.name === 'playfram' ? '0x' + iscHex2(a.v) : String(a.v));
    });
    var names = [];
    ((state.iscData.refs || {})[op.name] || []).forEach(function (r) {
      var t = state.datTables.get(r[1]);
      var vals = r[0] === '*' ? (args[0] && args[0].list) || [] : [args[r[0]] ? args[r[0]].v : -1];
      vals.forEach(function (v) {
        var nm = datItemName(t, v);
        if (nm) names.push(datNameHtml(nm));
      });
    });
    return '<button type="button" class="isc-op mono" data-isc-go="op:' + op.code + '">' + esc(op.name) + '</button>' +
      (parts.length ? ' <span class="isc-args mono">' + parts.filter(Boolean).join(' ') + '</span>' : '') +
      (names.length ? ' <span class="isc-ref">' + names.join(' · ') + '</span>' : '');
  }

  // Frame of a tick in a view the order asked for: that frame runs the script twice, so tick n (1 or more) is n - 1
  function iscFrame(t) {
    return t > 0 ? t - 1 : 0;
  }

  // frames: an animation view of a frame line animation; its first run shows 프레임 next to 틱
  function iscViewHtml(s, start, frames) {
    var v = iscView(s, start);
    var at = iscSlotAt(s);
    var inView = {};
    v.lines.forEach(function (x) { if (x.c) inView[x.c[0]] = true; });
    var tagged = {};
    v.lines.forEach(function (x) {
      if (!x.c) return;
      iscArgs(x.c).forEach(function (a) { if (a.l === 'L' && !at.has(a.v) && inView[a.v]) tagged[a.v] = true; });
    });
    var html = '';
    var open = false;
    var prevKey = null;
    var band = null;
    v.lines.forEach(function (x) {
      if (x.title !== undefined) {
        if (open) html += '</div>';
        open = false;
        prevKey = null;
        html += '<div class="isc-title">' + esc(iscAnimName(x.title)) + '</div>';
        return;
      }
      var key = x.seg + ':' + x.lo + ':' + x.hi;
      var first = key !== prevKey;
      if (first) {
        if (open) html += '</div>';
        html += '<div class="isc-grp">';
        open = true;
        prevKey = key;
      }
      var op = state.iscOps[x.c[1]];
      var name = op ? op.name : '';
      var chips = [];
      // band: from its start op line through its end op line (or the end of the view)
      if (state.iscBands[name]) {
        band = state.iscBands[name];
        chips.push(band.text);
      }
      var banded = Boolean(band);
      if (band && name === band.end) band = null;
      if ((state.iscData.marks || {})[name]) chips.push(state.iscData.marks[name]);
      html +=
        '<div class="isc-ln' + (banded ? ' isc-band' : '') + '">' +
          '<span class="isc-tick mono">' + (first ? (x.lo === x.hi ? String(x.lo) : x.lo + '~' + x.hi) : '') + '</span>' +
          (frames
            ? '<span class="isc-frame mono">' + (first && x.seg === 0
                ? (x.lo === x.hi ? String(iscFrame(x.lo)) : iscFrame(x.lo) + '~' + iscFrame(x.hi)) : '') + '</span>'
            : '') +
          '<span class="isc-code">' +
            (tagged[x.c[0]] ? '<span class="isc-off mono">' + iscPos(x.c[0]) + '</span>' : '') +
            iscLineHtml(s, x.c, inView) +
          '</span>' +
          chips.map(function (t) { return '<span class="trg-mark trg-mark-note">' + esc(t) + '</span>'; }).join('') +
        '</div>';
    });
    if (open) html += '</div>';
    return (
      '<div class="detail-section">' +
        '<div class="detail-sec-title">명령</div>' +
        '<div class="trg-card isc-ticks">' +
          (frames ? '<div class="isc-head"><span class="isc-tick">틱</span><span class="isc-frame">프레임</span></div>' : '') +
          html +
        '</div>' +
      '</div>'
    );
  }

  function iscTop() {
    var st = state.isc.stack;
    return st.length ? st[st.length - 1] : null;
  }

  function iscScriptName(id) {
    var s = state.iscById.get(id);
    return s ? (s.name || String(s.id)) : String(id);
  }

  function iscScreenName(e) {
    if (!e) return '';
    if (e.k === 'script') return iscScriptName(e.s);
    if (e.k === 'anim') return iscAnimName(e.a);
    if (e.k === 'at') return iscPos(e.o);
    var op = state.iscOps[e.op];
    return op ? op.name : '';
  }

  function iscHeadSub(e) {
    if (e.k === 'script') return '<div class="trg-tag mono">iscript ' + e.s + '</div>';
    if (e.k === 'anim') return '<div class="trg-tag mono">iscript ' + e.s + ' · 동작 ' + e.a + '</div>';
    if (e.k === 'at') return '<div class="trg-tag mono">iscript ' + e.s + ' · ' + iscPos(e.o) + '</div>';
    var op = state.iscOps[e.op];
    var form = !op ? '' : op.letters.length ? trTagWord('인자') + ' ' + trSplit(iscArgForm(op)) : trSplit(iscArgForm(op));
    return '<div class="trg-tag mono">' + trTagWord('명령') + ' 0x' + iscHex2(e.op) + ' · ' + form + '</div>';
  }

  function iscScriptBody(s) {
    var rows = '';
    s.slots.forEach(function (p, a) {
      if (!p) return;
      rows +=
        '<button type="button" class="isc-row" data-isc-go="anim:' + s.id + ':' + a + '">' +
          '<span class="isc-row-name">' + esc(iscAnimName(a)) + '</span>' +
          '<span class="isc-row-meta mono">' + iscView(s, p).main + '줄</span>' +
        '</button>';
    });
    var html = rows
      ? '<div class="detail-section"><div class="detail-sec-title">동작</div><div class="trg-card">' + rows + '</div></div>'
      : '';
    var img = state.datTables.get('images');
    if (s.images.length) {
      html +=
        '<div class="detail-section">' +
          '<div class="detail-sec-title">쓰는 곳</div>' +
          '<div class="trg-card"><table class="trg-arg-table dat-dtable isc-imgs"><tbody>' +
            s.images.map(function (i) {
              return (
                '<tr><td class="trg-arg-name">images</td><td class="dat-val">' +
                  '<button type="button" class="trg-val-link dat-link" data-dat-go="images:' + i + '">' +
                    '<span class="dat-ln mono">' + i + '</span> ' + datNameHtml(datItemName(img, i)) +
                  '</button>' +
                '</td></tr>'
              );
            }).join('') +
          '</tbody></table></div>' +
        '</div>';
    }
    return html;
  }

  function iscOpBody(op, more) {
    var html = op.does.length
      ? '<div class="detail-section"><div class="detail-sec-title">동작</div><div class="trg-card">' +
          op.does.map(function (t) { return '<p class="trg-p">' + chkText(t) + '</p>'; }).join('') +
        '</div></div>'
      : '';
    var uses = iscUses().get(op.code) || [];
    if (!uses.length) return html;
    var shown = more ? uses : uses.slice(0, ISC_USE_PAGE);
    return html +
      '<div class="detail-section">' +
        '<div class="detail-sec-title">쓰는 스크립트 ' + uses.length.toLocaleString() + '</div>' +
        '<div class="trg-card">' +
          shown.map(function (u) {
            return (
              '<button type="button" class="isc-row" data-isc-go="anim:' + u[0] + ':' + u[1] + '">' +
                '<span class="isc-row-name">' + esc(iscScriptName(u[0])) + '</span>' +
                '<span class="isc-row-meta mono">' + u[0] + ' · ' + esc(iscAnimName(u[1])) + '</span>' +
              '</button>'
            );
          }).join('') +
        '</div>' +
        (shown.length < uses.length ? '<button type="button" class="compact-btn isc-more" data-isc-more>더 보기</button>' : '') +
      '</div>';
  }

  function iscBody(e, more) {
    if (e.k === 'script') {
      var s0 = state.iscById.get(e.s);
      return s0 ? iscScriptBody(s0) : '';
    }
    if (e.k === 'anim' || e.k === 'at') {
      var s1 = state.iscById.get(e.s);
      var start = e.k === 'anim' ? (s1 ? s1.slots[e.a] : 0) : e.o;
      var frames = e.k === 'anim' && ((state.iscData.frame || {}).anims || []).indexOf(e.a) !== -1;
      return s1 && start ? iscViewHtml(s1, start, frames) : '';
    }
    var op = state.iscOps[e.op];
    return op ? iscOpBody(op, more) : '';
  }

  function iscPanel() {
    var top = iscTop();
    if (!top) return '';
    var st = state.isc.stack;
    var prev = st.length > 1 ? iscScreenName(st[st.length - 2]) : '';
    var name = iscScreenName(top);
    return (
      '<aside class="trg-aside isc-aside" aria-label="' + esc(name) + '">' +
        DETAIL_RESIZER_HTML +
        secDetailHead({
          closeAttr: 'data-isc-close',
          backAttr: 'data-isc-back',
          backLabel: prev,
          pos: secItemPos('iscript')
        }) +
        '<div class="trg-aside-body detail-body">' +
          secDetailTitleBlock(name, iscHeadSub(top)) +
          iscBody(top, state.isc.more) +
        '</div>' +
      '</aside>'
    );
  }

  function iscRefreshPanel() {
    var refs = state.sectionPanes && state.sectionPanes.iscript;
    var split = refs ? refs.body.querySelector('.trg-split') : null;
    if (!split) return;
    var old = split.querySelector('.isc-aside');
    var html = state.isc.stack.length ? iscPanel() : '';
    if (old) old.remove();
    if (html) split.insertAdjacentHTML('beforeend', html);
    split.classList.toggle('has-detail', Boolean(html));
    syncSectionDetailOverlay();
    var first = state.isc.stack[0];
    var marks = split.querySelectorAll('tr[data-isc-script], tr[data-isc-opl]');
    for (var k = 0; k < marks.length; k++) {
      var on = first && ((first.k === 'script' && marks[k].getAttribute('data-isc-script') === String(first.s)) ||
        (first.k === 'op' && marks[k].getAttribute('data-isc-opl') === String(first.op)));
      marks[k].classList.toggle('selected', Boolean(on));
    }
    var aside = split.querySelector('.isc-aside .trg-aside-body');
    if (aside) aside.scrollTop = 0;
  }

  function iscRulesHtml() {
    var html = '';
    var rules = state.iscData.rules || [];
    for (var k = 0; k < rules.length; k++) {
      if (k === 0 || rules[k - 1][0] !== rules[k][0]) {
        if (k) html += '</div>';
        html += '<h3 class="trg-how-title">' + esc(rules[k][0]) + '</h3><div class="trg-card">';
      }
      html += '<p class="trg-p">' + chkText(rules[k][1]) + '</p>';
    }
    if (rules.length) html += '</div>';
    return '<div class="trg-layout"><div class="trg-how">' + html + '</div></div>';
  }

  function iscRender(list) {
    var compact = trgIsCompact();
    state.isc.compact = compact;
    if (state.isc.mode === 'rules') return iscRulesHtml();
    var first = state.isc.stack[0];
    var listHtml;
    if (state.isc.mode === 'ops') {
      // One block per op group (groups in the order they first appear, ops by number inside)
      var groups = [];
      var byTitle = {};
      list.forEach(function (o) {
        if (!byTitle[o.group]) {
          byTitle[o.group] = { title: o.group, items: [] };
          groups.push(byTitle[o.group]);
        }
        byTitle[o.group].items.push(o);
      });
      var orderedOps = [];
      groups.forEach(function (g) { orderedOps = orderedOps.concat(g.items); });
      state.sectionList.iscript = orderedOps;
      listHtml = compact
        ? (list.length
            ? groups.map(function (g) {
                return '<div class="chk-group-title">' + esc(g.title) + '</div><div class="trg-list isc-list">' + g.items.map(function (o) {
                  return (
                    '<button type="button" class="trg-item isc-item" data-isc-opl="' + o.code + '">' +
                      '<span class="trg-no mono">0x' + iscHex2(o.code) + '</span>' +
                      '<span class="trg-mid">' +
                        '<span class="trg-name">' + esc(o.name) + '</span>' +
                        (o.does[0] ? '<span class="trg-ko">' + esc(o.does[0]) + '</span>' : '') +
                        '<span class="trg-args mono">' + trSplit(iscArgForm(o)) + '</span>' +
                      '</span>' +
                    '</button>'
                  );
                }).join('') + '</div>';
              }).join('')
            : '<div class="empty-state">일치 없음</div>')
        : '<div class="section-table-wrap trg-table-wrap"><table class="sec-table trg-table chk-table isc-table">' +
            '<thead><tr><th>번호</th><th>이름</th><th>인자</th><th>동작</th></tr></thead><tbody>' +
            groups.map(function (g) {
              return '<tr class="chk-group-row"><td colspan="4">' + esc(g.title) + '</td></tr>' + g.items.map(function (o) {
                var sel = first && first.k === 'op' && first.op === o.code;
                return (
                  '<tr class="trg-tr' + (sel ? ' selected' : '') + '" data-isc-opl="' + o.code + '" tabindex="0">' +
                    '<td class="trg-no mono">0x' + iscHex2(o.code) + '</td>' +
                    '<td><span class="trg-name" title="' + esc(o.name) + '">' + esc(o.name) + '</span></td>' +
                    '<td class="isc-argc mono">' + trSplit(iscArgForm(o)) + '</td>' +
                    '<td class="trg-ko">' + esc(o.does[0] || '') + '</td>' +
                  '</tr>'
                );
              }).join('');
            }).join('') +
          '</tbody></table></div>' +
          (!list.length ? '<div class="empty-state">일치 없음</div>' : '');
    } else {
      listHtml = compact
        ? (list.length
            ? '<div class="trg-list isc-list">' + list.map(function (s) {
                return (
                  '<button type="button" class="trg-item isc-item" data-isc-script="' + s.id + '">' +
                    '<span class="trg-no mono">' + s.id + '</span>' +
                    '<span class="trg-mid">' +
                      '<span class="trg-name">' + esc(s.name) + '</span>' +
                      '<span class="trg-args mono">동작 ' + s.anims + ' · 이미지 ' + s.images.length + '</span>' +
                    '</span>' +
                  '</button>'
                );
              }).join('') + '</div>'
            : '<div class="empty-state">일치 없음</div>')
        : '<div class="section-table-wrap trg-table-wrap"><table class="sec-table trg-table dat-table isc-table">' +
            '<thead><tr><th>번호</th><th>이름</th><th class="dat-num">동작</th><th class="dat-num">이미지</th></tr></thead><tbody>' +
            list.map(function (s) {
              var sel = first && first.k === 'script' && first.s === s.id;
              return (
                '<tr class="trg-tr' + (sel ? ' selected' : '') + '" data-isc-script="' + s.id + '" tabindex="0">' +
                  '<td class="trg-no mono">' + s.id + '</td>' +
                  '<td><span class="trg-name" title="' + esc(s.name) + '">' + esc(s.name) + '</span></td>' +
                  '<td class="dat-num mono">' + s.anims + '</td>' +
                  '<td class="dat-num mono">' + s.images.length + '</td>' +
                '</tr>'
              );
            }).join('') +
          '</tbody></table></div>' +
          (!list.length ? '<div class="empty-state">일치 없음</div>' : '');
    }
    var panel = state.isc.stack.length ? iscPanel() : '';
    return '<div class="trg-split' + (panel ? ' has-detail' : '') + '"><div class="trg-main">' + listHtml + '</div>' + panel + '</div>';
  }

  // Clicks inside the Iscript pane; true when handled
  function iscHandleClick(e) {
    var modeBtn = e.target.closest('[data-isc-mode]');
    if (modeBtn) {
      secHandleSidePick('iscript', modeBtn.getAttribute('data-isc-mode'));
      return true;
    }
    if (e.target.closest('[data-isc-close]')) {
      closeSecDetail('iscript', true);
      return true;
    }
    if (e.target.closest('[data-isc-back]')) {
      panelStep('iscript');
      return true;
    }
    if (e.target.closest('[data-isc-more]')) {
      state.isc.more = true;
      panelDraw('iscript', e.target.closest('.trg-aside-body').scrollTop);
      return true;
    }
    var row = e.target.closest('[data-isc-script], [data-isc-opl]');
    if (row) {
      secOpenItem('iscript', [row.hasAttribute('data-isc-script')
        ? { k: 'script', s: parseInt(row.getAttribute('data-isc-script'), 10) }
        : { k: 'op', op: parseInt(row.getAttribute('data-isc-opl'), 10) }], true, row);
      return true;
    }
    return false;
  }

  // Sets without a unit read "role + set number" (e.g. 취소 229, ... · 공용 247): the number is secondary
  function fmtSetName(name, ownerType) {
    var m = (ownerType === 'card' || ownerType === 'shared') ? /^(.*\S) (\d{3})$/.exec(name || '') : null;
    if (!m) return esc(name);
    return esc(m[1]) + ' <span class="mono muted bs-set-no">' + esc(m[2]) + '</span>';
  }

  // "a · b" for a value pair where 0 is blank; a lone second value keeps its place as "· b"
  function fmtPair(a, b) {
    if (a && b) return a + ' · ' + b;
    if (a) return String(a);
    if (b) return '· ' + b;
    return '';
  }

  /* Button modal (0x515BE8 row detail): set / function lists -> one set's buttons -> one function's buttons.
     Screens stack inside the one common modal: '‹ …' steps back one screen, × closes the modal. */
  function bmFnButton(addr) {
    if (addr === null || addr === undefined) return '';
    var hex = fmtHex(addr);
    return '<button type="button" class="copy-inline" data-bm-fn="' + esc(hex) + '">' + esc(hex) + '</button>';
  }

  function bmScreenName(scr) {
    if (scr.kind === 'set') {
      var bs = state.buttonSetById.get(scr.id);
      return bs ? (bs.ownerShort || bs.id) : '';
    }
    if (scr.kind === 'fn') {
      var fn = state.fnByAddr.get(scr.addr);
      return fn ? fnLeadNames(fn) : '';
    }
    return state.btnModal && state.btnModal.tab === 'fns' ? '함수' : '묶음';
  }

  function bmSetRows(list) {
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var bs = list[i];
      html +=
        '<button type="button" class="bl-row" data-bm-set="' + esc(bs.id) + '">' +
          '<span class="bl-main" data-tr-sec="buttons">' + fmtSetName(bs.ownerShort || bs.owners[0] || '-', bs.ownerType) + '</span>' +
          '<span class="bl-side mono">' + bs.count + '</span>' +
          '<span class="bl-sub"><span class="mono bl-addr">' + esc(bs._hexStart) + '</span> · ' + esc(bs.icons || '-') + '</span>' +
        '</button>';
    }
    return html ? '<div class="bl-list">' + html + '</div>' : '<div class="u-modal-empty">일치 없음</div>';
  }

  function bmFnRows(list) {
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var fn = list[i];
      html +=
        '<button type="button" class="bl-row" data-bm-fn="' + esc(fn.hex) + '">' +
          '<span class="bl-main">' + esc(fnLeadNames(fn)) + '</span>' +
          '<span class="bl-side">' + esc(FN_USE_LABEL[fn.use]) + '</span>' +
          '<span class="bl-sub"><span class="mono bl-addr">' + esc(fn.hex) + '</span> · 버튼 ' + fn.count + '</span>' +
        '</button>';
    }
    return html ? '<div class="bl-list">' + html + '</div>' : '<div class="u-modal-empty">일치 없음</div>';
  }

  function bmListItems() {
    var m = state.btnModal;
    var pq = parseSearchQuery(m.query);
    if (m.tab === 'fns') {
      var fl = pq.type === 'empty' ? state.fnList : matchFunctionsQuery(pq);
      if (m.fnUse !== 'all') fl = fl.filter(function (fn) { return fn.use === m.fnUse; });
      return fl;
    }
    return pq.type === 'empty' ? state.buttonSets : matchButtonSetsQuery(pq);
  }

  function bmRenderList(tb, bd) {
    var m = state.btnModal;
    var items = bmListItems();
    bd.innerHTML = m.tab === 'fns' ? bmFnRows(items) : bmSetRows(items);
    var cnt = tb.querySelector('.u-modal-count');
    var filtered = m.query.trim() !== '' || (m.tab === 'fns' && m.fnUse !== 'all');
    if (cnt) cnt.textContent = filtered ? items.length.toLocaleString() + '건' : '';
  }

  function bmListToolbar() {
    var m = state.btnModal;
    var tabs = [['sets', '묶음', state.buttonSets.length], ['fns', '함수', state.fnList.length]];
    var seg = '';
    for (var i = 0; i < tabs.length; i++) {
      var on = m.tab === tabs[i][0];
      seg +=
        '<button type="button" class="segmented-btn' + (on ? ' active' : '') + '" data-bm-tab="' + tabs[i][0] + '" aria-pressed="' + on + '">' +
          tabs[i][1] + ' <span class="mono">' + tabs[i][2] + '</span>' +
        '</button>';
    }
    var useSeg = '';
    if (m.tab === 'fns') {
      var counts = { cond: 0, act: 0 };
      for (var f = 0; f < state.fnList.length; f++) counts[state.fnList[f].use]++;
      var uses = ['cond', 'act'];
      for (var u = 0; u < uses.length; u++) {
        var uon = m.fnUse === uses[u];
        useSeg +=
          '<button type="button" class="segmented-btn' + (uon ? ' active' : '') + '" data-bm-use="' + uses[u] + '" aria-pressed="' + uon + '">' +
            FN_USE_LABEL[uses[u]] + ' ' + counts[uses[u]] +
          '</button>';
      }
      useSeg = '<div class="segmented fn-use-seg" role="group" aria-label="쓰임">' + useSeg + '</div>';
    }
    return (
      '<div class="segmented bm-tabs" role="group" aria-label="목록">' + seg + '</div>' +
      '<input type="search" class="u-modal-search" id="u-bm-search" placeholder="검색" aria-label="검색"' +
        ' autocomplete="off" spellcheck="false" value="' + esc(m.query) + '">' +
      useSeg +
      '<span class="u-modal-count"></span>'
    );
  }

  // One set: PC table (위치 · 버튼 · 조건 함수 · 액션 함수 · 인자 · 문자열), two-line cards on narrow screens
  function bmSetBody(bs, hiIdx) {
    var trs = '';
    var cards = '';
    for (var i = 0; i < bs.buttons.length; i++) {
      var b = bs.buttons[i];
      var args = fmtPair(b.condVar, b.actVar);
      var strs = fmtPair(b.enaStr, b.reqStr);
      var hi = i === hiIdx;
      trs +=
        '<tr' + (hi ? ' class="u-row-active" data-bm-hi="1"' : '') + '>' +
          '<td class="mono">' + b.pos + '</td>' +
          '<td>' + esc(b.name) + '</td>' +
          '<td>' + bmFnButton(b.cond) + '</td>' +
          '<td>' + bmFnButton(b.act) + '</td>' +
          '<td class="mono">' + esc(args) + '</td>' +
          '<td class="mono">' + esc(strs) + '</td>' +
        '</tr>';
      cards +=
        '<div class="bt-card' + (hi ? ' u-row-active" data-bm-hi="1' : '') + '">' +
          '<div class="bt-card-head"><span class="mono muted">' + b.pos + '</span> <span class="bt-card-name">' + esc(b.name) + '</span></div>' +
          '<div class="bt-card-line">' +
            '<span class="bt-kv"><span class="muted">조건</span> ' + bmFnButton(b.cond) + '</span>' +
            '<span class="bt-kv"><span class="muted">액션</span> ' + bmFnButton(b.act) + '</span>' +
            (args ? '<span class="bt-kv"><span class="muted">인자</span> <span class="mono">' + esc(args) + '</span></span>' : '') +
            (strs ? '<span class="bt-kv"><span class="muted">문자열</span> <span class="mono">' + esc(strs) + '</span></span>' : '') +
          '</div>' +
        '</div>';
    }
    return (
      (bs.owners.length > 1 ? '<div class="bm-owners" data-tr-sec="buttons">' + bs.owners.map(function (o) { return '<span>' + esc(o) + '</span>'; }).join(', ') + '</div>' : '') +
      '<div class="bt-table-wrap">' +
        '<table class="u-table bt-table"><thead><tr>' +
          '<th>위치</th><th>버튼</th><th>조건 함수</th><th>액션 함수</th><th>인자</th><th>문자열</th>' +
        '</tr></thead><tbody>' + trs + '</tbody></table>' +
      '</div>' +
      '<div class="bt-cards">' + cards + '</div>'
    );
  }

  // One function: every button that uses it (set name · button name / set address); the code line is full-only
  function bmFnBody(fn) {
    var uses = state.fnUses.get(fn.addr) || [];
    var html = '';
    for (var i = 0; i < uses.length; i++) {
      var bs = uses[i].bs;
      html +=
        '<button type="button" class="bl-row" data-bm-set="' + esc(bs.id) + '" data-bm-btn="' + bs.buttons.indexOf(uses[i].btn) + '">' +
          '<span class="bl-main" data-tr-sec="buttons">' + fmtSetName(bs.ownerShort || bs.id, bs.ownerType) + '</span>' +
          '<span class="bl-side">' + esc(uses[i].btn.name) + '</span>' +
          '<span class="bl-sub"><span class="mono bl-addr">' + esc(bs._hexStart) + '</span></span>' +
        '</button>';
    }
    return (fn.code ? '<div class="fn-code">' + esc(fn.code) + '</div>' : '') + '<div class="bl-list">' + html + '</div>';
  }

  function bmRender(opener) {
    var m = state.btnModal;
    if (!m) return;
    var scr = m.stack[m.stack.length - 1];
    var prev = m.stack.length > 1 ? m.stack[m.stack.length - 2] : null;
    var opts = {
      size: 'lg',
      tall: true,
      opener: opener,
      back: prev ? bmScreenName(prev) : '',
      onBack: bmBack,
      onClose: function () { state.btnModal = null; }
    };
    if (scr.kind === 'set') {
      var bs = state.buttonSetById.get(scr.id);
      opts.title = bs.ownerShort || bs.id;
      opts.subtitle = bs._hexStart + ' · 버튼 ' + bs.buttons.length;
      opts.body = bmSetBody(bs, scr.btnIdx);
      opts.onMount = function (tb, bd) {
        var hiEl = bd.querySelector(isMobileLayout() ? '.bt-card[data-bm-hi]' : 'tr[data-bm-hi]');
        if (hiEl && hiEl.scrollIntoView) hiEl.scrollIntoView({ block: 'nearest' });
      };
    } else if (scr.kind === 'fn') {
      var fn = state.fnByAddr.get(scr.addr);
      opts.title = fnLeadNames(fn);
      opts.subtitle = fn.hex + ' · ' + FN_USE_LABEL[fn.use] + ' · 버튼 ' + fn.count;
      opts.body = bmFnBody(fn);
    } else {
      var sumRow = state.rowById.get(FN_KIND_ROW.button);
      var nButtons = 0;
      for (var i = 0; i < state.buttonSets.length; i++) nButtons += state.buttonSets[i].buttons.length;
      opts.title = sumRow ? sumRow.n.replace(/\s*\(.*\)$/, '') : '';
      opts.subtitle = (sumRow ? sumRow._hex : '') + ' · 묶음 ' + state.buttonSets.length + ' · 버튼 ' + nButtons;
      opts.toolbar = bmListToolbar();
      opts.onMount = function (tb, bd) {
        bmRenderList(tb, bd);
        if (m.listScroll) bd.scrollTop = m.listScroll;
        var inp = tb.querySelector('#u-bm-search');
        if (inp) {
          inp.addEventListener('input', function () {
            m.query = inp.value;
            bmRenderList(tb, bd);
            bd.scrollTop = 0;
          });
        }
      };
    }
    openModal(opts);
    els.commonModalTitle.setAttribute('data-tr-sec', 'buttons');  // a set's name (the screens before it in the back label)
    els.commonModalBack.setAttribute('data-tr-sec', 'buttons');
  }

  function bmPush(scr) {
    var m = state.btnModal;
    if (!m) return;
    if (m.stack[m.stack.length - 1].kind === 'list' && els.commonModalBody) m.listScroll = els.commonModalBody.scrollTop;
    m.stack.push(scr);
    bmRender();
  }

  function bmBack() {
    var m = state.btnModal;
    if (!m || m.stack.length < 2) return;
    m.stack.pop();
    bmRender();
  }

  // hit: a dictionary address search that lies inside a set opens straight on that set (its button marked)
  function openButtonsModal(opener, hit) {
    state.btnModal = { stack: [{ kind: 'list' }], tab: 'sets', query: '', fnUse: 'all', listScroll: 0 };
    if (hit) state.btnModal.stack.push({ kind: 'set', id: hit.bs.id, btnIdx: hit.btnIdx });
    bmRender(opener);
  }

  // 18 unit-info functions (0x5193A0 +0x04 / +0x08) as a lookup modal: address · use · units
  function openUnitInfoModal(opener) {
    function renderBody(bd, qStr) {
      var tokens = (qStr || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      var trs = '';
      var n = 0;
      for (var i = 0; i < state.unitInfoFns.length; i++) {
        var f = state.unitInfoFns[i];
        var hay = [f.hex, FN_USE_LABEL[f.use]].concat(f.units.map(function (u) { return u[1] || ('유닛 ' + u[0]); })).join('\n').toLowerCase();
        var ok = true;
        for (var t = 0; t < tokens.length; t++) {
          if (hay.indexOf(tokens[t].replace(/^0x/, '')) === -1) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        n++;
        trs +=
          '<tr>' +
            '<td><button type="button" class="copy-inline" data-copy="' + esc(f.hex) + '">' + esc(f.hex) + '</button></td>' +
            '<td class="fn-use-cell">' + esc(FN_USE_LABEL[f.use]) + '</td>' +
            '<td>' + esc(unitLeadNames(f.units)) + (f.code ? '<div class="fn-code">' + esc(f.code) + '</div>' : '') + '</td>' +
          '</tr>';
      }
      bd.innerHTML = n
        ? '<table class="u-table fn-ui-table"><thead><tr><th>주소</th><th>쓰임</th><th>유닛</th></tr></thead><tbody>' + trs + '</tbody></table>'
        : '<div class="u-modal-empty">일치 없음</div>';
    }

    openModal({
      title: '유닛 정보 함수',
      toolbar: '<input type="search" class="u-modal-search" id="u-fn-search" placeholder="검색" aria-label="검색">',
      body: '',
      size: 'md',
      opener: opener,
      onMount: function (tb, bd) {
        renderBody(bd, '');
        var fInp = tb.querySelector('#u-fn-search');
        if (fInp) {
          fInp.addEventListener('input', function () {
            renderBody(bd, fInp.value);
          });
        }
      }
    });
  }

  /* Table & Byte-Map Views */
  function renderActiveView() {
    var useByteMap = state.navType === 'struct' && state.viewMode === 'bytemap';
    els.bytemapSection.hidden = !useByteMap;
    els.tableSection.hidden = useByteMap;

    if (useByteMap) renderByteMap();
    else renderTableReset();
  }

  function renderStatusBanner() {
    var info = state.bannerInfo;
    if (!info) {
      els.statusBanner.hidden = true;
      els.statusBanner.innerHTML = '';
      return;
    }
    if (info.kind === 'outside') {
      els.statusBanner.innerHTML =
        '<span data-tr-tpl="현재 필터 밖에서 {n}건 일치">현재 필터 밖에서 <strong>' + info.count.toLocaleString() + '건</strong> 일치</span>' +
        '<button type="button" class="compact-btn" id="banner-clear-filters">필터 해제하고 보기</button>';
      els.statusBanner.hidden = false;
    } else if (info.kind === 'extra-cats') {
      els.statusBanner.innerHTML =
        '<span data-tr-tpl="가상·더미·미지원 항목 {n}건 추가 일치">가상·더미·미지원 항목 <strong>' + info.count.toLocaleString() + '건</strong> 추가 일치</span>' +
        '<button type="button" class="compact-btn" id="banner-show-all-cats">전체에서 보기</button>';
      els.statusBanner.hidden = false;
    }
  }

  function renderTableReset() {
    renderStatusBanner();

    els.tableBody.innerHTML = '';
    state.renderedCount = 0;

    if (state.filteredRows.length === 0) {
      var actions = [];
      if (getActiveFilterChips().length > 0) {
        actions.push('<button type="button" class="compact-btn" id="empty-clear-filters">필터 지우기</button>');
      }
      // v3.23: 전체에서 검색 only when a wider search finds something
      if (state.query.trim() && state.rows.some(function (r) { return applyQueryToRow(r, parseSearchQuery(state.query), null, false); })) {
        actions.push('<button type="button" class="compact-btn primary-btn" id="empty-search-all">전체에서 검색</button>');
      }
      els.tableEmpty.innerHTML =
        '<div>일치 없음</div>' +
        (actions.length ? '<div class="empty-state-actions">' + actions.join('') + '</div>' : '');
      els.tableEmpty.hidden = false;
      els.loadMoreBar.hidden = true;
      return;
    }

    els.tableEmpty.hidden = true;
    appendTableBatch();
  }

  function buildRowHtml(row) {
    var isCrashWrite = row.perm === 'RO!' || Boolean(row.probe && row.probe.cls === 'crash-write');
    var rowClasses = ['row-' + row.k];
    if (isCrashWrite) rowClasses.push('row-crash-write');
    if (row.warn && row.warn.type === 'bug') rowClasses.push('row-warn-bug');
    else if (row.warn && row.warn.type === 'align') rowClasses.push('row-warn-align');
    if (row.id === state.selectedId) rowClasses.push('selected');
    else if (row.id === state.focusedId) rowClasses.push('kbd-focus');

    var addrCell = '';
    if (state.navType === 'struct' && row._offset !== null) {
      addrCell = esc(fmtOffset(row._offset)) +
        (row._hex ? '<span class="addr-sub">' + esc(row._hex.slice(2)) + '</span>' : '');
    } else if (row._hex) {
      addrCell = esc(row._hex);
    } else if (row._offset !== null) {
      addrCell = esc(fmtOffset(row._offset));
    } else {
      addrCell = '<span class="muted">-</span>';
    }

    var primaryHtml = row._primary
      ? '<span class="name-primary" title="' + esc(row._primary) + '">' + esc(row._primary) + '</span>'
      : '<span class="name-primary name-empty">(' + esc(KIND_SHORT[row.k] || '이름 없음') + ')</span>';

    var secondaryHtml = row._secondary
      ? '<span class="name-secondary" title="' + esc(row._secondary) + '">' + esc(row._secondary) + '</span>'
      : '';

    var localHtml = row.l === 'local' ? renderLBadge('local') : '';
    var ptrHtml = renderPtrPill(row.ptr);
    var nonEngineHtml = (state.isFull && row.nonEngine) ? renderNonEnginePill(true) : '';
    var spanHtml = (state.isFull && row.probe && row.probe.span && state.storageOnly)
      ? '<span class="span-pill" title="중간·끝단 오프셋 전 구간 확인 통과">전 구간 확인</span>'
      : '';

    var akaMatched = state.akaMatchMap.get(row.id);
    var akaHtml = akaMatched
      ? '<span class="aka-pill" title="별칭 일치">별칭: ' + esc(akaMatched) + '</span>'
      : '';

    var hitText = state.hitMetaMap.get(row.id);
    var hitHtml = hitText ? '<span class="hit-pill">' + esc(hitText) + '</span>' : '';
    var warnHtml = (isCrashWrite && !row.warn)
      ? '<span class="warn-pill" title="쓰기 시 게임 크래시 발생 — 쓰기 금지">쓰기 금지</span>'
      : '';
    var rowWarnHtml = renderWarnPill(row.warn);

    var groupCell = '';
    if (row.k === 'named') {
      groupCell = esc(row.dat || row._groupName || row.g || '-');
    } else {
      groupCell = '<span class="kind-tag kind-tag-' + esc(row.k) + '">' + esc(KIND_SHORT[row.k] || row.k) + '</span>';
    }

    var mobileMetaPills = localHtml + nonEngineHtml + ptrHtml + spanHtml;

    return (
      '<tr class="' + rowClasses.join(' ') + '" data-row-id="' + esc(row.id) + '">' +
        '<td class="cell-addr">' + addrCell + '</td>' +
        '<td class="cell-size">' +
          '<span>' + esc(fmtSizeCompact(row)) + '</span>' +
          (mobileMetaPills ? '<span class="mobile-meta-pills">' + mobileMetaPills + '</span>' : '') +
        '</td>' +
        '<td class="cell-name"><div class="cell-name-inner">' +
          '<div class="name-line-main">' + hitHtml + warnHtml + rowWarnHtml + primaryHtml + '</div>' +
          secondaryHtml +
          '<div class="name-pills-desktop">' + localHtml + ptrHtml + nonEngineHtml + spanHtml + akaHtml + '</div>' +
        '</div></td>' +
        '<td class="cell-group">' + groupCell + '</td>' +
        '<td class="cell-perm">' + renderPermBadge(row.perm) + '</td>' +
        '<td class="cell-v">' + renderVBadge(row.v, true) + '</td>' +
      '</tr>'
    );
  }

  function appendTableBatch() {
    var total = state.filteredRows.length;
    if (state.renderedCount >= total) {
      els.loadMoreBar.hidden = true;
      return;
    }

    var nextEnd = Math.min(total, state.renderedCount + BATCH_SIZE);
    var chunks = [];
    for (var i = state.renderedCount; i < nextEnd; i++) {
      chunks.push(buildRowHtml(state.filteredRows[i]));
    }
    els.tableBody.insertAdjacentHTML('beforeend', chunks.join(''));
    state.renderedCount = nextEnd;

    if (state.renderedCount < total) {
      var remaining = total - state.renderedCount;
      els.loadMoreStatus.textContent = state.renderedCount.toLocaleString() + ' / ' + total.toLocaleString() + '건 표시';
      els.loadMoreBtn.textContent = '더 보기 (+' + Math.min(BATCH_SIZE, remaining).toLocaleString() + '건)';
      els.loadMoreBar.hidden = false;
    } else {
      els.loadMoreBar.hidden = true;
    }
  }

  function ensureRowRenderedAndScroll(rowId, blockMode) {
    if (!rowId) return;
    if (state.viewMode === 'table') {
      var idx = -1;
      for (var i = 0; i < state.filteredRows.length; i++) {
        if (state.filteredRows[i].id === rowId) { idx = i; break; }
      }
      if (idx !== -1) {
        while (idx >= state.renderedCount && state.renderedCount < state.filteredRows.length) {
          appendTableBatch();
        }
      }
    }
    var selector = state.viewMode === 'bytemap'
      ? ('.bm-cell[data-row-id="' + CSS.escape(rowId) + '"]')
      : ('tr[data-row-id="' + CSS.escape(rowId) + '"]');
    var targetEl = document.querySelector(selector);
    if (targetEl && targetEl.scrollIntoView) {
      targetEl.scrollIntoView({ block: blockMode || 'nearest' });
    }
  }

  function syncKeyboardFocusUI() {
    var prev = els.tableBody.querySelectorAll('tr.kbd-focus');
    for (var i = 0; i < prev.length; i++) prev[i].classList.remove('kbd-focus');
    if (!state.focusedId || state.focusedId === state.selectedId) return;
    var tr = els.tableBody.querySelector('tr[data-row-id="' + CSS.escape(state.focusedId) + '"]');
    if (tr) tr.classList.add('kbd-focus');
  }

  function moveKeyboardFocus(delta) {
    if (state.filteredRows.length === 0) return;
    if (!els.detailPanel.hidden && state.selectedId) {
      navigateDetail(delta);
      return;
    }
    var curIdx = -1;
    if (state.focusedId) {
      for (var i = 0; i < state.filteredRows.length; i++) {
        if (state.filteredRows[i].id === state.focusedId) { curIdx = i; break; }
      }
    }
    var nextIdx;
    if (curIdx === -1) {
      nextIdx = delta > 0 ? 0 : state.filteredRows.length - 1;
    } else {
      nextIdx = Math.max(0, Math.min(state.filteredRows.length - 1, curIdx + delta));
    }
    var target = state.filteredRows[nextIdx];
    state.focusedId = target.id;
    ensureRowRenderedAndScroll(target.id, 'nearest');
    syncKeyboardFocusUI();
  }

  /* Struct Byte-Map */
  function getByteMapCols() {
    if (isMobileLayout()) return 4;
    if (state.bmColsPref === 8 || state.bmColsPref === 16) return state.bmColsPref;
    var wsW = (els.workspace && els.workspace.clientWidth) ? els.workspace.clientWidth : window.innerWidth;
    return wsW < 1080 ? 8 : 16;
  }

  function renderByteMap() {
    var st = state.structMap.get(state.navId);
    if (!st) {
      els.bytemapSection.innerHTML = '';
      return;
    }

    var cols = getByteMapCols();
    state.lastBmCols = cols;
    var stride = st.stride || 0;
    var padHex = stride >= 0x10000 ? 5 : (stride >= 0x100 ? 3 : 2);

    var fields = [];
    var extraFields = [];
    for (var i = 0; i < state.filteredRows.length; i++) {
      var r = state.filteredRows[i];
      var off = r._offset;
      if (off === null && r._addr !== null && st._base !== null) off = r._addr - st._base;
      if (off === null || off < 0) continue;
      if (off >= stride || r.nativeOnly) {
        extraFields.push({ row: r, off: off });
        continue;
      }
      var sz = st.items === 1
        ? Math.max(1, r.tot || (r.s * Math.max(1, r.c || 1)) || 1)
        : Math.max(1, r.s || 1);
      fields.push({ row: r, start: off, end: Math.min(stride, off + sz), rawSize: sz });
    }

    fields.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      return (b.end - b.start) - (a.end - a.start);
    });

    var cleanFields = [];
    var occupiedUntil = 0;
    for (var f = 0; f < fields.length; f++) {
      if (fields[f].start < occupiedUntil) continue;
      cleanFields.push(fields[f]);
      occupiedUntil = fields[f].end;
    }

    if (cleanFields.length === 0) {
      els.bytemapSection.innerHTML =
        '<div class="empty-state"><div>표시할 구조체 필드 없음</div>' +
        '<div class="empty-state-actions"><button type="button" class="compact-btn" id="bm-clear-filters">필터 지우기</button></div></div>';
      return;
    }

    var colsToggleHtml = stride <= 512
      ? (
        '<div class="segmented bm-cols-toggle-wrap" role="group" aria-label="행당 바이트 수">' +
          '<button type="button" class="segmented-btn' + (cols === 8 ? ' active' : '') + '" data-bm-cols="8">8B</button>' +
          '<button type="button" class="segmented-btn' + (cols === 16 ? ' active' : '') + '" data-bm-cols="16">16B</button>' +
        '</div>'
      )
      : '';

    var toolbarHtml =
      '<div class="bytemap-toolbar">' +
        '<div class="bytemap-legend">' +
          '<span class="bm-leg-item"><i class="bm-leg-box bm-leg-rw"></i>RW</span>' +
          '<span class="bm-leg-item"><i class="bm-leg-box bm-leg-rwc"></i>RW*</span>' +
          '<span class="bm-leg-item"><i class="bm-leg-box bm-leg-ro"></i>RO</span>' +
          '<span class="bm-leg-item"><i class="bm-leg-box bm-leg-var"></i>VAR</span>' +
          '<span class="bm-leg-item"><i class="bm-leg-box bm-leg-dmy"></i>DMY</span>' +
          '<span class="bm-leg-item"><i class="bm-leg-box bm-leg-fix"></i>FIX</span>' +
          '<span class="bm-leg-item"><i class="bm-leg-box bm-leg-na"></i>N/A</span>' +
          '<span class="bm-leg-item"><i class="bm-leg-box bm-leg-bug"></i>RO!·SC:R 버그</span>' +
          '<span class="bm-leg-item"><i class="bm-leg-box bm-leg-align"></i>포인터 정렬</span>' +
        '</div>' +
        colsToggleHtml +
        ((state.query || '').trim() ? '<span class="bm-hits mono">' + cleanFields.length.toLocaleString() + '건</span>' : '') +
      '</div>';

    function applyBmPermClass(clsArr, rowObj) {
      if (rowObj.perm === 'RW') clsArr.push('bm-perm-rw');
      else if (rowObj.perm === 'RW*') clsArr.push('bm-perm-rwc');
      else if (rowObj.perm === 'RO' || rowObj.perm === 'RO!') clsArr.push('bm-perm-ro');
      else if (rowObj.perm === 'VAR') clsArr.push('bm-perm-var');
      else if (rowObj.perm === 'DMY') clsArr.push('bm-perm-dmy');
      else if (rowObj.perm === 'FIX') clsArr.push('bm-perm-fix');
    }

    if (stride > 512) {
      var blk = [toolbarHtml, '<div class="bm-block-list">'];
      var cur = 0;
      for (var bi = 0; bi < cleanFields.length; bi++) {
        var bf = cleanFields[bi];
        if (bf.start > cur) {
          blk.push(
            '<div class="bm-block-gap">' +
              '<span class="mono">' + esc(fmtOffset(cur, padHex)) + '..' + esc(fmtOffset(bf.start - 1, padHex)) + '</span>' +
              '<span>미등록/빈 구간 (' + (bf.start - cur).toLocaleString() + 'B)</span>' +
            '</div>'
          );
        }
        var br = bf.row;
        var bCls = ['bm-cell', 'bm-block-item', 'bm-k-' + br.k];
        applyBmPermClass(bCls, br);
        if ((br.warn && br.warn.type === 'bug') || br.perm === 'RO!') bCls.push('bm-warn-bug');
        else if (br.warn && br.warn.type === 'align') bCls.push('bm-warn-align');
        if (br.id === state.selectedId) bCls.push('selected');
        var bRange = fmtOffset(bf.start, padHex) + (bf.end - bf.start > 1 ? '..' + fmtOffset(bf.end - 1, padHex) : '');
        var bLabel = br.n || br.ko || '(' + (KIND_SHORT[br.k] || '이름 없음') + ')';
        var bSub = br.n && br.ko && br.n !== br.ko ? ' · ' + br.ko : '';
        blk.push(
          '<button type="button" class="' + bCls.join(' ') + '" data-row-id="' + esc(br.id) + '">' +
            '<span class="bm-block-range mono">' + esc(bRange) + '</span>' +
            '<span class="bm-block-size mono">' + esc(fmtSizeCompact(br)) + '</span>' +
            '<span class="bm-block-name">' + esc(bLabel) + '<span class="muted">' + esc(bSub) + '</span></span>' +
            '<span class="bm-block-rwv">' + renderPermBadge(br.perm) + (state.isFull ? (' ' + renderVBadge(br.v)) : '') + '</span>' +
          '</button>'
        );
        cur = bf.end;
      }
      if (cur < stride) {
        blk.push(
          '<div class="bm-block-gap">' +
            '<span class="mono">' + esc(fmtOffset(cur, padHex)) + '..' + esc(fmtOffset(stride - 1, padHex)) + '</span>' +
            '<span>미등록/빈 구간 (' + (stride - cur).toLocaleString() + 'B)</span>' +
          '</div>'
        );
      }
      blk.push('</div>');
      els.bytemapSection.innerHTML = blk.join('');
      return;
    }

    var totalRows = Math.ceil(stride / cols);
    var out = [toolbarHtml];
    out.push('<div class="bytemap-grid bm-cols-' + cols + (padHex >= 4 ? ' bm-wide-ruler' : '') + '">');
    out.push('<div class="bm-header"><div class="bm-ruler">오프셋</div>');
    for (var c = 0; c < cols; c++) {
      out.push('<div class="bm-col-head">+' + c.toString(16).toUpperCase() + '</div>');
    }
    out.push('</div>');

    var bmQuery = Boolean((state.query || '').trim());
    for (var rIdx = 0; rIdx < totalRows; rIdx++) {
      var rowStart = rIdx * cols;
      var rowEnd = Math.min(stride, rowStart + cols);
      // v3.23: while a query is on, a line without a matching field is not drawn
      if (bmQuery && !cleanFields.some(function (cf) { return cf.start < rowEnd && cf.end > rowStart; })) continue;
      out.push('<div class="bm-row">');
      out.push('<div class="bm-ruler">' + esc(fmtOffset(rowStart, padHex)) + '</div>');

      var cursor = rowStart;
      for (var fi = 0; fi < cleanFields.length; fi++) {
        var fld = cleanFields[fi];
        if (fld.end <= cursor) continue;
        if (fld.start >= rowEnd) break;

        if (fld.start > cursor) {
          var gapLen = fld.start - cursor;
          out.push(
            '<div class="bm-gap" style="grid-column:span ' + gapLen + '" title="빈 구간 ' +
            esc(fmtOffset(cursor, padHex)) + ' (' + gapLen + 'B)">' + (gapLen >= 2 ? gapLen + 'B' : '') + '</div>'
          );
          cursor = fld.start;
        }

        var segEnd = Math.min(rowEnd, fld.end);
        var segLen = segEnd - cursor;
        var isCont = cursor > fld.start;
        var row = fld.row;
        var isCrash = row.perm === 'RO!' || Boolean(row.probe && row.probe.cls === 'crash-write');
        var isBugWarn = Boolean((row.warn && (row.warn.type === 'bug' || row.warn.type === 'clobber')) || isCrash);
        var isAlignWarn = Boolean(row.warn && row.warn.type === 'align');

        var cls = ['bm-cell', 'bm-k-' + row.k];
        applyBmPermClass(cls, row);
        if (isBugWarn) cls.push('bm-warn-bug');
        else if (isAlignWarn) cls.push('bm-warn-align');
        if (segLen === 1 && cols === 16) cls.push('bm-span-1');
        if (row.id === state.selectedId) cls.push('selected');

        var label = row.ko || row.n || KIND_SHORT[row.k] || '';
        var tip = fmtOffset(fld.start, padHex) + ' · ' +
          (row.n || row.ko || KIND_SHORT[row.k]) +
          (row.n && row.ko && row.n !== row.ko ? ' (' + row.ko + ')' : '') +
          ' · ' + row.s + 'B · ' + row.perm +
          (state.isFull && row.v ? ' · V:' + row.v : '') +
          (row.warn ? (' — [' + warnLabel(row.warn) + '] ' + row.warn.msg) : '');

        var offText = isCont ? '↳' : fmtOffset(fld.start, 2);
        if (!isCont && row._nativeOffset !== null && row._nativeOffset !== fld.start && segLen >= 3) {
          offText += ' (실제 ' + fmtOffset(row._nativeOffset, 2) + ')';
        }
        var szText = isCont ? '' : (row.s + 'B');
        var warnMarkHtml = '';
        if (!isCont && isBugWarn) warnMarkHtml = '<span class="bm-warn-mark bm-warn-mark-bug" aria-label="버그 주의">!</span>';
        else if (!isCont && isAlignWarn) warnMarkHtml = '<span class="bm-warn-mark bm-warn-mark-align" aria-label="정렬 주의">!</span>';

        out.push(
          '<button type="button" class="' + cls.join(' ') + '" style="grid-column:span ' + segLen + '" ' +
          'data-row-id="' + esc(row.id) + '" title="' + esc(tip) + '">' +
            '<span class="bm-cell-top"><span>' + esc(offText) + '</span><span>' + warnMarkHtml + (warnMarkHtml ? '' : '<span class="bm-cell-sz">' + esc(szText) + '</span>') + '</span></span>' +
            '<span class="bm-cell-name">' + esc(label) + '</span>' +
          '</button>'
        );

        cursor = segEnd;
      }

      if (cursor < rowEnd) {
        var tailGap = rowEnd - cursor;
        out.push(
          '<div class="bm-gap" style="grid-column:span ' + tailGap + '" title="빈 구간 ' +
          esc(fmtOffset(cursor, padHex)) + ' (' + tailGap + 'B)">' + (tailGap >= 2 ? tailGap + 'B' : '') + '</div>'
        );
      }

      out.push('</div>');
    }

    out.push('</div>');

    if (extraFields.length > 0) {
      extraFields.sort(function (a, b) { return a.off - b.off; });
      out.push('<div class="bm-extra-section">');
      out.push('<div class="bm-extra-title">엔진 실제 추가 필드 (논리 ' + stride + 'B 범위 밖)</div>');
      out.push('<div class="bm-extra-list">');
      for (var ef = 0; ef < extraFields.length; ef++) {
        var er = extraFields[ef].row;
        var eCls = ['bm-cell', 'bm-k-' + er.k];
        applyBmPermClass(eCls, er);
        if (er.id === state.selectedId) eCls.push('selected');
        out.push(
          '<button type="button" class="' + eCls.join(' ') + '" data-row-id="' + esc(er.id) + '">' +
            '<span class="bm-cell-top"><span>' + esc(fmtOffset(extraFields[ef].off, padHex)) + '</span><span class="bm-cell-sz">' + esc(er.s + 'B') + '</span></span>' +
            '<span class="bm-cell-name">' + esc(er.ko || er.n || KIND_SHORT[er.k]) + '</span>' +
          '</button>'
        );
      }
      out.push('</div></div>');
    }

    els.bytemapSection.innerHTML = out.join('');
  }

  /* Detail Panel */
  function openDetail(rowId, pushHistory, opener) {
    var row = state.rowById.get(rowId);
    if (!row) return;

    var fromOther = state.section !== 'dict';
    if (fromOther) setSection('dict', { updateHash: false });
    var wasOpen = !els.detailPanel.hidden;
    state.selectedId = row.id;
    state.focusedId = row.id;
    renderDetailContent(row);
    els.detailPanel.hidden = false;
    // v3.23: a panel hidden while its content changed keeps the old scroll; every box up to the panel starts at the top
    for (var sc = els.detailBody; sc; sc = sc === els.detailPanel ? null : sc.parentElement) sc.scrollTop = 0;

    syncRowSelectionUI();
    updateDetailPosition();

    if (pushHistory !== false) {
      if (!wasOpen) {
        pushOverlayEntry('detail', opener || document.activeElement, row.id);
        var dTop = state.overlayStack[state.overlayStack.length - 1];
        if (fromOther && dTop && dTop.type === 'detail') dTop.fromOther = true;
      } else {
        replaceUrlHash(row.id);
      }
    }

    syncLayoutClasses();
  }

  function closeDetail(useHistory) {
    if (!state.selectedId && els.detailPanel.hidden) return;
    if (useHistory !== false) {
      requestCloseOverlay('detail');
    } else {
      closeOverlayDirect('detail', false);
    }
  }

  function syncRowSelectionUI() {
    var prevSel = document.querySelectorAll('.addr-table tbody tr.selected, .bm-cell.selected, .addr-table tbody tr.kbd-focus');
    for (var i = 0; i < prevSel.length; i++) {
      prevSel[i].classList.remove('selected', 'kbd-focus');
    }
    if (state.selectedId) {
      var curSel = document.querySelectorAll('[data-row-id="' + CSS.escape(state.selectedId) + '"]');
      for (var j = 0; j < curSel.length; j++) curSel[j].classList.add('selected');
    } else if (state.focusedId) {
      syncKeyboardFocusUI();
    }
  }

  function updateDetailPosition() {
    if (!state.selectedId) return;
    var idx = -1;
    for (var i = 0; i < state.filteredRows.length; i++) {
      if (state.filteredRows[i].id === state.selectedId) {
        idx = i;
        break;
      }
    }
    var posText = idx === -1 ? '' : ((idx + 1).toLocaleString() + ' / ' + state.filteredRows.length.toLocaleString());
    var prevDis = idx <= 0;
    var nextDis = idx === -1 || idx >= state.filteredRows.length - 1;

    els.detailPos.textContent = posText;
    els.detailPrev.disabled = prevDis;
    els.detailNext.disabled = nextDis;
    if (els.detailMPos) els.detailMPos.textContent = idx === -1 ? '' : ((idx + 1).toLocaleString() + '/' + state.filteredRows.length.toLocaleString());
    if (els.detailMPrev) els.detailMPrev.disabled = prevDis;
    if (els.detailMNext) els.detailMNext.disabled = nextDis;
  }

  function navigateDetail(delta) {
    if (!state.selectedId || state.filteredRows.length === 0) return;
    var idx = -1;
    for (var i = 0; i < state.filteredRows.length; i++) {
      if (state.filteredRows[i].id === state.selectedId) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return;
    var nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= state.filteredRows.length) return;

    var target = state.filteredRows[nextIdx];
    openDetail(target.id, true);
    ensureRowRenderedAndScroll(target.id, 'nearest');
  }

  function openDetailRelated(targetId) {
    var row = state.rowById.get(targetId);
    if (!row) return;
    var wasOpen = !els.detailPanel.hidden;
    openDetail(targetId, !wasOpen);
    if (wasOpen) {
      state.detailJumpCount++;
      try {
        history.pushState(
          { eudOverlay: 'detail', depth: state.overlayStack.length, jumpIndex: state.detailJumpCount },
          '',
          '#' + targetId
        );
      } catch (e) {
        window.location.hash = '#' + targetId;
      }
    }
    if (state.filteredRows.some(function (r) { return r.id === targetId; })) {
      ensureRowRenderedAndScroll(targetId, 'nearest');
    }
  }

  function renderInternalSourcesHtml(sources) {
    if (!Array.isArray(sources) || sources.length === 0) return '';
    var cards = [];
    for (var i = 0; i < sources.length; i++) {
      var s = sources[i];
      if (!s || typeof s !== 'object') continue;
      var badges = [];
      if (s.src_id) badges.push('<span class="src-badge src-badge-id">' + esc(s.src_id) + '</span>');
      if (s.src_kind) badges.push('<span class="src-badge">' + esc(s.src_kind) + '</span>');
      if (s.judg) badges.push('<span class="src-badge">' + esc(s.judg) + '</span>');
      if (s.verify) {
        var okCls = s.verify === '확인됨' ? ' src-badge-ok' : '';
        badges.push('<span class="src-badge' + okCls + '">' + esc(s.verify) + '</span>');
      }
      cards.push(
        '<div class="src-card">' +
          (badges.length ? '<div class="src-meta">' + badges.join('') + '</div>' : '') +
          (s.summary ? '<p class="src-summary">' + esc(s.summary) + '</p>' : '') +
          (s.quote ? '<blockquote class="src-quote">' + esc(s.quote) + '</blockquote>' : '') +
        '</div>'
      );
    }
    return '<div class="src-list">' + cards.join('') + '</div>';
  }

  // v3.23: a line may break after a middle dot glued to words (A·B), so a long English word is not cut in two; such a
  // text is translated as a whole (data-tr-whole), its break points making separate text pieces
  function wbrDots(t) {
    return esc(t).replace(/·(?=\S)/g, '·<wbr>');
  }

  function dotLi(t) {
    return /·\S/.test(t) ? '<li data-tr-whole="text" data-ko="' + esc(t) + '">' + wbrDots(t) + '</li>' : '<li>' + esc(t) + '</li>';
  }

  function renderBulletList(items, extraCls) {
    if (!Array.isArray(items) || items.length === 0) return '';
    var lis = '';
    for (var i = 0; i < items.length; i++) {
      if (items[i]) lis += dotLi(items[i]);
    }
    if (!lis) return '';
    return '<ul class="detail-bullets' + (extraCls ? (' ' + extraCls) : '') + '">' + lis + '</ul>';
  }

  function detailTitle(row) {
    return row._primary || '(' + (KIND_SHORT[row.k] || '이름 없음') + ')';
  }

  // The detail of a dictionary row as HTML, drawn in the detail panel and in the dictionary window (inWin: the window's
  // head shows the two name lines, so the content starts at the badges)
  function detailContentHtml(row, inWin) {
    var html = [];

    // 1. Title & top badges ([perm] first, no EUDDB tags in public)
    var topBadges = renderPermBadge(row.perm);
    if (row._cat === 'non-engine') {
      if (row.k === 'unknown') {
        topBadges += '<span class="kind-tag kind-tag-unknown">' + esc(KIND_LABEL.unknown) + '</span>';
      } else if (!state.isFull || !row.nonEngine) {
        topBadges += '<span class="kind-tag kind-tag-eud-internal">가상·더미</span>';
      }
    } else {
      topBadges += '<span class="kind-tag kind-tag-' + esc(row.k) + '">' + esc(KIND_LABEL[row.k] || row.k) + '</span>';
    }
    if (row.l === 'local') topBadges += renderLBadge(row.l);
    topBadges += renderWarnPill(row.warn);
    if (state.isFull) {
      if (row.v) topBadges += renderVBadge(row.v, false);
      topBadges += renderDiffPill(row.euddbSrc);
      if (row.nonEngine) topBadges += renderNonEnginePill(true);
      if (row.euddbType) topBadges += '<span class="kind-tag">EUDDB: ' + esc(row.euddbType) + '</span>';
    }
    if (row.nativeOnly) topBadges += '<span class="kind-tag">엔진 물리 전용</span>';

    html.push(
      '<div class="detail-title-block">' +
        (inWin ? '' : '<h2 class="detail-title">' + esc(detailTitle(row)) + '</h2>' +
          (row._secondary ? '<div class="detail-subtitle">' + esc(row._secondary) + '</div>' : '')) +
        '<div class="detail-badges-top">' + topBadges + '</div>' +
      '</div>'
    );

    // 2. KV Grid (plain text for Struct/DAT/Group — zero accidental screen jumps; includes 초기값)
    var kv = [];
    if (row._addr !== null) {
      var epdInfo = toEpd(row._addr);
      var epdDisplay = 'EPD ' + epdInfo.epd + (epdInfo.rem ? ' (+' + epdInfo.rem + 'B)' : '');
      kv.push(
        '<div class="kv-card">' +
          '<div class="kv-label">주소</div>' +
          '<div class="kv-val mono">' +
            '<button type="button" class="copy-inline" data-copy="' + esc(row._hex) + '" title="주소 복사">' + esc(row._hex) + '</button>' +
          '</div>' +
        '</div>'
      );
      kv.push(
        '<div class="kv-card">' +
          '<div class="kv-label">EPD</div>' +
          '<div class="kv-val mono">' +
            '<button type="button" class="copy-inline" data-copy="' + esc(String(epdInfo.epd)) + '" title="EPD 복사">' + esc(epdDisplay) + '</button>' +
          '</div>' +
        '</div>'
      );
    } else {
      kv.push(
        '<div class="kv-card kv-wide">' +
          '<div class="kv-label">주소</div>' +
          '<div class="kv-val muted">주소 없음</div>' +
        '</div>'
      );
    }

    var sizeStr = fmtSizeDetailed(row);
    var hasInit = Boolean(row.init);
    var pairSizeAndInit = Boolean(hasInit && sizeStr.length <= 18);
    var pairSizeAndGroup = Boolean(!hasInit && row.g && !row.sg && !row.dat && sizeStr.length <= 16);
    var pairInitAndGroup = Boolean(!pairSizeAndInit && hasInit && row.g && !row.dat && !row.sg);

    kv.push(
      '<div class="kv-card' + ((pairSizeAndInit || pairSizeAndGroup) ? '' : ' kv-wide') + '">' +
        '<div class="kv-label">' + ((pairSizeAndInit || pairSizeAndGroup) ? '크기' : '크기 · 배열 구조') + '</div>' +
        '<div class="kv-val mono">' + esc(sizeStr) + '</div>' +
      '</div>'
    );

    if (hasInit) {
      kv.push(
        '<div class="kv-card' + ((pairSizeAndInit || pairInitAndGroup) ? '' : ' kv-wide') + '">' +
          '<div class="kv-label">초기값</div>' +
          '<div class="kv-val mono">' +
            '<button type="button" class="copy-inline" data-copy="' + esc(row.init) + '">' + esc(row.init) + '</button>' +
          '</div>' +
        '</div>'
      );
    }

    if (row.sg) {
      var offStr = row._offset !== null ? ' ' + fmtOffset(row._offset) : '';
      var natDiff = (row._nativeOffset !== null && row._nativeOffset !== row._offset)
        ? ' <span class="muted">(엔진 실제 ' + esc(fmtOffset(row._nativeOffset)) + ')</span>'
        : '';
      var pairStructAndGroup = Boolean(row.g && !row.dat && !natDiff);
      kv.push(
        '<div class="kv-card' + (pairStructAndGroup ? '' : ' kv-wide') + '">' +
          '<div class="kv-label">구조체 · 오프셋</div>' +
          '<div class="kv-val mono">' +
            '<span>' + esc(row.sg + offStr) + natDiff + '</span>' +
          '</div>' +
        '</div>'
      );
      if (pairStructAndGroup) {
        kv.push(
          '<div class="kv-card">' +
            '<div class="kv-label">분류</div>' +
            '<div class="kv-val">' +
              '<span>' + esc(row._groupName || row.g) + '</span>' +
            '</div>' +
          '</div>'
        );
      }
    }

    if (row.dat) {
      var dMeta = state.datMap.get(row.dat);
      var pairDatAndGroup = Boolean(row.g);
      kv.push(
        '<div class="kv-card' + (pairDatAndGroup ? '' : ' kv-wide') + '">' +
          '<div class="kv-label">DAT 표</div>' +
          '<div class="kv-val">' +
            '<span><span class="mono">' + esc(row.dat) + '</span>' +
            (!pairDatAndGroup && dMeta && dMeta.ko ? ' <span class="muted">(' + esc(dMeta.ko) + ')</span>' : '') + '</span>' +
          '</div>' +
        '</div>'
      );
      if (pairDatAndGroup) {
        kv.push(
          '<div class="kv-card">' +
            '<div class="kv-label">분류</div>' +
            '<div class="kv-val">' +
              '<span>' + esc(row._groupName || row.g) + '</span>' +
            '</div>' +
          '</div>'
        );
      }
    }

    if (row.g && !row.dat && !(row.sg && !(row._nativeOffset !== null && row._nativeOffset !== row._offset))) {
      kv.push(
        '<div class="kv-card' + ((pairSizeAndGroup || pairInitAndGroup) ? '' : ' kv-wide') + '">' +
          '<div class="kv-label">분류</div>' +
          '<div class="kv-val">' +
            '<span>' + esc(row._groupName || row.g) + '</span>' +
          '</div>' +
        '</div>'
      );
    }

    html.push('<div class="detail-kv-grid">' + kv.join('') + '</div>');

    // 2a. High-visibility Warning Callout (bug / align)
    if (row.warn) {
      html.push(renderWarnCallout(row.warn));
    }

    // 2b. RW* Condition Guidance / CUnit Union Mapping Modal Button (no boilerplate callouts)
    var accTrim = (row.accessNote || '').trim();
    var noteTrim = (row.note || '').trim();
    var showAccessNote = Boolean(accTrim);
    if (showAccessNote && row.warn) {
      if (row.warn.msg && accTrim === row.warn.msg.trim()) {
        showAccessNote = false;
      }
    }

    if (row.unionGuard) {
      html.push(
        '<div class="union-action-row">' +
          '<button type="button" class="union-open-btn" data-open-union-modal="' + esc(row.id) + '">유닛 종류별 매핑표 보기</button>' +
        '</div>'
      );
    } else if (showAccessNote) {
      html.push('<div class="callout-box">' + esc(accTrim) + '</div>');
    }

    // 2c. Pointer Card (Preview Modal — zero screen exit!)
    if (row.ptr) {
      var ptr = row.ptr;
      var pKindLabel = PTR_KIND_LABEL[ptr.kind] || ptr.kind || '포인터';
      var targetHtml = '';
      if (ptr.target && state.structMap.has(ptr.target)) {
        targetHtml =
          '<button type="button" class="ptr-preview-btn" data-preview-struct="' + esc(ptr.target) + '">' +
            esc(ptr.target) + ' 구조체 미리보기' +
          '</button>';
      } else if (ptr.target) {
        targetHtml = '<span class="mono" style="font-weight:600">' + esc(ptr.target) + '</span>';
      }

      var ptrBody =
        '<div class="kv-val">' +
          '<span style="display:inline-flex;align-items:center;gap:6px;">' +
            renderPtrPill(ptr) +
            '<span>' + esc(pKindLabel) + '</span>' +
          '</span>' +
          targetHtml +
        '</div>';

      if (ptr.dyn) {
        ptrBody += '<div class="ptr-warn-box">실행마다 주소 변동 — 상수 주소 비교 금지</div>';
      }

      html.push(
        '<div class="detail-section">' +
          '<div class="detail-sec-title">포인터</div>' +
          '<div class="kv-card">' + ptrBody + '</div>' +
        '</div>'
      );
    }

    var hasDetail = Boolean(row.detail);
    var hasDetailTable = Boolean(hasDetail && row.detail.table && Array.isArray(row.detail.table.rows) && row.detail.table.rows.length > 0);
    var showNoteSection = !hasDetail && Boolean(noteTrim) && !(showAccessNote && accTrim === noteTrim);

    // 3a. Rich Detail Master Content (Public & Full Editions)
    if (hasDetail) {
      var det = row.detail;

      if (det.summary) {
        html.push(
          '<div class="detail-section">' +
            '<div class="detail-sec-title">요약</div>' +
            '<p class="detail-summary">' + esc(det.summary) + '</p>' +
          '</div>'
        );
      }

      var behHtml = renderBulletList(det.behavior);
      if (behHtml) {
        html.push(
          '<div class="detail-section">' +
            '<div class="detail-sec-title">동작</div>' +
            behHtml +
          '</div>'
        );
      }

      if (hasDetailTable) {
        var dt = det.table;
        var keyLbl = dt.keyLabel || 'Value';
        var dtRowsHtml = '';
        for (var dti = 0; dti < dt.rows.length; dti++) {
          var trArr = dt.rows[dti];
          if (!Array.isArray(trArr)) continue;
          dtRowsHtml +=
            '<tr>' +
              '<td class="dt-key mono">' + esc(trArr[0] !== undefined ? trArr[0] : '') + '</td>' +
              '<td class="dt-name">' + esc(trArr[1] !== undefined ? trArr[1] : '') + '</td>' +
              (/·\S/.test(String(trArr[2] || ''))
                ? '<td class="dt-desc" data-tr-whole="text" data-ko="' + esc(String(trArr[2])) + '">' + wbrDots(String(trArr[2])) + '</td>'
                : '<td class="dt-desc">' + esc(trArr[2] !== undefined ? trArr[2] : '') + '</td>') +
            '</tr>';
        }
        if (dtRowsHtml) {
          html.push(
            '<div class="detail-section">' +
              '<div class="detail-sec-title">' +
                '<span>' + (dt.kind === 'bits' ? '비트 · 플래그 표' : '값 표') + '</span>' +
                '<button type="button" class="sec-expand-btn" data-expand-table="' + esc(row.id) + '">⤢ 크게 보기</button>' +
              '</div>' +
              '<div class="detail-table-wrap">' +
                '<table class="detail-table">' +
                  '<thead><tr><th>' + esc(keyLbl) + '</th><th>이름</th><th>설명</th></tr></thead>' +
                  '<tbody>' + dtRowsHtml + '</tbody>' +
                '</table>' +
              '</div>' +
            '</div>'
          );
        }
      }

      var cavHtml = renderBulletList(det.caveats);
      if (cavHtml) {
        html.push(
          '<div class="detail-section">' +
            '<div class="detail-caveats">' +
              '<div class="detail-caveats-title">주의</div>' +
              cavHtml +
            '</div>' +
          '</div>'
        );
      }

      var usesHtml = renderBulletList(det.uses, 'detail-uses');
      if (usesHtml) {
        html.push(
          '<div class="detail-section">' +
            '<div class="detail-sec-title">실전 활용</div>' +
            usesHtml +
          '</div>'
        );
      }

      if (Array.isArray(det.related) && det.related.length > 0) {
        var relItems = [];
        for (var ri = 0; ri < det.related.length; ri++) {
          var pair = det.related[ri];
          if (!Array.isArray(pair) || !pair[0]) continue;
          var tid = String(pair[0]);
          var tDesc = pair[1] ? String(pair[1]) : '';
          var tRow = state.rowById.get(tid);
          if (!tRow) continue;
          var tAddr = tRow._hex || (tRow._offset !== null ? fmtOffset(tRow._offset) : tid);
          if (tRow.sg && tRow._offset !== null) tAddr = tRow.sg + fmtOffset(tRow._offset);
          var tName = tRow._primary || ('(' + (KIND_SHORT[tRow.k] || tid) + ')');
          relItems.push(
            '<button type="button" class="related-item" data-open-related="' + esc(tid) + '">' +
              '<div class="related-head">' +
                '<span class="related-addr mono">' + esc(tAddr) + '</span>' +
                '<span class="related-name">' + esc(tName) + '</span>' +
                (tRow._secondary ? '<span class="related-ko">' + esc(tRow._secondary) + '</span>' : '') +
              '</div>' +
              (tDesc ? '<div class="related-desc">' + esc(tDesc) + '</div>' : '') +
            '</button>'
          );
        }
        if (relItems.length > 0) {
          html.push(
            '<div class="detail-section">' +
              '<div class="detail-sec-title">연관 주소 (' + relItems.length + ')</div>' +
              '<div class="related-list">' + relItems.join('') + '</div>' +
            '</div>'
          );
        }
      }
    }

    // 3b. Live SC:R Test Results (Full edition only)
    if (state.isFull && row.probe) {
      var pr = row.probe;
      var pm = probeMetaFor(pr, row.perm) || { label: pr.cls || '실기 테스트', cls: 'probe-ro' };
      var cardMod = pr.cls === 'crash-write' ? ' probe-card-danger' : (pr.cls === 'quirk-clear' ? ' probe-card-quirk' : '');
      var prHtml = '<div class="probe-verdict-row">' +
        '<span class="probe-badge ' + esc(pm.cls) + '">' + esc(pm.label) + '</span>' +
        (pr.span ? '<span class="probe-badge probe-span">전 구간 확인</span>' : '') +
        (pr.dyn ? '<span class="probe-badge probe-dyn">관측 중 값 변동</span>' : '') +
      '</div>';

      if (pr.init) {
        prHtml +=
          '<div class="probe-init-row">' +
            '<span class="muted">초기값</span>' +
            '<span class="mono">' +
              '<button type="button" class="copy-inline" data-copy="' + esc(pr.init) + '"><strong>' + esc(pr.init) + '</strong></button>' +
            '</span>' +
          '</div>';
      }
      if (pr.note) {
        prHtml += '<p class="probe-note">' + esc(pr.note) + '</p>';
      }

      html.push(
        '<div class="detail-section">' +
          '<div class="detail-sec-title">SC:R 실기 테스트 결과</div>' +
          '<div class="probe-card' + cardMod + '">' + prHtml + '</div>' +
        '</div>'
      );
    }

    // 4. The button modal (sets · functions) and the unit-info function modal open from their row details
    if (row.id === FN_KIND_ROW.button) {
      if (state.buttonSets.length > 0) {
        html.push(
          '<div class="detail-section detail-actions">' +
            '<button type="button" class="compact-btn" id="detail-open-btnsets">버튼셋 ' + state.buttonSets.length + '</button>' +
          '</div>'
        );
      }
    }

    if (row.a === '581d76' || row.a === '581dd6' || row.a === '58f442') {
      html.push('<div class="detail-section detail-actions">' + clrLink('eud:0x' + row.a.toUpperCase(), 'compact-btn') + '</div>');
    }
    if (row.a === '596a18') {  // v3.25: the key table window, where the player color rows have theirs
      html.push('<div class="detail-section detail-actions">' + keysLink('eud:0x596A18', 'compact-btn') + '</div>');
    }
    // v3.24: the DAT column at this address; the two order ID fields open the orders.dat list
    var datTo = row.dat ? datColLinks().toCol.get(row.id) : null;
    if (datTo) {
      var datT = state.datTables.get(datTo.t);
      var datC = datT && datTo.col ? datT._col[datTo.col] : null;
      var datAttr = datColCanModal(datT, datC) ? 'data-open-dat-col' : 'data-goto-dat';
      html.push('<div class="detail-section detail-actions"><button type="button" class="compact-btn" ' + datAttr + '="' + esc(datTo.t + ':' + datTo.col) + '">DAT에서 보기</button></div>');
    }
    if (row.sg === 'CUnit' && (row._offset === 0x4D || row._offset === 0xA6)) {
      html.push('<div class="detail-section detail-actions">' + xsecLink({ sec: 'dat', table: 'orders', dat: [] }, 'compact-btn', 'orders.dat 오더 목록 ›') + '</div>');
    }
    if (row.a && topicLinks('eud:0x' + row.a.toUpperCase())) {
      html.push('<div class="detail-section detail-actions">' + topicLinks('eud:0x' + row.a.toUpperCase()) + '</div>');
    }
    // v3.37: the Engine documents that speak of this address
    if (engLinks(row.id)) html.push('<div class="detail-section detail-actions"><div class="topic-links">' + engLinks(row.id) + '</div></div>');
    if (row.id === FN_KIND_ROW.unitinfo && state.unitInfoFns.length > 0) {
      html.push(
        '<div class="detail-section detail-actions">' +
          '<button type="button" class="compact-btn" data-open-uinfo-modal="1">유닛 정보 함수 ' + state.unitInfoFns.length + '</button>' +
        '</div>'
      );
    }

    // 5. Union aliases
    if (row.aka.length > 0) {
      var akaItems = '';
      for (var ai = 0; ai < row.aka.length; ai++) akaItems += '<li class="aka-item">' + esc(row.aka[ai]) + '</li>';
      html.push(
        '<div class="detail-section">' +
          '<div class="detail-sec-title">공용체 · 별칭 (' + row.aka.length + ')</div>' +
          '<ul class="aka-list">' + akaItems + '</ul>' +
        '</div>'
      );
    }

    // 6. Concise Human-Readable Note (deduplicated against accessNote & detail)
    if (showNoteSection) {
      html.push(
        '<div class="detail-section">' +
          '<div class="detail-sec-title">설명</div>' +
          '<p class="note-text">' + esc(noteTrim) + '</p>' +
        '</div>'
      );
    }

    // 7. Structured values table (only when detail.table is absent)
    if (!hasDetailTable && row.vals.length > 0) {
      var valRows = '';
      for (var vi = 0; vi < row.vals.length; vi++) {
        var entry = row.vals[vi];
        var vKey = '';
        var vDesc = '';
        if (Array.isArray(entry)) {
          vKey = entry[0] !== undefined ? String(entry[0]) : '';
          vDesc = entry[1] !== undefined ? String(entry[1]) : '';
        } else if (entry && typeof entry === 'object') {
          vKey = entry.value !== undefined ? String(entry.value) : (entry.val !== undefined ? String(entry.val) : '');
          vDesc = entry.desc || entry.label || entry.meaning || '';
        }
        valRows += '<tr><td>' + esc(vKey) + '</td><td>' + esc(vDesc) + '</td></tr>';
      }
      html.push(
        '<div class="detail-section">' +
          '<div class="detail-sec-title">값 목록</div>' +
          '<table class="vals-table"><thead><tr><th>값</th><th>의미</th></tr></thead><tbody>' + valRows + '</tbody></table>' +
        '</div>'
      );
    }

    // 8. Legacy EUDDB info (only when row.detail is absent)
    if (!hasDetail && row.info) {
      html.push(
        '<div class="detail-section">' +
          '<div class="detail-sec-title">' +
            '<span>EUDDB 원문 설명</span>' +
            (state.isFull && row.euddbType ? '<span class="muted">' + esc(row.euddbType) + '</span>' : '') +
          '</div>' +
          '<pre class="info-pre">' + esc(row.info) + '</pre>' +
        '</div>'
      );
    }

    // 9. Full-Edition-Only Collapsible Engine Analysis & Internal Sections
    if (state.isFull && row.tech) {
      html.push(
        '<div class="detail-section">' +
          '<details class="tech-details">' +
            '<summary class="tech-summary">엔진 분석 근거 (고급)</summary>' +
            '<p class="tech-text">' + esc(row.tech) + '</p>' +
          '</details>' +
        '</div>'
      );
    }

    if (state.isFull && (row.lsv || row.ln || row.lp)) {
      var lsv = row.lsv;
      var lsvVerdict = (lsv && lsv.verdict) ? lsv.verdict : (row.lp ? 'part' : 'local');
      var lsvLine = lsv ? ('로컬 조사: ' + (lsv.verdict || '') + (lsv.who ? ' · ' + lsv.who : '')) : '';
      html.push(
        '<div class="detail-section">' +
          '<details class="internal-details">' +
            '<summary class="internal-summary">로컬 조사 <span class="internal-cnt mono">(' + esc(lsvVerdict) + ')</span></summary>' +
            '<div class="internal-body"><div class="unv-item">' +
              (row.lp ? '<div class="unv-meta"><span class="unv-vtype">일부만 로컬(배지 없음)</span></div>' : '') +
              (row.ln ? '<div class="unv-q">' + esc(row.ln) + '</div>' : '') +
              (lsvLine ? '<div class="unv-q">' + esc(lsvLine) + '</div>' : '') +
              (lsv && lsv.note ? '<div class="unv-a">' + esc(lsv.note) + '</div>' : '') +
              (lsv && lsv.evidence ? '<div class="unv-srcs mono">' + esc(lsv.evidence) + '</div>' : '') +
            '</div></div>' +
          '</details>' +
        '</div>'
      );
    }

    if (state.isFull && row.internal) {
      var intl = row.internal;

      if (Array.isArray(intl.scr_notes) && intl.scr_notes.length > 0) {
        var scrNotesHtml = renderBulletList(intl.scr_notes);
        if (scrNotesHtml) {
          html.push(
            '<div class="detail-section">' +
              '<details class="internal-details">' +
                '<summary class="internal-summary">SC:R 확인 동작 (특수) <span class="internal-cnt mono">(' + intl.scr_notes.length + '건)</span></summary>' +
                '<div class="internal-body">' + scrNotesHtml + '</div>' +
              '</details>' +
            '</div>'
          );
        }
      }

      // v3.20 engine answers (internal.answered): question, answer, a tag from klass / state, the fix when there is one
      if (Array.isArray(intl.answered) && intl.answered.length > 0) {
        var ansCards = intl.answered.map(function (a) {
          var tag = a.state === 'na' ? '해당 없음' : a.klass === '코드' ? '코드' : a.klass === '실기' ? '실기' : '코드 · 실기';
          var ids = Array.isArray(a.src_ids) ? a.src_ids.filter(Boolean).join(', ') : '';
          return '<div class="unv-item">' +
            '<div class="unv-meta"><span class="unv-vtype">' + esc(tag) + '</span>' +
              (ids ? '<span class="unv-srcs mono">' + esc(ids) + '</span>' : '') + '</div>' +
            '<div class="unv-q">' + esc(a.q) + '</div>' +
            '<div class="unv-a">' + esc(a.answer) + '</div>' +
            (a.fix ? '<div class="unv-a">고친 점: ' + esc(a.fix) + '</div>' : '') +
          '</div>';
        });
        html.push(
          '<div class="detail-section">' +
            '<details class="internal-details">' +
              '<summary class="internal-summary">엔진 답 <span class="internal-cnt mono">(' + ansCards.length + '건)</span></summary>' +
              '<div class="internal-body"><div class="unv-list">' + ansCards.join('') + '</div></div>' +
            '</details>' +
          '</div>'
        );
      }

      if (Array.isArray(intl.unverified) && intl.unverified.length > 0) {
        var unvCards = [];
        for (var ui = 0; ui < intl.unverified.length; ui++) {
          var u = intl.unverified[ui];
          if (!u || typeof u !== 'object') continue;
          var srcIds = Array.isArray(u.src_ids) ? u.src_ids.filter(Boolean).join(', ') : '';
          unvCards.push(
            '<div class="unv-item">' +
              '<div class="unv-meta">' +
                (u.vtype ? '<span class="unv-vtype">' + esc(u.vtype) + '</span>' : '') +
                (srcIds ? '<span class="unv-srcs mono">' + esc(srcIds) + '</span>' : '') +
              '</div>' +
              (u.q ? '<div class="unv-q">' + esc(u.q) + '</div>' : '') +
              (u.how ? '<div class="unv-a">잴 것: ' + esc(u.how) + '</div>' : '') +
            '</div>'
          );
        }
        if (unvCards.length > 0) {
          html.push(
            '<div class="detail-section">' +
              '<details class="internal-details">' +
                '<summary class="internal-summary">실측 대기 <span class="internal-cnt mono">(' + unvCards.length + '건)</span></summary>' +
                '<div class="internal-body"><div class="unv-list">' + unvCards.join('') + '</div></div>' +
              '</details>' +
            '</div>'
          );
        }
      }

      if (Array.isArray(intl.sources) && intl.sources.length > 0) {
        html.push(
          '<div class="detail-section">' +
            '<details class="internal-details" data-lazy-sources="' + esc(row.id) + '">' +
              '<summary class="internal-summary">' +
                '<span class="internal-summary-row">' +
                  '<span>근거 출처 <span class="internal-cnt mono">(' + intl.sources.length.toLocaleString() + '건)</span></span>' +
                  '<button type="button" class="sec-expand-btn" data-expand-sources="' + esc(row.id) + '">⤢ 크게 보기</button>' +
                '</span>' +
              '</summary>' +
              '<div class="internal-body internal-sources-body"></div>' +
            '</details>' +
          '</div>'
        );
      }
    }

    // 10. Compact metadata footer (Full edition only)
    if (state.isFull && (row.scrlang || row.maps > 0)) {
      var metaParts = [];
      if (row.scrlang) {
        metaParts.push(
          '<span>scrlang: <button type="button" class="copy-inline" data-copy="' + esc(row.scrlang) + '" title="심볼 복사">' + esc(row.scrlang) + '</button></span>'
        );
      }
      if (row.maps > 0) {
        metaParts.push('<span class="mono">실제 맵 ' + row.maps.toLocaleString() + '개 사용</span>');
      }
      html.push('<div class="detail-footer-meta">' + metaParts.join('') + '</div>');
    }

    return html.join('');
  }

  function renderDetailContent(row) {
    els.detailBody.innerHTML = detailContentHtml(row, false);
    els.detailBody.scrollTop = 0;
  }

  // Clicks on a row's detail content, in the detail panel or in the dictionary window; true when handled. From the panel
  // each opens as before; inside the window it is the window's next step (a related row: the window's next row)
  function detailContentClick(e) {
    var unionBtn = e.target.closest('[data-open-union-modal]');
    if (unionBtn) {
      var uRow = state.rowById.get(unionBtn.getAttribute('data-open-union-modal'));
      dwinGo('union', function () { openUnionModal(uRow, unionBtn); });
      return true;
    }
    var prevStBtn = e.target.closest('[data-preview-struct]');
    if (prevStBtn) {
      var stId = prevStBtn.getAttribute('data-preview-struct');
      dwinGo('struct:' + stId, function () { openStructPreviewModal(stId, prevStBtn); });
      return true;
    }
    var expTblBtn = e.target.closest('[data-expand-table]');
    if (expTblBtn) {
      var tRow = state.rowById.get(expTblBtn.getAttribute('data-expand-table'));
      if (tRow) dwinGo('table:' + tRow.id, function () { openTableExpandModal(tRow, expTblBtn); });
      return true;
    }
    var expSrcBtn = e.target.closest('[data-expand-sources]');
    if (expSrcBtn) {
      e.preventDefault();
      e.stopPropagation();
      var sRow = state.rowById.get(expSrcBtn.getAttribute('data-expand-sources'));
      if (sRow) dwinGo('sources:' + sRow.id, function () { openSourcesExpandModal(sRow, expSrcBtn); });
      return true;
    }
    var relBtn = e.target.closest('[data-open-related]');
    if (relBtn) {
      if (state.dwin) openDictModal(relBtn.getAttribute('data-open-related'), relBtn);
      else openDetailRelated(relBtn.getAttribute('data-open-related'));
      return true;
    }
    var uinfoBtn = e.target.closest('[data-open-uinfo-modal]');
    if (uinfoBtn) {
      dwinGo('uinfo', function () { openUnitInfoModal(uinfoBtn); });
      return true;
    }
    if (e.target.id === 'detail-open-btnsets') {
      // A dictionary address search inside a set opens the modal straight on that set
      // (the row's own address 0x515BE8 means the row itself: the modal opens on the lists)
      var spq = state.parsedQuery;
      var sumRow = state.rowById.get(FN_KIND_ROW.button);
      var setHit = spq && spq.type === 'address' && !(sumRow && spq.addr === sumRow._addr) ? matchButtonSetAddress(spq.addr) : null;
      var setsBtn = e.target;
      dwinGo('buttons', function () { openButtonsModal(setsBtn, setHit); });
      return true;
    }
    return false;
  }

  // Lazy render large internal.sources lists only on first expand (the detail panel and the dictionary window)
  function lazySourcesToggle(e) {
    var det = e.target;
    if (!det || det.tagName !== 'DETAILS' || !det.open) return;
    var rid = det.getAttribute('data-lazy-sources');
    if (!rid || det.getAttribute('data-rendered') === '1') return;
    var row = state.rowById.get(rid);
    var body = det.querySelector('.internal-sources-body');
    if (row && row.internal && body) {
      body.innerHTML = renderInternalSourcesHtml(row.internal.sources);
      det.setAttribute('data-rendered', '1');
    }
  }

  /* Universal Lookup Modal (#common-modal) */
  function openModal(opts) {
    if (!els.commonModal || !els.commonModalDialog) return;
    var o = opts || {};
    els.commonModalDialog.classList.remove('u-modal-md', 'u-modal-lg', 'u-modal-xl', 'u-modal-tall', 'topic-modal', 'dl-modal', 'gs-modal', 'keys-modal');
    els.commonModalDialog.classList.remove('dat-col-modal');
    els.commonModalDialog.classList.remove('dict-win', 'item-win', 'cols-modal');
    els.commonModalDialog.removeAttribute('data-tr-sec');
    els.commonModalTitle.removeAttribute('data-tr-sec');
    els.commonModalBack.removeAttribute('data-tr-sec');
    if (o.size === 'md' || o.size === 'lg' || o.size === 'xl') {
      els.commonModalDialog.classList.add('u-modal-' + o.size);
    } else {
      els.commonModalDialog.classList.add('u-modal-lg');
    }
    // tall: fixed height so screens stepped inside one modal do not jump in size
    if (o.tall) els.commonModalDialog.classList.add('u-modal-tall');

    // v3.29 the window's line: a new screen joins it as a step (the screen it leaves keeps its title for the back line and
    // the place it was read to); a screen without a back line of its own gets the line's
    var w = state.dwin;
    var back = o.back;
    var onBack = o.onBack;
    var lineStep = false;
    if (w) {
      if (w.next) {
        if (w.line.length) {
          w.line[w.line.length - 1].title = els.commonModalTitle.textContent;
          w.line[w.line.length - 1].y = els.commonModalBody.scrollTop;
          lineStep = true;
        }
        w.next.from = o.from;
        w.line.push(w.next);
        w.next = null;
      }
      if (!back && w.line.length > 1) {
        var last = w.line[w.line.length - 2];
        back = (last.from && last.title === o.title ? last.from + ' · ' : '') + last.title;  // Marine of images, of Iscript
        onBack = dwinBack;
      }
    }

    // Optional one-step back line above the title ('‹ 묶음'); onBack runs on click
    if (els.commonModalBack) {
      els.commonModalBack.textContent = back ? '‹ ' + back : '';
      els.commonModalBack.hidden = !back;
    }
    state.commonModalOnBack = (back && typeof onBack === 'function') ? onBack : null;
    if (!state.modalSteps) state.modalSteps = [];
    if (state.commonModalOnBack && !els.commonModal.hidden && !state.modalBackNav && (!w || o.back || lineStep)) {
      state.modalSteps.push(state.commonModalOnBack);
      try { history.pushState({ eudOverlay: 'common', depth: state.overlayStack.length, modalStep: state.modalSteps.length }, '', window.location.href); } catch (e) {}
    }
    els.commonModalTitle.textContent = o.title || '';
    els.commonModalBadge.innerHTML = o.badge || '';
    els.commonModalMeta.textContent = o.meta || '';
    if (o.subtitleHtml) {
      els.commonModalSubtitle.innerHTML = o.subtitleHtml;
      els.commonModalSubtitle.hidden = false;
    } else if (o.subtitle) {
      els.commonModalSubtitle.textContent = o.subtitle;
      els.commonModalSubtitle.hidden = false;
    } else {
      els.commonModalSubtitle.textContent = '';
      els.commonModalSubtitle.hidden = true;
    }

    if (o.toolbar) {
      els.commonModalToolbar.innerHTML = o.toolbar;
      els.commonModalToolbar.hidden = false;
    } else {
      els.commonModalToolbar.innerHTML = '';
      els.commonModalToolbar.hidden = true;
    }

    els.commonModalBody.innerHTML = o.body || '';
    els.commonModalBody.scrollTop = 0;

    if (o.footer) {
      els.commonModalFooter.innerHTML = o.footer;
      els.commonModalFooter.hidden = false;
    } else {
      els.commonModalFooter.innerHTML = '';
      els.commonModalFooter.hidden = true;
    }

    state.commonModalOnClose = typeof o.onClose === 'function' ? o.onClose : null;
    els.commonModal.hidden = false;
    pushOverlayEntry('common', o.opener || document.activeElement, null);
    syncLayoutClasses();
    if (typeof o.onMount === 'function') {
      o.onMount(els.commonModalToolbar, els.commonModalBody);
    }
    attachSearchClear(els.commonModalToolbar);
    attachSearchClear(els.commonModalBody);
    var searchInput = els.commonModalToolbar.querySelector('input[type="search"]');
    if (searchInput && !isMobileLayout()) searchInput.focus();
    else if (els.commonModalClose) els.commonModalClose.focus();
  }

  function closeCommonModal() {
    requestCloseOverlay('common');
  }

  function openUnionModal(row, opener) {
    var activeOff = row && row._offset !== null ? row._offset : -1;
    var activeId = row ? row.id : '';
    var groupChipsHtml = '';
    for (var gi = 0; gi < CUNIT_UNION_GROUPS.length; gi++) {
      var grp = CUNIT_UNION_GROUPS[gi];
      groupChipsHtml +=
        '<button type="button" class="u-modal-chip' + (grp.id === 'all' ? ' active' : '') + '" data-union-grp="' + esc(grp.id) + '">' +
          esc(grp.label) +
        '</button>';
    }

    var toolbarHtml =
      '<input type="search" class="u-modal-search" id="u-union-search" placeholder="검색" aria-label="검색">' +
      '<div class="u-modal-chips" id="u-union-chips">' + groupChipsHtml + '</div>';

    var activeGroup = 'all';
    var activeQuery = '';

    function renderUnionBody(bodyEl) {
      var q = activeQuery.trim().toLowerCase();
      var visibleCols = activeGroup === 'all'
        ? CUNIT_UNION_GROUPS.slice(1)
        : CUNIT_UNION_GROUPS.filter(function (g) { return g.id === activeGroup; });

      var filtered = [];
      for (var i = 0; i < CUNIT_UNION_ROWS.length; i++) {
        var ur = CUNIT_UNION_ROWS[i];
        var anyVal = false;
        var searchHay = fmtOffset(ur.off).toLowerCase() + ' ' + ur.sizeLabel.toLowerCase();
        for (var ci = 0; ci < visibleCols.length; ci++) {
          var v = ur.cols[visibleCols[ci].id] || '';
          if (v) anyVal = true;
          searchHay += ' ' + v.toLowerCase();
        }
        if (activeGroup !== 'all' && !anyVal) continue;
        if (q && searchHay.indexOf(q) === -1) continue;
        filtered.push(ur);
      }

      if (filtered.length === 0) {
        bodyEl.innerHTML = '<div class="u-modal-empty">일치하는 공용체 항목 없음</div>';
        return;
      }

      var ths = '<th>오프셋</th>';
      for (var h = 0; h < visibleCols.length; h++) {
        ths += '<th>' + esc(visibleCols[h].label) + '</th>';
      }

      var trs = '';
      var cards = '';
      for (var r = 0; r < filtered.length; r++) {
        var item = filtered[r];
        var isCur = (activeId && item.rowIds.indexOf(activeId) !== -1) ||
          (activeOff >= item.off && activeOff < item.end);
        var activeCls = isCur ? ' u-row-active' : '';

        var tds = '<td><span class="u-union-off">' + esc(fmtOffset(item.off)) + '</span><span class="u-union-sz">' + esc(item.sizeLabel) + '</span></td>';
        var cardRows = '';
        for (var c = 0; c < visibleCols.length; c++) {
          var colDef = visibleCols[c];
          var val = item.cols[colDef.id] || '';
          if (!val) {
            tds += '<td class="u-union-cell-empty">-</td>';
          } else if (val.indexOf('↳') === 0) {
            tds += '<td class="u-union-cont">' + esc(val) + '</td>';
            cardRows += '<div class="u-union-card-grp">' + esc(colDef.label) + '</div><div class="u-union-card-val u-union-cont">' + esc(val) + '</div>';
          } else {
            tds += '<td>' + esc(val) + '</td>';
            cardRows += '<div class="u-union-card-grp">' + esc(colDef.label) + '</div><div class="u-union-card-val">' + esc(val) + '</div>';
          }
        }
        trs += '<tr class="' + activeCls.trim() + '"' + (isCur ? ' data-union-active="1"' : '') + '>' + tds + '</tr>';
        cards +=
          '<div class="u-union-card' + activeCls + '"' + (isCur ? ' data-union-active="1"' : '') + '>' +
            '<div class="u-union-card-head">' +
              '<span class="u-union-off">' + esc(fmtOffset(item.off)) + '</span>' +
              '<span class="u-union-sz">' + esc(item.sizeLabel) + '</span>' +
            '</div>' +
            '<div class="u-union-card-grid">' + cardRows + '</div>' +
          '</div>';
      }

      bodyEl.innerHTML =
        '<div class="u-union-table-wrap">' +
          '<table class="u-table u-union-table"><thead><tr>' + ths + '</tr></thead><tbody>' + trs + '</tbody></table>' +
        '</div>' +
        '<div class="u-union-cards">' + cards + '</div>';
    }

    openModal({
      title: 'CUnit 공용체 (+0xC0 ~ +0xDB)',
      badge: renderPermBadge('RW*'),
      meta: '28B',
      toolbar: toolbarHtml,
      body: '',
      footer: null,
      size: 'xl',
      opener: opener,
      onMount: function (tb, bd) {
        renderUnionBody(bd);
        var actEl = bd.querySelector(isMobileLayout() ? '.u-union-card[data-union-active="1"]' : 'tr[data-union-active="1"]');
        if (actEl && actEl.scrollIntoView) {
          requestAnimationFrame(function () {
            actEl.scrollIntoView({ block: 'center' });
          });
        }
        var sInp = tb.querySelector('#u-union-search');
        if (sInp) {
          sInp.addEventListener('input', function () {
            activeQuery = sInp.value;
            renderUnionBody(bd);
          });
        }
        // on the chip row, redrawn with each opening (a listener on the toolbar itself would add up)
        tb.querySelector('#u-union-chips').addEventListener('click', function (e) {
          var chip = e.target.closest('[data-union-grp]');
          if (!chip) return;
          activeGroup = chip.getAttribute('data-union-grp') || 'all';
          var allChips = tb.querySelectorAll('[data-union-grp]');
          for (var ci = 0; ci < allChips.length; ci++) {
            allChips[ci].classList.toggle('active', allChips[ci] === chip);
          }
          renderUnionBody(bd);
        });
      }
    });
  }

  function openStructPreviewModal(structId, opener) {
    var st = state.structMap.get(structId);
    if (!st) return;

    var fields = [];
    for (var i = 0; i < state.rows.length; i++) {
      if (state.rows[i].sg === st.id) fields.push(state.rows[i]);
    }
    fields.sort(function (a, b) {
      var ao = a._offset !== null ? a._offset : Number.MAX_SAFE_INTEGER;
      var bo = b._offset !== null ? b._offset : Number.MAX_SAFE_INTEGER;
      return ao !== bo ? ao - bo : a._idx - b._idx;
    });

    // Uniform perm badge if all non-N/A fields share one code (e.g. CImage -> [VAR])
    var permSet = new Set();
    for (var pi = 0; pi < fields.length; pi++) {
      if (fields[pi].perm && fields[pi].perm !== 'N/A') permSet.add(fields[pi].perm);
    }
    var badgeHtml = permSet.size === 1 ? renderPermBadge(Array.from(permSet)[0]) : '';

    var metaParts = [];
    if (st._base !== null) metaParts.push(fmtHex(st._base));
    if (st.stride) metaParts.push(st.stride.toLocaleString() + 'B × ' + (st.items || 1).toLocaleString());

    var toolbarHtml =
      '<input type="search" class="u-modal-search" id="u-struct-search" placeholder="검색" aria-label="검색">' +
      '<span class="u-modal-count mono" id="u-struct-count">' + fields.length.toLocaleString() + '개 필드</span>';

    function renderStructBody(tb, bd, qStr) {
      var q = (qStr || '').trim().toLowerCase();
      var trs = '';
      var matched = 0;
      for (var j = 0; j < fields.length; j++) {
        var r = fields[j];
        var offTxt = r._offset !== null ? fmtOffset(r._offset) : '-';
        var sumTxt = (r.detail && r.detail.summary) ? r.detail.summary : (r.note || r.accessNote || '');
        if (q) {
          var hay = (offTxt + ' ' + r._primary + ' ' + r._secondary + ' ' + r.perm + ' ' + sumTxt).toLowerCase();
          if (hay.indexOf(q) === -1) continue;
        }
        matched++;
        var shortSum = sumTxt.length > 90 ? (sumTxt.slice(0, 88) + '…') : sumTxt;
        trs +=
          '<tr>' +
            '<td class="u-struct-off">' + esc(offTxt) + '</td>' +
            '<td class="u-struct-sz">' + esc(r.s + 'B') + '</td>' +
            '<td><span class="u-struct-name">' + esc(r._primary || ('(' + (KIND_SHORT[r.k] || '이름 없음') + ')')) + '</span>' +
              (r._secondary ? '<span class="u-struct-ko">' + esc(r._secondary) + '</span>' : '') + '</td>' +
            '<td>' + renderPermBadge(r.perm) + '</td>' +
            '<td class="u-struct-sum u-col-sum">' + esc(shortSum || '-') + '</td>' +
          '</tr>';
      }
      var cntEl = tb.querySelector('#u-struct-count');
      if (cntEl) cntEl.textContent = matched.toLocaleString() + '개 필드';
      if (matched === 0) {
        bd.innerHTML = '<div class="u-modal-empty">일치하는 필드 없음</div>';
        return;
      }
      bd.innerHTML =
        '<table class="u-table u-struct-table">' +
          '<thead><tr><th>오프셋</th><th>크기</th><th>필드명</th><th>권한</th><th class="u-col-sum">요약</th></tr></thead>' +
          '<tbody>' + trs + '</tbody>' +
        '</table>';
    }

    openModal({
      title: st.name || st.id,
      badge: badgeHtml,
      meta: metaParts.join(' · '),
      subtitle: null,
      toolbar: toolbarHtml,
      body: '',
      footer: null,
      size: 'lg',
      opener: opener,
      onMount: function (tb, bd) {
        renderStructBody(tb, bd, '');
        var sInp = tb.querySelector('#u-struct-search');
        if (sInp) {
          sInp.addEventListener('input', function () {
            renderStructBody(tb, bd, sInp.value);
          });
        }
      }
    });
  }

  function openTableExpandModal(row, opener) {
    if (!row || !row.detail || !row.detail.table || !Array.isArray(row.detail.table.rows)) return;
    var dt = row.detail.table;
    var keyLbl = dt.keyLabel || 'Value';
    var totalRows = dt.rows.length;
    var metaAddr = row.sg && row._offset !== null ? (row.sg + fmtOffset(row._offset)) : (row._hex || '');
    var subParts = [totalRows + '개 항목'];
    if (row.accessNote) subParts.push(row.accessNote.trim());

    var toolbarHtml =
      '<input type="search" class="u-modal-search" id="u-tbl-search" placeholder="검색" aria-label="검색">' +
      '<span class="u-modal-count mono" id="u-tbl-count">' + totalRows.toLocaleString() + '건</span>';

    function renderTblBody(tb, bd, qStr) {
      var q = (qStr || '').trim().toLowerCase();
      var trs = '';
      var matched = 0;
      for (var i = 0; i < dt.rows.length; i++) {
        var r = dt.rows[i];
        if (!Array.isArray(r)) continue;
        var kVal = r[0] !== undefined ? String(r[0]) : '';
        var nVal = r[1] !== undefined ? String(r[1]) : '';
        var dVal = r[2] !== undefined ? String(r[2]) : '';
        if (q && (kVal + ' ' + nVal + ' ' + dVal).toLowerCase().indexOf(q) === -1) continue;
        matched++;
        trs +=
          '<tr>' +
            '<td class="dt-key mono">' + esc(kVal) + '</td>' +
            '<td class="dt-name">' + esc(nVal) + '</td>' +
            '<td class="dt-desc">' + esc(dVal) + '</td>' +
          '</tr>';
      }
      var cntEl = tb.querySelector('#u-tbl-count');
      if (cntEl) cntEl.textContent = matched.toLocaleString() + '건';
      if (matched === 0) {
        bd.innerHTML = '<div class="u-modal-empty">일치하는 항목 없음</div>';
        return;
      }
      bd.innerHTML =
        '<table class="u-table u-val-table">' +
          '<thead><tr><th>' + esc(keyLbl) + '</th><th>이름</th><th>설명</th></tr></thead>' +
          '<tbody>' + trs + '</tbody>' +
        '</table>';
    }

    openModal({
      title: row._primary || row.id,
      badge: renderPermBadge(row.perm),
      meta: metaAddr,
      subtitle: subParts.join(' · '),
      toolbar: toolbarHtml,
      body: '',
      footer: null,
      size: 'lg',
      opener: opener,
      onMount: function (tb, bd) {
        renderTblBody(tb, bd, '');
        var sInp = tb.querySelector('#u-tbl-search');
        if (sInp) {
          sInp.addEventListener('input', function () {
            renderTblBody(tb, bd, sInp.value);
          });
        }
      }
    });
  }

  function openSourcesExpandModal(row, opener) {
    if (!state.isFull || !row || !row.internal || !Array.isArray(row.internal.sources)) return;
    var sources = row.internal.sources;
    var metaAddr = row.sg && row._offset !== null ? (row.sg + fmtOffset(row._offset)) : (row._hex || '');
    var toolbarHtml =
      '<input type="search" class="u-modal-search" id="u-src-search" placeholder="검색" aria-label="검색">' +
      '<span class="u-modal-count mono" id="u-src-count">' + sources.length.toLocaleString() + '건</span>';

    function renderSrcBody(tb, bd, qStr) {
      var q = (qStr || '').trim().toLowerCase();
      var list = !q ? sources : sources.filter(function (s) {
        if (!s || typeof s !== 'object') return false;
        var hay = [s.src_id, s.src_kind, s.judg, s.verify, s.summary, s.quote].join(' ').toLowerCase();
        return hay.indexOf(q) !== -1;
      });
      var cntEl = tb.querySelector('#u-src-count');
      if (cntEl) cntEl.textContent = list.length.toLocaleString() + '건';
      if (list.length === 0) {
        bd.innerHTML = '<div class="u-modal-empty">일치하는 출처 없음</div>';
        return;
      }
      bd.innerHTML = '<div class="u-modal-sources">' + renderInternalSourcesHtml(list) + '</div>';
    }

    openModal({
      title: (row._primary || row.id) + ' — 근거 출처',
      badge: renderPermBadge(row.perm),
      meta: metaAddr,
      subtitle: sources.length.toLocaleString() + '건',
      toolbar: toolbarHtml,
      body: '',
      footer: null,
      size: 'lg',
      opener: opener,
      onMount: function (tb, bd) {
        renderSrcBody(tb, bd, '');
        var sInp = tb.querySelector('#u-src-search');
        if (sInp) {
          sInp.addEventListener('input', function () {
            renderSrcBody(tb, bd, sInp.value);
          });
        }
      }
    });
  }

  /* Desktop Right Detail Panel Width Drag-Resize (all PC widths >= 721px, split and overlay, all sections) */
  function clampDetailWidth(w) {
    var maxW = Math.min(DETAIL_MAX_W, Math.max(DETAIL_MIN_W, window.innerWidth - 24));
    return Math.max(DETAIL_MIN_W, Math.min(maxW, Math.round(w)));
  }

  function applyDetailWidth(w, persist) {
    var clamped = clampDetailWidth(w);
    document.documentElement.style.setProperty('--detail-w', clamped + 'px');
    if (persist) {
      try { localStorage.setItem('eud-dict-detail-w', String(clamped)); } catch (e) {}
    }
    syncLayoutClasses();
  }

  function initDetailResizer() {
    var dragging = false;
    var activeHandle = null;
    var startX = 0;
    var startW = DETAIL_DEFAULT_W;

    document.addEventListener('pointerdown', function (e) {
      var handle = e.target && e.target.closest ? e.target.closest('.detail-resizer') : null;
      if (!handle || isMobileLayout() || e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      activeHandle = handle;
      startX = e.clientX;
      startW = getDetailWidth();
      document.body.classList.add('detail-resizing');
      if (handle.setPointerCapture) {
        try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });

    document.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      applyDetailWidth(startW + (startX - e.clientX), false);
    });

    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      activeHandle = null;
      document.body.classList.remove('detail-resizing');
      var finalW = clampDetailWidth(startW + (startX - e.clientX));
      applyDetailWidth(finalW, true);
      if (state.navType === 'struct' && state.viewMode === 'bytemap' && state.bmColsPref === 'auto') {
        if (getByteMapCols() !== state.lastBmCols) renderByteMap();
      }
    }

    document.addEventListener('pointerup', endDrag);
    document.addEventListener('pointercancel', endDrag);

    document.addEventListener('dblclick', function (e) {
      var handle = e.target && e.target.closest ? e.target.closest('.detail-resizer') : null;
      if (!handle || isMobileLayout()) return;
      e.preventDefault();
      applyDetailWidth(DETAIL_DEFAULT_W, true);
      if (state.navType === 'struct' && state.viewMode === 'bytemap' && state.bmColsPref === 'auto') {
        if (getByteMapCols() !== state.lastBmCols) renderByteMap();
      }
    });
  }

  /* Navigation & Hash Sync */
  function setNav(type, id, opts) {
    var options = opts || {};
    var prevNavType = state.navType;
    var noExtras = hasOnlyNoExtraFilters();

    state.navType = type;
    state.navId = id || '';
    state.mobileCtxOpen = false;
    if (type !== 'struct') {
      state.viewMode = 'table';
    } else {
      var navSt = state.structMap.get(id);
      if (navSt && navSt.noByteMap) {
        state.viewMode = 'table';
      } else if (options.viewMode) {
        state.viewMode = options.viewMode;
      }
    }

    // Clean automatic scope transition ONLY when current filter is scope-default
    state.autoExpandedCatsForStorage = false;
    if (type !== 'all') {
      if (noExtras && state.cats.size === 1 && state.cats.has('game')) {
        state.cats = new Set();
      }
    } else if (prevNavType !== 'all' && noExtras && state.cats.size === 0) {
      state.cats = new Set(['game']);
    }

    closeOverlayDirect('sidebar', false);
    renderSidebar();
    recomputeAndRender();
    if (!options.preserveScroll) {
      state.savedScrollY = 0;
      if (!state.scrollLocked) window.scrollTo(0, 0);
    }

    if (options.updateHash !== false) {
      setUrlHash(getNavHash());
    }
  }

  function applyHashFromLocation() {
    var raw = decodeURIComponent((window.location.hash || '').replace(/^#/, '')).trim();
    // Old hash links carrying 'same' reset the removed sync filter to none
    if (raw === 'same' || raw === 'sync=same' || state.syncFilter === 'same') {
      state.syncFilter = 'all';
      if (raw === 'same' || raw === 'sync=same') raw = '';
    }
    var hashSec = getSection(raw);
    var parsedSec = (hashSec && hashSec.id !== 'dict') ? { sec: hashSec.id, bare: true } : parseSectionHash(raw);
    if (parsedSec) {
      applySectionHash(parsedSec);
      return;
    }
    if (state.section !== 'dict') setSection('dict', { updateHash: false });
    if (!raw) {
      closeOverlayDirect('detail', false);
      if (state.navType !== 'all') setNav('all', '', { updateHash: false });
      return;
    }

    if (raw.indexOf('g-') === 0) {
      var gId = raw.slice(2);
      if (state.groupMap.has(gId)) {
        closeOverlayDirect('detail', false);
        setNav('group', gId, { updateHash: false });
      }
      return;
    }

    if (raw.indexOf('d-') === 0) {
      var dId = raw.slice(2);
      if (state.datMap.has(dId)) {
        closeOverlayDirect('detail', false);
        setNav('dat', dId, { updateHash: false });
      }
      return;
    }

    if (raw.indexOf('s-') === 0) {
      var rest = raw.slice(2);
      var mapMode = false;
      if (rest.slice(-4) === ':map') {
        rest = rest.slice(0, -4);
        mapMode = true;
      }
      var st = state.structMap.get(rest) || state.structLowerMap.get(rest.toLowerCase());
      if (st) {
        closeOverlayDirect('detail', false);
        setNav('struct', st.id, { updateHash: false, viewMode: mapMode ? 'bytemap' : 'table' });
      }
      return;
    }

    if (state.rowById.has(raw)) {
      var targetRow = state.rowById.get(raw);
      if (els.detailPanel.hidden) {
        if (!matchesScope(targetRow)) {
          if (state.navType === 'struct' && targetRow.sg) {
            setNav('struct', targetRow.sg, { updateHash: false });
          } else {
            setNav('all', '', { updateHash: false });
          }
        }
        if (state.cats.size > 0 && !state.cats.has(targetRow._cat)) {
          state.cats = new Set();
          recomputeAndRender();
        }
      }
      openDetail(raw, false);
      if (state.filteredRows.some(function (r) { return r.id === raw; })) {
        ensureRowRenderedAndScroll(raw, 'nearest');
      }
    }
  }

  /* Mobile / Tablet Sidebar Drawer (721..859px, all sidebar sections) & Legend Sheet */
  function activeSidebarEl() {
    if (state.section === 'dict') return els.sidebar;
    var refs = state.sectionPanes && state.sectionPanes[state.section];
    return (refs && refs.sideEl) || null;
  }

  function isSidebarOpen() {
    var el = activeSidebarEl();
    return Boolean(el && el.classList.contains('open'));
  }

  function openMobileSidebar(scrollToDats) {
    var el = activeSidebarEl();
    if (!el) return;
    el.classList.add('open');
    els.sidebarBackdrop.hidden = false;
    els.sidebarToggle.setAttribute('aria-expanded', 'true');
    pushOverlayEntry('sidebar', els.sidebarToggle, null);
    syncLayoutClasses();
    if (el === els.sidebar && scrollToDats && els.navDatsSection && els.navDatsSection.scrollIntoView) {
      els.navDatsSection.scrollIntoView({ block: 'start' });
    }
    var closeBtn = el === els.sidebar ? els.sidebarClose : el.querySelector('[data-sec-side-close]');
    if (closeBtn) closeBtn.focus();
  }

  function closeMobileSidebar() {
    requestCloseOverlay('sidebar');
  }

  // v3.26.1: on PC, align the legend popover's right edge to the topbar button row, clamping to 8px left
  function positionLegendPopover() {
    if (!els.legendPopover) return;
    if (els.legendPopover.hidden || isMobileLayout()) {
      els.legendPopover.style.left = '';
      els.legendPopover.style.right = '';
      return;
    }
    els.legendPopover.style.left = '';
    els.legendPopover.style.right = '0';
    var rect = els.legendPopover.getBoundingClientRect();
    if (rect.left < 8) {
      els.legendPopover.style.right = (rect.left - 8) + 'px';
    }
  }

  // Per-section legend HTML for the '?' popover (dict uses the static HTML in index.html)
  function sectionLegendHtml(secId) {
    if (secId === 'dat') {
      return (
        '<div class="legend-section">' +
          '<div class="legend-heading">권한</div>' +
          '<dl class="legend-list legend-list-perm">' +
            '<dt><span class="badge badge-perm badge-perm-rwc">RW*</span></dt>' +
            '<dd>게임 값 읽기 · 조건부 쓰기 (범위·유효값·유닛 조건 밖 무시)</dd>' +
            '<dt><span class="badge badge-perm badge-perm-ro">RO</span></dt>' +
            '<dd>게임 값 읽기 전용</dd>' +
            '<dt><span class="badge badge-perm badge-perm-var">VAR</span></dt>' +
            '<dd>게임과 분리된 저장 칸 · SetTo·Add·Subtract 정상</dd>' +
            '<dt><span class="badge badge-perm badge-perm-fix">FIX</span></dt>' +
            '<dd>게임 미연결 · 고정값만 읽힘 (쓰기 무시)</dd>' +
            '<dt><span class="badge badge-perm badge-perm-na">N/A</span></dt>' +
            '<dd>SC:R 미지원 (접근 불가 · EUD 오류)</dd>' +
          '</dl>' +
          '<p class="legend-line">배지가 없는 주소는 RW</p>' +
        '</div>' +
        '<div class="legend-section">' +
          '<div class="legend-heading" data-tr-whole="ui" data-ko="값 표">값</div>' +
          '<p class="legend-line">값 옆의 회색 글씨는 저장된 원래 값이나 환산값</p>' +
        '</div>' +
        '<div class="legend-section">' +
          '<div class="legend-heading">하드 코딩</div>' +
          '<p class="legend-line">게임이 DAT 값이 아니라 항목 번호를 보고 하는 일. 값을 고쳐도 그 번호에 그대로 남음</p>' +
        '</div>' +
        '<div class="legend-section">' +
          '<div class="legend-heading">orders.dat</div>' +
          '<div class="legend-tags-item">' +
            '<div class="legend-tags">' +
              '<span class="trg-tag">한 번</span><span class="legend-sep" aria-hidden="true">·</span>' +
              '<span class="trg-tag">프레임마다</span><span class="legend-sep" aria-hidden="true">·</span>' +
              '<span class="trg-tag">9프레임마다</span><span class="legend-sep" aria-hidden="true">·</span>' +
              '<span class="trg-tag">처리 없음</span>' +
            '</div>' +
            '<div class="legend-tags-desc">오더가 처리되는 주기</div>' +
          '</div>' +
          '<dl class="legend-list legend-list-auto">' +
            '<dt><strong class="legend-term">다음 오더</strong></dt>' +
            '<dd>예약 오더가 있으면 그 오더, 없으면 AI 유닛은 Script (Computer)(156), 그 밖은 units.dat 복귀 명령</dd>' +
            '<dt><strong class="legend-term">보조 오더</strong></dt>' +
            '<dd>주 오더와 따로 도는 오더(CUnit+0xA6). 생산 · 은폐 · 크립처럼 주 오더와 함께 이어지는 일을 맡음</dd>' +
          '</dl>' +
        '</div>'
      );
    }
    if (secId === 'triggers') {
      return (
        '<div class="legend-section">' +
          '<div class="legend-heading">표시</div>' +
          '<dl class="legend-list legend-list-auto">' +
            '<dt>' + trgMarks({ local: true }) + '</dt>' +
            '<dd>현재 플레이어가 가리키는 플레이어의 화면에만 일어나는 액션</dd>' +
            '<dt>' + trgMarks({ wait: true }) + '</dt>' +
            '<dd>안에서 대기를 쓰는 액션. 끝날 때까지 그 트리거가 멈춤</dd>' +
          '</dl>' +
        '</div>'
      );
    }
    if (secId === 'chk') {
      return (
        '<div class="legend-section">' +
          '<div class="legend-heading">표시</div>' +
          '<dl class="legend-list legend-list-auto">' +
            '<dt>' + chkMark({ skip: true }) + '</dt>' +
            '<dd>맵 파일에 있어도 게임이 읽지 않는 구역. 값이 달라도 게임에서는 같고, 맵 편집기가 씀</dd>' +
          '</dl>' +
        '</div>'
      );
    }
    if (secId === 'tbl') {
      return (
        '<div class="legend-section">' +
          '<div class="legend-heading">원문</div>' +
          '<dl class="legend-list legend-list-auto">' +
            '<dt><span class="tbl-cc mono">0A</span></dt>' +
            '<dd>글자가 아닌 제어 코드의 16진수 값</dd>' +
          '</dl>' +
        '</div>'
      );
    }
    if (secId === 'iscript') {
      return (
        '<div class="legend-section">' +
          '<div class="legend-heading">틱 줄</div>' +
          '<dl class="legend-list legend-list-auto">' +
            '<dt><strong class="legend-term">틱</strong></dt>' +
            '<dd>이 동작이 시작된 뒤 스크립트가 불린 횟수</dd>' +
            '<dt><strong class="legend-term">프레임</strong></dt>' +
            '<dd>오더가 이 동작을 건 프레임부터 센 수</dd>' +
            '<dt><span class="trg-mark trg-mark-note">발사</span></dt>' +
            '<dd>무기를 쏘거나 기술을 쓰는 명령</dd>' +
            '<dt><span class="isc-band legend-band-sample"><span class="trg-mark trg-mark-note">끊기지 않음</span></span></dt>' +
            '<dd>nobrkcodestart와 nobrkcodeend 사이. 오더가 바뀌어도 동작이 안 끊김</dd>' +
          '</dl>' +
        '</div>'
      );
    }
    if (secId === 'ai') {
      return (
        '<div class="legend-section">' +
          '<div class="legend-heading">표시</div>' +
          '<dl class="legend-list legend-list-auto">' +
            '<dt><span class="trg-tag">로케이션</span></dt>' +
            '<dd>Run AI Script At Location으로 돌려야 하는 스크립트</dd>' +
            '<dt><span class="isc-tick mono">+0x…</span></dt>' +
            '<dd>그 스크립트가 든 파일 맨 처음부터 센 위치. 뛰는 명령이 가리키는 곳</dd>' +
          '</dl>' +
        '</div>'
      );
    }
    return '';
  }

  function openLegend() {
    var secId = state.section || 'dict';
    if (secId === 'download') return;
    if (els.sectionMenu && !els.sectionMenu.hidden) closeSectionMenu(false);
    if (els.legendDict && els.legendSec) {
      if (secId === 'dict') {
        els.legendDict.hidden = false;
        els.legendSec.hidden = true;
      } else {
        els.legendDict.hidden = true;
        els.legendSec.innerHTML = sectionLegendHtml(secId);
        els.legendSec.hidden = false;
        if (I18N.lang === 'en') trNode(els.legendSec);
      }
    }
    els.legendPopover.hidden = false;
    els.legendToggle.setAttribute('aria-expanded', 'true');
    if (isMobileLayout()) {
      pushOverlayEntry('legend', els.legendToggle, null);
      if (els.legendClose) els.legendClose.focus();
    }
    syncLayoutClasses();
    positionLegendPopover();
  }

  function closeLegend() {
    if (els.legendPopover.hidden) return;
    if (isMobileLayout()) {
      requestCloseOverlay('legend');
    } else {
      closeOverlayDirect('legend', true);
    }
  }

  /* Focus Trap inside Active Dialog (Filter Modal / Scope Sheet) */
  function handleDialogTabTrap(e, dialogRoot) {
    var focusable = dialogRoot.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, a[href], [tabindex]:not([tabindex="-1"])'
    );
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  /* Event Wiring */
  function bindEvents() {
    els.themeToggle.addEventListener('click', toggleTheme);

    if (els.desktopSidebarToggle) {
      els.desktopSidebarToggle.addEventListener('click', function () {
        setDesktopSidebarCollapsed(!document.body.classList.contains('sidebar-collapsed'));
      });
    }

    els.legendToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      if (els.legendPopover.hidden) openLegend();
      else closeLegend();
    });

    if (els.legendClose) els.legendClose.addEventListener('click', closeLegend);
    if (els.legendBackdrop) els.legendBackdrop.addEventListener('click', closeLegend);

    document.addEventListener('click', function (e) {
      if (!els.legendPopover.hidden && !isMobileLayout() && !els.legendPopover.contains(e.target) && !els.legendToggle.contains(e.target)) {
        closeLegend();
      }
      if (els.sectionMenu && !els.sectionMenu.hidden && !els.sectionMenu.contains(e.target) && !els.sectionMenuBtn.contains(e.target)) {
        closeSectionMenu(false);
      }
    });

    els.brandReset.addEventListener('click', function (e) {
      e.preventDefault();
      resetAllFilters();
    });

    els.sidebarToggle.addEventListener('click', function () {
      if (isSidebarOpen()) closeMobileSidebar();
      else openMobileSidebar(false);
    });
    els.sidebarClose.addEventListener('click', closeMobileSidebar);
    els.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

    function handleNavClick(e) {
      var btn = e.target.closest('[data-nav-type]');
      if (!btn) return;
      setNav(btn.getAttribute('data-nav-type'), btn.getAttribute('data-nav-id') || '');
    }
    els.sidebar.addEventListener('click', handleNavClick);

    // Mobile unified scope selector bar & scope picker sheet
    if (els.mobileScopeBtn) {
      els.mobileScopeBtn.addEventListener('click', openScopeSheet);
    }
    if (els.mobileScopeBack) {
      els.mobileScopeBack.addEventListener('click', function () {
        setNav('all', '');
      });
    }
    if (els.mobileViewSeg) {
      els.mobileViewSeg.addEventListener('click', function (e) {
        var viewBtn = e.target.closest('[data-view]');
        if (!viewBtn) return;
        var mode = viewBtn.getAttribute('data-view');
        if (state.viewMode !== mode) {
          state.viewMode = mode;
          renderContextBar();
          renderMobileScopeBar();
          renderActiveView();
          if (state.navType === 'struct') {
            setUrlHash('s-' + state.navId + (mode === 'bytemap' ? ':map' : ''));
          }
          if (mode === 'table' && state.selectedId) {
            ensureRowRenderedAndScroll(state.selectedId, 'center');
          }
          updateStickyOffsets();
        }
      });
    }
    if (els.mobileCtxInfoBtn) {
      els.mobileCtxInfoBtn.addEventListener('click', function () {
        state.mobileCtxOpen = !state.mobileCtxOpen;
        renderMobileScopeBar();
        syncControlsSubVisibility();
      });
    }
    if (els.scopeSheetClose) {
      els.scopeSheetClose.addEventListener('click', closeScopeSheet);
    }
    if (els.scopeSheet) {
      els.scopeSheet.addEventListener('click', function (e) {
        if (e.target === els.scopeSheet) {
          closeScopeSheet();
          return;
        }
        var scBtn = e.target.closest('[data-scope-type]');
        if (!scBtn) return;
        var sType = scBtn.getAttribute('data-scope-type');
        var sId = scBtn.getAttribute('data-scope-id') || '';
        closeOverlayDirect('scope', false);
        setNav(sType, sId);
      });
    }

    // Mobile header section name & section sheet
    if (els.sectionSwitch) els.sectionSwitch.addEventListener('click', openSectionSheet);
    if (els.sectionSheetClose) els.sectionSheetClose.addEventListener('click', closeSectionSheet);
    if (els.sectionSheet) {
      els.sectionSheet.addEventListener('click', function (e) {
        if (e.target === els.sectionSheet) {
          closeSectionSheet();
          return;
        }
        var pick = e.target.closest('[data-pick-section]');
        if (pick) pickSectionFromSheet(pick.getAttribute('data-pick-section'));
      });
    }

    // Narrow-PC section dropdown (721..1119px)
    if (els.sectionMenuBtn) {
      els.sectionMenuBtn.addEventListener('click', function () {
        if (els.sectionMenu && els.sectionMenu.hidden) openSectionMenu(false);
        else closeSectionMenu(false);
      });
      els.sectionMenuBtn.addEventListener('keydown', function (e) {
        if (!els.sectionMenu || !els.sectionMenu.hidden) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          openSectionMenu(e.key === 'ArrowUp');
        }
      });
    }
    if (els.sectionMenu) {
      els.sectionMenu.addEventListener('click', function (e) {
        var pick = e.target.closest('[data-pick-section]');
        if (pick) pickSectionFromMenu(pick.getAttribute('data-pick-section'), e.detail === 0);
      });
    }
    if (els.sectionMenuWrap) {
      els.sectionMenuWrap.addEventListener('focusout', function (e) {
        if (els.sectionMenu && !els.sectionMenu.hidden && e.relatedTarget && !els.sectionMenuWrap.contains(e.relatedTarget)) {
          closeSectionMenu(false);
        }
      });
    }

    // Section scope sheet (<= 720px): pick a scope/table/group, the sheet closes, the filter stays
    if (els.datSheetClose) els.datSheetClose.addEventListener('click', closeDatSheet);
    if (els.datSheet) {
      els.datSheet.addEventListener('click', function (e) {
        if (e.target === els.datSheet) {
          closeDatSheet();
          return;
        }
        var item = e.target.closest('[data-sec-scope-val]');
        if (!item) return;
        var sId = item.getAttribute('data-sec-scope-sec');
        var val = item.getAttribute('data-sec-scope-val');
        var cfg = secScopeItems(sId);
        if (cfg && val === cfg.cur) {
          closeDatSheet();
          return;
        }
        var dTop = state.overlayStack.length > 0 ? state.overlayStack[state.overlayStack.length - 1] : null;
        var reuse = Boolean(dTop && dTop.type === 'datsheet' && dTop.pushed);
        closeOverlayDirect('datsheet', false);
        secPickScope(sId, val, { replaceHash: reuse });
      });
    }

    // Search
    els.searchInput.addEventListener('input', function () {
      var val = els.searchInput.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.query = val;
        state.focusedId = null;
        recomputeAndRender();
      }, 40);
    });

    els.searchClear.addEventListener('click', function () {
      els.searchInput.value = '';
      state.query = '';
      state.focusedId = null;
      recomputeAndRender();
      els.searchInput.focus();
    });

    // Mobile sort cycle button (omit V in public edition)
    if (els.mobileSortBtn) {
      els.mobileSortBtn.addEventListener('click', function () {
        state.autoSortForStorage = false;
        var rel = relevanceOn();  // v3.23: over the relevance order the cycle starts at its first sort, which then wins
        if (state.sortBeforeQuery) state.sortBeforeQuery.picked = true;
        var cycle = state.isFull
          ? SORT_CYCLE
          : SORT_CYCLE.filter(function (c) { return c.key !== 'v'; });
        var idx = -1;
        for (var i = 0; i < cycle.length; i++) {
          if (!rel && cycle[i].key === state.sortKey && cycle[i].dir === state.sortDir) {
            idx = i;
            break;
          }
        }
        var next = cycle[(idx + 1) % cycle.length];
        state.sortKey = next.key;
        state.sortDir = next.dir;
        recomputeAndRender();
      });
    }

    // Active chips remove & single "필터 지우기"
    els.activeChips.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-clear-filter]');
      if (!btn) return;
      clearSingleFilter(btn.getAttribute('data-clear-filter'));
    });

    // Status banner actions
    els.statusBanner.addEventListener('click', function (e) {
      if (e.target.id === 'banner-clear-filters') {
        state.navType = 'all';
        state.navId = '';
        state.viewMode = 'table';
        state.cats = new Set();
        state.perms = new Set();
        state.storageOnly = false;
        state.cautionOnly = false;
        state.effectOnly = false;
        state.dynOnly = false;
        state.unverifiedOnly = false;
        state.ptrFilter = 'all';
        state.minSize = 0;
        state.syncFilter = 'all';
        state.euddbFilter = 'all';
        state.autoSortForStorage = false;
        state.autoExpandedCatsForStorage = false;
        renderSidebar();
        recomputeAndRender();
      } else if (e.target.id === 'banner-show-all-cats') {
        state.cats = new Set();
        state.autoExpandedCatsForStorage = false;
        recomputeAndRender();
      }
    });

    // Empty state actions
    els.tableEmpty.addEventListener('click', function (e) {
      if (e.target.id === 'empty-clear-filters') {
        clearFiltersKeepingScope();
      } else if (e.target.id === 'empty-search-all') {
        state.navType = 'all';
        state.navId = '';
        state.viewMode = 'table';
        state.cats = new Set();
        state.perms = new Set();
        state.storageOnly = false;
        state.cautionOnly = false;
        state.effectOnly = false;
        state.dynOnly = false;
        state.unverifiedOnly = false;
        state.ptrFilter = 'all';
        state.minSize = 0;
        state.syncFilter = 'all';
        state.euddbFilter = 'all';
        state.autoSortForStorage = false;
        state.autoExpandedCatsForStorage = false;
        renderSidebar();
        recomputeAndRender();
      }
    });

    // Common modal close & backdrop
    if (els.commonModalClose) {
      els.commonModalClose.addEventListener('click', closeCommonModal);
    }
    if (els.commonModalBack) {
      els.commonModalBack.addEventListener('click', function () {
        if (state.modalSteps && state.modalSteps.length) history.back();  // the same step the browser's back takes
        else if (state.commonModalOnBack) state.commonModalOnBack();
      });
    }
    if (els.commonModal) {
      els.commonModal.addEventListener('click', function (e) {
        if (e.target === els.commonModal) closeCommonModal();
      });
      els.commonModalBody.addEventListener('click', function (e) {
        // v3.29 the row's own buttons and related rows, v3.34 every item link: the window's next step
        if (state.dwin && detailContentClick(e)) return;
        var link = e.target.closest(ITEM_LINK);
        if (link) {
          openLink(link);
          return;
        }
        var argBtn = e.target.closest('[data-trg-arg]');
        if (argBtn) {
          trgOpenArg(argBtn);
          return;
        }
        if (e.target.closest('[data-isc-more], [data-ai-more]')) {
          state.winMore();
          return;
        }
        // Button modal: a set row / function address steps one screen deeper inside the same modal
        var bmSet = state.btnModal ? e.target.closest('[data-bm-set]') : null;
        if (bmSet) {
          var bIdx = parseInt(bmSet.getAttribute('data-bm-btn') || '', 10);
          bmPush({ kind: 'set', id: bmSet.getAttribute('data-bm-set'), btnIdx: Number.isFinite(bIdx) ? bIdx : -1 });
          return;
        }
        var bmFn = state.btnModal ? e.target.closest('[data-bm-fn]') : null;
        if (bmFn) {
          bmPush({ kind: 'fn', addr: parseHexVal(bmFn.getAttribute('data-bm-fn')) });
          return;
        }
        var copyChip = e.target.closest('[data-copy]');
        if (copyChip) copyFrom(copyChip);
      });
      els.commonModalToolbar.addEventListener('click', function (e) {
        var m = state.btnModal;
        if (!m) return;
        var tabBtn = e.target.closest('[data-bm-tab]');
        if (tabBtn) {
          var tab = tabBtn.getAttribute('data-bm-tab');
          if (tab !== m.tab) {
            m.tab = tab;
            m.listScroll = 0;
            bmRender();
          }
          return;
        }
        var useBtn = e.target.closest('[data-bm-use]');
        if (useBtn) {
          var use = useBtn.getAttribute('data-bm-use');
          m.fnUse = m.fnUse === use ? 'all' : use;
          m.listScroll = 0;
          bmRender();
        }
      });
    }

    // Filter modal
    els.filterModalOpen.addEventListener('click', openFilterModal);
    els.filterModalClose.addEventListener('click', closeFilterModal);
    els.filterModal.addEventListener('click', function (e) {
      if (e.target === els.filterModal) closeFilterModal();
    });

    els.filterModalBody.addEventListener('click', function (e) {
      if (e.target.id === 'modal-include-unsupported') {
        if (state.modalDraft) {
          state.modalDraft.cats.add('unsupported');
          state.modalDraft._autoExpandedCats = false;
          syncModalUI();
        }
        return;
      }
      var pill = e.target.closest('.m-pill[data-val]');
      if (!pill || pill.disabled || !state.modalDraft) return;
      var groupEl = pill.closest('.modal-opts[data-filter-group]');
      if (!groupEl) return;
      var g = groupEl.getAttribute('data-filter-group');
      var val = pill.getAttribute('data-val');
      var d = state.modalDraft;

      if (g === 'cats') {
        d._autoExpandedCats = false;
        if (val === '__all__') {
          d.cats = new Set();
        } else {
          if (d.cats.has(val)) d.cats.delete(val);
          else d.cats.add(val);
        }
      } else if (g === 'perms') {
        if (d.perms.has(val)) {
          d.perms.delete(val);
          if (d.perms.size === 0 && d._autoExpandedCats && !d.storageOnly && d.cats.size === 0 && state.navType === 'all') {
            d.cats = new Set(['game']);
            d._autoExpandedCats = false;
          }
        } else {
          d.perms.add(val);
          if (isDefaultCats(d.cats)) {
            var permProbe = cloneFilters(d);
            permProbe.perms = new Set([val]);
            if (countMatchesIn(getScopeQueryRows(), permProbe) === 0) {
              d.cats = new Set();
              d._autoExpandedCats = true;
            }
          }
        }
      } else if (g === 'feats') {
        d[val] = !d[val];
        // 변수 저장용: storage rows sit in every 종류, so on it widens the default 기본 to 전체 and off it narrows back
        if (val === 'storageOnly') {
          if (d.storageOnly) {
            if (d.cats.size === 1 && d.cats.has('game')) {
              d.cats = new Set();
              d._autoExpandedCats = true;
            }
          } else if (d._autoExpandedCats && d.perms.size === 0) {
            if (d.cats.size === 0 && state.navType === 'all') d.cats = new Set(['game']);
            d._autoExpandedCats = false;
          }
        }
      } else if (g === 'ptr') {
        d.ptrFilter = val;
      } else if (g === 'minSize') {
        d.minSize = parseInt(val, 10) || 0;
      } else if (g === 'sync') {
        d.syncFilter = (val === 'local' && d.syncFilter !== 'local') ? 'local' : 'all';
      } else if (g === 'euddb') {
        d.euddbFilter = val;
      }
      syncModalUI();
    });

    els.filterModalReset.addEventListener('click', function () {
      state.modalDraft = defaultFiltersForScope(state.navType);
      state.modalDraft._autoExpandedCats = false;
      syncModalUI();
    });

    els.filterModalApply.addEventListener('click', applyModalDraft);

    // Column sort
    document.querySelector('.addr-table thead').addEventListener('click', function (e) {
      var btn = e.target.closest('.sort-btn[data-sort]');
      if (!btn) return;
      state.autoSortForStorage = false;
      var rel = relevanceOn();  // a header pressed over the relevance order starts that sort fresh
      if (state.sortBeforeQuery) state.sortBeforeQuery.picked = true;  // v3.23: the reader's sort wins over relevance
      var key = btn.getAttribute('data-sort');
      if (!rel && state.sortKey === key) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortKey = key;
        state.sortDir = (key === 'size' || key === 'perm' || key === 'v') ? 'desc' : 'asc';
      }
      recomputeAndRender();
    });

    // Context bar
    els.contextBar.addEventListener('click', function (e) {
      var viewBtn = e.target.closest('[data-view]');
      if (viewBtn) {
        var mode = viewBtn.getAttribute('data-view');
        if (state.viewMode !== mode) {
          state.viewMode = mode;
          renderContextBar();
          renderActiveView();
          if (state.navType === 'struct') {
            setUrlHash('s-' + state.navId + (mode === 'bytemap' ? ':map' : ''));
          }
          if (mode === 'table' && state.selectedId) {
            ensureRowRenderedAndScroll(state.selectedId, 'center');
          }
          updateStickyOffsets();
        }
        return;
      }
    });

    // Section tabs & section panes (filter, more, copy, owner toggle, related dictionary row)
    els.sectionTabs.addEventListener('click', function (e) {
      var tab = e.target.closest('[data-section]');
      if (tab) openSectionFromTab(tab.getAttribute('data-section'));
    });

    // PC Triggers panel: value-list filter (redraws the list only, so the box keeps focus)
    document.addEventListener('input', function (e) {
      if (!e.target || !e.target.hasAttribute || !e.target.hasAttribute('data-trg-vfilter')) return;
      var op = state.trgOps.get(state.trg.sel);
      var arg = op ? op.args[state.trg.view] : null;
      var host = e.target.closest ? e.target.closest('.trg-aside-body') : e.target.parentNode;
      var box = host ? host.querySelector('.trg-vbody') : null;
      state.trg.vq = e.target.value;
      if (arg && box) box.innerHTML = trgValuesList(arg, state.trg.vq);
    });

    document.addEventListener('input', function (e) {
      var secId = e.target && e.target.getAttribute ? e.target.getAttribute('data-section-filter') : null;
      if (!secId) return;
      state.sectionQuery[secId] = e.target.value;
      state.sectionLimit[secId] = MOBILE_BTNSET_PAGE;
      renderSection(getSection(secId));
    });

    els.commonModalBody.addEventListener('change', function (e) {
      if (e.target.matches('[data-dat-pick], [data-dat-pick-group]')) datPickChange(e.target);
    });
    els.commonModalBody.addEventListener('click', function (e) {
      var only = e.target.closest('[data-dat-pick-only]');
      if (!only) return;
      datSetCols(datCurrent().groups[parseInt(only.getAttribute('data-dat-pick-only'), 10)][1].slice());
      closeCommonModal();
    });
    els.commonModalFooter.addEventListener('click', function (e) {
      if (!e.target.closest('[data-dat-pick-none]')) return;
      datSetCols([]);
      datPickSync();
    });

    document.addEventListener('click', function (e) {
      var clearBtn = e.target && e.target.closest ? e.target.closest('[data-section-clear]') : null;
      if (!clearBtn) return;
      var secId = clearBtn.getAttribute('data-section-clear');
      var refs = state.sectionPanes && state.sectionPanes[secId];
      if (!refs || !refs.filter) return;
      refs.filter.value = '';
      clearBtn.hidden = true;
      state.sectionQuery[secId] = '';
      state.sectionLimit[secId] = MOBILE_BTNSET_PAGE;
      renderSection(getSection(secId));
      refs.filter.focus();
    });

    document.addEventListener('click', function (e) {
      var pane = e.target.closest ? e.target.closest('.section-pane') : null;
      if (!pane) return;
      var sec = getSection(pane.getAttribute('data-section'));
      if (!sec) return;
      if (e.target.closest('[data-sec-side-close]')) {
        closeMobileSidebar();
        return;
      }
      var scopeBtn = e.target.closest('[data-sec-scope]');
      if (scopeBtn) {
        openSecScopeSheet(scopeBtn.getAttribute('data-sec-scope'), scopeBtn);
        return;
      }
      var prevBtn = e.target.closest('[data-sec-prev]');
      if (prevBtn) {
        secNavigateDetail(sec.id, -1);
        return;
      }
      var nextBtn = e.target.closest('[data-sec-next]');
      if (nextBtn) {
        secNavigateDetail(sec.id, 1);
        return;
      }
      var link = e.target.closest(ITEM_LINK);
      if (link) {
        openLink(link);
        return;
      }
      if (sec.id === 'triggers' && trgHandleClick(e)) return;
      if (sec.id === 'dat' && datHandleClick(e)) return;
      if (sec.id === 'tbl' && tblHandleClick(e)) return;
      if (sec.id === 'chk' && chkHandleClick(e)) return;
      if (sec.id === 'iscript' && iscHandleClick(e)) return;
      if (sec.id === 'ai' && aiHandleClick(e)) return;
      var topBtn = e.target.closest('[data-scroll-top]');
      if (topBtn) {
        (datBox() || window).scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      var copyBtn = e.target.closest('[data-copy]');
      if (copyBtn) {
        copyFrom(copyBtn);
        return;
      }
      var moreBtn = e.target.closest('[data-section-more]');
      if (moreBtn) {
        state.sectionLimit[sec.id] = (state.sectionLimit[sec.id] || MOBILE_BTNSET_PAGE) + MOBILE_BTNSET_PAGE;
        renderSection(sec);
      }
    });

    els.calcStrip.addEventListener('click', function (e) {
      var copyBtn = e.target.closest('[data-copy]');
      if (copyBtn) copyText(copyBtn.getAttribute('data-copy'));
    });

    els.tableBody.addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-row-id]');
      if (!tr) return;
      openDetail(tr.getAttribute('data-row-id'), true, tr);
    });

    els.bytemapSection.addEventListener('click', function (e) {
      if (e.target.id === 'bm-clear-filters') {
        clearFiltersKeepingScope();
        return;
      }
      var colsBtn = e.target.closest('[data-bm-cols]');
      if (colsBtn) {
        state.bmColsPref = parseInt(colsBtn.getAttribute('data-bm-cols'), 10) || 'auto';
        renderByteMap();
        return;
      }
      var cell = e.target.closest('.bm-cell[data-row-id]');
      if (!cell) return;
      openDetail(cell.getAttribute('data-row-id'), true, cell);
    });

    els.loadMoreBtn.addEventListener('click', appendTableBatch);

    // Detail controls
    els.detailClose.addEventListener('click', function () { closeDetail(true); });
    if (els.detailBack) els.detailBack.addEventListener('click', function () { closeDetail(true); });
    els.detailBackdrop.addEventListener('click', function () { closeDetail(true); });
    els.detailPrev.addEventListener('click', function () { navigateDetail(-1); });
    els.detailNext.addEventListener('click', function () { navigateDetail(1); });
    if (els.detailMPrev) els.detailMPrev.addEventListener('click', function () { navigateDetail(-1); });
    if (els.detailMNext) els.detailMNext.addEventListener('click', function () { navigateDetail(1); });

    // Horizontal touch swipe between rows (respects <36px Android system back edge!)
    var touchStartX = 0;
    var touchStartY = 0;
    var touchIgnore = false;
    els.detailBody.addEventListener('touchstart', function (e) {
      if (!isMobileLayout() || e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchIgnore = touchStartX < 36 || Boolean(e.target.closest('.info-pre, .vals-table, .detail-table-wrap'));
    }, { passive: true });
    els.detailBody.addEventListener('touchend', function (e) {
      if (touchIgnore || !isMobileLayout() || e.changedTouches.length !== 1) return;
      var dx = e.changedTouches[0].clientX - touchStartX;
      var dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        if (dx < 0) navigateDetail(1);
        else navigateDetail(-1);
      }
    }, { passive: true });

    initDetailResizer();

    els.detailBody.addEventListener('click', function (e) {
      var copyBtn = e.target.closest('[data-copy]');
      if (copyBtn) {
        copyFrom(copyBtn);
        return;
      }
      detailContentClick(e);
    });

    els.detailBody.addEventListener('toggle', lazySourcesToggle, true);
    els.commonModalBody.addEventListener('toggle', lazySourcesToggle, true);

    function scrollPageToTop() {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (els.scrollTopBtn) {
      els.scrollTopBtn.addEventListener('click', scrollPageToTop);
    }
    if (els.mobileScrollTopBtn) {
      els.mobileScrollTopBtn.addEventListener('click', scrollPageToTop);
    }

    window.addEventListener('scroll', syncScrollTopBtn, { passive: true, capture: true });

    // Full Keyboard-First Lookup Loop + Accessibility
    document.addEventListener('keydown', function (e) {
      // v3.24: Ctrl+K (⌘K) opens 전체 검색 in every section
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (els.sectionMenu && !els.sectionMenu.hidden) closeSectionMenu(false);
        gsOpen(document.activeElement);
        return;
      }
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      var inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      var isSearchInput = document.activeElement === els.searchInput;

      if (els.commonModal && !els.commonModal.hidden) {
        if (e.key === 'Tab') {
          handleDialogTabTrap(e, els.commonModal);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeCommonModal();
          return;
        }
        return;
      }

      if (!els.filterModal.hidden) {
        if (e.key === 'Tab') {
          handleDialogTabTrap(e, els.filterModal);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeFilterModal();
          return;
        }
        return;
      }

      if (els.scopeSheet && !els.scopeSheet.hidden) {
        if (e.key === 'Tab') {
          handleDialogTabTrap(e, els.scopeSheet);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeScopeSheet();
          return;
        }
        return;
      }

      if (els.sectionSheet && !els.sectionSheet.hidden) {
        if (e.key === 'Tab') {
          handleDialogTabTrap(e, els.sectionSheet);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeSectionSheet();
          return;
        }
        return;
      }

      if (els.datSheet && !els.datSheet.hidden) {
        if (e.key === 'Tab') {
          handleDialogTabTrap(e, els.datSheet);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeDatSheet();
          return;
        }
        return;
      }

      var openSide = activeSidebarEl();
      if (openSide && openSide.classList.contains('open')) {
        if (e.key === 'Tab') {
          handleDialogTabTrap(e, openSide);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeMobileSidebar();
          return;
        }
        return;
      }

      if (els.sectionMenu && !els.sectionMenu.hidden) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeSectionMenu(true);
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          var smItems = Array.prototype.slice.call(els.sectionMenu.querySelectorAll('.section-menu-item'));
          if (smItems.length) {
            var smIdx = smItems.indexOf(document.activeElement);
            var smNext = e.key === 'Home' ? 0
              : e.key === 'End' ? smItems.length - 1
              : e.key === 'ArrowDown' ? (smIdx < 0 ? 0 : (smIdx + 1) % smItems.length)
              : (smIdx <= 0 ? smItems.length - 1 : smIdx - 1);
            smItems[smNext].focus();
          }
          return;
        }
        return;
      }

      if (e.key === 'Escape') {
        var escRefs = state.section !== 'dict' && state.sectionPanes ? state.sectionPanes[state.section] : null;
        var isEscSecFilter = Boolean(escRefs && escRefs.filter && document.activeElement === escRefs.filter);
        if (!els.legendPopover.hidden) {
          e.preventDefault();
          closeLegend();
        } else if (isSidebarOpen()) {
          e.preventDefault();
          closeMobileSidebar();
        } else if (state.section === 'dict' && !els.detailPanel.hidden) {
          e.preventDefault();
          closeDetail(true);
        } else if (state.section !== 'dict' && secHasDetail(state.section)) {
          e.preventDefault();
          closeSecDetail(state.section, true);
        } else if (isSearchInput) {
          els.searchInput.blur();
        } else if (isEscSecFilter) {
          escRefs.filter.blur();
        }
        return;
      }

      if (state.section !== 'dict') {
        if (e.key === 'Enter' && tag === 'TR' && (e.target.hasAttribute('data-trg-op') || e.target.hasAttribute('data-dat-row') || e.target.hasAttribute('data-tbl-row') || e.target.hasAttribute('data-chk-sec') || e.target.hasAttribute('data-isc-script') || e.target.hasAttribute('data-isc-opl') || e.target.hasAttribute('data-ai-script') || e.target.hasAttribute('data-ai-opl'))) {
          e.preventDefault();
          e.target.click();
          return;
        }
        var secRefs = state.sectionPanes && state.sectionPanes[state.section];
        var isSecFilter = Boolean(secRefs && secRefs.filter && document.activeElement === secRefs.filter);
        if (e.key === '[' && !inInput && !e.ctrlKey && !e.metaKey && !e.altKey && isSidebarPinned() && secRefs && secRefs.side) {
          e.preventDefault();
          setDesktopSidebarCollapsed(!document.body.classList.contains('sidebar-collapsed'));
          return;
        }
        if (e.key === '/' && !inInput && !e.ctrlKey && !e.metaKey && !e.altKey && secRefs && secRefs.filter && !secRefs.filter.hidden) {
          e.preventDefault();
          secRefs.filter.focus();
          secRefs.filter.select();
          return;
        }
        if (!els.legendPopover.hidden) return;
        if ((isSecFilter || !inInput) && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.key === 'ArrowDown') {
            if (secActiveList(state.section).length) {
              e.preventDefault();
              secMoveKeyboardFocus(state.section, 1);
            }
            return;
          }
          if (e.key === 'ArrowUp') {
            if (secActiveList(state.section).length) {
              e.preventDefault();
              secMoveKeyboardFocus(state.section, -1);
            }
            return;
          }
          if (e.key === 'Enter' && (isSecFilter || (tag !== 'BUTTON' && tag !== 'A' && tag !== 'SUMMARY'))) {
            var eList = secActiveList(state.section);
            if (eList.length) {
              e.preventDefault();
              var fk = state.sectionFocus && state.sectionFocus[state.section];
              var pickItem = eList[0];
              if (fk) {
                for (var ei = 0; ei < eList.length; ei++) {
                  if (secItemKey(state.section, eList[ei]) === fk) { pickItem = eList[ei]; break; }
                }
              }
              var sOpener = isSecFilter ? secRefs.filter : document.activeElement;
              if (isSecFilter) secRefs.filter.blur();
              var sSpec = secItemToSpec(state.section, pickItem);
              if (sSpec !== null) secOpenItem(state.section, sSpec, true, sOpener);
            }
          }
        }
        return;
      }

      if (e.key === '/' && !inInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        els.searchInput.focus();
        els.searchInput.select();
        return;
      }

      if (!els.legendPopover.hidden) return;

      if ((isSearchInput || !inInput) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          moveKeyboardFocus(1);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          moveKeyboardFocus(-1);
          return;
        }
        if (e.key === 'Enter' && (isSearchInput || (tag !== 'BUTTON' && tag !== 'A' && tag !== 'SUMMARY'))) {
          if (state.filteredRows.length > 0) {
            e.preventDefault();
            var targetId = (state.focusedId && state.filteredRows.some(function (r) { return r.id === state.focusedId; }))
              ? state.focusedId
              : state.filteredRows[0].id;
            var openerEl = isSearchInput ? els.searchInput : document.activeElement;
            if (isSearchInput) els.searchInput.blur();
            openDetail(targetId, true, openerEl);
          }
          return;
        }
      }

      if (!inInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === '[' && isSidebarPinned()) {
          e.preventDefault();
          setDesktopSidebarCollapsed(!document.body.classList.contains('sidebar-collapsed'));
          return;
        }
        if (e.key === 'c' || e.key === 'C') {
          var cRow = state.rowById.get(state.selectedId || state.focusedId);
          if (cRow && cRow._hex) {
            e.preventDefault();
            copyText(cRow._hex);
          }
          return;
        }
        if (e.key === 'e' || e.key === 'E') {
          var eRow = state.rowById.get(state.selectedId || state.focusedId);
          if (eRow && eRow._addr !== null) {
            e.preventDefault();
            copyText(String(toEpd(eRow._addr).epd));
          }
        }
      }
    });

    window.addEventListener('resize', function () {
      if (isSidebarOpen() && (isMobileLayout() || isSidebarPinned())) {
        closeOverlayDirect('sidebar', false);
      }
      var nowMobile = isMobileLayout();
      if (nowMobile !== state.wasMobile) {
        state.wasMobile = nowMobile;
        syncSearchPlaceholder();
        renderFilterState();
        renderMobileScopeBar();
        syncControlsSubVisibility();
        if (state.section !== 'dict') renderSection(getSection(state.section));
      }
      // Sections draw one list form (rows <= 720px, table above): redraw when the width crosses that line
      if (state.section === 'dat' && trgIsCompact() !== state.dat.compact) renderSection(getSection('dat'));
      if (state.section === 'tbl' && trgIsCompact() !== state.tbl.compact) renderSection(getSection('tbl'));
      else if (state.section === 'tbl' && state.tbl.sel > 0) tblSyncExpand();
      if (state.section === 'chk' && trgIsCompact() !== state.chk.compact) renderSection(getSection('chk'));
      if (state.section === 'iscript' && trgIsCompact() !== state.isc.compact) renderSection(getSection('iscript'));
      if (state.section === 'ai' && trgIsCompact() !== state.ai.compact) renderSection(getSection('ai'));
      syncLayoutClasses();
      if (els.sectionMenu && !els.sectionMenu.hidden && (!els.sectionMenuBtn || els.sectionMenuBtn.offsetParent === null)) {
        closeSectionMenu(false);
      }
      positionLegendPopover();
      updateStickyOffsets();
      if (state.navType === 'struct' && state.viewMode === 'bytemap') {
        if (getByteMapCols() !== state.lastBmCols) {
          renderByteMap();
        }
      }
    });

    window.addEventListener('popstate', function (e) {
      if (state.xsecBackSec) setXsecBack('');
      // v3.23: one stepped screen of the common modal back (the screen before it, as its ‹ name button does)
      if (state.modalSteps && state.modalSteps.length && els.commonModal && !els.commonModal.hidden &&
          ((e.state && e.state.modalStep) || 0) < state.modalSteps.length) {
        // v3.29: a jump back over several steps (a screen already in the dictionary window's line) takes each in turn
        var toStep = (e.state && e.state.modalStep) || 0;
        state.modalBackNav = true;
        try {
          while (state.modalSteps.length > toStep) state.modalSteps.pop()();
        } finally { state.modalBackNav = false; }
        return;
      }
      // TBL / DAT entries written by a step between the two details redraw that view (xsecGo)
      if (e.state && e.state.xsec && getSection(e.state.xsec.sec)) {
        xsecShow(e.state.xsec, null, false, e.state);
        return;
      }
      var targetDepth = (e.state && typeof e.state.depth === 'number') ? e.state.depth : 0;
      if (state.overlayStack.length > targetDepth) {
        while (state.overlayStack.length > targetDepth) {
          var top = state.overlayStack[state.overlayStack.length - 1];
          closeOverlayDirect(top.type, true);
        }
        // A detail opened from another section returns to that section
        var backRaw = decodeURIComponent((window.location.hash || '').replace(/^#/, '')).trim();
        var backParsed = parseSectionHash(backRaw);
        if (backParsed && backParsed.sec !== state.section) applyHashFromLocation();
        else if (!backParsed && state.section !== 'dict') applyHashFromLocation();
        return;
      }
      if (e.state && typeof e.state.jumpIndex === 'number') {
        state.detailJumpCount = e.state.jumpIndex;
      } else {
        state.detailJumpCount = 0;
      }
      applyHashFromLocation();
    });

    window.addEventListener('hashchange', applyHashFromLocation);

    if ('ResizeObserver' in window) {
      stickyObserver = new ResizeObserver(function () {
        updateStickyOffsets();
        if (state.navType === 'struct' && state.viewMode === 'bytemap' && state.bmColsPref === 'auto') {
          if (getByteMapCols() !== state.lastBmCols) {
            renderByteMap();
          }
        }
      });
      if (els.topbar) stickyObserver.observe(els.topbar);
      if (els.controlsBar) stickyObserver.observe(els.controlsBar);
      if (els.contextBar) stickyObserver.observe(els.contextBar);
      if (els.dictXsecBack) stickyObserver.observe(els.dictXsecBack);
      if (els.workspace) stickyObserver.observe(els.workspace);
    }

    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting && !els.tableSection.hidden) {
            appendTableBatch();
          }
        }
      }, { rootMargin: '320px 0px' });
      observer.observe(els.scrollSentinel);
    }
  }

  function resetAllFilters() {
    state.navType = 'all';
    state.navId = '';
    state.viewMode = 'table';
    state.mobileCtxOpen = false;
    state.cats = new Set(['game']);
    state.perms = new Set();
    state.storageOnly = false;
    state.cautionOnly = false;
    state.effectOnly = false;
    state.dynOnly = false;
    state.unverifiedOnly = false;
    state.ptrFilter = 'all';
    state.minSize = 0;
    state.syncFilter = 'all';
    state.euddbFilter = 'all';
    state.autoSortForStorage = false;
    state.autoExpandedCatsForStorage = false;
    state.query = '';
    state.sortKey = 'addr';
    state.sortDir = 'asc';
    state.focusedId = null;
    state.section = 'dict';
    setXsecBack('');
    applySectionVisibility();
    renderSectionTabs();
    els.searchInput.value = '';
    detachDetailOverlays();
    closeOverlayDirect('detail', false);
    setUrlHash('');
    renderSidebar();
    recomputeAndRender();
  }

  function initDomRefs() {
    els.topbar = $('topbar');
    els.workspace = $('workspace');
    els.controlsBar = $('controls-bar');
    els.dictXsecBack = $('dict-xsec-back');
    els.editionBadge = $('edition-badge');
    els.brandReset = $('brand-reset');
    els.desktopSidebarToggle = $('desktop-sidebar-toggle');
    els.legendToggle = $('legend-toggle');
    els.gsToggle = $('gs-toggle');
    els.legendPopover = $('legend-popover');
    els.legendDict = els.legendPopover ? els.legendPopover.querySelector('.legend-content:not(#legend-sec)') : null;
    els.legendSec = $('legend-sec');
    els.legendBackdrop = $('legend-backdrop');
    els.legendClose = $('legend-close');
    els.themeToggle = $('theme-toggle');
    els.themeLabel = $('theme-label');
    els.themeIconMoon = $('theme-icon-moon');
    els.themeIconSun = $('theme-icon-sun');

    els.sidebar = $('sidebar');
    els.sidebarToggle = $('sidebar-toggle');
    els.sidebarClose = $('sidebar-close');
    els.sidebarBackdrop = $('sidebar-backdrop');
    els.navAll = $('nav-all');
    els.navAllCount = $('nav-all-count');
    els.navStructs = $('nav-structs');
    els.navDatsSection = $('nav-dats-section');
    els.navDats = $('nav-dats');
    els.navGroups = $('nav-groups');

    els.searchRow = $('search-row');
    els.searchInput = $('search-input');
    els.searchClear = $('search-clear');
    els.controlsSub = $('controls-sub');
    els.calcStrip = $('calc-strip');
    els.filterModalOpen = $('filter-modal-open');
    els.filterBadge = $('filter-badge');
    els.activeChips = $('active-chips');
    els.resultCount = $('result-count');
    els.mobileScopeBar = $('mobile-scope-bar');
    els.mobileScopeBack = $('mobile-scope-back');
    els.mobileScopeSlash = $('mobile-scope-slash');
    els.mobileScopeBtn = $('mobile-scope-btn');
    els.mobileScopeLabel = $('mobile-scope-label');
    els.mobileScopeCount = $('mobile-scope-count');
    els.mobileViewSeg = $('mobile-view-seg');
    els.mobileCtxInfoBtn = $('mobile-ctx-info-btn');
    els.mobileCtxDrawer = $('mobile-ctx-drawer');
    els.mobileSortBtn = $('mobile-sort-btn');

    els.scopeSheet = $('scope-sheet');
    els.scopeSheetClose = $('scope-sheet-close');
    els.scopeSheetBody = $('scope-sheet-body');

    els.filterModal = $('filter-modal');
    els.filterModalClose = $('filter-modal-close');
    els.filterModalBody = $('filter-modal-body');
    els.filterModalReset = $('filter-modal-reset');
    els.filterModalApply = $('filter-modal-apply');
    els.modalMatchCount = $('modal-match-count');
    els.modalEuddbDetails = $('modal-euddb-details');
    els.modalEuddbActiveTag = $('modal-euddb-active-tag');
    els.modalEuddbHint = $('modal-euddb-hint');
    els.featEffectOnly = $('feat-effect-only');
    els.featDynOnly = $('feat-dyn-only');
    els.featUnverifiedOnly = $('feat-unverified-only');

    els.commonModal = $('common-modal');
    els.commonModalDialog = $('common-modal-dialog');
    els.commonModalClose = $('common-modal-close');
    els.commonModalBack = $('common-modal-back');
    els.commonModalTitle = $('common-modal-title');
    els.commonModalBadge = $('common-modal-badge');
    els.commonModalMeta = $('common-modal-meta');
    els.commonModalSubtitle = $('common-modal-subtitle');
    els.commonModalToolbar = $('common-modal-toolbar');
    els.commonModalBody = $('common-modal-body');
    els.commonModalFooter = $('common-modal-footer');

    els.contextBar = $('context-bar');
    els.sectionTabs = $('section-tabs');
    els.sectionMenuWrap = $('section-menu-wrap');
    els.sectionMenuBtn = $('section-menu-btn');
    els.sectionMenuLabel = $('section-menu-label');
    els.sectionMenu = $('section-menu');
    els.sectionSwitch = $('section-switch');
    els.sectionSwitchLabel = $('section-switch-label');
    els.sectionSheet = $('section-sheet');
    els.sectionSheetClose = $('section-sheet-close');
    els.sectionSheetBody = $('section-sheet-body');
    els.datSheet = $('dat-sheet');
    els.datSheetTitle = $('dat-sheet-title');
    els.datSheetClose = $('dat-sheet-close');
    els.datSheetBody = $('dat-sheet-body');
    els.appShell = $('section-dict');

    els.bytemapSection = $('bytemap-section');
    els.tableSection = $('table-section');
    els.statusBanner = $('status-banner');
    els.addrTable = $('addr-table');
    els.tableBody = $('table-body');
    els.tableEmpty = $('table-empty');
    els.loadMoreBar = $('load-more-bar');
    els.loadMoreStatus = $('load-more-status');
    els.loadMoreBtn = $('load-more-btn');
    els.scrollSentinel = $('scroll-sentinel');

    els.detailBackdrop = $('detail-backdrop');
    els.detailPanel = $('detail-panel');
    els.detailResizer = $('detail-resizer');
    els.detailPrev = $('detail-prev');
    els.detailNext = $('detail-next');
    els.detailPos = $('detail-pos');
    els.detailClose = $('detail-close');
    els.detailBack = $('detail-back');
    els.detailMPrev = $('detail-m-prev');
    els.detailMNext = $('detail-m-next');
    els.detailMPos = $('detail-m-pos');
    els.detailBody = $('detail-body');

    els.scrollTopBtn = $('scroll-top-btn');
    els.mobileScrollTopBtn = $('mobile-scroll-top-btn');
    els.toast = $('toast');
  }

  function syncSearchPlaceholder() {
    if (!els.searchInput) return;
    els.searchInput.placeholder = '주소 · EPD · 이름 검색';
  }

  function updateStaticLabelsFromStats() {
    syncSearchPlaceholder();
  }

  function boot() {
    initDomRefs();
    initLang();
    initColors();
    gsInit();
    keysInit();
    buildSectionPanes();
    renderSectionTabs();
    syncThemeButton();
    if (document.documentElement.classList.contains('sidebar-collapsed-init')) {
      setDesktopSidebarCollapsed(true);
    }
    bindEvents();

    fetch('./dict.json')
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        preprocessData(data);
        applyEditionMode();
        updateStaticLabelsFromStats();
        renderSidebar();
        recomputeAndRender();
        applyHashFromLocation();
        updateStickyOffsets();
      })
      .catch(function (err) {
        els.resultCount.textContent = '불러오기 실패';
        els.tableEmpty.innerHTML =
          'dict.json 불러오기 실패 (' + esc(err && err.message ? err.message : '오류') + '). ' +
          '로컬 웹 서버에서 열기 필요';
        els.tableEmpty.hidden = false;
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
