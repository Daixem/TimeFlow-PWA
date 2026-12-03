import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { assertCleanWorkingTree, createBuildMetadata, replaceBuildPlaceholders } from "./build-metadata.mjs";

const root = new URL("../", import.meta.url);
const output = new URL("../dist/server/", import.meta.url);
const releaseBuild = process.argv.includes("--release");
if (releaseBuild) assertCleanWorkingTree(root);
const publicEntries = ["index.html", "account-setup.html", "manifest.webmanifest", "sw.js", "release-notes.json"];
const publicDirectories = ["assets", "css", "js", "vendor"];
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".gz": "application/octet-stream",
  ".webmanifest": "application/manifest+json; charset=utf-8"
};

async function collect(directory) {
  const absolute = new URL(`${directory}/`, root);
  const entries = await readdir(absolute, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const child = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(child));
    else files.push(child);
  }
  return files;
}

const files = [
  ...publicEntries,
  ...(await Promise.all(publicDirectories.map(collect))).flat()
];
const payload = {};
const buildMetadata = createBuildMetadata(root);
const buildVersion = buildMetadata.build;

for (const file of files) {
  const normalized = file.split(sep).join("/");
  const source = await readFile(new URL(normalized, root));
  const body = [".html", ".js", ".webmanifest"].includes(extname(file))
    ? Buffer.from(replaceBuildPlaceholders(source.toString("utf8"), buildMetadata))
    : source;
  payload[normalized] = {
    type: contentTypes[extname(file)] || "application/octet-stream",
    body: body.toString("base64")
  };
}

const worker = `import { handleAuth } from "./auth-router.mjs";
import { readSession } from "./auth-session.mjs";
const FILES = ${JSON.stringify(payload)};
const BUILD_METADATA = ${JSON.stringify(buildMetadata)};
const BUILD_VERSION = ${JSON.stringify(buildVersion)};
// GitHub Pages is published below this repository path. Keep the trailing
// slash and resolve only relative request paths so an index request cannot
// drop the TimeFlow-PWA base path.
const MAIN_RELEASE_ORIGIN = "https://daixem.github.io/TimeFlow-PWA/";
const SYNC_KEYS = ["timeflow-profile-v1", "timeflow-settings-v1", "timeflow-profile-preferences-v1", "timeflow-custom-background-v1", "timeflow-private-schedule-v1", "timeflow-private-schedule-learning-v1", "timeflow-private-account-v1", "timeflow-worktime-audit-v1", "timeflow-monthly-targets-v1", "timeflow-private-setup-v1", "timeflow-beta-consent-v1", "timeflow-workday-v2", "timeflow-notifications-v1", "timeflow-notification-read-v1", "timeflow-quick-actions-v1", "timeflow-sync-recovery-v1"];
const WORK_TIME_SNAPSHOT_KEYS = new Set(["timeflow-workday-v2", "timeflow-workday-history-v1", "timeflow-private-account-v1", "timeflow-worktime-audit-v1", "timeflow-work-time-current-v1", "timeflow-work-time-meta-v1", "timeflow-work-time-pending-v1", "timeflow-work-time-conflict-v1", "timeflow-work-time-correction-pending-v1", "timeflow-work-time-sessions-v1"]);

function decode(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

const RATE_WINDOWS = new Map();
// Tesseract OCR runs its bundled recognition engine as WebAssembly. Permit
// WebAssembly compilation only; keep JavaScript eval() blocked.
const SECURITY_CSP = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'";

function securityHeaders(initial = {}) {
  const headers = new Headers(initial);
  headers.set("Content-Security-Policy", SECURITY_CSP);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return headers;
}

function allowRate(user, scope, limit, intervalMs) {
  const key = scope + ":" + user.id;
  const now = Date.now();
  const entries = (RATE_WINDOWS.get(key) || []).filter((timestamp) => timestamp > now - intervalMs);
  if (entries.length >= limit) return false;
  entries.push(now);
  RATE_WINDOWS.set(key, entries);
  return true;
}

function jsonResponse(value, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: securityHeaders({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders })
  });
}

async function latestMainAsset(request, url, env) {
  if (env?.TIMEFLOW_ASSET_SOURCE === "bundled") return null;
  if (!["GET", "HEAD"].includes(request.method) || url.pathname.startsWith("/api/") || url.pathname === "/version.json") return null;
  try {
    const relativePath = url.pathname.replace(/^\\/+/, "");
    const upstreamUrl = new URL(relativePath + url.search, MAIN_RELEASE_ORIGIN);
    if (["/", "/index.html", "/sw.js"].includes(url.pathname)) upstreamUrl.searchParams.set("timeflow_release", String(Math.floor(Date.now() / 60000)));
    const upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers: { Accept: request.headers.get("Accept") || "*/*", "Cache-Control": "no-cache" },
      redirect: "follow"
    });
    if (!upstream.ok) return null;
    const headers = securityHeaders(upstream.headers);
    headers.set("X-TimeFlow-Release", "main");
    headers.set("Cache-Control", url.pathname === "/sw.js" || url.pathname === "/index.html" || url.pathname === "/version.json" ? "no-cache" : "public, max-age=300");
    return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers });
  } catch {
    return null;
  }
}

function authenticatedUser(request) {
  const id = request.headers.get("oai-authenticated-user-id");
  const email = request.headers.get("oai-authenticated-user-email");
  const encodedName = request.headers.get("oai-authenticated-user-full-name");
  const nameEncoding = request.headers.get("oai-authenticated-user-full-name-encoding");
  let name = "";
  if (encodedName && nameEncoding === "percent-encoded-utf-8") {
    try { name = decodeURIComponent(encodedName); } catch { name = ""; }
  }
  if (!name && email) name = email.split("@")[0].replace(/[._-]+/g, " ").replace(/(^|\\s)\\S/g, (letter) => letter.toUpperCase());
  return { authenticated: Boolean(id || email), id, email, name };
}

async function withCloudflareAccessIdentity(request, env, ctx) {
  if (env?.TIMEFLOW_CLOUDFLARE_ACCESS_ENABLED !== "true" && env?.HOURRISE_AUTH_ENABLED !== "true") return request;
  const headers = new Headers(request.headers);
  for (const header of ["oai-authenticated-user-id", "oai-authenticated-user-email", "oai-authenticated-user-full-name", "oai-authenticated-user-full-name-encoding"]) headers.delete(header);
  if (env?.TIMEFLOW_CLOUDFLARE_ACCESS_ENABLED !== "true") {
    const account = env?.DB ? await readSession(env.DB, request) : null;
    if (account) {
      headers.set("oai-authenticated-user-id", account.id);
      headers.set("oai-authenticated-user-email", account.email);
    }
    return new Request(request, { headers });
  }
  const identity = await ctx?.access?.getIdentity?.();
  const email = String(identity?.email || "").trim().toLowerCase();
  if (!email) return new Request(request, { headers });
  headers.set("oai-authenticated-user-id", "cf-access:" + email);
  headers.set("oai-authenticated-user-email", email);
  if (identity?.name) {
    headers.set("oai-authenticated-user-full-name", encodeURIComponent(String(identity.name)));
    headers.set("oai-authenticated-user-full-name-encoding", "percent-encoded-utf-8");
  }
  return new Request(request, { headers });
}

async function ensureSyncTable(database) {
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_user_sync (user_id TEXT PRIMARY KEY NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}', revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0), updated_at TEXT NOT NULL)").run();
}

function snapshotKeys(serverWorkTimeEnabled) { return serverWorkTimeEnabled ? SYNC_KEYS.filter((key) => !WORK_TIME_SNAPSHOT_KEYS.has(key)) : SYNC_KEYS; }

function isLearningSnapshotKey(key) {
  return typeof key === "string" && /^timeflow-private-schedule-learning-v1:[A-Za-z0-9._@:+-]{1,256}$/.test(key);
}

function isColleagueSnapshotKey(key) {
  return typeof key === "string" && /^timeflow-private-colleague-schedule-v1:[A-Za-z0-9._@:+-]{1,256}$/.test(key);
}

function validatedSnapshot(value, serverWorkTimeEnabled) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const snapshot = {};
  for (const key of Object.keys(value)) {
    if (!snapshotKeys(serverWorkTimeEnabled).includes(key) && !isLearningSnapshotKey(key) && !isColleagueSnapshotKey(key)) continue;
    const item = value[key];
    if (item && typeof item === "object") snapshot[key] = item;
  }
  return snapshot;
}

const WORK_TIME_EVENT_TYPES = new Set(["CLOCK_IN", "CLOCK_OUT", "PAUSE_START", "PAUSE_END", "TIME_CORRECTION", "ADMIN_CORRECTION", "CORRECTION_UPDATED", "CORRECTION_REVOKED", "MANUAL_ENTRY"]);

function validExpectedRevision(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

const WORK_TIME_COMMAND_FIELDS = {
  CLOCK_IN: ["eventType", "expectedRevision", "occurredAt"],
  CLOCK_OUT: ["eventType", "expectedRevision", "occurredAt"],
  PAUSE_START: ["eventType", "expectedRevision", "occurredAt"],
  PAUSE_END: ["eventType", "expectedRevision", "occurredAt"],
  TIME_CORRECTION: ["eventType", "expectedRevision", "correctionId", "date", "adjustmentMinutes", "note"],
  CORRECTION_UPDATED: ["eventType", "expectedRevision", "correctionId", "date", "adjustmentMinutes", "note"],
  CORRECTION_REVOKED: ["eventType", "expectedRevision", "correctionId", "note"],
  MANUAL_ENTRY: ["eventType", "expectedRevision", "entryId", "date", "minutes", "note"],
  ADMIN_CORRECTION: ["eventType", "expectedRevision", "userId", "correctionId", "date", "adjustmentMinutes", "note"]
};

function validWorkTimeDate(value) {
  if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validWorkTimeClock(value) {
  if (typeof value !== "string" || !/^\\d{2}:\\d{2}$/.test(value)) return false;
  const [hours, minutes] = value.split(":").map(Number);
  return hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60;
}

function validWorkTimeNote(value) {
  return typeof value === "string" && value.trim().length <= 500;
}

// Commands are deliberately narrow. In particular, the client can never send
// a replacement current-state object for a correction or manual entry.
function parsedWorkTimeCommand(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const eventType = typeof body.eventType === "string" ? body.eventType : "";
  const allowed = WORK_TIME_COMMAND_FIELDS[eventType];
  if (!allowed || !validExpectedRevision(body.expectedRevision) || Object.keys(body).some((key) => !allowed.includes(key))) return null;
  if (["CLOCK_IN", "CLOCK_OUT", "PAUSE_START", "PAUSE_END"].includes(eventType)) {
    if (body.occurredAt !== undefined && (typeof body.occurredAt !== "string" || Number.isNaN(Date.parse(body.occurredAt)) || new Date(body.occurredAt).toISOString() !== body.occurredAt)) return null;
    return { eventType, expectedRevision: body.expectedRevision, ...(body.occurredAt ? { occurredAt: body.occurredAt } : {}) };
  }
  if (eventType === "TIME_CORRECTION" || eventType === "ADMIN_CORRECTION" || eventType === "CORRECTION_UPDATED") {
    if (typeof body.correctionId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(body.correctionId) || !validWorkTimeDate(body.date) || !Number.isInteger(body.adjustmentMinutes) || body.adjustmentMinutes < -1440 || body.adjustmentMinutes > 1440 || !validWorkTimeNote(body.note)) return null;
    if (eventType === "ADMIN_CORRECTION" && (typeof body.userId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(body.userId))) return null;
    return { eventType, expectedRevision: body.expectedRevision, ...(eventType === "ADMIN_CORRECTION" ? { userId: body.userId } : {}), correctionId: body.correctionId, date: body.date, adjustmentMinutes: body.adjustmentMinutes, note: body.note.trim() };
  }
  if (eventType === "CORRECTION_REVOKED") return typeof body.correctionId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(body.correctionId) && validWorkTimeNote(body.note) ? { eventType, expectedRevision: body.expectedRevision, correctionId: body.correctionId, note: body.note.trim() } : null;
  if (!validWorkTimeDate(body.date) || typeof body.entryId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(body.entryId) || !Number.isInteger(body.minutes) || body.minutes < 1 || body.minutes > 16 * 60 || !validWorkTimeNote(body.note)) return null;
  return { eventType, expectedRevision: body.expectedRevision, entryId: body.entryId, date: body.date, minutes: body.minutes, note: body.note.trim() };
}

function storedWorkTimeState(row) {
  try {
    const value = JSON.parse(row?.state_json || "null");
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function workTimeSource(eventType, adminCorrection, offline) {
  if (adminCorrection) return "admin_correction";
  if (offline) return eventType === "PAUSE_START" || eventType === "PAUSE_END" ? "offline_pause" : "offline_clock";
  if (eventType === "CLOCK_IN" || eventType === "CLOCK_OUT") return "clock";
  if (eventType === "PAUSE_START" || eventType === "PAUSE_END") return "manual_pause";
  return "manual_entry";
}

function workTimeServerEnabled(env) {
  return env?.TIMEFLOW_WORK_TIME_SERVER_ENABLED === "true";
}

async function workTimeServerEnabledForUser(user, env) {
  if (!workTimeServerEnabled(env)) return false;
  if (env?.TIMEFLOW_WORK_TIME_ADMIN_ONLY === "true") return betaAdmin(user, env);
  return true;
}

function serverWorkTimePolicy(env) {
  const threshold = Number(env?.TIMEFLOW_WORK_TIME_AUTO_BREAK_AFTER_MINUTES);
  const minutes = Number(env?.TIMEFLOW_WORK_TIME_AUTO_BREAK_MINUTES);
  return { version: String(env?.TIMEFLOW_WORK_TIME_POLICY_VERSION || "default-v1"), automaticPauseEnabled: env?.TIMEFLOW_WORK_TIME_AUTO_BREAK_ENABLED !== "false", thresholdMinutes: Number.isInteger(threshold) && threshold > 0 ? threshold : 360, pauseMinutes: Number.isInteger(minutes) && minutes >= 0 ? minutes : 30 };
}

function serverWorkTimeState(command, currentState, now, policy) {
  const eventType = command.eventType;
  if (eventType === "CLOCK_IN") {
    if (currentState?.isWorking) return null;
    const manualCorrections = Array.isArray(currentState?.manualCorrections) ? currentState.manualCorrections : [];
    const manualEntries = Array.isArray(currentState?.manualEntries) ? currentState.manualEntries : [];
    return { isWorking: true, workStart: now, workEnd: null, isPaused: false, pauseStartedAt: null, pauseAccumulatedMs: 0, hasManualPause: false, workStartRevision: command.expectedRevision + 1, workTimePolicy: policy, ...(manualCorrections.length ? { manualCorrections } : {}), ...(manualEntries.length ? { manualEntries } : {}) };
  }
  if (eventType === "CLOCK_OUT") {
    if (!currentState?.isWorking) return null;
    if (Date.parse(now) < Date.parse(currentState.workStart)) return null;
    const pausedFor = currentState.isPaused && currentState.pauseStartedAt ? Math.max(0, Date.parse(now) - Date.parse(currentState.pauseStartedAt)) : 0;
    const manualPauseMs = Math.max(0, Number(currentState.pauseAccumulatedMs || 0)) + pausedFor;
    const grossMinutes = Math.max(0, Math.floor((Date.parse(now) - Date.parse(currentState.workStart)) / 60000));
    const activePolicy = currentState.workTimePolicy || policy;
    const automaticPauseMinutes = activePolicy.automaticPauseEnabled && grossMinutes >= activePolicy.thresholdMinutes ? activePolicy.pauseMinutes : 0;
    // Manual and automatic breaks never stack: the legally relevant deduction
    // is the larger of the recorded manual break and the server policy.
    return { ...currentState, isWorking: false, workEnd: now, isPaused: false, pauseStartedAt: null, pauseAccumulatedMs: manualPauseMs, automaticPauseMinutes };
  }
  if (eventType === "PAUSE_START") {
    if (!currentState?.isWorking || currentState.isPaused) return null;
    return { ...currentState, isPaused: true, pauseStartedAt: now, hasManualPause: true };
  }
  if (eventType === "PAUSE_END") {
    if (!currentState?.isWorking || !currentState.isPaused || !currentState.pauseStartedAt) return null;
    if (Date.parse(now) < Date.parse(currentState.pauseStartedAt)) return null;
    return { ...currentState, isPaused: false, pauseStartedAt: null, pauseAccumulatedMs: Math.max(0, Number(currentState.pauseAccumulatedMs || 0)) + Math.max(0, Date.parse(now) - Date.parse(currentState.pauseStartedAt)) };
  }
  const base = currentState ? { ...currentState } : { isWorking: false, workStart: null, workEnd: null, isPaused: false, pauseStartedAt: null, pauseAccumulatedMs: 0, hasManualPause: false };
  if (eventType === "TIME_CORRECTION" || eventType === "ADMIN_CORRECTION") {
    const corrections = Array.isArray(base.manualCorrections) ? base.manualCorrections.filter((item) => item && typeof item === "object") : [];
    if (corrections.some((item) => item.id === command.correctionId)) return null;
    return { ...base, manualCorrections: [...corrections, { id: command.correctionId, date: command.date, adjustmentMinutes: command.adjustmentMinutes, note: command.note }].slice(-366) };
  }
  if (eventType === "CORRECTION_UPDATED") {
    const corrections = Array.isArray(base.manualCorrections) ? base.manualCorrections.filter((item) => item && typeof item === "object") : [];
    const index = corrections.findIndex((item) => item.id === command.correctionId && !item.revoked);
    if (index < 0) return null;
    corrections[index] = { ...corrections[index], date: command.date, adjustmentMinutes: command.adjustmentMinutes, note: command.note, updated: true };
    return { ...base, manualCorrections: corrections };
  }
  if (eventType === "CORRECTION_REVOKED") {
    const corrections = Array.isArray(base.manualCorrections) ? base.manualCorrections.filter((item) => item && typeof item === "object") : [];
    const index = corrections.findIndex((item) => item.id === command.correctionId && !item.revoked);
    if (index >= 0) {
      corrections[index] = { ...corrections[index], revoked: true, revokeNote: command.note };
      return { ...base, manualCorrections: corrections };
    }
    const entries = Array.isArray(base.manualEntries) ? base.manualEntries.filter((item) => item && typeof item === "object") : [];
    const entryIndex = entries.findIndex((item) => item.id === command.correctionId && !item.revoked);
    if (entryIndex < 0) return null;
    entries[entryIndex] = { ...entries[entryIndex], revoked: true, revokeNote: command.note };
    return { ...base, manualEntries: entries };
  }
  const entries = Array.isArray(base.manualEntries) ? base.manualEntries.filter((item) => item && typeof item === "object") : [];
  if (entries.some((item) => item.id === command.entryId)) return null;
  return { ...base, manualEntries: [...entries, { id: command.entryId, date: command.date, minutes: command.minutes, note: command.note, entryType: "manual_work" }].slice(-366) };
}

async function ensureTeamTables(database) {
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_organizations (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)").run();
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_organization_invites (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL, email TEXT NOT NULL, invitee_name TEXT, role TEXT NOT NULL DEFAULT 'member', status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, accepted_at TEXT)").run();
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_organization_members (organization_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', joined_at TEXT NOT NULL, PRIMARY KEY (organization_id, user_id))").run();
}

async function ensureBetaTables(database) {
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_beta_invites (id TEXT PRIMARY KEY NOT NULL, token_hash TEXT UNIQUE NOT NULL, label TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, claimed_by TEXT, claimed_at TEXT, status TEXT NOT NULL DEFAULT 'pending')").run();
  await database.prepare("CREATE INDEX IF NOT EXISTS idx_timeflow_beta_invites_token_status ON timeflow_beta_invites(token_hash, status)").run();
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_beta_access (user_id TEXT PRIMARY KEY NOT NULL, invite_id TEXT, granted_at TEXT NOT NULL, revoked_at TEXT)").run();
}

async function ensureSupportTables(database) {
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_support_tickets (id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, user_email TEXT, user_name TEXT, category TEXT NOT NULL, area TEXT NOT NULL, urgency TEXT NOT NULL, description TEXT NOT NULL, screenshot_data TEXT, device_json TEXT, status TEXT NOT NULL DEFAULT 'received', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)").run();
  await database.prepare("CREATE INDEX IF NOT EXISTS idx_timeflow_support_user_updated ON timeflow_support_tickets(user_id, updated_at DESC)").run();
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_support_messages (id TEXT PRIMARY KEY NOT NULL, ticket_id TEXT NOT NULL, author_id TEXT NOT NULL, author_role TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL)").run();
}

async function ensureNotificationTables(database) {
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_push_subscriptions (user_id TEXT NOT NULL, endpoint TEXT PRIMARY KEY NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)").run();
  await database.prepare("CREATE INDEX IF NOT EXISTS idx_timeflow_push_subscriptions_user ON timeflow_push_subscriptions(user_id)").run();
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_push_preferences (user_id TEXT PRIMARY KEY NOT NULL, preferences_json TEXT NOT NULL, updated_at TEXT NOT NULL)").run();
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_push_schedule_state (user_id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, time_zone TEXT NOT NULL, updated_at TEXT NOT NULL)").run();
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_push_shifts (user_id TEXT NOT NULL, shift_key TEXT NOT NULL, shift_date TEXT NOT NULL, shift_start TEXT NOT NULL, shift_end TEXT NOT NULL, title TEXT NOT NULL, starts_at TEXT NOT NULL, sync_revision INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, shift_key))").run();
  await database.prepare("CREATE INDEX IF NOT EXISTS idx_timeflow_push_shifts_starts_at ON timeflow_push_shifts(starts_at, user_id)").run();
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_push_reminder_deliveries (user_id TEXT NOT NULL, shift_key TEXT NOT NULL, claimed_at TEXT NOT NULL, delivered_at TEXT, status TEXT NOT NULL, PRIMARY KEY (user_id, shift_key))").run();
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_push_release_state (source TEXT PRIMARY KEY NOT NULL, version TEXT NOT NULL, pending_version TEXT, pending_claimed_at TEXT, updated_at TEXT NOT NULL)").run();
}

async function ensureTeamChatTables(database) {
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_team_chat_messages (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL, sender_id TEXT NOT NULL, sender_name TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL)").run();
  await database.prepare("CREATE INDEX IF NOT EXISTS idx_timeflow_team_chat_messages_org_created ON timeflow_team_chat_messages(organization_id, created_at)").run();
  await database.prepare("CREATE TABLE IF NOT EXISTS timeflow_team_chat_reads (organization_id TEXT NOT NULL, user_id TEXT NOT NULL, last_read_at TEXT NOT NULL, PRIMARY KEY (organization_id, user_id))").run();
}

function validPushEndpoint(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "fcm.googleapis.com"
      || url.hostname === "updates.push.services.mozilla.com"
      || url.hostname === "web.push.apple.com"
      || url.hostname.endsWith(".push.apple.com")
      || url.hostname.endsWith(".notify.windows.com"));
  } catch { return false; }
}

async function userIdentityFingerprint(userId) {
  const bytes = new TextEncoder().encode(userId || "");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

async function betaAdmin(user, env) {
  if (user?.id && env?.TIMEFLOW_BETA_ADMIN_USER_FINGERPRINT
      && (await userIdentityFingerprint(user.id)) === env.TIMEFLOW_BETA_ADMIN_USER_FINGERPRINT) return true;
  const email = String(user?.email || "").trim().toLowerCase();
  if (email && env?.TIMEFLOW_BETA_ADMIN_USER_FINGERPRINT
      && (await userIdentityFingerprint("cf-access:" + email)) === env.TIMEFLOW_BETA_ADMIN_USER_FINGERPRINT) return true;
  return Boolean(email && env?.TIMEFLOW_BETA_ADMIN_EMAIL_FINGERPRINT
    && (await userIdentityFingerprint(email)) === env.TIMEFLOW_BETA_ADMIN_EMAIL_FINGERPRINT);
}

async function workTimeIdentity(user, env) {
  if (env?.TIMEFLOW_WORK_TIME_ADMIN_ONLY !== "true" || !(await betaAdmin(user, env))) return user;
  if (user?.id) return user;
  const email = String(user?.email || "").trim().toLowerCase();
  if (!email) return user;
  return { ...user, id: "admin-email-sha256:" + await userIdentityFingerprint(email) };
}
async function tokenHash(token) { const bytes = new TextEncoder().encode(token); const digest = await crypto.subtle.digest("SHA-256", bytes); return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join(""); }
function randomToken() { const bytes = new Uint8Array(24); crypto.getRandomValues(bytes); let token = btoa(String.fromCharCode(...bytes)).split("+").join("-").split("/").join("_"); while (token.endsWith("=")) token = token.slice(0, -1); return token; }

function pushB64(value) { const bytes = value instanceof Uint8Array ? value : new Uint8Array(value); let binary = ""; bytes.forEach((byte) => { binary += String.fromCharCode(byte); }); return btoa(binary).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_"); }
function pushBytes(value) { const text = String(value || "").replace(/-/g, "+").replace(/_/g, "/"); const padded = text + "=".repeat((4 - (text.length % 4)) % 4); const binary = atob(padded); const bytes = new Uint8Array(binary.length); for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index); return bytes; }
function pushConcat(...parts) { const total = parts.reduce((sum, part) => sum + part.length, 0); const result = new Uint8Array(total); let offset = 0; parts.forEach((part) => { result.set(part, offset); offset += part.length; }); return result; }
async function pushHmac(keyBytes, dataBytes) { const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return new Uint8Array(await crypto.subtle.sign("HMAC", key, dataBytes)); }
async function pushExpand(prk, info, length) { const output = new Uint8Array(length); let previous = new Uint8Array(0); let offset = 0; for (let counter = 1; offset < length; counter += 1) { previous = await pushHmac(prk, pushConcat(previous, info, new Uint8Array([counter]))); output.set(previous.slice(0, Math.min(previous.length, length - offset)), offset); offset += Math.min(previous.length, length - offset); } return output; }
function pushUint32(value) { return new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]); }
async function pushEncrypt(subscription, payload) {
  const clientPublic = pushBytes(subscription.keys.p256dh); const auth = pushBytes(subscription.keys.auth); const ephemeral = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]); const ephemeralPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey)); const clientKey = await crypto.subtle.importKey("raw", clientPublic, { name: "ECDH", namedCurve: "P-256" }, false, []); const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: clientKey }, ephemeral.privateKey, 256)); const authPrk = await pushHmac(auth, shared); const info = pushConcat(new TextEncoder().encode("WebPush: info"), new Uint8Array([0]), clientPublic, ephemeralPublic); const ikm = await pushExpand(authPrk, info, 32); const salt = crypto.getRandomValues(new Uint8Array(16)); const prk = await pushHmac(salt, ikm); const cek = await pushExpand(prk, pushConcat(new TextEncoder().encode("Content-Encoding: aes128gcm"), new Uint8Array([0])), 16); const nonce = await pushExpand(prk, pushConcat(new TextEncoder().encode("Content-Encoding: nonce"), new Uint8Array([0])), 12); const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]); const plain = pushConcat(new TextEncoder().encode(JSON.stringify(payload)), new Uint8Array([2])); const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plain)); return pushConcat(salt, pushUint32(4096), new Uint8Array([ephemeralPublic.length]), ephemeralPublic, encrypted);
}
async function pushVapidToken(endpoint, env) {
  const publicKey = String(env?.TIMEFLOW_VAPID_PUBLIC_KEY || "").trim(); const privateKey = String(env?.TIMEFLOW_VAPID_PRIVATE_KEY || "").trim(); const subject = String(env?.TIMEFLOW_VAPID_SUBJECT || "").trim(); if (!publicKey || !privateKey || !subject) throw new Error("push_not_configured"); const rawPublic = pushBytes(publicKey); if (rawPublic.length !== 65) throw new Error("invalid_vapid_public_key"); const jwk = { kty: "EC", crv: "P-256", x: pushB64(rawPublic.slice(1, 33)), y: pushB64(rawPublic.slice(33, 65)), d: pushB64(pushBytes(privateKey)), ext: true }; const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]); const header = pushB64(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))); const claims = pushB64(new TextEncoder().encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: subject }))); const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(header + "." + claims))); return header + "." + claims + "." + pushB64(signature);
}
async function sendWebPush(subscription, payload, env, delivery = {}) { const normalized = { ...subscription, keys: subscription.keys || { p256dh: subscription.p256dh, auth: subscription.auth } }; const body = await pushEncrypt(normalized, payload); const token = await pushVapidToken(subscription.endpoint, env); return fetch(subscription.endpoint, { method: "POST", headers: { TTL: String(delivery.ttl ?? 3600), Urgency: delivery.urgency || "normal", "Content-Type": "application/octet-stream", "Content-Encoding": "aes128gcm", Authorization: "vapid t=" + token + ", k=" + env.TIMEFLOW_VAPID_PUBLIC_KEY }, body }); }

function validPushTimeZone(value) {
  const timeZone = String(value || "").trim().slice(0, 80);
  if (!timeZone) return null;
  try { new Intl.DateTimeFormat("en", { timeZone }).format(new Date()); return timeZone; }
  catch { return null; }
}

function pushLocalTimeToEpoch(date, time, timeZone) {
  const match = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(String(date || ""));
  const clock = /^(\\d{2}):(\\d{2})$/.exec(String(time || ""));
  if (!match || !clock) return NaN;
  const target = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(clock[1]), Number(clock[2]));
  if (!Number.isFinite(target)) return NaN;
  const formatter = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  let candidate = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const fields = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map((part) => [part.type, part.value]));
    const observed = Date.UTC(Number(fields.year), Number(fields.month) - 1, Number(fields.day), Number(fields.hour), Number(fields.minute), Number(fields.second));
    const difference = target - observed;
    if (!difference) break;
    candidate += difference;
  }
  return candidate;
}

function normalizePushShifts(value, timeZone, now = Date.now()) {
  if (!Array.isArray(value)) return [];
  const shifts = [];
  for (const entry of value.slice(0, 500)) {
    const date = String(entry?.date || "");
    const start = String(entry?.start || "");
    const end = String(entry?.end || "");
    if (!/^(\\d{4})-(\\d{2})-(\\d{2})$/.test(date) || !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(start) || !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(end)) continue;
    const startsAt = pushLocalTimeToEpoch(date, start, timeZone);
    if (!Number.isFinite(startsAt) || start === end || startsAt < now - 14 * 86400000 || startsAt > now + 370 * 86400000) continue;
    shifts.push({ shiftKey: date + "_" + start, date, start, end, title: String(entry?.title || "Einsatz").trim().slice(0, 80) || "Einsatz", startsAt: new Date(startsAt).toISOString() });
  }
  const byKey = new Map(shifts.map((shift) => [shift.shiftKey, shift]));
  return [...byKey.values()].sort((left, right) => left.startsAt.localeCompare(right.startsAt)).slice(0, 300);
}

function pushScheduleChanges(previous, next) {
  const before = new Map(previous.map((shift) => [shift.shift_date, shift]));
  const after = new Map(next.map((shift) => [shift.date, shift]));
  const changed = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const oldShift = before.get(key); const newShift = after.get(key);
    if (!oldShift || !newShift || oldShift.shift_start !== newShift.start || oldShift.shift_end !== newShift.end || oldShift.title !== newShift.title) {
      const date = newShift?.date || oldShift?.shift_date || "";
      changed.push({ date, added: !oldShift, removed: !newShift });
    }
  }
  return changed;
}

async function sendPushToUser(database, userId, payload, env, delivery) {
  const rows = await database.prepare("SELECT endpoint, p256dh, auth FROM timeflow_push_subscriptions WHERE user_id = ?").bind(userId).all();
  let accepted = 0;
  for (const subscription of rows?.results || []) {
    try {
      const response = await sendWebPush(subscription, payload, env, delivery);
      if (response.ok) accepted += 1;
      else {
        if (response.status === 404 || response.status === 410) await database.prepare("DELETE FROM timeflow_push_subscriptions WHERE user_id = ? AND endpoint = ?").bind(userId, subscription.endpoint).run();
        else console.error(JSON.stringify({ message: "push delivery rejected", status: response.status }));
      }
    } catch (_error) { console.error(JSON.stringify({ message: "push delivery failed", reason: String(_error?.message || "unknown").slice(0, 120) })); }
  }
  return accepted;
}

async function synchronizePushSchedule(database, userId, snapshot, revision, timeZone, env) {
  await ensureNotificationTables(database);
  const current = await database.prepare("SELECT revision, time_zone FROM timeflow_push_schedule_state WHERE user_id = ?").bind(userId).first();
  const zone = validPushTimeZone(timeZone) || current?.time_zone;
  if (!zone) {
    console.error(JSON.stringify({ event: "push_schedule_sync_skipped", reason: "timezone_missing" }));
    return;
  }
  if (current && Number(current.revision) > revision) return;
  const timeZoneChanged = Boolean(current && current.time_zone !== zone);
  if (current && Number(current.revision) === revision && !timeZoneChanged) return;
  const previousRows = await database.prepare("SELECT shift_key, shift_date, shift_start, shift_end, title FROM timeflow_push_shifts WHERE user_id = ?").bind(userId).all();
  const shifts = normalizePushShifts(snapshot?.["timeflow-private-schedule-v1"], zone);
  const now = new Date().toISOString();
  const statements = [database.prepare("INSERT INTO timeflow_push_schedule_state (user_id, revision, time_zone, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET revision = excluded.revision, time_zone = excluded.time_zone, updated_at = excluded.updated_at WHERE excluded.revision > timeflow_push_schedule_state.revision OR (excluded.revision = timeflow_push_schedule_state.revision AND excluded.time_zone != timeflow_push_schedule_state.time_zone)").bind(userId, revision, zone, now)];
  for (const shift of shifts) statements.push(database.prepare("INSERT INTO timeflow_push_shifts (user_id, shift_key, shift_date, shift_start, shift_end, title, starts_at, sync_revision, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT revision FROM timeflow_push_schedule_state WHERE user_id = ?) = ? ON CONFLICT(user_id, shift_key) DO UPDATE SET shift_date = excluded.shift_date, shift_start = excluded.shift_start, shift_end = excluded.shift_end, title = excluded.title, starts_at = excluded.starts_at, sync_revision = excluded.sync_revision, updated_at = excluded.updated_at WHERE excluded.sync_revision > timeflow_push_shifts.sync_revision OR (excluded.sync_revision = timeflow_push_shifts.sync_revision AND excluded.starts_at != timeflow_push_shifts.starts_at)").bind(userId, shift.shiftKey, shift.date, shift.start, shift.end, shift.title, shift.startsAt, revision, now, userId, revision));
  statements.push(database.prepare("DELETE FROM timeflow_push_shifts WHERE user_id = ? AND sync_revision < ? AND (SELECT revision FROM timeflow_push_schedule_state WHERE user_id = ?) = ?").bind(userId, revision, userId, revision));
  await database.batch(statements);
  const latest = await database.prepare("SELECT revision FROM timeflow_push_schedule_state WHERE user_id = ?").bind(userId).first();
  if (Number(latest?.revision) !== revision) return;
  if (!current) return;
  const changed = pushScheduleChanges(previousRows?.results || [], shifts);
  if (!changed.length || timeZoneChanged || !env.TIMEFLOW_VAPID_PUBLIC_KEY || !env.TIMEFLOW_VAPID_PRIVATE_KEY || !env.TIMEFLOW_VAPID_SUBJECT) return;
  const preferenceRow = await database.prepare("SELECT preferences_json FROM timeflow_push_preferences WHERE user_id = ?").bind(userId).first();
  let preferences = {}; try { preferences = JSON.parse(preferenceRow?.preferences_json || "{}"); } catch { /* default enabled */ }
  if (preferences.deviceNotifications === false || preferences.scheduleUpdates === false) return;
  const added = changed.filter((change) => change.added).length;
  const removed = changed.filter((change) => change.removed).length;
  const updated = changed.length - added - removed;
  const parts = [];
  if (added) parts.push(added + " Einsatz" + (added === 1 ? " hinzugefügt" : "e hinzugefügt"));
  if (updated) parts.push(updated + " Einsatz" + (updated === 1 ? " geändert" : "e geändert"));
  if (removed) parts.push(removed + " Einsatz" + (removed === 1 ? " entfernt" : "e entfernt"));
  await sendPushToUser(database, userId, { title: "Dienstplan aktualisiert", body: parts.join(", ") + ". Öffne TimeFlow für die Einzelheiten.", tag: "timeflow-schedule-update-" + revision, url: "./", data: { action: "schedule" } }, env);
}

async function runScheduledShiftReminders(env, now = Date.now()) {
  if (!env?.DB || !env.TIMEFLOW_VAPID_PUBLIC_KEY || !env.TIMEFLOW_VAPID_PRIVATE_KEY || !env.TIMEFLOW_VAPID_SUBJECT) return { due: 0, sent: 0, unavailable: true };
  const database = env.DB;
  await ensureNotificationTables(database);
  const staleClaim = new Date(now - 10 * 60 * 1000).toISOString();
  await database.prepare("DELETE FROM timeflow_push_reminder_deliveries WHERE status = 'sending' AND claimed_at < ?").bind(staleClaim).run();
  const from = new Date(now).toISOString(); const to = new Date(now + 30 * 60 * 1000).toISOString();
  const due = await database.prepare("SELECT shift.user_id, shift.shift_key, shift.shift_date, shift.shift_start, shift.title, shift.starts_at, state.time_zone FROM timeflow_push_shifts AS shift JOIN timeflow_push_schedule_state AS state ON state.user_id = shift.user_id LEFT JOIN timeflow_push_reminder_deliveries AS delivery ON delivery.user_id = shift.user_id AND delivery.shift_key = shift.shift_key AND delivery.status = 'sent' WHERE shift.starts_at >= ? AND shift.starts_at <= ? AND delivery.user_id IS NULL ORDER BY shift.starts_at LIMIT 200").bind(from, to).all();
  const result = { due: due?.results?.length || 0, sent: 0, skipped: 0, failed: 0 };
  for (const shift of due?.results || []) {
    const preferenceRow = await database.prepare("SELECT preferences_json FROM timeflow_push_preferences WHERE user_id = ?").bind(shift.user_id).first();
    let preferences = {}; try { preferences = JSON.parse(preferenceRow?.preferences_json || "{}"); } catch { /* default enabled */ }
    if (preferences.deviceNotifications === false || preferences.shiftReminders === false) { result.skipped += 1; continue; }
    const subscriptions = await database.prepare("SELECT endpoint FROM timeflow_push_subscriptions WHERE user_id = ?").bind(shift.user_id).all();
    if (!subscriptions?.results?.length) { result.skipped += 1; continue; }
    const claim = await database.prepare("INSERT OR IGNORE INTO timeflow_push_reminder_deliveries (user_id, shift_key, claimed_at, delivered_at, status) VALUES (?, ?, ?, NULL, 'sending')").bind(shift.user_id, shift.shift_key, new Date(now).toISOString()).run();
    if ((claim?.meta?.changes || 0) !== 1) { result.skipped += 1; continue; }
    const date = shift.shift_date.split("-").reverse().join(".");
    const acceptedAt = new Date(now).toISOString();
    const minutesUntilStart = Math.round((Date.parse(shift.starts_at) - now) / 60000);
    console.log(JSON.stringify({ event: "shift_reminder_sending", shiftKey: shift.shift_key, timeZone: shift.time_zone, plannedStartUtc: shift.starts_at, sentAtUtc: acceptedAt, minutesUntilStart }));
    const accepted = await sendPushToUser(database, shift.user_id, { title: "Dein Dienst beginnt bald", body: "Am " + date + " beginnt dein Einsatz um " + shift.shift_start + " Uhr.", tag: "timeflow-shift-" + shift.shift_key, url: "./", data: { action: "schedule" } }, env, { ttl: 600, urgency: "high" });
    if (accepted) {
      await database.prepare("UPDATE timeflow_push_reminder_deliveries SET status = 'sent', delivered_at = ? WHERE user_id = ? AND shift_key = ? AND status = 'sending'").bind(acceptedAt, shift.user_id, shift.shift_key).run();
      result.sent += 1;
    } else {
      await database.prepare("DELETE FROM timeflow_push_reminder_deliveries WHERE user_id = ? AND shift_key = ? AND status = 'sending'").bind(shift.user_id, shift.shift_key).run();
      result.failed += 1;
    }
  }
  return result;
}

async function runPublishedReleaseNotice(env, now = Date.now()) {
  if (!env?.DB || !env.TIMEFLOW_VAPID_PUBLIC_KEY || !env.TIMEFLOW_VAPID_PRIVATE_KEY || !env.TIMEFLOW_VAPID_SUBJECT) return { releaseChecked: false, releaseNoticeSent: 0, releaseUnavailable: true };
  const database = env.DB;
  await ensureNotificationTables(database);
  const versionUrl = new URL("version.json", MAIN_RELEASE_ORIGIN);
  versionUrl.searchParams.set("timeflow_push_check", String(Math.floor(now / 60000)));
  let release;
  try {
    const response = await fetch(versionUrl, { headers: { Accept: "application/json", "Cache-Control": "no-cache" }, cache: "no-store", redirect: "follow" });
    if (!response.ok) return { releaseChecked: false, releaseNoticeSent: 0, releaseUnavailable: true };
    const metadata = await response.json();
    const version = String(metadata?.commit || "").toLowerCase();
    if (!/^[a-f0-9]{40}$/.test(version)) return { releaseChecked: false, releaseNoticeSent: 0, releaseUnavailable: true };
    release = version;
  } catch {
    return { releaseChecked: false, releaseNoticeSent: 0, releaseUnavailable: true };
  }

  const source = "github-pages-main";
  const state = await database.prepare("SELECT version, pending_version, pending_claimed_at FROM timeflow_push_release_state WHERE source = ?").bind(source).first();
  const timestamp = new Date(now).toISOString();
  if (!state) {
    await database.prepare("INSERT OR IGNORE INTO timeflow_push_release_state (source, version, pending_version, pending_claimed_at, updated_at) VALUES (?, ?, NULL, NULL, ?)").bind(source, release, timestamp).run();
    return { releaseChecked: true, releaseNoticeSent: 0, releaseBaseline: true };
  }
  if (state.version === release && !state.pending_version) return { releaseChecked: true, releaseNoticeSent: 0 };

  const staleClaim = new Date(now - 10 * 60 * 1000).toISOString();
  if (state.pending_version === release && state.pending_claimed_at && state.pending_claimed_at >= staleClaim) return { releaseChecked: true, releaseNoticeSent: 0, releasePending: true };
  if (state.pending_version && state.pending_version !== release && state.pending_claimed_at && state.pending_claimed_at >= staleClaim) return { releaseChecked: true, releaseNoticeSent: 0, releasePending: true };
  const claim = await database.prepare("UPDATE timeflow_push_release_state SET pending_version = ?, pending_claimed_at = ?, updated_at = ? WHERE source = ? AND version = ? AND (pending_version IS NULL OR pending_claimed_at < ?)").bind(release, timestamp, timestamp, source, state.version, staleClaim).run();
  if ((claim?.meta?.changes || 0) !== 1) return { releaseChecked: true, releaseNoticeSent: 0, releasePending: true };

  const users = await database.prepare("SELECT DISTINCT user_id FROM timeflow_push_subscriptions").bind().all();
  let attempted = 0;
  let accepted = 0;
  for (const item of users?.results || []) {
    const userId = String(item?.user_id || "");
    if (!userId) continue;
    const preferenceRow = await database.prepare("SELECT preferences_json FROM timeflow_push_preferences WHERE user_id = ?").bind(userId).first();
    let preferences = {}; try { preferences = JSON.parse(preferenceRow?.preferences_json || "{}"); } catch { /* default enabled */ }
    if (preferences.deviceNotifications === false || preferences.systemAlerts === false) continue;
    const subscriptions = await database.prepare("SELECT endpoint FROM timeflow_push_subscriptions WHERE user_id = ?").bind(userId).all();
    const subscriptionCount = subscriptions?.results?.length || 0;
    if (!subscriptionCount) continue;
    attempted += subscriptionCount;
    accepted += await sendPushToUser(database, userId, {
      title: "TimeFlow wurde aktualisiert",
      body: "Eine neue Version ist verfügbar. Öffne TimeFlow, damit sie geladen wird.",
      tag: "timeflow-release-" + release,
      url: "./",
      data: { action: "release", version: release }
    }, env, { ttl: 86400, urgency: "normal" });
  }

  if (!attempted || accepted > 0) {
    await database.prepare("UPDATE timeflow_push_release_state SET version = ?, pending_version = NULL, pending_claimed_at = NULL, updated_at = ? WHERE source = ? AND pending_version = ?").bind(release, new Date().toISOString(), source, release).run();
    return { releaseChecked: true, releaseNoticeSent: accepted, releaseNoticeTargets: attempted };
  }
  await database.prepare("UPDATE timeflow_push_release_state SET pending_version = NULL, pending_claimed_at = NULL, updated_at = ? WHERE source = ? AND pending_version = ?").bind(new Date().toISOString(), source, release).run();
  return { releaseChecked: true, releaseNoticeSent: 0, releaseNoticeTargets: attempted, releaseNoticeRetry: true };
}

async function betaAccess(user, env) {
  if (!user.authenticated || !env?.DB) return { allowed: false, admin: false };
  await ensureBetaTables(env.DB); if (await betaAdmin(user, env)) return { allowed: true, admin: true };
  if (!user.id) return { allowed: false, admin: false };
  const row = await env.DB.prepare("SELECT user_id FROM timeflow_beta_access WHERE user_id = ? AND revoked_at IS NULL").bind(user.id).first();
  if (row) return { allowed: true, admin: false };
  if (!user.email) return { allowed: false, admin: false };
  await ensureTeamTables(env.DB);
  const teamInvitation = await env.DB.prepare("SELECT id FROM timeflow_organization_invites WHERE lower(email) = lower(?) AND status = 'pending' ORDER BY created_at DESC LIMIT 1").bind(user.email).first();
  if (!teamInvitation) return { allowed: false, admin: false };
  await env.DB.prepare("INSERT INTO timeflow_beta_access (user_id, invite_id, granted_at, revoked_at) VALUES (?, NULL, ?, NULL) ON CONFLICT(user_id) DO UPDATE SET granted_at = excluded.granted_at, revoked_at = NULL").bind(user.id, new Date().toISOString()).run();
  return { allowed: true, admin: false };
}

async function handleBetaAccess(request, env) {
  const user = authenticatedUser(request); if (!user.authenticated) return jsonResponse({ authenticated: false, allowed: false, admin: false }, 401);
  return jsonResponse({ authenticated: true, ...(await betaAccess(user, env)), user: { id: user.id, email: user.email, name: user.name } });
}

async function handleBetaIdentityFingerprint(request) {
  const user = authenticatedUser(request);
  if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  return jsonResponse({ fingerprint: await userIdentityFingerprint(user.id) });
}

async function handleBetaInvite(request, env, url) {
  const user = authenticatedUser(request); if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503); await ensureBetaTables(env.DB);
  const token = url.searchParams.get("token") || ""; if (token.length < 20) return jsonResponse({ error: "invalid_invitation" }, 400);
  const hash = await tokenHash(token); const invite = await env.DB.prepare("SELECT id, label, expires_at, claimed_by, status FROM timeflow_beta_invites WHERE token_hash = ?").bind(hash).first();
  const valid = Boolean(invite && invite.status === "pending" && !invite.claimed_by && new Date(invite.expires_at) > new Date());
  if (request.method === "GET") return jsonResponse({ valid, invitation: valid ? { id: invite.id, label: invite.label, expiresAt: invite.expires_at } : null });
  if (request.method === "POST") {
    const origin = request.headers.get("Origin"); if (origin !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403); if (!valid) return jsonResponse({ error: "invitation_unavailable" }, 409);
    if (!allowRate(user, "beta-invite-claim", 10, 60 * 60 * 1000)) return jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "3600" });
    const claimedAt = new Date().toISOString();
    const result = await env.DB.prepare("UPDATE timeflow_beta_invites SET claimed_by = ?, claimed_at = ?, status = 'claimed' WHERE id = ? AND status = 'pending' AND claimed_by IS NULL").bind(user.id, claimedAt, invite.id).run();
    if (!result?.meta?.changes) return jsonResponse({ error: "invitation_already_claimed" }, 409);
    await env.DB.prepare("INSERT INTO timeflow_beta_access (user_id, invite_id, granted_at, revoked_at) VALUES (?, ?, ?, NULL) ON CONFLICT(user_id) DO UPDATE SET invite_id = excluded.invite_id, granted_at = excluded.granted_at, revoked_at = NULL").bind(user.id, invite.id, claimedAt).run();
    return jsonResponse({ claimed: true, allowed: true });
  }
  return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, POST" });
}

async function handleBetaInvites(request, env, url) {
  const user = authenticatedUser(request); if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  if (!env?.DB || !(await betaAdmin(user, env))) return jsonResponse({ error: "admin_required" }, 403); await ensureBetaTables(env.DB);
  if (request.method === "GET") { const rows = await env.DB.prepare("SELECT id, label, created_at, expires_at, claimed_at, status FROM timeflow_beta_invites ORDER BY created_at DESC LIMIT 100").all(); return jsonResponse({ invitations: rows?.results || [] }); }
  if (request.method === "POST") {
    const origin = request.headers.get("Origin"); if (origin !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
    if (!allowRate(user, "beta-invite-create", 20, 60 * 60 * 1000)) return jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "3600" });
    let body; try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
    const label = String(body?.label || "").trim().slice(0, 80); const days = Math.min(30, Math.max(1, Number(body?.expiresDays || 7))); if (!label) return jsonResponse({ error: "label_required" }, 400);
    const token = randomToken(); const now = new Date(); const expires = new Date(now.getTime() + days * 86400000); const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO timeflow_beta_invites (id, token_hash, label, created_by, created_at, expires_at, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')").bind(id, await tokenHash(token), label, user.id, now.toISOString(), expires.toISOString()).run();
    return jsonResponse({ invitation: { id, label, expiresAt: expires.toISOString(), url: url.origin + "/?invite=" + token } }, 201);
  }
  return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, POST" });
}

async function handleTeamAccess(request, env, url) {
  const user = authenticatedUser(request);
  if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  const access = await betaAccess(user, env);
  if (!access.allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);
  await ensureTeamTables(env.DB);
  const member = await env.DB.prepare("SELECT m.organization_id, m.role, o.name FROM timeflow_organization_members m JOIN timeflow_organizations o ON o.id = m.organization_id WHERE m.user_id = ? LIMIT 1").bind(user.id).first();
  const invite = user.email ? await env.DB.prepare("SELECT i.id, i.organization_id, i.invitee_name, i.role, o.name FROM timeflow_organization_invites i JOIN timeflow_organizations o ON o.id = i.organization_id WHERE lower(i.email) = lower(?) AND i.status = 'pending' ORDER BY i.created_at DESC LIMIT 1").bind(user.email).first() : null;
  if (request.method === "GET") {
    const membership = member || (access.admin ? { organization_id: null, role: "admin", name: "TimeFlow" } : null);
    return jsonResponse({ allowed: Boolean(member || access.admin), membership, invitation: invite || null, admin: access.admin });
  }
  if (request.method === "POST") {
    const origin = request.headers.get("Origin");
    if (origin !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
    if (!allowRate(user, "team-invitation-accept", 10, 60 * 60 * 1000)) return jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "3600" });
    let body; try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
    if (body?.action !== "accept" || !invite || body.invitationId !== invite.id) return jsonResponse({ error: "valid_invitation_required" }, 403);
    const joinedAt = new Date().toISOString();
    await env.DB.prepare("INSERT OR IGNORE INTO timeflow_organization_members (organization_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").bind(invite.organization_id, user.id, invite.role, joinedAt).run();
    await env.DB.prepare("UPDATE timeflow_organization_invites SET status = 'accepted', accepted_at = ? WHERE id = ? AND status = 'pending'").bind(joinedAt, invite.id).run();
    return jsonResponse({ allowed: true, admin: access.admin, membership: { organization_id: invite.organization_id, role: invite.role, name: invite.name }, invitation: null });
  }
  return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, POST" });
}

async function handleTeamInvites(request, env, url) {
  const user = authenticatedUser(request);
  if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  const access = await betaAccess(user, env);
  if (!env?.DB || !access.allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  await ensureBetaTables(env.DB); await ensureTeamTables(env.DB);
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  if (request.headers.get("Origin") !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
  if (!allowRate(user, "team-invite-create", 20, 60 * 60 * 1000)) return jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "3600" });
  let body; try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
  const email = String(body?.email || "").trim().toLowerCase().slice(0, 254);
  const inviteeName = String(body?.inviteeName || "").trim().slice(0, 80);
  const teamName = String(body?.teamName || "").trim().slice(0, 80);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "valid_email_required" }, 400);
  if (inviteeName.length < 2) return jsonResponse({ error: "invitee_name_required" }, 400);
  if (teamName.length < 2) return jsonResponse({ error: "team_name_required" }, 400);
  let organization = await env.DB.prepare("SELECT id, name FROM timeflow_organizations WHERE created_by = ? ORDER BY created_at ASC LIMIT 1").bind(user.id).first();
  if (!organization) {
    organization = { id: crypto.randomUUID(), name: teamName };
    await env.DB.prepare("INSERT INTO timeflow_organizations (id, name, created_by, created_at) VALUES (?, ?, ?, ?)").bind(organization.id, organization.name, user.id, new Date().toISOString()).run();
    await env.DB.prepare("INSERT INTO timeflow_organization_members (organization_id, user_id, role, joined_at) VALUES (?, ?, 'admin', ?)").bind(organization.id, user.id, new Date().toISOString()).run();
  }
  const duplicate = await env.DB.prepare("SELECT id FROM timeflow_organization_invites WHERE organization_id = ? AND lower(email) = lower(?) AND status = 'pending' LIMIT 1").bind(organization.id, email).first();
  if (duplicate) return jsonResponse({ error: "invitation_already_pending" }, 409);
  const id = crypto.randomUUID(); const createdAt = new Date().toISOString();
  await env.DB.prepare("INSERT INTO timeflow_organization_invites (id, organization_id, email, invitee_name, role, status, created_at, accepted_at) VALUES (?, ?, ?, ?, 'member', 'pending', ?, NULL)").bind(id, organization.id, email, inviteeName, createdAt).run();
  return jsonResponse({ invitation: { id, name: inviteeName, email, organizationName: organization.name, url: url.origin + "/" }, membership: { organization_id: organization.id, role: "admin", name: organization.name } }, 201);
}

async function teamChatMembership(database, userId) {
  return database.prepare("SELECT m.organization_id, m.role, o.name FROM timeflow_organization_members m JOIN timeflow_organizations o ON o.id = m.organization_id WHERE m.user_id = ? ORDER BY m.joined_at ASC LIMIT 1").bind(userId).first();
}

async function sendTeamChatPush(database, organization, senderId, senderName, env) {
  if (!env.TIMEFLOW_VAPID_PUBLIC_KEY || !env.TIMEFLOW_VAPID_PRIVATE_KEY || !env.TIMEFLOW_VAPID_SUBJECT) return;
  await ensureNotificationTables(database);
  const members = await database.prepare("SELECT user_id FROM timeflow_organization_members WHERE organization_id = ? AND user_id != ?").bind(organization.id, senderId).all();
  for (const member of members?.results || []) {
    const preferenceRow = await database.prepare("SELECT preferences_json FROM timeflow_push_preferences WHERE user_id = ?").bind(member.user_id).first();
    let preferences = {};
    try { preferences = JSON.parse(preferenceRow?.preferences_json || "{}"); } catch { /* defaults remain enabled */ }
    if (preferences.deviceNotifications === false || preferences.chatAlerts === false) continue;
    const subscriptions = await database.prepare("SELECT endpoint, p256dh, auth FROM timeflow_push_subscriptions WHERE user_id = ?").bind(member.user_id).all();
    for (const subscription of subscriptions?.results || []) {
      try {
        const response = await sendWebPush(subscription, { title: organization.name, body: senderName + " hat eine Nachricht gesendet.", tag: "timeflow-team-chat-" + organization.id, url: "./", data: { action: "chat" } }, env);
        if (response.status === 404 || response.status === 410) await database.prepare("DELETE FROM timeflow_push_subscriptions WHERE user_id = ? AND endpoint = ?").bind(member.user_id, subscription.endpoint).run();
        else if (!response.ok) console.error(JSON.stringify({ message: "team chat push rejected", status: response.status }));
      } catch (_error) {
        console.error(JSON.stringify({ message: "team chat push failed" }));
      }
    }
  }
}

async function handleTeamChat(request, env, url, ctx) {
  const user = authenticatedUser(request);
  if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  if (!(await betaAccess(user, env)).allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);
  await ensureTeamTables(env.DB);
  const membership = await teamChatMembership(env.DB, user.id);
  if (!membership) return jsonResponse({ error: "team_membership_required" }, 403);
  await ensureTeamChatTables(env.DB);
  if (request.method === "GET") {
    const [messageRows, readRow] = await Promise.all([
      env.DB.prepare("SELECT id, sender_id, sender_name, message, created_at FROM timeflow_team_chat_messages WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100").bind(membership.organization_id).all(),
      env.DB.prepare("SELECT last_read_at FROM timeflow_team_chat_reads WHERE organization_id = ? AND user_id = ?").bind(membership.organization_id, user.id).first()
    ]);
    const messages = (messageRows?.results || []).reverse();
    const unread = messages.filter((message) => message.sender_id !== user.id && (!readRow?.last_read_at || message.created_at > readRow.last_read_at)).length;
    return jsonResponse({ team: { id: membership.organization_id, name: membership.name, role: membership.role }, messages, unread });
  }
  if (request.method === "POST") {
    if (request.headers.get("Origin") !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
    if (!allowRate(user, "team-chat-message", 30, 60 * 60 * 1000)) return jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "3600" });
    let body; try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
    const message = String(body?.message || "").trim();
    if (!message || message.length > 1000) return jsonResponse({ error: "message_length_invalid" }, 400);
    const createdAt = new Date().toISOString();
    const entry = { id: crypto.randomUUID(), sender_id: user.id, sender_name: String(user.name || user.email || "Teammitglied").trim().slice(0, 80), message, created_at: createdAt };
    await env.DB.prepare("INSERT INTO timeflow_team_chat_messages (id, organization_id, sender_id, sender_name, message, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(entry.id, membership.organization_id, user.id, entry.sender_name, entry.message, entry.created_at).run();
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(sendTeamChatPush(env.DB, { id: membership.organization_id, name: membership.name }, user.id, entry.sender_name, env).catch(() => console.error(JSON.stringify({ message: "team chat push delivery failed" }))));
    return jsonResponse({ message: entry }, 201);
  }
  if (request.method === "PUT") {
    if (request.headers.get("Origin") !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
    const readAt = new Date().toISOString();
    await env.DB.prepare("INSERT INTO timeflow_team_chat_reads (organization_id, user_id, last_read_at) VALUES (?, ?, ?) ON CONFLICT(organization_id, user_id) DO UPDATE SET last_read_at = excluded.last_read_at").bind(membership.organization_id, user.id, readAt).run();
    return jsonResponse({ readAt });
  }
  return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, POST, PUT" });
}

async function handlePushPreferences(request, env, url) {
  const user = authenticatedUser(request);
  if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  if (!(await betaAccess(user, env)).allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);
  await ensureNotificationTables(env.DB);
  if (request.method === "GET") {
    const row = await env.DB.prepare("SELECT preferences_json FROM timeflow_push_preferences WHERE user_id = ?").bind(user.id).first();
    let preferences = {}; try { preferences = JSON.parse(row?.preferences_json || "{}"); } catch { /* defaults */ }
    return jsonResponse({ preferences });
  }
  if (request.method !== "PUT") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, PUT" });
  if (request.headers.get("Origin") !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
  let body; try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
  const preferences = {};
  for (const key of ["deviceNotifications", "chatAlerts", "shiftReminders", "scheduleUpdates", "forgottenClockOut", "approvalAlerts", "systemAlerts"]) {
    if (typeof body?.preferences?.[key] === "boolean") preferences[key] = body.preferences[key];
  }
  const updatedAt = new Date().toISOString();
  await env.DB.prepare("INSERT INTO timeflow_push_preferences (user_id, preferences_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET preferences_json = excluded.preferences_json, updated_at = excluded.updated_at").bind(user.id, JSON.stringify(preferences), updatedAt).run();
  return jsonResponse({ saved: true, preferences });
}

async function handlePushConfig(request, env) {
  const user = authenticatedUser(request);
  if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  const access = await betaAccess(user, env);
  if (!access.allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  const publicKey = String(env?.TIMEFLOW_VAPID_PUBLIC_KEY || "").trim();
  if (!publicKey) return jsonResponse({ error: "push_not_configured" }, 404);
  return jsonResponse({ publicKey });
}

async function handlePushSubscription(request, env) {
  const user = authenticatedUser(request);
  if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  const access = await betaAccess(user, env);
  if (!access.allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);
  if (request.method !== "POST" && request.method !== "DELETE") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "POST, DELETE" });
  if (request.headers.get("Origin") !== new URL(request.url).origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
  await ensureNotificationTables(env.DB);
  let body; try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
  const endpoint = String(body?.endpoint || "").trim();
  if (!validPushEndpoint(endpoint) || endpoint.length > 2048) return jsonResponse({ error: "valid_endpoint_required" }, 400);
  if (request.method === "DELETE") { await env.DB.prepare("DELETE FROM timeflow_push_subscriptions WHERE user_id = ? AND endpoint = ?").bind(user.id, endpoint).run(); return jsonResponse({ removed: true }); }
  const p256dh = String(body?.keys?.p256dh || "").trim(); const auth = String(body?.keys?.auth || "").trim();
  if (!p256dh || !auth || p256dh.length > 256 || auth.length > 256) return jsonResponse({ error: "valid_subscription_required" }, 400);
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO timeflow_push_subscriptions (user_id, endpoint, p256dh, auth, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, updated_at = excluded.updated_at").bind(user.id, endpoint, p256dh, auth, now, now).run();
  return jsonResponse({ subscribed: true }, 201);
}

async function handlePushTest(request, env) {
  const user = authenticatedUser(request);
  if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  const access = await betaAccess(user, env);
  if (!access.allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  if (request.headers.get("Origin") !== new URL(request.url).origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
  if (!env.TIMEFLOW_VAPID_PUBLIC_KEY || !env.TIMEFLOW_VAPID_PRIVATE_KEY || !env.TIMEFLOW_VAPID_SUBJECT) return jsonResponse({ error: "push_not_configured" }, 503);
  await ensureNotificationTables(env.DB);
  const preferenceRow = await env.DB.prepare("SELECT preferences_json FROM timeflow_push_preferences WHERE user_id = ?").bind(user.id).first();
  let preferences = {}; try { preferences = JSON.parse(preferenceRow?.preferences_json || "{}"); } catch { /* default enabled */ }
  if (preferences.deviceNotifications === false) return jsonResponse({ sent: 0, registered: 0, disabled: true });
  const rows = await env.DB.prepare("SELECT endpoint, p256dh, auth FROM timeflow_push_subscriptions WHERE user_id = ?").bind(user.id).all();
  const subscriptions = rows?.results || [];
  let sent = 0;
  let failed = 0;
  for (const subscription of subscriptions) {
    try {
      const response = await sendWebPush(subscription, { title: "TimeFlow ist bereit", body: "Externe Benachrichtigungen funktionieren auf diesem Gerät.", tag: "timeflow-test", url: "./" }, env);
      if (response.ok) sent += 1;
      else {
        failed += 1;
        if (response.status === 404 || response.status === 410) await env.DB.prepare("DELETE FROM timeflow_push_subscriptions WHERE user_id = ? AND endpoint = ?").bind(user.id, subscription.endpoint).run();
      }
    } catch (_error) { failed += 1; /* one invalid device must not block other subscriptions */ }
  }
  return jsonResponse({ sent, registered: subscriptions.length, failed, status: sent ? "accepted" : subscriptions.length ? "failed" : "no_subscriptions" }, sent || !subscriptions.length ? 200 : 502);
}

async function handleAccountData(request, env, url) {
  let user = authenticatedUser(request);
  if (!user.authenticated) return jsonResponse({ error: "authentication_required" }, 401);
  user = await workTimeIdentity(user, env);
  if (!user.id) return jsonResponse({ error: "authentication_required" }, 401);
  if (!(await betaAccess(user, env)).allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!["GET", "DELETE", "POST"].includes(request.method)) return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, DELETE, POST" });
  if (request.method !== "GET" && request.headers.get("Origin") !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);
  await ensureSyncTable(env.DB); await ensureTeamTables(env.DB); await ensureSupportTables(env.DB);
  const subjectSchema = await workTimeSubjectSchema(env.DB);
  if (subjectSchema === null) return jsonResponse({ error: "storage_unavailable" }, 503);

  if (request.method === "GET") {
    if (!subjectSchema) return jsonResponse({ privateWorkTimeDeletion: { scheduled: false, deleteAfter: null } });
    const pending = await env.DB.prepare("SELECT delete_after FROM timeflow_work_time_subjects WHERE user_id = ? AND scope_type = 'private' AND private_deletion_requested_at IS NOT NULL LIMIT 1").bind(user.id).first();
    return jsonResponse({ privateWorkTimeDeletion: { scheduled: Boolean(pending?.delete_after), deleteAfter: pending?.delete_after || null } });
  }

  if (request.method === "POST") {
    let body; try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
    if (body?.action !== "restore_private_work_time") return jsonResponse({ error: "invalid_account_data_action" }, 400);
    if (!subjectSchema) return jsonResponse({ restored: false, reason: "no_private_work_time" }, 409);
    const pending = await env.DB.prepare("SELECT id, delete_after FROM timeflow_work_time_subjects WHERE user_id = ? AND scope_type = 'private' AND private_deletion_requested_at IS NOT NULL LIMIT 1").bind(user.id).first();
    if (!pending || Date.parse(pending.delete_after) <= Date.now()) return jsonResponse({ restored: false, reason: "restoration_window_closed" }, 409);
    const restoredAt = new Date().toISOString();
    await env.DB.prepare("UPDATE timeflow_work_time_subjects SET private_deletion_requested_at = NULL, delete_after = NULL, updated_at = ? WHERE id = ? AND delete_after > ?").bind(restoredAt, pending.id, restoredAt).run();
    return jsonResponse({ restored: true });
  }

  let privateWorkTimeDeletion = { scheduled: false, deleteAfter: null };
  if (subjectSchema) {
    const requestedAt = new Date();
    const deleteAfter = new Date(requestedAt.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare("UPDATE timeflow_work_time_subjects SET private_deletion_requested_at = COALESCE(private_deletion_requested_at, ?), delete_after = COALESCE(delete_after, ?), updated_at = ? WHERE user_id = ? AND scope_type = 'private'").bind(requestedAt.toISOString(), deleteAfter, requestedAt.toISOString(), user.id).run();
    const pending = await env.DB.prepare("SELECT delete_after FROM timeflow_work_time_subjects WHERE user_id = ? AND scope_type = 'private' AND private_deletion_requested_at IS NOT NULL LIMIT 1").bind(user.id).first();
    privateWorkTimeDeletion = { scheduled: Boolean(pending?.delete_after), deleteAfter: pending?.delete_after || null };
  }
  const tickets = await env.DB.prepare("SELECT id FROM timeflow_support_tickets WHERE user_id = ?").bind(user.id).all();
  for (const ticket of tickets?.results || []) await env.DB.prepare("DELETE FROM timeflow_support_messages WHERE ticket_id = ?").bind(ticket.id).run();
  await env.DB.prepare("DELETE FROM timeflow_support_tickets WHERE user_id = ?").bind(user.id).run();
  await env.DB.prepare("DELETE FROM timeflow_user_sync WHERE user_id = ?").bind(user.id).run();
  await ensureNotificationTables(env.DB);
  await env.DB.prepare("DELETE FROM timeflow_push_reminder_deliveries WHERE user_id = ?").bind(user.id).run();
  await env.DB.prepare("DELETE FROM timeflow_push_shifts WHERE user_id = ?").bind(user.id).run();
  await env.DB.prepare("DELETE FROM timeflow_push_schedule_state WHERE user_id = ?").bind(user.id).run();
  await env.DB.prepare("DELETE FROM timeflow_organization_members WHERE user_id = ?").bind(user.id).run();
  return jsonResponse({ deleted: true, privateWorkTimeDeletion });
}

const WORK_TIME_RETENTION_RULE_VERSION = "2026-09-v1";

async function retentionEligibleSubjects(database) {
  return database.prepare("SELECT subject.id FROM timeflow_work_time_subjects AS subject LEFT JOIN timeflow_work_time_current AS current ON current.subject_id = subject.id WHERE ((subject.scope_type = 'private' AND subject.delete_after IS NOT NULL AND julianday(subject.delete_after) <= julianday('now')) OR (subject.scope_type = 'organization' AND subject.employment_ended_at IS NOT NULL AND julianday(subject.employment_ended_at, '+24 months') <= julianday('now'))) AND NOT EXISTS (SELECT 1 FROM timeflow_work_time_legal_holds AS hold WHERE hold.subject_id = subject.id AND julianday(hold.starts_at) <= julianday('now') AND julianday(hold.ends_at) > julianday('now')) AND coalesce(json_extract(current.state_json, '$.isWorking'), 0) != 1 ORDER BY subject.id LIMIT 100").all();
}

async function handleWorkTimeRetention(request, env, url) {
  let user = authenticatedUser(request);
  if (!user.authenticated) return jsonResponse({ error: "authentication_required" }, 401);
  user = await workTimeIdentity(user, env);
  if (!user.id) return jsonResponse({ error: "authentication_required" }, 401);
  const access = await betaAccess(user, env);
  if (!access.admin) return jsonResponse({ error: "admin_required" }, 403);
  if (env?.TIMEFLOW_RETENTION_ADMIN_ENABLED !== "true") return jsonResponse({ error: "retention_disabled" }, 503);
  if (!env?.DB || !(await workTimeSubjectSchema(env.DB))) return jsonResponse({ error: "retention_schema_required" }, 503);

  const eligible = await retentionEligibleSubjects(env.DB);
  const rows = eligible?.results || [];
  if (request.method === "GET") return jsonResponse({ ruleVersion: WORK_TIME_RETENTION_RULE_VERSION, eligibleCount: rows.length, limited: rows.length === 100 });
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, POST" });
  if (request.headers.get("Origin") !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
  if (env?.TIMEFLOW_RETENTION_EXECUTE_ENABLED !== "true") return jsonResponse({ error: "retention_execution_disabled" }, 503);
  let body; try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
  if (body?.action !== "run_due_retention") return jsonResponse({ error: "invalid_retention_action" }, 400);

  const runId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  await env.DB.prepare("INSERT INTO timeflow_work_time_retention_runs (id, rule_version, started_at, dry_run, eligible_count, deleted_count, status) VALUES (?, ?, ?, 0, ?, 0, 'running')").bind(runId, WORK_TIME_RETENTION_RULE_VERSION, startedAt, rows.length).run();
  let deletedCount = 0;
  try {
    for (const row of rows) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM timeflow_work_time_journal WHERE subject_id = ?").bind(row.id),
        env.DB.prepare("DELETE FROM timeflow_work_time_sessions WHERE subject_id = ?").bind(row.id),
        env.DB.prepare("DELETE FROM timeflow_work_time_current WHERE subject_id = ?").bind(row.id),
        env.DB.prepare("DELETE FROM timeflow_work_time_subjects WHERE id = ?").bind(row.id)
      ]);
      deletedCount += 1;
    }
    const completedAt = new Date().toISOString();
    await env.DB.prepare("UPDATE timeflow_work_time_retention_runs SET completed_at = ?, deleted_count = ?, status = 'completed' WHERE id = ?").bind(completedAt, deletedCount, runId).run();
    return jsonResponse({ completed: true, ruleVersion: WORK_TIME_RETENTION_RULE_VERSION, eligibleCount: rows.length, deletedCount, limited: rows.length === 100 });
  } catch {
    const failedAt = new Date().toISOString();
    await env.DB.prepare("UPDATE timeflow_work_time_retention_runs SET completed_at = ?, deleted_count = ?, status = 'failed', error_code = 'retention_delete_failed' WHERE id = ?").bind(failedAt, deletedCount, runId).run();
    return jsonResponse({ error: "retention_delete_failed" }, 500);
  }
}

async function supportTicketWithMessages(database, ticket) {
  const messages = await database.prepare("SELECT id, author_role, message, created_at FROM timeflow_support_messages WHERE ticket_id = ? ORDER BY created_at ASC").bind(ticket.id).all();
  return { ...ticket, messages: messages?.results || [] };
}

async function handleSupport(request, env, url) {
  const user = authenticatedUser(request);
  if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  const access = await betaAccess(user, env); if (!access.allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503); await ensureSupportTables(env.DB);
  if (request.method === "GET") {
    const screenshotId = String(url.searchParams.get("screenshot") || "");
    if (screenshotId) {
      const ticket = await env.DB.prepare("SELECT user_id, screenshot_data FROM timeflow_support_tickets WHERE id = ?").bind(screenshotId).first();
      if (!ticket || (!access.admin && ticket.user_id !== user.id)) return jsonResponse({ error: "ticket_not_found" }, 404);
      if (!ticket.screenshot_data) return jsonResponse({ error: "screenshot_not_found" }, 404);
      return jsonResponse({ screenshot: ticket.screenshot_data });
    }
    const adminView = access.admin && url.searchParams.get("admin") === "1";
    const rows = adminView
      ? await env.DB.prepare("SELECT id, user_id, user_email, user_name, category, area, urgency, description, device_json, status, created_at, updated_at, CASE WHEN screenshot_data IS NULL THEN 0 ELSE 1 END AS has_screenshot FROM timeflow_support_tickets ORDER BY updated_at DESC LIMIT 100").all()
      : await env.DB.prepare("SELECT id, user_id, user_email, user_name, category, area, urgency, description, device_json, status, created_at, updated_at, CASE WHEN screenshot_data IS NULL THEN 0 ELSE 1 END AS has_screenshot FROM timeflow_support_tickets WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100").bind(user.id).all();
    const tickets = []; for (const row of rows?.results || []) tickets.push(await supportTicketWithMessages(env.DB, row));
    return jsonResponse({ tickets, admin: access.admin });
  }
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, POST" });
  const origin = request.headers.get("Origin"); if (origin !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
  if (!allowRate(user, "support-write", 60, 60 * 60 * 1000)) return jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "3600" });
  if (Number(request.headers.get("Content-Length") || 0) > 950000) return jsonResponse({ error: "payload_too_large" }, 413);
  let body; try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
  const action = String(body?.action || "create"); const now = new Date().toISOString();
  if (action === "create") {
    const category = String(body?.category || "").slice(0, 30), area = String(body?.area || "").trim().slice(0, 80), urgency = String(body?.urgency || "normal").slice(0, 20), description = String(body?.description || "").trim().slice(0, 5000);
    const screenshot = String(body?.screenshot || ""); const device = body?.includeDevice && body?.device && typeof body.device === "object" ? JSON.stringify(body.device).slice(0, 3000) : null;
    if (!category || !area || description.length < 10) return jsonResponse({ error: "required_fields_missing" }, 400);
    if (screenshot && (!screenshot.startsWith("data:image/jpeg;base64,") || screenshot.length > 750000)) return jsonResponse({ error: "invalid_screenshot" }, 400);
    const recent = await env.DB.prepare("SELECT description, created_at FROM timeflow_support_tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
    if (recent && Date.now() - new Date(recent.created_at).getTime() < 15000) return jsonResponse({ error: "please_wait_before_resubmitting" }, 429);
    if (recent && recent.description === description && Date.now() - new Date(recent.created_at).getTime() < 300000) return jsonResponse({ error: "duplicate_ticket" }, 409);
    const id = crypto.randomUUID(); await env.DB.prepare("INSERT INTO timeflow_support_tickets (id, user_id, user_email, user_name, category, area, urgency, description, screenshot_data, device_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', ?, ?)").bind(id, user.id, user.email || null, user.name || null, category, area, urgency, description, screenshot || null, device, now, now).run();
    return jsonResponse({ ticket: await supportTicketWithMessages(env.DB, await env.DB.prepare("SELECT * FROM timeflow_support_tickets WHERE id = ?").bind(id).first()) }, 201);
  }
  const ticketId = String(body?.ticketId || ""); const ticket = await env.DB.prepare("SELECT * FROM timeflow_support_tickets WHERE id = ?").bind(ticketId).first();
  if (!ticket || (!access.admin && ticket.user_id !== user.id)) return jsonResponse({ error: "ticket_not_found" }, 404);
  if (action === "reply") {
    const message = String(body?.message || "").trim().slice(0, 3000); if (!message) return jsonResponse({ error: "message_required" }, 400);
    await env.DB.prepare("INSERT INTO timeflow_support_messages (id, ticket_id, author_id, author_role, message, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(crypto.randomUUID(), ticketId, user.id, access.admin ? "admin" : "user", message, now).run();
    await env.DB.prepare("UPDATE timeflow_support_tickets SET updated_at = ? WHERE id = ?").bind(now, ticketId).run();
  } else if (action === "status" && access.admin) {
    const status = String(body?.status || ""); if (!["received", "reviewing", "planned", "resolved"].includes(status)) return jsonResponse({ error: "invalid_status" }, 400);
    await env.DB.prepare("UPDATE timeflow_support_tickets SET status = ?, updated_at = ? WHERE id = ?").bind(status, now, ticketId).run();
  } else return jsonResponse({ error: "action_not_allowed" }, 403);
  return jsonResponse({ ticket: await supportTicketWithMessages(env.DB, await env.DB.prepare("SELECT * FROM timeflow_support_tickets WHERE id = ?").bind(ticketId).first()) });
}

function requestedWorkTimeOrganization(request, url) {
  const headerValue = String(request.headers.get("X-TimeFlow-Organization-Id") || "").trim();
  const queryValue = String(url.searchParams.get("organizationId") || "").trim();
  if (headerValue && queryValue && headerValue !== queryValue) return { error: "invalid_work_time_context", status: 400 };
  const value = headerValue || queryValue;
  if (!value) return { organizationId: null };
  return /^[A-Za-z0-9_-]{1,160}$/.test(value)
    ? { organizationId: value }
    : { error: "invalid_work_time_context", status: 400 };
}

async function workTimeSubjectSchema(database) {
  try {
    const row = await database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'timeflow_work_time_subjects'").first();
    return Boolean(row);
  } catch {
    return null;
  }
}

async function organizationMembership(database, userId, organizationId) {
  return database.prepare("SELECT organization_id, user_id, role, joined_at FROM timeflow_organization_members WHERE user_id = ? AND organization_id = ? LIMIT 1").bind(userId, organizationId).first();
}

async function workTimeTarget(request, user, access, value, env, url) {
  const requested = typeof value === "string" ? value.trim() : "";
  const userId = requested || user.id;
  const adminCorrection = userId !== user.id;
  if (adminCorrection && !access.admin) return { error: "work_time_forbidden", status: 403 };
  if (adminCorrection) {
    const targetAccess = await betaAccess({ authenticated: true, id: userId }, env);
    if (!targetAccess.allowed) return { error: "work_time_forbidden", status: 403 };
  }

  const requestedOrganization = requestedWorkTimeOrganization(request, url);
  if (requestedOrganization.error) return requestedOrganization;
  const organizationId = requestedOrganization.organizationId;
  const subjectSchema = await workTimeSubjectSchema(env.DB);
  if (subjectSchema === null) return { error: "storage_unavailable", status: 503 };

  if (organizationId) {
    if (!subjectSchema) return { error: "work_time_tenant_schema_required", status: 503 };
    const actorMembership = await organizationMembership(env.DB, user.id, organizationId);
    if (!actorMembership) return { error: "work_time_forbidden", status: 403 };
    if (adminCorrection && !["admin", "administrator", "owner"].includes(String(actorMembership.role || "").toLowerCase())) return { error: "work_time_forbidden", status: 403 };
    const targetMembership = adminCorrection ? await organizationMembership(env.DB, userId, organizationId) : actorMembership;
    if (!targetMembership) return { error: "work_time_forbidden", status: 403 };
    const subject = await env.DB.prepare("SELECT id, user_id, scope_type, organization_id, employment_started_at FROM timeflow_work_time_subjects WHERE user_id = ? AND organization_id = ? AND scope_type = 'organization' AND employment_ended_at IS NULL LIMIT 1").bind(userId, organizationId).first();
    return { userId, adminCorrection, subjectSchema, subjectId: subject?.id || null, scopeType: "organization", organizationId, membershipStartedAt: targetMembership.joined_at || null };
  }

  if (!subjectSchema) return { userId, adminCorrection, subjectSchema: false, subjectId: null, scopeType: "private", organizationId: null };
  const subject = await env.DB.prepare("SELECT id, user_id, scope_type, organization_id FROM timeflow_work_time_subjects WHERE user_id = ? AND scope_type = 'private' LIMIT 1").bind(userId).first();
  return { userId, adminCorrection, subjectSchema, subjectId: subject?.id || null, scopeType: "private", organizationId: null };
}

async function ensureWorkTimeSubject(database, target, now) {
  if (!target.subjectSchema || target.subjectId) return target;
  const subjectId = crypto.randomUUID();
  const employmentStartedAt = target.scopeType === "organization" ? (target.membershipStartedAt || now) : null;
  await database.prepare("INSERT INTO timeflow_work_time_subjects (id, user_id, scope_type, organization_id, employment_started_at, employment_ended_at, private_deletion_requested_at, delete_after, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?) ON CONFLICT DO NOTHING").bind(subjectId, target.userId, target.scopeType, target.organizationId, employmentStartedAt, now, now).run();
  const subject = target.scopeType === "organization"
    ? await database.prepare("SELECT id FROM timeflow_work_time_subjects WHERE user_id = ? AND organization_id = ? AND scope_type = 'organization' AND employment_ended_at IS NULL LIMIT 1").bind(target.userId, target.organizationId).first()
    : await database.prepare("SELECT id FROM timeflow_work_time_subjects WHERE user_id = ? AND scope_type = 'private' LIMIT 1").bind(target.userId).first();
  return { ...target, subjectId: subject?.id || null };
}

function workTimeContext(target) {
  return { scope: target.scopeType, organizationId: target.organizationId || null };
}

async function handleWorkTime(request, env, url) {
  let user = authenticatedUser(request);
  if (!user.authenticated) return jsonResponse({ error: "authentication_required" }, 401);
  if (!(await workTimeServerEnabledForUser(user, env))) return jsonResponse({ error: "work_time_feature_disabled" }, 503);
  user = await workTimeIdentity(user, env);
  if (!user.id) return jsonResponse({ error: "authentication_required" }, 401);
  const access = await betaAccess(user, env);
  if (!access.allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);

  if (request.method === "GET") {
    const target = await workTimeTarget(request, user, access, url.searchParams.get("userId"), env, url);
    if (target.error) return jsonResponse({ error: target.error }, target.status);
    const row = target.subjectSchema
      ? (target.subjectId ? await env.DB.prepare("SELECT state_json, revision, server_updated_at FROM timeflow_work_time_current WHERE subject_id = ?").bind(target.subjectId).first() : null)
      : await env.DB.prepare("SELECT state_json, revision, server_updated_at FROM timeflow_work_time_current WHERE user_id = ?").bind(target.userId).first();
    if (!row) return jsonResponse({ state: null, revision: 0, updatedAt: null, context: workTimeContext(target) });
    const state = storedWorkTimeState(row);
    if (!state) return jsonResponse({ error: "stored_work_time_invalid" }, 500);
    return jsonResponse({ state, revision: row.revision, updatedAt: row.server_updated_at, context: workTimeContext(target) });
  }

  if (request.method !== "PUT") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, PUT" });
  if (request.headers.get("Origin") !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
  if (!allowRate(user, "work-time-write", 60, 60 * 1000)) return jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "60" });
  if (Number(request.headers.get("Content-Length") || 0) > 65536) return jsonResponse({ error: "payload_too_large" }, 413);
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
  const command = parsedWorkTimeCommand(body);
  if (!command) return jsonResponse({ error: "invalid_work_time_command" }, 400);
  const eventType = command.eventType;
  let target = await workTimeTarget(request, user, access, command.userId, env, url);
  if (target.error) return jsonResponse({ error: target.error }, target.status);
  if (target.adminCorrection && eventType !== "ADMIN_CORRECTION") return jsonResponse({ error: "admin_correction_event_required" }, 400);
  if (!target.adminCorrection && eventType === "ADMIN_CORRECTION") return jsonResponse({ error: "admin_required" }, 403);
  const now = new Date().toISOString();
  if (command.occurredAt) {
    const occurredAt = Date.parse(command.occurredAt), serverNow = Date.parse(now);
    if (occurredAt > serverNow + 2 * 60 * 1000 || occurredAt < serverNow - 7 * 24 * 60 * 60 * 1000) return jsonResponse({ error: "invalid_work_time_timestamp" }, 400);
  }
  const effectiveTimestamp = command.occurredAt || command.date || null;
  if (target.subjectSchema && !target.subjectId && command.expectedRevision === 0) target = await ensureWorkTimeSubject(env.DB, target, now);
  if (target.subjectSchema && !target.subjectId) return jsonResponse({ error: "work_time_subject_unavailable" }, 503);
  const row = target.subjectSchema
    ? await env.DB.prepare("SELECT state_json, revision, server_updated_at FROM timeflow_work_time_current WHERE subject_id = ?").bind(target.subjectId).first()
    : await env.DB.prepare("SELECT state_json, revision, server_updated_at FROM timeflow_work_time_current WHERE user_id = ?").bind(target.userId).first();
  const currentState = row ? storedWorkTimeState(row) : null;
  if (row && !currentState) return jsonResponse({ error: "stored_work_time_invalid" }, 500);
  const currentRevision = Number(row?.revision || 0);
  const actorUserId = user.id;
  if (command.expectedRevision !== currentRevision) {
    // A request can reach D1 successfully while its response is lost. Offline
    // replay must recognize that already-journaled clock action instead of
    // counting it twice or returning a state-less transition error.
    if (command.occurredAt && ["CLOCK_IN", "CLOCK_OUT", "PAUSE_START", "PAUSE_END"].includes(eventType)) {
      const priorEvent = target.subjectSchema
        ? await env.DB.prepare("SELECT revision FROM timeflow_work_time_journal WHERE subject_id = ? AND actor_user_id = ? AND event_type = ? AND effective_timestamp = ? ORDER BY revision DESC LIMIT 1").bind(target.subjectId, actorUserId, eventType, effectiveTimestamp).first()
        : await env.DB.prepare("SELECT revision FROM timeflow_work_time_journal WHERE user_id = ? AND actor_user_id = ? AND event_type = ? AND effective_timestamp = ? ORDER BY revision DESC LIMIT 1").bind(target.userId, actorUserId, eventType, effectiveTimestamp).first();
      if (priorEvent) return jsonResponse({ saved: true, idempotent: true, revision: currentRevision, state: currentState, updatedAt: row?.server_updated_at || null, context: workTimeContext(target) });
    }
    return jsonResponse({ error: "work_time_conflict", revision: currentRevision, state: currentState, updatedAt: row?.server_updated_at || null, context: workTimeContext(target) }, 409);
  }
  const nextState = serverWorkTimeState(command, currentState, command.occurredAt || now, serverWorkTimePolicy(env));
  if (!nextState) return jsonResponse({ error: "invalid_work_time_transition" }, 409);
  const stateJson = JSON.stringify(nextState);
  const source = workTimeSource(eventType, target.adminCorrection, Boolean(command.occurredAt));

  try {
    if (!row) {
      if (command.expectedRevision !== 0) return jsonResponse({ error: "work_time_conflict", revision: 0, state: null, updatedAt: null }, 409);
      const statement = target.subjectSchema
        ? env.DB.prepare("INSERT INTO timeflow_work_time_current (subject_id, user_id, scope_type, organization_id, state_json, revision, last_actor_user_id, last_event_type, last_source, effective_timestamp, server_updated_at, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?) ON CONFLICT(subject_id) DO NOTHING").bind(target.subjectId, target.userId, target.scopeType, target.organizationId, stateJson, actorUserId, eventType, source, effectiveTimestamp, now, now)
        : env.DB.prepare("INSERT INTO timeflow_work_time_current (user_id, state_json, revision, last_actor_user_id, last_event_type, last_source, effective_timestamp, server_updated_at, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id) DO NOTHING").bind(target.userId, stateJson, actorUserId, eventType, source, effectiveTimestamp, now, now);
      const result = await env.DB.batch([statement]);
      if ((result?.[0]?.meta?.changes || 0) === 1) return jsonResponse({ saved: true, revision: 1, state: nextState, updatedAt: now, context: workTimeContext(target) }, 201);
      // Remote D1 can commit the insert while reporting meta.changes as zero.
      // Verify the persisted row before returning a false conflict.
      const committed = target.subjectSchema
        ? await env.DB.prepare("SELECT state_json, revision, last_actor_user_id, last_event_type, last_source, effective_timestamp, server_updated_at FROM timeflow_work_time_current WHERE subject_id = ?").bind(target.subjectId).first()
        : await env.DB.prepare("SELECT state_json, revision, last_actor_user_id, last_event_type, last_source, effective_timestamp, server_updated_at FROM timeflow_work_time_current WHERE user_id = ?").bind(target.userId).first();
      if (Number(committed?.revision) === 1
        && String(committed.state_json) === stateJson
        && String(committed.last_actor_user_id) === actorUserId
        && String(committed.last_event_type) === eventType
        && String(committed.last_source) === source
        && (committed.effective_timestamp || null) === (effectiveTimestamp || null)
        && String(committed.server_updated_at) === now) return jsonResponse({ saved: true, revision: 1, state: nextState, updatedAt: now, context: workTimeContext(target) }, 201);
    } else {
      const statement = target.subjectSchema
        ? env.DB.prepare("UPDATE timeflow_work_time_current SET state_json = ?, revision = revision + 1, last_actor_user_id = ?, last_event_type = ?, last_source = ?, effective_timestamp = ?, server_updated_at = ? WHERE subject_id = ? AND revision = ?").bind(stateJson, actorUserId, eventType, source, effectiveTimestamp, now, target.subjectId, command.expectedRevision)
        : env.DB.prepare("UPDATE timeflow_work_time_current SET state_json = ?, revision = revision + 1, last_actor_user_id = ?, last_event_type = ?, last_source = ?, effective_timestamp = ?, server_updated_at = ? WHERE user_id = ? AND revision = ?").bind(stateJson, actorUserId, eventType, source, effectiveTimestamp, now, target.userId, command.expectedRevision);
      const result = await env.DB.batch([statement]);
      if ((result?.[0]?.meta?.changes || 0) === 1) return jsonResponse({ saved: true, revision: command.expectedRevision + 1, state: nextState, updatedAt: now, context: workTimeContext(target) });
      // Remote D1 preview can report an unreliable meta.changes value; verify
      // the committed row before classifying an otherwise successful write as a conflict.
      if ((result?.[0]?.meta?.changes || 0) !== 1) {
        const committed = target.subjectSchema
          ? await env.DB.prepare("SELECT state_json, revision, last_actor_user_id, last_event_type, last_source, effective_timestamp, server_updated_at FROM timeflow_work_time_current WHERE subject_id = ?").bind(target.subjectId).first()
          : await env.DB.prepare("SELECT state_json, revision, last_actor_user_id, last_event_type, last_source, effective_timestamp, server_updated_at FROM timeflow_work_time_current WHERE user_id = ?").bind(target.userId).first();
        if (Number(committed?.revision) === command.expectedRevision + 1
          && String(committed.state_json) === stateJson
          && String(committed.last_actor_user_id) === actorUserId
          && String(committed.last_event_type) === eventType
          && String(committed.last_source) === source
          && (committed.effective_timestamp || null) === (effectiveTimestamp || null)
          && String(committed.server_updated_at) === now) return jsonResponse({ saved: true, revision: command.expectedRevision + 1, state: nextState, updatedAt: now, context: workTimeContext(target) });
      }
    }
  } catch {
    return jsonResponse({ error: "work_time_write_failed" }, 500);
  }

  const current = target.subjectSchema
    ? await env.DB.prepare("SELECT state_json, revision, server_updated_at FROM timeflow_work_time_current WHERE subject_id = ?").bind(target.subjectId).first()
    : await env.DB.prepare("SELECT state_json, revision, server_updated_at FROM timeflow_work_time_current WHERE user_id = ?").bind(target.userId).first();
  const state = storedWorkTimeState(current);
  return jsonResponse({ error: "work_time_conflict", revision: current?.revision || 0, state, updatedAt: current?.server_updated_at || null, context: workTimeContext(target) }, 409);
}

async function handleWorkTimeJournal(request, env, url) {
  let user = authenticatedUser(request);
  if (!user.authenticated) return jsonResponse({ error: "authentication_required" }, 401);
  if (!(await workTimeServerEnabledForUser(user, env))) return jsonResponse({ error: "work_time_feature_disabled" }, 503);
  user = await workTimeIdentity(user, env);
  if (!user.id) return jsonResponse({ error: "authentication_required" }, 401);
  const access = await betaAccess(user, env);
  if (!access.allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);
  if (request.method !== "GET") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET" });
  const target = await workTimeTarget(request, user, access, url.searchParams.get("userId"), env, url);
  if (target.error) return jsonResponse({ error: target.error }, target.status);
  const rows = target.subjectSchema
    ? (target.subjectId ? await env.DB.prepare("SELECT id, user_id, actor_user_id, event_type, source, revision, effective_timestamp, server_timestamp, previous_state_json, new_state_json FROM timeflow_work_time_journal WHERE subject_id = ? ORDER BY revision DESC LIMIT 200").bind(target.subjectId).all() : { results: [] })
    : await env.DB.prepare("SELECT id, user_id, actor_user_id, event_type, source, revision, effective_timestamp, server_timestamp, previous_state_json, new_state_json FROM timeflow_work_time_journal WHERE user_id = ? ORDER BY revision DESC LIMIT 200").bind(target.userId).all();
  return jsonResponse({ events: rows?.results || [], context: workTimeContext(target) });
}

async function handleWorkTimeSessions(request, env, url) {
  let user = authenticatedUser(request);
  if (!user.authenticated) return jsonResponse({ error: "authentication_required" }, 401);
  if (!(await workTimeServerEnabledForUser(user, env))) return jsonResponse({ error: "work_time_feature_disabled" }, 503);
  user = await workTimeIdentity(user, env);
  if (!user.id) return jsonResponse({ error: "authentication_required" }, 401);
  const access = await betaAccess(user, env);
  if (!access.allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);
  if (request.method !== "GET") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET" });
  const month = String(url.searchParams.get("month") || "");
  if (month && !/^\\d{4}-\\d{2}$/.test(month)) return jsonResponse({ error: "invalid_work_time_month" }, 400);
  const target = await workTimeTarget(request, user, access, url.searchParams.get("userId"), env, url);
  if (target.error) return jsonResponse({ error: target.error }, target.status);
  let rows = { results: [] };
  if (!target.subjectSchema || target.subjectId) {
    const column = target.subjectSchema ? "subject_id" : "user_id";
    const value = target.subjectSchema ? target.subjectId : target.userId;
    const query = month
      ? env.DB.prepare("SELECT id, work_date, clock_in, clock_out, pause_minutes, gross_minutes, net_minutes, status, start_revision, end_revision, created_at, updated_at FROM timeflow_work_time_sessions WHERE " + column + " = ? AND work_date LIKE ? ORDER BY clock_out DESC LIMIT 100").bind(value, month + "%")
      : env.DB.prepare("SELECT id, work_date, clock_in, clock_out, pause_minutes, gross_minutes, net_minutes, status, start_revision, end_revision, created_at, updated_at FROM timeflow_work_time_sessions WHERE " + column + " = ? ORDER BY clock_out DESC LIMIT 100").bind(value);
    rows = await query.all();
  }
  return jsonResponse({ sessions: rows?.results || [], context: workTimeContext(target) });
}

async function handleSync(request, env, url, ctx) {
  const user = authenticatedUser(request);
  if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
  if (!(await betaAccess(user, env)).allowed) return jsonResponse({ error: "beta_access_required" }, 403);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);
  await ensureSyncTable(env.DB);
  const serverWorkTimeEnabled = await workTimeServerEnabledForUser(user, env);

  if (request.method === "GET") {
    const row = await env.DB.prepare("SELECT payload_json, revision, updated_at FROM timeflow_user_sync WHERE user_id = ?").bind(user.id).first();
    if (!row) return jsonResponse({ snapshot: null, revision: 0, updatedAt: null });
    try {
      const snapshot = validatedSnapshot(JSON.parse(row.payload_json), serverWorkTimeEnabled) || {};
        const syncSchedule = synchronizePushSchedule(env.DB, user.id, snapshot, Number(row.revision), request.headers.get("X-TimeFlow-Time-Zone"), env).catch(() => console.error(JSON.stringify({ message: "push schedule sync failed" })));
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(syncSchedule); else await syncSchedule;
      return jsonResponse({ snapshot, revision: row.revision, updatedAt: row.updated_at });
    } catch {
      return jsonResponse({ error: "stored_data_invalid" }, 500);
    }
  }

  if (request.method === "PUT") {
    const origin = request.headers.get("Origin");
    if (origin !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
    if (!allowRate(user, "sync-write", 60, 60 * 1000)) return jsonResponse({ error: "rate_limited" }, 429, { "Retry-After": "60" });
    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 1048576) return jsonResponse({ error: "payload_too_large" }, 413);
    let body;
    try { body = await request.json(); } catch { return jsonResponse({ error: "invalid_json" }, 400); }
    const snapshot = validatedSnapshot(body?.snapshot, serverWorkTimeEnabled);
    if (!snapshot) return jsonResponse({ error: "invalid_snapshot" }, 400);
    const expectedRevision = Number(body?.expectedRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0) return jsonResponse({ error: "invalid_expected_revision" }, 400);
    const payloadJson = JSON.stringify(snapshot);
    if (payloadJson.length > 786432) return jsonResponse({ error: "payload_too_large" }, 413);
    const updatedAt = new Date().toISOString();
    if (expectedRevision === 0) {
      const created = await env.DB.prepare("INSERT INTO timeflow_user_sync (user_id, payload_json, revision, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(user_id) DO NOTHING").bind(user.id, payloadJson, updatedAt).run();
      if ((created?.meta?.changes || 0) === 1) {
        const syncSchedule = synchronizePushSchedule(env.DB, user.id, snapshot, 1, body?.timeZone || request.headers.get("X-TimeFlow-Time-Zone"), env).catch(() => console.error(JSON.stringify({ message: "push schedule sync failed" })));
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(syncSchedule); else await syncSchedule;
        return jsonResponse({ saved: true, revision: 1, updatedAt });
      }
    }
    const previous = await env.DB.prepare("SELECT payload_json FROM timeflow_user_sync WHERE user_id = ? AND revision = ?").bind(user.id, expectedRevision).first();
    const updated = await env.DB.prepare("UPDATE timeflow_user_sync SET payload_json = ?, revision = revision + 1, updated_at = ? WHERE user_id = ? AND revision = ?").bind(payloadJson, updatedAt, user.id, expectedRevision).run();
    if ((updated?.meta?.changes || 0) === 1) {
      const syncSchedule = synchronizePushSchedule(env.DB, user.id, snapshot, expectedRevision + 1, body?.timeZone || request.headers.get("X-TimeFlow-Time-Zone"), env).catch(() => console.error(JSON.stringify({ message: "push schedule sync failed" })));
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(syncSchedule); else await syncSchedule;
      return jsonResponse({ saved: true, revision: expectedRevision + 1, updatedAt });
    }
    const current = await env.DB.prepare("SELECT payload_json, revision, updated_at FROM timeflow_user_sync WHERE user_id = ?").bind(user.id).first();
    let data = null; try { data = current ? (validatedSnapshot(JSON.parse(current.payload_json), serverWorkTimeEnabled) || {}) : null; } catch {}
    return jsonResponse({ error: "sync_conflict", revision: current?.revision || 0, data, updatedAt: current?.updated_at || null }, 409);
  }

  return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET, PUT" });
}

async function handleScheduledPush(request, env) {
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  const token = String(env?.TIMEFLOW_PUSH_CRON_TOKEN || "");
  if (!token || request.headers.get("Authorization") !== "Bearer " + token) return jsonResponse({ error: "authentication_required" }, 401);
  if (!env?.DB) return jsonResponse({ error: "storage_unavailable" }, 503);
  const now = Date.now();
  const result = await runScheduledShiftReminders(env, now);
  const releaseResult = await runPublishedReleaseNotice(env, now);
  return jsonResponse({ accepted: true, ...result, ...releaseResult });
}

export default {
  async scheduled(controller, env, ctx) {
    const run = runScheduledShiftReminders(env, Number(controller?.scheduledTime || Date.now()));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(run);
    else await run;
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/internal/push-reminders") return handleScheduledPush(request, env);
    request = await withCloudflareAccessIdentity(request, env, ctx);
    if (url.pathname.startsWith("/api/auth/")) {
      const user = authenticatedUser(request);
      return handleAuth(request, env, url.pathname, user, await betaAdmin(user, env));
    }
    if (url.pathname === "/api/session") {
      const user = authenticatedUser(request);
      return jsonResponse({ authenticated: user.authenticated, authProvider: env?.TIMEFLOW_CLOUDFLARE_ACCESS_ENABLED === "true" ? "cloudflare-access" : env?.HOURRISE_AUTH_ENABLED === "true" ? "hourrise" : "platform", user: user.authenticated ? { id: user.id, email: user.email, name: user.name } : null });
    }
    if (url.pathname === "/api/admin/auth-kdf-check") {
      const user = authenticatedUser(request);
      if (!user.authenticated || !user.id) return jsonResponse({ error: "authentication_required" }, 401);
      if (!(await betaAdmin(user, env))) return jsonResponse({ error: "admin_required" }, 403);
      if (request.method !== "GET") return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET" });
      if (!allowRate(user, "auth_kdf_check", 2, 60_000)) return jsonResponse({ error: "rate_limited" }, 429);
      try {
        if (url.searchParams.get("method") === "scrypt") {
          const nodeCrypto = await import("node:crypto");
          const result = nodeCrypto.scryptSync("hourrise-runtime-probe", "synthetic-salt-000", 32, { N: 16384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 });
          return jsonResponse({ supported: result.byteLength === 32, method: "scrypt" });
        }
        const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("hourrise-runtime-probe"), "PBKDF2", false, ["deriveBits"]);
        const result = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(16), iterations: 600_000 }, key, 256);
        return jsonResponse({ supported: result.byteLength === 32 });
      } catch {
        return jsonResponse({ supported: false });
      }
    }
    if (url.pathname === "/api/sync") return handleSync(request, env, url, ctx);
    if (url.pathname === "/api/work-time") return handleWorkTime(request, env, url);
    if (url.pathname === "/api/work-time/sessions") return handleWorkTimeSessions(request, env, url);
    if (url.pathname === "/api/work-time/journal") return handleWorkTimeJournal(request, env, url);
    if (url.pathname === "/api/team-access") return handleTeamAccess(request, env, url);
    if (url.pathname === "/api/team-invites") return handleTeamInvites(request, env, url);
    if (url.pathname === "/api/team-chat") return handleTeamChat(request, env, url, ctx);
    if (url.pathname === "/api/notifications/push-config") return handlePushConfig(request, env);
    if (url.pathname === "/api/notifications/push-subscription") return handlePushSubscription(request, env);
    if (url.pathname === "/api/notifications/push-preferences") return handlePushPreferences(request, env, url);
    if (url.pathname === "/api/notifications/push-test") return handlePushTest(request, env);
    if (url.pathname === "/api/account-data") return handleAccountData(request, env, url);
    if (url.pathname === "/api/admin/retention") return handleWorkTimeRetention(request, env, url);
    if (url.pathname === "/api/beta/access") return handleBetaAccess(request, env);
    if (url.pathname === "/api/beta/identity-fingerprint") return handleBetaIdentityFingerprint(request);
    if (url.pathname === "/api/beta/invite") return handleBetaInvite(request, env, url);
    if (url.pathname === "/api/beta/invites") return handleBetaInvites(request, env, url);
    if (url.pathname === "/api/support") return handleSupport(request, env, url);
    const currentMainAsset = await latestMainAsset(request, url, env);
    if (currentMainAsset) return currentMainAsset;
    if (url.pathname === "/version.json") return jsonResponse(BUILD_METADATA);
    let path;
    try {
      path = decodeURIComponent(url.pathname).replace(/^\\/+/, "") || "index.html";
    } catch {
      return new Response("Ungültige Adresse", { status: 400 });
    }
    if (path.endsWith("/")) path += "index.html";
    const file = FILES[path];
    if (!file) return new Response("Nicht gefunden", { status: 404 });
    const immutable = /\\.(?:png|svg)$/.test(path);
    const headers = securityHeaders({
      "Content-Type": file.type,
      "Referrer-Policy": "no-referrer",
      "Cache-Control": path === "sw.js" || path === "index.html"
        ? "no-cache"
        : immutable ? "public, max-age=86400" : "public, max-age=300",
      "X-Content-Type-Options": "nosniff"
    });
    return new Response(request.method === "HEAD" ? null : decode(file.body), { status: 200, headers });
  }
};
`;

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await writeFile(new URL("index.js", output), worker, "utf8");
for (const filename of ["auth-router.mjs", "auth-accounts.mjs", "auth-crypto.mjs", "auth-recovery.mjs", "auth-session.mjs", "auth-rate-limit.mjs", "auth-email.mjs"]) {
  await copyFile(new URL(`server/${filename}`, root), new URL(filename, output));
}
await mkdir(new URL("../.openai/", output), { recursive: true });
await copyFile(new URL(".openai/hosting.json", root), new URL("../.openai/hosting.json", output));
console.log(`Sites-Build enthält ${files.length} PWA-Dateien.`);
