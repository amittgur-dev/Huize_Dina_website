// Layout engine for the Timelines page, ported from the design prototype's
// renderVals() logic (design_reference/Polyphonic Archive.dc.html) so the
// spacing/scale behavior matches exactly, but computed at Astro build time
// instead of every animation frame in the browser.

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const DAY_MS = 86400000;
const MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.'];

export interface RawImage {
  file: string;
  caption: string;
  full?: boolean | null;
  focus?: string | null;
  zoom?: number | null;
}

export interface RawEvent {
  date_iso: string | null;
  date_label: string | null;
  serial: number | null;
  heading: string;
  text: string;
  sister?: 'mina' | 'sara' | 'both' | null;
  image?: RawImage | null;
}

export interface RawTimeline {
  slug: string;
  episode: string;
  name: string;
  title: string;
  years: string;
  events: RawEvent[];
}

export interface PositionedImage {
  src: string;
  caption: string;
  variant: 'full' | 'zoom' | 'default';
  focus: string;
  zoom: number;
}

export interface PositionedEvent {
  idx: number;
  top: number;
  /** Date-proportional position before any spacing against neighbours.
   *  The page script re-runs the placement from this with each card's
   *  measured height (see layoutPanel in timelines.astro). */
  base: number;
  /** Calendar year of the event (an undated event carries its
   *  predecessor's), shown by the year counter as the event passes. */
  year: number;
  isLeft: boolean;
  date: string;
  heading: string;
  text: string;
  tag: 'mina' | 'sara' | 'both' | null;
  tagLabel: string;
  image: PositionedImage | null;
}

export interface RulerMark {
  year: string;
  top: number;
}

export interface BuiltTimeline {
  slug: string;
  episode: string;
  name: string;
  title: string;
  years: string;
  events: PositionedEvent[];
  rulers: RulerMark[];
  totalH: number;
  yrMin: number;
  yrMax: number;
  tagIndex: { mina: number; sara: number };
}

// null when the event carries no usable date at all — every date field is
// optional in the CMS, so an editor can legitimately save an event with none
// of them filled in yet.
function toSerial(ev: RawEvent): number | null {
  if (ev.serial != null) return ev.serial;
  if (!ev.date_iso) return null;
  const [y, m, d] = String(ev.date_iso).split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return (Date.UTC(y, m - 1, d) - EXCEL_EPOCH_MS) / DAY_MS;
}

function toLabel(ev: RawEvent, serial: number | null): string {
  if (ev.date_label) return ev.date_label;
  // No date entered: show no date line rather than inventing one from the
  // placeholder position the event was given below.
  if (serial == null) return '';
  const dt = new Date(EXCEL_EPOCH_MS + serial * DAY_MS);
  return `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
}

function estimateHeight(ev: RawEvent): number {
  let h = 116;
  h += Math.ceil((ev.text || '').length / 30) * 34;
  // Only reserve room for an image that will actually render — an Image
  // block with no file picked yet is skipped below, so it must not be
  // allotted space here either or the card spacing goes out of step.
  if (ev.image?.file) h += ev.image.full ? 640 : 430;
  return h;
}

const TAG_LABELS: Record<string, string> = { mina: 'Mina', sara: 'Sara', both: 'Mina & Sara' };

export function buildTimeline(raw: RawTimeline): BuiltTimeline {
  // Baseline vertical offset before the first event. Only actually visible
  // on desktop: the mobile layout (see the >900px media query in
  // timelines.astro) drops absolute positioning for events entirely, so
  // this gap never applied there — desktop had a ~300px empty stretch of
  // bare spine below the tabs that mobile never had.
  const PAD = 90;
  const SEQ_GAP = 90;
  const SIDE_GAP = 45;

  // An event with no date at all still has to be placed somewhere. Inherit
  // the previous event's position so it simply appears in the order it was
  // entered; the Math.max(...) spacing in the position loop below keeps it
  // from colliding with its neighbour. rawSerials (pre-fallback) is what
  // decides whether a date line is shown, so these placeholders never get
  // rendered as a real date.
  const rawSerials = raw.events.map(toSerial);
  let carried = rawSerials.find((s) => s != null) ?? 0;
  const serials = rawSerials.map((s) => {
    if (s != null) carried = s;
    return carried;
  });
  const MIN = serials.length ? Math.min(...serials) : 0;
  const MAX = serials.length ? Math.max(...serials) : 0;
  const span = Math.max(1, MAX - MIN);
  // Cards' actual content height (driven by estimateHeight, below) is what
  // mostly determines scroll length for densely-packed periods — this SCALE
  // only stretches out otherwise-sparse date gaps so scrolling through them
  // doesn't feel disproportionately slow. The Math.max(...) in the position
  // loop below guarantees cards never overlap regardless of this value, so
  // it's safe to tune purely for pacing feel.
  const SCALE = Math.max(0.3, 2800 / span);

  let lBot = PAD - 120;
  let rBot = PAD - 120;
  let prevPos = PAD - SEQ_GAP;
  const bases: number[] = serials.map((s) => PAD + (s - MIN) * SCALE);
  const tops: number[] = raw.events.map((ev, i) => {
    const isLeft = i % 2 === 1;
    const base = bases[i];
    const sideBot = isLeft ? lBot : rBot;
    const pos = Math.max(base, sideBot + SIDE_GAP, prevPos + SEQ_GAP);
    prevPos = pos;
    const h = estimateHeight(ev);
    if (isLeft) lBot = pos + h;
    else rBot = pos + h;
    return Math.round(pos);
  });
  const totalH = Math.max(lBot, rBot) + 320;

  const tagIndex = { mina: -1, sara: -1 };
  raw.events.forEach((ev, i) => {
    if (ev.sister === 'mina' && tagIndex.mina < 0) tagIndex.mina = i;
    if (ev.sister === 'sara' && tagIndex.sara < 0) tagIndex.sara = i;
  });

  const events: PositionedEvent[] = raw.events.map((ev, i) => {
    let image: PositionedImage | null = null;
    // Skip an Image block whose file hasn't been picked yet — rendering it
    // would emit <img src=""> and show as a broken image.
    if (ev.image?.file) {
      const variant: PositionedImage['variant'] = ev.image.full ? 'full' : ev.image.zoom ? 'zoom' : 'default';
      image = {
        src: ev.image.file,
        caption: ev.image.caption,
        variant,
        focus: ev.image.focus || 'center',
        zoom: ev.image.zoom || 1,
      };
    }
    return {
      idx: i,
      top: tops[i],
      base: Math.round(bases[i] * 10) / 10,
      year: new Date(EXCEL_EPOCH_MS + serials[i] * DAY_MS).getUTCFullYear(),
      isLeft: i % 2 === 1,
      date: toLabel(ev, rawSerials[i]),
      heading: ev.heading,
      text: ev.text,
      tag: ev.sister ?? null,
      tagLabel: ev.sister ? TAG_LABELS[ev.sister] : '',
      image,
    };
  });

  const yrMin = new Date(EXCEL_EPOCH_MS + MIN * DAY_MS).getUTCFullYear();
  const yrMax = new Date(EXCEL_EPOCH_MS + MAX * DAY_MS).getUTCFullYear();
  const step = Math.max(1, Math.round((yrMax - yrMin) / 5));
  const rulers: RulerMark[] = [];
  for (let y = yrMin; y <= yrMax; y += step) {
    const s = (Date.UTC(y, 0, 1) - EXCEL_EPOCH_MS) / DAY_MS;
    if (s < MIN) continue;
    rulers.push({ year: String(y), top: Math.round(PAD + (s - MIN) * SCALE) });
  }

  return {
    slug: raw.slug,
    episode: raw.episode,
    name: raw.name,
    title: raw.title,
    years: raw.years,
    events,
    rulers,
    totalH,
    yrMin,
    yrMax,
    tagIndex,
  };
}
