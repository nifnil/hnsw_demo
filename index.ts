import { mountHnswVisualizer } from "./visualizer";
import "./visualizer.css";

// 根据实际路径导入
import { Hnsw, Vec } from "./hnsw";

const hnsw = new Hnsw<[number, number]>();

// 生成 450 个二维随机向量
for (let i = 0; i < 450; i++) {
  hnsw.insertHnsw(
    new Vec(Math.random(), Math.random())
  );
}

mountHnswVisualizer(
  document.getElementById("app")!,
  {
    graph: hnsw.exportGraph(),

    search: ([x, y], k) =>
      hnsw
        .searchHnsw(new Vec(x, y), k)
        .map(n => n.id),

    k: 10,
  },
);