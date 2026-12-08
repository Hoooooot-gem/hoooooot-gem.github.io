/* ============================================================
   insp/app.js — 灵感池
   ------------------------------------------------------------
   两套同签名数据层：
     · cloud — Supabase（邮箱登录 + Postgres + Storage + Realtime）
     · demo  — localStorage（未填 config.js 时自动启用，仅供预览）
   UI 不关心底下是谁。
   ============================================================ */

(function () {
    'use strict';

    /* ---------- 0. 配置 ---------- */

    var CFG = Object.assign({
        SUPABASE_URL: '',
        SUPABASE_ANON_KEY: '',
        BUCKET: 'inspiration-images',
        MAX_IMAGES: 4
    }, window.APP_CONFIG || {});

    /* ?demo=1 强制走本地演示，方便不碰线上数据地调样式
       ?demo=1&as=user 可模拟非管理员视角 */
    var FORCE_DEMO = /[?&]demo=1\b/.test(location.search);
    var DEMO_ADMIN = !/[?&]as=user\b/.test(location.search);
    var HAS_BACKEND = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY) && !FORCE_DEMO;

    /* ---------- 1. 小工具 ---------- */

    function $(s, r) { return (r || document).querySelector(s); }
    function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function trim(s) { return String(s == null ? '' : s).trim(); }

    function timeAgo(iso) {
        if (!iso) return '';
        var t = new Date(iso).getTime();
        if (!t) return '';
        var s = Math.max(0, (Date.now() - t) / 1000);
        if (s < 60) return '刚刚';
        if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
        if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
        if (s < 604800) return Math.floor(s / 86400) + ' 天前';
        var d = new Date(t);
        return d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate();
    }

    function isHttp(u) {
        return /^https?:\/\/\S+$/i.test(trim(u));
    }

    function rand4() {
        return Math.random().toString(36).slice(2, 6);
    }

    var ICON_X = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    var ICON_CHECK = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8.4l3.2 3.2L13 4.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var ICON_STAR = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.6l1.9 3.85 4.25.62-3.08 3 .73 4.23L8 11.3l-3.8 2 .73-4.23-3.08-3 4.25-.62z"/></svg>';
    var ICON_EXT = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6.4 9.6 11.2 4.8M6.8 4.8h4.4v4.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var ICON_PLUS = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

    var PLATFORMS = [
        { test: /bilibili\.com|b23\.tv/i, name: 'B站' },
        { test: /youtube\.com|youtu\.be/i, name: 'YouTube' },
        { test: /douyin\.com/i, name: '抖音' },
        { test: /xiaohongshu\.com|xhslink\.com/i, name: '小红书' },
        { test: /vimeo\.com/i, name: 'Vimeo' },
        { test: /weibo\.com/i, name: '微博' }
    ];

    function platformName(url) {
        for (var i = 0; i < PLATFORMS.length; i++) {
            if (PLATFORMS[i].test.test(url)) return PLATFORMS[i].name;
        }
        return '';
    }

    function toast(msg, bad) {
        var box = $('#toasts');
        if (!box) return;
        var t = document.createElement('div');
        t.className = 'insp-toast' + (bad ? ' is-bad' : '');
        t.textContent = msg;
        box.appendChild(t);
        setTimeout(function () {
            t.style.transition = 'opacity .2s ease';
            t.style.opacity = '0';
            setTimeout(function () { t.remove(); }, 220);
        }, 2600);
    }

    function errText(e) {
        var m = (e && (e.message || e.error_description || e.msg)) || '';
        if (/Invalid login credentials/i.test(m)) return '邮箱或密码不对。';
        if (/Email not confirmed/i.test(m)) return '账号未确认，先在后端勾选 Auto Confirm。';
        if (/anonymous/i.test(m)) return '匿名登录已关闭，请用邮箱密码登录。';
        if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return '连不上数据服务，检查网络或配置。';
        if (/row-level security/i.test(m)) return '没有权限执行这次写入。';
        if (m) return m;
        return '操作没成功，稍后再试。';
    }

    /* ---------- 2. 状态 ---------- */

    var state = {
        me: null,
        isAdmin: false,
        profiles: [],
        items: [],
        filter: 'all',
        q: '',
        sort: 'new',
        loading: true,
        stale: false,
        sheet: null,
        sheets: []
    };

    var client = null;
    var store = null;

    /* ---------- 3. 图片处理 ---------- */

    function compress(file, maxSide, quality) {
        if (!file || /^image\/gif$/i.test(file.type)) return Promise.resolve(file);
        if (!file.type || file.type.indexOf('image/') !== 0) return Promise.resolve(file);

        return new Promise(function (resolve) {
            var done = function (out) { resolve(out || file); };
            var bitmap = window.createImageBitmap
                ? createImageBitmap(file).catch(function () { return null; })
                : Promise.resolve(null);

            bitmap.then(function (bmp) {
                try {
                    var w, h, src, revoke = null;
                    if (bmp) {
                        w = bmp.width;
                        h = bmp.height;
                        src = bmp;
                    } else {
                        var img = new Image();
                        var url = URL.createObjectURL(file);
                        revoke = url;
                        img.onload = function () {
                            draw(img.naturalWidth, img.naturalHeight, img);
                        };
                        img.onerror = function () { done(file); };
                        img.src = url;
                        return;
                    }
                    draw(w, h, src);
                } catch (err) {
                    done(file);
                }

                function draw(iw, ih, source) {
                    var scale = Math.min(1, maxSide / Math.max(iw, ih));
                    var cw = Math.max(1, Math.round(iw * scale));
                    var ch = Math.max(1, Math.round(ih * scale));
                    var cv = document.createElement('canvas');
                    cv.width = cw;
                    cv.height = ch;
                    var ctx = cv.getContext('2d');
                    ctx.drawImage(source, 0, 0, cw, ch);
                    if (revoke) URL.revokeObjectURL(revoke);
                    if (source.close) source.close();
                    cv.toBlob(function (blob) { done(blob || file); }, 'image/jpeg', quality);
                }
            });
        });
    }

    function extOf(file) {
        var m = /\.([a-z0-9]+)$/i.exec(file.name || '');
        if (m) return m[1].toLowerCase();
        if (/png/.test(file.type)) return 'png';
        if (/webp/.test(file.type)) return 'webp';
        if (/gif/.test(file.type)) return 'gif';
        if (/avif/.test(file.type)) return 'avif';
        return 'jpg';
    }

    /* ---------- 4. 数据层：localStorage ---------- */

    var DEMO_KEY = 'insp.demo.v2';

    function svgBlock() {
        var s = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#1C1C22"/><circle cx="160" cy="90" r="34" fill="none" stroke="#3A3A44" stroke-width="6"/></svg>';
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
    }

    function demoSeed() {
        var now = Date.now();
        return [
            {
                id: 'd1',
                title: '地铁末班车里的三类人',
                description: '一节车厢，三种睡姿。想在末班车拍一组固定机位，只靠自然光。',
                video_url: 'https://www.bilibili.com/video/BV1xx411c7mD',
                result_url: '',
                images: [svgBlock()],
                completed: true,
                completed_at: new Date(now - 86400000 * 2).toISOString(),
                completed_by: '林',
                author_name: '林',
                created_by: 'demo-lin',
                created_at: new Date(now - 86400000 * 9).toISOString(),
                ratings: [{ user_id: 'demo-you', score: 5 }, { user_id: 'demo-lin', score: 4 }],
                comments: [
                    { id: 'c1', user_id: 'demo-you', author_name: '游', content: '固定机位可以，但要考虑末班车人少，可能等不到三类人。', created_at: new Date(now - 86400000 * 7).toISOString() },
                    { id: 'c2', user_id: 'demo-lin', author_name: '林', content: '那就蹲一个月，总能凑齐。', created_at: new Date(now - 86400000 * 6).toISOString() }
                ]
            },
            {
                id: 'd2',
                title: '雨天的便利店',
                description: '玻璃上的水痕、关东煮的蒸汽、雨伞桶。三个镜头就能说完一个夜晚。',
                video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
                result_url: '',
                images: [],
                completed: false,
                completed_at: null,
                completed_by: '',
                author_name: '游',
                created_by: 'demo-you',
                created_at: new Date(now - 86400000 * 4).toISOString(),
                ratings: [{ user_id: 'demo-lin', score: 4 }],
                comments: []
            },
            {
                id: 'd3',
                title: '旧楼天台的黄昏',
                description: '',
                video_url: '',
                result_url: '',
                images: [svgBlock()],
                completed: false,
                completed_at: null,
                completed_by: '',
                author_name: '游',
                created_by: 'demo-you',
                created_at: new Date(now - 86400000 * 1).toISOString(),
                ratings: [],
                comments: []
            }
        ];
    }

    function demoRead() {
        try {
            var raw = localStorage.getItem(DEMO_KEY);
            if (!raw) {
                var seed = demoSeed();
                localStorage.setItem(DEMO_KEY, JSON.stringify(seed));
                return seed;
            }
            var data = JSON.parse(raw);
            return Array.isArray(data) ? data : demoSeed();
        } catch (e) {
            return demoSeed();
        }
    }

    function demoWrite(list) {
        try {
            localStorage.setItem(DEMO_KEY, JSON.stringify(list));
        } catch (e) {
            toast('本地预览空间满了，图片少放几张。', true);
        }
    }

    var demoStore = {
        mode: 'demo',

        boot: function () {
            state.me = { id: 'demo-you', email: 'demo@local', nickname: '游' };
            state.isAdmin = DEMO_ADMIN;
            return Promise.resolve(state.me);
        },

        signIn: function () { return Promise.resolve(state.me); },

        signOut: function () {
            localStorage.removeItem(DEMO_KEY);
            return Promise.resolve();
        },

        profiles: function () {
            return Promise.resolve([
                { id: 'demo-you', nickname: state.me.nickname },
                { id: 'demo-lin', nickname: '林' }
            ]);
        },

        setNickname: function (name) {
            var list = demoRead();
            var old = state.me.nickname;
            list.forEach(function (it) {
                if (it.created_by === state.me.id) it.author_name = name;
                if (old && it.completed_by === old) it.completed_by = name;
                (it.comments || []).forEach(function (c) {
                    if (c.user_id === state.me.id) c.author_name = name;
                });
            });
            demoWrite(list);
            state.me.nickname = name;
            return Promise.resolve();
        },

        list: function () {
            return Promise.resolve(demoRead().map(decorate));
        },

        add: function (data) {
            var list = demoRead();
            list.push({
                id: 'd' + Date.now().toString(36),
                title: data.title,
                description: data.description || '',
                video_url: data.video_url || '',
                result_url: '',
                images: data.images || [],
                completed: false,
                completed_at: null,
                completed_by: '',
                author_name: state.me.nickname,
                created_by: state.me.id,
                created_at: new Date().toISOString(),
                ratings: [],
                comments: []
            });
            demoWrite(list);
            return Promise.resolve();
        },

        patch: function (id, fields) {
            var list = demoRead();
            list.forEach(function (it) {
                if (it.id !== id) return;
                Object.keys(fields).forEach(function (k) { it[k] = fields[k]; });
            });
            demoWrite(list);
            return Promise.resolve();
        },

        remove: function (id) {
            demoWrite(demoRead().filter(function (it) { return it.id !== id; }));
            return Promise.resolve();
        },

        rate: function (id, score) {
            return demoStore.rateFor(id, state.me.id, score);
        },

        rateFor: function (id, uid, score) {
            var list = demoRead();
            list.forEach(function (it) {
                if (it.id !== id) return;
                it.ratings = it.ratings || [];
                var hit = null;
                it.ratings.forEach(function (r) { if (r.user_id === uid) hit = r; });
                if (hit) hit.score = score;
                else it.ratings.push({ user_id: uid, score: score });
            });
            demoWrite(list);
            return Promise.resolve();
        },

        comment: function (id, text) {
            var list = demoRead();
            list.forEach(function (it) {
                if (it.id !== id) return;
                it.comments = it.comments || [];
                it.comments.push({
                    id: 'c' + Date.now().toString(36),
                    user_id: state.me.id,
                    author_name: state.me.nickname,
                    content: text,
                    created_at: new Date().toISOString()
                });
            });
            demoWrite(list);
            return Promise.resolve();
        },

        removeComment: function (cid) {
            var list = demoRead();
            list.forEach(function (it) {
                it.comments = (it.comments || []).filter(function (c) { return c.id !== cid; });
            });
            demoWrite(list);
            return Promise.resolve();
        },

        upload: function (file) {
            return compress(file, 900, 0.72).then(function (blob) {
                return new Promise(function (resolve, reject) {
                    var fr = new FileReader();
                    fr.onload = function () { resolve(fr.result); };
                    fr.onerror = function () { reject(new Error('读图失败')); };
                    fr.readAsDataURL(blob);
                });
            });
        },

        watch: function () {}
    };

    /* ---------- 5. 数据层：Supabase ---------- */

    function imgUrl(v) {
        if (!v) return '';
        if (/^(https?:|data:|blob:)/i.test(v)) return v;
        if (!client) return v;
        var r = client.storage.from(CFG.BUCKET).getPublicUrl(v);
        return r && r.data ? r.data.publicUrl : '';
    }

    function decorate(raw) {
        var scores = raw.ratings || [];
        var sum = 0;
        scores.forEach(function (r) { sum += r.score; });
        var mine = null;
        scores.forEach(function (r) { if (state.me && r.user_id === state.me.id) mine = r.score; });
        var cms = (raw.comments || []).slice().sort(function (a, b) {
            return new Date(a.created_at) - new Date(b.created_at);
        });

        return {
            id: raw.id,
            title: raw.title,
            description: raw.description || '',
            video_url: raw.video_url || '',
            result_url: raw.result_url || '',
            images: (raw.images || []).map(imgUrl).filter(Boolean),
            completed: !!raw.completed,
            completed_at: raw.completed_at,
            completed_by: raw.completed_by || '',
            author_name: raw.author_name || '',
            created_by: raw.created_by,
            created_at: raw.created_at,
            scores: scores,
            scoreCount: scores.length,
            avg: scores.length ? sum / scores.length : null,
            myScore: mine,
            comments: cms
        };
    }

    var cloudStore = {
        mode: 'cloud',

        boot: function () {
            client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
                auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
            });

            return client.auth.getSession().then(function (r) {
                var user = r && r.data && r.data.session ? r.data.session.user : null;
                if (!user) return null;
                return loadProfile(user);
            });
        },

        signIn: function (email, pwd) {
            return client.auth.signInWithPassword({ email: email, password: pwd }).then(function (r) {
                if (r.error) throw r.error;
                return loadProfile(r.data.user);
            });
        },

        signOut: function () {
            return client.auth.signOut().then(function () {
                state.me = null;
                return true;
            });
        },

        profiles: function () {
            return client.from('profiles').select('id, nickname').then(function (r) {
                return (r && r.data) ? r.data : [];
            });
        },

        /* 昵称改名走服务端函数：作者名、评论作者名、完成人一次事务改完 */
        setNickname: function (name) {
            return client.rpc('set_nickname', { p_nick: name }).then(function (r) {
                if (r.error) {
                    /* 后端还没跑新脚本时，退回到逐表更新，至少不漏卡片作者名 */
                    return client.from('profiles')
                        .upsert({ id: state.me.id, nickname: name, updated_at: new Date().toISOString() })
                        .then(function () {
                            return client.from('inspirations')
                                .update({ author_name: name })
                                .eq('created_by', state.me.id);
                        })
                        .then(function () {
                            return client.from('comments')
                                .update({ author_name: name })
                                .eq('user_id', state.me.id);
                        });
                }
                state.me.nickname = name;
            }).then(function () {
                state.me.nickname = name;
            });
        },

        list: function () {
            return client.from('inspirations')
                .select('*, ratings(user_id, score), comments(id, user_id, author_name, content, created_at)')
                .order('created_at', { ascending: false })
                .then(function (r) {
                    if (r.error) throw r.error;
                    return (r.data || []).map(decorate);
                });
        },

        add: function (data) {
            return client.from('inspirations').insert({
                title: data.title,
                description: data.description || null,
                video_url: data.video_url || null,
                result_url: data.result_url || null,
                images: data.images || [],
                author_name: state.me.nickname
            }).then(function (r) {
                if (r.error) throw r.error;
            });
        },

        patch: function (id, fields) {
            return client.from('inspirations').update(fields).eq('id', id).then(function (r) {
                if (r.error) throw r.error;
            });
        },

        remove: function (id, item) {
            var paths = ((item && item.images) || []).filter(function (v) {
                return v && !/^(https?:|data:|blob:)/i.test(v);
            });
            return client.from('inspirations').delete().eq('id', id).then(function (r) {
                if (r.error) throw r.error;
                if (paths.length) {
                    client.storage.from(CFG.BUCKET).remove(paths).catch(function () {});
                }
            });
        },

        rate: function (id, score) {
            return cloudStore.rateFor(id, state.me.id, score);
        },

        /* 管理员替别人改分也走这里 */
        rateFor: function (id, uid, score) {
            return client.from('ratings').upsert({
                inspiration_id: id,
                user_id: uid,
                score: score,
                updated_at: new Date().toISOString()
            }, { onConflict: 'inspiration_id,user_id' }).then(function (r) {
                if (r.error) throw r.error;
            });
        },

        comment: function (id, text) {
            return client.from('comments').insert({
                inspiration_id: id,
                user_id: state.me.id,
                author_name: state.me.nickname,
                content: text
            }).then(function (r) {
                if (r.error) throw r.error;
            });
        },

        removeComment: function (cid) {
            return client.from('comments').delete().eq('id', cid).then(function (r) {
                if (r.error) throw r.error;
            });
        },

        upload: function (file) {
            return compress(file, 1600, 0.82).then(function (blob) {
                var name = state.me.id + '/' + Date.now().toString(36) + '-' + rand4() + '.' + extOf(file);
                return client.storage.from(CFG.BUCKET)
                    .upload(name, blob, { contentType: blob.type || file.type, upsert: false, cacheControl: '31536000' })
                    .then(function (r) {
                        if (r.error) throw r.error;
                        return name;
                    });
            });
        },

        watch: function (cb) {
            var ch = client.channel('insp-realtime');
            ['inspirations', 'ratings', 'comments'].forEach(function (table) {
                ch.on('postgres_changes', { event: '*', schema: 'public', table: table }, cb);
            });
            ch.subscribe();
        }
    };

    function loadAdmin() {
        return client.rpc('is_admin').then(function (r) {
            state.isAdmin = !!(r && !r.error && r.data === true);
        }).catch(function () {
            state.isAdmin = false;
        });
    }

    function loadProfile(user) {
        return client.from('profiles').select('nickname').eq('id', user.id).maybeSingle()
            .then(function (r) {
                var nick = r && r.data ? trim(r.data.nickname) : '';
                if (nick) {
                    state.me = { id: user.id, email: user.email || '', nickname: nick };
                    return state.me;
                }
                var fallback = trim((user.email || '').split('@')[0]).slice(0, 24) || '成员';
                state.me = { id: user.id, email: user.email || '', nickname: fallback };
                return client.from('profiles')
                    .upsert({ id: user.id, nickname: fallback, updated_at: new Date().toISOString() })
                    .then(function () { return state.me; });
            })
            .then(function (me) {
                return loadAdmin().then(function () { return me; });
            });
    }

    /* ---------- 6. 列表查询与渲染 ---------- */

    function visibleItems() {
        var q = trim(state.q).toLowerCase();
        var list = state.items.filter(function (it) {
            if (state.filter === 'done' && !it.completed) return false;
            if (state.filter === 'todo' && it.completed) return false;
            if (!q) return true;
            return (it.title + ' ' + it.description + ' ' + it.author_name).toLowerCase().indexOf(q) !== -1;
        });

        if (state.sort === 'rating') {
            list.sort(function (a, b) {
                var av = a.avg == null ? -1 : a.avg;
                var bv = b.avg == null ? -1 : b.avg;
                if (bv !== av) return bv - av;
                return new Date(b.created_at) - new Date(a.created_at);
            });
        } else if (state.sort === 'old') {
            list.sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
        } else {
            list.sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
        }
        return list;
    }

    function scoreHTML(it) {
        if (it.avg == null) {
            return '<span class="card-score is-empty">' + ICON_STAR + '未评分</span>';
        }
        return '<span class="card-score">' + ICON_STAR + it.avg.toFixed(1) + '</span>';
    }

    function cardHTML(it) {
        var media = '';
        if (it.images.length) {
            media = '<div class="card-media">' +
                '<img src="' + esc(it.images[0]) + '" alt="" loading="lazy">' +
                (it.images.length > 1 ? '<span class="card-media-count">' + it.images.length + '</span>' : '') +
                '</div>';
        }

        return '<article class="card-insp insp-glassoff' + (it.completed ? ' is-done' : '') + '" data-id="' + esc(it.id) + '" tabindex="0" role="button" aria-label="' + esc(it.title) + '">' +
            media +
            '<h2 class="card-title">' + esc(it.title) + '</h2>' +
            (it.description ? '<p class="card-desc">' + esc(it.description) + '</p>' : '') +
            '<div class="card-foot">' +
                '<label class="card-done" data-act="done">' +
                    '<input type="checkbox"' + (it.completed ? ' checked' : '') + '>' +
                    '<span class="box">' + ICON_CHECK + '</span>' +
                    '<span class="label">已完成</span>' +
                '</label>' +
                '<span class="card-who">' + esc(it.author_name || '') + ' · ' + timeAgo(it.created_at) + '</span>' +
                scoreHTML(it) +
            '</div>' +
            '</article>';
    }

    function skeletonHTML(n) {
        var out = '';
        for (var i = 0; i < n; i++) {
            out += '<div class="card-insp is-skeleton">' +
                '<div class="sk sk-media"></div>' +
                '<div class="sk sk-line"></div>' +
                '<div class="sk sk-line is-short"></div>' +
                '</div>';
        }
        return out;
    }

    function renderStats() {
        var total = state.items.length;
        var done = 0;
        var sum = 0;
        var n = 0;
        state.items.forEach(function (it) {
            if (it.completed) done++;
            if (it.avg != null) { sum += it.avg; n++; }
        });
        var parts = [total + ' 条'];
        if (total) {
            parts.push('已完成 ' + done);
            if (n) parts.push('平均 ' + (sum / n).toFixed(1));
        }
        $('#stat').textContent = parts.join(' · ');
    }

    function render() {
        var grid = $('#grid');
        var empty = $('#empty');

        if (state.loading) {
            grid.setAttribute('aria-busy', 'true');
            grid.innerHTML = skeletonHTML(6);
            empty.hidden = true;
            $('#stat').textContent = '';
            return;
        }

        grid.setAttribute('aria-busy', 'false');
        var list = visibleItems();
        grid.innerHTML = list.length ? list.map(cardHTML).join('') : '';
        empty.hidden = list.length > 0;
        if (!list.length) {
            $('.insp-empty-text').textContent = state.items.length
                ? '没有匹配的灵感。'
                : '还没有灵感。';
            $('#emptyAddBtn').hidden = state.items.length > 0;
        }
        renderStats();
    }

    function refresh(silent) {
        if (!silent) {
            state.loading = true;
            render();
        }
        return store.list().then(function (items) {
            state.items = items;
            if (!state.isAdmin || !store.profiles) return null;
            return store.profiles().then(function (ps) { state.profiles = ps || []; });
        }).then(function () {
            state.loading = false;
            render();
            if (state.sheet && state.sheet.onRemote) state.sheet.onRemote(state.items);
        }).catch(function (e) {
            state.loading = false;
            render();
            toast(errText(e), true);
        });
    }

    /* ---------- 7. 弹层骨架 ---------- */

    function openSheet(opts) {
        var scrim = document.createElement('div');
        scrim.className = 'sheet-scrim';
        scrim.innerHTML = '<div class="sheet' + (opts.wide ? ' sheet--wide' : '') + (opts.narrow ? ' sheet--narrow' : '') +
            '" role="dialog" aria-modal="true" aria-label="' + esc(opts.title) + '">' +
            '<div class="sheet-head">' +
                '<div class="sheet-head-text">' +
                    '<h2>' + esc(opts.title) + '</h2>' +
                    (opts.sub ? '<p class="sheet-sub">' + opts.sub + '</p>' : '') +
                '</div>' +
                '<button class="sheet-close" type="button" aria-label="关闭">' + ICON_X + '</button>' +
            '</div>' +
            '<div class="sheet-body">' + (opts.body || '') + '</div>' +
            (opts.foot ? '<div class="sheet-foot">' + opts.foot + '</div>' : '') +
            '</div>';

        $('#layer').appendChild(scrim);
        if (state.sheets.length) scrim.classList.add('is-stacked');
        document.body.style.overflow = 'hidden';

        var handle = {
            scrim: scrim,
            el: scrim.firstElementChild,
            closed: false,
            onRemote: opts.onRemote || null,
            close: function () {
                if (handle.closed) return;
                handle.closed = true;
                scrim.classList.add('is-closing');
                state.sheets = state.sheets.filter(function (s) { return s !== handle; });
                state.sheet = state.sheets.length ? state.sheets[state.sheets.length - 1] : null;
                if (!state.sheets.length) document.body.style.overflow = '';
                setTimeout(function () {
                    scrim.remove();
                    if (!state.sheets.length && state.stale) {
                        state.stale = false;
                        refresh(true);
                    }
                }, 170);
                if (opts.onClose) opts.onClose();
            }
        };

        state.sheets.push(handle);
        state.sheet = handle;

        scrim.addEventListener('click', function (e) {
            if (e.target === scrim) handle.close();
        });
        $('.sheet-close', scrim).addEventListener('click', handle.close);

        scrim.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                e.stopPropagation();
                handle.close();
            }
        });

        var first = opts.autofocus === false ? null : $('input, textarea, button.btn-primary', scrim);
        if (first) setTimeout(function () { first.focus(); }, 40);

        if (opts.onMount) opts.onMount(handle);
        return handle;
    }

    function confirmSheet(title, bodyText, okText) {
        return new Promise(function (resolve) {
            var h = openSheet({
                title: title,
                narrow: true,
                body: '<p class="detail-desc">' + esc(bodyText) + '</p>',
                foot: '<span class="grow"></span><button class="btn-ghost" data-x="no" type="button">取消</button>' +
                    '<button class="btn-primary" data-x="yes" type="button">' + esc(okText || '确认') + '</button>',
                onClose: function () { resolve(false); }
            });
            $('[data-x="no"]', h.el).addEventListener('click', function () { h.close(); });
            $('[data-x="yes"]', h.el).addEventListener('click', function () {
                resolve(true);
                h.close();
            });
        });
    }

    /* ---------- 8. 添加 / 编辑 ---------- */

    function formSheet(item, onSaved) {
        var editing = !!item;
        var pics = (item ? item.images.slice() : []).map(function (url) {
            return { url: url, file: null };
        });

        var h = openSheet({
            title: editing ? '编辑灵感' : '添加灵感',
            body:
                '<div class="form-stack">' +
                    '<div class="field">' +
                        '<label class="field-label" for="f-title">灵感名</label>' +
                        '<input class="field-input" id="f-title" type="text" maxlength="120" autocomplete="off" value="' + esc(item ? item.title : '') + '">' +
                    '</div>' +
                    '<div class="field">' +
                        '<label class="field-label" for="f-desc">描述</label>' +
                        '<textarea class="field-input field-input--text" id="f-desc" maxlength="2000">' + esc(item ? item.description : '') + '</textarea>' +
                    '</div>' +
                    '<div class="field">' +
                        '<label class="field-label" for="f-video">参考视频链接</label>' +
                        '<input class="field-input" id="f-video" type="url" inputmode="url" autocomplete="off" placeholder="https://" value="' + esc(item ? item.video_url : '') + '">' +
                        '<p class="field-error" id="f-error" role="alert" hidden></p>' +
                    '</div>' +
                    '<div class="field">' +
                        '<span class="field-label">图片</span>' +
                        '<div class="thumb-row insp-glassoff" id="thumbs"></div>' +
                    '</div>' +
                '</div>',
            foot: '<span class="grow"></span>' +
                '<button class="btn-ghost" data-x="cancel" type="button">取消</button>' +
                '<button class="btn-primary" data-x="save" type="button">保存</button>'
        });

        var thumbs = $('#thumbs', h.el);
        var fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = 'image/*';
        fileInput.multiple = true;
        fileInput.hidden = true;
        h.el.appendChild(fileInput);

        function paintThumbs() {
            var html = pics.map(function (p, i) {
                return '<div class="thumb"><img src="' + esc(p.url) + '" alt="">' +
                    '<button class="thumb-x" type="button" data-i="' + i + '" aria-label="移除图片">' + ICON_X + '</button></div>';
            }).join('');

            if (pics.length < CFG.MAX_IMAGES) {
                html += '<button class="thumb-add" type="button" data-act="pick">' + ICON_PLUS + '<span>添加</span></button>';
            }
            thumbs.innerHTML = html;
        }

        paintThumbs();

        thumbs.addEventListener('click', function (e) {
            var x = e.target.closest('.thumb-x');
            if (x) {
                var i = Number(x.getAttribute('data-i'));
                if (pics[i] && pics[i].isObject) URL.revokeObjectURL(pics[i].url);
                pics.splice(i, 1);
                paintThumbs();
                return;
            }
            if (e.target.closest('[data-act="pick"]')) fileInput.click();
        });

        fileInput.addEventListener('change', function () {
            var files = Array.prototype.slice.call(fileInput.files || []);
            fileInput.value = '';
            var room = CFG.MAX_IMAGES - pics.length;
            files.slice(0, room).forEach(function (f) {
                var url = URL.createObjectURL(f);
                pics.push({ url: url, file: f, isObject: true });
            });
            paintThumbs();
        });

        function showErr(msg) {
            var box = $('#f-error', h.el);
            box.textContent = msg;
            box.hidden = !msg;
            $('#f-title', h.el).classList.toggle('is-invalid', !trim($('#f-title', h.el).value));
        }

        $('[data-x="cancel"]', h.el).addEventListener('click', h.close);
        $('[data-x="save"]', h.el).addEventListener('click', function () {
            var btn = this;
            var title = trim($('#f-title', h.el).value);
            var desc = trim($('#f-desc', h.el).value);
            var video = trim($('#f-video', h.el).value);

            if (!title) { showErr('灵感名不能空。'); return; }
            if (video && !isHttp(video)) { showErr('链接要以 http:// 或 https:// 开头。'); return; }
            showErr('');

            btn.disabled = true;
            btn.textContent = '保存中';

            var uploads = pics.map(function (p) {
                if (p.file) return store.upload(p.file);
                return Promise.resolve(p.url);
            });

            Promise.all(uploads).then(function (urls) {
                var keep = urls.map(function (u) { return /^(https?:|data:)/i.test(u) ? u : u; });
                var fields = {
                    title: title,
                    description: desc || null,
                    video_url: video || null,
                    images: keep
                };
                if (editing) return store.patch(item.id, fields);
                return store.add(fields);
            }).then(function () {
                pics.forEach(function (p) { if (p.isObject) URL.revokeObjectURL(p.url); });
                h.close();
                toast(editing ? '已保存' : '已添加');
                return refresh(true).then(function () {
                    if (onSaved) onSaved();
                });
            }).catch(function (e) {
                btn.disabled = false;
                btn.textContent = '保存';
                showErr(errText(e));
            });
        });
    }

    /* ---------- 9. 详情 ---------- */

    function detailSheet(id) {
        function find() {
            for (var i = 0; i < state.items.length; i++) {
                if (state.items[i].id === id) return state.items[i];
            }
            return null;
        }

        var it = find();
        if (!it) return;

        var picIndex = 0;
        var mine = it.created_by === state.me.id;

        function mediaHTML() {
            if (!it.images.length) return '';
            var thumbs = it.images.length > 1
                ? '<div class="detail-thumbs insp-glassoff">' + it.images.map(function (u, i) {
                    return '<button class="detail-thumb' + (i === picIndex ? ' is-on' : '') + '" type="button" data-i="' + i + '" aria-label="第 ' + (i + 1) + ' 张">' +
                        '<img src="' + esc(u) + '" alt=""></button>';
                }).join('') + '</div>'
                : '';
            return '<div class="detail-media"><img src="' + esc(it.images[picIndex]) + '" alt=""></div>' + thumbs;
        }

        function linksHTML() {
            var out = '';
            if (isHttp(it.video_url)) {
                var name = platformName(it.video_url);
                out += '<a class="detail-link" href="' + esc(it.video_url) + '" target="_blank" rel="noopener noreferrer">' +
                    esc(name ? name + '参考' : '参考链接') + ICON_EXT + '</a>';
            }
            if (isHttp(it.result_url)) {
                out += '<a class="detail-link" href="' + esc(it.result_url) + '" target="_blank" rel="noopener noreferrer">成品' + ICON_EXT + '</a>';
            }
            return out ? '<div class="detail-aux">' + out + '</div>' : '';
        }

        function nameOf(uid) {
            if (state.me && state.me.id === uid) return state.me.nickname;
            var hit = '';
            (state.profiles || []).forEach(function (p) { if (p.id === uid) hit = p.nickname; });
            return hit || '成员';
        }

        function rateHTML() {
            /* 星级永远反映「所有人打分的平均」，自己的分单独标注 */
            var canRate = !mine || state.isAdmin;
            var filled = it.avg == null ? 0 : Math.round(it.avg);

            var stars = '<div class="stars insp-glassoff' + (canRate ? '' : ' is-static') +
                '" role="group" aria-label="' + (canRate ? '打分' : '平均分') + '">';

            for (var i = 1; i <= 5; i++) {
                var cls = 'star-btn' + (i <= filled ? ' is-on' : '');
                stars += canRate
                    ? '<button class="' + cls + '" type="button" data-score="' + i + '" aria-label="打 ' + i + ' 分">' + ICON_STAR + '</button>'
                    : '<span class="' + cls + '">' + ICON_STAR + '</span>';
            }
            stars += '</div>';

            var mineNote = it.myScore
                ? '<span class="rate-mine">你 ' + it.myScore + ' 分</span>'
                : '';

            return '<div class="detail-rate">' + stars +
                '<span class="detail-rate-num">' + (it.avg == null ? '未评分' : it.avg.toFixed(1)) + '</span>' +
                (it.scoreCount ? '<span class="detail-rate-meta">' + it.scoreCount + ' 人评</span>' : '') +
                mineNote + '</div>' +
                (state.isAdmin ? adminRatesHTML() : '');
        }

        /* 管理员：逐个用户改分 */
        function adminRatesHTML() {
            if (!it.scores.length) return '';

            var rows = it.scores.map(function (r) {
                var s = '';
                for (var i = 1; i <= 5; i++) {
                    s += '<button class="star-btn star-btn--sm' + (i <= r.score ? ' is-on' : '') +
                        '" type="button" data-uid="' + esc(r.user_id) + '" data-score="' + i +
                        '" aria-label="' + i + ' 分">' + ICON_STAR + '</button>';
                }
                return '<div class="rate-person">' +
                    '<span class="rate-name">' + esc(nameOf(r.user_id)) + '</span>' +
                    '<div class="stars insp-glassoff">' + s + '</div>' +
                    '</div>';
            }).join('');

            return '<div class="rate-people insp-glassoff">' + rows + '</div>';
        }

        function commentsHTML() {
            var list = it.comments.map(function (c) {
                var own = c.user_id === state.me.id || state.isAdmin;
                return '<div class="comment">' +
                    '<div class="comment-head insp-glassoff">' +
                        '<span class="comment-who">' + esc(c.author_name || '成员') + '</span>' +
                        '<span class="comment-time">' + timeAgo(c.created_at) + '</span>' +
                        (own ? '<button class="comment-del" type="button" data-del="' + esc(c.id) + '">删除</button>' : '') +
                    '</div>' +
                    '<p class="comment-text">' + esc(c.content) + '</p>' +
                    '</div>';
            }).join('');

            return '<div class="detail-comments">' +
                (it.comments.length
                    ? '<p class="detail-block-title">评价 · ' + it.comments.length + '</p>'
                    : '') +
                list +
                '<form class="comment-form" id="cf">' +
                    '<textarea id="cf-text" rows="1" maxlength="2000" placeholder="评价" aria-label="评价"></textarea>' +
                    '<button class="btn-primary" type="submit">发送</button>' +
                '</form>' +
                '</div>';
        }

        function bodyHTML() {
            return mediaHTML() +
                (it.description ? '<p class="detail-desc">' + esc(it.description) + '</p>' : '') +
                linksHTML() +
                '<section class="detail-block">' + rateHTML() + '</section>' +
                '<section class="detail-block">' + commentsHTML() + '</section>';
        }

        function footHTML() {
            return '<label class="detail-done insp-glassoff" id="d-done">' +
                    '<input type="checkbox"' + (it.completed ? ' checked' : '') + '>' +
                    '<span class="box">' + ICON_CHECK + '</span>' +
                    '<span>' + (it.completed ? '已完成 · ' + esc(it.completed_by || '') : '标记已完成') + '</span>' +
                '</label>' +
                '<span class="grow"></span>' +
                ((mine || state.isAdmin)
                    ? '<button class="btn-ghost" data-x="edit" type="button">编辑</button>' +
                      '<button class="btn-ghost" data-x="del" type="button">删除</button>'
                    : '');
        }

        function subHTML() {
            return '<span>' + esc(it.author_name || '成员') + '</span>' +
                '<span class="sheet-sub-sep">·</span>' +
                '<span>' + timeAgo(it.created_at) + '</span>' +
                (it.completed ? '<span class="sheet-sub-chip">已完成</span>' : '');
        }

        var h = openSheet({
            title: it.title,
            sub: subHTML(),
            wide: true,
            autofocus: false,
            body: bodyHTML(),
            foot: footHTML(),
            onRemote: function () {
                if (document.activeElement && document.activeElement.tagName === 'TEXTAREA') {
                    state.stale = true;
                    return;
                }
                paint();
            }
        });

        var body = $('.sheet-body', h.el);

        function paint() {
            var fresh = find();
            if (fresh) {
                it = fresh;
                mine = it.created_by === state.me.id;
            }
            $('.sheet-head h2', h.el).textContent = it.title;
            var subEl = $('.sheet-sub', h.el);
            if (subEl) subEl.innerHTML = subHTML();
            body.innerHTML = bodyHTML();
            $('.sheet-foot', h.el).innerHTML = footHTML();
            wire();
        }

        function repaint() {
            return refresh(true).then(function () { paint(); });
        }

        /* 评论删除 + 打分：body 节点常驻，只挂一次，内部按 data 属性分派 */
        body.addEventListener('click', function (e) {
            var del = e.target.closest('[data-del]');
            if (del) {
                store.removeComment(del.getAttribute('data-del')).then(repaint).catch(function (err) {
                    toast(errText(err), true);
                });
                return;
            }

            var st = e.target.closest('.star-btn');
            if (!st) return;

            var score = Number(st.getAttribute('data-score'));
            var uid = st.getAttribute('data-uid');
            var job = uid ? store.rateFor(it.id, uid, score) : store.rate(it.id, score);

            job.then(repaint).catch(function (err) {
                toast(errText(err), true);
            });
        });

        function wire() {
            var thumbs = $('.detail-thumbs', body);
            if (thumbs) {
                thumbs.addEventListener('click', function (e) {
                    var b = e.target.closest('.detail-thumb');
                    if (!b) return;
                    picIndex = Number(b.getAttribute('data-i'));
                    paint();
                });
            }

            var ta = $('#cf-text', body);
            if (ta) {
                ta.addEventListener('input', function () {
                    ta.style.height = 'auto';
                    ta.style.height = Math.min(140, ta.scrollHeight) + 'px';
                });
            }

            var cf = $('#cf', body);
            if (cf) {
                cf.addEventListener('submit', function (e) {
                    e.preventDefault();
                    var text = trim(ta.value);
                    if (!text) return;
                    var btn = $('button', cf);
                    btn.disabled = true;
                    store.comment(it.id, text).then(function () {
                        state.stale = false;
                        return repaint();
                    }).catch(function (err) {
                        btn.disabled = false;
                        toast(errText(err), true);
                    });
                });
            }

            var doneBox = $('#d-done', h.el);
            if (doneBox) {
                doneBox.addEventListener('change', function (e) {
                    var on = e.target.checked;
                    store.patch(it.id, {
                        completed: on,
                        completed_at: on ? new Date().toISOString() : null,
                        completed_by: on ? state.me.nickname : null
                    }).then(function () {
                        if (!on) return null;
                        return askResult(it);
                    }).then(repaint).catch(function (err) {
                        toast(errText(err), true);
                        paint();
                    });
                });
            }

            var editBtn = $('[data-x="edit"]', h.el);
            if (editBtn) {
                editBtn.addEventListener('click', function () {
                    formSheet(it, function () { paint(); });
                });
            }

            var delBtn = $('[data-x="del"]', h.el);
            if (delBtn) {
                delBtn.addEventListener('click', function () {
                    confirmSheet('删除这条灵感？', '评分和评价会一起删掉。', '删除').then(function (ok) {
                        if (!ok) return;
                        store.remove(it.id, it).then(function () {
                            h.close();
                            toast('已删除');
                            return refresh(true);
                        }).catch(function (err) {
                            toast(errText(err), true);
                        });
                    });
                });
            }
        }

        wire();

        function askResult(item) {
            if (item.result_url) return Promise.resolve();
            return new Promise(function (resolve) {
                var s = openSheet({
                    title: '成品链接',
                    narrow: true,
                    body: '<div class="field"><label class="field-label" for="r-url">地址</label>' +
                        '<input class="field-input" id="r-url" type="url" inputmode="url" placeholder="https://" autocomplete="off"></div>',
                    foot: '<span class="grow"></span><button class="btn-ghost" data-x="skip" type="button">跳过</button>' +
                        '<button class="btn-primary" data-x="save" type="button">保存</button>',
                    onClose: function () { resolve(); }
                });
                var input = $('#r-url', s.el);
                $('[data-x="skip"]', s.el).addEventListener('click', s.close);
                $('[data-x="save"]', s.el).addEventListener('click', function () {
                    var v = trim(input.value);
                    if (!isHttp(v)) { input.focus(); return; }
                    store.patch(item.id, { result_url: v }).then(function () {
                        item.result_url = v;
                        s.close();
                    }).catch(function (err) {
                        toast(errText(err), true);
                    });
                });
            });
        }
    }

    /* ---------- 10. 账号 ---------- */

    function paintAccount() {
        var acc = $('#account');
        if (!state.me) {
            acc.hidden = true;
            return;
        }
        acc.hidden = false;
        $('#whoBtn').innerHTML = '<span>' + esc(state.me.nickname) + '</span>';
        /* 演示模式没有真实会话，退出只会把页面锁死 */
        $('#quitBtn').hidden = store.mode === 'demo';
    }

    function nicknameSheet() {
        var h = openSheet({
            title: '修改昵称',
            narrow: true,
            body: '<div class="field"><label class="field-label" for="n-name">昵称</label>' +
                '<input class="field-input" id="n-name" type="text" maxlength="24" value="' + esc(state.me.nickname) + '"></div>',
            foot: '<span class="grow"></span><button class="btn-primary" data-x="save" type="button">保存</button>'
        });
        var input = $('#n-name', h.el);
        $('[data-x="save"]', h.el).addEventListener('click', function () {
            var v = trim(input.value);
            if (!v) { input.focus(); return; }
            this.disabled = true;
            store.setNickname(v).then(function () {
                h.close();
                paintAccount();
                toast('已保存');
                return refresh(true);
            }).catch(function (e) {
                this.disabled = false;
                toast(errText(e), true);
            });
        });
        input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                $('[data-x="save"]', h.el).click();
            }
        });
    }

    /* ---------- 11. 启动 ---------- */

    function showApp() {
        $('#gate').hidden = true;
        $('#app').hidden = false;
        paintAccount();
        refresh();
        if (store.mode === 'cloud') {
            var watchTimer = 0;
            store.watch(function () {
                clearTimeout(watchTimer);
                watchTimer = setTimeout(function () { refresh(true); }, 320);
            });
        }
    }

    function showGate(msg) {
        $('#app').hidden = true;
        $('#gate').hidden = false;
        var box = $('#gateError');
        if (msg) {
            box.textContent = msg;
            box.hidden = false;
        } else {
            box.hidden = true;
        }
    }

    function bindGate() {
        var form = $('#gateForm');
        var btn = $('#gateSubmit');

        form.addEventListener('submit', function (e) {
            e.preventDefault();
            var mail = trim($('#mail').value);
            var pwd = $('#pwd').value;
            var box = $('#gateError');

            if (!mail) {
                box.textContent = '请填邮箱。';
                box.hidden = false;
                $('#mail').classList.add('is-invalid');
                $('#mail').focus();
                return;
            }
            if (!pwd) {
                box.textContent = '请填密码。';
                box.hidden = false;
                $('#pwd').classList.add('is-invalid');
                $('#pwd').focus();
                return;
            }

            $('#mail').classList.remove('is-invalid');
            $('#pwd').classList.remove('is-invalid');
            box.hidden = true;
            btn.disabled = true;
            btn.textContent = '登录中';

            store.signIn(mail, pwd).then(function (me) {
                btn.disabled = false;
                btn.textContent = '登录';
                if (!me) throw new Error('没有拿到登录状态');
                showApp();
            }).catch(function (err) {
                btn.disabled = false;
                btn.textContent = '登录';
                box.textContent = errText(err);
                box.hidden = false;
            });
        });
    }

    function bindApp() {
        $('#addBtn').addEventListener('click', function () { formSheet(null); });
        $('#emptyAddBtn').addEventListener('click', function () { formSheet(null); });
        $('#whoBtn').addEventListener('click', nicknameSheet);

        $('#quitBtn').addEventListener('click', function () {
            store.signOut().then(function () {
                state.items = [];
                state.me = null;
                state.isAdmin = false;
                state.profiles = [];
                if (store.mode === 'cloud' && window.LiquidGlass) window.LiquidGlass.refresh();
                showGate();
                $('#mail').value = '';
                $('#pwd').value = '';
                $('#mail').focus();
            });
        });

        $('#filters').addEventListener('click', function (e) {
            var b = e.target.closest('[data-filter]');
            if (!b) return;
            state.filter = b.getAttribute('data-filter');
            $$('#filters .text-btn').forEach(function (x) {
                var on = x === b;
                x.classList.toggle('is-on', on);
                x.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
            render();
        });

        var qTimer = 0;
        $('#q').addEventListener('input', function () {
            var v = this.value;
            clearTimeout(qTimer);
            qTimer = setTimeout(function () {
                state.q = v;
                render();
            }, 140);
        });

        $('#sort').addEventListener('change', function () {
            state.sort = this.value;
            render();
        });

        var grid = $('#grid');

        grid.addEventListener('click', function (e) {
            var card = e.target.closest('.card-insp');
            if (!card || card.classList.contains('is-skeleton')) return;
            var id = card.getAttribute('data-id');

            var doneBox = e.target.closest('[data-act="done"]');
            if (doneBox) {
                e.preventDefault();
                var it = null;
                state.items.forEach(function (x) { if (x.id === id) it = x; });
                if (!it) return;
                var on = !it.completed;
                store.patch(id, {
                    completed: on,
                    completed_at: on ? new Date().toISOString() : null,
                    completed_by: on ? state.me.nickname : null
                }).then(function () {
                    return refresh(true);
                }).catch(function (err) {
                    toast(errText(err), true);
                });
                return;
            }

            detailSheet(id);
        });

        grid.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            var card = e.target.closest('.card-insp');
            if (!card) return;
            e.preventDefault();
            detailSheet(card.getAttribute('data-id'));
        });
    }

    function boot() {
        store = HAS_BACKEND ? cloudStore : demoStore;
        bindGate();
        bindApp();

        if (store.mode === 'demo') {
            store.boot().then(function () {
                showApp();
            });
            return;
        }

        store.boot().then(function (me) {
            if (me) showApp();
            else {
                showGate();
                $('#mail').focus();
            }
        }).catch(function (e) {
            showGate(errText(e));
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();
