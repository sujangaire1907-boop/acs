export function getThemePreference() {
  return localStorage.getItem("securegate-theme") || "system";
}

export function applyTheme(preference = getThemePreference()) {
  const resolved = preference === "system"
    ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : preference;
  document.documentElement.dataset.theme = resolved;
  document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
    button.setAttribute("aria-pressed", resolved === "dark" ? "true" : "false");
  });
  return preference;
}

export function setTheme() {
  const preference = getThemePreference();
  applyTheme(preference);
  const toggle = document.querySelector("#theme-toggle");
  if (!toggle) return;
  toggle.addEventListener("click", () => {
    const resolved = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem("securegate-theme", resolved);
    applyTheme(resolved);
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (getThemePreference() === "system") applyTheme("system");
  });
}
