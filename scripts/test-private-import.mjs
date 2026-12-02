import { readFile } from "node:fs/promises";
import vm from "node:vm";

const FixedDate = class extends Date {
  constructor(...args) { super(...(args.length ? args : ["2026-12-02T12:00:00Z"])); }
  static now() { return new Date("2026-12-02T12:00:00Z").getTime(); }
};

const code = await readFile(new URL("../js/private-schedule-import.js", import.meta.url), "utf8");
const scheduleShell = await readFile(new URL("../js/sprint10.js", import.meta.url), "utf8");
const scheduleStyles = await readFile(new URL("../css/theme-personalization.css", import.meta.url), "utf8");
if (!code.includes("shifts[shifts.length - 1]") || !code.includes('visibleWeekStart = ""; renderSaved();') || !scheduleShell.includes('document.documentElement.classList.contains("timeflow-private-mode")')) throw new Error("Beim Öffnen des persönlichen Dienstplans muss die aktuelle relevante Woche statt einer alten Auswahl angezeigt werden.");
if (!code.includes('class="week-roster-table"') || !code.includes("Name / Schicht") || !scheduleStyles.includes(".week-roster-table { width: 100%")) throw new Error("Die Wochenübersicht muss alle Einträge in einer lesbaren Tabelle darstellen.");
if (!code.includes('"is-personal" : "is-colleague"') || !code.includes("${rosterRows}") || code.includes('<div class="week-list">') || code.includes('class="colleague-day-shifts"')) throw new Error("Eigene Schichten und Kollegenschichten müssen in einer einzigen gemeinsamen Tabelle stehen.");
for (const marker of ["multiple accept=", "application/pdf", "application/json", "async function readPlanFile", "json.schedule", "mehrere Dateien gleichzeitig möglich", "data-private-week=\"previous\"", "data-private-week=\"next\"", "data-absence-plan", "privateAbsenceDialog", "data-field=\"absenceType\"", "Geplante Schichtzeit wird gutgeschrieben", "absenceCreditMinutes: minutes(entry)"]) {
  if (!code.includes(marker)) throw new Error(`Mehrfach- oder Dateiformatimport fehlt: ${marker}`);
}
const memory = new Map();
const storage = { getItem: (key) => memory.has(key) ? memory.get(key) : null, setItem: (key, value) => memory.set(key, String(value)) };
const context = {
  window: { TimeFlowPlatform: { storage }, location: { href: "https://example.test/TimeFlow-PWA/index.html" }, setTimeout, clearTimeout },
  document: { readyState: "loading", currentScript: { src: "https://example.test/TimeFlow-PWA/js/private-schedule-import.js" }, addEventListener() {} },
  console, Date: FixedDate, JSON, String, Number, Array, Math, URL, setTimeout, clearTimeout
};
vm.runInNewContext(code, context);
const parse = context.window.TimeFlowPrivateScheduleParser;
const merge = context.window.TimeFlowPrivateScheduleMerge;
const importApi = context.window.TimeFlowPrivateScheduleImport;
if (!importApi || importApi.validateImportFile({ name: "plan.PNG", type: "image/png", size: 4096 }) !== "image" || importApi.validateImportFile({ name: "plan.jpg", type: "", size: 4096 }) !== "image") throw new Error("PNG/JPG-Dateien werden nicht als aktive Bildimporte akzeptiert.");
const legacyLearning = importApi.normalizeLearning({ F: "Frühschicht" });
if (legacyLearning.markers.F !== "Frühschicht") throw new Error("Bisher gelernte Dienstplan-Kürzel werden beim Ausbau des Lernens nicht übernommen.");
const learnedCorrection = importApi.rememberCorrections(legacyLearning, [{ title: "Spätschicht", recognizedTitle: "Arbeit", learningLabel: "Spätschicht B", start: "14:00", end: "22:00", recognizedTimeKey: "14:00-22:00" }]);
if (learnedCorrection.learnedCount < 2 || importApi.learnedShiftTitle(learnedCorrection.learning, "Spaetschicht B", "07:30", "15:00") !== "Spätschicht" || importApi.learnedShiftTitle(learnedCorrection.learning, "anderes Kürzel", "14:00", "22:00") !== "Spätschicht") throw new Error("Bestätigte Schichtkorrekturen werden nicht nach Kürzel und wiederkehrenden Uhrzeiten gelernt.");
const changedTime = importApi.rememberCorrections(learnedCorrection.learning, [{ title: "Frühschicht", recognizedTitle: "Frühschicht", learningLabel: "Frueh", start: "07:30", end: "15:00", recognizedTimeKey: "08:00-16:00" }]);
if (importApi.learnedShiftTitle(changedTime.learning, "anderes Kürzel", "07:30", "15:00") !== "Frühschicht") throw new Error("Korrigierte wiederkehrende Arbeitszeiten werden nicht zum Lernen verwendet.");
if (code.includes(".heic,.heif")) throw new Error("Die Dateiauswahl darf HEIC/HEIF nicht als unterstütztes Format anbieten.");
for (const stage of ["Texterkennung wird geladen …", "OCR-Worker wird erstellt …", "Erkannte Daten werden geprüft …", "OCR_MODULE_TIMEOUT_MS"]) {
  if (!code.includes(stage)) throw new Error(`Bildimport meldet die OCR-Stufe nicht sichtbar: ${stage}`);
}
if (!code.includes("parseLayout({ blocks: result.data.blocks || [] }, canvas.width)")) throw new Error("Bildlayout darf OCR-Boxen aus dem zugeschnittenen Wochenanfang nicht mit den Koordinaten des Gesamtbilds vermischen.");
if (!importApi.validEntry({ date: "2026-09-01", start: "08:00", end: "16:00", title: "Arbeit" }) || importApi.validEntry({ date: "", start: "08:00", end: "16:00", title: "Arbeit" }) || importApi.validEntry({ date: "2026-09-01", start: "29:99", end: "16:00", title: "Arbeit" })) throw new Error("Importvorschau validiert vollständige Schichten nicht korrekt.");
for (const file of [{ name: "plan.heic", type: "image/heic", size: 1 }, { name: "plan.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 1 }, { name: "large.png", type: "image/png", size: 26 * 1024 * 1024 }]) {
  try { importApi.validateImportFile(file); throw new Error(`${file.name} wurde nicht abgelehnt.`); } catch (error) { if (!error.importMessage) throw error; }
}
const savedByActiveImportPath = importApi.saveEntries(storage, [], [{ date: "2026-09-03", start: "08:00", end: "16:00", break: 30, title: "Arbeit" }]);
if (savedByActiveImportPath.length !== 1 || JSON.parse(storage.getItem("timeflow-private-schedule-v1") || "[]")[0]?.date !== "2026-09-03") throw new Error("Der aktive Importpfad speichert bestätigte Daten nicht im privaten Dienstplanmodell.");
const mergedPlans = merge([{ date: "2026-09-01", start: "08:00", end: "16:00" }], [{ date: "2026-09-01", start: "09:00", end: "17:00" }, { date: "2026-09-02", start: "08:00", end: "16:00" }]);
if (mergedPlans.length !== 2 || mergedPlans[0].start !== "09:00") throw new Error("Mehrfach-Import: neue Pläne werden nicht ergänzt oder vorhandene Tage nicht aktualisiert.");
const weekly = parse("Woche 31.08 - 06.09\nMo 31\n-\nDi 1\nHotel Rezeption\n07:30 - 15:00\nMi 2\n07.30 – 15.00\nDo 3\n0730 bis 1500\nFr 4\n7 Uhr - 15 Uhr");
if (weekly.length !== 7) throw new Error(`Wochenplan: alle 7 Tage einschließlich nicht aufgeführter freier Tage erwartet, ${weekly.length} erkannt.`);
if (weekly[1].date.slice(5) !== "09-01" || weekly[1].start !== "07:30" || weekly[1].end !== "15:00") throw new Error("Wochenplan: Datum oder Zeit falsch erkannt.");
if (weekly[5].title !== "Frei" || weekly[6].title !== "Frei" || weekly[5].note !== "Kein Einsatz im erkannten Wochenzeitraum") throw new Error("Nicht aufgeführte Tage im erkannten Zeitraum werden nicht automatisch als frei ergänzt.");
const noRange = parse("01.09.2026 Frühschicht 07:30 - 15:00\n03.09.2026 Spätschicht 14:00 - 22:00");
if (noRange.length !== 2) throw new Error("Ohne eindeutig erkannten Wochenzeitraum dürfen keine fehlenden Tage ergänzt werden.");
const table = parse("01.09.2026 | Frühschicht | 08:00 - 16:30\n2026-09-02 Spätschicht 12:00 bis 20:30");
if (table.length !== 2 || table[1].title !== "Spätschicht") throw new Error("Tabellenplan: Datum, Zeiten oder Schichtart falsch erkannt.");
const umlautlessShift = parse("03.09.2026 Spatschicht 14:00 - 22:00");
if (umlautlessShift.length !== 1 || umlautlessShift[0].title !== "Spätschicht") throw new Error("Schichtnamen: OCR-Varianten ohne Umlaute werden nicht als Spätschicht erkannt.");
const freeMarkers = parse("03.09.2026 F\n04.09.2026 A\n05.09.2026 frei");
if (freeMarkers.length !== 3 || freeMarkers.some((entry) => entry.title !== "Frei" || entry.start || entry.end)) throw new Error("Freie Tage: leeres Zeitfeld, A, F oder Frei werden nicht korrekt behandelt.");
const absences = parse("06.09.2026 -\n07.09.2026 OFF\n08.09.2026 U\n09.09.2026 Krank\n10.09.2026 Nachtschicht 22:00 - 06:00");
if (absences.length !== 5 || absences[2].title !== "Urlaub" || absences[3].title !== "Krank" || absences[4].start !== "22:00") throw new Error("Weitere Tabellenmarker oder Nachtschichten werden nicht korrekt erkannt.");
const layout = context.window.TimeFlowPrivateScheduleLayoutParser;
const word = (text, x, y) => ({ text, bbox: { x0: x, y0: y, x1: x + 45, y1: y + 24 } });
const positioned = { blocks: [{ paragraphs: [{ lines: [{ words: [word("31.08", 400, 20), word("-", 460, 20), word("06.09", 500, 20)] }, { words: [word("Mo", 20, 100), word("31", 25, 130)] }, { words: [word("Di", 20, 220), word("1", 25, 250), word("07:30", 250, 240), word("-", 310, 240), word("15:00", 340, 240)] }, { words: [word("Mi", 20, 340), word("2", 25, 370), word("07:30", 250, 360), word("15:00", 340, 360)] }, { words: [word("Sa", 20, 460), word("5", 25, 490)] }] }] }] };
const positionedResult = layout(positioned, 600);
if (positionedResult.length !== 7 || positionedResult[0].date !== "2026-08-31" || positionedResult[0].title !== "Frei" || positionedResult[0].sourceMarker !== "__EMPTY__" || positionedResult[1].date !== "2026-09-01" || positionedResult[1].start !== "07:30" || positionedResult[5].title !== "Frei" || positionedResult[6].title !== "Frei") throw new Error("Bildlayout: ältere Kalenderwoche, freie Tage oder zeilenweise Zeiten wurden falsch zugeordnet.");
const splitContext = { ...context, window: { ...context.window } };
vm.runInNewContext(code.replace("window.TimeFlowPrivateScheduleMerge = mergeEntries;", "window.AuditSaveColleagues = saveColleagues; window.TimeFlowPrivateScheduleMerge = mergeEntries;"), splitContext);
const splitRows = [
  { date: "2026-11-02", personName: "Test Kollegin", start: "08:00", end: "12:00" },
  { date: "2026-11-02", personName: "Test Kollegin", start: "16:00", end: "20:00" }
];
const savedSplit = splitContext.window.AuditSaveColleagues(splitRows);
if (savedSplit.length !== 2) throw new Error("Zwei Kollegenschichten am selben Tag müssen beide gespeichert werden.");
const correctedSplit = splitContext.window.AuditSaveColleagues([{ ...splitRows[0], end: "13:00" }]);
if (correctedSplit.length !== 1 || correctedSplit[0].end !== "13:00") throw new Error("Ein erneuter Import muss die alten Schichten dieses Personentags ersetzen.");
const screenshotLike = { blocks: [{ paragraphs: [{ lines: [
  { words: [word("05", 350, 20), word(".", 380, 20), word("10", 390, 20), word("-", 430, 20), word("11", 450, 20), word(".", 480, 20), word("10", 490, 20)] },
  ...[5, 6, 7, 8, 9, 10, 11].map((day, index) => {
    const y = 100 + index * 120;
    const words = [word(String(day), 20, y)];
    if (index === 1) words.push(word("Hotel", 250, y));
    else words.push(word("14", 250, y), word("00", 278, y), word("22", 350, y), word("00", 378, y));
    if (index === 2) words.push(word("Spatschicht", 450, y));
    return { words };
  })
].map((line) => ({ ...line, words: line.words.map((item) => ({ ...item, bbox: { ...item.bbox, y1: item.bbox.y1 + 5 } })) })) }] }] };
const screenshotResult = layout(screenshotLike, 600);
if (screenshotResult.length !== 7 || screenshotResult[0].date.slice(5) !== "10-05" || screenshotResult[0].start !== "14:00" || screenshotResult[0].end !== "22:00" || screenshotResult[1].title !== "Frei" || screenshotResult[2].title !== "Spätschicht" || screenshotResult[6].date.slice(5) !== "10-11") throw new Error("Screenshot-Import: fehlende Wochentagslabels, leere Tage, getrennte Zeit-Ziffern oder Schichtname wurden nicht robust erkannt.");
storage.setItem("timeflow-profile-v1", JSON.stringify({ name: "Dimitri Benz" }));
const rosterWord = (text, x, y) => ({ text, bbox: { x0: x, y0: y, x1: x + Math.max(24, text.length * 9), y1: y + 22 } });
const rosterDays = [
  { date: "02.11", early: [["Thomas Weber", "10:00", "18:00"], ["Anastassiisa Korn…", "07:30", "15:00"]], late: ["Dimitri Benz", "14:00", "22:00"] },
  { date: "03.11", early: [["Thomas Weber", "10:00", "18:00"], ["Anastassiisa Korn…", "07:30", "15:00"]], late: ["Dimitri Benz", "14:00", "22:00"] },
  { date: "04.11", early: [["Patrick Heitbaum", "07:30", "15:00"], ["Anastassiisa Korn…", "10:00", "18:00"]], late: ["Dimitri Benz", "14:00", "22:00"] },
  { date: "05.11", early: [["Patrick Heitbaum", "07:30", "16:00"]], late: ["Dimitri Benz", "14:00", "22:00"] },
  { date: "06.11", early: [["Thomas Weber", "10:00", "18:00"], ["Patrick Heitbaum", "07:30", "15:00"]], late: ["Dimitri Benz", "14:00", "22:00"] },
  { date: "07.11", early: [["Thomas Weber", "10:00", "18:00"], ["Patrick Heitbaum", "07:30", "15:00"]], late: ["Anastassiisa Korn…", "14:00", "22:00"] },
  { date: "08.11", early: [["Thomas Weber", "10:00", "18:00"], ["Patrick Heitbaum", "07:30", "15:00"]], late: ["Anastassiisa Korn…", "14:00", "22:00"] }
];
const rosterLines = [{ words: [rosterWord("KW: 45", 5, 20)] }, ...rosterDays.map((day, index) => ({ words: [rosterWord(day.date, 338 + index * 240, 20)] })), { words: [rosterWord("Frühschicht", 4, 175)] }];
rosterDays.forEach((day, index) => {
  const x = 250 + index * 240;
  day.early.forEach(([name, start, end], row) => {
    const nameY = 225 + row * 82;
    rosterLines.push({ words: [rosterWord(name, x, nameY)] });
    rosterLines.push({ words: [rosterWord(start, x + 5, nameY + 32), rosterWord("-", x + 60, nameY + 32), rosterWord(end, x + 76, nameY + 32)] });
  });
});
rosterLines.push({ words: [rosterWord("Spätschicht", 4, 445)] });
rosterDays.forEach((day, index) => {
  const [name, start, end] = day.late;
  const x = 250 + index * 240;
  rosterLines.push({ words: [rosterWord(name, x, 478)] });
  rosterLines.push({ words: [rosterWord(start, x + 5, 510), rosterWord("-", x + 60, 510), rosterWord(end, x + 76, 510)] });
});
const rosterResult = layout({ blocks: [{ paragraphs: [{ lines: rosterLines }] }] }, 1900);
const mondayEntries = rosterResult.filter((entry) => entry.date.endsWith("-11-02"));
const tuesdayEntries = rosterResult.filter((entry) => entry.date.endsWith("-11-03"));
if (mondayEntries.length !== 3 || tuesdayEntries.length !== 3 || !mondayEntries.some((entry) => entry.personName === "Dimitri Benz" && entry.start === "14:00" && !entry.isColleague) || !tuesdayEntries.some((entry) => entry.personName === "Dimitri Benz" && entry.start === "14:00" && !entry.isColleague) || [...mondayEntries, ...tuesdayEntries].filter((entry) => entry.isColleague).length !== 4) throw new Error("Digitaler Wochenplan: Schichten von Montag und Dienstag (eigene und Kollegen) fehlen oder wurden den falschen Tagen zugeordnet.");
// Synthetic roster: a joined profile name must match a spaced name in OCR.
storage.setItem("timeflow-profile-v1", JSON.stringify({ name: "MiraMuster" }));
const anonymousDays = ["02.03", "03.03", "04.03", "05.03", "06.03", "07.03", "08.03"];
const anonymousLines = [{ words: [rosterWord("KW: 10", 4, 38)] }, ...anonymousDays.map((day, index) => ({ words: [rosterWord(day, 305 + index * 286, 38)] })), { words: [rosterWord("Frühschicht", 4, 207)] }, { words: [rosterWord("Spätschicht", 4, 480)] }];
const addAnonymousShift = (name, start, end, x, y) => {
  anonymousLines.push({ words: [rosterWord(name, x, y)] });
  anonymousLines.push({ words: [rosterWord(start, x + 7, y + 40), rosterWord("-", x + 75, y + 40), rosterWord(end, x + 95, y + 40)] });
};
anonymousDays.forEach((_day, index) => {
  const x = 280 + index * 286;
  if (index < 4) addAnonymousShift("Mira Muster", "08:00", "16:00", x, 275);
  addAnonymousShift("Klara Beispiel", "10:00", "18:00", x, index < 4 ? 378 : 275);
  addAnonymousShift("Jonas Test", "14:00", "22:00", x, 540);
  if (index === 6) addAnonymousShift("Mira Muster", "16:00", "23:00", x, 643);
});
const anonymousResult = layout({ blocks: [{ paragraphs: [{ lines: anonymousLines }] }] }, 2270);
const ownAnonymous = anonymousResult.filter((entry) => !entry.isColleague);
const colleagueAnonymous = anonymousResult.filter((entry) => entry.isColleague);
if (ownAnonymous.length !== 7 || ownAnonymous.filter((entry) => entry.start).length !== 5 || colleagueAnonymous.length !== 14) throw new Error("Anonymer Wochenplan: fünf eigene Dienste, zwei freie Tage und alle Kollegenschichten müssen erkannt werden.");
for (const date of ["2026-03-06", "2026-03-07"]) if (ownAnonymous.find((entry) => entry.date === date)?.title !== "Frei") throw new Error("Anonymer Wochenplan: nicht belegte Tage müssen frei sein.");
if (ownAnonymous.find((entry) => entry.date === "2026-03-08")?.title !== "Spätschicht" || colleagueAnonymous.find((entry) => entry.personName === "Jonas Test")?.title !== "Spätschicht") throw new Error("Anonymer Wochenplan: Schichtbezeichnungen wurden vertauscht.");
storage.setItem("timeflow-private-schedule-learning-v1:local-private-user", JSON.stringify(learnedCorrection.learning));
const rememberedPlan = parse("01.09.2026 anderes Kürzel 14:00 - 22:00\n02.09.2026 Spaetschicht B 07:30 - 15:00");
if (rememberedPlan.length !== 2 || rememberedPlan[0].title !== "Spätschicht" || rememberedPlan[1].title !== "Spätschicht") throw new Error("Gespeicherte Korrekturen zu wiederkehrenden Uhrzeiten und Dienstplan-Kürzeln werden bei späteren Importen nicht verwendet.");
console.log("Privater Dienstplan-Import: Wochen-, Tabellen-, Datums- und Zeitformate werden erkannt.");
