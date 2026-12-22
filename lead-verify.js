/* Bot check and phone code for the quote form. The same file is used on every
   lead site; keep the copies identical.

   The form sends its lead with leadFetch(url, options) instead of fetch. It:
     1. adds the Cloudflare Turnstile token to the lead
     2. if the server asks for a phone code, shows the code box and waits
     3. if the bot check fails, lets the person try it again
   and then answers like fetch does, so the form's own code is unchanged. The
   server decides whether a code is needed (LEAD_PIN_SITES in Mission Control). */
(function () {
  'use strict';
  var SITEKEY = '0x4AAAAAAGs1T7B1JivRGqdW';
  var API = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=leadVerifyReady';
  var widget = null, waiting = [], asked = false;

  /* ── Turnstile ── */
  function load() {
    if (asked) return; asked = true;
    window.leadVerifyReady = render;
    var s = document.createElement('script'); s.src = API; s.async = true;
    document.head.appendChild(s);
  }
  function render() {
    var btn = document.getElementById('submitBtn');
    if (!btn || widget !== null || !window.turnstile) return;
    var box = document.createElement('div');
    box.id = 'lv-check'; box.style.cssText = 'margin:0 0 12px;min-width:0';
    btn.parentNode.insertBefore(box, btn);
    try {
      widget = window.turnstile.render(box, {
        sitekey: SITEKEY, theme: 'light', size: 'flexible', appearance: 'interaction-only',
        callback: function (t) { var w = waiting; waiting = []; w.forEach(function (f) { f(t); }); }
      });
    } catch (e) { console.warn('turnstile:', e); }
  }
  function token(ms) {
    return new Promise(function (done) {
      var now = '';
      try { now = widget !== null ? window.turnstile.getResponse(widget) || '' : ''; } catch (e) { /* not ready */ }
      if (now) return done(now);
      load();
      var t = setTimeout(function () { done(''); }, ms);
      waiting.push(function (v) { clearTimeout(t); done(v); });
    });
  }
  function reset() { try { if (widget !== null) window.turnstile.reset(widget); } catch (e) { /* gone */ } }

  /* Ready before they reach the button: start on their first tap or key press. */
  ['pointerdown', 'keydown'].forEach(function (ev) { window.addEventListener(ev, load, { once: true, passive: true }); });

  /* ── Box over the page ── */
  var CSS = '#lv{position:fixed;inset:0;z-index:2147483000;background:rgba(10,20,30,.6);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto}' +
    '#lv *{box-sizing:border-box}#lv .c{background:#fff;color:#1b2733;width:100%;max-width:380px;border-radius:16px;padding:26px 22px;text-align:center;font-family:inherit;box-shadow:0 20px 60px rgba(0,0,0,.3)}' +
    '#lv h2{font-size:21px;line-height:1.25;margin:0 0 8px;color:#1b2733;font-weight:800}#lv p{font-size:15px;line-height:1.5;margin:0 0 16px;color:#48586a}' +
    '#lv input{width:100%;height:56px;font-size:26px;letter-spacing:.35em;text-indent:.35em;text-align:center;border:2px solid #b9c4cf;border-radius:12px;background:#fff;color:#1b2733;font-family:inherit}' +
    '#lv input:focus{outline:3px solid #9cc7ff;border-color:#1f6feb}#lv .go{width:100%;min-height:52px;margin-top:12px;border:0;border-radius:12px;background:#0d6e4f;color:#fff;font:inherit;font-size:17px;font-weight:700;cursor:pointer}' +
    '#lv .go:disabled{opacity:.55;cursor:default}#lv .ln{display:block;width:100%;min-height:44px;margin-top:6px;background:none;border:0;color:#1f5fbf;font:inherit;font-size:15px;text-decoration:underline;cursor:pointer}' +
    '#lv .ln:disabled{color:#6b7885;text-decoration:none;cursor:default}#lv .m{min-height:22px;font-size:14px;margin:10px 0 0;color:#b42318}#lv .m.ok{color:#0d6e4f}#lv .t{display:flex;justify-content:center;min-height:65px;margin-bottom:8px}';
  function open(title, html) {
    if (!document.getElementById('lv-css')) {
      var st = document.createElement('style'); st.id = 'lv-css'; st.textContent = CSS; document.head.appendChild(st);
    }
    var d = document.createElement('div'); d.id = 'lv';
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'lv-h');
    d.innerHTML = '<div class="c"><h2 id="lv-h">' + title + '</h2>' + html + '<p class="m" role="status" aria-live="polite"></p></div>';
    var back = document.activeElement;
    d.addEventListener('keydown', function (e) {           /* keep Tab inside the box */
      if (e.key !== 'Tab') return;
      var f = d.querySelectorAll('input,button:not(:disabled)'); if (!f.length) return;
      var a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
    document.body.appendChild(d);
    return {
      q: function (s) { return d.querySelector(s); },
      say: function (t, ok) { var m = d.querySelector('.m'); m.className = 'm' + (ok ? ' ok' : ''); m.textContent = t; },
      close: function () { d.remove(); try { back.focus(); } catch (e) { /* gone */ } }
    };
  }
  function reply(obj) { return new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } }); }

  /* ── Phone code ── */
  var WORDS = {
    wrong_code: 'That code isn\'t right. Please check and try again.',
    expired: 'That code has expired. Tap "Send a new code".',
    too_many_tries: 'Too many tries. Tap "Send a new code".',
    too_soon: 'We just sent one. Please wait a moment.',
    no_more: 'We can\'t send any more codes to this number. If it\'s wrong, tap "Wrong number? Change it".',
    phone_limit: 'We can\'t send any more codes to this number today.',
    daily_limit: 'We can\'t send codes right now. Please try again later.'
  };
  /* Their corrected mobile, or '' if they go back to the code. */
  function askNumber() {
    return new Promise(function (done) {
      var b = open('What\'s your mobile number?', '<p>We\'ll text a new code to this number.</p>' +
        '<input id="lv-phone" style="letter-spacing:.04em" type="tel" inputmode="tel" autocomplete="tel" maxlength="16" aria-label="Mobile number">' +
        '<button type="button" class="go">Text me a code</button><button type="button" class="ln no">Back</button>');
      var inp = b.q('input');
      function go() {
        var n = inp.value.replace(/\D/g, '').replace(/^(00)?61/, '0').replace(/^00/, '0');
        if (!/^04\d{8}$/.test(n)) { b.say('Please enter an Australian mobile, like 0412 345 678.'); return inp.focus(); }
        b.close(); done(n);
      }
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
      b.q('.go').addEventListener('click', go);
      b.q('.no').addEventListener('click', function () { b.close(); done(''); });
      inp.focus();
    });
  }
  function askCode(url, headers, d, pause) {
    return new Promise(function (done) {
      var end = String(d.phone_end || '').replace(/\D/g, '');
      var b = open('Enter the code we texted you',
        '<p>We sent a 6-digit code to your mobile' + (end ? ' ending in <strong>' + end + '</strong>' : '') + '. It confirms your number so your installer can reach you.</p>' +
        '<input id="lv-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="6-digit code">' +
        '<button type="button" class="go">Confirm</button><button type="button" class="ln re">Send a new code</button>' +
        '<button type="button" class="ln no">Wrong number? Change it</button>');
      var inp = b.q('input'), go = b.q('.go'), re = b.q('.re'), busy = false, timer;
      function post(body) {
        return fetch(url.replace(/submit-lead$/, 'lead-pin'), { method: 'POST', headers: headers, body: JSON.stringify(body) })
          .then(function (r) { return r.json().catch(function () { return {}; }); });
      }
      function finish() { clearInterval(timer); b.close(); done(reply({ success: true })); }
      function wait(n) {
        clearInterval(timer); re.disabled = true;
        (function tick() {
          re.textContent = n > 0 ? 'Send a new code in ' + n + 's' : 'Send a new code';
          if (n-- <= 0) { clearInterval(timer); re.disabled = false; }
        })();
        timer = setInterval(function () {
          re.textContent = n > 0 ? 'Send a new code in ' + n + 's' : 'Send a new code';
          if (n-- <= 0) { clearInterval(timer); re.disabled = false; }
        }, 1000);
      }
      function check() {
        if (busy) return;
        if (inp.value.length !== 6) { b.say('Please enter all 6 digits.'); return inp.focus(); }
        busy = true; go.disabled = true; go.textContent = 'Checking…'; b.say('');
        post({ verify_id: d.verify_id, code: inp.value }).then(function (r) {
          if (r.success) return finish();
          b.say(WORDS[r.error] || 'Something went wrong. Please try again.');
          inp.value = '';
        }).catch(function () { b.say('We couldn\'t reach our server. Check your connection and try again.'); })
          .then(function () { busy = false; go.disabled = false; go.textContent = 'Confirm'; inp.focus(); });
      }
      inp.addEventListener('input', function () { inp.value = inp.value.replace(/\D/g, '').slice(0, 6); if (inp.value.length === 6) check(); });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') check(); });
      go.addEventListener('click', check);
      re.addEventListener('click', function () {
        re.disabled = true;
        post({ verify_id: d.verify_id, action: 'resend' }).then(function (r) {
          if (r.success) { b.say('New code sent.', true); inp.value = ''; inp.focus(); return wait(30); }
          b.say(WORDS[r.error] || 'We couldn\'t send a new code. Please try again.');
          if (r.error !== 'no_more' && r.error !== 'phone_limit' && r.error !== 'daily_limit') wait(10);
        }).catch(function () { b.say('We couldn\'t reach our server. Check your connection and try again.'); wait(5); });
      });
      /* No way past the code: a mistyped mobile gets corrected and texted instead. */
      b.q('.no').addEventListener('click', function () {
        clearInterval(timer); b.close();
        askNumber().then(function (p) { p ? done({ phone: p }) : askCode(url, headers, d, 5).then(done); });
      });
      wait(pause || 30); inp.focus();
    });
  }

  /* ── Bot check didn't pass: show it properly and let them do it ── */
  function askHuman() {
    return new Promise(function (done) {
      var b = open('One quick check', '<p>Please complete this check so we can send your request.</p><div class="t"></div><button type="button" class="ln no">Cancel</button>');
      var id = null, over = false;
      function end(t) { if (over) return; over = true; try { if (id !== null) window.turnstile.remove(id); } catch (e) { /* gone */ } b.close(); done(t); }
      b.q('.no').addEventListener('click', function () { end(''); }); b.q('.no').focus();
      var tries = 0; load();
      (function show() {
        if (over) return;
        if (!window.turnstile) { if (++tries > 40) return b.say('The check couldn\'t load. Turn off any ad blocker, then refresh and try again.'); return setTimeout(show, 250); }
        id = window.turnstile.render(b.q('.t'), { sitekey: SITEKEY, theme: 'light', callback: end,
          'error-callback': function () { b.say('The check had a problem. It will try again.'); } });
      })();
    });
  }

  /* ── Sending failed ──
     Some sites' forms show their thank-you screen whatever comes back. Their
     script tag has data-alert, and we tell the person here instead. */
  var ALERT = !!(document.currentScript && document.currentScript.hasAttribute('data-alert'));
  function failed(d) {
    if (!ALERT) return null;
    var why = d && d.error === 'invalid_phone' ? 'That doesn\'t look like a real Australian mobile number.'
      : d && d.error === 'too_many_requests' ? 'There have been too many requests from your connection. Please try again in an hour.'
      : 'Something went wrong and your request wasn\'t sent.';
    var b = open('We couldn\'t send that', '<p>' + why + '</p><button type="button" class="go">Start again</button>');
    b.q('.go').addEventListener('click', function () { location.reload(); }); b.q('.go').focus();
    return new Promise(function () { /* stay on this message */ });
  }

  window.leadFetch = async function (url, options) {
    var payload = JSON.parse(options.body), headers = options.headers;
    var t = await token(8000);
    for (var i = 0; ; i++) {
      if (t) payload.cf_turnstile_response = t; else delete payload.cf_turnstile_response;
      var res;
      try { res = await fetch(url, Object.assign({}, options, { body: JSON.stringify(payload) })); }
      catch (e) { if (ALERT) return failed(null); throw e; }
      var d = await res.clone().json().catch(function () { return {}; });
      /* A token works once. A wrong phone number is caught before it's used. */
      if (res.ok || res.status === 403) reset();
      if (d && d.verify && d.verify_id) {
        var a = await askCode(url, headers, d);
        if (a instanceof Response) return a;
        payload.phone = a.phone; i = -1;                   /* corrected mobile: send again */
        t = await token(8000); continue;
      }
      if (res.status !== 403 || !d || d.error !== 'not_allowed' || i >= 3) return (!res.ok && failed(d)) || res;
      t = await askHuman();
      if (!t) return failed(d) || res;
    }
  };
})();
