/** Filtered determinant signs on the actual binary64 coordinates. The fallback
 * uses integers at a common dyadic exponent, never rounded intersection points.
 * Conservative filters include a subnormal guard; uncertain/overflowed results
 * always take the bounded exact path. No geometric epsilon is introduced. */
export type Point3 = [number, number, number];
type Dyadic = { n: bigint; e: number };
const bits = new DataView(new ArrayBuffer(8));
function dyadic(x: number): Dyadic {
  if (!Number.isFinite(x)) throw Error('Nonfinite physical coordinate.');
  bits.setFloat64(0, x);
  const hi = bits.getUint32(0), lo = bits.getUint32(4);
  const exp = (hi >>> 20) & 2047;
  const n = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  return { n: (hi >>> 31 ? -1n : 1n) * (exp ? n | (1n << 52n) : n), e: exp ? exp - 1075 : -1074 };
}
const sign = (n: bigint) => n > 0n ? 1 : n < 0n ? -1 : 0;
// Let u=EPSILON/2 and gamma(n)=n*u/(1-n*u). With normal finite
// intermediates, each orient2 term has at most three rounding operations
// (two differences and one product); orient3 terms have five. Summing adds
// at most one / five operations respectively. Thus gamma(4) / gamma(10)
// times the absolute term sum bounds the determinant error (allowing also
// for rounding of that sum and of the bound). 16*EPSILON / 64*EPSILON are
// conservative overestimates. The difference-range guards keep every
// nonzero product normal and finite; outside those ranges we compute exact
// integers. The 1e-280 check also excludes a subnormal/cancelled result.
export function exactPredicateContext(limit = 1000000) {
  let fallbacks = 0;
  // Only uncertain queries are cached. Number.toString uniquely identifies a
  // finite binary64 value, except signed zero which is the same exact rational.
  // Same ordered coordinates therefore imply the same determinant sign.
  // FIFO storage is bounded independently of mesh size; eviction recomputes
  // normally and consumes the original fallback allowance, never resets it.
  const cache = new Map<string, number>(), keys = new Array<string>(32768);
  let cursor = 0;
  function cachedSign(values: number[], calculate: () => number) {
    const key = values.length + ':' + values.join(',');
    const previous = cache.get(key);
    if (previous !== undefined) return previous;
    const result = calculate();
    if (cache.size === keys.length) cache.delete(keys[cursor]);
    cache.set(key, result); keys[cursor] = key; cursor = (cursor + 1) % keys.length;
    return result;
  }
  function integers(values: number[]) {
    if (++fallbacks > limit) throw Error('Exact surface predicate work budget exceeded; no export generated.');
    const ds = values.map(dyadic);
    const e = Math.min(...ds.filter(d => d.n !== 0n).map(d => d.e), 0);
    return ds.map(d => d.n === 0n ? 0n : d.n << BigInt(d.e - e));
  }
  function orient2(a: number[], b: number[], c: number[]) {
    if ([a,b].some(p=>p[0]===c[0]&&p[1]===c[1]) || a[0]===b[0]&&a[1]===b[1]) return 0;
    if ([0,1].some(k=>a[k]===b[k]&&a[k]===c[k])) return 0;
    const l = (a[0]-c[0])*(b[1]-c[1]), r = (a[1]-c[1])*(b[0]-c[0]), d = l-r;
    const bound = 16*Number.EPSILON*(Math.abs(l)+Math.abs(r));
    if ([a[0]-c[0],a[1]-c[1],b[0]-c[0],b[1]-c[1]].every(x=>x===0||Math.abs(x)>=1e-140&&Math.abs(x)<=1e140) && Number.isFinite(d) && Math.abs(d) > Math.max(bound, 1e-280)) return Math.sign(d);
    return cachedSign([...a,...b,...c], () => { const [ax,ay,bx,by,cx,cy] = integers([...a,...b,...c]);
    return sign((ax-cx)*(by-cy)-(ay-cy)*(bx-cx)); });
  }
  function orient3(a: Point3, b: Point3, c: Point3, d: Point3) {
    // These equal-coordinate planes are exact, and common in extruded meshes.
    if ([0,1,2].some(k => a[k]===b[k] && a[k]===c[k] && a[k]===d[k])) return 0;
    if ([a,b,c].some(p => p.every((v,k) => v===d[k]))) return 0;
    // Equal rows imply an exactly zero determinant. Coordinate-plane and d
    // cases above are more common; these remaining pairs use no allocations.
    if (a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2] ||
        a[0]===c[0]&&a[1]===c[1]&&a[2]===c[2] ||
        b[0]===c[0]&&b[1]===c[1]&&b[2]===c[2]) return 0;
    const u=a.map((v,k)=>v-d[k]),v=b.map((v,k)=>v-d[k]),w=c.map((v,k)=>v-d[k]);
    const terms=[u[0]*v[1]*w[2],u[1]*v[2]*w[0],u[2]*v[0]*w[1],-u[2]*v[1]*w[0],-u[1]*v[0]*w[2],-u[0]*v[2]*w[1]];
    const det=terms.reduce((s,x)=>s+x,0), bound=64*Number.EPSILON*terms.reduce((s,x)=>s+Math.abs(x),0);
    if ([...u,...v,...w].every(x=>x===0||Math.abs(x)>=1e-90&&Math.abs(x)<=1e90) && Number.isFinite(det) && Math.abs(det)>Math.max(bound,1e-280)) return Math.sign(det);
    return cachedSign([...a,...b,...c,...d], () => { const ns=integers([...a,...b,...c,...d]);
    const x=ns.slice(0,3).map((n,k)=>n-ns[9+k]), y=ns.slice(3,6).map((n,k)=>n-ns[9+k]), z=ns.slice(6,9).map((n,k)=>n-ns[9+k]);
    return sign(x[0]*(y[1]*z[2]-y[2]*z[1])-x[1]*(y[0]*z[2]-y[2]*z[0])+x[2]*(y[0]*z[1]-y[1]*z[0])); });
  }
  return {orient2,orient3,get fallbacks(){return fallbacks;}};
}
