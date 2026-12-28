/* TikTok TV - TizenBrew mod for https://www.tiktok.com
 * Remote: Up/Down = prev/next video, OK = play/pause (and unmute),
 *         Left/Right = seek 5s, Back = close popup / exit, Red = stats overlay.
 * Telemetry: counters persist in localStorage under "tttv.stats" and every
 * action logs to the console with the [TikTokTV] prefix.
 */
(function () {
  'use strict';
  if (window.__tttvLoaded) return;
  window.__tttvLoaded = true;

  var VERSION = '0.2.0-fred';
  var KEY = {
    UP: 38, DOWN: 40, LEFT: 37, RIGHT: 39, OK: 13,
    BACK: 10009, ESC: 27,
    PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19,
    NEXT: 10233, PREV: 10232, FF: 417, REW: 412,
    CH_UP: 427, CH_DOWN: 428,
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406
  };
  function registerChannelKeys() {
    var api = window.tizen && window.tizen.tvinputdevice;
    if (!api) {
      log('TVInputDevice API unavailable');
      return;
    }

    try {
      var supported = api.getSupportedKeys();
      var wanted = {
        ChannelUp: 'CH_UP',
        ChannelDown: 'CH_DOWN'
      };
      var found = {};

      supported.forEach(function (key) {
        var prop = wanted[key.name];
        if (!prop) return;

        try {
          api.registerKey(key.name);
          KEY[prop] = key.code;
          found[key.name] = true;
          log(key.name + ' registered, keyCode=' + key.code);
        } catch (e) {
          log(key.name + ' registration failed: ' + e.name + ': ' + e.message);
        }
      });

      ['ChannelUp', 'ChannelDown'].forEach(function (name) {
        if (!found[name]) log(name + ' not supported or not registered');
      });
    } catch (e) {
      log('TVInputDevice access failed: ' + e.name + ': ' + e.message);
    }
  }

  registerChannelKeys();

  var SEEK_SECONDS = 5;

  // ---------- telemetry ----------
  var STATS_KEY = 'tttv.stats';
  var stats = loadStats();
  stats.launches = (stats.launches || 0) + 1;
  stats.lastLaunch = new Date().toISOString();
  stats.version = VERSION;
  saveStats();

  function loadStats() {
    try { return JSON.parse(localStorage.getItem(STATS_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveStats() {
    try { localStorage.setItem(STATS_KEY, JSON.stringify(stats)); } catch (e) { /* storage blocked */ }
  }
  function count(name, n) {
    stats[name] = (stats[name] || 0) + (n || 1);
    saveStats();
  }
  function log() {
    var args = Array.prototype.slice.call(arguments);
    args.unshift('[TikTokTV]');
    console.log.apply(console, args);
  }
  window.addEventListener('error', function (e) {
    count('jsErrors');
    stats.lastError = String(e.message).slice(0, 200);
    saveStats();
  });

  // ---------- toast ----------
  var toastEl, toastTimer;
  function toast(text, ms) {
    if (!document.body) return;
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText = 'position:fixed;left:50%;bottom:8%;transform:translateX(-50%);' +
        'background:rgba(0,0,0,.75);color:#fff;font:600 28px/1.3 sans-serif;padding:14px 28px;' +
        'border-radius:14px;z-index:2147483647;pointer-events:none;transition:opacity .3s';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.style.opacity = '0'; }, ms || 1200);
  }

  // ---------- clutter ----------
  var css = [
    // "Get the app" banners and prompts
    '[data-e2e="download-app"]', '[data-e2e="top-get-app"]', '[class*="DownloadApp"]',
    '[class*="BottomBanner"]', '[class*="GetAppButton"]', '[class*="PromotionBanner"]'
  ].join(',') + '{display:none!important}' +
    'html,body{cursor:none!important}';
  function injectCss() {
    if (document.getElementById('tttv-css') || !document.head) return;
    var s = document.createElement('style');
    s.id = 'tttv-css';
    s.textContent = css;
    document.head.appendChild(s);
  }

  // Only exact, known-safe targets. Generic "close" guesses opened TikTok's sign-up flow in testing.
  function byText(selector, re, root) {
    var els = (root || document).querySelectorAll(selector);
    for (var i = 0; i < els.length; i++) {
      if (els[i].offsetParent !== null && re.test(els[i].textContent.trim())) return els[i];
    }
    return null;
  }
  function signupBox() {  // Fred: TikTok's sign-up / birthday box, which has no data-e2e marker
    var els = document.querySelectorAll('[role="dialog"], [class*="Modal"], [class*="modal"]');
    for (var i = 0; i < els.length; i++) if (els[i].offsetParent !== null && /when.s your birthday|sign up for tiktok|log in to tiktok/i.test(els[i].textContent)) return els[i];
    return null;
  }
  function loginModal() {
    var m = document.querySelector('[data-e2e="login-modal"]');
    return m && m.offsetParent !== null ? m : null;
  }
  function closeToasts() {
    var t = document.querySelector('button[aria-label="Close toast"]');
    if (t && t.offsetParent !== null) { t.click(); count('toastsClosed'); }
  }
  // Login popup: switch it to the QR-code option once so the user can log in from their phone.
    function handleLoginModal() {
    // Fred: TikTok ignores clicks made by code, so instead of pressing its buttons, go straight to its own QR sign-in page.
    var m = loginModal() || signupBox();
    if (!m || location.pathname.indexOf('/login') === 0) return;
    var skipUntil = +(localStorage.getItem('tttv.skipLogin') || 0);
    if (Date.now() < skipUntil) return;
    count('toQrLogin'); log('sign-in box: going to the QR sign-in page');
    qrLogin();
  }
  var sendingEscape = false;
  function closePopup() {
    var m = loginModal();
    if (!m) return false;
    var container = m.closest('[class*="Modal"]') || m.parentElement.parentElement || document;
    var skip = byText('[role="button"], button, div', /^skip$/i, container);
    if (skip) {
      skip.click();
      count('loginSkipped');
      log('login popup: skipped');
    } else {
      sendingEscape = true;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
      sendingEscape = false;
      count('loginEscape');
      log('login popup: no skip button, sent Escape');
    }
    return true;
  }

  // ---------- video helpers ----------
  function visibleArea(el) {
    var r = el.getBoundingClientRect();
    var w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    var h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    return w * h;
  }
  function currentVideo() {
    var vids = document.querySelectorAll('video');
    var best = null, bestArea = 0;
    for (var i = 0; i < vids.length; i++) {
      var a = visibleArea(vids[i]);
      if (a > bestArea) { bestArea = a; best = vids[i]; }
    }
    return best;
  }
  function videoId(v) {
    if (!v) return null;
    var item = v.closest('article, [data-e2e="recommend-list-item-container"]');
    return (item && (item.id || item.getAttribute('data-scroll-index'))) || v.currentSrc || v.src || null;
  }
  function scrollableAncestor(el) {
    while (el && el !== document.body) {
      var st = getComputedStyle(el);
      // TikTok's feed column is overflow:hidden but still scrolls programmatically.
      if (/(auto|scroll|hidden)/.test(st.overflowY) && el.scrollHeight > el.clientHeight * 1.5) return el;
      el = el.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  // Try each method in order until the visible video changes; record which one worked
  // so a TikTok layout change shows up in the stats instead of silently breaking.
  var NAV_METHODS = {
    button: function (dir) {
      var sel = dir > 0
        ? '[data-e2e="feed-navigation-next"], [data-e2e="arrow-down"], button[aria-label*="next video" i]'
        : '[data-e2e="feed-navigation-prev"], [data-e2e="arrow-up"], button[aria-label*="previous video" i]';
      var b = document.querySelector(sel);
      if (!b || b.disabled) return false; // disabled while TikTok's login popup is up
      b.click();
      return true;
    },
    scroll: function (dir) {
      var v = currentVideo();
      var box = scrollableAncestor(v || document.body);
      box.scrollBy({ top: dir * box.clientHeight, behavior: 'smooth' });
      return true;
    }
  };
  var navBusy = false;
  function navigate(dir) {
    if (navBusy) return;
    navBusy = true;
    var before = videoId(currentVideo());
    var order = ['button', 'scroll'];
    var start = Date.now();
    (function attempt(i) {
      if (i >= order.length) {
        log('navigation failed', dir > 0 ? 'next' : 'prev');
        count('navFailed');
        toast('Could not change video');
        navBusy = false;
        return;
      }
      var name = order[i];
      if (!NAV_METHODS[name](dir)) return attempt(i + 1);
      setTimeout(function () {
        var after = videoId(currentVideo());
        if (after && after !== before) {
          count('nav.' + name);
          log('nav', dir > 0 ? 'next' : 'prev', 'via', name, (Date.now() - start) + 'ms');
          var v = currentVideo();
          if (v && v.paused) v.play().catch(function () {});
          navBusy = false;
        } else {
          attempt(i + 1);
        }
      }, 900);
    })(0);
  }

  function togglePlay() {
    var v = currentVideo();
    if (!v) { toast('No video'); count('noVideo'); return; }
    if (v.muted) { v.muted = false; count('unmuted'); }
    if (v.paused) { v.play().catch(function () {}); toast('▶ Play'); }
    else { v.pause(); toast('❚❚ Pause'); }
  }
  function seek(sec) {
    var v = currentVideo();
    if (!v || !isFinite(v.duration)) return;
    v.currentTime = Math.max(0, Math.min(v.duration - 0.5, v.currentTime + sec));
    toast((sec > 0 ? '+' : '') + sec + 's');
  }

  function goBack() {
    if (onLoginPage()) { try { localStorage.setItem('tttv.skipLogin', String(Date.now() + 30 * 60 * 1000)); } catch (e) {} location.href = 'https://www.tiktok.com/foryou'; return; }  // Fred: Back on the QR page = watch without signing in for 30 minutes
    if (closePopup()) return;
    var sb = signupBox(); if (sb) { qrLogin(); return; }
    if (location.pathname.indexOf('/foryou') !== 0 && history.length > 1) {
      history.back();
      return;
    }
    try {
      tizen.application.getCurrentApplication().exit();
    } catch (e) {
      log('exit not available outside the TV');
    }
  }

  var statsEl;
  function toggleStats() {
    if (statsEl) { statsEl.remove(); statsEl = null; return; }
    statsEl = document.createElement('pre');
    statsEl.style.cssText = 'position:fixed;top:5%;right:3%;max-width:40%;background:rgba(0,0,0,.85);' +
      'color:#0f0;font:20px/1.4 monospace;padding:20px;border-radius:12px;z-index:2147483647;white-space:pre-wrap';
    statsEl.textContent = 'TikTok TV ' + VERSION + ' stats\n' + JSON.stringify(stats, null, 2);
    document.body.appendChild(statsEl);
    count('statsViewed');
  }

  // ---------- Fred: remote control for popups ----------
  var hl = -1, hlEls = [];
  function popupTargets() {
    var m = loginModal() || signupBox(); if (!m) return [];
    var c = m.querySelectorAll('a, button, [role="button"], [role="link"], select, input, [tabindex]:not([tabindex="-1"])'), out = [];
    for (var i = 0; i < c.length; i++) { var r = c[i].getBoundingClientRect(); if (r.width > 4 && r.height > 4 && c[i].offsetParent !== null) out.push(c[i]); }
    return out;
  }
  function highlight(d) {
    hlEls = popupTargets(); if (!hlEls.length) return false;
    for (var i = 0; i < hlEls.length; i++) hlEls[i].style.outline = '';
    hl = hl < 0 ? 0 : (hl + d + hlEls.length) % hlEls.length;
    var el = hlEls[hl]; el.style.outline = '4px solid #5CA8FF'; el.style.outlineOffset = '3px';
    try { el.focus(); el.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    return true;
  }
  function popupKey(code) {
    if (code === KEY.DOWN || code === KEY.RIGHT) return highlight(1);
    if (code === KEY.UP || code === KEY.LEFT) return highlight(-1);
    if (code === KEY.OK && hl >= 0 && hlEls[hl]) { hlEls[hl].click(); count('popup.click'); hl = -1; return true; }
    return false;
  }
  function qrLogin() { location.href = 'https://www.tiktok.com/login/qrcode'; }
  function onLoginPage() { return location.pathname.indexOf('/login') === 0; }


  // ---------- virtual pointer ----------
  var pointerMode = false;
  var pointerEl = null;
  var pointerX = 0;
  var pointerY = 0;
  var pointerStep = 42;
  var pointerVerticalStep = 21;
  var lastYellowToggle = 0;

  function drawPointer() {
    if (!pointerEl) {
      pointerEl = document.createElement('div');
      pointerEl.textContent = '⊕';
      pointerEl.setAttribute('aria-hidden', 'true');
      pointerEl.style.cssText =
        'position:fixed;z-index:2147483647;display:none;' +
        'pointer-events:none;transform:translate(-50%,-50%);' +
        'font-size:42px;font-weight:bold;line-height:1;' +
        'color:white;text-shadow:0 0 4px black,0 0 8px black;';
      document.body.appendChild(pointerEl);
    }

    if (!pointerEl.isConnected) {
      document.body.appendChild(pointerEl);
    }

    pointerEl.style.left = pointerX + 'px';
    pointerEl.style.top = pointerY + 'px';
    pointerEl.style.display = pointerMode ? 'block' : 'none';
  }

  function togglePointerMode() {
    pointerMode = !pointerMode;

    if (pointerMode) {
      pointerX = Math.round(window.innerWidth / 2);
      pointerY = Math.round(window.innerHeight / 2);
    }

    drawPointer();
    updateFocusHighlight();
    count(pointerMode ? 'pointer.on' : 'pointer.off');
  }

  function scrollPointerWithMove(dir) {
    var edge = 21;

    // Chỉ cuộn khi con trỏ đã chạm gần mép màn hình.
    if (dir < 0 && pointerY > edge) return;
    if (dir > 0 && pointerY < window.innerHeight - edge) return;

    var video = currentVideo();
    var box = scrollableAncestor(video || document.body);
    if (!box) return;

    var maxScroll = box.scrollHeight - box.clientHeight;
    if (maxScroll <= 1) return;

    var current = box.scrollTop;
    if (dir < 0 && current <= 1) return;
    if (dir > 0 && current >= maxScroll - 1) return;

    NAV_METHODS.scroll(dir);
  }

  function scrollPointerPage(dir) {
    var video = currentVideo();
    var box = scrollableAncestor(video || document.body);
    if (!box) return;

    var maxScroll = box.scrollHeight - box.clientHeight;
    if (maxScroll <= 1) return;

    var current = box.scrollTop;
    if (dir < 0 && current <= 1) return;
    if (dir > 0 && current >= maxScroll - 1) return;

    NAV_METHODS.scroll(dir);
  }

  function handlePointerKey(code) {
    if (code === KEY.CH_UP) {
      scrollPointerPage(1);
      return true;
    } else if (code === KEY.CH_DOWN) {
      scrollPointerPage(-1);
      return true;
    }
    if (code === KEY.UP) {
      pointerY -= pointerVerticalStep;
    } else if (code === KEY.DOWN) {
      pointerY += pointerVerticalStep;
    } else if (code === KEY.LEFT) {
      pointerX -= pointerStep;
    } else if (code === KEY.RIGHT) {
      pointerX += pointerStep;
    } else if (code === KEY.OK) {
      drawPointer();

      var target = document.elementFromPoint(pointerX, pointerY);
      if (target && target !== pointerEl) {
        var clickable = target.closest
          ? target.closest('button,a,[role="button"],[role="link"],[tabindex],input,select,textarea')
          : null;

        (clickable || target).click();
        count('pointer.click');
      }
      return true;
    } else {
      return false;
    }

    pointerX = Math.max(0, Math.min(window.innerWidth, pointerX));
    pointerY = Math.max(0, Math.min(window.innerHeight, pointerY));

    drawPointer();

    if (code === KEY.UP) scrollPointerWithMove(-1);
    if (code === KEY.DOWN) scrollPointerWithMove(1);

    return true;
  }

  // ---------- d-pad focus mode ----------
  var focusMode = false;
  var focusNode = null;

  function focusStyle() {
    if (document.getElementById('fred-tv-focus-style')) return;
    var style = document.createElement('style');
    style.id = 'fred-tv-focus-style';
    style.textContent =
      '.fred-tv-focused {' +
      'outline: 4px solid #00e5ff !important;' +
      'outline-offset: 4px !important;' +
      'box-shadow: 0 0 0 3px rgba(0,0,0,.85) !important;' +
      '}';
    document.head.appendChild(style);
  }

  function updateFocusHighlight() {
    if (!focusNode) return;
    if (focusMode && !pointerMode && focusNode.isConnected) {
      focusNode.classList.add('fred-tv-focused');
    } else {
      focusNode.classList.remove('fred-tv-focused');
    }
  }

  function focusCandidates() {
    var nodes = document.querySelectorAll(
      'video,a,button,[role="button"],[role="link"],[tabindex]'
    );
    var result = [];
    var activeVideo = currentVideo();

    nodes.forEach(function (el) {
      if (!el || el.disabled ||
          (el.tabIndex < 0 && el.tagName !== 'VIDEO')) return;

      if (el.tagName === 'VIDEO' && el !== activeVideo) return;

      var style = getComputedStyle(el);
      if (style.display === 'none' ||
          style.visibility === 'hidden' ||
          Number(style.opacity) === 0) return;

      var r = el.getBoundingClientRect();
      if (r.width < 12 || r.height < 12 ||
          r.bottom <= 0 || r.right <= 0 ||
          r.top >= innerHeight || r.left >= innerWidth) return;

      var p = el;
      var depth = 0;
      while (p && depth++ < 7) {
        var info = (
          (p.getAttribute('data-e2e') || '') + ' ' +
          (p.getAttribute('aria-label') || '') + ' ' +
          (p.getAttribute('data-testid') || '')
        ).toLowerCase();

        if (/comment|reply|share-comment/.test(info)) return;
        p = p.parentElement;
      }

      result.push(el);
    });

    return result;
  }

  function setFocusNode(el) {
    if (!el) return;
    if (focusNode) focusNode.classList.remove('fred-tv-focused');
    focusNode = el;
    focusStyle();
    updateFocusHighlight();

    try {
      el.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: 'auto'
      });
    } catch (_) {
      try { el.scrollIntoView(false); } catch (_) {}
    }
  }

  function initializeFocus() {
    var nodes = focusCandidates();
    if (!nodes.length) return;

    var cx = innerWidth / 2;
    var cy = innerHeight / 2;
    var best = null;
    var bestScore = Infinity;

    nodes.forEach(function (el) {
      var r = el.getBoundingClientRect();
      var dx = r.left + r.width / 2 - cx;
      var dy = r.top + r.height / 2 - cy;
      var score = dx * dx + dy * dy;

      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    });

    setFocusNode(best);
  }

  function toggleFocusMode() {
    focusMode = !focusMode;

    if (focusMode) {
      focusStyle();
      initializeFocus();
    } else {
      if (focusNode) focusNode.classList.remove('fred-tv-focused');
      focusNode = null;
    }

    count(focusMode ? 'focus.on' : 'focus.off');
    toast(focusMode ? 'D-pad Focus ON' : 'Normal D-pad ON', 1800);
  }

  function handleFocusKey(code) {
    if (code === KEY.OK) {
      if (!focusNode || !focusNode.isConnected) {
        initializeFocus();
        return true;
      }

      focusNode.click();
      count('focus.select');
      return true;
    }

    if (![KEY.UP, KEY.DOWN, KEY.LEFT, KEY.RIGHT].includes(code)) {
      return false;
    }

    var nodes = focusCandidates();
    if (!nodes.length) return true;

    if (!focusNode || !focusNode.isConnected) {
      initializeFocus();
      return true;
    }

    var r = focusNode.getBoundingClientRect();
    var cx = r.left + r.width / 2;
    var cy = r.top + r.height / 2;
    var best = null;
    var bestScore = Infinity;

    nodes.forEach(function (el) {
      if (el === focusNode) return;

      var b = el.getBoundingClientRect();
      var dx = b.left + b.width / 2 - cx;
      var dy = b.top + b.height / 2 - cy;
      var primary;
      var secondary;

      if (code === KEY.RIGHT) {
        if (dx <= 5) return;
        primary = dx;
        secondary = Math.abs(dy);
      } else if (code === KEY.LEFT) {
        if (dx >= -5) return;
        primary = -dx;
        secondary = Math.abs(dy);
      } else if (code === KEY.DOWN) {
        if (dy <= 5) return;
        primary = dy;
        secondary = Math.abs(dx);
      } else {
        if (dy >= -5) return;
        primary = -dy;
        secondary = Math.abs(dx);
      }

      var score = primary + secondary * 2.2;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    });

    if (best) setFocusNode(best);
    return true;
  }

  // ---------- keys ----------
  var ACTIONS = {};
  ACTIONS[KEY.DOWN] = ['next', function () { navigate(1); }];
  ACTIONS[KEY.NEXT] = ['next', function () { navigate(1); }];
  ACTIONS[KEY.UP] = ['prev', function () { navigate(-1); }];
  ACTIONS[KEY.PREV] = ['prev', function () { navigate(-1); }];
  ACTIONS[KEY.OK] = ['playpause', togglePlay];
  ACTIONS[KEY.PLAYPAUSE] = ['playpause', togglePlay];
  ACTIONS[KEY.PLAY] = ['playpause', togglePlay];
  ACTIONS[KEY.PAUSE] = ['playpause', togglePlay];
  ACTIONS[KEY.RIGHT] = ['seek', function () { seek(SEEK_SECONDS); }];
  ACTIONS[KEY.FF] = ['seek', function () { seek(SEEK_SECONDS); }];
  ACTIONS[KEY.LEFT] = ['seek', function () { seek(-SEEK_SECONDS); }];
  ACTIONS[KEY.REW] = ['seek', function () { seek(-SEEK_SECONDS); }];
  ACTIONS[KEY.BACK] = ['back', goBack];
  ACTIONS[KEY.ESC] = ['back', goBack];
  ACTIONS[KEY.RED] = ['stats', toggleStats];

  document.addEventListener('keydown', function (e) {
    if (sendingEscape) return; // our own Escape is meant for TikTok's popup
    var t = e.target;
    if (pointerMode) toast('KeyCode: ' + e.keyCode + ' / ' + e.key, 2500);
    // Let typing and the login popup get the keys, except Back which should still close things.
    var typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    if (e.keyCode === KEY.GREEN) { e.preventDefault(); qrLogin(); return; }
    if (onLoginPage() && e.keyCode !== KEY.BACK) { e.preventDefault(); return; }
    if ((loginModal() || signupBox()) && e.keyCode !== KEY.BACK) {  // Fred: arrows and OK work inside popups
      if (popupKey(e.keyCode)) { e.preventDefault(); e.stopImmediatePropagation(); }
      count('key.popup'); return;
    }
    if (typing && e.keyCode !== KEY.BACK) { count('key.passedToPopup'); return; }

    if (e.keyCode === KEY.BLUE) {
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleFocusMode();
      return;
    }

  if (e.keyCode === KEY.YELLOW) {
    e.preventDefault();
    var yellowNow = Date.now();

    if (e.repeat !== true && yellowNow - lastYellowToggle > 700) {
      lastYellowToggle = yellowNow;
      togglePointerMode();
    }
    return;
  }

  if (pointerMode && handlePointerKey(e.keyCode)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }

  if (!pointerMode && focusMode && handleFocusKey(e.keyCode)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }

  var action = ACTIONS[e.keyCode];
    if (!action) { count('key.unmapped'); return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    count('key.' + action[0]);
    action[1]();
  }, true);

  // ---------- start ----------
  function init() {
    if (onLoginPage()) { toast('Open TikTok on your phone, tap the scan button, and scan this code  ·  Back = watch without signing in', 15000); }
    injectCss();
    closeToasts();
    handleLoginModal();
    log('loaded v' + VERSION, 'launch #' + stats.launches);
    toast('TikTok TV ready  ·  ▲▼ swipe  ·  OK play/pause  ·  Green = sign in', 5000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  // TikTok is a single-page app that re-renders; keep CSS present and handle popups as they appear.
  setInterval(function () { injectCss(); closeToasts(); handleLoginModal(); }, 2000);
})();
