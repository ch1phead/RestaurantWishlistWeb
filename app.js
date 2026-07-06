const STORAGE_KEY = "restaurantWishlistPwa.session";
const RECENTS_KEY = "restaurantWishlistPwa.recents";
const PARTICIPANT_KEY = "restaurantWishlistPwa.participant";

const state = {
  session: loadInitialSession(),
  participantId: loadParticipantId(),
  draftKind: "restaurant",
  toastTimer: null
};

const els = {
  sessionTitle: document.querySelector("#sessionTitle"),
  summaryText: document.querySelector("#summaryText"),
  sessionMeta: document.querySelector("#sessionMeta"),
  closeToggle: document.querySelector("#closeToggle"),
  copyLink: document.querySelector("#copyLink"),
  kindRestaurant: document.querySelector("#kindRestaurant"),
  kindCuisine: document.querySelector("#kindCuisine"),
  suggestionForm: document.querySelector("#suggestionForm"),
  suggestionInput: document.querySelector("#suggestionInput"),
  addSuggestion: document.querySelector(".add-button"),
  recentWrap: document.querySelector("#recentWrap"),
  recentList: document.querySelector("#recentList"),
  optionsList: document.querySelector("#optionsList"),
  emptyState: document.querySelector("#emptyState"),
  optionCount: document.querySelector("#optionCount"),
  statusPill: document.querySelector("#statusPill"),
  leaderBoard: document.querySelector("#leaderBoard"),
  newSession: document.querySelector("#newSession"),
  saveLocal: document.querySelector("#saveLocal"),
  toast: document.querySelector("#toast")
};

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  render();
  registerServiceWorker();
});

function bindEvents() {
  els.sessionTitle.addEventListener("input", () => {
    state.session.title = els.sessionTitle.value.trim() || "Where should we eat?";
    persist();
    updateUrl();
    renderSummary();
  });

  els.closeToggle.addEventListener("click", () => {
    if (!state.session.options.length) return;
    state.session.isClosed = !state.session.isClosed;
    persistAndRender();
  });

  els.kindRestaurant.addEventListener("click", () => setDraftKind("restaurant"));
  els.kindCuisine.addEventListener("click", () => setDraftKind("cuisine"));

  els.suggestionForm.addEventListener("submit", event => {
    event.preventDefault();
    addSuggestion(els.suggestionInput.value, state.draftKind);
  });

  els.copyLink.addEventListener("click", shareSession);

  els.newSession.addEventListener("click", () => {
    state.session = freshSession();
    els.suggestionInput.value = "";
    persistAndRender();
    showToast("New wishlist started");
  });

  els.saveLocal.addEventListener("click", () => {
    persist();
    showToast("Saved on this device");
  });
}

function freshSession() {
  return {
    id: crypto.randomUUID(),
    title: "Where should we eat?",
    createdAt: new Date().toISOString(),
    options: [],
    approvalsByParticipant: {},
    isClosed: false
  };
}

function loadInitialSession() {
  const fromUrl = decodeSessionFromUrl();
  if (fromUrl) return normalizeSession(fromUrl);

  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (stored?.id) return normalizeSession(stored);
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }

  return freshSession();
}

function loadParticipantId() {
  let id = localStorage.getItem(PARTICIPANT_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(PARTICIPANT_KEY, id);
  }
  return id;
}

function normalizeSession(session) {
  return {
    id: session.id || crypto.randomUUID(),
    title: session.title || "Where should we eat?",
    createdAt: session.createdAt || new Date().toISOString(),
    options: Array.isArray(session.options) ? session.options : [],
    approvalsByParticipant: session.approvalsByParticipant || {},
    isClosed: Boolean(session.isClosed)
  };
}

function setDraftKind(kind) {
  state.draftKind = kind;
  els.suggestionInput.placeholder = kind === "restaurant" ? "Restaurant name" : "Cuisine type";
  els.kindRestaurant.classList.toggle("is-active", kind === "restaurant");
  els.kindCuisine.classList.toggle("is-active", kind === "cuisine");
  els.kindRestaurant.setAttribute("aria-checked", String(kind === "restaurant"));
  els.kindCuisine.setAttribute("aria-checked", String(kind === "cuisine"));
  els.suggestionInput.focus();
}

function addSuggestion(rawTitle, kind) {
  const title = rawTitle.trim();
  if (!title || state.session.isClosed) return;

  const exists = state.session.options.some(option => option.title.localeCompare(title, undefined, { sensitivity: "accent" }) === 0);
  if (exists) {
    els.suggestionInput.value = "";
    showToast("Already on the list");
    return;
  }

  const option = {
    id: crypto.randomUUID(),
    title,
    kind,
    suggestedBy: state.participantId,
    createdAt: new Date().toISOString()
  };

  state.session.options.push(option);
  rememberSuggestion(option);
  els.suggestionInput.value = "";
  persistAndRender();
}

function toggleApproval(optionId) {
  if (state.session.isClosed) return;

  const current = new Set(state.session.approvalsByParticipant[state.participantId] || []);
  if (current.has(optionId)) {
    current.delete(optionId);
  } else {
    current.add(optionId);
  }
  state.session.approvalsByParticipant[state.participantId] = Array.from(current);
  persistAndRender();
}

function deleteOption(optionId) {
  if (state.session.isClosed) return;

  state.session.options = state.session.options.filter(option => option.id !== optionId);
  for (const participant of Object.keys(state.session.approvalsByParticipant)) {
    state.session.approvalsByParticipant[participant] = state.session.approvalsByParticipant[participant].filter(id => id !== optionId);
  }
  persistAndRender();
}

function approvalCount(optionId) {
  return Object.values(state.session.approvalsByParticipant).filter(votes => votes.includes(optionId)).length;
}

function sortedOptions() {
  return [...state.session.options].sort((left, right) => {
    const voteDelta = approvalCount(right.id) - approvalCount(left.id);
    if (voteDelta) return voteDelta;
    return new Date(left.createdAt) - new Date(right.createdAt);
  });
}

function leadingOptions() {
  const maxVotes = Math.max(0, ...state.session.options.map(option => approvalCount(option.id)));
  if (maxVotes === 0) return [];
  return sortedOptions().filter(option => approvalCount(option.id) === maxVotes);
}

function compactSummary() {
  const options = state.session.options;
  if (!options.length) return "Add restaurants or cuisines to start voting.";

  const leaders = leadingOptions();
  if (state.session.isClosed && leaders[0]) return `Winner: ${leaders[0].title}`;
  if (leaders.length === 1) {
    const votes = approvalCount(leaders[0].id);
    return `${leaders[0].title} is leading with ${votes} approval${votes === 1 ? "" : "s"}.`;
  }
  if (leaders.length > 1) return `Tie: ${leaders.map(option => option.title).join(", ")}`;
  return `${options.length} suggestion${options.length === 1 ? "" : "s"} waiting for votes.`;
}

function render() {
  els.sessionTitle.value = state.session.title;
  renderSummary();
  renderControls();
  renderRecents();
  renderOptions();
  renderResults();
}

function renderSummary() {
  els.summaryText.textContent = compactSummary();
  const voters = Object.keys(state.session.approvalsByParticipant).length;
  const suggestions = state.session.options.length;
  els.sessionMeta.textContent = `${state.session.isClosed ? "Closed" : "Open"} vote · ${suggestions} suggestion${suggestions === 1 ? "" : "s"} · ${voters} voter${voters === 1 ? "" : "s"}`;
}

function renderControls() {
  const closed = state.session.isClosed;
  els.closeToggle.classList.toggle("is-closed", closed);
  els.closeToggle.disabled = state.session.options.length === 0;
  els.closeToggle.setAttribute("aria-label", closed ? "Reopen voting" : "Close voting");
  els.closeToggle.innerHTML = `<svg aria-hidden="true"><use href="#${closed ? "lock" : "lock-open"}"></use></svg>`;
  els.suggestionInput.disabled = closed;
  els.addSuggestion.disabled = closed;
  els.kindRestaurant.disabled = closed;
  els.kindCuisine.disabled = closed;
  els.statusPill.textContent = closed ? "Closed" : "Open";
  els.statusPill.classList.toggle("is-closed", closed);
}

function renderRecents() {
  const recents = loadRecents().filter(recent => {
    return !state.session.options.some(option => option.title.localeCompare(recent.title, undefined, { sensitivity: "accent" }) === 0);
  });

  els.recentWrap.hidden = recents.length === 0;
  els.recentList.replaceChildren(...recents.map(recent => {
    const button = document.createElement("button");
    button.className = "recent-chip";
    button.type = "button";
    button.innerHTML = `<svg aria-hidden="true"><use href="#${recent.kind === "restaurant" ? "fork" : "globe"}"></use></svg><span></span>`;
    button.querySelector("span").textContent = recent.title;
    button.addEventListener("click", () => addSuggestion(recent.title, recent.kind));
    return button;
  }));
}

function renderOptions() {
  const options = sortedOptions();
  const selected = new Set(state.session.approvalsByParticipant[state.participantId] || []);
  els.optionCount.textContent = String(options.length);
  els.emptyState.hidden = options.length > 0;

  els.optionsList.replaceChildren(...options.map(option => {
    const row = document.createElement("article");
    row.className = "option-card";

    const voteButton = document.createElement("button");
    voteButton.className = `vote-button${selected.has(option.id) ? " is-selected" : ""}`;
    voteButton.type = "button";
    voteButton.disabled = state.session.isClosed;
    voteButton.setAttribute("aria-label", `Vote for ${option.title}`);
    voteButton.innerHTML = selected.has(option.id)
      ? `<svg aria-hidden="true"><use href="#check"></use></svg>`
      : "";
    voteButton.addEventListener("click", () => toggleApproval(option.id));

    const details = document.createElement("div");
    details.innerHTML = `
      <p class="option-title"></p>
      <p class="option-kind"><svg aria-hidden="true"><use href="#${option.kind === "restaurant" ? "fork" : "globe"}"></use></svg><span>${option.kind === "restaurant" ? "Restaurant" : "Cuisine"}</span></p>
    `;
    details.querySelector(".option-title").textContent = option.title;

    const count = document.createElement("div");
    count.className = "vote-count";
    count.textContent = String(approvalCount(option.id));

    const deleteButton = document.createElement("button");
    deleteButton.className = "delete-button";
    deleteButton.type = "button";
    deleteButton.disabled = state.session.isClosed;
    deleteButton.setAttribute("aria-label", `Remove ${option.title}`);
    deleteButton.innerHTML = `<svg aria-hidden="true"><use href="#trash"></use></svg>`;
    deleteButton.addEventListener("click", () => deleteOption(option.id));

    row.append(voteButton, details, count, deleteButton);
    return row;
  }));
}

function renderResults() {
  const leaders = leadingOptions();
  const items = leaders.length ? leaders : sortedOptions().slice(0, 3);

  if (!items.length) {
    els.leaderBoard.innerHTML = `<div class="leader-item"><p class="leader-title">Open table</p><p class="leader-subtitle">0 approvals</p></div>`;
    return;
  }

  els.leaderBoard.replaceChildren(...items.map(option => {
    const item = document.createElement("div");
    item.className = "leader-item";
    const votes = approvalCount(option.id);
    item.innerHTML = `<p class="leader-title"></p><p class="leader-subtitle">${votes} approval${votes === 1 ? "" : "s"}</p>`;
    item.querySelector(".leader-title").textContent = option.title;
    return item;
  }));
}

function persistAndRender() {
  persist();
  updateUrl();
  render();
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.session));
}

function updateUrl() {
  const next = new URL(window.location.href);
  next.hash = `state=${encodeSession(state.session)}`;
  history.replaceState(null, "", next);
}

function encodeSession(session) {
  const json = JSON.stringify(session);
  const utf8 = new TextEncoder().encode(json);
  let binary = "";
  utf8.forEach(byte => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeSessionFromUrl() {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const encoded = params.get("state");
  if (!encoded) return null;

  try {
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(encoded.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

async function shareSession() {
  persist();
  const url = new URL(window.location.href);
  url.hash = `state=${encodeSession(state.session)}`;

  if (navigator.share) {
    try {
      await navigator.share({
        title: "Restaurant Wishlist",
        text: compactSummary(),
        url: url.toString()
      });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }

  await navigator.clipboard.writeText(url.toString());
  showToast("Link copied");
}

function rememberSuggestion(option) {
  const recents = loadRecents().filter(recent => {
    return recent.title.localeCompare(option.title, undefined, { sensitivity: "accent" }) !== 0;
  });
  recents.unshift({ title: option.title, kind: option.kind });
  localStorage.setItem(RECENTS_KEY, JSON.stringify(recents.slice(0, 12)));
}

function loadRecents() {
  try {
    const recents = JSON.parse(localStorage.getItem(RECENTS_KEY));
    return Array.isArray(recents) ? recents : [];
  } catch {
    return [];
  }
}

function showToast(message) {
  clearTimeout(state.toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add("is-visible");
  state.toastTimer = setTimeout(() => {
    els.toast.classList.remove("is-visible");
  }, 1800);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("./service-worker.js").catch(() => {});
}
