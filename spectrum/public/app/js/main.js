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
import { plusView, needsPlus } from './plus.js';

// Pages that need you logged in.
const auth = (fn) => async (...a) => {
  if (!S.me && !(await loadMe())) { const here = location.pathname; go(here === '/app' || here === '/app/' ? '/app/login' : '/app/login?next=' + encodeURIComponent(here), { replace: true }); return null; }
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
route('/app/real', auth(needsPlus(realView, '/app/real', 'Real', 'Book and host plans, meetups and events with the community.')));
route('/app/real/new', auth(needsPlus(() => planFormView(), '/app/real', 'Real', 'Hosting plans and events comes with Spectrum Plus.')));
route('/app/real/mine', auth(myPlansView));
route('/app/real/:id/edit', auth((id) => planFormView(id)));
route('/app/real/:id', auth(planView));
route('/app/connect', auth(connectView));
route('/app/unwind', auth(needsPlus(unwindView, '/app/unwind', 'Unwind', 'Dating and casual, swipes, crushes and seeing who likes you.')));
route('/app/likes', auth(needsPlus(likesView, '/app/unwind', 'Likes you', 'See everyone who liked you, and match back in one tap.')));
route('/app/afterglow', auth(needsPlus(afterglowView, '/app/unwind', 'Afterglow', 'Review the people you met in real life.')));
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
route('/app/plus', auth(plusView));

(async () => {
  await loadMe();
  if (S.me) {
    await refreshCounts();
    POST('/api/me/checkin').catch(() => {});
    setInterval(refreshCounts, 30000);
  }
  render();
})();
