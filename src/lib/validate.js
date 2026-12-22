// Every choice the app offers, and checks for what users send.
import { bad } from './http.js';

export const OPTIONS = {
  gender: ['Man', 'Woman', 'Trans man', 'Trans woman', 'Non-binary', 'Genderqueer', 'Genderfluid', 'Agender', 'Intersex', 'Questioning', 'Other'],
  pronouns: ['he/him', 'she/her', 'they/them', 'he/they', 'she/they', 'any pronouns', 'ask me', 'Other'],
  orientation: ['Gay', 'Lesbian', 'Bisexual', 'Pansexual', 'Queer', 'Asexual', 'Demisexual', 'Questioning', 'Other'],
  out_to: [['everyone', 'Everyone'], ['friends', 'Friends'], ['family', 'Family'], ['few', 'A few people'], ['nobody', 'Nobody yet'], ['other', 'Other']],
  visibility: [['out', 'Out: show my name and photos'], ['closeted', 'Closeted: use an alias, blur my photos until we match']],
  rel_status: [['single', 'Single'], ['dating', 'Seeing someone'], ['relationship', 'In a relationship'], ['married', 'Married / partnered'], ['complicated', "It's complicated"], ['other', 'Other']],
  rel_style: [['monogamous', 'Monogamous'], ['open', 'Open relationship'], ['poly', 'Polyamorous'], ['figuring_out', 'Figuring it out'], ['other', 'Other']],
  looking_for: [['friends', 'Friends'], ['activity', 'Activity partners'], ['community', 'Community and events'], ['dating', 'Dating'], ['casual', 'Something casual'], ['other', 'Other']],
  education: ['School', 'Diploma', 'Undergraduate', 'Postgraduate', 'Doctorate', 'Other', 'Prefer not to say'],
  religion: ['Hindu', 'Muslim', 'Christian', 'Sikh', 'Buddhist', 'Jain', 'Parsi', 'Jewish', 'Spiritual', 'Agnostic', 'Atheist', 'Other', 'Prefer not to say'],
  diet: ['Vegetarian', 'Vegan', 'Jain', 'Eggetarian', 'Non-vegetarian', 'Other'],
  drinking: ['Never', 'Socially', 'Often', 'Sober', 'Other'],
  smoking: ['Never', 'Socially', 'Regularly', 'Trying to quit', 'Other'],
  workout: ['Never', 'Sometimes', 'Often', 'Every day', 'Other'],
  pets: ['Dog', 'Cat', 'Both', 'Other pets', 'None', 'Want one'],
  kids: ['Have kids', "Don't have, want someday", "Don't want", 'Not sure', 'Other'],
  zodiac: ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces', 'Other'],
  personality: ['INTJ', 'INTP', 'ENTJ', 'ENTP', 'INFJ', 'INFP', 'ENFJ', 'ENFP', 'ISTJ', 'ISFJ', 'ESTJ', 'ESFJ', 'ISTP', 'ISFP', 'ESTP', 'ESFP', 'Other'],
  languages: ['Hindi', 'English', 'Bengali', 'Marathi', 'Telugu', 'Tamil', 'Gujarati', 'Urdu', 'Kannada', 'Odia', 'Malayalam', 'Punjabi', 'Assamese', 'Other'],
  house: [['gulabi', 'House of Gulabi'], ['kesari', 'House of Kesari'], ['neel', 'House of Neel'], ['hara', 'House of Hara']],
  prompts: ['A perfect Sunday looks like', "I'm happiest when", 'My coming-out story in one line', 'The way to my heart is', "I'll fall for you if", 'My ideal first plan is', 'Two truths and a lie', "Don't be surprised if I", 'Green flags I look for', 'My house would describe me as'],
  plan_categories: ['Parties', 'Dinners', 'Comedy', 'Concerts', 'Talks', 'Fitness', 'Mind', 'Events', 'Sports', 'Workshops', 'Trips', 'Food', 'Wellness', 'Fashion', 'Volunteer', 'Gaming', 'Other'],
  report_reasons: [['fake', 'Fake profile or scam'], ['harass', 'Harassment or hate'], ['outing', 'Threatening to out someone'], ['underage', 'May be under 18'], ['sexual', 'Unwanted sexual content'], ['safety', 'Felt unsafe when we met'], ['spam', 'Spam or selling'], ['other', 'Something else']],
  afterglow_tags: ['Respectful', 'Matched their photos', 'On time', 'Great conversation', 'Felt safe', 'Would meet again'],
  counsel_kinds: [['personal', 'Personal'], ['relationship', 'Relationship'], ['career', 'Career']],
};

export const MODES = ['friends', 'activity', 'dating', 'casual'];
export const UNWIND = ['dating', 'casual'];
export const isUnwind = (m) => UNWIND.includes(m);

const keysOf = (list) => list.map((x) => (Array.isArray(x) ? x[0] : x));

export const str = (v, name, { min = 0, max = 200, required = false } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${name} is required`, { field: name });
    return null;
  }
  if (typeof v !== 'string') throw bad(`${name} must be text`, { field: name });
  const s = v.trim().replace(/\s+/g, (m) => (m.includes('\n') ? '\n' : ' '));
  if (s.length < min) throw bad(`${name} is too short`, { field: name });
  if (s.length > max) throw bad(`${name} is too long (max ${max})`, { field: name });
  return s;
};

export const oneOf = (v, name, list, { required = false } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`Choose your ${name}`, { field: name });
    return null;
  }
  if (!keysOf(list).includes(v)) throw bad(`${name}: "${v}" is not one of the choices`, { field: name });
  return v;
};

export const manyOf = (v, name, list, { min = 0, max = 20 } = {}) => {
  if (v === undefined || v === null) v = [];
  if (!Array.isArray(v)) throw bad(`${name} must be a list`, { field: name });
  const keys = keysOf(list);
  const out = [...new Set(v)];
  for (const x of out) if (!keys.includes(x)) throw bad(`${name}: "${x}" is not one of the choices`, { field: name });
  if (out.length < min) throw bad(`Pick at least ${min} for ${name}`, { field: name });
  if (out.length > max) throw bad(`Pick at most ${max} for ${name}`, { field: name });
  return out;
};

export const tags = (v, name, { max = 15, len = 30 } = {}) => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw bad(`${name} must be a list`, { field: name });
  const out = [...new Set(v.map((x) => str(x, name, { max: len })).filter(Boolean))];
  if (out.length > max) throw bad(`At most ${max} ${name}`, { field: name });
  return out;
};

export const int = (v, name, min, max, { required = false } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${name} is required`, { field: name });
    return null;
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${name} must be a whole number from ${min} to ${max}`, { field: name });
  return n;
};

export const num = (v, name, min, max) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${name} is out of range`, { field: name });
  return n;
};

export const bool = (v) => (v ? 1 : 0);

export function email(v, { required = false } = {}) {
  const s = str(v, 'email', { max: 254, required });
  if (!s) return null;
  const e = s.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw bad('Enter a valid email address', { field: 'email' });
  return e;
}

// Indian numbers by default: 10 digits starting 6-9 become +91…; others need a + country code.
export function phone(v, { required = false } = {}) {
  const s = str(v, 'phone', { max: 20, required });
  if (!s) return null;
  let d = s.replace(/[\s\-().]/g, '');
  if (/^0\d{10}$/.test(d)) d = d.slice(1);
  if (/^[6-9]\d{9}$/.test(d)) return '+91' + d;
  if (/^91[6-9]\d{9}$/.test(d)) return '+' + d;
  if (/^\+\d{8,15}$/.test(d)) return d;
  throw bad('Enter a valid mobile number', { field: 'phone' });
}

export function password(v) {
  if (typeof v !== 'string' || v.length < 8) throw bad('Password must be at least 8 characters', { field: 'password' });
  if (v.length > 128) throw bad('Password is too long', { field: 'password' });
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) throw bad('Password needs at least one letter and one number', { field: 'password' });
  return v;
}

export function ageFromDob(dob) {
  const [y, m, d] = dob.split('-').map(Number);
  const t = new Date();
  let age = t.getUTCFullYear() - y;
  if (t.getUTCMonth() + 1 < m || (t.getUTCMonth() + 1 === m && t.getUTCDate() < d)) age--;
  return age;
}

export function dob(v) {
  const s = str(v, 'date of birth', { required: true, max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw bad('Date of birth must look like 1998-04-21', { field: 'dob' });
  const dt = new Date(s + 'T00:00:00Z');
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== s) throw bad('That date of birth is not a real date', { field: 'dob' });
  const age = ageFromDob(s);
  if (age < 18) throw bad('You need to be 18 or older to join Spectrum', { field: 'dob', code: 'underage' });
  if (age > 100) throw bad('Check your date of birth', { field: 'dob' });
  return s;
}

export function username(v) {
  const s = str(v, 'username', { max: 24 });
  if (!s) return null;
  const u = s.toLowerCase();
  if (!/^[a-z0-9_.]{3,24}$/.test(u)) throw bad('Username: 3–24 letters, numbers, _ or .', { field: 'username' });
  return u;
}

export function prompts(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 3) throw bad('Up to 3 prompts', { field: 'prompts' });
  return v.map((p) => ({
    q: oneOf(p && p.q, 'prompt question', OPTIONS.prompts, { required: true }),
    a: str(p && p.a, 'prompt answer', { required: true, max: 200 }),
  }));
}

export const J = (v, def) => {
  if (v === null || v === undefined) return def;
  try { return JSON.parse(v); } catch { return def; }
};
