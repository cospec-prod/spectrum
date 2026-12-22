-- Spectrum database schema (Cloudflare D1 / SQLite)
-- Times are Unix milliseconds. Money is in paise (₹1 = 100 paise).

PRAGMA foreign_keys = ON;

-- ---------- accounts ----------
CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT UNIQUE COLLATE NOCASE,
  phone         TEXT UNIQUE,              -- E.164, e.g. +919876543210
  phone_hash    TEXT,                     -- SHA-256 of phone, for hide-from-contacts
  pass_hash     TEXT NOT NULL,
  pass_salt     TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user',      -- user | admin
  status        TEXT NOT NULL DEFAULT 'active',    -- active | banned | deleted
  email_verified INTEGER NOT NULL DEFAULT 0,
  phone_verified INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  last_seen     INTEGER
);
CREATE INDEX users_phone_hash ON users(phone_hash);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX sessions_user ON sessions(user_id);

-- one-time codes (password reset, verification)
CREATE TABLE codes (
  target     TEXT NOT NULL,              -- email or phone
  purpose    TEXT NOT NULL,              -- reset | verify
  code_hash  TEXT NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (target, purpose)
);

-- simple rate limiting buckets
CREATE TABLE rate_limits (
  key      TEXT PRIMARY KEY,
  count    INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

-- ---------- profile (every registration answer) ----------
CREATE TABLE profiles (
  user_id        TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  alias          TEXT,                    -- shown instead of name when closeted
  username       TEXT UNIQUE COLLATE NOCASE,
  dob            TEXT NOT NULL,           -- YYYY-MM-DD
  city           TEXT,
  area           TEXT,                    -- neighbourhood
  lat            REAL,
  lng            REAL,
  gender         TEXT,                    -- gay man, lesbian woman, trans woman, ... (from options)
  gender_custom  TEXT,
  pronouns       TEXT,
  orientation    TEXT,
  out_since      INTEGER,                 -- year they came out / knew
  out_to         TEXT,                    -- everyone | friends | family | few | nobody
  visibility     TEXT NOT NULL DEFAULT 'out',   -- out | closeted
  rel_status     TEXT,                    -- single | dating | relationship | married | complicated
  rel_style      TEXT,                    -- monogamous | open | poly | figuring_out
  partner_on_app TEXT,                    -- user id of partner (couple space), optional
  looking_for    TEXT NOT NULL DEFAULT '["friends"]',   -- JSON: friends, activity, dating, casual, community
  show_me        TEXT NOT NULL DEFAULT '[]',            -- JSON: genders to see in Unwind
  age_min        INTEGER NOT NULL DEFAULT 18,
  age_max        INTEGER NOT NULL DEFAULT 60,
  max_km         INTEGER NOT NULL DEFAULT 50,
  height_cm      INTEGER,
  languages      TEXT NOT NULL DEFAULT '[]',
  education      TEXT,
  job_title      TEXT,
  company        TEXT,
  religion       TEXT,
  diet           TEXT,
  drinking       TEXT,
  smoking        TEXT,
  workout        TEXT,
  pets           TEXT,
  kids           TEXT,
  zodiac         TEXT,
  personality    TEXT,
  bio            TEXT,
  prompts        TEXT NOT NULL DEFAULT '[]',   -- JSON [{q, a}]
  interests      TEXT NOT NULL DEFAULT '[]',
  activities     TEXT NOT NULL DEFAULT '[]',
  house          TEXT,                    -- gulabi | kesari | neel | hara
  instagram      TEXT,
  show_distance  INTEGER NOT NULL DEFAULT 1,
  show_age       INTEGER NOT NULL DEFAULT 1,
  hide_contacts  INTEGER NOT NULL DEFAULT 0,
  incognito      INTEGER NOT NULL DEFAULT 0,   -- only people you liked can see you in Unwind
  verified       INTEGER NOT NULL DEFAULT 0,
  verify_status  TEXT,                    -- pending | approved | rejected
  host_status    TEXT,                    -- pending | approved (can host paid plans)
  glitter        INTEGER NOT NULL DEFAULT 0,
  updated_at     INTEGER NOT NULL
);
CREATE INDEX profiles_city ON profiles(city);
CREATE INDEX profiles_geo ON profiles(lat, lng);

-- uploaded files (photos, posts, reels, plan covers, selfies)
CREATE TABLE media (
  key        TEXT PRIMARY KEY,
  owner_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    TEXT NOT NULL,               -- photo | post | reel | plan | selfie | chat
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE photos (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_key  TEXT NOT NULL REFERENCES media(key) ON DELETE CASCADE,
  pos        INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX photos_user ON photos(user_id, pos);

-- hashed phone numbers from a user's address book
CREATE TABLE contact_hashes (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_hash TEXT NOT NULL,
  PRIMARY KEY (user_id, phone_hash)
);
CREATE INDEX contact_hashes_hash ON contact_hashes(phone_hash);

-- ---------- Unwind + Connect ----------
-- mode: friends | activity (Connect), dating | casual (Unwind)
CREATE TABLE likes (
  from_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode       TEXT NOT NULL,
  comment    TEXT,
  crush      INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (from_id, to_id, mode)
);
CREATE INDEX likes_to ON likes(to_id, mode);

CREATE TABLE passes (
  from_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (from_id, to_id, mode)
);

CREATE TABLE matches (
  id         TEXT PRIMARY KEY,
  user_a     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- smaller id
  user_b     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode       TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'active',   -- active | ended
  created_at INTEGER NOT NULL,
  UNIQUE (user_a, user_b, mode)
);
CREATE INDEX matches_a ON matches(user_a);
CREATE INDEX matches_b ON matches(user_b);

-- Afterglow: private reviews after meeting a connection
CREATE TABLE reviews (
  id         TEXT PRIMARY KEY,
  author_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id   TEXT REFERENCES matches(id) ON DELETE SET NULL,
  stars      INTEGER NOT NULL,
  tags       TEXT NOT NULL DEFAULT '[]',
  note       TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (author_id, subject_id)
);
CREATE INDEX reviews_subject ON reviews(subject_id);

CREATE TABLE follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX follows_followee ON follows(followee_id);

-- ---------- chat ----------
CREATE TABLE conversations (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,               -- dm | space
  match_id   TEXT REFERENCES matches(id) ON DELETE CASCADE,
  space_id   TEXT,
  created_at INTEGER NOT NULL,
  last_at    INTEGER
);
CREATE TABLE conversation_members (
  conv_id   TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read INTEGER NOT NULL DEFAULT 0,
  muted     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (conv_id, user_id)
);
CREATE INDEX conv_members_user ON conversation_members(user_id);
CREATE TABLE messages (
  id         TEXT PRIMARY KEY,
  conv_id    TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT,
  media_key  TEXT,
  created_at INTEGER NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX messages_conv ON messages(conv_id, created_at);

-- ---------- Home feed + Reel ----------
CREATE TABLE posts (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,               -- post | reel
  body       TEXT,
  media_key  TEXT,
  media_type TEXT,                        -- image | video
  house      TEXT,
  likes      INTEGER NOT NULL DEFAULT 0,
  comments   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX posts_kind_time ON posts(kind, created_at);
CREATE INDEX posts_user ON posts(user_id, created_at);
CREATE TABLE post_likes (
  post_id    TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE comments (
  id         TEXT PRIMARY KEY,
  post_id    TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX comments_post ON comments(post_id, created_at);

-- ---------- Real: plans + bookings ----------
CREATE TABLE plans (
  id          TEXT PRIMARY KEY,
  host_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  category    TEXT NOT NULL,
  description TEXT,
  starts_at   INTEGER NOT NULL,
  ends_at     INTEGER,
  place       TEXT,
  address     TEXT,                       -- shown only after booking
  city        TEXT,
  lat         REAL,
  lng         REAL,
  online      INTEGER NOT NULL DEFAULT 0,
  price       INTEGER NOT NULL DEFAULT 0, -- paise per spot
  capacity    INTEGER,
  cover_key   TEXT,
  status      TEXT NOT NULL DEFAULT 'live',  -- live | cancelled
  created_at  INTEGER NOT NULL
);
CREATE INDEX plans_time ON plans(status, starts_at);
CREATE INDEX plans_city ON plans(city, starts_at);

CREATE TABLE payments (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL,              -- plan | counsel
  ref_id      TEXT NOT NULL,              -- booking id
  amount      INTEGER NOT NULL,           -- paise
  status      TEXT NOT NULL DEFAULT 'created',  -- created | paid | failed | refunded
  rz_order_id TEXT UNIQUE,
  rz_payment_id TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE bookings (
  id         TEXT PRIMARY KEY,
  plan_id    TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  qty        INTEGER NOT NULL DEFAULT 1,
  amount     INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL,               -- pending | confirmed | cancelled
  payment_id TEXT REFERENCES payments(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX bookings_plan ON bookings(plan_id, status);
CREATE INDEX bookings_user ON bookings(user_id);

-- ---------- Connect: spaces + counselling ----------
CREATE TABLE spaces (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT,
  emoji       TEXT,
  color       TEXT,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  conv_id     TEXT REFERENCES conversations(id),
  members     INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE TABLE space_members (
  space_id  TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL DEFAULT 'member',  -- owner | member
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (space_id, user_id)
);

CREATE TABLE counsellors (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL,
  kind        TEXT NOT NULL,              -- personal | relationship | career
  years       INTEGER,
  languages   TEXT,
  price       INTEGER NOT NULL,           -- paise per 50-min session
  rating      REAL,
  bio         TEXT,
  slots       TEXT NOT NULL DEFAULT '[]', -- JSON list of upcoming slot labels / ISO times
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL
);
CREATE TABLE counsel_bookings (
  id            TEXT PRIMARY KEY,
  counsellor_id TEXT NOT NULL REFERENCES counsellors(id),
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot          TEXT NOT NULL,
  use_alias     INTEGER NOT NULL DEFAULT 1,
  note          TEXT,
  amount        INTEGER NOT NULL,
  status        TEXT NOT NULL,            -- pending | confirmed | cancelled
  payment_id    TEXT REFERENCES payments(id),
  created_at    INTEGER NOT NULL
);

-- ---------- Glitter, notifications, safety ----------
CREATE TABLE glitter_ledger (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount     INTEGER NOT NULL,
  reason     TEXT NOT NULL,
  ref        TEXT,                        -- stops the same reward twice
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, reason, ref)
);

CREATE TABLE notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  data       TEXT NOT NULL DEFAULT '{}',
  read       INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX notifications_user ON notifications(user_id, created_at);

CREATE TABLE blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX blocks_blocked ON blocks(blocked_id);

CREATE TABLE reports (
  id          TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,              -- user | post | comment | message | plan | space
  target_id   TEXT NOT NULL,
  reason      TEXT NOT NULL,
  details     TEXT,
  status      TEXT NOT NULL DEFAULT 'open',   -- open | actioned | dismissed
  handled_by  TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX reports_status ON reports(status, created_at);
