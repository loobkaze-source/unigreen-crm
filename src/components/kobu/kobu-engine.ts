/**
 * Draws KOBU, the mascot, with plain WebGL 2 — no 3D library.
 *
 * The model comes from public/kobu/kobu.json (scripts/build-kobu-model.mjs).
 * Everything is uploaded once; expressions and joints are then worked out on
 * the graphics card, so a frame costs the page almost nothing. The only sums
 * done here per frame are 27 joints and the three leaves, which are springs.
 *
 * Model space: centimetres, Z up, KOBU faces -Y, feet at 0.
 */

type Vec = number[];

type RawPart = {
  n: string;
  /** How much of the body's lean carries this part: 1 for the head. */
  h: number;
  j?: number[];
  jw?: string;
  p: string;
  f: string;
  c: string[];
  e: number[];
  m: string;
  k: Partial<Record<Morph, string>>;
};

export type KobuData = {
  s: number;
  piv: Vec;
  lean: number;
  bones: number[][];
  leaves: number[][];
  top: number[][];
  tilt: number;
  poses: Record<string, Record<string, Vec>>;
  moves: Record<string, Record<string, Vec>>;
  parts: RawPart[];
};

const MORPHS = ["Blink", "HappyEyes", "MouthOpen", "Lean"] as const;
type Morph = (typeof MORPHS)[number];

/** 0..1 unless noted. Angles are radians. */
export type KobuPose = {
  blink: number;
  happy: number;
  mouth: number;
  /** -1..1, to either side. */
  lean: number;
  wave: number;
  /** -1..1, the waving hand. */
  swing: number;
  elbow: number;
  leg: number;
  /** -1..1, which leg is forward. */
  step: number;
  turn: number;
  headTurn: number;
  /** Positive looks down. */
  headNod: number;
  /** Centimetres off the ground. */
  hop: number;
  /** Positive squashes, negative stretches. */
  squash: number;
  breeze: number;
};

export const REST: KobuPose = {
  blink: 0, happy: 0, mouth: 0, lean: 0, wave: 0, swing: 0, elbow: 0, leg: 0, step: 0,
  turn: -0.3, headTurn: 0, headNod: 0, hop: 0, squash: 0, breeze: 0.3,
};

export const ease = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

// --- small vector and 3x3 (row by row) helpers -----------------------------
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const add = (a: Vec, b: Vec, k = 1) => a.map((v, i) => v + b[i] * k);
const unit = (v: Vec) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return v.map((x) => x / l);
};
const mv = (m: Vec, v: Vec) => [0, 1, 2].map((i) => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2]);
const mtv = (m: Vec, v: Vec) => [0, 1, 2].map((i) => m[i] * v[0] + m[i + 3] * v[1] + m[i + 6] * v[2]);
const mm = (a: Vec, b: Vec) => {
  const o: Vec = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[j + 3] + a[i * 3 + 2] * b[j + 6]);
  return o;
};
const rotX = (a: number) => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const rotY = (a: number) => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const rotZ = (a: number) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
/** The rotation that carries direction `a` onto `b`. */
const onto = (a: Vec, b: Vec) => {
  const [x, y, z] = cross(a, b);
  const d = dot(a, b);
  const k = 1 / (1 + Math.max(d, -0.99));
  return [d + k * x * x, k * x * y - z, k * x * z + y, k * x * y + z, d + k * y * y, k * y * z - x, k * x * z - y, k * y * z + x, d + k * z * z];
};

/** A rotation and a shift: x -> r·x + t. */
type Affine = { r: Vec; t: Vec };
const about = (r: Vec, p: Vec): Affine => ({ r, t: add(p, mv(r, p), -1) });
const chain = (a: Affine, b: Affine): Affine => ({ r: mm(a.r, b.r), t: add(mv(a.r, b.t), a.t) });
const apply = (a: Affine, p: Vec) => add(mv(a.r, p), a.t);
const undo = (a: Affine, p: Vec) => mtv(a.r, add(p, a.t, -1));

// --- 4x4, column by column, as WebGL wants them -----------------------------
const mat4 = ({ r, t }: Affine) =>
  new Float32Array([r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, t[0], t[1], t[2], 1]);
const mul4 = (a: Float32Array, b: Float32Array) => {
  const o = new Float32Array(16);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return o;
};
const look = (e: Vec, t: Vec) => {
  const z = unit(add(e, t, -1));
  const x = unit(cross([0, 0, 1], z));
  const y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
};
const ortho = (w: number, h: number, d: number) =>
  new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -1 / d, 0, 0, 0, 0, 1]);
const persp = (f: number, aspect: number, n: number, r: number) =>
  new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (r + n) / (n - r), -1, 0, 0, (2 * r * n) / (n - r), 0]);

// --- unpacking --------------------------------------------------------------
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const u16 = (s: string) => new Uint16Array(bytes(s).buffer);
const linear = (hex: string) =>
  [1, 3, 5].map((i) => ((parseInt(hex.slice(i, i + 2), 16) / 255 + 0.055) / 1.055) ** 2.4);

/** Smooth normals of a mesh of four-sided faces. */
function normalsOf(v: Float32Array, f: Uint16Array) {
  const n = new Float32Array(v.length);
  for (let i = 0; i < f.length; i += 4) {
    const [a, b, c, d] = [f[i] * 3, f[i + 1] * 3, f[i + 2] * 3, f[i + 3] * 3];
    const [x, y, z] = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]];
    const [X, Y, Z] = [v[d] - v[b], v[d + 1] - v[b + 1], v[d + 2] - v[b + 2]];
    const [r, s, t] = [y * Z - z * Y, z * X - x * Z, x * Y - y * X];
    for (const j of [a, b, c, d]) {
      n[j] += r;
      n[j + 1] += s;
      n[j + 2] += t;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

// --- shaders ----------------------------------------------------------------
const HEAD = "#version 300 es\nprecision highp float;precision highp sampler2DShadow;\n";
const DEFORM = `
layout(location=0) in vec3 P;layout(location=1) in vec3 N;layout(location=2) in vec4 C;
layout(location=3) in vec3 P0;layout(location=4) in vec3 P1;layout(location=5) in vec3 P2;layout(location=6) in vec3 P3;
layout(location=7) in vec3 N0;layout(location=8) in vec3 N1;layout(location=9) in vec3 N2;layout(location=10) in vec3 N3;
layout(location=11) in vec4 W;
uniform vec4 K;uniform mat4 B[4];uniform bool skinned;uniform mat4 M;
void deform(out vec3 p,out vec3 n){
  p=P+K.x*P0+K.y*P1+K.z*P2+K.w*P3;n=N+K.x*N0+K.y*N1+K.z*N2+K.w*N3;
  if(skinned){mat4 S=W.x*B[0]+W.y*B[1]+W.z*B[2]+W.w*B[3];p=(S*vec4(p,1.)).xyz;n=mat3(S)*n;}
  p=(M*vec4(p,1.)).xyz;n=normalize(mat3(M)*n);}`;
const LIT_V = `${DEFORM}uniform mat4 V,L;out vec3 n,w;out vec4 c,l;
void main(){deform(w,n);c=C;l=L*vec4(w+n*.35,1.);gl_Position=V*vec4(w,1.);}`;
const LIT_F = `in vec3 n,w;in vec4 c,l;uniform vec3 eye;uniform sampler2DShadow S;out vec4 o;
void main(){vec3 N=normalize(n),E=normalize(eye-w);vec3 q=l.xyz*.5+.5;float s=0.;
for(int i=-1;i<2;i++)for(int j=-1;j<2;j++)s+=texture(S,vec3(q.xy+vec2(i,j)/700.,q.z-.0025));s/=9.;
vec3 K=normalize(vec3(-.55,-.75,.75)),F=normalize(vec3(.8,-.55,.15)),R=normalize(vec3(.4,.85,.6));
float k=max(dot(N,K)*.8+.2,0.)*mix(.45,1.,s);vec3 a=mix(vec3(.47,.40,.39),vec3(.55,.54,.53),N.z*.5+.5);
vec3 li=a+k*vec3(.52,.5,.46)+max(dot(N,F),0.)*vec3(.12,.12,.14)+max(dot(N,R),0.)*vec3(.22,.21,.2);
float h=pow(max(dot(N,normalize(K+E)),0.),60.)*.10*s;vec3 r=c.rgb*mix(li,vec3(1.05),c.a)+h;
o=vec4(pow(clamp(r,0.,1.),vec3(1./2.2)),1.);}`;
const DEPTH_V = `${DEFORM}uniform mat4 L;void main(){vec3 p,n;deform(p,n);gl_Position=L*vec4(p,1.);}`;

const SHADOW = 1024;
/** Where the head turns on the neck. */
const NECK = [0, 0, 38];

type Part = {
  h: number;
  vao: WebGLVertexArrayObject;
  count: number;
  joints: number[] | null;
};

type Leaf = { ids: number[]; pts: Vec[]; seg: Vec[]; q: Vec[] | null; v: Vec[]; soft: number; phase: number };

export class KobuEngine {
  private gl: WebGL2RenderingContext;
  private lit: WebGLProgram;
  private depth: WebGLProgram;
  private at = new Map<WebGLProgram, Record<string, WebGLUniformLocation | null>>();
  private parts: Part[] = [];
  private soles: { v: Float32Array; w: Uint16Array; j: number[] }[] = [];
  private shadow: WebGLTexture;
  private target: WebGLFramebuffer;
  private light: Float32Array;
  private leaves: Leaf[];
  private bones: Affine[] = [];
  private last: KobuPose | null = null;
  private clock = 0;

  constructor(private canvas: HTMLCanvasElement, private data: KobuData) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, powerPreference: "low-power" });
    if (!gl) throw new Error("WebGL 2 is not available");
    this.gl = gl;
    this.lit = this.program(LIT_V, LIT_F);
    this.depth = this.program(DEPTH_V, "void main(){}");
    for (const p of data.parts) this.upload(p);

    const make = <T,>(x: T | null) => {
      if (!x) throw new Error("WebGL ran out of room");
      return x;
    };
    this.shadow = make(gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, this.shadow);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW, SHADOW, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.target = make(gl.createFramebuffer());
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadow, 0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.light = mul4(ortho(62, 62, 150), look([-55, -75, 130], [0, 0, 55]));

    this.leaves = data.leaves.map(([a, b, c, ...tip], n) => {
      const pts = [a, b, c].map((i) => data.bones[i].slice(1));
      pts.push(tip);
      return {
        ids: [a, b, c], pts, seg: [0, 1, 2].map((i) => add(pts[i + 1], pts[i], -1)),
        q: null, v: [], soft: [1, 0.88, 1.1][n], phase: n * 2.1,
      };
    });
  }

  /** Lets go of the graphics memory now rather than whenever the page is collected. */
  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private program(v: string, f: string) {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
      const s = gl.createShader(type);
      if (!s) throw new Error("WebGL context lost");
      gl.shaderSource(s, HEAD + src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "shader failed");
    const names = ["K", "B", "skinned", "M", "V", "L", "eye"];
    this.at.set(p, Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)])));
    return p;
  }

  private upload(d: RawPart) {
    const gl = this.gl;
    const { s } = this.data;
    const scaled = (b: string) => Float32Array.from(new Int16Array(bytes(b).buffer), (x) => x / s);
    const v = scaled(d.p);
    const f = u16(d.f);
    const n = normalsOf(v, f);
    const mats = bytes(d.m);
    const weights = d.jw ? u16(d.jw) : null;
    const colours = d.c.map(linear);

    // Colour belongs to a face, so a vertex on the border of two is split.
    const seen = new Map<number, number>();
    const pick: number[] = [];
    const colour: number[] = [];
    const index: number[] = [];
    for (let i = 0; i < f.length; i += 4) {
      const m = mats[i / 4];
      const q = [0, 1, 2, 3].map((j) => {
        const key = f[i + j] * 16 + m;
        let at = seen.get(key);
        if (at === undefined) {
          at = pick.length;
          seen.set(key, at);
          pick.push(f[i + j]);
          colour.push(...colours[m], Math.min(1, (d.e[m] || 0) * 2));
        }
        return at;
      });
      index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
    const spread = (a: Float32Array) => {
      const o = new Float32Array(pick.length * 3);
      pick.forEach((p, i) => o.set(a.subarray(p * 3, p * 3 + 3), i * 3));
      return o;
    };

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const attr = (loc: number, a: Float32Array | Uint16Array, size: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      const whole = a instanceof Uint16Array;
      gl.vertexAttribPointer(loc, size, whole ? gl.UNSIGNED_SHORT : gl.FLOAT, whole, 0, 0);
    };
    attr(0, spread(v), 3);
    attr(1, spread(n), 3);
    attr(2, new Float32Array(colour), 4);
    MORPHS.forEach((name, i) => {
      const raw = d.k[name];
      if (!raw) return;
      const dv = scaled(raw);
      const dn = normalsOf(v.map((x, j) => x + dv[j]), f).map((x, j) => x - n[j]);
      attr(3 + i, spread(dv), 3);
      attr(7 + i, spread(dn), 3);
    });
    if (weights) {
      const o = new Uint16Array(pick.length * 4);
      pick.forEach((p, i) => o.set(weights.subarray(p * 4, p * 4 + 4), i * 4));
      attr(11, o, 4);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.parts.push({ h: d.h, vao, count: index.length, joints: d.j ?? null });
    if (d.n.startsWith("Sole") && weights && d.j) this.soles.push({ v, w: weights, j: d.j });
  }

  /** Every joint for the given pose, each carried by its parent. */
  private setJoints(w: Record<string, number>) {
    const { bones, poses, moves } = this.data;
    const sum = (from: KobuData["poses"], i: number) => {
      const o = [0, 0, 0];
      for (const k in from) {
        const t = from[k][i];
        if (t && w[k]) for (let j = 0; j < 3; j++) o[j] += t[j] * w[k];
      }
      return o;
    };
    this.bones = [];
    bones.forEach(([parent, ...c], i) => {
      const r = sum(poses, i);
      const a = Math.hypot(r[0], r[1], r[2]);
      const [x, y, z] = a ? r.map((v) => v / a) : [0, 0, 1];
      const C = Math.cos(a);
      const S = Math.sin(a);
      const k = 1 - C;
      const m = about(
        [C + x * x * k, x * y * k - z * S, x * z * k + y * S, y * x * k + z * S, C + y * y * k, y * z * k - x * S, z * x * k - y * S, z * y * k + x * S, C + z * z * k],
        c
      );
      m.t = add(m.t, sum(moves, i));
      this.bones.push(parent < 0 ? m : chain(this.bones[parent], m));
    });
  }

  /** How far the lower shoe is under the ground, so he can be lifted onto it. */
  private lift() {
    let low = Infinity;
    for (const { v, w, j } of this.soles)
      for (let i = 0, q = 0; i < v.length; i += 3, q += 4) {
        let z = 0;
        for (let k = 0; k < 4; k++) {
          const g = w[q + k] / 65535;
          if (!g) continue;
          const { r, t } = this.bones[j[k]];
          z += g * (r[6] * v[i] + r[7] * v[i + 1] + r[8] * v[i + 2] + t[2]);
        }
        if (z < low) low = z;
      }
    return -low;
  }

  /** The body for the given pose; `h` is how much of the lean a part takes. */
  private body(p: KobuPose, h: number): Affine {
    const root: Affine = { r: rotZ(p.turn), t: [0, 0, p.hop] };
    return chain(root, about(rotY((h * p.lean * this.data.lean * Math.PI) / 180), this.data.piv));
  }
  private head(p: KobuPose): Affine {
    return chain(this.body(p, 1), about(mm(rotZ(p.headTurn), rotX(p.headNod)), NECK));
  }

  /** The hat's height under a leaf, so none sinks into it. */
  private lid(x: number, y: number) {
    const { top, tilt } = this.data;
    const r = Math.hypot(x / 25, y / 22);
    for (let i = 1; i < top.length; i++)
      if (top[i][0] >= r) {
        const [a, b] = [top[i - 1], top[i]];
        return a[1] + ((b[1] - a[1]) * (r - a[0])) / (b[0] - a[0] || 1) + y * tilt;
      }
    return 0;
  }

  /** Each leaf is a chain of three springs hung on the head; nothing poses them. */
  private swayLeaves(p: KobuPose, sec: number) {
    const from = this.last ?? p;
    const n = Math.max(1, Math.ceil(sec * 120));
    const h = sec / n;
    for (let k = 1; k <= n; k++) {
      this.clock += h;
      const f = k / n;
      const mid = { ...p };
      for (const key of ["lean", "turn", "headTurn", "headNod", "hop"] as const) mid[key] = from[key] + (p[key] - from[key]) * f;
      const H = this.head(mid);
      const t = this.clock;
      for (const c of this.leaves) {
        const fresh = !c.q;
        const q = (c.q ??= []);
        let at = apply(H, c.pts[0]);
        let R = H.r;
        const wind = [
          Math.sin(1.3 * t + c.phase) * 0.6 + Math.sin(2.9 * t + 1.7 * c.phase) * 0.4,
          0.6 * Math.sin(1.1 * t + 2 * c.phase) + 0.3 * Math.sin(2.3 * t),
          0.35 * Math.sin(1.7 * t + c.phase),
        ].map((v) => v * p.breeze * 430);
        for (let i = 0; i < 3; i++) {
          const len = Math.hypot(...c.seg[i]);
          const d = mv(R, c.seg[i]).map((v) => v / len);
          const goal = add(at, d, len);
          if (fresh) {
            q[i] = goal;
            c.v[i] = [0, 0, 0];
          }
          const o = [13, 11, 9][i] * c.soft;
          const old = q[i];
          c.v[i] = c.v[i].map((v, j) => v + h * (o * o * (goal[j] - old[j]) - 2 * 0.17 * o * v + wind[j] * (0.5 + 0.35 * i)));
          let u = unit(add(add(old, c.v[i], h), at, -1));
          const m = dot(u, d);
          if (m < 0.866) {
            const side = unit(add(u, d, -m));
            u = d.map((v, j) => v * 0.866 + side[j] * 0.5);
          }
          let end = add(at, u, len);
          const local = undo(H, end);
          const floor = this.lid(local[0], local[1]) + [3.7, 5.3, 4.6][i];
          if (local[2] < floor) {
            local[2] = floor;
            end = add(at, unit(add(apply(H, local), at, -1)), len);
          }
          if (h) c.v[i] = add(end, old, -1).map((v) => v / h);
          q[i] = end;
          const N = mm(onto(d, unit(add(end, at, -1))), R);
          if (k === n) {
            const r = [0, 1, 2].flatMap((a) => [0, 1, 2].map((b) => H.r[a] * N[b] + H.r[a + 3] * N[b + 3] + H.r[a + 6] * N[b + 6]));
            this.bones[c.ids[i]] = { r, t: add(undo(H, at), mv(r, c.pts[i]), -1) };
          }
          at = end;
          R = N;
        }
      }
    }
    this.last = { ...p };
  }

  draw(p: KobuPose, sec: number) {
    const { gl, canvas } = this;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(canvas.clientWidth * scale));
    const H = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    this.setJoints({
      Raise: ease(p.wave / 0.5), Bend: ease((p.wave - 0.45) / 0.55), Swing: p.swing, Elbow: p.elbow,
      HipUp: ease(p.leg / 0.5), KneeUp: ease((p.leg - 0.3) / 0.5), FootUp: ease((p.leg - 0.6) / 0.4),
      StrideL: Math.max(p.step, 0), StrideR: Math.max(-p.step, 0),
    });
    const up = this.lift();
    this.swayLeaves(p, sec);

    const wide = 1 + p.squash * 0.5;
    const stretch = new Float32Array([wide, 0, 0, 0, 0, wide, 0, 0, 0, 0, 1 - p.squash, 0, 0, 0, up, 1]);
    const place = new Map<number, Float32Array>();
    const model = (h: number) => {
      let m = place.get(h);
      if (!m) place.set(h, (m = mul4(stretch, mat4(h === 1 ? this.head(p) : this.body(p, h)))));
      return m;
    };
    const joints = this.parts.map((part) => {
      if (!part.joints) return null;
      const o = new Float32Array(64);
      part.joints.forEach((j, i) => o.set(mat4(this.bones[j]), i * 16));
      return o;
    });
    const eye = [0, -262, 74];
    const view = mul4(persp(4.45, W / H, 20, 1500), look(eye, [0, 0, 52]));
    const k = [p.blink, p.happy * (1 - p.blink), p.mouth, p.lean];

    const pass = (prog: WebGLProgram) => {
      const at = this.at.get(prog)!;
      gl.useProgram(prog);
      gl.uniform4fv(at.K, k);
      gl.uniformMatrix4fv(at.L, false, this.light);
      if (at.V) gl.uniformMatrix4fv(at.V, false, view);
      if (at.eye) gl.uniform3fv(at.eye, eye);
      this.parts.forEach((part, i) => {
        const j = joints[i];
        gl.uniform1i(at.skinned, j ? 1 : 0);
        if (j) gl.uniformMatrix4fv(at.B, false, j);
        gl.uniformMatrix4fv(at.M, false, model(part.h));
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_SHORT, 0);
      });
    };

    gl.enable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    pass(this.depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, this.shadow);
    pass(this.lit);
    gl.bindVertexArray(null);
  }
}
