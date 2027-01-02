/**
 * typing.js - 타자연습 대결 (Typing Race) GachiStage (.g.W.typing.dark) 실시간 속타전
 * - 어두운 바탕(#1e2227) · 큰 문장(맞은 글자 흰색, 틀린 글자 즉시 밑줄 강조, 커서) · 수평 진행률 바
 * - 붙여넣기 4중 차단(paste / drop / beforeinput / 단일 입력 4글자 초과 점프 차단)
 * - 110개 한국어 문장 풀 탑재 및 느린 게스트 스냅샷 동기화(typing_req_sync) 보장
 */
const TypingGame = (() => {
  'use strict';

  const SENTENCES = [
    '빠른 갈색 여우가 게으른 개를 뛰어 넘었습니다.',
    '우리는 매일 조금씩 성장하고 더 나은 내일을 만들어 갑니다.',
    '별이 빛나는 밤하늘 아래서 우리는 꿈을 꾸며 미래를 그립니다.',
    '인생은 짧고 예술은 길다고 했지만 지금 이 순간이 가장 소중합니다.',
    '청춘이란 인생의 어느 한 시기가 아니라 마음가짐을 가리키는 말입니다.',
    '지식은 힘이고 배움은 우리를 성장시키며 꾸준한 노력은 성공을 이룹니다.',
    '가을의 단풍은 붉고 노랗게 물들어 온 산을 아름답게 수놓고 있었습니다.',
    '친구와 나누는 소소한 이야기와 함께하는 시간이 인생의 큰 행복입니다.',
    '프로그래밍은 창의적인 문제 해결 과정이며 코드 한 줄이 세상을 바꿉니다.',
    '넓은 바다 너머 지평선을 바라보며 새로운 출발을 다짐하는 선원의 이야기.',
    '하늘은 스스로 돕는 자를 돕는다는 말처럼 노력하는 사람에게 기회가 옵니다.',
    '바람이 불어와 나뭇잎을 흔들고 작은 새는 나뭇가지에 앉아 노래를 불렀습니다.',
    '아침 햇살이 창문 너머로 부드럽게 스며들어 조용한 방 안을 밝혀 주었습니다.',
    '천 리 길도 한 걸음부터 시작한다는 속담처럼 작은 실천이 큰 변화를 만듭니다.',
    '비 온 뒤에 땅이 굳어지듯 어려움을 이겨 내면 마음이 한층 더 단단해집니다.',
    '도서관 창가에 앉아 책장을 넘기는 소리가 오후의 고요함을 채우고 있었습니다.',
    '따뜻한 커피 한 잔의 향기가 피곤한 하루를 기분 좋게 열어 주었습니다.',
    '산 정상에서 내려다본 마을의 불빛은 밤하늘의 별처럼 반짝이고 있었습니다.',
    '봄바람에 흩날리는 벚꽃 잎이 강물 위로 천천히 내려앉아 흘러갔습니다.',
    '여름밤 매미 소리가 그친 뒤 풀벌레 울음소리가 들판 가득 울려 퍼졌습니다.',
    '겨울 아침 하얀 눈이 소복이 쌓인 골목길에 첫 발자국을 남겼습니다.',
    '실수는 누구나 할 수 있지만 그 안에서 배우는 사람이 결국 앞으로 나아갑니다.',
    '오늘 흘린 작은 땀방울이 내일의 자신감과 실력으로 돌아올 것입니다.',
    '좋은 습관 하나를 꾸준히 지키면 일 년 뒤의 모습은 크게 달라져 있습니다.',
    '서두르지 않고 정확하게 한 글자씩 치는 것이 가장 빠르게 완주하는 비결입니다.',
    '어두운 밤이 깊을수록 새벽빛은 더욱 선명하게 다가오기 마련입니다.',
    '마음이 통하는 사람과 걷는 산책길은 짧은 거리라도 오래 기억에 남습니다.',
    '작은 친절 한마디가 누군가의 하루 전체를 환하게 바꿀 수 있습니다.',
    '파도가 밀려왔다 사라지는 백사장에 오래된 조개껍데기가 반짝였습니다.',
    '기차 창밖으로 스쳐 지나가는 푸른 들판과 낮은 언덕이 그림 같았습니다.',
    '시장 골목에서 풍겨 오는 구수한 어묵 국물 냄새가 발걸음을 멈추게 했습니다.',
    '할머니가 정성스레 끓여 주신 된장찌개는 언제 먹어도 마음이 든든합니다.',
    '비 오는 날 창문에 맺힌 빗방울이 또르르 굴러 떨어지는 모습을 바라보았습니다.',
    '새벽 공기를 마시며 공원을 천천히 뛰고 나면 하루가 상쾌하게 시작됩니다.',
    '음악 한 곡이 오래전 잊고 있던 따뜻한 기억을 단숨에 되살려 주었습니다.',
    '사진첩을 넘기다 발견한 어린 시절 웃음소리가 아직도 귀에 선합니다.',
    '새로운 도전을 앞두고 느끼는 설렘과 긴장은 성장의 좋은 신호입니다.',
    '혼자 가면 빨리 갈 수 있지만 함께 가면 훨씬 더 멀리 갈 수 있습니다.',
    '어려운 문제일수록 차근차근 나누어 생각하면 의외로 쉽게 풀리곤 합니다.',
    '오늘 해야 할 일을 미루지 않으면 저녁 시간이 훨씬 여유로워집니다.',
    '정리 정돈된 책상 앞에 앉으면 생각도 자연스럽게 또렷해지기 시작합니다.',
    '맑은 가을 하늘 아래 높이 떠오른 연이 바람을 타고 춤을 추었습니다.',
    '밤기차를 타고 떠나는 여행에는 낮과는 다른 고요한 낭만이 담겨 있습니다.',
    '오랜만에 만난 친구와 밤새 이야기를 나누어도 시간이 모자랐습니다.',
    '직접 만든 따뜻한 빵이 오븐에서 나올 때 집 안 가득 고소한 향이 퍼졌습니다.',
    '손글씨로 적어 보낸 짧은 편지 한 장이 큰 감동을 전해 주었습니다.',
    '작은 화분에 매일 물을 주었더니 어느새 연두색 새싹이 고개를 내밀었습니다.',
    '길가에 피어난 들꽃 하나도 자세히 들여다보면 저마다의 멋을 지니고 있습니다.',
    '구름 사이로 쏟아지는 햇빛 줄기가 바다 위를 은빛으로 물들였습니다.',
    '시간을 아껴 쓰는 사람은 하루를 두 배처럼 알차게 살아갈 수 있습니다.',
    '남의 말을 끝까지 잘 들어 주는 것만으로도 신뢰는 깊어집니다.',
    '복잡한 하루 끝에는 잠시 눈을 감고 깊게 숨을 들이마시는 시간이 필요합니다.',
    '배움에는 나이가 없으며 호기심이 살아 있는 한 언제든 새로 시작할 수 있습니다.',
    '가파른 오르막길 뒤에는 언제나 시원한 바람이 부는 내리막길이 기다립니다.',
    '작은 성공을 스스로 칭찬해 주면 다음 도전을 이어 갈 힘이 생깁니다.',
    '책 한 권을 끝까지 읽고 덮을 때의 뿌듯함은 무엇과도 바꾸기 어렵습니다.',
    '도전하지 않으면 실패도 없지만 동시에 배움과 기쁨도 얻을 수 없습니다.',
    '맑은 시냇물이 돌멩이 사이를 지나며 경쾌한 소리를 내고 흘러갔습니다.',
    '노을이 지는 강변을 따라 자전거를 타니 시원한 바람이 뺨을 스쳤습니다.',
    '우산을 함께 쓰고 걷던 골목길의 추억이 비가 올 때마다 떠오릅니다.',
    '고양이가 따뜻한 햇볕이 드는 창틀 위에서 기지개를 켜며 낮잠을 잤습니다.',
    '강아지가 주인의 발소리를 듣고 현관 앞으로 반갑게 달려 나왔습니다.',
    '밤하늘에 길게 꼬리를 그리며 떨어진 별똥별에 작은 소원을 빌었습니다.',
    '숲속 오솔길을 걸을 때마다 흙냄새와 솔잎 향기가 마음을 편안하게 해 줍니다.',
    '잔잔한 호수 위에 비친 산과 구름이 거울처럼 또렷하게 나타났습니다.',
    '오래된 골목 서점에서 우연히 찾은 책이 인생의 방향을 바꾸기도 합니다.',
    '비행기가 구름 위를 날아오르자 끝없는 흰 바다가 눈앞에 펼쳐졌습니다.',
    '등대의 불빛이 짙은 안개 속에서도 배들이 안전하게 돌아오도록 안내했습니다.',
    '뜨거운 여름날 시원한 수박 한 조각이 더위를 단번에 식혀 주었습니다.',
    '겨울밤 군고구마를 호호 불어 먹으며 나누던 웃음소리가 기억납니다.',
    '명절 아침 온 가족이 둘러앉아 떡국을 먹으며 새해 덕담을 나누었습니다.',
    '첫눈이 내리던 날 약속 없이도 광장에 모인 사람들의 얼굴이 밝았습니다.',
    '실패를 두려워하기보다 아무것도 시도하지 않는 것을 더 경계해야 합니다.',
    '정확한 손가락 위치와 리듬을 익히면 타자 속도는 자연스럽게 빨라집니다.',
    '기억은 흐려질 수 있지만 기록으로 남겨 둔 생각은 오래도록 살아남습니다.',
    '한 번의 큰 결심보다 매일 이어 가는 작은 노력이 더 강한 힘을 냅니다.',
    '감사하는 마음을 표현하면 주변의 관계가 한결 따뜻하고 부드러워집니다.',
    '다른 사람과 비교하기보다 어제의 나보다 나아졌는지를 살펴보는 편이 좋습니다.',
    '좋은 질문 하나가 백 가지 대답보다 더 깊은 깨달음을 이끌어 냅니다.',
    '서로 다른 의견이 모여 토론할 때 더 나은 해결책이 탄생하곤 합니다.',
    '바쁜 일상 속에서도 하늘을 한 번 올려다보는 여유를 잃지 말아야 합니다.',
    '맑은 종소리가 고요한 산사 마당에 울려 퍼지며 마음을 차분하게 했습니다.',
    '어린 시절 종이비행기를 접어 날리던 운동장이 여전히 눈앞에 선합니다.',
    '우체통에 넣은 엽서가 바다 건너 친구에게 무사히 도착하기를 바랐습니다.',
    '시계 초침 소리가 유난히 크게 들리는 밤에는 생각이 더욱 깊어집니다.',
    '벽난로 앞에서 타닥거리는 장작 소리를 들으며 오래된 소설을 읽었습니다.',
    '비눗방울이 무지개 빛깔을 띠며 햇살 속으로 천천히 떠올랐습니다.',
    '소나기가 지나간 뒤 동쪽 하늘에 선명한 쌍무지개가 걸렸습니다.',
    '기분 좋은 칭찬 한마디는 얼어 있던 마음도 순식간에 녹여 줍니다.',
    '약속 시간을 지키는 작은 태도가 그 사람의 믿음을 보여 주는 척도입니다.',
    '정직하게 쌓아 올린 실력은 어떤 순간에도 흔들리지 않는 버팀목이 됩니다.',
    '누군가의 노력을 알아봐 주는 따뜻한 시선이 세상을 더 살기 좋게 만듭니다.',
    '어젯밤 꾸었던 신기한 꿈 이야기를 아침 식탁에서 웃으며 나누었습니다.',
    '시원한 바닷바람이 불어오는 방파제 끝에서 갈매기 떼를 바라보았습니다.',
    '높은 빌딩 사이로 비치는 저녁노을이 도심의 풍경을 따뜻하게 감쌌습니다.',
    '오래된 카세트테이프를 재생하자 익숙한 전주가 방 안을 가득 채웠습니다.',
    '직접 그린 작은 그림을 벽에 걸어 두니 방 분위기가 한결 밝아졌습니다.',
    '주말 아침 늦잠을 자고 일어나 천천히 차를 우리는 시간이 참 좋습니다.',
    '처음 배우는 악기라도 매일 조금씩 연습하면 어느새 한 곡을 연주하게 됩니다.',
    '달빛이 은은하게 비치는 마당에 앉아 시원한 밤공기를 마셨습니다.',
    '눈앞의 결과에만 조급해하지 않고 과정을 즐길 줄 아는 사람이 오래 갑니다.',
    '작은 메모장에 적어 둔 아이디어들이 모여 멋진 작품의 씨앗이 되었습니다.',
    '길었던 하루를 무사히 마친 나 자신에게 수고했다고 말해 주는 밤입니다.',
    '푸른 바다 위를 미끄러지듯 나아가는 하얀 돛단배가 한 폭의 그림 같았습니다.',
    '안개가 걷히며 드러난 아침 산맥의 능선이 웅장하고 고요했습니다.',
    '따스한 봄 햇살 아래 벤치에 앉아 지나가는 구름을 한참 바라보았습니다.',
    '새로운 계절이 올 때마다 옷장을 정리하며 마음도 함께 가다듬곤 합니다.',
    '정성껏 만든 요리를 소중한 사람과 나누어 먹는 기쁨은 참 큽니다.',
    '마지막 한 글자까지 집중력을 유지하면 짜릿한 역전승도 충분히 가능합니다.',
    '오늘의 연습이 내일의 자신감으로 이어져 어떤 문장도 거침없이 쳐 낼 것입니다.'
  ];

  let _container = null;
  let _stageEl = null;
  let _onGlobalKeyDown = null;
  let _onResult = null;
  let _context = null;

  let MAX_ROUNDS = 3;
  let myId = '';
  let isHost = false;
  let sentence = '';
  let myTyped = '';
  let gameOver = false;
  let roundOver = false;
  let myDone = false;
  let playersList = [];
  let playersProgress = {};

  let currentRound = 1;
  let roundWins = {};
  let usedSentences = new Set();
  let pasteWarnActive = false;
  let roundWinnerBanner = null; // { winnerName, iWon, isFinal }

  let _reqSyncTimer = null;
  let _roundTimer = null;
  let _finishTimer = null;
  let _pasteWarnTimer = null;

  function _clearTimers() {
    if (_reqSyncTimer) { clearInterval(_reqSyncTimer); _reqSyncTimer = null; }
    if (_roundTimer) { clearTimeout(_roundTimer); _roundTimer = null; }
    if (_finishTimer) { clearTimeout(_finishTimer); _finishTimer = null; }
    if (_pasteWarnTimer) { clearTimeout(_pasteWarnTimer); _pasteWarnTimer = null; }
  }

  function _escapeHtml(str) {
    if (window.GachiStage && typeof window.GachiStage.escapeHtml === 'function') {
      return window.GachiStage.escapeHtml(str);
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function _isDevMode() {
    return Boolean(_context && _context.isDevMode);
  }

  function _isSpectator() {
    return Boolean(_context && _context.isSpectator && !_isDevMode());
  }

  function _playKeySfx(isBackspace) {
    try {
      if (typeof Sound === 'undefined') return;
      if (typeof Sound.play === 'function') {
        Sound.play(isBackspace ? 'type.fix' : 'type.key');
      } else if (typeof Sound.playTypeKey === 'function') {
        Sound.playTypeKey();
      }
    } catch (err) {
      console.warn('[Typing] key sfx warn:', err);
    }
  }

  function _playRoundSfx(iWon) {
    try {
      if (typeof Sound === 'undefined') return;
      if (iWon && typeof Sound.playWin === 'function') Sound.playWin();
      else if (!iWon && typeof Sound.playPop === 'function') Sound.playPop();
    } catch (err) {
      console.warn('[Typing] round sfx warn:', err);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     초기화 & 정리
     ═══════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _clearTimers();
    _container = container;
    _onResult = onResult;
    _context = context || {};

    isHost = Boolean((_context && (_context.isHost || _context.isDevMode)) || (typeof P2P !== 'undefined' && P2P.isHost()));
    myId = String((_context && _context.myId) || (typeof P2P !== 'undefined' && P2P.getMyId()) || (_isDevMode() ? 'dev-player' : 'me'));
    MAX_ROUNDS = (_context && typeof _context.targetRounds === 'number')
      ? Math.max(1, Math.min(20, _context.targetRounds))
      : 3;

    currentRound = 1;
    sentence = '';
    myTyped = '';
    gameOver = false;
    roundOver = false;
    myDone = false;
    pasteWarnActive = false;
    roundWinnerBanner = null;
    usedSentences = new Set();

    playersList = (Array.isArray(_context.players) && _context.players.length > 0)
      ? [..._context.players]
      : [{ id: myId, name: _context.myNickname || '호스트', isHost: true }];

    playersProgress = {};
    roundWins = {};
    playersList.forEach((p) => {
      playersProgress[String(p.id)] = { name: p.name, percent: 0, typed: '' };
      roundWins[String(p.id)] = 0;
    });

    _buildLayout();
    _renderAll();

    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
      P2P.onMessage(_onMessage);
    }

    if (isHost) {
      const picked = _pickSentence();
      if (!_isDevMode() && typeof P2P !== 'undefined') {
        P2P.send({ type: 'typing_sentence', sentence: picked, round: currentRound, maxRounds: MAX_ROUNDS });
      }
      _setupSentence(picked);
    } else if (typeof P2P !== 'undefined') {
      P2P.send({ type: 'typing_req_sync' });
      let reqTries = 0;
      _reqSyncTimer = setInterval(() => {
        if (sentence || gameOver || reqTries >= 8) {
          clearInterval(_reqSyncTimer);
          _reqSyncTimer = null;
          return;
        }
        reqTries += 1;
        P2P.send({ type: 'typing_req_sync' });
      }, 800);
    }
  }

  function destroy() {
    gameOver = true;
    _clearTimers();
    if (_onGlobalKeyDown) {
      document.removeEventListener('keydown', _onGlobalKeyDown, true);
      _onGlobalKeyDown = null;
    }
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
    }
    _stageEl = null;
  }

  function _pickSentence() {
    const available = SENTENCES.filter((s) => !usedSentences.has(s));
    const pool = available.length > 0 ? available : SENTENCES;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    usedSentences.add(picked);
    return picked;
  }

  /* ═══════════════════════════════════════════════════════════════
     GachiStage (.g.W.typing.dark) 레이아웃
     ═══════════════════════════════════════════════════════════════ */
  function _buildLayout() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="g W typing dark" id="typing-stage">
        <div class="in">
          <header class="hd">
            <h1>타자연습 대결<span id="ty-round-sub">${currentRound}라운드 / ${MAX_ROUNDS}</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>

          <div class="op" id="ty-op-rail"></div>

          <main class="md" id="ty-md">
            <div class="ty">
              <p id="typing-prompt">문장을 준비하고 있어요...</p>
              <div class="ln" id="typing-progress-lanes"></div>
            </div>
          </main>

          <footer class="ac" id="ty-ac">
            <div class="tt">
              <h2 id="ty-ac-title">문장을 따라 치세요</h2>
              <p id="ty-ac-sub">바로 키보드로 입력하면 위 문장에 표시돼요.</p>
            </div>
          </footer>
          <input type="text" class="ty-hidden-input" id="typing-input"
            aria-label="문장 입력"
            autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" disabled />
        </div>
      </div>
    `;

    _stageEl = _container.querySelector('#typing-stage');
    if (window.GachiStage && _stageEl) {
      window.GachiStage.bindHeaderActions(_stageEl, { onRules: _openRules });
    }

    const inputEl = _stageEl && _stageEl.querySelector('#typing-input');
    const mdEl = _stageEl && _stageEl.querySelector('#ty-md');
    const focusHiddenInput = () => {
      if (!inputEl || inputEl.disabled || gameOver || roundOver || _isSpectator()) return;
      if (document.activeElement !== inputEl) {
        inputEl.focus({ preventScroll: true });
      }
    };
    if (mdEl) {
      mdEl.addEventListener('pointerdown', () => focusHiddenInput());
    }
    if (_onGlobalKeyDown) {
      document.removeEventListener('keydown', _onGlobalKeyDown, true);
    }
    _onGlobalKeyDown = (e) => {
      if (gameOver || roundOver || _isSpectator() || !inputEl || inputEl.disabled) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const active = document.activeElement;
      if (active && active !== inputEl) {
        const tag = active.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) return;
        if (active.closest('.overlay:not(.hidden), .g-rules-backdrop:not(.hidden)')) return;
      }
      if (e.key === 'Backspace' || e.key === 'Process' || e.key.length === 1) {
        focusHiddenInput();
      }
    };
    document.addEventListener('keydown', _onGlobalKeyDown, true);
    if (inputEl) {
      // 붙여넣기 4중 차단: paste / drop / beforeinput / 길이 급증 감지
      inputEl.addEventListener('paste', (e) => {
        e.preventDefault();
        _triggerPasteBlockedWarning();
      });
      inputEl.addEventListener('drop', (e) => {
        e.preventDefault();
        _triggerPasteBlockedWarning();
      });
      inputEl.addEventListener('beforeinput', (e) => {
        const t = e.inputType || '';
        if (t === 'insertFromPaste' || t === 'insertFromDrop' || t === 'insertFromYank') {
          e.preventDefault();
          _triggerPasteBlockedWarning();
        }
      });
      inputEl.addEventListener('input', _onInput);
    }
  }

  function _openRules() {
    if (!window.GachiStage || !_stageEl) return;
    window.GachiStage.openRulesModal(_stageEl, {
      id: 'ty-rules-modal',
      title: '타자연습 대결 규칙',
      sections: [
        {
          heading: '진행 방식',
          lines: [
            '화면에 나온 문장을 오타 없이 끝까지 가장 먼저 입력한 사람이 그 라운드를 이겨요.',
            '모든 라운드가 끝나면 가장 많이 이긴 사람이 최종 우승해요.'
          ]
        },
        {
          heading: '공정 규칙',
          lines: [
            '복사·붙여넣기 및 드래그 입력은 차단되어 직접 키보드로 쳐야 해요.',
            '틀린 글자는 빨간 밑줄로 바로 표시되며, 고치면 이어서 진행률이 올라가요.'
          ]
        }
      ]
    });
  }

  function _triggerPasteBlockedWarning() {
    pasteWarnActive = true;
    _renderActionText();
    try {
      if (typeof Sound !== 'undefined' && typeof Sound.playWrong === 'function') Sound.playWrong();
    } catch (err) {
      console.warn('[Typing] paste sfx warn:', err);
    }
    if (_pasteWarnTimer) clearTimeout(_pasteWarnTimer);
    _pasteWarnTimer = setTimeout(() => {
      pasteWarnActive = false;
      _pasteWarnTimer = null;
      _renderActionText();
    }, 2200);
  }

  /* ═══════════════════════════════════════════════════════════════
     문장 준비 · 입력 판정 · 라운드 처리
     ═══════════════════════════════════════════════════════════════ */
  function _setupSentence(sent) {
    if (!sent) return;
    if (_reqSyncTimer) { clearInterval(_reqSyncTimer); _reqSyncTimer = null; }
    sentence = sent;
    myTyped = '';
    myDone = false;
    roundOver = false;
    pasteWarnActive = false;
    roundWinnerBanner = null;

    playersList.forEach((p) => {
      const pid = String(p.id);
      if (!playersProgress[pid]) playersProgress[pid] = { name: p.name, percent: 0, typed: '' };
      playersProgress[pid].percent = 0;
      playersProgress[pid].typed = '';
    });

    const inputEl = _stageEl && _stageEl.querySelector('#typing-input');
    if (inputEl) {
      inputEl.value = '';
      inputEl.disabled = _isSpectator();
      inputEl.placeholder = _isSpectator() ? '관전 중이에요' : '문장을 그대로 따라 치세요';
      if (!_isSpectator()) setTimeout(() => { if (!gameOver && !roundOver) inputEl.focus(); }, 80);
    }

    _renderAll();
  }

  function _countErrors(typedStr, targetStr) {
    let wrong = 0;
    const len = typedStr.length;
    for (let i = 0; i < len; i++) {
      if (i >= targetStr.length || typedStr[i] !== targetStr[i]) {
        wrong += 1;
      }
    }
    return wrong;
  }

  function _onInput() {
    if (gameOver || myDone || roundOver || _isSpectator() || !sentence) return;
    const inputEl = _stageEl && _stageEl.querySelector('#typing-input');
    if (!inputEl) return;

    const rawVal = inputEl.value;
    // 4차 붙여넣기 방어: 한 번의 input 이벤트에서 4글자 초과 급증 시 차단
    if (rawVal.length - myTyped.length > 4) {
      inputEl.value = myTyped;
      _triggerPasteBlockedWarning();
      return;
    }

    const prevLen = myTyped.length;
    myTyped = rawVal;
    pasteWarnActive = false;
    _playKeySfx(myTyped.length < prevLen);

    let correctPrefix = 0;
    for (let i = 0; i < myTyped.length && i < sentence.length; i++) {
      if (myTyped[i] === sentence[i]) correctPrefix += 1;
      else break;
    }
    const percent = sentence.length > 0 ? Math.round((correctPrefix / sentence.length) * 100) : 0;

    _updatePlayerProgress(myId, percent, myTyped);
    _renderPrompt();
    _renderActionText();

    if (!_isDevMode() && typeof P2P !== 'undefined') {
      P2P.send({ type: 'typing_progress', playerId: myId, percent, typed: myTyped });
    }

    if (myTyped === sentence) {
      myDone = true;
      roundOver = true;
      inputEl.disabled = true;
      _updatePlayerProgress(myId, 100, myTyped);

      const meObj = playersList.find((p) => String(p.id) === myId);
      const myName = meObj ? meObj.name : (_context.myNickname || '나');
      if (!_isDevMode() && typeof P2P !== 'undefined') {
        P2P.send({ type: 'typing_done', winnerName: myName, winnerId: myId, round: currentRound });
      }
      _handleRoundWin(myId, myName);
    }
  }

  function _handleRoundWin(winnerId, winnerName) {
    const wid = String(winnerId || '');
    roundWins[wid] = (roundWins[wid] || 0) + 1;

    const iWon = wid === myId;
    roundWinnerBanner = {
      winnerName: winnerName || '상대방',
      iWon,
      isFinal: currentRound >= MAX_ROUNDS
    };

    _playRoundSfx(iWon);
    _renderAll();

    if (isHost) {
      if (_roundTimer) clearTimeout(_roundTimer);
      _roundTimer = setTimeout(() => {
        _roundTimer = null;
        if (gameOver) return;
        if (currentRound < MAX_ROUNDS) {
          currentRound += 1;
          const nextSent = _pickSentence();
          if (!_isDevMode() && typeof P2P !== 'undefined') {
            P2P.send({ type: 'typing_next_round', round: currentRound, sentence: nextSent, maxRounds: MAX_ROUNDS });
          }
          _setupSentence(nextSent);
        } else {
          _finalizeGame();
        }
      }, 2600);
    }
  }

  function _finalizeGame() {
    if (gameOver) return;
    gameOver = true;

    const sorted = [...playersList].sort((a, b) => (roundWins[String(b.id)] || 0) - (roundWins[String(a.id)] || 0));
    const topWins = sorted[0] ? (roundWins[String(sorted[0].id)] || 0) : 0;
    const winners = sorted.filter((p) => (roundWins[String(p.id)] || 0) === topWins);
    const isDraw = winners.length > 1;
    const winner = winners[0] || null;
    const winnerId = winner ? String(winner.id) : '';
    const winnerName = winner ? winner.name : '';

    if (!_isDevMode() && typeof P2P !== 'undefined') {
      P2P.send({ type: 'typing_final', winnerId, winnerName, roundWins, isDraw });
    }

    const iWon = !_isSpectator() && !isDraw && winnerId === myId;
    const reason = isDraw
      ? `공동 우승 (${topWins}승)`
      : (iWon ? `${topWins}승으로 최종 우승했어요!` : `${winnerName}님 우승 (${topWins}승)`);

    if (_finishTimer) clearTimeout(_finishTimer);
    _finishTimer = setTimeout(() => {
      _finishTimer = null;
      if (_onResult) _onResult(isDraw ? 'draw' : iWon, reason);
    }, 1000);
  }

  /* ═══════════════════════════════════════════════════════════════
     UI 렌더링
     ═══════════════════════════════════════════════════════════════ */
  function _renderAll() {
    if (!_stageEl) return;
    _renderHeader();
    _renderPlayersRail();
    _renderPrompt();
    _renderProgressLanes();
    _renderActionText();
  }

  function _renderHeader() {
    const sub = _stageEl && _stageEl.querySelector('#ty-round-sub');
    if (sub) sub.textContent = `${currentRound}라운드 / ${MAX_ROUNDS}`;
  }

  function _renderPlayersRail() {
    const rail = _stageEl && _stageEl.querySelector('#ty-op-rail');
    if (!rail || !window.GachiStage) return;

    rail.innerHTML = playersList.map((p) => {
      const pid = String(p.id);
      const isMe = pid === myId;
      return window.GachiStage.renderPlayerStrip({
        player: p,
        nameOverride: isMe ? '나' : p.name,
        subText: '이긴 판',
        bigHtml: String(roundWins[pid] || 0),
        isTurn: isMe,
        isOut: false
      });
    }).join('');
  }

  function _renderPrompt() {
    const el = _stageEl && _stageEl.querySelector('#typing-prompt');
    if (!el) return;

    if (roundWinnerBanner) {
      el.innerHTML = `
        <span class="ty-round-banner">
          <strong>${roundWinnerBanner.iWon ? '이번 라운드 승리!' : `${_escapeHtml(roundWinnerBanner.winnerName)}님이 먼저 완료했어요!`}</strong>
          <span>${roundWinnerBanner.isFinal ? '최종 결과를 집계하고 있어요.' : '잠시 후 다음 라운드가 시작돼요.'}</span>
        </span>
      `;
      return;
    }

    if (!sentence) {
      el.textContent = '문장을 준비하고 있어요...';
      return;
    }

    let okBuf = '';
    let html = '';
    const flushOk = () => {
      if (okBuf) {
        html += `<span class="ok">${_escapeHtml(okBuf)}</span>`;
        okBuf = '';
      }
    };

    const typedLen = myTyped.length;
    for (let i = 0; i < sentence.length; i++) {
      const targetCh = sentence[i];
      if (i < typedLen) {
        const typedCh = myTyped[i];
        if (typedCh === targetCh) {
          okBuf += targetCh;
        } else {
          flushOk();
          const showCh = typedCh === ' ' ? targetCh : typedCh;
          html += `<span class="bad">${_escapeHtml(showCh)}</span>`;
        }
      } else {
        flushOk();
        if (i === typedLen) {
          html += '<span class="cur" aria-hidden="true"></span>';
        }
        html += _escapeHtml(sentence.slice(i));
        break;
      }
    }
    flushOk();

    // 목표 문장 길이보다 더 길게 입력한 초과 오타도 즉시 표시
    if (typedLen > sentence.length) {
      html += `<span class="bad">${_escapeHtml(myTyped.slice(sentence.length))}</span>`;
    }
    if (typedLen >= sentence.length) {
      html += '<span class="cur" aria-hidden="true"></span>';
    }

    el.innerHTML = html;
  }

  function _renderProgressLanes() {
    const el = _stageEl && _stageEl.querySelector('#typing-progress-lanes');
    if (!el) return;

    const sorted = playersList.map((p) => {
      const pid = String(p.id);
      const pr = playersProgress[pid] || { name: p.name, percent: 0 };
      return { id: pid, name: pid === myId ? '나' : p.name, percent: pr.percent || 0, isMe: pid === myId };
    }).sort((a, b) => b.percent - a.percent);

    el.innerHTML = sorted.map((row) => `
      <div class="${row.isMe ? 'u' : ''}" data-ty-lane="${_escapeHtml(row.id)}">
        <span>${_escapeHtml(row.name)}</span>
        <i><i style="width:${row.percent}%"></i></i>
        <span>${row.percent}%</span>
      </div>
    `).join('');
  }

  function _renderActionText() {
    const titleEl = _stageEl && _stageEl.querySelector('#ty-ac-title');
    const subEl = _stageEl && _stageEl.querySelector('#ty-ac-sub');
    if (!titleEl || !subEl) return;

    if (pasteWarnActive) {
      titleEl.textContent = '붙여넣기는 쓸 수 없어요';
      subEl.textContent = '직접 키보드로 입력해 주세요.';
      return;
    }
    if (roundWinnerBanner) {
      titleEl.textContent = roundWinnerBanner.iWon ? '라운드 승리!' : '라운드가 끝났어요';
      subEl.textContent = roundWinnerBanner.isFinal ? '최종 결과를 정리하고 있어요.' : '다음 문장을 준비하고 있어요.';
      return;
    }
    if (!sentence) {
      titleEl.textContent = '문장을 받아오는 중이에요';
      subEl.textContent = '잠시만 기다려 주세요.';
      return;
    }
    if (_isSpectator()) {
      titleEl.textContent = '관전 중이에요';
      subEl.textContent = '참가자들의 실시간 진행률을 볼 수 있어요.';
      return;
    }

    const wrongCount = _countErrors(myTyped, sentence);
    if (wrongCount > 0) {
      titleEl.textContent = wrongCount === 1 ? '한 글자 틀렸어요' : `${wrongCount}글자 틀렸어요`;
      subEl.textContent = '고치면 이어서 칠 수 있어요.';
    } else if (myTyped.length === 0) {
      titleEl.textContent = '문장을 따라 치세요';
      subEl.textContent = '먼저 끝까지 정확히 치면 이겨요.';
    } else {
      const pct = playersProgress[myId] ? playersProgress[myId].percent : 0;
      titleEl.textContent = `${pct}% 입력 중`;
      subEl.textContent = '오타 없이 끝까지 이어서 치세요.';
    }
  }

  function _updatePlayerProgress(pId, pct, typed) {
    const pid = String(pId || '');
    if (!playersProgress[pid]) return;
    playersProgress[pid].percent = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    playersProgress[pid].typed = typed || '';
    _renderProgressLanes();
  }

  /* ═══════════════════════════════════════════════════════════════
     P2P 수신 및 스냅샷 / 퇴장 / 재경기
     ═══════════════════════════════════════════════════════════════ */
  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (isHost && senderId && senderId !== 'host') {
      if (data.type === 'typing_progress' || data.type === 'typing_done') {
        const sid = String(senderId);
        const senderProg = playersProgress[sid];
        if (!senderProg) return;
        if (data.type === 'typing_progress') {
          const safePct = Number.isFinite(Number(data.percent)) ? Math.max(0, Math.min(100, Math.round(Number(data.percent)))) : 0;
          data = { ...data, playerId: sid, percent: safePct, typed: String(data.typed || '').slice(0, 160) };
        } else {
          data = { ...data, winnerId: sid, winnerName: senderProg.name || '플레이어' };
        }
        if (typeof P2P !== 'undefined') P2P.send(data, null, senderId);
      }
    }

    if (data.type === 'typing_req_sync') {
      if (isHost) sendSnapshotTo(senderId || null);
    } else if (data.type === 'typing_snapshot') {
      if (typeof data.maxRounds === 'number' && data.maxRounds >= 1) {
        MAX_ROUNDS = Math.max(1, Math.min(20, data.maxRounds));
      }
      if (typeof data.round === 'number' && data.round >= 1) currentRound = data.round;
      if (data.roundWins && typeof data.roundWins === 'object') Object.assign(roundWins, data.roundWins);
      if (data.sentence && data.sentence !== sentence) {
        _setupSentence(data.sentence);
      } else if (data.sentence) {
        if (_reqSyncTimer) { clearInterval(_reqSyncTimer); _reqSyncTimer = null; }
      }
      if (data.playersProgress && typeof data.playersProgress === 'object') {
        Object.keys(data.playersProgress).forEach((pid) => {
          const st = data.playersProgress[pid];
          if (st && playersProgress[pid]) {
            playersProgress[pid].percent = st.percent || 0;
            playersProgress[pid].typed = st.typed || '';
          }
        });
      }
      if (data.roundOver) {
        roundOver = true;
        const inputEl = _stageEl && _stageEl.querySelector('#typing-input');
        if (inputEl) inputEl.disabled = true;
      }
      if (data.gameOver) gameOver = true;
      _renderAll();
    } else if (data.type === 'typing_sentence' || data.type === 'typing_next_round') {
      if (typeof data.maxRounds === 'number' && data.maxRounds >= 1) {
        MAX_ROUNDS = Math.max(1, Math.min(20, data.maxRounds));
      }
      if (typeof data.round === 'number') currentRound = data.round;
      _setupSentence(data.sentence);
    } else if (data.type === 'typing_progress') {
      _updatePlayerProgress(data.playerId, data.percent || 0, data.typed || '');
    } else if (data.type === 'typing_done') {
      if (!roundOver) {
        roundOver = true;
        const inputEl = _stageEl && _stageEl.querySelector('#typing-input');
        if (inputEl) { inputEl.disabled = true; inputEl.value = ''; }
        _updatePlayerProgress(data.winnerId || data.winnerName, 100, '');
        _handleRoundWin(data.winnerId, data.winnerName);
      }
    } else if (data.type === 'typing_final') {
      if (!gameOver) {
        gameOver = true;
        if (data.roundWins) Object.assign(roundWins, data.roundWins);
        _renderAll();
        const isDraw = Boolean(data.isDraw);
        const iWon = !_isSpectator() && !isDraw && String(data.winnerId) === myId;
        const reason = isDraw
          ? '공동 우승이에요!'
          : (iWon ? '최종 우승했어요!' : `${data.winnerName || '상대방'}님 우승!`);
        setTimeout(() => { if (_onResult) _onResult(isDraw ? 'draw' : iWon, reason); }, 1000);
      }
    } else if (data.type === 'typing_rematch') {
      _doRematch();
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!isHost || !sentence || typeof P2P === 'undefined') return;
    P2P.send({
      type: 'typing_snapshot',
      sentence,
      round: currentRound,
      maxRounds: MAX_ROUNDS,
      roundWins,
      playersProgress,
      roundOver,
      gameOver
    }, targetPeerId || null);
  }

  function removePlayer(playerId) {
    if (gameOver) return;
    const idx = playersList.findIndex((p) => String(p.id) === String(playerId));
    if (idx === -1) return;
    playersList.splice(idx, 1);
    if (playersList.length === 0) return;

    if (playersList.length === 1) {
      _clearTimers();
      gameOver = true;
      roundOver = true;
      const inputEl = _stageEl && _stageEl.querySelector('#typing-input');
      if (inputEl) inputEl.disabled = true;
      const winner = playersList[0];
      const iWon = !_isSpectator() && (String(winner.id) === myId || (winner.isHost && isHost));
      const reason = iWon ? '상대방이 나가서 승리했어요!' : `${winner.name}님 승리!`;
      roundWinnerBanner = { winnerName: winner.name, iWon, isFinal: true };
      _renderAll();
      _finishTimer = setTimeout(() => {
        _finishTimer = null;
        if (_onResult) _onResult(iWon, reason);
      }, 600);
      return;
    }

    _renderAll();
  }

  function rematch() {
    if (typeof P2P !== 'undefined') P2P.send({ type: 'typing_rematch' });
    _doRematch();
  }

  function _doRematch() {
    const c = _container || document.getElementById('game-content');
    if (c) init(c, _onResult, _context);
  }

  function onSidebarRedrawn() {
    _renderPlayersRail();
  }

  /* ── 검증/디버그 훅 ── */
  const _debug = {
    getState: () => ({
      sentenceCount: SENTENCES.length,
      uniqueSentenceCount: new Set(SENTENCES).size,
      sentence,
      myTyped,
      wrongCount: _countErrors(myTyped, sentence),
      pasteWarnActive,
      currentRound,
      maxRounds: MAX_ROUNDS
    }),
    setDemoState: (demo) => {
      if (!demo) return;
      _clearTimers();
      if (Array.isArray(demo.players)) {
        playersList = [...demo.players];
        playersProgress = {};
        roundWins = {};
        playersList.forEach((p) => {
          const pid = String(p.id);
          playersProgress[pid] = { name: p.name, percent: (demo.progress && demo.progress[pid]) || 0, typed: '' };
          roundWins[pid] = (demo.wins && demo.wins[pid]) || 0;
        });
      }
      if (demo.myId) myId = String(demo.myId);
      if (typeof demo.round === 'number') currentRound = demo.round;
      if (typeof demo.maxRounds === 'number') MAX_ROUNDS = demo.maxRounds;
      if (demo.sentence) sentence = demo.sentence;
      if (typeof demo.myTyped === 'string') myTyped = demo.myTyped;
      roundOver = Boolean(demo.roundOver);
      roundWinnerBanner = demo.roundWinnerBanner || null;
      pasteWarnActive = Boolean(demo.pasteWarnActive);
      const inputEl = _stageEl && _stageEl.querySelector('#typing-input');
      if (inputEl) {
        inputEl.disabled = false;
        inputEl.value = myTyped;
        inputEl.placeholder = '문장을 그대로 따라 치세요';
      }
      _renderAll();
    },
    triggerInput: (val) => {
      const inputEl = _stageEl && _stageEl.querySelector('#typing-input');
      if (!inputEl) return;
      inputEl.value = val;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };

  return { init, rematch, destroy, sendSnapshotTo, removePlayer, onSidebarRedrawn, _debug };
})();

if (typeof window !== 'undefined') window.TypingGame = TypingGame;
