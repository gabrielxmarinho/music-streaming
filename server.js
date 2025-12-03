// server.js
require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('./db');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const app = express();
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret';
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(cors());
app.use(helmet());
app.set('trust proxy', true);

app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200
}));

// Multer config
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    // grava com timestamp + originalname para evitar colisões
    const safe = Date.now() + '-' + file.originalname.replace(/\s+/g,'_');
    cb(null, safe);
  }
});
const upload = multer({ storage, limits: { fileSize: 200 * 1024 * 1024 } }); // até 200MB

/* -------------------------
   Helpers / Auth middleware
   ------------------------- */
function generateToken(user) {
  return jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
}

function authMiddleware(req, res, next) {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return res.status(401).json({ error: 'Token ausente' });
  const token = h.slice(7);
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token inválido' });
  }
}

/* -------------------------
   Auth routes
   ------------------------- */
app.post('/auth/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'username e password são obrigatórios' });

  const hash = await bcrypt.hash(password, 10);
  try {
    const stmt = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
    const info = stmt.run(username, hash);
    const user = { id: info.lastInsertRowid, username };
    const token = generateToken(user);
    res.json({ user, token });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'username já existe' });
    console.error(err);
    res.status(500).json({ error: 'erro interno' });
  }
});

app.post('/auth/login', async (req, res) => {
  const { username, password } = req.body;
  const row = db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?').get(username);
  if (!row) return res.status(401).json({ error: 'credenciais inválidas' });

  const ok = await bcrypt.compare(password, row.password_hash);
  if (!ok) return res.status(401).json({ error: 'credenciais inválidas' });

  const user = { id: row.id, username: row.username };
  const token = generateToken(user);
  res.json({ user, token });
});

/* -------------------------
   Upload track
   ------------------------- */
app.post('/tracks', authMiddleware, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'arquivo ausente (campo "file")' });

  // opcional: extrair metadata (duration) com ffprobe/mediainfo; aqui deixamos nulo
  const insert = db.prepare(`INSERT INTO tracks 
    (title, artist, album, filename, mime, size, uploader_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);

  // usar campos opcionais do body
  const title = req.body.title || req.file.originalname;
  const artist = req.body.artist || null;
  const album = req.body.album || null;

  const info = insert.run(title, artist, album, req.file.filename, req.file.mimetype, req.file.size, req.user.id);
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ track });
});

/* -------------------------
   List / Search tracks
   ------------------------- */
app.get('/tracks', (req, res) => {
  // suportar query params: q, limit, offset
  const q = (req.query.q || '').trim();
  let stmt;
  if (q) {
    stmt = db.prepare(`SELECT * FROM tracks WHERE title LIKE ? OR artist LIKE ? ORDER BY created_at DESC LIMIT ? OFFSET ?`);
    const like = `%${q}%`;
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const offset = parseInt(req.query.offset) || 0;
    const rows = stmt.all(like, like, limit, offset);
    return res.json({ results: rows });
  } else {
    stmt = db.prepare('SELECT * FROM tracks ORDER BY created_at DESC LIMIT ? OFFSET ?');
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const offset = parseInt(req.query.offset) || 0;
    const rows = stmt.all(limit, offset);
    return res.json({ results: rows });
  }
});

app.get('/tracks/:id', (req, res) => {
  const id = req.params.id;
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(id);
  if (!track) return res.status(404).json({ error: 'track não encontrada' });
  res.json(track);
});

/* -------------------------
   Streaming endpoint (Range support)
   ------------------------- */
app.get('/tracks/:id/stream', (req, res) => {
  const id = req.params.id;
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(id);
  if (!track) return res.status(404).json({ error: 'track não encontrada' });

  const filePath = path.join(UPLOAD_DIR, track.filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'arquivo não encontrado no servidor' });

  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;

  // Cabeçalhos comuns
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', track.mime || 'audio/mpeg');
  // evite caching problemático; em produção configurar CDN/caching adequado
  res.setHeader('Cache-Control', 'public, max-age=3600');

  if (range) {
    // Ex: "bytes=0-1023"
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
    if (start >= total || end >= total) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
      return;
    }

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', (end - start) + 1);
    const stream = fs.createReadStream(filePath, { start, end });
    stream.pipe(res);
  } else {
    // full stream
    res.setHeader('Content-Length', total);
    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  }
});

/* -------------------------
   Delete track (uploader only)
   ------------------------- */
app.delete('/tracks/:id', authMiddleware, (req, res) => {
  const id = req.params.id;
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(id);
  if (!track) return res.status(404).json({ error: 'track não encontrada' });
  if (track.uploader_id !== req.user.id) return res.status(403).json({ error: 'somente uploader pode deletar' });

  // remove arquivo e db row
  const filePath = path.join(UPLOAD_DIR, track.filename);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    db.prepare('DELETE FROM tracks WHERE id = ?').run(id);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'erro ao deletar' });
  }
});

/* -------------------------
   Health / root
   ------------------------- */
app.get('/', (req, res) => {
  res.json({ service: 'music-streaming', version: '0.1' });
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
