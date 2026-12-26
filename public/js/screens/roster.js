import { neededOn } from '../shared/roster-rules.js';
import { onClick } from '../app/clicks.js';
import { render } from '../app/render.js';
import { SERVICES } from '../core/config.js';
import { buildRosterPdf, buildWhatsAppText, getDownloads } from '../core/export.js';
import { clampCap, escapeHtml, formatMonthTitle, formatShortSun, getSundaysOfMonth, toIsoDate } from '../core/format.js';
import { generateRosterForMonth } from '../core/generate.js';
import { computeDutyCounts, computeSundayCounts, getMemberById, getRosterDates, getRosterSlotKeys, getServicesForDate, getSlotWarnings, isSundayIso, makeSlotKey, getRoles } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState } from '../core/sync.js';
import { savingButton, startSaving } from '../ui/feedback.js';
import { pickCalDate } from '../ui/calendar.js';
import { getLiturgicalInfo, renderAdventWreathSvg, renderDoveSvg, renderRoleIcon, renderTowerWatermarkSvg } from '../ui/church-year.js';
import { roleNeedsClicks } from './role-needs.js';
import { coordCalendarHtml, dayPanelHtml } from './roster-calendar.js';

// Which team this person is in, shown under their name
function teamTags(member) {
  if (!member) return '';
  return (state.teams || []).filter(function (t) { return t.members.indexOf(member.id) !== -1; })
    .map(function (t) { return '<span class="team-tag" data-team-tag>' + escapeHtml(t.name) + '</span>'; }).join('');
}

export function renderRosterScreen() {
  var hasMatchingRoster = Boolean(state.roster && state.roster.month === state.month);
  var activeRoster = hasMatchingRoster ? state.roster : null;
  var sundays = getRosterDates(state.month);
  var calDate = pickCalDate(state.month, sundays);

  var controlsHtml =
    '<section class="panel" aria-label="Roster settings">' +
      '<div class="field">' +
        '<label for="cap-input">Max duties per person each month</label>' +
        '<div class="cap-row">' +
          '<input id="cap-input" class="input" type="number" inputmode="numeric" min="1" max="8" value="' + escapeHtml(state.cap) + '" />' +
          savingButton('cap', 'button', 'id="save-cap-btn"', 'Confirm', 'Saved').replace('btn-primary', 'btn-secondary') +
        '</div>' +
      '</div>' +
      '<p class="form-note gen-note">Tap a date to set how many people you need, then generate the roster.</p>' +
      '<button type="button" id="generate-btn" class="btn btn-primary btn-generate' + (ui.justGenerated ? ' shine' : '') + '">' +
        (ui.confirmRoster ? 'Tap again to replace' : 'Generate roster') +
      '</button>' +
      (ui.confirmRoster ? '<div class="form-msg" role="alert" style="margin-top:14px;">This makes a new roster and replaces the names already on it, from today onwards.</div>' : '') +
    '</section>';

  var noMembersNote = state.members.length === 0
    ? '<div class="notice-bar" role="status">No members yet. Add members on the <a href="#members">Members</a> page, then make the roster.</div>'
    : '';
  controlsHtml = noMembersNote + controlsHtml;

  if (!activeRoster) {
    return (
      controlsHtml +
      '<section class="empty-window" aria-label="Empty roster">' +
        renderTowerWatermarkSvg(false) +
        '<h2 style="font-size:1.35rem;">No roster for ' + escapeHtml(formatMonthTitle(state.month)) + ' yet</h2>' +
        '<p style="color: var(--text-muted); max-width: 38ch;">' +
          'Tap Generate roster to fill every Sunday service fairly. Absence dates and monthly limits are respected.' +
        '</p>' +
        '<p style="color: var(--text-muted);">Add any special events on the calendar first, then tap <strong>Generate roster</strong> above.</p>' +
      '</section>' +
      coordCalendarHtml(null) +
      dayPanelHtml(calDate, '', false)
    );
  }

  // Compute roster metrics
  var allKeys = getRosterSlotKeys(state.month);
  var dutyCounts = computeDutyCounts(activeRoster);
  var sundayCountsByDate = {};
  sundays.forEach(function (date) {
    sundayCountsByDate[date] = computeSundayCounts(activeRoster, date);
  });

  var filledCount = 0;
  var emptyCount = 0;
  var warningSlotsCount = 0;

  allKeys.forEach(function (key) {
    var mId = activeRoster.cells[key];
    if (mId) {
      filledCount += 1;
      var w = getSlotWarnings(key, activeRoster, dutyCounts, sundayCountsByDate);
      if (w.length > 0) warningSlotsCount += 1;
    } else {
      emptyCount += 1;
    }
  });

  var needLookCount = warningSlotsCount;
  var maxDuties = 0;
  var notServingCount = 0;
  state.members.forEach(function (m) {
    var c = dutyCounts[m.id] || 0;
    if (c > maxDuties) maxDuties = c;
    if (c === 0) notServingCount += 1;
  });

  // Simple roster summary: one headline, a progress bar, and only the to-dos that apply.
  var totalSlots = allKeys.length;
  var pct = totalSlots ? Math.round(filledCount / totalSlots * 100) : 0;
  var overCapCount = state.members.filter(function (m) { return (dutyCounts[m.id] || 0) > state.cap; }).length;
  var todo = [];
  if (emptyCount > 0) {
    todo.push('<li><strong>' + emptyCount + (emptyCount === 1 ? ' role still needs a person.' : ' roles still need a person.') + '</strong> Tap a box that says "Not assigned" to choose one.</li>');
  }
  if (needLookCount > 0) {
    todo.push('<li><strong>' + needLookCount + (needLookCount === 1 ? ' role to check.' : ' roles to check.') + '</strong> Look for "! Check": the person may be away or already serving that Sunday.</li>');
  }
  if (overCapCount > 0) {
    todo.push('<li><strong>' + overCapCount + (overCapCount === 1 ? ' person has' : ' people have') + ' more than ' + state.cap + ' duties this month.</strong> Swap some of their roles to someone else.</li>');
  }
  // The "roles filled" box was removed: with services every day the count was not useful.
  var summaryHtml = '<div class="summary-anchor" hidden></div>';

  var celebrationHtml = '';
  if (emptyCount === 0 && warningSlotsCount === 0 && allKeys.length > 0) {
    celebrationHtml =
      '<div class="celebration-banner" role="status">' +
        renderDoveSvg() +
        '<span>Every slot is filled. <span class="font-script">Wesley</span> volunteers, thank you for serving!</span>' +
      '</div>';
  }

  // Sunday Cards (Royal blue header + thin liturgical colour stripe + church tower watermark)
  var cardsHtml = sundays.filter(function (d) { return d === calDate; }).map(function (date, idx) {
    var lit = getLiturgicalInfo(date);
    var wreathHtml = lit.adventNum > 0
      ? '<div class="wreath-wrap">' + renderAdventWreathSvg(lit.adventNum) + '</div>'
      : '';

    var servicesHtml = getServicesForDate(date).map(function (svc) {
      var svcLabel = svc.label;
      var sIdx = svc.sid;
      var slotTotal = svc.roles.reduce(function (n, rc) { return n + rc.count; }, 0);
      var rowsHtml = svc.roles.map(function (rc) {
        var role = rc.role;
        // One box for each role, however many people it needs
        var keys = [];
        for (var slotIdx = 0; slotIdx < rc.count; slotIdx++) keys.push(makeSlotKey(date, sIdx, role.id, slotIdx));
        var names = [];
        var anyWarn = false;
        var peopleHtml = keys.map(function (key) {
          var memberId = activeRoster.cells[key];
          // An empty place keeps its marker, so "can't make it" from a volunteer still shows
          if (!memberId) return '<div class="slot-who" data-who-key="' + escapeHtml(key) + '"></div>';
          var member = getMemberById(memberId);
          var warnings = getSlotWarnings(key, activeRoster, dutyCounts, sundayCountsByDate);
          if (warnings.length) anyWarn = true;
          names.push(member ? member.name : 'Deleted member');
          return '<div class="slot-who" data-who-key="' + escapeHtml(key) + '">' +
              '<div class="slot-person">' + (member ? escapeHtml(member.name) : 'Deleted member') + '</div>' +
              teamTags(member) +
              (warnings.length ? '<div class="warn-note">' + escapeHtml(warnings.join(' · ')) + '</div>' : '') +
            '</div>';
        }).join('');
        var missing = rc.count - names.length;
        if (!names.length) peopleHtml = '<div class="slot-person">Not assigned</div>' + peopleHtml;
        var needTag = missing && rc.count > 1 ? '<span class="slot-need">' + (names.length ? missing + ' more needed' : missing + ' people needed') + '</span>' : '';

        var rightSide =
          '<span class="slot-right">' + (anyWarn ? '<span class="warn-badge">! Check</span>' : '') +
            (missing ? '<span style="font-weight:700;font-size:0.88rem;white-space:nowrap;">' + (rc.count > 1 ? 'Choose people' : 'Choose person') + '</span>' + needTag
              : anyWarn ? '' : '<span style="color:var(--text-muted);font-size:0.86rem;">Change</span>') +
          '</span>';

        return '<button type="button" class="slot-btn' + (missing ? ' slot-btn--empty' : anyWarn ? ' slot-btn--warn' : '') + (rc.count > 1 ? ' slot-btn--several' : '') + '" data-slot-key="' + escapeHtml(keys[0]) + '" aria-label="' + escapeHtml(role.name + ', ' + svcLabel + ', ' + formatShortSun(date) + ': ' + (names.join(', ') || 'Not assigned')) + '">' +
            '<div class="slot-left">' +
              renderRoleIcon(role.icon) +
              '<div style="min-width:0;">' +
                '<div class="slot-role">' + escapeHtml(role.name) + '</div>' +
                peopleHtml +
              '</div>' +
            '</div>' +
            rightSide +
          '</button>';
      }).join('') + (svc.isEvent ? '' : getRoles().filter(function (r) { return neededOn(state, date, sIdx, r.id) === 0; }).map(function (r) {
        // Set to 0 for this day: stays visible, so it can be changed back
        return '<button type="button" class="slot-btn slot-btn--off" data-change-need="' + r.id + '" aria-label="' + escapeHtml(r.name + ', ' + svcLabel + ', ' + formatShortSun(date) + ': Not needed') + '">' +
            '<div class="slot-left">' + renderRoleIcon(r.icon) + '<div><div class="slot-role">' + escapeHtml(r.name) + '</div><div class="slot-person">Not needed</div></div></div>' +
            '<span class="slot-right"><span style="color:var(--text-muted);font-size:0.86rem;">Change</span></span>' +
          '</button>';
      }).join(''));

      return (
        '<div class="service-block">' +
          '<div class="service-heading">' +
            '<span>' + escapeHtml(svcLabel) + (svc.isEvent ? '' : ' Service') + '</span>' +
            '<span style="font-family:Atkinson Hyperlegible,sans-serif;text-transform:none;letter-spacing:0;font-size:0.85rem;color:var(--text-muted);">' + slotTotal + (slotTotal === 1 ? ' slot' : ' slots') + '</span>' +
          '</div>' +
          '<div class="slots-list">' + rowsHtml + '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<article class="sunday-card' + (ui.justGenerated ? ' animate-reveal' : '') + '" style="--card-index:' + idx + ';">' +
        '<div class="liturgical-stripe" style="background:' + lit.swatch + ';" aria-hidden="true"></div>' +
        '<div class="card-header-blue">' +
          '<div class="arch-date">' + escapeHtml(formatShortSun(date)) + '</div>' +
          '<div class="arch-season">' +
            '<span class="season-swatch" style="background:' + lit.swatch + ';" aria-hidden="true"></span>' +
            '<span>' + escapeHtml(isSundayIso(date) ? lit.name : ((state.events || []).some(function (e) { return e.date === date && !/^Service( \d+)?$/.test(e.name); }) ? 'Special event' : 'Weekday services')) + '</span>' +
          '</div>' +
          wreathHtml +
        '</div>' +
        '<div class="card-body">' +
          renderTowerWatermarkSvg(true) +
          '<div class="services-grid">' + servicesHtml + '</div>' +
        '</div>' +
      '</article>'
    );
  }).join('');

  // Workload panel
  var sortedMembers = state.members.slice().sort(function (a, b) {
    var diff = (dutyCounts[b.id] || 0) - (dutyCounts[a.id] || 0);
    return diff !== 0 ? diff : a.name.localeCompare(b.name);
  });
  var maxScale = Math.max(state.cap, maxDuties, 1);

  var workloadRows = sortedMembers.map(function (m) {
    var c = dutyCounts[m.id] || 0;
    var pct = Math.min(100, Math.round((c / maxScale) * 100));
    var isOver = c > state.cap;
    return (
      '<div class="workload-row">' +
        '<span class="workload-name" title="' + escapeHtml(m.name) + '">' + escapeHtml(m.name) + '</span>' +
        '<div class="workload-track" aria-hidden="true">' +
          '<div class="workload-fill' + (isOver ? ' workload-fill--over' : '') + '" style="width:' + pct + '%;"></div>' +
        '</div>' +
        '<span class="workload-count' + (isOver ? ' workload-count--over' : '') + '">' + c + (isOver ? ' (!)' : '') + '</span>' +
      '</div>'
    );
  }).join('');

  // Show the workload only once someone has a duty this month (Gate 2 US7)
  var workloadPanel = maxDuties === 0 ? '' :
    '<section class="panel" aria-labelledby="workload-heading">' +
      '<h2 id="workload-heading" class="panel-title">Who is serving how often</h2>' +
      '<p class="panel-sub">Monthly limit is set to ' + state.cap + ' ' + (state.cap === 1 ? 'duty' : 'duties') + '.</p>' +
      (workloadRows ? '<div class="workload-list">' + workloadRows + '</div>' : '<p class="empty-note">No members yet.</p>') +
    '</section>';

  // WhatsApp panel
  var waText = buildWhatsAppText(activeRoster);
  var fallbackHtml = ui.copyFallbackText
    ? '<textarea id="wa-fallback-textarea" class="copy-fallback-area" readonly aria-label="Roster text to copy">' + escapeHtml(ui.copyFallbackText) + '</textarea>'
    : '';

  var ppSundays = getSundaysOfMonth(activeRoster.month);
  var ppLogo = document.querySelector('.brand-logo');
  var previewHtml =
    '<div class="pdf-preview" aria-hidden="true">' +
      '<div class="pp-band">' + (ppLogo ? '<img src="' + ppLogo.src + '" alt="">' : '') + '<b>Worship Roster - ' + escapeHtml(formatMonthTitle(activeRoster.month)) + '</b></div>' +
      '<div class="pp-grid" style="grid-template-columns:repeat(' + ppSundays.length + ',minmax(0,1fr));">' +
        ppSundays.map(function (d) {
          var lines = '';
          getRoles().forEach(function (role) {
            var most = Math.max.apply(null, SERVICES.map(function (_, sIdx) { return neededOn(state, d, sIdx, role.id); }));
            for (var i = 0; i < most; i++) {
              var filled = SERVICES.every(function (_, sIdx) { return i >= neededOn(state, d, sIdx, role.id) || !!activeRoster.cells[makeSlotKey(d, sIdx, role.id, i)]; });
              lines += '<span' + (filled ? '' : ' class="tbc"') + '></span>';
            }
          });
          return '<div class="pp-col"><i style="background:' + getLiturgicalInfo(d).swatch + ';"></i><b>' + escapeHtml(formatShortSun(d)) + '</b>' + lines + '</div>';
        }).join('') +
      '</div>' +
    '</div>';

  var whatsappPanel =
    '<section class="panel" aria-labelledby="pdf-heading">' +
      '<h2 id="pdf-heading" class="panel-title">Download roster</h2>' +
      '<p class="panel-sub">A one-page PDF of the whole month. Print it for the notice board or send it to volunteers on WhatsApp.</p>' +
      previewHtml +
      '<div class="pdf-actions">' +
        '<button type="button" id="download-pdf-btn" class="btn btn-primary">Download PDF</button>' +
        (ui.pdfStatus ? '<span class="pdf-status" role="status">' + escapeHtml(ui.pdfStatus) + '</span>' : '') +
        (ui.copyStatus ? '<span class="pdf-status" role="status">' + escapeHtml(ui.copyStatus) + '</span>' : '') +
      '</div>' +
      fallbackHtml +
    '</section>';

  return (
    controlsHtml +
    summaryHtml +
    celebrationHtml +
    coordCalendarHtml(activeRoster) +
    dayPanelHtml(calDate, cardsHtml, true) +
    '<div class="lower-panels">' + workloadPanel + whatsappPanel + '</div>'
  );
}

function showCopyFallback(text) {
  ui.copyStatus = 'Press Ctrl+C or long-press to copy';
  ui.copyFallbackText = text;
  render();
  var ta = document.getElementById('wa-fallback-textarea');
  if (ta) {
    ta.focus();
    ta.select();
  }
}

var confirmTimer = null;

// Roster buttons: generate, download PDF, copy WhatsApp text
export function rosterClicks() {
  roleNeedsClicks();
  // Generate roster
  onClick('#save-cap-btn', function () {
    state.cap = clampCap(document.getElementById('cap-input').value);
    saveState();
    startSaving('cap');
    render();
  });
  onClick('#generate-btn, #empty-generate-btn', function () {
    // Names chosen by hand would be replaced: ask once more
    clearTimeout(confirmTimer);
    var today = toIsoDate(new Date());
    var cells = (state.roster && state.roster.month === state.month && state.roster.cells) || {};
    if (!ui.confirmRoster && Object.keys(cells).some(function (k) { return cells[k] && k.slice(0, 10) >= today; })) {
      ui.confirmRoster = true;
      confirmTimer = setTimeout(function () { ui.confirmRoster = false; render(); }, 8000);
      render();
      return;
    }
    ui.confirmRoster = false;
    state.roster = generateRosterForMonth(state.month);
    state.rosters[state.month] = state.roster;
    ui.justGenerated = true;
    ui.copyStatus = '';
    ui.copyFallbackText = '';
    saveState();
    render();
    ui.justGenerated = false;
  });
  // Download PDF
  onClick('#download-pdf-btn', function () {
    if (!state.roster) return;
    ui.copyStatus = '';
    var doc = buildRosterPdf(state.roster);
    if (!doc) {
      ui.pdfStatus = 'The PDF maker is still loading. Check your internet connection and try again.';
      render();
      return;
    }
    var fname = 'Church-Roster-' + state.roster.month + '.pdf';
    getDownloads().then(function (dl) {
      if (dl) {
        return dl.save({ filename: fname, data: doc.output('blob') }).then(function () {
          ui.pdfStatus = 'Downloaded ' + fname + '.';
        }, function (err) {
          ui.pdfStatus = err && err.code === 'declined'
            ? 'Download cancelled.'
            : 'This view cannot save files. Open the page in a web browser to download the PDF.';
        });
      }
      doc.save(fname);
      ui.pdfStatus = 'Downloaded ' + fname + '.';
    }).then(render);
  });
  // Copy WhatsApp text
  onClick('#copy-wa-btn', function () {
    if (!state.roster) return;
    var text = buildWhatsAppText(state.roster);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function () {
        ui.pdfStatus = '';
        ui.copyStatus = 'Copied as text. Paste it into WhatsApp.';
        ui.copyFallbackText = '';
        render();
      }).catch(function () {
        showCopyFallback(text);
      });
    } else {
      showCopyFallback(text);
    }
  });
}
