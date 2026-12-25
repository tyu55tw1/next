/* 小日子 — 資料存在這支手機（IndexedDB）。只有自己開了「自動備份」，才會把加密過的備份存到自己的 Google 雲端硬碟（cloud.js）。 */
(function (root) {
  'use strict';

  var APP_VERSION = '1.1.0';
  var DAY_MS = 86400000;

  /* ===================== 日期（只用當地日期字串 YYYY-MM-DD） ===================== */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysInMonth(y, m) { return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }
  function isValidDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
    if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return false;
    return d <= daysInMonth(y, m);
  }
  // 把日期換成「第幾天」整數，用 UTC 純算日曆，不受時區或夏令時間影響
  function toDayNum(s) { return Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY_MS); }
  function fromDayNum(n) {
    var dt = new Date(n * DAY_MS);
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }
  function addDays(s, n) { return fromDayNum(toDayNum(s) + n); }
  function diffDays(a, b) { return toDayNum(b) - toDayNum(a); }
  // 手機當地的今天
  function todayStr(now) {
    var d = now || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function weekday(s) { return (toDayNum(s) % 7 + 7 + 4) % 7; } // 0=日
  var WD = ['日', '一', '二', '三', '四', '五', '六'];
  function fmtMD(s) { return (+s.slice(5, 7)) + '月' + (+s.slice(8, 10)) + '日'; }
  function fmtYMD(s) { return (+s.slice(0, 4)) + '年' + fmtMD(s); }
  function fmtWeek(s) { return '星期' + WD[weekday(s)]; }
  function fmtSmart(s, today) {
    return (today && s.slice(0, 4) !== today.slice(0, 4)) ? fmtYMD(s) : fmtMD(s);
  }
  function minDate(a, b) { return a < b ? a : b; }
  function maxDate(a, b) { return a > b ? a : b; }

  /* ===================== 小工具 ===================== */

  function median(arr) {
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var n = a.length;
    if (!n) return null;
    return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
  }
  function mean(arr) { if (!arr.length) return null; var s = 0; for (var i = 0; i < arr.length; i++) s += arr[i]; return s / arr.length; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function genId() {
    var c = root.crypto;
    if (c && c.randomUUID) return c.randomUUID();
    var b = new Uint8Array(16);
    if (c && c.getRandomValues) c.getRandomValues(b); else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(b, function (x) { return pad2(x.toString(16)).slice(-2); }).join('');
  }

  /* ===================== 常數 ===================== */

  var FLOWS = [
    { v: 'spotting', t: '點滴' }, { v: 'light', t: '少' }, { v: 'medium', t: '中' }, { v: 'heavy', t: '多' }
  ];
  var MOODS = ['平靜', '開心', '普通', '煩躁', '低落', '焦慮'];
  var DEFAULT_SYMPTOMS = ['頭痛', '腰痠', '腹脹', '胸脹', '長痘', '疲倦', '想吃東西', '腹瀉', '噁心', '失眠'];
  var DEFAULT_SETTINGS = { typicalLength: null, typicalCycle: null, showIntimacy: false, customSymptoms: [] };
  var LIMITS = {
    longPeriodDays: 8,   // 來超過 8 天
    shortCycle: 21,      // 週期短於 21 天
    longCycle: 45,       // 週期長於 45 天
    missedDays: 90,      // 超過 90 天沒來
    irregularSpread: 7,  // 最近週期最長減最短超過 7 天視為不規則
    recentCycles: 6
  };
  var DISCLAIMER = '預測只供參考，不能當避孕方法，也不能代替看醫生。';

  /* ===================== 生理期紀錄的檢查 ===================== */

  function sortPeriods(ps) {
    return ps.slice().sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  }
  function periodLength(p, today) { return diffDays(p.start, p.end || today) + 1; }

  // 檢查一筆生理期（新增或修改）。回傳 null 代表沒問題，否則回傳白話說明。
  function validatePeriod(periods, cand, today) {
    if (!isValidDate(cand.start)) return '開始日期看不懂，請重新選一次。';
    if (cand.start > today) return '開始日不能是還沒到的日子。';
    if (cand.end != null) {
      if (!isValidDate(cand.end)) return '結束日期看不懂，請重新選一次。';
      if (cand.end > today) return '結束日不能是還沒到的日子。';
      if (cand.end < cand.start) return '結束日不能早於開始日（' + fmtSmart(cand.start, today) + '）。';
    }
    var others = periods.filter(function (p) { return p.id !== cand.id; });
    var cs = cand.start, ce = cand.end || today;
    for (var i = 0; i < others.length; i++) {
      var o = others[i];
      if (o.start === cs) return fmtSmart(cs, today) + '已經記錄過開始了，同一天不用再按一次。';
    }
    if (cand.end == null) {
      var ongoing = others.filter(function (p) { return p.end == null; });
      if (ongoing.length) return fmtSmart(ongoing[0].start, today) + '開始的那次還沒結束，請先把它按結束。';
      var later = others.filter(function (p) { return p.start > cs; });
      if (later.length) return '這天之後還有 ' + fmtSmart(sortPeriods(later)[0].start, today) + ' 那次紀錄，請幫這次填上結束日。';
    }
    for (var j = 0; j < others.length; j++) {
      var p = others[j], ps = p.start, pe = p.end || today;
      if (cs <= pe && ps <= ce) return '跟 ' + fmtSmart(ps, today) + ' 開始的那次重疊了，兩次生理期的日子不能重複。';
      if (addDays(pe, 1) === cs || addDays(ce, 1) === ps) {
        return '跟 ' + fmtSmart(ps, today) + ' 那次剛好接在一起，看起來是同一次，請直接改那一次的日期。';
      }
    }
    return null;
  }

  function findPeriodOn(periods, date, today) {
    for (var i = 0; i < periods.length; i++) {
      var p = periods[i];
      if (date >= p.start && date <= (p.end || today)) return p;
    }
    return null;
  }

  /* ===================== 預測 ===================== */

  function cycleLengths(periods) {
    var ps = sortPeriods(periods), out = [];
    for (var i = 0; i + 1 < ps.length; i++) out.push(diffDays(ps[i].start, ps[i + 1].start));
    return out;
  }

  function predict(periods, settings, today) {
    settings = settings || {};
    var ps = sortPeriods(periods);
    if (!ps.length) return { hasData: false };
    var last = ps[ps.length - 1];
    var lengths = cycleLengths(ps);
    var recent = lengths.slice(-LIMITS.recentCycles);
    var used, excluded = [], cycle, minC, maxC, source;
    if (!recent.length) {
      cycle = settings.typicalCycle || 28;
      minC = maxC = cycle; used = [];
      source = settings.typicalCycle ? 'settings' : 'default';
    } else {
      // 先找中位數，離中位數太遠（超過 7 天或兩成）的那次不算進平均，避免一次特別長或短把預測拉歪
      var med = median(recent);
      var tol = Math.max(7, Math.round(med * 0.2));
      used = recent.filter(function (x) { return Math.abs(x - med) <= tol; });
      excluded = recent.filter(function (x) { return Math.abs(x - med) > tol; });
      if (!used.length) used = recent.slice();
      cycle = Math.round(mean(used));
      minC = Math.min.apply(null, used); maxC = Math.max.apply(null, used);
      source = 'history';
    }
    var doneLens = ps.filter(function (p) { return p.end; }).slice(-LIMITS.recentCycles).map(function (p) { return periodLength(p); });
    var periodLen = doneLens.length ? Math.round(median(doneLens)) : (settings.typicalLength || 5);
    var irregular = (maxC - minC) > LIMITS.irregularSpread;
    var next = addDays(last.start, cycle);
    var rangeStart = addDays(last.start, minC), rangeEnd = addDays(last.start, maxC);
    var ongoing = last.end == null;
    var cycleDay = diffDays(last.start, today) + 1;
    var ovulation = addDays(next, -14);
    var fertileStart = addDays(ovulation, -5), fertileEnd = addDays(ovulation, 1);
    var latestExpected = irregular ? rangeEnd : next;
    var lateDays = (!ongoing && today > latestExpected) ? diffDays(latestExpected, today) : 0;
    var daysUntil = diffDays(today, next);

    var phase;
    if (ongoing || (last.end && today <= last.end)) phase = 'period';
    else if (lateDays > 0 || (!irregular && today >= next) || (irregular && today >= rangeStart)) phase = 'waiting';
    else if (today >= fertileStart && today <= fertileEnd) phase = 'fertile';
    else if (diffDays(today, next) <= 7) phase = 'pms';
    else if (today < fertileStart) phase = 'after';
    else phase = 'luteal';

    return {
      hasData: true, last: last, ongoing: ongoing, cycleDay: cycleDay,
      cycle: cycle, minCycle: minC, maxCycle: maxC, periodLength: periodLen,
      next: next, rangeStart: rangeStart, rangeEnd: rangeEnd, irregular: irregular,
      daysUntil: daysUntil, lateDays: lateDays, late: lateDays > 0,
      lowData: recent.length < 3, cyclesUsed: used, cyclesExcluded: excluded, cycleCount: recent.length,
      source: source, ovulation: ovulation, fertileStart: fertileStart, fertileEnd: fertileEnd,
      expectedEnd: addDays(last.start, periodLen - 1), phase: phase
    };
  }

  var PHASE_TEXT = {
    period: '生理期', after: '生理期後', fertile: '排卵期前後', luteal: '排卵期後', pms: '經前', waiting: '等下一次'
  };

  // 月曆上要畫成「預測」的日子
  function predictedMarks(pred, today) {
    var period = {}, fertile = {};
    if (!pred || !pred.hasData) return { period: period, fertile: fertile };
    var i;
    if (pred.ongoing) {
      for (i = 0; i < pred.periodLength; i++) {
        var d0 = addDays(pred.last.start, i);
        if (d0 > today) period[d0] = true;
      }
    }
    if (!pred.late) {
      for (var k = 0; k < 3; k++) {
        var s = addDays(pred.next, k * pred.cycle);
        for (i = 0; i < pred.periodLength; i++) { var d = addDays(s, i); if (d > today) period[d] = true; }
        var ov = addDays(s, -14);
        for (i = -5; i <= 1; i++) { var f = addDays(ov, i); if (f > today && !period[f]) fertile[f] = true; }
      }
    }
    return { period: period, fertile: fertile };
  }

  /* ===================== 需要時提醒看醫生 ===================== */

  function computeAlerts(periods, days, today) {
    var ps = sortPeriods(periods), out = [];
    if (!ps.length) return out;
    var last = ps[ps.length - 1];
    var len = periodLength(last, today);
    if (len > LIMITS.longPeriodDays) {
      out.push(last.end == null ? {
        key: 'long-' + last.id + '-ongoing',
        title: '這次已經第 ' + len + ' 天了',
        body: '如果其實已經結束，可以按「結束了」並改成正確的日子。如果還在出血，一次來超過 8 天，建議找婦產科醫師看看。'
      } : {
        key: 'long-' + last.id,
        title: '上一次來了 ' + len + ' 天',
        body: '一次超過 8 天比一般長。如果常常這樣，或量也很多，建議找婦產科醫師聊聊。'
      });
    }
    var lens = cycleLengths(ps);
    if (lens.length >= 2) {
      var a = lens[lens.length - 2], b = lens[lens.length - 1];
      var out1 = function (x) { return x < LIMITS.shortCycle || x > LIMITS.longCycle; };
      if (out1(a) && out1(b)) {
        var kind = (a < LIMITS.shortCycle && b < LIMITS.shortCycle) ? '都短於 21 天' :
          (a > LIMITS.longCycle && b > LIMITS.longCycle) ? '都長於 45 天' : '都不在 21～45 天之間';
        out.push({
          key: 'cycle-' + ps[ps.length - 1].id,
          title: '最近兩次週期' + kind,
          body: '最近兩次分別是 ' + a + ' 天和 ' + b + ' 天。連續這樣的話，建議找婦產科醫師看看原因。'
        });
      }
    }
    if (last.end != null && diffDays(last.start, today) > LIMITS.missedDays) {
      out.push({
        key: 'missed-' + last.id,
        title: '已經超過 90 天沒來',
        body: '上次是 ' + fmtSmart(last.start, today) + '，到今天 ' + diffDays(last.start, today) + ' 天。如果有懷孕的可能，可以先驗孕；也建議找婦產科醫師看看。'
      });
    }
    var from = addDays(today, -30), hourly = null;
    for (var i = 0; i < days.length; i++) {
      var d = days[i];
      if (d.heavyHourly && d.date >= from && d.date <= today && (!hourly || d.date > hourly)) hourly = d.date;
    }
    if (hourly) {
      out.push({
        key: 'hourly-' + hourly,
        title: '量多到每小時都要換一片',
        body: fmtSmart(hourly, today) + '有這樣的紀錄。如果連續好幾個小時都這樣，或覺得頭暈、心跳很快、很累，請盡快就醫；平常常這樣也建議找婦產科醫師看看。'
      });
    }
    return out;
  }

  /* ===================== 每天的紀錄 ===================== */

  function sanitizeDay(d) {
    if (!d || !isValidDate(d.date)) return null;
    var out = { date: d.date };
    if (FLOWS.some(function (f) { return f.v === d.flow; })) out.flow = d.flow;
    if (d.heavyHourly === true) out.heavyHourly = true;
    if (Number.isInteger(d.pain) && d.pain >= 0 && d.pain <= 5) out.pain = d.pain;
    if (typeof d.painkiller === 'boolean') out.painkiller = d.painkiller;
    if (typeof d.mood === 'string' && d.mood && d.mood.length <= 20) out.mood = d.mood;
    if (Array.isArray(d.symptoms)) {
      var sy = d.symptoms.filter(function (s) { return typeof s === 'string' && s && s.length <= 20; });
      sy = sy.filter(function (s, i) { return sy.indexOf(s) === i; }).slice(0, 40);
      if (sy.length) out.symptoms = sy;
    }
    if (typeof d.temp === 'number' && isFinite(d.temp) && d.temp >= 34 && d.temp <= 42) out.temp = Math.round(d.temp * 100) / 100;
    if (typeof d.note === 'string' && d.note.trim()) out.note = d.note.slice(0, 2000);
    if (typeof d.intimacy === 'boolean') out.intimacy = d.intimacy;
    out.updatedAt = typeof d.updatedAt === 'number' ? d.updatedAt : 0;
    return out;
  }
  function isEmptyDay(d) {
    return !d || Object.keys(d).every(function (k) { return k === 'date' || k === 'updatedAt'; });
  }
  function parseTemp(text) {
    var t = String(text == null ? '' : text).trim().replace('，', '.').replace(',', '.');
    if (!t) return { ok: true, value: null };
    if (!/^\d{2}(\.\d{1,2})?$/.test(t)) return { ok: false, msg: '體溫請填像 36.5 這樣的數字。' };
    var v = parseFloat(t);
    if (v < 34 || v > 42) return { ok: false, msg: '體溫請填 34～42 度之間。' };
    return { ok: true, value: v };
  }
  function sanitizePeriod(p) {
    if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 80 || !isValidDate(p.start)) return null;
    var end = p.end == null ? null : p.end;
    if (end != null && (!isValidDate(end) || end < p.start)) return null;
    return { id: p.id, start: p.start, end: end, updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : 0 };
  }
  function sanitizeSettings(s) {
    s = s || {};
    var out = clone(DEFAULT_SETTINGS);
    if (Number.isInteger(s.typicalLength) && s.typicalLength >= 1 && s.typicalLength <= 15) out.typicalLength = s.typicalLength;
    if (Number.isInteger(s.typicalCycle) && s.typicalCycle >= 15 && s.typicalCycle <= 90) out.typicalCycle = s.typicalCycle;
    out.showIntimacy = s.showIntimacy === true;
    if (Array.isArray(s.customSymptoms)) {
      var c = s.customSymptoms.filter(function (x) { return typeof x === 'string' && x.trim() && x.length <= 20; }).map(function (x) { return x.trim(); });
      out.customSymptoms = c.filter(function (x, i) { return c.indexOf(x) === i && DEFAULT_SYMPTOMS.indexOf(x) < 0; }).slice(0, 30);
    }
    return out;
  }

  /* ===================== 統計 ===================== */

  function computeStats(periods, days, from, to, today) {
    var ps = sortPeriods(periods);
    var dayMap = {};
    days.forEach(function (d) { dayMap[d.date] = d; });
    var rows = [];
    ps.forEach(function (p, idx) {
      if (p.start < from || p.start > to) return;
      var next = ps[idx + 1];
      var end = p.end || today;
      var pains = [], heavyDays = 0, pk = 0, hourly = false;
      for (var d = p.start; d <= end; d = addDays(d, 1)) {
        var r = dayMap[d];
        if (!r) continue;
        if (typeof r.pain === 'number') pains.push(r.pain);
        if (r.flow === 'heavy') heavyDays++;
        if (r.painkiller === true) pk++;
        if (r.heavyHourly) hourly = true;
      }
      rows.push({
        id: p.id, start: p.start, end: p.end, ongoing: !p.end,
        periodLength: p.end ? periodLength(p) : null,
        cycleLength: next ? diffDays(p.start, next.start) : null,
        maxPain: pains.length ? Math.max.apply(null, pains) : null,
        avgPain: pains.length ? Math.round(mean(pains) * 10) / 10 : null,
        heavyDays: heavyDays, painkillerDays: pk, heavyHourly: hourly
      });
    });
    var cl = rows.map(function (r) { return r.cycleLength; }).filter(function (x) { return x != null; });
    var pl = rows.map(function (r) { return r.periodLength; }).filter(function (x) { return x != null; });
    var sym = {}, logged = 0, temps = [];
    days.forEach(function (d) {
      if (d.date < from || d.date > to) return;
      logged++;
      (d.symptoms || []).forEach(function (s) { sym[s] = (sym[s] || 0) + 1; });
      if (typeof d.temp === 'number') temps.push(d.temp);
    });
    var symptoms = Object.keys(sym).map(function (k) { return { name: k, count: sym[k] }; })
      .sort(function (a, b) { return b.count - a.count || (a.name < b.name ? -1 : 1); });
    return {
      from: from, to: to, rows: rows,
      avgCycle: cl.length ? Math.round(mean(cl) * 10) / 10 : null,
      minCycle: cl.length ? Math.min.apply(null, cl) : null,
      maxCycle: cl.length ? Math.max.apply(null, cl) : null,
      avgPeriod: pl.length ? Math.round(mean(pl) * 10) / 10 : null,
      symptoms: symptoms, loggedDays: logged,
      tempCount: temps.length
    };
  }

  /* ===================== 行事曆提醒 (.ics) ===================== */

  function icsEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  function buildICS(nextDate, today, now, uid) {
    var remind = addDays(nextDate, -2);
    if (remind <= today) return { ok: false, msg: '下次預測日太近了（' + fmtMD(nextDate) + '），提醒時間已經過了，這次不用另外加。' };
    now = now || new Date();
    var stamp = now.getUTCFullYear() + pad2(now.getUTCMonth() + 1) + pad2(now.getUTCDate()) + 'T' +
      pad2(now.getUTCHours()) + pad2(now.getUTCMinutes()) + pad2(now.getUTCSeconds()) + 'Z';
    var start = remind.replace(/-/g, '') + 'T090000';
    var end = remind.replace(/-/g, '') + 'T091500';
    var lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//xiaorizi//local//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:' + (uid || genId()) + '@xiaorizi.local',
      'DTSTAMP:' + stamp,
      // 不寫時區：手機用自己的當地時間解讀，就是當地早上 9 點
      'DTSTART:' + start,
      'DTEND:' + end,
      'SUMMARY:' + icsEscape('小日子提醒'),
      'DESCRIPTION:' + icsEscape('打開小日子看看。'),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape('小日子提醒'), 'TRIGGER:PT0M', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'
    ];
    return { ok: true, text: lines.join('\r\n') + '\r\n', remindDate: remind };
  }

  /** 接下來 3 次的提醒日（預測日的前 2 天早上 9 點），已經過掉的不算 */
  function remindDates(pred, today) {
    if (!pred || !pred.hasData || pred.late) return [];
    var base = pred.irregular ? pred.rangeStart : pred.next, out = [];
    for (var k = 0; k < 4 && out.length < 3; k++) {
      var d = addDays(base, k * pred.cycle - 2);
      if (d > today) out.push(d);
    }
    return out;
  }
  function buildICSMany(reminds, now) {
    var head = null, events = [];
    reminds.forEach(function (d) {
      var r = buildICS(addDays(d, 2), '1900-01-01', now), i = r.text.indexOf('BEGIN:VEVENT'), j = r.text.indexOf('END:VCALENDAR');
      head = head || r.text.slice(0, i); events.push(r.text.slice(i, j));
    });
    return head + events.join('') + 'END:VCALENDAR\r\n';
  }

  /* ===================== 查日子會不會撞到 ===================== */

  /** 回傳 {ok, level:'hit'|'maybe'|'no'|'unknown'|'past', title, lines:[], rough} */
  function checkDates(periods, settings, today, from, to) {
    if (!isValidDate(from) || !isValidDate(to)) return { ok: false, msg: '請選好日期。' };
    if (to < from) return { ok: false, msg: '最後一天不能早於第一天。' };
    if (diffDays(from, to) > 61) return { ok: false, msg: '一次最多查兩個月，請把日子選短一點。' };
    var pred = predict(periods, settings, today);
    if (!pred.hasData) return { ok: false, msg: '先記錄一次生理期，才算得出來。' };
    var say = function (a, b) { return a === b ? fmtSmart(a, today) : fmtSmart(a, today) + '～' + fmtSmart(b, today); };
    if (to < today) {
      var hit = sortPeriods(periods).filter(function (p) { return p.start <= to && (p.end || today) >= from; });
      return { ok: true, level: 'past', title: hit.length ? '那時候是生理期' : '那時候沒有生理期紀錄', lines: hit.map(function (p) { return '紀錄：' + say(p.start, p.end || today); }), rough: false };
    }
    var cut = from < today; if (cut) from = today;
    // 前後可能差幾天：每次長短的差會一次一次加上去，平均本身也不會剛剛好，所以越遠差越多
    var u = pred.cyclesUsed, sd = 0;
    if (u.length > 1) { var m = mean(u); sd = Math.sqrt(mean(u.map(function (x) { return (x - m) * (x - m); }))); }
    sd = Math.max(sd, pred.lowData ? 3 : 1.5);
    var base = pred.next, len = pred.periodLength, wins = [];
    if (pred.late) base = today; // 晚了還沒來：從今天起隨時可能來
    if (pred.ongoing) wins.push({ s: pred.last.start, e: maxDate(pred.expectedEnd, today), g: 1, now: true });
    for (var k = 0; k < 40; k++) {
      var s = addDays(base, k * pred.cycle), g = Math.ceil(1.3 * Math.sqrt(sd * sd * (k + 1) + (k + 1) * (k + 1) * (sd * sd / Math.max(u.length, 1) + 1 / 12)) + (pred.late ? 3 : 0));
      wins.push({ s: s, e: addDays(s, len - 1), g: g, k: k, blur: 2 * g + len >= pred.cycle });
      if (s > addDays(to, 60)) break;
    }
    var core = wins.filter(function (w) { return w.s <= to && w.e >= from; });
    var wide = wins.filter(function (w) { return addDays(w.s, -w.g) <= to && addDays(w.e, w.g) >= from; });
    var near = (core[0] || wide[0]) || wins.slice().sort(function (a, b) {
      var gap = function (w) { return w.s > to ? diffDays(to, w.s) : diffDays(w.e, from); }; return gap(a) - gap(b);
    })[0];
    var lines = near.blur ? [] : [near.now ? '這次大約到 ' + fmtSmart(near.e, today) : '最近的一次大約在 ' + say(near.s, near.e) + '，前後可能差 ' + near.g + ' 天'];
    var rough = !!(pred.lowData || pred.irregular || pred.late || near.blur || (near.k || 0) >= 3);
    if (cut) lines.push('只看今天以後的日子。');
    if (pred.late) lines.push('這次比預測晚，還沒來之前都算不準，來了再查一次。');
    else if (near.blur) lines.push('離現在太遠了，還算不準，近一點再查一次。');
    else if (pred.lowData) lines.push('紀錄還少，只是大概。');
    else if (pred.irregular) lines.push('週期長短不太一樣，只是大概。');
    else if ((near.k || 0) >= 3) lines.push('離現在還久，近一點再查一次會比較準。');
    var level = near.blur ? 'unknown' : core.length ? (near.g > 6 ? 'maybe' : 'hit') : wide.length ? 'maybe' : 'no';
    return { ok: true, level: level, rough: rough, lines: lines,
      title: { hit: '很可能會碰到', maybe: '有可能會碰到', no: '大概不會碰到', unknown: '還太遠，說不準' }[level] };
  }

  /* ===================== 自己的規律（只整理紀錄，不是診斷） ===================== */

  /** 回傳 {need:還要幾次, lines:[白話句子]}。至少 3 次都有記到才講 */
  function patterns(periods, days) {
    var ps = sortPeriods(periods), map = {}, B = 10;
    days.forEach(function (d) { if (!isEmptyDay(d)) map[d.date] = d; });
    var cyc = ps.map(function (p, i) {
      var lenP = p.end ? periodLength(p) : 7, prevEnd = i ? (ps[i - 1].end || ps[i - 1].start) : null, pre = [], mid = [];
      for (var o = -B; o < lenP; o++) {
        var dt = addDays(p.start, o), r = map[dt];
        if (!r || (prevEnd && dt <= prevEnd)) continue;
        (o < 0 ? pre : mid).push({ o: o, r: r });
      }
      return { pre: pre, mid: mid };
    });
    var logged = cyc.filter(function (c) { return c.pre.length || c.mid.length; }).length;
    if (logged < 3) return { need: 3 - logged, lines: [] };
    var items = {}, BAD = ['煩躁', '低落', '焦慮'];
    days.forEach(function (d) {
      (d.symptoms || []).forEach(function (s) { items['s:' + s] = { t: s, f: function (r) { return (r.symptoms || []).indexOf(s) >= 0; } }; });
    });
    BAD.forEach(function (m) { items['m:' + m] = { t: '心情' + m, f: function (r) { return r.mood === m; } }; });
    var out = [];
    var look = function (part, name, f) {
      var has = cyc.filter(function (c) { return c[part].length; }), hit = [];
      has.forEach(function (c) { var x = c[part].filter(function (e) { return f(e.r); }); if (x.length) hit.push(x.map(function (e) { return e.o; })); });
      if (hit.length < 3 || hit.length / has.length < 0.5) return;
      var first = Math.round(median(hit.map(function (x) { return Math.min.apply(null, x); })));
      out.push({ n: hit.length, of: has.length, rate: hit.length / has.length, at: first,
        text: part === 'pre' ? '來之前大約 ' + (-first) + ' 天，常常' + name : '來的第 ' + (first + 1) + ' 天' + (first ? '左右' : '') + '，常常' + name });
    };
    Object.keys(items).forEach(function (k) { look('pre', items[k].t, items[k].f); look('mid', items[k].t, items[k].f); });
    // 最痛、量最多的那天
    var peak = function (f, min, word) {
      var at = [], v = [];
      cyc.forEach(function (c) {
        var best = null; c.mid.forEach(function (e) { var x = f(e.r); if (x >= min && (!best || x > best.x)) best = { x: x, o: e.o }; });
        if (best) { at.push(best.o); v.push(best.x); }
      });
      var has = cyc.filter(function (c) { return c.mid.length; }).length;
      if (at.length >= 3 && at.length / has >= 0.5) out.push({ n: at.length, of: has, rate: 2, at: median(at), text: '通常第 ' + (Math.round(median(at)) + 1) + ' 天' + word(v) });
    };
    peak(function (r) { return typeof r.pain === 'number' ? r.pain : 0; }, 2, function (v) { return '最痛（滿分 5 分，平均 ' + Math.round(mean(v) * 10) / 10 + ' 分）'; });
    peak(function (r) { return r.flow === 'heavy' ? 2 : 0; }, 2, function () { return '開始量變多'; });
    out.sort(function (a, b) { return b.rate - a.rate || b.n - a.n || a.at - b.at; });
    return { need: 0, lines: out.slice(0, 6).map(function (x) { return { text: x.text, n: x.n, of: x.of }; }) };
  }

  /* ===================== 加密（Web Crypto） ===================== */

  function subtle() {
    var c = root.crypto;
    if (!c || !c.subtle) throw new Error('no-crypto');
    return c.subtle;
  }
  function randBytes(n) { var b = new Uint8Array(n); root.crypto.getRandomValues(b); return b; }
  function b64(bytes) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return root.btoa(s);
  }
  function unb64(str) {
    var s = root.atob(str), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }
  function pbkdf2Bits(password, salt, iterations) {
    var enc = new root.TextEncoder();
    return subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits', 'deriveKey'])
      .then(function (base) {
        return subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iterations }, base, 256);
      });
  }
  function deriveAesKey(password, salt, iterations) {
    var enc = new root.TextEncoder();
    return subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iterations },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }

  var PASS_ITER = 150000;
  function hashPasscode(code) {
    var salt = randBytes(16);
    return pbkdf2Bits(code, salt, PASS_ITER).then(function (bits) {
      return { salt: b64(salt), hash: b64(new Uint8Array(bits)), iterations: PASS_ITER, digits: code.length };
    });
  }
  function verifyPasscode(code, lock) {
    return pbkdf2Bits(code, unb64(lock.salt), lock.iterations).then(function (bits) {
      var a = new Uint8Array(bits), b = unb64(lock.hash);
      if (a.length !== b.length) return false;
      var diff = 0;
      for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
      return diff === 0;
    });
  }
  function validPasscode(code) { return /^\d{4,6}$/.test(code); }

  /* ===================== 備份 ===================== */

  var BACKUP_ITER = 600000;
  function makeBackup(data, settings, now) {
    return {
      app: 'xiaorizi', format: 1, appVersion: APP_VERSION,
      exportedAt: (now || new Date()).toISOString(),
      data: {
        periods: sortPeriods(data.periods).map(clone),
        days: data.days.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).map(clone),
        settings: clone(settings)
      }
    };
  }
  function encryptBackup(backup, password) {
    var salt = randBytes(16), iv = randBytes(12);
    var enc = new root.TextEncoder();
    return deriveAesKey(password, salt, BACKUP_ITER).then(function (key) {
      return subtle().encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(JSON.stringify(backup)));
    }).then(function (ct) {
      return {
        app: 'xiaorizi', format: 1, encrypted: true,
        kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: BACKUP_ITER, salt: b64(salt) },
        cipher: { name: 'AES-GCM', iv: b64(iv) },
        data: b64(new Uint8Array(ct))
      };
    });
  }
  // 自動備份用的鑰匙：由備份密碼算出來，存在手機裡但拿不出來（non-extractable），密碼本身不存。
  // 做出來的檔案跟手動加密備份一模一樣，所以在別支手機輸入同一組密碼就能打開。
  function makeCloudKey(password) {
    var salt = randBytes(16);
    return deriveAesKey(password, salt, BACKUP_ITER).then(function (key) { return { key: key, salt: b64(salt), iterations: BACKUP_ITER }; });
  }
  function encryptWithKey(backup, ck) {
    var iv = randBytes(12);
    return subtle().encrypt({ name: 'AES-GCM', iv: iv }, ck.key, new root.TextEncoder().encode(JSON.stringify(backup))).then(function (ct) {
      return { app: 'xiaorizi', format: 1, encrypted: true, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ck.iterations, salt: ck.salt }, cipher: { name: 'AES-GCM', iv: b64(iv) }, data: b64(new Uint8Array(ct)) };
    });
  }
  // 紀錄的指紋：沒改過就不用再上傳
  function fingerprint(data, settings) {
    var b = makeBackup(data, settings, new Date(0));
    return subtle().digest('SHA-256', new root.TextEncoder().encode(JSON.stringify(b.data))).then(function (h) { return b64(new Uint8Array(h)); });
  }
  function backupError(code, msg) { var e = new Error(msg); e.code = code; return e; }

  // 讀備份檔文字。加密的要給密碼。回傳整理過、檢查過的資料。
  function readBackup(text, password) {
    var obj;
    try { obj = JSON.parse(text); } catch (e) { return Promise.reject(backupError('invalid', '這個檔案看不懂，可能不是小日子的備份。')); }
    if (!obj || obj.app !== 'xiaorizi') return Promise.reject(backupError('invalid', '這個檔案不是小日子的備份。'));
    if (obj.format !== 1) return Promise.reject(backupError('invalid', '這個備份是比較新的版本做的，請先更新 App 再還原。'));
    var p;
    if (obj.encrypted) {
      if (!password) return Promise.reject(backupError('need-password', '這個備份有加密，請輸入備份時設定的密碼。'));
      var iter = obj.kdf && obj.kdf.iterations;
      if (!Number.isInteger(iter) || iter < 10000 || iter > 5000000) return Promise.reject(backupError('invalid', '這個備份檔壞掉了。'));
      p = deriveAesKey(password, unb64(obj.kdf.salt), iter).then(function (key) {
        return subtle().decrypt({ name: 'AES-GCM', iv: unb64(obj.cipher.iv) }, key, unb64(obj.data));
      }).then(function (plain) {
        return JSON.parse(new root.TextDecoder().decode(plain));
      }, function () {
        throw backupError('wrong-password', '密碼不對，或檔案有損壞。資料都沒有變動。');
      });
    } else {
      p = Promise.resolve(obj);
    }
    return p.then(function (b) {
      if (!b || b.app !== 'xiaorizi' || !b.data) throw backupError('invalid', '這個備份檔內容不完整。');
      var periods = (b.data.periods || []).map(sanitizePeriod);
      var days = (b.data.days || []).map(sanitizeDay);
      if (periods.some(function (x) { return !x; }) || days.some(function (x) { return !x; })) {
        throw backupError('invalid', '這個備份檔裡有看不懂的資料，為了安全沒有還原。');
      }
      return { exportedAt: b.exportedAt || null, periods: periods, days: days.filter(function (d) { return !isEmptyDay(d); }), settings: sanitizeSettings(b.data.settings) };
    });
  }

  // 合併：同一筆留比較新改的；跟現有日子重疊的那次跳過，並回報跳過幾筆
  function mergeData(cur, inc, today) {
    var periods = cur.periods.map(clone), added = 0, skipped = 0, updated = 0;
    sortPeriods(inc.periods).forEach(function (p) {
      var same = periods.filter(function (x) { return x.id === p.id; })[0];
      if (same) {
        if ((p.updatedAt || 0) > (same.updatedAt || 0) && !validatePeriod(periods, p, maxDate(today, p.end || p.start))) {
          same.start = p.start; same.end = p.end; same.updatedAt = p.updatedAt; updated++;
        }
        return;
      }
      if (periods.some(function (x) { return x.start === p.start && x.end === p.end; })) return; // 完全一樣
      if (validatePeriod(periods, p, maxDate(today, p.end || p.start))) { skipped++; return; }
      periods.push(clone(p)); added++;
    });
    var dayMap = {};
    cur.days.forEach(function (d) { dayMap[d.date] = clone(d); });
    var daysAdded = 0;
    inc.days.forEach(function (d) {
      var c = dayMap[d.date];
      if (!c) { dayMap[d.date] = clone(d); daysAdded++; }
      else if ((d.updatedAt || 0) > (c.updatedAt || 0)) { dayMap[d.date] = clone(d); daysAdded++; }
    });
    var settings = clone(cur.settings);
    inc.settings.customSymptoms.forEach(function (s) { if (settings.customSymptoms.indexOf(s) < 0) settings.customSymptoms.push(s); });
    return {
      periods: sortPeriods(periods),
      days: Object.keys(dayMap).sort().map(function (k) { return dayMap[k]; }),
      settings: settings,
      report: { added: added, updated: updated, skipped: skipped, days: daysAdded }
    };
  }

  function shouldNudgeBackup(meta, now, hasData) {
    if (!hasData) return false;
    var base = meta.lastBackupAt || meta.firstUseAt;
    if (!base) return false;
    if ((now - base) <= 30 * DAY_MS) return false;
    return meta.nudgeDismissedFor !== base;
  }

  /* ===================== IndexedDB ===================== */

  var DB_NAME = 'xiaorizi', DB_VERSION = 1;
  function reqP(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function txDone(tx) { return new Promise(function (res, rej) { tx.oncomplete = function () { res(); }; tx.onerror = function () { rej(tx.error); }; tx.onabort = function () { rej(tx.error || new Error('abort')); }; }); }

  function Store(idb) { this.idb = idb || root.indexedDB; this.db = null; }
  Store.prototype.open = function () {
    var self = this;
    return new Promise(function (res, rej) {
      var r = self.idb.open(DB_NAME, DB_VERSION);
      r.onupgradeneeded = function (e) {
        var db = r.result;
        // 只新增，不刪除舊資料；以後改版也照這個原則
        if (e.oldVersion < 1) {
          db.createObjectStore('periods', { keyPath: 'id' });
          db.createObjectStore('days', { keyPath: 'date' });
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      r.onsuccess = function () {
        self.db = r.result;
        self.db.onversionchange = function () { self.db.close(); };
        res(self);
      };
      r.onerror = function () { rej(r.error); };
      r.onblocked = function () { rej(new Error('blocked')); };
    });
  };
  Store.prototype.loadAll = function () {
    var tx = this.db.transaction(['periods', 'days', 'meta'], 'readonly');
    return Promise.all([
      reqP(tx.objectStore('periods').getAll()), reqP(tx.objectStore('days').getAll()), reqP(tx.objectStore('meta').getAll())
    ]).then(function (r) {
      var meta = {};
      r[2].forEach(function (m) { meta[m.key] = m.value; });
      return { periods: sortPeriods(r[0]), days: r[1], meta: meta };
    });
  };
  Store.prototype.putPeriod = function (p) {
    var tx = this.db.transaction('periods', 'readwrite'); tx.objectStore('periods').put(p); return txDone(tx);
  };
  Store.prototype.deletePeriod = function (id) {
    var tx = this.db.transaction('periods', 'readwrite'); tx.objectStore('periods').delete(id); return txDone(tx);
  };
  Store.prototype.putDay = function (d) {
    var tx = this.db.transaction('days', 'readwrite');
    if (isEmptyDay(d)) tx.objectStore('days').delete(d.date); else tx.objectStore('days').put(d);
    return txDone(tx);
  };
  Store.prototype.setMeta = function (key, value) {
    var tx = this.db.transaction('meta', 'readwrite');
    if (value === undefined) tx.objectStore('meta').delete(key); else tx.objectStore('meta').put({ key: key, value: value });
    return txDone(tx);
  };
  // 一次換掉紀錄（在同一個交易裡，失敗就整個不動）
  Store.prototype.replaceRecords = function (periods, days, settings) {
    var tx = this.db.transaction(['periods', 'days', 'meta'], 'readwrite');
    var ps = tx.objectStore('periods'), ds = tx.objectStore('days');
    ps.clear(); ds.clear();
    periods.forEach(function (p) { ps.put(p); });
    days.forEach(function (d) { if (!isEmptyDay(d)) ds.put(d); });
    if (settings) tx.objectStore('meta').put({ key: 'settings', value: settings });
    return txDone(tx);
  };
  Store.prototype.wipe = function () {
    var tx = this.db.transaction(['periods', 'days', 'meta'], 'readwrite');
    tx.objectStore('periods').clear(); tx.objectStore('days').clear(); tx.objectStore('meta').clear();
    return txDone(tx);
  };

  var Core = {
    APP_VERSION: APP_VERSION, LIMITS: LIMITS, FLOWS: FLOWS, MOODS: MOODS, DEFAULT_SYMPTOMS: DEFAULT_SYMPTOMS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS, DISCLAIMER: DISCLAIMER, PHASE_TEXT: PHASE_TEXT,
    isLeap: isLeap, daysInMonth: daysInMonth, isValidDate: isValidDate, toDayNum: toDayNum, fromDayNum: fromDayNum,
    addDays: addDays, diffDays: diffDays, todayStr: todayStr, weekday: weekday, fmtMD: fmtMD, fmtYMD: fmtYMD,
    sortPeriods: sortPeriods, periodLength: periodLength, validatePeriod: validatePeriod, findPeriodOn: findPeriodOn,
    cycleLengths: cycleLengths, predict: predict, predictedMarks: predictedMarks, computeAlerts: computeAlerts,
    sanitizeDay: sanitizeDay, sanitizePeriod: sanitizePeriod, sanitizeSettings: sanitizeSettings, isEmptyDay: isEmptyDay,
    parseTemp: parseTemp, computeStats: computeStats, buildICS: buildICS, buildICSMany: buildICSMany, remindDates: remindDates, checkDates: checkDates, patterns: patterns,
    makeCloudKey: makeCloudKey, encryptWithKey: encryptWithKey, fingerprint: fingerprint,
    hashPasscode: hashPasscode, verifyPasscode: verifyPasscode, validPasscode: validPasscode,
    makeBackup: makeBackup, encryptBackup: encryptBackup, readBackup: readBackup, mergeData: mergeData,
    shouldNudgeBackup: shouldNudgeBackup, Store: Store, genId: genId
  };

  /* =============================================================================
   * 以下是畫面
   * ============================================================================= */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function App(doc, opts) {
    opts = opts || {};
    this.doc = doc;
    this.win = doc.defaultView || root;
    this.now = opts.now || function () { return new Date(); };
    this.store = new Store(opts.indexedDB);
    this.S = {
      ready: false, locked: false, lock: null, failCount: 0, lockUntil: 0,
      data: { periods: [], days: [] }, settings: clone(DEFAULT_SETTINGS), meta: {},
      view: 'home', sheet: null, sheetError: '', calMonth: null,
      stats: { preset: '12m', from: null, to: null },
      ob: { step: 0, last: '', len: 5, cycle: 28 },
      undo: null, hiddenAt: 0
    };
    this.root = doc.getElementById('app');
    this.toastEl = doc.getElementById('toast');
    this.noteTimer = null;
  }

  App.prototype.today = function () { return todayStr(this.now()); };

  App.prototype.start = function () {
    var self = this;
    this.bind();
    if (Cloud()) this.back = Cloud().takeRedirect();
    return this.store.open().then(function () { return self.reload(); }).then(function () {
      self.S.locked = !!self.S.lock;
      self.S.ready = true;
      if (!self.S.meta.firstUseAt) { self.S.meta.firstUseAt = +self.now(); self.store.setMeta('firstUseAt', self.S.meta.firstUseAt); }
      self.render();
      self.afterStart();
    }).catch(function (err) {
      self.root.innerHTML = '<main class="screen center"><h1 class="title">打不開資料</h1><p>' +
        esc('這支手機的瀏覽器沒辦法存資料（可能是開了無痕瀏覽）。請用一般模式的 Safari 打開，或從主畫面的圖示打開。') + '</p></main>';
      if (root.console) root.console.error(err);
    });
  };

  App.prototype.afterStart = function () {
    var nav = this.win.navigator;
    try { if (nav.storage && nav.storage.persist) nav.storage.persist(); } catch (e) { /* 不支援就算了 */ }
    if (!this.cloudReturn()) this.cloudTick();
  };

  App.prototype.reload = function () {
    var S = this.S;
    this.cloudSoon();
    return this.store.loadAll().then(function (all) {
      S.data.periods = all.periods.map(sanitizePeriod).filter(Boolean);
      S.data.days = all.days;
      S.meta = all.meta;
      S.settings = sanitizeSettings(all.meta.settings);
      S.lock = all.meta.lock || null;
    });
  };

  App.prototype.symptomList = function () { return DEFAULT_SYMPTOMS.concat(this.S.settings.customSymptoms); };
  App.prototype.dayRec = function (date) {
    var d = this.S.data.days.filter(function (x) { return x.date === date; })[0];
    return d ? clone(d) : { date: date };
  };

  /* ---------- 事件 ---------- */

  App.prototype.bind = function () {
    var self = this, doc = this.doc;
    this.root.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-act]') : null;
      if (!el || el.disabled) return;
      e.preventDefault();
      self.act(el.getAttribute('data-act'), el);
    });
    this.root.addEventListener('change', function (e) {
      var el = e.target;
      var c = el.getAttribute && el.getAttribute('data-change');
      if (c) self.change(c, el);
    });
    this.root.addEventListener('input', function (e) {
      var el = e.target;
      if (el.getAttribute && el.getAttribute('data-input')) self.input(el.getAttribute('data-input'), el);
    });
    this.root.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      var a = f.getAttribute('data-submit');
      if (a) self.act(a, f);
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && self.S.sheet && !self.S.locked) self.closeSheet();
    });
    if (this.toastEl) {
      this.toastEl.addEventListener('click', function (e) {
        var el = e.target.closest ? e.target.closest('[data-act]') : null;
        if (el) self.act(el.getAttribute('data-act'), el);
      });
    }
    doc.addEventListener('visibilitychange', function () {
      if (doc.visibilityState === 'hidden') { self.flushNote(); self.S.hiddenAt = Date.now(); return; }
      if (self.S.lock && !self.S.locked && self.S.hiddenAt && Date.now() - self.S.hiddenAt > 60000) {
        self.S.locked = true; self.S.sheet = null; self.render();
      }
      self.S.hiddenAt = 0;
      if (self.S.ready && !self.S.locked && self.S.shownDay !== self.today()) self.render(); // 換日才重畫：平常重畫會把填到一半的東西弄不見
      self.cloudTick();
    });
  };

  App.prototype.toast = function (msg, withUndo) {
    var el = this.toastEl, self = this;
    if (!el) return;
    el.innerHTML = '<div class="toast-inner"><span>' + esc(msg) + '</span>' +
      (withUndo ? '<button type="button" class="toast-btn" data-act="undo">復原</button>' : '') + '</div>';
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(function () { el.classList.remove('show'); el.innerHTML = ''; if (withUndo) self.S.undo = null; }, withUndo ? 9000 : 3500);
  };

  // 改紀錄前先拍一張快照，按「復原」就整個放回去
  App.prototype.snapshot = function () {
    return { periods: clone(this.S.data.periods), days: clone(this.S.data.days) };
  };
  App.prototype.withUndo = function (msg, fn) {
    var self = this, snap = this.snapshot();
    return Promise.resolve(fn()).then(function () {
      self.S.undo = snap;
      return self.reload();
    }).then(function () {
      self.render();
      self.toast(msg, true);
    });
  };
  App.prototype.doUndo = function () {
    var self = this, snap = this.S.undo;
    if (!snap) return Promise.resolve();
    this.S.undo = null;
    return this.store.replaceRecords(snap.periods, snap.days).then(function () { return self.reload(); }).then(function () {
      self.render();
      self.toast('已經復原了');
    });
  };

  App.prototype.openSheet = function (sheet) { this.S.sheet = sheet; this.S.sheetError = ''; this.render(); };
  App.prototype.closeSheet = function () { this.flushNote(); this.S.sheet = null; this.S.sheetError = ''; this.render(); };
  // 顯示錯誤時不重畫面板，已經填的內容不會不見
  App.prototype.sheetErr = function (msg) {
    this.S.sheetError = msg;
    var body = this.root.querySelector('.sheet .sheet-body');
    if (!body) return this.render();
    var el = this.root.querySelector('#sheet-err');
    if (!el) {
      el = this.doc.createElement('p');
      el.id = 'sheet-err'; el.className = 'err'; el.setAttribute('role', 'alert');
      body.insertBefore(el, body.firstChild);
    }
    el.textContent = msg;
    Array.prototype.forEach.call(this.root.querySelectorAll('[data-busy]'), function (b) {
      b.disabled = false; b.textContent = b.getAttribute('data-busy'); b.removeAttribute('data-busy');
    });
    if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  };
  App.prototype.busy = function (btn, text) {
    if (!btn) return;
    btn.setAttribute('data-busy', btn.textContent);
    btn.disabled = true; btn.textContent = text;
  };

  App.prototype.val = function (sel) { var el = this.root.querySelector(sel); return el ? el.value : ''; };

  App.prototype.act = function (a, el) {
    var self = this, S = this.S, today = this.today();
    var data = function (k) { return el.getAttribute('data-' + k); };
    switch (a) {
      case 'nav':
        S.view = data('v'); S.sheet = null;
        if (S.view === 'calendar' && !S.calMonth) S.calMonth = today.slice(0, 7);
        this.render(); this.focusMain(); return;
      case 'undo': return this.doUndo();
      case 'sheet-close': return this.closeSheet();

      /* 首頁大按鈕 */
      case 'start-open': return this.openSheet({ type: 'start' });
      case 'end-open': return this.openSheet({ type: 'end' });
      case 'start-pick': return this.startPeriod(addDays(today, -(+data('days'))));
      case 'start-other': return this.startPeriod(this.val('#other-date'));
      case 'end-pick': return this.endPeriod(addDays(today, -(+data('days'))));
      case 'end-other': return this.endPeriod(this.val('#other-date'));

      /* 月曆 */
      case 'cal-prev': case 'cal-next': {
        var y = +S.calMonth.slice(0, 4), m = +S.calMonth.slice(5, 7) + (a === 'cal-prev' ? -1 : 1);
        if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; }
        S.calMonth = y + '-' + pad2(m); this.render(); return;
      }
      case 'cal-today': S.calMonth = today.slice(0, 7); this.render(); return;
      case 'day-open': return this.openSheet({ type: 'day', date: data('date') });
      case 'day-start-here': return this.startPeriod(S.sheet.date, true);
      case 'day-end-here': return this.endPeriod(S.sheet.date, true);
      case 'period-edit': return this.openSheet({ type: 'period', id: data('id') });
      case 'period-save': return this.savePeriodEdit();
      case 'period-delete': return this.openSheet({ type: 'confirm-delete', id: S.sheet.id });
      case 'period-delete-yes': {
        var id = S.sheet.id, p = S.data.periods.filter(function (x) { return x.id === id; })[0];
        S.sheet = null;
        return this.withUndo('已刪除 ' + (p ? fmtMD(p.start) : '') + ' 那次紀錄', function () { return self.store.deletePeriod(id); });
      }

      /* 每天紀錄 */
      case 'log-flow': return this.logChoice('flow', data('v'), el);
      case 'log-pain': return this.logChoice('pain', +data('v'), el);
      case 'log-pk': return this.logChoice('painkiller', data('v') === 'yes', el);
      case 'log-mood': return this.logChoice('mood', data('v'), el);
      case 'log-intimacy': return this.logChoice('intimacy', data('v') === 'yes', el);
      case 'log-hourly': return this.logToggle('heavyHourly', el);
      case 'log-sym': return this.logSymptom(data('v'), el);
      case 'sym-add': return this.addSymptom(this.val('#new-sym'), true);

      /* 統計 */
      case 'stats-preset': S.stats.preset = data('v'); this.render(); return;
      case 'stats-custom': {
        var f = this.val('#range-from'), t = this.val('#range-to');
        if (!isValidDate(f) || !isValidDate(t)) { this.toast('請選好開始和結束日期'); return; }
        if (t < f) { this.toast('結束日期不能早於開始日期'); return; }
        S.stats = { preset: 'custom', from: f, to: t }; this.render(); return;
      }
      case 'summary-open': return this.openSheet({ type: 'summary' });
      case 'summary-print': this.win.print(); return;
      case 'summary-image': return this.saveSummaryImage();

      /* 設定 */
      case 'set-step': return this.setStep(data('k'), +data('d'));
      case 'set-intimacy': {
        var s = clone(S.settings); s.showIntimacy = !s.showIntimacy; return this.saveSettings(s);
      }
      case 'sym-remove': {
        var s2 = clone(S.settings), name = data('v');
        s2.customSymptoms = s2.customSymptoms.filter(function (x) { return x !== name; });
        return this.saveSettings(s2);
      }
      case 'sym-add-settings': return this.addSymptom(this.val('#settings-sym'), false);
      case 'ics': return this.makeICS();
      case 'lock-setup': return this.openSheet({ type: 'lock-setup' });
      case 'lock-save': return this.saveLock();
      case 'lock-off': return this.openSheet({ type: 'lock-off' });
      case 'lock-off-yes': return this.store.setMeta('lock', undefined).then(function () { S.lock = null; S.sheet = null; self.render(); self.toast('密碼已關閉'); });
      case 'backup-open': return this.openSheet({ type: 'backup' });
      case 'backup-export': return this.exportBackup();
      case 'restore-pick': { var inp = this.root.querySelector('#restore-file'); if (inp) inp.click(); return; }
      case 'restore-unlock': return this.restoreWithPassword();
      case 'restore-merge': return this.applyRestore('merge');
      case 'restore-replace': return this.openSheet({ type: 'restore-replace-confirm', backup: S.sheet.backup, cloud: S.sheet.cloud });
      case 'restore-replace-yes': return this.applyRestore('replace');
      case 'cloud-start': return this.openSheet({ type: 'cloud-pass' });
      case 'cloud-pass': return this.cloudSetPass();
      case 'cloud-no': this.setMetaNow('cloudAsk', 'no'); this.render(); this.toast('好，想開的時候到「設定」就有'); return;
      case 'cloud-login': Cloud().signIn(data('why') || (S.sheet && S.sheet.why) || 'backup'); return;
      case 'cloud-relogin': return this.openSheet({ type: 'cloud-go', why: 'backup' });
      case 'cloud-yes': return this.cloudYes();
      case 'cloud-restore': return this.cloudList();
      case 'cloud-pick': return this.cloudPick(data('id'));
      case 'cloud-now': {
        if (Cloud().status().state !== 'ok') return this.openSheet({ type: 'cloud-go', why: 'backup' });
        this.busy(el, '備份中…');
        return this.cloudBackup(true).then(function (did) { self.render(); self.toast(did ? '備份好了' : '還沒有紀錄可以備份'); }, function () { self.render(); self.toast('沒有備份成功：' + (S.meta.cloudErr || '等一下再試')); });
      }
      case 'cloud-manage': return this.openSheet({ type: 'cloud-manage' });
      case 'cloud-off': return this.cloudOff(false);
      case 'cloud-delete': return Cloud().status().state === 'ok' ? this.openSheet({ type: 'cloud-delete' }) : this.openSheet({ type: 'cloud-go', why: 'backup' });
      case 'cloud-delete-yes': return this.cloudOff(true);
      case 'cloud-keep-yes': return this.setMetaNow('cloudOn', true).then(function () { return self.cloudBackup(true); }).catch(function () { }).then(function () { S.sheet = null; self.render(); self.toast('好，之後每天會自動備份'); });
      case 'cloud-keep-no': S.sheet = null; this.setMetaNow('cloudKey', undefined); this.setMetaNow('cloudAsk', 'no'); this.render(); return;
      case 'ob-restore': return this.openSheet({ type: 'restore-from' });
      case 'clash-open': return this.openSheet({ type: 'clash' });
      case 'clash-go': return this.clashGo();
      case 'wipe': return this.openSheet({ type: 'wipe' });
      case 'wipe-yes': return this.wipeAll();

      /* 首頁卡片 */
      case 'alert-dismiss': {
        var list = (S.meta.dismissedAlerts || []).concat([data('k')]).slice(-50);
        S.meta.dismissedAlerts = list; this.store.setMeta('dismissedAlerts', list); this.render(); return;
      }
      case 'nudge-dismiss': {
        var base = S.meta.lastBackupAt || S.meta.firstUseAt;
        S.meta.nudgeDismissedFor = base; this.store.setMeta('nudgeDismissedFor', base); this.render(); return;
      }
      case 'log-today': return this.openSheet({ type: 'day', date: today });

      /* 第一次打開 */
      case 'ob-next': return this.obNext(false);
      case 'ob-skip': return this.obNext(true);
      case 'ob-back': S.ob.step = Math.max(0, S.ob.step - 1); this.render(); return;
      case 'ob-step': S.ob[data('k')] = Math.min(+data('max'), Math.max(+data('min'), S.ob[data('k')] + (+data('d')))); this.render(); return;

      /* 密碼鎖 */
      case 'unlock': return this.tryUnlock();
      case 'forgot': return this.openSheet({ type: 'wipe', fromLock: true });
    }
  };

  App.prototype.change = function (c, el) {
    if (c === 'temp') return this.saveTemp(el);
    if (c === 'restore-file') return this.pickRestoreFile(el);
    if (c === 'ob-last') { this.S.ob.last = el.value; return; }
  };
  App.prototype.input = function (c, el) {
    var self = this;
    if (c === 'note') {
      clearTimeout(this.noteTimer);
      this.pendingNote = { date: this.S.sheet && this.S.sheet.date, value: el.value };
      this.noteTimer = setTimeout(function () { self.flushNote(); }, 600);
    }
    if (c === 'passcode' && this.S.locked && this.S.lock && el.value.length === this.S.lock.digits) this.tryUnlock();
  };

  /* ---------- 生理期開始、結束、修改 ---------- */

  App.prototype.startPeriod = function (date, fromDay) {
    var self = this, today = this.today();
    var cand = { id: genId(), start: date, end: null, updatedAt: Date.now() };
    // 在月曆點過去的日子「從這天開始」：先用平常的天數猜一個結束日，再打開修改畫面讓人確認
    if (fromDay && isValidDate(date)) {
      var later = sortPeriods(this.S.data.periods.filter(function (p) { return p.start > date; }))[0];
      var guess = addDays(date, (this.S.settings.typicalLength || 5) - 1);
      if (later && guess >= addDays(later.start, -1)) guess = addDays(later.start, -2);
      if (guess < date) guess = date;
      if (later || guess < today) cand.end = guess;
    }
    var err = validatePeriod(this.S.data.periods, cand, today);
    if (err) return this.sheetErr(err);
    this.S.sheet = cand.end ? { type: 'period', id: cand.id } : null;
    var msg = cand.end ? '已記錄 ' + fmtMD(date) + '，請把結束日改對' : (date === today ? '已記錄：今天開始' : '已記錄：' + fmtMD(date) + '開始');
    return this.withUndo(msg, function () { return self.store.putPeriod(cand); });
  };

  App.prototype.endPeriod = function (date, fromDay) {
    var self = this, today = this.today();
    var ongoing = this.S.data.periods.filter(function (p) { return p.end == null; })[0];
    if (!ongoing) return this.sheetErr('現在沒有還沒結束的紀錄。');
    var cand = { id: ongoing.id, start: ongoing.start, end: date, updatedAt: Date.now() };
    var err = validatePeriod(this.S.data.periods, cand, today);
    if (err) return this.sheetErr(err);
    if (!fromDay) this.S.sheet = null;
    return this.withUndo('已記錄：' + (date === today ? '今天' : fmtMD(date)) + '結束，這次 ' + periodLength(cand) + ' 天', function () {
      return self.store.putPeriod(cand);
    });
  };

  App.prototype.savePeriodEdit = function () {
    var self = this, S = this.S, today = this.today();
    var id = S.sheet.id;
    var start = this.val('#edit-start'), end = this.val('#edit-end');
    var noEndEl = this.root.querySelector('#edit-noend');
    var noEnd = noEndEl && noEndEl.checked;
    var cand = { id: id, start: start, end: noEnd ? null : (end || null), updatedAt: Date.now() };
    if (!noEnd && !end) return this.sheetErr('請選結束日，或勾「還沒結束」。');
    var err = validatePeriod(S.data.periods, cand, today);
    if (err) return this.sheetErr(err);
    S.sheet = null;
    return this.withUndo('日期已更新', function () { return self.store.putPeriod(cand); });
  };

  /* ---------- 每天的紀錄（直接在畫面上改，不整頁重畫，打字不會被打斷） ---------- */

  App.prototype.saveDay = function (rec) {
    var self = this;
    rec.updatedAt = Date.now();
    var clean = sanitizeDay(rec);
    var days = this.S.data.days.filter(function (d) { return d.date !== rec.date; });
    if (!isEmptyDay(clean)) days.push(clean);
    this.S.data.days = days;
    this.cloudSoon();
    return this.store.putDay(clean).then(function () { self.refreshSheetBits(); });
  };
  App.prototype.setPressed = function (el, group) {
    var box = el.closest('[data-group]');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('[aria-pressed]'), function (b) { b.setAttribute('aria-pressed', 'false'); });
    if (group !== false) el.setAttribute('aria-pressed', 'true');
  };
  App.prototype.logChoice = function (field, value, el) {
    if (!this.S.sheet || this.S.sheet.type !== 'day') return;
    var rec = this.dayRec(this.S.sheet.date);
    var same = rec[field] === value;
    if (same) delete rec[field]; else rec[field] = value; // 再點一次就取消
    if (field === 'flow' && rec.flow !== 'heavy') delete rec.heavyHourly;
    this.setPressed(el, !same);
    var hb = this.root.querySelector('#hourly-box');
    if (field === 'flow' && hb) hb.hidden = rec.flow !== 'heavy';
    if (field === 'flow' && rec.flow !== 'heavy') { var h = this.root.querySelector('[data-act="log-hourly"]'); if (h) h.setAttribute('aria-pressed', 'false'); }
    return this.saveDay(rec);
  };
  App.prototype.logToggle = function (field, el) {
    var rec = this.dayRec(this.S.sheet.date);
    if (rec[field]) delete rec[field]; else rec[field] = true;
    el.setAttribute('aria-pressed', rec[field] ? 'true' : 'false');
    return this.saveDay(rec);
  };
  App.prototype.logSymptom = function (name, el) {
    var rec = this.dayRec(this.S.sheet.date);
    var list = rec.symptoms || [];
    var i = list.indexOf(name);
    if (i >= 0) list.splice(i, 1); else list.push(name);
    rec.symptoms = list;
    el.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true');
    return this.saveDay(rec);
  };
  App.prototype.addSymptom = function (text, alsoLog) {
    var name = String(text || '').trim();
    if (!name) return this.toast('請先打症狀名稱');
    if (name.length > 20) return this.toast('症狀名稱請在 20 個字以內');
    var self = this, s = clone(this.S.settings);
    if (this.symptomList().indexOf(name) < 0) s.customSymptoms.push(name);
    return this.store.setMeta('settings', sanitizeSettings(s)).then(function () {
      self.S.settings = sanitizeSettings(s);
      if (alsoLog && self.S.sheet && self.S.sheet.type === 'day') {
        var rec = self.dayRec(self.S.sheet.date);
        rec.symptoms = (rec.symptoms || []).filter(function (x) { return x !== name; }).concat([name]);
        return self.saveDay(rec);
      }
    }).then(function () { self.render(); self.toast('已加入「' + name + '」'); });
  };
  App.prototype.saveTemp = function (el) {
    var r = parseTemp(el.value), msg = this.root.querySelector('#temp-msg');
    if (!r.ok) { if (msg) msg.textContent = r.msg; el.setAttribute('aria-invalid', 'true'); return; }
    if (msg) msg.textContent = '';
    el.removeAttribute('aria-invalid');
    var rec = this.dayRec(this.S.sheet.date);
    if (r.value == null) delete rec.temp; else rec.temp = r.value;
    return this.saveDay(rec);
  };
  App.prototype.flushNote = function () {
    clearTimeout(this.noteTimer);
    var p = this.pendingNote;
    this.pendingNote = null;
    if (!p || !p.date) return Promise.resolve();
    var rec = this.dayRec(p.date);
    if (p.value.trim()) rec.note = p.value; else delete rec.note;
    return this.saveDay(rec);
  };
  App.prototype.refreshSheetBits = function () {
    var el = this.root.querySelector('#saved-hint');
    if (el) el.textContent = '已自動儲存';
  };

  /* ---------- 設定 ---------- */

  App.prototype.saveSettings = function (s) {
    var self = this, clean = sanitizeSettings(s);
    return this.store.setMeta('settings', clean).then(function () { self.S.settings = clean; self.render(); });
  };
  App.prototype.setStep = function (k, d) {
    var s = clone(this.S.settings);
    var def = k === 'typicalLength' ? 5 : 28, min = k === 'typicalLength' ? 1 : 15, max = k === 'typicalLength' ? 15 : 90;
    s[k] = Math.min(max, Math.max(min, (s[k] || def) + d));
    return this.saveSettings(s);
  };

  App.prototype.saveLock = function () {
    var a = this.val('#pass1'), b = this.val('#pass2'), self = this;
    if (!validPasscode(a)) return this.sheetErr('密碼請用 4～6 位數字。');
    if (a !== b) return this.sheetErr('兩次輸入的密碼不一樣，請再輸入一次。');
    return hashPasscode(a).then(function (lock) { return self.store.setMeta('lock', lock).then(function () { return lock; }); })
      .then(function (lock) { self.S.lock = lock; self.S.sheet = null; self.render(); self.toast('密碼已設定，下次打開要輸入'); });
  };

  App.prototype.tryUnlock = function () {
    var self = this, S = this.S, input = this.root.querySelector('#passcode');
    if (!input || this.unlocking) return;
    var code = input.value;
    var msg = this.root.querySelector('#lock-msg');
    if (Date.now() < S.lockUntil) { if (msg) msg.textContent = '輸入錯太多次，請等 ' + Math.ceil((S.lockUntil - Date.now()) / 1000) + ' 秒再試。'; return; }
    if (!validPasscode(code)) { if (msg) msg.textContent = '請輸入 4～6 位數字密碼。'; return; }
    this.unlocking = true;
    return verifyPasscode(code, S.lock).then(function (ok) {
      self.unlocking = false;
      if (ok) { S.locked = false; S.failCount = 0; self.render(); self.focusMain(); if (!self.cloudReturn()) self.cloudTick(); return; }
      S.failCount++;
      if (S.failCount >= 5) { S.lockUntil = Date.now() + 30000; S.failCount = 0; }
      input.value = '';
      if (msg) msg.textContent = S.lockUntil > Date.now() ? '輸入錯太多次，請等 30 秒再試。' : '密碼不對，請再試一次。';
      input.focus();
    });
  };

  App.prototype.wipeAll = function () {
    var self = this;
    if (Cloud()) Cloud().signOut();
    clearTimeout(this.cloudTimer);
    return this.store.wipe().then(function () { return self.reload(); }).then(function () {
      var S = self.S;
      S.locked = false; S.sheet = null; S.view = 'home'; S.ob = { step: 0, last: '', len: 5, cycle: 28 };
      S.meta.firstUseAt = Date.now(); self.store.setMeta('firstUseAt', S.meta.firstUseAt);
      self.render(); self.toast('資料已清除');
    });
  };

  /* ---------- 第一次打開 ---------- */

  App.prototype.obNext = function (skip) {
    var S = this.S, ob = S.ob, self = this, today = this.today();
    if (ob.step === 0) {
      if (skip) ob.last = '';
      else {
        var v = this.val('#ob-last');
        if (!v) return this.sheetErr('請選日期，不記得的話可以按「跳過」。');
        if (!isValidDate(v)) return this.sheetErr('日期看不懂，請重新選。');
        if (v > today) return this.sheetErr('不能選還沒到的日子。');
        ob.last = v;
      }
      ob.lenSkipped = false; ob.cycleSkipped = false;
      S.sheetError = ''; ob.step = 1; this.render(); return;
    }
    if (ob.step === 1) { ob.lenSkipped = skip; S.sheetError = ''; ob.step = 2; this.render(); return; }
    ob.cycleSkipped = skip;
    var settings = clone(S.settings);
    settings.typicalLength = ob.lenSkipped ? null : ob.len;
    settings.typicalCycle = ob.cycleSkipped ? null : ob.cycle;
    var tasks = [this.store.setMeta('settings', sanitizeSettings(settings))];
    if (ob.last) {
      var len = settings.typicalLength || 5;
      var end = addDays(ob.last, len - 1);
      tasks.push(this.store.putPeriod({ id: genId(), start: ob.last, end: end < today ? end : null, updatedAt: Date.now() }));
    }
    tasks.push(this.store.setMeta('onboarded', true));
    return Promise.all(tasks).then(function () { return self.reload(); }).then(function () {
      S.view = 'home'; self.render(); self.focusMain();
    });
  };

  /* ---------- 行事曆、備份、圖片 ---------- */

  // 接下來 3 次提醒是哪幾天；算不出來就是空的
  App.prototype.nextReminds = function () { return remindDates(predict(this.S.data.periods, this.S.settings, this.today()), this.today()); };
  App.prototype.makeICS = function () {
    var pred = predict(this.S.data.periods, this.S.settings, this.today());
    if (!pred.hasData) return this.toast('先記錄一次生理期，才算得出下次的日子');
    if (pred.late) return this.toast('已經過了預測的日子，等這次來了、按下「來了」之後再加提醒。');
    var dates = remindDates(pred, this.today());
    var blob = new this.win.Blob([buildICSMany(dates, this.now())], { type: 'text/calendar;charset=utf-8' });
    this.openBlob(blob, 'xiaorizi.ics');
    this.setMetaNow('icsDates', dates); this.render();
    this.toast('請在跳出的畫面把 ' + dates.length + ' 個提醒都加進去');
  };

  App.prototype.openBlob = function (blob, filename) {
    var URL_ = this.win.URL;
    if (!URL_ || !URL_.createObjectURL) return;
    var url = URL_.createObjectURL(blob), a = this.doc.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    this.doc.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL_.revokeObjectURL(url); }, 60000);
  };

  App.prototype.saveFile = function (blob, filename) {
    var nav = this.win.navigator, self = this;
    try {
      var file = new this.win.File([blob], filename, { type: blob.type });
      if (nav.canShare && nav.share && nav.canShare({ files: [file] })) {
        return nav.share({ files: [file] }).then(function () { return 'shared'; }, function (e) {
          if (e && e.name === 'AbortError') return 'cancel';
          self.openBlob(blob, filename); return 'downloaded';
        });
      }
    } catch (e) { /* 改用下載 */ }
    this.openBlob(blob, filename);
    return Promise.resolve('downloaded');
  };

  App.prototype.exportBackup = function () {
    var self = this, S = this.S;
    var p1 = this.val('#bk-pass1'), p2 = this.val('#bk-pass2');
    if (p1 || p2) {
      if (p1.length < 4) return this.sheetErr('備份密碼至少 4 個字。');
      if (p1 !== p2) return this.sheetErr('兩次輸入的備份密碼不一樣。');
    }
    var backup = makeBackup(S.data, S.settings, this.now());
    var btn = this.root.querySelector('[data-act="backup-export"]');
    this.busy(btn, p1 ? '加密中…' : '準備中…');
    var p = p1 ? encryptBackup(backup, p1) : Promise.resolve(backup);
    return p.then(function (obj) {
      var name = 'xiaorizi-backup-' + self.today() + '.json';
      var blob = new self.win.Blob([JSON.stringify(obj)], { type: 'application/json' });
      return self.saveFile(blob, name);
    }).then(function (how) {
      if (how === 'cancel') { self.render(); return; }
      var t = Date.now();
      S.meta.lastBackupAt = t;
      return self.store.setMeta('lastBackupAt', t).then(function () {
        S.sheet = null; self.render();
        self.toast(p1 ? '已匯出加密備份，請記好備份密碼' : '已匯出備份，請存到「檔案」或傳給自己');
      });
    }).catch(function () { self.sheetErr('匯出失敗了，請再試一次。'); });
  };

  App.prototype.pickRestoreFile = function (input) {
    var self = this, f = input.files && input.files[0];
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) return this.toast('檔案太大了，看起來不是小日子的備份');
    return f.text().then(function (text) {
      input.value = '';
      return self.readRestore(text, null);
    });
  };
  App.prototype.readRestore = function (text, password) {
    var self = this;
    var cloud = !!(this.S.sheet && this.S.sheet.cloud);
    return readBackup(text, password).then(function (backup) {
      self.openSheet({ type: 'restore', backup: backup, cloud: cloud });
      if (cloud && !self.S.meta.cloudOn) self.newKey = makeCloudKey(password).catch(function () { return null; });
    }, function (e) {
      if (e.code === 'need-password') return self.openSheet({ type: 'restore-pass', text: text });
      if (e.code === 'wrong-password') return self.sheetErr(e.message);
      if (self.S.sheet && self.S.sheet.type === 'restore-pass') return self.sheetErr(e.message);
      self.toast(e.message || '這個檔案讀不了');
    });
  };
  App.prototype.restoreWithPassword = function () {
    var pw = this.val('#restore-pass');
    if (!pw) return this.sheetErr('請輸入備份密碼。');
    var btn = this.root.querySelector('[data-act="restore-unlock"]');
    this.busy(btn, '解密中…');
    return this.readRestore(this.S.sheet.text, pw);
  };
  App.prototype.applyRestore = function (mode) {
    var self = this, S = this.S, backup = S.sheet.backup, today = this.today(), ask = S.sheet.cloud && !S.meta.cloudOn;
    var cur = { periods: S.data.periods, days: S.data.days, settings: S.settings };
    var result = mode === 'merge' ? mergeData(cur, backup, today) :
      { periods: backup.periods, days: backup.days, settings: backup.settings, report: null };
    return this.store.replaceRecords(result.periods, result.days, result.settings).then(function () {
      return self.store.setMeta('onboarded', true);
    }).then(function () { return self.reload(); }).then(function () { return ask ? self.newKey : null; }).then(function (key) {
      S.sheet = null; S.view = 'home'; self.newKey = null;
      if (key) { self.setMetaNow('cloudKey', key); S.sheet = { type: 'cloud-keep' }; }
      self.render();
      var r = result.report;
      self.toast(mode === 'merge' ?
        ('已合併：新增 ' + r.added + ' 次' + (r.skipped ? '，有 ' + r.skipped + ' 次跟現有日子重疊所以跳過' : '')) :
        '已用備份取代，共 ' + S.data.periods.length + ' 次紀錄');
    }).catch(function () { self.sheetErr('還原失敗了，原本的資料沒有變動。'); });
  };

  /* =============================================================================
   * 畫面輸出
   * ============================================================================= */

  // iPhone 的 Safari 分頁和主畫面 App 資料是分開的：還在 Safari 裡就先提醒加到主畫面
  App.prototype.homeHint = function () {
    var nav = this.win.navigator;
    if (nav.standalone !== false || !(/iPhone|iPad|iPod/.test(nav.userAgent) || nav.maxTouchPoints > 0)) return '';
    return '<section class="card notice" aria-label="先加到主畫面"><h2 class="card-title">先加到主畫面再開始</h2>' +
      '<p>按 Safari 的「分享」→「加入主畫面」，再從主畫面的「小日子」打開。</p><p class="small">現在在這裡填的資料，不會帶到主畫面那邊。</p></section>';
  };

  /* ---------- 自動備份到 Google 雲端硬碟 ---------- */

  var Cloud = function () { return root.XrzCloud; };
  App.prototype.hasRecords = function () { return this.S.data.periods.length > 0 || this.S.data.days.length > 0; };
  App.prototype.setMetaNow = function (k, v) { if (v === undefined) delete this.S.meta[k]; else this.S.meta[k] = v; return this.store.setMeta(k, v); };

  /** 打開、解鎖、切回來時跑一次：該備份就備份。通行證過期就先轉一下 Google（一天一次，回來再備份） */
  App.prototype.cloudTick = function () {
    var S = this.S, C = Cloud(), self = this;
    if (!C || !S.ready || S.sheet || !S.meta.cloudOn || !S.meta.cloudKey || !this.hasRecords() || !C.online()) return Promise.resolve();
    var st = C.status().state;
    if (st === 'ok') return S.locked ? Promise.resolve() : this.cloudBackup(false);
    // 有密碼鎖：只在還沒解鎖時轉去 Google，回來才不用再輸入一次
    if (st !== 'refresh' || S.meta.cloudDay === this.today() || (S.lock && !S.locked)) return Promise.resolve();
    return fingerprint(S.data, S.settings).then(function (f) {
      if (f === S.meta.cloudSig) return; // 沒改過，不用備份
      return C.silentRefresh(function () { // 真的要轉過去之前再看一眼：正在按東西就先不要
        var typing = S.locked && self.val('#passcode');
        if (S.sheet || typing || (S.lock && !S.locked) || S.undo) return false;
        self.toast('正在連 Google 做備份…'); return true;
      });
    });
  };
  /** 備份一次。force＝自己按的，沒改過也做 */
  App.prototype.cloudBackup = function (force) {
    var S = this.S, C = Cloud(), self = this, today = this.today();
    if (this.backing) return force ? this.backing.then(function () { return self.cloudBackup(true); }) : Promise.resolve(false);
    if (!S.meta.cloudKey || !this.hasRecords()) return Promise.resolve(false);
    var snap = { periods: clone(S.data.periods), days: clone(S.data.days) }, set = clone(S.settings), sig;
    var done; this.backing = new Promise(function (r) { done = r; });
    var over = function () { self.backing = null; done(); };
    return fingerprint(snap, set).then(function (f) {
      sig = f;
      if (!force && f === S.meta.cloudSig) return false;
      return encryptWithKey(makeBackup(snap, set, self.now()), S.meta.cloudKey).then(function (obj) {
        if (!S.meta.cloudDev) self.setMetaNow('cloudDev', C.newDev());
        return C.save(today, S.meta.cloudDev, JSON.stringify(obj));
      }).then(function () {
        self.setMetaNow('cloudSig', sig); self.setMetaNow('cloudDay', today); self.setMetaNow('cloudAt', Date.now());
        return self.setMetaNow('cloudErr', undefined);
      }).then(function () { return true; });
    }).then(function (r) { over(); self.cloudPaint(); return r; }, function (e) {
      over();
      return self.setMetaNow('cloudErr', C.why(e)).then(function () { self.cloudPaint(); if (force) throw e; return false; });
    });
  };
  // 只更新設定頁那一小塊，不打斷正在做的事
  App.prototype.cloudPaint = function () {
    var el = this.root.querySelector('#cloud-box');
    if (el) el.innerHTML = this.cloudBox();
  };
  /** 改了紀錄後，通行證還有效就等幾秒順手更新今天的備份 */
  App.prototype.cloudSoon = function () {
    var self = this, C = Cloud();
    clearTimeout(this.cloudTimer);
    if (!C || !this.S.meta.cloudOn) return;
    this.cloudTimer = setTimeout(function () { if (!self.S.locked && C.online() && C.status().state === 'ok') self.cloudBackup(false); }, 6000);
  };

  App.prototype.ago = function (t) {
    var d = diffDays(todayStr(new Date(t)), this.today()), h = new Date(t), hm = pad2(h.getHours()) + ':' + pad2(h.getMinutes());
    return (d <= 0 ? '今天 ' : d === 1 ? '昨天 ' : fmtSmart(todayStr(new Date(t)), this.today()) + ' ') + hm;
  };
  App.prototype.cloudBox = function () {
    var S = this.S, m = S.meta, C = Cloud(), st = C ? C.status() : { state: '' };
    if (!C || !C.available()) return '<p class="muted small">這裡不能用自動備份。</p>';
    if (!m.cloudOn) {
      return '<p class="small">每天打開小日子時，自動把紀錄存一份到<b>你自己的</b> Google 雲端硬碟。存之前會先加密，別人看不到內容。</p>' +
        '<div class="row"><button type="button" class="btn small" data-act="cloud-start">開啟自動備份</button>' +
        '<button type="button" class="btn small ghost" data-act="cloud-restore">從雲端還原</button></div>';
    }
    var h = '<p class="small"><b>已開啟</b>' + (st.email ? '　' + esc(st.email) : '') + '</p>';
    h += '<p class="small">' + (this.backing ? '正在備份…' : m.cloudAt ? '上次備份：' + esc(this.ago(m.cloudAt)) : '還沒備份過') + '</p>';
    if (st.state === 'expired' || !st.state) h += '<p class="warn small">Google 要你重新登入一次。紀錄都還在手機裡，登入後會接著備份。</p><button type="button" class="btn small" data-act="cloud-relogin">重新登入 Google</button>';
    else if (m.cloudErr) h += '<p class="warn small">上次沒有成功：' + esc(m.cloudErr) + '。</p>';
    return h + '<div class="row"><button type="button" class="btn small" data-act="cloud-now"' + (this.backing ? ' disabled' : '') + '>現在備份</button>' +
      '<button type="button" class="btn small ghost" data-act="cloud-restore">從雲端還原</button>' +
      '<button type="button" class="btn small ghost" data-act="cloud-manage">其他</button></div>';
  };

  /** 從 Google 轉回來之後接著做。整頁重開過，所以要等資料讀好、解鎖後才做 */
  App.prototype.cloudReturn = function () {
    var r = this.back, S = this.S, C = Cloud(), self = this;
    if (!r || S.locked) return false;
    this.back = null;
    if (r.silent) { if (!r.ok) this.cloudPaint(); return false; } // 自動轉的：成功就照常備份，失敗會在設定和首頁說
    if (S.meta.onboarded) S.view = 'settings';
    if (!r.ok) {
      if (r.code === 'scope') { this.openSheet({ type: 'cloud-go', why: r.why || 'backup', scope: true }); return true; }
      this.render();
      this.toast(r.code === 'cancel' ? '沒有連上 Google，沒關係，紀錄都還在' : '登入沒有完成，再試一次就好，紀錄都還在');
      return true;
    }
    this.openSheet({ type: 'cloud-who', why: r.why, email: '' });
    C.fetchEmail().then(function (email) { if (S.sheet && S.sheet.type === 'cloud-who') { S.sheet.email = email || '（看不到帳號）'; self.render(); } }, function (e) {
      if (S.sheet && S.sheet.type === 'cloud-who') { S.sheet.email = '（' + C.why(e) + '）'; S.sheet.bad = e.status === 403; self.render(); }
    });
    return true;
  };
  App.prototype.cloudSetPass = function () {
    var a = this.val('#cl-pass1'), b = this.val('#cl-pass2'), self = this;
    if (a.length < 6) return this.sheetErr('備份密碼至少 6 個字。');
    if (/^(\d)\1+$|^123456/.test(a)) return this.sheetErr('這組太好猜了，換一組吧。');
    if (a !== b) return this.sheetErr('兩次輸入的不一樣，請再輸入一次。');
    this.busy(this.root.querySelector('[data-act="cloud-pass"]'), '處理中…');
    return makeCloudKey(a).then(function (k) { return self.setMetaNow('cloudKey', k); }).then(function () {
      self.setMetaNow('cloudSig', undefined);
      if (self.S.meta.cloudOn) { self.S.sheet = null; self.render(); self.toast('備份密碼換好了，之後的備份用新的密碼'); return self.cloudBackup(true).catch(function () { }); }
      self.openSheet({ type: 'cloud-go', why: 'backup' });
    }, function () { self.sheetErr('沒有成功，請再試一次。'); });
  };
  App.prototype.cloudYes = function () {
    var self = this, S = this.S;
    if (S.sheet.why === 'restore') return this.cloudList();
    this.busy(this.root.querySelector('[data-act="cloud-yes"]'), '備份中…');
    return this.setMetaNow('cloudOn', true).then(function () { return self.cloudBackup(true); }).then(function (did) {
      S.sheet = null; self.render(); self.toast(did ? '好了，第一份備份存好了' : '開好了，有紀錄之後就會自動備份');
    }, function () { S.sheet = null; self.render(); self.toast('開好了，但這次沒備份成功：' + (S.meta.cloudErr || '等一下會再試')); });
  };
  App.prototype.cloudList = function () {
    var self = this, S = this.S, C = Cloud();
    if (C.status().state !== 'ok') return this.openSheet({ type: 'cloud-go', why: 'restore' });
    this.openSheet({ type: 'cloud-list', files: null });
    return C.list().then(function (f) { if (S.sheet && S.sheet.type === 'cloud-list') { S.sheet.files = f; self.render(); } }, function (e) {
      if (S.sheet && S.sheet.type === 'cloud-list') { S.sheet.files = []; S.sheetError = C.why(e) + '。'; self.render(); }
    });
  };
  App.prototype.cloudPick = function (id) {
    var self = this, C = Cloud(), keep = this.S.sheet;
    this.toast('下載中…');
    return C.download(id).then(function (text) {
      if (self.S.sheet !== keep) return;
      self.openSheet({ type: 'restore-pass', text: text, cloud: true });
    }, function (e) { self.sheetErr(C.why(e) + '。'); });
  };
  App.prototype.cloudOff = function (alsoDelete) {
    var self = this, S = this.S, C = Cloud();
    this.busy(this.root.querySelector(alsoDelete ? '[data-act="cloud-delete-yes"]' : '[data-act="cloud-off"]'), '處理中…');
    clearTimeout(this.cloudTimer);
    return Promise.resolve(this.backing).then(function () { return alsoDelete ? C.removeAll() : 0; }).then(function (n) {
      C.signOut();
      return Promise.all(['cloudOn', 'cloudKey', 'cloudSig', 'cloudDay', 'cloudAt', 'cloudErr'].map(function (k) { return self.setMetaNow(k, undefined); }).concat(self.setMetaNow('cloudAsk', 'no'))).then(function () {
        S.sheet = null; self.render(); self.toast(alsoDelete ? '雲端上的 ' + n + ' 份備份都刪掉了，自動備份也關了' : '自動備份關了，手機裡的紀錄都還在');
      });
    }, function (e) { self.sheetErr('沒有刪成功：' + C.why(e) + '。雲端上的備份還在。'); });
  };
  /** 首頁要不要出跟自動備份有關的小卡 */
  App.prototype.cloudCard = function () {
    var S = this.S, m = S.meta, C = Cloud();
    if (!C || !C.available() || this.homeHint()) return '';
    if (m.cloudOn) {
      var bad = C.status().state === 'expired' || !C.status().state, old = m.cloudAt && Date.now() - m.cloudAt > 7 * DAY_MS && m.cloudErr;
      if (!bad && !old) return '';
      return '<section class="card soft" aria-label="自動備份"><p>' + (bad ? '自動備份停了：Google 要你重新登入一次。' : '已經超過 7 天沒有備份成功：' + esc(m.cloudErr) + '。') + '紀錄都還在手機裡。</p><div class="row">' +
        '<button type="button" class="btn small" data-act="' + (bad ? 'cloud-relogin' : 'cloud-now') + '">' + (bad ? '重新登入' : '再試一次') + '</button></div></section>';
    }
    if (m.cloudAsk === 'no' || !(S.data.days.length || S.data.periods.length > 1 || Date.now() - (m.firstUseAt || Date.now()) > DAY_MS) || !this.hasRecords()) return '';
    return '<section class="card soft" aria-label="自動備份"><h2 class="card-title">要不要每天自動備份？</h2><p>手機壞掉或換手機時，紀錄才找得回來。會先加密，再存到你自己的 Google 雲端硬碟。</p><div class="row">' +
      '<button type="button" class="btn small" data-act="cloud-start">要，開啟</button><button type="button" class="btn small ghost" data-act="cloud-no">不用</button></div></section>';
  };
  /** 跟雲端有關的面板 */
  App.prototype.cloudSheet = function (sh, wrap, err) {
    var S = this.S;
    if (sh.type === 'cloud-pass') {
      return wrap(S.meta.cloudOn ? '換備份密碼' : '先設一組備份密碼', err + '<form class="form" data-submit="cloud-pass">' +
        '<p class="small">備份會先用這組密碼鎖起來再上傳。換手機要還原時，要輸入同一組。</p>' +
        '<p class="warn small"><b>一定要記好。</b>忘記的話，雲端上的備份誰都打不開，也沒辦法幫你找回來。不要用生日。</p>' +
        (S.meta.cloudOn ? '<p class="small">之前存的備份還是要用舊密碼打開。</p>' : '') +
        '<label for="cl-pass1">備份密碼（至少 6 個字）</label><input id="cl-pass1" type="password" autocomplete="new-password">' +
        '<label for="cl-pass2">再輸入一次</label><input id="cl-pass2" type="password" autocomplete="new-password">' +
        '<button type="submit" class="btn wide" data-act="cloud-pass">' + (S.meta.cloudOn ? '換成這組' : '下一步') + '</button></form>');
    }
    if (sh.type === 'cloud-go') {
      return wrap('接下來會跳到 Google', err + (sh.scope ? '<p class="warn small">剛剛少勾了一個方框，所以還不能備份。再來一次，看到「Google 雲端硬碟」旁邊有方框時，<b>把它打勾</b>再按繼續。</p>' : '') +
        '<ol class="steps"><li>畫面會寫「繼續使用 <b>tyu55tw1.github.io</b>」。那就是放小日子的網址，<b>沒有按錯</b>（有時會寫「讀書筆記」，是同一個人做的）。</li>' +
        '<li>選<b>你自己的</b> Google 帳號。沒看到就按「使用其他帳戶」，用自己的信箱和密碼登入。</li>' +
        '<li>問可不可以使用雲端硬碟時，按「<b>繼續</b>」或「允許」。</li>' +
        '<li>會自己跳回小日子，再讓你確認一次帳號。</li></ol>' +
        '<p class="muted small">小日子只看得到自己存的備份，看不到你的照片、信件和雲端硬碟裡的其他檔案。中途不想弄了，把小日子關掉再打開就好，紀錄不會不見。</p>' +
        '<button type="button" class="btn wide" data-act="cloud-login">前往 Google 登入</button>' +
        '<button type="button" class="btn ghost wide" data-act="sheet-close">先不要</button>');
    }
    if (sh.type === 'cloud-who') {
      return wrap('是這個帳號嗎？', err + '<p class="who">' + (sh.email ? esc(sh.email) : '讀取中…') + '</p>' +
        (sh.bad ? '<p class="warn small">Google 沒有給雲端硬碟的權限，請按「換一個」再登入一次。</p>' : '') +
        '<button type="button" class="btn wide" data-act="cloud-yes"' + (sh.email && !sh.bad ? '' : ' disabled') + '>' + (sh.why === 'restore' ? '對，看雲端上的備份' : '對，開始備份') + '</button>' +
        '<button type="button" class="btn ghost wide" data-act="cloud-login" data-why="' + esc(sh.why) + '">不是，換一個</button>');
    }
    if (sh.type === 'cloud-list') {
      var self = this, dev = S.meta.cloudDev, h = err;
      if (!sh.files) h += '<p>讀取中…</p>';
      else if (!sh.files.length) h += '<p>' + (S.sheetError ? '現在讀不到雲端上的備份。' : '這個 Google 帳號裡沒有小日子的備份。可能是之前用另一個帳號。') + '</p><button type="button" class="btn ghost wide" data-act="cloud-login" data-why="restore">換一個帳號</button>';
      else h += '<p class="small">選一份來還原，通常選最上面最新的。</p>' + sh.files.slice(0, 30).map(function (f, i) {
        return '<button type="button" class="btn ghost wide" data-act="cloud-pick" data-id="' + esc(f.id) + '">' + esc(fmtSmart(f.day, self.today()) + ' ' + fmtWeek(f.day)) + (i ? '' : '（最新）') + '<small>' + esc((f.where || '手機') + (f.dev === dev ? '（這支）' : '') + '　' + self.ago(f.at) + ' 存的') + '</small></button>';
      }).join('');
      return wrap('雲端上的備份', h);
    }
    if (sh.type === 'cloud-manage') {
      return wrap('自動備份', err + '<button type="button" class="btn ghost wide" data-act="cloud-login" data-why="backup">換一個 Google 帳號</button>' +
        '<button type="button" class="btn ghost wide" data-act="cloud-start">換備份密碼</button>' +
        '<button type="button" class="btn ghost wide" data-act="cloud-off">關閉自動備份<small>雲端上已經有的備份會留著</small></button>' +
        '<button type="button" class="btn ghost danger wide" data-act="cloud-delete">關閉，並刪掉雲端上的備份</button>');
    }
    if (sh.type === 'cloud-delete') {
      return wrap('刪掉雲端上的備份？', err + '<p>這個 Google 帳號裡，小日子的備份會全部刪掉，不能復原。手機裡的紀錄不會動。</p>' +
        '<button type="button" class="btn wide danger" data-act="cloud-delete-yes">確定刪除</button><button type="button" class="btn ghost wide" data-act="sheet-close">取消</button>');
    }
    if (sh.type === 'cloud-keep') {
      return wrap('還原好了', '<p>這支手機也要每天自動備份嗎？會用你剛剛輸入的同一組備份密碼。</p>' +
        '<button type="button" class="btn wide" data-act="cloud-keep-yes">要，每天自動備份</button><button type="button" class="btn ghost wide" data-act="cloud-keep-no">不用</button>');
    }
    if (sh.type === 'restore-from') {
      return wrap('從備份還原', '<p class="small">換手機，或之前有備份過，從這裡拿回來。</p>' +
        (Cloud() && Cloud().available() ? '<button type="button" class="btn wide" data-act="cloud-restore">從我的 Google 雲端硬碟</button>' : '') +
        '<button type="button" class="btn ghost wide" data-act="restore-pick">從檔案</button>' +
        '<input type="file" id="restore-file" class="sr-only" accept=".json,application/json" data-change="restore-file" tabindex="-1" aria-hidden="true">');
    }
    return null;
  };

  /* ---------- 查日子、自己的規律 ---------- */

  App.prototype.clashGo = function () {
    var from = this.val('#cl-from'), to = this.val('#cl-to') || from;
    var r = checkDates(this.S.data.periods, this.S.settings, this.today(), from, to);
    if (!r.ok) return this.sheetErr(r.msg);
    this.S.sheet = { type: 'clash', from: from, to: to, r: r }; this.S.sheetError = '';
    this.render();
  };
  App.prototype.clashSheet = function (sh, wrap, err) {
    var today = this.today(), r = sh.r;
    var h = err + '<form class="form" data-submit="clash-go"><p class="small">出國、考試、婚禮前，先看大概會不會碰到。</p>' +
      '<div class="range"><label>第一天<input type="date" id="cl-from" value="' + esc(sh.from || today) + '"></label><label>最後一天<input type="date" id="cl-to" value="' + esc(sh.to || sh.from || today) + '"></label></div>' +
      '<button type="submit" class="btn wide">查查看</button></form>';
    if (r) {
      h += '<section class="card clash ' + r.level + '" role="status"><p class="big">' + esc(r.title) + '</p>' + r.lines.map(function (x) { return '<p class="small">' + esc(x) + '</p>'; }).join('') + '</section>' +
        (r.level === 'past' ? '' : '<p class="muted small">這是照你以前的紀錄推算的，只是大概，不能拿來避孕。</p>');
    }
    return wrap('這幾天會不會碰到？', h);
  };
  App.prototype.patternCard = function () {
    var r = patterns(this.S.data.periods, this.S.data.days), h = '<section class="card" aria-label="自己的規律"><h2 class="card-title">自己的規律</h2>';
    if (r.need) h += '<p class="muted">再記 ' + r.need + ' 次，就能幫你整理出規律。來的前後幾天，記一下症狀、心情和疼痛就好。</p>';
    else if (!r.lines.length) h += '<p class="muted">目前還看不出固定的規律，繼續記就會越來越清楚。</p>';
    else h += '<ul class="plain">' + r.lines.map(function (x) { return '<li>' + esc(x.text) + '<span class="muted small">（' + x.of + ' 次裡有 ' + x.n + ' 次）</span></li>'; }).join('') + '</ul><p class="muted small">只是整理你自己記過的，不是診斷。</p>';
    return h + '</section>';
  };

  App.prototype.remindBox = function () {
    var today = this.today(), d = this.nextReminds(), had = (this.S.meta.icsDates || []).filter(function (x) { return x > today; });
    return (d.length ? '<p>接下來 ' + d.length + ' 次提醒：<b>' + d.map(function (x) { return esc(fmtSmart(x, today)); }).join('、') + '</b>（早上 9 點）</p>' : '') +
      (had.length ? '<p class="muted small">已經加過：' + had.map(function (x) { return esc(fmtSmart(x, today)); }).join('、') + '</p>' : '');
  };

  App.prototype.focusMain = function () {
    var h = this.root.querySelector('[data-focus]');
    if (h && h.focus) { try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); } }
  };

  App.prototype.render = function () {
    var S = this.S;
    if (!S.ready) return;
    S.shownDay = this.today();
    if (this.pendingNote) this.flushNote();
    var html;
    if (S.locked) html = this.vLock();
    else if (!S.meta.onboarded) html = this.vOnboarding();
    else html = '<div class="shell">' + this['v_' + S.view]() + this.vTabs() + '</div>';
    var sheet = S.sheet ? this.vSheet() : '';
    var hadSheet = !!this.root.querySelector('.sheet');
    this.root.innerHTML = html + sheet;
    var shell = this.root.querySelector('.shell');
    if (shell) { if (S.sheet) shell.setAttribute('aria-hidden', 'true'); else shell.removeAttribute('aria-hidden'); }
    if (S.sheet && !hadSheet) {
      var t = this.root.querySelector('.sheet [data-focus]');
      if (t) t.focus();
    }
    if (S.sheet && S.sheetError) {
      var er = this.root.querySelector('.sheet .err');
      if (er && er.scrollIntoView) er.scrollIntoView({ block: 'nearest' });
    }
  };

  App.prototype.vTabs = function () {
    var v = this.S.view;
    var tab = function (k, label, icon) {
      return '<button type="button" class="tab" data-act="nav" data-v="' + k + '"' + (v === k ? ' aria-current="page"' : '') + '>' +
        '<span class="tab-ic" aria-hidden="true">' + icon + '</span><span>' + label + '</span></button>';
    };
    return '<nav class="tabs" aria-label="主要頁面">' +
      tab('home', '今天', '◉') + tab('calendar', '月曆', '▦') + tab('stats', '統計', '▮') + tab('settings', '設定', '⚙') + '</nav>';
  };

  /* ---------- 首頁 ---------- */

  App.prototype.v_home = function () {
    var S = this.S, today = this.today();
    var pred = predict(S.data.periods, S.settings, today);
    var h = '<main class="screen home"><header class="top"><p class="date">' + esc(fmtMD(today) + ' ' + fmtWeek(today)) + '</p>' +
      '<h1 class="sr-only" tabindex="-1" data-focus>小日子 今天</h1></header>' + this.homeHint();
    h += '<section class="status card" aria-label="現在的狀況">';
    if (!pred.hasData) {
      h += '<p class="big">還沒有紀錄</p><p class="sub">生理期來的時候，按下面的「來了」就好。</p>';
    } else if (pred.ongoing) {
      h += '<p class="big">生理期第 <b>' + pred.cycleDay + '</b> 天</p>';
      h += '<p class="sub">' + esc(fmtMD(pred.last.start)) + '開始' +
        (pred.cycleDay <= pred.periodLength ? '，大約 ' + esc(fmtMD(pred.expectedEnd)) + '結束' : '') + '</p>';
    } else {
      h += '<p class="big">週期第 <b>' + pred.cycleDay + '</b> 天</p>';
      h += '<p class="phase"><span class="chip-static">' + esc(PHASE_TEXT[pred.phase]) + '</span></p>';
      h += '<p class="next">' + this.nextText(pred, today) + '</p>';
    }
    if (pred.hasData && pred.lowData) h += '<p class="note">資料還少，只是大概。多記幾次會越來越準。</p>';
    else if (pred.hasData && pred.irregular && !pred.ongoing) h += '<p class="note">最近週期長短不太一樣，所以給一段範圍。</p>';
    h += '</section>';

    h += '<div class="main-btn-wrap">' + (pred.hasData && pred.ongoing ?
      '<button type="button" class="main-btn end" data-act="end-open" aria-label="生理期結束了，記錄結束日">結束了</button>' :
      '<button type="button" class="main-btn" data-act="start-open" aria-label="生理期來了，記錄開始日">來了</button>') + '</div>';
    h += '<button type="button" class="btn ghost wide" data-act="log-today">記錄今天的狀況</button>';

    var dismissed = S.meta.dismissedAlerts || [];
    computeAlerts(S.data.periods, S.data.days, today).forEach(function (a) {
      if (dismissed.indexOf(a.key) >= 0) return;
      h += '<section class="card notice" aria-label="建議">' +
        '<h2 class="card-title">' + esc(a.title) + '</h2><p>' + esc(a.body) + '</p>' +
        '<button type="button" class="btn small" data-act="alert-dismiss" data-k="' + esc(a.key) + '">知道了</button></section>';
    });
    var cloudCard = this.cloudCard();
    h += cloudCard;
    if (!S.meta.cloudOn && !cloudCard && shouldNudgeBackup(S.meta, Date.now(), S.data.periods.length > 0)) {
      h += '<section class="card soft" aria-label="備份提醒"><p>' + (S.meta.lastBackupAt ? '上次備份已經超過 30 天了。' : '還沒有備份過。') +
        '紀錄只存在這支手機，換手機或不小心清掉就找不回來。</p><div class="row">' +
        '<button type="button" class="btn small" data-act="backup-open">現在備份</button>' +
        '<button type="button" class="btn small ghost" data-act="nudge-dismiss">之後再說</button></div></section>';
    }
    return h + '</main>';
  };

  App.prototype.nextText = function (pred, today) {
    if (pred.late) {
      return '比預測' + (pred.irregular ? '的範圍' : '') + '晚了 <b>' + pred.lateDays + '</b> 天。<br><span class="muted">偶爾晚幾天很常見，壓力、作息、生病都可能影響。</span>';
    }
    if (pred.irregular) {
      var a = diffDays(today, pred.rangeStart), b = diffDays(today, pred.rangeEnd);
      if (a <= 0) return '現在在預測的範圍內（到 ' + esc(fmtSmart(pred.rangeEnd, today)) + '）';
      return '下次大約在 <b>' + esc(fmtSmart(pred.rangeStart, today)) + '～' + esc(fmtSmart(pred.rangeEnd, today)) + '</b><br>還有 ' + a + '～' + b + ' 天';
    }
    if (pred.daysUntil === 0) return '下次大約是<b>今天</b>';
    return '下次大約 <b>' + esc(fmtSmart(pred.next, today)) + '</b>，還有 <b>' + pred.daysUntil + '</b> 天';
  };

  /* ---------- 月曆 ---------- */

  App.prototype.v_calendar = function () {
    var S = this.S, today = this.today();
    if (!S.calMonth) S.calMonth = today.slice(0, 7);
    var y = +S.calMonth.slice(0, 4), m = +S.calMonth.slice(5, 7);
    var first = S.calMonth + '-01', dim = daysInMonth(y, m), lead = weekday(first);
    var pred = predict(S.data.periods, S.settings, today);
    var marks = predictedMarks(pred, today);
    var dayMap = {};
    S.data.days.forEach(function (d) { dayMap[d.date] = d; });
    var h = '<main class="screen"><header class="cal-head">' +
      '<button type="button" class="icon-btn" data-act="cal-prev" aria-label="上個月">‹</button>' +
      '<h1 class="title" tabindex="-1" data-focus aria-live="polite">' + y + '年' + m + '月</h1>' +
      '<button type="button" class="icon-btn" data-act="cal-next" aria-label="下個月">›</button></header>';
    h += '<div class="cal-bar"><button type="button" class="btn small ghost" data-act="cal-today">回到今天</button><button type="button" class="btn small ghost" data-act="clash-open">查日子會不會碰到</button></div>';
    h += '<div class="cal" role="grid" aria-label="' + y + '年' + m + '月">';
    h += '<div class="cal-row wd" role="row">' + WD.map(function (w) { return '<span role="columnheader" class="wdc">' + w + '</span>'; }).join('') + '</div>';
    var cells = [];
    for (var i = 0; i < lead; i++) cells.push('<span class="cell empty" role="gridcell"></span>');
    for (var d = 1; d <= dim; d++) {
      var ds = S.calMonth + '-' + pad2(d);
      var p = findPeriodOn(S.data.periods, ds, today);
      var cls = ['cell'], label = [fmtMD(ds) + ' ' + fmtWeek(ds)], mark = '';
      if (ds === today) { cls.push('today'); label.push('今天'); }
      if (p) { cls.push('actual'); label.push('生理期第 ' + (diffDays(p.start, ds) + 1) + ' 天'); mark = '●'; }
      else if (marks.period[ds]) { cls.push('pred'); label.push('預測可能是生理期'); mark = '○'; }
      else if (marks.fertile[ds]) { cls.push('fertile'); label.push('預測排卵期前後'); mark = '◇'; }
      if (ds > today) cls.push('future');
      var rec = dayMap[ds];
      if (rec && !isEmptyDay(rec)) { cls.push('logged'); label.push('有紀錄'); }
      cells.push('<button type="button" role="gridcell" class="' + cls.join(' ') + '" data-act="day-open" data-date="' + ds + '" aria-label="' + esc(label.join('，')) + '">' +
        '<span class="num" aria-hidden="true">' + d + '</span><span class="mk" aria-hidden="true">' + mark + '</span>' +
        (rec && !isEmptyDay(rec) ? '<span class="dot" aria-hidden="true">·</span>' : '') + '</button>');
    }
    while (cells.length % 7) cells.push('<span class="cell empty" role="gridcell"></span>');
    for (var r = 0; r < cells.length; r += 7) h += '<div class="cal-row" role="row">' + cells.slice(r, r + 7).join('') + '</div>';
    h += '</div>';
    h += '<ul class="legend" aria-label="圖示說明">' +
      '<li><span class="lg actual" aria-hidden="true">●</span>實際來的日子（實心）</li>' +
      '<li><span class="lg pred" aria-hidden="true">○</span>預測的日子（虛線）</li>' +
      '<li><span class="lg fertile" aria-hidden="true">◇</span>預測排卵期前後</li>' +
      '<li><span class="lg dot" aria-hidden="true">·</span>這天有記錄</li></ul>';
    if (pred.hasData && pred.late) h += '<p class="note">比預測晚了，所以先不畫接下來的預測。來了之後會重新算。</p>';
    else if (pred.hasData && (pred.lowData || pred.irregular)) h += '<p class="note">' + (pred.lowData ? '資料還少，預測只是大概。' : '週期不太規則，預測只是大概。') + '</p>';
    h += '<p class="hint">點任何一天可以看和改紀錄。</p>';
    return h + '</main>';
  };

  /* ---------- 統計 ---------- */

  App.prototype.statsRange = function () {
    var st = this.S.stats, today = this.today();
    if (st.preset === 'custom' && st.from && st.to) return { from: st.from, to: st.to };
    if (st.preset === '6m') return { from: addDays(today, -183), to: today };
    if (st.preset === 'all') {
      var ps = sortPeriods(this.S.data.periods);
      var f = ps.length ? ps[0].start : today;
      this.S.data.days.forEach(function (d) { if (d.date < f) f = d.date; });
      return { from: f, to: today };
    }
    return { from: addDays(today, -365), to: today };
  };

  App.prototype.v_stats = function () {
    var S = this.S, today = this.today(), rg = this.statsRange();
    var st = computeStats(S.data.periods, S.data.days, rg.from, rg.to, today);
    var preset = function (k, label) {
      return '<button type="button" class="seg" data-act="stats-preset" data-v="' + k + '" aria-pressed="' + (S.stats.preset === k) + '">' + label + '</button>';
    };
    var h = '<main class="screen"><h1 class="title" tabindex="-1" data-focus>統計</h1>';
    h += '<div class="segs" role="group" aria-label="日期範圍">' + preset('6m', '近半年') + preset('12m', '近一年') + preset('all', '全部') + preset('custom', '自訂') + '</div>';
    if (S.stats.preset === 'custom') {
      h += '<form class="range" data-submit="stats-custom"><label>從<input type="date" id="range-from" value="' + esc(S.stats.from || addDays(today, -365)) + '" max="' + today + '"></label>' +
        '<label>到<input type="date" id="range-to" value="' + esc(S.stats.to || today) + '" max="' + today + '"></label>' +
        '<button type="submit" class="btn small">套用</button></form>';
    }
    h += '<p class="muted">' + esc(fmtYMD(rg.from) + '～' + fmtYMD(rg.to)) + '</p>';
    if (!st.rows.length) {
      h += '<section class="card"><p>這段時間還沒有生理期紀錄。</p></section>';
      return h + '</main>';
    }
    h += '<section class="card nums" aria-label="重點數字">' +
      this.numBox('平均週期', st.avgCycle, '天') + this.numBox('平均來幾天', st.avgPeriod, '天') +
      this.numBox('最短週期', st.minCycle, '天') + this.numBox('最長週期', st.maxCycle, '天') + '</section>';
    h += this.patternCard();
    var withCycle = st.rows.filter(function (r) { return r.cycleLength != null; });
    if (withCycle.length) {
      h += '<section class="card"><h2 class="card-title">每次週期幾天</h2>' +
        barChart(withCycle.map(function (r) { return { label: fmtMD(r.start), v: r.cycleLength }; }), { unit: '天', band: [21, 45], cls: 'bar-cycle' }) +
        '<p class="muted small">淡色區塊是 21～45 天。</p></section>';
    }
    var withLen = st.rows.filter(function (r) { return r.periodLength != null; });
    if (withLen.length) {
      h += '<section class="card"><h2 class="card-title">每次來幾天</h2>' +
        barChart(withLen.map(function (r) { return { label: fmtMD(r.start), v: r.periodLength }; }), { unit: '天', cls: 'bar-len' }) + '</section>';
    }
    var withPain = st.rows.filter(function (r) { return r.maxPain != null; });
    if (withPain.length) {
      h += '<section class="card"><h2 class="card-title">疼痛變化（每次最痛的那天，0～5）</h2>' +
        barChart(withPain.map(function (r) { return { label: fmtMD(r.start), v: r.maxPain }; }), { unit: '', max: 5, cls: 'bar-pain' }) + '</section>';
    }
    h += '<section class="card"><h2 class="card-title">最常出現的症狀</h2>';
    if (!st.symptoms.length) h += '<p class="muted">這段時間還沒有記錄症狀。</p>';
    else {
      var top = st.symptoms.slice(0, 6), mx = top[0].count;
      h += '<ul class="hbars">' + top.map(function (s) {
        var w = Math.max(6, Math.round(s.count / mx * 100));
        return '<li><span class="hb-name">' + esc(s.name) + '</span><svg class="hb" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect class="hb-bg" x="0" y="0" width="100" height="10" rx="2"></rect><rect class="hb-fg" x="0" y="0" width="' + w + '" height="10" rx="2"></rect></svg><span class="hb-n">' + s.count + ' 天</span></li>';
      }).join('') + '</ul>';
    }
    h += '</section>';
    h += '<button type="button" class="btn wide" data-act="summary-open">產生給醫生看的摘要</button>';
    return h + '</main>';
  };

  App.prototype.numBox = function (label, v, unit) {
    return '<div class="num-box"><span class="nb-label">' + label + '</span><span class="nb-v">' + (v == null ? '—' : esc(v) + '<small>' + unit + '</small>') + '</span></div>';
  };

  function barChart(items, o) {
    var n = items.length, W = 320, H = 150, top = 18, bottom = 24, left = 4;
    var max = o.max || Math.max.apply(null, items.map(function (x) { return x.v; }).concat(o.band ? [o.band[1] + 5] : [1]));
    var bw = Math.min(36, (W - left * 2) / n * 0.7), gap = (W - left * 2) / n;
    var y = function (v) { return top + (H - top - bottom) * (1 - v / max); };
    var s = '<svg class="chart ' + o.cls + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
      esc(items.map(function (x) { return x.label + ' ' + x.v + o.unit; }).join('，')) + '">';
    if (o.band) s += '<rect class="band" x="0" y="' + y(o.band[1]) + '" width="' + W + '" height="' + (y(o.band[0]) - y(o.band[1])) + '"></rect>';
    items.forEach(function (it, i) {
      var cx = left + gap * i + gap / 2, yy = y(it.v);
      s += '<rect class="bar" x="' + (cx - bw / 2) + '" y="' + yy + '" width="' + bw + '" height="' + Math.max(1, H - bottom - yy) + '" rx="3"></rect>';
      s += '<text class="bv" x="' + cx + '" y="' + (yy - 4) + '" text-anchor="middle">' + it.v + '</text>';
      if (n <= 8 || i % Math.ceil(n / 8) === 0) s += '<text class="bl" x="' + cx + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(it.label.replace('月', '/').replace('日', '')) + '</text>';
    });
    return s + '</svg>';
  }

  /* ---------- 設定 ---------- */

  App.prototype.v_settings = function () {
    var S = this.S, s = S.settings;
    var h = '<main class="screen"><h1 class="title" tabindex="-1" data-focus>設定</h1>';
    h += '<p class="disclaimer">' + esc(DISCLAIMER) + '</p>';
    h += '<section class="card"><h2 class="card-title">還沒有足夠紀錄時用來估算</h2>' +
      this.stepper('通常來幾天', 'typicalLength', s.typicalLength, 5) + this.stepper('通常隔幾天來一次', 'typicalCycle', s.typicalCycle, 28) +
      '<p class="muted small">記錄超過 3 次之後，主要會用你實際的紀錄來算。</p></section>';
    h += '<section class="card"><h2 class="card-title">每天紀錄的項目</h2>' +
      '<div class="switch-row"><span id="lbl-int">顯示「親密行為」</span><button type="button" role="switch" class="switch" aria-labelledby="lbl-int" aria-checked="' + s.showIntimacy + '" data-act="set-intimacy"><span aria-hidden="true"></span></button></div>' +
      '<h3 class="sub-title">自己加的症狀</h3>';
    if (!s.customSymptoms.length) h += '<p class="muted small">還沒有。</p>';
    else h += '<ul class="tag-list">' + s.customSymptoms.map(function (x) {
      return '<li><span>' + esc(x) + '</span><button type="button" class="btn small ghost" data-act="sym-remove" data-v="' + esc(x) + '" aria-label="刪除症狀 ' + esc(x) + '">刪除</button></li>';
    }).join('') + '</ul>';
    h += '<form class="inline-form" data-submit="sym-add-settings"><label class="sr-only" for="settings-sym">新症狀名稱</label><input id="settings-sym" type="text" maxlength="20" placeholder="例如：手腳冰冷" autocomplete="off"><button type="submit" class="btn small">加入</button></form></section>';
    h += '<section class="card"><h2 class="card-title">密碼鎖</h2>' +
      '<p class="small">' + (S.lock ? '已開啟，打開小日子時要輸入 ' + S.lock.digits + ' 位數密碼。' : '沒有設定。可以設 4～6 位數字，打開時要輸入。') + '</p>' +
      '<p class="muted small">忘記密碼的話，只能清掉全部資料重來，或清掉後用備份檔還原。</p>' +
      '<div class="row">' + (S.lock ? '<button type="button" class="btn small" data-act="lock-setup">更改密碼</button><button type="button" class="btn small ghost" data-act="lock-off">關閉密碼</button>' :
        '<button type="button" class="btn small" data-act="lock-setup">設定密碼</button>') + '</div></section>';
    h += '<section class="card"><h2 class="card-title">提醒</h2>' +
      '<p class="small">網頁 App 沒辦法準時自己跳通知，所以改用 iPhone 的行事曆：一次加好接下來 3 次，都在預測日的前 2 天早上 9 點，標題只寫「小日子提醒」。</p>' +
      this.remindBox() +
      '<button type="button" class="btn wide" data-act="ics">加到 iPhone 行事曆</button>' +
      '<p class="muted small">如果沒有跳出行事曆，就自己打開行事曆，在上面那幾天加「小日子提醒」。</p>' +
      '<p class="muted small">日子變很多時再按一次就好；舊的提醒要自己在行事曆刪掉。</p></section>';
    h += '<section class="card"><h2 class="card-title">每天自動備份</h2><div id="cloud-box" class="stack">' + this.cloudBox() + '</div></section>';
    h += '<section class="card"><h2 class="card-title">自己存一份檔案</h2>' +
      '<p class="small">' + (S.meta.lastBackupAt ? '上次匯出：' + esc(fmtYMD(todayStr(new Date(S.meta.lastBackupAt)))) : '還沒有匯出過。') + '</p>' +
      '<div class="row"><button type="button" class="btn small" data-act="backup-open">匯出備份</button>' +
      '<button type="button" class="btn small ghost" data-act="restore-pick">從檔案還原</button></div>' +
      '<input type="file" id="restore-file" class="sr-only" accept=".json,application/json" data-change="restore-file" tabindex="-1" aria-hidden="true"></section>';
    h += '<section class="card"><h2 class="card-title">什麼時候會提醒看醫生</h2><ul class="plain small">' +
      '<li>一次來超過 8 天</li><li>連續兩次週期短於 21 天或長於 45 天</li><li>超過 90 天沒來</li><li>量多到每小時都要換一片</li></ul>' +
      '<p class="muted small">這些只是一般參考，不是診斷。有任何不舒服或擔心，都可以直接看醫生。</p></section>';
    h += '<section class="card"><h2 class="card-title">資料</h2><p class="small">紀錄存在這支手機。只有你自己開了自動備份，才會把<b>加密過</b>的備份存到你自己的 Google 雲端硬碟，做小日子的人也看不到。刪掉主畫面的小日子或清除 Safari 網站資料，手機裡的紀錄會不見，請記得備份。</p>' +
      '<button type="button" class="btn small danger" data-act="wipe">清除全部資料</button></section>';
    h += '<p class="disclaimer">' + esc(DISCLAIMER) + '</p><p class="muted small center">小日子 ' + APP_VERSION + '</p>';
    return h + '</main>';
  };

  App.prototype.stepper = function (label, key, v, def) {
    var shown = v || def;
    return '<div class="stepper"><span class="st-label" id="lbl-' + key + '">' + label + '</span>' +
      '<div class="st-ctrl" role="group" aria-labelledby="lbl-' + key + '">' +
      '<button type="button" class="icon-btn" data-act="set-step" data-k="' + key + '" data-d="-1" aria-label="' + label + '減一天">−</button>' +
      '<span class="st-v" aria-live="polite">' + shown + ' 天' + (v ? '' : '<small>（預設）</small>') + '</span>' +
      '<button type="button" class="icon-btn" data-act="set-step" data-k="' + key + '" data-d="1" aria-label="' + label + '加一天">＋</button></div></div>';
  };

  /* ---------- 鎖定畫面 ---------- */

  App.prototype.vLock = function () {
    var S = this.S;
    return '<main class="screen center lock"><div class="lock-icon" aria-hidden="true"></div>' +
      '<h1 class="title" tabindex="-1">小日子</h1>' +
      '<form data-submit="unlock" class="lock-form"><label for="passcode">請輸入 ' + S.lock.digits + ' 位數密碼</label>' +
      '<input id="passcode" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" data-input="passcode" data-focus autofocus>' +
      '<p id="lock-msg" class="err" role="alert"></p>' +
      '<button type="submit" class="btn wide">解鎖</button></form>' +
      '<button type="button" class="btn ghost small" data-act="forgot">忘記密碼</button></main>' + (S.sheet ? '' : '');
  };

  /* ---------- 第一次打開 ---------- */

  App.prototype.vOnboarding = function () {
    var S = this.S, ob = S.ob, today = this.today();
    var dots = '<p class="ob-dots" aria-label="第 ' + (ob.step + 1) + ' 步，共 3 步">' + [0, 1, 2].map(function (i) {
      return '<span class="' + (i === ob.step ? 'on' : '') + '" aria-hidden="true"></span>';
    }).join('') + '</p>';
    var err = S.sheetError ? '<p class="err" role="alert">' + esc(S.sheetError) + '</p>' : '';
    var h = '<main class="screen ob">' + (ob.step === 0 ? this.homeHint() : '') + (ob.step === 0 ? '<p class="ob-hello">歡迎使用小日子。不用登入，紀錄存在這支手機。</p>' : '') + dots;
    var stepper = function (k, min, max) {
      return '<div class="ob-step"><button type="button" class="icon-btn big" data-act="ob-step" data-k="' + k + '" data-d="-1" data-min="' + min + '" data-max="' + max + '" aria-label="減一天">−</button>' +
        '<span class="ob-v" aria-live="polite">' + ob[k] + ' 天</span>' +
        '<button type="button" class="icon-btn big" data-act="ob-step" data-k="' + k + '" data-d="1" data-min="' + min + '" data-max="' + max + '" aria-label="加一天">＋</button></div>';
    };
    if (ob.step === 0) {
      h += '<h1 class="title" tabindex="-1" data-focus>上次生理期是哪一天開始的？</h1>' +
        '<label class="sr-only" for="ob-last">上次開始的日期</label><input type="date" id="ob-last" max="' + today + '" value="' + esc(ob.last) + '" data-change="ob-last">' + err;
    } else if (ob.step === 1) {
      h += '<h1 class="title" tabindex="-1" data-focus>通常來幾天？</h1>' + stepper('len', 1, 15);
    } else {
      h += '<h1 class="title" tabindex="-1" data-focus>通常隔幾天來一次？</h1><p class="muted">從這次開始那天，算到下次開始那天。</p>' + stepper('cycle', 15, 90);
    }
    h += '<div class="ob-actions"><button type="button" class="btn wide" data-act="ob-next">' + (ob.step === 2 ? '開始使用' : '下一步') + '</button>' +
      '<button type="button" class="btn ghost wide" data-act="ob-skip">不知道，跳過</button>' +
      (ob.step > 0 ? '<button type="button" class="btn ghost small" data-act="ob-back">上一步</button>' : '<button type="button" class="btn ghost small" data-act="ob-restore">我有備份，要還原</button>') + '</div>';
    h += '<p class="disclaimer">' + esc(DISCLAIMER) + '</p>';
    return h + '</main>';
  };

  /* ---------- 底部面板 ---------- */

  App.prototype.vSheet = function () {
    var S = this.S, sh = S.sheet, today = this.today(), self = this;
    var err = S.sheetError ? '<p class="err" role="alert" id="sheet-err">' + esc(S.sheetError) + '</p>' : '';
    var wrap = function (title, body, full) {
      return '<div class="backdrop" data-act="sheet-close" aria-hidden="true"></div>' +
        '<div class="sheet' + (full ? ' full' : '') + '" role="dialog" aria-modal="true" aria-labelledby="sheet-title">' +
        '<div class="sheet-head"><h2 id="sheet-title" tabindex="-1" data-focus>' + title + '</h2>' +
        '<button type="button" class="icon-btn" data-act="sheet-close" aria-label="關閉">✕</button></div>' +
        '<div class="sheet-body">' + body + '</div></div>';
    };
    var pickDays = function (act, minDate_) {
      var b = '<div class="pick">';
      ['今天', '昨天', '前天'].forEach(function (t, i) {
        var d = addDays(today, -i);
        var dis = minDate_ && d < minDate_;
        b += '<button type="button" class="btn" data-act="' + act + '-pick" data-days="' + i + '"' + (dis ? ' disabled' : '') + '>' + t + '<small>' + fmtMD(d) + '</small></button>';
      });
      return b + '</div><form class="other" data-submit="' + act + '-other"><label for="other-date">其他日子</label>' +
        '<input type="date" id="other-date" max="' + today + '"' + (minDate_ ? ' min="' + minDate_ + '"' : '') + ' value="' + today + '">' +
        '<button type="submit" class="btn small">用這天</button></form>';
    };

    if (sh.type === 'clash') return this.clashSheet(sh, wrap, err);
    var cloudSheet = this.cloudSheet(sh, wrap, err);
    if (cloudSheet) return cloudSheet;
    if (sh.type === 'start') return wrap('什麼時候開始的？', err + pickDays('start') + '<p class="muted small">忘記按也沒關係，選前幾天就可以補登。</p>');
    if (sh.type === 'end') {
      var og = S.data.periods.filter(function (p) { return p.end == null; })[0];
      return wrap('什麼時候結束的？', err + (og ? '<p class="small">這次從 ' + fmtMD(og.start) + '開始。</p>' + pickDays('end', og.start) : ''));
    }
    if (sh.type === 'day') return wrap(esc(fmtSmart(sh.date, today) + ' ' + fmtWeek(sh.date)), err + this.vDayBody(sh.date), true);
    if (sh.type === 'period') {
      var p = S.data.periods.filter(function (x) { return x.id === sh.id; })[0];
      if (!p) return wrap('找不到這筆紀錄', '');
      return wrap('改這次的日期', err + '<form class="form" data-submit="period-save">' +
        '<label for="edit-start">開始日</label><input type="date" id="edit-start" value="' + p.start + '" max="' + today + '">' +
        '<label for="edit-end">結束日</label><input type="date" id="edit-end" value="' + (p.end || '') + '" max="' + today + '">' +
        '<label class="check"><input type="checkbox" id="edit-noend"' + (p.end ? '' : ' checked') + '> 還沒結束</label>' +
        '<button type="submit" class="btn wide">儲存</button></form>' +
        '<button type="button" class="btn ghost danger wide" data-act="period-delete">刪除這次紀錄</button>');
    }
    if (sh.type === 'confirm-delete') {
      var pd = S.data.periods.filter(function (x) { return x.id === sh.id; })[0];
      return wrap('刪除這次紀錄？', '<p>' + (pd ? esc(fmtSmart(pd.start, today)) + '開始的這次生理期會被刪除。每天的症狀等紀錄會保留。' : '') + '</p>' +
        '<p class="muted small">刪錯了可以馬上按「復原」。</p>' +
        '<button type="button" class="btn wide danger" data-act="period-delete-yes">刪除</button>' +
        '<button type="button" class="btn ghost wide" data-act="sheet-close">取消</button>');
    }
    if (sh.type === 'lock-setup') {
      return wrap(S.lock ? '更改密碼' : '設定密碼', err + '<form class="form" data-submit="lock-save">' +
        '<p class="small">請輸入 4～6 位數字。之後每次打開小日子都要輸入。</p>' +
        '<p class="warn small">忘記密碼的話，沒有辦法找回，只能清掉全部資料重來，或清掉後用備份檔還原。</p>' +
        '<label for="pass1">新密碼</label><input id="pass1" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password">' +
        '<label for="pass2">再輸入一次</label><input id="pass2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password">' +
        '<button type="submit" class="btn wide">儲存密碼</button></form>');
    }
    if (sh.type === 'lock-off') {
      return wrap('關閉密碼？', '<p>關閉之後，打開小日子就不用輸入密碼。</p>' +
        '<button type="button" class="btn wide" data-act="lock-off-yes">關閉密碼</button><button type="button" class="btn ghost wide" data-act="sheet-close">取消</button>');
    }
    if (sh.type === 'backup') {
      return wrap('匯出備份', err + '<form class="form" data-submit="backup-export">' +
        '<p class="small">會產生一個檔案，可以存到「檔案」App 或傳給自己。</p>' +
        '<p class="small">建議設一組備份密碼，把檔案加密（用瀏覽器內建的加密）。還原時要輸入同一組密碼，忘記就打不開。</p>' +
        '<label for="bk-pass1">備份密碼（可以不設）</label><input id="bk-pass1" type="password" autocomplete="new-password">' +
        '<label for="bk-pass2">再輸入一次</label><input id="bk-pass2" type="password" autocomplete="new-password">' +
        '<button type="submit" class="btn wide" data-act="backup-export">匯出</button></form>');
    }
    if (sh.type === 'restore-pass') {
      return wrap('輸入備份密碼', err + '<form class="form" data-submit="restore-unlock"><label for="restore-pass">備份時設定的密碼</label>' +
        '<input id="restore-pass" type="password" autocomplete="off"><button type="submit" class="btn wide" data-act="restore-unlock">打開備份</button></form>');
    }
    if (sh.type === 'restore') {
      var bk = sh.backup;
      return wrap('要怎麼還原？', err + '<p class="small">這個備份有 ' + bk.periods.length + ' 次生理期、' + bk.days.length + ' 天的紀錄' +
        (bk.exportedAt ? '，在 ' + esc(fmtYMD(todayStr(new Date(bk.exportedAt)))) + '匯出' : '') + '。</p>' +
        '<button type="button" class="btn wide" data-act="restore-merge">合併<small>保留手機上現有的，再加上備份裡的</small></button>' +
        '<button type="button" class="btn wide ghost" data-act="restore-replace">取代<small>手機上現有的紀錄換成備份</small></button>' +
        '<p class="muted small">密碼鎖不會被備份改掉。</p>');
    }
    if (sh.type === 'restore-replace-confirm') {
      return wrap('確定要取代？', '<p>手機上現在的 ' + S.data.periods.length + ' 次紀錄會被換成備份裡的 ' + sh.backup.periods.length + ' 次。這個動作不能復原。</p>' +
        '<button type="button" class="btn wide danger" data-act="restore-replace-yes">確定取代</button><button type="button" class="btn ghost wide" data-act="sheet-close">取消</button>');
    }
    if (sh.type === 'wipe') {
      return wrap('清除全部資料？', '<p>所有紀錄、設定和密碼都會從這支手機刪掉，不能復原。' + (S.meta.cloudOn ? '雲端上已經有的備份不會刪，之後可以拿回來。' : '') + (sh.fromLock ? '清除後可以重新開始，或用備份檔還原。' : '建議先匯出備份。') + '</p>' +
        '<button type="button" class="btn wide danger" data-act="wipe-yes">確定清除</button><button type="button" class="btn ghost wide" data-act="sheet-close">取消</button>');
    }
    if (sh.type === 'summary') return this.vSummary();
    return '';
  };

  App.prototype.vDayBody = function (date) {
    var S = this.S, today = this.today(), self = this;
    var p = findPeriodOn(S.data.periods, date, today);
    var h = '<div class="day-period">';
    if (date > today) {
      var pred = predict(S.data.periods, S.settings, today), marks = predictedMarks(pred, today);
      return h + '<p>還沒到的日子不能記錄。</p>' + (marks.period[date] ? '<p class="muted">這天預測可能是生理期（只是大概）。</p>' :
        marks.fertile[date] ? '<p class="muted">這天預測在排卵期前後（只是大概）。</p>' : '') + '</div>';
    }
    var ongoing = S.data.periods.filter(function (x) { return x.end == null; })[0];
    if (p) {
      h += '<p>這天是生理期第 <b>' + (diffDays(p.start, date) + 1) + '</b> 天（' + fmtSmart(p.start, today) + '開始' + (p.end ? '，' + fmtSmart(p.end, today) + '結束' : '，還沒結束') + '）</p>' +
        '<div class="row">' + (p.end == null && date >= p.start ? '<button type="button" class="btn small" data-act="day-end-here">在這天結束</button>' : '') +
        '<button type="button" class="btn small ghost" data-act="period-edit" data-id="' + esc(p.id) + '">改這次的日期</button></div>';
    } else {
      h += '<div class="row"><button type="button" class="btn small" data-act="day-start-here">從這天開始生理期</button>' +
        (ongoing && date > ongoing.start ? '<button type="button" class="btn small ghost" data-act="day-end-here">在這天結束</button>' : '') + '</div>';
    }
    h += '</div>';
    var r = this.dayRec(date);
    var chips = function (act, items, cur, groupLabel) {
      return '<div class="chips" role="group" aria-label="' + groupLabel + '" data-group>' + items.map(function (it) {
        var v = typeof it === 'object' ? it.v : it, t = typeof it === 'object' ? it.t : it;
        return '<button type="button" class="chip" data-act="' + act + '" data-v="' + esc(v) + '" aria-pressed="' + (cur === v) + '">' + esc(t) + '</button>';
      }).join('') + '</div>';
    };
    var pk = r.painkiller === true ? 'yes' : r.painkiller === false ? 'no' : null;
    h += '<p class="muted small">都可以不填，點一下就會自動儲存；再點一次取消。<span id="saved-hint" aria-live="polite"></span></p>';
    h += '<h3 class="sub-title">經血量</h3>' + chips('log-flow', FLOWS, r.flow, '經血量');
    h += '<div id="hourly-box"' + (r.flow === 'heavy' ? '' : ' hidden') + '><button type="button" class="chip wide-chip" data-act="log-hourly" aria-pressed="' + !!r.heavyHourly + '">量多到每小時都要換一片</button></div>';
    h += '<h3 class="sub-title">疼痛（0 不痛，5 很痛）</h3>' + chips('log-pain', [0, 1, 2, 3, 4, 5].map(function (n) { return { v: n, t: String(n) }; }), r.pain, '疼痛程度');
    h += '<h3 class="sub-title">止痛藥</h3><div class="chips" role="group" aria-label="有沒有吃止痛藥" data-group>' +
      '<button type="button" class="chip" data-act="log-pk" data-v="yes" aria-pressed="' + (pk === 'yes') + '">有吃</button>' +
      '<button type="button" class="chip" data-act="log-pk" data-v="no" aria-pressed="' + (pk === 'no') + '">沒吃</button></div>';
    h += '<h3 class="sub-title">心情</h3>' + chips('log-mood', MOODS, r.mood, '心情');
    var syms = r.symptoms || [];
    h += '<h3 class="sub-title">症狀（可以選很多個）</h3><div class="chips" role="group" aria-label="症狀">' + this.symptomList().map(function (s) {
      return '<button type="button" class="chip" data-act="log-sym" data-v="' + esc(s) + '" aria-pressed="' + (syms.indexOf(s) >= 0) + '">' + esc(s) + '</button>';
    }).join('') + '</div>';
    h += '<form class="inline-form" data-submit="sym-add"><label class="sr-only" for="new-sym">自己加症狀</label><input id="new-sym" type="text" maxlength="20" placeholder="自己加症狀" autocomplete="off"><button type="submit" class="btn small">加入</button></form>';
    if (S.settings.showIntimacy) {
      var it = r.intimacy === true ? 'yes' : r.intimacy === false ? 'no' : null;
      h += '<h3 class="sub-title">親密行為</h3><div class="chips" role="group" aria-label="親密行為" data-group>' +
        '<button type="button" class="chip" data-act="log-intimacy" data-v="yes" aria-pressed="' + (it === 'yes') + '">有</button>' +
        '<button type="button" class="chip" data-act="log-intimacy" data-v="no" aria-pressed="' + (it === 'no') + '">沒有</button></div>';
    }
    h += '<h3 class="sub-title"><label for="temp">體溫（°C）</label></h3><input id="temp" type="text" inputmode="decimal" placeholder="例如 36.5" value="' + (r.temp != null ? esc(r.temp) : '') + '" data-change="temp" autocomplete="off"><p id="temp-msg" class="err" role="alert"></p>';
    h += '<h3 class="sub-title"><label for="note">備註</label></h3><textarea id="note" rows="3" maxlength="2000" data-input="note">' + esc(r.note || '') + '</textarea>';
    h += '<button type="button" class="btn wide" data-act="sheet-close">完成</button>';
    return h;
  };

  /* ---------- 給醫生看的摘要 ---------- */

  function shortMD(s) { return +s.slice(5, 7) + '/' + (+s.slice(8, 10)); }
  function shortYMD(s) { return s.slice(0, 4) + '/' + shortMD(s); }

  App.prototype.summaryData = function () {
    var S = this.S, today = this.today(), rg = this.statsRange();
    return { rg: rg, st: computeStats(S.data.periods, S.data.days, rg.from, rg.to, today), alerts: computeAlerts(S.data.periods, S.data.days, today), today: today };
  };

  App.prototype.vSummary = function () {
    var d = this.summaryData(), st = d.st;
    var h = '<div class="backdrop" aria-hidden="true"></div><div class="sheet full summary-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">' +
      '<div class="sheet-head no-print"><h2 id="sheet-title" tabindex="-1" data-focus>給醫生看的摘要</h2><button type="button" class="icon-btn" data-act="sheet-close" aria-label="關閉">✕</button></div>' +
      '<div class="sheet-body"><div class="row no-print"><button type="button" class="btn small" data-act="summary-print">列印／存成 PDF</button>' +
      '<button type="button" class="btn small ghost" data-act="summary-image">存成圖片</button></div>';
    h += '<article class="summary" id="print-area"><h1>月經紀錄摘要</h1>' +
      '<p class="sm-meta">期間：' + esc(fmtYMD(st.from)) + '～' + esc(fmtYMD(st.to)) + '　產生日期：' + esc(fmtYMD(d.today)) + '</p>' +
      '<table class="sm-nums"><tbody>' +
      '<tr><th scope="row">平均週期</th><td>' + (st.avgCycle == null ? '—' : st.avgCycle + ' 天') + '</td><th scope="row">週期範圍</th><td>' + (st.minCycle == null ? '—' : st.minCycle + '～' + st.maxCycle + ' 天') + '</td></tr>' +
      '<tr><th scope="row">平均天數</th><td>' + (st.avgPeriod == null ? '—' : st.avgPeriod + ' 天') + '</td><th scope="row">紀錄次數</th><td>' + st.rows.length + ' 次</td></tr></tbody></table>';
    h += '<table class="sm-table"><thead><tr><th scope="col">開始</th><th scope="col">結束</th><th scope="col">天數</th><th scope="col">到下次</th><th scope="col">最痛</th><th scope="col">量多天數</th><th scope="col">止痛藥</th></tr></thead><tbody>';
    if (!st.rows.length) h += '<tr><td colspan="7">這段期間沒有紀錄</td></tr>';
    st.rows.forEach(function (r) {
      h += '<tr><td>' + esc(shortYMD(r.start)) + '</td><td>' + (r.end ? esc(shortMD(r.end)) : '還沒結束') + '</td><td>' + (r.periodLength || '—') + '</td><td>' + (r.cycleLength || '—') + '</td><td>' +
        (r.maxPain == null ? '—' : r.maxPain + '/5') + '</td><td>' + r.heavyDays + (r.heavyHourly ? '＊' : '') + '</td><td>' + r.painkillerDays + ' 天</td></tr>';
    });
    h += '</tbody></table>';
    if (st.rows.some(function (r) { return r.heavyHourly; })) h += '<p class="sm-foot">＊ 有記錄到量多到每小時要換一片。</p>';
    h += '<h2>常見症狀</h2><p>' + (st.symptoms.length ? st.symptoms.slice(0, 8).map(function (s) { return esc(s.name) + ' ' + s.count + ' 天'; }).join('、') : '沒有記錄') + '</p>';
    if (d.alerts.length) h += '<h2>值得注意</h2><ul>' + d.alerts.map(function (a) { return '<li>' + esc(a.title) + '</li>'; }).join('') + '</ul>';
    h += '<p class="sm-foot">由使用者自己記錄，供看診時參考。</p></article>';
    h += '<p class="muted small no-print">日期範圍跟「統計」頁選的一樣。</p></div></div>';
    return h;
  };

  App.prototype.saveSummaryImage = function () {
    var d = this.summaryData(), st = d.st, doc = this.doc, self = this;
    var lines = [];
    lines.push({ t: '月經紀錄摘要', s: 44, b: true });
    lines.push({ t: '期間：' + fmtYMD(st.from) + '～' + fmtYMD(st.to), s: 28 });
    lines.push({ t: '產生日期：' + fmtYMD(d.today), s: 28 });
    lines.push({ t: '', s: 16 });
    lines.push({ t: '平均週期 ' + (st.avgCycle == null ? '—' : st.avgCycle + ' 天') + '　週期範圍 ' + (st.minCycle == null ? '—' : st.minCycle + '～' + st.maxCycle + ' 天'), s: 30 });
    lines.push({ t: '平均天數 ' + (st.avgPeriod == null ? '—' : st.avgPeriod + ' 天') + '　紀錄次數 ' + st.rows.length + ' 次', s: 30 });
    lines.push({ t: '', s: 16 });
    lines.push({ c: ['開始', '結束', '天數', '到下次', '最痛', '量多天數', '止痛藥'], s: 26, b: true });
    st.rows.forEach(function (r) {
      lines.push({ c: [shortYMD(r.start), r.end ? shortMD(r.end) : '還沒結束', String(r.periodLength || '—'), String(r.cycleLength || '—'), r.maxPain == null ? '—' : r.maxPain + '/5', r.heavyDays + (r.heavyHourly ? '＊' : ''), r.painkillerDays + ' 天'], s: 26 });
    });
    lines.push({ t: '', s: 16 });
    lines.push({ t: '常見症狀：' + (st.symptoms.length ? st.symptoms.slice(0, 8).map(function (s) { return s.name + ' ' + s.count + ' 天'; }).join('、') : '沒有記錄'), s: 26, wrap: true });
    d.alerts.forEach(function (a) { lines.push({ t: '・' + a.title, s: 26 }); });
    if (st.rows.some(function (r) { return r.heavyHourly; })) lines.push({ t: '＊ 有記錄到量多到每小時要換一片。', s: 22 });
    lines.push({ t: '由使用者自己記錄，供看診時參考。', s: 22 });
    var W = 1080, pad = 60, canvas = doc.createElement('canvas');
    var ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return this.toast('這支手機不能存成圖片，可以改用「列印／存成 PDF」');
    var font = function (l) { return (l.b ? '600 ' : '400 ') + l.s + 'px -apple-system, "PingFang TC", "Noto Sans TC", sans-serif'; };
    var rows = [];
    lines.forEach(function (l) {
      ctx.font = font(l);
      if (l.c || !l.t) { rows.push(l); return; }
      var cur = '';
      Array.from(l.t).forEach(function (ch) {
        if (ctx.measureText(cur + ch).width > W - pad * 2) { rows.push({ t: cur, s: l.s, b: l.b }); cur = ch; } else cur += ch;
      });
      rows.push({ t: cur, s: l.s, b: l.b });
    });
    var H = pad * 2 + rows.reduce(function (a, l) { return a + l.s * 1.6; }, 0);
    canvas.width = W; canvas.height = Math.ceil(H);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, canvas.height);
    ctx.fillStyle = '#1f1f1f'; ctx.textBaseline = 'top';
    var y = pad;
    var colX = [0, 180, 325, 420, 545, 650, 800];
    rows.forEach(function (l) {
      ctx.font = font(l);
      if (l.c) l.c.forEach(function (t, i) { ctx.fillText(t, pad + colX[i], y); });
      else if (l.t) ctx.fillText(l.t, pad, y);
      y += l.s * 1.6;
    });
    canvas.toBlob(function (blob) {
      if (!blob) return self.toast('圖片產生失敗，可以改用「列印／存成 PDF」');
      self.saveFile(blob, 'summary-' + d.today + '.png').then(function (how) { if (how !== 'cancel') self.toast('圖片已產生'); });
    }, 'image/png');
  };

  /* ===================== 啟動 ===================== */

  function registerSW(win) {
    var nav = win.navigator;
    if (!nav || !nav.serviceWorker || win.location.protocol === 'file:') return;
    var hadController = !!nav.serviceWorker.controller, reloaded = false;
    // 有新版裝好時，自動換成新版（資料在 IndexedDB，不受影響）
    nav.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController || reloaded) return;
      reloaded = true;
      var app = win.__xrzApp;
      if (!app || !app.S.sheet) { win.location.reload(); return; }
      // 正在填東西：等切出去再換，填到一半的不會不見
      win.document.addEventListener('visibilitychange', function () { if (win.document.visibilityState === 'hidden') app.flushNote().then(function () { win.location.reload(); }); });
    });
    nav.serviceWorker.register('./sw.js', { scope: './' }).then(function (reg) {
      win.document.addEventListener('visibilitychange', function () {
        if (reg && win.document.visibilityState === 'visible') reg.update().catch(function () { /* 沒網路就算了 */ });
      });
    }).catch(function () { /* 不支援就照常用 */ });
  }

  Core.App = App;
  Core.registerSW = registerSW;

  if (typeof module === 'object' && module.exports) module.exports = Core;
  else root.XiaoRiZi = Core;

  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('app') && !root.__XRZ_NO_BOOT__) {
    var app = new App(document);
    root.__xrzApp = app;
    app.start();
    registerSW(root);
  }
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
