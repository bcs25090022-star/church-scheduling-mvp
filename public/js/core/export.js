import { SERVICES } from './config.js';
import { formatMonthTitle, formatShortSun, getSundaysOfMonth } from './format.js';
import { allDaysOfMonth, getMemberById, getRosterDates, getServicesForDate, isSundayIso, makeSlotKey, getRoles } from './rules.js';
import { state } from './state.js';
import { neededOn } from '../shared/roster-rules.js';
import { inEnglish } from '../i18n/zh.js';
import { getLiturgicalInfo } from '../ui/church-year.js';

export function buildWhatsAppText(roster) {
  return inEnglish(buildWhatsAppTextInEnglish, this, arguments);
}

function buildWhatsAppTextInEnglish(roster) {
  var monthTitle = formatMonthTitle(roster.month);
  var sundays = getRosterDates(roster.month);
  var lines = ['*WMC Worship Roster – ' + monthTitle + '*', ''];

  sundays.forEach(function (date) {
    if (!isSundayIso(date) && !Object.keys(roster.cells).some(function (k) { return k.indexOf(date + '|') === 0 && roster.cells[k]; })) return;
    lines.push('*' + formatShortSun(date) + '*');
    getServicesForDate(date).forEach(function (svc) {
      var sIdx = svc.sid;
      lines.push('_' + svc.label + '_');
      svc.roles.forEach(function (rc) {
        var role = rc.role;
        var names = [];
        for (var i = 0; i < rc.count; i++) {
          var key = makeSlotKey(date, sIdx, role.id, i);
          var memberId = roster.cells[key];
          var member = memberId ? getMemberById(memberId) : null;
          names.push(member ? member.name : 'TBC');
        }
        lines.push('• ' + role.name + ': ' + names.join(', '));
      });
    });
    lines.push('');
  });

  lines.push("Can't make it? Please tell the coordinator early so we can arrange a replacement. Thank you for serving!");
  return lines.join('\n');
}

function hexToRgb(hex) {
  var h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function buildRosterPdf(roster) {
  return inEnglish(buildRosterPdfInEnglish, this, arguments);
}

function buildRosterPdfInEnglish(roster) {
  var J = window.jspdf && window.jspdf.jsPDF;
  if (!J) return null;
  var doc = new J({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  if (typeof doc.autoTable !== 'function') return null;
  var W = 297;
  var sundays = getSundaysOfMonth(roster.month);
  var monthTitle = formatMonthTitle(roster.month);

  // Header band
  doc.setFillColor(30, 77, 183);
  doc.rect(0, 0, W, 27, 'F');
  doc.setFillColor(200, 32, 47);
  doc.rect(0, 27, W, 1.2, 'F');
  var logo = document.querySelector('.brand-logo');
  if (logo && logo.src) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.circle(19, 13.5, 9.6, 'F');
      doc.addImage(logo.src, 'PNG', 10, 4.5, 18, 18);
    } catch (err) { /* logo is optional */ }
  }
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.text('Worship Roster - ' + monthTitle, 33, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text('Wesley Methodist Church Sibu   |   Services at 7:30 am and 5:00 pm', 33, 20.5);

  // Table
  var head1 = [{ content: 'Duty', rowSpan: 2, styles: { valign: 'middle', halign: 'left' } }];
  var head2 = [];
  sundays.forEach(function (d) {
    head1.push({ content: formatShortSun(d) + '\n' + getLiturgicalInfo(d).name, colSpan: 2, styles: { halign: 'center' } });
    head2.push('7:30 am', '5:00 pm');
  });
  var body = [];
  getRoles().forEach(function (role) {
    // As many rows as the busiest service needs; a service that needs fewer shows a dash
    var most = Math.max.apply(null, sundays.map(function (d) {
      return Math.max.apply(null, SERVICES.map(function (_, sIdx) { return neededOn(state, d, sIdx, role.id); }));
    }));
    for (var i = 0; i < most; i++) {
      var row = [role.name + (most > 1 ? ' ' + (i + 1) : '')];
      sundays.forEach(function (d) {
        SERVICES.forEach(function (_, sIdx) {
          var mid = roster.cells[makeSlotKey(d, sIdx, role.id, i)];
          var m = mid ? getMemberById(mid) : null;
          row.push(m ? m.name : i < neededOn(state, d, sIdx, role.id) ? 'Needs someone' : '-');
        });
      });
      body.push(row);
    }
  });

  doc.autoTable({
    head: [head1, head2],
    body: body,
    startY: 33,
    margin: { left: 10, right: 10 },
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 10.5, cellPadding: 3.4, lineColor: [200, 214, 240], lineWidth: 0.2, textColor: [20, 27, 45], valign: 'middle', halign: 'center' },
    headStyles: { fillColor: [30, 77, 183], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 10.5 },
    columnStyles: (function () {
      var cs = { 0: { fontStyle: 'bold', halign: 'left', cellWidth: 34, fillColor: [238, 243, 252] } };
      var each = (W - 20 - 34) / Math.max(1, sundays.length * 2);
      for (var ci = 1; ci <= sundays.length * 2; ci++) cs[ci] = { cellWidth: each };
      return cs;
    })(),
    alternateRowStyles: { fillColor: [248, 250, 254] },
    didParseCell: function (data) {
      if (data.section === 'head' && data.row.index === 0 && data.column.index > 0) {
        data.cell.styles.cellPadding = { top: 3.6, bottom: 2.2, left: 2, right: 2 };
      }
      if (data.section === 'head' && data.row.index === 1) {
        data.cell.styles.fillColor = [21, 57, 140];
        data.cell.styles.fontSize = 9.5;
      }
      if (data.section === 'body' && data.column.index > 0 && data.cell.raw === 'Needs someone') {
        data.cell.styles.fillColor = [255, 245, 222];
        data.cell.styles.textColor = [107, 61, 0];
        data.cell.styles.fontStyle = 'bold';
      }
    },
    didDrawCell: function (data) {
      if (data.section === 'head' && data.row.index === 0 && data.column.index > 0) {
        var d = sundays[Math.floor((data.column.index - 1) / 2)];
        if (!d) return;
        var c = hexToRgb(getLiturgicalInfo(d).swatch);
        doc.setFillColor(c[0], c[1], c[2]);
        doc.rect(data.cell.x, data.cell.y, data.cell.width, 1.8, 'F');
      }
    }
  });

  // Other days: weekday services that have someone on them, and special events (a small table)
  var otherRows = [];
  allDaysOfMonth(roster.month).forEach(function (d) {
    getServicesForDate(d).forEach(function (svc) {
      if (isSundayIso(d) && !svc.isEvent) return;
      var parts = [], filled = 0, missing = [];
      svc.roles.forEach(function (rc) {
        var names = [];
        for (var k2 = 0; k2 < rc.count; k2++) {
          var mid = roster.cells[makeSlotKey(d, svc.sid, rc.role.id, k2)];
          var m = mid ? getMemberById(mid) : null;
          if (m) { names.push(m.name); filled++; }
        }
        if (names.length) parts.push(rc.role.name + ': ' + names.join(', '));
        if (names.length < rc.count) missing.push(rc.role.name);
      });
      if (!svc.isEvent && !filled) return; // empty weekday services are left out
      var who = parts.join('   ') + (missing.length ? (parts.length ? '   ' : '') + 'Needs someone: ' + missing.join(', ') : '');
      otherRows.push([formatShortSun(d), svc.isEvent ? svc.label : svc.label + ' service', who, missing.length ? 1 : 0]);
    });
  });
  var y = doc.lastAutoTable.finalY + 8;
  if (otherRows.length) {
    if (y > 180) { doc.addPage(); y = 18; }
    doc.setTextColor(20, 27, 45);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Other days', 10, y);
    doc.autoTable({
      head: [['Date', 'Service', 'Who is serving']],
      body: otherRows.map(function (r) { return r.slice(0, 3); }),
      startY: y + 2.5,
      margin: { left: 10, right: 10, bottom: 14 },
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 2.4, lineColor: [200, 214, 240], lineWidth: 0.2, textColor: [20, 27, 45], valign: 'middle' },
      headStyles: { fillColor: [30, 77, 183], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 30, fontStyle: 'bold' }, 1: { cellWidth: 50 } },
      didParseCell: function (data) {
        if (data.section === 'body' && data.column.index === 2 && otherRows[data.row.index][3]) {
          data.cell.styles.fillColor = [255, 245, 222];
          data.cell.styles.textColor = [107, 61, 0];
        }
      }
    });
    y = doc.lastAutoTable.finalY + 6;
  }

  // Footer on every page
  var pages = doc.getNumberOfPages();
  var printed = 'Printed ' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  for (var pg = 1; pg <= pages; pg++) {
    doc.setPage(pg);
    doc.setDrawColor(200, 214, 240);
    doc.setLineWidth(0.3);
    doc.line(10, 199, W - 10, 199);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(70, 83, 112);
    doc.text("Can't make it? Tell the coordinator as early as you can. Thank you for serving!", 10, 204);
    doc.text(printed + (pages > 1 ? '   |   Page ' + pg + ' of ' + pages : ''), W - 10, 204, { align: 'right' });
  }
  return doc;
}

var downloadsPromise = null;

export function getDownloads() {
  if (!downloadsPromise && window.claude && typeof window.claude.use === 'function') {
    downloadsPromise = window.claude.use('downloads').catch(function () { return null; });
  }
  return downloadsPromise || Promise.resolve(null);
}

export function init1() {
  getDownloads();
}
