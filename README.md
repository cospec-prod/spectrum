# Spectrum

Spectrum's landing page, web app and backend in one Node project. It runs on **Render with Turso** (section 0), or on Cloudflare (sections 1 to 3).

- **Landing page** at `/`, from `public/index.html`
- **The web app** at `/app` (sign up, Home, Reel, Real, Connect, Unwind, chats, profile, settings, notifications, counselling, admin), from `public/app/`
- **API** at `/api/*`, as JSON
- **Photos and videos** at `/media/*`, with privacy checks on every request
- **Live chat** over WebSockets

It's plain JavaScript with no build step. The same app code (`src/`) runs in both places:

- **Render (or any Node host) with Turso.** `npm start` runs `server/server.js`. Turso holds the data, photos and videos, and live chat runs inside the server.
- **Cloudflare.** D1 for the database, R2 for photos and videos, Durable Objects for chat. These commands start with `cf:`.

**Spectrum Plus.** Home, Reel, chats, Spaces, search and counselling are free. Unwind (dating and casual, Likes you, Afterglow), meeting new people in Connect (People and Requests) and Real (browsing, booking and hosting plans) need Plus: ₹499 for 1 month, ₹1,999 for 6 months, ₹2,999 for 1 year. It's a one-time Razorpay payment that adds the days on top of any time left. It doesn't renew by itself. Prices live in `src/lib/plus.js`. Admins always have Plus. Without Plus, people can still open plans they host or booked, and chat with their existing matches. With `DEV_MODE=true`, `POST /api/plus/dev-activate` turns Plus on without paying, for testing.

The first admin: put your email in `ADMIN_EMAILS` (a Render environment variable, or `wrangler.toml` on Cloudflare) before you sign up with it. The Admin item then shows in the sidebar.

---


## 0. Put it live on Render with Turso

**Turso (the database)**

1. Sign up at turso.tech and create a database. Pick the Mumbai region (`aws-ap-south-1`) if it's offered, since Render's nearest region is Singapore.
2. On the database page, copy its URL (it starts with `libsql://`) and create a token.

**Render (the server)**

1. Put this folder in a GitHub repo. `.gitignore` already leaves out the local database and secrets.
2. On Render, click New > Web Service and pick the repo. Then set:
   - Runtime: Node. Build command: `npm install --omit=dev`. Start command: `npm start`.
   - Instance: **Starter**. The Free instance sleeps after 15 minutes with no visitors and takes about a minute to wake, and live chats drop when it sleeps.
   - Health check path: `/api/health`.
3. Under Environment, add:

| Name | Value |
|---|---|
| `TURSO_DATABASE_URL` | the `libsql://...` URL |
| `TURSO_AUTH_TOKEN` | the token |
| `ADMIN_EMAILS` | your email, before you sign up with it |
| `CORS_ORIGINS` | `capacitor://localhost,https://localhost` (for the Android/iOS app) |
| `NODE_VERSION` | `22` |

   Add the Razorpay, Resend and MSG91 keys from section 3 when you have them. Or use **New > Blueprint** instead: `render.yaml` fills in all of the above and only asks for the secrets.
4. Deploy. On first start the server creates every table in Turso by itself, and adds new ones after updates.
5. Custom domain: Render > Settings > Custom Domains. Then point your Capacitor app at the new address.

**On your computer:** `npm install`, then `DEV_MODE=true ADMIN_EMAILS=you@example.com npm start`. With no `TURSO_DATABASE_URL` it uses a `local.db` file, so you don't need a Turso account to try it. `npm run seed` adds 3 sample counsellors, and `npm test` runs the 109 checks against it.

**Good to know**

- Photos and videos are stored in Turso in 512 KB pieces, so videos can seek. The free Turso plan has 5 GB, which fills up fast if people post lots of video. Move video to Cloudflare R2 or Bunny when that happens; only `server/media-store.js` changes.
- Live chat runs inside the one server. That's fine on a single Render instance. If you ever run 2+ instances, chat needs Redis to connect them.

## 1. Run it on your computer (Cloudflare)

```bash
npm install
npm run cf:db:local                                                  # create the local database
npx wrangler d1 execute spectrum-db --local --file seed/dev.sql   # sample counsellors (local only)
npm run cf:dev                                                       # http://127.0.0.1:8787
```

In a second terminal, run the tests:

```bash
npx wrangler d1 execute spectrum-db --local --command "DELETE FROM rate_limits"
npm test        # 109 checks across every feature
```

`.dev.vars` turns on `DEV_MODE`, which makes password-reset codes come back in the API reply. It also makes `admin@spectrum.test` an admin. This file is never uploaded.

## 2. Put it live on Cloudflare

```bash
npx wrangler login
npx wrangler d1 create spectrum-db          # copy the database_id it prints into wrangler.toml
npx wrangler r2 bucket create spectrum-media
npm run cf:db:remote                           # create the tables on the live database
```

In `wrangler.toml`, set `ADMIN_EMAILS` to your own email. Then:

```bash
npm run cf:deploy
```

Your site is now at `https://spectrum.<your-account>.workers.dev`.

**Add your domain:** in the Cloudflare dashboard, go to Workers & Pages → spectrum → Settings → Domains & Routes → Add → Custom domain. Enter your domain, for example `joinspectrum.in`. The domain's DNS must be on Cloudflare first: add the site to Cloudflare, then change the nameservers at Spaceship to the two Cloudflare gives you.

**Sign up first with the email in `ADMIN_EMAILS`.** That account becomes the admin.

Don't run `seed/dev.sql` on the live database. Its counsellors are made up. Add real counsellors with `POST /api/admin/counsellors`.

## 3. Switch on the paid parts

On Render, add these under Environment. On Cloudflare, set them with `npx wrangler secret put NAME`. Never write them in a file.

| Feature | Secrets | Where to get them |
|---|---|---|
| Paid plans and counselling | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay dashboard → API keys, and Webhooks. Point the webhook at `https://<domain>/api/payments/webhook` with the events `payment.captured`, `order.paid` and `payment.failed`. |
| Password reset by email | `RESEND_API_KEY`, `MAIL_FROM` | resend.com. `MAIL_FROM` looks like `Spectrum <hello@yourdomain>`. |
| Password reset by SMS | `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | msg91.com. In India this needs DLT registration and a template with a `##code##` variable. |

Until these are set, the API says clearly that the feature isn't switched on yet. Paid bookings return 503, and password reset returns 503 outside dev mode.

---

## How privacy works

- **Closeted members** show their alias and no photos, area, job or Instagram until you match. Their photo files are refused at `/media/` before a match too, so it isn't just hidden in the app.
- **Hide from contacts:** the phone sends SHA-256 hashes of its contacts, and anyone on either side of a match is kept out of each other's decks.
- **Blocking** hides people from each other everywhere: decks, feeds, comments, profiles and chats. It also ends any match between them.
- **Afterglow reviews** are private. A 1-star review automatically opens a safety report.
- **Passwords** use PBKDF2-SHA256 with 100k rounds. Sessions are random tokens, and only their hash is stored. Cookies are HttpOnly. Cross-site writes are blocked. Logging in, signing up, password resets, likes, messages, uploads and reports are all rate-limited.
- **Under 18:** sign-up refuses anyone under 18, and the date of birth can't be changed afterwards.

## Glitter

Glitter is earned, never bought. Each reward counts once:

| Action | Glitter |
|---|---|
| Profile 85% or more complete | 20 |
| First photo | 5 |
| Verified | 25 |
| Each match | 5 |
| First message in a chat | 2 |
| Each booking | 10 |
| Hosting a plan | 15 |
| Each Afterglow review | 5 |
| Post | 2 a day |
| Reel | 3 a day |
| Creating a space | 5 |
| Daily check-in | 1 |

Levels are Fresh Face (0), Star (100), Statement (250), Legendary (500) and Icon (1,000).

---

## API reference

All requests and replies are JSON. Logged-in requests send the cookie, which is automatic on the web, or `Authorization: Bearer <token>` in the app. Errors look like `{ "error": "message", "field": "name" }`.

### Account
| | |
|---|---|
| `GET /api/options` | Every choice for the forms: genders, orientations, relationship styles, houses, prompts and more |
| `GET /api/auth/check?email=&phone=&username=` | Live "is this free?" checks |
| `POST /api/auth/register` | Full sign-up (fields below). Returns `{user, token}` and sets the cookie |
| `POST /api/auth/login` | `{login: email or mobile, password}` |
| `POST /api/auth/logout` · `POST /api/auth/logout-all` | Log out of this device, or every device |
| `POST /api/auth/forgot` | `{login}` sends a 6-digit code |
| `POST /api/auth/reset` | `{login, code, password}` |
| `POST /api/me/password` | `{current_password, new_password}` |
| `PATCH /api/me/account` | `{password, email?, phone?}` |
| `DELETE /api/me` | `{password}` deletes the account and every file |

**Registration fields:**
- **Required:** `name`, `email` and/or `phone`, `password`, `dob` (YYYY-MM-DD, 18 or over), `gender`, `orientation`, `rel_status`, `looking_for[]`, `agree_terms: true`
- **Optional:** `alias` (needed if `visibility: "closeted"`), `username`, `gender_custom`, `pronouns`, `out_since` (year), `out_to`, `visibility`, `rel_style` (monogamous, open, poly or figuring_out), `show_me[]`, `age_min`, `age_max`, `max_km`, `city`, `area`, `lat`, `lng`, `height_cm`, `languages[]`, `education`, `job_title`, `company`, `religion`, `diet`, `drinking`, `smoking`, `workout`, `pets`, `kids`, `zodiac`, `personality`, `bio`, `prompts[{q,a}]` (up to 3), `interests[]`, `activities[]`, `house`, `instagram`, `show_distance`, `show_age`, `incognito`

### Profile
| | |
|---|---|
| `GET /api/me` | Full profile, level, profile completeness |
| `PATCH /api/me/profile` | Any registration field except `dob` |
| `POST /api/media?purpose=photo` | Upload. The body is the raw file with its Content-Type, or multipart with a `file` field. Purposes: `photo`, `selfie`, `post`, `reel`, `plan`, `chat` |
| `POST /api/me/photos` `{media_key}` · `PUT /api/me/photos/order` `{ids}` · `DELETE /api/me/photos/:id` | Add (up to 6), reorder and delete photos |
| `PUT /api/me/location` | `{lat, lng, city?, area?}` |
| `POST /api/me/verify` `{media_key}` | Send a selfie for verification |
| `POST /api/me/host` | Ask to host paid plans |
| `GET /api/me/glitter` · `POST /api/me/checkin` | Glitter balance and history, daily check-in |
| `GET /api/users/:id` | Someone's profile, with closeted rules applied |
| `GET /api/search/people?q=` | Search people |

### Unwind and Connect
| | |
|---|---|
| `GET /api/discover?mode=dating\|casual\|friends\|activity` | The swipe deck |
| `POST /api/likes` `{to, mode, comment?, crush?}` | Like or request. Returns `{matched, match_id, conv_id}` |
| `POST /api/passes` `{to, mode}` · `POST /api/discover/undo` `{mode}` | Pass, and undo the last swipe |
| `GET /api/likes/incoming?scope=unwind\|connect` | Likes you |
| `POST /api/likes/incoming/:userId/accept` · `…/decline` | Accept (makes a match) or decline quietly |
| `GET /api/matches?scope=` · `DELETE /api/matches/:id` | List matches, unmatch |
| `GET /api/afterglow` · `POST /api/afterglow` `{user_id, stars, tags[], note?}` | Afterglow reviews |
| `POST` / `DELETE /api/follows/:userId` · `GET /api/users/:id/followers` · `GET /api/users/:id/following` | Follows |

### Chat
| | |
|---|---|
| `GET /api/conversations` | Chats, with the last message and unread count |
| `GET /api/conversations/:id/messages?before=` · `POST …/messages` `{body?, media_key?}` | Read and send messages |
| `POST …/read` · `POST …/mute` `{muted}` · `DELETE /api/messages/:id` | Mark as read, mute, unsend |
| `wss://<host>/api/conversations/:id/ws?token=` | Live events: `message`, `typing`, `read`, `deleted`, `presence`. Send `{type:"typing", typing:true}` |

### Home and Reel
| | |
|---|---|
| `GET /api/feed?scope=all\|following\|house&before=` · `GET /api/reels` | Feeds |
| `POST /api/posts` `{kind: post\|reel, body?, media_key?}` · `GET` / `DELETE /api/posts/:id` | Create, read and delete posts |
| `POST` / `DELETE /api/posts/:id/like` · `GET` / `POST /api/posts/:id/comments` · `DELETE /api/comments/:id` | Likes and comments |
| `GET /api/users/:id/posts?kind=` | Someone's posts |

### Real
| | |
|---|---|
| `GET /api/plans?category=&city=&free=1&q=&after=` · `GET /api/plans/:id` | Browse plans. The address only shows after booking |
| `POST /api/plans` · `PATCH /api/plans/:id` · `POST /api/plans/:id/cancel` · `GET /api/plans/:id/guests` | Host a plan. Prices are in paise, and paid plans need host approval |
| `POST /api/plans/:id/book` `{qty}` | Free plans are confirmed straight away. Paid ones return the Razorpay checkout details |
| `POST /api/payments/verify` | `{razorpay_order_id, razorpay_payment_id, razorpay_signature}` after checkout |
| `POST /api/bookings/:id/cancel` · `GET /api/me/bookings` · `GET /api/me/hosting` | Cancel, my bookings, plans I'm hosting |

### Community, support and safety
| | |
|---|---|
| `GET /api/spaces` · `POST /api/spaces` · `POST /api/spaces/:id/join` · `…/leave` | Spaces. Each space has a group chat |
| `GET /api/houses` | House leaderboard |
| `GET /api/counsellors?kind=` · `POST /api/counsellors/:id/book` `{slot, use_alias, note}` · `GET /api/me/counselling` | Counselling |
| `GET /api/notifications` · `POST /api/notifications/read` | Notifications, plus unread message and likes counts |
| `POST` / `DELETE /api/blocks/:userId` · `GET /api/blocks` | Blocking |
| `POST /api/reports` `{target_type, target_id, reason, details?}` | Report. Reporting a person also blocks them |
| `PUT /api/me/contacts` `{hashes[] \| phones[]}` · `DELETE /api/me/contacts` | Hide from contacts |

### Admin (accounts with role = admin)
`GET /api/admin/stats` · `GET /api/admin/reports?status=` · `POST /api/admin/reports/:id` · `GET /api/admin/users/:id` · `POST /api/admin/users/:id/ban` · `POST /api/admin/users/:id/verify` · `GET /api/admin/hosts` · `POST /api/admin/hosts/:id` · `POST /api/admin/counsellors` · `DELETE /api/admin/posts/:id` · `GET /api/admin/payments`

---

## Files

```
src/index.js          entry: routing, security headers, static site, daily cleanup
src/chat-room.js      Durable Object for live chat
src/lib/              http, auth/sessions, crypto, validation and options, shared logic, Razorpay
src/routes/           auth, profile, media, connect (Unwind and Connect), chat, feed, real, community, admin
migrations/           database schema and starter spaces
seed/dev.sql          sample counsellors (local only)
test/e2e.mjs          end-to-end tests
public/               landing page
server/               the Node server for Render: Turso database, file storage in Turso, live chat
render.yaml           Render blueprint
public/app/           the web app (plain JS modules in public/app/js/)
```
