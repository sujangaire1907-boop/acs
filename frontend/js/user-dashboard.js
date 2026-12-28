import { api, initFirebase, logout, notice } from "./app.js";
import { setTheme } from "./theme.js";
import { notify } from "./notifications.js";
import { initialisePasswordStrength } from "./password-strength.js";

setTheme();

const byId = (id) => document.getElementById(id);
const elements = {
  welcome: byId("welcome"),
  accountStatus: byId("account-status"),
  emailStatus: byId("email-status"),
  mfaStatus: byId("mfa-status"),
  lastLogin: byId("last-login"),
  recommendation: byId("mfa-recommendation"),
  completionCount: byId("completion-count"),
  completionBar: byId("completion-bar"),
  checklist: byId("security-checklist"),
  fullName: byId("full-name"),
  username: byId("username"),
  email: byId("account-email"),
  activity: byId("activity-body"),
  profileNotice: byId("profile-notice"),
  passwordNotice: byId("password-notice")
};

let profile;
let security;

function displayDate(value) {
  if (!value) return "Not available";
  const date = value.seconds ? new Date(value.seconds * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleString();
}

function setStatus(element, value, good) {
  element.textContent = value;
  element.classList.toggle("status-good", good === true);
  element.classList.toggle("status-bad", good === false);
}

function renderChecklist() {
  const checks = [
    ["Email address verified", Boolean(security?.emailVerified)],
    ["Two-factor authentication enabled", Boolean(security?.mfaEnabled)]
  ];
  const complete = checks.filter(([, done]) => done).length;
  elements.completionCount.textContent = `${complete} of ${checks.length} complete`;
  elements.completionBar.style.width = `${(complete / checks.length) * 100}%`;
  elements.checklist.replaceChildren();
  checks.forEach(([label, done]) => {
    const item = document.createElement("li");
    item.className = done ? "complete" : "";
    item.textContent = `${done ? "✓" : "○"} ${label}`;
    elements.checklist.append(item);
  });
}

function renderActivity(events) {
  elements.activity.replaceChildren();
  const recent = events.slice(0, 5);
  if (!recent.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 4;
    cell.className = "table-state";
    cell.textContent = "No security events have been recorded for this account.";
    row.append(cell);
    elements.activity.append(row);
    return;
  }
  recent.forEach((event) => {
    const row = document.createElement("tr");
    [
      event.eventType || "Security event",
      event.severity || "Not recorded",
      event.status || "Not recorded",
      displayDate(event.timestamp)
    ].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    });
    elements.activity.append(row);
  });
}

async function loadDashboard() {
  try {
    const [userProfile, userSecurity, userActivity] = await Promise.all([
      api("/api/user/profile"),
      api("/api/user/security"),
      api("/api/user/activity")
    ]);
    profile = userProfile;
    security = userSecurity;

    elements.welcome.textContent = `Welcome back, ${profile.fullName || "User"}.`;
    setStatus(elements.accountStatus, profile.accountStatus || "Not available",
      profile.accountStatus ? profile.accountStatus === "active" : undefined);
    setStatus(elements.emailStatus, security.emailVerified ? "Verified" : "Unverified",
      Boolean(security.emailVerified));
    setStatus(elements.mfaStatus, security.mfaEnabled ? "Enabled" : "Disabled",
      Boolean(security.mfaEnabled));
    elements.lastLogin.textContent = displayDate(profile.lastLoginAt);

    elements.recommendation.hidden = Boolean(security.mfaEnabled);
    renderChecklist();

    elements.fullName.value = profile.fullName || "";
    elements.username.value = profile.username || "";
    elements.email.value = profile.email || "";
    strength.evaluate();
    byId("security-mfa-state").textContent = security.mfaEnabled ? "Enabled" : "Disabled";
    byId("security-email-state").textContent = security.emailVerified ? "Verified" : "Unverified";
    byId("verify-email-link").hidden = Boolean(security.emailVerified);
    renderActivity(Array.isArray(userActivity.events) ? userActivity.events : []);
  } catch (error) {
    if (/authentication required|invalid or expired session/i.test(error.message)) {
      location.href = "./login.html";
      return;
    }
    notify(error.message, "error", "Unable to load account");
    elements.welcome.textContent = "Your account";
  }
}

const strength = initialisePasswordStrength({
  password: byId("new-password"),
  username: elements.username,
  email: elements.email,
  meter: byId("change-strength-meter"),
  label: byId("change-strength-label"),
  score: byId("change-strength-score"),
  checklist: byId("change-checklist"),
  recommendations: byId("change-recommendations"),
  confirmation: byId("confirm-password"),
  confirmationMessage: byId("change-confirm-message")
});
strength.evaluate();

byId("logout").addEventListener("click", logout);
byId("sidebar-toggle").addEventListener("click", () => {
  byId("user-sidebar").classList.toggle("open");
});
byId("user-sidebar").addEventListener("click", (event) => {
  if (event.target.closest("a")) byId("user-sidebar").classList.remove("open");
});

byId("profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/user/profile", {
      method: "PATCH",
      body: JSON.stringify({
        fullName: elements.fullName.value.trim(),
        username: elements.username.value.trim()
      })
    });
    elements.profileNotice.className = "notice success";
    elements.profileNotice.textContent = "Profile updated successfully.";
    elements.welcome.textContent = `Welcome back, ${elements.fullName.value.trim()}.`;
    notify("Your profile changes have been saved.", "success", "Profile updated");
  } catch (error) {
    elements.profileNotice.className = "notice error";
    elements.profileNotice.textContent = error.message || "Unable to update your profile.";
  } finally {
    button.disabled = false;
  }
});

byId("password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const currentPassword = byId("current-password");
  const newPassword = byId("new-password");
  const confirmation = byId("confirm-password");
  if (newPassword.value !== confirmation.value) {
    notice("password-notice", "Passwords do not match.", "error");
    return;
  }
  if (!strength.getResult().mandatoryRequirementsMet) {
    notice("password-notice", "The new password does not meet the mandatory security requirements.", "error");
    return;
  }

  button.disabled = true;
  button.textContent = "Updating…";
  try {
    const { auth } = await initFirebase();
    const firebaseAuth = auth.getAuth();
    const user = firebaseAuth.currentUser;
    if (!user) throw new Error("Please sign in again before changing your password.");
    const credential = auth.EmailAuthProvider.credential(user.email, currentPassword.value);
    await auth.reauthenticateWithCredential(user, credential);
    await auth.updatePassword(user, newPassword.value);
    form.reset();
    strength.evaluate();
    elements.passwordNotice.className = "notice success";
    elements.passwordNotice.textContent = "Password changed successfully.";
    notify("Your password has been updated.", "success", "Password changed");
  } catch (error) {
    elements.passwordNotice.className = "notice error";
    elements.passwordNotice.textContent = error.code === "auth/wrong-password"
      ? "The current password is incorrect."
      : error.message || "Unable to change password.";
  } finally {
    button.disabled = false;
    button.textContent = "Update Password";
  }
});

loadDashboard();
