/* ==========================================================================
   BCH Report Compiler
   Client-side compilation of WhatsApp executive growth reports.
   No backend. All persistent data lives in browser localStorage.
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 1. Constants and small utilities
   * ------------------------------------------------------------------ */

  const STORAGE_KEY = 'bch-report-compiler.v1';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  const MONTH_INDEX = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12
  };
  const STATUS_LABELS = {
    achieved: 'Achieved',
    'in-progress': 'In progress',
    'not-achieved': 'Not achieved',
    unknown: 'Unspecified'
  };
  const STATUS_BADGE = {
    achieved: 'badge-achieved',
    'in-progress': 'badge-progress',
    'not-achieved': 'badge-not-achieved',
    unknown: 'badge-unknown'
  };
  const VIEW_TITLES = {
    dashboard: 'Dashboard',
    compile: 'New Compilation',
    reports: 'Submitted Reports',
    statistics: 'Chapter Statistics',
    final: 'Consolidated Report',
    generated: 'Generated Reports',
    settings: 'Settings'
  };

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(function (entry) {
      const key = entry[0];
      const value = entry[1];
      if (value === null || value === undefined || value === false) return;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = String(value);
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.slice(0, 2) === 'on' && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else if (key === 'disabled' || key === 'checked' || key === 'hidden') node[key] = !!value;
      else node.setAttribute(key, String(value));
    });
    const list = Array.isArray(children) ? children : (children == null ? [] : [children]);
    list.forEach(function (child) {
      if (child === null || child === undefined) return;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function cleanSpaces(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u2018\u2019\u201b]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\u00a0/g, ' ')
      .replace(/[^\S\n]+/g, ' ')
      .trim();
  }

  function normName(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function chapterKey(value) {
    let key = String(value || '').toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\b(chapter|university|of|the|federal|campus)\b/g, ' ')
      .replace(/\s+/g, '');
    return key;
  }

  function isNilLike(value) {
    return /^(nil|none|n\/a|na|no|nothing|not applicable|-|--|\.)$/i.test(String(value || '').trim());
  }

  function dedupe(items) {
    const seen = Object.create(null);
    const output = [];
    items.forEach(function (item) {
      const value = String(item || '').trim();
      if (!value) return;
      const key = normName(value).replace(/\s/g, '');
      if (seen[key]) return;
      seen[key] = true;
      output.push(value);
    });
    return output;
  }

  function pad2(value) { return String(value).padStart(2, '0'); }

  function todayISO() {
    const now = new Date();
    return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
  }

  function dateParts(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!match) return null;
    return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  }

  function monthNumber(name) {
    const lowered = String(name || '').toLowerCase();
    const full = MONTHS.findIndex(function (month) { return month.toLowerCase() === lowered; });
    if (full !== -1) return full + 1;
    const short = lowered.slice(0, 3);
    return MONTH_INDEX[short] || (lowered === 'sept' ? 9 : null);
  }

  function parseDate(value) {
    if (!value) return null;
    let source = normalizeText(value);
    source = source.replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi, '$1');
    let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(source);
    if (match) return buildISO(Number(match[1]), Number(match[2]), Number(match[3]));
    match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(source);
    if (match) return buildISO(normalizeYear(Number(match[3])), Number(match[2]), Number(match[1]));
    match = /^(\d{1,2})\s+([A-Za-z]+)[,\s]+(\d{4})$/.exec(source);
    if (match) {
      const month = monthNumber(match[2]);
      if (month) return buildISO(Number(match[3]), month, Number(match[1]));
    }
    match = /^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?[,\s]+(\d{4})$/.exec(source);
    if (match) {
      const month = monthNumber(match[1]);
      if (month) return buildISO(Number(match[3]), month, Number(match[2]));
    }
    return null;
  }

  function normalizeYear(year) {
    if (year < 100) return 2000 + year;
    return year;
  }

  function buildISO(year, month, day) {
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return year + '-' + pad2(month) + '-' + pad2(day);
  }

  function formatDate(iso, format) {
    const parts = dateParts(iso);
    if (!parts) return '—';
    if (format === 'numeric') return pad2(parts.day) + '/' + pad2(parts.month) + '/' + parts.year;
    if (format === 'us') return pad2(parts.month) + '/' + pad2(parts.day) + '/' + parts.year;
    if (format === 'iso') return iso;
    return parts.day + ' ' + MONTHS[parts.month - 1] + ' ' + parts.year;
  }

  function formatDateShort(iso) {
    const parts = dateParts(iso);
    return parts ? parts.day + ' ' + MONTHS[parts.month - 1].slice(0, 3) + ' ' + parts.year : '—';
  }

  function plural(count, singular, pluralForm) {
    return count === 1 ? singular : (pluralForm || singular + 's');
  }

  function listPhrase(items) {
    const list = items.map(function (item) { return String(item); });
    if (!list.length) return '';
    if (list.length === 1) return list[0];
    if (list.length === 2) return list[0] + ' and ' + list[1];
    return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  }

  /* ------------------------------------------------------------------ *
   * 2. Icons (Lucide when available, inline SVG fallback otherwise)
   * ------------------------------------------------------------------ */

  const ICON_PATHS = {
    'layout-dashboard': '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    'file-plus-2': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M12 12v6M9 15h6"/>',
    'files': '<path d="M5 7h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><path d="M8 4h9a2 2 0 0 1 2 2v10"/>',
    'bar-chart-3': '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8"/>',
    'settings-2': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.08A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.08A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6h.08A1.7 1.7 0 0 0 10 3.05V3a2 2 0 1 1 4 0v.08A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.08A1.7 1.7 0 0 0 20.95 10H21a2 2 0 1 1 0 4h-.08a1.7 1.7 0 0 0-1.52 1Z"/>',
    'shield-check': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
    'menu': '<path d="M4 6h16M4 12h16M4 18h16"/>',
    'map-pin': '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    'calendar-days': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/>',
    'plus': '<path d="M12 5v14M5 12h14"/>',
    'users': '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    'user-check': '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/>',
    'clock-3': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    'circle-x': '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/>',
    'trending-up': '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    'alert-triangle': '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
    'check-circle-2': '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    'info': '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    'save': '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
    'copy': '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
    'trash-2': '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
    'eye': '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    'pencil': '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    'search': '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    'rotate-ccw': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    'x': '<path d="M18 6 6 18M6 6l12 12"/>',
    'sparkles': '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="m19 15 .7 1.8L21.5 17.5l-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7Z"/>',
    'inbox': '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13l3.5 7v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6Z"/>'
  };

  function iconFallback(name) {
    const path = ICON_PATHS[name] || '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>';
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
  }

  function paintIcons(root) {
    const scope = root || document;
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try {
        window.lucide.createIcons({ attrs: { 'stroke-width': 1.8 } });
        return;
      } catch (error) { /* fall through to inline fallback */ }
    }
    $$('i[data-lucide]', scope).forEach(function (node) {
      if (!node.querySelector('svg')) node.innerHTML = iconFallback(node.dataset.lucide);
    });
  }

  /* ------------------------------------------------------------------ *
   * 3. Persistent state (safe localStorage handling)
   * ------------------------------------------------------------------ */

  let storageAvailable = true;

  function defaultSettings() {
    return { orgName: 'BEYOND CAMPUS HUB (BCH)', defaultChapter: '', dateFormat: 'long' };
  }

  function freshState() {
    return { settings: defaultSettings(), compilations: [], activeId: null, generated: [] };
  }

  function sanitizeReport(report) {
    const source = report || {};
    const followers = Number(source.followers);
    return {
      id: source.id || uid('r'),
      executiveName: String(source.executiveName || ''),
      position: String(source.position || ''),
      chapter: String(source.chapter || ''),
      chapterKey: source.chapterKey || chapterKey(source.chapter),
      date: String(source.date || ''),
      dateRaw: String(source.dateRaw || ''),
      followers: Number.isFinite(followers) && source.followers !== null && source.followers !== '' ? followers : null,
      followersNote: String(source.followersNote || ''),
      status: STATUS_LABELS[source.status] ? source.status : 'unknown',
      methods: Array.isArray(source.methods) ? source.methods.map(String) : [],
      challenges: Array.isArray(source.challenges) ? source.challenges.map(String) : [],
      remarks: Array.isArray(source.remarks) ? source.remarks.map(String) : [],
      target: source.target !== null && source.target !== '' && Number.isFinite(Number(source.target)) ? Number(source.target) : null,
      warnings: Array.isArray(source.warnings) ? source.warnings.map(String) : [],
      createdAt: source.createdAt || new Date().toISOString()
    };
  }

  function sanitizeCompilation(compilation) {
    const source = compilation || {};
    return {
      id: source.id || uid('c'),
      chapter: String(source.chapter || ''),
      chapterKey: source.chapterKey || chapterKey(source.chapter),
      date: String(source.date || ''),
      reports: Array.isArray(source.reports) ? source.reports.map(sanitizeReport) : [],
      draftText: String(source.draftText || ''),
      reportText: String(source.reportText || ''),
      createdAt: source.createdAt || new Date().toISOString(),
      updatedAt: source.updatedAt || new Date().toISOString()
    };
  }

  function hydrate(raw) {
    const base = freshState();
    if (!raw || typeof raw !== 'object') return base;
    base.settings = Object.assign(base.settings, raw.settings || {});
    base.compilations = Array.isArray(raw.compilations) ? raw.compilations.map(sanitizeCompilation) : [];
    base.generated = Array.isArray(raw.generated) ? raw.generated.filter(function (item) { return item && typeof item === 'object'; }) : [];
    if (!base.compilations.some(function (item) { return item.id === raw.activeId; })) {
      base.activeId = base.compilations.length ? base.compilations[base.compilations.length - 1].id : null;
    } else {
      base.activeId = raw.activeId;
    }
    return base;
  }

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      storageAvailable = false;
      return null;
    }
  }

  let state = hydrate(loadState());

  function showStorageBanner(message) {
    const banner = $('#storageBanner');
    if (!banner) return;
    banner.textContent = message;
    banner.hidden = false;
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      if (!storageAvailable) {
        storageAvailable = true;
        const banner = $('#storageBanner');
        if (banner) banner.hidden = true;
      }
    } catch (error) {
      storageAvailable = false;
      showStorageBanner('Storage is unavailable or full. Changes are kept in memory for this session only — export or copy reports before closing this tab.');
    }
  }

  /* ------------------------------------------------------------------ *
   * 4. Report extraction
   * ------------------------------------------------------------------ */

  const SECTION_DETECTORS = [
    { key: 'name', test: function (s) { return /\b(executive'?s?\s*name|name\s*of\s*executive|^name)\b/i.test(s); } },
    { key: 'position', test: function (s) { return /\b(position|office|designation|role)\b/i.test(s); } },
    { key: 'chapter', test: function (s) { return /\b(chapter|university|faculty|school)\b/i.test(s); } },
    { key: 'date', test: function (s) { return /^date\b/i.test(s); } },
    { key: 'target', test: function (s) { return /\bdaily\s*target\b/i.test(s) || (/^target\b/i.test(s) && !/status/i.test(s)); } },
    { key: 'followers', test: function (s) { return /\b(new\s*followers|followers\s*gotten|followers\s*today|number\s*of\s*followers|followers\s* gotten)\b/i.test(s); } },
    { key: 'status', test: function (s) { return /\b(target\s*status|status)\b/i.test(s); } },
    { key: 'methods', test: function (s) { return /\b(methods?\s*of\s*outreach|outreach\s*methods?|outreach\b|methods?\b)/i.test(s); } },
    { key: 'challenges', test: function (s) { return /\b(challenges?|difficulties|problems?)\b/i.test(s); } },
    { key: 'remarks', test: function (s) { return /\b(remarks?|comments?|observations?|additional\s*notes?)\b/i.test(s); } }
  ];

  function cleanLine(raw) {
    let line = String(raw || '').trim();
    line = line.replace(/^[\s*_~`]+/, '').replace(/[\s*_~`]+$/, '');
    line = line.replace(/^\d+\s*[\.\)]\s*/, '');
    line = line.replace(/^[-•]\s*/, '');
    line = line.replace(/^\*\s*/, '');
    return line.trim();
  }

  function detectSection(header) {
    for (let index = 0; index < SECTION_DETECTORS.length; index += 1) {
      if (SECTION_DETECTORS[index].test(header)) return SECTION_DETECTORS[index].key;
    }
    return null;
  }

  function sectionText(sections, key) {
    return (sections[key] || []).map(function (item) { return item.text; }).filter(Boolean).join(' ').trim();
  }

  function humanizeNote(note) {
    let value = cleanSpaces(note);
    if (!value) return '';
    value = value.replace(/\bexcos\b/gi, 'executives');
    value = value.charAt(0).toUpperCase() + value.slice(1);
    value = value.replace(/^Still adding waiting\b/i, 'Still adding; waiting');
    if (!/[.!?]$/.test(value)) value += '.';
    return value;
  }

  function classifyStatus(text) {
    const source = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9\s']/g, ' ').replace(/\s+/g, ' ') + ' ';
    if (/not achieved|not met|did not achieve|didn't achieve|not accomplish|failed|\bno\b|target\s*no/.test(source)) return 'not-achieved';
    if (/in progress|on progress|ongoing|pending|partially|partial|still adding|waiting|not yet|incomplete|incomplete target/.test(source)) return 'in-progress';
    if (/achieved|\bmet\b|completed|\byes\b|successful/.test(source)) return 'achieved';
    return 'unknown';
  }

  function cleanItem(value) {
    let item = String(value || '').trim();
    item = item.replace(/^[\s*•\-–—]+/, '').replace(/[\s,;:.]+$/, '');
    return cleanSpaces(item);
  }

  function extractListItems(entries, kind) {
    const items = [];
    (entries || []).forEach(function (entry) {
      let pieces;
      if (kind === 'methods') {
        pieces = String(entry.raw || '').split(/[\*•]/).map(cleanItem).filter(Boolean);
        if (pieces.length <= 1) {
          pieces = String(entry.text || '').split(/,|\band\b|\//i).map(cleanItem).filter(Boolean);
        }
      } else {
        pieces = [cleanItem(entry.text)];
      }
      pieces.forEach(function (piece) {
        if (piece && !isNilLike(piece)) items.push(piece);
      });
    });
    return dedupe(items);
  }

  function findDateInText(text) {
    const lines = String(text || '').split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const cleaned = cleanLine(lines[index]);
      const withoutLabel = cleaned.replace(/^date\s*:?\s*/i, '');
      const parsed = parseDate(cleaned) || parseDate(withoutLabel);
      if (parsed) return parsed;
    }
    return null;
  }

  function extractReport(rawText) {
    const normalized = normalizeText(rawText);
    const sections = Object.create(null);
    let current = null;

    normalized.split('\n').forEach(function (line) {
      const trimmed = line.trim();
      if (!trimmed) return;
      const cleaned = cleanLine(trimmed);
      if (!cleaned) return;
      const colon = cleaned.indexOf(':');
      if (colon > 0) {
        const header = cleaned.slice(0, colon).trim();
        const inlineValue = cleaned.slice(colon + 1).trim();
        const key = detectSection(header);
        if (key) {
          current = key;
          if (!sections[current]) sections[current] = [];
          if (inlineValue) sections[current].push({ raw: inlineValue, text: inlineValue });
          return;
        }
      }
      if (current) {
        if (!sections[current]) sections[current] = [];
        sections[current].push({ raw: trimmed, text: cleaned });
      }
    });

    const name = cleanSpaces(sectionText(sections, 'name'));
    const position = cleanSpaces(sectionText(sections, 'position'));
    const chapterRaw = cleanSpaces(sectionText(sections, 'chapter'));
    const dateRaw = cleanSpaces(sectionText(sections, 'date'));
    const date = parseDate(dateRaw) || findDateInText(normalized);
    const targetMatch = sectionText(sections, 'target').match(/\d[\d,]*/);
    const target = targetMatch ? Number(targetMatch[0].replace(/,/g, '')) : null;

    const followerText = sectionText(sections, 'followers');
    const numberMatch = followerText.match(/\d[\d,]*/);
    let followers = null;
    let followersNote = '';
    if (numberMatch) {
      followers = Number(numberMatch[0].replace(/,/g, ''));
      followersNote = humanizeNote((followerText.slice(0, numberMatch.index) + ' ' + followerText.slice(numberMatch.index + numberMatch[0].length)).trim());
      if (/^followers$/i.test(followersNote)) followersNote = '';
      if (isNilLike(followersNote)) followersNote = '';
    }

    let statusText = sectionText(sections, 'status');
    let status = classifyStatus(statusText);
    if (status === 'unknown') {
      const candidates = normalized.split('\n').filter(function (line) {
        return /target\s*(is\s*)?(achieved|in progress|not achieved)/i.test(line);
      });
      status = classifyStatus(candidates.join(' '));
      if (status !== 'unknown') statusText = candidates.join(' ');
    }

    let methods = extractListItems(sections.methods, 'methods');
    const challengeEntries = sections.challenges || [];
    const remarkEntries = sections.remarks || [];
    const challenges = extractListItems(challengeEntries, 'challenges');
    const remarks = extractListItems(remarkEntries, 'remarks');

    const warnings = [];
    if (!name) warnings.push('Executive name was not found. Add it before confirming.');
    if (!chapterRaw) warnings.push('Chapter was not found. Check the extracted value.');
    if (!date) warnings.push('Reporting date is missing or unreadable. Enter it manually.');
    if (followers === null) warnings.push('Follower count is missing or unclear. A manual value is required.');
    if (status === 'unknown') warnings.push('Target status is missing or ambiguous. Select a status manually.');
    if (!methods.length) warnings.push('No outreach methods were detected.');
    if (!challengeEntries.length) warnings.push('No challenges section was detected.');
    if (!remarkEntries.length) warnings.push('No remarks section was detected.');
    if (followers !== null && target !== null && status === 'achieved' && followers < target) {
      warnings.push('Status says achieved but the follower count is below the daily target. Verify before adding.');
    }
    if (followersNote) warnings.push('The follower count includes an explanation. Confirm the number is correct.');

    return {
      executiveName: name,
      position: position,
      chapter: chapterRaw,
      chapterKey: chapterKey(chapterRaw),
      dateRaw: dateRaw,
      date: date,
      dateISO: date,
      followers: followers,
      followersNote: followersNote,
      status: status,
      statusRaw: cleanSpaces(statusText),
      methods: methods,
      challenges: challenges.length ? challenges : ['Nil'],
      remarks: remarks.length ? remarks : ['Nil'],
      target: target,
      warnings: warnings,
      rawText: normalized
    };
  }

  /* ------------------------------------------------------------------ *
   * 5. Calculations and report text
   * ------------------------------------------------------------------ */

  function computeStats(reports) {
    const list = Array.isArray(reports) ? reports : [];
    const withFollowers = list.filter(function (report) {
      return typeof report.followers === 'number' && Number.isFinite(report.followers);
    });
    const achieved = list.filter(function (report) { return report.status === 'achieved'; }).length;
    const inProgress = list.filter(function (report) { return report.status === 'in-progress'; }).length;
    const notAchieved = list.filter(function (report) { return report.status === 'not-achieved'; }).length;
    const methods = [];
    const challengeItems = [];
    const remarkItems = [];

    list.forEach(function (report) {
      (report.methods || []).forEach(function (method) {
        const value = cleanItem(method);
        if (value && !isNilLike(value) && !methods.some(function (existing) { return normName(existing) === normName(value); })) {
          methods.push(value);
        }
      });
      (report.challenges || []).forEach(function (item) {
        const value = cleanItem(item);
        if (value && !isNilLike(value) && !challengeItems.some(function (existing) { return normName(existing) === normName(value); })) {
          challengeItems.push(value);
        }
      });
      (report.remarks || []).forEach(function (item) {
        const value = cleanItem(item);
        if (value && !isNilLike(value) && !remarkItems.some(function (existing) { return normName(existing) === normName(value); })) {
          remarkItems.push(value);
        }
      });
    });

    return {
      total: list.length,
      totalFollowers: withFollowers.reduce(function (sum, report) { return sum + report.followers; }, 0),
      achieved: achieved,
      inProgress: inProgress,
      notAchieved: notAchieved,
      unspecified: list.length - achieved - inProgress - notAchieved,
      rate: list.length ? Math.round((achieved / list.length) * 100) : 0,
      methods: methods,
      challengeItems: challengeItems,
      remarkItems: remarkItems,
      missingFollowers: list.length - withFollowers.length
    };
  }

  function currentStats() {
    const compilation = activeCompilation();
    return computeStats(compilation ? compilation.reports : []);
  }

  function buildConclusion(compilation, stats) {
    if (!stats.total) {
      return 'No executive reports have been submitted for this compilation yet, so no growth figures can be confirmed.';
    }
    const dateLabel = formatDate(compilation.date, state.settings.dateFormat);
    let text = 'A total of ' + stats.total + ' executive ' + plural(stats.total, 'report') +
      ' were submitted for ' + (compilation.chapter || 'the chapter') + ' on ' + dateLabel +
      ', recording ' + stats.totalFollowers + ' new followers in total. ';
    text += stats.achieved + ' ' + plural(stats.achieved, 'executive') + ' achieved ' +
      (stats.achieved === 1 ? 'their daily target' : 'their daily targets') + ', ' +
      stats.inProgress + ' ' + plural(stats.inProgress, 'executive') + ' ' +
      (stats.inProgress === 1 ? 'has' : 'have') + ' targets in progress, and ' +
      stats.notAchieved + ' ' + plural(stats.notAchieved, 'executive') + ' did not achieve their targets. ';
    text += 'The target achievement rate is ' + stats.rate + '%. ';
    if (stats.methods.length) text += 'Outreach was carried out through ' + listPhrase(stats.methods) + '. ';
    text += stats.challengeItems.length
      ? 'Challenges reported were ' + listPhrase(stats.challengeItems) + '. '
      : 'No challenges were reported. ';
    text += stats.remarkItems.length
      ? 'Remarks reported were ' + listPhrase(stats.remarkItems) + '.'
      : 'No remarks were reported.';
    if (stats.missingFollowers) {
      text += ' ' + stats.missingFollowers + ' ' + plural(stats.missingFollowers, 'report') +
        ' lack a confirmed follower count and are excluded from the follower total until corrected.';
    }
    return cleanSpaces(text);
  }

  function buildReportText(compilation, stats) {
    const settings = state.settings;
    const org = cleanSpaces(settings.orgName) || 'BEYOND CAMPUS HUB (BCH)';
    const lines = [
      org,
      '',
      'DAILY CHAPTER CHANNEL GROWTH REPORT',
      '',
      'Chapter: ' + (compilation.chapter || '—'),
      'Reporting Date: ' + formatDate(compilation.date, settings.dateFormat),
      '',
      '1. TOTAL REPORTS SUBMITTED',
      '',
      String(stats.total),
      '',
      '2. TOTAL NEW FOLLOWERS',
      '',
      String(stats.totalFollowers),
      '',
      '3. TARGET ACHIEVEMENT SUMMARY',
      '',
      '- Executives who achieved their targets: ' + stats.achieved,
      '- Executives with targets in progress: ' + stats.inProgress,
      '- Executives who did not achieve their targets: ' + stats.notAchieved,
      '- Total reports submitted: ' + stats.total,
      '- Target achievement rate: ' + stats.rate + '%',
      '',
      '4. METHODS OF OUTREACH',
      ''
    ];
    if (stats.methods.length) {
      stats.methods.forEach(function (method) { lines.push('- ' + method); });
    } else {
      lines.push('No outreach methods were reported.');
    }
    lines.push('', '5. CHALLENGES ENCOUNTERED', '');
    if (stats.challengeItems.length) {
      stats.challengeItems.forEach(function (item) { lines.push('- ' + item); });
    } else {
      lines.push('Nil reported.');
    }
    lines.push('', '6. REMARKS', '');
    if (stats.remarkItems.length) {
      stats.remarkItems.forEach(function (item) { lines.push('- ' + item); });
    } else {
      lines.push('Nil reported.');
    }
    lines.push('', 'CONCLUSION', '', buildConclusion(compilation, stats));
    return lines.join('\n').replace(/\n+$/, '') + '\n';
  }

  /* ------------------------------------------------------------------ *
   * 6. DOCX export — CDN library with a self-contained OOXML fallback
   * ------------------------------------------------------------------ */

  function parseReportBlocks(text) {
    const org = cleanSpaces(state.settings.orgName).toLowerCase();
    return String(text || '').replace(/\r/g, '').split('\n').map(function (line) {
      const trimmed = line.trim();
      if (!trimmed) return { kind: 'blank', text: '' };
      if (trimmed.toLowerCase() === org || /^beyond\s+campus\s+hub\b/i.test(trimmed)) return { kind: 'title', text: trimmed };
      if (/^daily\s+chapter\s+channel\s+growth\s+report\b/i.test(trimmed)) return { kind: 'subtitle', text: trimmed };
      if (/^(chapter|reporting\s+date)\s*:/i.test(trimmed)) return { kind: 'meta', text: trimmed };
      if (/^conclusion\b/i.test(trimmed) || /^\d+\.\s+/.test(trimmed)) return { kind: 'heading', text: trimmed };
      if (/^[-•*]\s+/.test(trimmed)) return { kind: 'list', text: trimmed.replace(/^[-•*]\s+/, '').trim() };
      return { kind: 'body', text: trimmed };
    });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function docxFilename(compilation) {
    let chapter = compilation.chapter || 'CHAPTER';
    if (compilation.chapterKey && /^[a-z0-9]+$/.test(compilation.chapterKey)) {
      chapter = compilation.chapterKey.toUpperCase();
    } else {
      chapter = chapter.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toUpperCase() || 'CHAPTER';
    }
    const parts = dateParts(compilation.date);
    const dateLabel = parts
      ? parts.day + '-' + MONTHS[parts.month - 1] + '-' + parts.year
      : 'Undated';
    return 'BCH-Daily-Report-' + chapter + '-' + dateLabel + '.docx';
  }

  async function exportDocx(text, compilation) {
    const filename = docxFilename(compilation);
    const blocks = parseReportBlocks(text);

    if (window.docx && window.docx.Document && window.docx.Packer) {
      try {
        const Paragraph = window.docx.Paragraph;
        const TextRun = window.docx.TextRun;
        const alignment = window.docx.AlignmentType;
        const children = blocks.map(function (block) {
          if (block.kind === 'blank') return new Paragraph({ spacing: { after: 80 }, children: [] });
          if (block.kind === 'title') {
            return new Paragraph({
              alignment: alignment ? alignment.CENTER : undefined,
              spacing: { after: 80 },
              children: [new TextRun({ text: block.text, bold: true, size: 36, color: '0B1C35' })]
            });
          }
          if (block.kind === 'subtitle') {
            return new Paragraph({
              alignment: alignment ? alignment.CENTER : undefined,
              spacing: { after: 120 },
              children: [new TextRun({ text: block.text, bold: true, size: 26, color: '0D8F8F' })]
            });
          }
          if (block.kind === 'meta') {
            return new Paragraph({
              alignment: alignment ? alignment.CENTER : undefined,
              spacing: { after: 40 },
              children: [new TextRun({ text: block.text, size: 22, color: '173357' })]
            });
          }
          if (block.kind === 'heading') {
            return new Paragraph({
              spacing: { before: 200, after: 90 },
              children: [new TextRun({ text: block.text, bold: true, size: 24, color: '0B1C35' })]
            });
          }
          if (block.kind === 'list') {
            return new Paragraph({ bullet: { level: 0 }, spacing: { after: 50 }, children: [new TextRun({ text: block.text, size: 22 })] });
          }
          return new Paragraph({ spacing: { after: 70 }, children: [new TextRun({ text: block.text, size: 22 })] });
        });
        const doc = new window.docx.Document({
          creator: 'BCH Report Compiler',
          title: 'BCH Daily Chapter Channel Growth Report',
          sections: [{
            properties: { page: { margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 } } },
            children: children
          }]
        });
        const blob = await window.docx.Packer.toBlob(doc);
        downloadBlob(blob, filename);
        return 'library';
      } catch (error) {
        /* fall through to the built-in fallback generator */
      }
    }

    downloadBlob(buildFallbackDocx(blocks), filename);
    return 'fallback';
  }

  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let value = n;
      for (let k = 0; k < 8; k += 1) {
        value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
      }
      table[n] = value >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let index = 0; index < bytes.length; index += 1) {
      crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function zipStore(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    files.forEach(function (file) {
      const name = encoder.encode(file.name);
      const data = file.data;
      const checksum = crc32(data);
      const local = new Uint8Array(30 + name.length + data.length);
      const localView = new DataView(local.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true);
      localView.setUint32(14, checksum, true);
      localView.setUint32(18, data.length, true);
      localView.setUint32(22, data.length, true);
      localView.setUint16(26, name.length, true);
      local.set(name, 30);
      local.set(data, 30 + name.length);
      localParts.push(local);

      const central = new Uint8Array(46 + name.length);
      const centralView = new DataView(central.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint32(16, checksum, true);
      centralView.setUint32(20, data.length, true);
      centralView.setUint32(24, data.length, true);
      centralView.setUint16(28, name.length, true);
      centralView.setUint32(42, offset, true);
      central.set(name, 46);
      centralParts.push(central);
      offset += local.length;
    });

    const centralSize = centralParts.reduce(function (sum, part) { return sum + part.length; }, 0);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, files.length, true);
    endView.setUint16(10, files.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, offset, true);
    return new Blob(localParts.concat(centralParts, [end]), {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
  }

  function escapeXml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
  }

  function buildFallbackDocx(blocks) {
    const paragraphXml = blocks.map(function (block) {
      let align = '';
      let bold = false;
      let size = 22;
      let color = '17263B';
      let before = 0;
      let after = 80;
      let text = block.text;
      if (block.kind === 'blank') text = '';
      if (block.kind === 'title') { align = 'center'; bold = true; size = 36; color = '0B1C35'; after = 100; }
      if (block.kind === 'subtitle') { align = 'center'; bold = true; size = 26; color = '0D8F8F'; after = 140; }
      if (block.kind === 'meta') { align = 'center'; size = 22; color = '173357'; after = 50; }
      if (block.kind === 'heading') { bold = true; size = 24; color = '0B1C35'; before = 200; after = 90; }
      if (block.kind === 'list') { text = '\u2022 ' + text; after = 50; }
      const pPr = '<w:pPr>' + (align ? '<w:jc w:val="' + align + '"/>' : '') +
        '<w:spacing w:before="' + before + '" w:after="' + after + '"/></w:pPr>';
      const rPr = '<w:rPr>' + (bold ? '<w:b/>' : '') + '<w:color w:val="' + color + '"/><w:sz w:val="' + size + '"/></w:rPr>';
      return '<w:p>' + pPr + '<w:r>' + rPr + '<w:t xml:space="preserve">' + escapeXml(text) + '</w:t></w:r></w:p>';
    }).join('');

    const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      paragraphXml +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>' +
      '</w:body></w:document>';

    const stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '</w:styles>';

    const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '</Types>';

    const relationships = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>';

    const docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>';

    const encoder = new TextEncoder();
    return zipStore([
      { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
      { name: '_rels/.rels', data: encoder.encode(relationships) },
      { name: 'word/document.xml', data: encoder.encode(documentXml) },
      { name: 'word/_rels/document.xml.rels', data: encoder.encode(docRels) },
      { name: 'word/styles.xml', data: encoder.encode(stylesXml) }
    ]);
  }

  /* ------------------------------------------------------------------ *
   * 7. Clipboard and notifications
   * ------------------------------------------------------------------ */

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(String(text));
        return true;
      }
    } catch (error) { /* try legacy path */ }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = String(text);
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, textarea.value.length);
      const copied = document.execCommand('copy');
      textarea.remove();
      return copied;
    } catch (error) {
      return false;
    }
  }

  function toast(message, type) {
    const root = $('#toastRoot');
    if (!root) return;
    const iconName = type === 'error' ? 'circle-x' : (type === 'success' ? 'check-circle-2' : 'info');
    const node = el('div', { class: 'toast ' + (type || '') }, [
      el('i', { dataset: { lucide: iconName } }),
      el('span', { text: message })
    ]);
    root.appendChild(node);
    paintIcons(node);
    window.setTimeout(function () {
      node.style.opacity = '0';
      node.style.transform = 'translateY(6px)';
      window.setTimeout(function () { node.remove(); }, 200);
    }, 3400);
  }

  /* ------------------------------------------------------------------ *
   * 8. Modal helpers
   * ------------------------------------------------------------------ */

  let modalCleanup = null;

  function closeModal() {
    if (modalCleanup) modalCleanup();
    const root = $('#modalRoot');
    if (root) root.innerHTML = '';
    modalCleanup = null;
  }

  function openModal(options) {
    closeModal();
    const root = $('#modalRoot');
    const backdrop = el('div', { class: 'modal-backdrop' });
    const modal = el('div', { class: 'modal' + (options.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' });
    const heading = el('h3', { text: options.title || '' });
    const closeButton = el('button', { class: 'icon-button', type: 'button', 'aria-label': 'Close', onclick: closeModal }, [el('i', { dataset: { lucide: 'x' } })]);
    const body = el('div', { class: 'modal-body' });
    if (options.body) body.append(options.body);
    const foot = el('div', { class: 'modal-foot' });
    (options.footer || []).forEach(function (button) { foot.append(button); });
    modal.append(el('div', { class: 'modal-head' }, [heading, closeButton]), body);
    if ((options.footer || []).length) modal.append(foot);
    backdrop.append(modal);
    backdrop.addEventListener('mousedown', function (event) { if (event.target === backdrop) closeModal(); });
    root.append(backdrop);
    modalCleanup = function () { /* hook for future cleanup */ };
    paintIcons(modal);
    const firstInput = $('input, textarea, select', body);
    if (firstInput) firstInput.focus();
    return modal;
  }

  function confirmDialog(title, message, onConfirm, confirmLabel) {
    openModal({
      title: title,
      body: el('p', { class: 'muted', text: message }),
      footer: [
        el('button', { class: 'btn', type: 'button', onclick: closeModal, text: 'Cancel' }),
        el('button', {
          class: 'btn btn-danger', type: 'button', text: confirmLabel || 'Delete',
          onclick: function () { closeModal(); onConfirm(); }
        })
      ]
    });
  }

  /* ------------------------------------------------------------------ *
   * 9. Compilation helpers
   * ------------------------------------------------------------------ */

  function activeCompilation() {
    return state.compilations.find(function (item) { return item.id === state.activeId; }) || null;
  }

  function touch(compilation) {
    compilation.updatedAt = new Date().toISOString();
  }

  function makeCompilation() {
    const compilation = {
      id: uid('c'),
      chapter: state.settings.defaultChapter || '',
      chapterKey: chapterKey(state.settings.defaultChapter),
      date: todayISO(),
      reports: [],
      draftText: '',
      reportText: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.compilations.push(compilation);
    state.activeId = compilation.id;
    saveState();
    return compilation;
  }

  function startNewCompilation(force) {
    const current = activeCompilation();
    if (!force && current && current.reports.length === 0) {
      setView('compile');
      toast('Continue with the current empty compilation.', 'info');
      return current;
    }
    const compilation = makeCompilation();
    ui.draft = null;
    ui.reviewMode = 'view';
    setView('compile');
    toast('New compilation started.', 'success');
    return compilation;
  }

  function openCompilation(id) {
    if (!state.compilations.some(function (item) { return item.id === id; })) return;
    state.activeId = id;
    ui.draft = null;
    ui.reviewMode = 'view';
    saveState();
    setView('compile');
  }

  function validateDraft(draft, compilation) {
    const errors = [];
    if (!cleanSpaces(draft.chapter)) errors.push('Chapter is missing. Edit the extracted information before adding.');
    if (!dateParts(draft.date)) errors.push('Reporting date is missing or unreadable. Enter a valid date manually.');
    if (typeof draft.followers !== 'number' || !Number.isFinite(draft.followers) || draft.followers < 0) {
      errors.push('A valid follower count is required before this report can be added.');
    }
    if (!STATUS_LABELS[draft.status] || draft.status === 'unknown') {
      errors.push('Target status is unclear. Select Achieved, In progress or Not achieved.');
    }
    if (!cleanSpaces(draft.executiveName)) errors.push('Executive name is missing. Add it for duplicate detection and review.');
    if (compilation.reports.length) {
      if (draft.chapterKey !== compilation.chapterKey) {
        errors.push('This report is for "' + (draft.chapter || '—') + '" but the compilation is for "' +
          (compilation.chapter || '—') + '". Edit the chapter or start a new compilation.');
      }
      if (draft.date !== compilation.date) {
        errors.push('This report is dated ' + formatDate(draft.date) + ' but the compilation date is ' +
          formatDate(compilation.date) + '. Edit the date or start a new compilation.');
      }
      const duplicate = compilation.reports.some(function (report) {
        return normName(report.executiveName) === normName(draft.executiveName) && report.date === draft.date;
      });
      if (duplicate) {
        errors.push('Duplicate submission: this executive already has a report for ' + formatDate(draft.date) + '. Edit the name or date if this is a genuine second report.');
      }
    }
    return errors;
  }

  function addDraftReport() {
    if (!ui.draft) return;
    const compilation = activeCompilation() || makeCompilation();
    const draft = ui.draft;
    const errors = validateDraft(draft, compilation);
    if (errors.length) {
      ui.validationErrors = errors;
      renderReview();
      toast(errors[0], 'error');
      return;
    }
    if (!compilation.reports.length) {
      compilation.chapter = cleanSpaces(draft.chapter);
      compilation.chapterKey = draft.chapterKey || chapterKey(draft.chapter);
      compilation.date = draft.date;
    }
    const report = sanitizeReport({
      executiveName: cleanSpaces(draft.executiveName),
      position: cleanSpaces(draft.position),
      chapter: cleanSpaces(draft.chapter),
      chapterKey: draft.chapterKey || chapterKey(draft.chapter),
      date: draft.date,
      dateRaw: draft.dateRaw,
      followers: draft.followers,
      followersNote: cleanSpaces(draft.followersNote),
      status: draft.status,
      methods: draft.methods,
      challenges: draft.challenges,
      remarks: draft.remarks,
      target: draft.target,
      warnings: draft.warnings,
      createdAt: new Date().toISOString()
    });
    compilation.reports.push(report);
    compilation.draftText = '';
    compilation.reportText = '';
    touch(compilation);
    ui.draft = null;
    ui.validationErrors = [];
    ui.reviewMode = 'view';
    saveState();
    render();
    toast(report.executiveName + ' was added to the compilation.', 'success');
  }

  /* ------------------------------------------------------------------ *
   * 10. UI state and view router
   * ------------------------------------------------------------------ */

  const ui = {
    view: 'dashboard',
    draft: null,
    reviewMode: 'view',
    validationErrors: [],
    showRaw: false,
    generatedText: null,
    filters: { search: '', date: '', chapter: '', status: '' }
  };

  function setView(view) {
    if (!VIEW_TITLES[view]) view = 'dashboard';
    ui.view = view;
    $$('.nav-item').forEach(function (button) {
      button.classList.toggle('active', button.dataset.view === view);
    });
    $('#topbarTitle').textContent = VIEW_TITLES[view];
    $('#topbarKicker').textContent = view === 'dashboard' ? 'Overview'
      : (view === 'final' ? 'Consolidation' : 'Workspace');
    const compilation = activeCompilation();
    const chapterChip = $('#chapterChip');
    const dateChip = $('#dateChip');
    chapterChip.hidden = !compilation || !compilation.chapter || view === 'settings';
    dateChip.hidden = !compilation || !compilation.date || view === 'settings';
    if (compilation) {
      $('#chapterChipText').textContent = compilation.chapter;
      $('#dateChipText').textContent = formatDateShort(compilation.date);
    }
    const renderers = {
      dashboard: renderDashboard,
      compile: renderCompile,
      reports: renderReports,
      statistics: renderStatistics,
      final: renderFinal,
      generated: renderGenerated,
      settings: renderSettings
    };
    renderers[view]();
    closeSidebar();
    paintIcons($('#viewRoot'));
    window.scrollTo(0, 0);
  }

  function render() { setView(ui.view); }

  function closeSidebar() {
    $('#sidebar').classList.remove('open');
    $('#sidebarOverlay').hidden = true;
  }

  /* ------------------------------------------------------------------ *
   * 11. Shared UI fragments
   * ------------------------------------------------------------------ */

  function statCard(label, value, iconName, tone, sublabel) {
    return '<div class="card stat-card">' +
      '<div class="stat-top"><span class="stat-icon ' + (tone || '') + '"><i data-lucide="' + iconName + '"></i></span>' +
      '<span class="eyebrow">' + label.toUpperCase() + '</span></div>' +
      '<div class="stat-value mono">' + value + '</div>' +
      '<div class="stat-label">' + (sublabel || '') + '</div></div>';
  }

  function statusBadge(status) {
    return '<span class="badge ' + (STATUS_BADGE[status] || STATUS_BADGE.unknown) + '">' + STATUS_LABELS[status] + '</span>';
  }

  function emptyState(iconName, title, message, actionHtml) {
    return '<div class="empty-state"><div class="empty-icon"><i data-lucide="' + iconName + '"></i></div>' +
      '<h3>' + title + '</h3><p>' + message + '</p>' + (actionHtml || '') + '</div>';
  }

  function notice(kind, title, message, list) {
    const iconName = kind === 'warn' ? 'alert-triangle' : (kind === 'error' ? 'circle-x' : (kind === 'success' ? 'check-circle-2' : 'info'));
    return '<div class="notice notice-' + kind + '"><i data-lucide="' + iconName + '"></i><div>' +
      (title ? '<strong>' + title + '</strong>' : '') + '<span>' + message + '</span>' +
      (list && list.length ? '<ul>' + list.map(function (item) { return '<li>' + item + '</li>'; }).join('') + '</ul>' : '') +
      '</div></div>';
  }

  /* ------------------------------------------------------------------ *
   * 12. Dashboard view
   * ------------------------------------------------------------------ */

  function renderDashboard() {
    const root = $('#viewRoot');
    const compilation = activeCompilation();
    const reports = compilation ? compilation.reports : [];
    const stats = computeStats(reports);
    const recent = state.compilations.slice().sort(function (a, b) {
      return String(b.updatedAt).localeCompare(String(a.updatedAt));
    }).slice(0, 5);

    let html = '<div class="page-head"><div><h2>Compilation overview</h2>' +
      '<p>Track the current chapter compilation and pick up where you left off.</p></div>' +
      '<div class="page-actions">' +
      '<button class="btn btn-primary" id="dashNew" type="button"><i data-lucide="plus"></i>Start new compilation</button>' +
      (stats.total ? '<button class="btn btn-teal" id="dashFinal" type="button"><i data-lucide="file-text"></i>Generate final report</button>' : '') +
      '</div></div>';

    if (!stats.total) {
      html += '<div class="card">' + emptyState('inbox', 'No reports compiled yet',
        'Paste an executive WhatsApp report into New Compilation. Extracted figures will appear here automatically as reports are added.',
        '<button class="btn btn-teal" id="emptyNew" type="button"><i data-lucide="file-plus-2"></i>Add the first report</button>') + '</div>';
    } else {
      html += '<div class="stat-grid">' +
        statCard('Reports submitted', stats.total, 'files', '', 'Valid unique submissions') +
        statCard('New followers', stats.totalFollowers, 'trending-up', 'teal', 'Combined total') +
        statCard('Targets achieved', stats.achieved, 'user-check', 'green', 'Clear yes / achieved') +
        statCard('Targets in progress', stats.inProgress, 'clock-3', 'amber', 'Still ongoing') +
        statCard('Not achieved', stats.notAchieved, 'circle-x', 'red', 'Explicitly not achieved') +
        statCard('Achievement rate', stats.rate + '%', 'bar-chart-3', '', 'Achieved ÷ submitted') +
        '</div>';
      html += '<div class="row" style="margin-top:14px">' +
        '<span class="chip chip-soft"><i data-lucide="map-pin"></i>' + (compilation.chapter || 'No chapter set') + '</span>' +
        '<span class="chip chip-soft"><i data-lucide="calendar-days"></i>' + formatDate(compilation.date, state.settings.dateFormat) + '</span>' +
        (stats.missingFollowers ? '<span class="chip chip-amber"><i data-lucide="alert-triangle"></i>' + stats.missingFollowers + ' report(s) need a follower count</span>' : '') +
        '</div>';
      html += '<div class="card" style="margin-top:20px"><div class="card-head"><div><h2>Current compilation</h2>' +
        '<p>' + reports.length + ' executive ' + plural(reports.length, 'report') + ' added</p></div>' +
        '<button class="btn btn-sm" id="dashOpenCompilation" type="button">Open workspace <i data-lucide="arrow-right"></i></button></div>' +
        '<div class="card-body"><div class="table-wrap"><table><thead><tr>' +
        '<th>Executive</th><th>Chapter</th><th>Date</th><th>Followers</th><th>Status</th></tr></thead><tbody>' +
        reports.map(function (report) {
          return '<tr><td><div class="cell-title">' + escapeText(report.executiveName) + '</div></td>' +
            '<td>' + escapeText(report.chapter) + '</td>' +
            '<td>' + formatDate(report.date, state.settings.dateFormat) + '</td>' +
            '<td class="mono">' + (typeof report.followers === 'number' ? report.followers : '—') + '</td>' +
            '<td>' + statusBadge(report.status) + '</td></tr>';
        }).join('') + '</tbody></table></div></div></div>';
    }

    html += '<div class="card" style="margin-top:20px"><div class="card-head"><div><h2>Recent compilations</h2>' +
      '<p>Saved reporting sessions in this browser</p></div></div><div class="card-body">';
    if (!recent.length) {
      html += '<p class="muted small" style="margin:0">No saved sessions yet. Your first compilation will appear here.</p>';
    } else {
      html += '<div class="table-wrap"><table><thead><tr><th>Chapter</th><th>Reporting date</th><th>Reports</th><th>Last updated</th><th></th></tr></thead><tbody>' +
        recent.map(function (item) {
          const itemStats = computeStats(item.reports);
          return '<tr><td><div class="cell-title">' + escapeText(item.chapter || '—') + '</div>' +
            '<div class="cell-sub">' + (item.id === state.activeId ? 'Current session' : 'Saved session') + '</div></td>' +
            '<td>' + formatDate(item.date, state.settings.dateFormat) + '</td>' +
            '<td class="mono">' + itemStats.total + '</td>' +
            '<td>' + new Date(item.updatedAt).toLocaleString() + '</td>' +
            '<td><button class="btn btn-sm" data-open-compilation="' + item.id + '" type="button">Open</button></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div></div>';
    root.innerHTML = html;
    paintIcons(root);

    $('#dashNew').addEventListener('click', function () { startNewCompilation(false); });
    const emptyNew = $('#emptyNew');
    if (emptyNew) emptyNew.addEventListener('click', function () { startNewCompilation(false); });
    const dashFinal = $('#dashFinal');
    if (dashFinal) dashFinal.addEventListener('click', function () { setView('final'); });
    const dashOpen = $('#dashOpenCompilation');
    if (dashOpen) dashOpen.addEventListener('click', function () { setView('compile'); });
    $$('[data-open-compilation]', root).forEach(function (button) {
      button.addEventListener('click', function () { openCompilation(button.dataset.openCompilation); });
    });
  }

  function escapeText(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ------------------------------------------------------------------ *
   * 13. New Compilation view
   * ------------------------------------------------------------------ */

  function renderCompile() {
    const compilation = activeCompilation() || makeCompilation();
    const root = $('#viewRoot');
    const chapters = dedupe(state.compilations.map(function (item) { return item.chapter; }).concat([state.settings.defaultChapter]));

    root.innerHTML =
      '<div class="page-head"><div><h2>New compilation</h2>' +
      '<p>Set the session details, paste an executive report, review the extracted values, then add it to the compilation.</p></div>' +
      '<div class="page-actions">' +
      '<button class="btn" id="compileNew" type="button"><i data-lucide="rotate-ccw"></i>Start fresh session</button>' +
      (compilation.reports.length ? '<button class="btn btn-teal" id="compileFinal" type="button"><i data-lucide="file-text"></i>Generate final report</button>' : '') +
      '</div></div>' +
      '<div class="card"><div class="card-head"><div><h2>Compilation session</h2>' +
      '<p>Reports in this session must share the same chapter and reporting date.</p></div>' +
      '<span class="chip chip-teal">' + compilation.reports.length + ' report' + (compilation.reports.length === 1 ? '' : 's') + ' added</span></div>' +
      '<div class="card-body"><div class="session-bar">' +
      '<label class="field">Chapter / University<input type="text" id="sessionChapter" list="chapterOptions" value="' + escapeText(compilation.chapter) + '" placeholder="e.g. FUT Minna Chapter"><datalist id="chapterOptions">' +
      chapters.map(function (chapter) { return chapter ? '<option value="' + escapeText(chapter) + '"></option>' : ''; }).join('') +
      '</datalist></label>' +
      '<label class="field">Reporting date<input type="date" id="sessionDate" value="' + escapeText(compilation.date) + '"></label>' +
      '<div class="session-actions"><button class="btn btn-sm" id="applySession" type="button"><i data-lucide="save"></i>Update session</button></div>' +
      '</div></div></div>' +
      '<div class="card" style="margin-top:18px"><div class="card-head"><h2>1. Paste an executive report</h2>' +
      '<span class="eyebrow">Copied from WhatsApp</span></div><div class="card-body">' +
      '<textarea class="paste-area" id="pasteInput" placeholder="Paste the full daily growth report here, including the executive name, chapter, date, follower count, target status, outreach methods, challenges and remarks.">' + escapeText(compilation.draftText || '') + '</textarea>' +
      '<div class="row" style="margin-top:12px"><button class="btn btn-primary" id="extractButton" type="button"><i data-lucide="sparkles"></i>Extract report</button>' +
      '<button class="btn btn-ghost" id="clearPaste" type="button"><i data-lucide="x"></i>Clear text</button>' +
      '<span class="spacer"></span><span class="small muted">Nothing is sent anywhere — extraction happens in your browser.</span></div>' +
      '</div></div>' +
      '<div id="reviewContainer" class="stack" style="margin-top:18px"></div>' +
      '<div class="card" style="margin-top:18px"><div class="card-head"><div><h2>Reports in this compilation</h2>' +
      '<p>Every edit updates the calculations immediately.</p></div></div><div class="card-body" id="compileReportsList"></div></div>';

    paintIcons(root);
    renderReview();
    renderCompileReportsList();

    $('#compileNew').addEventListener('click', function () { startNewCompilation(true); });
    const finalButton = $('#compileFinal');
    if (finalButton) finalButton.addEventListener('click', function () { setView('final'); });

    const chapterInput = $('#sessionChapter');
    const dateInput = $('#sessionDate');
    function applySession() {
      const chapter = cleanSpaces(chapterInput.value);
      if (!chapter) { toast('Enter a chapter before updating the session.', 'error'); chapterInput.focus(); return; }
      if (compilation.reports.length && (chapterKey(chapter) !== compilation.chapterKey || dateInput.value !== compilation.date)) {
        confirmDialog('Change session details?',
          'This compilation already contains reports. Changing the chapter or date may make existing reports inconsistent. Continue?',
          function () {
            compilation.chapter = chapter;
            compilation.chapterKey = chapterKey(chapter);
            compilation.date = dateInput.value;
            touch(compilation);
            saveState();
            render();
            toast('Session details updated.', 'success');
          }, 'Change details');
        return;
      }
      compilation.chapter = chapter;
      compilation.chapterKey = chapterKey(chapter);
      compilation.date = dateInput.value;
      touch(compilation);
      saveState();
      render();
      toast('Session details updated.', 'success');
    }
    $('#applySession').addEventListener('click', applySession);
    chapterInput.addEventListener('change', function () { compilation.draftText = compilation.draftText; });
    dateInput.addEventListener('change', function () { /* applied with the Update button */ });

    const pasteInput = $('#pasteInput');
    pasteInput.addEventListener('input', function () {
      compilation.draftText = pasteInput.value;
      touch(compilation);
      saveState();
    });
    $('#extractButton').addEventListener('click', function () {
      const value = pasteInput.value;
      if (!cleanSpaces(value)) { toast('Paste an executive report first.', 'error'); pasteInput.focus(); return; }
      compilation.draftText = value;
      ui.draft = extractReport(value);
      ui.reviewMode = 'view';
      ui.showRaw = false;
      ui.validationErrors = [];
      saveState();
      renderReview();
      const container = $('#reviewContainer');
      if (container) container.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('#clearPaste').addEventListener('click', function () {
      pasteInput.value = '';
      compilation.draftText = '';
      saveState();
      pasteInput.focus();
      toast('Paste area cleared.', 'info');
    });
  }

  function reviewField(label, value, wide, extra) {
    return '<div class="review-field' + (wide ? ' wide' : '') + '"><span class="k">' + label + '</span>' +
      '<span class="v">' + (value || '—') + '</span>' + (extra || '') + '</div>';
  }

  function renderReview() {
    const container = $('#reviewContainer');
    if (!container) return;
    if (!ui.draft) { container.innerHTML = ''; return; }
    const draft = ui.draft;
    const errors = ui.validationErrors || [];

    let html = '<div class="card"><div class="card-head"><div><h2>2. Review extracted information</h2>' +
      '<p>Check every value before adding it to the compilation.</p></div>' +
      '<span class="chip ' + (draft.warnings.length ? 'chip-amber' : 'chip-teal') + '">' +
      (draft.warnings.length ? draft.warnings.length + ' check(s)' : 'Looks complete') + '</span></div><div class="card-body"><div class="stack">';

    if (errors.length) {
      html += notice('error', 'This report cannot be added yet', 'Resolve the following issues:', errors.map(escapeText));
    }
    if (ui.reviewMode === 'view') {
      html += '<div class="review-grid">' +
        reviewField('Executive', escapeText(draft.executiveName || 'Not found')) +
        reviewField('Position / office', escapeText(draft.position || 'Not found')) +
        reviewField('Target status', statusBadge(draft.status)) +
        reviewField('Chapter', escapeText(draft.chapter || 'Not found')) +
        reviewField('Reporting date', dateParts(draft.date) ? formatDate(draft.date, state.settings.dateFormat) : 'Not found') +
        reviewField('New followers', '<span class="mono">' + (typeof draft.followers === 'number' ? draft.followers : '—') + '</span>', false,
          draft.followersNote ? '<div class="review-note">Note: ' + escapeText(draft.followersNote) + '</div>' : '') +
        reviewField('Outreach methods', draft.methods.length ? draft.methods.map(escapeText).join('<br>') : 'Not found') +
        reviewField('Challenges', draft.challenges.map(escapeText).join('<br>')) +
        reviewField('Remarks', draft.remarks.map(escapeText).join('<br>')) +
        '</div>';

      if (draft.warnings.length) {
        html += notice('warn', 'Manual review advised', 'The extraction flagged these points:', draft.warnings.map(escapeText));
      }
      if (ui.showRaw) {
        html += '<div><div class="row" style="margin-bottom:8px"><span class="eyebrow">Original pasted text</span>' +
          '<span class="spacer"></span><button class="btn btn-ghost btn-sm" id="hideRaw" type="button">Hide original</button></div>' +
          '<pre class="raw-text">' + escapeText(draft.rawText) + '</pre></div>';
      }
      html += '<div class="row"><button class="btn" id="showRaw" type="button"><i data-lucide="eye"></i>' +
        (ui.showRaw ? 'Hide original text' : 'View original text') + '</button>' +
        '<span class="spacer"></span>' +
        '<button class="btn" id="cancelReview" type="button">Cancel</button>' +
        '<button class="btn" id="editReview" type="button"><i data-lucide="pencil"></i>Edit information</button>' +
        '<button class="btn btn-teal" id="confirmReview" type="button"><i data-lucide="check-circle-2"></i>Confirm and add report</button></div>';
    } else {
      html += '<div class="form-grid">' +
        '<label class="field">Executive name<input type="text" id="editName" value="' + escapeText(draft.executiveName) + '"></label>' +
        '<label class="field">Position / office<input type="text" id="editPosition" value="' + escapeText(draft.position) + '"></label>' +
        '<label class="field">Chapter<input type="text" id="editChapter" value="' + escapeText(draft.chapter) + '"></label>' +
        '<label class="field">Reporting date<input type="date" id="editDate" value="' + escapeText(draft.date) + '"></label>' +
        '<label class="field">New followers<input type="number" min="0" step="1" id="editFollowers" value="' +
        (typeof draft.followers === 'number' ? draft.followers : '') + '"></label>' +
        '<label class="field">Target status<select id="editStatus">' +
        Object.keys(STATUS_LABELS).filter(function (key) { return key !== 'unknown'; }).map(function (key) {
          return '<option value="' + key + '"' + (draft.status === key ? ' selected' : '') + '>' + STATUS_LABELS[key] + '</option>';
        }).join('') + '</select></label>' +
        '<label class="field full">Follower explanation / note<input type="text" id="editNote" value="' + escapeText(draft.followersNote) + '" placeholder="e.g. Still adding; waiting for approval"></label>' +
        '<label class="field full">Outreach methods <span class="hint">One per line</span><textarea id="editMethods" style="min-height:80px">' + escapeText(draft.methods.join('\n')) + '</textarea></label>' +
        '<label class="field">Challenges <span class="hint">One per line; use Nil if none</span><textarea id="editChallenges" style="min-height:70px">' + escapeText(draft.challenges.join('\n')) + '</textarea></label>' +
        '<label class="field">Remarks <span class="hint">One per line; use Nil if none</span><textarea id="editRemarks" style="min-height:70px">' + escapeText(draft.remarks.join('\n')) + '</textarea></label>' +
        '</div>';
      if (draft.warnings.length) html += notice('warn', 'Extraction notes', 'Check these values while editing:', draft.warnings.map(escapeText));
      html += '<div class="row" style="margin-top:16px"><button class="btn" id="cancelReview" type="button">Cancel</button>' +
        '<span class="spacer"></span>' +
        '<button class="btn" id="saveReview" type="button"><i data-lucide="save"></i>Save information</button>' +
        '<button class="btn btn-teal" id="confirmReview" type="button"><i data-lucide="check-circle-2"></i>Confirm and add report</button></div>';
    }
    html += '</div></div></div>';
    container.innerHTML = html;
    paintIcons(container);

    const showRawButton = $('#showRaw', container);
    if (showRawButton) showRawButton.addEventListener('click', function () { ui.showRaw = !ui.showRaw; renderReview(); });
    const hideRawButton = $('#hideRaw', container);
    if (hideRawButton) hideRawButton.addEventListener('click', function () { ui.showRaw = false; renderReview(); });
    $('#cancelReview', container).addEventListener('click', function () {
      ui.draft = null;
      ui.validationErrors = [];
      ui.reviewMode = 'view';
      renderReview();
      toast('Extraction discarded.', 'info');
    });
    const editButton = $('#editReview', container);
    if (editButton) editButton.addEventListener('click', function () { collectReviewForm(); ui.reviewMode = 'edit'; renderReview(); });
    const saveButton = $('#saveReview', container);
    if (saveButton) saveButton.addEventListener('click', function () {
      collectReviewForm();
      ui.validationErrors = [];
      ui.reviewMode = 'view';
      renderReview();
      toast('Extracted information updated.', 'success');
    });
    $('#confirmReview', container).addEventListener('click', function () {
      if (ui.reviewMode === 'edit') collectReviewForm();
      addDraftReport();
    });
  }

  function collectReviewForm() {
    if (!ui.draft || ui.reviewMode !== 'edit') return;
    const draft = ui.draft;
    const value = function (id) { const node = $('#' + id); return node ? node.value : ''; };
    const lines = function (id) {
      return String(value(id) || '').split('\n').map(cleanItem).filter(Boolean);
    };
    const followersValue = value('editFollowers');
    draft.executiveName = cleanSpaces(value('editName'));
    draft.position = cleanSpaces(value('editPosition'));
    draft.chapter = cleanSpaces(value('editChapter'));
    draft.chapterKey = chapterKey(draft.chapter);
    draft.date = parseDate(value('editDate')) || '';
    draft.dateRaw = value('editDate');
    draft.followers = followersValue === '' || followersValue === null ? null : Number(followersValue);
    if (!Number.isFinite(draft.followers)) draft.followers = null;
    draft.followersNote = humanizeNote(value('editNote'));
    draft.status = STATUS_LABELS[value('editStatus')] ? value('editStatus') : 'unknown';
    draft.methods = dedupe(lines('editMethods'));
    draft.challenges = lines('editChallenges');
    if (!draft.challenges.length) draft.challenges = ['Nil'];
    draft.remarks = lines('editRemarks');
    if (!draft.remarks.length) draft.remarks = ['Nil'];
    draft.warnings = [];
  }

  function renderCompileReportsList() {
    const container = $('#compileReportsList');
    if (!container) return;
    const compilation = activeCompilation();
    const reports = compilation ? compilation.reports : [];
    if (!reports.length) {
      container.innerHTML = '<div class="empty-state" style="padding:28px 12px"><div class="empty-icon"><i data-lucide="inbox"></i></div>' +
        '<h3>No reports added yet</h3><p>Extract a report above and confirm it to see it listed here.</p></div>';
      paintIcons(container);
      return;
    }
    container.innerHTML = '<div class="mini-report-list">' + reports.map(function (report) {
      const initials = String(report.executiveName || '?').trim().split(/\s+/).slice(0, 2).map(function (part) { return part.charAt(0).toUpperCase(); }).join('');
      return '<div class="mini-report"><div class="avatar">' + escapeText(initials) + '</div>' +
        '<div class="who"><strong>' + escapeText(report.executiveName || 'Unnamed executive') + '</strong>' +
        '<span>' + formatDate(report.date, state.settings.dateFormat) + ' &middot; ' +
        (typeof report.followers === 'number' ? report.followers : '—') + ' followers</span></div>' +
        '<span class="spacer"></span>' + statusBadge(report.status) +
        '<button class="icon-button" data-edit-report="' + report.id + '" type="button" aria-label="Edit report"><i data-lucide="pencil"></i></button>' +
        '<button class="icon-button danger" data-remove-report="' + report.id + '" type="button" aria-label="Remove report"><i data-lucide="trash-2"></i></button>' +
        '</div>';
    }).join('') + '</div>';

    $$('[data-edit-report]', container).forEach(function (button) {
      button.addEventListener('click', function () { openEditReport(button.dataset.editReport); });
    });
    $$('[data-remove-report]', container).forEach(function (button) {
      button.addEventListener('click', function () { removeReport(button.dataset.removeReport); });
    });
    paintIcons(container);
  }

  /* ------------------------------------------------------------------ *
   * 14. Submitted reports view
   * ------------------------------------------------------------------ */

  function renderReports() {
    const root = $('#viewRoot');
    const reports = allReportEntries().map(function (entry) { return entry.report; });
    const chapters = dedupe(reports.map(function (report) { return report.chapter; }));

    root.innerHTML = '<div class="page-head"><div><h2>Submitted reports</h2>' +
      '<p>Every executive report across your saved compilations. Search, filter, review and correct them here.</p></div>' +
      '<div class="page-actions"><button class="btn btn-primary" id="reportsNew" type="button"><i data-lucide="plus"></i>Add reports</button></div></div>' +
      '<div class="card"><div class="card-head"><div><h2>Report register</h2><p id="reportsCount"></p></div></div>' +
      '<div class="card-body"><div class="form-grid" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:14px">' +
      '<label class="field">Search<input type="text" id="filterSearch" placeholder="Name, chapter, note..." value="' + escapeText(ui.filters.search) + '"></label>' +
      '<label class="field">Date<select id="filterDate"><option value="">All dates</option>' +
      dedupe(state.compilations.reduce(function (acc, item) { return acc.concat(item.reports.map(function (report) { return report.date; })); }, []))
        .map(function (date) { return '<option value="' + escapeText(date) + '"' + (ui.filters.date === date ? ' selected' : '') + '>' + formatDate(date, state.settings.dateFormat) + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field">Chapter<select id="filterChapter"><option value="">All chapters</option>' +
      chapters.map(function (chapter) { return '<option value="' + escapeText(chapter) + '"' + (ui.filters.chapter === chapter ? ' selected' : '') + '>' + escapeText(chapter) + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field">Target status<select id="filterStatus"><option value="">All statuses</option>' +
      Object.keys(STATUS_LABELS).map(function (key) { return '<option value="' + key + '"' + (ui.filters.status === key ? ' selected' : '') + '>' + STATUS_LABELS[key] + '</option>'; }).join('') +
      '</select></label></div>' +
      '<div class="table-wrap"><table><thead><tr><th>Executive</th><th>Chapter</th><th>Date</th><th>Followers</th><th>Target status</th><th>Submission</th><th style="text-align:right">Actions</th></tr></thead>' +
      '<tbody id="reportsTableBody"></tbody></table></div></div></div>';

    paintIcons(root);
    $('#reportsNew').addEventListener('click', function () { startNewCompilation(false); });
    $('#filterSearch').addEventListener('input', function (event) { ui.filters.search = event.target.value; paintReportsTable(); });
    $('#filterDate').addEventListener('change', function (event) { ui.filters.date = event.target.value; paintReportsTable(); });
    $('#filterChapter').addEventListener('change', function (event) { ui.filters.chapter = event.target.value; paintReportsTable(); });
    $('#filterStatus').addEventListener('change', function (event) { ui.filters.status = event.target.value; paintReportsTable(); });
    paintReportsTable();
  }

  function paintReportsTable() {
    const body = $('#reportsTableBody');
    if (!body) return;
    const entries = allReportEntries();
    const search = normName(ui.filters.search);
    const filtered = entries.filter(function (entry) {
      const report = entry.report;
      if (ui.filters.date && report.date !== ui.filters.date) return false;
      if (ui.filters.chapter && report.chapter !== ui.filters.chapter) return false;
      if (ui.filters.status && report.status !== ui.filters.status) return false;
      if (!search) return true;
      const haystack = normName([report.executiveName, report.position, report.chapter, report.followersNote,
        (report.methods || []).join(' '), (report.challenges || []).join(' '), (report.remarks || []).join(' ')].join(' '));
      return haystack.indexOf(search) !== -1;
    });

    const count = $('#reportsCount');
    if (count) count.textContent = filtered.length + ' of ' + entries.length + ' report(s) shown across all sessions';

    if (!filtered.length) {
      body.innerHTML = '<tr><td colspan="7">' +
        emptyState('search', entries.length ? 'No reports match your filters' : 'No reports submitted yet',
          entries.length ? 'Try a different search term or clear the filters.' : 'Add reports from the New Compilation workspace.', '') +
        '</td></tr>';
      paintIcons(body);
      return;
    }

    body.innerHTML = filtered.map(function (entry) {
      const report = entry.report;
      const needsReview = typeof report.followers !== 'number' || report.status === 'unknown' || !report.executiveName;
      return '<tr><td><div class="cell-title">' + escapeText(report.executiveName || 'Unnamed executive') + '</div>' +
        '<div class="cell-sub">' + escapeText(report.position || 'Position not recorded') + ' &middot; ' +
        escapeText(entry.compilation.chapter || 'Unnamed chapter') + '</div></td>' +
        '<td>' + escapeText(report.chapter) + '</td>' +
        '<td>' + formatDate(report.date, state.settings.dateFormat) + '</td>' +
        '<td class="mono">' + (typeof report.followers === 'number' ? report.followers : '—') + '</td>' +
        '<td>' + statusBadge(report.status) + '</td>' +
        '<td><span class="badge ' + (needsReview ? 'badge-review' : 'badge-complete') + '">' + (needsReview ? 'Needs review' : 'Complete') + '</span></td>' +
        '<td><div class="row-actions">' +
        '<button class="icon-button" data-view-report="' + report.id + '" type="button" aria-label="View report"><i data-lucide="eye"></i></button>' +
        '<button class="icon-button" data-edit-report="' + report.id + '" type="button" aria-label="Edit report"><i data-lucide="pencil"></i></button>' +
        '<button class="icon-button danger" data-remove-report="' + report.id + '" type="button" aria-label="Remove report"><i data-lucide="trash-2"></i></button>' +
        '</div></td></tr>';
    }).join('');
    paintIcons(body);

    $$('[data-view-report]', body).forEach(function (button) {
      button.addEventListener('click', function () { openViewReport(button.dataset.viewReport); });
    });
    $$('[data-edit-report]', body).forEach(function (button) {
      button.addEventListener('click', function () { openEditReport(button.dataset.editReport); });
    });
    $$('[data-remove-report]', body).forEach(function (button) {
      button.addEventListener('click', function () { removeReport(button.dataset.removeReport); });
    });
  }

  function allReportEntries() {
    const entries = [];
    state.compilations.forEach(function (compilation) {
      compilation.reports.forEach(function (report) { entries.push({ report: report, compilation: compilation }); });
    });
    return entries;
  }

  function findReportEntry(id) {
    return allReportEntries().find(function (entry) { return entry.report.id === id; }) || null;
  }

  function findReport(id) {
    const entry = findReportEntry(id);
    return entry ? entry.report : null;
  }

  function openViewReport(id) {
    const report = findReport(id);
    if (!report) return;
    const body = el('div', { class: 'stack' });
    const fields = [
      ['Executive', report.executiveName || '—'],
      ['Position / office', report.position || '—'],
      ['Chapter', report.chapter || '—'],
      ['Reporting date', formatDate(report.date, state.settings.dateFormat)],
      ['New followers', typeof report.followers === 'number' ? String(report.followers) : '—'],
      ['Follower explanation', report.followersNote || '—'],
      ['Target status', STATUS_LABELS[report.status]],
      ['Daily target', report.target ? String(report.target) : '—'],
      ['Outreach methods', (report.methods || []).join(', ') || '—'],
      ['Challenges', (report.challenges || []).join(', ') || '—'],
      ['Remarks', (report.remarks || []).join(', ') || '—']
    ];
    fields.forEach(function (field) {
      body.append(el('div', { class: 'review-field' }, [
        el('span', { class: 'k', text: field[0] }),
        el('span', { class: 'v', text: field[1] })
      ]));
    });
    if (report.warnings && report.warnings.length) {
      body.append(el('div', { class: 'notice notice-warn' }, [
        el('i', { dataset: { lucide: 'alert-triangle' } }),
        el('div', {}, [el('strong', { text: 'Review notes' }), el('span', { text: report.warnings.join(' ') })])
      ]));
    }
    openModal({
      title: 'Submitted report — ' + (report.executiveName || 'Unnamed executive'),
      body: body,
      wide: true,
      footer: [
        el('button', { class: 'btn', type: 'button', onclick: closeModal, text: 'Close' }),
        el('button', {
          class: 'btn btn-primary', type: 'button', text: 'Edit report',
          onclick: function () { closeModal(); openEditReport(id); }
        })
      ]
    });
  }

  function reportFormBody(report) {
    const form = el('div', { class: 'form-grid' });
    function field(label, control, full) {
      const wrapper = el('label', { class: 'field' + (full ? ' full' : '') }, [document.createTextNode(label), control]);
      return wrapper;
    }
    const name = el('input', { type: 'text', value: report.executiveName || '' });
    const position = el('input', { type: 'text', value: report.position || '' });
    const chapter = el('input', { type: 'text', value: report.chapter || '' });
    const date = el('input', { type: 'date', value: report.date || '' });
    const followers = el('input', { type: 'number', min: '0', step: '1', value: typeof report.followers === 'number' ? String(report.followers) : '' });
    const status = el('select');
    Object.keys(STATUS_LABELS).filter(function (key) { return key !== 'unknown'; }).forEach(function (key) {
      status.append(el('option', { value: key, text: STATUS_LABELS[key], selected: report.status === key }));
    });
    const note = el('input', { type: 'text', value: report.followersNote || '' });
    const methods = el('textarea', { rows: '3' });
    methods.value = (report.methods || []).join('\n');
    const challenges = el('textarea', { rows: '3' });
    challenges.value = (report.challenges || []).join('\n');
    const remarks = el('textarea', { rows: '3' });
    remarks.value = (report.remarks || []).join('\n');

    form.append(
      field('Executive name', name),
      field('Position / office', position),
      field('Chapter', chapter),
      field('Reporting date', date),
      field('New followers', followers),
      field('Target status', status),
      field('Follower explanation', note, true),
      field('Outreach methods (one per line)', methods, true),
      field('Challenges (one per line)', challenges),
      field('Remarks (one per line)', remarks)
    );
    return { form: form, inputs: { name: name, position: position, chapter: chapter, date: date, followers: followers, status: status, note: note, methods: methods, challenges: challenges, remarks: remarks } };
  }

  function openEditReport(id) {
    const entry = findReportEntry(id);
    if (!entry) return;
    const report = entry.report;
    const compiled = reportFormBody(report);
    openModal({
      title: 'Edit submitted report',
      body: compiled.form,
      wide: true,
      footer: [
        el('button', { class: 'btn', type: 'button', onclick: closeModal, text: 'Cancel' }),
        el('button', {
          class: 'btn btn-primary', type: 'button', text: 'Save changes',
          onclick: function () {
            const input = compiled.inputs;
            const followers = input.followers.value === '' ? null : Number(input.followers.value);
            if (!cleanSpaces(input.name.value)) { toast('Executive name is required.', 'error'); input.name.focus(); return; }
            if (followers === null || !Number.isFinite(followers) || followers < 0) { toast('Enter a valid follower count.', 'error'); input.followers.focus(); return; }
            const parsedDate = parseDate(input.date.value);
            if (!parsedDate) { toast('Enter a valid reporting date.', 'error'); input.date.focus(); return; }
            report.executiveName = cleanSpaces(input.name.value);
            report.position = cleanSpaces(input.position.value);
            report.chapter = cleanSpaces(input.chapter.value);
            report.chapterKey = chapterKey(report.chapter);
            report.date = parsedDate;
            report.followers = followers;
            report.status = input.status.value;
            report.followersNote = humanizeNote(input.note.value);
            report.methods = dedupe(input.methods.value.split('\n').map(cleanItem).filter(Boolean));
            report.challenges = input.challenges.value.split('\n').map(cleanItem).filter(Boolean);
            if (!report.challenges.length) report.challenges = ['Nil'];
            report.remarks = input.remarks.value.split('\n').map(cleanItem).filter(Boolean);
            if (!report.remarks.length) report.remarks = ['Nil'];
            report.warnings = [];
            touch(entry.compilation);
            entry.compilation.reportText = '';
            saveState();
            closeModal();
            render();
            toast('Report updated. Statistics recalculated.', 'success');
          }
        })
      ]
    });
  }

  function removeReport(id) {
    const entry = findReportEntry(id);
    if (!entry) return;
    const report = entry.report;
    confirmDialog('Remove this report?',
      'The report for ' + (report.executiveName || 'this executive') + ' will be permanently removed and all statistics will be recalculated.',
      function () {
        const compilation = entry.compilation;
        compilation.reports = compilation.reports.filter(function (item) { return item.id !== id; });
        compilation.reportText = '';
        touch(compilation);
        saveState();
        render();
        toast('Report removed.', 'success');
      }, 'Remove report');
  }

  /* ------------------------------------------------------------------ *
   * 15. Chapter statistics view
   * ------------------------------------------------------------------ */

  function renderStatistics() {
    const root = $('#viewRoot');
    const compilation = activeCompilation();
    const stats = currentStats();
    let html = '<div class="page-head"><div><h2>Chapter statistics</h2>' +
      '<p>Calculated only from the reports added to the current compilation.</p></div>' +
      '<div class="page-actions"><button class="btn btn-primary" id="statsNew" type="button"><i data-lucide="plus"></i>Add reports</button></div></div>';

    if (!stats.total) {
      root.innerHTML = html + '<div class="card">' + emptyState('bar-chart-3', 'No statistics available',
        'Add at least one executive report to see follower totals, target outcomes and outreach methods.', '') + '</div>';
      paintIcons(root);
      $('#statsNew').addEventListener('click', function () { startNewCompilation(false); });
      return;
    }

    html += '<div class="stat-grid">' +
      statCard('Total new followers', stats.totalFollowers, 'trending-up', 'teal', 'Sum of confirmed counts') +
      statCard('Reports submitted', stats.total, 'files', '', 'Unique submissions') +
      statCard('Targets achieved', stats.achieved, 'user-check', 'green', 'Clear yes / achieved') +
      statCard('Targets in progress', stats.inProgress, 'clock-3', 'amber', 'Still ongoing') +
      statCard('Not achieved', stats.notAchieved, 'circle-x', 'red', 'Explicitly not achieved') +
      statCard('Achievement rate', stats.rate + '%', 'bar-chart-3', '', stats.achieved + ' of ' + stats.total + ' reports') +
      '</div>';

    if (stats.missingFollowers) {
      html += '<div style="margin-top:16px">' + notice('warn', 'Incomplete figures',
        stats.missingFollowers + ' ' + plural(stats.missingFollowers, 'report') +
        ' do not have a confirmed follower count. They are excluded from the follower total until corrected.') + '</div>';
    }
    if (stats.unspecified) {
      html += '<div style="margin-top:12px">' + notice('warn', 'Unspecified target status',
        stats.unspecified + ' ' + plural(stats.unspecified, 'report') + ' have no clear target status and are not counted as achieved.') + '</div>';
    }

    html += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin-top:20px">' +
      '<div class="card"><div class="card-head"><h2>Target outcomes</h2></div><div class="card-body">' +
      chartRow('Achieved', stats.achieved, stats.total, 'navy') +
      chartRow('In progress', stats.inProgress, stats.total, 'amber') +
      chartRow('Not achieved', stats.notAchieved, stats.total, 'red') +
      chartRow('Unspecified', stats.unspecified, stats.total, '') +
      '</div></div>' +
      '<div class="card"><div class="card-head"><div><h2>Outreach methods</h2>' +
      '<p>Number of reports mentioning each method</p></div></div><div class="card-body">' +
      (stats.methods.length ? stats.methods.map(function (method) {
        const count = compilation.reports.filter(function (report) {
          return (report.methods || []).some(function (item) { return normName(item) === normName(method); });
        }).length;
        return chartRow(method, count, stats.total, '');
      }).join('') : '<p class="muted small" style="margin:0">No outreach methods reported.</p>') +
      '</div></div></div>';

    root.innerHTML = html;
    paintIcons(root);
    $('#statsNew').addEventListener('click', function () { startNewCompilation(false); });
  }

  function chartRow(label, value, total, tone) {
    const width = total ? Math.max(0, Math.min(100, (value / total) * 100)) : 0;
    return '<div class="chart-row"><span class="chart-label">' + escapeText(label) + '</span>' +
      '<span class="chart-track"><span class="chart-fill ' + (tone || '') + '" style="width:' + width + '%;' + (value ? '' : 'min-width:0') + '"></span></span>' +
      '<span class="chart-value mono">' + value + '</span></div>';
  }

  /* ------------------------------------------------------------------ *
   * 16. Final consolidated report view
   * ------------------------------------------------------------------ */

  function renderFinal() {
    const root = $('#viewRoot');
    const compilation = activeCompilation();
    const stats = currentStats();
    if (!compilation || !stats.total) {
      root.innerHTML = '<div class="page-head"><div><h2>Consolidated report</h2>' +
        '<p>Generate one professional chapter report from the submitted executive reports.</p></div></div>' +
        '<div class="card">' + emptyState('file-text', 'Nothing to consolidate yet',
          'Add at least one executive report before generating the consolidated chapter report.',
          '<button class="btn btn-teal" id="finalNew" type="button"><i data-lucide="file-plus-2"></i>Go to New Compilation</button>') + '</div>';
      paintIcons(root);
      $('#finalNew').addEventListener('click', function () { startNewCompilation(false); });
      return;
    }

    const text = compilation.reportText || buildReportText(compilation, stats);
    if (!compilation.reportText) {
      compilation.reportText = text;
      saveState();
    }
    root.innerHTML = '<div class="page-head"><div><h2>Consolidated report</h2>' +
      '<p>Review and edit the report below before copying or exporting it.</p></div>' +
      '<div class="page-actions"><button class="btn" id="finalBack" type="button"><i data-lucide="arrow-right"></i>Back to workspace</button></div></div>' +
      '<div class="card"><div class="card-head"><div><h2>' + escapeText(compilation.chapter || 'Chapter') + '</h2>' +
      '<p>Reporting date: ' + formatDate(compilation.date, state.settings.dateFormat) + ' &middot; ' +
      stats.total + ' report' + (stats.total === 1 ? '' : 's') + ' compiled</p></div>' +
      '<span class="chip chip-teal">Editable draft</span></div><div class="card-body">' +
      '<div class="report-toolbar" style="margin-bottom:14px">' +
      '<button class="btn btn-teal" id="saveGenerated" type="button"><i data-lucide="save"></i>Save to generated reports</button>' +
      '<button class="btn btn-primary" id="copyReport" type="button"><i data-lucide="copy"></i>Copy as text</button>' +
      '<button class="btn btn-primary" id="downloadReport" type="button"><i data-lucide="download"></i>Download Word document</button>' +
      '<button class="btn" id="regenerateReport" type="button"><i data-lucide="rotate-ccw"></i>Regenerate from data</button>' +
      '</div>' +
      '<textarea class="report-editor" id="reportEditor" spellcheck="true" aria-label="Consolidated report text">' + escapeText(text) + '</textarea>' +
      '<div class="row" style="margin-top:12px"><span class="small muted">Edits are saved automatically in this browser.</span>' +
      '<span class="spacer"></span><button class="btn btn-sm" id="copyReportFooter" type="button"><i data-lucide="copy"></i>Copy text</button></div>' +
      '</div></div>';

    paintIcons(root);
    const editor = $('#reportEditor');
    editor.addEventListener('input', function () {
      compilation.reportText = editor.value;
      touch(compilation);
      saveState();
    });
    $('#finalBack').addEventListener('click', function () { setView('compile'); });
    $('#regenerateReport').addEventListener('click', function () {
      confirmDialog('Regenerate report?', 'This replaces your current edits with a freshly generated report from the compiled data.', function () {
        compilation.reportText = buildReportText(compilation, currentStats());
        saveState();
        renderFinal();
        toast('Report regenerated from the compiled data.', 'success');
      }, 'Regenerate');
    });
    $('#saveGenerated').addEventListener('click', function () { saveGeneratedReport(editor.value, compilation); });
    $('#copyReport').addEventListener('click', function () { copyReportText(editor.value); });
    $('#copyReportFooter').addEventListener('click', function () { copyReportText(editor.value); });
    $('#downloadReport').addEventListener('click', async function () {
      const button = this;
      button.disabled = true;
      toast('Preparing Word document…', 'info');
      try {
        const method = await exportDocx(editor.value, compilation);
        toast(method === 'library' ? 'Word document downloaded.' : 'Word document downloaded (built-in exporter).', 'success');
      } catch (error) {
        toast('Word export failed: ' + error.message, 'error');
      } finally {
        button.disabled = false;
      }
    });
  }

  async function copyReportText(text) {
    const copied = await copyToClipboard(text);
    toast(copied ? 'Report copied as plain text.' : 'Copy failed. Select the report text and copy manually.', copied ? 'success' : 'error');
  }

  function saveGeneratedReport(text, compilation) {
    const cleanText = String(text || '').trim();
    if (!cleanText) { toast('The report is empty; nothing was saved.', 'error'); return; }
    const existing = state.generated.find(function (item) {
      return item.chapterKey === compilation.chapterKey && item.date === compilation.date && item.text.trim() === cleanText;
    });
    if (existing) {
      existing.updatedAt = new Date().toISOString();
      toast('This report is already saved in Generated Reports.', 'info');
    } else {
      state.generated.unshift({
        id: uid('g'),
        chapter: compilation.chapter,
        chapterKey: compilation.chapterKey,
        date: compilation.date,
        compilationId: compilation.id,
        text: cleanText,
        stats: currentStats(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      toast('Report saved to Generated Reports.', 'success');
    }
    saveState();
  }

  /* ------------------------------------------------------------------ *
   * 17. Generated reports view
   * ------------------------------------------------------------------ */

  function renderGenerated() {
    const root = $('#viewRoot');
    const reports = state.generated;
    let html = '<div class="page-head"><div><h2>Generated reports</h2>' +
      '<p>Saved consolidated reports. Reopen, copy, export or remove them at any time.</p></div>' +
      '<div class="page-actions"><button class="btn" id="generatedOverview" type="button">Go to dashboard</button></div></div>';
    if (!reports.length) {
      html += '<div class="card">' + emptyState('file-text', 'No generated reports saved',
        'After generating a consolidated report, use "Save to generated reports" to keep a copy here.', '') + '</div>';
      root.innerHTML = html;
      paintIcons(root);
      $('#generatedOverview').addEventListener('click', function () { setView('dashboard'); });
      return;
    }
    html += '<div class="card"><div class="card-head"><div><h2>Saved documents</h2>' +
      '<p>' + reports.length + ' saved ' + plural(reports.length, 'report') + '</p></div></div><div class="card-body">' +
      '<div class="table-wrap"><table><thead><tr><th>Chapter / date</th><th>Saved</th><th>Summary</th><th style="text-align:right">Actions</th></tr></thead><tbody>' +
      reports.map(function (item) {
        const stats = item.stats || {};
        const summary = 'Chapter: ' + (item.chapter || '—') + '\nReporting Date: ' + formatDate(item.date, state.settings.dateFormat) +
          '\n\n1. TOTAL REPORTS SUBMITTED\n\n' + (stats.total || 0) +
          '\n\n2. TOTAL NEW FOLLOWERS\n\n' + (stats.totalFollowers || 0);
        return '<tr><td><div class="cell-title">' + escapeText(item.chapter || '—') + '</div>' +
          '<div class="cell-sub">' + formatDate(item.date, state.settings.dateFormat) + '</div></td>' +
          '<td>' + new Date(item.updatedAt || item.createdAt).toLocaleString() + '</td>' +
          '<td><div class="cell-sub" style="white-space:pre-line;max-width:260px">' + escapeText(summary) + '</div></td>' +
          '<td><div class="row-actions">' +
          '<button class="icon-button" data-view-generated="' + item.id + '" type="button" aria-label="View report"><i data-lucide="eye"></i></button>' +
          '<button class="icon-button" data-copy-generated="' + item.id + '" type="button" aria-label="Copy report text"><i data-lucide="copy"></i></button>' +
          '<button class="icon-button" data-download-generated="' + item.id + '" type="button" aria-label="Download Word document"><i data-lucide="download"></i></button>' +
          '<button class="icon-button danger" data-delete-generated="' + item.id + '" type="button" aria-label="Delete report"><i data-lucide="trash-2"></i></button>' +
          '</div></td></tr>';
      }).join('') + '</tbody></table></div></div></div>';
    root.innerHTML = html;
    paintIcons(root);
    $('#generatedOverview').addEventListener('click', function () { setView('dashboard'); });

    $$('[data-view-generated]', root).forEach(function (button) {
      button.addEventListener('click', function () { viewGenerated(button.dataset.viewGenerated); });
    });
    $$('[data-copy-generated]', root).forEach(function (button) {
      button.addEventListener('click', function () {
        const item = findGenerated(button.dataset.copyGenerated);
        if (item) copyReportText(item.text);
      });
    });
    $$('[data-download-generated]', root).forEach(function (button) {
      button.addEventListener('click', async function () {
        const item = findGenerated(button.dataset.downloadGenerated);
        if (!item) return;
        try {
          const method = await exportDocx(item.text, item);
          toast(method === 'library' ? 'Word document downloaded.' : 'Word document downloaded (built-in exporter).', 'success');
        } catch (error) {
          toast('Word export failed: ' + error.message, 'error');
        }
      });
    });
    $$('[data-delete-generated]', root).forEach(function (button) {
      button.addEventListener('click', function () {
        const item = findGenerated(button.dataset.deleteGenerated);
        if (!item) return;
        confirmDialog('Delete generated report?',
          'The saved report for ' + (item.chapter || 'this chapter') + ' on ' + formatDate(item.date, state.settings.dateFormat) + ' will be permanently deleted.',
          function () {
            state.generated = state.generated.filter(function (entry) { return entry.id !== item.id; });
            saveState();
            render();
            toast('Generated report deleted.', 'success');
          }, 'Delete report');
      });
    });
  }

  function findGenerated(id) {
    return state.generated.find(function (item) { return item.id === id; }) || null;
  }

  function viewGenerated(id) {
    const item = findGenerated(id);
    if (!item) return;
    const pre = el('pre', { class: 'raw-text', text: item.text });
    pre.style.maxHeight = '55vh';
    pre.style.color = '#dce7f5';
    openModal({
      title: 'Generated report — ' + (item.chapter || 'Chapter'),
      body: pre,
      wide: true,
      footer: [
        el('button', { class: 'btn', type: 'button', onclick: closeModal, text: 'Close' }),
        el('button', {
          class: 'btn', type: 'button', text: 'Reopen in editor',
          onclick: function () {
            const compilation = state.compilations.find(function (candidate) { return candidate.id === item.compilationId; });
            if (!compilation) { toast('The original compilation is no longer available.', 'error'); return; }
            state.activeId = compilation.id;
            compilation.reportText = item.text;
            saveState();
            closeModal();
            setView('final');
            toast('Saved report reopened in the editor.', 'success');
          }
        }),
        el('button', { class: 'btn', type: 'button', text: 'Copy text', onclick: function () { copyReportText(item.text); } }),
        el('button', {
          class: 'btn btn-primary', type: 'button', text: 'Download Word',
          onclick: async function () {
            try {
              const method = await exportDocx(item.text, item);
              toast(method === 'library' ? 'Word document downloaded.' : 'Word document downloaded (built-in exporter).', 'success');
            } catch (error) {
              toast('Word export failed: ' + error.message, 'error');
            }
          }
        })
      ]
    });
  }

  /* ------------------------------------------------------------------ *
   * 18. Settings view
   * ------------------------------------------------------------------ */

  function renderSettings() {
    const root = $('#viewRoot');
    root.innerHTML = '<div class="page-head"><div><h2>Settings</h2>' +
      '<p>Preferences for report formatting and local data management.</p></div></div>' +
      '<div class="card" style="max-width:720px"><div class="card-head"><h2>Report preferences</h2></div>' +
      '<div class="card-body"><div class="form-grid">' +
      '<label class="field full">Organization name<input type="text" id="settingOrg" value="' + escapeText(state.settings.orgName) + '"></label>' +
      '<label class="field">Default chapter<input type="text" id="settingChapter" list="settingChapterOptions" value="' + escapeText(state.settings.defaultChapter) + '" placeholder="e.g. FUT Minna Chapter">' +
      '<datalist id="settingChapterOptions">' + dedupe(state.compilations.map(function (item) { return item.chapter; }))
        .map(function (chapter) { return chapter ? '<option value="' + escapeText(chapter) + '"></option>' : ''; }).join('') + '</datalist></label>' +
      '<label class="field">Preferred date format<select id="settingDateFormat">' +
      '<option value="long"' + (state.settings.dateFormat === 'long' ? ' selected' : '') + '>14 December 2026</option>' +
      '<option value="numeric"' + (state.settings.dateFormat === 'numeric' ? ' selected' : '') + '>14/12/2026</option>' +
      '<option value="us"' + (state.settings.dateFormat === 'us' ? ' selected' : '') + '>12/14/2026</option>' +
      '<option value="iso"' + (state.settings.dateFormat === 'iso' ? ' selected' : '') + '>2026-12-14</option>' +
      '</select></label></div>' +
      '<div class="row" style="margin-top:16px"><button class="btn btn-primary" id="saveSettings" type="button"><i data-lucide="save"></i>Save preferences</button></div>' +
      '</div></div>' +
      '<div class="card" style="max-width:720px;margin-top:18px;border-color:#ecc7c2"><div class="card-head"><h2 style="color:var(--danger)">Clear saved data</h2></div>' +
      '<div class="card-body"><p class="muted small" style="margin-top:0">Permanently remove all compilations, submitted reports and generated reports from this browser. Preferences are kept.</p>' +
      '<label class="field">Type <strong>CLEAR</strong> to confirm<input type="text" id="clearConfirm" placeholder="CLEAR" autocomplete="off"></label>' +
      '<div class="row" style="margin-top:14px"><button class="btn btn-danger" id="clearData" type="button" disabled><i data-lucide="trash-2"></i>Clear all saved data</button></div>' +
      '</div></div>';
    paintIcons(root);

    $('#saveSettings').addEventListener('click', function () {
      const org = cleanSpaces($('#settingOrg').value);
      if (!org) { toast('Organization name cannot be empty.', 'error'); return; }
      state.settings.orgName = org;
      state.settings.defaultChapter = cleanSpaces($('#settingChapter').value);
      state.settings.dateFormat = $('#settingDateFormat').value;
      saveState();
      render();
      toast('Preferences saved.', 'success');
    });
    const clearInput = $('#clearConfirm');
    const clearButton = $('#clearData');
    clearInput.addEventListener('input', function () {
      clearButton.disabled = clearInput.value.trim().toUpperCase() !== 'CLEAR';
    });
    clearButton.addEventListener('click', function () {
      if (clearInput.value.trim().toUpperCase() !== 'CLEAR') return;
      confirmDialog('Final confirmation', 'All compilations, submitted reports and generated reports will be permanently deleted from this browser.', function () {
        state.compilations = [];
        state.generated = [];
        state.activeId = null;
        ui.draft = null;
        ui.generatedText = null;
        saveState();
        setView('dashboard');
        toast('All saved report data was cleared.', 'success');
      }, 'Delete everything');
    });
  }

  /* ------------------------------------------------------------------ *
   * 19. Global events and startup
   * ------------------------------------------------------------------ */

  function bindGlobalEvents() {
    $$('.nav-item').forEach(function (button) {
      button.addEventListener('click', function () { setView(button.dataset.view); });
    });
    $('#topNewButton').addEventListener('click', function () { startNewCompilation(false); });
    $('#menuButton').addEventListener('click', function () {
      const sidebar = $('#sidebar');
      const open = sidebar.classList.toggle('open');
      $('#sidebarOverlay').hidden = !open;
    });
    $('#sidebarOverlay').addEventListener('click', closeSidebar);
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if ($('#modalRoot').children.length) closeModal();
      else closeSidebar();
    });
  }

  bindGlobalEvents();

  if (!storageAvailable) {
    showStorageBanner('Local storage is unavailable. Reports will be lost when this tab is closed unless you copy or download them.');
  }

  /* Small, read-only diagnostics hook used by the browser test suite. */
  window.BCHApp = {
    extractReport: extractReport,
    computeStats: computeStats,
    buildReportText: buildReportText,
    parseDate: parseDate,
    chapterKey: chapterKey,
    formatDate: formatDate,
    setView: setView,
    startNewCompilation: startNewCompilation,
    activeCompilation: activeCompilation,
    get state() { return state; },
    get ui() { return ui; }
  };

  setView('dashboard');
})();
