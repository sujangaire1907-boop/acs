export function setTheme() {
  const saved = localStorage.getItem("securegate-theme");
  const theme = saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll("[data-theme-toggle]").forEach(button => {
    button.onclick = () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("securegate-theme", next);
    };
  });
}

const API_BASE = window.location.port === "5500"
  ? "http://127.0.0.1:8000"
  : "";

export function notice(id, message, type = "error") {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = `notice ${type}`;
  el.textContent = message;
}

export async function publicConfig() {
  const response = await fetch(`${API_BASE}/api/public-config`);
  return response.json();
}

export async function initFirebase() {
  const config = await publicConfig();
  const { initializeApp, getApps, getApp } = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js");
  const auth = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js");
  if (!config.firebaseApiKey || !config.firebaseProjectId) {
    throw new Error("Firebase has not been configured on this server");
  }
  const firebaseConfig = {
    apiKey: config.firebaseApiKey,
    authDomain: config.firebaseAuthDomain,
    projectId: config.firebaseProjectId,
  };
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  return { app, auth, config };
}

export async function api(path, options = {}) {
  const headers = {"Content-Type":"application/json", ...(options.headers || {})};
  try {
    const { auth } = await initFirebase();
    const firebaseAuth = auth.getAuth();
    await firebaseAuth.authStateReady();
    const user = firebaseAuth.currentUser;
    if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  } catch {
    // The public password checker and public configuration endpoints need no token.
  }
  const response = await fetch(`${API_BASE}${path}`, {...options, headers});
  const data = await response.json().catch(() => ({detail:"Unexpected server response"}));
  if (!response.ok) throw new Error(data.detail || "Request failed");
  return data;
}

export function logout() {
  initFirebase().then(({ auth }) => {
    auth.signOut(auth.getAuth()).finally(() => {
      location.href = "./login.html";
    });
  }).catch(() => {
    location.href = "./login.html";
  });
}
