(function () {
  "use strict";

  // ── Feature flags ─────────────────────────────────────────────────────────────────────────────
  // What is switched on is decided by the server (functions/research/features.js, GET /api/features). Until it answers,
  // or if it never does, the page uses the defaults in feature-defaults.js. A feature that is off is REMOVED from the
  // page, not just hidden, and its analytics are not sent.
  // Where the backend is, and which copy of the site this is: config.js (a plain file the deploy can replace). The committed one points at the real
  // site. The test site's deploy writes its own, so a test copy never talks to the live backend or its counters.
  var CONFIG = window.SS_CONFIG || {};
  var API_BASE = String(CONFIG.api || "https://ep6az35owvnis2c6n6wcl7axyy0elrlh.lambda-url.eu-west-2.on.aws").replace(/\/+$/, "");
  var IS_TEST_SITE = !!CONFIG.env && CONFIG.env !== "prod";

  // ── Where this visit came from (owner, 2026-12-10: so a visitor from an ad can be told from anyone else) ──────────────────────
  // The utm_ tags on the link the visitor followed (source, medium, campaign and term: the keyword an advert matched), and the NAME of the site that linked to us (the host only: never the page, path or query).
  // Kept in memory for this page view only: nothing is stored in the browser, no cookie. Sent with each analytics event and with each question (the
  // server cleans them again before logging; they only count while platform.analytics is on).
  var SOURCE = (function () {
    function clean(v, max) {
      v = String(v || "").trim().toLowerCase().replace(/\s+/g, "-");
      return v && v.length <= max && /^[a-z0-9._-]+$/.test(v) ? v : "";
    }
    function cleanTerm(v, max) { return clean(String(v || "").replace(/[\u0027\u2018\u2019`]/g, ""), max); }      // a keyword like "is my child's school good": apostrophes out, nothing else relaxed
    var out = {};
    try {
      var q = new URLSearchParams(window.location.search);
      var s = clean(q.get("utm_source"), 40), m = clean(q.get("utm_medium"), 40), c = clean(q.get("utm_campaign"), 60);
      if (s) out.source = s;
      if (m) out.medium = m;
      if (c) out.campaign = c;
      var term = cleanTerm(q.get("utm_term"), 80);
      if (term) out.term = term;
      if (document.referrer) {
        var host = new URL(document.referrer).hostname.replace(/^www\./, "");
        var own = window.location.hostname.replace(/^www\./, "");
        if (host && host !== own) { var r = clean(host, 60); if (r) out.ref = r; }
      }
    } catch (_e) { /* an odd address or an old browser: no source, nothing else changes */ }
    return Object.keys(out).length ? out : null;
  })();
  var features = Object.assign({}, window.SS_FEATURE_DEFAULTS || {});
  function isOn(id) { return features[id] === true; }
  // A test copy says so at the very top of every page, so it can never be mistaken for the real one.
  if (IS_TEST_SITE) {
    var banner = document.createElement("div");
    banner.className = "env-banner";
    banner.setAttribute("role", "status");
    banner.textContent = "TEST SITE: not the real School Scanner. Answers here use test settings and may be unfinished.";
    document.body.insertBefore(banner, document.body.firstChild);
  }
  function featureForEvent(name) {
    if (name === "feedback_submit") return "platform.feedback_form";
    if (name === "section_feedback") return "platform.section_feedback";
    return "platform.analytics";
  }

  const form = document.getElementById("question-form");
  const branchInput = document.getElementById("branch-input");
  const branchGrid = document.getElementById("branch-grid");
  const branchHint = document.getElementById("branch-hint");
  const branchFields = document.getElementById("branch-fields");
  const submitButton = document.getElementById("submit-button");
  const formStatus = document.getElementById("form-status");
  const resultCard = document.getElementById("result-card");
  const resultTitle = document.getElementById("result-title");
  const resultSummary = document.getElementById("result-summary");
  const scorecardEl = document.getElementById("scorecard");
  const sectionsToolbar = document.getElementById("sections-toolbar");
  const toggleAllBtn = document.getElementById("toggle-all-btn");
  const answerSections = document.getElementById("answer-sections");
  const premiumPoints = document.getElementById("premium-points");
  const gateNote = document.getElementById("gate-note");
  const premiumPanel = document.getElementById("premium-panel");
  const unlockBtn = document.getElementById("unlock-btn");
  const unlockProgress = document.getElementById("unlock-progress");
  const priceOptions = document.getElementById("price-options");
  const unlockText = document.getElementById("unlock-text");
  const unlockCancel = document.getElementById("unlock-cancel");
  const verdictBlock = document.getElementById("verdict-block");
  const verdictHeadline = document.getElementById("verdict-headline");
  const verdictReason = document.getElementById("verdict-reason");
  const verdictMatters = document.getElementById("verdict-matters");
  const summaryLabel = document.getElementById("summary-label");

  // ── Section collapse/expand ───────────────────────────────────────────

  var allExpanded = true;

  function updateToggleButton() {
    toggleAllBtn.textContent = allExpanded ? "Collapse all" : "Expand all";
  }

  function syncExpanded(article) {
    var btn = article.querySelector(".section-toggle");
    if (btn) btn.setAttribute("aria-expanded", article.classList.contains("collapsed") ? "false" : "true");
  }

  function groupsOf() { return answerSections.querySelectorAll(".answer-group"); }

  function setGroupOpen(group, open) {
    group.classList.toggle("collapsed", !open);
    var btn = group.querySelector(".group-toggle");
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) scheduleTableCues();
  }

  // With grouped sections the toolbar button opens or closes the GROUPS; with a flat list (an error, a short answer) it acts on the sections.
  function setAllSections(collapsed) {
    var groups = groupsOf();
    if (groups.length) {
      groups.forEach(function (g) { setGroupOpen(g, !collapsed); });
      return;
    }
    var articles = answerSections.querySelectorAll(".answer-section");
    articles.forEach(function (a) {
      if (collapsed) a.classList.add("collapsed");
      else a.classList.remove("collapsed");
      syncExpanded(a);
    });
    scheduleTableCues();
  }

  // On a phone the full report is very long: the sections start closed (the verdict, evidence and short version above them are what is read first).
  function startsCollapsed() {
    return typeof window.matchMedia === "function" && window.matchMedia("(max-width: 700px)").matches;
  }

  toggleAllBtn.addEventListener("click", function () {
    allExpanded = !allExpanded;
    setAllSections(!allExpanded);
    updateToggleButton();
  });

  // Delegated click on section headings to toggle individual sections
  function toggleSection(row) {
    var article = row.closest(".answer-section");
    if (!article) return;
    article.classList.toggle("collapsed");
    syncExpanded(article);
    scheduleTableCues();

    syncToggleAll();
  }

  // "Collapse all" while everything is open, "Expand all" as soon as anything is closed (groups, or sections in a flat list)
  function syncToggleAll() {
    var groups = groupsOf();
    var anyClosed = groups.length ? answerSections.querySelector(".answer-group.collapsed") : answerSections.querySelector(".answer-section.collapsed");
    allExpanded = !anyClosed;
    updateToggleButton();
  }
  answerSections.addEventListener("click", function (e) {
    var gbtn = e.target.closest(".group-toggle");
    if (gbtn) {
      var group = gbtn.closest(".answer-group");
      setGroupOpen(group, group.classList.contains("collapsed"));
      syncToggleAll();
      return;
    }
    var row = e.target.closest(".answer-section-heading-row");
    if (row && !e.target.closest(".section-feedback-mini")) toggleSection(row);
  });

  function setStatus(message) {
    formStatus.textContent = message;
  }

  // ── The waiting state: how long it takes, that something is happening, and a way out ──────────────────────────────
  var waitPanel = document.getElementById("wait-panel");
  var waitText = document.getElementById("wait-text");
  var cancelButton = document.getElementById("cancel-button");
  var waitTimer = null;
  var requestController = null;
  // measured answer times (2026-12): one school about 35 s, a comparison about 40 s, an area about 25 s
  var EXPECTED = { prompt_branch_1: "about 35 seconds", prompt_branch_2: "about 40 seconds", prompt_branch_3: "about 25 seconds", prompt_branch_4: "about 30 seconds" };
  // With the paywall on, branches 1 and 2 first return the free answer (government data and a short summary, no web research): much quicker
  var FREE_EXPECTED = { prompt_branch_1: "about 15 seconds", prompt_branch_2: "about 15 seconds" };
  // Unlocking runs the research: measured on the test site 2026-12-10, a school about 30 s
  var UNLOCK_EXPECTED = { prompt_branch_1: "about 30 seconds", prompt_branch_2: "about 35 seconds" };

  // The waiting box: the one at the top of the page while a question is answered, or (opts.unlock) the one inside the paywall panel while the
  // full report is researched, so the reader sees a running timer right where they clicked.
  function startWait(branch, opts) {
    var t0 = Date.now();
    var unlock = !!(opts && opts.unlock);
    var expect = (unlock && UNLOCK_EXPECTED[branch]) || (opts && opts.free && FREE_EXPECTED[branch]) || EXPECTED[branch] || "about 30 seconds";
    var text = unlock ? unlockText : waitText;
    var verb = unlock ? "Researching your full report" : "Researching your answer";
    function tick() {
      var s = Math.round((Date.now() - t0) / 1000);
      text.textContent = verb + ": " + s + " s. This usually takes " + expect + ". Please keep this page open.";
    }
    tick();
    (unlock ? unlockProgress : waitPanel).hidden = false;
    clearInterval(waitTimer);
    waitTimer = setInterval(tick, 1000);
  }

  function stopWait() {
    clearInterval(waitTimer);
    waitTimer = null;
    waitPanel.hidden = true;
    unlockProgress.hidden = true;
  }

  cancelButton.addEventListener("click", function () {
    if (requestController) requestController.abort();
  });
  unlockCancel.addEventListener("click", function () {
    if (requestController) requestController.abort();
  });

  // Fire-and-forget analytics event. Silently swallows all errors.
  // Sends to the local server (relative path) in dev, or to the Lambda
  // Function URL in production, since CloudFront only routes /api/research.
  function trackEvent(name, props) {
    featuresReady.then(function () {
      if (!isOn(featureForEvent(name))) return;
      sendEvent(name, props);
    });
  }

  function sendEvent(name, props) {
    try {
      var payload = Object.assign({ event: name }, props || {});
      if (SOURCE) payload.src = SOURCE;
      var body = JSON.stringify(payload);
      var blob = new Blob([body], { type: "application/json" });

      // On localhost, the PowerShell server handles /api/analytics/click.
      // On CloudFront, only /api/research is routed to Lambda — analytics
      // paths 404 from S3. Fall back to the raw Lambda URL so feedback
      // events actually land in CloudWatch.
      var isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
      var analyticsUrl = isLocal
        ? "/api/analytics/click"
        : API_BASE + "/api/analytics/click";

      // Always use fetch for cross-origin analytics. sendBeacon with
      // Blob+JSON triggers a CORS preflight that sends credentials,
      // and the Lambda doesn't return Access-Control-Allow-Credentials.
      // Localhost: use sendBeacon (same-origin, no CORS preflight).
      if (isLocal) {
        try {
          if (navigator.sendBeacon) { navigator.sendBeacon(analyticsUrl, blob); }
          else {
            fetch(analyticsUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: body, keepalive: true }).catch(function () {});
          }
        } catch (_e) {}
      } else {
        fetch(analyticsUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body,
          keepalive: true,
          credentials: "omit"
        }).catch(function () {});
      }
    } catch (_e) {}
  }

  // Asks the server what is on (3 s at most), then removes whatever is off. Never rejects: a failure means "use the defaults".
  var featuresReady = (function () {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 3000) : null;
    return fetch(API_BASE + "/api/features", { cache: "no-store", credentials: "omit", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) { if (data && data.features) features = Object.assign({}, features, data.features); })
      .catch(function () {})
      .then(function () { if (timer) clearTimeout(timer); applyFeatures(); });
  })();

  // ── The question widget: each branch asks for what it needs ─────────────────────────────────────
  // The server still receives ONE question text: compose() turns the fields into a sentence the backend already understands
  // (checked against the live service for all three research branches).
  function tidy(text) { return String(text || "").trim().replace(/\s+/g, " "); }
  function bare(text) { return tidy(text).replace(/[.?!\s]+$/, ""); }
  function mattersSentence(v) {
    var m = tidy(v["f-matters"]);
    if (!m) return "";
    return " What matters to me: " + (/[.?!]$/.test(m) ? m : m + ".");
  }
  var MATTERS = { id: "f-matters", label: "What matters to you?", optional: true, multiline: true, rows: 3, max: 300 };
  var BRANCH_FORMS = {
    prompt_branch_1: {
      hint: "For questions like \"Is this school actually good?\"",
      fields: [
        { id: "f-a", label: "School", placeholder: "e.g. Bexley Grammar School", max: 100, missing: "Please enter the name of the school." },
        Object.assign({ placeholder: "e.g. my daughter is creative, sporty and finds exam pressure hard" }, MATTERS)
      ],
      schools: function (v) { return [bare(v["f-a"])]; },
      compose: function (v) { return "Tell me about " + bare(v["f-a"]) + "." + mattersSentence(v); }
    },
    prompt_branch_2: {
      hint: "For \"School A or School B?\" decisions.",
      fields: [
        { id: "f-a", label: "First school", placeholder: "e.g. Caterham School", max: 100, missing: "Please enter the first school." },
        { id: "f-b", label: "Second school", placeholder: "e.g. University College School", max: 100, missing: "Please enter the second school." },
        Object.assign({ placeholder: "e.g. music, small classes, a short commute" }, MATTERS)
      ],
      schools: function (v) { return [bare(v["f-a"]), bare(v["f-b"])]; },
      compose: function (v) { return "Compare " + bare(v["f-a"]) + " and " + bare(v["f-b"]) + "." + mattersSentence(v); }
    },
    prompt_branch_3: {
      hint: "For postcode or area-led family moves.",
      fields: [
        { id: "f-area", label: "Postcode or area", placeholder: "e.g. SE16 2TU", max: 60, missing: "Please enter a postcode or an area." },
        Object.assign({ placeholder: "e.g. a primary now and a secondary in six years" }, MATTERS)
      ],
      compose: function (v) { return "What are the schools like near " + bare(v["f-area"]) + "?" + mattersSentence(v); }
    },
    prompt_branch_4: {
      hint: "For reserve lists, Plan B schools, and admissions uncertainty.",
      fields: [
        { id: "question", label: "Your situation", placeholder: "e.g. We live in SE16 and our daughter is in Year 6. What are realistic secondary options and backups?", multiline: true, rows: 4, max: 600, missing: "Please describe your situation before generating the answer." }
      ],
      compose: function (v) { return tidy(v["question"]); }
    }
  };
  var fieldValues = {};   // what the person typed, kept by field id so switching tabs does not lose it (the first school carries from Evaluate to Compare)

  function renderFields(branch) {
    var cfg = BRANCH_FORMS[branch];
    branchFields.replaceChildren();
    if (!cfg) return;
    branchHint.textContent = cfg.hint;
    cfg.fields.forEach(function (f) {
      var group = document.createElement("div");
      group.className = "field-group";
      var label = document.createElement("label");
      label.setAttribute("for", f.id);
      label.textContent = f.label;
      if (f.optional) { var opt = document.createElement("span"); opt.textContent = " (optional)"; label.appendChild(opt); }
      var input = document.createElement(f.multiline ? "textarea" : "input");
      input.id = f.id;
      input.name = f.id;
      if (f.multiline) input.rows = f.rows || 3; else input.type = "text";
      input.maxLength = f.max;
      input.placeholder = f.placeholder || "";
      if (!f.optional) input.required = true;
      input.value = fieldValues[f.id] || "";
      input.addEventListener("input", function () { fieldValues[f.id] = input.value; });
      group.appendChild(label);
      group.appendChild(input);
      branchFields.appendChild(group);
    });
  }

  function applyFeatures() {
    var cards = branchGrid.querySelectorAll("[data-branch]");
    cards.forEach(function (card) {
      var n = (card.getAttribute("data-branch") || "").replace("prompt_branch_", "");
      if (!isOn("branch." + n)) card.remove();
    });
    var left = branchGrid.querySelectorAll("[data-branch]");
    if (!left.length) {
      branchGrid.textContent = "No question paths are available right now. Please try again later.";
      form.remove();            // removed, not hidden: the stylesheet overrides [hidden] on this panel
      branchHint.remove();
    } else if (!branchGrid.querySelector('[data-branch="' + branchInput.value + '"]')) {
      selectBranch(left[0].getAttribute("data-branch"));
    }
    if (!isOn("platform.feedback_form")) { var fp = document.getElementById("feedback-panel"); if (fp) fp.remove(); }
    if (!isOn("platform.paywall")) { premiumPanel.remove(); }
    if (!isOn("platform.verdict_block")) { verdictBlock.remove(); summaryLabel.remove(); }
  }

  // The verdict block: a headline and one reason, the colour bar from the server (never the model's choice), then the scorecard chips
  // directly under it and the old summary as "the short version". Without a verdict the header is the plain one: title, summary, chips.
  var VERDICT_TONES = ["good", "mixed", "caution", "neutral"];
  function renderVerdict(v) {
    var show = !!(v && v.headline && verdictBlock.isConnected);
    if (verdictBlock.isConnected) verdictBlock.hidden = !show;
    if (summaryLabel.isConnected) summaryLabel.hidden = !show;
    if (!show) {
      resultSummary.after(scorecardEl);                       // the plain order: summary, then chips
      return;
    }
    VERDICT_TONES.forEach(function (t) { verdictBlock.classList.remove("verdict-block--" + t); });
    verdictBlock.classList.add("verdict-block--" + (VERDICT_TONES.indexOf(v.tone) >= 0 ? v.tone : "neutral"));
    verdictHeadline.textContent = v.headline;
    verdictReason.textContent = v.reason || "";
    verdictReason.hidden = !v.reason;
    verdictMatters.textContent = v.matters ? "For you: " + v.matters : "";
    verdictMatters.hidden = !v.matters;
    verdictBlock.after(scorecardEl);                          // chips directly under the verdict
  }

  function selectBranch(branch) {
    branchInput.value = branch;
    renderFields(branch);
    const cards = branchGrid.querySelectorAll("[data-branch]");
    cards.forEach(function (card) {
      const selected = card.getAttribute("data-branch") === branch;
      card.classList.toggle("is-selected", selected);
      card.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    trackEvent("branch_selected", { branch: branch });
  }

  function renderList(target, items) {
    target.replaceChildren();
    (items || []).forEach(function (item) {
      const li = document.createElement("li");
      li.textContent = item;
      target.appendChild(li);
    });
  }

  var RATING_LABELS = { strong: "Strong", good: "Good", mixed: "Mixed", weak: "Weak", unknown: "?" };

  // "What is this?" taps (glossary.js): a small button next to a term that opens a plain-English explanation written by hand, never by the model.
  var glossarySeq = 0;
  function glossaryTap(parent, buttonText, ariaLabel, buildPanel) {
    var id = "gl-" + (++glossarySeq);
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "what-is";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", id);
    if (ariaLabel) btn.setAttribute("aria-label", ariaLabel);
    btn.textContent = buttonText;
    var panel = document.createElement("span");
    panel.className = "what-is-text";
    panel.id = id;
    panel.hidden = true;
    buildPanel(panel);
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      var open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    parent.appendChild(document.createTextNode(" "));
    parent.appendChild(btn);
    parent.appendChild(panel);
  }
  // `label` is the text that carries the term; `seen` stops the same term being offered twice in one scorecard or table
  function addGlossary(el, label, inTable, seen) {
    var G = window.SS_GLOSSARY;
    if (!G) return;
    var t = G.find(label, inTable, seen);
    if (!t) return;
    glossaryTap(el, "What is this?", "What is " + t.name + "?", function (panel) { panel.textContent = t.text; });
  }
  // The area table's "How the bands work" paragraph and its bullet list (written by code, not the model) go behind a tap: owner feedback, 2026-12-08,
  // "Too much meaningless text". The words are unchanged; they are moved into the tap's panel, so nothing is lost for a reader who wants them.
  function foldBandsKey(container) {
    var kids = Array.prototype.slice.call(container.children);
    for (var i = 0; i < kids.length; i++) {
      if (kids[i].tagName !== "P" || !/^\s*How the bands work/.test(kids[i].textContent || "")) continue;
      var moved = [kids[i]];
      if (kids[i + 1] && kids[i + 1].tagName === "UL") moved.push(kids[i + 1]);
      var holder = document.createElement("div");
      holder.className = "bands-key";
      container.insertBefore(holder, kids[i]);
      glossaryTap(holder, "How the bands work", "How the bands work: Strong, Good, Mixed and Weak", function (panel) {
        moved.forEach(function (node) { panel.appendChild(node); });
      });
      return;
    }
  }
  function addRatingKey(container) {
    var G = window.SS_GLOSSARY;
    if (!G) return;
    var key = document.createElement("div");
    key.className = "scorecard-key";
    glossaryTap(key, "What do these ratings mean?", null, function (panel) {
      G.ratingKey.forEach(function (pair) {
        var line = document.createElement("span");
        line.className = "what-is-line";
        var b = document.createElement("strong");
        b.textContent = pair[0];
        line.appendChild(b);
        line.appendChild(document.createTextNode(": " + pair[1]));
        panel.appendChild(line);
      });
    });
    container.appendChild(key);
  }

  function renderScorecard(items) {
    scorecardEl.replaceChildren();
    if (!items || items.length === 0) {
      scorecardEl.hidden = true;
      return;
    }
    var seenTerms = {};
    items.forEach(function (item) {
      var row = document.createElement("div");
      row.className = "scorecard-row";

      var dim = document.createElement("span");
      dim.className = "scorecard-dimension";
      dim.textContent = item.dimension || "";

      var badge = document.createElement("span");
      var rating = (item.rating || "unknown").toLowerCase();
      badge.className = "scorecard-badge rating-" + rating;
      badge.textContent = RATING_LABELS[rating] || rating;

      var note = document.createElement("span");
      note.className = "scorecard-note";
      appendTextWithLinks(note, item.note || "");
      addGlossary(note, (item.dimension || "") + " " + (item.note || ""), false, seenTerms);

      row.appendChild(dim);
      row.appendChild(badge);
      row.appendChild(note);
      scorecardEl.appendChild(row);
    });
    addRatingKey(scorecardEl);
    scorecardEl.hidden = false;
  }

  // Appends text to an element, turning markdown citations into real <a> elements
  // and **bold** spans into <strong> elements.
  // Handles:
  //   **bold**         – bold text
  //   ([label](url))   – wrapped in outer parens
  //   [label](url)     – plain markdown link
  //   [label]<url>     – angle-bracket URL variant
  // All other text is inserted as safe text nodes.
  function appendTextWithLinks(el, text) {
    // G1:   **bold**
    // G2+3: ([label](url))  — parenthesised citation variant
    // G4+5: [label](url) or [label] (url) — standard markdown link; \s* tolerates a space
    // G6+7: [label]<url>   — angle-bracket URL variant
    // G8:   [label]        — orphaned label with no URL; rendered as plain text (brackets stripped)
    // G9:   bare https?:// URL
    var pattern = /\*\*([^*]+)\*\*|\(\[([^\]]+)\]\s*\(([^)]+)\)\)|\[([^\]]+)\]\s*\(([^)\s][^)]*)\)|\[([^\]]+)\]\s*<([^>]+)>|\[([^\]]+)\](?!\s*[(<])|(https?:\/\/[^\s<>"'\]]+)/g;
    var lastIndex = 0;
    var match;

    while ((match = pattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        el.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }

      if (match[1] !== undefined) {
        // **bold**
        var strong = document.createElement("strong");
        strong.textContent = match[1];
        el.appendChild(strong);
      } else if (match[8] !== undefined) {
        // Orphaned [label] — drop the brackets, show label as plain text
        el.appendChild(document.createTextNode(match[8]));
      } else if (match[9] !== undefined) {
        // Bare URL — make it a link using the URL as both href and label
        var bareUrl = match[9].replace(/[.,;:!?]+$/, ""); // trim trailing punctuation
        var a = document.createElement("a");
        a.href = bareUrl;
        a.textContent = bareUrl;
        a.rel = "noopener noreferrer";
        a.target = "_blank";
        el.appendChild(a);
      } else {
        var label = match[2] || match[4] || match[6];
        var rawUrl = match[3] || match[5] || match[7];

        if (/^https?:\/\//i.test(rawUrl)) {
          var cleanUrl = rawUrl.trim();
          try {
            var u = new URL(cleanUrl);
            u.searchParams.delete("utm_source");
            cleanUrl = u.toString();
          } catch (_e) {}

          var a = document.createElement("a");
          a.href = cleanUrl;
          a.textContent = label;
          a.rel = "noopener noreferrer";
          a.target = "_blank";
          el.appendChild(a);
        } else {
          el.appendChild(document.createTextNode(label));
        }
      }

      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < text.length) {
      el.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  function isTableSeparator(line) {
    return /^\|[\s|:-]+\|$/.test(line);
  }

  function parseTableRow(line) {
    return line.replace(/^\||\|$/g, "").split("|").map(function (c) { return c.trim(); });
  }

  // "Strong (reading, writing & maths 89%)" -> a coloured "Strong" chip followed by the detail. Ofsted's own words
  // (Outstanding, Requires improvement, Inadequate) take the colour of the band they map to.
  var BAND_WORDS = { strong: "strong", outstanding: "strong", exceptional: "strong", good: "good", mixed: "mixed", "requires improvement": "mixed", weak: "weak", inadequate: "weak" };
  function appendBandChip(td, cell) {
    if (/out of date/i.test(cell)) return false;      // a stale grade is shown plainly, never as a live colour
    var m = /^(strong|outstanding|exceptional|good|mixed|requires improvement|weak|inadequate)\b/i.exec(String(cell).trim());
    if (!m) return false;
    var chip = document.createElement("span");
    chip.className = "band-chip rating-" + BAND_WORDS[m[1].toLowerCase()];
    chip.textContent = m[1];
    td.appendChild(chip);
    var rest = String(cell).trim().slice(m[1].length);
    if (rest) td.appendChild(document.createTextNode(rest));
    return true;
  }

  function renderTable(container, tableLines) {
    var table = document.createElement("table");
    var tbody = null;
    var colCount = 0;
    var isEvidenceTable = false; // only C1 has "Evidence level" column
    var bandCols = [];           // area school table: columns whose cells start with a band word get a colour chip
    var tableTerms = {};         // each glossary term is offered once per table

    tableLines.forEach(function (line, i) {
      if (isTableSeparator(line)) return;
      var cells = parseTableRow(line);
      if (i === 0) {
        colCount = cells.length;
        // Detect C1 table by "Evidence level" header
        isEvidenceTable = cells.some(function (c) { return /evidence\s*level/i.test(c); });
        cells.forEach(function (c, ci) {
          if (/^(inspection|results|overall)$/i.test(c) && cells.indexOf("School") === 0) bandCols.push(ci);   // the area school table
          if (/^rating$/i.test(c) && /^dimension$/i.test(cells[0])) bandCols.push(ci);                         // the C1 scorecards
        });
        var thead = document.createElement("thead");
        var tr = document.createElement("tr");
        cells.forEach(function (cell) {
          var th = document.createElement("th");
          appendTextWithLinks(th, cell);
          tr.appendChild(th);
        });
        thead.appendChild(tr);
        table.appendChild(thead);
        tbody = document.createElement("tbody");
        table.appendChild(tbody);
      } else {
        var tr = document.createElement("tr");
        cells.forEach(function (cell, ci) {
          var td = document.createElement("td");
          if (isEvidenceTable) {
            var trimmed = cell.trim();
            var evidenceClass = null;
            if (/^Strong$/i.test(trimmed)) evidenceClass = 'evidence-strong';
            else if (/^Present$/i.test(trimmed)) evidenceClass = 'evidence-good';
            else if (/^Mixed$/i.test(trimmed)) evidenceClass = 'evidence-mixed';
            else if (/^Weak$/i.test(trimmed)) evidenceClass = 'evidence-weak';
            else if (/^Not evident$/i.test(trimmed)) evidenceClass = 'evidence-unknown';
            if (evidenceClass) {
              var span = document.createElement("span");
              span.className = evidenceClass;
              span.textContent = trimmed;
              td.appendChild(span);
              tr.appendChild(td);
              return;
            }
          }
          if (bandCols.indexOf(ci) !== -1 && appendBandChip(td, cell)) { tr.appendChild(td); return; }
          appendTextWithLinks(td, cell);
          if (ci === 0 && colCount >= 2 && !isEvidenceTable) addGlossary(td, cell, true, tableTerms);      // the row label: "Attainment 8 score", "Progress score (VA)"
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      }
    });
    table.className = "md-table cols-" + colCount + (isEvidenceTable && colCount === 3 ? " table-stack" : "");   // C1: on a phone each row stacks (dimension, evidence level, note) so no note is cut off
    decorateTable(table);
    var scroll = document.createElement("div");
    scroll.className = "table-scroll";
    // a scrolling box must be reachable by keyboard (arrow keys scroll it once focused) and say what it is
    scroll.setAttribute("tabindex", "0");
    scroll.setAttribute("role", "region");
    scroll.setAttribute("aria-label", "Table, scrolls sideways if it is wider than the screen");
    if (colCount >= 3) {
      var cue = document.createElement("div");
      cue.className = "table-cue";
      cue.hidden = true;
      cue.setAttribute("aria-hidden", "true");
      cue.textContent = "Swipe to compare \u2192";
      container.appendChild(cue);
      scroll.addEventListener("scroll", function () { markScrollEdge(scroll); }, { passive: true });
    }
    scroll.appendChild(table);
    container.appendChild(scroll);
  }

  // ── Tables: numbers, labels for the stacked phone layout, and the "swipe" cue ───────────────────────────────────────

  var PLACEHOLDER = /^(\u2014|\u2013|-|n\/a|na|none|not published|no data)$/i;
  var NUMERIC = /^[\-\u2212+\u00b1]?[\u00a3$\u20ac]?\d[\d,]*(\.\d+)?\s?(%|pp|mi|min|m)?$/;

  // Right-aligns columns that hold only numbers (so digits line up), labels each cell with its column for the stacked phone layout, and
  // gives the table explicit ARIA roles so the table stays a table for screen readers even where CSS changes how the rows are drawn.
  function decorateTable(table) {
    table.setAttribute("role", "table");
    var heads = Array.prototype.map.call(table.querySelectorAll("thead th"), function (th) { return th.textContent.trim(); });
    var rows = Array.prototype.slice.call(table.querySelectorAll("tbody tr"));
    rows.forEach(function (tr) { tr.setAttribute("role", "row"); });
    Array.prototype.forEach.call(table.querySelectorAll("thead tr"), function (tr) { tr.setAttribute("role", "row"); });
    Array.prototype.forEach.call(table.querySelectorAll("thead th"), function (th) { th.setAttribute("role", "columnheader"); });
    heads.forEach(function (label, ci) {
      var texts = rows.map(function (tr) { return tr.cells[ci] ? tr.cells[ci].textContent.trim() : ""; });
      var real = texts.filter(function (t) { return t && !PLACEHOLDER.test(t); });
      var numeric = ci > 0 && real.length > 0 && real.every(function (t) { return NUMERIC.test(t); });
      rows.forEach(function (tr) {
        var td = tr.cells[ci];
        if (!td) return;
        td.setAttribute("role", "cell");
        td.setAttribute("data-label", label);
        if (numeric) td.classList.add("num");
      });
      if (numeric) table.querySelectorAll("thead th")[ci].classList.add("num");
    });
  }

  function markScrollEdge(scroll) {
    var atEnd = scroll.scrollLeft + scroll.clientWidth >= scroll.scrollWidth - 2;
    scroll.classList.toggle("at-end", atEnd);
    var cue = scroll.previousElementSibling;
    if (cue && cue.classList.contains("table-cue")) cue.hidden = !scroll.classList.contains("is-scrollable") || atEnd || scroll.scrollLeft > 4;
  }

  // Shows "Swipe to compare" only above a table that really is wider than its box right now (it depends on the screen and on whether the
  // section is open: a closed section has no width to measure).
  function updateTableCues() {
    Array.prototype.forEach.call(answerSections.querySelectorAll(".table-scroll"), function (scroll) {
      var cue = scroll.previousElementSibling;
      if (!cue || !cue.classList.contains("table-cue")) return;
      var wide = scroll.clientWidth > 0 && scroll.scrollWidth > scroll.clientWidth + 2;
      scroll.classList.toggle("is-scrollable", wide);
      markScrollEdge(scroll);
    });
  }
  var cueTimer = null;
  function scheduleTableCues() {
    clearTimeout(cueTimer);
    cueTimer = setTimeout(function () { requestAnimationFrame(updateTableCues); }, 60);
  }
  window.addEventListener("resize", scheduleTableCues);

  function renderBodyText(container, rawText) {
    container.replaceChildren();
    var tableLines = [];
    var inTable = false;

    function flushTable() {
      if (tableLines.length > 0) {
        renderTable(container, tableLines);
        tableLines = [];
      }
      inTable = false;
    }

    var rawLines = (rawText || "").split("\n");

    var currentList = null;
    var currentListType = null;
    var lastOlLi = null;   // last <li> of an <ol> — bullets after it nest inside
    var nestedUl = null;   // nested <ul> inside an <ol> <li>
    var groupList = null;  // <ul> collecting sub-bullets under a bold-header bullet

    rawLines.forEach(function (rawLine) {
      var line = rawLine.trim();

      if (!line.length) {
        if (inTable) flushTable();
        // Blank lines don't break an active list context (e.g. school entries
        // in a numbered list separated by blank lines). Only reset nested state.
        nestedUl = null;
        return;
      }

      // Phase divider line inside one section (Branch 1 A3): the same bar Branch 2 draws between its A3 tables
      var phaseMatch = line.match(/^::phase::\s*(.+)$/);
      if (phaseMatch) {
        if (inTable) flushTable();
        currentList = null; currentListType = null; lastOlLi = null; nestedUl = null; groupList = null;
        var pbar = document.createElement("div");
        pbar.className = "phase-divider";
        pbar.textContent = phaseMatch[1];
        container.appendChild(pbar);
        return;
      }

      // Table row detection. Accepts both strict markdown (|...|) and
      // loose AI output where pipes appear inline without outer framing.
      // Requires ≥2 pipes to avoid matching single-pipe prose.
      if (/^\|.+\|$/.test(line) || (line.split('|').length >= 3 && !/^[-*]/.test(line))) {
        // Normalise: add leading/trailing pipes if the AI omitted them
        var normalised = line;
        if (!normalised.startsWith('|')) normalised = '| ' + normalised;
        if (!normalised.endsWith('|')) normalised = normalised + ' |';
        inTable = true;
        currentList = null; currentListType = null;
        lastOlLi = null; nestedUl = null; groupList = null;
        tableLines.push(normalised);
        return;
      }
      if (inTable) flushTable();

      var bulletMatch   = line.match(/^[-*]\s+(.+)/);
      var numberedMatch = line.match(/^\d+[).]\s+(.+)/);

      // Bold-only bullet: - **Option name** (nothing else after the closing **)
      // Rendered as a group header <p><strong>…</strong></p> with subsequent
      // bullets collected into a nested <ul class="group-list">.
      var boldOnlyBullet = bulletMatch && /^\*\*[^*]+\*\*\s*$/.test(bulletMatch[1]);

      if (numberedMatch) {
        // Top-level numbered item — resets group and nested state
        nestedUl = null;
        groupList = null;
        if (currentListType !== "ol") {
          currentList = document.createElement("ol");
          container.appendChild(currentList);
          currentListType = "ol";
        }
        var li = document.createElement("li");
        appendTextWithLinks(li, numberedMatch[1]);
        currentList.appendChild(li);
        lastOlLi = li;

      } else if (boldOnlyBullet) {
        // Bold-only bullet → group header paragraph + new groupList
        currentList = null; currentListType = null;
        lastOlLi = null; nestedUl = null;
        var boldText = bulletMatch[1].replace(/^\*\*|\*\*\s*$/g, "");
        var groupP = document.createElement("p");
        groupP.className = "group-header";
        var strong = document.createElement("strong");
        strong.textContent = boldText;
        groupP.appendChild(strong);
        container.appendChild(groupP);
        groupList = document.createElement("ul");
        groupList.className = "group-list";
        container.appendChild(groupList);

      } else if (bulletMatch && groupList) {
        // Regular bullet following a bold group header → sub-item of that group
        var li = document.createElement("li");
        appendTextWithLinks(li, bulletMatch[1]);
        groupList.appendChild(li);

      } else if (bulletMatch && lastOlLi) {
        // Bullet inside a numbered-list context → always nest (model often
        // drops leading spaces when serialising to JSON)
        groupList = null;
        if (!nestedUl) {
          nestedUl = document.createElement("ul");
          nestedUl.className = "nested-list";
          lastOlLi.appendChild(nestedUl);
        }
        var li = document.createElement("li");
        appendTextWithLinks(li, bulletMatch[1]);
        nestedUl.appendChild(li);

      } else if (bulletMatch) {
        // Top-level bullet — no numbered or group context active
        nestedUl = null; lastOlLi = null; groupList = null;
        if (currentListType !== "ul") {
          currentList = document.createElement("ul");
          container.appendChild(currentList);
          currentListType = "ul";
        }
        var li = document.createElement("li");
        appendTextWithLinks(li, bulletMatch[1]);
        currentList.appendChild(li);

      } else {
        // Plain paragraph — resets all list/group context
        currentList = null; currentListType = null;
        lastOlLi = null; nestedUl = null; groupList = null;
        var p = document.createElement("p");
        // A whole line wrapped in underscores (_Not retrieved_, the server's "no data" markers) is italic text.
        var italic = /^_([^_].*[^_]|[^_])_$/.exec(line);
        if (italic) {
          var em = document.createElement("em");
          appendTextWithLinks(em, italic[1]);
          p.appendChild(em);
        } else {
          appendTextWithLinks(p, line);
        }
        container.appendChild(p);
      }
    });

    if (inTable) flushTable();
  }

  // ── Grouping: the long list of sections becomes a few accordions (the design on the delivery card) ─────────────────
  var GROUPS = {
    official: { id: "official-record", title: "Official record" },
    academic: { id: "academic-performance", title: "Academic performance" },
    life:     { id: "school-life-and-admissions", title: "School life and admissions" },
    verdict:  { id: "verdict-and-sources", title: "Verdict and sources" },
    schools:  { id: "schools-nearby", title: "Schools nearby" },
    area:     { id: "area-data", title: "Area data" }
  };

  // One group per section, from the Part label the server puts on the first section of each part (A official record, B research or area data,
  // C verdict). The school-results sections (A3) get their own group; an area report (Branch 3) has its own names. null = do not group.
  function groupKeys(sections) {
    if (!sections.some(function (x) { return x && x._partLabel; })) return null;
    var area = sections.some(function (x) { return x && /Part B\s*[\u2014-]\s*Area Data/i.test(x._partLabel || ""); });
    var part = "A";
    return sections.map(function (x) {
      var m = /^Part\s+([ABC])\b/i.exec((x && x._partLabel) || "");
      if (m) part = m[1].toUpperCase();
      if (part === "A") return area ? "schools" : (/^A3\b/.test((x && x.heading) || "") ? "academic" : "official");
      if (part === "B") return area ? "area" : "life";
      return "verdict";
    });
  }

  function renderSections(sections) {
    answerSections.replaceChildren();
    sections = sections || [];
    var keys = groupKeys(sections);
    var grouped = !!keys;
    var opened = {};          // group key -> {el, body, count}
    var collapsedAtStart = grouped ? false : startsCollapsed();      // grouped: the GROUPS start closed on a phone; flat: the sections do
    allExpanded = !startsCollapsed();
    updateToggleButton();

    function targetFor(key) {
      if (!grouped) return answerSections;
      if (!opened[key]) {
        var g = GROUPS[key];
        var el = document.createElement("section");
        el.className = "answer-group";
        el.id = "grp-" + g.id;
        var h = document.createElement("h3");
        h.className = "answer-group-heading";
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "group-toggle";
        btn.setAttribute("aria-controls", "grp-body-" + g.id);
        var title = document.createElement("span");
        title.className = "group-title";
        title.textContent = g.title;
        var count = document.createElement("span");
        count.className = "group-count";
        btn.appendChild(title);
        btn.appendChild(count);
        h.appendChild(btn);
        var body = document.createElement("div");
        body.className = "answer-group-body";
        body.id = "grp-body-" + g.id;
        el.appendChild(h);
        el.appendChild(body);
        answerSections.appendChild(el);
        opened[key] = { el: el, body: body, count: count, n: 0, order: Object.keys(opened).length };
      }
      return opened[key].body;
    }

    // ── What is drawn, in order ───────────────────────────────────────────────────────────────────────────────────────────────
    // Academic performance (A3) is drawn as one collapsible area per Key Stage, the same way for both branches:
    //   Branch 1 sends ONE "A3. Academic Performance" section whose text holds "::phase:: <stage>" lines: each stage's text becomes an area.
    //   Branch 2 sends separate "A3.n" sections, the first of each stage carrying _phaseLabel: they are gathered under that stage's area.
    // The A3 section's own heading is not drawn (the group already says "Academic performance"); "A3. Observations" (one per Key Stage: "A3. KS2 Observations"…, each moved to sit after its stage) and a "not published"
    // marker stay ordinary sections after the stage areas.
    var units = [];        // {key, section} | {key, stage:{label, text|sections, flag}} | {key, note}
    var openStage = null;  // a Branch 2 stage still collecting its A3.n sections
    sections.forEach(function (section, si) {
      var key = grouped ? keys[si] : null;
      var heading = (section && section.heading) || "";
      if (key === "academic") {
        if (/^A3\.\s*Academic Performance\s*$/i.test(heading)) {
          openStage = null;
          var chunks = [{ label: null, lines: [] }];
          String(section.body || "").split("\n").forEach(function (line) {
            var m = line.trim().match(/^::phase::\s*(.+)$/);
            if (m) chunks.push({ label: m[1], lines: [] }); else chunks[chunks.length - 1].lines.push(line);
          });
          var preface = chunks[0].lines.join("\n").trim();
          if (chunks.length === 1) { units.push({ key: key, note: preface }); return; }   // no Key Stage in it (no data): the text, with no heading
          if (preface) units.push({ key: key, note: preface });
          chunks.slice(1).forEach(function (c) { units.push({ key: key, stage: { label: c.label, text: c.lines.join("\n").trim() } }); });
          return;
        }
        if (/^A3\.\d+/.test(heading)) {
          if (section._phaseLabel) { openStage = { key: key, stage: { label: section._phaseLabel, sections: [section] } }; units.push(openStage); return; }
          if (openStage) { openStage.stage.sections.push(section); return; }
        } else { openStage = null; }
      }
      units.push({ key: key, section: section });
    });

    // One observations section per Key Stage ("A3. KS2 Observations"): each is drawn right after its own stage's area, not together at the end.
    // The stage is matched by the number in the area's label ("Primary — Key Stage 2"); one with no matching area stays where it came.
    (function () {
      var stageNo = function (label) { var m = /Key Stage\s*(\d)/i.exec(label || ""); return m ? m[1] : null; };
      var obsNo = function (u) { var m = u.section && /^A3\.\s*KS(\d)\s+Observations?$/i.exec(u.section.heading || ""); return m ? m[1] : null; };
      units.filter(obsNo).forEach(function (obs) {
        var at = -1;
        units.forEach(function (u, i) { if (u.stage && stageNo(u.stage.label) === obsNo(obs)) at = i; });
        if (at < 0) return;
        units.splice(units.indexOf(obs), 1);
        units.splice(units.findIndex(function (u) { return u.stage && stageNo(u.stage.label) === obsNo(obs); }) + 1, 0, obs);
      });
    })();

    // The thumbs mini-widget (beta); `name` is what the analytics event calls the section.
    function feedbackMini(name) {
      const mini = document.createElement("span");
      mini.className = "section-feedback-mini";
      mini.setAttribute("data-section", name);

      const label = document.createElement("span");
      label.className = "sfm-label";
      label.textContent = "Was it useful?";

      const upBtn = document.createElement("button");
      upBtn.className = "sfm-btn sfm-up";
      upBtn.type = "button";
      upBtn.setAttribute("data-rating", "up");
      upBtn.title = "This section was useful";
      upBtn.textContent = "👍";
      upBtn.setAttribute("aria-label", "Thumbs up");

      const downBtn = document.createElement("button");
      downBtn.className = "sfm-btn sfm-down";
      downBtn.type = "button";
      downBtn.setAttribute("data-rating", "down");
      downBtn.title = "This section needs work";
      downBtn.textContent = "👎";
      downBtn.setAttribute("aria-label", "Thumbs down");

      const thanks = document.createElement("span");
      thanks.className = "sfm-thanks";
      thanks.textContent = "✓";
      thanks.hidden = true;

      mini.appendChild(label);
      mini.appendChild(upBtn);
      mini.appendChild(downBtn);
      mini.appendChild(thanks);
      return mini;
    }

    // A collapsible article: a heading row (a real button, the standard accordion pattern: reachable by Tab, opened by Enter or Space,
    // announced as expanded or collapsed; optional thumbs) over a body that `fill` draws.
    function buildArticle(opts) {
      const article = document.createElement("article");
      article.className = "answer-section" + (opts.flag && opts.flag !== "none" ? " answer-section--" + opts.flag : "") + (opts.className ? " " + opts.className : "") + (opts.paid ? " answer-section--paid" : "");
      const headingRow = document.createElement("div");
      headingRow.className = "answer-section-heading-row";
      const heading = document.createElement("h4");
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "section-toggle";
      toggle.setAttribute("aria-expanded", collapsedAtStart ? "false" : "true");
      toggle.textContent = opts.title || "";
      heading.appendChild(toggle);
      headingRow.appendChild(heading);
      if (opts.rateAs && isOn("platform.section_feedback")) headingRow.appendChild(feedbackMini(opts.rateAs));
      const body = document.createElement("div");
      body.className = "answer-section-body";
      opts.fill(body);
      if (opts.paid) {          // platform.paywall_preview: a preview of the paywall, nothing is hidden or locked. On its own line above the title, so it can never overlap it on a phone.
        const paidRow = document.createElement("div");
        paidRow.className = "paid-tag-row";
        const paidTag = document.createElement("span");
        paidTag.className = "paid-tag";
        paidTag.textContent = "Behind the paywall";
        paidRow.appendChild(paidTag);
        article.appendChild(paidRow);
      }
      article.appendChild(headingRow);
      article.appendChild(body);
      if (collapsedAtStart) article.classList.add("collapsed");
      opts.target.appendChild(article);
      return article;
    }

    function drawSection(section, target) {
      // Part label (A/B/C): flat lists only; in grouped answers the group title says it
      if (section._partLabel && !grouped) {
        const div = document.createElement("div");
        div.className = "part-divider";
        div.textContent = section._partLabel;
        target.appendChild(div);
      }
      // Phase label (KS2 / KS4 / KS5 inside A3): flat lists only; in grouped answers it is a Key Stage area
      if (section._phaseLabel && !grouped) {
        const pdiv = document.createElement("div");
        pdiv.className = "phase-divider";
        pdiv.textContent = section._phaseLabel;
        target.appendChild(pdiv);
      }
      buildArticle({
        target: target,
        title: section.title || section.heading || "",         // the plain name (no A/B/C prefix or number); the heading is the internal id

        flag: section.flag || "none",
        className: (section._partLabel ? "answer-section--has-part-label" : "") + (section._phaseLabel ? " answer-section--has-phase-label" : "") + (section._empty ? " answer-section--empty" : ""),
        rateAs: section._empty ? null : (section.heading || ""),          // nothing to rate on a "no data" marker
        paid: isOn("platform.paywall_preview") && section.paid === true && !section._empty,      // tinted and labelled only when the preview is switched on; the server says which sections are paid
        fill: function (body) { renderBodyText(body, section.body || ""); foldBandsKey(body); }
      });
    }

    units.forEach(function (unit) {
      var target = grouped ? targetFor(unit.key) : answerSections;
      if (unit.note !== undefined) {
        var note = document.createElement("div");
        note.className = "answer-section-body answer-group-note";
        renderBodyText(note, unit.note);
        target.appendChild(note);
      } else if (unit.stage) {
        var st = unit.stage;
        buildArticle({
          target: target,
          title: st.label,
          className: "answer-section--stage",
          rateAs: st.text !== undefined ? "A3. Academic Performance — " + st.label : null,   // Branch 1: the area is the unit to rate; Branch 2: its sections are
          fill: function (body) {
            if (st.text !== undefined) renderBodyText(body, st.text);
            else st.sections.forEach(function (sub) { drawSection(sub, body); });
          }
        });
        if (grouped) opened[unit.key].n++;
      } else {
        drawSection(unit.section, target);
        if (grouped && !unit.section._empty) opened[unit.key].n++;
      }
    });
    if (grouped) {
      var order = Object.keys(opened);
      order.forEach(function (k) {
        var g = opened[k];
        g.count.textContent = g.n === 1 ? "1 section" : g.n + " sections";
        setGroupOpen(g.el, !startsCollapsed());
      });
      renderContents(order.map(function (k) { return { id: "grp-" + GROUPS[k].id, title: GROUPS[k].title }; }));
    } else {
      renderContents([]);
    }
    scheduleTableCues();
  }

  // A contents list above the answer (wider screens: on a phone the closed groups ARE the list): a link opens its group, scrolls to it and
  // moves focus to its heading button.
  function renderContents(items) {
    var nav = document.getElementById("answer-contents");
    if (!nav) return;
    nav.replaceChildren();
    nav.hidden = items.length < 2;
    if (items.length < 2) return;
    var label = document.createElement("span");
    label.className = "contents-label";
    label.textContent = "Jump to";
    nav.appendChild(label);
    items.forEach(function (it) {
      var a = document.createElement("a");
      a.href = "#" + it.id;
      a.textContent = it.title;
      nav.appendChild(a);
    });
  }
  var contentsNav = document.getElementById("answer-contents");
  if (contentsNav) {
    contentsNav.addEventListener("click", function (e) {
      var a = e.target.closest("a");
      if (!a) return;
      var group = document.getElementById(a.getAttribute("href").slice(1));
      if (!group) return;
      e.preventDefault();
      setGroupOpen(group, true);
      syncToggleAll();
      group.scrollIntoView({ behavior: "smooth", block: "start" });
      var btn = group.querySelector(".group-toggle");
      if (btn) btn.focus({ preventScroll: true });
    });
  }

  function renderResult(result, modeLabel) {
    // API-level errors: display the message instead of a blank page
    if (result.error) {
      resultTitle.textContent = "Not possible to complete the request";
      resultSummary.replaceChildren();
      resultSummary.textContent = result.error;
      renderVerdict(null);
      scorecardEl.hidden = true;
      sectionsToolbar.hidden = true;
      answerSections.replaceChildren();
      resultCard.hidden = false;
      setStatus(modeLabel);
      return;
    }

    resultTitle.textContent = result.title || "Answer";
    renderVerdict(result.verdict);
    resultSummary.replaceChildren();
    renderBodyText(resultSummary, result.summary || "");   // paragraphs, bullets and **bold** (the header is more than one sentence)
    renderScorecard(result.scorecard || []);
    renderSections(result.sections || []);
    resetFeedbackForm();

    // Show section toggle toolbar when there are sections
    if (result.sections && result.sections.length > 0) {
      sectionsToolbar.hidden = false;       // (renderSections has already set whether the sections start open or closed, and the button's words)
    } else {
      sectionsToolbar.hidden = true;
    }

    if (isOn("platform.paywall") && result.free) {
      // The free answer: say what the full report adds; the unlock button only when the server offers one (the test site's free unlock)
      premiumPanel.hidden = false;
      // what the full report adds, then the official figures held back from this free answer (the server names them)
      renderList(premiumPoints, (result.premiumPoints || []).concat((result.locked || []).map(function (t) { return t + " (the official figures)"; })));
      gateNote.textContent = result.gate && result.gate.note ? result.gate.note : "";
      freeAnswer = result.unlock && result.unlock.available && lastPayload ? { result: result, token: result.unlock.token, payload: lastPayload } : null;
      unlockBtn.hidden = !freeAnswer;
      unlockBtn.disabled = false;
      renderPriceOptions(result.options || []);
    } else {
      freeAnswer = null;
      unlockBtn.hidden = true;
      renderPriceOptions([]);
      premiumPanel.hidden = true;
      premiumPoints.replaceChildren();
      gateNote.textContent = "";
    }

    resultCard.hidden = false;
    setStatus(modeLabel);
    resultCard.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function getResponseStatusMessage(response, result) {
    if (response.ok) {
      return "Answer ready.";
    }

    if (response.status === 429) {
      // our own daily limit says so in words the visitor can use; any other 429 is the research provider
      if (result && result.status === "rate_limited" && result.message) return result.message;
      return "Research provider is rate-limiting requests. Please retry shortly.";
    }

    if (response.status === 504) {
      return "Research timed out before completion. Try a narrower question or retry.";
    }

    if (result && result.status === "configuration_required") {
      return "Live research backend is not configured yet.";
    }

    return "The research request did not complete successfully.";
  }

  var lastPayload = null;   // the question as last sent: an unlock sends it again with the token
  var freeAnswer = null;    // the free answer on screen, when it can be unlocked: { result, token, payload }

  // Unlock (the test site's free unlock): sends the same question with the answer's token; the server then does the full research.
  // The header the reader has already read stays exactly as it was; the sections are replaced by the full report.
  // The fake door (platform.paywall_fake_door): the offers the server sends, as choices. A choice only COUNTS (the analytics event unlock_interest,
  // with the offer's id) and the reader is told plainly that nothing is on sale and nothing was charged. One choice per answer.
  function renderPriceOptions(options) {
    priceOptions.replaceChildren();
    priceOptions.hidden = !options.length;
    options.forEach(function (o) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "price-option";
      b.setAttribute("data-option", o.id);
      [["price-option-price", o.price], ["price-option-title", o.title], ["price-option-note", o.note]].forEach(function (pair) {
        if (!pair[1]) return;
        var span = document.createElement("span");
        span.className = pair[0];
        span.textContent = pair[1];
        b.appendChild(span);
      });
      b.addEventListener("click", function () {
        priceOptions.querySelectorAll(".price-option").forEach(function (x) { x.disabled = true; });
        b.classList.add("is-chosen");
        trackEvent("unlock_interest", { branch: (lastPayload && lastPayload.branch) || branchInput.value, section: o.id });
        gateNote.textContent = "Thanks, noted: " + o.title + " for " + o.price + ". Full reports are not on sale yet, and nothing was charged.";
      });
      priceOptions.appendChild(b);
    });
  }

  // The button comes back and the reason is said in the panel (the status line at the top of the page is out of sight down here)
  function unlockFailed(message) {
    setStatus(message);
    gateNote.textContent = message;
    unlockBtn.hidden = false;
  }

  async function unlockReport() {
    if (!freeAnswer) return;
    var shown = freeAnswer;
    var payload = Object.assign({}, shown.payload, { _unlock: shown.token });
    unlockBtn.hidden = true;                 // the progress takes the button's place, in the panel the reader is looking at
    startWait(payload.branch, { unlock: true });
    unlockCancel.hidden = typeof AbortController !== "function";
    requestController = typeof AbortController === "function" ? new AbortController() : null;
    try { unlockProgress.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { /* older browsers: it is already close by */ }
    trackEvent("unlock_clicked", { branch: payload.branch });
    var t0 = Date.now();
    try {
      var response = await fetch(API_BASE + "/", {
        method: "POST",
        headers: { "Accept": "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: requestController ? requestController.signal : undefined
      });
      var full = await response.json();
      if (!response.ok || full.error || !Array.isArray(full.sections)) {
        unlockFailed((full && full.error) || "The full report could not be made. Please try again.");
        return;
      }
      var head = shown.result;
      full.title = head.title; full.summary = head.summary; full.scorecard = head.scorecard; full.verdict = head.verdict;
      renderResult(full, "Full report ready.");
      trackEvent("unlock_rendered", { branch: payload.branch, ms: Date.now() - t0 });
    } catch (error) {
      unlockFailed(error && error.name === "AbortError" ? "Cancelled. You can unlock again." : "The full report could not be reached. Please try again.");
    } finally {
      stopWait();
      requestController = null;
    }
  }
  unlockBtn.addEventListener("click", unlockReport);

  async function submitQuestion(event) {
    event.preventDefault();

    const cfg = BRANCH_FORMS[branchInput.value];
    const missing = cfg ? cfg.fields.find(function (f) { return !f.optional && !tidy(fieldValues[f.id]); }) : null;
    if (!cfg || missing) {
      setStatus(missing ? missing.missing : "Please add a question before generating the answer.");
      var toFocus = missing && document.getElementById(missing.id);
      if (toFocus) toFocus.focus();
      return;
    }
    const payload = {
      branch: branchInput.value,
      question: cfg.compose(fieldValues)
    };
    lastPayload = payload;
    // The names exactly as typed in their boxes: the server uses them as given instead of finding them again in the sentence above
    if (typeof cfg.schools === "function") payload.schools = cfg.schools(fieldValues);
    if (SOURCE) payload.src = SOURCE;      // where this visit came from, so the question can be counted by source

    submitButton.disabled = true;
    sectionsToolbar.hidden = true;
    setStatus("Researching online sources…");
    startWait(payload.branch, { free: isOn("platform.paywall") });
    requestController = typeof AbortController === "function" ? new AbortController() : null;
    cancelButton.hidden = !requestController;
    trackEvent("question_submitted", { branch: payload.branch });
    const _t0 = Date.now();

    try {
      const response = await fetch(API_BASE + "/", {
        method: "POST",
        headers: {
          "Accept": "application/json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        signal: requestController ? requestController.signal : undefined
      });

      const result = await response.json();
      const _ms = Date.now() - _t0;
      renderResult(result, getResponseStatusMessage(response, result));
      trackEvent("result_rendered", { branch: payload.branch, ms: _ms });
    } catch (error) {
      if (error && error.name === "AbortError") {
        // the reader cancelled: no error card, nothing to show; they can ask again
        setStatus("Cancelled. You can change your question and ask again.");
        trackEvent("question_cancelled", { branch: payload.branch, ms: Date.now() - _t0 });
        return;
      }
      renderResult(
        {
          title: "Connection problem",
          summary: "The page could not reach the server research endpoint.",
          keyPoints: [
            "No client-side answer has been generated.",
            "The browser is waiting for a server-side research workflow.",
            "Until the backend is reachable, the site should fail clearly instead of guessing."
          ],
          sections: [
            {
              heading: "Next step",
              body: "Start the backend or wire a hosted research service that can search the web and return a branch-structured answer."
            }
          ]
        },
        "Server research endpoint unavailable."
      );
    } finally {
      stopWait();
      requestController = null;
      submitButton.disabled = false;
    }
  }

  branchGrid.addEventListener("click", function (event) {
    const card = event.target.closest("[data-branch]");
    if (!card) {
      return;
    }
    selectBranch(card.getAttribute("data-branch"));
  });

  // ── Per-section thumbs (beta) ────────────────────────────────────────

  answerSections.addEventListener("click", function (e) {
    if (!isOn("platform.section_feedback")) return;

    var btn = e.target.closest(".sfm-btn");
    if (!btn || btn.classList.contains("sfm-send")) return;

    var mini = btn.closest(".section-feedback-mini");
    if (!mini) return;

    if (mini.getAttribute("data-submitted") === "true") return;
    mini.setAttribute("data-submitted", "true");

    var section = mini.getAttribute("data-section") || "";
    var rating = btn.getAttribute("data-rating") || "";
    mini.setAttribute("data-rating", rating);

    trackEvent("section_feedback", {
      branch: branchInput.value || "",
      section: section,
      rating: rating
    });

    var sibling = rating === "up"
      ? mini.querySelector(".sfm-down")
      : mini.querySelector(".sfm-up");
    btn.classList.add("is-pressed");
    if (sibling) sibling.classList.add("is-dimmed");

    setTimeout(function () {
      var buttons = mini.querySelectorAll(".sfm-btn");
      buttons.forEach(function (b) { b.hidden = true; });
      var label = mini.querySelector(".sfm-label");
      if (label) label.hidden = true;
      var thanks = mini.querySelector(".sfm-thanks");
      if (thanks) thanks.hidden = false;
    }, 400);
  });

  // ── Bottom feedback form ─────────────────────────────────────────────
  // The form stays open after a send so a person can send several; a short confirmation appears and fades. An empty box sends nothing.
  var FEEDBACK_NOTICE_MS = 5000;
  var FEEDBACK_PAUSE_MS = 1200;       // the button rests briefly after a send, so a double click does not send twice
  var feedbackNoticeTimer = null;

  // Init (CSS flex overrides the HTML hidden attribute, so visibility is set with display)
  (function () {
    var fr = document.getElementById("feedback-form-row");
    var th = document.getElementById("feedback-thanks");
    if (fr) fr.style.display = "";
    if (th) th.style.display = "none";
  })();

  function showFeedbackNotice(message, ok) {
    var thanks = document.getElementById("feedback-thanks");
    var text = document.getElementById("feedback-thanks-text");
    var icon = document.getElementById("feedback-thanks-icon");
    if (!thanks || !text) return;
    text.textContent = message;
    if (icon) icon.style.display = ok ? "" : "none";
    thanks.style.display = "";
    clearTimeout(feedbackNoticeTimer);
    feedbackNoticeTimer = setTimeout(function () { thanks.style.display = "none"; }, FEEDBACK_NOTICE_MS);
  }

  function resetFeedbackForm() {
    var thanks = document.getElementById("feedback-thanks");
    var textEl = document.getElementById("feedback-text");
    var emailEl = document.getElementById("feedback-email");
    var btn = document.getElementById("feedback-submit");
    clearTimeout(feedbackNoticeTimer);
    if (thanks) thanks.style.display = "none";
    if (textEl) textEl.value = "";
    if (emailEl) emailEl.value = "";
    if (btn) btn.disabled = false;
  }

  // Delegated on document — same reliable pattern as per-section thumbs.
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("#feedback-submit");
    if (!btn) return;

    e.preventDefault();
    if (btn.disabled) return;
    var textEl = document.getElementById("feedback-text");
    var emailEl = document.getElementById("feedback-email");
    var text = (textEl ? textEl.value : "").trim().slice(0, 1000);
    var email = (emailEl ? emailEl.value : "").trim().slice(0, 120);

    if (!text) {
      showFeedbackNotice("Please write a few words first.", false);
      if (textEl) textEl.focus();
      return;
    }

    trackEvent("feedback_submit", {
      branch: branchInput.value || "",
      text: text,
      email: email
    });

    // Keep the form: clear what was sent (the email stays, so the next one needs no retyping), confirm, and rest the button for a moment
    if (textEl) textEl.value = "";
    showFeedbackNotice("Thank you, sent. Every report is read. You can send another.", true);
    btn.disabled = true;
    setTimeout(function () { btn.disabled = false; }, FEEDBACK_PAUSE_MS);
  });

  form.addEventListener("submit", submitQuestion);
  selectBranch(branchInput.value);
  trackEvent("page_view", {});            // one per page load: the visit itself, with its source
  if (!isOn("platform.paywall")) {
    premiumPanel.hidden = true;        // applyFeatures() removes it once the server has answered
  }

})();
