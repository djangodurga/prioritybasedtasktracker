// ---------- Firebase init (compat SDK) ----------
const firebaseConfig = {
  apiKey: "AIzaSyBEkZ2jDDpZrmxEADCOxXMn351E_et9MK8",
  authDomain: "prioritybasedtasktracker.firebaseapp.com",
  projectId: "prioritybasedtasktracker",
  storageBucket: "prioritybasedtasktracker.firebasestorage.app",
  messagingSenderId: "537653978817",
  appId: "1:537653978817:web:f9fb338aa4fcafe47cd640"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

const SUPERADMIN_EMAIL = "durgaadvjava@gmail.com";

// ---------- DOM refs ----------
const loginScreen = document.getElementById("loginScreen");
const appShell = document.getElementById("appShell");
const googleSignInBtn = document.getElementById("googleSignInBtn");
const signOutBtn = document.getElementById("signOutBtn");
const userInfo = document.getElementById("userInfo");
const userSwitcher = document.getElementById("userSwitcher");

const taskForm = document.getElementById("taskForm");
const taskTitle = document.getElementById("taskTitle");
const taskDesc = document.getElementById("taskDesc");
const taskPriority = document.getElementById("taskPriority");
const taskDue = document.getElementById("taskDue");
const submitBtn = document.getElementById("submitBtn");
const cancelEditBtn = document.getElementById("cancelEditBtn");
const taskList = document.getElementById("taskList");
const filterChips = document.querySelectorAll(".filter-chip");

const statHigh = document.getElementById("statHigh");
const statMedium = document.getElementById("statMedium");
const statLow = document.getElementById("statLow");
const statTotal = document.getElementById("statTotal");
const donutLegend = document.getElementById("donutLegend");
const toast = document.getElementById("toast");

// ---------- State ----------
let currentUser = null;
let isSuperAdmin = false;
let allTasks = [];          // tasks currently loaded (own or all, depending on mode)
let unsubscribeTasks = null;
let activeFilter = "all";
let editingTaskId = null;
let viewingUid = null;      // for superadmin: which user's tasks are shown ("__all__" = everyone)

const PRIORITY_COLORS = { high: "#ef4444", medium: "#f59e0b", low: "#22c55e" };

// ---------- Auth ----------
googleSignInBtn.addEventListener("click", () => {
  const provider = new firebase.auth.GoogleAuthProvider();
  auth.signInWithPopup(provider).catch(err => showToast(err.message, true));
});

signOutBtn.addEventListener("click", () => {
  auth.signOut();
});

auth.onAuthStateChanged(async (user) => {
  if (user) {
    currentUser = user;
    isSuperAdmin = user.email === SUPERADMIN_EMAIL;
    viewingUid = isSuperAdmin ? "__all__" : user.uid;

    await ensureUserDoc(user);

    loginScreen.classList.add("hidden");
    appShell.classList.remove("hidden");
    userInfo.textContent = `${user.displayName || user.email}${isSuperAdmin ? " (Super Admin)" : ""}`;

    if (isSuperAdmin) {
      await setupUserSwitcher();
      userSwitcher.classList.remove("hidden");
    } else {
      userSwitcher.classList.add("hidden");
    }

    subscribeToTasks();
  } else {
    currentUser = null;
    isSuperAdmin = false;
    if (unsubscribeTasks) unsubscribeTasks();
    loginScreen.classList.remove("hidden");
    appShell.classList.add("hidden");
  }
});

async function ensureUserDoc(user) {
  const ref = db.collection("users").doc(user.uid);
  const snap = await ref.get();
  if (!snap.exists) {
    await ref.set({
      email: user.email,
      displayName: user.displayName || "",
      photoURL: user.photoURL || "",
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  }
}

async function setupUserSwitcher() {
  userSwitcher.innerHTML = `<option value="__all__">👥 All Users</option>`;
  const snap = await db.collection("users").get();
  snap.forEach(doc => {
    const d = doc.data();
    const opt = document.createElement("option");
    opt.value = doc.id;
    opt.textContent = d.email || doc.id;
    userSwitcher.appendChild(opt);
  });
  userSwitcher.value = viewingUid;
}

userSwitcher.addEventListener("change", () => {
  viewingUid = userSwitcher.value;
  subscribeToTasks();
});

// ---------- Firestore task subscription ----------
function subscribeToTasks() {
  if (unsubscribeTasks) unsubscribeTasks();

  let query;
  if (isSuperAdmin && viewingUid === "__all__") {
    query = db.collection("tasks");
  } else {
    const uidToQuery = isSuperAdmin ? viewingUid : currentUser.uid;
    query = db.collection("tasks").where("ownerUid", "==", uidToQuery);
  }

  unsubscribeTasks = query.onSnapshot(
    (snap) => {
      allTasks = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      allTasks.sort((a, b) => {
        const aTime = a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0;
        const bTime = b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0;
        return bTime - aTime;
      });
      renderTasks();
      renderCharts();
    },
    (err) => {
      console.error("Task subscription failed:", err);
      showToast("Failed to load tasks: " + err.message, true);
    }
  );
}

// ---------- Add / Edit task ----------
taskForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = taskTitle.value.trim();
  if (!title) return;

  const payload = {
    title,
    description: taskDesc.value.trim(),
    priority: taskPriority.value,
    dueDate: taskDue.value || null,
  };

  try {
    if (editingTaskId) {
      await db.collection("tasks").doc(editingTaskId).update(payload);
      showToast("Task updated");
      exitEditMode();
    } else {
      await db.collection("tasks").add({
        ...payload,
        completed: false,
        ownerUid: currentUser.uid,
        ownerEmail: currentUser.email,
        ownerName: currentUser.displayName || currentUser.email,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      showToast("Task added");
    }
    taskForm.reset();
    taskPriority.value = "medium";
  } catch (err) {
    showToast(err.message, true);
  }
});

cancelEditBtn.addEventListener("click", exitEditMode);

function exitEditMode() {
  editingTaskId = null;
  taskForm.reset();
  taskPriority.value = "medium";
  submitBtn.textContent = "Add Task";
  cancelEditBtn.classList.add("hidden");
}

function enterEditMode(task) {
  editingTaskId = task.id;
  taskTitle.value = task.title;
  taskDesc.value = task.description || "";
  taskPriority.value = task.priority;
  taskDue.value = task.dueDate || "";
  submitBtn.textContent = "Save Changes";
  cancelEditBtn.classList.remove("hidden");
  taskTitle.focus();
}

// ---------- Filters ----------
filterChips.forEach(chip => {
  chip.addEventListener("click", () => {
    filterChips.forEach(c => c.classList.remove("active"));
    chip.classList.add("active");
    activeFilter = chip.dataset.filter;
    renderTasks();
  });
});

function getFilteredTasks() {
  switch (activeFilter) {
    case "high": case "medium": case "low":
      return allTasks.filter(t => t.priority === activeFilter);
    case "active":
      return allTasks.filter(t => !t.completed);
    case "completed":
      return allTasks.filter(t => t.completed);
    default:
      return allTasks;
  }
}

// ---------- Render tasks ----------
function renderTasks() {
  const tasks = getFilteredTasks();
  taskList.innerHTML = "";

  if (tasks.length === 0) {
    taskList.innerHTML = `<div class="empty-state">No tasks here. 🎉</div>`;
    return;
  }

  const priorityRank = { high: 0, medium: 1, low: 2 };
  const sorted = [...tasks].sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);

  sorted.forEach(task => {
    const item = document.createElement("div");
    item.className = `task-item priority-${task.priority}${task.completed ? " completed" : ""}`;

    const canEditOwn = task.ownerUid === currentUser.uid;
    const showOwnerTag = isSuperAdmin && viewingUid === "__all__";

    item.innerHTML = `
      <input type="checkbox" class="task-check" ${task.completed ? "checked" : ""} ${canEditOwn ? "" : "disabled"} />
      <div class="task-body">
        <div class="task-title">${escapeHtml(task.title)}</div>
        ${task.description ? `<div class="task-desc">${escapeHtml(task.description)}</div>` : ""}
        <div class="task-meta">
          <span class="badge ${task.priority}">${task.priority}</span>
          ${task.dueDate ? `<span class="due-date">📅 ${task.dueDate}</span>` : ""}
          ${showOwnerTag ? `<span class="owner-tag">👤 ${escapeHtml(task.ownerEmail || "")}</span>` : ""}
          ${isSuperAdmin ? `
            <select class="priority-select-inline" data-id="${task.id}">
              <option value="high" ${task.priority === "high" ? "selected" : ""}>High</option>
              <option value="medium" ${task.priority === "medium" ? "selected" : ""}>Medium</option>
              <option value="low" ${task.priority === "low" ? "selected" : ""}>Low</option>
            </select>` : ""}
        </div>
      </div>
      <div class="task-actions">
        ${canEditOwn ? `<button class="icon-btn edit-btn" title="Edit">✏️</button>` : ""}
        ${(canEditOwn || isSuperAdmin) ? `<button class="icon-btn delete-btn" title="Delete">🗑️</button>` : ""}
      </div>
    `;

    item.querySelector(".task-check").addEventListener("change", (e) => {
      toggleComplete(task.id, e.target.checked);
    });

    const editBtn = item.querySelector(".edit-btn");
    if (editBtn) editBtn.addEventListener("click", () => enterEditMode(task));

    const deleteBtn = item.querySelector(".delete-btn");
    if (deleteBtn) deleteBtn.addEventListener("click", () => deleteTask(task.id));

    const prioritySelect = item.querySelector(".priority-select-inline");
    if (prioritySelect) {
      prioritySelect.addEventListener("change", (e) => {
        updatePriority(task.id, e.target.value);
      });
    }

    taskList.appendChild(item);
  });
}

async function toggleComplete(id, completed) {
  try {
    await db.collection("tasks").doc(id).update({ completed });
  } catch (err) {
    showToast(err.message, true);
  }
}

async function deleteTask(id) {
  if (!confirm("Delete this task?")) return;
  try {
    await db.collection("tasks").doc(id).delete();
    showToast("Task deleted");
  } catch (err) {
    showToast(err.message, true);
  }
}

async function updatePriority(id, priority) {
  try {
    await db.collection("tasks").doc(id).update({ priority });
    showToast("Priority updated");
  } catch (err) {
    showToast(err.message, true);
  }
}

// ---------- Charts (native canvas, no external libs) ----------
function renderCharts() {
  const counts = { high: 0, medium: 0, low: 0 };
  let completedCount = 0, activeCount = 0;
  allTasks.forEach(t => {
    counts[t.priority] = (counts[t.priority] || 0) + 1;
    if (t.completed) completedCount++; else activeCount++;
  });
  const total = allTasks.length;

  statHigh.textContent = counts.high;
  statMedium.textContent = counts.medium;
  statLow.textContent = counts.low;
  statTotal.textContent = total;

  drawDonut(counts, total);
  drawBar(activeCount, completedCount);
}

function drawDonut(counts, total) {
  const canvas = document.getElementById("priorityDonut");
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2, cy = h / 2, radius = Math.min(w, h) / 2 - 10, innerRadius = radius * 0.6;

  if (total === 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = "#f1f1f5";
    ctx.fill();
    ctx.fillStyle = "#9ca3af";
    ctx.font = "14px Segoe UI";
    ctx.textAlign = "center";
    ctx.fillText("No tasks yet", cx, cy);
    donutLegend.innerHTML = "";
    return;
  }

  const segments = [
    { key: "high", value: counts.high, color: PRIORITY_COLORS.high },
    { key: "medium", value: counts.medium, color: PRIORITY_COLORS.medium },
    { key: "low", value: counts.low, color: PRIORITY_COLORS.low },
  ];

  let startAngle = -Math.PI / 2;
  segments.forEach(seg => {
    if (seg.value === 0) return;
    const sliceAngle = (seg.value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, startAngle, startAngle + sliceAngle);
    ctx.closePath();
    ctx.fillStyle = seg.color;
    ctx.fill();
    startAngle += sliceAngle;
  });

  // inner hole for donut effect
  ctx.beginPath();
  ctx.arc(cx, cy, innerRadius, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.fillStyle = "#1f2330";
  ctx.font = "bold 22px Segoe UI";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(total, cx, cy - 8);
  ctx.font = "12px Segoe UI";
  ctx.fillStyle = "#6b7280";
  ctx.fillText("tasks", cx, cy + 14);

  donutLegend.innerHTML = segments.map(seg => `
    <div class="legend-item">
      <span class="legend-dot" style="background:${seg.color}"></span>
      ${seg.key} (${seg.value})
    </div>
  `).join("");
}

function drawBar(activeCount, completedCount) {
  const canvas = document.getElementById("statusBar");
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const max = Math.max(activeCount, completedCount, 1);
  const barWidth = 70;
  const gap = 60;
  const chartHeight = h - 40;
  const startX = (w - (barWidth * 2 + gap)) / 2;

  const bars = [
    { label: "Active", value: activeCount, color: "#6366f1" },
    { label: "Completed", value: completedCount, color: "#22c55e" },
  ];

  bars.forEach((bar, i) => {
    const barHeight = (bar.value / max) * (chartHeight - 20);
    const x = startX + i * (barWidth + gap);
    const y = chartHeight - barHeight + 10;

    ctx.fillStyle = bar.color;
    roundRect(ctx, x, y, barWidth, barHeight, 8);
    ctx.fill();

    ctx.fillStyle = "#1f2330";
    ctx.font = "bold 13px Segoe UI";
    ctx.textAlign = "center";
    ctx.fillText(bar.value, x + barWidth / 2, y - 8);

    ctx.fillStyle = "#6b7280";
    ctx.font = "12px Segoe UI";
    ctx.fillText(bar.label, x + barWidth / 2, chartHeight + 24);
  });
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

// ---------- Utils ----------
function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

let toastTimer = null;
function showToast(message, isError = false) {
  toast.textContent = message;
  toast.className = "toast" + (isError ? " error" : "");
  toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 3000);
}
