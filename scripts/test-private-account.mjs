import { readFile } from "node:fs/promises";
import vm from "node:vm";

const FixedDate = class extends Date {
  constructor(...args) { super(...(args.length ? args : ["2026-12-02T12:00:00Z"])); }
  static now() { return new Date("2026-12-02T12:00:00Z").getTime(); }
};

const account = await readFile(new URL("../js/private-account.js", import.meta.url), "utf8");
const home = await readFile(new URL("../js/private-home.js", import.meta.url), "utf8");
const core = await readFile(new URL("../js/script.js", import.meta.url), "utf8");

for (const marker of ["timeflow-private-account-v1", "timeflow-private-schedule-v1", "captureCompletedWorkday", "scheduleTargetForDate", "scheduleDueForMonth", "weeklyTarget", "contractualTarget", "extraFreeDays", "absenceCredit", "monthlyValues", "actualOvertimeForMonth", "renderHomeMonth", "TimeFlowPrivateAccount", "Guthaben hinzufügen", "Stunden abziehen", "data-delete-account", "timeflow:open-private-account", "monthlyTargetHours", "MONATSSOLL", "SOLL BIS HEUTE", "stamped + manual + absenceCredit - targetDue", "targetDueForMonth", "timeflow-private-account-archive-v1", "opening_balance", "time_correction", "manual_work", "Math.max(0, Number(entry.minutes || 0) - target)", "ANGERECHNETE ABWESENHEIT", "Vertragsmodell"]) {
  if (!account.includes(marker)) throw new Error(`Arbeitszeitkonto: ${marker} fehlt.`);
}
if (!home.includes('data-private-action="account"') || !home.includes('document.dispatchEvent(new CustomEvent("timeflow:open-private-account"))')) throw new Error("Das Arbeitszeitkonto fehlt im Schnellzugriff.");
if (home.includes("privateAccountCaptured") || home.includes('monthCard.querySelector(".month-stats")?.insertAdjacentHTML')) throw new Error("Das Arbeitszeitkonto wird noch auf dem Home-Screen ausgegeben.");
if (!core.includes("TimeFlowPrivateAccount?.refreshHome") || !core.includes("if (!privateMode) elements.todayHours")) throw new Error("Die Monatsübersicht wird noch mit dem Tageswert überschrieben.");

const week = [
  ["2026-08-31", "Frei"], ["2026-09-01", "Frühschicht"], ["2026-09-02", "Frühschicht"], ["2026-09-03", "Frühschicht"], ["2026-09-04", "Frühschicht"], ["2026-09-05", "Frei"], ["2026-09-06", "Frei"]
].map(([date, title]) => ({ date, title, start: /Frei/.test(title) ? "" : "07:30", end: /Frei/.test(title) ? "" : "15:00", break: /Frei/.test(title) ? 0 : 30 }));
const storage = new Map([["timeflow-private-schedule-v1", JSON.stringify(week)], ["timeflow-settings-v1", JSON.stringify({ dailyTargetMinutes: 480 })]]);
const context = {
  window: { TimeFlowPlatform: { storage: { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) } } },
  document: { readyState: "loading", addEventListener() {} }, Date: FixedDate, JSON, Map, Math, String, Number, Array, Object, RegExp, console
};
vm.runInNewContext(account, context);
const weeklyTarget = context.window.TimeFlowPrivateAccount.scheduleDueForMonth("2026-09", "2026-09-06");
if (weeklyTarget.targetDue !== 2400 || weeklyTarget.extraFreeDays !== 1 || weeklyTarget.absenceCredit !== 0) throw new Error("Bei einer Fünftagewoche muss ein dritter freier Tag in derselben Kalenderwoche als fehlende Sollzeit zählen.");
storage.set("timeflow-private-schedule-v1", JSON.stringify(week.map((entry) => entry.date === "2026-09-02" ? { ...entry, title: "Urlaub" } : entry)));
const absenceTarget = context.window.TimeFlowPrivateAccount.scheduleDueForMonth("2026-09", "2026-09-06");
if (absenceTarget.targetDue !== 2340 || absenceTarget.absenceCredit !== 420) throw new Error("Urlaub muss mit der geplanten Schichtzeit angerechnet werden; zusätzliche freie Tage bleiben davon unabhängig Minussoll.");
storage.set("timeflow-private-schedule-v1", JSON.stringify(week.map((entry) => entry.date === "2026-09-02" ? { ...entry, title: "Krank", start: "", end: "", break: 0 } : entry)));
const sickTarget = context.window.TimeFlowPrivateAccount.scheduleDueForMonth("2026-09", "2026-09-06");
if (sickTarget.targetDue !== 2400 || sickTarget.absenceCredit !== 480) throw new Error("Bei fehlender geplanter Schicht muss Krankheit ersatzweise mit dem täglichen Vertragswert angerechnet werden; zusätzliche freie Tage bleiben Minussoll.");
const twoWeeks = [
  ["2026-09-01", "Frühschicht"], ["2026-09-02", "Frühschicht"], ["2026-09-03", "Frühschicht"], ["2026-09-04", "Frühschicht"], ["2026-09-05", "Frei"], ["2026-09-06", "Frei"],
  ["2026-09-07", "Frei"], ["2026-09-08", "Frei"], ["2026-09-09", "Frühschicht"], ["2026-09-10", "Frühschicht"], ["2026-09-11", "Frühschicht"], ["2026-09-12", "Frühschicht"], ["2026-09-13", "Frühschicht"]
].map(([date, title]) => ({ date, title, start: title === "Frei" ? "" : "08:00", end: title === "Frei" ? "" : "16:00", break: title === "Frei" ? 0 : 0 }));
storage.set("timeflow-private-schedule-v1", JSON.stringify(twoWeeks));
const normalRestDays = context.window.TimeFlowPrivateAccount.scheduleDueForMonth("2026-09", "2026-09-14");
if (normalRestDays.extraFreeDays !== 0 || normalRestDays.targetDue !== 4320) throw new Error("Zwei freie Tage dürfen in jeder einzelnen Kalenderwoche ohne Minusstunden bleiben.");
storage.set("timeflow-private-schedule-v1", JSON.stringify(week));
storage.set("timeflow-settings-v1", JSON.stringify({ weeklyTargetHours: 30, regularWorkDays: 4 }));
const partTimeTarget = context.window.TimeFlowPrivateAccount.scheduleDueForMonth("2026-09", "2026-09-06");
if (partTimeTarget.targetDue !== 1800 || partTimeTarget.extraFreeDays !== 0 || partTimeTarget.normalFreeDays !== 3) throw new Error("Teilzeitvertrag: 30 Stunden auf vier Tage muss drei reguläre freie Tage berücksichtigen.");
console.log("Privates Arbeitszeitkonto: Stempelungen, Anfangsstände sowie Plus-/Minuskorrekturen sind verbunden.");

// Exercise completed server sessions through the real cache reader and totals.
// Expose the closure only in this VM; the browser's public API stays unchanged.
const serverStorage = new Map([
  ["timeflow-private-account-v1", JSON.stringify([{ id: "legacy-local", date: "2026-11-04", adjustment: 999, source: "manual", entryType: "time_correction" }])],
  ["timeflow-work-time-sessions-v1", JSON.stringify({ sessions: [
    { id: "test-session", work_date: "2026-11-04", net_minutes: 480 }
  ] })],
  ["timeflow-work-time-current-v1", JSON.stringify({ manualCorrections: [
    { id: "test-correction", date: "2026-11-04", adjustmentMinutes: -50 }
  ] })]
]);
const serverContext = {
  ...context,
  window: {
    TimeFlowWorkTimeSnapshotAuthority: () => true,
    TimeFlowPlatform: { storage: {
      getItem: (key) => serverStorage.get(key) || null,
      setItem: (key, value) => serverStorage.set(key, value)
    } }
  }
};
vm.runInNewContext(account.replace("window.TimeFlowPrivateAccount = {", "window.TimeFlowPrivateAccount = { monthlyValues,"), serverContext);
const serverTotals = serverContext.window.TimeFlowPrivateAccount.monthlyValues("2026-11");
if (serverTotals.stamped !== 480 || serverTotals.manual !== -50 || serverTotals.balance !== 430 - serverTotals.targetDue) {
  throw new Error("Serverstempelungen müssen als Arbeitszeit zählen und getrennt von Zeitkorrekturen verrechnet werden.");
}
serverStorage.set("timeflow-work-time-correction-pending-v1", JSON.stringify({ entry: { id: "old-rejected-correction", date: "2026-11-04", adjustment: -15, entryType: "time_correction" } }));
if (serverContext.window.TimeFlowPrivateAccount.monthlyValues("2026-11").manual !== -50) throw new Error("Eine abgelehnte Korrektur ohne echte Server-Warteschlange darf nicht als gespeichert erscheinen.");
serverStorage.set("timeflow-work-time-pending-v1", JSON.stringify({ change: { correctionId: "old-rejected-correction", eventType: "TIME_CORRECTION" } }));
if (serverContext.window.TimeFlowPrivateAccount.monthlyValues("2026-11").manual !== -65) throw new Error("Eine tatsächlich ausstehende Korrektur muss bis zur Synchronisierung sichtbar bleiben.");
serverStorage.set("timeflow-work-time-current-v1", JSON.stringify({ manualCorrections: [{ id: "test-correction", date: "2026-11-04", adjustmentMinutes: -50 }], manualEntries: [{ id: "manual-shift", date: "2026-11-04", minutes: 60, entryType: "manual_work" }] }));
if (serverContext.window.TimeFlowPrivateAccount.monthlyValues("2026-11").stamped !== 540) throw new Error("Manuell erfasste Arbeit muss vor dem Löschen angerechnet werden.");
serverStorage.set("timeflow-work-time-current-v1", JSON.stringify({ manualCorrections: [{ id: "test-correction", date: "2026-11-04", adjustmentMinutes: -50 }], manualEntries: [{ id: "manual-shift", date: "2026-11-04", minutes: 60, entryType: "manual_work", revoked: true }] }));
if (serverContext.window.TimeFlowPrivateAccount.monthlyValues("2026-11").stamped !== 480) throw new Error("Gelöschte manuelle Arbeit darf nicht mehr im Arbeitszeitkonto zählen.");
console.log("Serverstempelung: 480 Minuten Arbeitszeit und -50 Minuten Korrektur korrekt getrennt verrechnet.");

const auditStorage = new Map([
  ["timeflow-settings-v1", JSON.stringify({ weeklyTargetHours: 39, regularWorkDays: 5, monthlyTargetHours: 169 })],
  ["timeflow-private-schedule-v1", JSON.stringify([{ date: "2026-11-02", title: "Spätschicht", start: "14:00", end: "22:00", break: 30 }])]
]);
const auditContext = {
  ...context,
  window: { TimeFlowPlatform: { storage: { getItem: (key) => auditStorage.get(key) || null, setItem: (key, value) => auditStorage.set(key, value) } } }
};
vm.runInNewContext(account.replace("window.TimeFlowPrivateAccount = {", "window.TimeFlowPrivateAccount = { monthlyValues,"), auditContext);
const auditAccount = auditContext.window.TimeFlowPrivateAccount;
if (auditAccount.scheduleDueForMonth("2026-11").hasSchedule || auditAccount.monthlyValues("2026-11").targetDue !== 169 * 60) throw new Error("Ein einzelner importierter Tag darf das Monatssoll nicht ersetzen.");
const completeNovember = Array.from({ length: 30 }, (_, index) => {
  const date = `2026-11-${String(index + 1).padStart(2, "0")}`;
  const weekend = [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());
  return { date, title: weekend ? "Frei" : "Frühschicht", start: weekend ? "" : "08:00", end: weekend ? "" : "16:00", break: 0 };
});
auditStorage.set("timeflow-private-schedule-v1", JSON.stringify(completeNovember));
if (!auditAccount.scheduleDueForMonth("2026-11").hasSchedule) throw new Error("Ein vollständiger Monat mit 30 Tagen muss als kompletter Dienstplan erkannt werden.");
if (auditAccount.monthlyValues("2026-11").normalFreeDays !== 2) throw new Error("Die Zahl regulärer freier Tage muss im Arbeitszeitkonto angezeigt werden.");
if (auditAccount.monthlyValues("2026-11").targetDue !== 169 * 60) throw new Error("Ein vollständig geplanter Monat muss beim festen Monatssoll enden.");
const firstDaysOfDecember = ["2026-12-01", "2026-12-02", "2026-12-03"].map((date) => ({ date, title: "Frühschicht", start: "08:00", end: "16:00" }));
auditStorage.set("timeflow-settings-v1", JSON.stringify({ weeklyTargetHours: 40, regularWorkDays: 5, monthlyTargetHours: 169 }));
auditStorage.set("timeflow-private-schedule-v1", JSON.stringify(firstDaysOfDecember));
const decemberDue = auditAccount.monthlyValues("2026-12");
if (!decemberDue.scheduleBased || decemberDue.targetDue !== Math.round(169 * 60 * 2 / 23)) throw new Error("Das feste Monatssoll muss die vorliegenden Arbeitstage anteilig bestimmen.");
auditStorage.set("timeflow-private-schedule-v1", JSON.stringify(firstDaysOfDecember.map((entry) => entry.date === "2026-12-02" ? { ...entry, title: "Urlaub", start: "", end: "" } : entry)));
const decemberVacation = auditAccount.monthlyValues("2026-12");
if (decemberVacation.absenceCredit !== Math.round(169 * 60 / 23) || decemberVacation.targetDue !== decemberDue.targetDue) throw new Error("Urlaub muss beim festen Monatssoll ohne zusätzlichen Fehlbetrag angerechnet werden.");
auditStorage.set("timeflow-private-schedule-v1", JSON.stringify(firstDaysOfDecember.map((entry) => entry.date === "2026-12-02" ? { ...entry, title: "Frei", start: "", end: "" } : entry)));
if (auditAccount.monthlyValues("2026-12").targetDue !== Math.round(169 * 60 / 23)) throw new Error("Ein regulär freier Tag darf beim festen Monatssoll keinen zusätzlichen Tageswert erzeugen.");
auditStorage.set("timeflow-settings-v1", JSON.stringify({ weeklyTargetHours: 39, regularWorkDays: 5, monthlyTargetHours: 0 }));
const october = Array.from({ length: 31 }, (_, index) => {
  const date = `2026-10-${String(index + 1).padStart(2, "0")}`;
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return { date, title: weekday === 0 || weekday === 6 ? "Frei" : "Frühschicht", start: weekday === 0 || weekday === 6 ? "" : "08:00", end: weekday === 0 || weekday === 6 ? "" : "16:00", break: 0 };
});
auditStorage.set("timeflow-private-schedule-v1", JSON.stringify(october));
const beforeCorrection = auditAccount.monthlyValues("2026-10");
auditStorage.set("timeflow-private-schedule-v1", JSON.stringify(october.map((entry) => entry.date === "2026-10-03" ? { ...entry, title: "Frühschicht", start: "08:00", end: "16:00" } : entry)));
const afterCorrection = auditAccount.monthlyValues("2026-10");
if (!beforeCorrection.scheduleBased || afterCorrection.targetDue - beforeCorrection.targetDue !== 468 || afterCorrection.balance !== -afterCorrection.targetDue) throw new Error("Archivierte Monate müssen nach Dienstplanänderungen neu berechnet werden.");
console.log("Arbeitszeitkonto: unvollständiger Monatsplan und nachträgliche Archivkorrektur geprüft.");
