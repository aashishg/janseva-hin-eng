import {
  auth,
  db,
  googleProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  applyActionCode,
  signOut,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  onSnapshot,
  writeBatch,
  serverTimestamp
} from "./firebase.mjs";
import { OperationType, handleFirestoreError } from "./firebase-errors.mjs";
import {
  VALID_LANGUAGES,
  getInitialLanguage,
  setActiveLanguage,
  getDateLocale,
  t,
  officeDisplayName,
  deskDisplayName,
  stageDisplayName,
  docDisplayName,
  eventDisplayLabel,
  applyStaticTranslations
} from "./i18n.mjs";

const STAGES = [
  "Application Intake",
  "Field Verification",
  "Inspector Review",
  "Final Decision"
];

const DOC_FIELDS = [
  ["idCard", "Identity Card"],
  ["addressProof", "Address Proof"],
  ["incomeProof", "Income Proof"],
  ["selfDecl", "Self-Declaration"]
];

const VALID_OFFICES = [
  "Tehsil Office, Sample District",
  "Tehsil Office, Sadar",
  "Tehsil Office, Ramnagar"
];

const VALID_DESKS = [
  "Intake Clerk",
  "Field Officer / Patwari",
  "Revenue Inspector",
  "Naib Tehsildar"
];

const LEGACY_OFFICE_MAP = {
  "तहसील कार्यालय, नमूना जिला": "Tehsil Office, Sample District",
  "तहसील कार्यालय, सदर": "Tehsil Office, Sadar",
  "तहसील कार्यालय, रामनगर": "Tehsil Office, Ramnagar"
};

const LEGACY_DESK_MAP = {
  "प्रारंभिक लिपिक": "Intake Clerk",
  "पटवारी / लेखपाल": "Field Officer / Patwari",
  "राजस्व निरीक्षक": "Revenue Inspector",
  "नायब तहसीलदार": "Naib Tehsildar"
};

const LEGACY_AVATAR_MAP = {
  "लि": "IC",
  "प": "FO",
  "रा": "RI",
  "अ": "NT"
};

const SAMPLE_APPLICATIONS = [
  {
    caseNumber: "INC-2026-001",
    name: "Sneha Deshmukh",
    village: "Sample Nagar East",
    income: 185000,
    received: "10 December 2026",
    age: 8,
    priority: "urgent",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "Declared annual family income is ₹1,85,000. Name and address on uploaded documents match the application."
  },
  {
    caseNumber: "INC-2026-002",
    name: "Rahul Shinde",
    village: "Shivaji Nagar West",
    income: 240000,
    received: "12 December 2026",
    age: 6,
    priority: "urgent",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "Discrepancy observed between salary slip figures and declared annual income. Clarification required from applicant."
  },
  {
    caseNumber: "INC-2026-003",
    name: "Meenakshi Jadhav",
    village: "Adarsh Nagar",
    income: 125000,
    received: "14 December 2026",
    age: 4,
    priority: "normal",
    docs: { idCard: true, addressProof: true, incomeProof: false, selfDecl: true },
    report: "Income proof has not been uploaded. Conduct field verification regarding family income sources."
  },
  {
    caseNumber: "INC-2026-004",
    name: "Amol Patil",
    village: "Shanti Vihar",
    income: 310000,
    received: "16 December 2026",
    age: 2,
    priority: "normal",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: false },
    report: "Initial application review pending. Self-declaration form is not attached."
  },
  {
    caseNumber: "INC-2026-005",
    name: "Farah Khan",
    village: "Vikas Nagar",
    income: 165000,
    received: "08 December 2026",
    age: 10,
    priority: "urgent",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "Residential address provided by the applicant remains to be verified against local revenue records."
  },
  {
    caseNumber: "INC-2026-006",
    name: "Pravin More",
    village: "Subhash Nagar",
    income: 275000,
    received: "15 December 2026",
    age: 3,
    priority: "normal",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "All documents are available; forward for field verification."
  },
  {
    caseNumber: "INC-2026-007",
    name: "Kavita Kadam",
    village: "Navjeevan Colony",
    income: 98000,
    received: "17 December 2026",
    age: 1,
    priority: "normal",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "New application received. Begin initial verification."
  },
  {
    caseNumber: "INC-2026-008",
    name: "Nitin Sawant",
    village: "Saraswati Vihar",
    income: 220000,
    received: "05 December 2026",
    age: 13,
    priority: "urgent",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "Application is close to the 15-day notified service timeline. Verify income-source entries in the report."
  }
];

const DEFAULT_SETTINGS = Object.freeze({
  language: "en",
  defaultView: "dashboard",
  slaWarnDays: 13,
  incomeThreshold: 250000,
  defaultSort: "age-desc",
  density: "comfortable",
  autoRunAi: false,
  showNotifBadge: true
});

let currentUser = null;
let currentProfile = null;
let currentSettings = { ...DEFAULT_SETTINGS, language: getInitialLanguage() };
let currentView = "dashboard";
let apps = [];
let appsUnsubscribe = null;
let selectedId = null;
let selectedHistory = [];
let editingReport = false;
let pendingDecision = null;
let pendingSignupMeta = null;

function getSettingsKey(uid) {
  return `janseva_settings_v1_${uid || "anon"}`;
}

function loadSettings(uid) {
  const fallbackLang = getInitialLanguage();
  try {
    const raw = JSON.parse(localStorage.getItem(getSettingsKey(uid)) || "null");
    if (raw && typeof raw === "object") {
      return {
        language: VALID_LANGUAGES.includes(raw.language) ? raw.language : fallbackLang,
        defaultView: ["dashboard", "applications", "reports"].includes(raw.defaultView) ? raw.defaultView : DEFAULT_SETTINGS.defaultView,
        slaWarnDays: [10, 12, 13, 14].includes(Number(raw.slaWarnDays)) ? Number(raw.slaWarnDays) : DEFAULT_SETTINGS.slaWarnDays,
        incomeThreshold: Number(raw.incomeThreshold) >= 50000 ? Number(raw.incomeThreshold) : DEFAULT_SETTINGS.incomeThreshold,
        defaultSort: ["age-desc", "age-asc", "income-desc"].includes(raw.defaultSort) ? raw.defaultSort : DEFAULT_SETTINGS.defaultSort,
        density: raw.density === "compact" ? "compact" : "comfortable",
        autoRunAi: !!raw.autoRunAi,
        showNotifBadge: raw.showNotifBadge !== false
      };
    }
  } catch {
    // Ignore invalid storage
  }
  return { ...DEFAULT_SETTINGS, language: fallbackLang };
}

function saveSettings(uid, next) {
  const language = VALID_LANGUAGES.includes(next?.language) ? next.language : currentSettings.language;
  currentSettings = { ...DEFAULT_SETTINGS, ...next, language };
  setActiveLanguage(language);
  try {
    localStorage.setItem(getSettingsKey(uid), JSON.stringify(currentSettings));
  } catch {
    // Ignore storage access errors
  }
}

function refreshDateUI() {
  const now = new Date();
  const locale = getDateLocale();
  const todayEl = $("#today");
  if (todayEl) {
    todayEl.textContent = now.toLocaleDateString(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric"
    });
  }
  const eyebrowEl = $("#greeting-eyebrow");
  if (eyebrowEl) {
    const weekday = now.toLocaleDateString(locale, { weekday: "long" });
    eyebrowEl.textContent = t("greetingEyebrow", { weekday });
  }
}

function updateCrumbLabel(v) {
  const crumbMap = {
    dashboard: t("crumbDashboard"),
    applications: t("crumbApplications"),
    reports: t("crumbReports"),
    profile: t("crumbProfile"),
    settings: t("crumbSettings")
  };
  const el = $("#crumb-label");
  if (el) el.textContent = crumbMap[v] || t("crumbDashboard");
}

function applyLanguageUI(lang) {
  const active = setActiveLanguage(lang);
  currentSettings.language = active;
  applyStaticTranslations();
  refreshDateUI();
  updateCrumbLabel(currentView);
  const langSelect = $("#set-language");
  if (langSelect) langSelect.value = active;
  if (currentProfile) {
    applyProfileToUI(currentProfile);
  }
  if (currentUser && currentUser.emailVerified) {
    render();
    if (selectedId) {
      openCase(selectedId, false, false);
    }
  }
}

function applySettingsToUI() {
  document.body.classList.toggle("compact-tables", currentSettings.density === "compact");
  $("#sort-filter").value = currentSettings.defaultSort;

  const langSelect = $("#set-language");
  if (langSelect) langSelect.value = currentSettings.language;
  $("#set-default-view").value = currentSettings.defaultView;
  $("#set-sla-days").value = String(currentSettings.slaWarnDays);
  $("#set-income-threshold").value = String(currentSettings.incomeThreshold);
  $("#set-default-sort").value = currentSettings.defaultSort;
  $("#set-density").value = currentSettings.density;
  $("#set-auto-ai").checked = !!currentSettings.autoRunAi;
  $("#set-notif-badge").checked = !!currentSettings.showNotifBadge;
}

const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

function nowStamp() {
  const now = new Date();
  const locale = getDateLocale();
  return (
    now.toLocaleDateString(locale, { day: "numeric", month: "short" }) +
    " · " +
    now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
  );
}

function stageName(a) {
  if (a.status === "approved") return t("statusApproved");
  if (a.status === "rejected") return t("statusRejected");
  return stageDisplayName(a.stage ?? 0);
}

function stageClass(a) {
  if (a.status === "approved") return "approved";
  if (a.status === "rejected") return "rejected";
  return "s" + Math.min(a.stage, 3);
}

function statusPillHtml(a) {
  if (a.status === "approved") return `<span class="status-pill approved">${esc(t("statusApproved"))}</span>`;
  if (a.status === "rejected") return `<span class="status-pill rejected">${esc(t("statusRejected"))}</span>`;
  const urgent = a.priority === "urgent" || a.age >= currentSettings.slaWarnDays;
  return `<span class="status-pill ${urgent ? "urgent" : "normal"}">${esc(urgent ? t("priorityUrgent") : t("priorityNormal"))}</span>`;
}

let toastTimer = null;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

function translateAuthError(err) {
  const code = err?.code || "";
  if (code === "auth/operation-not-allowed") return t("errOpNotAllowed");
  if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
    return t("errInvalidCred");
  }
  if (code === "auth/email-already-in-use") return t("errEmailInUse");
  if (code === "auth/weak-password") return t("errWeakPass");
  if (code === "auth/invalid-email") return t("errInvalidEmail");
  if (code === "auth/popup-closed-by-user") return t("errPopupClosed");
  if (code === "auth/too-many-requests") return t("errTooManyRequests");
  if (code === "auth/expired-action-code" || code === "auth/invalid-action-code") return t("errExpiredCode");
  return err?.message || t("errAuthGeneric");
}

function showAuthFeedback(type, msg) {
  const errEl = $("#auth-error");
  const okEl = $("#auth-success");
  errEl.classList.add("hidden");
  okEl.classList.add("hidden");
  if (!msg) return;
  if (type === "error") {
    errEl.textContent = msg;
    errEl.classList.remove("hidden");
  } else {
    okEl.textContent = msg;
    okEl.classList.remove("hidden");
  }
}

function showForgotFeedback(type, msg) {
  const errEl = $("#forgot-error");
  const okEl = $("#forgot-success");
  errEl.classList.add("hidden");
  okEl.classList.add("hidden");
  if (!msg) return;
  if (type === "error") {
    errEl.textContent = msg;
    errEl.classList.remove("hidden");
  } else {
    okEl.textContent = msg;
    okEl.classList.remove("hidden");
  }
}

function showResetFeedback(type, msg) {
  const errEl = $("#reset-error");
  const okEl = $("#reset-success");
  errEl.classList.add("hidden");
  okEl.classList.add("hidden");
  if (!msg) return;
  if (type === "error") {
    errEl.textContent = msg;
    errEl.classList.remove("hidden");
  } else {
    okEl.textContent = msg;
    okEl.classList.remove("hidden");
  }
}

function switchAuthTab(tab) {
  showAuthFeedback(null, "");
  const isLogin = tab === "login";
  $("#tab-login").classList.toggle("active", isLogin);
  $("#tab-signup").classList.toggle("active", !isLogin);
  $("#tab-login").setAttribute("aria-selected", String(isLogin));
  $("#tab-signup").setAttribute("aria-selected", String(!isLogin));
  $("#login-form").classList.toggle("hidden", !isLogin);
  $("#signup-form").classList.toggle("hidden", isLogin);
}

function setScreenState(state) {
  $("#auth-loading-screen").classList.toggle("hidden", state !== "loading");
  $("#auth-screen").classList.toggle("hidden", state !== "auth");
  $("#verify-screen").classList.toggle("hidden", state !== "verify");
  $("#forgot-screen").classList.toggle("hidden", state !== "forgot");
  $("#reset-password-screen").classList.toggle("hidden", state !== "reset");
  $("#app-shell").classList.toggle("hidden", state !== "app");
}

let activeResetOobCode = null;
let forgotCooldownTimer = null;

function getAuthActionParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    mode: params.get("mode") || "",
    oobCode: params.get("oobCode") || ""
  };
}

function openAuthScreen({ updateUrl = true } = {}) {
  showAuthFeedback(null, "");
  if (updateUrl && window.location.pathname !== "/") {
    window.history.pushState({ page: "auth" }, "", "/");
  }
  setScreenState("auth");
}

function openForgotPasswordPage({ updateUrl = true, prefillEmail = "" } = {}) {
  showForgotFeedback(null, "");
  const loginEmail = $("#login-form input[name='email']")?.value?.trim() || "";
  const targetEmail = (prefillEmail || loginEmail).trim();
  if (targetEmail && $("#forgot-email-input")) {
    $("#forgot-email-input").value = targetEmail;
  }
  if (updateUrl && window.location.pathname !== "/forgot-password") {
    window.history.pushState({ page: "forgot" }, "", "/forgot-password");
  }
  setScreenState("forgot");
  $("#forgot-email-input")?.focus();
}

async function sendPasswordResetSafely(email) {
  const actionCodeSettings = {
    url: `${window.location.origin}/`,
    handleCodeInApp: false
  };
  try {
    await sendPasswordResetEmail(auth, email, actionCodeSettings);
  } catch (error) {
    if (error?.code === "auth/unauthorized-continue-uri" || error?.code === "auth/invalid-continue-uri") {
      await sendPasswordResetEmail(auth, email);
      return;
    }
    throw error;
  }
}

async function handleAuthActionParams() {
  const { mode, oobCode } = getAuthActionParams();
  if (!mode || !oobCode) return false;

  if (mode === "resetPassword") {
    activeResetOobCode = oobCode;
    showResetFeedback(null, "");
    $("#reset-title").textContent = t("resetTitleChoose");
    $("#reset-subtitle").textContent = t("resetSubtitleVerifying");
    $("#reset-password-form").classList.add("hidden");
    $("#reset-expired-actions").classList.add("hidden");
    $("#reset-done-actions").classList.add("hidden");
    setScreenState("reset");

    try {
      const email = await verifyPasswordResetCode(auth, oobCode);
      $("#reset-subtitle").textContent = t("resetSubtitleFor", { email });
      $("#reset-password-form").classList.remove("hidden");
      $("#reset-new-password")?.focus();
    } catch (error) {
      activeResetOobCode = null;
      $("#reset-title").textContent = t("resetTitleExpired");
      $("#reset-subtitle").textContent = t("resetSubtitleExpired");
      showResetFeedback("error", translateAuthError(error));
      $("#reset-expired-actions").classList.remove("hidden");
    }
    return true;
  }

  if (mode === "verifyEmail") {
    try {
      await applyActionCode(auth, oobCode);
      if (auth.currentUser) {
        await auth.currentUser.reload();
      }
      window.history.replaceState({}, "", "/");
      toast(t("verifyEmailDoneToast"));
    } catch (error) {
      window.history.replaceState({}, "", "/");
      showAuthFeedback("error", translateAuthError(error));
    }
    return false;
  }

  return false;
}

function openView(v) {
  currentView = v;
  document.querySelectorAll(".view").forEach((x) => x.classList.add("hidden"));
  $("#" + v + "-view").classList.remove("hidden");
  document.querySelectorAll(".nav-item").forEach((x) => {
    x.classList.toggle("active", x.dataset.view === v);
  });
  updateCrumbLabel(v);
}

function getProviderSummary() {
  const providers = currentUser?.providerData || [];
  const isGoogle = providers.some((p) => p.providerId === "google.com");
  return isGoogle
    ? { label: t("providerGoogleLabel"), short: t("providerGoogleShort"), isPassword: false }
    : { label: t("providerPassLabel"), short: t("providerPassShort"), isPassword: true };
}

function normalizeProfileFields(profile) {
  const mappedOffice = LEGACY_OFFICE_MAP[profile.office] || profile.office;
  const mappedDesk = LEGACY_DESK_MAP[profile.desk] || profile.desk;
  const office = VALID_OFFICES.includes(mappedOffice) ? mappedOffice : VALID_OFFICES[0];
  const desk = VALID_DESKS.includes(mappedDesk) ? mappedDesk : VALID_DESKS[3];
  const name = profile.name || t("officerDefault");
  const mappedAvatar = LEGACY_AVATAR_MAP[profile.avatarChar] || profile.avatarChar;
  const avatarChar = (mappedAvatar || name || "O").trim().slice(0, 2) || "O";
  return { ...profile, office, desk, name, avatarChar };
}

function applyProfileToUI(rawProfile) {
  const profile = normalizeProfileFields(rawProfile);
  const prevDesk = currentProfile?.desk;
  currentProfile = profile;
  const { office, desk, name, avatarChar } = profile;
  const officeLabel = officeDisplayName(office);
  const deskLabel = deskDisplayName(desk);
  const email = profile.email || currentUser?.email || "";
  const prov = getProviderSummary();

  $("#current-office-label").textContent = officeLabel;
  $("#topbar-office").textContent = officeLabel;
  document.querySelectorAll(".office-option").forEach((b) => {
    b.classList.toggle("active", b.dataset.office === office);
  });

  $("#officer-name-label").textContent = name;
  $("#officer-role-label").textContent = deskLabel;
  $("#officer-email-label").textContent = email;
  $("#officer-avatar").textContent = avatarChar;
  $("#top-avatar").textContent = avatarChar;
  $("#greeting-role").textContent = name;
  document.querySelectorAll(".role-option[data-role]").forEach((b) => {
    b.classList.toggle("active", b.dataset.role === desk);
  });

  // Populate Profile Popup
  $("#pop-avatar").textContent = avatarChar;
  $("#pop-name").textContent = name;
  $("#pop-email").textContent = email;
  $("#pop-office").textContent = officeLabel;
  $("#pop-desk").textContent = deskLabel;

  // Populate Profile Screen
  $("#profile-hero-avatar").textContent = avatarChar;
  $("#profile-hero-name").textContent = name;
  $("#profile-hero-email").textContent = email;
  $("#profile-provider-text").textContent = prov.label;
  $("#profile-provider-badge").textContent = prov.short;
  $("#profile-name-input").value = name;
  $("#profile-avatar-input").value = avatarChar;
  $("#profile-office-select").value = office;
  $("#profile-desk-select").value = desk;
  $("#profile-email-readonly").value = email;
  $("#profile-uid").textContent = currentUser?.uid ? `${currentUser.uid.slice(0, 12)}...` : "";
  $("#profile-reset-pass-btn").classList.toggle("hidden", !prov.isPassword);

  if (prevDesk && prevDesk !== desk && selectedId) {
    editingReport = false;
    pendingDecision = null;
    const activeCase = apps.find((item) => item.docId === selectedId);
    if (activeCase) renderDrawerContent(activeCase);
  }
}

async function ensureUserProfile(user) {
  const path = `users/${user.uid}`;
  const userRef = doc(db, "users", user.uid);
  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path, auth);
  }

  if (snap.exists()) {
    const raw = snap.data();
    const normalized = normalizeProfileFields(raw);
    if (raw.office !== normalized.office || raw.desk !== normalized.desk || raw.avatarChar !== normalized.avatarChar) {
      try {
        await updateDoc(userRef, {
          office: normalized.office,
          desk: normalized.desk,
          avatarChar: normalized.avatarChar,
          updatedAt: serverTimestamp()
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path, auth);
      }
    }
    return normalized;
  }

  const rawName = (pendingSignupMeta?.name || user.displayName || user.email?.split("@")[0] || "Officer").trim().slice(0, 120);
  const office = VALID_OFFICES.includes(pendingSignupMeta?.office) ? pendingSignupMeta.office : VALID_OFFICES[0];
  const desk = VALID_DESKS.includes(pendingSignupMeta?.desk) ? pendingSignupMeta.desk : VALID_DESKS[3];
  const avatarChar = rawName.slice(0, 1).toUpperCase() || "O";
  pendingSignupMeta = null;

  const newProfile = {
    uid: user.uid,
    name: rawName,
    email: (user.email || "").slice(0, 200),
    office,
    desk,
    avatarChar,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  try {
    await setDoc(userRef, newProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path, auth);
  }

  return {
    ...newProfile,
    createdAt: new Date(),
    updatedAt: new Date()
  };
}

function subscribeApplications(uid) {
  if (appsUnsubscribe) {
    appsUnsubscribe();
    appsUnsubscribe = null;
  }

  const q = query(
    collection(db, "applications"),
    where("ownerId", "==", uid),
    limit(50)
  );

  appsUnsubscribe = onSnapshot(
    q,
    (snapshot) => {
      apps = snapshot.docs.map((d) => ({
        docId: d.id,
        ...d.data()
      }));
      render();
      if (selectedId) {
        const stillExists = apps.some((a) => a.docId === selectedId);
        if (!stillExists) closeCase();
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, "applications", auth);
    }
  );
}

function personCell(a) {
  return `<div class="person-cell"><strong>${esc(a.name)}</strong><span>${esc(a.village)}</span></div>`;
}

function rowHtml(a, all = false) {
  const isDone = a.status !== "pending";
  return `<tr data-id="${esc(a.docId)}">
    <td>${personCell(a)}</td>
    ${all ? `<td class="mono">${esc(a.caseNumber)}</td>` : ""}
    <td><span class="stage-pill ${stageClass(a)}">${esc(stageName(a))}</span></td>
    ${all ? `<td>${esc(a.received)}</td>` : ""}
    <td><span class="days ${!isDone && a.age >= currentSettings.slaWarnDays ? "late" : ""}">${a.age} ${esc(t("daysSuffix"))}</span></td>
    <td>${statusPillHtml(a)}</td>
    <td class="arrow-cell" aria-hidden="true">›</td>
  </tr>`;
}

function hasMissingDocs(a) {
  return DOC_FIELDS.some(([key]) => !a.docs?.[key]);
}

function renderNotifications() {
  const warnDays = currentSettings.slaWarnDays;
  const urgentCases = apps.filter(
    (a) => a.status === "pending" && (a.priority === "urgent" || a.age >= warnDays || hasMissingDocs(a))
  );
  const badge = $("#notif-count");
  if (currentSettings.showNotifBadge && urgentCases.length > 0) {
    badge.textContent = String(urgentCases.length);
    badge.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
  }

  const list = $("#notif-list");
  if (!urgentCases.length) {
    list.innerHTML = `<div class="notif-empty">${esc(t("notifEmpty"))}</div>`;
    return;
  }

  list.innerHTML = urgentCases
    .slice(0, 6)
    .map((a) => {
      const missingCount = DOC_FIELDS.filter(([k]) => !a.docs?.[k]).length;
      const tags = [];
      if (a.age >= warnDays) tags.push(t("notifNearSla", { age: a.age }));
      else if (a.priority === "urgent") tags.push(t("notifHighPriority"));
      if (missingCount > 0) tags.push(t("notifMissingDocs", { count: missingCount }));
      return `<button type="button" class="notif-item" data-notif-id="${esc(a.docId)}">
        <strong>${esc(a.name)} · <span class="mono">${esc(a.caseNumber)}</span></strong>
        <span>${esc(tags.join(" · "))}</span>
      </button>`;
    })
    .join("");
}

function renderDashboard() {
  const warnDays = currentSettings.slaWarnDays;
  const pending = apps.filter((a) => a.status === "pending");
  const doneApps = apps.filter((a) => a.status !== "pending");
  const approvedCount = doneApps.filter((a) => a.status === "approved").length;
  const rejectedCount = doneApps.filter((a) => a.status === "rejected").length;
  const urgentCount = pending.filter((a) => a.priority === "urgent" || a.age >= warnDays).length;
  const avgDays = pending.length
    ? (pending.reduce((sum, a) => sum + Number(a.age || 0), 0) / pending.length).toFixed(1)
    : "0.0";

  $("#stat-pending").textContent = String(pending.length);
  $("#stat-urgent").textContent = String(urgentCount).padStart(2, "0");
  $("#stat-done").textContent = String(doneApps.length).padStart(2, "0");
  $("#stat-done-breakdown").textContent = t("statDoneBreakdown", { approved: approvedCount, rejected: rejectedCount });
  $("#stat-avg-days").textContent = avgDays;
  $("#stage-total-tag").textContent = t("stageTotalTag", { count: pending.length });

  const sortedPending = [...pending].sort((a, b) => {
    const aScore = (a.priority === "urgent" || a.age >= warnDays ? 100 : 0) + a.age;
    const bScore = (b.priority === "urgent" || b.age >= warnDays ? 100 : 0) + b.age;
    return bScore - aScore;
  });

  $("#priority-rows").innerHTML =
    sortedPending.slice(0, 5).map((a) => rowHtml(a)).join("") ||
    `<tr><td colspan="5" class="empty-state-cell">${esc(t("emptyPendingMsg"))}<div class="empty-state-actions" style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap"><button type="button" class="primary-button" id="empty-new-btn">${esc(t("emptyNewBtn"))}</button><button type="button" class="secondary-button" id="empty-seed-btn">${esc(t("emptySeedBtn"))}</button></div></td></tr>`;

  $("#empty-new-btn")?.addEventListener("click", openModal);
  $("#empty-seed-btn")?.addEventListener("click", seedSampleApplications);

  const counts = [0, 1, 2, 3].map((n) => pending.filter((a) => a.stage === n).length);
  const total = Math.max(pending.length, 1);
  $("#stage-breakdown").innerHTML = STAGES.map(
    (_, i) => `<div>
      <div class="stage-line-head"><span>${esc(stageDisplayName(i))}</span><strong>${counts[i]}</strong></div>
      <div class="track"><div class="fill ${["c3", "c1", "c2", "c4"][i]}" style="width:${(counts[i] / total) * 100}%"></div></div>
    </div>`
  ).join("");

  const events = [...apps]
    .filter((a) => a.lastEventLabel)
    .slice(0, 5);

  $("#recent-activity").innerHTML =
    events
      .map(
        (a) => `<div class="activity-item">
          <i class="activity-dot" aria-hidden="true"></i>
          <div>
            <strong>${esc(a.name)} · ${esc(eventDisplayLabel(a.lastEventLabel))}</strong>
            <p>${esc(a.lastEventDesc)} <span class="mono">${esc(a.caseNumber)}</span></p>
          </div>
          <time>${esc(a.lastEventTime)}</time>
        </div>`
      )
      .join("") || `<div class="notif-empty">${esc(t("recentEmpty"))}</div>`;
}

function getFilteredApps() {
  const q = $("#search-input").value.trim().toLowerCase();
  const sf = $("#stage-filter").value;
  const pf = $("#priority-filter").value;
  const sortBy = $("#sort-filter").value;

  const filtered = apps.filter((a) => {
    const matchesText =
      !q || (a.name + " " + a.caseNumber + " " + a.village).toLowerCase().includes(q);
    let matchesStage = true;
    if (sf === "done") matchesStage = a.status !== "pending";
    else if (sf === "approved") matchesStage = a.status === "approved";
    else if (sf === "rejected") matchesStage = a.status === "rejected";
    else if (sf !== "all") matchesStage = a.status === "pending" && String(a.stage) === sf;

    const isUrgent = a.priority === "urgent" || (a.status === "pending" && a.age >= currentSettings.slaWarnDays);
    const matchesPriority =
      pf === "all" || (pf === "urgent" ? isUrgent : !isUrgent);

    return matchesText && matchesStage && matchesPriority;
  });

  filtered.sort((a, b) => {
    if (sortBy === "age-asc") return a.age - b.age;
    if (sortBy === "income-desc") return Number(b.income) - Number(a.income);
    return b.age - a.age;
  });

  return filtered;
}

function renderAll() {
  const filtered = getFilteredApps();
  $("#all-rows").innerHTML =
    filtered.map((a) => rowHtml(a, true)).join("") ||
    `<tr><td colspan="7" class="empty-state-cell">${esc(t("emptyFilteredMsg"))}<div class="empty-state-actions"><button type="button" class="secondary-button" id="clear-filters-btn">${esc(t("clearFiltersBtn"))}</button></div></td></tr>`;

  $("#clear-filters-btn")?.addEventListener("click", () => {
    $("#search-input").value = "";
    $("#stage-filter").value = "all";
    $("#priority-filter").value = "all";
    $("#sort-filter").value = currentSettings.defaultSort;
    renderAll();
  });
}

function renderReports() {
  const warnDays = currentSettings.slaWarnDays;
  const total = apps.length;
  const doneApps = apps.filter((a) => a.status !== "pending");
  const pending = apps.filter((a) => a.status === "pending");
  const disposalRate = total ? Math.round((doneApps.length / total) * 100) : 0;

  const returnedCount = apps.filter((a) => {
    const lbl = String(a.lastEventLabel || "");
    return lbl.includes("Returned") || lbl.includes("वापस");
  }).length;
  const finalStagePending = pending.filter((a) => a.stage === 3).length;
  const withinSlaDone = doneApps.filter((a) => Number(a.age) <= 15).length;
  const slaRate = doneApps.length ? Math.round((withinSlaDone / doneApps.length) * 100) : 100;
  const missingDocsPending = pending.filter((a) => hasMissingDocs(a)).length;
  const atRiskPending = pending.filter((a) => Number(a.age) >= warnDays).length;

  $("#report-disposal-rate").textContent = String(disposalRate);
  $("#report-disposal-detail").textContent = t("reportDisposalDetail", { done: doneApps.length, total });
  $("#report-returned").textContent = String(returnedCount);
  $("#report-final").textContent = String(finalStagePending);
  $("#report-sla-rate").textContent = String(slaRate);

  $("#metric-sla").textContent = `${slaRate}%`;
  $("#metric-missing-docs").textContent = `${missingDocsPending} ${t("casesSuffix")}`;
  $("#metric-at-risk").textContent = `${atRiskPending} ${t("casesSuffix")}`;
  $("#metric-reason-rate").textContent = "100%";

  const maxCount = Math.max(total, 1);
  const stageRows = [
    ...STAGES.map((_, idx) => ({
      label: stageDisplayName(idx),
      count: pending.filter((a) => a.stage === idx).length,
      cls: ["c3", "c1", "c2", "c4"][idx]
    })),
    {
      label: t("reportDisposedLabel"),
      count: doneApps.length,
      cls: "c1"
    }
  ];

  $("#report-stage-list").innerHTML = stageRows
    .map(
      (r) => `<div>
        <div class="stage-line-head"><span>${esc(r.label)}</span><strong>${r.count}</strong></div>
        <div class="track"><div class="fill ${r.cls}" style="width:${(r.count / maxCount) * 100}%"></div></div>
      </div>`
    )
    .join("");
}

function renderProfileStats() {
  const total = apps.length;
  const pending = apps.filter((a) => a.status === "pending");
  const doneApps = apps.filter((a) => a.status !== "pending");
  const approved = doneApps.filter((a) => a.status === "approved").length;
  const rejected = doneApps.filter((a) => a.status === "rejected").length;
  const urgent = pending.filter((a) => a.priority === "urgent" || a.age >= currentSettings.slaWarnDays).length;

  $("#pop-workload").textContent = t("workloadSummary", { pending: pending.length, done: doneApps.length });
  $("#prof-stat-total").textContent = String(total);
  $("#prof-stat-pending").textContent = String(pending.length);
  $("#prof-stat-urgent").textContent = String(urgent);
  $("#prof-stat-done").textContent = `${approved} / ${rejected}`;
}

function render() {
  renderDashboard();
  renderAll();
  renderReports();
  renderNotifications();
  renderProfileStats();
}

function buildAIAnalysis(a) {
  const missing = DOC_FIELDS.filter(([k]) => !a.docs?.[k]).map(([k]) => docDisplayName(k));
  const notes = [];
  const incomeLimit = currentSettings.incomeThreshold;
  const warnDays = currentSettings.slaWarnDays;

  if (missing.length) {
    notes.push(t("aiMissingDocs", { list: missing.join(", ") }));
  } else {
    notes.push(t("aiCompleteDocs"));
  }

  if (Number(a.income) > incomeLimit) {
    notes.push(
      t("aiIncomeHigh", {
        income: Number(a.income).toLocaleString("en-IN"),
        limit: incomeLimit.toLocaleString("en-IN")
      })
    );
  }

  const reportLower = (a.report || "").toLowerCase();
  const hasDiscrepancy =
    reportLower.includes("discrepancy") ||
    reportLower.includes("mismatch") ||
    reportLower.includes("clarification") ||
    reportLower.includes("differ") ||
    reportLower.includes("अंतर") ||
    reportLower.includes("विसंगति") ||
    reportLower.includes("स्पष्टीकरण");

  if (hasDiscrepancy) {
    notes.push(t("aiDiscrepancy"));
  }

  if (a.status === "pending" && Number(a.age) >= warnDays) {
    notes.push(t("aiNearSla", { age: a.age }));
  }

  let suggestedRemark = t("aiSuggestConsistent");
  if (missing.length) {
    suggestedRemark = t("aiSuggestMissing", { list: missing.join(", ") });
  } else if (hasDiscrepancy) {
    suggestedRemark = t("aiSuggestDiscrepancy");
  }

  return { notes, suggestedRemark };
}

function runAI(a) {
  const { notes, suggestedRemark } = buildAIAnalysis(a);
  $("#ai-result").innerHTML =
    `<ul>${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` +
    `<p><strong>${esc(t("aiSuggestedRemarkLabel"))}</strong> "${esc(suggestedRemark)}"</p>` +
    `<p><strong>${esc(t("aiDemoNoteLabel"))}</strong> ${esc(t("aiDemoNoteText"))}</p>`;
}

async function fetchCaseHistory(docId) {
  const path = `applications/${docId}/history`;
  try {
    const q = query(collection(db, "applications", docId, "history"), orderBy("createdAt", "asc"), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path, auth);
  }
}

async function mutateApplication(a, appUpdates, historyLabel, historyDesc) {
  if (!currentUser) return;
  const stamp = nowStamp();
  const appPath = `applications/${a.docId}`;
  const batch = writeBatch(db);
  const appRef = doc(db, "applications", a.docId);
  const histRef = doc(collection(db, "applications", a.docId, "history"));

  batch.update(appRef, {
    ...appUpdates,
    lastEventLabel: historyLabel.slice(0, 100),
    lastEventDesc: historyDesc.slice(0, 300),
    lastEventTime: stamp.slice(0, 60),
    updatedAt: serverTimestamp()
  });

  batch.set(histRef, {
    ownerId: currentUser.uid,
    label: historyLabel.slice(0, 100),
    desc: historyDesc.slice(0, 500),
    timeLabel: stamp.slice(0, 60),
    createdAt: serverTimestamp()
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, appPath, auth);
  }
}

async function openCase(docId, resetSubStates = true, reloadHistory = true) {
  const a = apps.find((item) => item.docId === docId);
  if (!a) return;
  selectedId = docId;
  if (resetSubStates) {
    editingReport = false;
    pendingDecision = null;
  }

  $("#drawer-name").textContent = a.name;
  $("#drawer-id").textContent = a.caseNumber;
  $("#drawer-backdrop").classList.remove("hidden");
  $("#case-drawer").classList.remove("hidden");

  if (reloadHistory) {
    selectedHistory = [{ label: a.lastEventLabel || "Application Received", desc: a.lastEventDesc || "", timeLabel: a.lastEventTime || "" }];
    renderDrawerContent(a);
    try {
      const loaded = await fetchCaseHistory(docId);
      if (selectedId === docId && loaded.length) {
        selectedHistory = loaded;
        renderDrawerContent(a);
      }
    } catch {
      // Error surfaced cleanly by handleFirestoreError
    }
  } else {
    renderDrawerContent(a);
  }
}

function getDeskPermissions(a) {
  const done = a.status !== "pending";
  const desk = currentProfile?.desk || VALID_DESKS[3];
  const requiredDesk = VALID_DESKS[a.stage] || VALID_DESKS[0];
  const isStageOwner = !done && desk === requiredDesk;
  return {
    done,
    desk,
    requiredDesk,
    isStageOwner,
    canToggleDocs:
      !done &&
      ((a.stage === 0 && desk === "Intake Clerk") ||
        (a.stage === 1 && desk === "Field Officer / Patwari")),
    canEditRemarks: !done && a.stage === 1 && desk === "Field Officer / Patwari",
    canAdvance: isStageOwner && a.stage < 3,
    canReturn: isStageOwner && a.stage > 0,
    canApproveReject: isStageOwner && a.stage === 3,
    canAddNote: !done
  };
}

function renderDrawerContent(a) {
  const perms = getDeskPermissions(a);
  const done = perms.done;
  const stageLabel = stageDisplayName(a.stage ?? 0);
  const requiredDeskLabel = deskDisplayName(perms.requiredDesk);
  const currentDeskLabel = deskDisplayName(perms.desk);

  const steps = STAGES.map(
    (_, i) => `<div class="step ${a.stage > i || done ? "done" : a.stage === i ? "active" : ""}"></div>`
  ).join("");
  const labels = STAGES.map(
    (_, i) => `<span class="${a.stage === i && !done ? "current" : ""}">${esc(stageDisplayName(i))}</span>`
  ).join("");

  const roleBannerHtml = !done
    ? `<div class="role-notice ${perms.isStageOwner ? "active" : ""}">${esc(
        perms.isStageOwner
          ? t("roleBannerActive", { currentDesk: currentDeskLabel, stage: stageLabel })
          : t("roleBannerLocked", {
              requiredDesk: requiredDeskLabel,
              stage: stageLabel,
              currentDesk: currentDeskLabel
            })
      )}</div>`
    : "";

  const docsHtml = DOC_FIELDS.map(([key, canonicalLabel]) => {
    const ok = !!a.docs?.[key];
    const displayLabel = docDisplayName(key);
    return `<div class="doc-row">
      <span>${esc(displayLabel)}</span>
      <div class="doc-status-wrap">
        <strong class="${ok ? "doc-ok" : "doc-missing"}">${esc(ok ? t("docAvailable") : t("docMissing"))}</strong>
        ${
          perms.canToggleDocs
            ? `<button type="button" class="doc-toggle-btn" data-doc-key="${esc(key)}" data-doc-label="${esc(canonicalLabel)}">${esc(
                ok ? t("docMarkMissing") : t("docVerify")
              )}</button>`
            : ""
        }
      </div>
    </div>`;
  }).join("");

  const reportBlock =
    editingReport && perms.canEditRemarks
      ? `<div class="report-edit-box">
          <textarea id="report-textarea" maxlength="1000" placeholder="${esc(t("reportPlaceholder"))}">${esc(a.report || "")}</textarea>
          <div class="report-edit-actions">
            <button type="button" class="secondary-button" id="cancel-report-btn">${esc(t("cancelBtn"))}</button>
            <button type="button" class="primary-button" id="save-report-btn">${esc(t("saveRemarksBtn"))}</button>
          </div>
        </div>`
      : `<div class="ai-card"><p>${esc(a.report || t("noRemarksText"))}</p></div>`;

  let decisionAreaHtml = "";
  if (done) {
    const statusText = a.status === "approved" ? t("statusApproved") : t("statusRejected");
    decisionAreaHtml = `<div class="action-area">
      <div class="action-buttons" style="justify-content:space-between;align-items:center">
        <span class="status-pill ${a.status}">${esc(statusText)}</span>
        <button type="button" class="note-btn" id="print-case">${esc(t("printBtn"))}</button>
      </div>
      <p class="ai-disclaimer">${esc(t("disposedDisclaimer"))}</p>
    </div>`;
  } else {
    const decisionConfig = {
      return: {
        title: t("decisionReturnTitle"),
        chips: t("decisionReturnChips"),
        btnClass: "return",
        btnLabel: t("decisionReturnBtn")
      },
      approve: {
        title: t("decisionApproveTitle"),
        chips: t("decisionApproveChips"),
        btnClass: "approve",
        btnLabel: t("decisionApproveBtn")
      },
      reject: {
        title: t("decisionRejectTitle"),
        chips: t("decisionRejectChips"),
        btnClass: "reject",
        btnLabel: t("decisionRejectBtn")
      },
      note: {
        title: t("decisionNoteTitle"),
        chips: t("decisionNoteChips"),
        btnClass: "advance",
        btnLabel: t("decisionNoteBtn")
      }
    };

    const allowedDecision =
      pendingDecision === "note" ||
      (pendingDecision === "return" && perms.canReturn) ||
      ((pendingDecision === "approve" || pendingDecision === "reject") && perms.canApproveReject);

    const activeCfg = pendingDecision && allowedDecision ? decisionConfig[pendingDecision] : null;
    const decisionBoxHtml = activeCfg
      ? `<div class="decision-box" id="decision-box">
          <div class="decision-box-title">${esc(activeCfg.title)}</div>
          <div class="reason-chips">
            ${activeCfg.chips
              .map((chip) => `<button type="button" class="reason-chip" data-chip="${esc(chip)}">${esc(chip)}</button>`)
              .join("")}
          </div>
          <textarea id="decision-reason-input" class="decision-textarea" maxlength="450" placeholder="${esc(t("decisionPlaceholder"))}"></textarea>
          <div class="report-edit-actions">
            <button type="button" class="secondary-button" id="cancel-decision-btn">${esc(t("cancelBtn"))}</button>
            <button type="button" class="${activeCfg.btnClass}" id="confirm-decision-btn">${esc(activeCfg.btnLabel)}</button>
          </div>
        </div>`
      : "";

    decisionAreaHtml = `<div class="action-area">
      <h3>${esc(t("nextActionTitle"))}</h3>
      <div class="action-buttons">
        ${
          a.stage < 3
            ? `<button type="button" class="advance" id="advance-case" ${perms.canAdvance ? "" : "disabled"}>${esc(
                a.stage === 2 ? t("sendFinalBtn") : t("advanceBtn")
              )} →</button>`
            : ""
        }
        ${
          a.stage > 0
            ? `<button type="button" class="return" id="return-case" ${perms.canReturn ? "" : "disabled"}>${esc(t("returnBtn"))}</button>`
            : ""
        }
        <button type="button" class="note-btn" id="add-note-case">${esc(t("addNoteBtn"))}</button>
        ${
          a.stage === 3
            ? `<button type="button" class="approve" id="approve-case" ${perms.canApproveReject ? "" : "disabled"}>${esc(t("approveBtn"))}</button>
               <button type="button" class="reject" id="reject-case" ${perms.canApproveReject ? "" : "disabled"}>${esc(t("rejectBtn"))}</button>`
            : ""
        }
      </div>
      ${
        !perms.isStageOwner
          ? `<p class="role-action-hint">${esc(t("roleActionHint", { requiredDesk: requiredDeskLabel }))}</p>`
          : ""
      }
      ${decisionBoxHtml}
    </div>`;
  }

  $("#drawer-content").innerHTML = `
    <div class="case-section">
      <div class="detail-grid">
        <div class="detail-item"><span>${esc(t("detailVillage"))}</span><strong>${esc(a.village)}</strong></div>
        <div class="detail-item"><span>${esc(t("detailReceived"))}</span><strong>${esc(a.received)}</strong></div>
        <div class="detail-item"><span>${esc(t("detailIncome"))}</span><strong class="tabular">₹ ${Number(a.income).toLocaleString("en-IN")}</strong></div>
        <div class="detail-item"><span>${esc(t("detailPending"))}</span><strong class="tabular">${a.age} ${esc(t("daysSuffix"))}</strong></div>
      </div>
    </div>

    <div class="case-section">
      <h3>${esc(t("workflowProgress"))}</h3>
      <div class="stepper">${steps}</div>
      <div class="step-labels">${labels}</div>
      ${roleBannerHtml}
    </div>

    <div class="case-section">
      <div class="case-section-head">
        <h3>${esc(t("documentChecklist"))}</h3>
        ${!done && !perms.canToggleDocs ? `<span class="lock-hint">${esc(t("roleTagDocsLocked"))}</span>` : ""}
      </div>
      ${docsHtml}
    </div>

    <div class="case-section">
      <div class="case-section-head">
        <h3>${esc(t("fieldRemarksTitle"))}</h3>
        ${
          perms.canEditRemarks && !editingReport
            ? `<button type="button" class="inline-edit-btn" id="edit-report-btn">${esc(t("editBtn"))}</button>`
            : !done && !perms.canEditRemarks
              ? `<span class="lock-hint">${esc(t("roleTagRemarksLocked"))}</span>`
              : ""
        }
      </div>
      ${reportBlock}
    </div>

    <div class="case-section">
      <h3>${esc(t("aiTitle"))}</h3>
      <div class="ai-card">
        <div class="ai-title">${esc(t("aiCardTitle"))}</div>
        <div id="ai-result"><p>${esc(t("aiIntro"))}</p></div>
        <button type="button" class="ai-button" id="run-ai">${esc(t("aiRunBtn"))}</button>
        <div class="ai-disclaimer">${esc(t("aiDisclaimer"))}</div>
      </div>
    </div>

    <div class="case-section">
      <h3>${esc(t("actionHistoryTitle"))}</h3>
      <div class="history">
        ${selectedHistory
          .map(
            (h) => `<div class="history-item">
              <strong>${esc(eventDisplayLabel(h.label))}</strong>
              <p>${esc(h.desc)}</p>
              <time>${esc(h.timeLabel)}</time>
            </div>`
          )
          .join("")}
      </div>
    </div>

    ${decisionAreaHtml}
  `;

  $("#run-ai").onclick = () => runAI(a);
  if (currentSettings.autoRunAi) {
    runAI(a);
  }

  document.querySelectorAll(".doc-toggle-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!getDeskPermissions(a).canToggleDocs) {
        toast(t("toastRoleDenied", { desk: deskDisplayName(perms.requiredDesk) }));
        return;
      }
      const key = btn.dataset.docKey;
      const canonicalLabel = btn.dataset.docLabel;
      const displayLabel = docDisplayName(key);
      const nextOk = !a.docs?.[key];
      const nextDocs = { ...a.docs, [key]: nextOk };
      await mutateApplication(
        a,
        { docs: nextDocs },
        "Document Status Updated",
        `${canonicalLabel} marked as "${nextOk ? "Available" : "Missing"}".`
      );
      toast(t(nextOk ? "toastDocVerified" : "toastDocMissing", { label: displayLabel }));
      openCase(a.docId, true, true);
    });
  });

  $("#edit-report-btn")?.addEventListener("click", () => {
    if (!getDeskPermissions(a).canEditRemarks) {
      toast(t("toastRoleDenied", { desk: deskDisplayName("Field Officer / Patwari") }));
      return;
    }
    editingReport = true;
    renderDrawerContent(a);
    $("#report-textarea")?.focus();
  });

  $("#cancel-report-btn")?.addEventListener("click", () => {
    editingReport = false;
    renderDrawerContent(a);
  });

  $("#save-report-btn")?.addEventListener("click", async () => {
    if (!getDeskPermissions(a).canEditRemarks) {
      toast(t("toastRoleDenied", { desk: deskDisplayName("Field Officer / Patwari") }));
      return;
    }
    const val = $("#report-textarea").value.trim().slice(0, 1000);
    if (!val) {
      toast(t("toastRemarksRequired"));
      return;
    }
    editingReport = false;
    await mutateApplication(a, { report: val }, "Field Remarks Updated", val);
    toast(t("toastRemarksSaved"));
    openCase(a.docId, true, true);
  });

  $("#advance-case")?.addEventListener("click", async () => {
    const livePerms = getDeskPermissions(a);
    if (!livePerms.canAdvance) {
      toast(t("toastRoleDenied", { desk: deskDisplayName(livePerms.requiredDesk) }));
      return;
    }
    const nextStage = a.stage + 1;
    const nextPriority = a.age >= 13 ? "urgent" : a.priority;
    await mutateApplication(
      a,
      { stage: nextStage, priority: nextPriority },
      "Forwarded to Next Stage",
      `Completed ${STAGES[a.stage]} and forwarded to ${STAGES[nextStage]} desk.`
    );
    toast(t("toastForwarded"));
    openCase(a.docId, true, true);
  });

  $("#return-case")?.addEventListener("click", () => {
    const livePerms = getDeskPermissions(a);
    if (!livePerms.canReturn) {
      toast(t("toastRoleDenied", { desk: deskDisplayName(livePerms.requiredDesk) }));
      return;
    }
    pendingDecision = "return";
    renderDrawerContent(a);
    $("#decision-reason-input")?.focus();
  });

  $("#add-note-case")?.addEventListener("click", () => {
    pendingDecision = "note";
    renderDrawerContent(a);
    $("#decision-reason-input")?.focus();
  });

  $("#approve-case")?.addEventListener("click", () => {
    if (!getDeskPermissions(a).canApproveReject) {
      toast(t("toastRoleDenied", { desk: deskDisplayName("Naib Tehsildar") }));
      return;
    }
    pendingDecision = "approve";
    renderDrawerContent(a);
    $("#decision-reason-input")?.focus();
  });

  $("#reject-case")?.addEventListener("click", () => {
    if (!getDeskPermissions(a).canApproveReject) {
      toast(t("toastRoleDenied", { desk: deskDisplayName("Naib Tehsildar") }));
      return;
    }
    pendingDecision = "reject";
    renderDrawerContent(a);
    $("#decision-reason-input")?.focus();
  });

  $("#print-case")?.addEventListener("click", () => window.print());

  document.querySelectorAll(".reason-chip").forEach((chipBtn) => {
    chipBtn.addEventListener("click", () => {
      const input = $("#decision-reason-input");
      if (input) {
        input.value = chipBtn.dataset.chip;
        input.focus();
      }
    });
  });

  $("#cancel-decision-btn")?.addEventListener("click", () => {
    pendingDecision = null;
    renderDrawerContent(a);
  });

  $("#confirm-decision-btn")?.addEventListener("click", async () => {
    const reason = $("#decision-reason-input")?.value.trim();
    if (!reason) {
      toast(t("toastReasonRequired"));
      $("#decision-reason-input")?.focus();
      return;
    }

    const type = pendingDecision;
    const livePerms = getDeskPermissions(a);
    if (type === "return" && !livePerms.canReturn) {
      toast(t("toastRoleDenied", { desk: deskDisplayName(livePerms.requiredDesk) }));
      return;
    }
    if ((type === "approve" || type === "reject") && !livePerms.canApproveReject) {
      toast(t("toastRoleDenied", { desk: deskDisplayName("Naib Tehsildar") }));
      return;
    }

    pendingDecision = null;

    if (type === "return") {
      const nextStage = a.stage - 1;
      await mutateApplication(a, { stage: nextStage }, "Returned for Correction", reason);
      toast(t("toastReturned"));
    } else if (type === "approve") {
      await mutateApplication(a, { status: "approved" }, "Approved by Officer", reason);
      toast(t("toastApproved"));
    } else if (type === "reject") {
      await mutateApplication(a, { status: "rejected" }, "Rejected by Officer", reason);
      toast(t("toastRejected"));
    } else if (type === "note") {
      await mutateApplication(a, {}, "Officer Note", reason);
      toast(t("toastNoteAdded"));
    }
    openCase(a.docId, true, true);
  });
}

function closeCase() {
  $("#case-drawer").classList.add("hidden");
  $("#drawer-backdrop").classList.add("hidden");
  selectedId = null;
  selectedHistory = [];
  editingReport = false;
  pendingDecision = null;
}

function suggestNextId() {
  const nums = apps
    .map((a) => {
      const m = String(a.caseNumber).match(/(\d+)$/);
      return m ? Number(m[1]) : 0;
    })
    .filter((n) => !Number.isNaN(n));
  const nextNum = (nums.length ? Math.max(...nums) : 0) + 1;
  return `INC-2026-${String(nextNum).padStart(3, "0")}`;
}

function openModal() {
  $("#new-app-form").reset();
  $("#new-app-id-input").value = suggestNextId();
  $("#modal-backdrop").classList.remove("hidden");
  $("#new-app-form input[name='name']")?.focus();
}

function closeModal() {
  $("#modal-backdrop").classList.add("hidden");
  $("#new-app-form").reset();
}

async function seedSampleApplications() {
  if (!currentUser || !currentProfile) return;
  const existingCaseNumbers = new Set(apps.map((a) => String(a.caseNumber).toUpperCase()));
  const toInsert = SAMPLE_APPLICATIONS.filter(
    (s) => !existingCaseNumbers.has(s.caseNumber.toUpperCase())
  );

  if (!toInsert.length) {
    toast(t("toastSampleExists"));
    return;
  }

  const batch = writeBatch(db);
  const stamp = nowStamp();

  toInsert.forEach((s) => {
    const appRef = doc(collection(db, "applications"));
    const histRef = doc(collection(db, "applications", appRef.id, "history"));
    const eventLabel = "Application Received";
    const eventDesc = "Sample case added for initial review.";

    batch.set(appRef, {
      caseNumber: s.caseNumber,
      ownerId: currentUser.uid,
      office: currentProfile.office,
      name: s.name,
      village: s.village,
      income: s.income,
      received: s.received,
      age: s.age,
      stage: 0,
      status: "pending",
      priority: s.priority,
      docs: s.docs,
      report: s.report,
      lastEventLabel: eventLabel,
      lastEventDesc: eventDesc,
      lastEventTime: stamp,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    batch.set(histRef, {
      ownerId: currentUser.uid,
      label: eventLabel,
      desc: eventDesc,
      timeLabel: stamp,
      createdAt: serverTimestamp()
    });
  });

  try {
    await batch.commit();
    toast(t("toastSampleAdded", { count: toInsert.length }));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "applications", auth);
  }
}

function exportApplicationsCsv(rows, filenamePrefix) {
  const headers = [
    t("csvAppId"),
    t("csvApplicant"),
    t("csvVillage"),
    t("csvIncome"),
    t("csvStatus"),
    t("csvReceived"),
    t("csvPendingDays"),
    t("csvPriority")
  ];
  const csvRows = [
    headers,
    ...rows.map((a) => [
      a.caseNumber,
      a.name,
      a.village,
      a.income,
      stageName(a),
      a.received,
      a.age,
      a.status !== "pending" ? stageName(a) : a.priority === "urgent" ? t("priorityUrgent") : t("priorityNormal")
    ])
  ];

  const csvContent =
    "\uFEFF" +
    csvRows
      .map((r) => r.map((val) => `"${String(val ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  toast(t("toastCsvDownloaded"));
}

function closeAllPopovers() {
  $("#office-menu").classList.add("hidden");
  $("#office-switch-btn").setAttribute("aria-expanded", "false");
  $("#user-menu").classList.add("hidden");
  $("#user-menu-btn").setAttribute("aria-expanded", "false");
  $("#notif-popover").classList.add("hidden");
  $("#notif-btn").setAttribute("aria-expanded", "false");
  $("#profile-popover").classList.add("hidden");
  $("#top-avatar-btn").setAttribute("aria-expanded", "false");
}

async function updateOffice(officeName) {
  if (!currentUser || !currentProfile || !VALID_OFFICES.includes(officeName)) return;
  const normalized = normalizeProfileFields({ ...currentProfile, office: officeName });
  applyProfileToUI(normalized);
  const path = `users/${currentUser.uid}`;
  try {
    await updateDoc(doc(db, "users", currentUser.uid), {
      office: normalized.office,
      desk: normalized.desk,
      avatarChar: normalized.avatarChar,
      updatedAt: serverTimestamp()
    });
    toast(t("toastOfficeSwitched", { office: officeDisplayName(officeName) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, auth);
  }
}

async function updateDesk(deskName, avatarChar) {
  if (!currentUser || !currentProfile || !VALID_DESKS.includes(deskName)) return;
  const normalized = normalizeProfileFields({ ...currentProfile, desk: deskName, avatarChar });
  applyProfileToUI(normalized);
  const path = `users/${currentUser.uid}`;
  try {
    await updateDoc(doc(db, "users", currentUser.uid), {
      office: normalized.office,
      desk: normalized.desk,
      avatarChar: normalized.avatarChar,
      updatedAt: serverTimestamp()
    });
    toast(t("toastDeskSwitched", { desk: deskDisplayName(deskName) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, auth);
  }
}

// Auth UI Handlers
document.querySelectorAll(".auth-tab").forEach((btn) => {
  btn.addEventListener("click", () => switchAuthTab(btn.dataset.authTab));
});

$("#google-auth-btn").addEventListener("click", async () => {
  showAuthFeedback(null, "");
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (error) {
    showAuthFeedback("error", translateAuthError(error));
  }
});

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showAuthFeedback(null, "");
  const d = new FormData(e.target);
  const email = String(d.get("email") || "").trim();
  const password = String(d.get("password") || "");
  const btn = $("#login-submit-btn");
  btn.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    showAuthFeedback("error", translateAuthError(error));
  } finally {
    btn.disabled = false;
  }
});

$("#signup-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showAuthFeedback(null, "");
  const d = new FormData(e.target);
  const name = String(d.get("name") || "").trim().slice(0, 120);
  const office = String(d.get("office") || VALID_OFFICES[0]);
  const desk = String(d.get("desk") || VALID_DESKS[3]);
  const email = String(d.get("email") || "").trim();
  const password = String(d.get("password") || "");
  const btn = $("#signup-submit-btn");
  btn.disabled = true;

  pendingSignupMeta = { name, office, desk };
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: name });
    await sendEmailVerification(cred.user);
    toast(t("toastAccountCreated"));
  } catch (error) {
    pendingSignupMeta = null;
    showAuthFeedback("error", translateAuthError(error));
  } finally {
    btn.disabled = false;
  }
});

$("#forgot-password-btn").addEventListener("click", () => {
  openForgotPasswordPage({ updateUrl: true });
});

$("#forgot-back-btn").addEventListener("click", () => {
  openAuthScreen({ updateUrl: true });
});

$("#forgot-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showForgotFeedback(null, "");
  const email = $("#forgot-email-input").value.trim();
  if (!email) {
    showForgotFeedback("error", t("forgotEmailRequired"));
    return;
  }

  const btn = $("#forgot-submit-btn");
  btn.disabled = true;
  btn.textContent = t("forgotSending");
  clearTimeout(forgotCooldownTimer);

  try {
    await sendPasswordResetSafely(email);
    showForgotFeedback("success", t("forgotSentMsg", { email }));
    btn.textContent = t("forgotCooldown");
    forgotCooldownTimer = setTimeout(() => {
      btn.disabled = false;
      btn.textContent = t("forgotSubmit");
    }, 5000);
  } catch (error) {
    showForgotFeedback("error", translateAuthError(error));
    btn.disabled = false;
    btn.textContent = t("forgotSubmit");
  }
});

$("#reset-password-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showResetFeedback(null, "");
  if (!activeResetOobCode) {
    showResetFeedback("error", t("resetInvalidSession"));
    return;
  }

  const newPassword = $("#reset-new-password").value;
  const confirmPassword = $("#reset-confirm-password").value;
  if (newPassword.length < 6) {
    showResetFeedback("error", t("errWeakPass"));
    return;
  }
  if (newPassword !== confirmPassword) {
    showResetFeedback("error", t("resetMismatch"));
    return;
  }

  const btn = $("#reset-submit-btn");
  btn.disabled = true;
  btn.textContent = t("resetSaving");
  try {
    await confirmPasswordReset(auth, activeResetOobCode, newPassword);
    activeResetOobCode = null;
    $("#reset-password-form").reset();
    $("#reset-password-form").classList.add("hidden");
    $("#reset-title").textContent = t("resetTitleUpdated");
    $("#reset-subtitle").textContent = t("resetSubtitleUpdated");
    showResetFeedback("success", t("resetSuccessMsg"));
    $("#reset-done-actions").classList.remove("hidden");
  } catch (error) {
    showResetFeedback("error", translateAuthError(error));
    if (error?.code === "auth/expired-action-code" || error?.code === "auth/invalid-action-code") {
      $("#reset-password-form").classList.add("hidden");
      $("#reset-expired-actions").classList.remove("hidden");
    }
  } finally {
    btn.disabled = false;
    btn.textContent = t("resetSubmit");
  }
});

$("#reset-request-new-btn").addEventListener("click", () => {
  openForgotPasswordPage({ updateUrl: true });
});

$("#reset-expired-back-btn").addEventListener("click", () => {
  openAuthScreen({ updateUrl: true });
});

$("#reset-to-login-btn").addEventListener("click", () => {
  openAuthScreen({ updateUrl: true });
});

$("#check-verify-btn").addEventListener("click", async () => {
  if (!auth.currentUser) return;
  $("#verify-error").classList.add("hidden");
  await auth.currentUser.reload();
  if (auth.currentUser.emailVerified) {
    const profile = await ensureUserProfile(auth.currentUser);
    currentSettings = loadSettings(auth.currentUser.uid);
    applyLanguageUI(currentSettings.language);
    applyProfileToUI(profile);
    applySettingsToUI();
    openView(currentSettings.defaultView);
    setScreenState("app");
    subscribeApplications(auth.currentUser.uid);
    toast(t("verifyWelcomeToast"));
  } else {
    $("#verify-error").textContent = t("verifyNotYet");
    $("#verify-error").classList.remove("hidden");
  }
});

$("#resend-verify-btn").addEventListener("click", async () => {
  if (!auth.currentUser) return;
  try {
    await sendEmailVerification(auth.currentUser);
    toast(t("verifyResentToast"));
  } catch (error) {
    $("#verify-error").textContent = translateAuthError(error);
    $("#verify-error").classList.remove("hidden");
  }
});

$("#verify-logout-btn").addEventListener("click", () => signOut(auth));

async function performLogout() {
  closeAllPopovers();
  closeCase();
  await signOut(auth);
  toast(t("toastLoggedOut"));
}

$("#logout-btn").addEventListener("click", performLogout);
$("#popup-logout-btn").addEventListener("click", performLogout);
$("#profile-logout-btn").addEventListener("click", performLogout);

// Workspace Event Bindings
document.querySelectorAll(".nav-item").forEach((b) => {
  b.addEventListener("click", () => {
    closeAllPopovers();
    openView(b.dataset.view);
  });
});

$("#all-apps-link").onclick = () => openView("applications");
$("#new-app-btn").onclick = openModal;
$("#new-app-btn-2").onclick = openModal;
$("#close-drawer").onclick = closeCase;
$("#drawer-backdrop").onclick = closeCase;
$("#close-modal").onclick = closeModal;
$("#cancel-modal").onclick = closeModal;
$("#seed-sample-btn").onclick = seedSampleApplications;

$("#export-csv-btn").onclick = () => exportApplicationsCsv(getFilteredApps(), "janseva-applications");
$("#export-report-btn").onclick = () => exportApplicationsCsv(apps, "janseva-report");

$("#search-input").oninput = renderAll;
$("#stage-filter").onchange = renderAll;
$("#priority-filter").onchange = renderAll;
$("#sort-filter").onchange = renderAll;

$("#office-switch-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  const isOpen = !$("#office-menu").classList.contains("hidden");
  closeAllPopovers();
  if (!isOpen) {
    $("#office-menu").classList.remove("hidden");
    $("#office-switch-btn").setAttribute("aria-expanded", "true");
  }
});

document.querySelectorAll(".office-option").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    closeAllPopovers();
    updateOffice(btn.dataset.office);
  });
});

$("#user-menu-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  const isOpen = !$("#user-menu").classList.contains("hidden");
  closeAllPopovers();
  if (!isOpen) {
    $("#user-menu").classList.remove("hidden");
    $("#user-menu-btn").setAttribute("aria-expanded", "true");
  }
});

document.querySelectorAll(".role-option[data-role]").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    closeAllPopovers();
    updateDesk(btn.dataset.role, btn.dataset.avatar);
  });
});

$("#menu-open-profile").addEventListener("click", (e) => {
  e.stopPropagation();
  closeAllPopovers();
  openView("profile");
});

$("#menu-open-settings").addEventListener("click", (e) => {
  e.stopPropagation();
  closeAllPopovers();
  openView("settings");
});

$("#top-avatar-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  const isOpen = !$("#profile-popover").classList.contains("hidden");
  closeAllPopovers();
  if (!isOpen) {
    $("#profile-popover").classList.remove("hidden");
    $("#top-avatar-btn").setAttribute("aria-expanded", "true");
  }
});

$("#popup-open-profile").addEventListener("click", () => {
  closeAllPopovers();
  openView("profile");
});

$("#popup-open-settings").addEventListener("click", () => {
  closeAllPopovers();
  openView("settings");
});

$("#settings-open-profile-btn").addEventListener("click", () => openView("profile"));
$("#settings-seed-btn").addEventListener("click", seedSampleApplications);
$("#settings-export-btn").addEventListener("click", () => exportApplicationsCsv(apps, "janseva-all"));

$("#set-language")?.addEventListener("change", (e) => {
  const nextLang = VALID_LANGUAGES.includes(e.target.value) ? e.target.value : "en";
  saveSettings(currentUser?.uid, { ...currentSettings, language: nextLang });
  applyLanguageUI(nextLang);
  toast(t("toastLangChanged"));
});

$("#settings-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const d = new FormData(e.target);
  const langRaw = String(d.get("language") || currentSettings.language || "en");
  const next = {
    language: VALID_LANGUAGES.includes(langRaw) ? langRaw : "en",
    defaultView: String(d.get("defaultView") || "dashboard"),
    slaWarnDays: Number(d.get("slaWarnDays") || 13),
    incomeThreshold: Math.max(50000, Number(d.get("incomeThreshold") || 250000)),
    defaultSort: String(d.get("defaultSort") || "age-desc"),
    density: String(d.get("density") || "comfortable"),
    autoRunAi: !!d.get("autoRunAi"),
    showNotifBadge: !!d.get("showNotifBadge")
  };
  saveSettings(currentUser?.uid, next);
  applyLanguageUI(next.language);
  applySettingsToUI();
  render();
  toast(t("toastSettingsSaved"));
});

$("#reset-settings-btn").addEventListener("click", () => {
  saveSettings(currentUser?.uid, { ...DEFAULT_SETTINGS });
  applyLanguageUI(DEFAULT_SETTINGS.language);
  applySettingsToUI();
  render();
  toast(t("toastSettingsReset"));
});

$("#profile-view-apps-btn").addEventListener("click", () => openView("applications"));

$("#profile-reset-pass-btn").addEventListener("click", async () => {
  if (!currentUser?.email) return;
  try {
    await sendPasswordResetEmail(auth, currentUser.email);
    toast(t("toastResetSent", { email: currentUser.email }));
  } catch (error) {
    toast(translateAuthError(error));
  }
});

$("#profile-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser || !currentProfile) return;
  const d = new FormData(e.target);
  const name = String(d.get("name") || "").trim().slice(0, 120);
  if (!name) {
    toast(t("toastNameRequired"));
    return;
  }
  const rawAvatar = String(d.get("avatarChar") || "").trim().slice(0, 2);
  const avatarChar = rawAvatar || name.slice(0, 1).toUpperCase() || "O";
  const office = String(d.get("office") || currentProfile.office);
  const desk = String(d.get("desk") || currentProfile.desk);

  const btn = $("#profile-save-btn");
  btn.disabled = true;
  const path = `users/${currentUser.uid}`;
  try {
    await updateDoc(doc(db, "users", currentUser.uid), {
      name,
      avatarChar,
      office,
      desk,
      updatedAt: serverTimestamp()
    });
    if (currentUser.displayName !== name) {
      await updateProfile(currentUser, { displayName: name });
    }
    applyProfileToUI({ ...currentProfile, name, avatarChar, office, desk });
    toast(t("toastProfileSaved"));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, auth);
  } finally {
    btn.disabled = false;
  }
});

$("#notif-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  const isOpen = !$("#notif-popover").classList.contains("hidden");
  closeAllPopovers();
  if (!isOpen) {
    $("#notif-popover").classList.remove("hidden");
    $("#notif-btn").setAttribute("aria-expanded", "true");
  }
});

$("#notif-list").addEventListener("click", (e) => {
  const item = e.target.closest("[data-notif-id]");
  if (!item) return;
  closeAllPopovers();
  openCase(item.dataset.notifId);
});

document.addEventListener("click", (e) => {
  if (
    !e.target.closest(".office-dropdown-wrap") &&
    !e.target.closest(".user-menu-wrap") &&
    !e.target.closest(".notif-wrap") &&
    !e.target.closest(".profile-pop-wrap")
  ) {
    closeAllPopovers();
  }
  const tr = e.target.closest("tr[data-id]");
  if (tr) openCase(tr.dataset.id);
});

document.addEventListener("keydown", (e) => {
  if (!currentUser || !currentUser.emailVerified) return;
  if (e.key === "Escape") {
    closeAllPopovers();
    if (!$("#modal-backdrop").classList.contains("hidden")) closeModal();
    else if (!$("#case-drawer").classList.contains("hidden")) closeCase();
    return;
  }
  if (
    e.target.tagName === "INPUT" ||
    e.target.tagName === "TEXTAREA" ||
    e.target.tagName === "SELECT" ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey
  ) {
    return;
  }
  if (e.key === "1") openView("dashboard");
  else if (e.key === "2") openView("applications");
  else if (e.key === "3") openView("reports");
  else if (e.key === "4") openView("profile");
  else if (e.key === "5") openView("settings");
});

$("#new-app-form").onsubmit = async (e) => {
  e.preventDefault();
  if (!currentUser || !currentProfile) return;

  const d = new FormData(e.target);
  const caseNumber = String(d.get("id") || "").trim().slice(0, 40);
  if (!/^[A-Za-z0-9\-_]{3,40}$/.test(caseNumber)) {
    toast(t("toastInvalidCaseId"));
    return;
  }
  if (apps.some((a) => String(a.caseNumber).toLowerCase() === caseNumber.toLowerCase())) {
    toast(t("toastDuplicateCaseId"));
    return;
  }

  const name = String(d.get("name") || "").trim().slice(0, 120);
  const village = String(d.get("village") || "").trim().slice(0, 120);
  const income = Math.max(0, Math.min(100000000, Number(d.get("income") || 0)));
  const priority = String(d.get("priority") || "normal") === "urgent" ? "urgent" : "normal";
  const docs = {
    idCard: !!d.get("doc_id"),
    addressProof: !!d.get("doc_addr"),
    incomeProof: !!d.get("doc_income"),
    selfDecl: !!d.get("doc_decl")
  };
  const report = (
    String(d.get("report") || "").trim() ||
    "New application registered. Initial document verification and field inquiry pending."
  ).slice(0, 1000);

  const received = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric"
  }).slice(0, 60);

  const stamp = nowStamp().slice(0, 60);
  const eventLabel = "Application Received";
  const eventDesc = "New application registered on the officer portal.";

  const btn = $("#save-app-btn");
  btn.disabled = true;

  const appRef = doc(collection(db, "applications"));
  const histRef = doc(collection(db, "applications", appRef.id, "history"));
  const batch = writeBatch(db);

  batch.set(appRef, {
    caseNumber,
    ownerId: currentUser.uid,
    office: currentProfile.office,
    name,
    village,
    income,
    received,
    age: 0,
    stage: 0,
    status: "pending",
    priority,
    docs,
    report,
    lastEventLabel: eventLabel,
    lastEventDesc: eventDesc,
    lastEventTime: stamp,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  batch.set(histRef, {
    ownerId: currentUser.uid,
    label: eventLabel,
    desc: eventDesc,
    timeLabel: stamp,
    createdAt: serverTimestamp()
  });

  try {
    await batch.commit();
    closeModal();
    openView("applications");
    toast(t("toastAppSaved"));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, "applications", auth);
  } finally {
    btn.disabled = false;
  }
};

// Initialize language, date, and subscribe to Firebase Auth state
(async function init() {
  const initialLang = getInitialLanguage();
  currentSettings.language = initialLang;
  setActiveLanguage(initialLang);
  applyStaticTranslations();
  refreshDateUI();
  const langSelect = $("#set-language");
  if (langSelect) langSelect.value = initialLang;

  window.addEventListener("popstate", () => {
    if (currentUser && currentUser.emailVerified) return;
    if (window.location.pathname === "/forgot-password" || window.location.hash === "#forgot-password") {
      openForgotPasswordPage({ updateUrl: false });
    } else if (!getAuthActionParams().oobCode) {
      openAuthScreen({ updateUrl: false });
    }
  });

  const handledAction = await handleAuthActionParams();
  if (handledAction) {
    return;
  }

  onAuthStateChanged(auth, async (user) => {
    if (appsUnsubscribe) {
      appsUnsubscribe();
      appsUnsubscribe = null;
    }

    const { mode, oobCode } = getAuthActionParams();
    if (mode === "resetPassword" && oobCode) {
      return;
    }

    currentUser = user;
    if (!user) {
      currentProfile = null;
      apps = [];
      closeCase();
      if (window.location.pathname === "/forgot-password" || window.location.hash === "#forgot-password") {
        openForgotPasswordPage({ updateUrl: false });
      } else {
        setScreenState("auth");
      }
      return;
    }

    if (!user.emailVerified) {
      $("#verify-email-text").textContent = user.email || "";
      $("#verify-error").classList.add("hidden");
      setScreenState("verify");
      return;
    }

    try {
      const profile = await ensureUserProfile(user);
      currentSettings = loadSettings(user.uid);
      applyLanguageUI(currentSettings.language);
      applyProfileToUI(profile);
      applySettingsToUI();
      openView(currentSettings.defaultView);
      if (window.location.pathname === "/forgot-password" || window.location.pathname === "/reset-password") {
        window.history.replaceState({}, "", "/");
      }
      setScreenState("app");
      subscribeApplications(user.uid);
    } catch (error) {
      console.error(error);
      setScreenState("auth");
      showAuthFeedback("error", t("errProfileLoad"));
    }
  });
})();
