(() => {
  const publicPath = /^(\/$|\/(produk|solusi|industri|tentang|sumber-daya)\/?$|\/(geraina|dapuros)(\/(pricing|login|register|activate))?\/?$)/;
  if (!publicPath.test(location.pathname)) return;

  const surface = location.pathname === "/geraina" || location.pathname.startsWith("/geraina/")
    ? "geraina"
    : location.pathname === "/dapuros" || location.pathname.startsWith("/dapuros/")
      ? "dapuros"
      : "dagangos";
  const surfaces = {
    dagangos: {
      name: "DagangOS",
      subtitle: "Dukungan ekosistem",
      icon: "/assets/brand/dagangos-icon.png",
      launcher: "Tanya DagangOS",
      greeting: "Apa yang bisa saya bantu hari ini?",
      placeholder: "Tanyakan produk atau solusi DagangOS...",
    },
    geraina: {
      name: "Geraina POS",
      subtitle: "Dukungan retail",
      icon: "/assets/brand/geraina-icon.png",
      launcher: "Tanya Geraina",
      greeting: "Apa yang bisa saya bantu tentang Geraina POS hari ini?",
      placeholder: "Tanyakan fitur atau paket Geraina POS...",
    },
    dapuros: {
      name: "DapurOS",
      subtitle: "Dukungan restoran",
      icon: "/assets/brand/dapuros-icon.png",
      launcher: "Tanya DapurOS",
      greeting: "Apa yang bisa saya bantu tentang DapurOS hari ini?",
      placeholder: "Tanyakan fitur atau paket DapurOS...",
    },
  };
  const config = surfaces[surface];
  // The form key is public by design. The browser posts directly so the CRM rate limit sees each visitor.
  const leadUrl = "https://crm.dagangos.com/api/v1/public/forms/crmf_QCCo54FgMuoMjCPXp4Ozx7IeOIbEhUKE";
  const helpUrl = `https://dagangos.com/${surface === 'dagangos' ? 'kontak' : `${surface}#kontak`}`;
  const unavailableMessage = `Asisten otomatis sedang tidak tersedia. Silakan coba lagi atau hubungi tim melalui ${helpUrl}`;
  const internalDiagnostic = /provider\s+(?:authentication|authorization|request|connection)\s+(?:failed|error)|nous\s+(?:portal|research)|hermes\s+(?:model|auth|login|gateway)|(?:no|missing|invalid|expired|revoked).{0,45}(?:access[ _-]?token|refresh[ _-]?token|api[ _-]?key|credentials?)|(?:access[ _-]?token|refresh[ _-]?token|api[ _-]?key|credentials?).{0,45}(?:not found|missing|invalid|expired|revoked|required)|(?:authentication|authorization)\s+(?:failed|error)|re-authenticat(?:e|ion)|traceback \(most recent call last\)|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|HTTPError|AuthenticationError|RateLimitError|sk-[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._-]{20,}/i;

  const host = document.createElement("aside");
  host.className = `dagangos-support dagangos-support--${surface}`;
  host.setAttribute("aria-label", `Dukungan ${config.name}`);
  host.innerHTML = `
    <section class="dagangos-support__panel" aria-label="${config.name} support chat" hidden>
      <header class="dagangos-support__head">
        <div class="dagangos-support__identity">
          <img src="${config.icon}" alt="">
          <div><b>${config.name} Support</b><small>${config.subtitle}</small></div>
        </div>
        <button class="dagangos-support__close" type="button" aria-label="Tutup support chat">&times;</button>
      </header>
      <div class="dagangos-support__messages" aria-live="polite"></div>
      <div class="dagangos-support__footer">
      <button class="dagangos-support__contact" type="button" aria-expanded="false">Minta dihubungi tim</button>
      <form class="dagangos-support__lead" hidden>
        <label>Nama<input name="name" required maxlength="100" autocomplete="name"></label>
        <label>Nomor WhatsApp<input name="phone" type="tel" required maxlength="30" autocomplete="tel" placeholder="08xx atau +62xx"></label>
        <label>Jenis usaha<select name="segment" required>
          <option value="">Pilih jenis usaha</option>
          <option value="retail"${surface === "geraina" ? " selected" : ""}>Toko / retail</option>
          <option value="fnb"${surface === "dapuros" ? " selected" : ""}>Restoran, kafe, F&amp;B</option>
          <option value="other">Lainnya</option>
        </select></label>
        <label>Kebutuhan (opsional)<input name="note" maxlength="1000"></label>
        <input class="dagangos-support__trap" name="website_url" tabindex="-1" autocomplete="off" aria-hidden="true">
        <label class="dagangos-support__consent"><input name="consent" type="checkbox" required><span>Saya setuju DagangOS menghubungi saya lewat WhatsApp tentang permintaan ini dan penawaran produk. Balas STOP untuk berhenti. <a href="/kebijakan-privasi">Kebijakan Privasi</a></span></label>
        <button type="submit">Kirim</button>
      </form>
      <form class="dagangos-support__form">
        <label for="dagangos-support-message" hidden>Tulis pertanyaan</label>
        <textarea id="dagangos-support-message" rows="1" maxlength="2000" placeholder="${config.placeholder}"></textarea>
        <button class="dagangos-support__send" type="submit" aria-label="Kirim pesan">&uarr;</button>
      </form>
      </div>
    </section>
    <button class="dagangos-support__launcher" type="button" aria-expanded="false" aria-label="Buka support chat ${config.name}">
      <img src="${config.icon}" alt="">
      <span>${config.launcher}</span><i>Online</i>
    </button>`;

  document.body.appendChild(host);

  const panel = host.querySelector(".dagangos-support__panel");
  const launcher = host.querySelector(".dagangos-support__launcher");
  const close = host.querySelector(".dagangos-support__close");
  const form = host.querySelector(".dagangos-support__form");
  const input = host.querySelector("textarea");
  const contact = host.querySelector(".dagangos-support__contact");
  const leadForm = host.querySelector(".dagangos-support__lead");
  const send = host.querySelector(".dagangos-support__send");
  const messages = host.querySelector(".dagangos-support__messages");
  const history = [];
  const storageKey = `dagangos_support_conversation_${surface}`;
  const conversationId = sessionStorage.getItem(storageKey)
    || (crypto.randomUUID ? crypto.randomUUID() : `visitor-${Date.now()}`);
  sessionStorage.setItem(storageKey, conversationId);

  const addMessage = (author, text, status = false) => {
    const message = document.createElement("p");
    message.className = `dagangos-support__message dagangos-support__message--${author}${status ? " dagangos-support__message--status" : ""}`;
    const parts = String(text).split(/(https:\/\/dagangos\.com\/[^\s]*)/g);
    parts.forEach((part) => {
      if (/^https:\/\/dagangos\.com\//.test(part)) {
        const link = document.createElement("a");
        link.href = part;
        link.textContent = part.replace("https://dagangos.com", "dagangos.com");
        link.target = "_self";
        message.appendChild(link);
      } else {
        message.appendChild(document.createTextNode(part));
      }
    });
    messages.appendChild(message);
    messages.scrollTop = messages.scrollHeight;
    return message;
  };

  addMessage("assistant", config.greeting);

  const setOpen = (open) => {
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", String(open));
    launcher.setAttribute("aria-label", open ? "Tutup support chat" : `Buka support chat ${config.name}`);
    if (open) window.setTimeout(() => input.focus(), 40);
  };

  launcher.addEventListener("click", () => setOpen(panel.hidden));
  close.addEventListener("click", () => setOpen(false));
  window.addEventListener("dagangos:open-support-chat", () => setOpen(true));
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) setOpen(false);
  });

  const showLeadForm = (show) => {
    leadForm.hidden = !show;
    form.hidden = show;
    contact.textContent = show ? "Kembali ke chat" : "Minta dihubungi tim";
    contact.setAttribute("aria-expanded", String(show));
    (show ? leadForm.querySelector("input") : input).focus();
  };

  contact.addEventListener("click", () => showLeadForm(leadForm.hidden));

  leadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = leadForm.querySelector("button");
    if (button.disabled) return;
    button.disabled = true;
    const fields = Object.fromEntries(new FormData(leadForm));
    try {
      const response = await fetch(leadUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: fields.name.trim(),
          phone: fields.phone.trim(),
          segment: fields.segment,
          message: `[Chat website, ${config.name}] ${fields.note.trim()}`.trim(),
          consent: fields.consent === "on",
          website_url: fields.website_url,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        const reason = response.status === 422
          ? "Data belum dapat diterima. Periksa nomor WhatsApp Anda."
          : response.status === 429 ? "Terlalu banyak permintaan. Coba lagi sebentar." : unavailableMessage;
        addMessage("assistant", reason, true);
        return;
      }
      leadForm.reset();
      showLeadForm(false);
      addMessage("assistant", "Terima kasih. Tim kami akan menghubungi Anda lewat WhatsApp.");
    } catch (error) {
      addMessage("assistant", unavailableMessage, true);
    } finally {
      button.disabled = false;
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || send.disabled) return;

    addMessage("visitor", message);
    history.push({ role: "user", content: message });
    input.value = "";
    send.disabled = true;
    const pending = addMessage("assistant", "Menyiapkan jawaban...", true);

    try {
      const response = await fetch("/api/support-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          conversationId,
          messages: history.slice(-8),
          surface,
          page: location.pathname,
        }),
        signal: AbortSignal.timeout(40_000),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.error || payload.success === false || payload.available === false || typeof payload.reply !== 'string' || !payload.reply.trim() || /^\s*(?:⚠\uFE0F?|❌)\s*/.test(payload.reply) || internalDiagnostic.test(payload.reply)) {
        pending.remove();
        addMessage("assistant", response.status === 429 ? "Pesan terlalu cepat. Silakan tunggu sebentar lalu coba lagi." : unavailableMessage, true);
        return;
      }
      pending.remove();
      const reply = payload.reply;
      addMessage("assistant", reply);
      history.push({ role: "assistant", content: reply });
    } catch (error) {
      pending.remove();
      addMessage("assistant", unavailableMessage, true);
    } finally {
      send.disabled = false;
      input.focus();
    }
  });
})();
