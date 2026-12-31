import { ENV } from './env.js';

export const APP_NAME = 'SchoolSync';
export const APP_VERSION = '2.2.0';

export const SUPABASE_CONFIG = {
  url: (typeof window !== 'undefined' && window.SCHOOLSYNC_SUPABASE_URL) || ENV.SUPABASE_URL || 'https://YOUR_PROJECT_ID.supabase.co',
  anonKey: (typeof window !== 'undefined' && window.SCHOOLSYNC_SUPABASE_ANON_KEY) || ENV.SUPABASE_ANON_KEY || 'YOUR_SUPABASE_ANON_KEY',
};

export const SCHOOL_CLASSES = [
  'Nursery', 'LKG', 'UKG',
  'Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5', 'Class 6',
  'Class 7', 'Class 8', 'Class 9', 'Class 10', 'Class 11', 'Class 12',
];

export const SCHOOL_SECTIONS = ['A', 'B', 'C', 'D'];

export const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque'];

export const SCHOOL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const ROLE_LABELS = {
  admin: 'Admin',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent',
};

const KNOWN_ROUTES = ['login', 'signup', 'forgot-password', 'update-password', 'dashboard'];

function detectBasePath() {
  if (typeof window === 'undefined') return '/';
  const pathname = window.location.pathname || '/';
  for (const route of KNOWN_ROUTES) {
    const marker = `/${route}/`;
    const idx = pathname.indexOf(marker);
    if (idx !== -1) return pathname.slice(0, idx + 1);
    if (pathname.endsWith(`/${route}`)) return pathname.slice(0, pathname.length - route.length);
  }
  return pathname.endsWith('/') ? pathname : pathname.replace(/[^/]*$/, '');
}

export const BASE_PATH = detectBasePath();

export function routeUrl(subpath = '') {
  const clean = String(subpath).replace(/^\/+/, '');
  return `${BASE_PATH}${clean}`;
}

export function absoluteRouteUrl(subpath = '') {
  if (typeof window === 'undefined') return routeUrl(subpath);
  return `${window.location.origin}${routeUrl(subpath)}`;
}

export function isSupabaseConfigured() {
  return (
    Boolean(SUPABASE_CONFIG.url) &&
    Boolean(SUPABASE_CONFIG.anonKey) &&
    !SUPABASE_CONFIG.url.includes('YOUR_PROJECT_ID') &&
    !SUPABASE_CONFIG.anonKey.includes('YOUR_SUPABASE_ANON_KEY')
  );
}
