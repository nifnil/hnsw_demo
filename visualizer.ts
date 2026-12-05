export interface GraphNode {
  id: number;
  coords: readonly number[];
  level?: number;
  neighbors: readonly (readonly number[])[];
}
export interface Graph {
  entryPoint: number | null;
  maxLevel: number;
  nodes: readonly GraphNode[];
}
export interface Options {
  graph: Graph;
  search: (point: [number, number], k: number) => readonly number[];
  k?: number;
}
export function mountHnswVisualizer(root: HTMLElement, options: Options) {
  const { graph, search } = options;
  const nodes = graph.nodes;
  if (
    nodes.some((n) => n.coords.length !== 2 || !n.coords.every(Number.isFinite))
  )
    throw new Error("Expected finite 2D vectors");
  const byId = new Map(nodes.map((n) => [n.id, n]));
  root.innerHTML = `<div class="hv-toolbar"><label>Layer <select data-layer></select></label><label>K <input data-k type="number" min="1" max="1000" value="${options.k ?? 10}"></label><button data-reset>重置视图</button><label><input data-arrows type="checkbox">显示方向</label></div><canvas></canvas><div class="hv-legend">蓝：节点　橙：入口　绿：检索结果　紫圈：真实近邻　黄：选中节点　青：出边　粉：入边</div><pre data-stats></pre><div class="hv-legend">点击节点查看邻接关系；点击空白查询；拖动平移；滚轮缩放。</div>`;
  root.classList.add("hv");
  const el = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const canvas = el<HTMLCanvasElement>("canvas"),
    ctx = canvas.getContext("2d")!;
  const select = el<HTMLSelectElement>("[data-layer]"),
    kInput = el<HTMLInputElement>("[data-k]");
  for (let l = 0; l <= Math.max(0, graph.maxLevel); l++)
    select.add(new Option(`L${l}`, String(l)));
  let layer = 0,
    selected: number | null = null,
    query: [number, number] | null = null,
    actual = new Set<number>(),
    exact = new Set<number>(),
    queryMs = 0;
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.coords[0]!);
    maxX = Math.max(maxX, n.coords[0]!);
    minY = Math.min(minY, n.coords[1]!);
    maxY = Math.max(maxY, n.coords[1]!);
  }
  if (!nodes.length) {
    minX = minY = 0;
    maxX = maxY = 1;
  }
  const center = [(minX + maxX) / 2, (minY + maxY) / 2],
    extent = Math.max(maxX - minX, maxY - minY, 1e-9);
  let zoom = 1,
    dx = 0,
    dy = 0,
    w = 1,
    h = 1;
  const scale = () => ((Math.min(w, h) * 0.85) / extent) * zoom;
  const xy = (p: readonly number[]): [number, number] => [
    w / 2 + dx + (p[0]! - center[0]!) * scale(),
    h / 2 + dy - (p[1]! - center[1]!) * scale(),
  ];
  const inverse = (x: number, y: number): [number, number] => [
    center[0]! + (x - w / 2 - dx) / scale(),
    center[1]! - (y - h / 2 - dy) / scale(),
  ];
  const visible = () => nodes.filter((n) => n.neighbors.length > layer);
  function line(
    a: GraphNode,
    b: GraphNode,
    color: string,
    width: number,
    arrow: boolean,
  ) {
    const [x, y] = xy(a.coords) as [number, number],
      [u, v] = xy(b.coords) as [number, number];
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
    if (arrow) {
      const t = Math.atan2(v - y, u - x),
        px = x + (u - x) * 0.72,
        py = y + (v - y) * 0.72;
      ctx.beginPath();
      ctx.moveTo(px - 7 * Math.cos(t - 0.5), py - 7 * Math.sin(t - 0.5));
      ctx.lineTo(px, py);
      ctx.lineTo(px - 7 * Math.cos(t + 0.5), py - 7 * Math.sin(t + 0.5));
      ctx.stroke();
    }
  }
  function draw() {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#101827";
    ctx.fillRect(0, 0, w, h);
    const ns = visible();
    const arrows = el<HTMLInputElement>("[data-arrows]").checked;
    const out = new Set(
      selected === null ? [] : (byId.get(selected)?.neighbors[layer] ?? []),
    );
    const incoming = ns.filter(
      (n) => selected !== null && n.neighbors[layer]!.includes(selected),
    );
    for (const n of ns)
      for (const id of n.neighbors[layer]!) {
        const b = byId.get(id);
        if (b && b.neighbors.length > layer)
          line(n, b, "#62758b55", 0.8, arrows);
      }
    if (selected !== null) {
      const a = byId.get(selected)!;
      for (const id of out) {
        const b = byId.get(id);
        if (b) line(a, b, "#22d3ee", 2, true);
      }
      for (const n of incoming) line(n, a, "#f472b6", 1.5, true);
    }
    for (const n of ns) {
      const [x, y] = xy(n.coords);
      ctx.beginPath();
      ctx.arc(
        x,
        y,
        n.id === selected ? 7 : actual.has(n.id) ? 5 : 3,
        0,
        2 * Math.PI,
      );
      ctx.fillStyle =
        n.id === selected
          ? "#facc15"
          : actual.has(n.id)
            ? "#4ade80"
            : n.id === graph.entryPoint
              ? "#fb923c"
              : "#60a5fa";
      ctx.fill();
      if (exact.has(n.id)) {
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, 2 * Math.PI);
        ctx.strokeStyle = "#c084fc";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    if (query) {
      const [x, y] = xy(query);
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 8, y);
      ctx.lineTo(x + 8, y);
      ctx.moveTo(x, y - 8);
      ctx.lineTo(x, y + 8);
      ctx.stroke();
    }
    const degrees = ns.map((n) => n.neighbors[layer]!.length);
    let max = 0,
      sum = 0;
    for (const d of degrees) {
      max = Math.max(max, d);
      sum += d;
    }
    let info = `L${layer} | 节点 ${ns.length} | 平均出度 ${(sum / Math.max(1, ns.length)).toFixed(2)} | 最大出度 ${max}`;
    if (selected !== null)
      info += `\n节点 ${selected} | 出度 ${out.size} | 入度 ${incoming.length}\n出边: ${[...out].join(", ")}\n入边: ${incoming.map((n) => n.id).join(", ")}`;
    if (query)
      info += `\nQuery (${query.map((x) => x.toFixed(4)).join(", ")}) | Recall@${exact.size}: ${exact.size ? ((100 * [...actual].filter((id) => exact.has(id)).length) / exact.size).toFixed(1) : "100"}% | 查询 ${queryMs.toFixed(3)} ms\nHNSW: ${[...actual].join(", ")}\nExact: ${[...exact].join(", ")}`;
    el<HTMLElement>("[data-stats]").textContent = info;
  }
  function run() {
    if (!query) return;
    const k = Math.max(
      1,
      Math.min(nodes.length || 1, Math.floor(Number(kInput.value) || 1)),
    );
    const start = performance.now();
    actual = new Set(search(query, k));
    queryMs = performance.now() - start;
    const [x, y] = query;
    exact = new Set(
      nodes
        .map((n) => ({
          id: n.id,
          d: (n.coords[0]! - x) ** 2 + (n.coords[1]! - y) ** 2,
        }))
        .sort((a, b) => a.d - b.d || a.id - b.id)
        .slice(0, k)
        .map((n) => n.id),
    );
    draw();
  }
  function resize() {
    const r = canvas.getBoundingClientRect();
    w = Math.max(1, r.width);
    h = Math.max(1, r.height);
    const dpr = devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  select.onchange = () => {
    layer = Number(select.value);
    selected = null;
    draw();
  };
  kInput.onchange = run;
  el<HTMLInputElement>("[data-arrows]").onchange = draw;
  el<HTMLButtonElement>("[data-reset]").onclick = () => {
    zoom = 1;
    dx = dy = 0;
    draw();
  };
  let drag: {
    x: number;
    y: number;
    dx: number;
    dy: number;
    moved: boolean;
  } | null = null;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, dx, dy, moved: false };
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const x = e.clientX - drag.x,
      y = e.clientY - drag.y;
    if (Math.hypot(x, y) > 4) drag.moved = true;
    if (drag.moved) {
      dx = drag.dx + x;
      dy = drag.dy + y;
      draw();
    }
  };
  canvas.onpointercancel = () => {
    drag = null;
  };
  canvas.onpointerup = (e) => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (moved) return;
    const r = canvas.getBoundingClientRect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top;
    let hit: GraphNode | undefined,
      best = 9;
    for (const n of visible()) {
      const [u, v] = xy(n.coords),
        d = Math.hypot(x - u, y - v);
      if (d < best) {
        hit = n;
        best = d;
      }
    }
    if (hit) {
      selected = hit.id;
      draw();
    } else {
      selected = null;
      query = inverse(x, y);
      run();
    }
  };
  canvas.addEventListener("wheel", wheel, { passive: false });
  function wheel(e: WheelEvent) {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top;
    const old = zoom;
    zoom = Math.max(0.15, Math.min(100, zoom * Math.exp(-e.deltaY * 0.001)));
    const f = zoom / old;
    dx = x - w / 2 - (x - w / 2 - dx) * f;
    dy = y - h / 2 - (y - h / 2 - dy) * f;
    draw();
  }
  resize();
  return {
    destroy() {
      observer.disconnect();
      canvas.removeEventListener("wheel", wheel);
      root.replaceChildren();
    },
  };
}
