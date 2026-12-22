// App entry: layout (sidebar on computers, top bar + tab bar on phones), routes, badges.
import { S, POST, route, render, go, loadMe } from './core.js';
import { refreshCounts } from './layout.js';
import { loginView, signupView, forgotView } from './auth.js';
import { homeView, reelView, postView } from './home.js';
import { realView, planView, planFormView, myPlansView } from './real.js';
import { connectView, unwindView, likesView, afterglowView, matchesView } from './connect.js';
import { chatsView, chatView } from './chat.js';
import { userView, meView, editView, settingsView, notificationsView, counsellingView } from './profile.js';
import { adminView } from './admin.js';

// Pages that need you logged in.
const auth = (fn) => async (...a) => {
  if (!S.me && !(await loadMe())) { go('/app/login', { replace: true }); return null; }
  return fn(...a);
};
const guest = (fn) => async (...a) => {
  if (S.me || (await loadMe())) { go('/app', { replace: true }); return null; }
  return fn(...a);
};

route('/app/login', guest(loginView));
route('/app/signup', guest(signupView));
route('/app/forgot', guest(forgotView));
route('/app', auth(homeView));
route('/app/post/:id', auth(postView));
route('/app/reel', auth(reelView));
route('/app/real', auth(realView));
route('/app/real/new', auth(() => planFormView()));
route('/app/real/mine', auth(myPlansView));
route('/app/real/:id/edit', auth((id) => planFormView(id)));
route('/app/real/:id', auth(planView));
route('/app/connect', auth(connectView));
route('/app/unwind', auth(unwindView));
route('/app/likes', auth(likesView));
route('/app/afterglow', auth(afterglowView));
route('/app/matches', auth(matchesView));
route('/app/chats', auth(chatsView));
route('/app/chats/:id', auth(chatView));
route('/app/u/:id', auth(userView));
route('/app/me', auth(meView));
route('/app/me/edit', auth(editView));
route('/app/settings', auth(settingsView));
route('/app/notifications', auth(notificationsView));
route('/app/counselling', auth(counsellingView));
route('/app/admin', auth(adminView));

(async () => {
  await loadMe();
  if (S.me) {
    await refreshCounts();
    POST('/api/me/checkin').catch(() => {});
    setInterval(refreshCounts, 30000);
  }
  render();
})();
