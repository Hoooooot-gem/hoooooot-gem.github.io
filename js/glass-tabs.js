/* ============================================================
   js/glass-tabs.js — Liquid Glass GlassTabs（静态站点运行时）
   ------------------------------------------------------------
   逐项移植 bilalgursen/liquid-glass 的 glass-tabs.tsx / glass-lens.tsx：
     · 选中切换：镜头以 slide 弹簧(ω14 ζ0.75)滑向新选项，行进中
       宽 +12% / 高 +35%（press 弹簧 ω16 ζ0.6），透明玻璃折射经过的
       标签与轨道；落点瞬间亮一下（GLOW_BRIEF：50ms 保持后快速衰减）
     · 按住另一项 100ms：玻璃从按压处长出（bud 弹簧），静止高光
       140ms 淡出；可左右拖动，松手选中最近项；没有点选则 80ms 后缩回
     · 键盘：方向键 / Home / End 切换（直接跳转，不做滑行）
     · prefers-reduced-motion：不做动画，直接跳转
     · 轨道边缘折射与镜头折射：与参考实现同源的 feDisplacementMap，
       通过 backdrop-filter 直接弯折真实页面像素
   标记：给容器加 data-glass-tabs（可选 data-gt-size / data-gt-theme /
   data-gt-controlled / data-gt-fill），脚本自动接管。
   ============================================================ */

(function () {
    'use strict';

    var doc = document;
    var REDUCED = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    var SEL = '[data-glass-tabs]';
    var SVGNS = 'http://www.w3.org/2000/svg';
    var XLINK = 'http://www.w3.org/1999/xlink';

    /* 与参考实现 engine.ts 的 SPRINGS 完全一致 */
    var SPRING = {
        slide: { omega: 14, zeta: 0.75 },   /* 镜头滑向新选项 */
        drag: { omega: 40, zeta: 0.999 },   /* 拖动时跟随手指 */
        press: { omega: 16, zeta: 0.6 }     /* 按压 / 长出 / 体积膨胀 */
    };
    var TRAVEL_W = 0.12;   /* 行进中宽 +12% */
    var TRAVEL_H = 0.35;   /* 行进中高 +35% */
    var HOLD = 100;        /* 按住另一项多久后玻璃长出（ms） */
    var GRACE = 80;        /* 松手后等 click 的宽限（ms） */
    var GLOW_MS = 480;     /* 落点闪光（GLOW_BRIEF）总时长 */

    /* ---------- 1. 基础工具 ---------- */

    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

    function smoothstep(a, b, x) {
        var t = clamp((x - a) / (b - a), 0, 1);
        return t * t * (3 - 2 * t);
    }

    /* 与参考实现相同的解析解弹簧积分器 */
    function stepSpring(s, target, cfg, dt) {
        var d = s.x - target;
        if (cfg.zeta > 0.9995) {
            var b = s.v + cfg.omega * d;
            var e = Math.exp(-cfg.omega * dt);
            s.x = target + (d + b * dt) * e;
            s.v = (s.v - cfg.omega * b * dt) * e;
        } else {
            var wd = cfg.omega * Math.sqrt(1 - cfg.zeta * cfg.zeta);
            var bb = (s.v + cfg.zeta * cfg.omega * d) / wd;
            var ee = Math.exp(-cfg.zeta * cfg.omega * dt);
            var co = Math.cos(wd * dt);
            var si = Math.sin(wd * dt);
            var x = (d * co + bb * si) * ee;
            s.x = target + x;
            s.v = ee * wd * (bb * co - d * si) - cfg.zeta * cfg.omega * x;
        }
        return Math.abs(s.x - target) > 0.08 || Math.abs(s.v) > 0.25;
    }

    function parseColor(str) {
        if (!str) return null;
        var m = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+%?))?\s*\)/);
        if (!m) return null;
        var a = 1;
        if (m[4] !== undefined) a = m[4].charAt(m[4].length - 1) === '%' ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
        return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), a];
    }

    function luminance(c) {
        function f(v) {
            v /= 255;
            return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        }
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    }

    /* ---------- 2. 折射贴图（feDisplacementMap） ---------- */

    var defsEl = null;
    var filterCache = new Map();
    var filterSeq = 0;

    function ensureDefs() {
        if (defsEl && defsEl.isConnected) return defsEl;
        defsEl = doc.getElementById('gt-defs');
        if (!defsEl) {
            defsEl = doc.createElementNS(SVGNS, 'svg');
            defsEl.setAttribute('id', 'gt-defs');
            defsEl.setAttribute('aria-hidden', 'true');
            defsEl.setAttribute('focusable', 'false');
            defsEl.setAttribute('width', '0');
            defsEl.setAttribute('height', '0');
            defsEl.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
            doc.body.appendChild(defsEl);
        }
        return defsEl;
    }

    function sdBox(px, py, bx, by) {
        var dx = Math.abs(px) - bx;
        var dy = Math.abs(py) - by;
        return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
    }

    function encodeMap(w, h, offsets, max) {
        if (max < 0.01) return null;
        var scale = Math.max(1, max * 2);
        var canvas = doc.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext('2d');
        if (!ctx) return null;
        var image = ctx.createImageData(w, h);
        var data = image.data;
        for (var i = 0; i < w * h; i++) {
            data[i * 4] = Math.round((offsets[i * 2] / scale + 0.5) * 255);
            data[i * 4 + 1] = Math.round((offsets[i * 2 + 1] / scale + 0.5) * 255);
            data[i * 4 + 2] = 128;
            data[i * 4 + 3] = 255;
        }
        ctx.putImageData(image, 0, 0);
        return { href: canvas.toDataURL(), scale: scale };
    }

    /* 轨道：与 liquid-glass.js 同构，只有紧贴边缘的一圈偏折（ratio^8 衰减） */
    function bakeTrackMap(w, h, radius) {
        var hx = w / 2, hy = h / 2;
        var minHalf = Math.min(hx, hy);
        var r = Math.min(radius, minHalf);
        var band = Math.max(1, Math.min(minHalf, 26));
        var refr = Math.min(4.2, Math.max(1.8, minHalf * 0.16));
        var offsets = new Float32Array(w * h * 2);
        var max = 0;
        for (var y = 0; y < h; y++) {
            var py = y + 0.5 - hy;
            for (var x = 0; x < w; x++) {
                var px = x + 0.5 - hx;
                var d = sdBox(px, py, hx - r, hy - r) - r;
                var ratio = clamp(1 - Math.abs(d) / band, 0, 1);
                var gate = smoothstep(1.5, -0.5, d);
                var k = Math.pow(ratio, 8) * gate;
                if (k < 0.0005) continue;
                var len = Math.max(Math.hypot(px, py), 0.0001);
                var ox = (-px / len) * k * refr;
                var oy = (-py / len) * k * refr;
                var i = (y * w + x) * 2;
                offsets[i] = ox;
                offsets[i + 1] = oy;
                if (Math.abs(ox) > max) max = Math.abs(ox);
                if (Math.abs(oy) > max) max = Math.abs(oy);
            }
        }
        return encodeMap(w, h, offsets, max);
    }

    /* 镜头：整枚胶囊都是曲面 —— 中心约 12% 放大，边缘再向中心弯折一圈（幅度收在不会折叠文字的范围内） */
    function bakeLensMap(w, h) {
        var hx = w / 2, hy = h / 2;
        var r = Math.min(hx, hy);
        var band = Math.max(6, r * 0.95);
        var pull = Math.max(2.5, r * 0.2);
        var offsets = new Float32Array(w * h * 2);
        var max = 0;
        for (var y = 0; y < h; y++) {
            var py = y + 0.5 - hy;
            for (var x = 0; x < w; x++) {
                var px = x + 0.5 - hx;
                var d = sdBox(px, py, hx - r, hy - r) - r;   /* 内部为负 */
                var depth = Math.max(0, -d);
                var gate = smoothstep(1.4, -0.6, d);
                if (gate <= 0.001) continue;
                var t = Math.max(0, 1 - depth / band);
                var k = Math.pow(t, 2) * gate;
                var len = Math.max(Math.hypot(px, py), 0.0001);
                var bend = k * pull;
                var mag = 0.13 * gate;
                var ox = (-px / len) * bend - px * mag;
                var oy = (-py / len) * bend - py * mag;
                var i = (y * w + x) * 2;
                offsets[i] = ox;
                offsets[i + 1] = oy;
                if (Math.abs(ox) > max) max = Math.abs(ox);
                if (Math.abs(oy) > max) max = Math.abs(oy);
            }
        }
        return encodeMap(w, h, offsets, max);
    }

    function getFilter(w, h, kind) {
        w = Math.max(8, Math.round(w));
        h = Math.max(8, Math.round(h));
        var key = kind + '|' + w + 'x' + h;
        var hit = filterCache.get(key);
        if (hit) return hit;

        var map = kind === 'lens' ? bakeLensMap(w, h) : bakeTrackMap(w, h, Math.min(w, h) / 2);
        if (!map) return null;

        var id = 'gt-f' + (++filterSeq);
        var svg = ensureDefs();

        var filter = doc.createElementNS(SVGNS, 'filter');
        filter.setAttribute('id', id);
        filter.setAttribute('x', '0');
        filter.setAttribute('y', '0');
        filter.setAttribute('width', '100%');
        filter.setAttribute('height', '100%');
        filter.setAttribute('color-interpolation-filters', 'sRGB');

        var feImage = doc.createElementNS(SVGNS, 'feImage');
        feImage.setAttribute('href', map.href);
        feImage.setAttributeNS(XLINK, 'href', map.href);
        feImage.setAttribute('x', '0');
        feImage.setAttribute('y', '0');
        feImage.setAttribute('width', String(w));
        feImage.setAttribute('height', String(h));
        feImage.setAttribute('preserveAspectRatio', 'none');
        feImage.setAttribute('result', 'map');

        var disp = doc.createElementNS(SVGNS, 'feDisplacementMap');
        disp.setAttribute('in', 'SourceGraphic');
        disp.setAttribute('in2', 'map');
        disp.setAttribute('scale', String(map.scale));
        disp.setAttribute('xChannelSelector', 'R');
        disp.setAttribute('yChannelSelector', 'G');

        filter.appendChild(feImage);
        filter.appendChild(disp);
        svg.appendChild(filter);

        var entry = { id: id, scale: map.scale };
        filterCache.set(key, entry);

        /* 尺寸变体过多时回收最旧的一半 */
        if (filterCache.size > 160) {
            var drop = Math.floor(filterCache.size / 2);
            var iter = filterCache.keys();
            for (var n = 0; n < drop; n++) {
                var k = iter.next();
                if (k.done) break;
                var old = filterCache.get(k.value);
                var el = old && svg.querySelector('#' + old.id);
                if (el) el.remove();
                filterCache.delete(k.value);
            }
        }
        return entry;
    }

    /* ---------- 3. 增强单个 tab 组 ---------- */

    function makeLayer(cls) {
        var s = doc.createElement('span');
        s.className = cls;
        s.setAttribute('aria-hidden', 'true');
        return s;
    }

    function enhance(root) {
        if (!root || !root.getAttribute) return null;
        if (root.__gt) return root.__gt;
        if (!root.matches || !root.matches(SEL)) return null;

        var options = Array.prototype.slice.call(root.children).filter(function (el) {
            return el.tagName === 'BUTTON' || el.tagName === 'A' ||
                el.getAttribute('role') === 'tab' || el.getAttribute('role') === 'radio';
        });
        if (options.length < 2) return null;

        var isNav = root.tagName === 'NAV' || options.every(function (o) { return o.tagName === 'A'; });
        var isTabs = !isNav && (root.getAttribute('role') === 'tablist' ||
            options.some(function (o) { return o.getAttribute('role') === 'tab'; }));
        var kind = isNav ? 'nav' : (isTabs ? 'tabs' : 'radio');
        var controlled = root.hasAttribute('data-gt-controlled');

        var legacyClass = '';
        ['is-active', 'is-on', 'on', 'active'].forEach(function (c) {
            if (!legacyClass && options.some(function (o) { return o.classList.contains(c); })) legacyClass = c;
        });

        root.classList.add('gt');
        root.setAttribute('data-gt-ready', '');
        if (!root.getAttribute('data-gt-size')) root.setAttribute('data-gt-size', 'md');
        if (root.hasAttribute('data-gt-fill')) root.classList.add('gt--fill');

        /* 清掉旧分段控件留下的滑块（Furnish 的 .pill） */
        Array.prototype.slice.call(root.children).forEach(function (el) {
            if (el.classList && el.classList.contains('pill') && el.tagName !== 'BUTTON' && el.tagName !== 'A') {
                root.removeChild(el);
            }
        });

        /* 轨道玻璃层：毛玻璃面 / 边缘折射 / 环形高光 */
        var face = makeLayer('gt-face');
        var refract = makeLayer('gt-refract');
        var rim = makeLayer('gt-rim');
        root.insertBefore(rim, root.firstChild);
        root.insertBefore(refract, rim);
        root.insertBefore(face, refract);

        /* 镜头：折射层与玻璃体分开，保证 backdrop-filter 采样的是轨道与标签 */
        var lensRefract = makeLayer('gt-lens-refract');
        var lens = makeLayer('gt-lens');
        var lensGlass = doc.createElement('i');
        lensGlass.className = 'gt-lens-glass';
        lensGlass.setAttribute('aria-hidden', 'true');
        lens.appendChild(lensGlass);
        root.appendChild(lensRefract);
        root.appendChild(lens);

        /* 选项：内容包进 .gt-in，补上静止高光胶囊 */
        options.forEach(function (opt, i) {
            opt.classList.add('gt-opt');
            if (opt.tagName === 'BUTTON' && !opt.getAttribute('type')) opt.setAttribute('type', 'button');
            var wrap = doc.createElement('span');
            wrap.className = 'gt-in';
            while (opt.firstChild) {
                var n = opt.firstChild;
                if (n.nodeType === 1) {
                    wrap.appendChild(n);
                } else if (n.nodeType === 3) {
                    var txt = n.nodeValue.replace(/\s+/g, ' ').trim();
                    if (txt) {
                        var t = doc.createElement('span');
                        t.className = 'gt-t';
                        t.textContent = txt;
                        wrap.appendChild(t);
                    }
                    opt.removeChild(n);
                } else {
                    opt.removeChild(n);
                }
            }
            var hl = makeLayer('gt-hl');
            hl.setAttribute('data-glass-highlight', '');
            opt.appendChild(hl);
            opt.appendChild(wrap);
        });

        /* ---------- 状态 ---------- */

        var selectedOpt = null;
        var visible = true;
        var target = null;
        var active = false;
        var pressed = false;
        var finger = -1;
        var apart = false;
        var leaving = false;
        var moved = false;
        var byKey = false;
        var dragX = null;
        var downX = 0;
        var downY = 0;
        var holdTimer = 0;
        var graceTimer = 0;
        var glowTimer = 0;
        var raf = 0;
        var lastTs = 0;
        var wasTraveling = false;
        var traveling = false;
        var theme = 'light';
        var hlAlpha = 0.075;
        var lensFilterW = 0;
        var lensFilterH = 0;
        var lensW = 0;
        var lensH = 0;
        var resizeTimer = 0;

        var mx = { x: 0, v: 0 }, my = { x: 0, v: 0 }, mw = { x: 0, v: 0 }, mh = { x: 0, v: 0 };
        var press = { x: 0, v: 0 }, bud = { x: 1, v: 0 };

        /* ---------- 主题（对应官方 dark: 变体） ---------- */

        function detectTone() {
            var forced = root.getAttribute('data-gt-theme');
            if (forced === 'dark' || forced === 'light') return forced;
            var node = root.parentElement;
            while (node && node.nodeType === 1) {
                var bg = getComputedStyle(node).backgroundColor;
                var c = parseColor(bg);
                if (c && c[3] >= 0.5) return luminance(c) <= 0.5 ? 'dark' : 'light';
                node = node.parentElement;
            }
            return 'light';
        }

        function applyTone() {
            theme = detectTone();
            root.setAttribute('data-gt-tone', theme);
            hlAlpha = theme === 'dark' ? 0.34 : 0.075;
        }

        /* ---------- 选中态 ---------- */

        function setActive(next) {
            selectedOpt = next;
            options.forEach(function (o) {
                var on = o === next;
                if (on) o.setAttribute('data-gt-active', '');
                else o.removeAttribute('data-gt-active');

                if (kind === 'radio') {
                    o.setAttribute('role', 'radio');
                    o.setAttribute('aria-checked', on ? 'true' : 'false');
                    o.removeAttribute('aria-pressed');
                } else if (kind === 'tabs') {
                    o.setAttribute('role', 'tab');
                    o.setAttribute('aria-selected', on ? 'true' : 'false');
                } else if (kind === 'nav') {
                    if (on) o.setAttribute('aria-current', 'page');
                    else if (o.getAttribute('aria-current') === 'page' || o.getAttribute('aria-current') === 'true') o.removeAttribute('aria-current');
                }
                if (legacyClass) o.classList.toggle(legacyClass, on);
                o.tabIndex = on ? 0 : -1;
            });
            if (kind === 'radio') root.setAttribute('role', 'radiogroup');
        }

        function readDomActive() {
            var byAttr = null;
            var byData = null;
            options.forEach(function (o) {
                var cls = o.classList.contains('is-active') || o.classList.contains('is-on') ||
                    o.classList.contains('on') || o.classList.contains('active');
                var aria = o.getAttribute('aria-selected') === 'true' || o.getAttribute('aria-checked') === 'true' ||
                    o.getAttribute('aria-current') === 'page' || o.getAttribute('aria-current') === 'true';
                if ((cls || aria) && !byAttr) byAttr = o;
                if (o.hasAttribute('data-gt-active') && !byData) byData = o;
            });
            return byAttr || byData || options[0];
        }

        /* ---------- 几何 ---------- */

        function boxOf(el) {
            var a = root.getBoundingClientRect();
            var b = el.getBoundingClientRect();
            return { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2, w: b.width, h: b.height };
        }

        function measure(opt) {
            if (!opt) return null;
            var b = boxOf(opt);
            if (b.w < 2 || b.h < 2) return null;
            return b;
        }

        function place(b) {
            mx.x = b.x; my.x = b.y; mw.x = b.w; mh.x = b.h;
            mx.v = my.v = mw.v = mh.v = 0;
        }

        function allBoxes() {
            return options.map(function (o) {
                var b = boxOf(o);
                b.el = o;
                return b;
            });
        }

        function nearestOpt(x, list) {
            var best = null, d = Infinity;
            for (var i = 0; i < list.length; i++) {
                var dd = Math.abs(list[i].x - x);
                if (dd < d) { d = dd; best = list[i]; }
            }
            return best;
        }

        function clampGoal(x, all, near) {
            var xs = all.map(function (b) { return b.x; });
            return {
                x: clamp(x, Math.min.apply(null, xs), Math.max.apply(null, xs)),
                y: near.y, w: near.w, h: near.h
            };
        }

        /* ---------- 折射贴图同步 ---------- */

        function syncTrack() {
            var w = root.offsetWidth, h = root.offsetHeight;
            if (w < 12 || h < 12) return;
            var f = getFilter(w, h, 'track');
            if (f) root.style.setProperty('--gt-refract', 'url(#' + f.id + ')');
        }

        /* 折射贴图按“行进最大体积”（宽 +12% / 高 +35%）烘焙；镜头元素保持这个布局尺寸，
           每帧用 transform 的 scale 收放到当前体积 —— 光学随镜头一起缩放（与参考实现同一做法），
           贴图也永远和元素严格对齐。 */
        function syncLensFilter(w, h) {
            w = Math.round(w); h = Math.round(h);
            if (w < 6 || h < 6) return;
            if (w === lensFilterW && h === lensFilterH) return;
            lensFilterW = w; lensFilterH = h;
            lensW = Math.max(8, Math.round(w * (1 + TRAVEL_W)));
            lensH = Math.max(8, Math.round(h * (1 + TRAVEL_H)));
            lens.style.width = lensRefract.style.width = lensW + 'px';
            lens.style.height = lensRefract.style.height = lensH + 'px';
            var f = getFilter(lensW, lensH, 'lens');
            if (f) lensRefract.style.setProperty('--gt-lens-refract', 'url(#' + f.id + ')');
        }

        /* ---------- 镜头绘制 ---------- */

        function apply() {
            var p = clamp(press.x, -0.12, 1.15);
            var pc = clamp(press.x, 0, 1);
            var s = clamp(bud.x, 0.02, 1.15);
            var w = mw.x * (1 + TRAVEL_W * p) * s;
            var h = mh.x * (1 + TRAVEL_H * p) * s;
            var sx = lensW ? w / lensW : 1;
            var sy = lensH ? h / lensH : 1;
            var tr = 'translate3d(' + (mx.x - lensW / 2).toFixed(2) + 'px,' + (my.x - lensH / 2).toFixed(2) + 'px,0) scale(' +
                sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
            var vis = active && s > 0.03;

            lens.style.transform = lensRefract.style.transform = tr;
            lens.style.opacity = vis ? '1' : '0';
            lens.style.visibility = vis ? 'visible' : 'hidden';
            /* 折射层在 pc 0.42–0.62 之间快速切入/切出，避免半透明叠加产生重影 */
            var rop = vis ? smoothstep(0.42, 0.62, pc) : 0;
            lensRefract.style.visibility = rop > 0.01 ? 'visible' : 'hidden';
            lensRefract.style.opacity = rop.toFixed(3);
            /* 静止时镜头体与高光胶囊同色；玻璃态时底色退到几乎透明，才能折射背后的标签 */
            lens.style.backgroundColor = 'rgba(0,0,0,' + (hlAlpha * (1 - pc)).toFixed(4) + ')';
            lens.style.setProperty('--gt-strength', pc.toFixed(3));
            lens.classList.toggle('is-glass', pc > 0.02);
        }

        function glow() {
            lens.classList.remove('is-landed');
            void lens.offsetWidth;
            lens.classList.add('is-landed');
            clearTimeout(glowTimer);
            glowTimer = setTimeout(function () {
                glowTimer = 0;
                lens.classList.remove('is-landed');
                if (!active) return;
                /* 闪光结束时若镜头又在滑行（期间点了别项），交给 frame 落定后再收尾 */
                if (!pressed && !apart && !leaving && !traveling) stop();
                else wake();
            }, GLOW_MS);
        }

        function start() {
            if (active || !target) return;
            place(target);
            active = true;
            root.setAttribute('data-gt-moving', '');
            root.setAttribute('data-gt-traveling', '');
            wake();
        }

        function stop() {
            active = false;
            pressed = false;
            apart = leaving = false;
            dragX = null;
            press.x = press.v = 0;
            bud.x = 1; bud.v = 0;
            wasTraveling = traveling = false;
            clearTimeout(glowTimer); glowTimer = 0;
            lens.classList.remove('is-glass', 'is-landed');
            root.removeAttribute('data-gt-moving');
            root.removeAttribute('data-gt-traveling');
            root.removeAttribute('data-gt-apart');
            var m = measure(selectedOpt);
            if (m) {
                target = m;
                place(m);
                syncLensFilter(m.w, m.h);
            }
            apply();
        }

        function sync(slide) {
            if (!selectedOpt) return;
            var next = measure(selectedOpt);
            var old = target;
            var same = !!next && !!old &&
                Math.abs(next.x - old.x) < 0.5 && Math.abs(next.y - old.y) < 0.5 &&
                Math.abs(next.w - old.w) < 0.5 && Math.abs(next.h - old.h) < 0.5;
            if (same) return;

            /* 长出的玻璃就是新选中的镜头：不再滑行，直接落定 */
            if (apart) {
                apart = leaving = false;
                clearTimeout(graceTimer); graceTimer = 0;
                root.removeAttribute('data-gt-apart');
            }

            if (!slide || byKey || !next || !old || !visible || REDUCED.matches) {
                byKey = false;
                target = next;
                if (active && !pressed) stop();
                if (!active) {
                    if (next) {
                        place(next);
                        syncLensFilter(next.w, next.h);
                    }
                    apply();
                } else if (next) {
                    syncLensFilter(next.w, next.h);
                }
                return;
            }

            start();
            target = next;
            if (next) syncLensFilter(next.w, next.h);
            wake();
        }

        function wake() {
            if (!raf) {
                lastTs = 0;
                raf = requestAnimationFrame(frame);
            }
        }

        function frame(ts) {
            raf = 0;
            if (!active || !target) return;
            var dt = lastTs ? Math.min(0.032, (ts - lastTs) / 1000) : 0.016;
            lastTs = ts;

            var goal = target;
            if (dragX !== null) {
                var all = allBoxes();
                var near = nearestOpt(dragX, all);
                if (near) goal = clampGoal(dragX, all, near);
            }
            var sp = dragX !== null ? SPRING.drag : SPRING.slide;
            var moving = stepSpring(mx, goal.x, sp, dt);
            moving = stepSpring(my, goal.y, sp, dt) || moving;
            moving = stepSpring(mw, goal.w, sp, dt) || moving;
            moving = stepSpring(mh, goal.h, sp, dt) || moving;

            /* 距目标选项 6% 宽以内才算落定，途中镜头保持透明玻璃态 */
            traveling = dragX === null && Math.hypot(mx.x - goal.x, my.x - goal.y) > target.w * 0.06;
            var open = pressed || traveling || apart;
            moving = stepSpring(press, open ? 1 : 0, SPRING.press, dt) || moving;
            moving = stepSpring(bud, leaving ? 0 : 1, SPRING.press, dt) || moving;

            if (!open || leaving) root.removeAttribute('data-gt-traveling');
            else if (active) root.setAttribute('data-gt-traveling', '');

            /* 自己滑到落点：轻轻亮一下（GLOW_BRIEF） */
            if (wasTraveling && !traveling && !pressed && !apart && !leaving) glow();
            wasTraveling = traveling;

            if (leaving && bud.x < 0.02) { stop(); return; }

            apply();

            if (moving || traveling || open || leaving) {
                raf = requestAnimationFrame(frame);
                return;
            }
            if (glowTimer) return;   /* 等落点闪光结束，由 glowTimer 收尾 */
            stop();
        }

        /* ---------- 指针：按住、拖拽、松手 ---------- */

        function localX(e) { return e.clientX - root.getBoundingClientRect().left; }
        function localY(e) { return e.clientY - root.getBoundingClientRect().top; }

        function appear() {
            holdTimer = 0;
            if (!pressed || active || !target || !visible) return;
            var all = allBoxes();
            if (!all.length) return;
            var x = dragX !== null ? dragX : downX;
            var near = nearestOpt(x, all);
            if (!near) return;
            place(clampGoal(x, all, near));
            bud.x = bud.v = 0;
            press.x = 1; press.v = 0;
            apart = true;
            active = true;
            dragX = x;
            root.setAttribute('data-gt-apart', '');
            root.setAttribute('data-gt-moving', '');
            syncLensFilter(near.w, near.h);
            apply();
            wake();
        }

        function leave() {
            graceTimer = 0;
            if (!apart || pressed) return;
            leaving = true;
            root.removeAttribute('data-gt-apart');
            wake();
        }

        function onMove(e) {
            if (e.pointerId !== finger) return;
            var x = localX(e);
            if (!moved && Math.abs(x - downX) < 4) return;
            moved = true;
            dragX = x;
            if (holdTimer) {
                clearTimeout(holdTimer);
                holdTimer = 0;
                appear();
            }
            wake();
        }

        function onUp(e) {
            if (e.pointerId !== finger) return;
            finger = -1;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            clearTimeout(holdTimer); holdTimer = 0;
            pressed = false;

            if (moved && dragX !== null && e.type === 'pointerup') {
                var near = nearestOpt(dragX, allBoxes());
                if (near && near.el !== selectedOpt) {
                    near.el.click();
                } else {
                    apart = false;
                    root.removeAttribute('data-gt-apart');
                }
            }
            /* 松手处没有紧跟的 click：80ms 后玻璃缩回原处 */
            if (apart) {
                if (e.type === 'pointercancel') leave();
                else graceTimer = setTimeout(leave, GRACE);
            }
            dragX = null;
            wake();
        }

        function onDown(e) {
            byKey = false;
            if (e.button !== 0 || finger !== -1 || REDUCED.matches || !target || !visible) return;
            var option = e.target && e.target.closest ? e.target.closest('.gt-opt') : null;
            if (!option || !root.contains(option)) return;
            if (option.disabled || option.getAttribute('aria-disabled') === 'true') return;
            clearTimeout(holdTimer);
            clearTimeout(graceTimer);
            if (leaving) stop();
            pressed = true;
            finger = e.pointerId;
            moved = false;
            downX = localX(e);
            downY = localY(e);
            /* 按在已选中项：镜头原地打开；按在别项：先等 100ms 决定是点击还是长按 */
            var other = !active && option !== selectedOpt && !option.matches(':disabled, [aria-disabled="true"]');
            if (other) holdTimer = setTimeout(appear, HOLD);
            else start();
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
            wake();
        }

        function onClick(e) {
            var option = e.target && e.target.closest ? e.target.closest('.gt-opt') : null;
            if (!option || !root.contains(option)) return;
            if (option.disabled || option.getAttribute('aria-disabled') === 'true') return;
            if (controlled) return;
            if (option !== selectedOpt) {
                setActive(option);
                sync(true);
            }
        }

        function onKey(e) {
            var option = e.target && e.target.closest ? e.target.closest('.gt-opt') : null;
            if (!option || !root.contains(option)) return;
            var idx = options.indexOf(option), n = options.length, next = null;
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = options[(idx + 1) % n];
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = options[(idx - 1 + n) % n];
            else if (e.key === 'Home') next = options[0];
            else if (e.key === 'End') next = options[n - 1];
            else return;
            e.preventDefault();
            if (!next || next.disabled || next.getAttribute('aria-disabled') === 'true') return;

            if (kind === 'nav') {
                /* 导航链接：方向键只移动焦点，回车才跳转 */
                options.forEach(function (o) { o.tabIndex = o === next ? 0 : -1; });
                next.focus();
                return;
            }
            byKey = true;
            next.focus();
            next.click();
            setTimeout(function () { byKey = false; }, 400);
        }

        /* 指针位置：驱动轨道环形高光的方向 + 镜头边缘镜面 */
        function onPointerMove(e) {
            var r = root.getBoundingClientRect();
            if (!r.width || !r.height) return;
            var dx = e.clientX - (r.left + r.width / 2);
            var dy = e.clientY - (r.top + r.height / 2);
            if (Math.abs(dx) + Math.abs(dy) > 1) {
                root.style.setProperty('--gt-light', (Math.atan2(dx, -dy) * 180 / Math.PI).toFixed(1) + 'deg');
            }
            lens.style.setProperty('--gt-mx', (((e.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
            lens.style.setProperty('--gt-my', (((e.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
        }

        function onPointerLeave() {
            root.style.setProperty('--gt-light', '0deg');
        }

        /* ---------- 观察器 ---------- */

        var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
            visible = entries[0].isIntersecting;
            if (visible) {
                syncTrack();
                if (!active) sync(false);
            }
        }, { rootMargin: '120px 0px' }) : null;

        var ro = 'ResizeObserver' in window ? new ResizeObserver(function () {
            syncTrack();
            if (!active) {
                sync(false);
            } else if (target && selectedOpt && !pressed && !apart) {
                var m = measure(selectedOpt);
                if (m && (Math.abs(m.w - target.w) > 0.5 || Math.abs(m.h - target.h) > 0.5 || Math.abs(m.x - target.x) > 0.5)) {
                    target = m;
                    syncLensFilter(m.w, m.h);
                    wake();
                }
            }
        }) : null;

        var mo = new MutationObserver(function (records) {
            var relevant = false;
            for (var i = 0; i < records.length; i++) {
                var r = records[i];
                if (r.type === 'attributes') {
                    if (r.target === root) continue;
                    if (r.target.classList && !r.target.classList.contains('gt-opt')) continue;
                }
                relevant = true;
                break;
            }
            if (!relevant) return;
            var a = readDomActive();
            if (a !== selectedOpt) {
                setActive(a);
                sync(true);
            } else if (!active) {
                sync(false);
            }
        });

        function onResize() {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(function () {
                syncTrack();
                if (!active) sync(false);
                else if (target && selectedOpt) {
                    var m = measure(selectedOpt);
                    if (m) { target = m; syncLensFilter(m.w, m.h); wake(); }
                }
            }, 120);
        }

        function refresh() {
            applyTone();
            syncTrack();
            var a = readDomActive();
            if (a !== selectedOpt) {
                setActive(a);
                sync(true);
            } else if (!active) {
                sync(false);
            }
        }

        /* ---------- 初始化 ---------- */

        applyTone();
        setActive(readDomActive());
        syncTrack();
        var first = measure(selectedOpt);
        if (first) {
            target = first;
            place(first);
            syncLensFilter(first.w, first.h);
        }
        apply();

        root.addEventListener('click', onClick);
        root.addEventListener('keydown', onKey);
        root.addEventListener('pointerdown', onDown);
        root.addEventListener('pointermove', onPointerMove);
        root.addEventListener('pointerleave', onPointerLeave);
        root.addEventListener('pointercancel', onPointerLeave);
        if (io) io.observe(root);
        if (ro) ro.observe(root);
        mo.observe(root, {
            attributes: true,
            attributeFilter: ['class', 'aria-selected', 'aria-checked', 'aria-current', 'aria-pressed', 'data-gt-active'],
            subtree: true,
            childList: true
        });
        window.addEventListener('resize', onResize, { passive: true });
        if (doc.fonts && doc.fonts.ready) {
            doc.fonts.ready.then(function () {
                syncTrack();
                if (!active) sync(false);
            });
        }
        if (REDUCED.addEventListener) {
            REDUCED.addEventListener('change', function () {
                if (REDUCED.matches && active) stop();
            });
        }

        var api = {
            root: root,
            options: options,
            refresh: refresh,
            select: function (opt) {
                if (controlled || !opt || opt === selectedOpt) return;
                setActive(opt);
                sync(true);
            }
        };
        root.__gt = api;
        return api;
    }

    /* ---------- 4. 自动接管与对外接口 ---------- */

    function scan(scope) {
        var list = (scope || doc).querySelectorAll(SEL);
        for (var i = 0; i < list.length; i++) enhance(list[i]);
    }

    function start() {
        scan(doc);
        if ('MutationObserver' in window) {
            var mo = new MutationObserver(function (records) {
                for (var i = 0; i < records.length; i++) {
                    var added = records[i].addedNodes;
                    for (var j = 0; j < added.length; j++) {
                        var n = added[j];
                        if (n.nodeType !== 1 || !n.matches) continue;
                        if (n.matches(SEL)) { enhance(n); continue; }
                        if (n.querySelectorAll) {
                            var inner = n.querySelectorAll(SEL);
                            for (var k = 0; k < inner.length; k++) enhance(inner[k]);
                        }
                    }
                }
            });
            mo.observe(doc.body, { childList: true, subtree: true });
        }
    }

    window.GlassTabs = {
        enhance: function (el) {
            if (typeof el === 'string') el = doc.querySelector(el);
            if (!el) return null;
            if (el.__gt) return el.__gt;
            if (el.matches && el.matches(SEL)) return enhance(el);
            var list = el.querySelectorAll ? el.querySelectorAll(SEL) : [];
            for (var i = 0; i < list.length; i++) enhance(list[i]);
            return el.__gt || null;
        },
        refresh: function (el) {
            if (typeof el === 'string') el = doc.querySelector(el);
            if (!el) return;
            if (el.__gt) { el.__gt.refresh(); return; }
            if (el.matches && el.matches(SEL)) {
                var api = enhance(el);
                if (api) api.refresh();
                return;
            }
            var list = el.querySelectorAll ? el.querySelectorAll(SEL) : [];
            for (var i = 0; i < list.length; i++) {
                if (list[i].__gt) list[i].__gt.refresh();
                else enhance(list[i]);
            }
        },
        scan: scan
    };

    if (doc.readyState === 'loading') {
        doc.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
        start();
    }
})();
