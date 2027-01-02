import{H as Ee,L as T,s as Re,g as be,h as we}from"./index-DDcTlund.js";const ye=1e3,Te=2.27;function Me(){return{size:[1,1],unit:1,devicePx:1,blurShift:0,center:[0,0],half:[1,1],radius:1,bevel:1,refract:0,mag:0,disp:0,blurC:.35,blurE:2.2,frost:0,rim:.55,caustic:.08,inner:.1,topRefl:.3,shOp:.12,shSoft:34,shOff:22,stretch:[1,1],shift:[0,0],frostCenter:[.98,.98,.99],frostEdge:[.89,.89,.91],surface:[.87,.87,.89],lensOn:1,lightDir:[0,-1],lightMix:0,light:[0,0,1,0]}}const Fe=new Float32Array([-1,1,0,1,-1,-1,0,0,1,1,1,1,-1,-1,0,0,1,-1,1,0,1,1,1,1]),Se=`#version 300 es
in vec2 aPos;
in vec2 aUv;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`,Be=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout( std140 ) uniform Lens {
  vec2 uSize;
  float uUnit;
  vec2 uCenter;
  vec2 uStretch;
  vec2 uHalf;
  float uRadius;
  float uBevel;
  float uRefract;
  vec2 uShift;
  float uMag;
  float uDisp;
  float uBlurC;
  float uBlurE;
  float uBlurShift;
  vec3 uSurface;
  float uTopRefl;
  vec3 uFrostCenter;
  vec3 uFrostEdge;
  float uFrost;
  float uInner;
  vec2 uLightDir;
  float uLightMix;
  float uDevicePx;
  float uRim;
  float uCaustic;
  vec4 uLight;
  float uLensOn;
  float uFgHide;
  float uShSoft;
  float uShOff;
  float uShOp;
};
uniform sampler2D uBack;
uniform sampler2D uFront;

in vec2 vUv;
out vec4 outColor;

vec2 px;
vec2 p;
vec2 st;
vec2 stBack;
vec4 baseTexel;
vec4 base;
vec2 local;
vec2 q;
float dist;
vec2 qH;
float h;
vec2 qHx;
vec2 qHy;
vec3 normal;
float depth;
float edge;
vec2 qDx;
vec2 qDy;
vec2 sdfSlope;
vec2 sdfDir;
vec2 refr;
vec2 origin;
vec2 magnified;
vec2 atG;
vec2 uvG;
float disp;
vec2 atR;
vec2 uvR;
vec2 stR;
float lod;
vec4 texelR;
vec2 uvGreen;
vec2 stG;
vec4 texelG;
vec2 atB;
vec2 uvB;
vec2 stB;
vec4 texelB;
vec3 glass;
float nx;
float up;
float left;
float right;
float down;
float lightCos;
float facing;
vec3 rimCol;
float away;
float lean;
float rimW;
float aa;
float mask;
vec2 stFg;
vec2 stFront;
vec4 fgTexel;
vec4 fg;
vec2 qNear;
vec2 qFar;
float keep;
vec4 col;

void main() {
  px = ( vec2( vUv.x, ( 1.0 - vUv.y ) ) * uSize );
  p = ( px / vec2( uUnit ) );
  st = vec2( vUv.x, vUv.y );
  stBack = st;
  baseTexel = texture( uBack, stBack );
  base = baseTexel;

  local = ( ( p - uCenter ) / uStretch );
  q = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  dist = ( ( length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) ) - uRadius );

  qH = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  h = sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qH, 0.0 ) ) + min( max( qH.x, qH.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) );
  qHx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qHy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  normal = normalize( vec3( ( - ( ( vec2( ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHx, 0.0 ) ) + min( max( qHx.x, qHx.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ), ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHy, 0.0 ) ) + min( max( qHy.x, qHy.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ) ) / vec2( 1.25 ) ) * vec2( 42.0 ) ) ), 1.0 ) );
  depth = clamp( ( 1.0 - h ), 0.0, 1.0 );
  edge = smoothstep( ( uBevel * 0.35 ), 0.0, ( - dist ) );
  qDx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qDy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  sdfSlope = vec2( ( ( ( length( max( qDx, 0.0 ) ) + min( max( qDx.x, qDx.y ), 0.0 ) ) - uRadius ) - dist ), ( ( ( length( max( qDy, 0.0 ) ) + min( max( qDy.x, qDy.y ), 0.0 ) ) - uRadius ) - dist ) );
  sdfDir = ( dot( sdfSlope, sdfSlope ) > 0.0 ) ? normalize( sdfSlope ) : vec2( 0.0 );

  refr = ( - ( ( sdfDir * vec2( uRefract ) ) * vec2( pow( edge, 1.6 ) ) ) );
  origin = ( uCenter + uShift );
  magnified = ( local * vec2( ( 1.0 / ( ( uMag * h ) + 1.0 ) ) ) );
  atG = ( ( ( origin + magnified ) + refr ) * vec2( uUnit ) );
  uvG = clamp( vec2( ( atG.x / uSize.x ), ( 1.0 - ( atG.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  disp = ( uDisp * 0.35 );
  atR = ( ( ( origin + magnified ) + ( refr * vec2( ( disp + 1.0 ) ) ) ) * vec2( uUnit ) );
  uvR = clamp( vec2( ( atR.x / uSize.x ), ( 1.0 - ( atR.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stR = uvR;
  lod = max( ( mix( uBlurC, uBlurE, pow( edge, 1.3 ) ) + uBlurShift ), 0.0 );
  texelR = textureLod( uBack, stR, lod );
  uvGreen = uvG;
  stG = uvGreen;
  texelG = textureLod( uBack, stG, lod );
  atB = ( ( ( origin + magnified ) + ( refr * vec2( ( 1.0 - disp ) ) ) ) * vec2( uUnit ) );
  uvB = clamp( vec2( ( atB.x / uSize.x ), ( 1.0 - ( atB.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stB = uvB;
  texelB = textureLod( uBack, stB, lod );
  glass = vec3( ( texelR.xyz + ( vec3( ( 1.0 - texelR.w ) ) * uSurface ) ).x, ( texelG.xyz + ( vec3( ( 1.0 - texelG.w ) ) * uSurface ) ).y, ( texelB.xyz + ( vec3( ( 1.0 - texelB.w ) ) * uSurface ) ).z );

  nx = ( local.x / uHalf.x );
  glass = ( glass * pow( clamp( ( vec3( 1.0 ) - ( vec3( 1.0, 1.0, 0.72 ) * vec3( ( ( ( ( smoothstep( 0.75, -0.05, ( local.y / uHalf.y ) ) * ( ( nx * -0.12 ) + 1.0 ) ) * uTopRefl ) * 0.6 ) + 0.02 ) ) ) ), vec3( 0.0 ), vec3( 1.0 ) ), vec3( 0.45454545454545453 ) ) );

  glass = mix( glass, mix( uFrostCenter, uFrostEdge, pow( depth, 1.6 ) ), uFrost );

  up = clamp( ( - sdfDir.y ), 0.0, 1.0 );
  left = clamp( ( - sdfDir.x ), 0.0, 1.0 );
  right = clamp( sdfDir.x, 0.0, 1.0 );
  down = clamp( sdfDir.y, 0.0, 1.0 );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.19 ), ( uBevel * -0.024 ), dist ) * ( ( ( up + ( left * 0.6 ) ) + ( right * 0.3 ) ) + ( down * 0.15 ) ) ) * uInner ) * 2.2 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.73 ), ( uBevel * -0.13 ), dist ) * left ) * uInner ) * 2.0 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( exp( ( - pow( abs( ( ( dist + ( uBevel * 0.45 ) ) / ( uBevel * 0.26 ) ) ), 2.0 ) ) ) * ( ( ( ( right * 0.9 ) + ( up * 0.5 ) ) + ( left * 0.4 ) ) + ( down * 0.3 ) ) ) * uInner ) * 1.5 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );

  lightCos = dot( sdfDir, uLightDir );
  facing = clamp( lightCos, 0.0, 1.0 );
  rimCol = mix( vec3( 1.0, 1.0, 1.0 ), mix( vec3( 0.82, 0.9, 1.08 ), vec3( 1.2, 0.95, 0.78 ), smoothstep( 0.1, -0.5, nx ) ), ( down * 0.6 ) );
  away = clamp( ( - lightCos ), 0.0, 1.0 );
  lean = ( uLightMix * 0.4 );
  rimCol = mix( rimCol, vec3( 0.12, 0.6, 1.2 ), ( mix( left, away, lean ) * 0.85 ) );
  rimW = max( ( uDevicePx * 1.1 ), 1.0 );
  glass = ( glass + ( rimCol * vec3( ( ( ( smoothstep( ( rimW * 1.6 ), 0.0, abs( ( dist + ( rimW * 1.8 ) ) ) ) * mix( ( ( ( ( pow( right, 2.0 ) * exp( ( - pow( abs( ( local.y / 30.0 ) ), 2.0 ) ) ) ) * 0.9 ) + ( pow( down, 2.0 ) * 0.2 ) ) + ( pow( left, 2.0 ) * 0.55 ) ), ( ( pow( facing, 2.0 ) * 0.9 ) + ( pow( away, 2.0 ) * 0.55 ) ), lean ) ) * uRim ) + ( ( pow( clamp( ( 1.0 - normal.z ), 0.0, 1.0 ), 6.0 ) * mix( right, facing, lean ) ) * 0.02 ) ) ) ) );

  glass = ( glass + ( vec3( 1.0, 0.92, 0.86 ) * vec3( ( ( smoothstep( 0.72, 0.98, depth ) * down ) * uCaustic ) ) ) );

  glass = mix( glass, vec3( 1.0, 1.0, 1.0 ), ( uLight.w * max( ( 1.0 - ( length( ( ( p - uCenter ) - uLight.xy ) ) / max( uLight.z, 0.001 ) ) ), 0.0 ) ) );

  aa = max( fwidth( dist ), 0.0001 );
  mask = ( smoothstep( aa, ( - aa ), dist ) * uLensOn );

  stFg = vec2( vUv.x, vUv.y );
  stFront = stFg;
  fgTexel = texture( uFront, stFront );
  fg = ( fgTexel * vec4( ( 1.0 - ( ( mask * ( 1.0 - uFrost ) ) * uFgHide ) ) ) );

  qNear = ( ( abs( ( local - vec2( 0.0, uShOff ) ) ) - uHalf ) + vec2( uRadius ) );
  qFar = ( ( abs( ( local - vec2( 0.0, ( uShOff * 1.6 ) ) ) ) - uHalf ) + vec2( uRadius ) );
  keep = pow( clamp( ( 1.0 - ( ( clamp( ( ( ( ( ( 1.0 - smoothstep( -6.0, uShSoft, ( ( length( max( qNear, 0.0 ) ) + min( max( qNear.x, qNear.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) + ( ( 1.0 - smoothstep( -10.0, ( uShSoft * 1.5 ), ( ( length( max( qFar, 0.0 ) ) + min( max( qFar.x, qFar.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) ) * ( ( smoothstep( -0.1, 0.9, ( local.y / uHalf.y ) ) * 0.92 ) + 0.08 ) ) * smoothstep( -4.0, 14.0, dist ) ), 0.0, 0.85 ) * smoothstep( 0.0, 14.0, min( min( px.x, px.y ), min( ( uSize.x - px.x ), ( uSize.y - px.y ) ) ) ) ) * uLensOn ) ), 0.0, 1.0 ), 0.45454545454545453 );

  col = ( fg + ( mix( vec4( ( base.xyz * vec3( keep ) ), ( base.w + ( ( 1.0 - base.w ) * ( 1.0 - keep ) ) ) ), vec4( clamp( glass, vec3( 0.0 ), vec3( 1.0 ) ), 1.0 ), mask ) * vec4( ( 1.0 - fg.w ) ) ) );
  outColor = max( vec4( col.xyz, col.w ), 0.0 );
}
`,le=["uSize","uUnit","uCenter","uStretch","uHalf","uRadius","uBevel","uRefract","uShift","uMag","uDisp","uBlurC","uBlurE","uBlurShift","uSurface","uTopRefl","uFrostCenter","uFrostEdge","uFrost","uInner","uLightDir","uLightMix","uDevicePx","uRim","uCaustic","uLight","uLensOn","uFgHide","uShSoft","uShOff","uShOp"],Le=/^(#[\da-f]+|rgba?\([\d\s.,/%]+\))$/i,V=(g,d)=>[Math.min(g[0],d[0]),Math.min(g[1],d[1]),Math.max(g[2],d[2]),Math.max(g[3],d[3])],A=([g,d,M,L])=>(M-g)*(L-d);function ce(){const g=document.createElement("canvas");return g.width=2,g.height=2,g}function fe(g){var M;const d=(M=g.closest("[data-theme]"))==null?void 0:M.getAttribute("data-theme");return d?d==="dark"?"dark":"light":document.documentElement.classList.contains("dark")?"dark":"light"}function K(g,d){const[M,L,C]=we(d);g[0]=M,g[1]=L,g[2]=C}const j=()=>Math.min(window.devicePixelRatio||1,2);async function Ue(g){const d=document.createElement("canvas"),M=Math.round(((g==null?void 0:g.width)??1)*j()),L=Math.round(((g==null?void 0:g.height)??1)*j());d.width=Math.max(M,256),d.height=M>256?L:Math.max(L,256);const C=d.getContext("webgl2",{alpha:!0,premultipliedAlpha:!0,antialias:!1,depth:!1,stencil:!1});if(!C)throw new Error("WebGL2 is not available");const t=C;let U=0,P,_=0,H=0,R,q,N=!1,f,l=new Float32Array(0),S=!1;function Q(){t.getExtension("KHR_parallel_shader_compile");const e=(s,o)=>{const i=t.createShader(s);return t.shaderSource(i,o),t.compileShader(i),i};q=[e(t.VERTEX_SHADER,Se),e(t.FRAGMENT_SHADER,Be)],R=t.createProgram();for(const s of q)t.attachShader(R,s);t.bindAttribLocation(R,0,"aPos"),t.bindAttribLocation(R,1,"aUv"),t.linkProgram(R),t.flush(),N=!1,t.bindBuffer(t.ARRAY_BUFFER,t.createBuffer()),t.bufferData(t.ARRAY_BUFFER,Fe,t.STATIC_DRAW),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,2,t.FLOAT,!1,16,0),t.enableVertexAttribArray(1),t.vertexAttribPointer(1,2,t.FLOAT,!1,16,8),t.disable(t.BLEND),t.disable(t.DEPTH_TEST),t.enable(t.SCISSOR_TEST),t.pixelStorei(t.UNPACK_FLIP_Y_WEBGL,!0),t.pixelStorei(t.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!0),t.pixelStorei(t.UNPACK_COLORSPACE_CONVERSION_WEBGL,t.NONE),t.activeTexture(t.TEXTURE1),t.bindTexture(t.TEXTURE_2D,t.createTexture()),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR),t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,1,1,0,t.RGBA,t.UNSIGNED_BYTE,new Uint8Array(4)),t.activeTexture(t.TEXTURE0),P=t.createFramebuffer(),t.bindFramebuffer(t.FRAMEBUFFER,P);const a=t.createRenderbuffer();t.bindRenderbuffer(t.RENDERBUFFER,a),t.framebufferRenderbuffer(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0,t.RENDERBUFFER,a),t.bindFramebuffer(t.FRAMEBUFFER,null),_=H=0}Q(),S=!0;function Z(){if(N)return!0;if(!t.getProgramParameter(R,t.LINK_STATUS)){if(t.isContextLost())return!1;for(const s of q)t.getShaderParameter(s,t.COMPILE_STATUS)||console.warn("[liquid-glass] control shader failed to compile",t.getShaderInfoLog(s));return console.warn("Liquid glass renderer unavailable: the glass shader did not link"),S=!1,W(!0),!1}N=!0,t.useProgram(R);const e=t.getUniformBlockIndex(R,"Lens");t.uniformBlockBinding(R,e,0);const a=t.getActiveUniforms(R,t.getUniformIndices(R,[...le]),t.UNIFORM_OFFSET);return f=Object.fromEntries(le.map((s,o)=>[s,a[o]/4])),l=new Float32Array(t.getActiveUniformBlockParameter(R,e,t.UNIFORM_BLOCK_DATA_SIZE)/4),t.bindBufferBase(t.UNIFORM_BUFFER,0,t.createBuffer()),t.bufferData(t.UNIFORM_BUFFER,l.byteLength,t.DYNAMIC_DRAW),t.uniform1i(t.getUniformLocation(R,"uBack"),0),t.uniform1i(t.getUniformLocation(R,"uFront"),1),!0}function $(e,a){return e?t.bindTexture(t.TEXTURE_2D,e):(e=t.createTexture(),t.bindTexture(t.TEXTURE_2D,e),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR_MIPMAP_LINEAR)),t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,t.RGBA,t.UNSIGNED_BYTE,a),t.generateMipmap(t.TEXTURE_2D),e}function J(e,a,s,o,i){if(!Number.isFinite(a+s+o+i))return[0,0,e.devW,e.devH];const c=n=>Math.min(Math.max(n,0),e.devW),u=n=>Math.min(Math.max(n,0),e.devH);return[c(Math.floor(a)-3),u(Math.floor(s)-3),c(Math.ceil(o)+3),u(Math.ceil(i)+3)]}function he(e){const{center:a,half:s,stretch:o,unit:i,shOp:c,shSoft:u,shOff:n}=e.u;if(!l.every(Number.isFinite)||c!==0&&!(u>0))return[0,0,e.devW,e.devH];const r=m=>c===0?0:Math.max(0,u+m*n,1.5*u+m*1.6*n),h=(s[0]+r(0))*o[0];return J(e,(a[0]-h)*i,(a[1]-(s[1]+r(-1))*o[1])*i,(a[0]+h)*i,(a[1]+(s[1]+r(1))*o[1])*i)}function ee(e){const a=e.bgCanvas.getContext("2d");return a.setTransform(1,0,0,1,0,0),a.clearRect(0,0,e.devW,e.devH),a.setTransform(e.dpr,0,0,e.dpr,0,0),a}function me(e,a,s){if(!S)return;const o=[a,...Object.values(s)],i=e.painted;if(i&&o.every((m,p)=>Object.is(m,i[p])&&(typeof m!="string"||Le.test(m))))return;e.painted=o;const[c,u,n,r]=a(ee(e),s);e.bgTex=$(e.bgTex,e.bgCanvas);const h=J(e,c*e.dpr,u*e.dpr,n*e.dpr,r*e.dpr);e.fresh=V(e.inked??h,h),e.inked=h}const y=new Set,G=window.matchMedia("(prefers-reduced-motion: reduce)");let O=0;const w=()=>{O||(O=requestAnimationFrame(oe))};let I=!1,z=0;const W=e=>{if(clearTimeout(z),I!==e){I=e;for(const a of y)a.onGone(I)}};d.addEventListener("webglcontextlost",e=>{e.preventDefault(),S=!1,clearTimeout(z),z=window.setTimeout(()=>W(!0),ye)}),d.addEventListener("webglcontextrestored",()=>{for(const e of y)e.bgTex=e.painted=e.sent=null,e.dirty=!0;Q(),S=Z(),S&&W(!1),w()});const te=new IntersectionObserver(e=>{for(const a of e)for(const s of y)s.canvas===a.target&&(s.visible=a.isIntersecting,s.visible&&(s.dirty=!0));w()}),ae=()=>{y.forEach(e=>e.dirty=!0),w()};new MutationObserver(ae).observe(document.documentElement,{attributes:!0,attributeFilter:["data-theme"],subtree:!0}),new MutationObserver(ae).observe(document.documentElement,{attributes:!0,attributeFilter:["class"]});function ne(e,a){const s=j(),o=Math.max(2,Math.round(a.width*s)),i=Math.max(2,Math.round(a.height*s));o===e.devW&&i===e.devH&&s===e.dpr||(e.devW=o,e.devH=i,e.dpr=s,e.canvas.width=o,e.canvas.height=i,e.bgCanvas.width=o,e.bgCanvas.height=i,e.painted=e.sent=null)}const x={x:0,y:0,active:!1,moved:!1,mix:0};window.addEventListener("pointermove",e=>{x.x=e.clientX,x.y=e.clientY,x.active=!0,x.moved=!0,w()},{passive:!0}),window.addEventListener("scroll",()=>{x.moved=!0,w()},{passive:!0,capture:!0}),document.documentElement.addEventListener("pointerleave",()=>{x.active=!1,x.moved=!0,w()});for(const e of["pointerdown","pointerup","pointercancel","pointerout"])window.addEventListener(e,w,{passive:!0,capture:!0});const v={x:0,y:0,over:null,id:-1};window.addEventListener("pointermove",e=>{e.pointerId===v.id&&(v.x=e.clientX,v.y=e.clientY,v.over=e.target)},{passive:!0,capture:!0}),window.addEventListener("pointerdown",e=>{e.button!==0||Ee.has(e)||(v.x=e.clientX,v.y=e.clientY,v.over=e.target,v.id=e.pointerId)},{passive:!0,capture:!0});const re=e=>{if(e.pointerId===v.id){v.id=-1;for(const a of y)a.light.press=!1}};window.addEventListener("pointerup",re,{passive:!0,capture:!0}),window.addEventListener("pointercancel",re,{passive:!0,capture:!0});const ie=e=>{if(e.key!==" "&&e.key!=="Enter")return;const a=e.type==="keydown";if(a&&e.repeat)return;const s=document.activeElement;for(const o of y){const i=o.canvas.parentElement,c=a&&!!s&&!!i&&(i.contains(s)||s.contains(i));c&&!o.light.key&&!o.light.press&&(o.light.x=o.light.y=0),o.light.key=c}w()};window.addEventListener("keydown",ie,!0),window.addEventListener("keyup",ie,!0),window.addEventListener("focusout",()=>{for(const e of y)e.light.key=!1;w()},!0);function ge(e,a,s,o){const i=e.light,c=e.u.light;if(e.lensHx>0&&v.id!==-1&&!i.press){const E=e.canvas.getBoundingClientRect(),B=E.left+e.lensX*a.unit,ue=E.top+e.lensY*a.unit,Y=e.canvas.parentElement;Math.abs(v.x-B)<=e.lensHx*a.unit&&Math.abs(v.y-ue)<=e.lensHy*a.unit&&!!Y&&v.over instanceof Node&&Y.contains(v.over)&&!Y.matches(':disabled, [data-disabled], [aria-disabled="true"]')&&(i.press=!0,i.x=v.x-B,i.y=v.y-ue)}const u=i.press||i.key,n=u?T.press:0;let r=!1;o?(i.glow.x=n,i.glow.v=0):r=Re(i.glow,n,u?{omega:2*Math.PI/Math.max(T.rise,.01),zeta:Math.min(1,Math.max(.05,1-T.riseBounce))}:{omega:2*Math.PI/Math.max(T.fade,.01),zeta:1},s);const h=Math.min(1,Math.max(0,i.glow.x)),m=fe(e.canvas)==="dark"?T.strengthDark:T.strength,p=Math.min(Math.max(T.sizeMin,T.sizeMax),Math.max(T.sizeMin,T.size*2*Math.max(e.lensHx,e.lensHy)*a.unit)),b=h>0?[i.x/a.unit,i.y/a.unit,p/a.unit,h*Math.min(1,Math.max(0,m))]:[0,0,1,0],F=b[0]!==c[0]||b[1]!==c[1]||b[2]!==c[2]||b[3]!==c[3];if(F)for(let E=0;E<4;E++)c[E]=b[E];return{changed:F,moving:r}}function se(e,a){const s=e.canvas.getBoundingClientRect(),o=x.x-(s.left+e.lensX*a.unit),i=x.y-(s.top+e.lensY*a.unit),u=Math.hypot(o,i)>.5?Math.round(Math.atan2(i,o)*(360/Math.PI)):e.aim,n=a.cursorLight?x.mix:0,r=n===e.u.lightMix&&(n===0||u===e.aim);return u!==e.aim&&(e.aim=u,e.u.lightDir[0]=Math.cos(u*Math.PI/360),e.u.lightDir[1]=Math.sin(u*Math.PI/360)),e.u.lightMix=n,!r}const D=[];function X(e){if(!S||!e.bgTex||!Z())return;U=Math.max(U,e.devH),d.width<e.devW&&(d.width=e.devW),d.height<U&&(d.height=U);const a=e.u;l.set(a.size,f.uSize),l[f.uUnit]=a.unit,l[f.uDevicePx]=a.devicePx,l[f.uBlurShift]=a.blurShift,l.set(a.center,f.uCenter),l.set(a.half,f.uHalf),l[f.uRadius]=a.radius,l[f.uBevel]=a.bevel,l[f.uRefract]=a.refract,l[f.uMag]=a.mag,l[f.uDisp]=a.disp,l[f.uBlurC]=a.blurC,l[f.uBlurE]=a.blurE,l[f.uFrost]=a.frost,l[f.uRim]=a.rim,l[f.uCaustic]=a.caustic,l[f.uInner]=a.inner,l[f.uTopRefl]=a.topRefl,l[f.uShOp]=a.shOp,l[f.uShSoft]=a.shSoft,l[f.uShOff]=a.shOff,l.set(a.stretch,f.uStretch),l.set(a.shift,f.uShift),l.set(a.frostCenter,f.uFrostCenter),l.set(a.frostEdge,f.uFrostEdge),l.set(a.surface,f.uSurface),l[f.uLensOn]=a.lensOn,l.set(a.lightDir,f.uLightDir),l[f.uLightMix]=a.lightMix,l.set(a.light,f.uLight);const s=U-e.devH,o=new Uint32Array(l.buffer),i=s===e.low?e.sent:null;if(!e.fresh&&(i!=null&&i.every((r,h)=>r===o[h])))return;const c=he(e),u=[0,0,e.devW,e.devH];let n=[u];if(i){const r=V(e.lens,c),h=V(r,e.fresh??r),m=e.fresh&&A(h)>A(r)+A(e.fresh)?[r,e.fresh]:[h];m.reduce((p,b)=>p+A(b),0)<A(u)/2&&(n=m)}e.sent=o.slice(),e.low=s,e.lens=c,e.fresh=null,e.parts=n,D.push(e)}function xe(){const e=D.length>1;e&&(_!==d.width||H!==d.height)&&(_=d.width,H=d.height,t.renderbufferStorage(t.RENDERBUFFER,t.RGBA8,_,H));const a=[],s=()=>{for(const{v:u,part:n,x:r,y:h}of a.splice(0)){const[m,p,b,F]=n,E=b-m,B=F-p;u.ctx.clearRect(m,p,E,B),u.ctx.drawImage(d,r,d.height-h-B,E,B,m,p,E,B)}};let o=0,i=0,c=0;for(const u of D){const n=u.low+u.devH;e&&t.bindFramebuffer(t.FRAMEBUFFER,P),t.viewport(0,u.low,u.devW,u.devH),t.bindTexture(t.TEXTURE_2D,u.bgTex),t.bufferSubData(t.UNIFORM_BUFFER,0,u.sent);for(const[r,h,m,p]of u.parts)t.scissor(r,n-p,m-r,p-h),t.drawArrays(t.TRIANGLES,0,6);e&&t.bindFramebuffer(t.DRAW_FRAMEBUFFER,null);for(const r of u.parts){const[h,m,p,b]=r,F=p-h,E=b-m;if(!e){a.push({v:u,part:r,x:h,y:n-b});continue}o+F>d.width&&(i+=c,o=c=0),i+E>d.height&&(s(),o=i=c=0),t.scissor(o,i,F,E),a.length||t.clear(t.COLOR_BUFFER_BIT),t.blitFramebuffer(h,n-b,p,n-m,o,i,o+F,i+E,t.COLOR_BUFFER_BIT,t.NEAREST),a.push({v:u,part:r,x:o,y:i}),o+=F,c=Math.max(c,E)}}s(),e&&t.bindFramebuffer(t.FRAMEBUFFER,null),D.length=0}let pe=null;function ve(e,a){const s=e.spec();ne(e,s);const o=fe(e.canvas),i=be[o];let c=!0;const u=e.direct?ee(e):e.bgCanvas.getContext("2d"),n=s.draw(u,pe??(pe=ce().getContext("2d")),i,o,(h,m)=>{c=!1,me(e,h,m)});e.direct=c,c&&S&&(e.bgTex=$(e.bgTex,e.bgCanvas),e.fresh=[0,0,e.devW,e.devH]);const r=e.u;r.size[0]=e.devW,r.size[1]=e.devH,r.unit=s.unit*e.dpr,r.devicePx=1/(s.unit*e.dpr),r.blurShift=Math.log2(Math.max(s.unit*e.dpr/Te,.001)),r.center[0]=n.x,r.center[1]=n.y,r.half[0]=Math.max(n.hx,.5),r.half[1]=Math.max(n.hy,.5),r.radius=Math.max(0,Math.min(n.radius,Math.min(n.hx,n.hy)-.5)),r.bevel=Math.max(n.bevel,1),r.refract=n.refract,r.mag=n.mag,r.disp=n.disp,r.blurC=n.blurCenter,r.blurE=n.blurEdge,r.frost=n.frost,r.rim=n.rim,r.caustic=n.caustic,r.inner=n.inner,r.topRefl=n.topRefl,r.shOp=n.shadowOpacity,r.shSoft=n.shadowSoftness,r.shOff=n.shadowOffset,r.stretch[0]=n.stretchX,r.stretch[1]=n.stretchY,r.shift[0]=n.shiftX,r.shift[1]=0,K(r.frostCenter,n.frostCenter??i.frostCenter),K(r.frostEdge,n.frostEdge??i.frostEdge),(a||!e.surface)&&(e.surface=getComputedStyle(e.canvas).getPropertyValue("--glass-surface").trim()||i.surface),K(r.surface,e.surface.startsWith("#")?e.surface:i.surface),r.lensOn=n.visible===!1?0:1,e.lensX=n.x,e.lensY=n.y,e.lensHx=n.visible===!1?0:n.hx*n.stretchX,e.lensHy=n.visible===!1?0:n.hy*n.stretchY,se(e,s),X(e)}let k=0;function oe(e){var u;O=0;const a=k?Math.min((e-k)/1e3,1/30):1/60;k=e;const s=x.active?1:0,o=x.mix;x.mix=G.matches?s:x.mix+(s-x.mix)*Math.min(1,a*6),Math.abs(x.mix-s)<.002&&(x.mix=s);const i=x.moved||x.mix!==o;x.moved=!1;let c=x.mix!==s;for(const n of y){const r=n.spec(),h=((u=r.step)==null?void 0:u.call(r,a,G.matches))??!1;if(h&&(c=!0),!n.visible)continue;const m=ge(n,r,a,G.matches);if(m.moving&&(c=!0),h||n.dirty){const p=n.dirty;n.dirty=!1,ve(n,p)}else if(i&&n.devW>0){const p=n.spec();(p.cursorLight&&se(n,p)||m.changed)&&X(n)}else m.changed&&n.devW>0&&X(n)}D.length&&xe(),c?O=requestAnimationFrame(oe):k=0}return w(),{async createView(e,a,s){const o={canvas:e,ctx:e.getContext("2d",{willReadFrequently:!1}),spec:a,onGone:s,bgCanvas:ce(),bgTex:null,painted:null,direct:!0,inked:null,fresh:null,sent:null,low:0,lens:[0,0,0,0],parts:[],u:Me(),devW:0,devH:0,dpr:0,dirty:!0,visible:!0,surface:"",lensX:0,lensY:0,aim:9999,lensHx:0,lensHy:0,light:{glow:{x:0,v:0},x:0,y:0,press:!1,key:!1}};y.add(o);for(const i of[e,o.bgCanvas])i.addEventListener("contextrestored",()=>o.painted=o.sent=null);return I&&s(!0),te.observe(e),ne(o,a()),w(),{invalidate:()=>{o.dirty=!0,w()},dispose:()=>{y.delete(o),te.unobserve(e),t.deleteTexture(o.bgTex)}}}}}let de=null;function Ce(g){return de??(de=Ue(g)),de}export{Ce as getGlassRuntime};
