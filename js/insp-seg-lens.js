/* ============================================================
   js/insp-seg-lens.js — 灵感池筛选段的 Liquid Glass 镜头
   ------------------------------------------------------------
   对齐 bilalgursen/liquid-glass 的 GlassTabs / GlassLens：
   · 选中态是一枚静止的高光胶囊，切换时它化成.clear glass 镜头滑过去
   · 镜头行进中体积 +12% 宽 / +35% 高，弹簧 slide(14, 0.75)
   · 按住另一项 100ms 后玻璃从手指处长出（bud），拖动跟随、松手选中
   · 落点一瞬间亮一下（GLOW_BRIEF：50ms 保持 / 90 上升 / 11 衰减）
   · 文字颜色在镜头边缘硬切，不做淡入淡出
   · 键盘方向键与 reduced-motion 下镜头直接跳过去
   ============================================================ */

(function () {
    'use strict';

    var seg = document.getElementById('filters');
    if (!seg) return;

    var btns = Array.prototype.slice.call(seg.querySelectorAll('[data-filter]'));
    if (btns.length < 2) return;

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var SPRING = {
        slide: { omega: 14, zeta: 0.75 },
        drag: { omega: 40, zeta: 0.999 },
        press: { omega: 16, zeta: 0.6 }
    };
    var HOLD = 100;
    var TRAVEL_W = 0.12;
    var TRAVEL_H = 0.35;

    var lens = document.createElement('span');
    lens.className = 'seg-lens';
    lens.setAttribute('aria-hidden', 'true');
    var refract = document.createElement('i');
    refract.className = 'seg-refract';
    lens.appendChild(refract);
    seg.insertBefore(lens, seg.firstChild);

    seg.setAttribute('role', 'radiogroup');
    btns.forEach(function (b, i) {
        b.setAttribute('role', 'radio');
        b.addEventListener('keydown', function (e) {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            e.preventDefault();
            var stepBy = e.key === 'ArrowRight' ? 1 : -1;
            var next = btns[(i + stepBy + btns.length) % btns.length];
            byKey = true;
            next.focus();
            next.click();
        });
    });

    function step(s, target, cfg, dt) {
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
        return Math.abs(s.x - target) > 0.15 || Math.abs(s.v) > 0.4;
    }

    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

    function box(el) {
        var a = seg.getBoundingClientRect();
        var b = el.getBoundingClientRect();
        return { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2, w: b.width, h: b.height };
    }

    function selected() {
        return seg.querySelector('[data-filter].is-on') || btns[0];
    }

    var mx = { x: 0, v: 0 }, my = { x: 0, v: 0 };
    var mw = { x: 0, v: 0 }, mh = { x: 0, v: 0 };
    var press = { x: 0, v: 0 }, bud = { x: 1, v: 0 };
    var target = null;
    var raf = 0, last = 0;
    var traveling = false, wasTraveling = false;
    var pressed = false, apart = false, leaving = false, dragging = false;
    var dragX = null, finger = -1, holdTimer = 0, graceTimer = 0, glowTimer = 0;
    var downX = 0, downY = 0, byKey = false, applying = false;

    function place(b) {
        mx.x = b.x; my.x = b.y; mw.x = b.w; mh.x = b.h;
        mx.v = my.v = mw.v = mh.v = 0;
    }

    /* 折射贴图按静止尺寸烘焙一次；行进中尺寸变化由滤镜自动拉伸，
       和官方「光学随镜头缩放」同一做法，避免每帧重烘焙 canvas。 */
    function updateRefract() {
        var api = window.LiquidGlass;
        if (!target || !api || !api.filterFor) return;
        var id = api.filterFor(target.w, target.h, Math.min(target.w, target.h) / 2);
        if (id) refract.style.setProperty('--lg-refract', 'url(#' + id + ')');
    }

    function apply() {
        applying = true;
        var p = clamp(press.x, -0.12, 1.15);
        var pc = clamp(press.x, 0, 1);
        var s = clamp(bud.x, 0.02, 1.15);
        var w = mw.x * (1 + TRAVEL_W * p) * s;
        var h = mh.x * (1 + TRAVEL_H * p) * s;

        lens.style.width = w + 'px';
        lens.style.height = h + 'px';
        lens.style.transform = 'translate3d(' + (mx.x - w / 2) + 'px,' + (my.x - h / 2) + 'px,0)';
        lens.style.opacity = s > 0.04 ? '1' : '0';
        lens.style.setProperty('--lg-strength', pc.toFixed(3));
        lens.style.setProperty('--lg-frost', (1 - pc).toFixed(3));

        btns.forEach(function (b) {
            var c = box(b);
            var covered = Math.abs(c.x - mx.x) <= w / 2 && Math.abs(c.y - my.x) <= h / 2;
            b.classList.toggle('is-under-lens', covered);
            b.setAttribute('aria-checked', b.classList.contains('is-on') ? 'true' : 'false');
        });
        applying = false;
    }

    function glow() {
        lens.classList.remove('is-landed');
        void lens.offsetWidth;
        lens.classList.add('is-landed');
        clearTimeout(glowTimer);
        glowTimer = setTimeout(function () { lens.classList.remove('is-landed'); }, 760);
    }

    function start() {
        if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
    }

    function frame(ts) {
        raf = 0;
        var dt = last ? Math.min(0.032, (ts - last) / 1000) : 0.016;
        last = ts;
        if (!target) return;

        var goal = target;
        if (dragX !== null) {
            var xs = btns.map(function (b) { return box(b).x; });
            goal = {
                x: clamp(dragX, xs[0], xs[xs.length - 1]),
                y: target.y, w: target.w, h: target.h
            };
        }

        var cfg = dragX !== null ? SPRING.drag : SPRING.slide;
        var moving =
            step(mx, goal.x, cfg, dt) |
            step(my, goal.y, cfg, dt) |
            step(mw, goal.w, cfg, dt) |
            step(mh, goal.h, cfg, dt) |
            step(press, (pressed || traveling || apart) ? 1 : 0, SPRING.press, dt) |
            step(bud, leaving ? 0 : 1, SPRING.press, dt);

        traveling = dragX === null &&
            Math.hypot(mx.x - goal.x, my.x - goal.y) > target.w * 0.06;

        var glass = pressed || traveling || apart;
        lens.classList.toggle('is-glass', !!glass);
        if (glass) seg.setAttribute('data-glass-moving', '');
        else seg.removeAttribute('data-glass-moving');
        if (traveling && !apart) seg.setAttribute('data-glass-traveling', '');
        else seg.removeAttribute('data-glass-traveling');

        if (wasTraveling && !traveling && !pressed && !apart && !leaving) glow();
        wasTraveling = traveling;

        apply();

        if (moving || traveling || glass || leaving) {
            if (!leaving || bud.x > 0.02) {
                raf = requestAnimationFrame(frame);
                return;
            }
        }
        settle();
    }

    function settle() {
        place(target);
        updateRefract();
        press.x = press.v = 0;
        bud.x = 1; bud.v = 0;
        apart = leaving = pressed = dragging = false;
        dragX = null;
        traveling = wasTraveling = false;
        lens.classList.remove('is-glass', 'is-landed');
        seg.removeAttribute('data-glass-moving');
        seg.removeAttribute('data-glass-traveling');
        apply();
    }

    /* 选中态变化：class 上来一次就更新目标，真正移动交给弹簧 */
    new MutationObserver(function () {
        if (applying) return;
        var next = box(selected());
        if (!target) {
            target = next;
            place(next);
            apply();
            return;
        }
        var same = Math.abs(next.x - target.x) < 0.5 &&
            Math.abs(next.w - target.w) < 0.5 &&
            Math.abs(next.h - target.h) < 0.5;
        if (same) return;

        clearTimeout(graceTimer);
        if (apart) { apart = leaving = false; bud.x = 1; bud.v = 0; }
        target = next;

        if (byKey || reduced.matches) {
            byKey = false;
            place(next);
            settle();
            return;
        }
        start();
    }).observe(seg, { attributes: true, attributeFilter: ['class'], subtree: true });

    /* 镜面高光跟着指针走 */
    seg.addEventListener('pointermove', function (e) {
        var r = seg.getBoundingClientRect();
        lens.style.setProperty('--lg-mx', (((e.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
        lens.style.setProperty('--lg-my', (((e.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
    });

    /* 按住别处：玻璃从手指底下长出来；拖着走，松手选中 */
    var localX = function (e) { return e.clientX - seg.getBoundingClientRect().left; };

    seg.addEventListener('pointerdown', function (e) {
        if (e.button !== 0 || finger !== -1 || reduced.matches) return;
        var btn = e.target instanceof Element ? e.target.closest('[data-filter]') : null;
        if (!btn) return;

        finger = e.pointerId;
        pressed = true;
        dragging = false;
        dragX = null;
        downX = localX(e);
        downY = e.clientY - seg.getBoundingClientRect().top;
        clearTimeout(holdTimer);
        clearTimeout(graceTimer);

        if (btn !== selected()) {
            holdTimer = setTimeout(function () {
                if (!pressed || !target) return;
                var b = box(btn);
                var xs = btns.map(function (o) { return box(o).x; });
                place({ x: clamp(downX, xs[0], xs[xs.length - 1]), y: b.y, w: b.w, h: b.h });
                bud.x = bud.v = 0;
                press.x = 1; press.v = 0;
                apart = true;
                dragX = downX;
                start();
            }, HOLD);
        }

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    });

    function onMove(e) {
        if (e.pointerId !== finger) return;
        var x = localX(e);
        if (!dragging && Math.abs(x - downX) < 4) return;
        dragging = true;
        dragX = x;
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; }
        if (pressed && target && !apart) {
            var near = btns.reduce(function (a, b) {
                return Math.abs(box(b).x - x) < Math.abs(box(a).x - x) ? b : a;
            });
            var b = box(near);
            place({ x: x, y: b.y, w: b.w, h: b.h });
            press.x = 1;
            apart = true;
        }
        start();
    }

    function onUp(e) {
        if (e.pointerId !== finger) return;
        finger = -1;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        clearTimeout(holdTimer);
        holdTimer = 0;
        pressed = false;

        if (dragging && dragX !== null && e.type === 'pointerup') {
            var near = btns.reduce(function (a, b) {
                return Math.abs(box(b).x - dragX) < Math.abs(box(a).x - dragX) ? b : a;
            });
            if (near !== selected()) near.click();
            else apart = false;
        }
        dragX = null;

        if (apart) {
            graceTimer = setTimeout(function () {
                if (apart && !pressed) { leaving = true; start(); }
            }, 80);
        }
        start();
    }

    /* app 在 boot 之前是 hidden，尺寸为 0：等它露出再量一次 */
    function measure() {
        var b = box(selected());
        if (b.w < 2) return false;
        target = b;
        place(b);
        updateRefract();
        apply();
        return true;
    }

    if (!measure()) {
        var app = document.getElementById('app');
        if (app) {
            var bootObserver = new MutationObserver(function () {
                if (measure()) bootObserver.disconnect();
            });
            bootObserver.observe(app, { attributes: true, attributeFilter: ['hidden'] });
        }
    }

    window.addEventListener('resize', function () {
        var b = box(selected());
        if (b.w < 2) return;
        target = b;
        place(b);
        updateRefract();
        apply();
    });

    /* 玻璃运行时若比本脚本晚就绪（加载顺序变化），补一次烘焙 */
    window.addEventListener('load', updateRefract);

})();
