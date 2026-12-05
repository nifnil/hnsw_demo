export class Vec<C extends number[]> {
  private readonly _coords: Readonly<C>;

  constructor(...coords: C) {
    this._coords = Object.freeze(coords);
  }

  get coords(): Readonly<C> {
    return this._coords;
  }

  get dimension(): C["length"] {
    return this._coords.length;
  }

  dot(other: Vec<number[]>): number {
    if (this.dimension !== other.dimension) {
      throw new RangeError("Dimension mismatch");
    }
    let sum = 0;
    for (let i = 0; i < this.dimension; i++) {
      sum += this._coords[i]! * other.coords[i]!;
    }
    return sum;
  }

  norm(): number {
    return Math.sqrt(this.dot(this));
  }

  cosineSimilarity(other: Vec<number[]>): number {
    if (this.dimension !== other.dimension) {
      throw new RangeError("Dimension mismatch");
    }
    return this.dot(other) / (this.norm() * other.norm());
  }

  euclideanDistance(
    other: Vec<number[]> & {
      readonly dimension: C["length"];
    },
  ): number {
    if (this.dimension !== other.dimension) {
      throw new RangeError("Dimension mismatch");
    }

    return Math.hypot(
      ...this._coords.map((coord, index) => coord - other._coords[index]!),
    );
  }

  squaredEuclideanDistance(
    other: Vec<number[]> & {
      readonly dimension: C["length"];
    },
  ): number {
    if (this.dimension !== other.dimension) {
      throw new RangeError("Dimension mismatch");
    }

    let sum = 0;

    for (let i = 0; i < this.dimension; i++) {
      const diff = this._coords[i]! - other.coords[i]!;
      sum += diff * diff;
    }

    return sum;
  }
}

class Heap<T> {
  constructor(private readonly _compare: (a: T, b: T) => number) {}

  private readonly _heap: T[] = [];

  get size(): number {
    return this._heap.length;
  }

  peek(): T | undefined {
    return this._heap[0];
  }

  push(item: T): void {
    this._heap.push(item);
    this._heapifyUp(this._heap.length - 1);
  }

  pop(): T | undefined {
    if (this._heap.length === 0) return undefined;
    const root = this._heap[0];
    const last = this._heap.pop()!;
    if (this._heap.length > 0) {
      this._heap[0] = last;
      this._heapifyDown(0);
    }
    return root;
  }

  get heap(): readonly T[] {
    return this._heap.slice();
  }

  private _heapifyUp(index: number): void {
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this._compare(this._heap[index]!, this._heap[parent]!) < 0) {
        [this._heap[index], this._heap[parent]] = [
          this._heap[parent]!,
          this._heap[index]!,
        ];
        index = parent;
      } else {
        break;
      }
    }
  }

  private _heapifyDown(index: number): void {
    const length = this._heap.length;
    while (true) {
      const left = 2 * index + 1;
      const right = 2 * index + 2;
      let smallest = index;
      if (
        left < length &&
        this._compare(this._heap[left]!, this._heap[smallest]!) < 0
      ) {
        smallest = left;
      }
      if (
        right < length &&
        this._compare(this._heap[right]!, this._heap[smallest]!) < 0
      ) {
        smallest = right;
      }
      if (smallest !== index) {
        [this._heap[index], this._heap[smallest]] = [
          this._heap[smallest]!,
          this._heap[index]!,
        ];
        index = smallest;
      } else {
        break;
      }
    }
  }
}

class HnswNode<C extends number[]> {
  constructor(
    public readonly id: number,
    public readonly vec: Vec<C>,
    public neighbors: number[][] = [],
  ) {}

  get level(): number {
    return this.neighbors.length - 1;
  }
}

// interface Candidate<C extends number[]> {
//   node: HnswNode<C>;
//   distance: number;
// }

export class Hnsw<C extends number[]> {
  private m: number = 16;
  private efSearch: number = 10;
  private efConstruction: number = 200;
  private nodeMap: Map<number, HnswNode<C>> = new Map();
  private entryPoint: HnswNode<C> | null = null;

  private _closerToQuery(
    query: Vec<C>,
    a: HnswNode<C>,
    b: HnswNode<C>,
  ): number {
    const distA = a.vec.euclideanDistance(query);
    const distB = b.vec.euclideanDistance(query);
    return distA - distB;
  }

  private _randomLevel(): number {
    let level = 0;
    while (Math.random() < 1 / this.m) {
      level++;
    }
    return level;
  }

  private _searchLayer(
    entryPoint: HnswNode<C>,
    query: Vec<C>,
    level: number,
    ef: number,
  ): HnswNode<C>[] {
    const visited = new Set<number>();

    const candidates = new Heap<HnswNode<C>>((a, b) =>
      this._closerToQuery(query, a, b),
    );

    const results = new Heap<HnswNode<C>>((a, b) =>
      this._closerToQuery(query, b, a),
    );

    candidates.push(entryPoint);
    results.push(entryPoint);
    visited.add(entryPoint.id);

    while (candidates.size > 0) {
      const current = candidates.pop()!;
      const furthest = results.peek()!;

      if (
        results.size >= ef &&
        this._closerToQuery(query, current, furthest) > 0
      ) {
        break;
      }

      for (const neighborId of current.neighbors[level]!) {
        if (visited.has(neighborId)) continue;

        visited.add(neighborId);

        const neighbor = this.nodeMap.get(neighborId)!;

        if (
          results.size < ef ||
          this._closerToQuery(query, neighbor, results.peek()!) < 0
        ) {
          candidates.push(neighbor);
          results.push(neighbor);

          if (results.size > ef) {
            results.pop();
          }
        }
      }
    }
    return [...results.heap].sort((a, b) => this._closerToQuery(query, a, b));
  }

  private _selectNeighbors(
    query: Vec<C>,
    candidates: readonly HnswNode<C>[],
    limit: number,
  ): HnswNode<C>[] {
    const sorted = [...candidates].sort((a, b) =>
      this._closerToQuery(query, a, b),
    );

    const selected: HnswNode<C>[] = [];

    for (const candidate of sorted) {
      if (selected.length >= limit) break;

      const distanceToQuery = candidate.vec.euclideanDistance(query);

      const accepted = selected.every(
        (neighbor) =>
          candidate.vec.euclideanDistance(neighbor.vec) > distanceToQuery,
      );

      if (accepted) {
        selected.push(candidate);
      }
    }

    return selected;
  }

  private _connectNeighbors(
    node: HnswNode<C>,
    neighbors: readonly HnswNode<C>[],
    level: number,
  ): void {
    const maxDegree = level === 0 ? 2 * this.m : this.m;

    node.neighbors[level] = neighbors.map((neighbor) => neighbor.id);

    for (const neighbor of neighbors) {
      const adjacency = neighbor.neighbors[level]!;

      adjacency.push(node.id);

      // if (adjacency.length > maxDegree) {
        const candidates = adjacency.map((id) => this.nodeMap.get(id)!);

        neighbor.neighbors[level] = this._selectNeighbors(
          neighbor.vec,
          candidates,
          maxDegree,
        ).map((n) => n.id);
      // }
    }
  }

  searchHnsw(query: Vec<C>, k: number = 1): HnswNode<C>[] {
    if (k <= 0 || !Number.isInteger(k)) {
      throw new RangeError("Invalid k");
    }

    if (this.entryPoint === null) return [];
    let current = this.entryPoint;
    for (let level = current.level; level > 0; level--) {
      current = this._searchLayer(current, query, level, 1)[0]!;
    }
    return this._searchLayer(
      current,
      query,
      0,
      Math.max(this.efSearch, k),
    ).slice(0, k);
  }

  insertHnsw(query: Vec<C>): HnswNode<C> {
    const level = this._randomLevel();

    const newNode = new HnswNode<C>(
      this.nodeMap.size,
      query,
      Array.from({ length: level + 1 }, () => []),
    );

    this.nodeMap.set(newNode.id, newNode);

    // 第一个节点
    if (this.entryPoint === null) {
      this.entryPoint = newNode;
      return newNode;
    }

    let current = this.entryPoint;
    const maxLevel = this.entryPoint.level;

    // 阶段一：高层贪心搜索
    for (let l = maxLevel; l > level; l--) {
      const results = this._searchLayer(current, query, l, 1);

      current = results[0]!;
    }

    // 阶段二：搜索、筛选、连接、裁剪
    for (let l = Math.min(maxLevel, level); l >= 0; l--) {
      const candidates = this._searchLayer(
        current,
        query,
        l,
        this.efConstruction,
      );

      const selected = this._selectNeighbors(query, candidates, this.m);

      this._connectNeighbors(newNode, selected, l);

      current = candidates[0]!;
    }

    // 阶段三：更新全局入口
    if (level > maxLevel) {
      this.entryPoint = newNode;
    }

    return newNode;
  }

  exportGraph() {
    return {
      entryPoint: this.entryPoint?.id ?? null,
      maxLevel: this.entryPoint?.level ?? -1,

      nodes: Array.from(this.nodeMap.values(), (node) => ({
        id: node.id,
        coords: [...node.vec.coords],
        level: node.level,
        neighbors: node.neighbors.map((layer) => [...layer]),
      })),
    };
  }
}
