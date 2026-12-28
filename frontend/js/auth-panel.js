const CONTENT = {
  register: {
    title: "Your security starts here.",
    description: "Build a safer account with password intelligence and identity verification.",
    features: ["Strong passphrases", "Human verification", "Optional two-factor protection"]
  },
  login: {
    title: "Welcome back to a safer experience.",
    description: "Securely access your account and keep control of your digital identity.",
    features: ["Verified sign-in", "Account monitoring", "Protected sessions"]
  },
  recovery: {
    title: "Recover access securely.",
    description: "Use a secure, email-based recovery flow to regain access to your account.",
    features: ["Private reset links", "Verified email", "No stored reset tokens"]
  },
  verify: {
    title: "Verify your digital identity.",
    description: "Confirm your email address before continuing to protected account features.",
    features: ["Email ownership", "Secure account access", "Identity confirmation"]
  },
  mfa: {
    title: "Double the protection.",
    description: "Add an authenticator code as another layer of account security.",
    features: ["Authenticator app", "Time-based codes", "Additional account protection"]
  }
};

const ILLUSTRATION = `
<svg class="auth-art security-art" viewBox="0 0 460 330" role="img" aria-label="Animated account security illustration">
  <defs>
    <linearGradient id="shield-fill" x1="0" x2="1" y1="0" y2="1">
      <stop offset="0" stop-color="#3b82f6" stop-opacity=".32"/>
      <stop offset="1" stop-color="#22c55e" stop-opacity=".08"/>
    </linearGradient>
  </defs>
  <circle class="orbit orbit-one" cx="230" cy="155" r="118"/>
  <circle class="orbit orbit-two" cx="230" cy="155" r="92"/>
  <path class="orbit-line" d="M75 155h72M313 155h72M230 26v43M230 241v52"/>
  <circle class="node node-one" cx="75" cy="155" r="10"/><circle class="node node-two" cx="385" cy="155" r="10"/>
  <circle class="node node-three" cx="230" cy="26" r="9"/><circle class="node node-four" cx="230" cy="293" r="9"/>
  <path d="M230 76l67 26v55c0 52-28 91-67 108-39-17-67-56-67-108v-55z" fill="url(#shield-fill)" stroke="#60a5fa" stroke-width="5"/>
  <rect x="198" y="143" width="64" height="52" rx="9" fill="#f8fafc" class="lock-body"/>
  <path d="M210 143v-15a20 20 0 0 1 40 0v15" fill="none" stroke="#60a5fa" stroke-width="7" stroke-linecap="round"/>
  <circle cx="230" cy="166" r="5" fill="#2563eb"/><path d="M230 171v9" stroke="#2563eb" stroke-width="5" stroke-linecap="round"/>
  <g class="float float-left"><rect x="36" y="70" width="54" height="54" rx="16" fill="#1e293b" stroke="#334155"/><circle cx="63" cy="88" r="8" fill="#60a5fa"/><path d="M48 109c2-12 28-12 30 0" fill="none" stroke="#60a5fa" stroke-width="4" stroke-linecap="round"/></g>
  <g class="float float-right"><rect x="370" y="210" width="54" height="54" rx="16" fill="#1e293b" stroke="#334155"/><path d="M385 237l8 8 16-18" fill="none" stroke="#22c55e" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle class="pulse" cx="397" cy="237" r="20" fill="none" stroke="#22c55e"/></g>
  <circle class="particle particle-a" cx="126" cy="70" r="3"/><circle class="particle particle-b" cx="343" cy="80" r="3"/><circle class="particle particle-c" cx="126" cy="245" r="3"/>
</svg>`;

export function initialiseAuthPanel(type = "register") {
  const panel = document.querySelector("[data-auth-panel]");
  if (!panel) return;
  const content = CONTENT[type] || CONTENT.register;
  const brand = panel.querySelector(".brand");
  panel.replaceChildren();
  if (brand) panel.append(brand);
  else {
    const link = document.createElement("a");
    link.className = "brand";
    link.href = "./index.html";
    link.innerHTML = '<span class="brand-mark">SG</span><span>SecureGate</span>';
    panel.append(link);
  }
  const message = document.createElement("div");
  message.className = "auth-message";
  message.innerHTML = ILLUSTRATION;
  const heading = document.createElement("h1");
  heading.textContent = content.title;
  const description = document.createElement("p");
  description.textContent = content.description;
  const features = document.createElement("ul");
  features.className = "auth-features";
  content.features.forEach((text) => {
    const item = document.createElement("li");
    item.textContent = `✓ ${text}`;
    features.append(item);
  });
  message.append(heading, description);
  panel.append(message, features);
}
