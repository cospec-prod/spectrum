// Home feed, single post, Reel.
import { S, GET, POST, DEL, upload, shrinkImage, esc, icon, avatar, tick, ago, when, rupees, houseTag, toast, oops, sheet, ask, reportSheet, go } from './core.js';
import { page, loading } from './layout.js';

export function postHtml(p) {
  const a = p.author;
  const mine = S.me && a.id === S.me.account.id;
  return `<article class="post" data-id="${p.id}">
    <div class="hd"><a href="/app/u/${a.id}">${avatar(a, 42)}</a>
      <div class="tx"><a href="/app/u/${a.id}"><b>${esc(a.name)}</b>${tick(a)}</a> ${houseTag(a.house)}<small class="one">${esc(a.level)} · ${ago(p.created_at)}</small></div>
      <button class="iconbtn" data-act="more" aria-label="More">${icon('more')}</button></div>
    ${p.body ? `<div class="bd">${esc(p.body)}</div>` : ''}
    ${p.media_url ? `<div class="media">${p.media_type === 'video' ? `<video src="${esc(p.media_url)}" controls playsinline preload="metadata"></video>` : `<img src="${esc(p.media_url)}" alt="" loading="lazy">`}</div>` : ''}
    <div class="ft"><button data-act="like" class="${p.liked ? 'on' : ''}" aria-label="Like">${icon(p.liked ? 'heartf' : 'heart', 'sm')}<span>${p.likes || ''}</span></button>
      <button data-act="comments" aria-label="Comments">${icon('comment', 'sm')}<span>${p.comments || ''}</span></button></div>
  </article>`;
}

// One click handler for every post in a list.
export function bindPosts(root, posts, onRemoved) {
  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    const art = e.target.closest('.post');
    if (!btn || !art) return;
    const p = posts.find((x) => x.id === art.dataset.id);
    if (!p) return;
    const act = btn.dataset.act;
    if (act === 'like') {
      try {
        const r = p.liked ? await DEL(`/api/posts/${p.id}/like`) : await POST(`/api/posts/${p.id}/like`);
        p.liked = r.liked; p.likes = r.likes;
        btn.className = p.liked ? 'on' : '';
        btn.innerHTML = `${icon(p.liked ? 'heartf' : 'heart', 'sm')}<span>${p.likes || ''}</span>`;
      } catch (er) { oops(er); }
    } else if (act === 'comments') {
      commentsSheet(p, () => { btn.querySelector('span').textContent = p.comments || ''; });
    } else if (act === 'more') {
      const mine = p.author.id === S.me.account.id;
      sheet(`<div class="menu">${mine ? `<button data-m="del" class="red">${icon('trash')} Delete post</button>` : `<button data-m="rep" class="red">${icon('flag')} Report post</button><button data-m="prof">${icon('users')} View profile</button>`}</div>`, (box, close) => {
        box.onclick = async (ev) => {
          const m = ev.target.closest('[data-m]'); if (!m) return;
          close();
          if (m.dataset.m === 'del' && (await ask('Delete this post?', 'It will be removed for everyone.', 'Delete', true))) {
            try { await DEL('/api/posts/' + p.id); art.remove(); onRemoved && onRemoved(p); toast('Post deleted'); } catch (er) { oops(er); }
          }
          if (m.dataset.m === 'rep') reportSheet('post', p.id);
          if (m.dataset.m === 'prof') go('/app/u/' + p.author.id);
        };
      });
    }
  });
}

export function commentsSheet(p, onChange) {
  sheet(`<h2>Comments</h2><div id="cl" class="list" style="margin:12px 0"><div class="spin"></div></div>
    <form id="cf" style="display:flex;gap:8px"><input class="inp" name="body" placeholder="Add a comment" maxlength="500" autocomplete="off"><button class="btn p">Post</button></form>`, async (box) => {
    const cl = box.querySelector('#cl');
    const load = async () => {
      const r = await GET(`/api/posts/${p.id}/comments`);
      cl.innerHTML = r.comments.length ? r.comments.map((c) => `<div class="li" data-id="${c.id}">${avatar(c.author, 34)}<div class="tx"><b>${esc(c.author.name)}${tick(c.author)} <span class="dim" style="font-weight:500;font-size:12px">${ago(c.created_at)}</span></b><span style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(c.body)}</span></div>
        ${c.author.id === S.me.account.id || p.author.id === S.me.account.id ? `<button class="iconbtn" data-del="${c.id}" aria-label="Delete comment">${icon('trash', 'sm')}</button>` : ''}</div>`).join('')
        : '<p class="mut" style="text-align:center;padding:16px">No comments yet. Say something nice.</p>';
    };
    load().catch(oops);
    cl.onclick = async (e) => {
      const d = e.target.closest('[data-del]'); if (!d) return;
      try { await DEL('/api/comments/' + d.dataset.del); p.comments--; onChange(); load(); } catch (er) { oops(er); }
    };
    const f = box.querySelector('#cf');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const body = f.body.value.trim(); if (!body) return;
      try { await POST(`/api/posts/${p.id}/comments`, { body }); f.body.value = ''; p.comments++; onChange(); load(); } catch (er) { oops(er); }
    };
  });
}

export async function homeView() {
  loading('/app');
  const me = S.me;
  let scope = 'all';
  const [plans] = await Promise.all([GET('/api/plans?limit=8').catch(() => ({ plans: [] }))]);
  const lv = me.level;
  const pct = lv.next ? Math.round(((me.profile.glitter - lv.at) / (lv.next.at - lv.at)) * 100) : 100;
  const main = page(`
    <div class="glit"><span class="n holo-t">${me.profile.glitter}</span><div class="tx"><b>${esc(lv.name)}</b> <span class="mut" style="font-size:13px">· Glitter</span>
      <div class="bar"><i style="width:${pct}%"></i></div><small class="mut one" style="display:block;margin-top:4px">${lv.next ? `${lv.next.need} more to ${esc(lv.next.name)}` : 'Top level. Icon behaviour.'}</small></div>
      <a class="btn g sm" href="/app/me">Profile</a></div>
    ${me.completeness < 80 ? `<a class="note" href="/app/me/edit">${icon('edit', 'sm')}<span>Your profile is ${me.completeness}% done. Finish it for +20 Glitter.</span>${icon('arrowr', 'sm')}</a>` : ''}
    ${plans.plans.length ? `<div class="section"><h3>Happening soon</h3><a href="/app/real">See all</a></div>
      <div class="strip">${plans.plans.map((p) => `<a class="hcard" href="/app/real/${p.id}"><div class="k">${esc(p.category)}</div><h4 class="one">${esc(p.title)}</h4><small class="one" style="display:block">${when(p.starts_at)}</small><small class="one" style="display:block">${rupees(p.price)} · ${p.going} going</small></a>`).join('')}</div>` : ''}
    <div class="card" style="margin-top:20px">
      <form id="comp"><div class="composer">${avatar(me.profile, 42)}<textarea name="body" maxlength="2200" placeholder="What's on your mind, ${esc(me.profile.name.split(' ')[0])}?"></textarea></div>
      <div id="prev"></div>
      <div class="composer-foot"><label class="iconbtn attach" aria-label="Add photo or video">${icon('image')}<input type="file" accept="image/*,video/mp4,video/webm,video/quicktime" name="file"></label><span class="sp"></span><button class="btn p sm" id="postb">Post</button></div></form>
    </div>
    <div class="tabs" style="margin-top:18px" role="tablist"><button data-s="all" aria-selected="true">For you</button><button data-s="following" aria-selected="false">Following</button><button data-s="house" aria-selected="false">My house</button></div>
    <div id="feed"></div><div id="more"></div>`, { tab: '/app' });

  // composer
  const comp = main.querySelector('#comp');
  let file = null;
  comp.file.onchange = () => {
    file = comp.file.files[0] || null;
    const pv = main.querySelector('#prev');
    if (!file) { pv.innerHTML = ''; return; }
    const url = URL.createObjectURL(file);
    pv.innerHTML = `<div class="prev">${file.type.startsWith('video') ? `<video src="${url}" muted></video>` : `<img src="${url}" alt="">`}<button type="button" aria-label="Remove">${icon('x', 'sm')}</button></div>`;
    pv.querySelector('button').onclick = () => { file = null; comp.file.value = ''; pv.innerHTML = ''; };
  };
  comp.onsubmit = async (e) => {
    e.preventDefault();
    const body = comp.body.value.trim();
    if (!body && !file) return toast('Write something or add a photo');
    const b = main.querySelector('#postb'); b.disabled = true; b.textContent = 'Posting…';
    try {
      let media_key;
      if (file) media_key = (await upload(file.type.startsWith('image') ? await shrinkImage(file) : file, 'post')).key;
      await POST('/api/posts', { kind: 'post', body, media_key });
      comp.reset(); file = null; main.querySelector('#prev').innerHTML = '';
      toast('Posted'); load(true);
    } catch (er) { oops(er); }
    b.disabled = false; b.textContent = 'Post';
  };

  // feed
  let posts = [], before = null, busy = false;
  const feed = main.querySelector('#feed');
  bindPosts(feed, posts);
  async function load(reset) {
    if (busy) return; busy = true;
    if (reset) { posts.length = 0; before = null; feed.innerHTML = '<div class="spin"></div>'; }
    try {
      const r = await GET(`/api/feed?scope=${scope}${before ? '&before=' + before : ''}`);
      if (reset) feed.innerHTML = '';
      posts.push(...r.posts);
      feed.insertAdjacentHTML('beforeend', r.posts.map(postHtml).join(''));
      before = r.next_before;
      if (!posts.length) feed.innerHTML = `<div class="empty"><div class="big">🌈</div><b>${scope === 'following' ? 'Follow people to fill this up' : scope === 'house' ? (r.message || 'Nothing from your house yet') : 'Be the first to post'}</b>Say hi to the community.</div>`;
    } catch (er) { oops(er); }
    busy = false;
  }
  main.querySelector('.tabs').onclick = (e) => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    main.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    scope = b.dataset.s; load(true);
  };
  const io = new IntersectionObserver((es) => { if (es[0].isIntersecting && before) load(); });
  io.observe(main.querySelector('#more'));
  load(true);
  return { unmount: () => io.disconnect() };
}

export async function postView(id) {
  loading('/app');
  try {
    const p = await GET('/api/posts/' + id);
    const main = page(`<div class="phead"><button class="iconbtn back" onclick="history.back()" aria-label="Back">${icon('back')}</button><h1>Post</h1></div>${postHtml(p)}`, { tab: '/app' });
    bindPosts(main, [p], () => history.back());
  } catch (e) { page(`<div class="empty"><div class="big">🫥</div><b>Post not found</b><a class="btn g" href="/app">Back home</a></div>`, { tab: '/app' }); }
}

// ---------- Reel ----------
export async function reelView() {
  page('<div class="spin"></div>', { tab: '/app/reel', cls: 'full' });
  document.body.classList.add('in-reels');
  let posts = [], before = null, busy = false, muted = true;
  const main = document.getElementById('main');
  main.innerHTML = `<div class="reels" id="rl"></div><div class="reels-head"><label class="btn p sm attach">${icon('plus', 'sm')} Post a reel<input type="file" accept="video/mp4,video/webm,video/quicktime" id="rf"></label><button class="iconbtn" id="mu" aria-label="Sound" style="background:rgba(0,0,0,.5)">${icon('mute')}</button></div>`;
  const rl = main.querySelector('#rl');
  const vio = new IntersectionObserver((es) => es.forEach((en) => {
    const v = en.target.querySelector('video');
    if (en.isIntersecting && en.intersectionRatio > 0.6) { v.muted = muted; v.play().catch(() => {}); } else v.pause();
  }), { root: rl, threshold: [0, 0.6, 1] });
  const html = (p) => `<section class="reel" data-id="${p.id}"><video src="${esc(p.media_url)}" loop playsinline muted preload="metadata"></video><div class="tap" data-act="toggle"></div>
    <div class="ov"><a href="/app/u/${p.author.id}" style="display:flex;align-items:center;gap:8px">${avatar(p.author, 34)}<b>${esc(p.author.name)}</b>${tick(p.author)}</a>${p.body ? `<p>${esc(p.body)}</p>` : ''}</div>
    <div class="side-acts"><button data-act="like" class="${p.liked ? 'on' : ''}">${icon(p.liked ? 'heartf' : 'heart')}<span>${p.likes || ''}</span></button><button data-act="comments">${icon('comment')}<span>${p.comments || ''}</span></button><button data-act="more">${icon('more')}</button></div></section>`;
  async function load() {
    if (busy) return; busy = true;
    try {
      const r = await GET('/api/reels' + (before ? '?before=' + before : ''));
      posts.push(...r.posts); before = r.next_before;
      rl.insertAdjacentHTML('beforeend', r.posts.map(html).join(''));
      rl.querySelectorAll('.reel:not([data-o])').forEach((s) => { s.dataset.o = 1; vio.observe(s); });
      if (!posts.length) rl.innerHTML = `<div class="empty" style="padding-top:30vh"><div class="big">🎬</div><b>No reels yet</b>Post the first one: looks, laughs, stories.</div>`;
    } catch (e) { oops(e); }
    busy = false;
  }
  rl.addEventListener('scroll', () => { if (before && rl.scrollTop + rl.clientHeight * 2 > rl.scrollHeight) load(); });
  rl.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); const s = e.target.closest('.reel'); if (!b || !s) return;
    const p = posts.find((x) => x.id === s.dataset.id);
    if (b.dataset.act === 'toggle') { const v = s.querySelector('video'); v.paused ? v.play() : v.pause(); return; }
    if (b.dataset.act === 'like') {
      try { const r = p.liked ? await DEL(`/api/posts/${p.id}/like`) : await POST(`/api/posts/${p.id}/like`); p.liked = r.liked; p.likes = r.likes;
        b.className = p.liked ? 'on' : ''; b.innerHTML = `${icon(p.liked ? 'heartf' : 'heart')}<span>${p.likes || ''}</span>`; } catch (er) { oops(er); }
    }
    if (b.dataset.act === 'comments') commentsSheet(p, () => { b.querySelector('span').textContent = p.comments || ''; });
    if (b.dataset.act === 'more') {
      const mine = p.author.id === S.me.account.id;
      if (mine) { if (await ask('Delete this reel?', 'It will be removed for everyone.', 'Delete', true)) { try { await DEL('/api/posts/' + p.id); s.remove(); } catch (er) { oops(er); } } }
      else reportSheet('post', p.id);
    }
  });
  main.querySelector('#mu').onclick = (e) => {
    muted = !muted; e.currentTarget.innerHTML = icon(muted ? 'mute' : 'sound');
    rl.querySelectorAll('video').forEach((v) => (v.muted = muted));
  };
  main.querySelector('#rf').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 100 * 1024 * 1024) return toast('Reels can be up to 100 MB', true);
    sheet(`<h2>New reel</h2><video src="${URL.createObjectURL(f)}" controls playsinline style="border-radius:16px;max-height:50vh;margin:10px auto"></video>
      <label class="f"><span>Caption</span><textarea class="inp" id="cap" maxlength="2200"></textarea></label><div class="acts"><button class="btn p" id="go">Post reel</button></div>`, (box, close) => {
      box.querySelector('#go').onclick = async (ev) => {
        ev.target.disabled = true; ev.target.textContent = 'Uploading…';
        try {
          const up = await upload(f, 'reel');
          await POST('/api/posts', { kind: 'reel', body: box.querySelector('#cap').value, media_key: up.key });
          close(); toast('Reel posted'); posts = []; before = null; rl.innerHTML = ''; load();
        } catch (er) { oops(er); ev.target.disabled = false; ev.target.textContent = 'Post reel'; }
      };
    });
    e.target.value = '';
  };
  load();
  return { unmount: () => { vio.disconnect(); rl.querySelectorAll('video').forEach((v) => v.pause()); } };
}
