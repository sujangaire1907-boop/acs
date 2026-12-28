export function notify(message, type = "info", heading = "") {
  let region = document.querySelector(".toast-region");
  if (!region) {
    region = document.createElement("div");
    region.className = "toast-region";
    region.setAttribute("aria-live", "polite");
    document.body.append(region);
  }
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", type === "error" ? "alert" : "status");
  const title = heading || ({ success:"Success", error:"Something went wrong", warning:"Warning", info:"Information" }[type]);
  toast.innerHTML = `<strong>${escapeText(title)}</strong><div>${escapeText(message)}</div>`;
  region.append(toast);
  setTimeout(() => toast.remove(), 5000);
}

function escapeText(value) {
  const node = document.createElement("span");
  node.textContent = String(value);
  return node.innerHTML;
}
