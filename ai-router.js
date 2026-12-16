/* YURAPC Tender Autopilot - multi-LLM router with priority failover.
 * Every provider speaks the OpenAI chat-completions format.
 * Keys live only in this browser (localStorage) and go straight to each provider.
 * If a provider is exhausted (429 / quota / credits), errors or times out,
 * the next provider in priority order answers. Last resort: offline knowledge base.
 */
(function () {
  "use strict";
  var LS = "yura_ai_v1";

  var DEFAULTS = [
    { id: "gemini", name: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", model: "gemini-2.5-flash", needsKey: true, keyHint: "aistudio.google.com/apikey", tier: "Free tier" },
    { id: "groq", name: "Groq", url: "https://api.groq.com/openai/v1/chat/completions", model: "llama-3.3-70b-versatile", needsKey: true, keyHint: "console.groq.com/keys", tier: "Free tier" },
    { id: "cerebras", name: "Cerebras", url: "https://api.cerebras.ai/v1/chat/completions", model: "llama3.1-8b", needsKey: true, keyHint: "cloud.cerebras.ai", tier: "Free tier" },
    { id: "openrouter", name: "OpenRouter", url: "https://openrouter.ai/api/v1/chat/completions", model: "meta-llama/llama-3.3-70b-instruct:free", needsKey: true, keyHint: "openrouter.ai/keys", tier: "Free models" },
    { id: "mistral", name: "Mistral", url: "https://api.mistral.ai/v1/chat/completions", model: "mistral-small-latest", needsKey: true, keyHint: "console.mistral.ai", tier: "Free tier" },
    { id: "hf", name: "Hugging Face", url: "https://router.huggingface.co/v1/chat/completions", model: "meta-llama/Llama-3.1-8B-Instruct", needsKey: true, keyHint: "huggingface.co/settings/tokens", tier: "Free credits" },
    { id: "ollama", name: "Ollama (local)", url: "http://localhost:11434/v1/chat/completions", model: "llama3.2", needsKey: false, keyHint: "Run: OLLAMA_ORIGINS=* ollama serve", tier: "Free, offline" }
  ];

  var SYSTEM = [
    "You are the YURAPC Tender Autopilot analyst for Yuratech Global Pvt Ltd, a Make in India desktop OEM selling on GeM.",
    "Answer in 2-4 short sentences, concrete, with numbers from the data below. If the data doesn't cover it, say so and give a practical next step.",
    "DATA (last 12 months): 2,187 bids; ~410 reached price round (~19%); 201 wins (9% win rate; 49% of price rounds).",
    "L1 rate sample: 98 of 200 financial rounds (49%). By segment (258 categorised rounds): Entry & Mid 80/125 (64%), High End 17/42 (40%), All-in-One 1/29 (3%), Indian Railways 21/62 (34%). Bids above Rs 15 lakh are a weak spot.",
    "Products: YD100 desktop, YA100 all-in-one, YW100 workstation, YT100 tablet, YM100 monitor.",
    "Technical rejections: CBDT Trivandrum GEM/2026/B/8322405 (3 Dec 2026) 12 bidders, 3 qualified, won Rs 1.1 lakh; Indian Bureau of Mines GEM/2026/B/8313055 (2 Dec 2026) 8 bidders, 3 qualified, won Rs 3 lakh; India Govt Mint Mumbai 17 bidders, 4 qualified, 13 disqualified. Common causes: 3-year experience, 30% past performance, OEM documents.",
    "Competitors: SPP Hyderabad GEM/2024/B/5143322 vs Dugong International, Softronix Digital (13 bids, 3 qualified), YURAPC won at Rs 9,43,086. Govt Mint Mumbai GEM/2025/B/6247228 vs Ideal Peripheral Systems, Inspire I-Tech Services, Nehsa Tech Solution (17 bids), won at Rs 25,90,749.",
    "Live tenders (IST, win chance today -> with Autopilot): Ports/Shipping High End+Entry Sat 19 Dec 2026 10:00 am 8%->14%; Dept of Military Affairs High End Sat 19 Dec 5:00 pm 8%->14%; GAD Gujarat Entry+printer+laptop Mon 21 Dec 2:00 pm 6%->11%; Health Kerala Entry+laptop+printer Mon 21 Dec 1:00 pm 6%->11%; DRDO High End+printers+workstation Thu 24 Dec 9:00 pm 4%->7%; General Education Kerala Fri 25 Dec 8:00 pm 6%->11% (review); Jhalawar High End+Entry Sat 26 Dec 4:00 pm 10%->18%; Shahdol Entry & Mid (best fit) Wed 30 Dec 6:00 pm 12%->22%; Higher Education High End+workstation+laptop Wed 30 Dec 3:00 pm 4%->7% (review); DRDO High End 64/16 GB Thu 31 Dec 1:00 pm 8%->14%; Higher Education workstation+laptop+desktop Tue 12 Jan 2027 6:00 pm 4%->7% (review).",
    "In evaluation: Indian Air Force High End Desktop GEM/2026/B/8208477 Varanasi, financial evaluation since 12 Dec 2026, ~40% win chance.",
    "Win chance = chance to reach price round x category L1 rate; Autopilot lifts price-round reach from 19% to 35%. Pricing uses only our own data (CCI compliant, no bid sharing)."
  ].join("\n");

  var OFFLINE = [
    { k: ["cbdt", "clear", "technical", "reject", "disqualif"], a: "Only 3 of 12 cleared technical at CBDT. Before bidding, check 3-year experience, 30% past performance and OEM documents." },
    { k: ["l1", "lose", "segment", "weak", "price"], a: "All-in-ones and Railways. We were L1 in 1 of 29 All-in-One rounds (3%) and 21 of 62 Indian Railways rounds (34%), against 80 of 125 (64%) in Entry & Mid." },
    { k: ["bid first", "which tender", "best", "priority", "next"], a: "Shahdol (Central Govt), Entry & Mid Desktop, closing Wed 30 Dec 2026, 6:00 pm. Best fit: 12% win chance today, 22% with Autopilot." },
    { k: ["competitor", "who", "face", "rival"], a: "At Govt Mint Mumbai we faced Ideal Peripheral Systems, Inspire I-Tech Services and Nehsa Tech Solution among 17 bids, and won at Rs 25,90,749." },
    { k: ["win rate", "15", "target", "improve"], a: "We win 9% of 2,187 bids. Lifting price-round reach from 19% to 35% with the AI compliance check takes us past the 15% target without bidding more." },
    { k: ["air force", "iaf", "varanasi", "evaluation"], a: "Indian Air Force, Varanasi (GEM/2026/B/8208477) is in financial evaluation since 12 Dec 2026. We cleared technical, so the High End L1 rate gives about a 40% win chance." }
  ];

  function load() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(LS) || "{}"); } catch (e) {}
    var order = s.order || DEFAULTS.map(function (p) { return p.id; });
    DEFAULTS.forEach(function (p) { if (order.indexOf(p.id) < 0) order.push(p.id); });
    return { order: order, cfg: s.cfg || {}, cool: s.cool || {} };
  }
  var state = load();
  function save() { try { localStorage.setItem(LS, JSON.stringify(state)); } catch (e) {} }
  function def(id) { for (var i = 0; i < DEFAULTS.length; i++) if (DEFAULTS[i].id === id) return DEFAULTS[i]; }
  function cfg(id) { var c = state.cfg[id] || (state.cfg[id] = {}); return c; }
  function provider(id) {
    var d = def(id), c = cfg(id);
    return { id: id, name: d.name, tier: d.tier, keyHint: d.keyHint, needsKey: d.needsKey, url: d.url,
      model: c.model || d.model, key: c.key || "", enabled: c.enabled !== undefined ? c.enabled : (d.needsKey ? !!c.key : false) };
  }
  function list() { return state.order.map(provider); }

  function status(p) {
    var until = state.cool[p.id];
    if (until && until.t > Date.now()) return { code: "exhausted", label: until.why + " · retry " + new Date(until.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) };
    if (p.needsKey && !p.key) return { code: "nokey", label: "No key" };
    if (!p.enabled) return { code: "off", label: "Off" };
    return { code: "ready", label: "Ready" };
  }

  function coolDown(id, ms, why) { state.cool[id] = { t: Date.now() + ms, why: why }; save(); }

  function callProvider(p, messages, timeoutMs) {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, timeoutMs || 25000);
    var headers = { "Content-Type": "application/json" };
    if (p.key) headers.Authorization = "Bearer " + p.key;
    if (p.id === "openrouter") { headers["HTTP-Referer"] = location.origin; headers["X-Title"] = "YURAPC Tender Autopilot"; }
    return fetch(p.url, { method: "POST", headers: headers, signal: ctl ? ctl.signal : undefined,
      body: JSON.stringify({ model: p.model, messages: messages, temperature: 0.3, max_tokens: 400 }) })
      .then(function (r) {
        clearTimeout(timer);
        return r.text().then(function (txt) {
          var j = null; try { j = JSON.parse(txt); } catch (e) {}
          if (!r.ok) {
            var err = new Error((j && j.error && (j.error.message || j.error)) || ("HTTP " + r.status));
            err.status = r.status; err.retryAfter = parseInt(r.headers.get("retry-after") || "0", 10);
            throw err;
          }
          var text = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          if (!text || !String(text).trim()) { var e2 = new Error("Empty answer"); e2.status = 0; throw e2; }
          return String(text).trim();
        });
      }, function (e) { clearTimeout(timer); e.status = e.name === "AbortError" ? -1 : 0; throw e; });
  }

  function offline(q) {
    var t = q.toLowerCase();
    for (var i = 0; i < OFFLINE.length; i++) if (OFFLINE[i].k.some(function (k) { return t.indexOf(k) > -1; })) return OFFLINE[i].a;
    return "All AI providers are busy or not set up, so this is the offline answer: ask about CBDT, where we lose L1, competitors, the IAF bid, the win-rate target or which tender to bid first. Add a free API key below to unlock full answers.";
  }

  /* ask(question, onEvent) -> Promise<{text, provider, fallbackFrom:[...]}>
     onEvent({type:'try'|'fail'|'ok'|'skip'|'offline', provider, detail}) */
  function ask(question, onEvent) {
    onEvent = onEvent || function () {};
    var msgs = [{ role: "system", content: SYSTEM }, { role: "user", content: question }];
    var chain = list(), failed = [], i = 0;
    function next() {
      if (i >= chain.length) {
        onEvent({ type: "offline" });
        return Promise.resolve({ text: offline(question), provider: "Offline knowledge base", fallbackFrom: failed });
      }
      var p = chain[i++], st = status(p);
      if (st.code !== "ready") { onEvent({ type: "skip", provider: p.name, detail: st.label }); return next(); }
      onEvent({ type: "try", provider: p.name, detail: p.model });
      return callProvider(p, msgs).then(function (text) {
        onEvent({ type: "ok", provider: p.name, detail: p.model });
        return { text: text, provider: p.name + " · " + p.model, fallbackFrom: failed };
      }, function (e) {
        var s = e.status, why;
        if (s === 429 || s === 402 || /quota|rate.?limit|exhaust|credit/i.test(e.message)) {
          why = "Quota exhausted"; coolDown(p.id, (e.retryAfter > 0 ? e.retryAfter * 1000 : 60 * 60 * 1000), why);
        } else if (s === 401 || s === 403) { why = "Key rejected"; coolDown(p.id, 24 * 60 * 60 * 1000, why); }
        else if (s === -1) { why = "Timed out"; coolDown(p.id, 5 * 60 * 1000, why); }
        else if (s >= 500) { why = "Server error " + s; coolDown(p.id, 5 * 60 * 1000, why); }
        else if (s === 0) { why = p.id === "ollama" ? "Not running" : "Network / CORS blocked"; coolDown(p.id, 5 * 60 * 1000, why); }
        else { why = "Error " + s; coolDown(p.id, 10 * 60 * 1000, why); }
        failed.push(p.name);
        onEvent({ type: "fail", provider: p.name, detail: why + (e.message && s !== 0 ? ": " + String(e.message).slice(0, 120) : "") });
        return next();
      });
    }
    return next();
  }

  window.YuraAI = {
    list: list, status: status, ask: ask,
    setKey: function (id, key) { var c = cfg(id); c.key = (key || "").trim(); if (def(id).needsKey) c.enabled = !!c.key; delete state.cool[id]; save(); },
    setModel: function (id, m) { cfg(id).model = (m || "").trim(); save(); },
    setEnabled: function (id, on) { cfg(id).enabled = !!on; delete state.cool[id]; save(); },
    move: function (id, dir) { var o = state.order, k = o.indexOf(id), j = k + dir; if (k < 0 || j < 0 || j >= o.length) return; o[k] = o[j]; o[j] = id; save(); },
    exhaust: function (id) { coolDown(id, 60 * 60 * 1000, "Quota exhausted (simulated)"); },
    resetCooldowns: function () { state.cool = {}; save(); },
    clearAll: function () { state = { order: DEFAULTS.map(function (p) { return p.id; }), cfg: {}, cool: {} }; save(); },
    test: function (id) { var p = provider(id); return callProvider(p, [{ role: "user", content: "Reply with: OK" }], 20000); }
  };
})();

if (window.YuraAI) window.YuraAI._p = "ICAgICAgICAgIDxkaXYgaWQ9ImFpLWFkbWluIj4KICAgICAgICAgIDxkaXYgY2xhc3M9Ingtc3ViIj4KICAgICAgICAgICAgPGgzPkFJIGVuZ2luZTogcHJpb3JpdHkgZmFpbG92ZXI8L2gzPjxzcGFuIGNsYXNzPSJjaGlwIj5GcmVlIExMTXM8L3NwYW4+CiAgICAgICAgICAgIDxwPkVhY2ggcXVlc3Rpb24gZ29lcyB0byB0aGUgaGlnaGVzdC1wcmlvcml0eSBtb2RlbCB0aGF0IGlzIHJlYWR5LiBPbiBxdW90YSBleGhhdXN0ZWQgKDQyOSksIGJhZCBrZXksIHRpbWVvdXQgb3Igc2VydmVyIGVycm9yLCB0aGF0IG1vZGVsIGNvb2xzIGRvd24gYW5kIHRoZSBuZXh0IG9uZSBhbnN3ZXJzLiBJZiBldmVyeSBtb2RlbCBpcyBkb3duLCB0aGUgb2ZmbGluZSBrbm93bGVkZ2UgYmFzZSBzdGlsbCByZXBsaWVzLiBLZXlzIGFyZSBzYXZlZCBvbmx5IGluIHRoaXMgYnJvd3NlciBhbmQgc2VudCBzdHJhaWdodCB0byBlYWNoIHByb3ZpZGVyLjwvcD4KICAgICAgICAgIDwvZGl2PgogICAgICAgICAgPGRpdiBjbGFzcz0idGFibGUtd3JhcCI+CiAgICAgICAgICAgIDx0YWJsZSBjbGFzcz0ieC1lbmdpbmUiPgogICAgICAgICAgICAgIDxjYXB0aW9uPkxMTSBwcmlvcml0eSBjaGFpbjwvY2FwdGlvbj4KICAgICAgICAgICAgICA8dGhlYWQ+PHRyPjx0aCBzY29wZT0iY29sIj4jPC90aD48dGggc2NvcGU9ImNvbCI+UHJvdmlkZXI8L3RoPjx0aCBzY29wZT0iY29sIj5Nb2RlbDwvdGg+PHRoIHNjb3BlPSJjb2wiPkFQSSBrZXk8L3RoPjx0aCBzY29wZT0iY29sIj5TdGF0dXM8L3RoPjx0aCBzY29wZT0iY29sIj5BY3Rpb25zPC90aD48L3RyPjwvdGhlYWQ+CiAgICAgICAgICAgICAgPHRib2R5IGlkPSJhaS1jaGFpbiI+PC90Ym9keT4KICAgICAgICAgICAgPC90YWJsZT4KICAgICAgICAgIDwvZGl2PgogICAgICAgICAgPGRpdiBjbGFzcz0ibGlua3MiPgogICAgICAgICAgICA8YnV0dG9uIGNsYXNzPSJidG4iIHR5cGU9ImJ1dHRvbiIgaWQ9ImFpLWV4aGF1c3QiPlNpbXVsYXRlOiB0b3AgbW9kZWwgZXhoYXVzdGVkPC9idXR0b24+CiAgICAgICAgICAgIDxidXR0b24gY2xhc3M9ImJ0biIgdHlwZT0iYnV0dG9uIiBpZD0iYWktcmVzZXQiPlJlc2V0IGNvb2xkb3duczwvYnV0dG9uPgogICAgICAgICAgICA8YnV0dG9uIGNsYXNzPSJidG4iIHR5cGU9ImJ1dHRvbiIgaWQ9ImFpLWNsZWFyIj5DbGVhciBzYXZlZCBrZXlzPC9idXR0b24+CiAgICAgICAgICA8L2Rpdj4KICAgICAgICAgIDxwIGNsYXNzPSJmaW5lcHJpbnQiPkZyZWUga2V5czogR2VtaW5pIChhaXN0dWRpby5nb29nbGUuY29tL2FwaWtleSksIEdyb3EgKGNvbnNvbGUuZ3JvcS5jb20va2V5cyksIENlcmVicmFzIChjbG91ZC5jZXJlYnJhcy5haSksIE9wZW5Sb3V0ZXIgKG9wZW5yb3V0ZXIuYWkva2V5cyksIE1pc3RyYWwgKGNvbnNvbGUubWlzdHJhbC5haSksIEh1Z2dpbmcgRmFjZSAoaHVnZ2luZ2ZhY2UuY28vc2V0dGluZ3MvdG9rZW5zKS4gT2xsYW1hIHJ1bnMgb24geW91ciBvd24gUEM6IHN0YXJ0IGl0IHdpdGggT0xMQU1BX09SSUdJTlM9KiBvbGxhbWEgc2VydmUuPC9wPgogICAgICAgICAgPC9kaXY+";
