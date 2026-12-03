"use strict";

document.addEventListener("DOMContentLoaded", () => {
  const dashboard = document.getElementById("dashboard");
  if (!dashboard) return;

  dashboard.insertAdjacentHTML("beforeend", `
    <section id="settingsPage" class="settings-page app-page hidden" aria-labelledby="settingsTitle">
      <header class="settings-page-header">
        <button class="settings-back" type="button" data-settings-back aria-label="Zurück zum Profil"><i class="fa-solid fa-arrow-left"></i></button>
        <div><span class="settings-eyebrow"><i class="fa-solid fa-sliders"></i> Persönlich</span><h1 id="settingsTitle">Einstellungen</h1><p>HourRise so einrichten, wie dein Arbeitstag funktioniert.</p></div>
        <span class="settings-saved"><i class="fa-solid fa-check"></i> Lokal</span>
      </header>

      <section class="settings-hero" aria-labelledby="settingsHeroTitle">
        <span class="settings-hero-icon"><i class="fa-solid fa-mobile-screen-button"></i></span>
        <div><small>Deine PWA</small><h2 id="settingsHeroTitle">Bereit für deinen Arbeitstag</h2><p>Einstellungen und Arbeitszeiten bleiben auf diesem Gerät verfügbar – auch ohne Verbindung.</p></div>
        <span class="connection-state" id="settingsConnection"><i></i><b>Online</b></span>
      </section>

      <div class="settings-layout">
        <section class="settings-card" aria-labelledby="notificationSettingsTitle">
          <header><span class="settings-card-icon blue"><i class="fa-regular fa-bell"></i></span><div><small>Kommunikation</small><h2 id="notificationSettingsTitle">Benachrichtigungen</h2></div></header>
          <div class="settings-list">
            <label class="settings-toggle"><span><strong>Benachrichtigungen auf dem Gerät</strong><small>Schaltet externe Hinweise vollständig ein oder aus</small></span><input type="checkbox" data-setting="deviceNotifications"><i aria-hidden="true"></i></label>
            <label class="settings-toggle"><span><strong>Dienstplan-Erinnerungen</strong><small>Vor Beginn deiner nächsten Schicht</small></span><input type="checkbox" data-setting="shiftReminders"><i aria-hidden="true"></i></label>
            <label class="settings-toggle"><span><strong>Dienstplanänderungen</strong><small>Wenn ein Einsatz neu eingetragen, geändert oder entfernt wird</small></span><input type="checkbox" data-setting="scheduleUpdates"><i aria-hidden="true"></i></label>
            <label class="settings-toggle"><span><strong>Ausstempeln-Erinnerung</strong><small>Warnt bei ungewöhnlich langer oder überzogener Stempelung</small></span><input type="checkbox" data-setting="forgottenClockOut"><i aria-hidden="true"></i></label>
            <label class="settings-toggle"><span><strong>Chat-Nachrichten</strong><small>Neue Nachrichten aus deinem Team</small></span><input type="checkbox" data-setting="chatAlerts"><i aria-hidden="true"></i></label>
            <label class="settings-toggle"><span><strong>Freigaben und Anträge</strong><small>Statusänderungen direkt anzeigen</small></span><input type="checkbox" data-setting="approvalAlerts"><i aria-hidden="true"></i></label>
            <label class="settings-toggle"><span><strong>Sonstige Systemhinweise</strong><small>Offline-, Sicherheits- und App-Hinweise</small></span><input type="checkbox" data-setting="systemAlerts"><i aria-hidden="true"></i></label>
          </div>
        </section>

        <section class="settings-card" aria-labelledby="timeSettingsTitle">
          <header><span class="settings-card-icon mint"><i class="fa-solid fa-stopwatch"></i></span><div><small>Zeiterfassung</small><h2 id="timeSettingsTitle">Arbeitszeit</h2></div></header>
          <div class="settings-list">
            <label class="settings-select"><span><strong>Wöchentliche Sollstunden</strong><small>Maßgeblich für deine Vertragsberechnung</small></span><span class="settings-hours-input"><input type="number" inputmode="decimal" min="1" max="120" step="0.25" data-setting="weeklyTargetHours" aria-label="Wöchentliche Sollstunden"><b>Stunden</b></span></label>
            <label class="settings-select"><span><strong>Regelarbeitstage pro Woche</strong><small>Freie Tage außerhalb dieser Anzahl erzeugen eine fehlende Sollzeit</small></span><select data-setting="regularWorkDays"><option value="1">1 Tag</option><option value="2">2 Tage</option><option value="3">3 Tage</option><option value="4">4 Tage</option><option value="5">5 Tage</option><option value="6">6 Tage</option><option value="7">7 Tage</option></select></label>
            <div class="settings-select settings-contract-result"><span><strong>Ziel pro Vertragstag</strong><small>Wird aus Wochenstunden und Regelarbeitstagen berechnet</small></span><b data-contract-daily-target>8 Stunden</b></div>
            <label class="settings-select"><span><strong>Monatliche Sollstunden <em>(optional)</em></strong><small>Nur eintragen, wenn dein Arbeitsvertrag einen festen Monatswert vorgibt</small></span><span class="settings-hours-input"><input type="number" inputmode="decimal" min="0" max="744" step="0.25" data-setting="monthlyTargetHours" aria-label="Monatliche Sollstunden"><b>Stunden</b></span></label>
            <label class="settings-select"><span><strong>Automatische Pause</strong><small>Nach 6 Stunden Arbeitszeit</small></span><select data-setting="autoBreakMinutes"><option value="0">Deaktiviert</option><option value="30">30 Minuten</option><option value="45">45 Minuten</option><option value="60">60 Minuten</option></select></label>
            <label class="settings-toggle"><span><strong>Animationen reduzieren</strong><small>Ruhigere Übergänge in der gesamten App</small></span><input type="checkbox" data-setting="reducedMotion"><i aria-hidden="true"></i></label>
          </div>
          <p class="settings-effect"><i class="fa-solid fa-wand-magic-sparkles"></i><span><strong>Direkt verbunden</strong><small>Änderungen am Tagesziel und an Pausen gelten sofort auf Home und Stempeln.</small></span></p>
        </section>

        <section class="settings-card" aria-labelledby="appSettingsTitle">
          <header><span class="settings-card-icon violet"><i class="fa-solid fa-cloud-arrow-down"></i></span><div><small>Installation</small><h2 id="appSettingsTitle">App & Offline</h2></div></header>
          <div class="app-status-list">
            <div><span><i class="fa-solid fa-wifi"></i><strong>Verbindung</strong></span><em id="onlineStatus">Online</em></div>
            <div><span><i class="fa-solid fa-shield-halved"></i><strong>Offline-Modus</strong></span><em id="offlineStatus">Wird geprüft</em></div>
            <div><span><i class="fa-solid fa-code-branch"></i><strong>Installierte Version</strong></span><em>Version 1.0.1 · 0040</em></div>
          </div>
          <button class="settings-primary-button" type="button" data-check-update><i class="fa-solid fa-rotate"></i><span><strong>Auf Updates prüfen</strong><small>Letzte Prüfung: noch nicht geprüft</small></span></button>
        </section>

        <section class="settings-card" aria-labelledby="dataSettingsTitle">
          <header><span class="settings-card-icon amber"><i class="fa-solid fa-database"></i></span><div><small>Selbstbestimmt</small><h2 id="dataSettingsTitle">Daten & Datenschutz</h2></div></header>
          <p class="settings-card-copy">HourRise speichert einige Daten auf diesem Gerät und synchronisiert freigegebene Konto- und Arbeitszeitdaten geschützt. Du entscheidest getrennt über lokale Daten und Cloud-Daten.</p>
          <div class="data-actions">
            <button type="button" data-export-data><span class="data-action-icon"><i class="fa-solid fa-file-arrow-down"></i></span><span><strong>Datensicherung erstellen</strong><small>Alle lokalen HourRise-Daten als JSON</small></span><i class="fa-solid fa-chevron-right"></i></button>
            <button type="button" data-delete-cloud><span class="data-action-icon"><i class="fa-solid fa-cloud-arrow-down"></i></span><span><strong>Cloud-Daten löschen</strong><small data-delete-cloud-summary>Synchronisierte Daten und Teamzugang entfernen</small></span><i class="fa-solid fa-chevron-right"></i></button>
            <button type="button" data-restore-cloud hidden><span class="data-action-icon"><i class="fa-solid fa-clock-rotate-left"></i></span><span><strong>Private Arbeitszeit wiederherstellen</strong><small data-restore-cloud-deadline>Innerhalb der 30-Tage-Frist möglich</small></span><i class="fa-solid fa-chevron-right"></i></button>
            <button type="button" data-beta-privacy><span class="data-action-icon"><i class="fa-solid fa-shield-halved"></i></span><span><strong>Beta & Datenschutz</strong><small>Gespeicherte Daten, Grenzen und Einwilligung ansehen</small></span><i class="fa-solid fa-chevron-right"></i></button>
            <button class="danger" type="button" data-open-reset><span class="data-action-icon"><i class="fa-solid fa-trash-can"></i></span><span><strong>Lokale Daten löschen</strong><small>HourRise auf diesem Gerät zurücksetzen</small></span><i class="fa-solid fa-chevron-right"></i></button>
          </div>
        </section>
      </div>

      <section class="settings-about"><span><i class="fa-solid fa-fingerprint"></i></span><div><strong>HourRise PWA</strong><p>Version 1.0.1 · Build 0040</p></div><em>Made for better workdays</em></section>

      <dialog class="settings-dialog" id="settingsResetDialog" aria-labelledby="settingsResetTitle">
        <div class="settings-dialog-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
        <h2 id="settingsResetTitle">Lokale Daten löschen?</h2>
        <p>Profil, Chats, Einstellungen und gespeicherte Arbeitszeiten werden aus diesem Browser entfernt. Lade vorher eine Datensicherung herunter, wenn du sie behalten möchtest.</p>
        <div><button type="button" data-close-reset>Abbrechen</button><button class="confirm-reset" type="button" data-confirm-reset>Löschen</button></div>
      </dialog>
    </section>
  `);

  const SETTINGS_KEY = "timeflow-settings-v1";
  const MONTHLY_TARGETS_KEY = "timeflow-monthly-targets-v1";
  const LEGACY_PREFERENCES_KEY = "timeflow-profile-preferences-v1";
  const defaults = {
    deviceNotifications: true,
    shiftReminders: true,
    scheduleUpdates: true,
    forgottenClockOut: true,
    chatAlerts: true,
    approvalAlerts: true,
    systemAlerts: true,
    weeklyTargetHours: 40,
    regularWorkDays: 5,
    dailyTargetMinutes: 480,
    monthlyTargetHours: 160,
    autoBreakMinutes: 30,
    autoBreakAfterMinutes: 360,
    reducedMotion: false
  };
  const page = document.getElementById("settingsPage");
  const resetDialog = document.getElementById("settingsResetDialog");
  const connection = document.getElementById("settingsConnection");
  const onlineStatus = document.getElementById("onlineStatus");
  const offlineStatus = document.getElementById("offlineStatus");
  let settings = loadSettings();

  function parseStored(key) {
    try {
      const value = JSON.parse(window.TimeFlowPlatform.storage.getItem(key));
      return value && typeof value === "object" ? value : {};
    } catch {
      return {};
    }
  }

  function normalizeContractSettings(value, persisted = {}) {
    const regularWorkDays = Math.max(1, Math.min(7, Math.round(Number(value.regularWorkDays || 5))));
    const legacyDaily = Number(persisted.dailyTargetMinutes);
    const persistedWeekly = Number(persisted.weeklyTargetHours);
    const weeklyTargetHours = Math.max(1, Math.min(120, persistedWeekly || (legacyDaily ? legacyDaily * regularWorkDays / 60 : Number(value.weeklyTargetHours || defaults.weeklyTargetHours))));
    return { ...value, weeklyTargetHours, regularWorkDays, dailyTargetMinutes: Math.round(weeklyTargetHours * 60 / regularWorkDays) };
  }

  function loadSettings() {
    const persisted = parseStored(SETTINGS_KEY);
    return normalizeContractSettings({ ...defaults, ...parseStored(LEGACY_PREFERENCES_KEY), ...persisted }, persisted);
  }

  function saveSettings() {
    settings = normalizeContractSettings(settings, settings);
    window.TimeFlowPlatform.storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    const month = new Date().toLocaleDateString("sv-SE").slice(0, 7);
    const targets = parseStored(MONTHLY_TARGETS_KEY);
    if (Number(settings.monthlyTargetHours) > 0) targets[month] = Number(settings.monthlyTargetHours);
    else delete targets[month];
    window.TimeFlowPlatform.storage.setItem(MONTHLY_TARGETS_KEY, JSON.stringify(targets));
    window.TimeFlowPlatform.storage.setItem(LEGACY_PREFERENCES_KEY, JSON.stringify({ shiftReminders: settings.shiftReminders, chatAlerts: settings.chatAlerts }));
    applyPreferences();
    document.dispatchEvent(new CustomEvent("timeflow:settings-updated", { detail: { ...settings } }));
    notify("Einstellung wurde auf diesem Gerät gespeichert.");
  }

  function applyPreferences() {
    document.documentElement.classList.toggle("timeflow-reduced-motion", Boolean(settings.reducedMotion));
  }

  function renderControls() {
    page.querySelectorAll("[data-setting]").forEach((control) => {
      const value = settings[control.dataset.setting];
      if (control.type === "checkbox") control.checked = Boolean(value);
      else control.value = String(value);
    });
    const contractTarget = page.querySelector("[data-contract-daily-target]");
    if (contractTarget) contractTarget.textContent = `${(Number(settings.dailyTargetMinutes || 0) / 60).toLocaleString("de-DE", { maximumFractionDigits: 2 })} Stunden`;
    applyPreferences();
  }

  function notify(message) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(notify.timer);
    notify.timer = window.setTimeout(() => toast.classList.remove("is-visible"), 3200);
  }

  function updateConnection() {
    const online = navigator.onLine;
    connection.classList.toggle("is-offline", !online);
    connection.querySelector("b").textContent = online ? "Online" : "Offline";
    onlineStatus.textContent = online ? "Online" : "Offline";
    onlineStatus.classList.toggle("warning", !online);
  }

  async function updateOfflineStatus() {
    if (!("serviceWorker" in navigator)) {
      offlineStatus.textContent = "Nicht verfügbar";
      offlineStatus.classList.add("warning");
      return;
    }
    try {
      await navigator.serviceWorker.ready;
      offlineStatus.textContent = "Bereit";
      offlineStatus.classList.remove("warning");
    } catch {
      offlineStatus.textContent = "Noch nicht bereit";
      offlineStatus.classList.add("warning");
    }
  }

  function exportData() {
    const session = (() => { try { return JSON.parse(window.TimeFlowPlatform.storage.getItem("timeflow-platform-session-cache-v1") || "{}").session || {}; } catch { return {}; } })();
    const profile = (() => { try { return JSON.parse(window.TimeFlowPlatform.storage.getItem("timeflow-profile-v1") || "{}"); } catch { return {}; } })();
    const exportPayload = window.TimeFlowBackupData.createPayload(window.TimeFlowPlatform.storage, String(session.user?.email || profile.email || session.user?.id || "").trim().toLowerCase());
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: "application/json" });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `HourRise-Datensicherung-${new Date().toLocaleDateString("sv-SE")}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    notify("Deine HourRise-Datensicherung wurde erstellt.");
  }

  async function checkForUpdate(button) {
    const label = button.querySelector("small");
    button.disabled = true;
    button.classList.add("is-loading");
    label.textContent = "Prüfung läuft …";
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      if (registration) await registration.update();
      const checkedAt = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      if (registration?.waiting) {
        label.textContent = `Update bereit · geprüft um ${checkedAt} Uhr`;
        notify("Das Update wird beim nächsten vollständigen Start aktiviert. Deine laufende Nutzung bleibt unberührt.");
      } else {
        label.textContent = `Zuletzt geprüft um ${checkedAt} Uhr`;
        notify("HourRise ist auf dem aktuellen Stand.");
      }
    } catch {
      label.textContent = "Prüfung derzeit nicht möglich";
      notify("Das Update konnte gerade nicht geprüft werden.");
    } finally {
      button.disabled = false;
      button.classList.remove("is-loading");
    }
  }

  const cloudDeleteButton = page.querySelector("[data-delete-cloud]");
  const cloudDeleteSummary = page.querySelector("[data-delete-cloud-summary]");
  const cloudRestoreButton = page.querySelector("[data-restore-cloud]");
  const cloudRestoreDeadline = page.querySelector("[data-restore-cloud-deadline]");
  let supportsPrivateWorkTimeRecovery = false;

  function readableDeletionDeadline(value) {
    const deadline = new Date(value || "");
    if (Number.isNaN(deadline.getTime())) return "Innerhalb der 30-Tage-Frist möglich";
    return `Wiederherstellbar bis ${deadline.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })}`;
  }

  function renderCloudDeletionStatus(status) {
    const scheduled = Boolean(status?.scheduled && status?.deleteAfter);
    cloudRestoreButton.hidden = !scheduled;
    cloudRestoreDeadline.textContent = scheduled ? readableDeletionDeadline(status.deleteAfter) : "Innerhalb der 30-Tage-Frist möglich";
  }

  async function refreshCloudDeletionStatus() {
    try {
      const response = await fetch(new URL("api/account-data", document.baseURI), { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const result = await response.json();
      supportsPrivateWorkTimeRecovery = Object.prototype.hasOwnProperty.call(result, "privateWorkTimeDeletion");
      cloudDeleteSummary.textContent = supportsPrivateWorkTimeRecovery
        ? "Synchronisierte Daten entfernen; private Arbeitszeit 30 Tage wiederherstellbar"
        : "Synchronisierte Daten und Teamzugang entfernen";
      renderCloudDeletionStatus(result.privateWorkTimeDeletion);
    } catch {}
  }

  page.querySelectorAll("[data-setting]").forEach((control) => control.addEventListener("change", () => {
    settings[control.dataset.setting] = control.type === "checkbox" ? control.checked : Number(control.value);
    saveSettings();
    renderControls();
  }));
  document.addEventListener("timeflow:sync-restored", () => { settings = loadSettings(); renderControls(); });
  page.querySelector("[data-settings-back]").addEventListener("click", () => document.dispatchEvent(new CustomEvent("timeflow:open-profile")));
  page.querySelector("[data-check-update]").addEventListener("click", (event) => checkForUpdate(event.currentTarget));
  page.querySelector("[data-export-data]").addEventListener("click", exportData);
  cloudDeleteButton.addEventListener("click", async () => {
    const workTimeNotice = supportsPrivateWorkTimeRecovery
      ? "Deine private Arbeitszeit bleibt 30 Tage wiederherstellbar. Team-Arbeitszeiten bleiben für das Unternehmen während der Beschäftigung und danach 24 Monate erhalten."
      : "Arbeitszeiten werden durch diesen Schritt nicht gelöscht.";
    if (!window.confirm(`Cloud-Daten wirklich löschen?\n\nSofort entfernt werden dein Profil, die Synchronisierung und dein Teamzugang.\n\n${workTimeNotice}\n\nDaten auf diesem Gerät werden nicht gelöscht.`)) return;
    cloudDeleteButton.disabled = true;
    try {
      const response = await fetch(new URL("api/account-data", document.baseURI), { method: "DELETE", headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("delete_failed");
      const result = await response.json();
      renderCloudDeletionStatus(result.privateWorkTimeDeletion);
      notify(result.privateWorkTimeDeletion?.scheduled
        ? `Cloud-Daten wurden entfernt. Deine private Arbeitszeit ist bis ${new Date(result.privateWorkTimeDeletion.deleteAfter).toLocaleDateString("de-DE")} wiederherstellbar.`
        : "Deine synchronisierten Cloud-Daten wurden entfernt.");
    } catch {
      notify("Cloud-Daten konnten hier nicht gelöscht werden. Nutze dafür die geschützte Beta.");
    } finally {
      cloudDeleteButton.disabled = false;
    }
  });
  cloudRestoreButton.addEventListener("click", async () => {
    cloudRestoreButton.disabled = true;
    try {
      const response = await fetch(new URL("api/account-data", document.baseURI), { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ action: "restore_private_work_time" }) });
      if (!response.ok) throw new Error("restore_failed");
      renderCloudDeletionStatus({ scheduled: false, deleteAfter: null });
      notify("Deine private Arbeitszeit wurde wiederhergestellt.");
    } catch {
      notify("Die private Arbeitszeit konnte gerade nicht wiederhergestellt werden.");
    } finally {
      cloudRestoreButton.disabled = false;
    }
  });
  page.querySelector("[data-open-reset]").addEventListener("click", () => window.TimeFlowPlatform.dialog.open(resetDialog));
  page.querySelector("[data-close-reset]").addEventListener("click", () => window.TimeFlowPlatform.dialog.close(resetDialog));
  page.querySelector("[data-confirm-reset]").addEventListener("click", () => {
    const keys = [];
    for (const key of window.TimeFlowPlatform.storage.keys()) {
      if (key?.startsWith("timeflow-")) keys.push(key);
    }
    keys.forEach((key) => window.TimeFlowPlatform.storage.removeItem(key));
    window.TimeFlowPlatform.dialog.close(resetDialog);
    window.location.reload();
  });
  resetDialog.addEventListener("click", (event) => { if (event.target === resetDialog) window.TimeFlowPlatform.dialog.close(resetDialog); });
  window.addEventListener("online", updateConnection);
  window.addEventListener("offline", updateConnection);

  renderControls();
  updateConnection();
  updateOfflineStatus();
  refreshCloudDeletionStatus();
});
