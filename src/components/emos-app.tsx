import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AID,
  DISTRICTS,
  KIND_LABEL,
  LAYERS,
  PHONES,
  SHELTER_COUNT,
  SIREN_CODES,
  SITES,
  STATUS_LABEL,
  type Layer,
  type Site,
} from "@/lib/data";
import { ORIGIN, fmtCoord, fmtKm, haversineKm, type Coord, walkMin } from "@/lib/geo";
import { buildMap } from "@/lib/ascii-map";
import { cn } from "@/lib/utils";

type Tab = "map" | "list" | "near" | "aid" | "info";

const TABS: { id: Tab; key: string; label: string }[] = [
  { id: "map", key: "1", label: "MAP" },
  { id: "list", key: "2", label: "LIST" },
  { id: "near", key: "3", label: "NEAR" },
  { id: "aid", key: "4", label: "AID" },
  { id: "info", key: "5", label: "INFO" },
];

const DEFAULT_LAYERS: Record<Layer, boolean> = {
  shelter: true,
  water: false,
  hospital: false,
  bridge: false,
  siren: false,
};

function useClock() {
  const [t, setT] = useState("--:--:--");
  useEffect(() => {
    const tick = () =>
      setT(
        new Date().toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }),
      );
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);
  return t;
}

function useGridSize(ref: React.RefObject<HTMLElement | null>, active: boolean) {
  const [size, setSize] = useState({ cols: 48, rows: 20 });
  useEffect(() => {
    if (!active) return;
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const probe = document.createElement("span");
      probe.textContent = "M";
      probe.style.cssText =
        "position:absolute;visibility:hidden;font:inherit;letter-spacing:inherit";
      el.appendChild(probe);
      const cw = probe.getBoundingClientRect().width || 8;
      const ch = probe.getBoundingClientRect().height || 14;
      probe.remove();
      const cols = Math.max(28, Math.min(64, Math.floor(el.clientWidth / cw)));
      const rows = Math.max(14, Math.min(28, Math.floor(el.clientHeight / (ch * 1.15))));
      setSize({ cols, rows });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, active]);
  return size;
}

export function EmosApp() {
  const clock = useClock();
  const [tab, setTab] = useState<Tab>("map");
  const [layers, setLayers] = useState(DEFAULT_LAYERS);
  const [query, setQuery] = useState("");
  const [district, setDistrict] = useState<(typeof DISTRICTS)[number]>("ALL");
  const [selectedId, setSelectedId] = useState("przejscie-brama-portowa");
  const [you, setYou] = useState<Coord | null>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const gridSize = useGridSize(mapRef, tab === "map");

  const origin: Coord = you ?? ORIGIN;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SITES.filter((s) => {
      if (!layers[s.layer]) return false;
      if (district !== "ALL" && s.district !== district) return false;
      if (!q) return true;
      return `${s.name} ${s.address} ${s.district} ${s.note}`.toLowerCase().includes(q);
    });
  }, [layers, query, district]);

  const ranked = useMemo(() => {
    return [...visible].sort(
      (a, b) => haversineKm(origin, a) - haversineKm(origin, b),
    );
  }, [visible, origin]);

  const selected = SITES.find((s) => s.id === selectedId) ?? ranked[0] ?? SITES[0];

  const grid = useMemo(
    () =>
      buildMap({
        cols: gridSize.cols,
        rows: gridSize.rows,
        sites: visible,
        selectedId: selected?.id ?? null,
        you,
      }),
    [gridSize, visible, selected?.id, you],
  );

  const locate = useCallback(() => {
    if (!navigator.geolocation) {
      setLocError("NO GEOLOCATION ON THIS DEVICE");
      return;
    }
    setLocating(true);
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const c = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setYou(c);
        setLocating(false);
        const nearest = [...SITES]
          .filter((s) => s.layer === "shelter")
          .sort((a, b) => haversineKm(c, a) - haversineKm(c, b))[0];
        if (nearest) setSelectedId(nearest.id);
        setTab("near");
      },
      () => {
        setLocating(false);
        setLocError("NO FIX - ALLOW LOCATION OR USE CITY ZERO");
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 },
    );
  }, []);

  const copyCoords = useCallback(async (s: Site) => {
    const text = `${s.name}\n${fmtCoord(s)}\n${s.address}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA";
      if (e.key === "/" && !typing) {
        e.preventDefault();
        setTab("list");
        window.setTimeout(() => searchRef.current?.focus(), 0);
        return;
      }
      if (e.key === "Escape" && typing) {
        (e.target as HTMLInputElement).blur();
        return;
      }
      if (typing) return;
      const tabHit = TABS.find((t) => t.key === e.key);
      if (tabHit) {
        setTab(tabHit.id);
        return;
      }
      if (e.key === "g" || e.key === "G") {
        locate();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (ranked.length === 0) return;
        const i = ranked.findIndex((s) => s.id === selected?.id);
        const from = i < 0 ? 0 : i;
        const next =
          e.key === "ArrowDown"
            ? ranked[(from + 1) % ranked.length]
            : ranked[(from - 1 + ranked.length) % ranked.length];
        if (next) setSelectedId(next.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locate, ranked, selected?.id]);

  const toggleLayer = (id: Layer) =>
    setLayers((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      if (!Object.values(next).some(Boolean)) return { ...prev, shelter: true };
      return next;
    });

  return (
    <div className="relative flex min-h-dvh flex-col bg-bg text-fg">
      <div className="scanlines absolute inset-0 z-20" aria-hidden="true" />
      <Header clock={clock} you={you} />
      <Nav tab={tab} onTab={setTab} />
      <main className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
        {tab === "map" && (
          <MapPane
            mapRef={mapRef}
            grid={grid}
            selected={selected}
            origin={origin}
            you={you}
            onSelect={setSelectedId}
            onCopy={copyCoords}
            copied={copied}
            layers={layers}
            onToggleLayer={toggleLayer}
          />
        )}
        {tab === "list" && (
          <ListPane
            searchRef={searchRef}
            query={query}
            onQuery={setQuery}
            district={district}
            onDistrict={setDistrict}
            ranked={ranked}
            selectedId={selected.id}
            origin={origin}
            onSelect={setSelectedId}
            selected={selected}
            onCopy={copyCoords}
            copied={copied}
          />
        )}
        {tab === "near" && (
          <NearPane
            you={you}
            locating={locating}
            locError={locError}
            onLocate={locate}
            ranked={ranked.filter((s) => s.layer === "shelter")}
            selectedId={selected.id}
            origin={origin}
            onSelect={setSelectedId}
            selected={selected}
            onCopy={copyCoords}
            copied={copied}
          />
        )}
        {tab === "aid" && <AidPane />}
        {tab === "info" && <InfoPane />}
      </main>
      <Footer />
    </div>
  );
}

function Header({ clock, you }: { clock: string; you: Coord | null }) {
  return (
    <header className="relative z-10 border-b border-line px-3 py-2 sm:px-4">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-sm tracking-[0.18em] sm:text-base">
          EMOS LITE
          <span className="hidden text-dim sm:inline"> // SZCZECIN SHELTER GRID</span>
        </h1>
        <p className="text-2xs tabular-nums text-dim sm:text-xs">{clock}</p>
      </div>
      <p className="mt-1 text-2xs text-dim sm:text-xs">
        {SHELTER_COUNT} SHELTERS // EN ONLY // {you ? "GPS LOCK" : "CITY ZERO"} // OFFLINE DATA
      </p>
    </header>
  );
}

function Nav({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  return (
    <nav
      className="relative z-10 flex border-b border-line"
      aria-label="SECTIONS"
    >
      {TABS.map((t) => {
        const on = tab === t.id;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onTab(t.id)}
            className={cn(
              "min-h-11 flex-1 px-1 text-2xs tracking-widest transition-colors duration-150 sm:text-xs",
              on ? "bg-fg text-ink" : "bg-bg text-fg hover:bg-hl",
            )}
            aria-current={on ? "page" : undefined}
          >
            <span className="hidden sm:inline">{t.key} </span>
            {t.label}
          </button>
        );
      })}
    </nav>
  );
}

function MapPane({
  mapRef,
  grid,
  selected,
  origin,
  you,
  onSelect,
  onCopy,
  copied,
  layers,
  onToggleLayer,
}: {
  mapRef: React.RefObject<HTMLDivElement | null>;
  grid: ReturnType<typeof buildMap>;
  selected: Site;
  origin: Coord;
  you: Coord | null;
  onSelect: (id: string) => void;
  onCopy: (s: Site) => void;
  copied: boolean;
  layers: Record<Layer, boolean>;
  onToggleLayer: (id: Layer) => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col border-b border-line lg:border-r lg:border-b-0">
        <div className="flex flex-wrap gap-1 border-b border-line p-2">
          {LAYERS.map((l) => (
            <LayerBtn
              key={l.id}
              on={layers[l.id]}
              onClick={() => onToggleLayer(l.id)}
              label={`${l.glyph} ${l.label}`}
            />
          ))}
        </div>
        <div
          ref={mapRef}
          className="relative flex min-h-[240px] flex-1 items-center justify-center overflow-hidden p-2 tracking-normal sm:min-h-[320px]"
        >
          <AsciiGrid grid={grid} selectedId={selected.id} onSelect={onSelect} />
        </div>
        <p className="border-t border-line px-3 py-1 text-2xs text-dim">
          S SHELTER  W WATER  H HOSPITAL  B BRIDGE  ! SIREN  # PICK  @ YOU
          {you ? "" : "  (G TO FIX)"}
        </p>
      </section>
      <aside className="max-h-[46vh] overflow-y-auto lg:max-h-none lg:w-[22rem] lg:shrink-0">
        <Detail site={selected} origin={origin} onCopy={onCopy} copied={copied} />
      </aside>
    </div>
  );
}

function AsciiGrid({
  grid,
  selectedId,
  onSelect,
}: {
  grid: ReturnType<typeof buildMap>;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const cols = grid[0]?.length ?? 0;
  return (
    <div
      role="application"
      aria-label="ASCII MAP OF SZCZECIN"
      className="grid w-full max-w-full overflow-hidden text-xs tracking-normal sm:text-sm"
      style={{
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        lineHeight: 1.15,
      }}
    >
      {grid.flatMap((row, y) =>
        row.map((cell, x) => {
          const selected = cell.id === selectedId;
          if (cell.id) {
            return (
              <button
                key={`${x}-${y}`}
                type="button"
                onClick={() => onSelect(cell.id!)}
                className={cn(
                  "h-[1.15em] w-full p-0 text-center leading-[1.15] transition-colors duration-150",
                  selected ? "bg-fg text-ink" : "text-fg hover:bg-hl",
                )}
                aria-label={cell.id}
                aria-pressed={selected}
              >
                {cell.ch}
              </button>
            );
          }
          return (
            <span
              key={`${x}-${y}`}
              className={cn(
                "h-[1.15em] w-full text-center leading-[1.15]",
                cell.dim ? "text-mute" : "text-fg",
              )}
            >
              {cell.ch === " " ? "\u00a0" : cell.ch}
            </span>
          );
        }),
      )}
    </div>
  );
}

function ListPane({
  searchRef,
  query,
  onQuery,
  district,
  onDistrict,
  ranked,
  selectedId,
  origin,
  onSelect,
  selected,
  onCopy,
  copied,
}: {
  searchRef: React.RefObject<HTMLInputElement | null>;
  query: string;
  onQuery: (v: string) => void;
  district: (typeof DISTRICTS)[number];
  onDistrict: (v: (typeof DISTRICTS)[number]) => void;
  ranked: Site[];
  selectedId: string;
  origin: Coord;
  onSelect: (id: string) => void;
  selected: Site;
  onCopy: (s: Site) => void;
  copied: boolean;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col border-b border-line lg:border-r lg:border-b-0">
        <div className="flex flex-col gap-2 border-b border-line p-2 sm:flex-row">
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="SEARCH NAME / STREET / DISTRICT"
            aria-label="SEARCH"
            className="min-h-11 flex-1 border border-line bg-bg px-3 text-xs text-fg placeholder:text-mute"
          />
          <select
            value={district}
            onChange={(e) => onDistrict(e.target.value as (typeof DISTRICTS)[number])}
            aria-label="DISTRICT"
            className="min-h-11 border border-line bg-bg px-2 text-xs text-fg"
          >
            {DISTRICTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <SiteList
          sites={ranked}
          selectedId={selectedId}
          origin={origin}
          onSelect={onSelect}
        />
      </section>
      <aside className="max-h-[46vh] overflow-y-auto lg:max-h-none lg:w-[22rem] lg:shrink-0">
        <Detail site={selected} origin={origin} onCopy={onCopy} copied={copied} />
      </aside>
    </div>
  );
}

function NearPane({
  you,
  locating,
  locError,
  onLocate,
  ranked,
  selectedId,
  origin,
  onSelect,
  selected,
  onCopy,
  copied,
}: {
  you: Coord | null;
  locating: boolean;
  locError: string | null;
  onLocate: () => void;
  ranked: Site[];
  selectedId: string;
  origin: Coord;
  onSelect: (id: string) => void;
  selected: Site;
  onCopy: (s: Site) => void;
  copied: boolean;
}) {
  const nearest = ranked[0];
  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col border-b border-line lg:border-r lg:border-b-0">
        <div className="border-b border-line p-3">
          <button
            type="button"
            onClick={onLocate}
            disabled={locating}
            className="min-h-11 w-full border border-line bg-fg px-3 text-xs text-ink transition-transform duration-150 active:scale-[0.96] disabled:opacity-60"
          >
            {locating ? "FIXING POSITION..." : you ? "REFRESH GPS FIX" : "FIX MY POSITION"}
          </button>
          <p className="mt-2 text-2xs text-dim">
            {you
              ? `LOCK ${fmtCoord(you)}`
              : "NO GPS YET - DISTANCES FROM BRAMA PORTOWA (CITY ZERO)"}
          </p>
          {locError && <p className="mt-1 text-2xs text-fg">{locError}</p>}
          {nearest && (
            <p className="mt-2 text-xs">
              NEAREST SHELTER: {nearest.name} // {fmtKm(haversineKm(origin, nearest))} //{" "}
              {walkMin(haversineKm(origin, nearest))} MIN WALK
            </p>
          )}
        </div>
        <SiteList
          sites={ranked}
          selectedId={selectedId}
          origin={origin}
          onSelect={onSelect}
        />
      </section>
      <aside className="max-h-[46vh] overflow-y-auto lg:max-h-none lg:w-[22rem] lg:shrink-0">
        <Detail site={selected} origin={origin} onCopy={onCopy} copied={copied} />
      </aside>
    </div>
  );
}

function SiteList({
  sites,
  selectedId,
  origin,
  onSelect,
}: {
  sites: Site[];
  selectedId: string;
  origin: Coord;
  onSelect: (id: string) => void;
}) {
  if (sites.length === 0) {
    return (
      <p className="p-4 text-xs text-dim">NO SITES MATCH THIS FILTER.</p>
    );
  }
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto">
      {sites.map((s, i) => {
        const km = haversineKm(origin, s);
        const on = s.id === selectedId;
        return (
          <li key={s.id} className="border-b border-line">
            <button
              type="button"
              onClick={() => onSelect(s.id)}
              className={cn(
                "flex min-h-12 w-full items-baseline gap-2 px-3 py-2 text-left text-xs transition-colors duration-150",
                on ? "bg-fg text-ink" : "hover:bg-hl",
              )}
            >
              <span className={cn("w-8 shrink-0 tabular-nums", on ? "text-ink" : "text-dim")}>
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  {s.glyph} {s.name}
                </span>
                <span className={cn("block truncate text-2xs", on ? "text-ink/80" : "text-dim")}>
                  {s.district}
                  {s.capacity ? `  ${s.capacity} PAX` : ""}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">
                {fmtKm(km)}
                <span className={cn("block text-right text-2xs", on ? "text-ink/80" : "text-dim")}>
                  {walkMin(km)} MIN
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Detail({
  site,
  origin,
  onCopy,
  copied,
}: {
  site: Site;
  origin: Coord;
  onCopy: (s: Site) => void;
  copied: boolean;
}) {
  const km = haversineKm(origin, site);
  const maps = `https://www.google.com/maps/dir/?api=1&destination=${site.lat},${site.lng}`;
  return (
    <article className="p-3 text-xs">
      <p className="text-2xs text-dim">
        [{site.glyph}] {site.layer} // {site.district}
      </p>
      <h2 className="mt-1 text-sm leading-snug text-balance">{site.name}</h2>
      <p className="mt-2 text-dim">{site.address}</p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
        <dt className="text-dim">FIX</dt>
        <dd>{fmtCoord(site)}</dd>
        <dt className="text-dim">RANGE</dt>
        <dd>
          {fmtKm(km)} / {walkMin(km)} MIN WALK
        </dd>
        {site.status && (
          <>
            <dt className="text-dim">STATUS</dt>
            <dd>{STATUS_LABEL[site.status]}</dd>
          </>
        )}
        {site.kind && (
          <>
            <dt className="text-dim">TYPE</dt>
            <dd>{KIND_LABEL[site.kind]}</dd>
          </>
        )}
        {site.capacity != null && (
          <>
            <dt className="text-dim">CAP</dt>
            <dd>{site.capacity} PAX</dd>
          </>
        )}
        {site.depthM != null && (
          <>
            <dt className="text-dim">DEPTH</dt>
            <dd>{site.depthM} M</dd>
          </>
        )}
      </dl>
      {site.entrance && (
        <p className="mt-3">
          <span className="text-dim">ENTRY: </span>
          {site.entrance}
        </p>
      )}
      <p className="mt-2 text-pretty">{site.note}</p>
      <pre className="mt-4 overflow-x-auto border border-line p-3 text-2xs leading-snug text-fg">
{`+-- ID CARD ------------------+
| ${site.name.slice(0, 26).padEnd(26)} |
| ${fmtCoord(site).padEnd(26)} |
| ${`${site.capacity ? site.capacity + " PAX" : site.layer}  ${site.depthM ? site.depthM + "M" : ""}`.trim().slice(0, 26).padEnd(26)} |
+-----------------------------+`}
      </pre>
      <div className="mt-3 flex flex-col gap-2">
        <a
          href={maps}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 items-center justify-center border border-line bg-fg px-3 text-center text-xs text-ink transition-transform duration-150 active:scale-[0.96]"
        >
          NAVIGATE
        </a>
        <button
          type="button"
          onClick={() => onCopy(site)}
          className="min-h-11 border border-line bg-bg px-3 text-xs text-fg hover:bg-hl"
        >
          {copied ? "COPIED" : "COPY COORDINATES"}
        </button>
      </div>
    </article>
  );
}

function AidPane() {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
      <h2 className="text-sm">EMERGENCY NUMBERS</h2>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PHONES.map((p) => (
          <a
            key={p.n}
            href={`tel:${p.n}`}
            className="flex min-h-16 flex-col items-center justify-center border border-line hover:bg-hl"
          >
            <span className="text-lg tabular-nums">{p.n}</span>
            <span className="text-2xs text-dim">{p.label}</span>
          </a>
        ))}
      </div>
      <h2 className="mt-6 text-sm">SIREN CODES</h2>
      <ul className="mt-2 space-y-2">
        {SIREN_CODES.map((s) => (
          <li key={s.id} className="border border-line p-3">
            <p className="text-xs">{s.title}</p>
            <p className="mt-1 text-xs text-pretty text-dim">{s.body}</p>
          </li>
        ))}
      </ul>
      <h2 className="mt-6 text-sm">FIRST AID</h2>
      <ul className="mt-2 space-y-2">
        {AID.map((s) => (
          <li key={s.id} className="border border-line p-3">
            <p className="text-xs">{s.title}</p>
            <p className="mt-1 text-xs text-pretty text-dim">{s.body}</p>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-2xs text-dim">RADIO SZCZECIN 92.0 FM // KEEP A BATTERY SET</p>
    </div>
  );
}

function InfoPane() {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 text-xs sm:p-4">
      <h2 className="text-sm">WHAT THIS IS</h2>
      <p className="mt-2 max-w-prose text-pretty leading-normal text-dim">
        A SMALLER ENGLISH-ONLY GRID OF SZCZECIN UNDERGROUND COVER. 22 SHELTERS,
        PLUS WATER, HOSPITALS, RIVER BRIDGES AND SIRENS. ALL DATA LIVES ON THIS
        DEVICE. NO ACCOUNT. NO TILE SERVER.
      </p>
      <h2 className="mt-5 text-sm">KEYS</h2>
      <pre className="mt-2 text-2xs leading-relaxed text-dim">{`1-5   SWITCH TAB
/     SEARCH
G     GPS FIX
UP/DN STEP THROUGH LIST`}</pre>
      <h2 className="mt-5 text-sm">LEGEND</h2>
      <pre className="mt-2 text-2xs leading-relaxed text-dim">{`S  CIVIL SHELTER / BUNKER / PARKING
W  OLIGOCENE / EMERGENCY WATER
H  HOSPITAL / TRAUMA
B  EVACUATION BRIDGE
!  CIVIL DEFENSE SIREN
#  SELECTED SITE
@  YOUR GPS FIX
~  ODER RIVER`}</pre>
      <h2 className="mt-5 text-sm">DISCLAIMER</h2>
      <p className="mt-2 max-w-prose text-pretty leading-normal text-dim">
        INDEPENDENT PUBLIC-INTEREST MAP. NOT AN OFFICIAL CIVIL DEFENSE SYSTEM.
        CAPACITY AND ACCESS CAN CHANGE. VERIFY THE ENTRANCE ON SITE. IN AN
        ALARM, HARD COVER BEATS A PERFECT PIN.
      </p>
    </div>
  );
}

function LayerBtn({
  on,
  onClick,
  label,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "min-h-9 border px-2 text-2xs tracking-wider sm:text-xs",
        on ? "border-fg bg-fg text-ink" : "border-line text-fg hover:bg-hl",
      )}
    >
      {label}
    </button>
  );
}

function Footer() {
  return (
    <footer className="relative z-10 border-t border-line px-3 py-2 text-2xs text-dim sm:px-4">
      <p className="flex flex-wrap justify-between gap-x-4 gap-y-1">
        <span>112 ALL SERVICES</span>
        <span className="hidden sm:inline">G=FIX / =FIND 1-5=TAB</span>
        <span>EN // BLACKOUT READY</span>
      </p>
    </footer>
  );
}
