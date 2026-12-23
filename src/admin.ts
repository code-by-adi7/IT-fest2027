import { supabase } from './lib/supabase';

const COLUMNS = [
  'registration_code', 'event_id', 'participant_name', 'register_no','phone',
  'year', 'teammate_name', 'teammate_reg_no', 'created_at',
] as const;
type Row = Record<(typeof COLUMNS)[number], string | null>;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const login = $<HTMLFormElement>('login');
const status = $('status');
const panel = $('panel');
const filter = $<HTMLSelectElement>('filter');
let rows: Row[] = [];

const visible = () => rows.filter((r) => !filter.value || r.event_id === filter.value);

function render() {
  const table = $<HTMLTableElement>('table');
  table.replaceChildren();
  const head = table.insertRow();
  COLUMNS.forEach((c) => {
    const th = document.createElement('th');
    th.textContent = c.replace(/_/g, ' ');
    head.append(th);
  });
  visible().forEach((r) => {
    const tr = table.insertRow();
    // textContent, never innerHTML: this data was typed by the public
    COLUMNS.forEach((c) => (tr.insertCell().textContent = r[c] ?? ''));
  });
  $('count').textContent = `${visible().length} registrations`;
}

async function load() {
  const all: Row[] = [];
  // Supabase returns at most 1000 rows per request by default
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('registrations')
      .select(COLUMNS.join(','))
      .order('created_at', { ascending: false })
      .range(from, from + 999);
    if (error) {
      status.textContent = error.message;
      return;
    }
    all.push(...(data as unknown as Row[]));
    if (data.length < 1000) break;
  }
  rows = all;
  render();
}

async function start() {
  const { data: { session } } = await supabase.auth.getSession();
  let isAdmin = false;
  if (session) {
    const { data } = await supabase.from('admins').select('user_id').maybeSingle();
    isAdmin = !!data;
    if (!isAdmin) {
      await supabase.auth.signOut();
      status.textContent = 'This account is not an admin.';
    }
  }
  login.hidden = isAdmin;
  panel.hidden = !isAdmin;
  if (isAdmin) await load();
}

login.addEventListener('submit', async (e) => {
  e.preventDefault();
  status.textContent = 'Logging in...';
  const { error } = await supabase.auth.signInWithPassword({
    email: $<HTMLInputElement>('email').value.trim(),
    password: $<HTMLInputElement>('password').value,
  });
  if (error) {
    status.textContent = error.status === 429 ? 'Too many attempts. Wait a few minutes.' : 'Login failed.';
    return;
  }
  status.textContent = '';
  login.reset();
  await start();
});

filter.addEventListener('change', render);
$('refresh').addEventListener('click', load);
$('logout').addEventListener('click', async () => {
  await supabase.auth.signOut();
  location.reload();
});
$('export').addEventListener('click', () => {
  // The leading quote stops Excel from running a typed value as a formula
  const cell = (v: string | null) => {
    const s = v ?? '';
    return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
  };
  const csv = [COLUMNS.join(','), ...visible().map((r) => COLUMNS.map((c) => cell(r[c])).join(','))].join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  link.download = 'registrations.csv';
  link.click();
  URL.revokeObjectURL(link.href);
});

start();
