import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { Plugin } from './deck-plugin.mjs';

function findAgyBin() {
  if (process.env.AGY_BIN) return process.env.AGY_BIN;
  if (process.platform !== 'win32') {
    const candidates = [
      '/usr/bin/agy',
      '/usr/local/bin/agy',
      '/opt/homebrew/bin/agy',
      path.join(os.homedir(), '.local', 'bin', 'agy'),
    ];
    for (const p of candidates) if (fs.existsSync(p)) return p;
  }
  return 'agy';
}

const AGY_BIN = findAgyBin();

const DEFAULT_SETTINGS = {
  style: 'bars',          // 'bars' | 'ring'
  layout: 'auto',         // 'auto' | 'square' | 'wide'
  showGemini: true,
  show3p: false,
  show5h: true,
  showWeekly: true,
  refreshSeconds: 120,
  pressAction: 'refresh', // 'refresh' | 'cycle-models' | 'cycle-style'
};

const GEMINI_COLOR = '#8ab4f8';
const THIRD_COLOR = '#d2a8ff';

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function usedPercentFromBucket(bucket) {
  if (!bucket || typeof bucket.remaining_fraction !== 'number') return null;
  return clamp(Math.round((1 - bucket.remaining_fraction) * 100), 0, 100);
}

function colorForUsed(pct) {
  if (pct === null) return '#7f8c8d';
  if (pct >= 85) return '#ff5252';
  if (pct >= 60) return '#ffb74d';
  return '#2ecc71';
}

function formatReset(resetTime) {
  if (!resetTime) return '—';
  const ms = Date.parse(resetTime);
  if (!Number.isFinite(ms) || ms < 946684800000) return 'Pronto';
  const diffMin = Math.max(0, Math.round((ms - Date.now()) / 60000));
  if (diffMin === 0) return 'Agora';
  const days = Math.floor(diffMin / 1440);
  const hours = Math.floor((diffMin % 1440) / 60);
  const mins = diffMin % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return mins > 0 ? `${hours}h${String(mins).padStart(2, '0')}` : `${hours}h`;
  return `${mins}m`;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function svgToDataUri(svg) {
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function isWideLayout(b, settings) {
  if (settings.layout === 'wide') return true;
  if (settings.layout === 'square') return false;
  return b.key === '3_2';
}

function mergeSettings(raw) {
  const s = raw || {};
  // Compatibilidade com configurações antigas baseadas em `mode`
  if (typeof s.mode === 'string' && !('showGemini' in s) && !('show3p' in s)) {
    const legacy = {
      'gemini-both':   { style: 'bars', showGemini: true,  show3p: false, show5h: true,  showWeekly: true  },
      '3p-both':       { style: 'bars', showGemini: false, show3p: true,  show5h: true,  showWeekly: true  },
      'all-5h':        { style: 'bars', showGemini: true,  show3p: true,  show5h: true,  showWeekly: false },
      'all-both':      { style: 'bars', showGemini: true,  show3p: true,  show5h: true,  showWeekly: true  },
      'gemini-5h':     { style: 'ring', showGemini: true,  show3p: false, show5h: true,  showWeekly: false },
      'gemini-weekly': { style: 'ring', showGemini: true,  show3p: false, show5h: false, showWeekly: true  },
      '3p-5h':         { style: 'ring', showGemini: false, show3p: true,  show5h: true,  showWeekly: false },
      '3p-weekly':     { style: 'ring', showGemini: false, show3p: true,  show5h: false, showWeekly: true  },
    }[s.mode];
    if (legacy) return mergeSettings({ ...s, ...legacy, mode: undefined });
  }
  const refresh = Number(s.refreshSeconds);
  let showGemini = s.showGemini !== false;
  let show3p = s.show3p === true;
  if (!showGemini && !show3p) showGemini = true;
  let show5h = s.show5h !== false;
  let showWeekly = s.showWeekly !== false;
  if (!show5h && !showWeekly) show5h = true;
  const pressAction = s.pressAction === 'cycle-models' || s.pressAction === 'cycle-style'
    ? s.pressAction
    : s.pressAction === 'cycle' ? 'cycle-models' : 'refresh';
  const layout = s.layout === 'wide' || s.layout === 'square' ? s.layout : 'auto';
  return {
    style: s.style === 'ring' ? 'ring' : 'bars',
    layout,
    showGemini,
    show3p,
    show5h,
    showWeekly,
    refreshSeconds: Number.isFinite(refresh) && refresh >= 30 ? Math.round(refresh) : DEFAULT_SETTINGS.refreshSeconds,
    pressAction,
  };
}

function selectedItems(settings, bucketMap) {
  const models = [];
  if (settings.showGemini) models.push({ id: 'gemini', name: 'GEMINI', short: 'GEM', color: GEMINI_COLOR });
  if (settings.show3p) models.push({ id: '3p', name: 'CLAUDE / GPT', short: '3P', color: THIRD_COLOR });
  const periods = [];
  if (settings.show5h) periods.push({ id: '5h', label: '5H', short: '5H' });
  if (settings.showWeekly) periods.push({ id: 'weekly', label: 'SEMANAL', short: 'SEM' });

  const items = [];
  for (const m of models) {
    for (const p of periods) {
      const bucket = bucketMap.get(`${m.id}-${p.id}`);
      items.push({
        model: m.id,
        modelName: m.name,
        modelShort: m.short,
        color: m.color,
        period: p.id,
        periodLabel: p.label,
        periodShort: p.short,
        pct: usedPercentFromBucket(bucket),
        reset: formatReset(bucket?.reset_time),
      });
    }
  }
  return { models, periods, items };
}

function headerFor(models, periods) {
  if (models.length === 1 && periods.length === 1) return { text: `${models[0].name} ${periods[0].short}`, color: models[0].color };
  if (models.length === 1) return { text: models[0].name, color: models[0].color };
  if (periods.length === 1) return { text: `USADO (${periods[0].label})`, color: GEMINI_COLOR };
  return { text: 'ANTIGRAVITY', color: GEMINI_COLOR };
}

function renderStatusSvg(title, subtitle, accent = GEMINI_COLOR, wide = false) {
  if (wide) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="458" height="196" viewBox="0 0 458 196">
  <rect width="458" height="196" fill="#12141c"/>
  <text x="229" y="88" text-anchor="middle" fill="${accent}" font-family="sans-serif" font-size="24" font-weight="bold">${escapeXml(title)}</text>
  <text x="229" y="124" text-anchor="middle" fill="#a0a8b8" font-family="sans-serif" font-size="18">${escapeXml(subtitle)}</text>
</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="196" height="196" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="#12141c"/>
  <text x="72" y="64" text-anchor="middle" fill="${accent}" font-family="sans-serif" font-size="16" font-weight="bold">${escapeXml(title)}</text>
  <text x="72" y="90" text-anchor="middle" fill="#a0a8b8" font-family="sans-serif" font-size="13">${escapeXml(subtitle)}</text>
</svg>`;
}

// ---------- Estilo: BARRAS ----------
function renderBarsSvg(models, periods, items, wide) {
  const head = headerFor(models, periods);

  // 1 item: barra grande em destaque
  if (items.length === 1) {
    const r = items[0];
    const pctText = r.pct === null ? '--' : `${r.pct}%`;
    const barColor = colorForUsed(r.pct);
    if (wide) {
      const bw = r.pct === null ? 0 : Math.round((r.pct / 100) * 410);
      return `<svg xmlns="http://www.w3.org/2000/svg" width="458" height="196" viewBox="0 0 458 196">
  <rect width="458" height="196" fill="#12141c"/>
  <text x="24" y="46" fill="${head.color}" font-family="sans-serif" font-size="20" font-weight="bold" letter-spacing="0.8">${escapeXml(head.text)}</text>
  <text x="434" y="50" text-anchor="end" fill="${barColor}" font-family="sans-serif" font-size="34" font-weight="bold">${escapeXml(pctText)}</text>
  <rect x="24" y="90" width="410" height="22" rx="11" fill="#262b38"/>
  <rect x="24" y="90" width="${bw}" height="22" rx="11" fill="${barColor}"/>
  <text x="24" y="158" fill="#94a3b8" font-family="sans-serif" font-size="18">Reset: ${escapeXml(r.reset)}</text>
</svg>`;
    }
    const bw = r.pct === null ? 0 : Math.round((r.pct / 100) * 120);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="196" height="196" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="#12141c"/>
  <text x="72" y="24" text-anchor="middle" fill="${head.color}" font-family="sans-serif" font-size="13" font-weight="bold" letter-spacing="0.6">${escapeXml(head.text)}</text>
  <line x1="12" y1="32" x2="132" y2="32" stroke="#262b38" stroke-width="1"/>
  <text x="72" y="72" text-anchor="middle" fill="${barColor}" font-family="sans-serif" font-size="32" font-weight="bold">${escapeXml(pctText)}</text>
  <rect x="12" y="86" width="120" height="12" rx="6" fill="#262b38"/>
  <rect x="12" y="86" width="${bw}" height="12" rx="6" fill="${barColor}"/>
  <text x="72" y="124" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="12">Reset: ${escapeXml(r.reset)}</text>
</svg>`;
  }

  // 2 itens: 2 barras empilhadas
  if (items.length === 2) {
    const labelOf = (r) => (models.length === 1 ? r.periodLabel : r.modelName);
    if (wide) {
      const ys = [
        { yLabel: 78, yBar: 90 },
        { yLabel: 148, yBar: 160 },
      ];
      const markup = items.map((r, i) => {
        const pctText = r.pct === null ? '--' : `${r.pct}%`;
        const bw = r.pct === null ? 0 : Math.round((r.pct / 100) * 410);
        const barColor = colorForUsed(r.pct);
        return `
  <text x="24" y="${ys[i].yLabel}" fill="${models.length === 2 ? r.color : '#cbd5e1'}" font-family="sans-serif" font-size="18" font-weight="bold">${escapeXml(labelOf(r))}</text>
  <text x="255" y="${ys[i].yLabel}" text-anchor="middle" fill="#7b8499" font-family="sans-serif" font-size="14">Reset: ${escapeXml(r.reset)}</text>
  <text x="434" y="${ys[i].yLabel}" text-anchor="end" fill="${barColor}" font-family="sans-serif" font-size="22" font-weight="bold">${escapeXml(pctText)}</text>
  <rect x="24" y="${ys[i].yBar}" width="410" height="12" rx="6" fill="#262b38"/>
  <rect x="24" y="${ys[i].yBar}" width="${bw}" height="12" rx="6" fill="${barColor}"/>`;
      }).join('');
      return `<svg xmlns="http://www.w3.org/2000/svg" width="458" height="196" viewBox="0 0 458 196">
  <rect width="458" height="196" fill="#12141c"/>
  <text x="229" y="36" text-anchor="middle" fill="${head.color}" font-family="sans-serif" font-size="17" font-weight="bold" letter-spacing="1">${escapeXml(head.text)}</text>
  <line x1="24" y1="46" x2="434" y2="46" stroke="#262b38" stroke-width="1.5"/>${markup}
</svg>`;
    }
    const ys = [
      { yLabel: 46, yBar: 54, yReset: 74 },
      { yLabel: 96, yBar: 104, yReset: 124 },
    ];
    const markup = items.map((r, i) => {
      const pctText = r.pct === null ? '--' : `${r.pct}%`;
      const bw = r.pct === null ? 0 : Math.round((r.pct / 100) * 120);
      const barColor = colorForUsed(r.pct);
      return `
  <text x="12" y="${ys[i].yLabel}" fill="${models.length === 2 ? r.color : '#cbd5e1'}" font-family="sans-serif" font-size="13" font-weight="bold">${escapeXml(labelOf(r))}</text>
  <text x="132" y="${ys[i].yLabel}" text-anchor="end" fill="${barColor}" font-family="sans-serif" font-size="18" font-weight="bold">${escapeXml(pctText)}</text>
  <rect x="12" y="${ys[i].yBar}" width="120" height="8" rx="4" fill="#262b38"/>
  <rect x="12" y="${ys[i].yBar}" width="${bw}" height="8" rx="4" fill="${barColor}"/>
  <text x="12" y="${ys[i].yReset}" fill="#7b8499" font-family="sans-serif" font-size="11">Reset: ${escapeXml(r.reset)}</text>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="196" height="196" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="#12141c"/>
  <text x="72" y="22" text-anchor="middle" fill="${head.color}" font-family="sans-serif" font-size="13" font-weight="bold" letter-spacing="0.8">${escapeXml(head.text)}</text>
  <line x1="12" y1="29" x2="132" y2="29" stroke="#262b38" stroke-width="1"/>${markup}
</svg>`;
  }

  // 4 itens: 2 colunas na janela larga; 4 barras compactas na tecla comum
  if (wide) {
    const cols = [
      { x: 20, header: 'GEMINI', color: GEMINI_COLOR, rows: items.slice(0, 2) },
      { x: 248, header: 'CLAUDE / GPT', color: THIRD_COLOR, rows: items.slice(2, 4) },
    ];
    const w = 190;
    const body = cols.map((col) => {
      const cx = col.x + w / 2;
      const ys = [{ yLabel: 70, yBar: 80, yReset: 106 }, { yLabel: 138, yBar: 148, yReset: 174 }];
      const rows = col.rows.map((r, i) => {
        const pctText = r.pct === null ? '--' : `${r.pct}%`;
        const bw = r.pct === null ? 0 : Math.round((r.pct / 100) * w);
        const barColor = colorForUsed(r.pct);
        return `
  <text x="${col.x}" y="${ys[i].yLabel}" fill="#cbd5e1" font-family="sans-serif" font-size="16" font-weight="bold">${escapeXml(r.periodLabel)}</text>
  <text x="${col.x + w}" y="${ys[i].yLabel}" text-anchor="end" fill="${barColor}" font-family="sans-serif" font-size="21" font-weight="bold">${escapeXml(pctText)}</text>
  <rect x="${col.x}" y="${ys[i].yBar}" width="${w}" height="10" rx="5" fill="#262b38"/>
  <rect x="${col.x}" y="${ys[i].yBar}" width="${bw}" height="10" rx="5" fill="${barColor}"/>
  <text x="${col.x}" y="${ys[i].yReset}" fill="#7b8499" font-family="sans-serif" font-size="13">Reset: ${escapeXml(r.reset)}</text>`;
      }).join('');
      return `
  <text x="${cx}" y="34" text-anchor="middle" fill="${col.color}" font-family="sans-serif" font-size="16" font-weight="bold" letter-spacing="0.8">${escapeXml(col.header)}</text>
  <line x1="${col.x}" y1="44" x2="${col.x + w}" y2="44" stroke="#262b38" stroke-width="1.2"/>${rows}`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="458" height="196" viewBox="0 0 458 196">
  <rect width="458" height="196" fill="#12141c"/>
  <line x1="229" y1="24" x2="229" y2="180" stroke="#262b38" stroke-width="1.5"/>${body}
</svg>`;
  }

  // 4 barras compactas em 196x196
  const ys = [26, 56, 88, 118];
  const markup = items.map((r, i) => {
    const pctText = r.pct === null ? '--' : `${r.pct}%`;
    const bw = r.pct === null ? 0 : Math.round((r.pct / 100) * 120);
    const barColor = colorForUsed(r.pct);
    return `
  <text x="12" y="${ys[i]}" fill="${r.color}" font-family="sans-serif" font-size="11" font-weight="bold">${escapeXml(`${r.modelShort} ${r.periodShort}`)}</text>
  <text x="132" y="${ys[i]}" text-anchor="end" fill="${barColor}" font-family="sans-serif" font-size="13" font-weight="bold">${escapeXml(pctText)}</text>
  <rect x="12" y="${ys[i] + 5}" width="120" height="7" rx="3.5" fill="#262b38"/>
  <rect x="12" y="${ys[i] + 5}" width="${bw}" height="7" rx="3.5" fill="${barColor}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="196" height="196" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="#12141c"/>
  <line x1="12" y1="73" x2="132" y2="73" stroke="#262b38" stroke-width="1"/>${markup}
</svg>`;
}

// ---------- Estilo: ANÉIS ----------
function ringArc(cx, cy, r, sw, pct) {
  const c = 2 * Math.PI * r;
  const off = pct === null ? c : c * (1 - pct / 100);
  const col = colorForUsed(pct);
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#262b38" stroke-width="${sw}"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"
    stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>`;
}

function renderRingsSvg(models, periods, items, wide) {
  const head = headerFor(models, periods);

  // 1 anel grande
  if (items.length === 1) {
    const r = items[0];
    const pctText = r.pct === null ? '--' : `${r.pct}%`;
    if (wide) {
      return `<svg xmlns="http://www.w3.org/2000/svg" width="458" height="196" viewBox="0 0 458 196">
  <rect width="458" height="196" fill="#12141c"/>
  ${ringArc(112, 100, 56, 14, r.pct)}
  <text x="112" y="108" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="30" font-weight="bold">${escapeXml(pctText)}</text>
  <text x="206" y="66" fill="${head.color}" font-family="sans-serif" font-size="22" font-weight="bold" letter-spacing="0.8">${escapeXml(head.text)}</text>
  <text x="206" y="108" fill="#ffffff" font-family="sans-serif" font-size="32" font-weight="bold">${escapeXml(pctText)} <tspan font-size="16" fill="#94a3b8" font-weight="normal">usado</tspan></text>
  <text x="206" y="146" fill="#94a3b8" font-family="sans-serif" font-size="17">Reset: ${escapeXml(r.reset)}</text>
</svg>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="196" height="196" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="#12141c"/>
  <text x="72" y="21" text-anchor="middle" fill="${head.color}" font-family="sans-serif" font-size="13" font-weight="bold" letter-spacing="0.6">${escapeXml(head.text)}</text>
  ${ringArc(72, 74, 38, 10, r.pct)}
  <text x="72" y="79" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="24" font-weight="bold">${escapeXml(pctText)}</text>
  <text x="72" y="95" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="10">USADO</text>
  <text x="72" y="133" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="11">Reset: ${escapeXml(r.reset)}</text>
</svg>`;
  }

  // 2 anéis lado a lado
  if (items.length === 2) {
    const labelOf = (r) => (models.length === 1 ? r.periodLabel : r.modelShort);
    if (wide) {
      const cxs = [120, 338];
      const body = items.map((r, i) => {
        const cx = cxs[i], pctText = r.pct === null ? '--' : `${r.pct}%`;
        return `
  <text x="${cx}" y="34" text-anchor="middle" fill="${models.length === 2 ? r.color : head.color}" font-family="sans-serif" font-size="16" font-weight="bold">${escapeXml(models.length === 2 ? r.modelName : `${head.text} · ${r.periodLabel}`)}</text>
  ${ringArc(cx, 104, 44, 12, r.pct)}
  <text x="${cx}" y="112" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="26" font-weight="bold">${escapeXml(pctText)}</text>
  <text x="${cx}" y="178" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="14">Reset: ${escapeXml(r.reset)}</text>`;
      }).join('');
      return `<svg xmlns="http://www.w3.org/2000/svg" width="458" height="196" viewBox="0 0 458 196">
  <rect width="458" height="196" fill="#12141c"/>
  <line x1="229" y1="24" x2="229" y2="178" stroke="#262b38" stroke-width="1.5"/>${body}
</svg>`;
    }
    const cxs = [40, 104];
    const body = items.map((r, i) => {
      const cx = cxs[i], pctText = r.pct === null ? '--' : `${r.pct}%`;
      return `
  ${ringArc(cx, 74, 24, 7, r.pct)}
  <text x="${cx}" y="79" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="15" font-weight="bold">${escapeXml(pctText)}</text>
  <text x="${cx}" y="114" text-anchor="middle" fill="${models.length === 2 ? r.color : '#cbd5e1'}" font-family="sans-serif" font-size="11" font-weight="bold">${escapeXml(labelOf(r))}</text>
  <text x="${cx}" y="130" text-anchor="middle" fill="#7b8499" font-family="sans-serif" font-size="10">${escapeXml(r.reset)}</text>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="196" height="196" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="#12141c"/>
  <text x="72" y="22" text-anchor="middle" fill="${head.color}" font-family="sans-serif" font-size="13" font-weight="bold" letter-spacing="0.6">${escapeXml(head.text)}</text>
  <line x1="12" y1="30" x2="132" y2="30" stroke="#262b38" stroke-width="1"/>${body}
</svg>`;
  }

  // 4 anéis: 4 em linha na janela larga; grade 2x2 na tecla comum
  if (wide) {
    const cxs = [64, 168, 290, 394];
    const body = items.map((r, i) => {
      const cx = cxs[i], pctText = r.pct === null ? '--' : `${r.pct}%`;
      return `
  <text x="${cx}" y="34" text-anchor="middle" fill="${r.color}" font-family="sans-serif" font-size="14" font-weight="bold">${escapeXml(r.periodShort)}</text>
  ${ringArc(cx, 98, 35, 9, r.pct)}
  <text x="${cx}" y="104" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="20" font-weight="bold">${escapeXml(pctText)}</text>
  <text x="${cx}" y="156" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="12">${escapeXml(r.reset)}</text>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="458" height="196" viewBox="0 0 458 196">
  <rect width="458" height="196" fill="#12141c"/>
  <line x1="229" y1="24" x2="229" y2="180" stroke="#262b38" stroke-width="1.5"/>
  <text x="116" y="182" text-anchor="middle" fill="${GEMINI_COLOR}" font-family="sans-serif" font-size="13" font-weight="bold">GEMINI</text>
  <text x="342" y="182" text-anchor="middle" fill="${THIRD_COLOR}" font-family="sans-serif" font-size="13" font-weight="bold">CLAUDE / GPT</text>${body}
</svg>`;
  }

  // Grade 2x2 em 196x196
  const pos = [[38, 42], [106, 42], [38, 108], [106, 108]];
  const body = items.map((r, i) => {
    const [cx, cy] = pos[i], pctText = r.pct === null ? '--' : `${r.pct}%`;
    return `
  ${ringArc(cx, cy, 20, 6, r.pct)}
  <text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="13" font-weight="bold">${escapeXml(pctText)}</text>
  <text x="${cx}" y="${cy + 31}" text-anchor="middle" fill="${r.color}" font-family="sans-serif" font-size="9" font-weight="bold">${escapeXml(`${r.modelShort} ${r.periodShort}`)}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="196" height="196" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="#12141c"/>${body}
</svg>`;
}

function indexBuckets(usageJson) {
  const map = new Map();
  const groups = usageJson?.command?.data?.groups;
  if (Array.isArray(groups)) {
    for (const group of groups) {
      for (const bucket of group.buckets || []) {
        if (bucket?.id) map.set(bucket.id, bucket);
      }
    }
  }
  return map;
}

function fetchUsage() {
  return new Promise((resolve, reject) => {
    execFile(AGY_BIN, ['usage', '--json'], { timeout: 20000, maxBuffer: 1024 * 1024, shell: process.platform === 'win32' }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr?.trim() || err.message));
      try {
        resolve(indexBuckets(JSON.parse(stdout)));
      } catch (e) {
        reject(new Error(`JSON inválido do agy: ${e.message}`));
      }
    });
  });
}

const plugin = new Plugin();

let cachedBuckets = null;
let lastFetchMs = 0;
let lastError = null;
let inFlight = null;

function renderButton(b) {
  const settings = mergeSettings(b.settings);
  const wide = isWideLayout(b, settings);
  let svg;
  if (cachedBuckets) {
    const { models, periods, items } = selectedItems(settings, cachedBuckets);
    svg = settings.style === 'ring' ? renderRingsSvg(models, periods, items, wide) : renderBarsSvg(models, periods, items, wide);
  } else if (lastError) {
    svg = renderStatusSvg('AGY ERRO', 'Aperte p/ tentar', '#ff5252', wide);
  } else {
    svg = renderStatusSvg('ANTIGRAVITY', 'Carregando...', GEMINI_COLOR, wide);
  }
  b.set({ image: svgToDataUri(svg) });
}

function renderAll() {
  for (const b of plugin.list('quota')) renderButton(b);
}

async function refreshUsage(force = false) {
  const list = plugin.list('quota');
  if (!list.length) return;
  const minIntervalSec = Math.min(...list.map((b) => mergeSettings(b.settings).refreshSeconds));
  const stale = Date.now() - lastFetchMs >= minIntervalSec * 1000;
  if (!force && !stale && cachedBuckets) {
    renderAll();
    return;
  }
  if (inFlight) {
    await inFlight;
    return;
  }
  inFlight = (async () => {
    try {
      cachedBuckets = await fetchUsage();
      lastFetchMs = Date.now();
      lastError = null;
      plugin.log('Usage atualizado com sucesso.');
    } catch (err) {
      lastError = err.message;
      plugin.log(`Falha ao consultar agy usage: ${err.message}`, 'error');
    } finally {
      inFlight = null;
      renderAll();
    }
  })();
  await inFlight;
}

const MODEL_CYCLE = [
  { showGemini: true, show3p: false, label: 'Gemini' },
  { showGemini: false, show3p: true, label: 'Claude / GPT' },
  { showGemini: true, show3p: true, label: 'Ambos' },
];

plugin.action('quota', {
  onAdd(b) {
    renderButton(b);
    void refreshUsage(!cachedBuckets);
  },
  onSettings(b) {
    renderButton(b);
  },
  async onPress(b) {
    const settings = mergeSettings(b.settings);
    if (settings.pressAction === 'cycle-models') {
      const idx = MODEL_CYCLE.findIndex((m) => m.showGemini === settings.showGemini && m.show3p === settings.show3p);
      const pick = MODEL_CYCLE[(idx + 1) % MODEL_CYCLE.length];
      b.save({ ...settings, showGemini: pick.showGemini, show3p: pick.show3p });
      renderButton(b);
      await refreshUsage(true);
      b.toast(pick.label);
    } else if (settings.pressAction === 'cycle-style') {
      const style = settings.style === 'ring' ? 'bars' : 'ring';
      b.save({ ...settings, style });
      renderButton(b);
      await refreshUsage(true);
      b.toast(style === 'ring' ? 'Anéis' : 'Barras');
    } else {
      b.set({ image: svgToDataUri(renderStatusSvg('ANTIGRAVITY', 'Atualizando...', GEMINI_COLOR, isWideLayout(b, settings))) });
      await refreshUsage(true);
      b.toast(lastError ? 'Erro ao atualizar' : 'Atualizado');
    }
  },
});

setInterval(() => {
  if (plugin.list('quota').length) void refreshUsage(false);
}, 15000).unref();
