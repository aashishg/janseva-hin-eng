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

const STAGES = [
  "आवेदन प्राप्ति",
  "पटवारी सत्यापन",
  "राजस्व निरीक्षक समीक्षा",
  "अंतिम निर्णय"
];

const DOC_FIELDS = [
  ["idCard", "पहचान पत्र"],
  ["addressProof", "पते का प्रमाण"],
  ["incomeProof", "आय का प्रमाण"],
  ["selfDecl", "स्व-घोषणा पत्र"]
];

const VALID_OFFICES = [
  "तहसील कार्यालय, नमूना जिला",
  "तहसील कार्यालय, सदर",
  "तहसील कार्यालय, रामनगर"
];

const VALID_DESKS = [
  "प्रारंभिक लिपिक",
  "पटवारी / लेखपाल",
  "राजस्व निरीक्षक",
  "नायब तहसीलदार"
];

const SAMPLE_APPLICATIONS = [
  {
    caseNumber: "INC-2026-001",
    name: "स्नेहा देशमुख",
    village: "नमूना नगर पूर्व",
    income: 185000,
    received: "१० दिसम्बर २०२६",
    age: 8,
    priority: "urgent",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "परिवार की घोषित वार्षिक आय ₹१,८५,००० है। उपलब्ध दस्तावेज़ों में नाम और पता आवेदन से मेल खाते हैं।"
  },
  {
    caseNumber: "INC-2026-002",
    name: "राहुल शिंदे",
    village: "शिवाजी नगर पश्चिम",
    income: 240000,
    received: "१२ दिसम्बर २०२६",
    age: 6,
    priority: "urgent",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "वेतन पर्ची की राशि और आवेदन में घोषित वार्षिक आय में अंतर दिखता है। आवेदक से स्पष्टीकरण आवश्यक है।"
  },
  {
    caseNumber: "INC-2026-003",
    name: "मीनाक्षी जाधव",
    village: "आदर्श नगर",
    income: 125000,
    received: "१४ दिसम्बर २०२६",
    age: 4,
    priority: "normal",
    docs: { idCard: true, addressProof: true, incomeProof: false, selfDecl: true },
    report: "आय का प्रमाण अपलोड नहीं किया गया है। परिवार के आय-स्रोत के संबंध में क्षेत्रीय जाँच करें।"
  },
  {
    caseNumber: "INC-2026-004",
    name: "अमोल पाटील",
    village: "शांति विहार",
    income: 310000,
    received: "१६ दिसम्बर २०२६",
    age: 2,
    priority: "normal",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: false },
    report: "आवेदन की प्रारंभिक जाँच अपेक्षित है। स्व-घोषणा पत्र संलग्न नहीं है।"
  },
  {
    caseNumber: "INC-2026-005",
    name: "फराह खान",
    village: "विकास नगर",
    income: 165000,
    received: "०८ दिसम्बर २०२६",
    age: 10,
    priority: "urgent",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "आवेदक द्वारा दिया गया पता स्थानीय अभिलेखों से सत्यापित करना बाकी है।"
  },
  {
    caseNumber: "INC-2026-006",
    name: "प्रवीण मोरे",
    village: "सुभाष नगर",
    income: 275000,
    received: "१५ दिसम्बर २०२६",
    age: 3,
    priority: "normal",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "सभी दस्तावेज़ उपलब्ध हैं; क्षेत्रीय सत्यापन के लिए अग्रेषित करें।"
  },
  {
    caseNumber: "INC-2026-007",
    name: "कविता कदम",
    village: "नवजीवन कॉलोनी",
    income: 98000,
    received: "१७ दिसम्बर २०२६",
    age: 1,
    priority: "normal",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "नया आवेदन प्राप्त। प्रारंभिक जाँच शुरू करें।"
  },
  {
    caseNumber: "INC-2026-008",
    name: "नितीन सावंत",
    village: "सरस्वती विहार",
    income: 220000,
    received: "०५ दिसम्बर २०२६",
    age: 13,
    priority: "urgent",
    docs: { idCard: true, addressProof: true, incomeProof: true, selfDecl: true },
    report: "आवेदन १५ दिनों की अधिसूचित समय-सीमा के करीब है। रिपोर्ट में आय-स्रोत की प्रविष्टि जाँचें।"
  }
];

const DEFAULT_SETTINGS = Object.freeze({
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
let currentSettings = { ...DEFAULT_SETTINGS };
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
  try {
    const raw = JSON.parse(localStorage.getItem(getSettingsKey(uid)) || "null");
    if (raw && typeof raw === "object") {
      return {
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
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(uid, next) {
  currentSettings = { ...DEFAULT_SETTINGS, ...next };
  localStorage.setItem(getSettingsKey(uid), JSON.stringify(currentSettings));
}

function applySettingsToUI() {
  document.body.classList.toggle("compact-tables", currentSettings.density === "compact");
  $("#sort-filter").value = currentSettings.defaultSort;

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
  return (
    now.toLocaleDateString("hi-IN", { day: "numeric", month: "long" }) +
    " · " +
    now.toLocaleTimeString("hi-IN", { hour: "2-digit", minute: "2-digit" })
  );
}

function stageName(a) {
  if (a.status === "approved") return "स्वीकृत";
  if (a.status === "rejected") return "अस्वीकृत";
  return STAGES[a.stage] || STAGES[0];
}

function stageClass(a) {
  if (a.status === "approved") return "approved";
  if (a.status === "rejected") return "rejected";
  return "s" + Math.min(a.stage, 3);
}

function statusPillHtml(a) {
  if (a.status === "approved") return `<span class="status-pill approved">स्वीकृत</span>`;
  if (a.status === "rejected") return `<span class="status-pill rejected">अस्वीकृत</span>`;
  const urgent = a.priority === "urgent" || a.age >= currentSettings.slaWarnDays;
  return `<span class="status-pill ${urgent ? "urgent" : "normal"}">${urgent ? "तत्काल" : "सामान्य"}</span>`;
}

let toastTimer = null;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

function translateAuthError(err) {
  const code = err?.code || "";
  if (code === "auth/operation-not-allowed") {
    return "ईमेल/पासवर्ड साइन-इन अभी Firebase Console में सक्रिय नहीं है। कृपया ऊपर 'Google से साइन इन / साइन अप करें' बटन का उपयोग करें, या Firebase Console > Authentication > Sign-in method में Email/Password सक्षम करें।";
  }
  if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
    return "ईमेल या पासवर्ड गलत है। कृपया पुनः जाँचें।";
  }
  if (code === "auth/email-already-in-use") {
    return "इस ईमेल पते से पहले से खाता मौजूद है। कृपया लॉगिन करें।";
  }
  if (code === "auth/weak-password") {
    return "पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।";
  }
  if (code === "auth/invalid-email") {
    return "कृपया मान्य ईमेल पता दर्ज करें।";
  }
  if (code === "auth/popup-closed-by-user") {
    return "Google साइन-इन विंडो बंद कर दी गई। कृपया पुनः प्रयास करें।";
  }
  if (code === "auth/too-many-requests") {
    return "बहुत अधिक प्रयास किए गए हैं। कृपया कुछ देर बाद पुनः प्रयास करें।";
  }
  return err?.message || "प्रमाणीकरण में त्रुटि हुई। कृपया पुनः प्रयास करें।";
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
  $("#app-shell").classList.toggle("hidden", state !== "app");
}

function openView(v) {
  document.querySelectorAll(".view").forEach((x) => x.classList.add("hidden"));
  $("#" + v + "-view").classList.remove("hidden");
  document.querySelectorAll(".nav-item").forEach((x) => {
    x.classList.toggle("active", x.dataset.view === v);
  });
  $("#crumb-label").textContent = {
    dashboard: "डैशबोर्ड",
    applications: "सभी आवेदन",
    reports: "रिपोर्ट",
    profile: "अधिकारी प्रोफ़ाइल",
    settings: "सेटिंग्स"
  }[v];
}

function getProviderSummary() {
  const providers = currentUser?.providerData || [];
  const isGoogle = providers.some((p) => p.providerId === "google.com");
  return isGoogle
    ? { label: "Google खाता", short: "Google", isPassword: false }
    : { label: "ईमेल एवं पासवर्ड", short: "ईमेल/पासवर्ड", isPassword: true };
}

function applyProfileToUI(profile) {
  currentProfile = profile;
  const office = VALID_OFFICES.includes(profile.office) ? profile.office : VALID_OFFICES[0];
  const desk = VALID_DESKS.includes(profile.desk) ? profile.desk : VALID_DESKS[3];
  const name = profile.name || "अधिकारी";
  const avatarChar = (profile.avatarChar || name || "अ").trim().slice(0, 2) || "अ";
  const email = profile.email || currentUser?.email || "";
  const prov = getProviderSummary();

  $("#current-office-label").textContent = office;
  $("#topbar-office").textContent = office;
  document.querySelectorAll(".office-option").forEach((b) => {
    b.classList.toggle("active", b.dataset.office === office);
  });

  $("#officer-name-label").textContent = name;
  $("#officer-role-label").textContent = desk;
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
  $("#pop-office").textContent = office;
  $("#pop-desk").textContent = desk;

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
    return snap.data();
  }

  const rawName = (pendingSignupMeta?.name || user.displayName || user.email?.split("@")[0] || "अधिकारी महोदय").trim().slice(0, 120);
  const office = VALID_OFFICES.includes(pendingSignupMeta?.office) ? pendingSignupMeta.office : VALID_OFFICES[0];
  const desk = VALID_DESKS.includes(pendingSignupMeta?.desk) ? pendingSignupMeta.desk : VALID_DESKS[3];
  const avatarChar = rawName.slice(0, 1) || "अ";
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
    <td><span class="days ${!isDone && a.age >= currentSettings.slaWarnDays ? "late" : ""}">${a.age} दिन</span></td>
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
    list.innerHTML = `<div class="notif-empty">कोई तात्कालिक चेतावनी या अपूर्ण मामला शेष नहीं है।</div>`;
    return;
  }

  list.innerHTML = urgentCases
    .slice(0, 6)
    .map((a) => {
      const missingCount = DOC_FIELDS.filter(([k]) => !a.docs?.[k]).length;
      const tags = [];
      if (a.age >= warnDays) tags.push(`समय-सीमा निकट (${a.age}/15 दिन)`);
      else if (a.priority === "urgent") tags.push("उच्च प्राथमिकता");
      if (missingCount > 0) tags.push(`${missingCount} दस्तावेज़ अपूर्ण`);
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
  $("#stat-done-breakdown").textContent = `${approvedCount} स्वीकृत · ${rejectedCount} अस्वीकृत`;
  $("#stat-avg-days").textContent = avgDays;
  $("#stage-total-tag").textContent = `कुल ${pending.length}`;

  const sortedPending = [...pending].sort((a, b) => {
    const aScore = (a.priority === "urgent" || a.age >= warnDays ? 100 : 0) + a.age;
    const bScore = (b.priority === "urgent" || b.age >= warnDays ? 100 : 0) + b.age;
    return bScore - aScore;
  });

  $("#priority-rows").innerHTML =
    sortedPending.slice(0, 5).map((a) => rowHtml(a)).join("") ||
    `<tr><td colspan="5" class="empty-state-cell">फिलहाल आपके खाते में कोई आवेदन लंबित नहीं है।<div class="empty-state-actions" style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap"><button type="button" class="primary-button" id="empty-new-btn">＋ नया आवेदन दर्ज करें</button><button type="button" class="secondary-button" id="empty-seed-btn">8 नमूना मामले लोड करें</button></div></td></tr>`;

  $("#empty-new-btn")?.addEventListener("click", openModal);
  $("#empty-seed-btn")?.addEventListener("click", seedSampleApplications);

  const counts = [0, 1, 2, 3].map((n) => pending.filter((a) => a.stage === n).length);
  const total = Math.max(pending.length, 1);
  $("#stage-breakdown").innerHTML = STAGES.map(
    (s, i) => `<div>
      <div class="stage-line-head"><span>${s}</span><strong>${counts[i]}</strong></div>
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
            <strong>${esc(a.name)} · ${esc(a.lastEventLabel)}</strong>
            <p>${esc(a.lastEventDesc)} <span class="mono">${esc(a.caseNumber)}</span></p>
          </div>
          <time>${esc(a.lastEventTime)}</time>
        </div>`
      )
      .join("") || `<div class="notif-empty">कोई हालिया गतिविधि दर्ज नहीं है।</div>`;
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
    `<tr><td colspan="7" class="empty-state-cell">इस खोज या फ़िल्टर के लिए कोई आवेदन नहीं मिला।<div class="empty-state-actions"><button type="button" class="secondary-button" id="clear-filters-btn">फ़िल्टर साफ़ करें</button></div></td></tr>`;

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

  const returnedCount = apps.filter((a) => String(a.lastEventLabel || "").includes("वापस")).length;
  const finalStagePending = pending.filter((a) => a.stage === 3).length;
  const withinSlaDone = doneApps.filter((a) => Number(a.age) <= 15).length;
  const slaRate = doneApps.length ? Math.round((withinSlaDone / doneApps.length) * 100) : 100;
  const missingDocsPending = pending.filter((a) => hasMissingDocs(a)).length;
  const atRiskPending = pending.filter((a) => Number(a.age) >= warnDays).length;

  $("#report-disposal-rate").textContent = String(disposalRate);
  $("#report-disposal-detail").textContent = `${doneApps.length} / ${total} आवेदन निस्तारित`;
  $("#report-returned").textContent = String(returnedCount);
  $("#report-final").textContent = String(finalStagePending);
  $("#report-sla-rate").textContent = String(slaRate);

  $("#metric-sla").textContent = `${slaRate}%`;
  $("#metric-missing-docs").textContent = `${missingDocsPending} मामले`;
  $("#metric-at-risk").textContent = `${atRiskPending} मामले`;
  $("#metric-reason-rate").textContent = "100%";

  const maxCount = Math.max(total, 1);
  const stageRows = [
    ...STAGES.map((label, idx) => ({
      label,
      count: pending.filter((a) => a.stage === idx).length,
      cls: ["c3", "c1", "c2", "c4"][idx]
    })),
    {
      label: "निस्तारित (स्वीकृत / अस्वीकृत)",
      count: doneApps.length,
      cls: "c1"
    }
  ];

  $("#report-stage-list").innerHTML = stageRows
    .map(
      (r) => `<div>
        <div class="stage-line-head"><span>${r.label}</span><strong>${r.count}</strong></div>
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

  $("#pop-workload").textContent = `${pending.length} लंबित · ${doneApps.length} निस्तारित`;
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
  const missing = DOC_FIELDS.filter(([k]) => !a.docs?.[k]).map(([, label]) => label);
  const notes = [];
  const incomeLimit = currentSettings.incomeThreshold;
  const warnDays = currentSettings.slaWarnDays;

  if (missing.length) {
    notes.push(`अधूरे दस्तावेज़: ${missing.join(", ")}। आगे बढ़ाने से पहले शेष दस्तावेज़ मँगवाएँ।`);
  } else {
    notes.push("प्रारंभिक दस्तावेज़ सूची पूर्ण है। मूल प्रतियों व सरकारी अभिलेख से मिलान करें।");
  }

  if (Number(a.income) > incomeLimit) {
    notes.push(
      `घोषित वार्षिक आय ₹${Number(a.income).toLocaleString("en-IN")} (₹${incomeLimit.toLocaleString("en-IN")} की समीक्षा सीमा से अधिक) है। पात्रता मानदंड और सेवा नियम की जाँच करें।`
    );
  }

  const reportLower = (a.report || "").toLowerCase();
  if (
    reportLower.includes("अंतर") ||
    reportLower.includes("विसंगति") ||
    reportLower.includes("स्पष्टीकरण")
  ) {
    notes.push("क्षेत्रीय सत्यापन टिप्पणी में आय या विवरण में अंतर दर्ज है। आवेदक से स्पष्टीकरण लें।");
  }

  if (a.status === "pending" && Number(a.age) >= warnDays) {
    notes.push(`आवेदन १५ दिनों की अधिसूचित समय-सीमा के बेहद करीब (${a.age} दिन) है। प्राथमिकता से कार्रवाई करें।`);
  }

  let suggestedRemark = "सभी दस्तावेज़ एवं क्षेत्रीय रिपोर्ट संगत पाए गए।";
  if (missing.length) {
    suggestedRemark = `अधूरे दस्तावेज़ (${missing.join(", ")}) प्रस्तुत करने हेतु वापस।`;
  } else if (reportLower.includes("अंतर") || reportLower.includes("विसंगति")) {
    suggestedRemark = "वेतन पर्ची एवं घोषित वार्षिक आय के अंतर पर स्पष्टीकरण आवश्यक।";
  }

  return { notes, suggestedRemark };
}

function runAI(a) {
  const { notes, suggestedRemark } = buildAIAnalysis(a);
  $("#ai-result").innerHTML =
    `<ul>${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` +
    `<p><strong>सुझावित टिप्पणी:</strong> "${esc(suggestedRemark)}"</p>` +
    `<p><strong>सूचना:</strong> यह नियम-आधारित डेमो सहायता है; अंतिम निर्णय अधिकारी द्वारा ही लिया जाए।</p>`;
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
    selectedHistory = [{ label: a.lastEventLabel || "आवेदन प्राप्त", desc: a.lastEventDesc || "", timeLabel: a.lastEventTime || "" }];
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

function renderDrawerContent(a) {
  const done = a.status !== "pending";
  const steps = STAGES.map(
    (_, i) => `<div class="step ${a.stage > i || done ? "done" : a.stage === i ? "active" : ""}"></div>`
  ).join("");
  const labels = STAGES.map(
    (s, i) => `<span class="${a.stage === i && !done ? "current" : ""}">${s}</span>`
  ).join("");

  const docsHtml = DOC_FIELDS.map(([key, label]) => {
    const ok = !!a.docs?.[key];
    return `<div class="doc-row">
      <span>${esc(label)}</span>
      <div class="doc-status-wrap">
        <strong class="${ok ? "doc-ok" : "doc-missing"}">${ok ? "✓ उपलब्ध" : "! अपूर्ण"}</strong>
        ${
          !done
            ? `<button type="button" class="doc-toggle-btn" data-doc-key="${esc(key)}" data-doc-label="${esc(label)}">${
                ok ? "अपूर्ण करें" : "सत्यापित करें"
              }</button>`
            : ""
        }
      </div>
    </div>`;
  }).join("");

  const reportBlock = editingReport
    ? `<div class="report-edit-box">
        <textarea id="report-textarea" maxlength="1000" placeholder="पटवारी / क्षेत्रीय सत्यापन टिप्पणी लिखें...">${esc(a.report || "")}</textarea>
        <div class="report-edit-actions">
          <button type="button" class="secondary-button" id="cancel-report-btn">रद्द करें</button>
          <button type="button" class="primary-button" id="save-report-btn">टिप्पणी सहेजें</button>
        </div>
      </div>`
    : `<div class="ai-card"><p>${esc(a.report || "कोई क्षेत्रीय टिप्पणी उपलब्ध नहीं है।")}</p></div>`;

  let decisionAreaHtml = "";
  if (done) {
    const statusText = a.status === "approved" ? "स्वीकृत" : "अस्वीकृत";
    decisionAreaHtml = `<div class="action-area">
      <div class="action-buttons" style="justify-content:space-between;align-items:center">
        <span class="status-pill ${a.status}">${esc(statusText)}</span>
        <button type="button" class="note-btn" id="print-case">⎙ प्रिंट करें</button>
      </div>
      <p class="ai-disclaimer">यह आवेदन अंतिम निर्णय के साथ निस्तारित किया जा चुका है।</p>
    </div>`;
  } else {
    const decisionConfig = {
      return: {
        title: "सुधार के लिए वापस भेजने का कारण लिखें",
        chips: ["दस्तावेज़ अपूर्ण", "आय प्रमाण स्पष्ट नहीं", "पते का सत्यापन अपूर्ण"],
        btnClass: "return",
        btnLabel: "वापस भेजना दर्ज करें"
      },
      approve: {
        title: "स्वीकृति टिप्पणी / निरीक्षण दर्ज करें",
        chips: ["सभी दस्तावेज़ व रिपोर्ट सही पाए गए", "पात्रता मानदंड पूर्ण"],
        btnClass: "approve",
        btnLabel: "आवेदन स्वीकृत करें"
      },
      reject: {
        title: "अस्वीकृति का स्पष्ट कारण लिखें",
        chips: ["अधूरे दस्तावेज़", "घोषित आय व प्रमाण में विसंगति", "पात्रता मानदंड से बाहर"],
        btnClass: "reject",
        btnLabel: "आवेदन अस्वीकृत करें"
      },
      note: {
        title: "आवेदन पर अधिकारी टिप्पणी जोड़ें",
        chips: ["दस्तावेज़ सत्यापन जारी", "आवेदक से संपर्क किया गया"],
        btnClass: "advance",
        btnLabel: "टिप्पणी सहेजें"
      }
    };

    const activeCfg = pendingDecision ? decisionConfig[pendingDecision] : null;
    const decisionBoxHtml = activeCfg
      ? `<div class="decision-box" id="decision-box">
          <div class="decision-box-title">${esc(activeCfg.title)}</div>
          <div class="reason-chips">
            ${activeCfg.chips
              .map((chip) => `<button type="button" class="reason-chip" data-chip="${esc(chip)}">${esc(chip)}</button>`)
              .join("")}
          </div>
          <textarea id="decision-reason-input" class="decision-textarea" maxlength="450" placeholder="कारण या टिप्पणी लिखें (आवश्यक)..."></textarea>
          <div class="report-edit-actions">
            <button type="button" class="secondary-button" id="cancel-decision-btn">रद्द करें</button>
            <button type="button" class="${activeCfg.btnClass}" id="confirm-decision-btn">${esc(activeCfg.btnLabel)}</button>
          </div>
        </div>`
      : "";

    decisionAreaHtml = `<div class="action-area">
      <h3>अगली कार्रवाई</h3>
      <div class="action-buttons">
        ${
          a.stage < 3
            ? `<button type="button" class="advance" id="advance-case">${
                a.stage === 2 ? "अंतिम निर्णय के लिए भेजें" : "अगले चरण में भेजें"
              } →</button>`
            : ""
        }
        <button type="button" class="return" id="return-case">↶ सुधार के लिए वापस</button>
        <button type="button" class="note-btn" id="add-note-case">✎ टिप्पणी जोड़ें</button>
        ${
          a.stage === 3
            ? `<button type="button" class="approve" id="approve-case">✓ स्वीकृत करें</button>
               <button type="button" class="reject" id="reject-case">× अस्वीकृत करें</button>`
            : ""
        }
      </div>
      ${decisionBoxHtml}
    </div>`;
  }

  $("#drawer-content").innerHTML = `
    <div class="case-section">
      <div class="detail-grid">
        <div class="detail-item"><span>गाँव / क्षेत्र</span><strong>${esc(a.village)}</strong></div>
        <div class="detail-item"><span>आवेदन प्राप्ति दिनांक</span><strong>${esc(a.received)}</strong></div>
        <div class="detail-item"><span>घोषित वार्षिक आय</span><strong class="tabular">₹ ${Number(a.income).toLocaleString("en-IN")}</strong></div>
        <div class="detail-item"><span>लंबित अवधि</span><strong class="tabular">${a.age} दिन</strong></div>
      </div>
    </div>

    <div class="case-section">
      <h3>कार्यप्रवाह की स्थिति</h3>
      <div class="stepper">${steps}</div>
      <div class="step-labels">${labels}</div>
    </div>

    <div class="case-section">
      <h3>दस्तावेज़ जाँच</h3>
      ${docsHtml}
    </div>

    <div class="case-section">
      <div class="case-section-head">
        <h3>क्षेत्रीय सत्यापन टिप्पणी</h3>
        ${!done && !editingReport ? `<button type="button" class="inline-edit-btn" id="edit-report-btn">संपादित करें</button>` : ""}
      </div>
      ${reportBlock}
    </div>

    <div class="case-section">
      <h3>✦ AI सहायक</h3>
      <div class="ai-card">
        <div class="ai-title">✦ प्रारंभिक जाँच सुझाव</div>
        <div id="ai-result"><p>आवेदन में उपलब्ध जानकारी के आधार पर जाँच सुझाव प्राप्त करें। AI सुझाव अंतिम निर्णय नहीं है।</p></div>
        <button type="button" class="ai-button" id="run-ai">✦ AI जाँच चलाएँ</button>
        <div class="ai-disclaimer">AI केवल सहायक है। मूल दस्तावेज़ और आधिकारिक अभिलेख अधिकारी स्वयं जाँचें।</div>
      </div>
    </div>

    <div class="case-section">
      <h3>कार्रवाई का इतिहास</h3>
      <div class="history">
        ${selectedHistory
          .map(
            (h) => `<div class="history-item">
              <strong>${esc(h.label)}</strong>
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
      const key = btn.dataset.docKey;
      const label = btn.dataset.docLabel;
      const nextOk = !a.docs?.[key];
      const nextDocs = { ...a.docs, [key]: nextOk };
      await mutateApplication(
        a,
        { docs: nextDocs },
        "दस्तावेज़ स्थिति अद्यतन",
        `${label} को "${nextOk ? "उपलब्ध" : "अपूर्ण"}" चिह्नित किया गया।`
      );
      toast(nextOk ? `${label} सत्यापित किया गया।` : `${label} को अपूर्ण चिह्नित किया गया।`);
      openCase(a.docId, true, true);
    });
  });

  $("#edit-report-btn")?.addEventListener("click", () => {
    editingReport = true;
    renderDrawerContent(a);
    $("#report-textarea")?.focus();
  });

  $("#cancel-report-btn")?.addEventListener("click", () => {
    editingReport = false;
    renderDrawerContent(a);
  });

  $("#save-report-btn")?.addEventListener("click", async () => {
    const val = $("#report-textarea").value.trim().slice(0, 1000);
    if (!val) {
      toast("कृपया सत्यापन टिप्पणी दर्ज करें।");
      return;
    }
    editingReport = false;
    await mutateApplication(a, { report: val }, "क्षेत्रीय टिप्पणी अद्यतन", val);
    toast("सत्यापन टिप्पणी सहेजी गई।");
    openCase(a.docId, true, true);
  });

  $("#advance-case")?.addEventListener("click", async () => {
    const nextStage = a.stage + 1;
    const nextPriority = a.age >= 13 ? "urgent" : a.priority;
    await mutateApplication(
      a,
      { stage: nextStage, priority: nextPriority },
      "अगले चरण में अग्रेषित",
      `${STAGES[a.stage]} पूर्ण कर ${STAGES[nextStage]} डेस्क पर भेजा गया।`
    );
    toast("आवेदन अगले चरण में भेजा गया।");
    openCase(a.docId, true, true);
  });

  $("#return-case")?.addEventListener("click", () => {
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
    pendingDecision = "approve";
    renderDrawerContent(a);
    $("#decision-reason-input")?.focus();
  });

  $("#reject-case")?.addEventListener("click", () => {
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
      toast("कारण या टिप्पणी दर्ज करना आवश्यक है।");
      $("#decision-reason-input")?.focus();
      return;
    }

    const type = pendingDecision;
    pendingDecision = null;

    if (type === "return") {
      const nextStage = a.stage > 0 ? a.stage - 1 : 0;
      await mutateApplication(a, { stage: nextStage }, "सुधार के लिए वापस", reason);
      toast("आवेदन सुधार के लिए वापस भेजा गया।");
    } else if (type === "approve") {
      await mutateApplication(a, { status: "approved" }, "अधिकारी द्वारा स्वीकृत", reason);
      toast("आवेदन स्वीकृत दर्ज किया गया।");
    } else if (type === "reject") {
      await mutateApplication(a, { status: "rejected" }, "अधिकारी द्वारा अस्वीकृत", reason);
      toast("आवेदन अस्वीकृत दर्ज किया गया।");
    } else if (type === "note") {
      await mutateApplication(a, {}, "अधिकारी टिप्पणी", reason);
      toast("टिप्पणी इतिहास में जोड़ी गई।");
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
    toast("सभी नमूना मामले पहले से आपके खाते में मौजूद हैं।");
    return;
  }

  const batch = writeBatch(db);
  const stamp = nowStamp();

  toInsert.forEach((s) => {
    const appRef = doc(collection(db, "applications"));
    const histRef = doc(collection(db, "applications", appRef.id, "history"));
    const eventLabel = "आवेदन प्राप्त";
    const eventDesc = "नमूना मामला प्रारंभिक समीक्षा के लिए जोड़ा गया।";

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
    toast(`${toInsert.length} नमूना आवेदन क्लाउड डेटाबेस में जोड़े गए।`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "applications", auth);
  }
}

function exportApplicationsCsv(rows, filenamePrefix) {
  const headers = [
    "आवेदन संख्या",
    "आवेदक",
    "गाँव / क्षेत्र",
    "वार्षिक आय (₹)",
    "वर्तमान स्थिति / चरण",
    "प्राप्ति दिनांक",
    "लंबित दिन",
    "प्राथमिकता"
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
      a.status !== "pending" ? stageName(a) : a.priority === "urgent" ? "तत्काल" : "सामान्य"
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
  toast("CSV फ़ाइल डाउनलोड की गई।");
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
  applyProfileToUI({ ...currentProfile, office: officeName });
  const path = `users/${currentUser.uid}`;
  try {
    await updateDoc(doc(db, "users", currentUser.uid), {
      office: officeName,
      updatedAt: serverTimestamp()
    });
    toast(`कार्यालय बदला गया: ${officeName}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, auth);
  }
}

async function updateDesk(deskName, avatarChar) {
  if (!currentUser || !currentProfile || !VALID_DESKS.includes(deskName)) return;
  applyProfileToUI({ ...currentProfile, desk: deskName, avatarChar });
  const path = `users/${currentUser.uid}`;
  try {
    await updateDoc(doc(db, "users", currentUser.uid), {
      desk: deskName,
      avatarChar,
      updatedAt: serverTimestamp()
    });
    toast(`सक्रिय डेस्क: ${deskName}`);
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
    toast("खाता बनाया गया। कृपया ईमेल सत्यापित करें।");
  } catch (error) {
    pendingSignupMeta = null;
    showAuthFeedback("error", translateAuthError(error));
  } finally {
    btn.disabled = false;
  }
});

$("#forgot-password-btn").addEventListener("click", async () => {
  const email = $("#login-form input[name='email']").value.trim();
  if (!email) {
    showAuthFeedback("error", "पासवर्ड रीसेट लिंक भेजने के लिए कृपया ऊपर अपना ईमेल पता लिखें।");
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    showAuthFeedback("success", `${email} पर पासवर्ड रीसेट लिंक भेज दिया गया है।`);
  } catch (error) {
    showAuthFeedback("error", translateAuthError(error));
  }
});

$("#check-verify-btn").addEventListener("click", async () => {
  if (!auth.currentUser) return;
  $("#verify-error").classList.add("hidden");
  await auth.currentUser.reload();
  if (auth.currentUser.emailVerified) {
    const profile = await ensureUserProfile(auth.currentUser);
    applyProfileToUI(profile);
    setScreenState("app");
    subscribeApplications(auth.currentUser.uid);
    toast("ईमेल सत्यापित! जनसेवा में स्वागत है।");
  } else {
    $("#verify-error").textContent = "ईमेल अभी सत्यापित नहीं हुआ है। कृपया इनबॉक्स या स्पैम फ़ोल्डर में सत्यापन लिंक पर क्लिक करें।";
    $("#verify-error").classList.remove("hidden");
  }
});

$("#resend-verify-btn").addEventListener("click", async () => {
  if (!auth.currentUser) return;
  try {
    await sendEmailVerification(auth.currentUser);
    toast("सत्यापन ईमेल दोबारा भेज दिया गया।");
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
  toast("आप सफलतापूर्वक लॉग आउट हो गए हैं।");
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

$("#settings-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const d = new FormData(e.target);
  const next = {
    defaultView: String(d.get("defaultView") || "dashboard"),
    slaWarnDays: Number(d.get("slaWarnDays") || 13),
    incomeThreshold: Math.max(50000, Number(d.get("incomeThreshold") || 250000)),
    defaultSort: String(d.get("defaultSort") || "age-desc"),
    density: String(d.get("density") || "comfortable"),
    autoRunAi: !!d.get("autoRunAi"),
    showNotifBadge: !!d.get("showNotifBadge")
  };
  saveSettings(currentUser?.uid, next);
  applySettingsToUI();
  render();
  toast("सेटिंग्स सहेजी गईं।");
});

$("#reset-settings-btn").addEventListener("click", () => {
  saveSettings(currentUser?.uid, { ...DEFAULT_SETTINGS });
  applySettingsToUI();
  render();
  toast("सेटिंग्स डिफ़ॉल्ट स्थिति पर रीसेट की गईं।");
});

$("#profile-view-apps-btn").addEventListener("click", () => openView("applications"));

$("#profile-reset-pass-btn").addEventListener("click", async () => {
  if (!currentUser?.email) return;
  try {
    await sendPasswordResetEmail(auth, currentUser.email);
    toast(`${currentUser.email} पर पासवर्ड रीसेट लिंक भेजा गया।`);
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
    toast("कृपया अपना पूरा नाम दर्ज करें।");
    return;
  }
  const rawAvatar = String(d.get("avatarChar") || "").trim().slice(0, 2);
  const avatarChar = rawAvatar || name.slice(0, 1) || "अ";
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
    toast("अधिकारी प्रोफ़ाइल सफलतापूर्वक सहेजी गई।");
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
    toast("आवेदन संख्या में केवल अंग्रेज़ी अक्षर, अंक, '-' या '_' उपयोग करें (3-40 अक्षर)।");
    return;
  }
  if (apps.some((a) => String(a.caseNumber).toLowerCase() === caseNumber.toLowerCase())) {
    toast("यह आवेदन संख्या पहले से मौजूद है।");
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
    "नया आवेदन दर्ज। प्रारंभिक दस्तावेज़ जाँच एवं क्षेत्रीय सत्यापन अपेक्षित।"
  ).slice(0, 1000);

  const received = new Date().toLocaleDateString("hi-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric"
  }).slice(0, 60);

  const stamp = nowStamp().slice(0, 60);
  const eventLabel = "आवेदन प्राप्त";
  const eventDesc = "अधिकारी पोर्टल पर नया आवेदन दर्ज किया गया।";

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
    toast("नया आवेदन सुरक्षित रूप से सहेजा गया।");
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, "applications", auth);
  } finally {
    btn.disabled = false;
  }
};

// Initialize date and subscribe to Firebase Auth state
(function init() {
  const now = new Date();
  $("#today").textContent = now.toLocaleDateString("hi-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric"
  });
  const weekday = now.toLocaleDateString("hi-IN", { weekday: "long" });
  $("#greeting-eyebrow").textContent = `${weekday} · कार्यालयीन कामकाज`;

  onAuthStateChanged(auth, async (user) => {
    if (appsUnsubscribe) {
      appsUnsubscribe();
      appsUnsubscribe = null;
    }

    currentUser = user;
    if (!user) {
      currentProfile = null;
      apps = [];
      closeCase();
      setScreenState("auth");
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
      applyProfileToUI(profile);
      applySettingsToUI();
      openView(currentSettings.defaultView);
      setScreenState("app");
      subscribeApplications(user.uid);
    } catch (error) {
      console.error(error);
      setScreenState("auth");
      showAuthFeedback("error", "खाता प्रोफ़ाइल लोड करने में समस्या आई। कृपया पुनः प्रयास करें।");
    }
  });
})();
