const COMMON_PASSWORDS = new Set([
  "password", "password123", "123456", "123456789", "qwerty", "letmein",
  "welcome", "admin", "iloveyou", "abc123", "monkey", "dragon",
  "qwerty123", "qwerty1234", "qwerty12345", "qwertyuiop", "asdfgh",
  "asdfgh123", "zxcvbnm", "zxcvbnm123", "zxcvbnm123456",
  "zxcvbnm@1234567", "12345678", "1234567890", "111111", "000000",
  "password1", "password12", "password1234", "welcome123", "admin123",
  "changeme", "test123", "guest", "football", "baseball"
]);

const KEYBOARD_PATTERNS = [
  "qwerty", "asdf", "zxcv", "1qaz", "2wsx", "qazwsx"
];
const SEQUENCES = [
  "0123", "1234", "2345", "3456", "4567", "5678", "6789",
  "abcd", "bcde", "cdef", "fedc", "dcba"
];

function normalisePersonal(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function evaluatePassword(password, userContext = {}) {
  const value = String(password || "");
  const lower = value.toLowerCase();
  const normalised = normalisePersonal(value);
  const username = normalisePersonal(userContext.username);
  const emailName = normalisePersonal(String(userContext.email || "").split("@")[0]);
  const personalMatch = [username, emailName]
    .filter((part) => part.length >= 3)
    .some((part) => normalised.includes(part));
  const repeated = /(.)\1{3,}/i.test(value);
  const predictable = [...KEYBOARD_PATTERNS, ...SEQUENCES]
    .some((pattern) => lower.includes(pattern)) || lower.includes("password");
  const common = COMMON_PASSWORDS.has(lower);

  const criteria = {
    length: value.length >= 15,
    uppercase: /[A-Z]/.test(value),
    lowercase: /[a-z]/.test(value),
    number: /\d/.test(value),
    special: /[^A-Za-z0-9\s]/.test(value),
    common: Boolean(value) && !common,
    predictable: Boolean(value) && !predictable,
    personal: Boolean(value) && !personalMatch,
    repeated: Boolean(value) && !repeated
  };

  const optionalCriteria = ["uppercase", "lowercase", "number", "special"];
  const requiredCriteria = ["length", "common", "predictable", "personal", "repeated"];
  const mandatoryRequirementsMet = requiredCriteria.every((key) => criteria[key]);
  let score = 0;
  if (value.length >= 15) score += 30;
  if (value.length >= 20) score += 10;
  if (value.length >= 26) score += 5;
  if (criteria.common) score += 10;
  if (criteria.predictable) score += 10;
  if (criteria.personal) score += 10;
  if (criteria.repeated) score += 10;
  score += optionalCriteria.filter((key) => criteria[key]).length * 5;
  score = value.length ? Math.min(100, score) : 0;

  let level = "Very Weak";
  if (score >= 85) level = "Very Strong";
  else if (score >= 70) level = "Strong";
  else if (score >= 50) level = "Moderate";
  else if (score >= 30) level = "Weak";

  const recommendations = [];
  if (!value) {
    recommendations.push("Enter a password to see feedback.");
  } else {
    if (!criteria.length) recommendations.push("Your password is too short; use at least 15 characters.");
    else if (value.length < 20) recommendations.push("Consider using a longer passphrase.");
    if (common) recommendations.push("This password is commonly used.");
    if (repeated) recommendations.push("Avoid repeated characters.");
    if (predictable) recommendations.push("Avoid predictable or keyboard sequences.");
    if (personalMatch) recommendations.push("Avoid using your username or email name.");
    if (!mandatoryRequirementsMet) {
      if (!criteria.length) recommendations.push("Use at least 15 characters to meet the required minimum.");
    } else {
      recommendations.unshift("Your password meets the mandatory security requirements.");
    }
    if (!optionalCriteria.every((key) => criteria[key]) && mandatoryRequirementsMet) {
      recommendations.push("Character variety can improve the educational score, but is optional.");
    }
  }

  return {
    score,
    level: value ? level : "Empty",
    progress: score,
    criteria,
    recommendations,
    mandatoryRequirementsMet
  };
}

const LEVEL_COLORS = {
  Empty: "var(--border)",
  "Very Weak": "var(--error)",
  Weak: "#f97316",
  Moderate: "#eab308",
  Strong: "#86efac",
  "Very Strong": "var(--success)"
};

const CRITERION_LABELS = {
  length: "At least 15 characters",
  uppercase: "Contains an uppercase letter",
  lowercase: "Contains a lowercase letter",
  number: "Contains a number",
  special: "Contains a special character",
  common: "Avoids common passwords",
  predictable: "Avoids predictable patterns",
  personal: "Does not include username/email",
  repeated: "Avoids repeated characters"
};

export function updateStrengthMeter(result, elements) {
  const { meter, label, score } = elements;
  const segments = [...meter.querySelectorAll("[data-strength-segment]")];
  const activeCount = Math.ceil(result.progress / 20);
  const color = LEVEL_COLORS[result.level] || LEVEL_COLORS.Empty;
  segments.forEach((segment, index) => {
    segment.classList.toggle("active", index < activeCount);
    segment.style.setProperty("--segment-color", color);
  });
  label.textContent = result.level === "Empty" ? "Enter a password" : result.level;
  label.style.color = color;
  score.textContent = `${result.score}/100`;
  meter.setAttribute("aria-valuenow", String(result.score));
  meter.setAttribute("aria-label", `Password strength: ${result.level}, ${result.score} out of 100`);
}

export function updatePasswordChecklist(result, checklist) {
  checklist.replaceChildren();
  Object.entries(CRITERION_LABELS).forEach(([key, text]) => {
    const item = document.createElement("li");
    item.className = result.criteria[key] ? "criterion met" : "criterion";
    item.textContent = `${result.criteria[key] ? "✓" : "○"} ${text}`;
    item.setAttribute("aria-label", `${text}: ${result.criteria[key] ? "met" : "not met"}`);
    checklist.append(item);
  });
}

export function updateRecommendations(result, container) {
  container.replaceChildren();
  result.recommendations.forEach((recommendation) => {
    const item = document.createElement("li");
    item.textContent = recommendation;
    container.append(item);
  });
}

export function validatePasswordConfirmation(password, confirmation, message) {
  if (!confirmation.value) {
    message.textContent = "";
    message.className = "field-error";
    return false;
  }
  const matches = password.value === confirmation.value;
  message.textContent = matches ? "✓ Passwords match." : "Passwords do not match.";
  message.className = matches ? "field-error valid" : "field-error invalid";
  return matches;
}

export function initialisePasswordStrength({
  password,
  username,
  email,
  meter,
  label,
  score,
  checklist,
  recommendations,
  confirmation,
  confirmationMessage
}) {
  const evaluate = () => {
    const result = evaluatePassword(password.value, {
      username: username?.value,
      email: email?.value
    });
    updateStrengthMeter(result, { meter, label, score });
    updatePasswordChecklist(result, checklist);
    updateRecommendations(result, recommendations);
    if (confirmation?.value) {
      validatePasswordConfirmation(password, confirmation, confirmationMessage);
    }
    return result;
  };
  [password, username, email].filter(Boolean).forEach((input) => {
    input.addEventListener("input", evaluate);
  });
  if (confirmation) {
    confirmation.addEventListener("input", () => {
      validatePasswordConfirmation(password, confirmation, confirmationMessage);
    });
    password.addEventListener("input", () => {
      if (confirmation.value) validatePasswordConfirmation(password, confirmation, confirmationMessage);
    });
  }
  return { evaluate, getResult: evaluate };
}
