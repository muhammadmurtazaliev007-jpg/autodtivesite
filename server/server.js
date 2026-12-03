const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const multer = require("multer");

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const UPLOAD_DIR = path.join(ROOT, "uploads");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, "prodai-avto-tut.db"));
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_admin INTEGER NOT NULL DEFAULT 0,
  is_blocked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  year INTEGER NOT NULL,
  mileage INTEGER NOT NULL,
  price INTEGER NOT NULL,
  fuel TEXT NOT NULL,
  transmission TEXT NOT NULL,
  drive TEXT NOT NULL,
  body TEXT NOT NULL,
  city TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS listing_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL,
  filename TEXT NOT NULL,
  FOREIGN KEY(listing_id) REFERENCES listings(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL,
  listing_id INTEGER NOT NULL,
  PRIMARY KEY(user_id, listing_id),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(listing_id) REFERENCES listings(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL,
  user_id INTEGER,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(listing_id) REFERENCES listings(id)
);
`);

app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false
});
app.use("/api", apiLimiter);

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, crypto.randomUUID() + ext);
    }
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 10 },
  fileFilter: (_, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    cb(null, allowed.includes(file.mimetype));
  }
});

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || "";
  raw.split(";").forEach(part => {
    const i = part.indexOf("=");
    if (i > -1) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1));
  });
  return out;
}

function auth(req, res, next) {
  const token = parseCookies(req).session;
  if (!token) return res.status(401).json({ error: "Требуется вход" });

  const row = db.prepare(`
    SELECT u.* FROM sessions s
    JOIN users u ON u.id=s.user_id
    WHERE s.token=? AND s.expires_at>?
  `).get(token, Date.now());

  if (!row || row.is_blocked) return res.status(401).json({ error: "Сессия недействительна" });
  req.user = row;
  req.sessionToken = token;
  next();
}

function optionalAuth(req, _, next) {
  const token = parseCookies(req).session;
  if (token) {
    const row = db.prepare(`
      SELECT u.* FROM sessions s
      JOIN users u ON u.id=s.user_id
      WHERE s.token=? AND s.expires_at>?
    `).get(token, Date.now());
    if (row && !row.is_blocked) req.user = row;
  }
  next();
}

function cleanText(value, max=5000) {
  return String(value || "").trim().slice(0, max);
}

app.use("/uploads", express.static(UPLOAD_DIR));
app.use(express.static(path.join(ROOT, "client")));

app.get("/api/me", optionalAuth, (req, res) => {
  if (!req.user) return res.json({ user: null });
  res.json({
    user: {
      id: req.user.id,
      name: req.user.name,
      email: req.user.email,
      phone: req.user.phone,
      isAdmin: !!req.user.is_admin
    }
  });
});

app.post("/api/register", async (req, res) => {
  const email = cleanText(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || "");
  const name = cleanText(req.body.name, 80);
  const phone = cleanText(req.body.phone, 40);

  if (!email || !email.includes("@")) return res.status(400).json({ error: "Введите корректный email" });
  if (password.length < 8) return res.status(400).json({ error: "Пароль должен быть не короче 8 символов" });
  if (!name) return res.status(400).json({ error: "Введите имя" });

  try {
    const hash = await bcrypt.hash(password, 12);
    const result = db.prepare("INSERT INTO users(email,password_hash,name,phone) VALUES(?,?,?,?)")
      .run(email, hash, name, phone || null);

    const token = crypto.randomBytes(48).toString("hex");
    db.prepare("INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)")
      .run(token, result.lastInsertRowid, Date.now() + 30*24*60*60*1000);

    res.cookie = undefined;
    res.setHeader("Set-Cookie", `session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`);
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: "Пользователь с таким email уже существует" });
  }
});

app.post("/api/login", async (req, res) => {
  const email = cleanText(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || "");
  const user = db.prepare("SELECT * FROM users WHERE email=?").get(email);

  if (!user || user.is_blocked || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: "Неверный email или пароль" });
  }

  const token = crypto.randomBytes(48).toString("hex");
  db.prepare("INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)")
    .run(token, user.id, Date.now() + 30*24*60*60*1000);

  res.setHeader("Set-Cookie", `session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`);
  res.json({ ok: true });
});

app.post("/api/logout", optionalAuth, (req, res) => {
  const token = parseCookies(req).session;
  if (token) db.prepare("DELETE FROM sessions WHERE token=?").run(token);
  res.setHeader("Set-Cookie", "session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
  res.json({ ok: true });
});

app.get("/api/listings", optionalAuth, (req, res) => {
  const where = ["l.status='published'"];
  const params = [];

  const q = cleanText(req.query.q, 100);
  if (q) {
    where.push("(l.brand LIKE ? OR l.model LIKE ? OR l.city LIKE ?)");
    const x = `%${q}%`; params.push(x,x,x);
  }
  if (req.query.brand) { where.push("l.brand=?"); params.push(cleanText(req.query.brand,60)); }
  if (req.query.city) { where.push("l.city=?"); params.push(cleanText(req.query.city,100)); }
  if (req.query.minPrice) { where.push("l.price>=?"); params.push(Number(req.query.minPrice)); }
  if (req.query.maxPrice) { where.push("l.price<=?"); params.push(Number(req.query.maxPrice)); }
  if (req.query.minYear) { where.push("l.year>=?"); params.push(Number(req.query.minYear)); }
  if (req.query.maxYear) { where.push("l.year<=?"); params.push(Number(req.query.maxYear)); }

  const rows = db.prepare(`
    SELECT l.*, u.name AS seller_name,
      (SELECT filename FROM listing_images WHERE listing_id=l.id ORDER BY id LIMIT 1) AS image,
      EXISTS(SELECT 1 FROM favorites f WHERE f.user_id=? AND f.listing_id=l.id) AS favorite
    FROM listings l
    JOIN users u ON u.id=l.user_id
    WHERE ${where.join(" AND ")}
    ORDER BY l.id DESC
    LIMIT 100
  `).all(req.user?.id || 0, ...params);

  res.json({ listings: rows });
});

app.get("/api/listings/:id", optionalAuth, (req, res) => {
  const listing = db.prepare(`
    SELECT l.*, u.name AS seller_name, u.created_at AS seller_since
    FROM listings l JOIN users u ON u.id=l.user_id
    WHERE l.id=? AND l.status='published'
  `).get(Number(req.params.id));

  if (!listing) return res.status(404).json({ error: "Объявление не найдено" });

  listing.images = db.prepare("SELECT filename FROM listing_images WHERE listing_id=? ORDER BY id")
    .all(listing.id).map(x => `/uploads/${x.filename}`);

  listing.favorite = !!db.prepare("SELECT 1 FROM favorites WHERE user_id=? AND listing_id=?")
    .get(req.user?.id || 0, listing.id);

  res.json({ listing });
});

app.post("/api/listings", auth, upload.array("images", 10), (req, res) => {
  const b = req.body;
  const brand = cleanText(b.brand, 60);
  const model = cleanText(b.model, 80);
  const year = Number(b.year);
  const mileage = Number(b.mileage);
  const price = Number(b.price);
  const fuel = cleanText(b.fuel, 40);
  const transmission = cleanText(b.transmission, 40);
  const drive = cleanText(b.drive, 40);
  const body = cleanText(b.body, 40);
  const city = cleanText(b.city, 100);
  const description = cleanText(b.description, 5000);

  if (!brand || !model || !year || !mileage || !price || !fuel || !transmission || !drive || !body || !city || !description) {
    return res.status(400).json({ error: "Заполните все обязательные поля" });
  }
  if (year < 1900 || year > new Date().getFullYear()+1) return res.status(400).json({ error: "Некорректный год" });
  if (mileage < 0 || price < 0) return res.status(400).json({ error: "Некорректные числовые значения" });

  const tx = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO listings(user_id,brand,model,year,mileage,price,fuel,transmission,drive,body,city,description)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(req.user.id, brand, model, year, mileage, price, fuel, transmission, drive, body, city, description);

    const stmt = db.prepare("INSERT INTO listing_images(listing_id,filename) VALUES(?,?)");
    for (const file of req.files || []) stmt.run(result.lastInsertRowid, file.filename);
    return result.lastInsertRowid;
  });

  res.json({ ok: true, id: tx });
});

app.get("/api/my-listings", auth, (req, res) => {
  const rows = db.prepare(`
    SELECT l.*,
      (SELECT filename FROM listing_images WHERE listing_id=l.id ORDER BY id LIMIT 1) AS image
    FROM listings l WHERE l.user_id=? ORDER BY l.id DESC
  `).all(req.user.id);
  res.json({ listings: rows });
});

app.post("/api/favorites/:id", auth, (req, res) => {
  const id = Number(req.params.id);
  const exists = db.prepare("SELECT 1 FROM favorites WHERE user_id=? AND listing_id=?").get(req.user.id, id);
  if (exists) db.prepare("DELETE FROM favorites WHERE user_id=? AND listing_id=?").run(req.user.id, id);
  else db.prepare("INSERT OR IGNORE INTO favorites(user_id,listing_id) VALUES(?,?)").run(req.user.id, id);
  res.json({ favorite: !exists });
});

app.post("/api/reports", auth, (req, res) => {
  const listingId = Number(req.body.listingId);
  const reason = cleanText(req.body.reason, 200);
  if (!listingId || !reason) return res.status(400).json({ error: "Недостаточно данных" });
  db.prepare("INSERT INTO reports(listing_id,user_id,reason) VALUES(?,?,?)").run(listingId, req.user.id, reason);
  res.json({ ok: true });
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: "Ошибка загрузки фотографий: " + err.message });
  res.status(500).json({ error: "Внутренняя ошибка сервера" });
});

app.listen(PORT, () => {
  console.log(`Продай Авто Тут запущен: http://localhost:${PORT}`);
});
