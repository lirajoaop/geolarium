import { PENNANT_LENGTH } from "./route";

/**
 * The shaders of the climb, in GLSL ES 3.00. Everything in the scene comes
 * from here: no image is downloaded.
 *
 * Shared uniforms: `L` direction of the sun, `SC` its colour, `cam` the
 * camera, `Bp` the balloon, `T` time in seconds, `A` altitude (0 to 1),
 * `burn` the burner, and the textures `env` (sky), `hm` (heights), `sm`
 * (shadows) and `dt` (small bumps). One unit of the scene is 100 m of height.
 */

/** Opens every shader: what the whole scene shares. */
const HEAD = `
#version 300 es
precision highp float;
precision highp sampler2D;
const float HALF = 160., PI = 3.14159265;
uniform vec3 L, SC, cam, Bp;
uniform float T, A, burn;
uniform sampler2D env, hm, sm, dt;
`;

/** Procedural noise: value noise with its slope (`nd`), and its sums: soft (`fbm`), eroded (`ero`) and ridged (`rid`). */
const NOISE = `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx)*.1031);
  q += dot(q, q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
vec3 nd(vec2 x) {
  vec2 i = floor(x), f = x-i, u = f*f*f*(f*(f*6.-15.)+10.), du = 30.*f*f*(f*(f-2.)+1.);
  float a = hash(i), b = hash(i+vec2(1, 0)), c = hash(i+vec2(0, 1)), d = hash(i+1.);
  return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y, du*(vec2(b-a, c-a)+(a-b-c+d)*u.yx));
}
const mat2 M2 = mat2(.8, -.6, .6, .8);
float fbm(vec2 p) {
  float a = 0., b = .5;
  for (int i = 0; i<6; i++) {
    a += b*nd(p).x;
    b *= .5;
    p = M2*p*2.03;
  }
  return a;
}
float ero(vec2 p) {
  float a = 0., b = .5;
  vec2 d = vec2(0);
  for (int i = 0; i<9; i++) {
    vec3 n = nd(p);
    d += n.yz;
    a += b*n.x/(1.+dot(d, d));
    b *= .5;
    p = M2*p*2.;
  }
  return a;
}
float rid(vec2 p) {
  float a = 0., b = .5, w = 1.;
  for (int i = 0; i<7; i++) {
    float n = 1.-abs(2.*nd(p).x-1.);
    n *= n*w;
    w = clamp(n*1.7, 0., 1.);
    a += b*n;
    b *= .5;
    p = M2*p*2.1;
  }
  return a;
}
`;

/** Height of the ground at a point: the sea floor, Everest and the five peaks (`P`: x, z, height, radius). */
const TERR = `${NOISE}
uniform vec4 P[6];
float H(vec2 p) {
  float r = length(p);
  float h = mix(11.*ero(p*.03+3.)-1.8, -9., smoothstep(58., 100., r));
  for (int i = 0; i<6; i++) {
    vec2 q = p-P[i].xy;
    float d = length(q);
    if (d>P[i].w*1.35) continue;
    float k = smoothstep(0., i == 0?.16:.10, d/P[i].w);
    float rr = rid(p*(i == 0?.034:1.9/P[i].w)+float(i)*3.7);
    float e = d*(1.-k*(rr-.42)*(i == 0?.62:.95));
    float f = pow(max(0., 1.-e/P[i].w), 1.5);
    h = max(h, P[i].z*f+k*sqrt(f)*P[i].z*.2*(ero(p*(i == 0?.11:5./P[i].w)+float(i))-.36)-(1.-sqrt(f))*3.);
  }
  return h;
}
`;

/** Colour of the sky in a direction; it darkens as the balloon climbs (`A`, 0 at the sea to 1 at the summit). */
const SKY = `${NOISE}
vec3 sky(vec3 d) {
  float y = max(d.y, 0.), s = max(dot(d, L), 0.);
  vec3 z = mix(mix(vec3(.045, .20, .58), vec3(.045, .10, .36), smoothstep(.15, .6, A)), vec3(.012, .014, .06), smoothstep(.55, 1., A));
  vec3 h = mix(mix(vec3(.25, .47, .68), vec3(.66, .36, .25), smoothstep(.1, .6, A)), vec3(.30, .115, .20), smoothstep(.6, 1., A));
  vec3 c = mix(h, z, 1.-pow(1.-y, 3.2-A));
  c += SC*(.03*pow(s, 6.)+.07*pow(s, 48.)+.25*pow(s, 500.));
  if (d.y>.01) {
    vec2 u = d.xz/(d.y+.14);
    float f = smoothstep(.55, .82, fbm(u*1.1+vec2(T*.006, 0.)));
    vec3 cl = mix(h*.9, vec3(1.)*.42+SC*.09, .55)*mix(1., .3, smoothstep(.5, 1., A))+SC*.18*pow(s, 8.);
    c = mix(c, cl, f*smoothstep(.01, .16, d.y)*(.62-.25*A));
  }
  if (d.y<0.)c = mix(c, h*.45+vec3(.0, .03, .05), smoothstep(0., -.25, d.y));
  return c;
}
`;

/** Light: the sky as a source (`eL`), shadows of the mountain and the balloon, haze and the surface model. */
const LIT = `
vec3 eL(vec3 d, float l) {
  return textureLod(env, vec2(atan(d.z, d.x)/(2.*PI)+.5, acos(clamp(d.y, -1., 1.))/PI), l).rgb;
}
const float BR = 2.6;
float shadow(vec3 p) {
  vec2 u = p.xz/(2.*HALF)+.5;
  float t = 1.;
  if (all(greaterThan(u, vec2(0)))&&all(lessThan(u, vec2(1)))) {
    vec4 s = texture(sm, u);
    t = smoothstep(-s.y, s.y, p.y-s.x);
  }
  vec3 q = Bp-p;
  float k = dot(q, L);
  if (k>0.) {
    float w = .25+k*.035;
    t *= mix(1., smoothstep(BR-w, BR+w, length(q-L*k)), clamp(3.2/(w+2.4), 0., 1.));
  }
  return t;
}
vec3 fog(vec3 c, vec3 p) {
  vec3 v = p-cam;
  float d = length(v);
  v /= d;
  float b = .022, dy = v.y*b;
  float o = .0022*exp(-cam.y*b)*(abs(dy)<1e-5?d:(1.-exp(-d*dy))/dy);
  vec3 f = 1.-exp(-o*vec3(.75, 1., 1.35));
  vec3 a = eL(normalize(vec3(v.x, max(v.y, .02)+.03, v.z)), 4.);
  return mix(c, a, f);
}
vec3 brdf(vec3 n, vec3 v, vec3 al, float ro, float f0, float sh, float ao) {
  vec3 h = normalize(L+v);
  float nl = max(dot(n, L), 0.), nv = max(dot(n, v), .02), nh = max(dot(n, h), 0.), vh = max(dot(v, h), 0.);
  float a = ro*ro, a2 = a*a, dd = nh*nh*(a2-1.)+1., D = a2/(PI*dd*dd), k = (ro+1.)*(ro+1.)/8., G = 1./((nl*(1.-k)+k)*(nv*(1.-k)+k)*4.), F = f0+(1.-f0)*pow(1.-vh, 5.);
  vec3 c = (al/PI*(1.-F)+D*G*F)*nl*sh*SC*2.5;
  float Fe = f0+(max(1.-ro, f0)-f0)*pow(1.-nv, 5.);
  c += ao*(al*eL(n, 7.)*.95+Fe*eL(reflect(-v, n), ro*7.)*.8);
  return c;
}
`;

const FS = {
  /** A repeating texture of small bumps: slope, height and roughness. Drawn once. */
  tile: `${NOISE}
in vec2 v;
out vec4 o;
float ph(vec2 i, float n) {
  return hash(mod(i, n)+n);
}
float pn(vec2 x, float n) {
  x *= n;
  vec2 i = floor(x), f = x-i;
  f = f*f*(3.-2.*f);
  return mix(mix(ph(i, n), ph(i+vec2(1, 0), n), f.x), mix(ph(i+vec2(0, 1), n), ph(i+1., n), f.x), f.y);
}
float h(vec2 p) {
  float a = 0., b = .5, n = 5.;
  for (int i = 0; i<6; i++) {
    float q = pn(p, n);
    a += b*mix(q, 1.-abs(2.*q-1.), .45);
    b *= .55;
    n *= 2.;
  }
  return a;
}
void main() {
  float e = 1./512., c = h(v);
  o = vec4((h(v+vec2(e, 0))-c)*22., (h(v+vec2(0, e))-c)*22., c, clamp(.25+pn(v+.3, 20.)*.35+c*.45, 0., 1.));
}
`,
  /** Height and slope of the whole terrain. Drawn once. */
  height: `${TERR}
in vec2 v;
out vec4 o;
void main() {
  vec2 p = (v-.5)*2.*HALF;
  float e = .32, h = H(p);
  vec3 n = normalize(vec3(H(p-vec2(e, 0))-H(p+vec2(e, 0)), 2.*e, H(p-vec2(0, e))-H(p+vec2(0, e))));
  o = vec4(h, n.xz, 1);
}
`,
  /** Shadow of the terrain on itself, and how open to the sky each point is. Drawn once. */
  occ: `
in vec2 v;
out vec4 o;
float h(vec2 p) {
  vec2 u = p/(2.*HALF)+.5;
  return max(texture(hm, u).r, 0.);
}
void main() {
  vec2 p = (v-.5)*2.*HALF;
  float h0 = h(p), m = -99., w = .3, t = .7;
  for (int i = 0; i<150; i++) {
    float q = h(p+L.xz*t)-L.y*t;
    if (q>m) {
      m = q;
      w = .22+t*.04;
    }
    t += max(.45, t*.028);
    if (t>260.) break;
  }
  float ao = 0.;
  for (int k = 0; k<14; k++) {
    float a = float(k)*2.*PI/14.+.3;
    vec2 d = vec2(cos(a), sin(a));
    float s = 0., r = .5;
    for (int i = 0; i<9; i++) {
      s = max(s, (h(p+d*r)-h0)/r);
      r *= 1.65;
    }
    ao += s/sqrt(1.+s*s);
  }
  o = vec4(m, w, clamp(1.-ao/14.*1.15, .06, 1.), 1);
}
`,
  /** The sky all around, for the light it gives and the reflections. */
  env: `${SKY}
in vec2 v;
out vec4 o;
void main() {
  float a = (v.x-.5)*2.*PI, t = v.y*PI;
  o = vec4(sky(vec3(cos(a)*sin(t), cos(t), sin(a)*sin(t))), 1);
}
`,
  /** The sky behind the scene, with the sun, the stars and the aurora. */
  sky: `${SKY}
in vec2 v;
out vec4 o;
uniform mat4 iv;
void main() {
  vec4 q = iv*vec4(v*2.-1., 1, 1);
  vec3 d = normalize(q.xyz/q.w-cam);
  vec3 c = sky(d);
  float s = dot(d, L);
  c += SC*14.*smoothstep(.99965, .99985, s);
  float st = smoothstep(.45, .95, A);
  if (st>0.&&d.y>0.) {
    vec2 g = vec2(atan(d.z, d.x)*90., d.y*95.), i = floor(g);
    float r = hash(i);
    vec2 f = fract(g)-.5-(vec2(hash(i+7.), hash(i+3.))-.5)*.6;
    c += st*step(.93, r)*smoothstep(.13, .0, length(f))*(1.2+sin(T*2.+r*900.))*vec3(.8, .9, 1.)*smoothstep(0., .25, d.y);
    vec2 w = d.xz/(d.y+.25);
    float b = fbm(vec2(w.x*1.4+T*.03, w.y*.35)), k = exp(-pow((w.y*.55+.25*sin(w.x*1.7+T*.12)+b-.7)*4., 2.));
    c += st*st*k*(.35+.65*fbm(vec2(w.x*9., T*.15)))*mix(vec3(.05, .75, .45), vec3(.4, .2, .8), smoothstep(.2, .8, d.y))*.55*smoothstep(.02, .25, d.y);
  }
  o = vec4(c, 1);
}
`,
  /** The ground: sand, grass, rock and snow, by height and slope. */
  terr: `${LIT}
in vec3 p;
out vec4 o;
uniform float clip;
void main() {
  if (clip>.5&&p.y<-.05) discard;
  vec2 u = p.xz/(2.*HALF)+.5;
  vec4 a = texture(hm, u), s = texture(sm, u);
  vec3 g = normalize(vec3(a.y, sqrt(max(.02, 1.-a.y*a.y-a.z*a.z)), a.z)), n = g;
  vec3 w = pow(abs(g), vec3(4));
  w /= w.x+w.y+w.z;
  float far = length(p-cam), dk = 1.-smoothstep(60., 190., far)*.75;
  vec4 X = texture(dt, p.zy*.055), Y = texture(dt, p.xz*.055), Z = texture(dt, p.xy*.055), X2 = texture(dt, p.zy*.31), Y2 = texture(dt, p.xz*.31), Z2 = texture(dt, p.xy*.31);
  vec4 d1 = X*w.x+Y*w.y+Z*w.z, d2 = X2*w.x+Y2*w.y+Z2*w.z;
  float alt = p.y+(d1.z-.5)*9., sl = g.y;
  float snow = smoothstep(43., 52., alt)*smoothstep(.34, .56, sl+(d2.z-.5)*.35);
  snow = max(snow, smoothstep(60., 76., alt)*smoothstep(.2, .42, sl+(d2.z-.5)*.3));
  float veg = (1.-smoothstep(17., 31., alt))*smoothstep(.42, .66, sl)*smoothstep(1., 2.2, p.y+d1.z);
  float sand = 1.-smoothstep(.7, 2.1, p.y+(d1.z-.5)*2.);
  float bump = mix(1., .5, snow)*dk;
  n += bump*(w.x*vec3(0, X.y, X.x)+w.y*vec3(Y.x, 0, Y.y)+w.z*vec3(Z.x, Z.y, 0))*-.5;
  n += bump*mix(1., 1.5, veg)*(w.x*vec3(0, X2.y, X2.x)+w.y*vec3(Y2.x, 0, Y2.y)+w.z*vec3(Z2.x, Z2.y, 0))*-.32;
  n = normalize(n);
  float st = texture(dt, vec2(p.y*.09+d1.z*.3, .37)).z;
  vec3 rock = mix(vec3(.105, .098, .1), vec3(.33, .27, .22), smoothstep(.25, .75, st*.6+d2.z*.45));
  rock = mix(rock, vec3(.26, .24, .27), smoothstep(30., 60., p.y)*.5);
  vec3 gr = mix(vec3(.022, .062, .018), vec3(.11, .17, .035), smoothstep(.3, .75, d2.z*.6+d1.z*.4));
  vec3 al = mix(rock, gr, veg);
  al = mix(al, vec3(.55, .43, .27), sand);
  al = mix(al, vec3(.66, .72, .80), snow);
  float ro = mix(mix(.55+.4*d2.w, .92, veg), .38+.35*d2.w, snow);
  float wet = 1.-smoothstep(.0, .55, p.y);
  al *= 1.-.55*wet;
  ro = mix(ro, .2, wet);
  float ao = s.z*mix(1., smoothstep(.1, .75, d2.z*.5+d1.z*.5), .55*bump);
  vec3 v = normalize(cam-p);
  vec3 c = brdf(n, v, al, ro, .04, shadow(p+g*.12), ao);
  c += snow*vec3(.05, .1, .2)*ao*eL(g, 7.);
  c += snow*SC*.9*pow(max(0., texture(dt, p.xz*2.7+v.xz*.2).z-.72), 2.)*shadow(p)*4.;
  o = vec4(fog(c, p), 1);
}
`,
  /** The sea, with its reflection, foam and depth. */
  water: `${LIT}
in vec3 p;
out vec4 o;
uniform sampler2D refl;
uniform vec2 res;
void main() {
  float d = length(p-cam), f = 1./(1.+d*.014);
  vec4 a = texture(dt, p.xz*.021+T*.0035), b = texture(dt, p.xz*.063-T*.006), e = texture(dt, p.zx*.19+T*.012);
  vec3 n = normalize(vec3((a.xy*.10+b.xy*.09+e.xy*.07)*f, 1.)).xzy;
  vec3 v = normalize(cam-p);
  float F = .02+.98*pow(1.-max(dot(n, v), 0.), 5.);
  vec2 u = gl_FragCoord.xy/res;
  vec3 r = texture(refl, u+n.xz*vec2(.35, .5)*(.3+.7*f)).rgb;
  vec2 q = p.xz/(2.*HALF)+.5;
  float h = all(greaterThan(q, vec2(0)))&&all(lessThan(q, vec2(1)))?texture(hm, q).r:-9.;
  float dep = clamp(-h, 0., 9.), sh = shadow(p);
  vec3 deep = vec3(.004, .05, .085), sha = vec3(.05, .36, .34);
  vec3 body = mix(sha, deep, 1.-exp(-dep*.55))*(eL(vec3(0, 1, 0), 7.)*.8+SC*.35*sh);
  vec3 hv = normalize(L+v);
  float ro = .10+.06*(1.-f), a2 = ro*ro*ro*ro, nh = max(dot(n, hv), 0.), dd = nh*nh*(a2-1.)+1.;
  vec3 c = mix(body, r, F)+SC*min(a2/(PI*dd*dd), 60.)*F*.7*sh;
  float fo = smoothstep(.9, .1, dep+sin(dep*7.-T*1.3)*.22+(b.z-.5)*1.4)*step(-1.4, h);
  c = mix(c, vec3(.8)*(SC*.3*sh+.35), fo*.8);
  o = vec4(fog(c, p), 1);
}
`,
  /** The balloon and the flags on the peaks. */
  obj: `${LIT}
in vec3 p, n;
in vec2 uv;
flat in float m;
out vec4 o;
uniform float clip;
void main() {
  if (clip>.5&&p.y<0.) discard;
  vec3 N = normalize(n), v = normalize(cam-p), al = vec3(.3), em = vec3(0);
  float ro = .6, ao = 1., mask = 0.;
  if (dot(N, v)<0.)N = -N;
  if (m<.5) {
    float g = uv.x*16., k = fract(g), s = mod(floor(g), 2.);
    vec4 d = texture(dt, uv*vec2(14, 9));
    N = normalize(N+(d.x*vec3(-.06)+d.y*vec3(.0, .06, 0)));
    al = mix(vec3(.62, .045, .02), vec3(.86, .74, .5), s);
    float bd = smoothstep(.36, .365, uv.y)*smoothstep(.46, .455, uv.y);
    al = mix(al, vec3(.006, .10, .07), bd);
    al = mix(al, vec3(.95, .6, .08), smoothstep(.355, .36, uv.y)*smoothstep(.37, .365, uv.y)+smoothstep(.45, .455, uv.y)*smoothstep(.465, .46, uv.y));
    float seam = smoothstep(.0, .05, k)*smoothstep(1., .95, k);
    al *= .6+.4*seam;
    ao = .55+.45*smoothstep(0., .3, uv.y);
    ro = .5+.25*d.w;
    em = al*SC*.30*max(0., -dot(N, L)*.7+.3)*shadow(p+L*3.);
    em += al*vec3(2.6, 1.1, .3)*(burn*2.2+.05)*pow(max(0., 1.-uv.y), 2.2);
  }
  else if (m<1.5) {
    vec2 w = uv*vec2(26, 14);
    float c = sin(w.x*PI)*sin(w.y*PI+floor(w.x)*PI);
    al = vec3(.30, .15, .06)*(.65+.5*c);
    N = normalize(N+vec3(cos(w.x*PI), cos(w.y*PI), 0)*.25);
    ao = .6+.4*uv.y;
    ro = .8;
    em = al*vec3(3, 1.3, .4)*burn*uv.y*.5;
  }
  else if (m<2.5) {
    al = vec3(.10, .07, .05);
    ro = .9;
  }
  else if (m<3.5) {
    em = mix(vec3(9, 5, 1.6), vec3(1.2, 2., 7.), smoothstep(.35, .0, uv.y))*burn*1.6;
    al = vec3(0);
    if (burn<.03) discard;
  }
  else {
    al = uv.x>1.5?vec3(.9, .5, .04):vec3(.75);
    // The sun shines through the cloth.
    if (uv.x>1.5)em = al*SC*(.12+.6*max(0., -dot(N, L))*shadow(p));
  }
  float sh = m<3.5?texture(sm, p.xz/(2.*HALF)+.5).x:0.;
  sh = m<3.5?smoothstep(-1., 1., p.y-sh):shadow(p+N*.2);
  if (m>.5&&m<2.5)sh *= .55;
  o = vec4(fog(brdf(N, v, al, ro, .04, sh, ao)+em, p), m<3.5?0.:1.);
}
`,
  /** Embers, snow and the trail of the climb. */
  pts: `
in vec4 c;
out vec4 o;
void main() {
  float d = length(gl_PointCoord-.5)*2.;
  float a = exp(-d*d*3.5)-.03;
  if (a <= 0.) discard;
  o = vec4(c.rgb*a*c.a, 0.);
}
`,
  /** Clouds and light through the air. */
  vol: `${LIT}${NOISE}
in vec2 v;
out vec4 o;
uniform sampler2D dep;
uniform mat4 iv;
uniform float N;
float cl(vec3 p) {
  float n = texture(dt, p.xz*.0075+T*.0009).z*.65+texture(dt, p.xz*.023-T*.0013).z*.35, m = smoothstep(.60, .76, n)*(1.-.9*smoothstep(35., 120., length(p-cam)));
  float a = (p.y-25.-n*3.)/2.6, b = (p.y-50.-n*4.)/2.2, c = (p.y-70.)/1.6;
  return m*(exp(-a*a)*.06+exp(-b*b)*.05+exp(-c*c)*.03);
}
void main() {
  float z = texture(dep, v).r;
  vec4 q = iv*vec4(v*2.-1., z*2.-1., 1);
  vec3 e = q.xyz/q.w, d = e-cam;
  float t = min(length(d), 210.);
  d = normalize(d);
  float s = dot(d, L), j = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))+fract(T*7.)*.61);
  float g = .72, ph = .25+.75*(1.-g*g)/pow(1.+g*g-2.*g*s, 1.5)*.22;
  vec3 C = vec3(0), am = eL(vec3(0, 1, 0), 7.)*.55+eL(vec3(-L.x, .15, -L.z), 7.)*.35;
  float tr = 1., pt = 0.;
  for (float i = 0.; i<N; i++) {
    float x = (i+j)/N, nt = t*x*x;
    vec3 p = cam+d*nt;
    float ds = nt-pt;
    pt = nt;
    float c = p.y>0.?cl(p)*smoothstep(6., 26., nt+4.):0., m = .0008*exp(-max(p.y, 0.)*.03)+c;
    float l = shadow(p);
    float k = exp(-m*ds);
    C += tr*(1.-k)*(SC*l*(ph*.8*(1.-c*4.)+c*4.)+am*(1.+c*4.));
    tr *= k;
    if (tr<.02) break;
  }
  o = vec4(C, tr);
}
`,
  /** The final image: motion blur, glow and colour. */
  post: `
in vec2 v;
out vec4 o;
uniform sampler2D sc, vo, dep, bl;
uniform mat4 iv, pv;
uniform vec2 res;
uniform float mb;
float hh(vec2 p) {
  return fract(52.9829189*fract(dot(p, vec2(.06711056, .00583715))));
}
vec3 get(vec2 u) {
  vec2 e = 1.6/res;
  vec4 a = texture(vo, u)*.4+.15*(texture(vo, u+vec2(e.x, e.y))+texture(vo, u+vec2(-e.x, e.y))+texture(vo, u+vec2(e.x, -e.y))+texture(vo, u-e));
  return texture(sc, u).rgb*a.a+a.rgb;
}
void main() {
  float z = texture(dep, v).r;
  vec4 q = iv*vec4(v*2.-1., z*2.-1., 1);
  q /= q.w;
  vec4 r = pv*q;
  vec2 ve = (v-(r.xy/r.w*.5+.5))*mb;
  float l = length(ve);
  ve *= min(1., .045/max(l, 1e-5));
  float keep = texture(sc, v).a;
  ve *= keep;
  vec3 c = vec3(0);
  float j = hh(gl_FragCoord.xy)-.5, w = 0.;
  for (int i = 0; i<9; i++) {
    vec2 u = v+ve*((float(i)+j)/8.-.5);
    float k = i == 4?1.:mix(.0, 1., texture(sc, u).a);
    c += get(u)*k;
    w += k;
  }
  c /= w;
  vec3 b = vec3(0);
  for (int i = 2; i<7; i++) {
    float m = float(i);
    vec2 e = exp2(m)*.5/res;
    b += (textureLod(bl, v+e, m).rgb+textureLod(bl, v-e, m).rgb+textureLod(bl, v+vec2(e.x, -e.y), m).rgb+textureLod(bl, v+vec2(-e.x, e.y), m).rgb)*.05;
  }
  c += max(b-.55, 0.)*.22;
  c *= mix(.80, .92, smoothstep(.3, 1., A));
  c = (c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
  c = pow(clamp(c, 0., 1.), vec3(1./2.2));
  float y = dot(c, vec3(.2126, .7152, .0722));
  c = max(mix(vec3(y), c, 1.32), 0.);
  c += mix(vec3(-.012, .004, .022), vec3(.022, .006, -.02), smoothstep(.15, .8, y));
  c = mix(c, c*c*(3.-2.*c), .28);
  vec2 g = v-.5;
  c *= 1.-dot(g, g)*.55;
  c += (hh(gl_FragCoord.xy+fract(T)*91.)-.5)*.018;
  o = vec4(c, 1);
}
`,
  /** A copy for the glow. */
  copy: `
in vec2 v;
out vec4 o;
uniform sampler2D sc;
void main() {
  o = vec4(min(texture(sc, v).rgb, vec3(12.)), 1);
}
`,
  /** The globe over the scene. Right answers rise from the map by band: `msk` has land in red, the band in green and the band picked in blue. */
  globe: `${LIT}
out vec4 o;
uniform mat4 rot;
uniform vec2 ctr;
uniform float rad, show, gw, texW;
uniform sampler2D col, msk;
const float HM = .062;
vec2 ll(vec3 d) {
  return vec2(atan(d.x, d.z)/(2.*PI)+.5, acos(clamp(d.y, -1., 1.))/PI);
}
float hg(vec3 d) {
  float g = textureLod(msk, ll(d), 0.).g;
  float k = clamp(gw*2.-g, 0., 1.);
  return g*HM*k*k*(3.-2.*k);
}
void main() {
  vec2 p = (gl_FragCoord.xy-ctr)/rad;
  float r2 = dot(p, p), r = sqrt(r2), px = 1./rad;
  vec3 lv = normalize(vec3(-.55, .62, .60)), night = vec3(.004, .022, .045);
  mat3 M = mat3(rot);
  float lim = smoothstep(-.6, .9, dot(normalize(vec3(p, .35)), lv));
  vec3 gl = vec3(.10, .42, .62)*lim*exp(-max(r-1., 0.)*15.)*.5;
  float dim = .62*show;
  vec4 bg = vec4(pow(night*dim+gl*show, vec3(1./2.2))*step(.001, show), dim);
  float Ro = 1.+HM;
  if (r2 >= Ro*Ro) {
    o = bg;
    return;
  }
  float zo = sqrt(Ro*Ro-r2), zi = r2<1.?sqrt(1.-r2):0., a = zo, b = zi;
  bool hit = false;
  for (int i = 1; i <= 26; i++) {
    float z = mix(zo, zi, float(i)/26.);
    vec3 q = vec3(p, z);
    float R = length(q);
    if (R-1.<hg(M*(q/R))) {
      b = z;
      hit = true;
      break;
    }
    a = z;
  }
  if (!hit&&r2 >= 1.) {
    o = bg;
    return;
  }
  if (hit)for (int i = 0; i<5; i++) {
    float z = (a+b)*.5;
    vec3 q = vec3(p, z);
    float R = length(q);
    if (R-1.<hg(M*(q/R)))b = z;
    else a = z;
  }
  else b = zi;
  vec3 q = vec3(p, b), nv = normalize(q), d = M*nv, E = normalize(cross(vec3(0, 1, 0), d)), N = cross(d, E);
  vec2 u = ll(d);
  float R = length(q), h = hg(d);
  float e = max(.0035, 1.6*px);
  float ge = (hg(normalize(d+E*e))-hg(normalize(d-E*e)))/(2.*e), gn = (hg(normalize(d+N*e))-hg(normalize(d-N*e)))/(2.*e);
  float lod = log2(texW/(2.*PI*rad))+.5*log2(1./max(nv.z, .2))-.4;
  vec4 mk = textureLod(msk, u, max(lod-1., 0.));
  float land = smoothstep(.35, .65, mk.r), pol = smoothstep(.12, .5, length(d.xz));
  vec4 t1 = texture(dt, u*vec2(26, 13)), t2 = texture(dt, u*vec2(64, 32)+T*.004*(1.-land));
  vec3 n = normalize(d-E*ge*.8-N*gn*.8+(E*(t1.x+t2.x)+N*(t1.y+t2.y))*mix(.03, .10, land)*pol), nn = transpose(M)*n;
  float wall = 1.-smoothstep(.45, .8, dot(n, d));
  float sh = 1.;
  for (int i = 1; i <= 14; i++) {
    float t = float(i)*.012;
    vec3 s = q+lv*(t+.004);
    float S = length(s);
    sh = min(sh, 1.-smoothstep(-.012, .010+t*.05, hg(M*(s/S))-(S-1.)-.002));
  }
  float av = textureLod(msk, u, texW>3000.?5.:4.).g*HM*min(gw, 1.);
  float ao = clamp(1.-max(av-h, 0.)*11., .35, 1.);
  vec3 al = pow(textureLod(col, u, max(lod, 0.)).rgb, vec3(2.2));
  al *= mix(1., .55, wall)*mix(1., .82+.36*t1.z, pol);
  float co = textureLod(msk, u, texW>3000.?5.5:4.5).r;
  vec3 sea = mix(vec3(.004, .075, .15), vec3(.03, .33, .38), smoothstep(.0, .8, co));
  al = mix(sea, al, max(land, step(.002, h)));
  float nl = max(dot(nn, lv), 0.);
  vec3 hv = normalize(lv+vec3(0, 0, 1));
  float wet = 1.-max(land, step(.002, h)), nh = max(dot(nn, hv), 0.);
  float F = .03+.97*pow(1.-max(nn.z, 0.), 5.);
  vec3 c = al*(nl*sh*vec3(1.75, 1.62, 1.42)+(vec3(.26, .34, .45)+.25*nn.y)*ao);
  c += vec3(1., .93, .8)*(pow(nh, 90.)*.22*wet+pow(nh, 24.)*.10*(1.-wet))*sh;
  c += wet*F*eL(normalize(vec3(nn.x, abs(nn.y)+.2, nn.z)), 4.)*.35;
  float sel = smoothstep(.4, .6, mk.b), halo = textureLod(msk, u, texW>3000.?4.5:3.5).b;
  float pu = .5+.5*sin(T*3.2);
  c += al*sel*(.22+.35*pu)*min(gw, 1.);
  c += vec3(1., .72, .22)*halo*(1.-sel)*(.18+.25*pu)*min(gw, 1.);
  c += vec3(.10, .40, .62)*pow(1.-nv.z, 3.)*(.25+.75*lim);
  c = (c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
  c = pow(clamp(c, 0., 1.), vec3(1./2.2));
  float cv = hit?1.:smoothstep(0., 1.5*px, 1.-r);
  o = mix(bg, vec4(c*show, max(show, dim)), cv);
}
`,
};

const VS = {
  /** One triangle over the whole screen. */
  full: `
#version 300 es
out vec2 v;
void main() {
  v = vec2((gl_VertexID<<1)&2, gl_VertexID&2);
  gl_Position = vec4(v*2.-1., 0, 1);
}
`,
  /** The ground, lifted by the height texture. */
  terr: `${HEAD}
layout(location = 0)in vec2 a;
uniform mat4 vp;
out vec3 p;
void main() {
  p = vec3((a.x-.5)*2.*HALF, textureLod(hm, a, 0.).r, (a.y-.5)*2.*HALF);
  gl_Position = vp*vec4(p, 1);
}
`,
  /** A flat sea that follows the camera. */
  water: `${HEAD}
uniform mat4 vp;
out vec3 p;
void main() {
  vec2 c = vec2(gl_VertexID&1, gl_VertexID>>1)*2.-1.;
  p = vec3(cam.x+c.x*2400., 0, cam.z+c.y*2400.);
  gl_Position = vp*vec4(p, 1);
}
`,
  /** Solid objects; the flame and the flags also move here. `up` is how high each flag is, from 0, where it can't be seen, to 1. */
  obj: `${HEAD}
layout(location = 0)in vec3 a;
layout(location = 1)in vec3 b;
layout(location = 2)in vec2 c;
layout(location = 3)in float d;
uniform mat4 vp, mo;
uniform float up[6];
out vec3 p, n;
out vec2 uv;
flat out float m;
void main() {
  vec3 q = a;
  if (d>2.5&&d<3.5) {
    q.y = -.95+(q.y+.95)*(.55+burn*.9+.15*sin(T*40.));
    q.xz *= .8+.2*sin(T*53.);
  }
  if (d>3.5&&c.x>1.5) {
    float k = up[int(d+.5)-4];
    q.xz -= vec2(b.z, -b.x)*c.y*${PENNANT_LENGTH.toFixed(1)}*(1.-smoothstep(0., .6, k));
    q.y -= (1.-k)*2.6;
    q += b*sin(T*5.-c.y*4.)*.22*c.y;
  }
  p = (mo*vec4(q, 1)).xyz;
  n = mat3(mo)*b;
  uv = c;
  m = d;
  if (d>3.5&&c.x>1.5)p.y += sin(T*4.+c.y*10.)*.24*c.y;
  gl_Position = vp*vec4(p, 1);
}
`,
  /** Points: embers rise from their own place, snow wraps around the camera. */
  pts: `${HEAD}
layout(location = 0)in vec4 a;
layout(location = 1)in vec4 b;
uniform mat4 vp;
uniform float mode, px;
out vec4 c;
void main() {
  vec3 p = a.xyz;
  float s = a.w;
  c = b;
  if (mode>.5) {
    float k = smoothstep(34., 48., cam.y);
    vec3 f = a.xyz*40.+vec3(T*2.6+sin(T+a.w*40.)*.8, -T*3.2*(.6+a.w), T*1.1);
    p = cam+mod(f-cam, 40.)-20.;
    s = .05+.07*a.w;
    c = vec4(vec3(.55, .6, .7)*(.5+SC*.3), k*smoothstep(20., 12., length(p-cam))*smoothstep(1., 4., length(p-cam)));
  }
  gl_Position = vp*vec4(p, 1);
  gl_PointSize = clamp(px*s/gl_Position.w, 1., 60.);
}
`,
};

export type ShaderName = keyof typeof FS;

/** Source of each program. A version line has to be the very first of a shader. */
export const SHADERS = Object.fromEntries(
  (Object.keys(FS) as ShaderName[]).map((name) => [
    name,
    { vertex: (name in VS ? VS[name as keyof typeof VS] : VS.full).trimStart(), fragment: (HEAD + FS[name]).trimStart() },
  ]),
) as Record<ShaderName, { vertex: string; fragment: string }>;
