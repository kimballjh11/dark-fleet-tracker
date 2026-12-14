/** Small, dependency-free logistic regression used to fit indicator weights. Weights are kept at zero or above so an indicator can only add risk. */

export interface Fit { intercept: number; weights: number[] }

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));

/** Projected gradient descent on the L2-penalised log loss. Positives are re-weighted so both classes count equally. */
export function fitLogistic(x: readonly number[][], y: readonly number[], { l2 = 1, iterations = 4000, rate = 0.5 } = {}): Fit {
  const n = x.length, k = x[0]?.length ?? 0, pos = y.reduce((a, b) => a + b, 0), neg = n - pos;
  if (!n || !pos || !neg) throw new Error("need both classes to fit");
  const cw = (v: number): number => (v ? n / (2 * pos) : n / (2 * neg));
  let b = Math.log(pos / neg);
  const w = new Array<number>(k).fill(0);
  for (let it = 0; it < iterations; it++) {
    const g = new Array<number>(k).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      const xi = x[i] as number[], yi = y[i] as number;
      let z = b;
      for (let j = 0; j < k; j++) z += (w[j] as number) * (xi[j] as number);
      const e = (sigmoid(z) - yi) * cw(yi);
      gb += e;
      for (let j = 0; j < k; j++) g[j] = (g[j] as number) + e * (xi[j] as number);
    }
    const step = rate / Math.sqrt(1 + it / 200);
    b -= (step * gb) / n;
    for (let j = 0; j < k; j++) w[j] = Math.max(0, (w[j] as number) - step * ((g[j] as number) / n + (l2 * (w[j] as number)) / n));
  }
  return { intercept: b, weights: w };
}

export const predict = (f: Fit, xi: readonly number[]): number => f.weights.reduce((z, w, j) => z + w * (xi[j] ?? 0), f.intercept);

/** Probability that a random positive outranks a random negative; ties count half. */
export function auc(scores: readonly number[], y: readonly number[]): number {
  const idx = scores.map((s, i) => [s, y[i] as number] as const).sort((a, b) => a[0] - b[0]);
  let rank = 0, sumPos = 0, pos = 0;
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j < idx.length && (idx[j] as readonly [number, number])[0] === (idx[i] as readonly [number, number])[0]) j++;
    const avg = (i + 1 + j) / 2;
    for (let t = i; t < j; t++) if ((idx[t] as readonly [number, number])[1]) { sumPos += avg; pos++; }
    rank = j; i = j;
  }
  const neg = rank - pos;
  return pos && neg ? (sumPos - (pos * (pos + 1)) / 2) / (pos * neg) : 0.5;
}

/** Stratified k-fold cross-validated AUC, with a fixed seed so results are reproducible. */
export function crossValidatedAuc(x: readonly number[][], y: readonly number[], folds = 5, opts: Parameters<typeof fitLogistic>[2] = {}, seed = 7): number {
  let s = seed;
  const rand = (): number => ((s = (s * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648);
  const fold = y.map(() => 0), next = [0, 0];
  const order = y.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)), t = order[i] as number; order[i] = order[j] as number; order[j] = t; }
  for (const i of order) { const c = y[i] as number; fold[i] = (next[c] as number) % folds; next[c] = (next[c] as number) + 1; }
  const out = new Array<number>(y.length).fill(0);
  for (let f = 0; f < folds; f++) {
    const tr = y.map((_, i) => i).filter((i) => fold[i] !== f), te = y.map((_, i) => i).filter((i) => fold[i] === f);
    const m = fitLogistic(tr.map((i) => x[i] as number[]), tr.map((i) => y[i] as number), opts);
    for (const i of te) out[i] = predict(m, x[i] as number[]);
  }
  return auc(out, y);
}
