/* =========================================================================
 * 兒童睡眠問卷 (PSQ) 線上版 — 主程式
 * 純前端：所有資料只存在本頁記憶體中，不寫入 localStorage / cookie，
 * 不傳送到任何伺服器。重新整理或關閉網頁後資料即消失。
 * ========================================================================= */
(function () {
  'use strict';

  var ANS_LABEL = { Y: '是', N: '否', U: '不知道' };
  var SEX_LABEL = { M: '男', F: '女' };
  var BMI_LABEL = { under: '過輕', normal: '正常', over: '過重', obese: '肥胖' };
  var STEPS = ['intro', 'info', 'quiz', 'result'];
  var N_Q = QUESTIONS.length;

  var state = { step: 'intro', info: null, answers: {}, model: null, counted: false };

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(d) { return d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()); }
  function round1(x) { return Math.round(x * 10) / 10; }

  /* =======================================================================
   * 純計算函式（無 DOM，可單獨測試）
   * ===================================================================== */

  // 以「年月」計算月齡（無出生日，故誤差最多 1 個月）
  function calcAgeMonths(by, bm, now) {
    return (now.getFullYear() * 12 + now.getMonth() + 1) - (by * 12 + bm);
  }

  function ageText(m) {
    var y = Math.floor(m / 12), r = m % 12;
    return y + ' 歲' + (r ? ' ' + r + ' 個月' : '');
  }

  function calcBmi(hCm, wKg) {
    var h = hCm / 100;
    return round1(wKg / (h * h));
  }

  // 依性別、月齡查國健署表：取「不超過該年齡的最後一列」（不內插）；18 歲沿用 17.5 列
  function bmiRef(sex, ageMonths) {
    var t = BMI_TABLE[sex], row = t[0], i;
    for (i = 0; i < t.length; i++) {
      if (Math.round(t[i].age * 12) <= ageMonths) row = t[i];
      else break;
    }
    return { age: row.age, under: row.under, over: row.over, obese: row.obese };
  }

  function bmiClass(bmi, ref) {
    if (bmi < ref.under) return 'under';
    if (bmi >= ref.obese) return 'obese';
    if (bmi >= ref.over) return 'over';
    return 'normal';
  }

  // PSQ 計分：是 ÷ (22 − 不知道)；「不知道」不設上限，僅全部不知道（分母為 0）時無法計分
  function scorePsq(answers) {
    var c = { Y: 0, N: 0, U: 0 }, i, s = {};
    for (i = 0; i < N_Q; i++) if (answers[i]) c[answers[i]]++;
    s.Y = c.Y; s.N = c.N; s.U = c.U;
    s.denom = N_Q - c.U;
    if (s.denom <= 0) {
      s.status = 'na'; s.value = null;
    } else {
      s.value = c.Y / s.denom;
      s.status = s.value >= CONFIG.POSITIVE_CUTOFF ? 'pos' : 'neg';
    }
    return s;
  }

  /* =======================================================================
   * 報告資料模型
   * ===================================================================== */
  function buildModel() {
    var info = state.info, now = new Date();
    var sc = scorePsq(state.answers);
    var ref = bmiRef(info.sex, info.ageMonths);
    var bmi = calcBmi(info.height, info.weight);
    var cls = bmiClass(bmi, ref);
    var heavy = cls === 'over' || cls === 'obese';

    var domains = DOMAINS.map(function (d) {
      var yes = 0, total = 0;
      QUESTIONS.forEach(function (q, i) {
        if (q.domain === d.key) { total++; if (state.answers[i] === 'Y') yes++; }
      });
      return { key: d.key, name: d.name, yes: yes, total: total };
    });

    // 就醫警示：PSQ 陽性 或 BMI 過重／肥胖，統一以同一段文字＋原因列表呈現
    var reasons = [];
    if (sc.status === 'pos') {
      reasons.push('PSQ 結果為陽性（得分 ' + sc.value.toFixed(2) + '，陽性門檻 ≥ ' + CONFIG.POSITIVE_CUTOFF + '）');
    }
    if (heavy) {
      reasons.push('BMI ' + bmi.toFixed(1) + '，屬於「' + BMI_LABEL[cls] + '」（同年齡' + BMI_LABEL[cls] + '標準 ≥ ' +
        (cls === 'obese' ? ref.obese : ref.over).toFixed(1) + '）');
    }
    var alert = reasons.length ? { title: REFERRAL_TEXT, reasons: reasons } : null;

    var advice = [];
    if (sc.status === 'neg' && !heavy) {
      advice.push({ strong: false, text: 'PSQ 結果為陰性。但陰性不代表沒有睡眠呼吸中止症，若您對孩子的睡眠狀況仍有擔憂，請就醫評估。' });
    } else if (sc.status === 'na') {
      advice.push({ strong: true, text: ALL_UNKNOWN_MESSAGE.join('\n') });
    }
    if (cls === 'under') advice.push({ strong: false, text: '孩子的 BMI 低於同年齡建議範圍（過輕），就診時可一併與醫師討論生長狀況。' });
    advice.push({ strong: false, text: SPECIAL_CONDITION_NOTE });

    var n = 0;
    var rows = [];
    DOMAINS.forEach(function (d) {
      rows.push({ group: d.name });
      QUESTIONS.forEach(function (q, i) {
        if (q.domain !== d.key) return;
        n++;
        rows.push({ n: n, psq: q.psq, text: q.text, a: state.answers[i] });
      });
    });

    return {
      date: fmtDate(now),
      dateCompact: now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate()),
      sex: info.sex,
      sexLabel: SEX_LABEL[info.sex],
      ageText: ageText(info.ageMonths),
      ageYears: info.ageMonths / 12,
      birthText: info.by + ' 年 ' + info.bm + ' 月',
      height: info.height.toFixed(1),
      weight: info.weight.toFixed(1),
      bmi: bmi.toFixed(1),
      bmiCls: cls,
      bmiLabel: BMI_LABEL[cls],
      ref: ref,
      score: sc,
      scoreText: sc.value === null ? '—' : sc.value.toFixed(2),
      verdict: { pos: '陽性', neg: '陰性', na: '無法計分' }[sc.status],
      domains: domains,
      rows: rows,
      alert: alert,
      advice: advice,
      heavy: heavy
    };
  }

  function bmiRefText(m) {
    return '依國健署建議值（' + m.sexLabel + '，對照 ' + m.ref.age.toFixed(1) + ' 歲）：正常範圍 ' + m.ref.under.toFixed(1) + '～' +
      m.ref.over.toFixed(1) + '，過重 ≥ ' + m.ref.over.toFixed(1) + '，肥胖 ≥ ' + m.ref.obese.toFixed(1);
  }

  var NA_TEXT = '22 題皆回答「不知道」，無法計算得分';

  function formulaText(sc) {
    return '「是」' + sc.Y + ' 題 ÷（22 − 「不知道」' + sc.U + ' 題）= ' + sc.Y + ' ÷ ' + sc.denom;
  }

  /* =======================================================================
   * 報告：HTML（畫面與列印 PDF 共用）
   * ===================================================================== */
  function renderReport(m) {
    var sc = m.score, h = [];
    h.push('<header class="rp-head"><h2>兒童睡眠問卷 (PSQ) 評估結果</h2>' +
      '<div class="rp-date">作答日期：' + m.date + '</div></header>');

    // 就醫警示放在報告最上方，讓家長第一眼就看到
    if (m.alert) {
      h.push('<section class="rp-alert" role="alert"><div class="rp-alert-title"><span class="rp-alert-ico" aria-hidden="true">!</span>' +
        esc(m.alert.title) + '</div><ul>' +
        m.alert.reasons.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul></section>');
    }

    h.push('<section class="rp-sec"><h3>基本資料</h3><dl class="rp-info">' +
      kv('性別', m.sexLabel) + kv('年齡', m.ageText) + kv('出生年月', m.birthText) +
      kv('身高', m.height + ' 公分') + kv('體重', m.weight + ' 公斤') +
      kv('BMI', m.bmi + '（' + m.bmiLabel + '）', m.heavy ? 'flag' : '') +
      '</dl><p class="muted" style="margin:6px 0 0;font-size:.82rem">' + esc(bmiRefText(m)) + '</p></section>');

    h.push('<section class="rp-sec"><h3>PSQ 得分</h3><div class="rp-score ' + sc.status + '">' +
      '<div class="big">' + m.scoreText + '</div><div><div class="verdict">' + m.verdict +
      (sc.status === 'na' ? '' : '<span style="font-weight:400;font-size:.85rem">（陽性門檻 ≥ ' + CONFIG.POSITIVE_CUTOFF + '）</span>') +
      '</div><div class="formula">' + esc(sc.status === 'na' ? NA_TEXT : formulaText(sc)) + '</div></div></div>' +
      '<ul class="rp-advice">' + m.advice.map(function (a) {
        return '<li class="' + (a.strong ? 'strong' : 'plain') + '">' +
          a.text.split('\n').map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</li>';
      }).join('') + '</ul></section>');

    h.push('<section class="rp-sec"><h3>各面向回答「是」的題數</h3><div class="rp-domains">' +
      m.domains.map(function (d) {
        return '<div><b>' + d.yes + ' / ' + d.total + '</b><span>' + esc(d.name) + '</span></div>';
      }).join('') + '</div></section>');

    h.push('<section class="rp-sec answers"><h3>作答紀錄</h3><table class="rp-table"><thead><tr>' +
      '<th class="c">題</th><th>題目</th><th class="c">回答</th></tr></thead><tbody>' +
      m.rows.map(function (r) {
        if (r.group) return '<tr class="grp"><td colspan="3">' + esc(r.group) + '</td></tr>';
        return '<tr><td class="c">' + r.n + '</td><td>' + esc(r.text) +
          ' <span class="rp-psqno">PSQ#' + r.psq + '</span></td><td class="c"><span class="ans ' + r.a + '">' +
          ANS_LABEL[r.a] + '</span></td></tr>';
      }).join('') + '</tbody></table></section>');

    h.push('<footer class="rp-foot"><b>注意事項</b><ol>' +
      DISCLAIMERS.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') +
      '</ol>問卷來源：Chervin RD et al. (2000) Sleep Med 1:21–32；中文版 CPSQ：王志寰、楊建銘、黃玉書 (2012) 臺灣精神醫學 26(3):177–186。' +
      'BMI 判讀：衛生福利部國民健康署兒童及青少年生長身體質量指數建議值。</footer>');

    return h.join('');

    function kv(k, v, cls) { return '<div><dt>' + esc(k) + '</dt><dd' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(v) + '</dd></div>'; }
  }

  /* =======================================================================
   * 報告：圖片（以 Canvas 繪製，不依賴外部函式庫）
   * ===================================================================== */
  var FONT = '"PingFang TC","Noto Sans TC","Microsoft JhengHei","Heiti TC",-apple-system,sans-serif';
  var COL = {
    primary: '#2f5d8a', primaryD: '#234868', primaryL: '#e8f0f8', text: '#1f2933', muted: '#5b6875',
    line: '#d9e0e7', bg: '#f4f6f9', pos: '#b42318', posL: '#fdecea', neg: '#1f7a4d', negL: '#e7f6ee',
    unk: '#5b6875', unkL: '#eef1f4', warnL: '#fff7e0', warnT: '#6b4a00', alert: '#c62828',
    Y: '#c2410c', YL: '#fff1e8', N: '#2f6f4e', NL: '#e9f6ef', U: '#5b6875', UL: '#eef1f4'
  };

  function renderImage(m) {
    var W = 760, S = 2;
    var scratch = document.createElement('canvas');
    var H = paintReport(scratch.getContext('2d'), m, W);
    var c = document.createElement('canvas');
    c.width = W * S; c.height = Math.ceil(H * S);
    var ctx = c.getContext('2d');
    ctx.scale(S, S);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    paintReport(ctx, m, W);
    return c;
  }

  function paintReport(ctx, m, W) {
    var P = 36, CW = W - P * 2, y = P, sc = m.score;
    ctx.textBaseline = 'top';

    function font(sz, wt) { ctx.font = (wt || 400) + ' ' + sz + 'px ' + FONT; }
    function txt(s, x, yy, sz, color, wt, align) {
      font(sz, wt); ctx.fillStyle = color || COL.text; ctx.textAlign = align || 'left'; ctx.fillText(s, x, yy);
    }
    function wrap(s, maxW, sz, wt) {
      font(sz, wt);
      var lines = [], cur = '', i, ch;
      for (i = 0; i < s.length; i++) {
        ch = s[i];
        if (ctx.measureText(cur + ch).width > maxW && cur) {
          // 避免標點出現在行首
          if (/[，。、；：？！）」』%]/.test(ch)) { cur += ch; continue; }
          lines.push(cur); cur = ch;
        } else cur += ch;
      }
      if (cur) lines.push(cur);
      return lines;
    }
    function para(s, x, yy, maxW, sz, lh, color, wt) {
      var ls = wrap(s, maxW, sz, wt);
      ls.forEach(function (l, i) { txt(l, x, yy + i * lh, sz, color, wt); });
      return yy + ls.length * lh;
    }
    function rect(x, yy, w, h, r, fill, stroke) {
      ctx.beginPath();
      ctx.moveTo(x + r, yy); ctx.arcTo(x + w, yy, x + w, yy + h, r); ctx.arcTo(x + w, yy + h, x, yy + h, r);
      ctx.arcTo(x, yy + h, x, yy, r); ctx.arcTo(x, yy, x + w, yy, r); ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
    }
    function hline(yy, color, w) { ctx.fillStyle = color; ctx.fillRect(P, yy, CW, w || 1); }
    function sec(title) {
      ctx.fillStyle = COL.primary; ctx.fillRect(P, y + 2, 4, 18);
      txt(title, P + 12, y, 17, COL.primaryD, 700);
      y += 30;
    }

    // 標題
    txt('兒童睡眠問卷 (PSQ) 評估結果', P, y, 26, COL.primaryD, 700); y += 38;
    txt('作答日期：' + m.date, P, y, 15, COL.muted); y += 26;
    hline(y, COL.primary, 2); y += 18;

    // 就醫警示（紅底白字，置於最上方）
    if (m.alert) {
      var rl = [];
      m.alert.reasons.forEach(function (r) { wrap(r, CW - 72, 15, 600).forEach(function (l, li) { rl.push({ t: l, first: li === 0 }); }); });
      var tl = wrap(m.alert.title, CW - 72, 21, 800);
      var ah = 18 + tl.length * 30 + 6 + rl.length * 22 + 16;
      rect(P, y, CW, ah, 10, COL.alert);
      ctx.beginPath(); ctx.arc(P + 32, y + 18 + 14, 14, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      txt('!', P + 32, y + 18 + 2, 22, COL.alert, 800, 'center');
      tl.forEach(function (l, i) { txt(l, P + 58, y + 18 + 1 + i * 30, 21, '#fff', 800); });
      var ry = y + 18 + tl.length * 30 + 6;
      rl.forEach(function (l) {
        if (l.first) { ctx.beginPath(); ctx.arc(P + 64, ry + 10, 3, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); }
        txt(l.t, P + 74, ry, 15, '#fff', 600); ry += 22;
      });
      y += ah + 18;
    }

    // 基本資料
    sec('基本資料');
    var kv = [['性別', m.sexLabel], ['年齡', m.ageText], ['出生年月', m.birthText],
      ['身高', m.height + ' 公分'], ['體重', m.weight + ' 公斤'], ['BMI', m.bmi + '（' + m.bmiLabel + '）']];
    var colW = (CW - 24) / 2;
    kv.forEach(function (p, i) {
      var x = P + (i % 2) * (colW + 24), yy = y + Math.floor(i / 2) * 30;
      txt(p[0], x, yy + 4, 15, COL.muted);
      txt(p[1], x + colW, yy + 4, 15, (p[0] === 'BMI' && m.heavy) ? COL.alert : COL.text, 700, 'right');
      ctx.fillStyle = COL.line; ctx.fillRect(x, yy + 27, colW, 1);
    });
    y += 3 * 30 + 8;
    y = para(bmiRefText(m), P, y, CW, 13, 19, COL.muted) + 16;

    // 得分
    sec('PSQ 得分');
    var boxC = { pos: [COL.posL, COL.pos], neg: [COL.negL, COL.neg], na: [COL.unkL, COL.unk] }[sc.status];
    rect(P, y, CW, 86, 10, boxC[0]);
    txt(m.scoreText, P + 22, y + 20, 44, boxC[1], 800);
    font(44, 800);
    var sx = P + 22 + Math.max(ctx.measureText(m.scoreText).width, 60) + 24;
    txt(m.verdict, sx, y + 18, 22, boxC[1], 800);
    if (sc.status !== 'na') {
      font(22, 800);
      txt('（陽性門檻 ≥ ' + CONFIG.POSITIVE_CUTOFF + '）', sx + ctx.measureText(m.verdict).width + 6, y + 24, 14, COL.text);
    }
    txt(sc.status === 'na' ? NA_TEXT : formulaText(sc), sx, y + 52, 14, COL.muted);
    y += 86 + 10;

    // 建議
    m.advice.forEach(function (a) {
      var wt = a.strong ? 700 : 400, PG = 8, ls = [];
      a.text.split('\n').forEach(function (p, pi) {
        wrap(p, CW - 24, 15, wt).forEach(function (l, li) { ls.push({ t: l, gap: pi > 0 && li === 0 }); });
      });
      var h = 14, yy;
      ls.forEach(function (l) { h += 22 + (l.gap ? PG : 0); });
      rect(P, y, CW, h, 8, a.strong ? COL.warnL : COL.bg);
      yy = y + 8;
      ls.forEach(function (l) { if (l.gap) yy += PG; txt(l.t, P + 12, yy, 15, a.strong ? COL.warnT : COL.text, wt); yy += 22; });
      y += h + 6;
    });
    y += 12;

    // 各面向
    sec('各面向回答「是」的題數');
    var n = m.domains.length, gap = 8, bw = (CW - gap * (n - 1)) / n;
    m.domains.forEach(function (d, i) {
      var x = P + i * (bw + gap);
      rect(x, y, bw, 58, 8, COL.bg);
      txt(d.yes + ' / ' + d.total, x + bw / 2, y + 8, 19, COL.text, 700, 'center');
      txt(d.name, x + bw / 2, y + 34, 13, COL.muted, 400, 'center');
    });
    y += 58 + 20;

    // 作答紀錄
    sec('作答紀錄');
    var c1 = 40, c3 = 86, c2 = CW - c1 - c3;
    rect(P, y, CW, 30, 0, COL.bg);
    txt('題', P + c1 / 2, y + 7, 14, COL.text, 700, 'center');
    txt('題目', P + c1 + 6, y + 7, 14, COL.text, 700);
    txt('回答', P + c1 + c2 + c3 / 2, y + 7, 14, COL.text, 700, 'center');
    y += 30; hline(y, COL.line);
    m.rows.forEach(function (r) {
      if (r.group) {
        rect(P, y, CW, 26, 0, COL.primaryL);
        txt(r.group, P + 8, y + 5, 14, COL.primaryD, 700);
        y += 26; return;
      }
      var ls = wrap(r.text, c2 - 12, 14.5);
      var h = Math.max(ls.length * 21 + 12, 34);
      txt(String(r.n), P + c1 / 2, y + 7, 14.5, COL.text, 400, 'center');
      ls.forEach(function (l, i) { txt(l, P + c1 + 6, y + 7 + i * 21, 14.5, COL.text); });
      var bx = P + c1 + c2 + 8, bwid = c3 - 16;
      rect(bx, y + (h - 24) / 2, bwid, 24, 6, COL[r.a + 'L']);
      txt(ANS_LABEL[r.a], bx + bwid / 2, y + (h - 24) / 2 + 4, 14, COL[r.a], 700, 'center');
      y += h; hline(y, COL.line);
    });
    y += 20;

    // 注意事項
    hline(y, COL.line); y += 12;
    txt('注意事項', P, y, 13, COL.muted, 700); y += 22;
    DISCLAIMERS.forEach(function (d, i) {
      txt((i + 1) + '.', P, y, 12.5, COL.muted);
      y = para(d, P + 18, y, CW - 18, 12.5, 18, COL.muted) + 3;
    });
    y += 6;
    y = para('問卷來源：Chervin RD et al. (2000) Sleep Med 1:21–32；中文版 CPSQ：王志寰、楊建銘、黃玉書 (2012) 臺灣精神醫學 26(3):177–186。BMI 判讀：衛生福利部國民健康署兒童及青少年生長身體質量指數建議值。',
      P, y, CW, 12, 17, COL.muted);
    return y + P;
  }

  /* =======================================================================
   * 畫面：初始化與步驟切換
   * ===================================================================== */
  function go(step, opts) {
    opts = opts || {};
    if (step === 'quiz' && !state.info) step = 'info';
    if (step === 'result' && !state.model) step = state.info ? 'quiz' : 'info';
    if (step === 'info' && !$('#agree').checked) step = 'intro';
    state.step = step;
    STEPS.forEach(function (s, i) {
      $('#step-' + s).hidden = s !== step;
      var li = $('.steps li[data-step="' + s + '"]');
      li.classList.toggle('active', s === step);
      li.classList.toggle('done', i < STEPS.indexOf(step));
    });
    if (!opts.fromHistory) {
      try { history[opts.replace ? 'replaceState' : 'pushState']({ step: step }, ''); } catch (e) { /* file:// 等環境 */ }
    }
    window.scrollTo(0, 0);
  }

  function initIntro() {
    $('#disclaimer-list').innerHTML = DISCLAIMERS.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('');
    $('#agree').addEventListener('change', function () { $('#btn-start').disabled = !this.checked; });
    $('#btn-start').addEventListener('click', function () { go('info'); });
  }

  function initInfo() {
    var now = new Date(), ys = $('#birth-year'), ms = $('#birth-month'), y, html;
    // 列出今年往前 25 年，家長都能選到孩子的出生年；整年都不在適用範圍者加註
    html = '<option value="">請選擇</option>';
    for (y = now.getFullYear(); y >= now.getFullYear() - 25; y--) {
      var aMin = calcAgeMonths(y, 12, now), aMax = calcAgeMonths(y, 1, now);
      var anyOk = aMax >= CONFIG.MIN_AGE_MONTHS && aMin <= CONFIG.MAX_AGE_MONTHS;
      html += '<option value="' + y + '">' + y + (anyOk ? '' : ' ✕') + '</option>';
    }
    ys.innerHTML = html;
    html = '<option value="">請選擇</option>';
    for (y = 1; y <= 12; y++) html += '<option value="' + y + '">' + y + '</option>';
    ms.innerHTML = html;
    $('#age-range-note').innerHTML = esc(rangeNote(now));

    var form = $('#info-form');
    form.addEventListener('input', updateInfoHints);
    form.addEventListener('change', updateInfoHints);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var r = readInfo(), err = $('#info-error');
      if (r.errors.length) {
        err.innerHTML = r.errors.map(esc).join('<br>');
        err.hidden = false;
        err.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      err.hidden = true;
      state.info = r;
      state.model = null;
      go('quiz');
    });
  }

  // 適用範圍說明：2 歲 0 個月 ~ 18 歲 11 個月 → 對應的出生年月
  function ymFromMonths(total) { return { y: Math.floor((total - 1) / 12), m: ((total - 1) % 12) + 1 }; }
  function rangeNote(now) {
    var cur = now.getFullYear() * 12 + now.getMonth() + 1;
    var latest = ymFromMonths(cur - CONFIG.MIN_AGE_MONTHS), earliest = ymFromMonths(cur - CONFIG.MAX_AGE_MONTHS);
    return '適用年齡：2 歲至 18 歲（出生於 ' + earliest.y + ' 年 ' + earliest.m + ' 月 ～ ' + latest.y + ' 年 ' + latest.m + ' 月）。標示 ✕ 的年份不在適用範圍內。';
  }

  function readInfo() {
    var sexEl = $('input[name=sex]:checked');
    var r = {
      sex: sexEl ? sexEl.value : '',
      by: parseInt($('#birth-year').value, 10),
      bm: parseInt($('#birth-month').value, 10),
      height: parseFloat($('#height').value),
      weight: parseFloat($('#weight').value),
      errors: []
    };
    if (!r.sex) r.errors.push('請選擇性別。');
    if (!r.by || !r.bm) {
      r.errors.push('請選擇出生年月。');
    } else {
      r.ageMonths = calcAgeMonths(r.by, r.bm, new Date());
      if (r.ageMonths < 0) r.errors.push('出生年月不可晚於本月。');
      else if (r.ageMonths < CONFIG.MIN_AGE_MONTHS || r.ageMonths > CONFIG.MAX_AGE_MONTHS)
        r.errors.push('本問卷僅適用於 2 歲至 18 歲的孩童與青少年，您的孩子目前 ' + ageText(r.ageMonths) + '，不在適用範圍內。');
    }
    var H = CONFIG.HEIGHT_RANGE, Wt = CONFIG.WEIGHT_RANGE;
    if (isNaN(r.height)) r.errors.push('請輸入身高。');
    else if (r.height < H[0] || r.height > H[1]) r.errors.push('身高請輸入 ' + H[0] + '～' + H[1] + ' 公分之間的數值。');
    if (isNaN(r.weight)) r.errors.push('請輸入體重。');
    else if (r.weight < Wt[0] || r.weight > Wt[1]) r.errors.push('體重請輸入 ' + Wt[0] + '～' + Wt[1] + ' 公斤之間的數值。');
    if (!r.errors.length) {
      var b = calcBmi(r.height, r.weight);
      if (b < 8 || b > 60) r.errors.push('計算出的 BMI 為 ' + b.toFixed(1) + '，請確認身高與體重是否輸入正確。');
    }
    return r;
  }

  function updateInfoHints() {
    var r = readInfo(), ad = $('#age-display'), bd = $('#bmi-display'), ok;
    ad.classList.remove('bad');
    if (r.ageMonths === undefined) ad.textContent = '';
    else if (r.ageMonths < 0) { ad.textContent = '出生年月不可晚於本月'; ad.classList.add('bad'); }
    else {
      ok = r.ageMonths >= CONFIG.MIN_AGE_MONTHS && r.ageMonths <= CONFIG.MAX_AGE_MONTHS;
      ad.textContent = '年齡：' + ageText(r.ageMonths) + (ok ? '' : '（不在 2～18 歲適用範圍內）');
      if (!ok) ad.classList.add('bad');
    }
    bd.textContent = '';
    if (r.height > 0 && r.weight > 0) {
      var b = calcBmi(r.height, r.weight);
      var t = 'BMI：' + b.toFixed(1);
      if (r.sex && ok) t += '（' + BMI_LABEL[bmiClass(b, bmiRef(r.sex, r.ageMonths))] + '）';
      bd.textContent = t;
    }
  }

  function initQuiz() {
    var n = 0, html = [];
    DOMAINS.forEach(function (d) {
      html.push('<div class="domain"><div class="domain-head"><h3>' + esc(d.name) + '</h3><span class="en">' + esc(d.en) + '</span></div>');
      if (d.hint) html.push('<p class="muted domain-hint">' + esc(d.hint) + '</p>');
      QUESTIONS.forEach(function (q, i) {
        if (q.domain !== d.key) return;
        n++;
        html.push('<div class="q" id="q-' + i + '" data-i="' + i + '">' +
          '<p class="q-text" id="qt-' + i + '"><span class="q-num">' + n + '</span><span>' + esc(q.text) + '</span></p>' +
          '<div class="opts" role="radiogroup" aria-labelledby="qt-' + i + '">' +
          ['Y', 'N', 'U'].map(function (v) {
            return '<label><input type="radio" name="q' + i + '" value="' + v + '"><span>' + ANS_LABEL[v] + '</span></label>';
          }).join('') + '</div></div>');
      });
      html.push('</div>');
    });
    $('#quiz-body').innerHTML = html.join('');

    $('#quiz-body').addEventListener('change', function (e) {
      if (e.target.type !== 'radio') return;
      var box = e.target.closest('.q'), i = +box.getAttribute('data-i'), first = !state.answers[i];
      state.answers[i] = e.target.value;
      state.model = null;
      box.classList.add('answered');
      box.classList.remove('missing');
      updateProgress();
      if (first) setTimeout(function () { scrollToNext(i); }, 180);
    });

    $('#quiz-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var missing = [];
      for (var i = 0; i < N_Q; i++) if (!state.answers[i]) missing.push(i);
      var err = $('#quiz-error');
      if (missing.length) {
        missing.forEach(function (i) { $('#q-' + i).classList.add('missing'); });
        err.textContent = '尚有 ' + missing.length + ' 題未作答（以紅框標示），請完成後再查看結果。';
        err.hidden = false;
        $('#q-' + missing[0]).scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      err.hidden = true;
      showResult();
    });
  }

  function orderedIndexes() {
    return $$('#quiz-body .q').map(function (el) { return +el.getAttribute('data-i'); });
  }

  function scrollToNext(i) {
    var order = orderedIndexes(), pos = order.indexOf(i), k, j;
    for (k = 1; k < order.length; k++) {
      j = order[(pos + k) % order.length];
      if (!state.answers[j]) {
        var el = $('#q-' + j), rect = el.getBoundingClientRect();
        // 只在下一題不在畫面中段時才捲動，避免畫面跳動
        if (rect.top < 80 || rect.bottom > window.innerHeight - 40) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
    }
  }

  function updateProgress() {
    var c = Object.keys(state.answers).length;
    $('#progress-fill').style.width = (c / N_Q * 100) + '%';
    $('#progress-text').textContent = c + ' / ' + N_Q;
  }

  function showResult() {
    state.model = buildModel();
    $('#report').innerHTML = renderReport(state.model);
    if (!state.counted) { track('quiz-complete'); state.counted = true; }
    go('result');
  }

  /* =======================================================================
   * 匯出：PDF / 圖片
   * ===================================================================== */
  function initResult() {
    $('#btn-pdf').addEventListener('click', function () {
      if (isInApp() || typeof window.print !== 'function') {
        openModal('儲存 PDF', '<p>目前的瀏覽器（App 內建瀏覽器）可能不支援列印或另存 PDF。</p>' +
          '<p>請改用 Safari 或 Chrome 開啟本網站，或使用「儲存圖片」、直接截圖此畫面。</p>');
        return;
      }
      track('export-pdf');
      var t = document.title;
      document.title = 'PSQ評估結果_' + state.model.dateCompact;
      window.addEventListener('afterprint', function restore() {
        document.title = t; window.removeEventListener('afterprint', restore);
      });
      window.print();
      setTimeout(function () { document.title = t; }, 3000);
    });

    $('#btn-image').addEventListener('click', function () {
      var canvas;
      try { canvas = renderImage(state.model); } catch (e) { toast('無法產生圖片，請改用截圖。'); return; }
      track('export-image');
      var fname = 'PSQ評估結果_' + state.model.dateCompact + '.png';
      canvas.toBlob(function (blob) {
        if (!blob) { toast('無法產生圖片，請改用截圖。'); return; }
        var url = URL.createObjectURL(blob);
        var file = null;
        try { file = new File([blob], fname, { type: 'image/png' }); } catch (e) { /* 舊版瀏覽器 */ }
        var canShare = file && navigator.canShare && navigator.canShare({ files: [file] });
        openModal('儲存圖片',
          '<p class="muted">手機：長按圖片即可儲存到相簿。電腦：按下方「下載圖片」。</p>' +
          '<img src="' + url + '" alt="PSQ 評估結果圖片">' +
          '<div class="actions">' +
          (canShare ? '<button type="button" class="btn primary" id="btn-share">分享／儲存</button>' : '') +
          '<a class="btn' + (canShare ? '' : ' primary') + '" href="' + url + '" download="' + fname + '" style="text-align:center;text-decoration:none">下載圖片</a>' +
          '</div>', function () { URL.revokeObjectURL(url); });
        if (canShare) {
          $('#btn-share').addEventListener('click', function () {
            navigator.share({ files: [file], title: 'PSQ 評估結果' }).catch(function () { /* 使用者取消 */ });
          });
        }
      }, 'image/png');
    });

    $('#btn-restart').addEventListener('click', function () {
      if (!confirm('確定要清除所有資料並重新填寫嗎？')) return;
      $('#info-form').reset();
      $('#quiz-form').reset();
      $$('#quiz-body .q').forEach(function (el) { el.classList.remove('answered', 'missing'); });
      $('#agree').checked = false;
      $('#btn-start').disabled = true;
      $('#age-display').textContent = '';
      $('#bmi-display').textContent = '';
      $('#report').innerHTML = '';
      state.info = null; state.answers = {}; state.model = null; state.counted = false;
      updateProgress();
      go('intro');
    });
  }

  /* ---------- modal / toast ---------- */
  var modalCleanup = null;
  function openModal(title, html, onClose) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = html;
    $('#modal').hidden = false;
    modalCleanup = onClose || null;
  }
  function closeModal() {
    $('#modal').hidden = true;
    $('#modal-body').innerHTML = '';
    if (modalCleanup) { modalCleanup(); modalCleanup = null; }
  }
  var toastTimer;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2200);
  }

  /* ---------- App 內建瀏覽器偵測 ---------- */
  function isInApp() {
    return /\bLine\/|FBAN|FBAV|FB_IAB|Instagram|MicroMessenger/i.test(navigator.userAgent);
  }
  function initInAppBanner() {
    if (!isInApp()) return;
    var link = $('#inapp-link');
    if (/\bLine\//i.test(navigator.userAgent)) {
      // LINE 支援 openExternalBrowser=1 參數，直接以外部瀏覽器開啟
      link.href = location.href.split('#')[0] + (location.search ? '&' : '?') + 'openExternalBrowser=1';
    } else {
      link.replaceWith(document.createTextNode('請點右上角「…」選單，選擇「以瀏覽器開啟」。'));
    }
    $('#inapp-banner').hidden = false;
  }

  /* ---------- 使用統計（僅事件名稱，不含任何作答或個人資料） ---------- */
  function initAnalytics() {
    if (ANALYTICS.provider === 'goatcounter' && ANALYTICS.code) {
      var s = document.createElement('script');
      s.async = true;
      s.src = 'https://gc.zgo.at/count.js';
      s.setAttribute('data-goatcounter', 'https://' + ANALYTICS.code + '.goatcounter.com/count');
      document.head.appendChild(s);
    }
  }
  function track(name) {
    try {
      if (ANALYTICS.provider === 'goatcounter' && window.goatcounter && window.goatcounter.count) {
        window.goatcounter.count({ path: name, title: name, event: true });
      }
    } catch (e) { /* 統計失敗不影響使用 */ }
  }

  /* ---------- 啟動 ---------- */
  function init() {
    initIntro();
    initInfo();
    initQuiz();
    initResult();
    initInAppBanner();
    initAnalytics();
    $('#app-version').textContent = 'v' + CONFIG.VERSION;

    $$('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-go')); });
    });
    $('.modal-close').addEventListener('click', closeModal);
    $('#modal').addEventListener('click', function (e) { if (e.target === this) closeModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

    // 手機「返回」鍵回到上一步，而非離開網站
    window.addEventListener('popstate', function (e) {
      if (!$('#modal').hidden) closeModal();
      go(e.state && e.state.step || 'intro', { fromHistory: true });
    });
    // 已填寫資料時，離開或重新整理前提醒（資料不會被保存）
    window.addEventListener('beforeunload', function (e) {
      if (state.info || Object.keys(state.answers).length) { e.preventDefault(); e.returnValue = ''; }
    });

    updateProgress();
    go('intro', { replace: true });
  }

  // 供測試使用的純函式
  window.PSQ = { calcAgeMonths: calcAgeMonths, bmiRef: bmiRef, bmiClass: bmiClass, calcBmi: calcBmi, scorePsq: scorePsq, ageText: ageText };

  init();
})();
