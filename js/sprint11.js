"use strict";

document.addEventListener("DOMContentLoaded", () => {
  const SETTINGS_KEY = "timeflow-settings-v1";
  const settingsPage = document.getElementById("settingsPage");
  const settingsLayout = settingsPage?.querySelector(".settings-layout");
  if (!settingsPage || !settingsLayout) return;

  document.body.insertAdjacentHTML("beforeend", `
    <dialog class="mode-onboarding" id="modeOnboarding" aria-labelledby="modeOnboardingTitle">
      <section>
        <span class="mode-onboarding-brand"><i class="fa-solid fa-stopwatch"></i></span>
        <small>Dein HourRise</small>
        <h2 id="modeOnboardingTitle">Wie möchtest du HourRise nutzen?</h2>
        <p>Du kannst den Modus später jederzeit in den Einstellungen ändern.</p>
        <div class="mode-choice-grid">
          <button type="button" data-select-mode="private">
            <span><i class="fa-solid fa-user"></i></span><strong>Privat / Einzelperson</strong>
            <small>Eigene Arbeitszeit, Dienstplan, Statistik und Abwesenheiten verwalten.</small><em>Einfach starten</em>
          </button>
          <button type="button" data-select-mode="team">
            <span><i class="fa-solid fa-people-group"></i></span><strong>Team / Unternehmen</strong>
            <small>Zusätzlich Chat, Freigaben, Rollen und gemeinsame Schichtprozesse nutzen.</small><em>Für Organisationen</em>
          </button>
        </div>
        <p class="mode-privacy-note"><i class="fa-solid fa-shield-halved"></i> Deine Auswahl wird mit deinen übrigen HourRise-Einstellungen gespeichert.</p>
      </section>
    </dialog>
  `);

  settingsLayout.insertAdjacentHTML("afterbegin", `
    <section class="settings-card mode-settings-card" aria-labelledby="modeSettingsTitle">
      <header><span class="settings-card-icon blue"><i class="fa-solid fa-users-viewfinder"></i></span><div><small>Nutzungsart</small><h2 id="modeSettingsTitle">Mein HourRise</h2></div></header>
      <p class="settings-card-copy">Wähle, ob du nur deine eigene Arbeitszeit oder zusätzlich Teamprozesse verwalten möchtest.</p>
      <div class="mode-settings-options" role="radiogroup" aria-label="Nutzungsmodus">
        <button type="button" role="radio" data-mode-setting="private" aria-checked="false"><i class="fa-solid fa-user"></i><span><strong>Privat</strong><small>Nur meine Daten</small></span><b><i class="fa-solid fa-check"></i></b></button>
        <button type="button" role="radio" data-mode-setting="team" aria-checked="false"><i class="fa-solid fa-people-group"></i><span><strong>Team</strong><small>Gemeinsam arbeiten</small></span><b><i class="fa-solid fa-check"></i></b></button>
      </div>
      <p class="mode-current-note" id="modeCurrentNote"><i class="fa-solid fa-circle-info"></i><span>Modus wird geprüft.</span></p>
    </section>
  `);

  const dialog = document.getElementById("modeOnboarding");
  const note = document.getElementById("modeCurrentNote");
  const notificationButton = document.querySelector('[data-action="notifications"]');
  const notificationList = document.getElementById("notificationList");
  let runtimeSettings = {};
  let modeSelectionLocked = false;
  let teamAccessAllowed = false;

  function updateTeamAccess(access = {}) {
    const organizationId = String(access.membership?.organization_id || "").trim();
    const hasOrganization = /^[A-Za-z0-9_-]{1,160}$/.test(organizationId);
    teamAccessAllowed = Boolean(access.allowed && hasOrganization);
    window.TimeFlowTeamAccess = access;
    document.dispatchEvent(new CustomEvent("timeflow:team-access", { detail: access }));
    document.querySelectorAll('[data-select-mode="team"], [data-mode-setting="team"]').forEach((button) => {
      // Bestätigte Mitglieder dürfen ihren eigenen Organisationskontext nutzen.
      // Verwaltungsaktionen bleiben unabhängig davon serverseitig rollenbegrenzt.
      button.hidden = false;
      button.disabled = !teamAccessAllowed;
      button.classList.toggle("is-locked", !teamAccessAllowed);
      button.setAttribute("aria-disabled", String(!teamAccessAllowed));
      const copy = button.querySelector("small");
      if (copy && !teamAccessAllowed) copy.textContent = access.invitation ? `Einladung von ${access.invitation.name} annehmen` : "Nur nach Einladung eines Unternehmens";
    });
    if (access.resolved && !teamAccessAllowed && currentMode() === "team") saveMode("private", false);
    document.dispatchEvent(new CustomEvent("timeflow:work-time-context-changed", { detail: { organizationId: teamAccessAllowed ? organizationId : null } }));
  }

  function readSettings() {
    try {
      const value = JSON.parse(window.TimeFlowPlatform.storage.getItem(SETTINGS_KEY));
      const stored = value && typeof value === "object" && !Array.isArray(value) ? value : {};
      runtimeSettings = { ...runtimeSettings, ...stored };
    } catch {
      // iPad-WebViews können lokalen Speicher einschränken. Die Auswahl bleibt
      // dann wenigstens für die aktuelle Sitzung erhalten.
    }
    return { ...runtimeSettings };
  }

  function writeSettings(settings) {
    runtimeSettings = { ...settings };
    try { window.TimeFlowPlatform.storage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {
      // Der aktive Modus funktioniert auch ohne dauerhaften Browserspeicher.
    }
  }

  function currentMode() {
    const mode = readSettings().appMode;
    return mode === "private" || mode === "team" ? mode : null;
  }

  function textFor(selector, privateText, teamText) {
    const element = document.querySelector(selector);
    if (!element) return;
    if (!element.dataset.teamText) element.dataset.teamText = teamText || element.textContent.trim();
    element.textContent = document.documentElement.classList.contains("timeflow-private-mode") ? privateText : element.dataset.teamText;
  }

  function updateNotificationCount(mode) {
    if (!notificationList || !notificationButton) return;
    const items = [...notificationList.querySelectorAll(".notification-item")];
    const teamDataEmpty = mode === "team" && document.querySelector(".team-card")?.dataset.demoRemoved === "true";
    const relevant = mode === "private" ? items.filter((item) => !item.classList.contains("chat") && !item.classList.contains("approval")) : items;
    const unread = teamDataEmpty ? 0 : relevant.filter((item) => !item.classList.contains("is-read")).length;
    const badge = notificationButton.querySelector(".notification-badge");
    if (badge) {
      badge.textContent = String(unread);
      badge.hidden = unread === 0;
    }
    notificationButton.setAttribute("aria-label", unread ? `${unread} ungelesene Benachrichtigungen` : "Keine ungelesenen Benachrichtigungen");
    const label = document.getElementById("notificationUnreadLabel");
    if (label) label.textContent = unread ? `${unread} ungelesen` : "Alles gelesen";
  }

  function adaptPeriodRows(mode) {
    document.querySelectorAll(".period-day").forEach((day) => {
      if (!day.dataset.teamHtml) day.dataset.teamHtml = day.innerHTML;
      if (mode === "team") {
        if (day.dataset.teamHtml) day.innerHTML = day.dataset.teamHtml;
        return;
      }
      const first = day.querySelector("p");
      day.querySelectorAll("p").forEach((row) => { row.hidden = row !== first; });
      if (first) {
        first.classList.add("active");
        const person = first.querySelector("span");
        if (person) person.textContent = "Mein Dienstplan";
      }
    });
  }

  function resetTeamSchedulePanels() {
    const schedule = document.getElementById("schedulePage");
    if (!schedule) return;
    const empty = '<p class="team-empty-state"><i class="fa-solid fa-calendar-xmark"></i><span>Noch keine echten Team-Dienstplandaten verbunden.</span></p>';
    schedule.querySelectorAll('[data-panel="day"], [data-panel="week"], [data-panel="month"], [data-panel="period"]').forEach((panel) => {
      panel.dataset.teamDemoReset = "true";
      panel.innerHTML = empty;
    });
    schedule.classList.add("team-data-empty");
  }

  function clearTeamDemoNotifications() {
    if (!notificationList) return;
    if (document.documentElement.dataset.teamDemoNotificationsCleared === "true") return;
    document.documentElement.dataset.teamDemoNotificationsCleared = "true";
    // Notifications are local until a real account/team feed is connected.
    // Clearing this store removes stale preview notices and their badges;
    // later real events can still add entries through sprint7.
    try {
      window.TimeFlowPlatform.storage.removeItem("timeflow-notifications-v1");
      window.TimeFlowPlatform.storage.removeItem("timeflow-notification-read-v1");
    } catch (_error) { /* storage can be unavailable in restricted WebViews */ }
    document.dispatchEvent(new CustomEvent("timeflow:clear-notifications"));
  }

  function removeTeamDemoContent() {
    document.querySelector(".approval-card")?.remove();
    document.querySelector(".for-you-card")?.remove();
    const teamCard = document.querySelector(".team-card");
    if (teamCard && !teamCard.dataset.demoRemoved) {
      teamCard.dataset.demoRemoved = "true";
      teamCard.querySelector(".count-badge")?.remove();
      const heading = teamCard.querySelector(".section-heading div");
      if (heading) heading.innerHTML = "<h2>Team-Informationen</h2><p>Aktuell liegen keine echten Teamdaten vor.</p>";
      const list = teamCard.querySelector(".team-update-list");
      if (list) list.innerHTML = '<p class="team-empty-state"><i class="fa-solid fa-users"></i><span>Noch keine Teamdaten synchronisiert.</span></p>';
    }
    const teamToday = document.querySelector(".team-today");
    if (teamToday && !teamToday.dataset.demoRemoved) {
      teamToday.dataset.demoRemoved = "true";
      teamToday.innerHTML = '<h2><i class="fa-solid fa-users"></i> Team heute</h2><p class="team-empty-state"><i class="fa-solid fa-cloud"></i><span>Es sind noch keine echten Teamdaten verbunden.</span></p>';
    }
    resetTeamSchedulePanels();
    document.querySelector(".shift-grid")?.setAttribute("hidden", "");
    document.querySelector(".month-card")?.setAttribute("hidden", "");
    clearTeamDemoNotifications();
    const chat = document.getElementById("chatPage");
    if (chat && !chat.dataset.demoRemoved) {
      chat.dataset.demoRemoved = "true";
      chat.querySelector(".chat-toolbar")?.setAttribute("hidden", "");
      chat.querySelector(".inbox-highlight")?.remove();
      const conversations = chat.querySelector(".conversation-list");
      if (conversations) conversations.innerHTML = '<p class="team-empty-state"><i class="fa-regular fa-comments"></i><span>Noch keine echten Team-Chats vorhanden.</span></p>';
      chat.querySelector(".chat-thread")?.setAttribute("hidden", "");
      chat.querySelector(".chat-demo-note")?.remove();
      chat.querySelector(".new-chat-dialog")?.remove();
    }
  }

  function removePlatformDemoHome() {
    document.querySelector(".approval-card")?.remove();
    document.querySelector(".for-you-card")?.remove();
  }

  function updateTeamSupport(isTeam) {
    const settings = document.querySelector("#settingsPage .settings-layout");
    if (!settings) return;
    const existing = settings.querySelector(".team-support-card");
    if (!isTeam) { existing?.remove(); return; }
    if (!existing) {
      settings.insertAdjacentHTML("beforeend", `<section class="settings-card team-support-card"><header><span class="settings-card-icon blue"><i class="fa-regular fa-life-ring"></i></span><div><small>SUPPORT</small><h2>Support & Feedback</h2></div></header><p class="settings-card-copy">Melde Fehler oder Ideen direkt an HourRise. Es gelten dieselben Einstellungen und Datenschutzregeln wie in deiner Einzelnutzung.</p><button type="button" data-open-team-support><i class="fa-regular fa-paper-plane"></i> Support öffnen</button></section>`);
      settings.querySelector("[data-open-team-support]")?.addEventListener("click", () => {
        document.querySelector("[data-open-support]")?.click();
      });
    }
  }

  function updateProfilePresentation(isPrivate) {
    const eyebrow = document.querySelector("#profilePage .profile-eyebrow");
    const profileCopy = document.querySelector("#profilePage .profile-page-header > div > p");
    const status = document.querySelector("#profilePage .profile-status");
    if (eyebrow) eyebrow.innerHTML = isPrivate
      ? '<i class="fa-solid fa-user"></i> Einzelnutzung'
      : '<i class="fa-solid fa-people-group"></i> Teamzugang';
    if (profileCopy) profileCopy.textContent = isPrivate
      ? "Deine persönlichen Einstellungen und lokalen Daten."
      : "Deine persönlichen Einstellungen und dein Teamzugang.";
    if (status) {
      const workStatus = document.getElementById("workStatus")?.textContent.trim();
      status.innerHTML = `<i></i> ${workStatus === "Im Dienst" ? "Im Dienst" : "Nicht im Dienst"}`;
    }
  }

  function applyMode(mode) {
    const isPrivate = mode === "private";
    document.documentElement.classList.toggle("timeflow-private-mode", isPrivate);
    document.documentElement.classList.toggle("timeflow-team-mode", !isPrivate);
    document.body.dataset.appMode = mode;
    if (!isPrivate) removeTeamDemoContent();
    else {
      document.getElementById("schedulePage")?.classList.remove("team-data-empty");
      document.querySelector(".shift-grid")?.removeAttribute("hidden");
      document.querySelector(".month-card")?.removeAttribute("hidden");
    }
    updateTeamSupport(!isPrivate);
    updateProfilePresentation(isPrivate);

    const quickActionsCard = document.querySelector(".quick-actions-card");
    if (quickActionsCard) quickActionsCard.hidden = isPrivate;

    textFor(".subtitle", "Dein persönlicher Arbeitstag im Überblick.", "Schön, dass du da bist.");
    textFor('[data-target="schedule"] .nav-text', "Dienstplan", "Dienstpläne");
    textFor("#schedulePage .schedule-header h1", "Mein Dienstplan", "Dienstpläne");
    textFor(".quick-actions-card > header p", "Urlaub und Abwesenheiten persönlich festhalten.", "Wichtige Anliegen in wenigen Sekunden erledigen.");
    textFor('[data-quick-action="vacation"] strong', "Urlaub", "Urlaub");
    textFor('[data-quick-action="vacation"] small', "Persönlich eintragen", "Antrag stellen");
    textFor('[data-quick-action="sick"] strong', "Krankheit", "Krankmeldung");
    textFor('[data-quick-action="sick"] small', "Persönlich eintragen", "Abwesenheit melden");

    const personalApprovalText = document.querySelector("[data-personal-message]");
    if (personalApprovalText) {
      personalApprovalText.textContent = isPrivate ? "Im Kalender eingetragen" : "Genehmigt";
    }

    const identityMeta = document.querySelector(".profile-identity > p");
    if (identityMeta) {
      if (!identityMeta.dataset.teamHtml) identityMeta.dataset.teamHtml = identityMeta.innerHTML;
      identityMeta.innerHTML = isPrivate ? '<span id="profileRole">Einzelperson</span> · <span id="profileDepartment">Private Nutzung</span>' : identityMeta.dataset.teamHtml;
    }

    adaptPeriodRows(mode);
    settingsPage.querySelectorAll("[data-mode-setting]").forEach((button) => {
      const selected = button.dataset.modeSetting === mode;
      button.setAttribute("aria-checked", String(selected));
      button.classList.toggle("is-selected", selected);
    });
    note.querySelector("span").textContent = isPrivate
      ? "Privatmodus aktiv: Teamfunktionen sind ausgeblendet, deine persönlichen Werkzeuge bleiben vollständig verfügbar."
      : "Teammodus aktiv: Kommunikation, Freigaben, Rollen und gemeinsame Abläufe sind sichtbar.";
    updateNotificationCount(mode);

    if (isPrivate && document.querySelector('[data-target="chat"]')?.classList.contains("active")) {
      document.querySelector('[data-target="home"]')?.click();
    }
    document.dispatchEvent(new CustomEvent("timeflow:mode-changed", { detail: { mode } }));
  }

  function saveMode(mode, announce = true) {
    if (mode !== "private" && mode !== "team") return;
    if (mode === "team" && !teamAccessAllowed) {
      const toast = document.getElementById("toast");
      if (toast) { toast.textContent = "Der Teammodus wird erst nach einer Unternehmenseinladung freigeschaltet."; toast.classList.add("is-visible"); window.setTimeout(() => toast.classList.remove("is-visible"), 3600); }
      return;
    }
    const settings = readSettings();
    settings.appMode = mode;
    writeSettings(settings);
    // Zuerst die Sperre entfernen: Selbst wenn eine nachgelagerte Anpassung auf
    // einem älteren WebView scheitert, bleibt der Nutzer nicht im Dialog hängen.
    if (dialog.open) window.TimeFlowPlatform.dialog.close(dialog);
    applyMode(mode);
    document.dispatchEvent(new CustomEvent("timeflow:settings-updated", { detail: { ...settings } }));
    if (announce) {
      const toast = document.getElementById("toast");
      if (toast) {
        toast.textContent = mode === "private" ? "Privatmodus ist jetzt aktiv." : "Teammodus ist jetzt aktiv.";
        toast.classList.add("is-visible");
        window.setTimeout(() => toast.classList.remove("is-visible"), 3200);
      }
    }
  }

  function selectModeFromEvent(event) {
    const button = event.target.closest?.("[data-select-mode]");
    if (!button || modeSelectionLocked || !dialog.open) return;
    modeSelectionLocked = true;
    saveMode(button.dataset.selectMode);
    window.setTimeout(() => { modeSelectionLocked = false; }, 350);
  }

  dialog.addEventListener("click", selectModeFromEvent);
  dialog.addEventListener("pointerup", (event) => {
    if (event.pointerType === "touch") selectModeFromEvent(event);
  });
  dialog.addEventListener("cancel", (event) => event.preventDefault());
  settingsPage.querySelectorAll("[data-mode-setting]").forEach((button) => button.addEventListener("click", () => saveMode(button.dataset.modeSetting)));
  document.addEventListener("timeflow:team-access", (event) => {
    // updateTeamAccess broadcasts the same object to other components. Do not
    // process our own broadcast again or this becomes an unbounded recursion.
    if (event.detail !== window.TimeFlowTeamAccess) updateTeamAccess(event.detail || {});
  });
  updateTeamAccess(window.TimeFlowTeamAccess || { resolved: false });

  async function loadTeamAccess() {
    try {
      const response = await fetch(new URL("api/team-access", document.baseURI), { cache: "no-store", headers: { Accept: "application/json" } });
      if (!response.ok) return updateTeamAccess({ allowed: false, resolved: true });
      const access = { ...(await response.json()), resolved: true };
      updateTeamAccess(access);
      if (access.invitation) {
        const teamButton = settingsPage.querySelector('[data-mode-setting="team"]');
        teamButton.disabled = false;
        teamButton.onclick = async (event) => {
          event.preventDefault(); event.stopImmediatePropagation();
          if (!window.confirm(`Einladung von ${access.invitation.name} annehmen und Teammodus freischalten?`)) return;
          const accepted = await fetch(new URL("api/team-access", document.baseURI), { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ action: "accept", invitationId: access.invitation.id }) });
          if (accepted.ok) { updateTeamAccess({ ...(await accepted.json()), resolved: true }); saveMode("team"); }
        };
      }
    } catch { updateTeamAccess({ allowed: false, resolved: true }); }
  }
  document.addEventListener("timeflow:session-ready", (event) => event.detail?.source === "platform" ? loadTeamAccess() : updateTeamAccess({ allowed: false }));
  document.addEventListener("timeflow:session-ready", (event) => {
    if (event.detail?.source === "platform") removePlatformDemoHome();
  });
  document.addEventListener("timeflow:session-ready", (event) => {
    const mode = currentMode();
    if (mode) applyMode(mode);
    else if (event.detail?.source !== "platform" && !dialog.open) window.TimeFlowPlatform.dialog.open(dialog);
  });
  document.addEventListener("timeflow:sync-ready", () => {
    const mode = currentMode();
    if (mode) applyMode(mode);
    else if (!dialog.open) window.TimeFlowPlatform.dialog.open(dialog);
  });
  document.addEventListener("timeflow:profile-updated", () => {
    const identityMeta = document.querySelector(".profile-identity > p");
    if (identityMeta) delete identityMeta.dataset.teamHtml;
    applyMode(currentMode() || "team");
  });
  document.addEventListener("timeflow:workday-updated", () => updateProfilePresentation(currentMode() === "private"));
  document.addEventListener("timeflow:open-settings", () => applyMode(currentMode() || "team"));
  document.addEventListener("timeflow:open-mode-selection", () => {
    if (!dialog.open) window.TimeFlowPlatform.dialog.open(dialog);
  });
  if (notificationList) new MutationObserver(() => updateNotificationCount(currentMode() || "team")).observe(notificationList, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });

  const initialMode = currentMode();
  applyMode(initialMode || "team");
});
