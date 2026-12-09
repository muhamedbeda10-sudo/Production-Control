// The popups of the report's numbers (D202): a Sources block or an MO of the Details tab as a short card. Copied as is
// from the sheet's Report.gs (rsNoteOf_, rsDetNote_), so the app's popups say what the sheet's cell notes say.
// Regenerate with scripts/tracking-engine-copy.mjs when Report.gs changes these functions.
/* eslint-disable */
function rsNoteOf_(sr, k) { // the block as a short card: what, when, the number, then its records per shift and MO (parts summed)
  var LINE = '━━━━━━━━━━━━━━━━━━━━', t = String(sr[k][1]).split('  ·  '), shown = String(sr[k][6]).replace(/^Shown:\s*/, '');
  var lines = ['📍 ' + t.slice(0, t.length - 2).join('  ·  '), '📅 ' + t.slice(-2).join('  ·  '), LINE, '✅ ' + shown, LINE];
  var head = null, groups = [], by = {}, log = false, rows = 0, flag = 0, miss = [], cur = null, made = [], cu = null;
  function mo(x) { return String(x).replace(/^[A-Z0-9]+\/MO\//, 'MO '); }
  for (var i = k + 1; i < sr.length && sr[i][0] !== 'E' && sr[i][0] !== 'T'; i++) {
    var r = sr[i];
    if (r[0] === 'H') { head = r; log = head[2] === 'Shift'; continue; }
    if (r[0] === 'G') { // the KEY parts still missing per MO (D203)
      if (r[4]) miss.push(cur = { mo: mo(r[4]), bom: String(r[6]).split('  ·  ').pop(), k: r[3], n1: [], nk: [], ex: /^extra/.test(String(r[11])) }); // G: missing 1 unit, missing all, units, MO, kVA, FG · BoM, part #
      if (cur && +r[1] > 0) cur.n1.push('P' + r[7] + ' ×' + r[1]);
      if (cur && +r[2] > 0) cur.nk.push('P' + r[7] + ' ×' + r[2]);
      continue;
    }
    if (r[0] === 'Q') { var lf = +((String(r[10]).match(/left ([\d,]+)/) || [])[1] || '0').replace(/,/g, ''); if (cur && lf > 0) (cur.nn = cur.nn || []).push('P' + r[7] + ' ×' + lf); continue; } // NOT KEY part of the MO above (D204)
    if (r[0] === 'U') { // how the units were made (D205): units, MO, kVA, FG · BoM, part #, part, loose before, cut, used, of them older, loose after
      if (r[1] !== '' && r[1] !== null) made.push(cu = { u: r[1], mo: r[2] ? String(r[2]).split(' / ').map(mo).join(' / ') : String(r[6]), p: [] });
      if (cu && r[5] !== '' && r[5] !== null) cu.p.push('P' + r[5] + ' ×' + r[9] + (+r[10] > 0 ? ' (' + r[10] + ' older)' : ''));
      continue;
    }
    if (r[0] === 'N') { if (!/^(TO MAKE|HOW THE UNITS)/.test(r[1])) lines.push('—  ' + r[1]); continue; }
    if (r[0] !== 'R') continue;
    rows++;
    var key = log ? r[2] + '|' + (r[4] || r[6]) : r[2] + '|' + r[3] + '|' + r[5], g = by[key];
    if (!g) { g = by[key] = { sh: log ? String(r[2]) : '', mo: log ? mo(r[4] || r[6]) : mo(r[5]), bom: log ? String(r[6]).split('  ·  ').pop() : String(r[4] || ''), kva: String(r[5 + (log ? 0 : 1)] || ''), mc: [], parts: [], q: {}, txt: log ? '' : r[2] + '  ·  SOI ' + r[3] }; groups.push(g); }
    if (log) {
      if (r[3] && g.mc.indexOf(String(r[3])) < 0) g.mc.push(String(r[3]));
      var pn = r[7] ? 'P' + String(r[7]).replace(/\s/g, '') + (/\(not key\)/.test(r[8]) ? ' ✖' : (/KEY/.test(r[8]) ? ' ✔' : '')) : 'whole';
      if (!(pn in g.q)) { g.q[pn] = 0; g.parts.push(pn); } g.q[pn] += +r[9] || 0;
      if (/^no/.test(String(r[10]))) flag++;
    } else { g.q.x = (g.q.x || 0) + (+r[9] || 0); }
  }
  var sh = null, shownG = 0;
  groups.forEach(function (g) {
    if (shownG >= 10) return; shownG++;
    if (log && g.sh !== sh) { sh = g.sh; lines.push((/night/i.test(sh) ? '🌙 ' : '☀️ ') + sh.toUpperCase()); }
    if (log) {
      var mc = g.mc.length ? '   (' + g.mc.map(function (m) { return m.replace(/\s*\(.*\)$/, ''); }).join(', ') + ')' : '', id = [g.mo, g.bom && g.bom !== g.mo ? 'BoM ' + g.bom : '', g.kva].filter(String).join('  ·  ');
      if (g.parts.length === 1 && g.parts[0] === 'whole') { lines.push('•  ' + id + '   × ' + g.q.whole + mc); return; } // whole components: one line
      g.parts.sort(function (a, b) { return (parseInt(a.slice(1), 10) || 0) - (parseInt(b.slice(1), 10) || 0); });
      lines.push('•  ' + id + mc);
      lines.push('     ' + g.parts.map(function (p) { return p + ' ×' + g.q[p]; }).join('   '));
    } else lines.push('•  ' + g.txt + '  ·  ' + [g.mo, g.bom ? 'BoM ' + g.bom : '', g.kva].filter(String).join('  ·  ') + '   × ' + g.q.x);
  });
  if (made.length) {
    lines.push(LINE, '🔧 HOW THE UNITS WERE MADE');
    made.slice(0, 4).forEach(function (m) { lines.push('•  ' + m.u + ' units  ·  ' + m.mo); if (m.p.length) lines.push('     ' + m.p.join('   ')); });
    if (made.length > 4) lines.push('+ ' + (made.length - 4) + ' more  ·  tap the number');
  }
  if (miss.length) {
    lines.push(LINE, '🧩 MISSING TO MAKE WHOLE UNITS');
    miss.slice(0, 4).forEach(function (m) {
      lines.push('•  ' + m.mo + (m.bom ? '  ·  BoM ' + m.bom : '') + (m.ex ? '   ⚠ extra: MOs done' : ''));
      lines.push('     next unit:  ' + (m.n1.length ? m.n1.join('   ') : 'nothing missing'));
      if (+m.k > 1) lines.push('     all loose → ' + m.k + ' units:  ' + (m.nk.length ? m.nk.join('   ') : 'nothing missing'));
      if (m.nn) lines.push('     not key still to cut:  ' + m.nn.join('   '));
    });
    if (miss.length > 4) lines.push('+ ' + (miss.length - 4) + ' more MOs  ·  tap the number');
  }
  lines.push(LINE);
  if (groups.length > shownG) lines.push('+ ' + (groups.length - shownG) + ' more  ·  tap the number for every row');
  else lines.push(rows + ' record' + (rows === 1 ? '' : 's') + '  ·  tap the number for the full list');
  if (flag) lines.push('⚠ ' + flag + ' row' + (flag === 1 ? '' : 's') + ' not counted (see the list)');
  if (log && groups.some(function (g) { return g.parts.some(function (p) { return / [✔✖]$/.test(p); }); })) lines.push('✔ KEY part (makes the unit)    ✖ not key');
  return lines.join('\n');
}
// An MO's popup (Beda 09-12 07:57 'with BoM and MO', D202): the MO, SOI, FG + BoM, kVA, month, qty, status, then plan / done
// per component and stage, from its block on the Details tab (rows from its 'M' row to the next MO).
var RS_STG_ = { Cutting: 'Cut', Bending: 'Bend', Pressing: 'Press', Welding: 'Weld', 'Shot Blasting': 'Shot', Painting: 'Paint', Delivery: 'Deliv' };
function rsDetNote_(det, k) {
  var m = det[k]; if (!m || m[0] !== 'M') return '';
  var LINE = '━━━━━━━━━━━━━━━━━━━━', fg = String(m[3]).split('  ·  ');
  var lines = ['📦 MO   ' + m[1], '🧾 BoM   ' + fg.join('  ·  ')];
  if (m[7]) lines.push('⚡ ' + m[7]);
  lines.push('🔖 ' + [m[2], m[4], m[5]].filter(String).join('  ·  '));
  if (m[6]) lines.push('🏁 ' + m[6]);
  lines.push(LINE);
  var by = {}, ord = [];
  for (var i = k + 1; i < det.length && det[i][0] !== 'M' && det[i][0] !== 'E' && det[i][0] !== 'S'; i++) {
    var r = det[i]; if (r[0] !== 'C' || (r[2] === 'Delivery' && !/^tx/i.test(m[12]))) continue; // no delivery stage for LV / MB
    var c = String(r[1]); if (!by[c]) { by[c] = []; ord.push(c); }
    by[c].push(r[2] === 'All stages done' ? 'all stages done ✔' : (RS_STG_[r[2]] || r[2]) + ' ' + r[4] + '/' + r[3] + (+r[4] >= +r[3] && +r[3] > 0 ? ' ✔' : ''));
  }
  ord.forEach(function (c) { lines.push('•  ' + c + ':  ' + by[c].join('   ')); });
  if (!ord.length) lines.push('—  no component recorded yet');
  lines.push(LINE, 'tap the MO for its parts and every Log row');
  return lines.join('\n');
}

/** The popup of a link to row k of the Sources (gid 900119) or Details (900118) view; '' for any other. */
export function linkNote(gid, k, src, det) {
  if (gid === 900119) return src && src[k] ? rsNoteOf_(src, k) : '';
  if (gid !== 900118 || !det) return '';
  while (k >= 0 && det[k] && det[k][0] !== 'M' && det[k][0] !== 'E') k--; // a component's done cell: its MO's card
  if (k < 0 || !det[k] || det[k][0] !== 'M') return '';
  return rsDetNote_(det, k);
}
export { rsNoteOf_, rsDetNote_ };
