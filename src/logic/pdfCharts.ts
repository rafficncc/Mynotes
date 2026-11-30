/** Inline SVG charts and shared styles for the PDF reports (expo-print renders them like a web page). */

export const PDF_COLORS = ['#0B6E4F', '#2F6FC4', '#C9671C', '#6E48C2', '#C2414F', '#14918B', '#B9860F', '#7A3A0C', '#123C7A', '#8A8F98'];

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Donut chart with a legend: top 7 slices, the rest as "Others". */
export function donutSvg(slices: { label: string; value: number }[], money: (n: number) => string, center: string): string {
  const total = slices.reduce((s, x) => s + x.value, 0);
  if (!total) return '<p class="muted">No spending in this period.</p>';
  const top = slices.slice(0, 7);
  const rest = slices.slice(7).reduce((s, x) => s + x.value, 0);
  const parts = rest ? [...top, { label: 'Others', value: rest }] : top;
  const r = 60;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const arcs = parts
    .map((p, i) => {
      const len = (p.value / total) * c;
      const arc = `<circle r="${r}" cx="90" cy="90" fill="none" stroke="${PDF_COLORS[i % PDF_COLORS.length]}" stroke-width="28" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 90 90)"/>`;
      offset += len;
      return arc;
    })
    .join('');
  const legend = parts
    .map((p, i) => `<tr><td><span class="dot" style="background:${PDF_COLORS[i % PDF_COLORS.length]}"></span>${esc(p.label)}</td><td class="r">${esc(money(p.value))}</td><td class="r muted">${Math.round((p.value / total) * 100)}%</td></tr>`)
    .join('');
  return `<div class="donut"><svg width="180" height="180" viewBox="0 0 180 180">${arcs}<text x="90" y="86" text-anchor="middle" font-size="11" fill="#6B7280">Spent</text><text x="90" y="104" text-anchor="middle" font-size="15" font-weight="800" fill="#1B1F24">${esc(center)}</text></svg><table class="legend">${legend}</table></div>`;
}

/** Grouped bars: income (green) and spending (red) per month. */
export function monthBarsSvg(months: { label: string; income: number; expense: number }[], compact: (n: number) => string): string {
  const w = 640;
  const h = 200;
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));
  const slot = w / months.length;
  const bw = Math.min(26, slot / 3);
  const y = (v: number) => h - 28 - (v / max) * (h - 50);
  const bars = months
    .map((m, i) => {
      const x = i * slot + slot / 2;
      return `<rect x="${x - bw - 1}" y="${y(m.income)}" width="${bw}" height="${h - 28 - y(m.income)}" rx="3" fill="#14915F"/><rect x="${x + 1}" y="${y(m.expense)}" width="${bw}" height="${h - 28 - y(m.expense)}" rx="3" fill="#C2414F"/><text x="${x}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#6B7280">${esc(m.label)}</text>`;
    })
    .join('');
  const grid = [0.5, 1].map((f) => `<line x1="0" x2="${w}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="#E5E7EB"/><text x="2" y="${y(max * f) - 3}" font-size="9" fill="#9CA3AF">${esc(compact(max * f))}</text>`).join('');
  return `<svg width="100%" viewBox="0 0 ${w} ${h}">${grid}${bars}</svg><div class="key"><span class="dot" style="background:#14915F"></span>Income <span class="dot" style="background:#C2414F;margin-left:14px"></span>Spent</div>`;
}

/** One bar per day; the biggest day is highlighted. */
export function dailyBarsSvg(days: { date: string; value: number }[]): string {
  const w = 640;
  const h = 120;
  const max = Math.max(1, ...days.map((d) => d.value));
  const slot = w / Math.max(1, days.length);
  const top = days.reduce((a, b) => (b.value > a.value ? b : a), days[0] ?? { date: '', value: 0 });
  const bars = days
    .map((d, i) => {
      const bh = (d.value / max) * (h - 24);
      const x = i * slot + 1;
      const label = i % 5 === 0 || i === days.length - 1 ? `<text x="${x + slot / 2}" y="${h - 4}" text-anchor="middle" font-size="9" fill="#9CA3AF">${Number(d.date.slice(8))}</text>` : '';
      return `<rect x="${x}" y="${h - 16 - bh}" width="${Math.max(2, slot - 3)}" height="${Math.max(d.value ? 2 : 0, bh)}" rx="2" fill="${d.date === top.date && d.value ? '#C2414F' : '#2F6FC4'}"/>${label}`;
    })
    .join('');
  return `<svg width="100%" viewBox="0 0 ${w} ${h}">${bars}</svg>`;
}

/** Horizontal bars as an HTML table (label · bar · value · extra). */
export function hBars(rows: { label: string; value: number; extra?: string; color?: string; max?: number }[], money: (n: number) => string): string {
  const max = Math.max(1, ...rows.map((r) => r.max ?? r.value));
  return `<table class="hbars">${rows
    .map(
      (r, i) =>
        `<tr><td class="lbl">${esc(r.label)}</td><td class="barcell"><div class="track"><div class="fill" style="width:${Math.min(100, Math.round((r.value / max) * 100))}%;background:${r.color ?? PDF_COLORS[i % PDF_COLORS.length]}"></div></div></td><td class="r val">${esc(money(r.value))}</td><td class="r muted">${r.extra ?? ''}</td></tr>`,
    )
    .join('')}</table>`;
}

/** Shared page look: gradient header, tiles, sections that don't split across pages, page numbers when printed. */
export const PDF_CSS = `
  @page{margin:18mm 14mm 16mm;@bottom-right{content:"Page " counter(page) " of " counter(pages);font-size:9px;color:#9CA3AF}}
  *{box-sizing:border-box}
  body{font-family:-apple-system,Roboto,"Segoe UI",Arial,sans-serif;color:#1B1F24;margin:0;font-size:12px;line-height:1.45}
  .hero{background:linear-gradient(135deg,#1B1F5E,#0E4D64,#0B6E4F);color:#fff;padding:26px 28px;border-radius:14px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .hero .brand{font-size:11px;letter-spacing:1.5px;text-transform:uppercase;opacity:.75}
  .hero h1{margin:6px 0 2px;font-size:26px}.hero .m{opacity:.8}
  h2{font-size:14px;margin:0 0 10px;color:#0B6E4F;text-transform:uppercase;letter-spacing:.8px;border-left:4px solid #0B6E4F;padding-left:8px}
  section{margin-top:22px;page-break-inside:avoid;break-inside:avoid}
  .tiles{display:flex;gap:10px;margin-top:16px}
  .tile{flex:1;border-radius:12px;padding:12px;color:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .tile .k{font-size:11px;opacity:.85}.tile .v{font-size:18px;font-weight:800;margin-top:2px}.tile .s{font-size:10px;opacity:.9;margin-top:2px}
  .g1{background:linear-gradient(135deg,#0B5D3B,#14915F)}.g2{background:linear-gradient(135deg,#7A1F33,#C2414F)}.g3{background:linear-gradient(135deg,#123C7A,#2F6FC4)}.g4{background:linear-gradient(135deg,#6B4A07,#B9860F)}
  table{width:100%;border-collapse:collapse}
  td,th{padding:6px 8px;text-align:left;vertical-align:middle}
  .zebra tr:nth-child(even) td{background:#F6F7F9}
  .zebra th{background:#0B6E4F;color:#fff;font-size:11px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .zebra tr{page-break-inside:avoid}
  .r{text-align:right}.muted{color:#6B7280}.up{color:#C2414F}.down{color:#14915F}
  .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:middle}
  .donut{display:flex;gap:18px;align-items:center}.legend td{padding:4px 6px;border-bottom:1px solid #EEF0F2}
  .key{font-size:11px;color:#6B7280;margin-top:4px}
  .hbars td{padding:5px 6px}.hbars .lbl{width:30%}.hbars .barcell{width:44%}.hbars .val{width:16%;font-weight:700}
  .track{height:10px;border-radius:5px;background:#EEF0F2;overflow:hidden}.fill{height:100%;border-radius:5px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .note{border-radius:10px;padding:9px 12px;margin:6px 0;background:#E8F6EF}.tip{background:#FDF3E1}
  .cols{display:flex;gap:18px}.cols>div{flex:1}
  .foot{margin-top:26px;font-size:10px;color:#9CA3AF;text-align:center}
`;
