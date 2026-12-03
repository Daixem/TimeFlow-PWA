(function () {
  "use strict";
  const KEY = "timeflow-private-account-v1";
  const AUDIT_KEY = "timeflow-worktime-audit-v1";
  const TARGETS_KEY = "timeflow-monthly-targets-v1";
  const ARCHIVE_KEY = "timeflow-private-account-archive-v1";
  const STATE_KEY = "timeflow-private-account-state-v1";
  const SERVER_PENDING_KEY = "timeflow-work-time-correction-pending-v1";
  const SERVER_SESSIONS_KEY = "timeflow-work-time-sessions-v1";
  const SCHEDULE_KEY = "timeflow-private-schedule-v1";
  const platform = () => window.TimeFlowPlatform;
  const serverMode = () => Boolean(window.TimeFlowWorkTimeSnapshotAuthority?.());
  const currentWorkday = () => serverMode() ? readObject("timeflow-work-time-current-v1") : readObject("timeflow-workday-v2");
  const workTimePause = (workday, gross, runningPause = 0) => { if (workday?.hasManualPause) return Math.floor((Number(workday.pauseAccumulatedMs || 0) + runningPause) / 60000); const policy = serverMode() ? workday?.workTimePolicy : null; const threshold = Number(policy?.thresholdMinutes || settings().autoBreakAfterMinutes || 360); const minutes = Number(policy?.pauseMinutes ?? settings().autoBreakMinutes ?? 30); return (policy ? policy.automaticPauseEnabled !== false : true) && gross >= threshold ? minutes : 0; };
  const read = () => {
    let entries = [];
    try { const value = JSON.parse(platform().storage.getItem(KEY) || "[]"); entries = Array.isArray(value) ? value : []; } catch (_error) { entries = []; }
    if (!serverMode()) return entries;
    try {
      // The server owns every work-time entry in this mode. Legacy entries
      // must not appear as undeletable or unsynchronized account corrections.
      entries = [];
      const sessionCache = JSON.parse(platform().storage.getItem(SERVER_SESSIONS_KEY) || "null");
      const sessions = Array.isArray(sessionCache?.sessions) ? sessionCache.sessions : [];
      sessions.forEach((session) => {
        if (!session?.id || !session.work_date || !Number.isFinite(Number(session.net_minutes))) return;
        entries.push({ id: `server-session-${session.id}`, date: session.work_date, minutes: Number(session.net_minutes), target: 0, adjustment: 0, note: "Serverseitige Stempelung", source: "server_session", entryType: "stamped_work", serverSession: true });
      });
      const cached = JSON.parse(platform().storage.getItem("timeflow-work-time-current-v1") || "null");
      const serverEntries = Array.isArray(cached?.manualCorrections) ? cached.manualCorrections : [];
      const known = new Set(entries.map((entry) => entry.id));
      serverEntries.forEach((entry) => { if (entry && entry.id && !entry.revoked && !known.has(entry.id)) entries.push({ ...entry, adjustment: entry.adjustmentMinutes, source: "server_correction", entryType: "time_correction" }); });
      const manualEntries = Array.isArray(cached?.manualEntries) ? cached.manualEntries : [];
      manualEntries.forEach((entry) => { if (entry && entry.id && !entry.revoked && !known.has(entry.id)) entries.push({ ...entry, source: "server_manual", entryType: "manual_work", target: 0, adjustment: 0 }); });
      const pending = JSON.parse(platform().storage.getItem(SERVER_PENDING_KEY) || "null");
      const workTimeQueue = JSON.parse(platform().storage.getItem("timeflow-work-time-pending-v1") || "null");
      const queuedChanges = Array.isArray(workTimeQueue?.changes) ? workTimeQueue.changes.map((item) => item.change) : workTimeQueue?.change ? [workTimeQueue.change] : [];
      if (pending?.entry?.id && queuedChanges.some((change) => change?.correctionId === pending.entry.id || change?.entryId === pending.entry.id) && !entries.some((entry) => entry.id === pending.entry.id)) entries.push({ ...pending.entry, pending: true });
    } catch (_error) { /* Lokalen Cache weiterverwenden. */ }
    return entries;
  };
  const write = (entries) => platform().storage.setItem(KEY, JSON.stringify(entries));
  const settings = () => { try { return JSON.parse(platform().storage.getItem("timeflow-settings-v1") || "{}"); } catch (_error) { return {}; } };
  const readObject = (key) => { try { const value = JSON.parse(platform().storage.getItem(key) || "{}"); return value && typeof value === "object" && !Array.isArray(value) ? value : {}; } catch (_error) { return {}; } };
  const locale = () => window.TimeFlowLocalization?.locale?.() || "de-DE";
  const audit = (action, entry, before = null) => { const log = readObject(AUDIT_KEY); const events = Array.isArray(log.events) ? log.events : []; events.push({ id: `audit-${Date.now()}`, at: new Date().toISOString(), action, entryId: entry.id, date: entry.date, before, after: entry }); platform().storage.setItem(AUDIT_KEY, JSON.stringify({ events: events.slice(-500) })); };
  const format = (minutes, signed = false) => { const sign = minutes < 0 ? "−" : signed && minutes > 0 ? "+" : ""; const value = Math.abs(Math.round(minutes)); return `${sign}${Math.floor(value / 60)} h ${value % 60} min`; };
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  const currentDate = () => new Date().toLocaleDateString("sv-SE");
  const currentMonth = () => currentDate().slice(0, 7);
  const entryType = (entry) => entry.entryType || (entry.source === "stamp" ? "stamped_work" : "time_correction");
  const isWork = (entry) => ["stamped_work", "manual_work"].includes(entryType(entry));
  const isCorrection = (entry) => ["opening_balance", "time_correction"].includes(entryType(entry));
  async function refreshServerSessions(month = currentMonth()) {
    if (!serverMode() || !window.TimeFlowWorkTimeApi || !window.TimeFlowPlatform) return false;
    try {
      const result = await window.TimeFlowWorkTimeApi.create({ storage: platform().storage }).getSessions(month);
      if (!Array.isArray(result?.sessions)) return false;
      platform().storage.setItem(SERVER_SESSIONS_KEY, JSON.stringify({ month, sessions: result.sessions, updatedAt: new Date().toISOString() }));
      return true;
    } catch (_error) { return false; }
  }
  const schedule = () => { try { const value = JSON.parse(platform().storage.getItem(SCHEDULE_KEY) || "[]"); return Array.isArray(value) ? value : []; } catch (_error) { return []; } };
  const scheduleType = (entry) => String(entry?.title || "").trim().toLocaleLowerCase("de-DE");
  const isFreeScheduleDay = (entry) => /^(frei|free|off|a|f|-)$/i.test(scheduleType(entry));
  const isCreditedAbsence = (entry) => /^(urlaub|krank|vacation|sick)$/i.test(scheduleType(entry));
  const mondayFor = (date) => {
    const value = new Date(`${date}T12:00:00`); const offset = (value.getDay() + 6) % 7;
    value.setDate(value.getDate() - offset);
    return value.toLocaleDateString("sv-SE");
  };
  const dailyTarget = (config = settings()) => {
    const weeklyHours = Number(config.weeklyTargetHours);
    const workdays = Math.max(1, Math.min(7, Number(config.regularWorkDays || 5)));
    return weeklyHours > 0 ? Math.round(weeklyHours * 60 / workdays) : Number(config.dailyTargetMinutes || 480);
  };
  const weeklyTarget = (config = settings()) => {
    const weeklyHours = Number(config.weeklyTargetHours);
    return weeklyHours > 0 ? weeklyHours * 60 : dailyTarget(config) * Math.max(1, Math.min(7, Number(config.regularWorkDays || 5)));
  };
  function scheduleTargetForDate(date, config = settings()) {
    // The employment contract sets the daily target. A shorter planned shift
    // must not turn a 40-hour contract into fictitious overtime.
    return dailyTarget(config);
  }
  function creditedAbsenceMinutes(entry) {
    const saved = Number(entry.absenceCreditMinutes);
    if (saved > 0) return saved;
    if (/^\d{2}:\d{2}$/.test(entry.start || "") && /^\d{2}:\d{2}$/.test(entry.end || "")) {
      const [startHour, startMinute] = entry.start.split(":").map(Number); const [endHour, endMinute] = entry.end.split(":").map(Number);
      let planned = endHour * 60 + endMinute - startHour * 60 - startMinute;
      if (planned <= 0) planned += 24 * 60;
      return Math.max(0, planned - Number(entry.break || 0));
    }
    return dailyTarget();
  }
  function scheduleDueForMonth(month, today = currentDate()) {
    const todayMonth = today.slice(0, 7);
    if (month > todayMonth) return { hasSchedule: false, targetDue: 0, absenceCredit: 0, extraFreeDays: 0 };
    const [year, monthNumber] = month.split("-").map(Number);
    const limit = month < todayMonth ? new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10) : today;
    const allSchedule = schedule();
    const allEntriesByDate = new Map();
    allSchedule.filter((entry) => entry.date <= limit).forEach((entry) => allEntriesByDate.set(entry.date, entry));
    const entriesByDate = new Map([...allEntriesByDate].filter(([date]) => date.startsWith(month)));
    if (!entriesByDate.size) return { hasSchedule: false, targetDue: 0, absenceCredit: 0, extraFreeDays: 0 };
    let contractualDays = 0; let absenceDays = 0; let absenceCredit = 0;
    const relevantWeeks = new Set([...entriesByDate.values()].map((entry) => mondayFor(entry.date)));
    // Check the whole Monday–Sunday roster, including days across a month
    // boundary, to find which free days exceed the contract's weekly allowance.
    const freeByWeek = new Map();
    allSchedule.filter((entry) => relevantWeeks.has(mondayFor(entry.date)) && isFreeScheduleDay(entry)).forEach((entry) => {
      const week = mondayFor(entry.date); freeByWeek.set(week, [...(freeByWeek.get(week) || []), entry]);
    });
    entriesByDate.forEach((entry) => {
      if (isFreeScheduleDay(entry)) return;
      // Paid absence is credited for the missed planned shift (or the normal
      // contract day when no shift duration is available). It must not add a
      // deficit or fictitious worked time to the visible attendance total.
      if (isCreditedAbsence(entry)) { absenceDays += 1; absenceCredit += creditedAbsenceMinutes(entry); return; }
      contractualDays += 1;
    });
    const normalFreeDays = 7 - Math.max(1, Math.min(7, Number(settings().regularWorkDays || 5)));
    const extraFreeDates = [...freeByWeek.values()].flatMap((freeDays) => freeDays.sort((a, b) => a.date.localeCompare(b.date)).slice(normalFreeDays).map((entry) => entry.date));
    const extraFreeDays = extraFreeDates.filter((date) => entriesByDate.has(date)).length;
    // Normal weekly rest days are target-free. Each additional free day is
    // one missed contract day; paid vacation/sickness is offset by its credit.
    const contractualTarget = (contractualDays + extraFreeDays) * dailyTarget() + absenceCredit;
    // A single imported shift must not replace the target for an entire month.
    // Only a roster that accounts for every elapsed calendar day is authoritative.
    const firstDay = new Date(`${month}-01T12:00:00`);
    const lastDay = new Date(`${limit}T12:00:00`);
    let complete = true;
    for (const date = new Date(firstDay); date <= lastDay; date.setDate(date.getDate() + 1)) {
      if (!entriesByDate.has(date.toLocaleDateString("sv-SE"))) { complete = false; break; }
    }
    return { hasSchedule: complete, targetDue: contractualTarget, absenceCredit, absenceDays, extraFreeDays, contractualDays, normalFreeDays };
  }
  function weekdaysThrough(month, date) {
    const [year, monthNumber] = month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const limit = Math.min(lastDay, Math.max(0, Number(String(date || "").slice(8, 10)) || 0));
    let due = 0; let total = 0;
    for (let day = 1; day <= lastDay; day += 1) { const weekday = new Date(Date.UTC(year, monthNumber - 1, day)).getUTCDay(); if (weekday !== 0 && weekday !== 6) { total += 1; if (day <= limit) due += 1; } }
    return { due, total };
  }
  function targetDueForMonth(month, target, today = currentDate()) {
    const scheduled = scheduleDueForMonth(month, today);
    if (scheduled.hasSchedule) return scheduled.targetDue;
    const todayMonth = today.slice(0, 7);
    if (month < todayMonth) return target;
    if (month > todayMonth) return 0;
    const workdays = weekdaysThrough(month, today);
    return workdays.total ? Math.round(target * workdays.due / workdays.total) : target;
  }
  function fixedMonthlyScheduleValues(month, target, scheduled) {
    const [year, monthNumber] = month.split("-").map(Number);
    const monthEnd = `${month}-${String(new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()).padStart(2, "0")}`;
    const fullMonth = scheduleDueForMonth(month, monthEnd);
    const scheduledDays = Number(fullMonth.contractualDays || 0) + Number(fullMonth.absenceDays || 0) + Number(fullMonth.extraFreeDays || 0);
    const expectedDays = fullMonth.hasSchedule && scheduledDays > 0 ? scheduledDays : weekdaysThrough(month, monthEnd).total;
    if (!expectedDays) return { targetDue: 0, absenceCredit: 0 };
    const elapsedDays = Number(scheduled.contractualDays || 0) + Number(scheduled.absenceDays || 0) + Number(scheduled.extraFreeDays || 0);
    return { targetDue: Math.round(target * elapsedDays / expectedDays), absenceCredit: Math.round(target * Number(scheduled.absenceDays || 0) / expectedDays) };
  }
  function downloadCsv(entries) {
    const rows = [["Datum", "Art", "Notiz", "Arbeitszeit Minuten", "Soll Minuten", "Korrektur Minuten"], ...entries.map((entry) => [entry.date, entryType(entry), entry.note || "", entry.minutes || 0, entry.target || 0, entry.adjustment || 0])];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" })); link.download = `timeflow-arbeitszeitkonto-${new Date().toLocaleDateString("sv-SE")}.csv`; link.click(); URL.revokeObjectURL(link.href);
  }
  function printPdf(entries) {
    // Keep the popup reference: Safari returns null when `noopener` is passed,
    // even if it opened the tab. The previous code then attempted to write to
    // an unavailable window and could surface macOS error -50.
    const popup = window.open("", "_blank");
    if (!popup) {
      const toast = document.getElementById("toast");
      if (toast) { toast.textContent = "Der Browser hat das Druckfenster blockiert. Erlaube Pop-ups für HourRise und versuche es erneut."; toast.classList.add("is-visible"); window.setTimeout(() => toast.classList.remove("is-visible"), 5000); }
      return;
    }
    popup.opener = null;
    const rows = entries.map((entry) => `<tr><td>${escapeHtml(entry.date)}</td><td>${escapeHtml(entryType(entry))}</td><td>${escapeHtml(entry.note || "")}</td><td>${isWork(entry) ? format(entry.minutes) : format(entry.adjustment, true)}</td></tr>`).join("");
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="${document.documentElement.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HourRise Arbeitszeitkonto</title><style>@page{size:A4;margin:16mm}*{box-sizing:border-box}body{font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px;color:#10243b}h1{margin:0 0 4px}p{margin:0;color:#53677c}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{padding:9px;border-bottom:1px solid #ccd6e0;text-align:left;vertical-align:top}thead{display:table-header-group}tr{break-inside:avoid}th:last-child,td:last-child{text-align:right;white-space:nowrap}@media print{body{padding:0}}</style></head><body><h1>HourRise Arbeitszeitkonto</h1><p>Export vom ${escapeHtml(new Date().toLocaleString(locale()))}</p><table><thead><tr><th>Datum</th><th>Art</th><th>Notiz</th><th>Wert</th></tr></thead><tbody>${rows || '<tr><td colspan="4">Für diesen Monat liegen keine Einträge vor.</td></tr>'}</tbody></table><script>window.addEventListener("load",()=>setTimeout(()=>{window.focus();window.print()},250))<\/script></body></html>`);
    popup.document.close();
  }
  function captureCompletedWorkday() {
    if (window.TimeFlowWorkTimeReady && (!window.TimeFlowWorkTimeReady() || window.TimeFlowWorkTimeServerEnabled?.())) return;
    if (serverMode()) return;
    let workday; try { workday = JSON.parse(platform().storage.getItem("timeflow-workday-v2") || "null"); } catch (_error) { return; }
    if (!workday?.workStart || !workday.workEnd || workday.isWorking) return;
    const entries = read(); const id = `stamp-${workday.workEnd}`; if (entries.some((entry) => entry.id === id)) return;
    const gross = Math.max(0, Math.floor((new Date(workday.workEnd) - new Date(workday.workStart)) / 60000)); const config = settings(); const pause = workTimePause(workday, gross); const net = Math.max(0, gross - pause); const date = new Date(workday.workStart).toLocaleDateString("sv-SE"); const target = scheduleTargetForDate(date, config);
    entries.push({ id, date, minutes: net, target, adjustment: 0, note: "Stempelung", source: "stamp", entryType: "stamped_work" }); write(entries); document.dispatchEvent(new CustomEvent("timeflow:private-account-updated"));
  }
  function monthlyValues(month = currentMonth()) {
    captureCompletedWorkday();
    const monthEntries = read().filter((entry) => String(entry.date || "").startsWith(month));
    let stamped = monthEntries.filter(isWork).reduce((sum, entry) => sum + Number(entry.minutes || 0), 0);
    const manual = monthEntries.filter(isCorrection).reduce((sum, entry) => sum + Number(entry.adjustment || 0), 0);
    const workday = currentWorkday();
    if (workday?.isWorking && String(workday.workStart || "").slice(0, 7) === month) {
      const gross = Math.max(0, Math.floor((Date.now() - new Date(workday.workStart).getTime()) / 60000));
      const config = settings();
      const runningPause = workday.isPaused && workday.pauseStartedAt ? Math.max(0, Date.now() - new Date(workday.pauseStartedAt).getTime()) : 0;
      const pause = workTimePause(workday, gross, runningPause);
      stamped += Math.max(0, gross - pause);
    }
    const targets = readObject(TARGETS_KEY);
    const configuredMonthlyTarget = Number(targets[month] ?? settings().monthlyTargetHours ?? 0);
    const target = Math.round(configuredMonthlyTarget > 0 ? configuredMonthlyTarget * 60 : weeklyTarget() * 52 / 12);
    const scheduled = scheduleDueForMonth(month);
    const fixedMonthlyTarget = configuredMonthlyTarget > 0;
    const fixedScheduleValues = fixedMonthlyTarget && scheduled.hasSchedule ? fixedMonthlyScheduleValues(month, target, scheduled) : null;
    const targetDue = fixedScheduleValues?.targetDue ?? (scheduled.hasSchedule ? scheduled.targetDue : targetDueForMonth(month, target));
    const absenceCredit = fixedScheduleValues?.absenceCredit ?? (scheduled.absenceCredit || 0);
    const calculated = { stamped, manual, target, targetDue, absenceCredit, fixedMonthlyTarget, extraFreeDays: scheduled.extraFreeDays || 0, normalFreeDays: scheduled.normalFreeDays ?? Math.max(0, 7 - Number(settings().regularWorkDays || 5)), scheduleBased: scheduled.hasSchedule, balance: stamped + manual + absenceCredit - targetDue };
    if (month < currentMonth()) {
      const archive = readObject(ARCHIVE_KEY);
      const archived = archive[month];
      if (!archived || Object.keys(calculated).some((key) => archived[key] !== calculated[key])) {
        archive[month] = { ...calculated, archivedAt: new Date().toISOString() };
        platform().storage.setItem(ARCHIVE_KEY, JSON.stringify(archive));
      }
    }
    return { ...calculated, entries: monthEntries };
  }
  function actualOvertimeForMonth(month) {
    captureCompletedWorkday();
    const target = dailyTarget();
    const completed = read().filter((entry) => String(entry.date || "").startsWith(month) && isWork(entry)).reduce((sum, entry) => sum + Math.max(0, Number(entry.minutes || 0) - target), 0);
    const workday = currentWorkday();
    if (!workday?.isWorking || String(workday.workStart || "").slice(0, 7) !== month) return completed;
    const gross = Math.max(0, Math.floor((Date.now() - new Date(workday.workStart).getTime()) / 60000));
    const runningPause = workday.isPaused && workday.pauseStartedAt ? Math.max(0, Date.now() - new Date(workday.pauseStartedAt).getTime()) : 0;
    const pause = workTimePause(workday, gross, runningPause);
    const date = new Date(workday.workStart).toLocaleDateString("sv-SE");
    return completed + Math.max(0, gross - pause - scheduleTargetForDate(date));
  }
  function archivePreviousMonth() {
    const month = currentMonth(); const state = readObject(STATE_KEY);
    if (state.month && state.month < month && state.values) { const archive = readObject(ARCHIVE_KEY); if (!archive[state.month]) { const values = state.values; archive[state.month] = { ...values, targetDue: values.targetDue, balance: values.stamped + values.manual + Number(values.absenceCredit || 0) - values.targetDue, archivedAt: new Date().toISOString() }; platform().storage.setItem(ARCHIVE_KEY, JSON.stringify(archive)); } }
    if (state.month !== month) platform().storage.setItem(STATE_KEY, JSON.stringify({ month }));
  }
  function rememberCurrentMonth(values) { platform().storage.setItem(STATE_KEY, JSON.stringify({ month: currentMonth(), values: { stamped: values.stamped, manual: values.manual, absenceCredit: values.absenceCredit, target: values.target, targetDue: values.targetDue, balance: values.balance } })); }
  function reopenArchivedMonth(date) {
    const month = String(date || "").slice(0, 7); if (!month || month >= currentMonth()) return;
    const archive = readObject(ARCHIVE_KEY); const archived = archive[month]; if (!archived) return;
    const targets = readObject(TARGETS_KEY); if (targets[month] === undefined) targets[month] = Number(archived.target || 0) / 60;
    delete archive[month]; platform().storage.setItem(TARGETS_KEY, JSON.stringify(targets)); platform().storage.setItem(ARCHIVE_KEY, JSON.stringify(archive));
  }
  function renderHomeMonth() {
    const currentMonth = new Date().toLocaleDateString("sv-SE").slice(0, 7);
    const values = monthlyValues(currentMonth);
    rememberCurrentMonth(values);
    const hours = document.getElementById("todayHours");
    const overtime = document.getElementById("todayOvertime");
    if (hours) hours.textContent = format(values.stamped + values.manual);
    if (overtime) overtime.textContent = format(actualOvertimeForMonth(currentMonth), true);
    return values;
  }
  function install() {
    archivePreviousMonth();
    document.body.insertAdjacentHTML("beforeend", `<dialog class="private-account-dialog" id="privateAccountDialog"><header><div><small>PRIVAT · ARBEITSZEITKONTO</small><h2>Mein Arbeitszeitkonto</h2><p>Stempelungen werden automatisch übernommen. Anfangsstände und Korrekturen kannst du manuell ergänzen.</p></div><button type="button" data-close-private-account aria-label="Schließen"><i class="fa-solid fa-xmark"></i></button></header><section class="private-account-summary"><span><small>ERFASSTE ARBEITSZEIT</small><strong data-account-stamped>0 h 0 min</strong></span><span><small>MANUELLE KORREKTUREN</small><strong data-account-manual>0 h 0 min</strong></span><span><small>ANGERECHNETE ABWESENHEIT</small><strong data-account-absence>0 h 0 min</strong></span><span><small>AKTUELLER SALDO</small><strong data-account-balance>0 h 0 min</strong></span><span><small>MONATSSOLL</small><strong data-account-target>0 h 0 min</strong></span><span><small>SOLL BIS HEUTE</small><strong data-account-target-due>0 h 0 min</strong></span></section><p class="private-account-model" data-account-model></p><form class="private-account-form"><label>Datum<input name="date" type="date" required></label><label>Kategorie<select name="entryType"><option value="time_correction">Zeitkorrektur</option><option value="opening_balance">Anfangssaldo</option><option value="manual_work">Manuell erfasste Arbeitszeit</option></select></label><label>Art<select name="direction"><option value="1">Guthaben hinzufügen</option><option value="-1">Stunden abziehen</option></select></label><label>Stunden<input name="hours" type="number" min="0" max="9999" value="0" required></label><label>Minuten<input name="minutes" type="number" min="0" max="59" value="0" required></label><label>Notiz<input name="note" type="text" maxlength="80" placeholder="z. B. Anfangsstand oder Korrektur"></label><button type="submit"><i class="fa-solid fa-plus"></i> Im Arbeitszeitkonto speichern</button></form><section class="private-account-list" data-account-list></section></dialog>`);
    const dialog = document.getElementById("privateAccountDialog"); const form = dialog.querySelector("form"); form.elements.date.value = currentDate(); form.insertAdjacentHTML("beforeend", '<p data-account-save-status role="status" aria-live="polite" hidden></p>'); const saveStatus = form.querySelector("[data-account-save-status]"); const showSaveStatus = (message) => { saveStatus.textContent = message; saveStatus.hidden = !message; }; dialog.querySelector(".private-account-summary").insertAdjacentHTML("afterend", `<label class="private-account-period"><i class="fa-regular fa-calendar"></i><span>Monatsarchiv</span><input type="month" data-account-month-picker aria-label="Monat auswählen"></label><div class="private-account-export"><button type="button" data-account-csv><i class="fa-solid fa-file-csv"></i> CSV exportieren</button><button type="button" data-account-pdf><i class="fa-solid fa-file-pdf"></i> PDF speichern</button><button type="button" data-account-audit><i class="fa-solid fa-clock-rotate-left"></i> Änderungsverlauf</button></div><section class="private-account-audit" data-account-audit-list hidden></section>`); const monthPicker = dialog.querySelector("[data-account-month-picker]"); monthPicker.value = currentMonth();
    function render() { const entries = read().sort((a, b) => `${b.date}${b.id}`.localeCompare(`${a.date}${a.id}`)); const month = monthPicker.value || currentMonth(); const { stamped, manual, absenceCredit, target, targetDue, balance, extraFreeDays, normalFreeDays, fixedMonthlyTarget, scheduleBased, entries: monthEntries } = monthlyValues(month); renderHomeMonth();
      dialog.querySelector("[data-account-stamped]").textContent = format(stamped); dialog.querySelector("[data-account-manual]").textContent = format(manual, true); dialog.querySelector("[data-account-absence]").textContent = format(absenceCredit); dialog.querySelector("[data-account-target]").textContent = format(target); dialog.querySelector("[data-account-target-due]").textContent = format(targetDue); dialog.querySelector("[data-account-balance]").textContent = format(balance, true); dialog.querySelector("[data-account-balance]").classList.toggle("is-negative", balance < 0); dialog.querySelector("[data-account-model]").textContent = scheduleBased ? `Vertragsmodell: ${format(weeklyTarget())} pro Woche (${format(dailyTarget())} je Vertragstag). ${normalFreeDays} freie Tage je Montag–Sonntag sind regulär${extraFreeDays ? `; ${extraFreeDays} zusätzliche freie${extraFreeDays === 1 ? "r Tag zählt" : " Tage zählen"} als fehlende Sollzeit` : ""}. ${fixedMonthlyTarget ? `Für den Saldo gilt das feste Monatssoll von ${format(target)}. ` : ""}Urlaub und Krankheit werden angerechnet.` : "Ohne Dienstplan wird das hinterlegte Monatssoll anteilig auf Werktage verteilt."; const homeCaptured = document.getElementById("privateAccountCaptured"); const homeManual = document.getElementById("privateAccountManual"); const homeBalance = document.getElementById("privateAccountBalance"); if (homeCaptured) homeCaptured.textContent = format(stamped); if (homeManual) homeManual.textContent = `Soll ${format(targetDue)}`; if (homeBalance) { homeBalance.textContent = format(balance, true); homeBalance.classList.toggle("positive", balance >= 0); }
      dialog.querySelector("[data-account-list]").innerHTML = monthEntries.length ? monthEntries.map((entry) => { const work = isWork(entry); const typeLabel = entryType(entry) === "opening_balance" ? "Anfangssaldo" : entryType(entry) === "manual_work" ? "Manuelle Arbeitszeit" : entryType(entry) === "stamped_work" ? "Automatisch" : "Zeitkorrektur"; return `<article><span><strong>${escapeHtml(entry.note || (work ? "Arbeitszeit" : "Korrektur"))}</strong><small>${new Date(`${entry.date}T12:00:00`).toLocaleDateString(locale(), { day: "2-digit", month: "2-digit", year: "numeric" })} · ${typeLabel}${entry.pending ? " · Noch nicht synchronisiert" : ""}</small></span><b>${work ? format(entry.minutes) : format(entry.adjustment, true)}</b><span class="account-row-actions">${entry.pending ? "" : `${entry.source === "server_manual" ? "" : `<button type="button" data-edit-account="${entry.id}" aria-label="Eintrag korrigieren"><i class="fa-solid fa-pen"></i></button>`}<button type="button" data-delete-account="${entry.id}" aria-label="Eintrag löschen"><i class="fa-regular fa-trash-can"></i></button>`}</span></article>`; }).join("") : '<p class="private-import-empty">Für diesen Monat sind noch keine Arbeitszeiten vorhanden.</p>';
    }
    form.addEventListener("submit", async (event) => { event.preventDefault(); showSaveStatus(""); const hours = Number(form.elements.hours.value || 0); const minuteValue = Number(form.elements.minutes.value || 0); const value = hours * 60 + minuteValue; if (!value) return; const type = form.elements.entryType.value; const work = type === "manual_work"; if (serverMode() && value > (work ? 16 : 24) * 60) { showSaveStatus(work ? "Eine manuelle Arbeitszeit darf höchstens 16 Stunden betragen." : "Eine Zeitkorrektur darf höchstens 24 Stunden betragen."); return; } const adjustment = work ? 0 : Number(form.elements.direction.value) * value; const entry = { id: `manual-${Date.now()}`, date: form.elements.date.value, minutes: work ? value : 0, target: 0, adjustment, note: form.elements.note.value.trim() || (work ? "Manuell erfasste Arbeitszeit" : type === "opening_balance" ? "Anfangssaldo" : "Manuelle Korrektur"), source: "manual", entryType: type };
      if (serverMode()) {
        try {
          const client = window.TimeFlowWorkTimeApi.create({ storage: platform().storage });
          const previousConflict = client.getConflict?.();
          // A rejected new correction has not reached the server. The user's
          // current submission replaces that failed attempt; clock conflicts
          // and changes to existing corrections still require manual review.
          if (previousConflict?.active && ["TIME_CORRECTION", "MANUAL_ENTRY"].includes(previousConflict.localChange?.eventType) && !client.getPending?.()) await client.discardPending();
          else if (navigator.onLine !== false) { try { await client.getCurrent(); } catch (error) { if (!error.network) throw error; } }
          const result = await client.writeChange(work ? { eventType: "MANUAL_ENTRY", entryId: entry.id, date: entry.date, minutes: entry.minutes, note: entry.note } : { eventType: "TIME_CORRECTION", correctionId: entry.id, date: entry.date, adjustmentMinutes: entry.adjustment, note: entry.note });
          if (result.pending) platform().storage.setItem(SERVER_PENDING_KEY, JSON.stringify({ entry, queuedAt: new Date().toISOString() })); else { platform().storage.removeItem(SERVER_PENDING_KEY); }
          monthPicker.value = entry.date.slice(0, 7); render(); showSaveStatus(result.pending ? "Noch nicht übertragen. Die Korrektur wird bei bestehender Verbindung synchronisiert." : "Korrektur gespeichert und synchronisiert."); document.dispatchEvent(new CustomEvent("timeflow:private-account-updated")); form.elements.hours.value = "0"; form.elements.minutes.value = "0"; form.elements.note.value = ""; return;
        } catch (error) { showSaveStatus(error.status === 409 ? "Die Arbeitszeit wurde auf einem anderen Gerät geändert. Bitte den Synchronisationskonflikt lösen und die Korrektur erneut speichern." : error.status === 400 ? "Die Eingabe wurde vom Server abgelehnt. Bitte Datum und Dauer prüfen." : "Die Korrektur wurde nicht gespeichert. Bitte die Verbindung prüfen und erneut versuchen."); return; }
      }
      const entries = read(); entries.push(entry); audit("create", entry); reopenArchivedMonth(entry.date); write(entries); form.elements.hours.value = "0"; form.elements.minutes.value = "0"; form.elements.note.value = ""; render(); document.dispatchEvent(new CustomEvent("timeflow:private-account-updated")); });
    dialog.querySelector("[data-account-list]").addEventListener("click", async (event) => {
      const remove = event.target.closest("[data-delete-account]"); const edit = event.target.closest("[data-edit-account]");
      const entries = read(); const entry = entries.find((item) => item.id === (remove?.dataset.deleteAccount || edit?.dataset.editAccount));
      if (!entry) return;
      if (serverMode()) {
        if (entry.pending || entry.source === "server_session" || (entryType(entry) === "manual_work" && edit)) return;
        const client = window.TimeFlowWorkTimeApi.create({ storage: platform().storage });
        try {
          if (remove && !window.confirm("Diesen Arbeitszeiteintrag wirklich stornieren?")) return;
          let answer;
          if (edit) { const current = Math.abs(Number(entry.adjustment || 0)); answer = window.prompt("Korrigierte Dauer in Minuten:", String(current)); if (answer === null) return; if (!Number.isInteger(Number(answer)) || Number(answer) < 0 || Number(answer) > 1440) { showSaveStatus("Bitte eine ganze Minutenzahl zwischen 0 und 1440 eingeben."); return; } }
          if (navigator.onLine !== false) await client.getCurrent();
          const result = remove ? await client.writeChange({ eventType: "CORRECTION_REVOKED", correctionId: entry.id, note: "Vom Benutzer storniert" }) : await client.writeChange({ eventType: "CORRECTION_UPDATED", correctionId: entry.id, date: entry.date, adjustmentMinutes: Math.sign(Number(entry.adjustment || 1)) * Number(answer), note: `${entry.note || "Arbeitszeit"} · korrigiert` });
          render(); showSaveStatus(result.pending ? "Änderung wartet auf die Synchronisierung." : "Änderung gespeichert und synchronisiert."); document.dispatchEvent(new CustomEvent("timeflow:private-account-updated")); return;
        } catch (error) { showSaveStatus(error.status === 409 ? "Die Arbeitszeit wurde auf einem anderen Gerät geändert. Bitte den Synchronisationskonflikt lösen und erneut versuchen." : "Die Änderung wurde nicht gespeichert. Bitte erneut versuchen."); return; }
      }
      if (remove) { if (!window.confirm("Diesen Arbeitszeiteintrag wirklich löschen?")) return; audit("delete", entry, entry); reopenArchivedMonth(entry.date); write(entries.filter((item) => item.id !== entry.id)); render(); document.dispatchEvent(new CustomEvent("timeflow:private-account-updated")); return; }
      const work = isWork(entry); const current = work ? Number(entry.minutes || 0) : Math.abs(Number(entry.adjustment || 0)); const answer = window.prompt("Korrigierte Dauer in Minuten:", String(current));
      if (answer === null || !Number.isFinite(Number(answer)) || Number(answer) < 0) return;
      const before = { ...entry }; if (work) entry.minutes = Number(answer); else entry.adjustment = Math.sign(Number(entry.adjustment || 1)) * Number(answer);
      entry.note = `${entry.note || "Arbeitszeit"} · korrigiert`; audit("edit", entry, before); reopenArchivedMonth(entry.date); write(entries); render(); document.dispatchEvent(new CustomEvent("timeflow:private-account-updated"));
    });
    monthPicker.addEventListener("change", () => { render(); void refreshServerSessions(monthPicker.value).then(render); }); dialog.querySelector("[data-account-csv]").addEventListener("click", () => downloadCsv(read().filter((entry) => String(entry.date || "").startsWith(monthPicker.value)))); dialog.querySelector("[data-account-pdf]").addEventListener("click", () => printPdf(read().filter((entry) => String(entry.date || "").startsWith(monthPicker.value)))); dialog.querySelector("[data-account-audit]").addEventListener("click", () => { const list = dialog.querySelector("[data-account-audit-list]"); list.hidden = !list.hidden; const events = (readObject(AUDIT_KEY).events || []).slice().reverse(); list.innerHTML = events.length ? events.map((item) => `<article><strong>${item.action === "edit" ? "Korrigiert" : item.action === "delete" ? "Gelöscht" : "Erstellt"}</strong><span>${escapeHtml(item.date)} · ${new Date(item.at).toLocaleString(locale())}</span></article>`).join("") : "<p>Noch keine manuellen Änderungen protokolliert.</p>"; });
    dialog.querySelector("[data-close-private-account]").addEventListener("click", () => platform().dialog.close(dialog)); dialog.addEventListener("click", (event) => { if (event.target === dialog) platform().dialog.close(dialog); });
    document.addEventListener("timeflow:open-private-account", () => { render(); platform().dialog.open(dialog); void refreshServerSessions(monthPicker.value).then(render); }); document.addEventListener("timeflow:workday-updated", () => { render(); void refreshServerSessions(monthPicker.value).then(render); }); document.addEventListener("timeflow:settings-updated", render); document.addEventListener("timeflow:private-schedule-updated", render); render(); window.setTimeout(() => { render(); void refreshServerSessions(currentMonth()).then(render); }, 0);
  }
  window.TimeFlowPrivateAccount = { refreshHome: renderHomeMonth, captureCompletedWorkday, targetDueForMonth, scheduleDueForMonth, refreshServerSessions };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install); else install();
}());
