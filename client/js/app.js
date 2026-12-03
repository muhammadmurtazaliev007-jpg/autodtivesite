async function api(url, method = "GET", body = null) {
  const opts = {
    method,
    headers: {}
  };

  if (body) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, opts);

    let data;

    try {
      data = await response.json();
    } catch {
      data = {};
    }

    return data;
  } catch (error) {
    console.error("API error:", error);

    return {
      error: "Не удалось подключиться к серверу"
    };
  }
}


function esc(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    }[char])
  );
}


/* =========================
   НАВИГАЦИЯ
========================= */

async function initNav() {
  const el = document.getElementById("authNav");

  if (!el) return;

  const r = await api("/api/me");

  if (r.user) {
    el.innerHTML = `
      <a href="/profile.html">
        ${esc(r.user.name)}
      </a>
    `;
  } else {
    el.innerHTML = `
      <a href="/login.html">Войти</a>
    `;
  }
}


/* =========================
   ОБЪЯВЛЕНИЯ
========================= */

async function loadListings(params = {}, target = "latest") {
  const q = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value) {
      q.set(key, value);
    }
  }

  const url =
    "/api/listings" +
    (q.toString() ? "?" + q.toString() : "");

  const r = await api(url);

  renderCards(r.listings || [], target);
}


function renderCards(listings, target) {
  const el = document.getElementById(target);

  if (!el) return;

  if (!listings.length) {
    el.innerHTML = `
      <div class="form-card">
        <strong>Объявлений пока нет.</strong>
        <p class="muted">
          Попробуйте изменить параметры поиска.
        </p>
      </div>
    `;

    return;
  }

  el.innerHTML = listings.map(x => `
    <article class="card">

      <a href="/car.html?id=${x.id}">
        ${
          x.image
            ? `<img src="/uploads/${encodeURIComponent(x.image)}" alt="">`
            : `<div class="no-image">Нет фото</div>`
        }
      </a>

      <div class="card-body">

        <h3>
          ${esc(x.brand)} ${esc(x.model)}
        </h3>

        <div class="price">
          ${Number(x.price).toLocaleString("ru-RU")} ₽
        </div>

        <div class="muted">
          ${esc(x.year)} •
          ${Number(x.mileage).toLocaleString("ru-RU")} км
        </div>

        <div class="muted">
          ${esc(x.city)}
        </div>

        <p>
          <a
            class="btn"
            href="/car.html?id=${x.id}"
          >
            Подробнее
          </a>
        </p>

      </div>

    </article>
  `).join("");
}


/* =========================
   РЕГИСТРАЦИЯ
========================= */

function initRegister() {
  const registerForm = document.getElementById("register");

  if (!registerForm) return;

  registerForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const msg = document.getElementById("msg");
    const button = registerForm.querySelector("button");

    if (msg) {
      msg.textContent = "";
      msg.className = "";
    }

    if (button) {
      button.disabled = true;
      button.textContent = "Создание аккаунта...";
    }

    try {
      const formData = new FormData(registerForm);

      const data = {
        name: formData.get("name"),
        email: formData.get("email"),
        phone: formData.get("phone"),
        password: formData.get("password")
      };

      const result = await api(
        "/api/register",
        "POST",
        data
      );

      if (result.ok) {
        window.location.href = "/profile.html";
        return;
      }

      if (msg) {
        msg.textContent =
          result.error || "Не удалось создать аккаунт";

        msg.className = "error";
      }

    } catch (error) {

      console.error("Registration error:", error);

      if (msg) {
        msg.textContent =
          "Произошла ошибка. Попробуйте ещё раз.";

        msg.className = "error";
      }

    } finally {

      if (button) {
        button.disabled = false;
        button.textContent = "Создать аккаунт";
      }
    }
  });
}


/* =========================
   ВХОД
========================= */

function initLogin() {
  const loginForm = document.getElementById("login");

  if (!loginForm) return;

  loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const msg = document.getElementById("msg");
    const button = loginForm.querySelector("button");

    if (msg) {
      msg.textContent = "";
    }

    if (button) {
      button.disabled = true;
      button.textContent = "Вход...";
    }

    try {
      const formData = new FormData(loginForm);

      const data = {
        email: formData.get("email"),
        password: formData.get("password")
      };

      const result = await api(
        "/api/login",
        "POST",
        data
      );

      if (result.ok) {
        window.location.href = "/profile.html";
        return;
      }

      if (msg) {
        msg.textContent =
          result.error || "Неверный email или пароль";
      }

    } catch (error) {

      console.error("Login error:", error);

      if (msg) {
        msg.textContent =
          "Произошла ошибка. Попробуйте ещё раз.";
      }

    } finally {

      if (button) {
        button.disabled = false;
        button.textContent = "Войти";
      }
    }
  });
}


/* =========================
   ВЫХОД
========================= */

async function logout() {
  await api("/api/logout", "POST");

  window.location.href = "/";
}


/* =========================
   ЗАПУСК
========================= */

document.addEventListener("DOMContentLoaded", () => {
  initNav();
  initRegister();
  initLogin();
});
