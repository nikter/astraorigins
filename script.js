(function () {
  'use strict';

  var doc = document, root = doc.documentElement;
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var TAU = Math.PI * 2;

  function $(sel, ctx) { return (ctx || doc).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е'); }
  function el(tag, cls) { var e = doc.createElement(tag); if (cls) e.className = cls; return e; }

  function parseColor(str) {
    if (Array.isArray(str)) return [+str[0] | 0, +str[1] | 0, +str[2] | 0];
    str = String(str == null ? '' : str).trim();
    if (str.charAt(0) === '#') {
      var h = str.slice(1);
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      var n = parseInt(h.slice(0, 6), 16);
      if (!isNaN(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    var m = str.match(/(\d+)\D+(\d+)\D+(\d+)/);
    return m ? [+m[1], +m[2], +m[3]] : [255, 77, 225];
  }
  function mixCol(a, b, k) {
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }
  function rgbStr(c) { return (Math.round(c[0]) || 0) + ',' + (Math.round(c[1]) || 0) + ',' + (Math.round(c[2]) || 0); }

  var BRAND = [['#b45cff', '#7a3cff']];
  var theme = {
    c1: [180, 92, 255], c2: [122, 60, 255],
    f1: [180, 92, 255], f2: [122, 60, 255],
    t1: [180, 92, 255], t2: [122, 60, 255],
    start: 0, dur: 600, raf: 0, listeners: []
  };
  function pushTheme() {
    root.style.setProperty('--c1', 'rgb(' + rgbStr(theme.c1) + ')');
    root.style.setProperty('--c2', 'rgb(' + rgbStr(theme.c2) + ')');
    root.style.setProperty('--c1-rgb', rgbStr(theme.c1));
    root.style.setProperty('--c2-rgb', rgbStr(theme.c2));
    for (var i = 0; i < theme.listeners.length; i++) theme.listeners[i](theme.c1, theme.c2);
  }
  function onTheme(fn) { theme.listeners.push(fn); fn(theme.c1, theme.c2); }
  function themeStep(now) {
    theme.raf = 0;
    var k = clamp((now - theme.start) / theme.dur, 0, 1);
    var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    theme.c1 = mixCol(theme.f1, theme.t1, e);
    theme.c2 = mixCol(theme.f2, theme.t2, e);
    pushTheme();
    if (k < 1) theme.raf = requestAnimationFrame(themeStep);
  }
  function applyTheme(c1, c2, instant) {
    var t1 = parseColor(c1), t2 = parseColor(c2);
    if (theme.raf) { cancelAnimationFrame(theme.raf); theme.raf = 0; }
    if (instant || reduceMotion) {
      theme.c1 = t1.slice(); theme.c2 = t2.slice();
      pushTheme();
      return;
    }
    theme.f1 = theme.c1.slice(); theme.f2 = theme.c2.slice();
    theme.t1 = t1; theme.t2 = t2;
    theme.start = performance.now();
    theme.raf = requestAnimationFrame(themeStep);
  }

  var bg = (function () {
    var canvas = null, ctx = null, ready = false;
    var w = 0, h = 0, dpr = 1, seedW = 0;
    var isSmall = (window.innerWidth || 1280) <= 768;
    var stars = [], dust = [], shoot = null, shootIn = 4.5;

    var col1 = [180, 92, 255], col2 = [122, 60, 255];
    var t = 0, last = 0, raf = 0, lastDraw = 0;

    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    var cores = navigator.hardwareConcurrency || 8;
    var mem = navigator.deviceMemory || 8;
    var saveData = !!(conn && conn.saveData);
    var perfLevel = 0;
    if (saveData || cores <= 2 || mem <= 2) perfLevel = 2;
    else if (isSmall || cores <= 4 || mem <= 4) perfLevel = 1;
    var startTime = 0, avgFrameMs = 16.7, slowMs = 0, stoppedForPerf = false;
    var liteMode = false;
    try { liteMode = localStorage.getItem('astra_lite') === '1'; } catch (e) { liteMode = false; }
    if (liteMode) root.classList.add('perf-lite');
    var baseStarCount = 0, baseDustCount = 0;

    function rgbCsv(c) { return (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0); }

    function targetStarCount() {
      var k = [1, 0.65, 0.35, 0.16, 0.22][perfLevel] || 0.22;
      return Math.max(perfLevel >= 4 ? 10 : 8, Math.round(baseStarCount * k));
    }
    function targetDustCount() {
      var k = [1, 0.6, 0.3, 0.18, 0][perfLevel] || 0;
      return perfLevel >= 4 ? 0 : Math.max(3, Math.round(baseDustCount * k));
    }
    function minFrameGap() {
      if (perfLevel === 2) return 33;
      if (perfLevel === 3) return 50;
      return 0;
    }
    function applyPerfLevel(lvl) {
      perfLevel = clamp(lvl, 0, 4);
      if (perfLevel >= 1) shoot = null;
      if (perfLevel >= 3) root.classList.add('perf-low');
      if (stars.length > targetStarCount()) stars.length = targetStarCount();
      if (dust.length > targetDustCount()) dust.length = targetDustCount();
      if (perfLevel >= 4 && !stoppedForPerf) {
        stoppedForPerf = true;
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        drawOnce();
      }
    }

    function seed() {
      isSmall = w <= 768;
      baseStarCount = isSmall ? 38 : Math.round(clamp(w * h / 14000, 55, 95));
      baseDustCount = isSmall ? 10 : Math.round(clamp(w / 62, 12, 24));
      var n = targetStarCount(), i;
      stars = [];
      for (i = 0; i < n; i++) {
        var smix = Math.random();
        var sc = mixCol([255, 255, 255], smix > 0.5 ? col1 : col2, 0.55);
        stars.push({ x: Math.random() * w, y: Math.random() * h, r: 0.5 + Math.random() * 1.4, a: 0.28 + Math.random() * 0.62,
          sp: 0.4 + Math.random() * 1.4, ph: Math.random() * TAU, col: rgbCsv(sc), drift: (Math.random() - 0.5) * 0.01 });
      }
      var dn = targetDustCount();
      dust = [];
      for (i = 0; i < dn; i++) {
        var dmix = Math.random();
        var dc = mixCol(col1, col2, dmix);
        dust.push({ x: Math.random() * w, y: Math.random() * h, r: 0.9 + Math.random() * 2.1, a: 0.14 + Math.random() * 0.26,
          vx: (Math.random() - 0.5) * 8, vy: -4 - Math.random() * 10, ph: Math.random() * TAU, col: rgbCsv(dc) });
      }
      seedW = w;
    }

    function resize() {
      if (!ctx) return;
      var nw = window.innerWidth || 1280, nh = window.innerHeight || 720;

      if (stars.length && Math.abs(nw - w) < 20 && Math.abs(nh - h) < 90) return;
      w = nw; h = nh;
      isSmall = w <= 768;
      dpr = (isSmall || perfLevel >= 2) ? 1 : Math.min(window.devicePixelRatio || 1, 1.25);
      canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!stars.length || Math.abs(w - seedW) > 60) seed();
      if (reduceMotion || stoppedForPerf) drawOnce();
    }

    function draw(now) {
      raf = 0;
      if (!ctx || liteMode) return;
      now = now || performance.now();
      if (!startTime) startTime = now;

      var rawDt = last ? (now - last) : 16.7;
      var gap = minFrameGap();
      if (gap && lastDraw && (now - lastDraw) < gap) {
        if (!reduceMotion && !doc.hidden && !stoppedForPerf) raf = requestAnimationFrame(draw);
        return;
      }

      var workStart = performance.now();
      if (last && (now - startTime) > 1200 && rawDt > 0 && rawDt < 250 && perfLevel < 4) {
        avgFrameMs = avgFrameMs * 0.9 + rawDt * 0.1;
        var badThreshold = [24, 26, 46, 70][perfLevel] || 70;
        if (avgFrameMs > badThreshold) {
          slowMs += rawDt;
          if (slowMs >= 1200) {
            slowMs = 0;
            avgFrameMs = 16.7;
            applyPerfLevel(perfLevel + 1);
            if (stoppedForPerf) return;
          }
        } else if (slowMs > 0) {
          slowMs = Math.max(0, slowMs - rawDt * 0.5);
        }
      }

      var dt = last ? Math.min(0.05, Math.max(0.001, rawDt / 1000)) : 0.016;
      last = now;
      lastDraw = now;
      t += dt;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      var i, d, s, st;
      for (i = 0; i < dust.length; i++) {
        d = dust[i];
        d.x += d.vx * dt + Math.sin(t * 0.5 + d.ph) * 0.14; d.y += d.vy * dt;
        if (d.y < -12) { d.y = h + 12; d.x = Math.random() * w; }
        if (d.x < -12) d.x = w + 12; else if (d.x > w + 12) d.x = -12;
        ctx.fillStyle = 'rgba(' + d.col + ',' + (d.a * (0.65 + 0.35 * Math.sin(t * 1.1 + d.ph))).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, TAU); ctx.fill();
      }

      var allowFlares = !isSmall && perfLevel === 0;
      for (s = 0; s < stars.length; s++) {
        st = stars[s];
        st.x += st.drift * dt * 50;
        if (st.x < -4) st.x = w + 4; else if (st.x > w + 4) st.x = -4;
        var tw = 0.55 + 0.45 * Math.sin(t * st.sp + st.ph);
        ctx.fillStyle = 'rgba(' + st.col + ',' + (st.a * tw).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, TAU); ctx.fill();
        if (allowFlares && st.r > 1.55) {
          ctx.globalAlpha = st.a * tw * 0.28;
          ctx.fillRect(st.x - 4, st.y - 0.5, 8, 1); ctx.fillRect(st.x - 0.5, st.y - 4, 1, 8);
          ctx.globalAlpha = 1;
        }
      }

      if (!isSmall && perfLevel === 0) {
        shootIn -= dt;
        if (!shoot && shootIn <= 0) {
          shoot = { x: w * (0.2 + Math.random() * 0.7), y: h * (0.06 + Math.random() * 0.28), vx: -(260 + Math.random() * 200), vy: 120 + Math.random() * 90, life: 1, max: 0.9 + Math.random() * 0.45 };
          shootIn = 6 + Math.random() * 7;
        }
        if (shoot) {
          shoot.life -= dt / shoot.max;
          shoot.x += shoot.vx * dt; shoot.y += shoot.vy * dt;
          var tx = shoot.x - shoot.vx * 0.14, ty = shoot.y - shoot.vy * 0.14;
          var gr = ctx.createLinearGradient(shoot.x, shoot.y, tx, ty);
          gr.addColorStop(0, 'rgba(218,170,255,' + (0.8 * clamp(shoot.life, 0, 1)).toFixed(3) + ')');
          gr.addColorStop(1, 'rgba(180,92,255,0)');
          ctx.strokeStyle = gr; ctx.lineWidth = 2; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(shoot.x, shoot.y); ctx.lineTo(tx, ty); ctx.stroke();
          if (shoot.life <= 0) shoot = null;
        }
      }

      var drawCost = performance.now() - workStart;
      if (drawCost > 12 && perfLevel < 4 && (now - startTime) > 1200) {
        slowMs += drawCost * 10;
        if (slowMs >= 1200) {
          slowMs = 0;
          applyPerfLevel(perfLevel + 1);
          if (stoppedForPerf) return;
        }
      }
      if (!reduceMotion && !doc.hidden && !stoppedForPerf) raf = requestAnimationFrame(draw);
    }
    function drawOnce() { var keep = last; var keepD = lastDraw; last = 0; lastDraw = 0; draw(performance.now()); last = keep; lastDraw = keepD; }
    function start() {
      if (raf || reduceMotion || doc.hidden || stoppedForPerf || liteMode) return;
      last = 0; lastDraw = 0; raf = requestAnimationFrame(draw);
    }
    function ensure() {
      if (ready) return;
      canvas = doc.getElementById('bgCanvas');
      if (!canvas) {
        canvas = el('canvas', 'bg-canvas'); canvas.id = 'bgCanvas'; canvas.setAttribute('aria-hidden', 'true');
        doc.body.insertBefore(canvas, doc.body.firstChild);
      }
      if (!$('.bg-aurora')) {
        var au = el('div', 'bg-aurora'); au.setAttribute('aria-hidden', 'true');
        doc.body.insertBefore(au, canvas.nextSibling);
      }
      try { ctx = canvas.getContext('2d'); } catch (e) { ctx = null; }
      ready = true;
      if (!ctx) return;
      if (!liteMode) { resize(); start(); }
      window.addEventListener('resize', function () { if (!liteMode) resize(); }, { passive: true });
      doc.addEventListener('visibilitychange', function () {
        if (!doc.hidden && !liteMode) {
          startTime = performance.now();
          slowMs = 0;
          if (reduceMotion || stoppedForPerf) drawOnce(); else start();
        }
      });
    }
    function setLite(on) {
      liteMode = !!on;
      root.classList.toggle('perf-lite', liteMode);
      if (liteMode) {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
      } else {
        stoppedForPerf = false;
        slowMs = 0;
        avgFrameMs = 16.7;
        startTime = performance.now();
        if (ready && ctx) { resize(); if (reduceMotion) drawOnce(); else start(); }
      }
    }
    function isLite() { return liteMode; }
    function setColors() {

    }
    return { ensure: ensure, setColors: setColors, setLite: setLite, isLite: isLite };
  })();

  bg.ensure();

  var perfBtn = $('#perfToggle');
  function syncPerfBtn() {
    if (!perfBtn) return;
    var on = bg.isLite();
    perfBtn.classList.toggle('is-on', on);
    perfBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    perfBtn.textContent = on ? '🌙' : '✨';
    var label = on ? 'Включить эффекты фона' : 'Убрать эффекты фона';
    perfBtn.setAttribute('aria-label', label);
    perfBtn.setAttribute('title', label);
  }
  syncPerfBtn();
  if (perfBtn) {
    perfBtn.addEventListener('click', function () {
      var next = !bg.isLite();
      bg.setLite(next);
      try { localStorage.setItem('astra_lite', next ? '1' : '0'); } catch (e) {  }
      syncPerfBtn();
    });
  }

  applyTheme(BRAND[0][0], BRAND[0][1], true);

  function closeMenu() {
    $$('.nav-links').forEach(function (nav) { nav.classList.remove('show'); });
    $$('.menu-btn').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); b.textContent = '☰'; });
  }
  $$('.menu-btn').forEach(function (btn) {
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = !$$('.nav-links').some(function (n) { return n.classList.contains('show'); });
      $$('.nav-links').forEach(function (nav) { nav.classList.toggle('show', open); });
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? '✕' : '☰';
    });
  });
  doc.addEventListener('click', function (e) {
    if (!e.target.closest || (!e.target.closest('.nav-links') && !e.target.closest('.menu-btn'))) closeMenu();
  });
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
  $$('.nav-links a').forEach(function (a) { a.addEventListener('click', closeMenu); });

  var header = $('.header');
  if (header) {
    var hdrTicking = false;
    var onScrollHdr = function () {
      if (hdrTicking) return; hdrTicking = true;
      requestAnimationFrame(function () { header.classList.toggle('is-scrolled', window.scrollY > 10); hdrTicking = false; });
    };
    window.addEventListener('scroll', onScrollHdr, { passive: true });
    onScrollHdr();
  }

  $$('.feature-grid .reveal, .social-grid .reveal, .steps .step').forEach(function (c, i) {
    if (c.classList.contains('reveal')) c.style.transitionDelay = Math.min(i * 70, 420) + 'ms';
  });
  var revealEls = $$('.reveal');
  if ('IntersectionObserver' in window && !reduceMotion) {
    var vh = window.innerHeight || 900;
    var revObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { entry.target.classList.add('visible'); revObs.unobserve(entry.target); }
      });
    }, { threshold: 0.01, rootMargin: '60px 0px 60px 0px' });
    revealEls.forEach(function (elm) {
      var rect = elm.getBoundingClientRect();
      if (rect.top < vh * 1.05 && rect.bottom > 0) {
        elm.style.transitionDelay = '0ms';
        elm.classList.add('visible');
      } else {
        revObs.observe(elm);
      }
    });
  } else {
    revealEls.forEach(function (elm) { elm.classList.add('visible'); elm.style.transitionDelay = '0ms'; });
  }

  var TAG_LABELS = {
    pvp: 'PvP', aggressive: 'Агрессия', melee: 'Ближний бой', ranged: 'Дальний бой',
    magic: 'Магия', stealth: 'Скрытность', mobile: 'Мобильность', sky: 'Небо и полёт',
    water: 'Вода', cave: 'Пещеры', miner: 'Шахты', builder: 'Строительство',
    support: 'Поддержка', team: 'Команда', tank: 'Танк', explorer: 'Разведка',
    peaceful: 'Спокойная игра', easy: 'Лёгкий старт', medium: 'Средний баланс', hard: 'Хардкор',
    balanced: 'Универсальность', night: 'Ночной стиль', nature: 'Природа', nether: 'Незер',
    fire: 'Огонь', ice: 'Лёд', hunter: 'Охота', smart: 'Тактика',
    fun: 'Веселье и троллинг', altar: 'Алтарь / портал', teleport: 'Телепорты', storage: 'Свой инвентарь',
    lightarmor: 'Без тяж. брони', veggie: 'Без мяса', meat: 'Мясо / рыба'
  };
  var QUIZ_DIFF_RANK = { 'Лёгкая': 1, 'Средняя': 2, 'Сложная': 3 };

  var RACES = window.ASTRA_RACES || [];
  var raceStage = $('#raceStage');
  if (raceStage && RACES.length) initRaces();

  function typeLabel(t) { return t === 'classic' ? 'CLASSIC ORIGINS' : 'ASTRA ORIGINAL'; }
  function plural(n, forms) {
    var m = Math.abs(n) % 100, m1 = m % 10;
    if (m > 10 && m < 20) return forms[2];
    if (m1 > 1 && m1 < 5) return forms[1];
    if (m1 === 1) return forms[0];
    return forms[2];
  }

  function guideOfRace(r) {
    var map = window.ASTRA_GUIDES || {};
    return r && r.guide && map[r.guide] ? map[r.guide] : null;
  }
  function guideHref(r, g) { return 'guides.html#' + (r && r.guide ? r.guide : ''); }
  function makeGuideMini(r, extraCls) {
    var g = guideOfRace(r); if (!g) return null;
    var a = el('a', 'gd-mini' + (extraCls ? ' ' + extraCls : ''));
    a.href = guideHref(r, g);
    a.style.setProperty('--g1', r.theme[0]); a.style.setProperty('--g2', r.theme[1]);
    a.style.setProperty('--g1-rgb', rgbStr(parseColor(r.theme[0]))); a.style.setProperty('--g2-rgb', rgbStr(parseColor(r.theme[1])));
    var th = el('span', 'gd-mini-thumb');
    if (g.thumb) {
      var img = doc.createElement('img');
      img.src = g.thumb; img.alt = ''; img.width = 1280; img.height = 720; img.loading = 'lazy'; img.decoding = 'async';
      th.appendChild(img);
    } else {
      th.classList.add('is-icon');
      var ico = el('span', 'gd-mini-ico');
      ico.setAttribute('aria-hidden', 'true');
      ico.textContent = g.icon || (r && r.icon) || '◈';
      th.appendChild(ico);
    }
    var tx = el('span', 'gd-mini-txt');
    var kick = el('span', 'gd-mini-kicker'); kick.textContent = 'ГАЙД · ' + String(g.kind || 'Алтарь').toUpperCase();
    var title = el('b', 'gd-mini-title'); title.textContent = g.title;
    var desc = el('span', 'gd-mini-desc'); desc.textContent = g.short;
    tx.appendChild(kick); tx.appendChild(title); tx.appendChild(desc);
    var go = el('span', 'gd-mini-go'); go.setAttribute('aria-hidden', 'true'); go.textContent = 'ОТКРЫТЬ →';
    a.appendChild(th); a.appendChild(tx); a.appendChild(go);
    return a;
  }

  function initRaces() {
    var stage = raceStage;
    var panel = $('#rcPanel'), rail = $('#raceRail'), dotsEl = $('#rcDots');
    var catEl = $('#rcCategory'), idxEl = $('#rcIndex'), ghostEl = $('#rcGhost');
    var prevBtn = $('#rcPrev'), nextBtn = $('#rcNext'), carPrev = $('#rcCarPrev'), carNext = $('#rcCarNext');
    var carEl = $('.rc-carousel'), searchEl = $('#raceSearch'), emptyEl = $('#rcEmpty'), emptyReset = $('#rcEmptyReset');
    var filterBtns = $$('.filter');
    var rollBtn = $('#rcRoulette'), rollGo = $('#rcRouletteGo'), rollBadge = $('#rcRollBadge'), rollFx = $('#rcRollFx');

    var bySlug = {}, order = {};
    RACES.forEach(function (r, i) {
      if (!r.theme || r.theme.length < 2) r.theme = [r.accent || '#ff4de1', '#a64cff'];
      bySlug[r.slug] = r; order[r.slug] = i;
      var abil = (r.abilities || []).map(function (a) { return [a.key, a.name, a.desc].join(' '); }).join(' ');
      var qLabels = (r.quizTags || []).map(function (t) { return TAG_LABELS[t] || t; }).join(' ');
      r._hay = norm([
        r.name, r.role || '', r.desc || '', (r.tags || []).join(' '), (r.good || []).join(' '), (r.bad || []).join(' '),
        typeLabel(r.type), r.slug, r.hearts || '', r.size || '', r.difficulty || '', abil, qLabels
      ].join(' '));
    });

    var list = RACES.slice(), filter = 'all', query = '';
    var current = null, firstSelect = true, resizeTick = 0;
    var rolling = false, rollTimer = 0, badgeTimer = 0;

    function buildRail() {
      rail.innerHTML = '';
      var frag = doc.createDocumentFragment();
      list.forEach(function (r) {
        var b = el('button', 'rc-card');
        b.type = 'button'; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', 'false');
        b.setAttribute('data-slug', r.slug);
        b.style.setProperty('--c1', r.theme[0]); b.style.setProperty('--c2', r.theme[1]);
        var txt = el('span', 'rc-card-txt');
        var nm = el('span', 'rc-card-name'); nm.textContent = r.name;
        var rl = el('span', 'rc-card-role'); rl.textContent = r.role || '';
        txt.appendChild(nm); txt.appendChild(rl);
        var no = el('span', 'rc-card-no'); no.textContent = pad2(order[r.slug] + 1);
        b.appendChild(txt); b.appendChild(no);
        b.addEventListener('click', function () { selectRace(r.slug, { scroll: false }); });
        frag.appendChild(b);
      });
      rail.appendChild(frag);
      rail.scrollLeft = 0;
    }

    function buildDots() {
      dotsEl.innerHTML = '';
      var frag = doc.createDocumentFragment();
      list.forEach(function (r) {
        var d = el('button', 'rc-dot');
        d.type = 'button'; d.setAttribute('data-slug', r.slug);
        d.setAttribute('aria-label', 'Раса ' + r.name);
        d.title = r.name;
        d.addEventListener('click', function () { selectRace(r.slug, { scroll: true }); });
        frag.appendChild(d);
      });
      dotsEl.appendChild(frag);
    }

    function markRailActive(slug, scroll) {
      $$('.rc-card', rail).forEach(function (c) {
        var on = c.getAttribute('data-slug') === slug;
        c.classList.toggle('is-active', on);
        c.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $$('.rc-dot', dotsEl).forEach(function (d) {
        var on = d.getAttribute('data-slug') === slug;
        d.classList.toggle('is-active', on);
        if (on) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
      });
      if (scroll) {
        var act = $('.rc-card.is-active', rail);
        if (act) {
          var max = rail.scrollWidth - rail.clientWidth;
          var target = clamp(act.offsetLeft - (rail.clientWidth - act.offsetWidth) / 2, 0, Math.max(0, max));
          if (rail.scrollTo) rail.scrollTo({ left: target, behavior: reduceMotion ? 'auto' : 'smooth' });
          else rail.scrollLeft = target;
        }
      }
    }

    function updateArrows() {
      if (!carPrev || !carNext) return;
      var max = rail.scrollWidth - rail.clientWidth - 2;
      if (max <= 2) { carPrev.disabled = true; carNext.disabled = true; return; }
      carPrev.disabled = rail.scrollLeft <= 2;
      carNext.disabled = rail.scrollLeft >= max;
    }

    function updateNavState() {
      var none = !list.length;
      if (prevBtn) prevBtn.disabled = none;
      if (nextBtn) nextBtn.disabled = none;
      if (dotsEl) dotsEl.classList.toggle('is-hidden', none);
    }

    function updateEmpty() {
      var none = !list.length;
      if (emptyEl) emptyEl.hidden = !none;
      if (carEl) carEl.classList.toggle('is-empty', none);
    }

    function metaStat(n, label) {
      var d = el('div', 'rc-meta-item');
      var b = el('b'); b.textContent = pad2(n);
      var s = el('span'); s.textContent = label;
      d.appendChild(b); d.appendChild(s);
      return d;
    }
    function listBlock(title, items, kind, mark) {
      var sec = el('section', 'rc-block is-' + kind);
      var h = el('h3', 'rc-block-title');
      var t = el('span', 'rc-block-name'); t.textContent = title;
      var c = el('span', 'rc-block-count'); c.textContent = pad2(items.length);
      h.appendChild(t); h.appendChild(c);
      var ul = el('ul', 'rc-block-list');
      items.forEach(function (it) {
        var li = doc.createElement('li');
        var ic = el('i', 'rc-li-mark'); ic.textContent = mark; ic.setAttribute('aria-hidden', 'true');
        var tx = el('span', 'rc-li-text'); tx.textContent = it;
        li.appendChild(ic); li.appendChild(tx);
        ul.appendChild(li);
      });
      sec.appendChild(h); sec.appendChild(ul);
      return sec;
    }

    function renderPanel(r) {
      var isCustom = r.type === 'custom', good = r.good || [], bad = r.bad || [], tags = r.tags || [];
      var frag = doc.createDocumentFragment();

      var head = el('div', 'rc-p-head');
      var top = el('div', 'rc-p-top');
      var badges = el('div', 'rc-badges');
      var b1 = el('span', 'rc-badge ' + (isCustom ? 'is-custom' : 'is-classic')); b1.textContent = typeLabel(r.type);
      var b2 = el('span', 'rc-badge is-num'); b2.textContent = 'РАСА ' + pad2(order[r.slug] + 1) + ' / ' + pad2(RACES.length);
      badges.appendChild(b1); badges.appendChild(b2);
      var up = upgradeBadgeEl(r); if (up) badges.appendChild(up);
      top.appendChild(badges);
      head.appendChild(top);

      var h2 = el('h2', 'rc-name'); h2.textContent = r.name; h2.tabIndex = -1;
      var role = el('div', 'rc-role'); role.textContent = r.role || '';
      head.appendChild(h2); head.appendChild(role);
      frag.appendChild(head);

      var desc = el('p', 'rc-desc'); desc.textContent = r.desc || ''; frag.appendChild(desc);

      if (tags.length) {
        var tagWrap = el('div', 'rc-tags');
        tags.forEach(function (t) { var s = el('span', 'rc-tag'); s.textContent = t; tagWrap.appendChild(s); });
        frag.appendChild(tagWrap);
      }

      var facts = factsEl(r);
      if (facts) frag.appendChild(facts);

      var meta = el('div', 'rc-meta');
      meta.appendChild(metaStat(good.length, plural(good.length, ['преимущество', 'преимущества', 'преимуществ'])));
      meta.appendChild(metaStat(tags.length, plural(tags.length, ['тег', 'тега', 'тегов'])));
      meta.appendChild(metaStat(bad.length, plural(bad.length, ['ограничение', 'ограничения', 'ограничений'])));
      frag.appendChild(meta);

      var abil = abilitiesBlockEl(r);
      if (abil) frag.appendChild(abil);

      var lists = el('div', 'rc-lists');
      lists.appendChild(listBlock('Преимущества', good, 'good', '✓'));
      lists.appendChild(listBlock('Ограничения', bad, 'bad', '!'));
      frag.appendChild(lists);

      var guideEl = makeGuideMini(r, 'rc-guide');
      if (guideEl) frag.appendChild(guideEl);

      var cta = el('div', 'rc-p-cta');
      var a1 = el('a', 'btn'); a1.href = 'https://t.me/astraorigin_bot'; a1.target = '_blank'; a1.rel = 'noopener'; a1.textContent = 'ПОДАТЬ ЗАЯВКУ ↗';
      var a2 = el('a', 'btn btn-outline'); a2.href = 'join.html'; a2.textContent = 'КАК ПОПАСТЬ';
      cta.appendChild(a1); cta.appendChild(a2);
      frag.appendChild(cta);

      panel.innerHTML = '';
      panel.appendChild(frag);
      panel.classList.remove('is-swap'); void panel.offsetWidth; panel.classList.add('is-swap');
    }

    function selectRace(slug, opts) {
      opts = opts || {};
      if (rolling) return;
      var r = bySlug[slug]; if (!r) return;
      var instant = firstSelect || !!opts.instant;
      current = r;
      var c1 = r.theme[0], c2 = r.theme[1];
      applyTheme(c1, c2, instant);
      if (catEl) catEl.textContent = typeLabel(r.type);
      if (idxEl) idxEl.textContent = pad2(order[r.slug] + 1) + ' / ' + pad2(RACES.length);
      if (ghostEl) ghostEl.textContent = r.name;
      stage.setAttribute('data-race', r.slug);
      stage.setAttribute('data-type', r.type);
      renderPanel(r);
      markRailActive(r.slug, opts.scroll !== false);
      if (!opts.fromHash) {
        try { if (location.hash.slice(1) !== r.slug) history.replaceState(null, '', '#' + r.slug); } catch (e) {  }
      }
      firstSelect = false;
    }

    function stepRace(dir) {
      if (rolling || !list.length || !current) return;
      var i = -1, k;
      for (k = 0; k < list.length; k++) if (list[k].slug === current.slug) { i = k; break; }
      if (i < 0) i = 0; else i = (i + dir + list.length) % list.length;
      selectRace(list[i].slug, { scroll: true });
    }

    function showRace(slug) {
      if (!bySlug[slug]) return false;
      if (!list.some(function (r) { return r.slug === slug; })) {
        clearFilters(); rebuildList();
      }
      if (list.some(function (r) { return r.slug === slug; })) { selectRace(slug, { scroll: true, fromHash: true }); return true; }
      return false;
    }

    function rebuildList() {
      var q = norm(query).trim().split(/\s+/).filter(Boolean);
      list = RACES.filter(function (r) {
        if (filter !== 'all' && r.type !== filter) return false;
        for (var k = 0; k < q.length; k++) if (r._hay.indexOf(q[k]) === -1) return false;
        return true;
      });
      buildRail(); buildDots(); updateEmpty(); updateNavState(); updateArrows();
      if (!list.length) return;
      var still = current && list.some(function (r) { return r.slug === current.slug; });
      if (still) markRailActive(current.slug, true);
      else selectRace(list[0].slug, { scroll: true });
      updateArrows();
    }

    function clearFilters() {
      query = ''; filter = 'all';
      if (searchEl) searchEl.value = '';
      syncFilterBtns();
    }
    function syncFilterBtns() {
      filterBtns.forEach(function (b) {
        var on = (b.getAttribute('data-filter') || 'all') === filter;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }

    function scrollRail(dir) {
      var d = Math.max(240, rail.clientWidth * 0.72) * dir;
      if (rail.scrollBy) rail.scrollBy({ left: d, behavior: reduceMotion ? 'auto' : 'smooth' });
      else rail.scrollLeft += d;
    }
    if (prevBtn) prevBtn.addEventListener('click', function () { stepRace(-1); });
    if (nextBtn) nextBtn.addEventListener('click', function () { stepRace(1); });
    if (carPrev) carPrev.addEventListener('click', function () { scrollRail(-1); });
    if (carNext) carNext.addEventListener('click', function () { scrollRail(1); });
    rail.addEventListener('scroll', function () { updateArrows(); }, { passive: true });
    window.addEventListener('resize', function () {
      if (resizeTick) return;
      resizeTick = requestAnimationFrame(function () { resizeTick = 0; updateArrows(); });
    }, { passive: true });

    filterBtns.forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.classList.contains('active') ? 'true' : 'false');
      btn.addEventListener('click', function () {
        filter = btn.getAttribute('data-filter') || 'all';
        syncFilterBtns(); rebuildList();
      });
    });

    if (searchEl) {
      searchEl.addEventListener('input', function () { query = searchEl.value || ''; rebuildList(); });
      searchEl.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (list.length) selectRace(list[0].slug, { scroll: true });
          searchEl.blur();
        } else if (e.key === 'Escape') {
          searchEl.value = ''; query = ''; rebuildList();
        }
      });
    }
    if (emptyReset) emptyReset.addEventListener('click', function () { clearFilters(); rebuildList(); });

    doc.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      var t = e.target, tag = t && t.tagName ? t.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepRace(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepRace(1); }
    });

    window.addEventListener('hashchange', function () {
      var slug = '';
      try { slug = decodeURIComponent((location.hash || '').slice(1)); } catch (err) { slug = (location.hash || '').slice(1); }
      if (slug === 'compare') {
        var cmp = $('#compare');
        if (cmp) { try { cmp.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' }); } catch (e) { window.scrollTo(0, cmp.offsetTop - 84); } }
        return;
      }
      if (slug && bySlug[slug] && (!current || current.slug !== slug)) showRace(slug);
    });

    function setRollBadge(text, cls) {
      if (!rollBadge) return;
      rollBadge.textContent = text;
      rollBadge.className = 'rc-roll-badge' + (cls ? ' ' + cls : '');
      rollBadge.hidden = false;
    }
    function previewRace(r) {
      applyTheme(r.theme[0], r.theme[1], true);
      if (ghostEl) ghostEl.textContent = r.name;
      if (catEl) catEl.textContent = 'РУЛЕТКА';
      if (idxEl) idxEl.textContent = '??? / ' + pad2(RACES.length);
      stage.setAttribute('data-race', r.slug);
      stage.setAttribute('data-type', r.type);
    }
    function rollConfetti(colors) {
      if (!rollFx || reduceMotion) return;
      rollFx.innerHTML = '';
      var n = 24, w = stage.clientWidth || 600;
      for (var i = 0; i < n; i++) {
        var s = el('span');
        var dx = Math.round((Math.random() - 0.5) * Math.min(w * 0.86, 560));
        var dy = Math.round(-40 + Math.random() * 220);
        s.style.setProperty('--dx', dx + 'px');
        s.style.setProperty('--dy', dy + 'px');
        s.style.setProperty('--rot', Math.round((Math.random() - 0.5) * 900) + 'deg');
        s.style.setProperty('--dur', (0.95 + Math.random() * 0.75).toFixed(2) + 's');
        s.style.background = colors[i % colors.length] || '#fff';
        s.style.left = (40 + Math.random() * 20) + '%';
        s.style.top = (36 + Math.random() * 16) + '%';
        if (i % 3 === 0) { s.style.width = '9px'; s.style.height = '9px'; s.style.borderRadius = '50%'; }
        else if (i % 3 === 1) { s.style.width = '5px'; s.style.height = '15px'; }
        else { s.style.width = '11px'; s.style.height = '6px'; }
        rollFx.appendChild(s);
      }
      setTimeout(function () { if (rollFx) rollFx.innerHTML = ''; }, 1900);
    }
    function finishRoulette(r) {
      rolling = false;
      if (rollTimer) { clearTimeout(rollTimer); rollTimer = 0; }
      stage.classList.remove('is-rolling');
      stage.removeAttribute('aria-busy');
      stage.classList.add('is-won');
      setTimeout(function () { stage.classList.remove('is-won'); }, 1300);
      if (rollBtn) { rollBtn.disabled = false; rollBtn.classList.remove('is-rolling'); rollBtn.removeAttribute('aria-busy'); }
      if (rollGo) rollGo.textContent = 'КРУТИТЬ →';
      if (searchEl) searchEl.disabled = false;
      filterBtns.forEach(function (b) { b.disabled = false; });
      selectRace(r.slug, { scroll: true, instant: reduceMotion });
      setRollBadge('★ ВЫПАЛО: ' + r.name, 'is-won');
      if (badgeTimer) clearTimeout(badgeTimer);
      badgeTimer = setTimeout(function () {
        if (rollBadge) { rollBadge.hidden = true; rollBadge.className = 'rc-roll-badge'; }
        badgeTimer = 0;
      }, 4200);
      rollConfetti([r.theme[0], r.theme[1], '#ffffff']);
    }
    function startRoulette() {
      if (rolling || !RACES.length) return;
      var pool = (list.length ? list : RACES).slice();
      var finalPool = current && pool.length > 1 ? pool.filter(function (r) { return r.slug !== current.slug; }) : pool;
      if (!finalPool.length) finalPool = pool;
      var finalR = finalPool[Math.floor(Math.random() * finalPool.length)];
      rolling = true;
      stage.classList.add('is-rolling');
      stage.classList.remove('is-won');
      stage.setAttribute('aria-busy', 'true');
      if (rollBtn) { rollBtn.disabled = true; rollBtn.classList.add('is-rolling'); rollBtn.setAttribute('aria-busy', 'true'); }
      if (rollGo) rollGo.textContent = 'КРУТИМ…';
      if (searchEl) searchEl.disabled = true;
      filterBtns.forEach(function (b) { b.disabled = true; });
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (badgeTimer) { clearTimeout(badgeTimer); badgeTimer = 0; }
      if (reduceMotion) { finishRoulette(finalR); return; }
      setRollBadge('КРУТИМ БАРАБАН…', 'is-live');
      var flick = pool.length ? pool : RACES;
      var total = 24, tick = 0;
      previewRace(flick[Math.floor(Math.random() * flick.length)]);
      var runTick = function () {
        if (!rolling) return;
        tick++;
        if (tick > total) { finishRoulette(finalR); return; }
        previewRace(flick[Math.floor(Math.random() * flick.length)]);
        var delay = 46 + Math.pow(tick / total, 2.25) * 240;
        rollTimer = setTimeout(runTick, delay);
      };
      rollTimer = setTimeout(runTick, 58);
    }
    if (rollBtn) rollBtn.addEventListener('click', startRoulette);

    syncFilterBtns();
    buildRail(); buildDots(); updateEmpty(); updateNavState();
    var initial = '';
    try { initial = decodeURIComponent((location.hash || '').slice(1)); } catch (err) { initial = (location.hash || '').slice(1); }
    var jumpCompare = initial === 'compare';
    if (jumpCompare || !bySlug[initial] || !list.some(function (r) { return r.slug === initial; })) initial = list.length ? list[0].slug : '';
    if (initial) selectRace(initial, { instant: true, scroll: true, fromHash: jumpCompare });
    if (jumpCompare) {
      setTimeout(function () {
        var c = $('#compare');
        if (c) { try { window.scrollTo({ top: c.getBoundingClientRect().top + window.pageYOffset - 84, behavior: 'auto' }); } catch (e) { window.scrollTo(0, c.offsetTop); } }
      }, 80);
    }
    updateArrows();
  }

  var STAT_AXES = ['atk', 'def', 'mob', 'mag', 'sup', 'stl'];
  var STAT_NAMES = { atk: 'Атака', def: 'Защита', mob: 'Мобильность', mag: 'Магия', sup: 'Поддержка', stl: 'Скрытность', dif: 'Сложность' };

  function statOfRace(r, key) {
    var s = r && r.stats, v = s ? +s[key] : NaN;
    if (isNaN(v)) v = 3;
    return clamp(Math.round(v), 1, 5);
  }

  function listBlockEl(title, items, kind, mark) {
    var sec = el('section', 'rc-block is-' + kind);
    var h = el('h3', 'rc-block-title');
    var t = el('span', 'rc-block-name'); t.textContent = title;
    var c = el('span', 'rc-block-count'); c.textContent = pad2(items.length);
    h.appendChild(t); h.appendChild(c);
    var ul = el('ul', 'rc-block-list');
    items.forEach(function (it) {
      var li = doc.createElement('li');
      var ic = el('i', 'rc-li-mark'); ic.textContent = mark; ic.setAttribute('aria-hidden', 'true');
      var tx = el('span', 'rc-li-text'); tx.textContent = it;
      li.appendChild(ic); li.appendChild(tx);
      ul.appendChild(li);
    });
    sec.appendChild(h); sec.appendChild(ul);
    return sec;
  }

  function factsEl(r) {
    if (!r) return null;
    var wrap = el('div', 'rc-facts');
    [['Здоровье', r.hearts || '—'], ['Рост', r.size || '—'], ['Сложность', r.difficulty || '—']].forEach(function (p) {
      var b = el('div', 'rc-fact');
      var s = el('span'); s.textContent = p[0];
      var v = el('b'); v.textContent = p[1];
      b.appendChild(s); b.appendChild(v);
      wrap.appendChild(b);
    });
    return wrap;
  }

  function abilitiesBlockEl(r) {
    var list = (r && r.abilities) || [];
    if (!list.length) return null;
    var sec = el('section', 'rc-block is-abil');
    var h = el('h3', 'rc-block-title');
    var t = el('span', 'rc-block-name'); t.textContent = 'Способности';
    var c = el('span', 'rc-block-count'); c.textContent = pad2(list.length);
    h.appendChild(t); h.appendChild(c);
    var wrap = el('div', 'rc-abil-list');
    list.forEach(function (a) {
      var item = el('div', 'rc-abil');
      var top = el('div', 'rc-abil-top');
      var k = el('span', 'rc-keycap'); k.textContent = a.key || 'Пассивка';
      var nm = el('b', 'rc-abil-name'); nm.textContent = a.name || '';
      top.appendChild(k); top.appendChild(nm);
      var d = el('p', 'rc-abil-desc'); d.textContent = a.desc || '';
      item.appendChild(top); item.appendChild(d);
      wrap.appendChild(item);
    });
    sec.appendChild(h); sec.appendChild(wrap);
    return sec;
  }

  function upgradeBadgeEl(r) {
    if (!r || !r.upgraded) return null;
    var b = el('span', 'rc-badge is-up'); b.textContent = 'УСИЛЕНА НА СЕРВЕРЕ';
    return b;
  }

  var CMP_STATS = [
    ['atk', 'АТАКА', 'Боевой потенциал'],
    ['def', 'ЗАЩИТА', 'Стойкость и живучесть'],
    ['mob', 'МОБИЛЬНОСТЬ', 'Скорость и свобода перемещения'],
    ['mag', 'МАГИЯ', 'Сила магических способностей'],
    ['sup', 'ПОДДЕРЖКА', 'Польза для команды и союзников'],
    ['stl', 'СКРЫТНОСТЬ', 'Скрытность и внезапность'],
    ['dif', 'СЛОЖНОСТЬ', 'Насколько трудно освоить расу (меньше — проще)']
  ];
  var CMP_RADAR = [
    ['atk', 'АТАКА'], ['mob', 'МОБИЛЬНОСТЬ'], ['mag', 'МАГИЯ'],
    ['sup', 'ПОДДЕРЖКА'], ['stl', 'СКРЫТНОСТЬ'], ['def', 'ЗАЩИТА']
  ];

  function initCompare() {
    var app = $('#cmpApp'); if (!app) return;
    var selA = $('#cmpSelectA'), selB = $('#cmpSelectB');
    var barsEl = $('#cmpBars'), verdictEl = $('#cmpVerdict'), radar = $('#cmpRadar');
    var legendA = $('#cmpLegendA'), legendB = $('#cmpLegendB');
    var swapBtn = $('#cmpSwap'), randBtn = $('#cmpRandom'), jumpBtn = $('#rcCompareJump');

    var bySlug = {}, orderMap = {};
    RACES.forEach(function (r, i) { bySlug[r.slug] = r; orderMap[r.slug] = i; });

    var st = { a: RACES[0].slug, b: RACES[1] ? RACES[1].slug : RACES[0].slug };
    var mainStage = $('#raceStage');
    var curSlug = mainStage ? mainStage.getAttribute('data-race') : '';
    if (bySlug[curSlug]) {
      st.a = curSlug;
      var alt = curSlug === 'vampire' ? 'avian' : 'vampire';
      if (!bySlug[alt] || alt === curSlug) {
        for (var ri = 0; ri < RACES.length; ri++) if (RACES[ri].slug !== curSlug) { alt = RACES[ri].slug; break; }
      }
      st.b = alt;
    }

    [selA, selB].forEach(function (sel) {
      if (!sel) return;
      var frag = doc.createDocumentFragment();
      RACES.forEach(function (r, i) {
        var o = doc.createElement('option');
        o.value = r.slug;
        o.textContent = pad2(i + 1) + ' · ' + r.name;
        frag.appendChild(o);
      });
      sel.appendChild(frag);
    });

    var rowRefs = {};
    if (barsEl) {
      CMP_STATS.forEach(function (d) {
        var row = el('div', 'cmp-row'); row.setAttribute('data-stat', d[0]);
        var sideA = el('div', 'cmp-side is-a');
        var vA = el('b', 'cmp-val'); var trA = el('div', 'cmp-track'); var fiA = el('i');
        trA.appendChild(fiA); sideA.appendChild(vA); sideA.appendChild(trA);
        var lab = el('div', 'cmp-label'); lab.textContent = d[1]; lab.title = d[2];
        var sideB = el('div', 'cmp-side is-b');
        var trB = el('div', 'cmp-track'); var fiB = el('i'); trB.appendChild(fiB);
        var vB = el('b', 'cmp-val'); sideB.appendChild(trB); sideB.appendChild(vB);
        row.appendChild(sideA); row.appendChild(lab); row.appendChild(sideB);
        barsEl.appendChild(row);
        rowRefs[d[0]] = { sideA: sideA, sideB: sideB, vA: vA, vB: vB, fiA: fiA, fiB: fiB };
      });
    }

    function renderCardBody(side, r) {
      var up = side.toUpperCase();
      var body = $('#cmpBody' + up), lists = $('#cmpLists' + up);
      if (!body) return;
      body.innerHTML = '';
      var badges = el('div', 'rc-badges');
      var b1 = el('span', 'rc-badge ' + (r.type === 'custom' ? 'is-custom' : 'is-classic')); b1.textContent = typeLabel(r.type);
      var b2 = el('span', 'rc-badge is-num'); b2.textContent = 'РАСА ' + pad2(orderMap[r.slug] + 1) + ' / ' + pad2(RACES.length);
      badges.appendChild(b1); badges.appendChild(b2);
      var upg = upgradeBadgeEl(r); if (upg) badges.appendChild(upg);
      body.appendChild(badges);
      var nm = el('h3', 'cmp-name'); nm.textContent = r.name; body.appendChild(nm);
      var role = el('div', 'rc-role'); role.textContent = r.role || ''; body.appendChild(role);
      var desc = el('p', 'rc-desc'); desc.textContent = r.desc || ''; body.appendChild(desc);
      var tags = r.tags || [];
      if (tags.length) {
        var tw = el('div', 'rc-tags');
        tags.forEach(function (t) { var s = el('span', 'rc-tag'); s.textContent = t; tw.appendChild(s); });
        body.appendChild(tw);
      }
      var cfacts = factsEl(r);
      if (cfacts) { cfacts.classList.add('is-compact'); body.appendChild(cfacts); }
      var cg = guideOfRace(r);
      if (cg) {
        var cgl = el('a', 'cmp-guide');
        cgl.href = guideHref(r, cg);
        var cglTop = el('span', 'cmp-guide-top');
        var cglIco = el('i'); cglIco.setAttribute('aria-hidden', 'true'); cglIco.textContent = '✦';
        var cglTitle = el('b'); cglTitle.textContent = 'Гайд · ' + cg.title;
        var cglGo = el('em'); cglGo.setAttribute('aria-hidden', 'true'); cglGo.textContent = '→';
        cglTop.appendChild(cglIco); cglTop.appendChild(cglTitle); cglTop.appendChild(cglGo);
        var cglDesc = el('span', 'cmp-guide-desc'); cglDesc.textContent = cg.short;
        cgl.appendChild(cglTop); cgl.appendChild(cglDesc);
        body.appendChild(cgl);
      }
      if (lists) {
        lists.innerHTML = '';
        var good = r.good || [], bad = r.bad || [];
        if (good.length) lists.appendChild(listBlockEl('Преимущества', good, 'good', '✓'));
        if (bad.length) lists.appendChild(listBlockEl('Ограничения', bad, 'bad', '!'));
      }
    }

    function drawRadar(A, B) {
      if (!radar) return;
      var rect = radar.getBoundingClientRect();
      var w = Math.round(rect.width), h = Math.round(rect.height);
      if (w < 10 || h < 10) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (radar.width !== Math.round(w * dpr) || radar.height !== Math.round(h * dpr)) {
        radar.width = Math.round(w * dpr); radar.height = Math.round(h * dpr);
      }
      var g = radar.getContext('2d'); if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      var small = w < 330;
      var cx = w / 2, cy = h / 2 + 4;
      var R = Math.max(44, Math.min(w, h) / 2 - (small ? 38 : 46));
      var n = CMP_RADAR.length, i, k;
      function pt(idx, f) {
        var a = -Math.PI / 2 + idx * TAU / n;
        return [cx + Math.cos(a) * f, cy + Math.sin(a) * f];
      }
      for (k = 1; k <= 5; k++) {
        g.beginPath();
        for (i = 0; i < n; i++) { var q = pt(i, R * k / 5); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }
        g.closePath();
        g.fillStyle = k % 2 ? 'rgba(255,255,255,.02)' : 'rgba(255,255,255,.04)';
        g.fill();
        g.strokeStyle = k === 5 ? 'rgba(255,255,255,.17)' : 'rgba(255,255,255,.075)';
        g.lineWidth = 1; g.stroke();
      }
      g.strokeStyle = 'rgba(255,255,255,.075)'; g.lineWidth = 1;
      for (i = 0; i < n; i++) { var e = pt(i, R); g.beginPath(); g.moveTo(cx, cy); g.lineTo(e[0], e[1]); g.stroke(); }
      function poly(race, stroke, fill, glow) {
        var j, p, v;
        g.beginPath();
        for (j = 0; j < n; j++) { v = statOfRace(race, CMP_RADAR[j][0]) / 5; p = pt(j, R * v); if (j) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }
        g.closePath();
        g.fillStyle = fill; g.fill();
        g.lineWidth = 2.4; g.lineJoin = 'round'; g.strokeStyle = stroke;
        if (glow) { g.save(); g.shadowColor = stroke; g.shadowBlur = 10; g.stroke(); g.restore(); } else g.stroke();
        for (j = 0; j < n; j++) {
          v = statOfRace(race, CMP_RADAR[j][0]) / 5; p = pt(j, R * v);
          g.beginPath(); g.arc(p[0], p[1], 3, 0, TAU);
          g.fillStyle = stroke; g.fill();
          g.lineWidth = 1.5; g.strokeStyle = 'rgba(8,6,15,.9)'; g.stroke();
        }
      }
      poly(B, B.theme[0], 'rgba(' + rgbStr(parseColor(B.theme[0])) + ',.16)', false);
      poly(A, A.theme[0], 'rgba(' + rgbStr(parseColor(A.theme[0])) + ',.2)', true);
      g.font = '800 ' + (small ? 8.5 : 10) + 'px Manrope, "Segoe UI", sans-serif';
      g.textBaseline = 'middle';
      for (i = 0; i < n; i++) {
        var a = -Math.PI / 2 + i * TAU / n;
        var lr = R + (small ? 15 : 19);
        var lx = cx + Math.cos(a) * lr, ly = cy + Math.sin(a) * lr;
        var tw = g.measureText(CMP_RADAR[i][1]).width;
        lx = Math.min(Math.max(lx, tw / 2 + 3), w - tw / 2 - 3);
        ly = Math.min(Math.max(ly, 8), h - 8);
        g.textAlign = 'center';
        g.fillStyle = 'rgba(233,228,246,.82)';
        g.fillText(CMP_RADAR[i][1], lx, ly);
      }
    }

    function renderVerdict(A, B) {
      if (!verdictEl) return;
      verdictEl.innerHTML = '';
      var winA = [], winB = [], ties = [];
      CMP_STATS.forEach(function (d) {
        if (d[0] === 'dif') return;
        var a = statOfRace(A, d[0]), b = statOfRace(B, d[0]);
        var nm = d[1].toLowerCase();
        if (a > b) winA.push(nm); else if (b > a) winB.push(nm); else ties.push(nm);
      });
      var main = el('div', 'cmp-verdict-main');
      if (winA.length === winB.length) {
        var p = el('b'); p.textContent = 'Ничья ' + winA.length + ':' + winB.length + '.';
        main.appendChild(p);
        main.appendChild(doc.createTextNode(' Расы делят преимущество' + (ties.length ? '; равны в: ' + ties.join(', ') + '.' : ' — выбирай по вкусу.')));
      } else {
        var aLeads = winA.length > winB.length;
        var lead = aLeads ? A : B, wins = aLeads ? winA : winB;
        var lb = el('b'); lb.textContent = lead.name; lb.style.color = aLeads ? 'var(--a1)' : 'var(--b1)';
        main.appendChild(lb);
        main.appendChild(doc.createTextNode(' берёт ' + wins.length + ' из 6 характеристик: ' + wins.join(', ') + '.'));
        if (ties.length) main.appendChild(doc.createTextNode(' Равны в: ' + ties.join(', ') + '.'));
      }
      var sub = el('div', 'cmp-verdict-sub');
      var dA = statOfRace(A, 'dif'), dB = statOfRace(B, 'dif');
      if (dA === dB) sub.textContent = 'Сложность освоения одинаковая: ' + dA + ' из 5.';
      else {
        var easyA = dA < dB, easy = easyA ? A : B;
        sub.appendChild(doc.createTextNode('Проще в освоении: '));
        var eb = el('b'); eb.textContent = easy.name; eb.style.color = easyA ? 'var(--a1)' : 'var(--b1)';
        sub.appendChild(eb);
        sub.appendChild(doc.createTextNode(' (' + Math.min(dA, dB) + '/5 против ' + Math.max(dA, dB) + '/5).'));
      }
      verdictEl.appendChild(main);
      verdictEl.appendChild(sub);
    }

    function renderCompare(instant) {
      var A = bySlug[st.a], B = bySlug[st.b];
      if (!A || !B) return;
      if (selA && selA.value !== st.a) selA.value = st.a;
      if (selB && selB.value !== st.b) selB.value = st.b;
      app.style.setProperty('--a1', A.theme[0]); app.style.setProperty('--a2', A.theme[1]);
      app.style.setProperty('--a1-rgb', rgbStr(parseColor(A.theme[0]))); app.style.setProperty('--a2-rgb', rgbStr(parseColor(A.theme[1])));
      app.style.setProperty('--b1', B.theme[0]); app.style.setProperty('--b2', B.theme[1]);
      app.style.setProperty('--b1-rgb', rgbStr(parseColor(B.theme[0]))); app.style.setProperty('--b2-rgb', rgbStr(parseColor(B.theme[1])));
      ['a', 'b'].forEach(function (side) {
        var r = side === 'a' ? A : B, up = side.toUpperCase();
        var card = $('.cmp-card[data-side="' + side + '"]', app);
        if (card) {
          card.style.setProperty('--c1', r.theme[0]); card.style.setProperty('--c2', r.theme[1]);
          card.style.setProperty('--c1-rgb', rgbStr(parseColor(r.theme[0]))); card.style.setProperty('--c2-rgb', rgbStr(parseColor(r.theme[1])));
        }
        renderCardBody(side, r);
        var ghost = $('#cmpGhost' + up); if (ghost) ghost.textContent = r.name;
      });
      CMP_STATS.forEach(function (d) {
        var key = d[0], ref = rowRefs[key]; if (!ref) return;
        var a = statOfRace(A, key), b = statOfRace(B, key);
        ref.vA.textContent = a; ref.vB.textContent = b;
        ref.fiA.style.width = (a / 5 * 100) + '%'; ref.fiB.style.width = (b / 5 * 100) + '%';
        var aWins = key === 'dif' ? a < b : a > b;
        var bWins = key === 'dif' ? b < a : b > a;
        ref.sideA.classList.toggle('is-win', aWins); ref.sideB.classList.toggle('is-win', bWins);
        ref.sideA.classList.toggle('is-lose', bWins); ref.sideB.classList.toggle('is-lose', aWins);
      });
      if (legendA) legendA.textContent = A.name;
      if (legendB) legendB.textContent = B.name;
      drawRadar(A, B);
      renderVerdict(A, B);
    }

    function pickSide(side, val) {
      if (!bySlug[val] || val === st[side]) return;
      var other = side === 'a' ? 'b' : 'a';
      var prev = st[side];
      st[side] = val;
      if (st[other] === val) st[other] = prev;
      renderCompare();
    }
    if (selA) selA.addEventListener('change', function () { pickSide('a', selA.value); });
    if (selB) selB.addEventListener('change', function () { pickSide('b', selB.value); });
    if (swapBtn) swapBtn.addEventListener('click', function () {
      var t = st.a; st.a = st.b; st.b = t;
      renderCompare();
    });
    if (randBtn) randBtn.addEventListener('click', function () {
      if (RACES.length < 2) return;
      var i = Math.floor(Math.random() * RACES.length), j = Math.floor(Math.random() * (RACES.length - 1));
      if (j >= i) j++;
      if (RACES.length > 2 && RACES[i].slug === st.a && RACES[j].slug === st.b) { j = (j + 1) % RACES.length; if (j === i) j = (j + 1) % RACES.length; }
      st.a = RACES[i].slug; st.b = RACES[j].slug;
      renderCompare();
    });
    if (jumpBtn) jumpBtn.addEventListener('click', function () {
      var cur = mainStage ? mainStage.getAttribute('data-race') : '';
      if (bySlug[cur] && cur !== st.a) { if (cur === st.b) st.b = st.a; st.a = cur; }
      renderCompare();
      var sec = $('#compare');
      if (sec) {
        var top = sec.getBoundingClientRect().top + window.pageYOffset - 84;
        try { window.scrollTo({ top: top, behavior: reduceMotion ? 'auto' : 'smooth' }); } catch (e) { window.scrollTo(0, top); }
      }
    });

    var rzT = 0;
    window.addEventListener('resize', function () {
      if (rzT) cancelAnimationFrame(rzT);
      rzT = requestAnimationFrame(function () {
        rzT = 0;
        var A = bySlug[st.a], B = bySlug[st.b];
        if (A && B) drawRadar(A, B);
      });
    }, { passive: true });

    renderCompare(true);
  }

  var QUIZ = [
    {
      q: 'Где ты чаще всего ставишь основную базу?',
      a: [
        { t: 'Глубоко под землёй, в пещере или в шахте', tags: { cave: 3, miner: 3, storage: 1 } },
        { t: 'У воды — на берегу, острове или под океаном', tags: { water: 4, hunter: 1 } },
        { t: 'В горах, в небе или на открытом пространстве', tags: { sky: 3, mobile: 2, explorer: 2 } },
        { t: 'В лесу или поляне — тихо, красиво и уютно', tags: { nature: 4, builder: 2, peaceful: 1 } },
        { t: 'Хоть в Незере, хоть в Энде — я везде выживу', tags: { nether: 4, fire: 2, teleport: 1 } }
      ]
    },
    {
      q: 'Как ты чаще всего ведёшь себя в PvP?',
      a: [
        { t: 'Лезу в ближний бой и давлю уроном или жирным HP', tags: { melee: 4, aggressive: 2, tank: 2 } },
        { t: 'Бью издалека магией, снарядами или молниями', tags: { ranged: 3, magic: 3, smart: 1 } },
        { t: 'Прячусь, бью из засады и быстро ухожу', tags: { stealth: 3, mobile: 2, teleport: 2 } },
        { t: 'Помогаю команде, баффаю или спасаю союзников', tags: { support: 4, team: 3, smart: 1 } },
        { t: 'Стараюсь вообще не драться — лучше выживание', tags: { peaceful: 3, easy: 2, builder: 2 } }
      ]
    },
    {
      q: 'Какой уровень сложности рас тебе норм?',
      a: [
        { t: 'Лёгкий — хочу просто играть без лишней боли', tags: { easy: 4, balanced: 2 } },
        { t: 'Средний — пара слабостей за классные фишки норм', tags: { medium: 4, explorer: 1, fun: 1 } },
        { t: 'Хардкор — готов к жёстким минусам ради силы', tags: { hard: 4, aggressive: 1, altar: 1 } }
      ]
    },
    {
      q: 'Чем ты обычно занят первые пару часов после вайпа?',
      a: [
        { t: 'Быстро копаю шахту и лутаю пол-инвентаря ресурсов', tags: { miner: 3, storage: 3, cave: 2 } },
        { t: 'Исследую мир, структуры, пещеры и биомы', tags: { explorer: 4, mobile: 2, teleport: 1 } },
        { t: 'Строю базу, фермы и разбираюсь в механиках', tags: { builder: 3, smart: 2, balanced: 1 } },
        { t: 'Охочусь, собираю экипировку и готовлюсь к файтам', tags: { pvp: 3, hunter: 3, aggressive: 1 } }
      ]
    },
    {
      q: 'Какая фишка звучит для тебя интереснее всего?',
      a: [
        { t: 'Невидимость, полёт или проход сквозь стены', tags: { stealth: 2, sky: 2, teleport: 3, mobile: 1 } },
        { t: 'Заклинания, алтари, телекинез или орбитальный удар', tags: { magic: 3, altar: 3, smart: 2 } },
        { t: 'Свой встроенный инвентарь, 20–40 сердец или живучесть', tags: { tank: 3, storage: 3, melee: 2 } },
        { t: 'Маскировка под блоки, побег в лес или хитрые трюки', tags: { fun: 4, nature: 2, stealth: 2 } }
      ]
    },
    {
      q: 'С каким ограничением тебе проще всего смириться?',
      a: [
        { t: 'Особая еда: только мясо/рыба или без мяса', tags: { meat: 3, veggie: 3, hunter: 1 } },
        { t: 'Нельзя носить щит или тяжёлую броню', tags: { lightarmor: 4, mobile: 1, ranged: 1 } },
        { t: 'Зависимость от солнца, воды, погоды или холода', tags: { night: 3, ice: 2, water: 2, fire: 1 } },
        { t: 'Постройка алтаря или портала для полной силы', tags: { altar: 4, smart: 1, hard: 1 } }
      ]
    },
    {
      q: 'Какая тема или стихия тебе ближе по духу?',
      a: [
        { t: 'Огонь, лава и Незер', tags: { fire: 4, nether: 3 } },
        { t: 'Холод, лёд и заморозка', tags: { ice: 4, magic: 2 } },
        { t: 'Вода, океан и акулы', tags: { water: 4, hunter: 1 } },
        { t: 'Ночь, тени, кровь и призраки', tags: { night: 4, stealth: 2 } },
        { t: 'Природа, ветер, небо и свобода', tags: { nature: 3, sky: 2, peaceful: 1 } }
      ]
    },
    {
      q: 'Как ты чаще всего играешь на сервере?',
      a: [
        { t: 'Соло — сам себе хозяин и ни от кого не завишу', tags: { explorer: 2, miner: 2, stealth: 2, balanced: 1 } },
        { t: 'В команде — хочу приносить пользу друзьям', tags: { team: 4, support: 3 } },
        { t: 'Люблю врываться в толпу и выдерживать урон', tags: { tank: 3, melee: 3, pvp: 2 } },
        { t: 'Экспериментирую с багами, блоками и троллю друзей', tags: { fun: 4, smart: 2, stealth: 1 } }
      ]
    },
    {
      q: 'Что для тебя с едой в Майнкрафте?',
      a: [
        { t: 'Без разницы — привыкну есть что угодно', tags: { balanced: 2, easy: 1, medium: 1 } },
        { t: 'Мясо и рыба — вообще не проблема', tags: { meat: 4, hunter: 2, aggressive: 1 } },
        { t: 'Хлеб, морковь, ягоды — легко проживу без мяса', tags: { veggie: 4, peaceful: 2, easy: 1 } },
        { t: 'Люблю механики, где еда меняется на охоту или кровь', tags: { night: 3, hard: 1, pvp: 1, hunter: 2 } }
      ]
    },
    {
      q: 'Что тебе приносит больше всего кайфа к концу сезона?',
      a: [
        { t: 'Построенные базы, склады и продуманные фермы', tags: { builder: 4, storage: 2, balanced: 1 } },
        { t: 'Победы в PvP и репутация опасного бойца', tags: { pvp: 4, aggressive: 2, melee: 1 } },
        { t: 'Редкие алтари, заклинания и крутые механики', tags: { altar: 3, magic: 3, smart: 2 } },
        { t: 'Спокойно общаться в войсе и бегать с друзьями', tags: { peaceful: 3, team: 3, fun: 1, easy: 1 } }
      ]
    }
  ];

  function rankRaces(answers) {
    var totals = {};
    var maxTagPossible = 0;
    answers.forEach(function (ai, qi) {
      var q = QUIZ[qi];
      if (!q || !q.a[ai]) return;
      var tags = q.a[ai].tags || {};
      for (var k in tags) {
        if (!Object.prototype.hasOwnProperty.call(tags, k)) continue;
        totals[k] = (totals[k] || 0) + tags[k];
        maxTagPossible += tags[k];
      }
    });

    var ranked = RACES.map(function (r, i) {
      var score = 0;
      var matched = [];
      var list = r.quizTags || [];
      list.forEach(function (t) {
        var v = totals[t] || 0;
        if (v > 0) {
          score += v;
          matched.push({ tag: t, weight: v });
        }
      });
      matched.sort(function (a, b) { return b.weight - a.weight; });
      var normScore = score / Math.sqrt(Math.max(1, list.length));
      return { race: r, score: normScore, raw: score, matched: matched, i: i };
    });
    ranked.sort(function (a, b) { return (b.score - a.score) || (a.i - b.i); });

    var topScore = ranked[0] && ranked[0].score > 0 ? ranked[0].score : 1;
    ranked.forEach(function (item, idx) {
      var ratio = item.score / topScore;
      item.pct = clamp(Math.round((idx === 0 ? 96 : ratio * 94) - (maxTagPossible < 10 ? 10 : 0)), 40, 98);
    });
    return ranked;
  }

  function initQuiz() {
    var app = $('#quizApp'); if (!app) return;
    var introEl = $('#qzIntro'), playEl = $('#qzPlay'), loadingEl = $('#qzLoading'), resultEl = $('#qzResult');
    var startBtn = $('#qzStart'), stepEl = $('#qzStep'), pctEl = $('#qzPct'), barEl = $('#qzBar'), progEl = $('#qzProgress');
    var qEl = $('#qzQuestion'), optsEl = $('#qzOptions'), qWrap = $('#qzQWrap'), backBtn = $('#qzBack'), toIntroBtn = $('#qzToIntro');
    var stage = $('#qzStage'), ghost = $('#qzGhost'), catEl = $('#qzCat'), idxEl = $('#qzIdx');
    var badgesEl = $('#qzBadges'), matchEl = $('#qzMatch'), matchVal = $('#qzMatchVal'), nameEl = $('#qzName'), roleEl = $('#qzRole'), descEl = $('#qzDesc'), tagsEl = $('#qzTags');
    var reasonsEl = $('#qzReasons'), qzFactsEl = $('#qzFacts'), statsEl = $('#qzStats'), difEl = $('#qzDif');
    var qzAbilitiesEl = $('#qzAbilities'), qzListsEl = $('#qzLists');
    var moreEl = $('#qzMore'), moreList = $('#qzMoreList'), qzGuide = $('#qzGuide');
    var allBtn = $('#qzAll'), shareBtn = $('#qzShare'), copyBtn = $('#qzCopy'), retakeBtn = $('#qzRetake');

    var bySlug = {}, orderMap = {};
    RACES.forEach(function (r, i) { bySlug[r.slug] = r; orderMap[r.slug] = i; });

    var state = { idx: 0, answers: [], locked: false, ranked: null, topList: null, current: null, fromQuiz: false, view: 'intro' };
    var timers = [], copyTimer = 0;

    function later(fn, ms) {
      var id = setTimeout(function () { timers = timers.filter(function (t) { return t !== id; }); fn(); }, ms);
      timers.push(id);
      return id;
    }
    function clearTimers() {
      timers.forEach(clearTimeout);
      timers = [];
    }
    function clearHash() {
      try { if (location.hash) history.replaceState(null, '', location.pathname + location.search); } catch (e) {  }
    }
    function showScreen(name) {
      state.view = name;
      introEl.hidden = name !== 'intro';
      playEl.hidden = name !== 'play';
      loadingEl.hidden = name !== 'loading';
      resultEl.hidden = name !== 'result';
    }
    function renderQuestion(focus) {
      var q = QUIZ[state.idx], total = QUIZ.length;
      stepEl.textContent = 'ВОПРОС ' + (state.idx + 1) + ' / ' + total;
      var pct = Math.round((state.idx + 1) / total * 100);
      pctEl.textContent = pct + '%';
      if (barEl) barEl.style.width = ((state.idx + 1) / total * 100) + '%';
      if (progEl) { progEl.setAttribute('aria-valuemax', String(total)); progEl.setAttribute('aria-valuenow', String(state.idx + 1)); }
      qEl.textContent = q.q;
      optsEl.innerHTML = '';
      q.a.forEach(function (ans, i) {
        var b = el('button', 'qz-opt'); b.type = 'button';
        var key = el('span', 'qz-opt-key'); key.textContent = String(i + 1); key.setAttribute('aria-hidden', 'true');
        var tx = el('span', 'qz-opt-tx'); tx.textContent = ans.t;
        b.appendChild(key); b.appendChild(tx);
        b.addEventListener('click', function () { pickAnswer(i, b); });
        optsEl.appendChild(b);
      });
      if (backBtn) backBtn.disabled = state.idx === 0;
      qWrap.classList.remove('is-enter');
      void qWrap.offsetWidth;
      qWrap.classList.add('is-enter');
      if (focus) { try { qEl.focus({ preventScroll: true }); } catch (e) { try { qEl.focus(); } catch (e2) {} } }
    }
    function pickAnswer(i, btn) {
      if (state.locked) return;
      state.locked = true;
      state.answers[state.idx] = i;
      $$('.qz-opt', optsEl).forEach(function (b) { b.disabled = true; });
      btn.classList.add('is-picked');
      later(function () {
        if (state.idx < QUIZ.length - 1) {
          state.idx++;
          state.locked = false;
          renderQuestion(true);
        } else {
          finishQuiz();
        }
      }, reduceMotion ? 40 : 240);
    }
    function finishQuiz() {
      if (barEl) barEl.style.width = '100%';
      if (pctEl) pctEl.textContent = '100%';
      showScreen('loading');
      later(function () {
        state.ranked = rankRaces(state.answers);
        state.topList = state.ranked.slice(0, 3);
        state.fromQuiz = true;
        showResult(state.ranked[0].race, { instant: false, fresh: true });
      }, reduceMotion ? 80 : 760);
    }
    function shareUrlFor(race) {
      return location.href.split('#')[0] + '#r=' + encodeURIComponent(race.slug);
    }
    function updateShare(race) {
      if (!shareBtn) return;
      var url = shareUrlFor(race);
      var text = 'Тест ASTRA ORIGINS определил мою расу — ' + race.name + '! А какая раса у тебя?';
      shareBtn.href = 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text);
    }
    function showResult(race, opts) {
      opts = opts || {};
      clearTimers();
      state.current = race;
      state.locked = false;
      showScreen('result');
      applyTheme(race.theme[0], race.theme[1], !!opts.instant);
      var ranked = state.ranked || [], entry = null;
      ranked.forEach(function (e) { if (e.race.slug === race.slug) entry = e; });
      var match = entry && entry.pct != null ? entry.pct : null;
      var matched = entry && entry.matched ? entry.matched : [];

      if (ghost) ghost.textContent = race.name;
      if (catEl) catEl.textContent = typeLabel(race.type);
      if (idxEl) idxEl.textContent = match != null ? 'СОВПАДЕНИЕ ' + match + '%' : 'ТВОЙ РЕЗУЛЬТАТ';
      stage.setAttribute('data-race', race.slug);
      stage.setAttribute('data-type', race.type);

      if (badgesEl) {
        badgesEl.innerHTML = '';
        var b1 = el('span', 'rc-badge ' + (race.type === 'custom' ? 'is-custom' : 'is-classic')); b1.textContent = typeLabel(race.type);
        var b2 = el('span', 'rc-badge is-num'); b2.textContent = 'РАСА ' + pad2(orderMap[race.slug] + 1) + ' / ' + pad2(RACES.length);
        badgesEl.appendChild(b1); badgesEl.appendChild(b2);
        var upb = upgradeBadgeEl(race); if (upb) badgesEl.appendChild(upb);
      }
      if (matchEl) matchEl.hidden = match == null;
      if (match != null && matchVal) matchVal.textContent = match + '%';

      if (reasonsEl) {
        reasonsEl.innerHTML = '';
        if (matched.length) {
          var rLab = el('div', 'qz-reasons-label'); rLab.textContent = 'Почему тебе подходит ' + race.name + ':';
          var rList = el('div', 'qz-reasons-list');
          matched.slice(0, 5).forEach(function (m) {
            var chip = el('span', 'qz-reason'); chip.textContent = TAG_LABELS[m.tag] || m.tag;
            rList.appendChild(chip);
          });
          reasonsEl.appendChild(rLab); reasonsEl.appendChild(rList);
          reasonsEl.hidden = false;
        } else reasonsEl.hidden = true;
      }

      if (nameEl) nameEl.textContent = race.name;
      if (roleEl) roleEl.textContent = race.role || '';
      if (descEl) descEl.textContent = race.desc || '';
      if (tagsEl) {
        tagsEl.innerHTML = '';
        (race.tags || []).forEach(function (t) { var s = el('span', 'rc-tag'); s.textContent = t; tagsEl.appendChild(s); });
      }
      if (qzFactsEl) {
        qzFactsEl.innerHTML = '';
        qzFactsEl.className = 'rc-facts is-quiz';
        var f = factsEl(race);
        if (f) { while (f.firstChild) qzFactsEl.appendChild(f.firstChild); }
      }
      if (statsEl) {
        statsEl.innerHTML = '';
        STAT_AXES.forEach(function (a) {
          var v = statOfRace(race, a);
          var row = el('div', 'qz-stat');
          var top = el('div', 'qz-stat-top');
          var l = el('span'); l.textContent = STAT_NAMES[a];
          var n = el('b'); n.textContent = v + '/5';
          top.appendChild(l); top.appendChild(n);
          var track = el('div', 'qz-stat-track'); var fill = el('i'); fill.style.width = (v / 5 * 100) + '%'; track.appendChild(fill);
          row.appendChild(top); row.appendChild(track); statsEl.appendChild(row);
        });
      }
      if (difEl) {
        difEl.innerHTML = '';
        var dif = statOfRace(race, 'dif');
        var dl = el('span'); dl.textContent = 'Сложность освоения';
        var pips = el('span', 'qz-pips'); pips.setAttribute('aria-hidden', 'true');
        for (var k = 1; k <= 5; k++) { var pip = doc.createElement('i'); if (k <= dif) pip.className = 'is-on'; pips.appendChild(pip); }
        var dv = el('b'); dv.textContent = dif + ' / 5';
        difEl.appendChild(dl); difEl.appendChild(pips); difEl.appendChild(dv);
      }
      if (qzAbilitiesEl) {
        qzAbilitiesEl.innerHTML = '';
        var ab = abilitiesBlockEl(race);
        if (ab) { qzAbilitiesEl.appendChild(ab); qzAbilitiesEl.hidden = false; } else qzAbilitiesEl.hidden = true;
      }
      if (qzListsEl) {
        var good = race.good || race.pros || [], bad = race.bad || race.cons || [];
        qzListsEl.innerHTML = '';
        if (good.length) qzListsEl.appendChild(listBlockEl('Плюсы', good, 'good', '✓'));
        if (bad.length) qzListsEl.appendChild(listBlockEl('Минусы', bad, 'bad', '!'));
        qzListsEl.hidden = !good.length && !bad.length;
      }
      if (moreEl && moreList) {
        var pool = (state.topList || []).filter(function (e) { return e.race.slug !== race.slug; });
        moreEl.hidden = !pool.length;
        moreList.innerHTML = '';
        pool.forEach(function (e) {
          var btn = el('button', 'qz-chip'); btn.type = 'button';
          var nm = el('b'); nm.textContent = e.race.name;
          btn.appendChild(nm);
          var pc = el('i'); pc.textContent = e.pct + '%'; btn.appendChild(pc);
          btn.style.setProperty('--c1', e.race.theme[0]); btn.style.setProperty('--c2', e.race.theme[1]);
          btn.addEventListener('click', function () { showResult(e.race, { instant: false }); });
          moreList.appendChild(btn);
        });
      }
      if (qzGuide) {
        qzGuide.innerHTML = '';
        var qgm = makeGuideMini(race);
        if (qgm) { qzGuide.appendChild(qgm); qzGuide.hidden = false; } else qzGuide.hidden = true;
      }
      if (allBtn) allBtn.href = 'races.html#' + race.slug;
      updateShare(race);
      if (retakeBtn) retakeBtn.textContent = state.fromQuiz ? 'ПРОЙТИ ЗАНОВО' : 'ПРОЙТИ ТЕСТ';
      if (copyBtn && copyTimer) { clearTimeout(copyTimer); copyTimer = 0; copyBtn.textContent = 'СКОПИРОВАТЬ ССЫЛКУ'; copyBtn.classList.remove('is-done'); }
      try { if (location.hash !== '#r=' + race.slug) history.replaceState(null, '', '#r=' + encodeURIComponent(race.slug)); } catch (e) {  }
      if (opts.fresh && nameEl) { try { nameEl.focus({ preventScroll: true }); } catch (e) {} }
    }
    function startQuiz() {
      clearTimers();
      state.idx = 0; state.answers = []; state.locked = false; state.ranked = null; state.topList = null; state.current = null; state.fromQuiz = false;
      applyTheme(BRAND[0][0], BRAND[0][1], false);
      clearHash();
      showScreen('play');
      renderQuestion(true);
    }
    function resetToIntro() {
      clearTimers();
      state.idx = 0; state.answers = []; state.locked = false; state.ranked = null; state.topList = null; state.current = null; state.fromQuiz = false;
      applyTheme(BRAND[0][0], BRAND[0][1], false);
      clearHash();
      showScreen('intro');
    }
    function slugFromHash() {
      var h = (location.hash || '').slice(1);
      if (!h) return '';
      try { h = decodeURIComponent(h); } catch (e) {}
      if (h.indexOf('r=') === 0) h = h.slice(2);
      return bySlug[h] ? h : '';
    }
    function showFromHash(slug) {
      var race = bySlug[slug]; if (!race) return;
      state.ranked = null; state.topList = null;
      state.fromQuiz = false;
      showResult(race, { instant: true });
    }
    function legacyCopy(text) {
      try {
        var ta = doc.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
        doc.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, ta.value.length);
        var ok = doc.execCommand && doc.execCommand('copy');
        doc.body.removeChild(ta);
        return !!ok;
      } catch (e) { return false; }
    }
    function copyText(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
      }
      return Promise.resolve(legacyCopy(text));
    }

    if (startBtn) startBtn.addEventListener('click', startQuiz);
    if (backBtn) backBtn.addEventListener('click', function () {
      if (state.locked || state.idx <= 0) return;
      state.idx--;
      state.answers.length = state.idx;
      renderQuestion(true);
    });
    if (toIntroBtn) toIntroBtn.addEventListener('click', resetToIntro);
    if (retakeBtn) retakeBtn.addEventListener('click', startQuiz);
    if (copyBtn) copyBtn.addEventListener('click', function () {
      if (!state.current) return;
      copyText(shareUrlFor(state.current)).then(function (ok) {
        copyBtn.textContent = ok ? 'ССЫЛКА СКОПИРОВАНА ✓' : 'НЕ УДАЛОСЬ СКОПИРОВАТЬ';
        copyBtn.classList.toggle('is-done', ok);
        if (copyTimer) clearTimeout(copyTimer);
        copyTimer = setTimeout(function () {
          copyBtn.textContent = 'СКОПИРОВАТЬ ССЫЛКУ';
          copyBtn.classList.remove('is-done');
          copyTimer = 0;
        }, 2400);
      });
    });
    doc.addEventListener('keydown', function (e) {
      if (state.view !== 'play') return;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      var t = e.target, tag = t && t.tagName ? t.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
      var num = parseInt(e.key, 10);
      if (num >= 1 && num <= 5 && QUIZ[state.idx] && QUIZ[state.idx].a[num - 1]) {
        e.preventDefault();
        if (state.locked) return;
        var btn = optsEl.querySelectorAll('.qz-opt')[num - 1];
        if (btn) pickAnswer(num - 1, btn);
      } else if ((e.key === 'ArrowLeft' || e.key === 'Backspace') && state.idx > 0) {
        e.preventDefault();
        if (state.locked) return;
        state.idx--;
        state.answers.length = state.idx;
        renderQuestion(true);
      }
    });

    window.addEventListener('hashchange', function () {
      var slug = slugFromHash();
      if (!slug) return;
      if (state.view === 'result' && state.current && state.current.slug === slug) return;
      showFromHash(slug);
    });

    var initial = slugFromHash();
    if (initial) showFromHash(initial);
    else showScreen('intro');
  }

  function initGuides() {
    var app = $('#guidesApp'); if (!app) return;
    var lb = $('#gdLightbox'); if (!lb) return;
    var img = $('#gdLbImg'), capEl = $('#gdLbCap'), countEl = $('#gdLbCount');
    var btnClose = $('#gdLbClose'), btnPrev = $('#gdLbPrev'), btnNext = $('#gdLbNext');
    var dialog = $('.gd-lb-dialog', lb);
    if (!img || !btnClose || !dialog) return;

    var shots = $$('[data-gd-shot]', app);
    var items = [];
    shots.forEach(function (a) {
      var im = a.querySelector('img');
      var src = a.getAttribute('data-full') || a.getAttribute('href') || (im ? im.getAttribute('src') : '');
      if (!src) return;
      var cap = a.getAttribute('data-caption') || (im ? im.getAttribute('alt') : '') || '';
      var pixelated = a.hasAttribute('data-pixelated');
      var n = items.length;
      items.push({ src: src, cap: cap, pixelated: pixelated });
      a.addEventListener('click', function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        openAt(n, a);
      });
    });
    if (!items.length) return;

    var open = false, idx = 0, lastFocus = null, touchX = 0, touchY = 0;
    if (btnPrev) btnPrev.hidden = items.length < 2;
    if (btnNext) btnNext.hidden = items.length < 2;

    function show(i) {
      idx = ((i % items.length) + items.length) % items.length;
      var it = items[idx];
      img.classList.add('is-loading');
      img.classList.toggle('is-pixelated', !!it.pixelated);
      img.src = it.src;
      img.alt = it.cap;
      if (capEl) capEl.textContent = it.cap;
      if (countEl) countEl.textContent = pad2(idx + 1) + ' / ' + pad2(items.length);
    }
    img.addEventListener('load', function () { img.classList.remove('is-loading'); });
    img.addEventListener('error', function () { img.classList.remove('is-loading'); });

    function openAt(i, from) {
      if (open) return;
      lastFocus = from || doc.activeElement;
      open = true;
      lb.hidden = false;
      root.classList.add('gd-lb-open');
      show(i);
      try { btnClose.focus({ preventScroll: true }); } catch (e) { try { btnClose.focus(); } catch (e2) {} }
    }
    function close() {
      if (!open) return;
      open = false;
      lb.hidden = true;
      root.classList.remove('gd-lb-open');
      img.classList.remove('is-loading');
      var back = lastFocus; lastFocus = null;
      if (back && back.focus) { try { back.focus({ preventScroll: true }); } catch (e) { try { back.focus(); } catch (e2) {} } }
    }
    function step(d) { if (open) show(idx + d); }

    btnClose.addEventListener('click', close);
    var backdrop = $('.gd-lb-backdrop', lb);
    if (backdrop) backdrop.addEventListener('click', close);
    if (btnPrev) btnPrev.addEventListener('click', function () { step(-1); });
    if (btnNext) btnNext.addEventListener('click', function () { step(1); });

    doc.addEventListener('keydown', function (e) {
      if (!open) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); step(1); return; }
      if (e.key === 'Tab') {
        var f = [btnClose, btnPrev, btnNext].filter(function (b) { return b && !b.hidden; });
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1], ae = doc.activeElement;
        if (e.shiftKey) { if (ae === first || !dialog.contains(ae)) { e.preventDefault(); last.focus(); } }
        else if (ae === last || !dialog.contains(ae)) { e.preventDefault(); first.focus(); }
      }
    });

    dialog.addEventListener('touchstart', function (e) {
      var t = e.changedTouches && e.changedTouches[0]; if (!t) return;
      touchX = t.clientX; touchY = t.clientY;
    }, { passive: true });
    dialog.addEventListener('touchend', function (e) {
      if (!open) return;
      var t = e.changedTouches && e.changedTouches[0]; if (!t) return;
      var dx = t.clientX - touchX, dy = t.clientY - touchY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.3) step(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  function initServerStatus() {
    var widgets = $$('[data-server-status]');
    if (!widgets.length) return;

    function copyTextSafe(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
      }
      return Promise.resolve(fallbackCopy(text));
    }
    function fallbackCopy(text) {
      try {
        var ta = doc.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
        doc.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, ta.value.length);
        var ok = doc.execCommand && doc.execCommand('copy');
        doc.body.removeChild(ta);
        return !!ok;
      } catch (e) { return false; }
    }

    function normalizeMcStatus(d) {
      if (!d || typeof d.online !== 'boolean') return null;
      var p = d.players || {};
      var list = (p.list || []).map(function (pl) {
        return (pl && (pl.name_clean || pl.name_raw || pl.name)) || (typeof pl === 'string' ? pl : '');
      }).filter(Boolean);
      return { online: d.online, count: p.online || 0, max: p.max || 0, list: list };
    }
    function normalizeMcsrvstat(d) {
      if (!d || typeof d.online !== 'boolean') return null;
      var p = d.players || {};
      var list = (p.list || []).map(function (pl) {
        return (pl && pl.name) || (typeof pl === 'string' ? pl : '');
      }).filter(Boolean);
      return { online: d.online, count: p.online || 0, max: p.max || 0, list: list };
    }

    function fetchStatus(ip) {
      var encoded = encodeURIComponent(ip);
      var primary = 'https://api.mcstatus.io/v2/status/java/' + encoded;
      var backup = 'https://api.mcsrvstat.us/3/' + encoded;
      return fetch(primary, { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error('status'); return r.json(); })
        .then(function (d) {
          var res = normalizeMcStatus(d);
          if (!res) throw new Error('bad');
          return res;
        })
        .catch(function () {
          return fetch(backup, { cache: 'no-store' })
            .then(function (r) { if (!r.ok) throw new Error('status'); return r.json(); })
            .then(function (d) {
              var res = normalizeMcsrvstat(d);
              if (!res) throw new Error('bad');
              return res;
            });
        });
    }

    function renderWidget(w, data, failed) {
      var stateEl = $('[data-srv-state]', w);
      var countEl = $('[data-srv-count]', w);
      var labelEl = $('[data-srv-label]', w);
      var playersEl = $('[data-srv-players]', w);
      var refreshBtn = $('[data-srv-refresh]', w);
      if (refreshBtn) refreshBtn.classList.remove('is-spin');

      w.classList.remove('is-online', 'is-offline');

      if (failed || !data) {
        if (stateEl) stateEl.textContent = 'Нет ответа';
        if (countEl) countEl.textContent = '—';
        if (labelEl) labelEl.textContent = 'не удалось проверить';
        if (playersEl) {
          playersEl.innerHTML = '';
          var lblErr = el('span', 'srv-players-label'); lblErr.textContent = 'Сейчас играют:';
          var emErr = el('span', 'srv-empty'); emErr.textContent = 'Не удалось получить список. Попробуй обновить позже.';
          playersEl.appendChild(lblErr); playersEl.appendChild(emErr);
        }
        return;
      }

      w.classList.add(data.online ? 'is-online' : 'is-offline');
      if (stateEl) stateEl.textContent = data.online ? 'Онлайн' : 'Оффлайн';

      if (!data.online) {
        if (countEl) countEl.textContent = '0';
        if (labelEl) labelEl.textContent = 'сервер выключен';
        if (playersEl) {
          playersEl.innerHTML = '';
          var lblOff = el('span', 'srv-players-label'); lblOff.textContent = 'Статус:';
          var emOff = el('span', 'srv-empty'); emOff.textContent = 'Сервер сейчас недоступен или перезагружается.';
          playersEl.appendChild(lblOff); playersEl.appendChild(emOff);
        }
        return;
      }

      var showMax = data.max > 0 && data.max <= 1000;
      if (countEl) countEl.textContent = showMax ? (data.count + ' / ' + data.max) : String(data.count);
      if (labelEl) labelEl.textContent = plural(data.count, ['игрок онлайн', 'игрока онлайн', 'игроков онлайн']);

      if (playersEl) {
        playersEl.innerHTML = '';
        var lbl = el('span', 'srv-players-label'); lbl.textContent = 'Сейчас играют:';
        playersEl.appendChild(lbl);
        if (!data.count) {
          var none = el('span', 'srv-empty'); none.textContent = 'Сейчас пусто — заходи первым.';
          playersEl.appendChild(none);
        } else if (data.list && data.list.length) {
          data.list.forEach(function (nick) {
            var chip = el('span', 'srv-player');
            var av = doc.createElement('img');
            av.src = 'https://mc-heads.net/avatar/' + encodeURIComponent(nick) + '/24';
            av.alt = '';
            av.width = 20; av.height = 20;
            av.loading = 'lazy'; av.decoding = 'async';
            av.addEventListener('error', function () { if (av.parentNode) av.parentNode.removeChild(av); });
            var nm = el('span'); nm.textContent = nick;
            chip.appendChild(av); chip.appendChild(nm);
            playersEl.appendChild(chip);
          });
          if (data.count > data.list.length) {
            var more = el('span', 'srv-empty');
            more.textContent = 'и ещё ' + (data.count - data.list.length);
            playersEl.appendChild(more);
          }
        } else {
          var hiddenList = el('span', 'srv-empty');
          hiddenList.textContent = 'Игроки в сети, но ники скрыты сервером.';
          playersEl.appendChild(hiddenList);
        }
      }
    }

    var activeIp = widgets[0].getAttribute('data-ip') || 'astraorigins.myserver.best';
    var loading = false;
    function refreshAll() {
      if (loading || !window.fetch) return;
      loading = true;
      widgets.forEach(function (w) {
        var b = $('[data-srv-refresh]', w);
        if (b) b.classList.add('is-spin');
      });
      fetchStatus(activeIp)
        .then(function (d) { widgets.forEach(function (w) { renderWidget(w, d, false); }); })
        .catch(function () { widgets.forEach(function (w) { renderWidget(w, null, true); }); })
        .then(function () { loading = false; });
    }

    widgets.forEach(function (w) {
      var ipBtn = $('[data-copy-ip]', w);
      var ipTxt = $('[data-srv-ip-text]', w);
      var copyTimer = 0;
      if (ipBtn) {
        ipBtn.addEventListener('click', function () {
          var val = ipBtn.getAttribute('data-copy-ip') || 'astraorigins.ru';
          copyTextSafe(val).then(function (ok) {
            if (ipTxt) ipTxt.textContent = ok ? val + ' · скопировано ✓' : val;
            ipBtn.classList.toggle('is-done', ok);
            if (copyTimer) clearTimeout(copyTimer);
            copyTimer = setTimeout(function () {
              if (ipTxt) ipTxt.textContent = val;
              ipBtn.classList.remove('is-done');
              copyTimer = 0;
            }, 2200);
          });
        });
      }
      var refBtn = $('[data-srv-refresh]', w);
      if (refBtn) refBtn.addEventListener('click', refreshAll);
    });

    refreshAll();
    setInterval(function () { if (!doc.hidden) refreshAll(); }, 60000);
    doc.addEventListener('visibilitychange', function () { if (!doc.hidden) refreshAll(); });
  }

  initServerStatus();
  if ($('#guidesApp')) initGuides();
  if ($('#cmpApp') && RACES.length) initCompare();
  if ($('#quizApp') && RACES.length) initQuiz();
})();
