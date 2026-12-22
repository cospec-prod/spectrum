// Admin panel for the safety team.
import { S, GET, POST, DEL, esc, icon, ago, rupees, toast, oops, sheet, ask, chipsHtml, chipGroup, loadOpts, label, go } from './core.js';
import { page, loading } from './layout.js';

export async function adminView() {
  if (S.me.account.role !== 'admin') return go('/app');
  loading('/app/admin');
  const o = await loadOpts();
  const st = await GET('/api/admin/stats');
  const main = page(`
    <div class="phead"><h1>Admin</h1></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;margin-bottom:20px">
      ${[['Members', st.users], ['New today', st.new_today], ['Active today', st.active_today], ['Matches today', st.matches_today], ['Messages today', st.messages_today], ['Open reports', st.open_reports], ['Bookings', st.bookings], ['Revenue', rupees(st.revenue_paise)]]
        .map(([l, v]) => `<div class="card" style="padding:14px"><small class="mut">${l}</small><div style="font:800 24px var(--disp)">${v}</div></div>`).join('')}
    </div>
    <div class="tabs"><button data-t="reports" aria-selected="true">Reports (${st.open_reports})</button><button data-t="verify">Verify (${st.pending_verifications})</button><button data-t="hosts">Hosts (${st.pending_hosts})</button><button data-t="counsel">Counsellors</button><button data-t="pay">Payments</button></div>
    <div id="at"></div>`, { tab: '/app/admin', cls: 'wide' });
  const at = main.querySelector('#at');
  const reasons = Object.fromEntries(o.report_reasons);
  async function show(t) {
    main.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === t)));
    at.innerHTML = '<div class="spin"></div>';
    try {
      if (t === 'reports' || t === 'verify') {
        const r = await GET('/api/admin/reports');
        const items = r.reports.filter((x) => (t === 'verify') === (x.target_type === 'verify'));
        at.innerHTML = `<div class="list">${items.map((x) => `<div class="li" style="align-items:flex-start">
          ${t === 'verify' ? `<img src="/media/${esc(x.details)}" alt="Selfie" style="width:90px;height:120px;object-fit:cover;border-radius:12px">` : ''}
          <div class="tx"><b>${t === 'verify' ? 'Selfie verification' : esc(reasons[x.reason] || x.reason)} <span class="pill">${esc(x.target_type)}</span>${x.times_reported > 1 ? ` <span class="pill bad">${x.times_reported} reports</span>` : ''}</b>
            <small>${ago(x.created_at)} · target ${esc(x.target_id)}</small>${x.details && t !== 'verify' ? `<small style="white-space:normal;color:#e4e0ec">${esc(x.details)}</small>` : ''}
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
              ${t === 'verify' ? `<button class="btn p sm" data-v="${esc(x.target_id)}" data-ok="1">Approve</button><button class="btn g sm" data-v="${esc(x.target_id)}" data-ok="0">Reject</button>`
                : `${x.target_type === 'user' ? `<button class="btn g sm" data-user="${esc(x.target_id)}">View user</button><button class="btn danger sm" data-ban="${esc(x.target_id)}">Ban</button>` : ''}
                   ${x.target_type === 'post' ? `<a class="btn g sm" href="/app/post/${esc(x.target_id)}">View post</a><button class="btn danger sm" data-delpost="${esc(x.target_id)}">Remove post</button>` : ''}
                   <button class="btn g sm" data-r="${x.id}" data-s="actioned">Mark handled</button><button class="btn g sm" data-r="${x.id}" data-s="dismissed">Dismiss</button>`}
            </div></div></div>`).join('') || '<div class="empty"><div class="big">✅</div><b>Nothing waiting</b></div>'}</div>`;
      }
      if (t === 'hosts') {
        const r = await GET('/api/admin/hosts');
        at.innerHTML = `<div class="list">${r.pending.map((h) => `<div class="li"><div class="tx"><b>${esc(h.name)}${h.verified ? '<span class="verified">✓</span>' : ''}</b><small>${esc(h.city || '')} · ${h.glitter} Glitter</small></div><button class="btn g sm" data-user="${h.user_id}">View</button><button class="btn p sm" data-host="${h.user_id}" data-ok="1">Approve</button><button class="btn g sm" data-host="${h.user_id}" data-ok="0">Reject</button></div>`).join('') || '<div class="empty"><div class="big">✅</div><b>No host applications</b></div>'}</div>`;
      }
      if (t === 'counsel') {
        const r = await GET('/api/counsellors');
        at.innerHTML = `<button class="btn p" id="addc" style="margin-bottom:14px">${icon('plus', 'sm')} Add counsellor</button><div class="list">${r.counsellors.map((c) => `<div class="li"><div class="tx"><b>${esc(c.name)}</b><small>${esc(c.role)} · ${esc(label(o.counsel_kinds, c.kind))} · ${rupees(c.price)} · ${c.slots.length} slots</small></div><button class="btn g sm" data-edc="${c.id}">Edit</button></div>`).join('')}</div>`;
        at.querySelector('#addc').onclick = () => counsellorSheet({}, () => show('counsel'));
        at.querySelectorAll('[data-edc]').forEach((b) => b.onclick = () => counsellorSheet(r.counsellors.find((c) => c.id === b.dataset.edc), () => show('counsel')));
      }
      if (t === 'pay') {
        const r = await GET('/api/admin/payments');
        at.innerHTML = `<div class="list">${r.payments.map((x) => `<div class="li"><div class="tx"><b>${rupees(x.amount)} · ${esc(x.purpose)}</b><small>${ago(x.created_at)} · ${esc(x.rz_order_id || '')} · user ${esc(x.user_id)}</small></div><span class="pill ${x.status === 'paid' ? 'ok' : x.status === 'failed' ? 'bad' : 'warn'}">${esc(x.status)}</span></div>`).join('') || '<div class="empty"><b>No payments yet</b></div>'}</div>`;
      }
    } catch (e) { oops(e); at.innerHTML = ''; }
  }
  main.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) show(b.dataset.t); };
  at.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    try {
      if (d.r) { await POST('/api/admin/reports/' + d.r, { status: d.s }); toast('Updated'); show('reports'); }
      if (d.v) { await POST(`/api/admin/users/${d.v}/verify`, { approve: d.ok === '1' }); toast(d.ok === '1' ? 'Verified' : 'Rejected'); show('verify'); }
      if (d.host) { await POST('/api/admin/hosts/' + d.host, { approve: d.ok === '1' }); toast('Updated'); show('hosts'); }
      if (d.ban && (await ask('Ban this account?', 'They are logged out everywhere and can’t log in.', 'Ban', true))) { await POST(`/api/admin/users/${d.ban}/ban`, {}); toast('Banned'); }
      if (d.delpost && (await ask('Remove this post?', '', 'Remove', true))) { await DEL('/api/admin/posts/' + d.delpost); toast('Removed'); }
      if (d.user) {
        const u = await GET('/api/admin/users/' + d.user);
        sheet(`<h2>${esc(u.profile ? u.profile.name : u.user.id)}</h2><p class="mut">${esc([u.user.email, u.user.phone].filter(Boolean).join(' · '))}</p>
          <p style="margin-top:10px">Status: <b>${esc(u.user.status)}</b> · joined ${ago(u.user.created_at)} · last seen ${u.user.last_seen ? ago(u.user.last_seen) : 'never'}</p>
          <p>Afterglow: ${u.afterglow.n} reviews${u.afterglow.n ? `, avg ${(+u.afterglow.avg).toFixed(1)}★, ${u.afterglow.low} low` : ''}</p>
          <p>Reports: ${u.reports.map((x) => `${esc(reasons[x.reason] || x.reason)} ×${x.n}`).join(', ') || 'none'}</p>
          ${u.selfie_url ? `<img src="${esc(u.selfie_url)}" alt="Selfie" style="width:120px;border-radius:12px;margin-top:10px">` : ''}
          <div class="acts"><a class="btn g" href="/app/u/${esc(u.user.id)}">Profile</a><button class="btn danger" id="ub">${u.user.status === 'banned' ? 'Unban' : 'Ban'}</button></div>`, (box, close) => {
          box.querySelector('#ub').onclick = async () => { await POST(`/api/admin/users/${u.user.id}/ban`, { banned: u.user.status !== 'banned' }); close(); toast('Updated'); };
        });
      }
    } catch (er) { oops(er); }
  });
  show('reports');
}

function counsellorSheet(c, done) {
  sheet(`<h2>${c.id ? 'Edit' : 'Add'} counsellor</h2><p class="mut" style="margin-bottom:12px">Only list professionals you've checked.</p>
    <label class="f"><span>Name</span><input class="inp" id="n" value="${esc(c.name || '')}"></label>
    <label class="f"><span>Role</span><input class="inp" id="r" value="${esc(c.role || '')}" placeholder="Clinical psychologist"></label>
    <div class="row2"><label class="f"><span>Kind</span><select class="inp" id="k">${[['personal', 'Personal'], ['relationship', 'Relationship'], ['career', 'Career']].map(([k, l]) => `<option value="${k}" ${c.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="f"><span>Years</span><input class="inp" id="y" type="number" value="${esc(c.years || '')}"></label></div>
    <div class="row2"><label class="f"><span>Price (₹)</span><input class="inp" id="p" type="number" value="${c.price ? c.price / 100 : ''}"></label>
    <label class="f"><span>Languages</span><input class="inp" id="l" value="${esc(c.languages || '')}"></label></div>
    <label class="f"><span>Bio</span><textarea class="inp" id="b">${esc(c.bio || '')}</textarea></label>
    <label class="f"><span>Open slots (one per line)</span><textarea class="inp" id="s" placeholder="Mon 23 Dec, 7 pm">${esc((c.slots || []).join('\n'))}</textarea></label>
    <div class="toggle"><div><b>Active</b><small>Show in the app</small></div><label class="sw"><input type="checkbox" id="a" ${c.active === 0 ? '' : 'checked'}><i></i></label></div>
    <div class="acts"><button class="btn p" id="ok">Save</button></div>`, (box, close) => {
    const v = (id) => box.querySelector('#' + id).value.trim();
    box.querySelector('#ok').onclick = async () => {
      try {
        await POST('/api/admin/counsellors', { id: c.id, name: v('n'), role: v('r'), kind: v('k'), years: v('y') ? +v('y') : null, price: Math.round(+v('p') * 100), languages: v('l'), bio: v('b'), slots: v('s').split('\n').map((x) => x.trim()).filter(Boolean), active: box.querySelector('#a').checked });
        close(); toast('Saved'); done();
      } catch (e) { oops(e); }
    };
  });
}
