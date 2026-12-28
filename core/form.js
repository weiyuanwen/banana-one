(() => {
  // Form feedback shared by the dashboards: a toast, red marks on empty or wrong inputs, and show/hide for secrets.
  // Styles are in modules/messenger-crm/dashboard/dashboard.css.
  const { t } = BananaI18n;
  let box;
  let timer;

  // One toast at a time; the page's own status box keeps the message after the toast has gone.
  function toast(message, kind) {
    box?.remove();
    clearTimeout(timer);
    if (!message) return;
    box = document.createElement("div");
    box.className = "toast " + kind;
    box.setAttribute("role", kind === "error" ? "alert" : "status");
    const close = Object.assign(document.createElement("button"), { type: "button", textContent: "×" });
    close.setAttribute("aria-label", t("form.close"));
    close.addEventListener("click", () => toast(""));
    box.append(Object.assign(document.createElement("span"), { textContent: message }), close);
    document.body.append(box);
    timer = setTimeout(() => toast(""), kind === "error" ? 8000 : 4000);
  }

  // Red until the user changes it.
  function markInvalid(input) {
    input.setAttribute("aria-invalid", "true");
    input.addEventListener("input", () => input.removeAttribute("aria-invalid"), { once: true });
  }

  // Marks the empty inputs, goes to the first one, and returns the message naming them ("" when all are filled).
  function missing(inputs) {
    const empty = inputs.filter((input) => !input.value.trim());
    if (!empty.length) return "";
    empty.forEach(markInvalid);
    const details = empty[0].closest("details");
    if (details) details.open = true;
    empty[0].focus();
    return t("form.missing", { fields: empty.map((input) => input.closest(".field").querySelector("[data-i18n]").textContent).join(", ") });
  }

  for (const input of document.querySelectorAll("input[type=password]")) {
    const wrap = Object.assign(document.createElement("span"), { className: "secret" });
    const eye = Object.assign(document.createElement("button"), { type: "button", className: "secret-toggle" });
    eye.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 20 20 4"/></svg>';
    eye.dataset.i18nAriaLabel = eye.dataset.i18nTitle = "form.showSecret";
    eye.setAttribute("aria-pressed", "false");
    eye.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      eye.setAttribute("aria-pressed", String(show));
    });
    input.replaceWith(wrap);
    wrap.append(input, eye);
  }

  globalThis.BananaForm = { toast, markInvalid, missing };
})();
