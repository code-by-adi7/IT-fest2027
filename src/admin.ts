import { supabase } from './lib/supabase';
import {
  DELETED_EVENTS_STORAGE_KEY,
  EVENTS,
  EVENTS_STORAGE_KEY,
  type Coordinator,
  type EventRound,
  type FestEvent,
} from './data/festData';

const COLUMNS = [
  'registration_code', 'event_id', 'participant_name', 'register_no', 'phone',
  'year', 'teammate_name', 'teammate_reg_no', 'created_at',
] as const;
type Row = Record<(typeof COLUMNS)[number], string | null>;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const login = $<HTMLFormElement>('login');
const status = $('status');
const panel = $('panel');
const filter = $<HTMLSelectElement>('filter');
const search = $<HTMLInputElement>('search');
let rows: Row[] = [];

const visible = () => {
  const q = search.value.trim().toLowerCase();
  return rows.filter((r) => {
    if (filter.value === 'gaming-bgmi') {
      const isBgmi = r.event_id === 'gaming-bgmi' || (r.event_id === 'gaming' && (r.registration_code ?? '').includes('-BGMI'));
      if (!isBgmi) return false;
    } else if (filter.value === 'gaming-efootball') {
      const isEfb = r.event_id === 'gaming-efootball' || (r.event_id === 'gaming' && (r.registration_code ?? '').includes('-EFB'));
      if (!isEfb) return false;
    } else if (filter.value && r.event_id !== filter.value) {
      return false;
    }
    if (!q) return true;
    return COLUMNS.some((c) => (r[c] ?? '').toLowerCase().includes(q));
  });
};

function updateStats() {
  $('stat-total').textContent = String(rows.length);
  $('stat-web').textContent = String(rows.filter((r) => r.event_id === 'web-designing').length);
  $('stat-launchpad').textContent = String(rows.filter((r) => r.event_id === 'leonida-launchpad').length);
  $('stat-ctf').textContent = String(rows.filter((r) => r.event_id === 'ctf').length);
  $('stat-bgmi').textContent = String(
    rows.filter((r) => r.event_id === 'gaming-bgmi' || (r.event_id === 'gaming' && (r.registration_code ?? '').includes('-BGMI'))).length
  );
  $('stat-efootball').textContent = String(
    rows.filter((r) => r.event_id === 'gaming-efootball' || (r.event_id === 'gaming' && (r.registration_code ?? '').includes('-EFB'))).length
  );
}

function render() {
  updateStats();
  const table = $<HTMLTableElement>('table');
  table.replaceChildren();
  const head = table.insertRow();
  COLUMNS.forEach((c) => {
    const th = document.createElement('th');
    th.textContent = c.replace(/_/g, ' ');
    head.append(th);
  });
  const thAct = document.createElement('th');
  thAct.textContent = 'actions';
  head.append(thAct);

  const list = visible();
  list.forEach((r) => {
    const tr = table.insertRow();
    // textContent, never innerHTML: this data was typed by the public
    COLUMNS.forEach((c) => {
      const td = tr.insertCell();
      const val = r[c] ?? '';
      if (c === 'registration_code' && val) {
        const span = document.createElement('span');
        span.className = 'code-pill';
        span.textContent = val;
        td.append(span);
      } else if (c === 'event_id' && val) {
        const badge = document.createElement('span');
        const kind =
          val === 'web-designing' || val === 'techwalk' || val === 'photo-videography'
            ? 'badge--web'
            : val === 'leonida-launchpad' || val === 'gaming' || val === 'escape-room'
              ? 'badge--launchpad'
              : 'badge--ctf';
        badge.className = `badge ${kind}`;
        const code = r.registration_code ?? '';
        badge.textContent =
          val === 'gaming' && code.includes('-BGMI')
            ? 'gaming (BGMI)'
            : val === 'gaming' && code.includes('-EFB')
              ? 'gaming (E-Football)'
              : val;
        td.append(badge);
      } else if (c === 'created_at' && val) {
        const dt = new Date(val);
        td.textContent = Number.isNaN(dt.getTime()) ? val : dt.toLocaleString();
      } else {
        td.textContent = val;
      }
    });
    const tdAct = tr.insertCell();
    tdAct.style.display = 'flex';
    tdAct.style.gap = '0.4rem';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = 'Edit';
    editBtn.style.padding = '0.28rem 0.65rem';
    editBtn.style.fontSize = '0.78rem';
    editBtn.addEventListener('click', () => openRegEdit(r));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-danger';
    delBtn.textContent = 'Delete';
    delBtn.style.padding = '0.28rem 0.65rem';
    delBtn.style.fontSize = '0.78rem';
    delBtn.addEventListener('click', () => deleteRegistration(r));

    tdAct.append(editBtn, delBtn);
  });
  $('count').textContent = `${list.length} registrations`;
}

let editingRegCode: string | null = null;
const regEditCard = $('reg-edit-card');

async function deleteRegistration(r: Row) {
  const code = r.registration_code;
  if (!code) return;
  if (!confirm(`Delete participant "${r.participant_name ?? ''}" (${code})?`)) return;
  status.textContent = `Deleting ${code}...`;
  const { error } = await supabase.from('registrations').delete().eq('registration_code', code);
  if (error) {
    status.textContent = `Delete failed: ${error.message}`;
    return;
  }
  rows = rows.filter((x) => x.registration_code !== code);
  if (editingRegCode === code) {
    editingRegCode = null;
    regEditCard.hidden = true;
  }
  render();
  status.textContent = `Deleted registration ${code}.`;
}

const edBgmiFields = $('ed-bgmi-fields');
const syncEdBgmiFields = () => {
  edBgmiFields.hidden = $<HTMLSelectElement>('ed-event').value !== 'gaming-bgmi';
};
$<HTMLSelectElement>('ed-event').addEventListener('change', syncEdBgmiFields);

function openRegEdit(r: Row) {
  editingRegCode = r.registration_code;
  $('reg-edit-title').textContent = `Edit Registration: ${r.registration_code ?? ''}`;
  $<HTMLInputElement>('ed-name').value = r.participant_name ?? '';
  $<HTMLInputElement>('ed-regno').value = r.register_no ?? '';
  $<HTMLInputElement>('ed-phone').value = r.phone ?? '';
  $<HTMLSelectElement>('ed-year').value = r.year ?? '1st Year';
  const code = r.registration_code ?? '';
  const edEventVal =
    r.event_id === 'gaming' && code.includes('-BGMI')
      ? 'gaming-bgmi'
      : r.event_id === 'gaming' && code.includes('-EFB')
        ? 'gaming-efootball'
        : r.event_id ?? 'web-designing';
  $<HTMLSelectElement>('ed-event').value = edEventVal;

  const names = (r.teammate_name ?? '').split(',').map((s) => s.trim());
  const regs = (r.teammate_reg_no ?? '').split(',').map((s) => s.trim());
  $<HTMLInputElement>('ed-p2-name').value = names[0] ?? '';
  $<HTMLInputElement>('ed-p2-regno').value = regs[0] ?? '';
  $<HTMLInputElement>('ed-p3-name').value = names[1] ?? '';
  $<HTMLInputElement>('ed-p3-regno').value = regs[1] ?? '';
  $<HTMLInputElement>('ed-p4-name').value = names[2] ?? '';
  $<HTMLInputElement>('ed-p4-regno').value = regs[2] ?? '';
  syncEdBgmiFields();

  regEditCard.hidden = false;
  regEditCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

$('reg-edit-cancel').addEventListener('click', () => {
  editingRegCode = null;
  regEditCard.hidden = true;
});

$('reg-edit-save').addEventListener('click', async () => {
  if (!editingRegCode) return;
  const selEvent = $<HTMLSelectElement>('ed-event').value;
  const isBgmi = selEvent === 'gaming-bgmi';
  const isEfb = selEvent === 'gaming-efootball';
  const p2Name = $<HTMLInputElement>('ed-p2-name').value.trim();
  const p2Reg = $<HTMLInputElement>('ed-p2-regno').value.trim().toUpperCase();
  const p3Name = $<HTMLInputElement>('ed-p3-name').value.trim();
  const p3Reg = $<HTMLInputElement>('ed-p3-regno').value.trim().toUpperCase();
  const p4Name = $<HTMLInputElement>('ed-p4-name').value.trim();
  const p4Reg = $<HTMLInputElement>('ed-p4-regno').value.trim().toUpperCase();

  const patch = {
    participant_name: $<HTMLInputElement>('ed-name').value.trim(),
    register_no: $<HTMLInputElement>('ed-regno').value.trim().toUpperCase(),
    phone: $<HTMLInputElement>('ed-phone').value.trim(),
    year: $<HTMLSelectElement>('ed-year').value,
    event_id: isBgmi || isEfb ? 'gaming' : selEvent,
    teammate_name: isBgmi ? [p2Name, p3Name, p4Name].filter(Boolean).join(', ') || null : p2Name || null,
    teammate_reg_no: isBgmi ? [p2Reg, p3Reg, p4Reg].filter(Boolean).join(', ') || null : p2Reg || null,
  };
  status.textContent = `Updating ${editingRegCode}...`;
  const { error } = await supabase
    .from('registrations')
    .update(patch)
    .eq('registration_code', editingRegCode);
  if (error) {
    status.textContent = `Update failed: ${error.message}`;
    return;
  }
  const target = rows.find((x) => x.registration_code === editingRegCode);
  if (target) Object.assign(target, patch);
  regEditCard.hidden = true;
  editingRegCode = null;
  render();
  status.textContent = 'Registration updated!';
});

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

// ================= EVENT DETAILS EDITOR (LOCAL DRAFT + TS/JSON EXPORT) =================
type EditableEvent = Omit<FestEvent, 'id'> & { id: string };

function loadDeletedIds(): string[] {
  try {
    const raw = localStorage.getItem(DELETED_EVENTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(String);
    }
  } catch {
    // ignore invalid localStorage
  }
  return [];
}

let deletedEventIds: string[] = loadDeletedIds();

function loadStoredEvents(): EditableEvent[] {
  const dead = new Set(deletedEventIds);
  try {
    const raw = localStorage.getItem(EVENTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return (parsed as EditableEvent[]).filter((e) => !dead.has(e.id));
      }
    }
  } catch {
    // ignore invalid localStorage
  }
  return (structuredClone(EVENTS) as EditableEvent[]).filter((e) => !dead.has(e.id));
}

let editableEvents: EditableEvent[] = loadStoredEvents();
let activeEventIdx = 0;
let activeRounds: EventRound[] = [];

const evSelect = $<HTMLSelectElement>('ev-select');
const evColor = $<HTMLInputElement>('ev-color');
const evColorHex = $<HTMLInputElement>('ev-color-hex');
const evRoundsWrap = $('ev-rounds');
const evOutput = $<HTMLTextAreaElement>('ev-output');

function renderEventSelect() {
  evSelect.replaceChildren();
  editableEvents.forEach((ev, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = `${ev.name || ev.id} (${ev.id})`;
    evSelect.append(opt);
  });
  evSelect.value = String(Math.min(activeEventIdx, Math.max(0, editableEvents.length - 1)));
}

function renderRounds() {
  evRoundsWrap.replaceChildren();
  activeRounds.forEach((rnd, idx) => {
    const row = document.createElement('div');
    row.className = 'round-item';

    const mkInput = (placeholder: string, value: string, onChange: (v: string) => void) => {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.placeholder = placeholder;
      inp.value = value;
      inp.addEventListener('input', () => {
        onChange(inp.value);
        refreshEventOutput();
      });
      return inp;
    };

    row.append(
      mkInput('Round title', rnd.title ?? '', (v) => (rnd.title = v)),
      mkInput('Duration (optional)', rnd.duration ?? '', (v) => (rnd.duration = v || undefined)),
      mkInput('Format (optional)', rnd.format ?? '', (v) => (rnd.format = v || undefined)),
      mkInput('Task / description', rnd.task ?? '', (v) => (rnd.task = v || undefined))
    );

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'btn-danger';
    rm.textContent = 'Remove';
    rm.addEventListener('click', () => {
      activeRounds.splice(idx, 1);
      renderRounds();
      refreshEventOutput();
    });
    row.append(rm);
    evRoundsWrap.append(row);
  });
}

function collectCurrentEvent(): EditableEvent {
  const prev = editableEvents[activeEventIdx];
  const hexStr = /^#[0-9a-f]{6}$/i.test(evColorHex.value.trim()) ? evColorHex.value.trim() : '#00f0ff';
  const splitLines = (id: string) =>
    $<HTMLTextAreaElement>(id).value
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

  const rules = splitLines('ev-rules');
  const instructions = splitLines('ev-instructions');
  const parseCoords = (id: string): Coordinator[] =>
    splitLines(id).map((line) => {
      const parts = line.split(/\s*[-–|:]\s*/);
      return {
        name: (parts[0] || line).trim(),
        phone: (parts.slice(1).join(' - ') || '[Phone]').trim(),
      };
    });
  const facultyCoordinators = parseCoords('ev-faculty');
  const studentCoordinators = parseCoords('ev-students');
  const cleanRounds = activeRounds
    .filter((r) => r.title.trim())
    .map((r) => ({
      title: r.title.trim(),
      ...(r.duration?.trim() ? { duration: r.duration.trim() } : {}),
      ...(r.format?.trim() ? { format: r.format.trim() } : {}),
      ...(r.task?.trim() ? { task: r.task.trim() } : {}),
    }));

  return {
    id: $<HTMLInputElement>('ev-id').value.trim().toLowerCase().replace(/\s+/g, '-') || 'new-event',
    name: $<HTMLInputElement>('ev-name').value.trim() || 'Untitled Event',
    shortName: $<HTMLInputElement>('ev-short').value.trim() || 'EVENT',
    tagline: $<HTMLInputElement>('ev-tagline').value.trim(),
    description: $<HTMLTextAreaElement>('ev-desc').value.trim(),
    teamSize: $<HTMLInputElement>('ev-team').value.trim() || '[TBA]',
    ...($<HTMLInputElement>('ev-duration').value.trim()
      ? { duration: $<HTMLInputElement>('ev-duration').value.trim() }
      : {}),
    side: ($<HTMLSelectElement>('ev-side').value === 'right' ? 'right' : 'left'),
    accentColor: hexStr,
    accentHex: parseInt(hexStr.slice(1), 16),
    tPos: prev?.tPos ?? 0.5,
    ...(cleanRounds.length ? { rounds: cleanRounds } : {}),
    ...(rules.length ? { rules } : {}),
    ...(instructions.length ? { importantInstructions: instructions } : {}),
    ...(facultyCoordinators.length ? { facultyCoordinators } : {}),
    ...(studentCoordinators.length ? { studentCoordinators } : {}),
    visibleTabs: {
      overview: $<HTMLInputElement>('ev-show-overview').checked,
      rounds: $<HTMLInputElement>('ev-show-rounds').checked,
      rules: $<HTMLInputElement>('ev-show-rules').checked,
      contact: $<HTMLInputElement>('ev-show-contact').checked,
    },
  };
}

function refreshEventOutput() {
  const ev = collectCurrentEvent();
  evOutput.value = JSON.stringify(ev, null, 2);
}

function populateEventForm(idx: number) {
  activeEventIdx = idx;
  const ev = editableEvents[idx];
  if (!ev) return;
  $<HTMLInputElement>('ev-id').value = ev.id;
  $<HTMLInputElement>('ev-name').value = ev.name;
  $<HTMLInputElement>('ev-short').value = ev.shortName;
  $<HTMLInputElement>('ev-tagline').value = ev.tagline;
  $<HTMLInputElement>('ev-team').value = ev.teamSize;
  $<HTMLInputElement>('ev-duration').value = ev.duration ?? '';
  $<HTMLSelectElement>('ev-side').value = ev.side;
  evColor.value = ev.accentColor;
  evColorHex.value = ev.accentColor;
  $<HTMLTextAreaElement>('ev-desc').value = ev.description;
  $<HTMLTextAreaElement>('ev-rules').value = (ev.rules ?? []).join('\n');
  $<HTMLTextAreaElement>('ev-instructions').value = (ev.importantInstructions ?? ev.beforeYouArrive ?? []).join('\n');
  const fmtCoords = (list?: Coordinator[]) => (list ?? []).map((c) => `${c.name} - ${c.phone}`).join('\n');
  $<HTMLTextAreaElement>('ev-faculty').value = fmtCoords(ev.facultyCoordinators);
  $<HTMLTextAreaElement>('ev-students').value = fmtCoords(ev.studentCoordinators);
  $<HTMLInputElement>('ev-show-overview').checked = ev.visibleTabs?.overview !== false;
  $<HTMLInputElement>('ev-show-rounds').checked = ev.visibleTabs?.rounds !== false;
  $<HTMLInputElement>('ev-show-rules').checked = ev.visibleTabs?.rules !== false;
  $<HTMLInputElement>('ev-show-contact').checked = ev.visibleTabs?.contact !== false;
  activeRounds = structuredClone(
    ev.rounds ??
      ev.missions?.map((m) => ({
        title: m.title,
        task: m.description,
      })) ??
      []
  );
  renderRounds();
  refreshEventOutput();
}

evColor.addEventListener('input', () => {
  evColorHex.value = evColor.value;
  refreshEventOutput();
});
evColorHex.addEventListener('input', () => {
  if (/^#[0-9a-f]{6}$/i.test(evColorHex.value.trim())) evColor.value = evColorHex.value.trim();
  refreshEventOutput();
});

['ev-id', 'ev-name', 'ev-short', 'ev-tagline', 'ev-team', 'ev-duration', 'ev-side', 'ev-desc', 'ev-rules', 'ev-instructions', 'ev-faculty', 'ev-students']
  .forEach((id) => $(id).addEventListener('input', refreshEventOutput));

['ev-show-overview', 'ev-show-rounds', 'ev-show-rules', 'ev-show-contact']
  .forEach((id) => $(id).addEventListener('change', refreshEventOutput));

evSelect.addEventListener('change', () => populateEventForm(Number(evSelect.value)));

$('ev-add-round').addEventListener('click', () => {
  activeRounds.push({ title: '', duration: '', format: '', task: '' });
  renderRounds();
});

$('ev-new').addEventListener('click', () => {
  const newEv: EditableEvent = {
    id: `event-${editableEvents.length + 1}`,
    name: 'New Event',
    shortName: 'NEW EVENT',
    tagline: 'Show your skills in Leonida.',
    description: '',
    teamSize: '[TBA]',
    side: editableEvents.length % 2 === 0 ? 'left' : 'right',
    accentColor: '#00f0ff',
    accentHex: 0x00f0ff,
    tPos: 0.72,
    rounds: [{ title: 'Round 1', format: '', task: '' }],
    rules: [],
  };
  editableEvents.push(newEv);
  activeEventIdx = editableEvents.length - 1;
  renderEventSelect();
  populateEventForm(activeEventIdx);
});

$('ev-save').addEventListener('click', async () => {
  const saved = collectCurrentEvent();
  editableEvents[activeEventIdx] = saved;
  deletedEventIds = deletedEventIds.filter((id) => id !== saved.id);
  localStorage.setItem(DELETED_EVENTS_STORAGE_KEY, JSON.stringify(deletedEventIds));
  localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify(editableEvents));
  renderEventSelect();
  refreshEventOutput();
  status.textContent = `Publishing "${saved.name}" to Supabase...`;

  const missionsWithCoords = [
    ...(saved.missions ?? []).filter((m) => m?.title !== '__coordinators__' && m?.title !== '__visible_tabs__'),
    ...(saved.facultyCoordinators?.length || saved.studentCoordinators?.length
      ? [
          {
            title: '__coordinators__',
            description: JSON.stringify({
              faculty: saved.facultyCoordinators ?? [],
              student: saved.studentCoordinators ?? [],
            }),
          },
        ]
      : []),
    ...(saved.visibleTabs
      ? [
          {
            title: '__visible_tabs__',
            description: JSON.stringify(saved.visibleTabs),
          },
        ]
      : []),
  ];

  const basePayload = {
    id: saved.id,
    name: saved.name,
    short_name: saved.shortName,
    tagline: saved.tagline,
    description: saved.description,
    team_size: saved.teamSize,
    duration: saved.duration ?? null,
    side: saved.side,
    accent_color: saved.accentColor,
    accent_hex: saved.accentHex,
    t_pos: saved.tPos,
    rounds: saved.rounds ?? [],
    missions: missionsWithCoords,
    rules: saved.rules ?? [],
    important_instructions: saved.importantInstructions ?? [],
    before_you_arrive: saved.beforeYouArrive ?? [],
    updated_at: new Date().toISOString(),
  };

  try {
    let { error } = await supabase.from('fest_events').upsert({
      ...basePayload,
      faculty_coordinators: saved.facultyCoordinators ?? [],
      student_coordinators: saved.studentCoordinators ?? [],
    });
    if (error && /column|schema|PGRST204/i.test(`${error.message} ${error.code ?? ''}`)) {
      ({ error } = await supabase.from('fest_events').upsert(basePayload));
    }
    if (!error) {
      status.textContent = `Saved "${saved.name}" to Supabase — live on main page!`;
    } else {
      status.textContent = `Saved locally; Supabase error: ${error.message}`;
    }
  } catch (err) {
    status.textContent = `Saved locally; Supabase error: ${err instanceof Error ? err.message : 'Unknown error'}`;
  }
});

$('ev-copy-ts').addEventListener('click', async () => {
  editableEvents[activeEventIdx] = collectCurrentEvent();
  refreshEventOutput();
  try {
    await navigator.clipboard.writeText(evOutput.value);
    status.textContent = 'Copied event snippet to clipboard!';
  } catch {
    evOutput.select();
    status.textContent = 'Select and copy the generated snippet below.';
  }
});

$('ev-download').addEventListener('click', () => {
  editableEvents[activeEventIdx] = collectCurrentEvent();
  const blob = new Blob([JSON.stringify(editableEvents, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'events.json';
  link.click();
  URL.revokeObjectURL(link.href);
});

$('ev-delete').addEventListener('click', async () => {
  const target = editableEvents[activeEventIdx];
  if (!target) return;
  if (!confirm(`Delete event "${target.name}" (${target.id})?`)) return;

  editableEvents.splice(activeEventIdx, 1);
  if (!deletedEventIds.includes(target.id)) deletedEventIds.push(target.id);
  localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify(editableEvents));
  localStorage.setItem(DELETED_EVENTS_STORAGE_KEY, JSON.stringify(deletedEventIds));
  activeEventIdx = Math.max(0, Math.min(activeEventIdx, editableEvents.length - 1));
  renderEventSelect();
  if (editableEvents.length > 0) populateEventForm(activeEventIdx);
  status.textContent = `Deleting "${target.name}" from Supabase...`;

  try {
    const { error: delErr } = await supabase.from('fest_events').delete().eq('id', target.id);
    const { error: markErr } = await supabase.from('fest_events').upsert({
      id: '__deleted_events__',
      name: '__deleted__',
      short_name: '__deleted__',
      rules: deletedEventIds,
      updated_at: new Date().toISOString(),
    });
    if (!delErr && !markErr) {
      status.textContent = `Deleted "${target.name}" from Supabase — removed from main page!`;
    } else {
      status.textContent = `Deleted locally; Supabase error: ${(delErr || markErr)?.message}`;
    }
  } catch (err) {
    status.textContent = `Deleted locally; Supabase error: ${err instanceof Error ? err.message : 'Unknown error'}`;
  }
});

$('ev-reset').addEventListener('click', async () => {
  localStorage.removeItem(EVENTS_STORAGE_KEY);
  localStorage.removeItem(DELETED_EVENTS_STORAGE_KEY);
  deletedEventIds = [];
  editableEvents = structuredClone(EVENTS) as EditableEvent[];
  activeEventIdx = 0;
  renderEventSelect();
  populateEventForm(0);
  await supabase.from('fest_events').delete().eq('id', '__deleted_events__');
  status.textContent = 'Reset event drafts to festData.ts defaults.';
});

const tabReg = $('tab-reg');
const tabEvents = $('tab-events');
const regView = $('reg-view');
const eventsView = $('events-view');

tabReg.addEventListener('click', () => {
  tabReg.classList.add('is-active');
  tabEvents.classList.remove('is-active');
  regView.hidden = false;
  eventsView.hidden = true;
});

tabEvents.addEventListener('click', async () => {
  tabEvents.classList.add('is-active');
  tabReg.classList.remove('is-active');
  regView.hidden = true;
  eventsView.hidden = false;
  try {
    const { data, error } = await supabase.from('fest_events').select('*');
    if (!error && data && data.length > 0) {
      const delRow = (data as Record<string, unknown>[]).find((r) => String(r.id) === '__deleted_events__');
      if (Array.isArray(delRow?.rules)) {
        deletedEventIds = Array.from(new Set([...deletedEventIds, ...(delRow.rules as string[])]));
        localStorage.setItem(DELETED_EVENTS_STORAGE_KEY, JSON.stringify(deletedEventIds));
      }
      const dead = new Set(deletedEventIds);
      editableEvents = editableEvents.filter((e) => !dead.has(e.id));

      for (const row of data as Record<string, unknown>[]) {
        const id = String(row.id);
        if (id === '__deleted_events__' || dead.has(id)) continue;
        const rawMissions = Array.isArray(row.missions) ? (row.missions as { title: string; description: string }[]) : [];
        const coordMeta = rawMissions.find((m) => m?.title === '__coordinators__');
        const tabsMeta = rawMissions.find((m) => m?.title === '__visible_tabs__');
        const cleanMissions = rawMissions.filter(
          (m) => m?.title !== '__coordinators__' && m?.title !== '__visible_tabs__'
        );
        let parsedCoords: { faculty?: Coordinator[]; student?: Coordinator[] } = {};
        if (coordMeta?.description) {
          try {
            parsedCoords = JSON.parse(coordMeta.description);
          } catch {
            // ignore malformed meta
          }
        }
        let parsedTabs: EditableEvent['visibleTabs'];
        if (tabsMeta?.description) {
          try {
            parsedTabs = JSON.parse(tabsMeta.description);
          } catch {
            // ignore malformed meta
          }
        }
        const fac =
          Array.isArray(row.faculty_coordinators) && row.faculty_coordinators.length
            ? (row.faculty_coordinators as Coordinator[])
            : parsedCoords.faculty;
        const stu =
          Array.isArray(row.student_coordinators) && row.student_coordinators.length
            ? (row.student_coordinators as Coordinator[])
            : parsedCoords.student;

        const mapped: EditableEvent = {
          id,
          name: String(row.name ?? id),
          shortName: String(row.short_name ?? row.name ?? id),
          tagline: String(row.tagline ?? ''),
          description: String(row.description ?? ''),
          teamSize: String(row.team_size ?? '[TBA]'),
          ...(row.duration ? { duration: String(row.duration) } : {}),
          side: row.side === 'right' ? 'right' : 'left',
          accentColor: String(row.accent_color ?? '#00f0ff'),
          accentHex: Number(row.accent_hex ?? 0x00f0ff),
          tPos: Number(row.t_pos ?? 0.5),
          ...(Array.isArray(row.rounds) && row.rounds.length ? { rounds: row.rounds as EventRound[] } : {}),
          ...(cleanMissions.length ? { missions: cleanMissions } : {}),
          ...(Array.isArray(row.rules) && row.rules.length ? { rules: row.rules as string[] } : {}),
          ...(Array.isArray(row.important_instructions) && row.important_instructions.length
            ? { importantInstructions: row.important_instructions as string[] }
            : {}),
          ...(Array.isArray(row.before_you_arrive) && row.before_you_arrive.length
            ? { beforeYouArrive: row.before_you_arrive as string[] }
            : {}),
          ...(Array.isArray(fac) && fac.length ? { facultyCoordinators: fac } : {}),
          ...(Array.isArray(stu) && stu.length ? { studentCoordinators: stu } : {}),
          ...(parsedTabs ? { visibleTabs: parsedTabs } : {}),
        };
        const idx = editableEvents.findIndex((e) => e.id === id);
        if (idx >= 0) editableEvents[idx] = mapped;
        else editableEvents.push(mapped);
      }
    }
  } catch {
    // fest_events table not created yet — use localStorage + festData.ts defaults
  }
  renderEventSelect();
  populateEventForm(activeEventIdx);
});

// ================= AUTH & REGISTRATIONS =================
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
search.addEventListener('input', render);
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
