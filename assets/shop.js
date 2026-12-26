(function () {
  var API_BASE = "https://bt2-shop-api.onrender.com";
  var TOKEN_KEY = "bt2_shop_token";
  var currentUser = null;
  var stockData = null;
  var selectedDur = "12h";
  var selectedQrAmt = 25000;
  var lastBalance = null;
  var pollTimer = null;
  var regCaptchaId = "";
  var captchaSeq = 0;

  function loadCaptcha(attempt) {
    var svgBox = document.getElementById("reg-captcha-svg");
    var inp = document.getElementById("reg-captcha");
    if (!svgBox) return;
    attempt = attempt || 0;
    if (attempt === 0 && inp) inp.value = "";
    var seq = ++captchaSeq;
    svgBox.style.cursor = "pointer";
    svgBox.title = "Bấm để đổi mã Capcha";
    svgBox.innerHTML = '<span style="font-size:12px;color:#98a3b3;">' +
      (attempt === 0 ? "Đang tải mã..." : "Đang kết nối...") + "</span>";
    api("/api/captcha", { timeoutMs: 12000 }).then(function (res) {
      if (seq !== captchaSeq) return;
      if (res.data && res.data.ok && res.data.svg) {
        regCaptchaId = res.data.captcha_id;
        svgBox.innerHTML = res.data.svg;
        return;
      }
      if (res.status >= 500 && attempt < 4) {
        setTimeout(function () { if (seq === captchaSeq) loadCaptcha(attempt + 1); }, 1500 + attempt * 1000);
        return;
      }
      svgBox.innerHTML = '<span style="font-size:11.5px;color:#ffb8b8;">Bấm để tải lại</span>';
    }).catch(function () {
      if (seq !== captchaSeq) return;
      if (attempt < 4) {
        svgBox.innerHTML = '<span style="font-size:12px;color:#98a3b3;">Đang khởi động...</span>';
        setTimeout(function () { if (seq === captchaSeq) loadCaptcha(attempt + 1); }, 1500 + attempt * 1000);
        return;
      }
      svgBox.innerHTML = '<span style="font-size:11.5px;color:#ffb8b8;">Bấm để tải lại</span>';
    });
  }

  function fmtMoney(v) {
    return Number(v || 0).toLocaleString("vi-VN") + "đ";
  }

  function getToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ""; } catch (e) { return ""; }
  }

  function setToken(tok) {
    try {
      if (tok) localStorage.setItem(TOKEN_KEY, tok);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (e) {}
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    var tok = getToken();
    if (tok) headers["Authorization"] = "Bearer " + tok;
    if (opts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
    opts.headers = headers;
    var url = (path.indexOf("http") === 0) ? path : (API_BASE + path);
    var timeoutMs = opts.timeoutMs || 35000;
    var controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timerId = null;
    if (controller) {
      opts.signal = controller.signal;
      timerId = setTimeout(function () { controller.abort(); }, timeoutMs);
    }
    return fetch(url, opts).then(function (r) {
      if (timerId) clearTimeout(timerId);
      return r.text().then(function (txt) {
        var data = {};
        try { data = JSON.parse(txt); } catch (e) { data = { ok: false, error: txt || "Lỗi máy chủ." }; }
        return { status: r.status, data: data };
      });
    }, function (err) {
      if (timerId) clearTimeout(timerId);
      throw err;
    });
  }

  function updateNavUserArea() {
    var area = document.getElementById("nav-user-area");
    if (!area) return;
    if (currentUser) {
      var onAcc = window.location.pathname.indexOf("tai-khoan.html") !== -1;
      area.innerHTML =
        '<a class="wallet-pill" href="tai-khoan.html">' +
        '<span>' + escapeHtml(currentUser.username) + '</span>' +
        '<span class="wallet-bal">' + fmtMoney(currentUser.balance) + '</span>' +
        '</a>' +
        (onAcc ? '' : '<a class="nav-cta" href="tai-khoan.html">Nạp &amp; Mua Key</a>');
    } else {
      area.innerHTML = '<a class="nav-cta" href="tai-khoan.html">Đăng nhập / Đăng ký</a>';
    }
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function copyText(txt, btn) {
    if (!navigator.clipboard || !navigator.clipboard.writeText) return;
    navigator.clipboard.writeText(txt).then(function () {
      if (!btn) return;
      var old = btn.textContent;
      btn.textContent = "Đã copy";
      setTimeout(function () { btn.textContent = old; }, 1400);
    });
  }

  function showBoxMsg(elId, text, isOk) {
    var el = document.getElementById(elId);
    if (!el) return;
    el.textContent = text;
    el.className = "alert " + (isOk ? "alert-ok" : "alert-err");
  }

  function hideBoxMsg(elId) {
    var el = document.getElementById(elId);
    if (el) el.className = "alert hidden";
  }

  function updateQr() {
    if (!currentUser) return;
    var syntax = "NAP " + currentUser.username;
    var img = document.getElementById("vietqr-img");
    if (!img) return;
    var url = "https://img.vietqr.io/image/MB-0338882641-compact2.png?addInfo=" +
      encodeURIComponent(syntax) + "&accountName=" + encodeURIComponent("TRUONG HOANG PHU");
    if (selectedQrAmt > 0) url += "&amount=" + selectedQrAmt;
    if (img.dataset.qrUrl !== url) {
      img.dataset.qrUrl = url;
      img.src = url;
    }
  }

  function renderStock() {
    var prodEl = document.getElementById("buy-product");
    if (!prodEl || !stockData) return;
    var p = prodEl.value;
    var map = stockData[p] || {};
    ["12h", "1d", "30d"].forEach(function (d) {
      var el = document.getElementById("stock-" + d);
      if (el) el.textContent = "Còn: " + (map[d] != null ? map[d] : 0) + " key";
    });
  }

  function renderDashboard(payload) {
    currentUser = payload.user;
    updateNavUserArea();

    var authView = document.getElementById("auth-view");
    var dashView = document.getElementById("dash-view");
    if (!authView || !dashView) return;

    authView.classList.add("hidden");
    dashView.classList.remove("hidden");

    var syntax = "NAP " + currentUser.username;
    document.getElementById("dash-username").textContent = currentUser.username;
    document.getElementById("dash-syntax").textContent = syntax;
    document.getElementById("dash-balance").textContent = fmtMoney(currentUser.balance);
    document.getElementById("box-syntax").textContent = syntax;
    document.getElementById("box-user-note").textContent = currentUser.username;
    document.getElementById("box-example").textContent = currentUser.username;
    document.getElementById("copy-nap-val").textContent = syntax;

    if (lastBalance !== null && currentUser.balance > lastBalance) {
      var diff = currentUser.balance - lastBalance;
      showBoxMsg("dash-alert", "Nạp tiền thành công! Số dư vừa cộng +" + fmtMoney(diff) + ".", true);
    }
    lastBalance = currentUser.balance;

    updateQr();

    var oBody = document.getElementById("orders-tbody");
    var orders = payload.orders || [];
    if (orders.length === 0) {
      oBody.innerHTML = '<tr><td colspan="4" style="color: var(--muted);">Chưa có đơn hàng nào.</td></tr>';
    } else {
      oBody.innerHTML = orders.map(function (o) {
        var pname = o.product === "bt2_esp" ? "BT2 ESP" : "BT2 AimBody";
        return '<tr>' +
          '<td>' + pname + '</td>' +
          '<td>' + escapeHtml(o.duration) + '</td>' +
          '<td><code>' + escapeHtml(o.license_key) + '</code></td>' +
          '<td><button type="button" class="btn-mini" data-copy="' + escapeHtml(o.license_key) + '">Copy</button></td>' +
          '</tr>';
      }).join("");
    }

    var dBody = document.getElementById("deposits-tbody");
    var deposits = payload.deposits || [];
    if (deposits.length === 0) {
      dBody.innerHTML = '<tr><td colspan="4" style="color: var(--muted);">Chưa có giao dịch nạp nào.</td></tr>';
    } else {
      dBody.innerHTML = deposits.map(function (d) {
        var stLabel = d.status === "manual_credited" ? "Admin duyệt" : "Đã cộng";
        return '<tr>' +
          '<td><code>' + escapeHtml(d.bank_tx_id) + '</code></td>' +
          '<td>' + fmtMoney(d.amount) + '</td>' +
          '<td>' + escapeHtml(d.content) + '</td>' +
          '<td class="badge-ok">' + stLabel + '</td>' +
          '</tr>';
      }).join("");
    }
  }

  function refreshMe() {
    var tok = getToken();
    if (!tok) {
      currentUser = null;
      lastBalance = null;
      updateNavUserArea();
      var authView = document.getElementById("auth-view");
      var dashView = document.getElementById("dash-view");
      if (authView && dashView) {
        authView.classList.remove("hidden");
        dashView.classList.add("hidden");
      }
      return Promise.resolve();
    }
    return api("/api/me").then(function (res) {
      if (!res.data || !res.data.ok) {
        if (res.status === 401 || res.status === 403) {
          setToken("");
          currentUser = null;
          lastBalance = null;
          updateNavUserArea();
          if (document.getElementById("auth-view")) loadCaptcha(0);
        }
        return;
      }
      renderDashboard(res.data);
    }).catch(function () {});
  }

  function refreshStock() {
    return api("/api/stock").then(function (res) {
      if (res.data && res.data.ok) {
        stockData = res.data.stock;
        renderStock();
      }
    }).catch(function () {});
  }

  function bindEvents() {
    document.addEventListener("click", function (ev) {
      var cp = ev.target.getAttribute && ev.target.getAttribute("data-copy");
      if (cp) copyText(cp, ev.target);
    });

    var copyNapBtn = document.getElementById("copy-nap-btn");
    if (copyNapBtn) {
      copyNapBtn.addEventListener("click", function () {
        if (currentUser) copyText("NAP " + currentUser.username, copyNapBtn);
      });
    }

    var copyDispBtn = document.getElementById("copy-dispensed-btn");
    if (copyDispBtn) {
      copyDispBtn.addEventListener("click", function () {
        var k = document.getElementById("dispensed-key").textContent;
        copyText(k, copyDispBtn);
      });
    }

    var authTabs = document.querySelectorAll("[data-auth-tab]");
    function switchAuthTab(target) {
      authTabs.forEach(function (b) {
        var act = b.getAttribute("data-auth-tab") === target;
        b.classList.toggle("active", act);
        b.setAttribute("aria-selected", act ? "true" : "false");
      });
      hideBoxMsg("auth-msg");
      document.getElementById("login-form").classList.toggle("hidden", target !== "login");
      document.getElementById("register-form").classList.toggle("hidden", target !== "register");
      if (target === "register") loadCaptcha();
    }
    authTabs.forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchAuthTab(btn.getAttribute("data-auth-tab"));
      });
    });
    document.querySelectorAll("[data-switch-auth]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchAuthTab(btn.getAttribute("data-switch-auth"));
      });
    });
    document.querySelectorAll("[data-refresh-captcha]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        loadCaptcha(0);
      });
    });
    var capBox = document.getElementById("reg-captcha-svg");
    if (capBox) {
      capBox.addEventListener("click", function () {
        loadCaptcha(0);
      });
    }

    document.querySelectorAll("[data-pw-for]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var inp = document.getElementById(btn.getAttribute("data-pw-for"));
        if (!inp) return;
        var show = inp.type === "password";
        inp.type = show ? "text" : "password";
        btn.textContent = show ? "Ẩn" : "Hiện";
      });
    });

    var loginForm = document.getElementById("login-form");
    if (loginForm) {
      loginForm.addEventListener("submit", function (e) {
        e.preventDefault();
        hideBoxMsg("auth-msg");
        var u = document.getElementById("login-user").value.trim();
        var p = document.getElementById("login-pass").value;
        api("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ username: u, password: p })
        }).then(function (res) {
          if (!res.data.ok) {
            showBoxMsg("auth-msg", res.data.error || "Đăng nhập thất bại.", false);
            return;
          }
          setToken(res.data.token);
          lastBalance = res.data.user.balance;
          refreshMe();
          refreshStock();
        }).catch(function () {
          showBoxMsg("auth-msg", "Không kết nối được máy chủ (hệ thống có thể đang khởi động lại trong 15–30 giây).", false);
        });
      });
    }

    var regForm = document.getElementById("register-form");
    if (regForm) {
      regForm.addEventListener("submit", function (e) {
        e.preventDefault();
        hideBoxMsg("auth-msg");
        var u = document.getElementById("reg-user").value.trim();
        var p1 = document.getElementById("reg-pass").value;
        var p2 = document.getElementById("reg-pass2").value;
        var cc = document.getElementById("reg-captcha").value.trim();
        if (!/^[a-zA-Z0-9_]{4,24}$/.test(u)) {
          showBoxMsg("auth-msg", "Tên tài khoản phải 4–24 ký tự gồm chữ không dấu, số và dấu _ (không khoảng trắng).", false);
          return;
        }
        if (p1.length < 6) {
          showBoxMsg("auth-msg", "Mật khẩu phải từ 6 ký tự trở lên.", false);
          return;
        }
        if (p1 !== p2) {
          showBoxMsg("auth-msg", "Mật khẩu nhập lại chưa khớp.", false);
          return;
        }
        api("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ username: u, password: p1, captcha_id: regCaptchaId, captcha_code: cc })
        }).then(function (res) {
          if (!res.data.ok) {
            showBoxMsg("auth-msg", res.data.error || "Đăng ký thất bại.", false);
            loadCaptcha();
            return;
          }
          setToken(res.data.token);
          lastBalance = 0;
          refreshMe();
          refreshStock();
        }).catch(function () {
          showBoxMsg("auth-msg", "Không kết nối được máy chủ (thử lại sau ít giây).", false);
        });
      });
    }

    var logoutBtn = document.getElementById("logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", function () {
        setToken("");
        lastBalance = null;
        currentUser = null;
        refreshMe();
        loadCaptcha();
      });
    }

    var chips = document.querySelectorAll("[data-qr-amt]");
    chips.forEach(function (c) {
      c.addEventListener("click", function () {
        chips.forEach(function (x) { x.classList.toggle("active", x === c); });
        selectedQrAmt = parseInt(c.getAttribute("data-qr-amt"), 10) || 0;
        updateQr();
      });
    });

    var prodEl = document.getElementById("buy-product");
    if (prodEl) prodEl.addEventListener("change", renderStock);

    var pkgBtns = document.querySelectorAll("[data-dur]");
    pkgBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        pkgBtns.forEach(function (x) { x.classList.toggle("active", x === b); });
        selectedDur = b.getAttribute("data-dur");
      });
    });

    var buyBtn = document.getElementById("buy-now-btn");
    if (buyBtn) {
      buyBtn.addEventListener("click", function () {
        hideBoxMsg("dash-alert");
        var prod = document.getElementById("buy-product").value;
        buyBtn.disabled = true;
        api("/api/buy", { method: "POST", body: JSON.stringify({ product: prod, duration: selectedDur }) })
          .then(function (res) {
            buyBtn.disabled = false;
            if (!res.data.ok) {
              showBoxMsg("dash-alert", res.data.error || "Mua key thất bại.", false);
              return;
            }
            document.getElementById("dispensed-key").textContent = res.data.license_key;
            document.getElementById("dispensed-box").classList.remove("hidden");
            lastBalance = res.data.new_balance;
            showBoxMsg("dash-alert", "Mua key thành công! Đã trừ " + fmtMoney(res.data.price) + ".", true);
            refreshMe();
            refreshStock();
          })
          .catch(function () {
            buyBtn.disabled = false;
            showBoxMsg("dash-alert", "Mất kết nối tới máy chủ thanh toán.", false);
          });
      });
    }
  }

  var activeScrollRaf = null;

  function cancelActiveScroll() {
    if (activeScrollRaf !== null) {
      cancelAnimationFrame(activeScrollRaf);
      activeScrollRaf = null;
    }
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function smoothScrollToElement(targetEl) {
    if (!targetEl) return;
    cancelActiveScroll();
    var header = document.querySelector(".topbar");
    var offset = header ? header.getBoundingClientRect().height + 8 : 72;
    var startY = window.scrollY || window.pageYOffset || 0;
    var maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    var destY = Math.min(maxScroll, Math.max(0, startY + targetEl.getBoundingClientRect().top - offset));
    var distance = Math.abs(destY - startY);
    if (distance < 4) return;

    var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      window.scrollTo({ top: destY, behavior: "instant" });
      return;
    }

    var duration = Math.min(780, Math.max(460, Math.round(distance * 0.55)));
    var startTime = null;

    function step(now) {
      if (startTime === null) startTime = now;
      var progress = Math.min(1, (now - startTime) / duration);
      var eased = easeInOutCubic(progress);
      window.scrollTo({ top: startY + (destY - startY) * eased, behavior: "instant" });
      if (progress < 1) {
        activeScrollRaf = requestAnimationFrame(step);
      } else {
        activeScrollRaf = null;
      }
    }

    activeScrollRaf = requestAnimationFrame(step);
  }

  function setupSmoothAnchors() {
    window.addEventListener("wheel", cancelActiveScroll, { passive: true });
    window.addEventListener("touchstart", cancelActiveScroll, { passive: true });
    window.addEventListener("keydown", cancelActiveScroll, { passive: true });
    document.addEventListener("click", function (e) {
      var link = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!link) return;
      var hash = link.getAttribute("href");
      if (!hash || hash === "#") return;
      var targetEl = document.getElementById(hash.slice(1));
      if (!targetEl) return;
      e.preventDefault();
      if (window.history && window.history.pushState) {
        window.history.pushState(null, "", hash);
      }
      smoothScrollToElement(targetEl);
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    setupSmoothAnchors();
    bindEvents();
    refreshMe();
    if (document.getElementById("auth-view")) {
      if (!getToken()) loadCaptcha(0);
    } else {
      api("/api/health", { timeoutMs: 12000 }).catch(function () {});
    }
    if (document.getElementById("dash-view")) {
      refreshStock();
      pollTimer = setInterval(function () {
        if (getToken()) refreshMe();
      }, 4000);
    }
  });
})();
