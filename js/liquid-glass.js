/* ============================================================
   js/liquid-glass.js — Liquid Glass 运行时（仅按钮）
   ------------------------------------------------------------
   复刻 bilalgursen/liquid-glass 的三件事，其余交给 CSS：

   1. 边缘折射（refractionMap.ts）
      逐像素生成一张「把中心指向外的法线」编码成 R/G 的贴图，
      写成 feDisplacementMap，由 backdrop-filter: url(#…) 直接
      弯折按钮背后的真实页面。强度沿边缘以 ratio⁸ 衰减，所以只有
      紧贴边缘的一圈发生偏折 —— 与参考实现完全同一套数学。

   2. 弹簧（physics.ts）
      press  ω16 ζ0.60
      hoverX ω17 ζ0.42
      hoverY ω12 ζ0.34
      宽高用不同刚度、低阻尼，过冲不同相，玻璃像一滴液体那样晃。
      悬停 1.04、按下 1.08，并按 1 + 12 / 宽度 封顶。

   3. 指针跟随
      镜面高光在边缘环带上跟着指针滑动；按住拖动时玻璃被「拉」出
      一小段并沿拉力方向拉伸、横向变薄，松手回弹（pull）。

   只处理按钮：卡片、面板、容器一律不接玻璃。
   全程不加 blur / 磨砂 / 底色。
   ============================================================ */

(function () {
    'use strict';

    var doc = document;
    var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');

    /* ---------- 1. 可调参数 ---------- */

    var CFG = {
        hover: 1.04,          // 悬停整体放大
        press: 1.08,          // 按下整体放大
        maxGrowPx: 6,         // 膨胀像素上限（1 + 12 / 宽度）
        refractMax: 4.2,      // 边缘折射最大位移（px）
        refractMin: 1.8,
        refractRatio: 0.16,   // 位移量相对短边的一半
        band: 26,             // 折射带宽上限（px）
        pull: 7,              // 按住拖动的最大位移（px）
        pullGain: 0.16
    };

    var SPRING = {
        press: { omega: 16, zeta: 0.6 },
        hoverX: { omega: 17, zeta: 0.42 },
        hoverY: { omega: 12, zeta: 0.34 }
    };

    /* ---------- 2. 选择器：只挑按钮 ---------- */

    var BUTTON_SEL = [
        'button',
        '[role="button"]',
        '.pill',
        '.tab',
        '.chip',
        '.hamburger',
        '.egg-choice',
        '.product-buy',
        '.video-empty-link',
        'a[class*="btn"]',
        'button[class*="btn"]',
        'label[class*="btn"]',
        'a[class*="-button"]',
        'button[class*="-button"]',
        'label[class*="-button"]'
    ].join(',');

    /* 明确不接玻璃的：表单控件、纯图标链接、
       以及主操作按钮（品牌手册要求主要操作为实心品牌蓝，
       玻璃层会把底色拆掉，主次就没了） */
    var SKIP_SEL = [
        'input',
        'select',
        'textarea',
        '.logo',
        '.social-link',
        '.social-label',
        '.lg-lens',
        /* 实心品牌蓝的主操作：玻璃会把底色拆掉，主次就没了 */
        '.btn--primary',
        '.btn-primary',
        '.pill--solid',
        '.product-buy',
        '.store-btn',
        '.search-submit',
        '.back-home-btn',
        '.lut-confirm-btn--primary',
        '.region-gate-btn--solid',
        /* 分段控件 / 小图标按钮：需要保留自身的实心态 */
        '.tab',
        '.text-btn',
        '.copy-btn',
        /* 媒体视口：不是按钮，玻璃会把圆角改成胶囊 */
        '.lut-viewport',
        /* 页面自带的免玻璃标记：整卡、小图标、文字按钮。
           放在元素自身或它的祖先上都有效（走 closest 判定）。 */
        '.insp-glassoff'
    ].join(',');

    /* ---------- 3. 折射贴图 ---------- */

    var svgNS = 'http://www.w3.org/2000/svg';
    var defsEl = null;
    var filterCache = new Map();   // key -> { id, scale }
    var filterSeq = 0;

    function ensureDefs() {
        if (defsEl && defsEl.isConnected) return defsEl;
        defsEl = doc.getElementById('lg-defs');
        if (!defsEl) {
            defsEl = doc.createElementNS(svgNS, 'svg');
            defsEl.setAttribute('id', 'lg-defs');
            defsEl.setAttribute('aria-hidden', 'true');
            defsEl.setAttribute('focusable', 'false');
            defsEl.setAttribute('width', '0');
            defsEl.setAttribute('height', '0');
            defsEl.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
            doc.body.appendChild(defsEl);
        }
        return defsEl;
    }

    function smoothstep(a, b, x) {
        var t = Math.min(Math.max((x - a) / (b - a), 0), 1);
        return t * t * (3 - 2 * t);
    }

    // 圆角矩形的有符号距离：内部为负，边界为 0，外部为正
    function sdBox(px, py, bx, by) {
        var dx = Math.abs(px) - bx;
        var dy = Math.abs(py) - by;
        return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
    }

    /**
     * 烘焙一张折射贴图（与 refractionMap.ts 同构）：
     * offset = -dir · mag · ratio⁸，R/G 通道编码为 ±0.5 附近。
     */
    function bakeMap(w, h, radius) {
        var canvas = doc.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext('2d');
        if (!ctx) return null;

        var hx = w / 2;
        var hy = h / 2;
        var minHalf = Math.min(hx, hy);
        var r = Math.min(radius, minHalf);
        var band = Math.max(1, Math.min(minHalf, CFG.band));

        // 位移上限：短边的一半越大，允许弯折得越多，但收在 min…max
        var refr = Math.min(CFG.refractMax, Math.max(CFG.refractMin, minHalf * CFG.refractRatio));
        var scale = refr * 2;

        var offsets = new Float32Array(w * h * 2);
        var max = 0;
        var y, x, px, py, d, ratio, gate, len, k, ox, oy, i;

        for (y = 0; y < h; y++) {
            py = y + 0.5 - hy;
            for (x = 0; x < w; x++) {
                px = x + 0.5 - hx;

                d = sdBox(px, py, hx - r, hy - r) - r;
                ratio = Math.min(Math.max(1 - Math.abs(d) / band, 0), 1);
                gate = smoothstep(1.5, -0.5, d);
                k = Math.pow(ratio, 8) * gate;

                if (k < 0.0005) continue;

                len = Math.max(Math.hypot(px, py), 0.0001);
                ox = (-px / len) * k * refr;
                oy = (-py / len) * k * refr;

                i = (y * w + x) * 2;
                offsets[i] = ox;
                offsets[i + 1] = oy;
                if (Math.abs(ox) > max) max = Math.abs(ox);
                if (Math.abs(oy) > max) max = Math.abs(oy);
            }
        }

        if (max < 0.01) return null;

        var image = ctx.createImageData(w, h);
        var data = image.data;
        for (i = 0; i < w * h; i++) {
            data[i * 4] = Math.round((offsets[i * 2] / scale + 0.5) * 255);
            data[i * 4 + 1] = Math.round((offsets[i * 2 + 1] / scale + 0.5) * 255);
            data[i * 4 + 2] = 128;
            data[i * 4 + 3] = 255;
        }
        ctx.putImageData(image, 0, 0);

        return { href: canvas.toDataURL(), scale: scale };
    }

    function getFilter(w, h, radius) {
        var key = w + 'x' + h + 'x' + Math.round(radius);
        var hit = filterCache.get(key);
        if (hit) return hit;

        var map = bakeMap(w, h, radius);
        if (!map) return null;

        var id = 'lg-f' + (++filterSeq);
        var svg = ensureDefs();

        var filter = doc.createElementNS(svgNS, 'filter');
        filter.setAttribute('id', id);
        filter.setAttribute('x', '0');
        filter.setAttribute('y', '0');
        filter.setAttribute('width', '100%');
        filter.setAttribute('height', '100%');
        filter.setAttribute('color-interpolation-filters', 'sRGB');

        var feImage = doc.createElementNS(svgNS, 'feImage');
        feImage.setAttribute('href', map.href);
        feImage.setAttributeNS('http://www.w3.org/1999/xlink', 'href', map.href);
        feImage.setAttribute('x', '0');
        feImage.setAttribute('y', '0');
        feImage.setAttribute('width', String(w));
        feImage.setAttribute('height', String(h));
        feImage.setAttribute('preserveAspectRatio', 'none');
        feImage.setAttribute('result', 'map');

        var disp = doc.createElementNS(svgNS, 'feDisplacementMap');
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

        // 尺寸变体过多时回收最旧的一半，避免无限增长
        if (filterCache.size > 140) {
            var drop = Math.floor(filterCache.size / 2);
            var iter = filterCache.keys();
            for (var n = 0; n < drop; n++) {
                var k = iter.next();
                if (k.done) break;
                var f = svg.querySelector('#' + filterCache.get(k.value).id);
                if (f) f.remove();
                filterCache.delete(k.value);
            }
        }

        return entry;
    }

    /* ---------- 4. 弹簧 ---------- */

    function makeSpring(x) {
        return { x: x, v: 0 };
    }

    function stepSpring(s, target, omega, zeta, dt) {
        var d = s.x - target;

        if (zeta > 0.9995) {
            var b = s.v + omega * d;
            var e = Math.exp(-omega * dt);
            s.x = target + (d + b * dt) * e;
            s.v = (s.v - omega * b * dt) * e;
        } else {
            var wd = omega * Math.sqrt(1 - zeta * zeta);
            var bb = (s.v + zeta * omega * d) / wd;
            var ee = Math.exp(-zeta * omega * dt);
            var cos = Math.cos(wd * dt);
            var sin = Math.sin(wd * dt);
            var x = (d * cos + bb * sin) * ee;
            s.x = target + x;
            s.v = ee * wd * (bb * cos - d * sin) - zeta * omega * x;
        }

        var settled = Math.abs(s.x - target) < 5e-4 && Math.abs(s.v) < 0.005;
        if (settled) {
            s.x = target;
            s.v = 0;
        }
        return !settled;
    }

    /* ---------- 5. 单个按钮的控制器 ---------- */

    var controllers = new Map();
    var running = new Set();
    var rafId = 0;
    var lastT = 0;

    function frame(t) {
        var now = t / 1000;
        var dt = lastT ? Math.min(now - lastT, 1 / 24) : 1 / 60;
        lastT = now;

        running.forEach(function (st) {
            if (!st.el.isConnected) {
                running.delete(st);
                controllers.delete(st.el);
                return;
            }
            if (!tick(st, dt)) running.delete(st);
        });

        if (running.size) {
            rafId = requestAnimationFrame(frame);
        } else {
            rafId = 0;
            lastT = 0;
        }
    }

    function wake(st) {
        running.add(st);
        if (!rafId) {
            lastT = 0;
            rafId = requestAnimationFrame(frame);
        }
    }

    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

    function tick(st, dt) {
        var el = st.el;
        var zone = 1 + (2 * CFG.maxGrowPx) / Math.max(st.w, 1);

        var hoverTarget = Math.min(CFG.hover, zone);
        var pressTarget = Math.min(CFG.press, zone);
        var target = st.down ? pressTarget : (st.hover || st.focus ? hoverTarget : 1);

        var moving = false;
        moving = stepSpring(st.sc, target, SPRING.press.omega, SPRING.press.zeta, dt) || moving;
        moving = stepSpring(st.wx, st.hover || st.focus ? 1 : 0, SPRING.hoverX.omega, SPRING.hoverX.zeta, dt) || moving;
        moving = stepSpring(st.wy, st.hover || st.focus ? 1 : 0, SPRING.hoverY.omega, SPRING.hoverY.zeta, dt) || moving;

        if (!st.down) {
            moving = stepSpring(st.px, 0, 14, 0.72, dt) || moving;
            moving = stepSpring(st.py, 0, 14, 0.72, dt) || moving;
        }

        var s = st.sc.x;
        var sx = s * (1 + 0.0055 * st.wx.x);
        var sy = s * (1 + 0.0090 * st.wy.x);

        // 沿拉力方向拉伸、垂直方向变薄
        var tx = st.px.x;
        var ty = st.py.x;
        if (tx || ty) {
            var pullMag = Math.hypot(tx, ty);
            var stretch = Math.min(pullMag / 120, 0.06);
            var ang = Math.atan2(ty, tx);
            var ax = Math.abs(Math.cos(ang));
            var ay = Math.abs(Math.sin(ang));
            sx *= 1 + stretch * ax - stretch * ay * 0.5;
            sy *= 1 + stretch * ay - stretch * ax * 0.5;
        }

        // 静止且无位移时彻底移除 transform，避免留下合成层
        if (!moving && Math.abs(sx - 1) < 0.0004 && Math.abs(sy - 1) < 0.0004 && !tx && !ty) {
            if (el.style.transform) el.style.transform = '';
            return false;
        }

        el.style.transform = 'translate3d(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px,0) scale(' +
            sx.toFixed(4) + ',' + sy.toFixed(4) + ')';

        return moving || Math.abs(sx - 1) > 0.0004 || Math.abs(sy - 1) > 0.0004 || tx !== 0 || ty !== 0;
    }

    /* ---------- 6. 折射层与尺寸同步 ---------- */

    function syncRefraction(st) {
        var el = st.el;
        if (!el.offsetWidth || !el.offsetHeight) return;

        var w = Math.round(el.offsetWidth);
        var h = Math.round(el.offsetHeight);
        if (w < 12 || h < 12) return;
        if (st.lastW === w && st.lastH === h) return;
        st.lastW = w;
        st.lastH = h;

        var cs = getComputedStyle(el);
        var radius = parseFloat(cs.borderTopLeftRadius) || 0;
        var f = getFilter(w, h, radius);
        if (f) {
            el.style.setProperty('--lg-refract', 'url(#' + f.id + ')');
        }
    }

    /* ---------- 7. 装配 ---------- */

    var io = 'IntersectionObserver' in window
        ? new IntersectionObserver(function (entries) {
            entries.forEach(function (en) {
                var st = controllers.get(en.target);
                if (!st) return;
                st.visible = en.isIntersecting;
                if (en.isIntersecting) syncRefraction(st);
            });
        }, { rootMargin: '200px 0px' })
        : null;

    var ro = 'ResizeObserver' in window
        ? new ResizeObserver(function (entries) {
            entries.forEach(function (en) {
                var st = controllers.get(en.target);
                if (!st) return;
                st.w = en.target.offsetWidth || st.w;
                st.h = en.target.offsetHeight || st.h;
                if (st.visible || !io) syncRefraction(st);
            });
        })
        : null;

    function glassify(el) {
        if (el.__lg) return;
        if (el.closest(SKIP_SEL)) return;
        if (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') return;
        if (!el.offsetWidth && !el.offsetHeight) return;

        var cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.display === 'contents') return;

        el.__lg = true;

        /* 文字色：原本靠不透明底色撑着的按钮（黑底白字），
           拆掉底色后改用父级文字色，否则白字会消失在白底上。 */
        var fg = cs.color;
        var strong = false;
        var m = cs.backgroundColor.match(/rgba?\(([^)]+)\)/);
        if (m) {
            var parts = m[1].split(',').map(function (v) { return parseFloat(v); });
            var alpha = parts.length > 3 ? parts[3] : 1;
            var lum = (0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]) / 255;
            // 原本是深色实心按钮：拆掉底色后改用「实心环」保留主次
            if (alpha > 0.75 && lum < 0.45) {
                strong = true;
                var parent = el.parentElement;
                if (parent) fg = getComputedStyle(parent).color;
            }
        }

        el.classList.add('lg-el', 'lg-pill');
        if (strong) el.classList.add('lg-strong');
        el.style.setProperty('--lg-fg', fg);

        var lens = doc.createElement('i');
        lens.className = 'lg-lens';
        lens.setAttribute('aria-hidden', 'true');

        var sheen = doc.createElement('i');
        sheen.className = 'lg-sheen';
        lens.appendChild(sheen);

        // 追加为最后一个子节点：插到最前面会改掉既有子元素的
        // :nth-child 序号（汉堡按钮的 .bar:nth-child(1..3) 就会错位）。
        el.appendChild(lens);

        // 把原本参与常规流的子节点抬到玻璃层之上；绝对/固定定位的子元素
        // 本身就画在玻璃层之上，改动它们只会破坏定位。
        for (var ci = 0; ci < el.children.length; ci++) {
            var kid = el.children[ci];
            if (kid === lens) continue;
            if (getComputedStyle(kid).position === 'static') kid.classList.add('lg-content');
        }

        var st = {
            el: el,
            w: el.offsetWidth,
            h: el.offsetHeight,
            sc: makeSpring(1),
            wx: makeSpring(0),
            wy: makeSpring(0),
            px: makeSpring(0),
            py: makeSpring(0),
            hover: false,
            focus: false,
            down: false,
            visible: !io,
            lastW: 0,
            lastH: 0,
            pointerId: null,
            originX: 0,
            originY: 0
        };
        controllers.set(el, st);

        el.style.setProperty('--lg-sheen', '0');
        if (io) io.observe(el); else syncRefraction(st);
        if (ro) ro.observe(el);

        bind(st);
    }

    function bind(st) {
        var el = st.el;

        el.addEventListener('pointerenter', function (e) {
            if (e.pointerType === 'touch') return;
            st.hover = true;
            el.style.setProperty('--lg-sheen', '0.9');
            wake(st);
        });

        el.addEventListener('pointerleave', function () {
            st.hover = false;
            if (!st.down) el.style.setProperty('--lg-sheen', '0');
            wake(st);
        });

        el.addEventListener('pointerdown', function (e) {
            if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return;
            st.down = true;
            st.pointerId = e.pointerId;
            st.originX = e.clientX;
            st.originY = e.clientY;
            el.style.setProperty('--lg-sheen', '1');
            wake(st);

            if (!REDUCED.matches && e.pointerType !== 'touch') {
                try { el.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
            }
        });

        el.addEventListener('pointermove', function (e) {
            var r = el.getBoundingClientRect();
            if (r.width && r.height) {
                var mx = ((e.clientX - r.left) / r.width) * 100;
                var my = ((e.clientY - r.top) / r.height) * 100;
                el.style.setProperty('--lg-mx', mx.toFixed(1) + '%');
                el.style.setProperty('--lg-my', my.toFixed(1) + '%');
            }

            if (!st.down || st.pointerId !== e.pointerId || REDUCED.matches) return;

            var dx = e.clientX - st.originX;
            var dy = e.clientY - st.originY;
            st.px.x = clamp(dx * CFG.pullGain, -CFG.pull, CFG.pull);
            st.py.x = clamp(dy * CFG.pullGain, -CFG.pull, CFG.pull);
            wake(st);
        });

        function release(e) {
            if (!st.down) return;
            st.down = false;
            st.pointerId = null;
            el.style.setProperty('--lg-sheen', st.hover ? '0.9' : '0');
            wake(st);
            if (e && e.pointerId != null) {
                try { el.releasePointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
            }
        }

        el.addEventListener('pointerup', release);
        el.addEventListener('pointercancel', release);

        el.addEventListener('focus', function () {
            st.focus = true;
            el.style.setProperty('--lg-sheen', '0.9');
            wake(st);
        });

        el.addEventListener('blur', function () {
            st.focus = false;
            el.style.setProperty('--lg-sheen', '0');
            wake(st);
        });
    }

    /* ---------- 8. 扫描全站 ---------- */

    var scanTimer = 0;
    var muting = false;

    function scan(root) {
        var scope = root || doc;
        var buttons = scope.querySelectorAll(BUTTON_SEL);
        for (var i = 0; i < buttons.length; i++) glassify(buttons[i]);
    }

    function scheduleScan() {
        if (muting) return;
        clearTimeout(scanTimer);
        scanTimer = setTimeout(function () {
            muting = true;
            scan();
            muting = false;
        }, 120);
    }

    function start() {
        scan();

        // 作品集、语言切换等都会在运行时改写 DOM：静默重扫
        if ('MutationObserver' in window) {
            var mo = new MutationObserver(function (records) {
                for (var i = 0; i < records.length; i++) {
                    var added = records[i].addedNodes;
                    for (var j = 0; j < added.length; j++) {
                        var node = added[j];
                        if (node.nodeType !== 1) continue;
                        if (node.classList && node.classList.contains('lg-lens')) continue;
                        scheduleScan();
                        return;
                    }
                }
            });
            mo.observe(doc.body, { childList: true, subtree: true });
        }

        // 视口变化：贴图按新尺寸重烘焙
        var resizeTimer = 0;
        window.addEventListener('resize', function () {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(function () {
                controllers.forEach(function (st) {
                    st.lastW = 0;
                    st.lastH = 0;
                    if (st.visible) syncRefraction(st);
                });
            }, 180);
        }, { passive: true });

        if (doc.fonts && doc.fonts.ready) {
            doc.fonts.ready.then(function () {
                controllers.forEach(function (st) {
                    st.lastW = 0;
                    st.lastH = 0;
                    if (st.visible) syncRefraction(st);
                });
            });
        }

        REDUCED.addEventListener('change', function () {
            if (!REDUCED.matches) return;
            running.forEach(function (st) {
                st.hover = st.down = st.focus = false;
                st.sc.x = 1;
                st.sc.v = 0;
                st.wx.x = st.wy.x = 0;
                st.px.x = st.py.x = 0;
                st.el.style.transform = '';
            });
            running.clear();
        });

        window.LiquidGlass = {
            refresh: scheduleScan,
            config: CFG,
            /* 供站点内其他玻璃组件（如筛选段的滑动镜头）复用同一套
               折射贴图：按元素当前尺寸取 filter id，缓存命中不重复烘焙。 */
            filterFor: function (w, h, radius) {
                var f = getFilter(Math.round(w), Math.round(h), radius);
                return f ? f.id : null;
            }
        };
    }

    if (doc.readyState === 'loading') {
        doc.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
        start();
    }
})();
