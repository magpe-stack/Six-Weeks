'use strict';
/* =====================================================================
   Six Weeks — planejamento e execução em ciclos de 6 semanas (Shape Up)
   JavaScript puro, sem dependências. Seções:
   1. Utilidades   2. Modelo e persistência   3. Dados de exemplo
   4. UI comum     5. Mesa de apostas         6. Ciclo e Hill Chart
   7. Cool-down    8. Dados e portabilidade   9. Inicialização
   ===================================================================== */

/* ---------- 1. Utilidades ---------- */
const STORAGE_KEY = 'six-weeks:state';
const THEME_KEY = 'six-weeks:theme';
const CYCLE_DAYS = 42;
const COOLDOWN_DAYS = 14;
const STUCK_DAYS = 7;
const COLORS = ['#c2410c', '#1d4ed8', '#15803d', '#7e22ce', '#be123c', '#0f766e', '#a16207', '#4338ca'];
const NOTE_LISTS = [
  ['bugs', 'Bugs pontuais', 'Correções que cabem no intervalo'],
  ['experiments', 'Experimentos técnicos', 'Testar sem compromisso de entregar'],
  ['lessons', 'Lições aprendidas', 'O que o último ciclo ensinou'],
  ['ideas', 'Raw Ideas', 'Ideias brutas, antes de virarem Pitches'],
];

const $ = (selector, root = document) => root.querySelector(selector);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const nowISO = () => new Date().toISOString();

/** Cria elementos DOM. Texto do usuário nunca passa por innerHTML. */
function h(tag, props = {}, ...children) {
  const isSvg = ['svg', 'g', 'path', 'circle', 'line', 'rect', 'text', 'title'].includes(tag);
  const el = isSvg
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'value' || key === 'checked') el[key] = value;
    else if (key === 'class') el.setAttribute('class', value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const toDateInput = (date) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
};
const parseDate = (value) => {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const isDateString = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(parseDate(v).getTime());
const addDays = (date, days) => { const d = new Date(date); d.setDate(d.getDate() + days); return d; };
/** Diferença em dias de calendário (imune a horário de verão). */
const daysBetween = (from, to) => Math.round(
  (Date.UTC(to.getFullYear(), to.getMonth(), to.getDate())
    - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 86400000
);
const fmtDate = (date) => date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtDateTime = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* ---------- 2. Modelo e persistência ---------- */
const emptyState = () => ({
  version: 1,
  isExample: false,
  pitches: [],
  cycle: null,
  history: [],
  cooldown: { bugs: [], experiments: [], lessons: [], ideas: [], board: '' },
});

const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback);
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const iso = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : nowISO());

function normalizeSketch(strokes) {
  return list(strokes).map((s) => ({
    tool: ['ink', 'red', 'erase'].includes(s.tool) ? s.tool : 'ink',
    width: Number.isFinite(s.width) ? clamp(s.width, 0.005, 0.1) : 0.018,
    points: (Array.isArray(s.points) ? s.points : [])
      .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])),
  })).filter((s) => s.points.length);
}

function normalizePitch(p) {
  return {
    id: str(p.id) || uid(),
    title: str(p.title),
    problem: str(p.problem),
    appetite: p.appetite === 'small' ? 'small' : 'big',
    solution: str(p.solution),
    sketch: normalizeSketch(p.sketch),
    rabbitHoles: str(p.rabbitHoles),
    noGos: str(p.noGos),
    status: p.status === 'archived' ? 'archived' : 'shaped',
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

function normalizeCycle(c) {
  if (!c || typeof c !== 'object') return null;
  return {
    id: str(c.id) || uid(),
    startDate: isDateString(c.startDate) ? c.startDate : toDateInput(new Date()),
    closedAt: c.closedAt ? iso(c.closedAt) : null,
    bets: list(c.bets).map((b) => ({
      id: str(b.id) || uid(),
      pitch: normalizePitch(b.pitch || {}),
      status: ['active', 'shipped', 'stopped'].includes(b.status) ? b.status : 'active',
      scopes: list(b.scopes).map((s, i) => ({
        id: str(s.id) || uid(),
        name: str(s.name, 'Escopo'),
        color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : COLORS[i % COLORS.length],
        pos: Number.isFinite(s.pos) ? clamp(Math.round(s.pos), 0, 100) : 0,
        movedAt: iso(s.movedAt),
        tasks: list(s.tasks).map((t) => ({
          id: str(t.id) || uid(), text: str(t.text), done: !!t.done, cut: !!t.cut,
        })),
      })),
    })),
  };
}

/** Valida e completa dados vindos do localStorage ou de um backup. */
function normalizeState(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== 1 || !Array.isArray(raw.pitches)) {
    throw new Error('Formato não reconhecido como backup do Six Weeks.');
  }
  const base = emptyState();
  const cd = raw.cooldown || {};
  for (const [key] of NOTE_LISTS) {
    base.cooldown[key] = list(cd[key]).map((n) => ({ id: str(n.id) || uid(), text: str(n.text), done: !!n.done }));
  }
  base.cooldown.board = str(cd.board);
  base.isExample = !!raw.isExample;
  base.pitches = list(raw.pitches).map(normalizePitch);
  base.cycle = normalizeCycle(raw.cycle);
  base.history = list(raw.history).map(normalizeCycle);
  return base;
}

let state = emptyState();

function loadState() {
  let text = null;
  try { text = localStorage.getItem(STORAGE_KEY); } catch { /* armazenamento bloqueado */ }
  if (text === null) {
    state = exampleState();
    save();
    return;
  }
  try {
    state = normalizeState(JSON.parse(text));
  } catch (error) {
    // Nunca sobrescreve dados ilegíveis sem guardar uma cópia.
    try { localStorage.setItem(`${STORAGE_KEY}:corrompido:${Date.now()}`, text); } catch { /* sem espaço */ }
    state = emptyState();
    toast('Os dados salvos estavam ilegíveis. Uma cópia foi preservada no navegador.');
  }
}

let storageFailed = false;
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    storageFailed = false;
  } catch {
    storageFailed = true;
  }
  renderBanner();
}

/** Salva e redesenha, preservando o foco do teclado. */
function commit() {
  save();
  render();
}

/* ---------- 3. Dados de exemplo ---------- */
function exampleState() {
  const today = new Date();
  const ago = (days) => addDays(today, -days).toISOString();
  const task = (text, done = false, cut = false) => ({ id: uid(), text, done, cut });
  const scope = (name, color, pos, daysAgo, tasks) => ({ id: uid(), name, color, pos, movedAt: ago(daysAgo), tasks });
  const pitch = (data) => normalizePitch({ ...data, createdAt: ago(30), updatedAt: ago(24) });
  const rect = (x, y, w, h_) => ({ tool: 'ink', width: 0.016, points: [[x, y], [x + w, y], [x + w, y + h_], [x, y + h_], [x, y]] });
  const dot = (x, y) => ({ tool: 'red', width: 0.03, points: [[x, y]] });

  const calendar = pitch({
    title: 'Calendário em grade de pontos',
    problem: 'Clientes precisam enxergar rapidamente quais dias estão livres antes de reservar uma sala.\n\nBaseline: hoje percorrem uma lista longa de eventos, ou mantêm um calendário paralelo fora do produto.',
    appetite: 'big',
    solution: 'Visão mensal\n- Dia com ponto -> Agenda do dia\n- Dia vazio -> Novo evento\n\nAgenda do dia\n- Evento -> Detalhe do evento\n\nNovo evento\n- Salvar -> Visão mensal',
    sketch: [
      rect(0.08, 0.07, 0.38, 0.38), rect(0.54, 0.07, 0.38, 0.38), rect(0.08, 0.55, 0.84, 0.36),
      dot(0.17, 0.18), dot(0.36, 0.18), dot(0.27, 0.33), dot(0.63, 0.25), dot(0.8, 0.35),
      { tool: 'ink', width: 0.022, points: [[0.15, 0.65], [0.7, 0.65]] },
      { tool: 'ink', width: 0.022, points: [[0.15, 0.76], [0.55, 0.76]] },
    ],
    rabbitHoles: 'Eventos de vários dias: mostrar um ponto em cada dia, sem barras contínuas.\nFusos horários: usar o fuso já configurado na conta.',
    noGos: 'Arrastar e soltar eventos.\nVisão semanal ou por hora.\nGrade completa no celular (apenas a agenda).',
  });

  return {
    version: 1,
    isExample: true,
    pitches: [
      pitch({
        title: 'Agrupar tarefas dentro de uma lista',
        problem: 'Listas longas viram uma parede de itens. Baseline: as pessoas criam tarefas falsas em MAIÚSCULAS para servir de título.',
        appetite: 'small',
        solution: 'Lista\n- Criar grupo -> Lista\n- Mover tarefa para grupo -> Lista',
        rabbitHoles: 'Grupos dentro de grupos ficam de fora: um nível só.',
        noGos: 'Permissões por grupo.',
      }),
      pitch({
        title: 'Resumo diário de notificações',
        problem: 'Quem participa de muitos projetos recebe dezenas de e-mails por dia e acaba silenciando todos.',
        appetite: 'small',
        solution: 'Preferências\n- Receber resumo diário -> E-mail de resumo\n\nE-mail de resumo\n- Item -> Conversa original',
        rabbitHoles: 'Horário fixo às 8h no fuso da conta, sem configuração.',
        noGos: 'Resumo semanal. Filtros por palavra-chave.',
      }),
    ],
    cycle: {
      id: uid(),
      startDate: toDateInput(addDays(today, -23)),
      closedAt: null,
      bets: [{
        id: uid(),
        pitch: calendar,
        status: 'active',
        scopes: [
          scope('Grade de dois meses', COLORS[0], 82, 2, [
            task('Desenhar a grade com CSS Grid', true), task('Navegar entre meses', true),
            task('Destacar o dia de hoje'), task('~ Animação ao trocar de mês'),
          ]),
          scope('Pontos de evento', COLORS[1], 64, 1, [
            task('Consulta de eventos por intervalo', true), task('Marcar eventos de vários dias'),
            task('~ Cor do ponto por projeto'),
          ]),
          scope('Agenda do dia', COLORS[2], 32, 11, [
            task('Listar eventos ao tocar no dia', true), task('Definir ordenação de eventos de dia inteiro'),
            task('~ Exportar agenda', false, true),
          ]),
          scope('Criar a partir do dia', COLORS[3], 14, 3, [task('Abrir formulário com a data preenchida')]),
        ],
      }],
    },
    history: [],
    cooldown: {
      bugs: [{ id: uid(), text: 'Anexos com acento no nome falham no download', done: false }],
      experiments: [{ id: uid(), text: 'Testar busca local com índice no navegador', done: false }],
      lessons: [{ id: uid(), text: 'Fatiar por funcionalidade (tela + lógica juntas) revelou o risco já na semana 1', done: false }],
      ideas: [{ id: uid(), text: 'Clientes pedem “lembretes” — descobrir qual problema real há por trás', done: false }],
      board: 'Revisar com a equipe antes da próxima mesa de apostas.',
    },
  };
}

/* ---------- 4. UI comum ---------- */
const ui = { tab: 'mesa', pitchId: null, draft: null, betId: null, redraw: null };

let toastTimer;
function toast(message) {
  const box = $('#toast');
  box.replaceChildren(h('div', {}, message));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.replaceChildren(), 3500);
}

/** Diálogo modal. Resolve com `true` (ou o retorno de `collect`) ou `null`. */
function ask({ title, message, body, ok = 'Confirmar', danger = false, collect, cancel = 'Cancelar' }) {
  const dialog = $('#dialog');
  return new Promise((resolve) => {
    let result = null;
    const form = h('form', {
      method: 'dialog',
      onSubmit: (e) => {
        e.preventDefault();
        result = collect ? collect() : true;
        dialog.close();
      },
    },
      h('h2', {}, title),
      h('div', { class: 'body' }, message ? h('p', {}, message) : null, body || null),
      h('div', { class: 'actions' },
        cancel ? h('button', { type: 'button', class: 'btn ghost', onClick: () => dialog.close() }, cancel) : null,
        h('button', { type: 'submit', class: `btn ${danger ? 'danger' : 'primary'}` }, ok)));
    dialog.replaceChildren(form);
    dialog.addEventListener('close', () => resolve(result), { once: true });
    dialog.showModal();
  });
}

function renderBanner() {
  const banner = $('#banner');
  const parts = [];
  if (storageFailed) {
    parts.push(h('strong', {}, 'Não foi possível salvar neste navegador. Exporte um backup JSON na aba Dados.'));
  }
  if (state.isExample) {
    parts.push(
      h('span', {}, 'Você está vendo um projeto de exemplo, com dados fictícios.'),
      h('button', { type: 'button', class: 'btn small', id: 'clear-example', onClick: clearExample }, 'Limpar e começar do zero'));
  }
  banner.hidden = !parts.length;
  banner.replaceChildren(...parts);
}

async function clearExample() {
  const ok = await ask({
    title: 'Limpar o exemplo?',
    message: 'Tudo o que está no app agora será apagado, inclusive o que você tiver editado sobre o exemplo.',
    ok: 'Limpar tudo', danger: true,
  });
  if (ok) resetTo(emptyState(), 'Lousa limpa.');
}

function resetTo(next, message) {
  state = next;
  Object.assign(ui, { pitchId: null, draft: null, betId: null });
  commit();
  if (message) toast(message);
}

const pageHead = (title, subtitle, ...actions) => h('div', { class: 'page-head' },
  h('div', {}, h('h1', {}, title), h('p', {}, subtitle)),
  h('div', { class: 'row' }, actions));

const appetiteTag = (appetite) => h('span', { class: `tag ${appetite === 'big' ? 'big' : ''}` },
  appetite === 'big' ? 'Big Batch · 6 semanas' : 'Small Batch · 1–2 semanas');

const VIEWS = { mesa: viewBetting, ciclo: viewCycle, cooldown: viewCooldown, dados: viewData };

function render() {
  const main = $('#main');
  const active = document.activeElement;
  const focusKey = active && main.contains(active) ? active.getAttribute('data-focus') : null;
  const scrollY = window.scrollY;
  const hillScroll = $('.hill-card', main)?.scrollTop || 0;
  const openDetails = [...main.querySelectorAll('details[open] > summary')].map((s) => s.textContent);
  ui.redraw = null;
  for (const link of document.querySelectorAll('.tabs a')) {
    if (link.dataset.tab === ui.tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  main.replaceChildren(VIEWS[ui.tab]());
  for (const summary of main.querySelectorAll('details > summary')) {
    if (openDetails.includes(summary.textContent)) summary.parentElement.open = true;
  }
  if (ui.redraw) ui.redraw(); // precisa do layout já no documento
  const hillCardEl = $('.hill-card', main);
  if (hillCardEl) hillCardEl.scrollTop = hillScroll;
  window.scrollTo(0, scrollY);
  if (focusKey) main.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  renderBanner();
}

/* ---------- 5. Mesa de apostas ---------- */
const INGREDIENTS = ['problem', 'appetite', 'solution', 'rabbitHoles', 'noGos'];
const filled = (p) => INGREDIENTS.filter((k) => (k === 'solution' ? p.solution.trim() || p.sketch.length : p[k].trim()));

function currentPitch() {
  if (ui.draft && ui.pitchId === ui.draft.id) return ui.draft;
  return state.pitches.find((p) => p.id === ui.pitchId) || null;
}

function openPitch(id) {
  ui.pitchId = id;
  render();
  window.scrollTo(0, 0);
}

function newPitch(seed = {}) {
  // O rascunho só entra na lousa depois que algo for escrito.
  ui.draft = normalizePitch(seed);
  ui.pitchId = ui.draft.id;
  if (seed.title) {
    state.pitches.unshift(ui.draft);
    ui.draft = null;
    save();
  }
  render();
  window.scrollTo(0, 0);
  $('[data-focus="pitch-title"]')?.focus();
}

/** Persiste uma edição do pitch sem redesenhar a tela (mantém o cursor). */
function touchPitch(pitch) {
  pitch.updatedAt = nowISO();
  if (ui.draft === pitch) {
    state.pitches.unshift(pitch);
    ui.draft = null;
  }
  save();
  const listEl = $('.split .list');
  if (listEl) listEl.replaceWith(pitchList());
  const betButton = $('#bet-button');
  if (betButton) betButton.disabled = !pitch.title.trim();
}

function pitchList() {
  const shaped = state.pitches.filter((p) => p.status === 'shaped');
  const archived = state.pitches.filter((p) => p.status === 'archived');
  return h('div', { class: 'list stack' },
    shaped.length ? shaped.map((p) => h('article', { class: `card pitch-item ${p.id === ui.pitchId ? 'selected' : ''}` },
      h('div', { class: 'row spread' }, appetiteTag(p.appetite),
        h('span', { class: 'ingredients', title: 'Ingredientes preenchidos' },
          INGREDIENTS.map((k) => h('i', { class: filled(p).includes(k) ? 'on' : '' })),
          `${filled(p).length}/5`)),
      h('h3', {}, p.title || 'Pitch sem título'),
      p.problem ? h('p', { class: 'excerpt small-text' }, p.problem) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', 'data-focus': `open-${p.id}`, onClick: () => openPitch(p.id) }, 'Abrir'),
        h('button', { type: 'button', class: 'btn small primary', onClick: () => betOn(p.id) }, 'Apostar no ciclo'))))
      : h('div', { class: 'empty' },
        h('h2', {}, 'Lousa limpa'),
        h('p', {}, 'Nenhum pitch na mesa. Molde só o que você realmente pode apostar no próximo ciclo.')),
    archived.length ? h('details', {},
      h('summary', {}, `Arquivados (${archived.length})`),
      archived.map((p) => h('div', { class: 'note' },
        h('span', { class: 'grow' }, p.title || 'Pitch sem título'),
        h('button', { type: 'button', class: 'btn small ghost', onClick: () => { p.status = 'shaped'; commit(); } }, 'Restaurar'),
        h('button', { type: 'button', class: 'btn small danger', onClick: () => deletePitch(p) }, 'Excluir')))) : null);
}

function viewBetting() {
  const pitch = currentPitch();
  const shaped = state.pitches.filter((p) => p.status === 'shaped');
  return h('section', {},
    pageHead('Mesa de apostas', 'Sem backlog infinito: aqui ficam apenas os pitches moldados para o próximo ciclo. O que não for escolhido pode ser descartado — se for importante, voltará.',
      shaped.length ? h('button', { type: 'button', class: 'btn ghost', onClick: cleanSlate }, 'Limpar a lousa') : null,
      h('button', { type: 'button', class: 'btn primary', id: 'new-pitch', onClick: () => newPitch() }, '+ Novo pitch')),
    h('div', { class: `split ${pitch ? 'editing' : ''}` },
      pitchList(),
      pitch ? pitchEditor(pitch) : h('div', { class: 'editor empty' },
        h('h2', {}, 'Moldar antes de apostar'),
        h('p', {}, 'Abra um pitch ou crie um novo com os cinco ingredientes: problema, apetite, solução, rabbit holes e no-gos.'))));
}

async function cleanSlate() {
  const ok = await ask({
    title: 'Limpar a lousa?',
    message: 'Todos os pitches na mesa vão para os arquivados.',
    ok: 'Arquivar todos',
  });
  if (!ok) return;
  state.pitches.forEach((p) => { p.status = 'archived'; });
  ui.pitchId = null;
  commit();
}

async function deletePitch(pitch) {
  const ok = await ask({ title: 'Excluir pitch?', message: `“${pitch.title || 'Sem título'}” será apagado de vez.`, ok: 'Excluir', danger: true });
  if (!ok) return;
  state.pitches = state.pitches.filter((p) => p.id !== pitch.id);
  if (ui.pitchId === pitch.id) ui.pitchId = null;
  commit();
}

function textField(pitch, key, label, hint, placeholder, extra = {}) {
  return h('label', { class: 'field' },
    h('span', { class: 'label' }, label),
    hint ? h('span', { class: 'hint' }, hint) : null,
    h('textarea', {
      value: pitch[key], placeholder, 'data-focus': `pitch-${key}`, ...extra,
      onInput: (e) => { pitch[key] = e.target.value; touchPitch(pitch); extra.after?.(); },
    }));
}

/** Breadboard em texto: linha = lugar; "- ação -> destino" = affordance e conexão. */
function parseBreadboard(text) {
  const places = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (/^[-*•]\s*/.test(line)) {
      if (!places.length) places.push({ name: 'Início', items: [] });
      const [action, ...target] = line.replace(/^[-*•]\s*/, '').split(/\s*(?:->|→)\s*/);
      places.at(-1).items.push({ action, target: target.join(' → ') });
    } else {
      places.push({ name: line.replace(/^\[|\]$/g, ''), items: [] });
    }
  }
  return places;
}

const breadboardView = (text) => h('div', { class: 'board', 'aria-label': 'Prévia do breadboard' },
  parseBreadboard(text).map((place) => h('div', { class: 'place' },
    h('h4', {}, place.name),
    place.items.length ? h('ul', {}, place.items.map((i) => h('li', {}, i.action, i.target ? h('b', {}, ` → ${i.target}`) : null))) : null)));

function pitchEditor(pitch) {
  let preview = breadboardView(pitch.solution);
  const refreshPreview = () => {
    const next = breadboardView(pitch.solution);
    preview.replaceWith(next);
    preview = next;
  };
  const appetiteOption = (value, name, detail) => h('label', {},
    h('input', {
      type: 'radio', name: 'appetite', value, checked: pitch.appetite === value, 'data-focus': `appetite-${value}`,
      onChange: () => { pitch.appetite = value; touchPitch(pitch); },
    }),
    h('strong', {}, name), h('span', { class: 'hint' }, detail));

  return h('div', { class: 'editor card stack' },
    h('div', { class: 'row spread' },
      h('button', { type: 'button', class: 'btn small ghost back', onClick: () => openPitch(null) }, '← Pitches'),
      h('span', { class: 'hint' }, 'Salvo automaticamente'),
      h('button', { type: 'button', class: 'btn small ghost', onClick: () => openPitch(null) }, 'Fechar')),
    h('label', { class: 'field' },
      h('span', { class: 'label' }, 'Título do pitch'),
      h('input', {
        type: 'text', value: pitch.title, 'data-focus': 'pitch-title', placeholder: 'Ex.: Calendário em grade de pontos',
        onInput: (e) => { pitch.title = e.target.value; touchPitch(pitch); },
      })),
    textField(pitch, 'problem', '1. Problema e baseline', 'O que acontece hoje, sem a solução?', 'Uma situação concreta em que o jeito atual falha…'),
    h('fieldset', {},
      h('legend', {}, '2. Apetite'),
      h('span', { class: 'hint' }, 'Quanto tempo este problema merece? Fixe o tempo e varie o escopo.'),
      h('div', { class: 'segmented' },
        appetiteOption('big', 'Big Batch', '6 semanas'),
        appetiteOption('small', 'Small Batch', '1–2 semanas'))),
    h('div', {},
      textField(pitch, 'solution', '3. Solução e breadboard',
        'Uma linha para cada lugar. Abaixo dele, “- ação -> destino” para cada conexão.',
        'Fatura\n- Ativar pagamento automático -> Configurar\n\nConfigurar\n- Salvar -> Fatura',
        { class: 'mono', after: refreshPreview }),
      preview),
    sketchPad(pitch),
    textField(pitch, 'rabbitHoles', '4. Rabbit holes', 'Riscos e armadilhas, e como foram resolvidos ou evitados.', 'Onde a equipe poderia se perder por semanas?'),
    textField(pitch, 'noGos', '5. No-gos', 'O que fica explicitamente fora do escopo.', 'Não faremos…'),
    h('div', { class: 'row spread' },
      h('div', { class: 'row' },
        h('button', {
          type: 'button', class: 'btn ghost', onClick: () => {
            if (ui.draft !== pitch) { pitch.status = 'archived'; save(); toast('Pitch arquivado.'); }
            openPitch(null);
          },
        }, 'Arquivar'),
        h('button', {
          type: 'button', class: 'btn danger', onClick: () => (ui.draft === pitch ? openPitch(null) : deletePitch(pitch)),
        }, 'Excluir')),
      h('button', { type: 'button', class: 'btn primary', id: 'bet-button', disabled: !pitch.title.trim(), onClick: () => betOn(pitch.id) }, 'Apostar no ciclo')));
}

/* Fat Marker Sketch: traços guardados em coordenadas relativas à largura. */
function drawStrokes(canvas, strokes) {
  const ctx = canvas.getContext('2d');
  const style = getComputedStyle(document.documentElement);
  const ink = style.getPropertyValue('--ink').trim();
  const red = style.getPropertyValue('--danger').trim();
  const W = canvas.width;
  ctx.clearRect(0, 0, W, canvas.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of strokes) {
    ctx.globalCompositeOperation = stroke.tool === 'erase' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = ctx.fillStyle = stroke.tool === 'red' ? red : ink;
    ctx.lineWidth = stroke.width * W;
    const [first, ...rest] = stroke.points;
    ctx.beginPath();
    if (!rest.length) {
      ctx.arc(first[0] * W, first[1] * W, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(first[0] * W, first[1] * W);
      rest.forEach(([x, y]) => ctx.lineTo(x * W, y * W));
      ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

// Coordenadas y também são relativas à largura (0 a 0,75 no formato 4:3).
const toCanvasStrokes = (strokes) => strokes.map((s) => ({ ...s, points: s.points.map(([x, y]) => [x, y * 0.75]) }));

function sketchCanvas(strokes, className = '') {
  const canvas = h('canvas', { width: 800, height: 600, class: className, role: 'img', 'aria-label': 'Fat marker sketch' });
  requestAnimationFrame(() => drawStrokes(canvas, toCanvasStrokes(strokes)));
  return canvas;
}

function sketchPad(pitch) {
  let tool = 'ink';
  let stroke = null;
  const canvas = sketchCanvas(pitch.sketch);
  const redraw = () => drawStrokes(canvas, toCanvasStrokes(stroke ? [...pitch.sketch, stroke] : pitch.sketch));
  const point = (e) => {
    const box = canvas.getBoundingClientRect();
    const rel = (v) => Math.round(clamp(v, 0, 1) * 1000) / 1000;
    return [rel((e.clientX - box.left - canvas.clientLeft) / canvas.clientWidth),
      rel((e.clientY - box.top - canvas.clientTop) / canvas.clientHeight)];
  };
  const finish = () => {
    if (!stroke) return;
    pitch.sketch.push(stroke);
    stroke = null;
    touchPitch(pitch);
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (stroke || e.button > 0) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    stroke = { tool, width: tool === 'erase' ? 0.06 : 0.018, points: [point(e)], pointerId: e.pointerId };
    redraw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!stroke || e.pointerId !== stroke.pointerId) return;
    stroke.points.push(point(e));
    redraw();
  });
  const end = (e) => {
    if (!stroke || e.pointerId !== stroke.pointerId) return;
    delete stroke.pointerId;
    finish();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  const toolButtons = [['ink', 'Marcador'], ['red', 'Destaque'], ['erase', 'Borracha']].map(([id, label]) => h('button', {
    type: 'button', class: 'btn small', 'aria-pressed': String(id === tool),
    onClick: (e) => {
      tool = id;
      toolButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
    },
  }, label));

  ui.redraw = redraw;
  return h('div', { class: 'sketch' },
    h('div', { class: 'field' },
      h('span', { class: 'label' }, 'Fat marker sketch'),
      h('span', { class: 'hint' }, 'Traço grosso de propósito: rabisque a ideia, não a interface.')),
    canvas,
    h('div', { class: 'row', style: 'margin-top:8px' }, toolButtons,
      h('button', { type: 'button', class: 'btn small ghost', onClick: () => { pitch.sketch.pop(); redraw(); touchPitch(pitch); } }, 'Desfazer'),
      h('button', {
        type: 'button', class: 'btn small ghost', onClick: async () => {
          if (!pitch.sketch.length) return;
          if (!await ask({ title: 'Apagar o desenho?', ok: 'Apagar', danger: true })) return;
          pitch.sketch = []; redraw(); touchPitch(pitch);
        },
      }, 'Limpar')));
}

async function betOn(pitchId) {
  const pitch = state.pitches.find((p) => p.id === pitchId);
  if (!pitch) return;
  if (!pitch.title.trim()) { toast('Dê um título ao pitch antes de apostar.'); return; }
  const cycle = state.cycle;
  if (cycle && cycleInfo(cycle).ended) {
    await ask({ title: 'Encerre o ciclo anterior', message: 'O circuit breaker disparou. Encerre o ciclo atual antes de fazer uma nova aposta.', ok: 'Ir para o ciclo', cancel: null });
    location.hash = '#ciclo';
    return;
  }
  const missing = 5 - filled(pitch).length;
  const date = h('input', { type: 'date', value: toDateInput(new Date()), required: true });
  const archive = h('input', { type: 'checkbox' });
  const others = state.pitches.filter((p) => p.status === 'shaped' && p.id !== pitch.id).length;
  const answer = await ask({
    title: `Apostar em “${pitch.title}”?`,
    body: h('div', { class: 'stack' },
      missing ? h('p', { class: 'tag warn', style: 'white-space:normal' }, `Atenção: ${plural(missing, 'ingrediente está vazio', 'ingredientes estão vazios')}.`) : null,
      cycle
        ? h('p', {}, `Entra no ciclo iniciado em ${fmtDate(parseDate(cycle.startDate))}, com o mesmo prazo final. Já há ${plural(cycle.bets.length, 'aposta', 'apostas')}.`)
        : h('label', { class: 'field' }, h('span', { class: 'label' }, 'Início do ciclo'), date),
      others ? h('label', { class: 'check' }, archive, h('span', {}, `Arquivar os outros pitches (${others}) e deixar a lousa limpa`)) : null),
    ok: 'Fazer a aposta',
    collect: () => ({ date: date.value, archive: archive.checked }),
  });
  if (!answer) return;
  if (!state.cycle) {
    state.cycle = { id: uid(), startDate: isDateString(answer.date) ? answer.date : toDateInput(new Date()), closedAt: null, bets: [] };
  }
  const bet = { id: uid(), pitch: structuredClone(pitch), status: 'active', scopes: [] };
  state.cycle.bets.push(bet);
  state.pitches = state.pitches.filter((p) => p.id !== pitch.id);
  if (answer.archive) state.pitches.forEach((p) => { p.status = 'archived'; });
  save();
  Object.assign(ui, { pitchId: null, draft: null, betId: bet.id });
  location.hash = '#ciclo';
  render();
  toast('Aposta feita. Agora descubra os escopos.');
}

/* ---------- 6. Ciclo atual e Hill Chart ---------- */
function cycleInfo(cycle, today = new Date()) {
  const start = parseDate(cycle.startDate);
  const elapsed = daysBetween(start, today); // 0 no primeiro dia
  const left = Math.max(0, CYCLE_DAYS - Math.max(0, elapsed));
  return {
    start,
    end: addDays(start, CYCLE_DAYS - 1),
    elapsed,
    left,
    ended: elapsed >= CYCLE_DAYS,
    notStarted: elapsed < 0,
    week: clamp(Math.floor(elapsed / 7) + 1, 1, 6),
    cooldownEnd: addDays(start, CYCLE_DAYS + COOLDOWN_DAYS - 1),
  };
}

const daysStill = (scope) => Math.max(0, daysBetween(new Date(scope.movedAt), new Date()));
const isStuck = (scope) => scope.pos < 50 && daysStill(scope) >= STUCK_DAYS;
function hillStatus(pos) {
  if (pos >= 100) return 'Concluído';
  if (pos > 50) return 'Descida · executando';
  if (pos === 50) return 'No topo · incógnitas resolvidas';
  return 'Subida · descobrindo';
}

function countdownText(info) {
  if (info.notStarted) return [String(-info.elapsed), `${-info.elapsed === 1 ? 'dia' : 'dias'} para começar`];
  if (info.ended) return ['0', 'dias — tempo esgotado'];
  const weeks = Math.floor(info.left / 7);
  const days = info.left % 7;
  const detail = [weeks ? plural(weeks, 'semana', 'semanas') : '', days ? plural(days, 'dia', 'dias') : ''].filter(Boolean).join(' e ');
  return [String(info.left), `${info.left === 1 ? 'dia restante' : 'dias restantes'} (${detail}), contando hoje`];
}

function cycleHeader(cycle, info) {
  const [number, label] = countdownText(info);
  const done = clamp(info.elapsed, 0, CYCLE_DAYS);
  let breakerClass = '';
  let message = 'Circuit breaker: se não for entregue até o fim da 6ª semana, o projeto não é prorrogado automaticamente.';
  if (info.ended) {
    breakerClass = 'tripped';
    message = 'Circuit breaker disparado. Não há prorrogação automática: marque o que foi entregue, encerre o ciclo e remolde o que faltou antes de apostar de novo.';
  } else if (!info.notStarted && info.left <= 14) {
    breakerClass = 'soon';
    message = 'Reta final: o circuit breaker se aproxima. Martele o escopo e corte os itens “~” antes de pensar em prazo.';
  }
  return h('div', { class: 'card cycle-head' },
    h('div', { class: 'row spread' },
      h('div', { class: 'row' }, h('span', { class: 'big-number' }, number), h('span', {}, label)),
      h('label', { class: 'row small-text' }, 'Início',
        h('input', {
          type: 'date', value: cycle.startDate, disabled: info.ended, style: 'width:auto', 'data-focus': 'start-date',
          onChange: (e) => changeStart(cycle, e.target),
        }))),
    h('div', { class: 'weeks', role: 'progressbar', 'aria-label': 'Progresso do ciclo', 'aria-valuemin': 0, 'aria-valuemax': CYCLE_DAYS, 'aria-valuenow': done },
      [0, 1, 2, 3, 4, 5].map((i) => h('div', { class: 'week' }, h('span', { style: `width:${clamp((done - i * 7) / 7, 0, 1) * 100}%` })))),
    h('div', { class: 'week-labels' }, [1, 2, 3, 4, 5, 6].map((n) => h('span', {}, `Sem ${n}`))),
    h('p', { class: 'small-text muted', style: 'margin-top:8px' },
      `${fmtDate(info.start)} a ${fmtDate(info.end)} · cool-down até ${fmtDate(info.cooldownEnd)}`),
    h('div', { class: `breaker ${breakerClass}`, role: info.ended ? 'alert' : null },
      h('p', {}, message),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: `btn small ${info.ended ? 'primary' : 'ghost'}`, id: 'close-cycle', onClick: closeCycle }, 'Encerrar ciclo'))));
}

async function changeStart(cycle, input) {
  const value = input.value;
  if (!isDateString(value)) { input.value = cycle.startDate; return; }
  const ok = await ask({ title: 'Alterar a data de início?', message: 'Use apenas para corrigir um erro de cadastro. Mudar a data para ganhar tempo contraria o circuit breaker.', ok: 'Alterar' });
  if (ok) cycle.startDate = value;
  commit();
}

async function closeCycle() {
  const cycle = state.cycle;
  const pending = cycle.bets.filter((b) => b.status !== 'shipped');
  const reshape = h('input', { type: 'checkbox' });
  const answer = await ask({
    title: 'Encerrar o ciclo?',
    body: h('div', { class: 'stack' },
      h('p', {}, `${cycle.bets.length - pending.length} de ${plural(cycle.bets.length, 'aposta marcada como entregue', 'apostas marcadas como entregues')}. O ciclo vai para o histórico (aba Dados).`),
      pending.length ? h('label', { class: 'check' }, reshape, h('span', {}, 'Devolver os pitches não entregues à mesa, para serem remoldados')) : null),
    ok: 'Encerrar',
    collect: () => ({ reshape: reshape.checked }),
  });
  if (!answer) return;
  pending.forEach((b) => { b.status = 'stopped'; });
  if (answer.reshape) {
    state.pitches.unshift(...pending.map((b) => normalizePitch({ ...structuredClone(b.pitch), id: uid(), status: 'shaped' })));
  }
  cycle.closedAt = nowISO();
  state.history.unshift(cycle);
  state.cycle = null;
  ui.betId = null;
  save();
  location.hash = '#cooldown';
  toast('Ciclo encerrado. Hora do cool-down.');
}

function viewCycle() {
  const cycle = state.cycle;
  if (!cycle) {
    return h('section', {},
      pageHead('Ciclo atual', 'Seis semanas de tempo fixo e escopo variável.'),
      h('div', { class: 'empty' },
        h('h2', {}, 'Nenhuma aposta em andamento'),
        h('p', {}, 'Escolha um pitch na mesa de apostas para abrir um ciclo.'),
        h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '#mesa' }, 'Ir para a mesa de apostas'))));
  }
  if (!cycle.bets.some((b) => b.id === ui.betId)) ui.betId = cycle.bets[0]?.id || null;
  const bet = cycle.bets.find((b) => b.id === ui.betId);
  const info = cycleInfo(cycle);
  return h('section', { class: 'stack' },
    pageHead(bet ? bet.pitch.title : 'Ciclo atual', info.notStarted ? 'Ciclo agendado.' : info.ended ? 'Ciclo encerrado pelo calendário.' : `Semana ${info.week} de 6`),
    cycleHeader(cycle, info),
    cycle.bets.length > 1 ? h('div', { class: 'chips', role: 'group', 'aria-label': 'Apostas do ciclo' },
      cycle.bets.map((b) => h('button', {
        type: 'button', class: 'btn small', 'aria-pressed': String(b.id === ui.betId), 'data-focus': `bet-${b.id}`,
        onClick: () => { ui.betId = b.id; render(); },
      }, `${b.status === 'shipped' ? '✓ ' : ''}${b.pitch.title}`))) : null,
    bet ? betView(bet) : h('div', { class: 'empty' }, h('p', {}, 'Este ciclo não tem apostas.')));
}

function betView(bet) {
  const p = bet.pitch;
  const section = (title, text) => (text.trim() ? h('div', {}, h('h3', {}, title), h('p', { class: 'pre' }, text)) : null);
  return h('div', { class: 'stack' },
    h('div', { class: 'row spread' },
      h('div', { class: 'row' }, appetiteTag(p.appetite), bet.status === 'shipped' ? h('span', { class: 'tag ok' }, 'Entregue') : null),
      h('div', { class: 'row' },
        h('button', {
          type: 'button', class: 'btn small', 'data-focus': 'ship',
          onClick: () => { bet.status = bet.status === 'shipped' ? 'active' : 'shipped'; commit(); },
        }, bet.status === 'shipped' ? 'Reabrir' : 'Marcar como entregue'),
        h('button', { type: 'button', class: 'btn small ghost', onClick: () => cancelBet(bet) }, 'Desfazer aposta'))),
    h('details', { class: 'card' },
      h('summary', {}, 'Ver o pitch'),
      h('div', { class: 'stack' },
        section('Problema e baseline', p.problem),
        p.solution.trim() ? h('div', {}, h('h3', {}, 'Breadboard'), breadboardView(p.solution)) : null,
        p.sketch.length ? sketchCanvas(p.sketch, 'sketch-thumb') : null,
        section('Rabbit holes', p.rabbitHoles),
        section('No-gos', p.noGos))),
    h('div', { class: 'cycle-grid' }, hillCard(bet), scopeMap(bet)));
}

async function cancelBet(bet) {
  const ok = await ask({
    title: 'Desfazer esta aposta?',
    message: 'O pitch volta para a mesa. Os escopos e as tarefas desta aposta serão apagados.',
    ok: 'Desfazer', danger: true,
  });
  if (!ok) return;
  state.cycle.bets = state.cycle.bets.filter((b) => b !== bet);
  state.pitches.unshift(normalizePitch({ ...bet.pitch, status: 'shaped' }));
  if (!state.cycle.bets.length) state.cycle = null;
  commit();
}

/* Curva da colina: u de 0 a 1 → altura de 0 a 1. */
const bell = (u) => (1 - Math.cos(2 * Math.PI * u)) / 2;

/** Desenha o Hill Chart na largura real do contêiner (texto legível no celular). */
function drawHill(wrap, bet, onLive) {
  const W = Math.max(280, Math.round(wrap.clientWidth || 600));
  const padX = 22;
  const plotW = W - padX * 2;
  const curveH = clamp(W * 0.32, 110, 210);

  // Distribui os rótulos em linhas para que não se sobreponham.
  const rows = [];
  const labelRow = new Map();
  const maxChars = W < 480 ? 16 : 24;
  const labelOf = (s) => (s.name.length > maxChars ? `${s.name.slice(0, maxChars - 1)}…` : s.name);
  const labelWidth = (s) => labelOf(s).length * 7 + 8;
  const xOf = (pos) => padX + (pos / 100) * plotW;
  for (const s of [...bet.scopes].sort((a, b) => a.pos - b.pos)) {
    const w = labelWidth(s);
    const left = clamp(xOf(s.pos) - w / 2, 0, W - w);
    let row = rows.findIndex((end) => end <= left);
    if (row === -1) row = rows.push(0) - 1;
    rows[row] = left + w + 4;
    labelRow.set(s.id, row);
  }
  const top = Math.max(1, rows.length) * 16 + 26;
  const base = top + curveH;
  const H = base + 46;
  const yOf = (pos) => base - bell(pos / 100) * curveH;

  let d = '';
  for (let i = 0; i <= 100; i += 1) d += `${i ? 'L' : 'M'}${xOf(i).toFixed(1)} ${yOf(i).toFixed(1)}`;

  const svg = h('svg', { class: 'hill', viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'group', 'aria-label': 'Hill Chart dos escopos' },
    h('rect', { class: 'uphill-bg', x: padX, y: base, width: plotW / 2, height: 40 }),
    h('rect', { class: 'downhill-bg', x: xOf(50), y: base, width: plotW / 2, height: 40 }),
    h('line', { class: 'ground', x1: padX, y1: base, x2: W - padX, y2: base }),
    h('line', { class: 'middle', x1: xOf(50), y1: top - 12, x2: xOf(50), y2: base + 40 }),
    h('path', { class: 'curve', d }),
    [[25, '↗ Subida', 'Descobrindo / Incerteza'], [75, 'Descida ↘', 'Executando / Certeza']].map(([pos, a, b]) => [
      h('text', { class: 'axis', x: xOf(pos), y: base + 17, 'text-anchor': 'middle' }, a),
      h('text', { class: 'axis-sub', x: xOf(pos), y: base + 33, 'text-anchor': 'middle' }, b),
    ]));

  bet.scopes.forEach((scope, index) => {
    const mark = h('g', { class: 'mark-group' },
      h('circle', { class: 'hit', r: 22 }),
      h('circle', { class: 'ring', r: 18, fill: 'none' }),
      h('circle', { class: 'mark', r: 13, fill: scope.color }),
      h('text', { class: 'num', 'text-anchor': 'middle', dy: '.35em' }, String(index + 1)));
    const name = h('text', { class: 'name', 'text-anchor': 'middle' }, labelOf(scope));
    const leader = h('line', { stroke: scope.color, 'stroke-width': 1.5, 'stroke-dasharray': '2 3' });
    const title = h('title', {});
    const dot = h('g', {
      class: 'dot', tabindex: 0, role: 'slider', 'data-id': scope.id, 'data-focus': `dot-${scope.id}`,
      'aria-label': scope.name, 'aria-valuemin': 0, 'aria-valuemax': 100,
    }, title, leader, mark, name);

    const place = (pos) => {
      const x = xOf(pos);
      const y = yOf(pos);
      const w = labelWidth(scope);
      const labelX = clamp(x, w / 2, W - w / 2);
      const labelY = 14 + labelRow.get(scope.id) * 16;
      mark.setAttribute('transform', `translate(${x} ${y})`);
      name.setAttribute('x', labelX);
      name.setAttribute('y', labelY);
      leader.setAttribute('x1', labelX);
      leader.setAttribute('y1', labelY + 4);
      leader.setAttribute('x2', x);
      leader.setAttribute('y2', Math.max(labelY + 4, y - 14));
      dot.setAttribute('aria-valuenow', pos);
      dot.setAttribute('aria-valuetext', `${pos}% · ${hillStatus(pos)}`);
      title.textContent = `${scope.name} — ${hillStatus(pos)}`;
    };
    place(scope.pos);
    dot.classList.toggle('stuck', isStuck(scope));
    dot.place = place;

    let drag = null;
    const posFrom = (e) => {
      const box = svg.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width) * W;
      return clamp(Math.round(((x - padX) / plotW) * 100), 0, 100);
    };
    // Impede que a página role quando o toque começa sobre um ponto.
    const stopScroll = (e) => e.preventDefault();
    dot.addEventListener('touchstart', stopScroll, { passive: false });
    dot.addEventListener('touchmove', stopScroll, { passive: false });
    dot.addEventListener('pointerdown', (e) => {
      if (drag || e.button > 0) return;
      e.preventDefault();
      // Guarda o deslocamento inicial para um simples toque não mover o ponto.
      drag = { id: e.pointerId, offset: scope.pos - posFrom(e), pos: scope.pos };
      dot.setPointerCapture(e.pointerId);
      dot.classList.add('dragging');
      dot.focus({ preventScroll: true });
    });
    dot.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.pos = clamp(posFrom(e) + drag.offset, 0, 100);
      place(drag.pos);
      onLive(scope, drag.pos);
    });
    const release = (e, cancelled) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { pos } = drag;
      drag = null;
      dot.classList.remove('dragging');
      if (cancelled) { place(scope.pos); onLive(scope, scope.pos); return; }
      moveScope(scope, pos);
    };
    dot.addEventListener('pointerup', (e) => release(e, false));
    dot.addEventListener('pointercancel', (e) => release(e, true));
    dot.addEventListener('keydown', (e) => {
      const steps = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10, Home: -100, End: 100 };
      if (!(e.key in steps)) return;
      e.preventDefault();
      moveScope(scope, clamp(scope.pos + steps[e.key], 0, 100));
    });
    svg.append(dot);
  });

  wrap.replaceChildren(svg);
}

/** Registra nova posição e data/hora, somente quando houve mudança. */
function moveScope(scope, pos) {
  if (pos === scope.pos) return;
  scope.pos = pos;
  scope.movedAt = nowISO();
  commit();
}

function hillCard(bet) {
  const wrap = h('div', { class: 'hill-wrap' });
  const statusEls = new Map();
  const sliders = new Map();
  const onLive = (scope, pos) => {
    statusEls.get(scope.id).textContent = `${hillStatus(pos)} · ${pos}%`;
    sliders.get(scope.id).value = pos;
  };
  const legend = h('div', { class: 'legend' }, bet.scopes.map((scope, i) => {
    const status = h('span', {}, `${hillStatus(scope.pos)} · ${scope.pos}%`);
    const slider = h('input', {
      type: 'range', min: 0, max: 100, step: 1, value: scope.pos,
      'aria-label': `Posição de ${scope.name} na colina`, 'data-focus': `range-${scope.id}`,
      onInput: (e) => {
        const pos = Number(e.target.value);
        wrap.querySelector(`.dot[data-id="${CSS.escape(scope.id)}"]`)?.place(pos);
        status.textContent = `${hillStatus(pos)} · ${pos}%`;
      },
      onChange: (e) => moveScope(scope, Number(e.target.value)),
    });
    statusEls.set(scope.id, status);
    sliders.set(scope.id, slider);
    return h('div', { class: 'legend-row' },
      h('div', { class: 'row' },
        h('span', { class: 'swatch', style: `background:${scope.color}` }, String(i + 1)),
        h('strong', { class: 'grow' }, scope.name),
        isStuck(scope) ? h('span', { class: 'tag warn' }, `Parado há ${daysStill(scope)} dias`) : null),
      slider,
      h('p', { class: 'small-text muted' }, status, ` · movido em ${fmtDateTime(scope.movedAt)}`));
  }));

  ui.redraw = () => drawHill(wrap, bet, onLive);
  return h('div', { class: 'card hill-card' },
    h('h2', {}, 'Hill Chart'),
    h('p', { class: 'hint' }, `Arraste os pontos ou use os controles. Pontos tracejados em vermelho estão parados na subida há ${STUCK_DAYS} dias ou mais.`),
    bet.scopes.length ? [wrap, legend] : h('p', { class: 'empty' }, 'Crie o primeiro escopo para vê-lo na colina.'));
}

const isNice = (task) => task.text.trimStart().startsWith('~');
const niceLabel = (task) => task.text.trimStart().replace(/^~\s*/, '');

function addForm(key, placeholder, label, onAdd) {
  const input = h('input', { type: 'text', placeholder, 'aria-label': label, 'data-focus': key, enterkeyhint: 'done' });
  return h('form', {
    class: 'add-form',
    onSubmit: (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      input.focus();
      onAdd(text);
    },
  }, input, h('button', { type: 'submit', class: 'btn', 'aria-label': label }, '+'));
}

function taskItem(scope, task) {
  const nice = isNice(task);
  return h('li', { class: `task ${task.done ? 'done' : ''} ${task.cut ? 'cut' : ''}` },
    h('label', {},
      h('input', {
        type: 'checkbox', checked: task.done, disabled: task.cut, 'data-focus': `task-${task.id}`,
        onChange: (e) => { task.done = e.target.checked; commit(); },
      }),
      h('span', { class: 'text' }, nice ? niceLabel(task) : task.text),
      nice ? h('span', { class: 'tag nice' }, task.cut ? 'Cortado' : 'Cortável / Nice-to-Have') : null),
    nice ? h('button', {
      type: 'button', class: 'btn small ghost', 'data-focus': `hammer-${task.id}`,
      title: task.cut ? 'Devolver ao escopo' : 'Scope hammering: cortar do escopo',
      onClick: () => { task.cut = !task.cut; if (task.cut) task.done = false; commit(); },
    }, task.cut ? 'Restaurar' : '🔨 Cortar') : null,
    h('button', {
      type: 'button', class: 'icon-btn', 'aria-label': `Remover tarefa ${task.text}`,
      onClick: () => { scope.tasks = scope.tasks.filter((t) => t !== task); commit(); },
    }, '×'));
}

function scopeCard(bet, scope, index) {
  const live = scope.tasks.filter((t) => !t.cut);
  const done = live.filter((t) => t.done).length;
  return h('article', { class: 'card scope', style: `--scope-color:${scope.color}` },
    h('div', { class: 'row', style: 'flex-wrap:nowrap' },
      h('span', { class: 'swatch', style: `background:${scope.color}` }, String(index + 1)),
      h('h3', { class: 'grow' }, scope.name),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Renomear ${scope.name}`, onClick: () => renameScope(scope) }, '✎'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Excluir ${scope.name}`, onClick: () => deleteScope(bet, scope) }, '×')),
    h('p', { class: 'small-text muted' }, live.length ? `${done} de ${plural(live.length, 'tarefa descoberta', 'tarefas descobertas')}` : 'Nenhuma tarefa descoberta ainda.'),
    h('ul', { class: 'tasks' }, scope.tasks.map((t) => taskItem(scope, t))),
    addForm(`new-task-${scope.id}`, 'Descobri que preciso…  (~ = cortável)', `Adicionar tarefa em ${scope.name}`,
      (text) => { scope.tasks.push({ id: uid(), text, done: false, cut: false }); commit(); }));
}

async function renameScope(scope) {
  const input = h('input', { type: 'text', value: scope.name, required: true, 'aria-label': 'Nome do escopo' });
  const name = await ask({ title: 'Renomear escopo', body: input, ok: 'Salvar', collect: () => input.value.trim() });
  if (name) { scope.name = name; commit(); }
}

async function deleteScope(bet, scope) {
  const ok = await ask({ title: 'Excluir escopo?', message: `“${scope.name}” e suas ${scope.tasks.length} tarefas serão apagados.`, ok: 'Excluir', danger: true });
  if (!ok) return;
  bet.scopes = bet.scopes.filter((s) => s !== scope);
  commit();
}

function scopeMap(bet) {
  const hammerable = bet.scopes.flatMap((s) => s.tasks).filter((t) => isNice(t) && !t.cut && !t.done);
  return h('div', { class: 'stack' },
    h('div', { class: 'row spread' },
      h('h2', {}, 'Mapa de escopos'),
      hammerable.length ? h('button', {
        type: 'button', class: 'btn small', id: 'hammer-all',
        onClick: async () => {
          const ok = await ask({ title: 'Scope hammering', message: `Cortar ${plural(hammerable.length, 'item “~” pendente', 'itens “~” pendentes')}? Você pode restaurar depois.`, ok: 'Martelar' });
          if (!ok) return;
          hammerable.forEach((t) => { t.cut = true; });
          commit();
        },
      }, `🔨 Martelar todos os ~ (${hammerable.length})`) : null),
    h('p', { class: 'hint' }, 'Escopos são fatias verticais entregáveis (ex.: “Convidar por e-mail”), não cargos como “Design” ou “Back-end”.'),
    addForm('new-scope', 'Nome do novo escopo', 'Criar escopo', (name) => {
      const used = bet.scopes.map((s) => s.color);
      const color = COLORS.find((c) => !used.includes(c)) || COLORS[bet.scopes.length % COLORS.length];
      bet.scopes.push({ id: uid(), name, color, pos: 0, movedAt: nowISO(), tasks: [] });
      commit();
    }),
    h('div', { class: 'scopes' }, bet.scopes.map((s, i) => scopeCard(bet, s, i))));
}

/* ---------- 7. Cool-down ---------- */
function viewCooldown() {
  const last = state.history[0];
  let subtitle = 'Duas semanas entre ciclos para respirar: sem apostas, sem escopo imposto.';
  if (state.cycle) {
    const info = cycleInfo(state.cycle);
    subtitle += ` Previsto de ${fmtDate(addDays(info.end, 1))} a ${fmtDate(info.cooldownEnd)}.`;
  } else if (last) {
    const from = new Date(last.closedAt || nowISO());
    const left = Math.max(0, COOLDOWN_DAYS - daysBetween(from, new Date()));
    subtitle += left ? ` ${plural(left, 'dia restante', 'dias restantes')}.` : ' O intervalo terminou: hora de apostar.';
  }
  return h('section', { class: 'stack' },
    pageHead('Cool-Down', subtitle),
    h('div', { class: 'columns' }, NOTE_LISTS.map(([key, title, hint]) => {
      const notes = state.cooldown[key];
      return h('div', { class: 'card' },
        h('h2', {}, title),
        h('p', { class: 'hint' }, hint),
        h('div', { style: 'margin:8px 0' }, notes.map((note) => h('div', { class: `note ${note.done ? 'done' : ''}` },
          key === 'bugs' || key === 'experiments' ? h('input', {
            type: 'checkbox', checked: note.done, 'aria-label': `Concluir: ${note.text}`, 'data-focus': `note-${note.id}`,
            onChange: (e) => { note.done = e.target.checked; commit(); },
          }) : null,
          h('span', { class: 'grow pre' }, note.text),
          key === 'ideas' ? h('button', {
            type: 'button', class: 'btn small', onClick: () => {
              state.cooldown.ideas = state.cooldown.ideas.filter((n) => n !== note);
              location.hash = '#mesa';
              ui.tab = 'mesa';
              newPitch({ title: note.text.slice(0, 90), problem: note.text });
              toast('Ideia virou rascunho de pitch. Agora molde.');
            },
          }, 'Moldar') : null,
          h('button', {
            type: 'button', class: 'icon-btn', 'aria-label': `Remover: ${note.text}`,
            onClick: () => { state.cooldown[key] = state.cooldown[key].filter((n) => n !== note); commit(); },
          }, '×')))),
        addForm(`new-${key}`, 'Anotar…', `Adicionar em ${title}`,
          (text) => { state.cooldown[key].push({ id: uid(), text, done: false }); commit(); }));
    })),
    h('label', { class: 'card field' },
      h('span', { class: 'label' }, 'Lousa livre'),
      h('textarea', {
        value: state.cooldown.board, rows: 8, 'data-focus': 'board', placeholder: 'Escreva à vontade…',
        onInput: (e) => { state.cooldown.board = e.target.value; save(); },
      })));
}

/* ---------- 8. Dados e portabilidade ---------- */
function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = h('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const mdInline = (text) => text.replace(/\s*\n\s*/g, ' ').replace(/[\\`*_[\]<>#|~]/g, '\\$&');

function sketchPng(strokes) {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 360;
  drawStrokes(canvas, toCanvasStrokes(strokes));
  // Fundo sólido na cor do tema, para o traço continuar visível fora do app.
  const ctx = canvas.getContext('2d');
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

function cycleMarkdown(cycle) {
  const info = cycleInfo(cycle);
  const images = [];
  const status = { active: 'Em andamento', shipped: 'Entregue', stopped: 'Não entregue (circuit breaker)' };
  const out = [
    `# Six Weeks — Ciclo de ${fmtDate(info.start)} a ${fmtDate(info.end)}`, '',
    `Gerado em ${fmtDateTime(nowISO())}. ${cycle.closedAt ? 'Ciclo encerrado.' : info.ended ? 'Prazo esgotado.' : info.notStarted ? 'Ainda não iniciado.' : `Semana ${info.week} de 6, ${plural(info.left, 'dia restante', 'dias restantes')}.`}`, '',
  ];
  const block = (title, text) => out.push(`### ${title}`, '', text.trim() || '_Não preenchido._', '');

  cycle.bets.forEach((bet, b) => {
    const p = bet.pitch;
    out.push(`## ${mdInline(p.title)}`, '',
      `- **Apetite:** ${p.appetite === 'big' ? 'Big Batch (6 semanas)' : 'Small Batch (1–2 semanas)'}`,
      `- **Situação:** ${status[bet.status]}`, '');
    block('Problema e baseline', p.problem);
    out.push('### Solução e breadboard', '');
    if (p.solution.trim()) {
      const fence = '`'.repeat(Math.max(3, ...(p.solution.match(/`+/g) || []).map((m) => m.length + 1)));
      out.push(`${fence}text`, p.solution.trim(), fence, '');
    } else out.push('_Não preenchido._', '');
    if (p.sketch.length) {
      out.push(`![Fat marker sketch][sketch-${b + 1}]`, '');
      images.push(`[sketch-${b + 1}]: ${sketchPng(p.sketch)}`);
    }
    block('Rabbit holes', p.rabbitHoles);
    block('No-gos', p.noGos);

    out.push('### Hill Chart', '', '| Escopo | Posição | Fase | Última movimentação |', '| --- | ---: | --- | --- |');
    bet.scopes.forEach((s) => out.push(`| ${mdInline(s.name)} | ${s.pos}% | ${hillStatus(s.pos)} | ${fmtDateTime(s.movedAt)} |`));
    out.push('', '### Escopos e tarefas', '');
    bet.scopes.forEach((s) => {
      out.push(`#### ${mdInline(s.name)}`, '');
      const live = s.tasks.filter((t) => !t.cut);
      if (!live.length) out.push('_Nenhuma tarefa._');
      live.forEach((t) => out.push(`- [${t.done ? 'x' : ' '}] ${mdInline(isNice(t) ? niceLabel(t) : t.text)}${isNice(t) ? ' _(nice-to-have)_' : ''}`));
      out.push('');
    });
    const cut = bet.scopes.flatMap((s) => s.tasks.filter((t) => t.cut).map((t) => `- ~~${mdInline(niceLabel(t))}~~ (${mdInline(s.name)})`));
    out.push('### Itens cortados (scope hammering)', '', ...(cut.length ? cut : ['_Nada foi cortado._']), '');
  });
  return [...out, ...images].join('\n');
}

const exportMarkdown = (cycle) => download(`six-weeks-ciclo-${cycle.startDate}.md`, cycleMarkdown(cycle), 'text/markdown;charset=utf-8');

const hasData = () => !!(state.pitches.length || state.cycle || state.history.length
  || state.cooldown.board || NOTE_LISTS.some(([k]) => state.cooldown[k].length));

async function importBackup(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  let next;
  try {
    next = normalizeState(JSON.parse(await file.text()));
  } catch (error) {
    await ask({ title: 'Não foi possível importar', message: error instanceof SyntaxError ? 'O arquivo não é um JSON válido.' : error.message, ok: 'Entendi', cancel: null });
    return;
  }
  const ok = await ask({ title: 'Substituir os dados atuais?', message: `O backup tem ${plural(next.pitches.length, 'pitch', 'pitches')} e ${next.cycle ? 'um ciclo ativo' : 'nenhum ciclo ativo'}. Tudo o que está no app será substituído.`, ok: 'Importar', danger: true });
  if (ok) resetTo(next, 'Backup importado.');
}

function viewData() {
  const file = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'import-file', tabindex: -1, onChange: (e) => importBackup(e.target) });
  const card = (title, text, ...actions) => h('div', { class: 'card stack' },
    h('div', {}, h('h2', {}, title), h('p', { class: 'muted' }, text)),
    h('div', { class: 'row' }, actions));
  return h('section', { class: 'stack' },
    pageHead('Dados e portabilidade', 'Tudo fica neste navegador: sem conta e sem servidor. Faça backups, porque limpar os dados do navegador apaga o app.'),
    h('div', { class: 'columns' },
      card('Relatório em Markdown', 'Pitch, escopos, posição na colina e itens cortados do ciclo ativo.',
        h('button', { type: 'button', class: 'btn primary', id: 'export-md', disabled: !state.cycle, onClick: () => exportMarkdown(state.cycle) }, 'Exportar ciclo (.md)')),
      card('Backup JSON', 'Todo o estado do app, para segurança ou para levar a outro dispositivo.',
        h('button', {
          type: 'button', class: 'btn', id: 'export-json',
          onClick: () => download(`six-weeks-backup-${toDateInput(new Date())}.json`, JSON.stringify(state, null, 2), 'application/json'),
        }, 'Exportar .json'),
        h('button', { type: 'button', class: 'btn', onClick: () => file.click() }, 'Importar .json'), file),
      card('Projeto exemplo', 'Um ciclo fictício em andamento, para ver o Shape Up na prática.',
        h('button', {
          type: 'button', class: 'btn', id: 'load-example', onClick: async () => {
            if (hasData() && !await ask({ title: 'Substituir pelos dados de exemplo?', message: 'Seus dados atuais serão apagados. Exporte um backup antes, se quiser guardá-los.', ok: 'Substituir', danger: true })) return;
            resetTo(exampleState(), 'Exemplo carregado.');
            location.hash = '#ciclo';
          },
        }, 'Carregar Projeto Exemplo'),
        h('button', {
          type: 'button', class: 'btn danger', onClick: async () => {
            if (await ask({ title: 'Apagar tudo?', message: 'Pitches, ciclos, histórico e anotações serão removidos.', ok: 'Apagar tudo', danger: true })) resetTo(emptyState(), 'Dados apagados.');
          },
        }, 'Apagar tudo'))),
    state.history.length ? h('div', { class: 'card' },
      h('h2', {}, 'Ciclos encerrados'),
      state.history.map((c) => h('div', { class: 'note' },
        h('span', { class: 'grow' }, `${fmtDate(parseDate(c.startDate))} — ${c.bets.map((b) => `${b.pitch.title} (${b.status === 'shipped' ? 'entregue' : 'não entregue'})`).join(', ')}`),
        h('button', { type: 'button', class: 'btn small', onClick: () => exportMarkdown(c) }, '.md'),
        h('button', {
          type: 'button', class: 'icon-btn', 'aria-label': 'Excluir ciclo do histórico', onClick: async () => {
            if (!await ask({ title: 'Excluir do histórico?', ok: 'Excluir', danger: true })) return;
            state.history = state.history.filter((x) => x !== c);
            commit();
          },
        }, '×')))) : null);
}

/* ---------- 9. Inicialização ---------- */
const THEMES = { auto: 'auto', light: 'claro', dark: 'escuro' };
let theme = 'auto';

function applyTheme() {
  const root = document.documentElement;
  if (theme === 'auto') root.removeAttribute('data-theme');
  else root.dataset.theme = theme;
  $('#theme-btn').textContent = `Tema: ${THEMES[theme]}`;
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  $('meta[name="theme-color"]').content = bg;
}

/** iOS não aceita ícone SVG: gera um PNG em memória para a tela inicial. */
function makeAppleIcon() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 180;
  const ctx = canvas.getContext('2d');
  ctx.scale(180 / 512, 180 / 512);
  ctx.fillStyle = '#1c1b18';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#f7f4ec';
  ctx.lineWidth = 36;
  ctx.lineCap = 'round';
  ctx.stroke(new Path2D('M64 368C160 368 176 144 256 144S352 368 448 368'));
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.arc(256, 144, 48, 0, Math.PI * 2);
  ctx.fill();
  $('#apple-icon').href = canvas.toDataURL('image/png');
}

function route() {
  const tab = location.hash.slice(1);
  if (tab === 'main') { $('#main').focus(); return; }
  const next = VIEWS[tab] ? tab : (state.cycle ? 'ciclo' : 'mesa');
  const changed = next !== ui.tab;
  ui.tab = next;
  render();
  if (changed) window.scrollTo(0, 0);
}

function init() {
  try { theme = THEMES[localStorage.getItem(THEME_KEY)] ? localStorage.getItem(THEME_KEY) : 'auto'; } catch { /* sem armazenamento */ }
  applyTheme();
  makeAppleIcon();
  $('#theme-btn').addEventListener('click', () => {
    const order = Object.keys(THEMES);
    theme = order[(order.indexOf(theme) + 1) % order.length];
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* sem armazenamento */ }
    applyTheme();
    render();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyTheme(); render(); });

  loadState();
  window.addEventListener('hashchange', route);
  route();

  // Redesenha o gráfico quando a largura muda (rotação, redimensionamento).
  let width = window.innerWidth;
  let resizeTimer;
  window.addEventListener('resize', () => {
    if (window.innerWidth === width) return; // ignora o teclado virtual
    width = window.innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (ui.tab === 'ciclo') render(); }, 150);
  });

  // Mantém abas abertas em sincronia para uma não sobrescrever a outra.
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try { state = normalizeState(JSON.parse(e.newValue)); } catch { return; }
    ui.draft = null;
    render();
  });

  // Atualiza contagem regressiva ao voltar ao app em outro dia.
  let day = toDateInput(new Date());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && day !== toDateInput(new Date())) {
      day = toDateInput(new Date());
      render();
    }
  });

  navigator.storage?.persist?.().catch(() => {});

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((error) => console.warn('Service Worker não registrado:', error));
  }
}

init();
