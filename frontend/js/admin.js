import { api, logout } from "./app.js";
import { setTheme } from "./theme.js";
import { notify } from "./notifications.js";

setTheme();

const userTable = document.querySelector("#users-body");
const search = document.querySelector("#user-search");
const userCount = document.querySelector("#users-count");
const dialog = document.querySelector("#action-dialog");
const dialogTitle = document.querySelector("#dialog-title");
const dialogDescription = document.querySelector("#dialog-description");
const reason = document.querySelector("#action-reason");
const confirmButton = document.querySelector("#confirm-action");

let users = [];
let selectedAction = null;

function createElement(tag, text, className = "") {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function formatDate(value) {
  if (!value) return "Not available";
  const date = value.seconds ? new Date(value.seconds * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleString();
}

function createBadge(text, style = "") {
  return createElement("span", text, `badge ${style}`.trim());
}

function createActionButton(user, action, label) {
  const button = createElement("button", label, "btn btn-secondary");
  button.type = "button";
  button.dataset.action = action;
  button.dataset.uid = user.uid || "";
  button.setAttribute("aria-label", `${label} ${user.email || user.uid}`);
  return button;
}

function renderUser(user) {
  const row = document.createElement("tr");
  const name = user.fullName || user.displayName || "Name unavailable";
  const identity = createElement("td");
  const userCell = createElement("div", undefined, "user-cell");
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
  userCell.append(createElement("span", initials || "U", "avatar"));
  const info = createElement("div");
  info.append(createElement("div", name, "user-name"));
  info.append(createElement("div", user.uid || "UID unavailable", "subtle"));
  userCell.append(info);
  identity.append(userCell);
  row.append(identity, createElement("td", user.email || "Email unavailable"));

  const isAdmin = user.role === "admin";
  const roleCell = createElement("td");
  roleCell.append(createBadge(isAdmin ? "Admin" : "Normal", isAdmin ? "warning" : ""));
  row.append(roleCell);

  const account = createElement("td");
  account.append(createBadge(user.disabled ? "Disabled" : "Active", user.disabled ? "danger" : "success"));
  row.append(account);
  const verification = createElement("td");
  verification.append(createBadge(user.emailVerified ? "Verified" : "Unverified", user.emailVerified ? "success" : "warning"));
  row.append(verification);
  const mfa = createElement("td");
  mfa.append(createBadge(user.mfaEnabled ? "Enabled" : "Disabled", user.mfaEnabled ? "success" : ""));
  row.append(mfa);
  row.append(createElement("td", formatDate(user.createdAt)));
  row.append(createElement("td", formatDate(user.lastLoginAt)));

  const actions = createElement("td");
  const group = createElement("div", undefined, "table-actions");
  group.append(user.disabled
    ? createActionButton(user, "enable", "Enable")
    : createActionButton(user, "disable", "Disable"));
  group.append(createActionButton(
    user,
    isAdmin ? "set-normal" : "set-admin",
    isAdmin ? "Set normal" : "Make admin"
  ));
  group.append(createActionButton(user, "reset-password", "Reset password"));
  actions.append(group);
  row.append(actions);
  return row;
}

function renderUsers() {
  const query = search.value.trim().toLowerCase();
  const filtered = users.filter((user) =>
    [user.uid, user.email, user.fullName, user.displayName, user.role]
      .some((value) => String(value || "").toLowerCase().includes(query))
  );
  userTable.replaceChildren();
  if (!filtered.length) {
    const row = document.createElement("tr");
    const cell = createElement("td", query ? "No users match your search." : "No users found.", "table-state");
    cell.colSpan = 9;
    row.append(cell);
    userTable.append(row);
  } else {
    filtered.forEach((user) => userTable.append(renderUser(user)));
  }
  userCount.textContent = `Showing ${filtered.length} of ${users.length} accounts returned by the server.`;
}

async function loadUsers() {
  userTable.replaceChildren();
  const loading = document.createElement("tr");
  const cell = createElement("td", "Loading user accounts…", "table-state");
  cell.colSpan = 9;
  loading.append(cell);
  userTable.append(loading);
  try {
    const result = await api("/api/admin/users?page=1&limit=100");
    users = Array.isArray(result.users) ? result.users : [];
    renderUsers();
  } catch (error) {
    userTable.replaceChildren();
    const row = document.createElement("tr");
    const message = /administrator|authentication|permission/i.test(error.message)
      ? "Administrator access is required to manage users."
      : "Unable to load users. Check the API connection and try again.";
    const errorCell = createElement("td", message, "table-state");
    errorCell.colSpan = 9;
    row.append(errorCell);
    userTable.append(row);
    userCount.textContent = "";
    notify(message, "error", "User management unavailable");
  }
}

function showAction(user, action) {
  selectedAction = { user, action };
  const actionName = action === "disable" ? "Disable account"
    : action === "enable" ? "Enable account"
      : action === "set-admin" ? "Grant administrator role"
        : action === "set-normal" ? "Remove administrator role"
          : "Send password reset";
  dialogTitle.textContent = actionName;
  dialogDescription.textContent = action === "disable"
    ? `This prevents ${user.email || user.uid} from signing in.`
    : action === "enable"
      ? `This allows ${user.email || user.uid} to sign in again.`
      : action === "set-admin"
        ? `This grants administrator access to ${user.email || user.uid}.`
        : action === "set-normal"
          ? `This removes administrator access from ${user.email || user.uid}.`
          : `A password reset link will be sent to ${user.email || user.uid}.`;
  reason.value = "";
  dialog.showModal();
}

async function submitAction() {
  if (!selectedAction) return;
  const { user, action } = selectedAction;
  confirmButton.disabled = true;
  confirmButton.textContent = "Working…";
  try {
    const endpoint = `/api/admin/users/${encodeURIComponent(user.uid)}`;
    if (action === "disable" || action === "enable") {
      await api(`${endpoint}/${action}`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.value.trim() })
      });
    } else if (action === "set-admin" || action === "set-normal") {
      await api(`${endpoint}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role: action === "set-admin" ? "admin" : "normal" })
      });
    } else {
      await api(`${endpoint}/reset-password`, { method: "POST" });
    }
    dialog.close();
    notify("The server completed the requested operation.", "success", "Action completed");
    await loadUsers();
  } catch (error) {
    notify(error.message, "error", "Action failed");
  } finally {
    confirmButton.disabled = false;
    confirmButton.textContent = "Confirm";
    selectedAction = null;
  }
}

document.querySelector("#logout").addEventListener("click", logout);
document.querySelector("#refresh-users").addEventListener("click", loadUsers);
document.querySelector("#export-users").addEventListener("click", () => {
  const columns = ["uid", "fullName", "email", "role", "disabled", "emailVerified", "mfaEnabled", "createdAt", "lastLoginAt"];
  const escapeCsv = (value) => {
    let text = String(value ?? "");
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const data = [
    columns,
    ...users.map((user) => columns.map((column) => user[column]))
  ].map((line) => line.map(escapeCsv).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([data], { type: "text/csv;charset=utf-8" }));
  const link = createElement("a");
  link.href = url;
  link.download = "securegate-users.csv";
  link.click();
  URL.revokeObjectURL(url);
});
userTable.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const user = users.find((item) => item.uid === button.dataset.uid);
  if (user) showAction(user, button.dataset.action);
});
document.querySelector("#action-form").addEventListener("submit", (event) => {
  if (event.submitter?.value !== "confirm") return;
  event.preventDefault();
  submitAction();
});
document.querySelector("#sidebar-toggle").addEventListener("click", () => {
  document.querySelector("#admin-sidebar").classList.toggle("open");
});
document.querySelector("#admin-sidebar").addEventListener("click", (event) => {
  if (event.target.closest("a")) document.querySelector("#admin-sidebar").classList.remove("open");
});

loadUsers();
