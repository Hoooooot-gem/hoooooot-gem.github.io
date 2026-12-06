// ==UserScript==
// @name         Welearn助手
// @namespace    https://hoooooot-gem.github.io
// @version      1.0.4
// @author       Hoooooot
// @description  自动选择Welearn平台的选择题、判断题、填空题和下拉框答案
// @match        *://welearn.sflep.com/Student/StudyCourse.aspx*
// @match        *://welearn.sflep.com/student/StudyCourse.aspx*
// @match        *://welearn.sflep.com/student/studyCourse.aspx*
// @match        *://welearn.sflep.com/student/Studycourse.aspx*
// @match        *://welearn.sflep.com/student/studycourse.aspx*
// @match        *://welearn.sflep.com/course/trycourse.aspx*
// @match        *://welearn.sflep.com/course/Trycourse.aspx*
// @match        *://welearn.sflep.com/course/TryCourse.aspx*
// @match        *://welearn.sflep.com/*/TryCourse.aspx*
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==
(function () {
    'use strict';


    /* ================= Liquid Glass — light only =================
       移植自 0kzh/glisse 的核心光学算法（MIT）：
       canvas 逐像素生成边缘高光 rim（沿光/环光）+ 半透明磨砂 + 0.5px 内边线。
       禁用色散，保持单色高光。 ============================================ */
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    function edgeOf(x, y, hw, hh, radius, edge) {
        const qx = Math.abs(x) - hw + radius;
        const qy = Math.abs(y) - hh + radius;
        if (qx > 0 && qy > 0) {
            const len = Math.hypot(qx, qy);
            edge.distance = len - radius;
            edge.x = qx / len;
            edge.y = qy / len;
        } else if (qx > qy) {
            edge.distance = qx - radius; edge.x = 1; edge.y = 0;
        } else {
            edge.distance = qy - radius; edge.x = 0; edge.y = 1;
        }
    }

    const RIM_WIDTH = 1.22;
    const EDGE_WIDTH = 0.5;
    const GLOW = 0.31;
    const GLOW_FALL = 2.1;
    const GLOW_REACH = 7;

    // 沿上下边缘的光：胶囊按钮 / 输入框 / 开关轨道
    function alongRimMap(w, h, radius, shine, density) {
        const cols = Math.max(1, Math.round(w * density));
        const rows = Math.max(1, Math.round(h * density));
        const data = new Uint8ClampedArray(cols * rows * 4);
        const hw = w / 2, hh = h / 2;
        const corner = clamp(radius, 0, Math.min(hw, hh));
        const half = 0.5 / density;
        const at = { distance: 0, x: 0, y: 0 };
        const band = GLOW_REACH + 2 / density;
        for (let row = 0; row < rows; row++) {
            const y = ((row + 0.5) / rows) * h - hh;
            if (hh - Math.abs(y) > band) continue;
            for (let col = 0; col < cols; col++) {
                const x = ((col + 0.5) / cols) * w - hw;
                edgeOf(x, y, hw, hh, corner, at);
                const depth = -at.distance;
                if (depth < -half || depth > GLOW_REACH) continue;
                const facing = at.y;
                if (facing <= 0) continue;
                const inside = Math.max(0, depth);
                const along = inside / RIM_WIDTH;
                const line = along < 1 ? 1 - along ** 1.5 : 0;
                const glow = GLOW * Math.exp(-inside / GLOW_FALL) * (1 - inside / GLOW_REACH);
                const alpha = shine * facing ** 3 * Math.max(line, glow) * clamp((depth + half) * density, 0, 1);
                if (alpha <= 0) continue;
                const i = (row * cols + col) * 4;
                data[i] = data[i + 1] = data[i + 2] = 255;
                data[i + 3] = Math.round(255 * alpha);
            }
        }
        return { cols, rows, data };
    }

    // 四面受光：主面板（左上打光，右下反射），并绘制 0.5px 边线
    function rimMap(w, h, radius, shine, density, edge) {
        const cols = Math.max(1, Math.round(w * density));
        const rows = Math.max(1, Math.round(h * density));
        const data = new Uint8ClampedArray(cols * rows * 4);
        const hw = w / 2, hh = h / 2;
        const corner = clamp(radius, 0, Math.min(hw, hh));
        const half = 0.5 / density;
        const at = { distance: 0, x: 0, y: 0 };
        const band = 2 * RIM_WIDTH + 2 / density;
        for (let row = 0; row < rows; row++) {
            const y = ((row + 0.5) / rows) * h - hh;
            const down = hh - Math.abs(y);
            const inner = down > band ? hw - Math.max(band, down < corner ? corner : 0) : 0;
            const from = inner > 0 ? Math.ceil(((hw - inner) / w) * cols) : cols;
            const to = cols - from;
            for (let col = 0; col < cols; col++) {
                if (col === from && to > from) col = to;
                const x = ((col + 0.5) / cols) * w - hw;
                edgeOf(x, y, hw, hh, corner, at);
                const depth = -at.distance;
                if (depth < -half || depth > 2 * RIM_WIDTH) continue;
                const nx = Math.sign(x) * at.x;
                const ny = Math.sign(y) * at.y;
                const facing = Math.abs(nx + ny);
                const along = Math.max(0, depth) / (RIM_WIDTH * Math.sqrt(Math.max(1, facing)));
                const cover = clamp((depth + half) * density, 0, 1);
                const light = along < 1 ? shine * Math.min(1, facing) ** 1.5 * (1 - along ** 1.5) * cover : 0;
                const lined = clamp((Math.min(EDGE_WIDTH, depth + half) - Math.max(0, depth - half)) * density, 0, 1);
                const line = edge[3] * lined * (1 - light);
                const alpha = light + line;
                if (alpha <= 0) continue;
                const i = (row * cols + col) * 4;
                for (let c = 0; c < 3; c++) data[i + c] = Math.round((255 * light + edge[c] * line) / alpha);
                data[i + 3] = Math.round(255 * alpha);
            }
        }
        return { cols, rows, data };
    }

    const rimCache = new Map();
    function rimPicture(w, h, radius, along, shine, density) {
        const key = [w, h, radius, along ? 1 : 0, shine, density].join('|');
        let url = rimCache.get(key);
        if (url) return url;
        const edge = [0, 0, 0, 0.12];
        const { cols, rows, data } = along
            ? alongRimMap(w, h, radius, shine, density)
            : rimMap(w, h, radius, shine, density, edge);
        const canvas = document.createElement('canvas');
        canvas.width = cols; canvas.height = rows;
        const ctx = canvas.getContext('2d');
        if (!ctx) return '';
        const img = ctx.createImageData(cols, rows);
        img.data.set(data);
        ctx.putImageData(img, 0, 0);
        url = canvas.toDataURL();
        rimCache.set(key, url);
        return url;
    }

    function paintRim(el, along, shine) {
        if (!el || !el.getBoundingClientRect) return;
        const rect = el.getBoundingClientRect();
        const w = Math.round(rect.width), h = Math.round(rect.height);
        if (w < 4 || h < 4) return;
        let radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
        const density = Math.min(window.devicePixelRatio || 1, 3);
        const url = rimPicture(w, h, radius, along, shine, density);
        if (!url) return;
        el.style.setProperty('--lg-rim', 'url("' + url + '")');
        el.setAttribute('data-rim', '');
    }

    function paintAllRims(root) {
        const scope = root || document.getElementById('welearnHelperPanel');
        if (!scope) return;
        paintRim(scope, false, 0.95);
        scope.querySelectorAll('.lg-glass, .lg-surface').forEach(el => paintRim(el, true, 0.92));
    }

    function bindGlassGlow(el) {
        if (!el || el.dataset.glowBound) return;
        el.dataset.glowBound = '1';
        el.addEventListener('pointermove', e => {
            const r = el.getBoundingClientRect();
            el.style.setProperty('--lg-x', (((e.clientX - r.left) / r.width) * 100) + '%');
            el.style.setProperty('--lg-y', (((e.clientY - r.top) / r.height) * 100) + '%');
        });
        el.addEventListener('pointerdown', () => el.setAttribute('data-pressed', ''));
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(t =>
            el.addEventListener(t, () => el.removeAttribute('data-pressed')));
    }

    function bindAllGlassGlow(root) {
        const scope = root || document.getElementById('welearnHelperPanel');
        if (!scope) return;
        scope.querySelectorAll('.lg-glass').forEach(bindGlassGlow);
    }

    let rimRepaintTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(rimRepaintTimer);
        rimRepaintTimer = setTimeout(() => paintAllRims(), 180);
    });

    const originalCreateIntegratedUI = createIntegratedUI;
    createIntegratedUI = function () {
        const panel = originalCreateIntegratedUI();
        requestAnimationFrame(() => {
            paintAllRims(panel);
            bindAllGlassGlow(panel);
        });
        return panel;
    };
    const originalAlert = window.alert;
    const originalConfirm = window.confirm;
    const originalPrompt = window.prompt;

    window.alert = function (message) {
        console.log('拦截到alert弹窗:', message);
        return true;
    };

    window.confirm = function (message) {
        console.log('拦截到confirm弹窗:', message);
        return true;
    };

    window.prompt = function (message, defaultValue) {
        console.log('拦截到prompt弹窗:', message);
        return defaultValue || '';
    };


    function handleIframeDialogs(iframe) {
        try {
            if (iframe.contentWindow) {
                iframe.contentWindow.alert = window.alert;
                iframe.contentWindow.confirm = window.confirm;
                iframe.contentWindow.prompt = window.prompt;
            }
        } catch (e) {
            console.log('处理iframe弹窗失败:', e);
        }
    }


    function setupIframeDialogHandlers() {
        const iframes = document.getElementsByTagName('iframe');
        for (const iframe of iframes) {
            iframe.addEventListener('load', () => {
                try {
                    handleIframeDialogs(iframe);
                } catch (error) {

                    if (error.name === 'SecurityError') {
                        console.log('允许iframe跨域错误:', error.message);
                    } else {
                        throw error;
                    }
                }
            });
            try {
                handleIframeDialogs(iframe);
            } catch (error) {

                if (error.name === 'SecurityError') {
                    console.log('允许iframe跨域错误:', error.message);
                } else {
                    throw error;
                }
            }
        }


        const observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.tagName === 'IFRAME') {
                        node.addEventListener('load', () => {
                            try {
                                handleIframeDialogs(node);
                            } catch (error) {

                                if (error.name === 'SecurityError') {
                                    console.log('允许iframe跨域错误:', error.message);
                                } else {
                                    throw error;
                                }
                            }
                        });
                        try {
                            handleIframeDialogs(node);
                        } catch (error) {

                            if (error.name === 'SecurityError') {
                                console.log('允许iframe跨域错误:', error.message);
                            } else {
                                throw error;
                            }
                        }
                    }
                }
            }
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true
        });
    }


    setupIframeDialogHandlers();


    const originalWindow = window;


    setInterval(() => {
        if (window.alert !== originalWindow.alert) {
            window.alert = originalWindow.alert;
        }
        if (window.confirm !== originalWindow.confirm) {
            window.confirm = originalWindow.confirm;
        }
        if (window.prompt !== originalWindow.prompt) {
            window.prompt = originalWindow.prompt;
        }

        const iframes = document.getElementsByTagName('iframe');
        for (const iframe of iframes) {
            handleIframeDialogs(iframe);
        }
    }, 1000);

    window.isAutoLoopActive = false;
    window.autoLoopTimeout = null;
    window.waitTimerActive = false;
    window.waitTimerInterval = null;
    window.defaultWaitTime = 30;
    window.defaultAccuracyRate = 100;
    window.autoNextEnabled = true;
    window.autoSubmitEnabled = true;

    const createEvent = (type, options = {}) => new Event(type, { bubbles: true, cancelable: true, ...options });
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

    async function autoFillAnswers() {
        console.log('开始自动填空');
        let filled = false;


        const answerElements = document.querySelectorAll('span.key, div.key');
        const inputBoxes = document.querySelectorAll('span[autocapitalize="none"], textarea.blank');
        const dataInputs = document.querySelectorAll('input[data-itemtype="input"], textarea[data-itemtype="input"]');
        const textareaInputs = document.querySelectorAll('textarea[data-itemtype="textarea"]');
        const editableSpans = document.querySelectorAll('span[contenteditable][ng-class*="blank.isOverflowed"]');

        const totalInputs = inputBoxes.length + dataInputs.length + textareaInputs.length + editableSpans.length;
        console.log('找到填空题数量:', totalInputs);


        let correctCount, wrongCount;
        let wrongIndices = new Set();

        if (totalInputs > 5) {
            correctCount = Math.ceil((totalInputs * window.defaultAccuracyRate) / 100);
            wrongCount = totalInputs - correctCount;
            console.log(`总题目: ${totalInputs}, 正确数: ${correctCount}, 错误数: ${wrongCount}`);


            while (wrongIndices.size < wrongCount) {
                const randomIndex = Math.floor(Math.random() * totalInputs);
                wrongIndices.add(randomIndex);
            }
        }


        let currentIndex = 0;
        if (inputBoxes.length > 0) {
            for (let index = 0; index < answerElements.length; index++) {
                try {
                    const answer = answerElements[index].textContent;
                    const inputBox = inputBoxes[index];
                    if (!inputBox) continue;

                    let finalAnswer;
                    if (totalInputs > 5 && wrongIndices.has(currentIndex)) {
                        finalAnswer = answer + String.fromCharCode(65 + Math.floor(Math.random() * 26));
                        console.log(`准备填写第${currentIndex + 1}题错误答案:`, finalAnswer);
                    } else {
                        finalAnswer = answer;
                        console.log(`准备填写第${currentIndex + 1}题正确答案:`, finalAnswer);
                    }


                    if (inputBox.tagName === 'SPAN') {
                        inputBox.textContent = finalAnswer;
                    } else {
                        inputBox.value = finalAnswer;
                    }


                    ['click', 'focus', 'input', 'change', 'blur'].forEach(evt =>
                        inputBox.dispatchEvent(createEvent(evt))
                    );

                    filled = true;
                    await sleep(200);
                    currentIndex++;
                } catch (error) {
                    console.log(`填写第${currentIndex + 1}题出错:`, error);
                }
            }
        }


        if (dataInputs.length > 0) {
            for (let i = 0; i < dataInputs.length; i++) {
                try {
                    const input = dataInputs[i];
                    let answer = input.getAttribute('data-solution');


                    if (!answer) {
                        const parentDiv = input.closest('div');
                        if (parentDiv) {
                            const resultDiv = parentDiv.querySelector('div[data-itemtype="result"]');
                            if (resultDiv) {
                                answer = resultDiv.textContent.trim();
                            }
                        }
                    }

                    if (!answer) continue;

                    let finalAnswer;
                    if (totalInputs > 5 && wrongIndices.has(currentIndex)) {
                        finalAnswer = answer + String.fromCharCode(65 + Math.floor(Math.random() * 26));
                        console.log(`准备填写第${currentIndex + 1}题错误答案:`, finalAnswer);
                    } else {
                        finalAnswer = answer;
                        console.log(`准备填写第${currentIndex + 1}题正确答案:`, finalAnswer);
                    }


                    if (input.tagName === 'INPUT') {
                        input.value = finalAnswer;
                    } else {
                        input.textContent = finalAnswer;
                    }


                    ['click', 'focus', 'input', 'change', 'blur'].forEach(evt =>
                        input.dispatchEvent(createEvent(evt))
                    );

                    filled = true;
                    await sleep(200);
                    currentIndex++;
                } catch (error) {
                    console.log(`处理data-solution题目出错:`, error);
                }
            }
        }


        if (textareaInputs.length > 0) {
            for (let i = 0; i < textareaInputs.length; i++) {
                try {
                    const textarea = textareaInputs[i];
                    let answer = textarea.getAttribute('data-solution');


                    if (!answer) {
                        const parentDiv = textarea.closest('div');
                        if (parentDiv) {
                            const resultDiv = parentDiv.querySelector('div[data-itemtype="result"]');
                            if (resultDiv) {
                                answer = resultDiv.textContent.trim();
                            }
                        }
                    }

                    if (!answer) continue;

                    let finalAnswer;
                    if (totalInputs > 5 && wrongIndices.has(currentIndex)) {
                        finalAnswer = answer + String.fromCharCode(65 + Math.floor(Math.random() * 26));
                        console.log(`准备填写第${currentIndex + 1}题错误答案:`, finalAnswer);
                    } else {
                        finalAnswer = answer;
                        console.log(`准备填写第${currentIndex + 1}题正确答案:`, finalAnswer);
                    }


                    textarea.value = finalAnswer;


                    ['click', 'focus', 'input', 'change', 'blur'].forEach(evt =>
                        textarea.dispatchEvent(createEvent(evt))
                    );


                    if (textarea.style.height) {
                        const computedStyle = window.getComputedStyle(textarea);
                        const height = computedStyle.height;
                        textarea.style.height = height;
                    }

                    filled = true;
                    await sleep(200);
                    currentIndex++;
                } catch (error) {
                    console.log(`处理textarea题目出错:`, error);
                }
            }
        }


        if (editableSpans.length > 0) {
            for (let i = 0; i < editableSpans.length; i++) {
                try {
                    const span = editableSpans[i];

                    const answerSpan = span.nextElementSibling?.querySelector('span.key[ng-if="blank.hasKey"]') ||
                        span.parentElement?.querySelector('span.key[ng-if="blank.hasKey"]');

                    if (!answerSpan) continue;

                    let answer = answerSpan.textContent.trim();
                    if (!answer) continue;

                    let finalAnswer;
                    if (totalInputs > 5 && wrongIndices.has(currentIndex)) {
                        finalAnswer = answer + String.fromCharCode(65 + Math.floor(Math.random() * 26));
                        console.log(`准备填写第${currentIndex + 1}题错误答案:`, finalAnswer);
                    } else {
                        finalAnswer = answer;
                        console.log(`准备填写第${currentIndex + 1}题正确答案:`, finalAnswer);
                    }


                    span.textContent = finalAnswer;


                    ['click', 'focus', 'input', 'change', 'blur'].forEach(evt =>
                        span.dispatchEvent(createEvent(evt))
                    );


                    if (typeof angular !== 'undefined') {
                        try {
                            const scope = angular.element(span).scope();
                            if (scope && scope.blank) {
                                scope.blank.value = finalAnswer;
                                scope.$apply();
                            }
                        } catch (e) {
                            console.log('Angular数据绑定更新失败:', e);
                        }
                    }

                    filled = true;
                    await sleep(200);
                    currentIndex++;
                } catch (error) {
                    console.log(`处理contenteditable span题目出错:`, error);
                }
            }
        }


        await sleep(500);


        console.log('开始对每个填空框进行点击操作');

        const allInputs = [...inputBoxes, ...dataInputs, ...textareaInputs, ...editableSpans];
        allInputs.forEach((inputBox, index) => {
            try {
                if (!document.body.contains(inputBox)) return;

                console.log(`对第${index + 1}个填空框进行点击操作`);


                inputBox.dispatchEvent(createEvent('click'));
                inputBox.dispatchEvent(createEvent('focus'));

                setTimeout(() => {
                    inputBox.dispatchEvent(createEvent('blur'));
                }, 50);
            } catch (error) {
                console.log(`额外点击第${index + 1}个填空框出错:`, error);
            }
        });

        console.log('填空题处理完成');
        return filled;
    }


    function isElementInViewport(el) {
        const rect = el.getBoundingClientRect();
        return (
            rect.top >= 0 &&
            rect.left >= 0 &&
            rect.bottom <= (window.innerHeight || document.documentElement.clientHeight) &&
            rect.right <= (window.innerWidth || document.documentElement.clientWidth)
        );
    }

    async function handleUnitTestAnswers() {
        console.log('开始处理单元测试题目');
        let answered = false;

        try {

            const resultSpans = document.querySelectorAll('span.unittestresult');
            if (resultSpans.length > 0) {
                console.log('找到单元测试题目数量:', resultSpans.length);


                const totalQuestions = resultSpans.length;
                const correctCount = Math.ceil((totalQuestions * window.defaultAccuracyRate) / 100);
                const wrongCount = totalQuestions - correctCount;
                console.log(`总题目: ${totalQuestions}, 正确数: ${correctCount}, 错误数: ${wrongCount}`);


                const wrongIndices = new Set();
                while (wrongIndices.size < wrongCount) {
                    const randomIndex = Math.floor(Math.random() * totalQuestions);
                    wrongIndices.add(randomIndex);
                }


                let currentIndex = 0;
                for (const span of resultSpans) {
                    try {

                        const resultDiv = span.querySelector('div[data-itemtype="result"]');
                        if (!resultDiv) continue;

                        const answer = resultDiv.textContent.trim();
                        console.log('找到答案:', answer);


                        const questionText = span.closest('div[data-controltype="filling"]')?.querySelector('span[data-itemtype="sn"]')?.textContent.trim();
                        if (!questionText) continue;


                        const answerSheets = document.querySelectorAll('div.AnswerSheet');
                        for (const sheet of answerSheets) {
                            const sheetTitle = sheet.querySelector('h6.unit_test_answersheet_tit')?.textContent.trim();
                            if (sheetTitle && sheetTitle.includes(questionText)) {

                                const options = Array.from(sheet.querySelectorAll('ul.AnswerSheet_chooseBox li h5'));

                                if (wrongIndices.has(currentIndex)) {

                                    const wrongOptions = options.filter(opt => opt.textContent.trim() !== answer);
                                    if (wrongOptions.length > 0) {
                                        const randomWrongOption = wrongOptions[Math.floor(Math.random() * wrongOptions.length)];
                                        randomWrongOption.click();
                                        console.log(`第${currentIndex + 1}题选择错误答案: ${randomWrongOption.textContent.trim()}`);
                                    } else {

                                        const correctOption = options.find(opt => opt.textContent.trim() === answer);
                                        if (correctOption) {
                                            correctOption.click();
                                            console.log(`第${currentIndex + 1}题未找到错误选项，选择正确答案: ${answer}`);
                                        }
                                    }
                                } else {

                                    const correctOption = options.find(opt => opt.textContent.trim() === answer);
                                    if (correctOption) {
                                        correctOption.click();
                                        console.log(`第${currentIndex + 1}题选择正确答案: ${answer}`);
                                    }
                                }
                                answered = true;
                                await sleep(300);
                                break;
                            }
                        }
                        currentIndex++;
                    } catch (error) {
                        console.log('处理单个题目时出错:', error);
                    }
                }
            }
        } catch (error) {
            console.log('处理单元测试题目出错:', error);
        }

        return answered;
    }

    async function autoSelectCorrectAnswers() {
        console.log('开始自动选择答案');

        let allQuestions = [];
        let answered = false;


        const choiceQuestions = document.querySelectorAll('et-choice[et-index]');
        const tfQuestions = document.querySelectorAll('et-tof[et-index]');
        const newChoiceQuestions = document.querySelectorAll('div[data-controltype="choice"]');
        allQuestions = [...choiceQuestions, ...tfQuestions, ...newChoiceQuestions];

        const totalQuestions = allQuestions.length;
        console.log('找到选择/判断题数量:', totalQuestions);

        if (totalQuestions <= 5) {

            for (const question of allQuestions) {
                await handleQuestion(question, true);
            }
        } else {

            const correctCount = Math.ceil((totalQuestions * window.defaultAccuracyRate) / 100);
            const wrongCount = totalQuestions - correctCount;
            console.log(`总题目: ${totalQuestions}, 正确数: ${correctCount}, 错误数: ${wrongCount}`);


            const wrongIndices = new Set();
            while (wrongIndices.size < wrongCount) {
                const randomIndex = Math.floor(Math.random() * totalQuestions);
                wrongIndices.add(randomIndex);
            }


            for (let i = 0; i < allQuestions.length; i++) {
                const question = allQuestions[i];
                const shouldBeCorrect = !wrongIndices.has(i);
                await handleQuestion(question, shouldBeCorrect);
                await sleep(300);
            }
        }

        console.log('选择/判断题处理完成');
    }


    async function handleQuestion(question, shouldBeCorrect) {
        const questionType = question.tagName.toLowerCase() === 'et-tof' ? 'tof' :
            question.hasAttribute('data-controltype') ? 'new-choice' : 'choice';
        let options = [];


        if (questionType === 'tof') {
            options = question.querySelectorAll('span[ng-class*="chosen:tof.value"], div.wrapper span');
        } else if (questionType === 'new-choice') {

            const optionsList = question.querySelector('ul[data-itemtype="options"]');
            if (optionsList) {
                options = Array.from(optionsList.querySelectorAll('li'));


                const correctOption = optionsList.querySelector('li[data-solution]');
                if (correctOption && shouldBeCorrect) {
                    try {
                        correctOption.click();
                        console.log('找到并选择了正确答案:', correctOption.textContent.trim());
                        await sleep(300);
                        return;
                    } catch (error) {
                        console.log('点击正确选项出错:', error);
                    }
                } else if (!shouldBeCorrect && options.length > 0) {

                    const wrongOptions = Array.from(options).filter(opt => opt !== correctOption);
                    if (wrongOptions.length > 0) {
                        const randomWrongOption = wrongOptions[Math.floor(Math.random() * wrongOptions.length)];
                        try {
                            randomWrongOption.click();
                            console.log('已选择错误答案:', randomWrongOption.textContent.trim());
                            await sleep(300);
                            return;
                        } catch (error) {
                            console.log('选择错误答案时出错:', error);
                        }
                    }
                }
            }
        } else {
            options = question.querySelectorAll('ol > li, div.wrapper li, span[ng-click*="choice.select"], li[class]');
        }

        if (options.length === 0) {
            console.log('未找到选项，跳过');
            return;
        }

        if (shouldBeCorrect) {

            for (const option of options) {
                try {
                    option.click();
                    await sleep(300);

                    const wrapper = questionType === 'tof'
                        ? option.closest('div[ng-class*="isKeyVisible"]')
                        : option.closest('div.wrapper');

                    if (wrapper?.classList.contains('correct')) {
                        console.log('找到并选择了正确答案:', option.textContent.trim());
                        break;
                    }
                } catch (error) {
                    console.log('点击选项出错:', error);
                }
            }
        } else {

            let correctOption = null;


            for (const option of options) {
                try {
                    option.click();
                    await sleep(300);

                    const wrapper = questionType === 'tof'
                        ? option.closest('div[ng-class*="isKeyVisible"]')
                        : option.closest('div.wrapper');

                    if (wrapper?.classList.contains('correct')) {
                        correctOption = option;
                        break;
                    }
                } catch (error) {
                    console.log('查找正确答案时出错:', error);
                }
            }


            if (correctOption) {
                const wrongOptions = Array.from(options).filter(opt => opt !== correctOption);
                if (wrongOptions.length > 0) {
                    const randomWrongOption = wrongOptions[Math.floor(Math.random() * wrongOptions.length)];
                    try {
                        randomWrongOption.click();
                        console.log('已选择错误答案:', randomWrongOption.textContent.trim());
                    } catch (error) {
                        console.log('选择错误答案时出错:', error);
                    }
                }
            }
        }

        await sleep(300);
    }

    function autoSelectDropdownAnswers() {
        console.log('开始处理下拉框选择题');

        const dropdowns = document.querySelectorAll('select[ng-model]');
        console.log('找到下拉框数量:', dropdowns.length);

        if (dropdowns.length === 0) return;

        dropdowns.forEach((dropdown, index) => {
            try {
                const correctOption = dropdown.querySelector('option.key');
                if (!correctOption) return;


                dropdown.value = correctOption.value;
                dropdown.dispatchEvent(createEvent('change'));

                console.log(`已选择第${index + 1}个下拉框答案:`, correctOption.textContent.trim());
            } catch (error) {
                console.log(`处理第${index + 1}个下拉框出错:`, error);
            }
        });
    }

    async function autoMatchLines() {
        console.log('开始处理连线题');


        const matchingElements = document.querySelectorAll('et-matching[et-index]');
        if (matchingElements.length === 0) return;

        console.log(`找到连线题数量: ${matchingElements.length}`);


        for (const matchingElement of matchingElements) {
            const matchingKey = matchingElement.getAttribute('key');
            if (!matchingKey) continue;

            console.log(`处理连线题，答案key: ${matchingKey}`);

            try {

                const pairs = matchingKey.split(',').map(pair => {
                    const [left, right] = pair.split('-');
                    return {
                        leftIndex: parseInt(left) - 1,
                        rightIndex: parseInt(right) - 1
                    };
                });


                let angularSuccess = false;

                if (typeof angular !== 'undefined') {
                    try {
                        const scope = angular.element(matchingElement).scope();
                        if (scope?.matching) {

                            if (Array.isArray(scope.matching.lines)) {
                                scope.matching.lines = [];
                            }


                            for (const { leftIndex, rightIndex } of pairs) {
                                const leftCircle = scope.matching.circles?.A?.[leftIndex];
                                const rightCircle = scope.matching.circles?.B?.[rightIndex];

                                if (!leftCircle || !rightCircle) continue;


                                if (typeof leftCircle.select === 'function') {
                                    leftCircle.select();
                                    await sleep(200);
                                    rightCircle.select?.();
                                } else if (typeof scope.matching.connect === 'function') {
                                    scope.matching.connect(leftCircle, rightCircle);
                                } else if (Array.isArray(scope.matching.lines)) {
                                    scope.matching.lines.push({
                                        x1: leftCircle.x,
                                        y1: leftCircle.y,
                                        x2: rightCircle.x,
                                        y2: rightCircle.y,
                                        circleA: leftCircle,
                                        circleB: rightCircle
                                    });
                                }

                                await sleep(200);
                            }


                            scope.$apply?.();
                            await sleep(500);

                            if (Array.isArray(scope.matching.lines) && scope.matching.lines.length > 0) {
                                angularSuccess = true;
                            }
                        }
                    } catch (e) {
                        console.error('Angular模型操作失败:', e);
                    }
                }


                if (angularSuccess) continue;


                console.log('尝试DOM操作方式');


                let leftCircles = [];
                let rightCircles = [];


                leftCircles = Array.from(matchingElement.querySelectorAll('circle[data-circle="A"]'));
                rightCircles = Array.from(matchingElement.querySelectorAll('circle[data-circle="B"]'));


                if (leftCircles.length === 0 || rightCircles.length === 0) {
                    const allCircles = matchingElement.querySelectorAll('circle[ng-repeat]');
                    leftCircles = [];
                    rightCircles = [];

                    for (const circle of allCircles) {
                        const ngRepeat = circle.getAttribute('ng-repeat');
                        if (ngRepeat?.includes('matching.circles.A')) {
                            leftCircles.push(circle);
                        } else if (ngRepeat?.includes('matching.circles.B')) {
                            rightCircles.push(circle);
                        }
                    }
                }


                if (leftCircles.length === 0 || rightCircles.length === 0) {
                    const allCircles = matchingElement.querySelectorAll('circle');

                    if (allCircles.length > 1) {

                        const circlesWithCoords = Array.from(allCircles)
                            .map(circle => ({
                                element: circle,
                                x: parseFloat(circle.getAttribute('cx')),
                                y: parseFloat(circle.getAttribute('cy'))
                            }))
                            .filter(c => !isNaN(c.x) && !isNaN(c.y));

                        if (circlesWithCoords.length > 1) {
                            circlesWithCoords.sort((a, b) => a.x - b.x);
                            const midX = (circlesWithCoords[0].x + circlesWithCoords[circlesWithCoords.length - 1].x) / 2;

                            leftCircles = circlesWithCoords.filter(c => c.x < midX).map(c => c.element);
                            rightCircles = circlesWithCoords.filter(c => c.x >= midX).map(c => c.element);
                        }
                    }
                }

                if (leftCircles.length === 0 || rightCircles.length === 0) continue;


                for (const { leftIndex, rightIndex } of pairs) {
                    if (leftIndex < 0 || leftIndex >= leftCircles.length ||
                        rightIndex < 0 || rightIndex >= rightCircles.length) continue;

                    const leftCircle = leftCircles[leftIndex];
                    const rightCircle = rightCircles[rightIndex];


                    const leftX = parseFloat(leftCircle.getAttribute('cx'));
                    const leftY = parseFloat(leftCircle.getAttribute('cy'));
                    const rightX = parseFloat(rightCircle.getAttribute('cx'));
                    const rightY = parseFloat(rightCircle.getAttribute('cy'));

                    try {

                        const createMouseEvent = (type, x, y) => new MouseEvent(type, {
                            bubbles: true, cancelable: true, view: window,
                            clientX: x, clientY: y
                        });

                        ['mousedown', 'click'].forEach(type =>
                            leftCircle.dispatchEvent(createMouseEvent(type, leftX, leftY)));

                        await sleep(300);


                        ['mousedown', 'click'].forEach(type =>
                            rightCircle.dispatchEvent(createMouseEvent(type, rightX, rightY)));

                        await sleep(300);


                        if (typeof angular !== 'undefined') {
                            const scope = angular.element(leftCircle).scope();
                            scope?.$apply?.();


                            if (element.tagName === 'circle' && element.hasAttribute('data-index')) {
                                const dataIndex = element.getAttribute('data-index');
                                const dataCircle = element.getAttribute('data-circle');
                                const matchingElement = element.closest('et-matching[et-index]');

                                if (matchingElement && dataCircle) {
                                    const matchingScope = angular.element(matchingElement).scope();
                                    const circles = matchingScope?.matching?.circles?.[dataCircle];
                                    const circle = circles?.[dataIndex];

                                    if (circle?.select) {
                                        circle.select();
                                        matchingScope.$apply?.();
                                    }
                                }
                            }
                        }
                    } catch (e) {
                        console.error('点击圆圈出错:', e);
                    }
                }
            } catch (error) {
                console.error(`处理连线题出错:`, error);
            }


            await new Promise(resolve => setTimeout(resolve, 1000));
        }

        console.log('所有连线题处理完成');
    }

    function isElementVisible(element) {
        if (!element) return false;

        try {
            const style = window.getComputedStyle(element);
            return style.display !== 'none' &&
                style.visibility !== 'hidden' &&
                element.offsetParent !== null;
        } catch (e) {
            return true;
        }
    }

    async function clickElement(element) {
        if (!element) return;

        try {

            element.click();
            await sleep(100);


            const cx = parseFloat(element.getAttribute('cx')) || 0;
            const cy = parseFloat(element.getAttribute('cy')) || 0;

            const mouseEventOptions = {
                view: window,
                bubbles: true,
                cancelable: true,
                clientX: cx,
                clientY: cy
            };

            ['mousedown', 'mouseup', 'click'].forEach(type =>
                element.dispatchEvent(new MouseEvent(type, mouseEventOptions)));


            if (typeof angular !== 'undefined') {
                const scope = angular.element(element).scope();
                scope?.$apply?.();


                if (element.tagName === 'circle' && element.hasAttribute('data-index')) {
                    const dataIndex = element.getAttribute('data-index');
                    const dataCircle = element.getAttribute('data-circle');
                    const matchingElement = element.closest('et-matching[et-index]');

                    if (matchingElement && dataCircle) {
                        const matchingScope = angular.element(matchingElement).scope();
                        const circles = matchingScope?.matching?.circles?.[dataCircle];
                        const circle = circles?.[dataIndex];

                        if (circle?.select) {
                            circle.select();
                            matchingScope.$apply?.();
                        }
                    }
                }
            }
        } catch (error) {
            console.error('点击元素出错:', error);
        }
    }

    async function submitAnswers() {
        if (!window.autoSubmitEnabled) {
            console.log('自动提交已禁用，跳过提交');
            return false;
        }

        console.log('准备提交答案');
        let submitted = false;
        let maxAttempts = 3;
        let attemptCount = 0;

        await sleep(2000);

        while (!submitted && attemptCount < maxAttempts) {
            attemptCount++;
            console.log(`尝试提交答案 (第${attemptCount}次)`);

            try {

                let submitButton = null;


                submitButton = Array.from(document.querySelectorAll('button')).find(btn =>
                    (btn.textContent.trim() === 'Submit' ||
                        btn.querySelector('span')?.textContent.trim() === 'Submit') &&
                    !btn.disabled && btn.offsetParent !== null
                );


                if (!submitButton) {
                    const etButtons = document.querySelectorAll('et-button[right][action="item.submit()"]');
                    for (const etBtn of etButtons) {
                        const btn = etBtn.querySelector('button[ng-click="btn.doAction()"]');
                        if (btn && !btn.disabled && btn.offsetParent !== null) {
                            submitButton = btn;
                            break;
                        }
                    }
                }


                if (!submitButton) {
                    submitButton = document.querySelector('button[ng-click*="submit"], button[ng-click*="btn.doAction()"]');
                }

                if (submitButton) {
                    console.log('找到Submit按钮，尝试点击');
                    submitButton.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    await sleep(500);

                    submitButton.click();
                    await sleep(500);


                    if (typeof angular !== 'undefined') {
                        const scope = angular.element(submitButton).scope();
                        if (scope?.item?.submit) {
                            scope.item.submit();
                            scope.$apply();
                        }
                    }

                    submitted = true;
                    await sleep(2000);
                } else {
                    console.log('未找到Submit按钮，尝试其他方式');

                    const submitLink = document.querySelector('a[data-controltype="submit"]');
                    if (submitLink) {
                        submitLink.click();
                        await sleep(2000);
                        submitted = true;
                    }
                }


                if (submitted) {
                    console.log('提交成功，检查确认框');

                    for (let i = 0; i < 5; i++) {
                        const confirmButton = document.querySelector('a.layui-layer-btn0');
                        if (confirmButton) {
                            console.log('找到确认按钮，点击确认');
                            confirmButton.click();
                            await sleep(500);
                            break;
                        }
                        await sleep(500);
                    }
                }

            } catch (error) {
                console.error(`第${attemptCount}次提交尝试失败:`, error);
            }

            if (!submitted) {
                await sleep(1000);
            }
        }

        if (submitted) {
            console.log('提交流程完成');
            return true;
        }

        console.log('所有提交尝试均失败');
        return false;
    }

    async function autoNextSection() {
        if (!window.autoNextEnabled) {
            console.log('自动跳转已禁用，跳过跳转');
            return false;
        }

        if (window.isTransitioning) {
            console.log('跳转已在进行中，跳过重复跳转');
            return true;
        }

        console.log('准备自动跳转到下一章节');
        const isInIframe = window !== window.top;
        console.log(`跳转环境: ${isInIframe ? 'iframe内' : '主窗口'}`);


        await sleep(3000);

        let nextSectionAttempts = 0;
        const maxNextSectionAttempts = 3;
        let transitionStarted = false;

        while (nextSectionAttempts < maxNextSectionAttempts && !transitionStarted) {
            nextSectionAttempts++;
            console.log(`尝试跳转到下一章节 (第${nextSectionAttempts}次)`);


            try {
                const navLinks = document.querySelectorAll('a[href*="javascript:NextSCO()"], a[href*="javascript:PrevSCO()"]');
                if (navLinks.length > 0) {
                    const nextLink = Array.from(navLinks).find(link =>
                        link.href.includes('NextSCO') && !link.href.includes('PrevSCO')
                    );

                    if (nextLink) {
                        console.log('找到NextSCO链接，尝试点击');
                        nextLink.click();
                        await sleep(3000);
                        transitionStarted = true;
                        break;
                    }
                }
            } catch (e) {
                console.log('点击NextSCO链接失败:', e);
            }

            if (transitionStarted) break;


            try {
                console.log('尝试直接执行NextSCO函数');
                const scriptEl = document.createElement('script');
                scriptEl.textContent = `
                try {
                    if (typeof NextSCO === 'function') {
                        NextSCO();
                        console.log("成功执行NextSCO函数");
                    }
                } catch(e) {
                    console.error("执行NextSCO出错:", e);
                }
            `;
                document.body.appendChild(scriptEl);
                document.body.removeChild(scriptEl);
                await sleep(2000);
                transitionStarted = true;
                break;
            } catch (e) {
                console.log('执行NextSCO函数失败:', e);
            }

            if (transitionStarted) break;


            try {
                window.location.href = 'javascript:void(0); try { NextSCO(); } catch(e) {}';
                await sleep(2000);
                transitionStarted = true;
                break;
            } catch (e) {
                console.log('通过location.href跳转失败:', e);
            }

            if (!transitionStarted && nextSectionAttempts < maxNextSectionAttempts) {
                console.log('本次跳转尝试失败，等待后重试');
                await sleep(2000);
            }
        }

        if (transitionStarted) {
            console.log('已成功触发跳转，等待新页面加载');
            window.isTransitioning = false;
            return true;
        }

        console.log('所有跳转尝试都失败');
        window.isTransitioning = false;
        return false;
    }

    async function ensureCorrectContext() {

        const isInIframe = window !== window.top;
        console.log(`当前环境: ${isInIframe ? 'iframe内' : '主窗口'}`);


        if (isInIframe && window.name === 'contentFrame') {
            console.log('已在答题的iframe中，可以直接答题');
            return;
        }


        if (!isInIframe) {
            console.log('在主窗口中，尝试切换到contentFrame');


            let contentFrame = document.getElementById('contentFrame');


            if (!contentFrame) {
                const frames = document.getElementsByTagName('iframe');
                for (let i = 0; i < frames.length; i++) {
                    if (frames[i].name === 'contentFrame') {
                        contentFrame = frames[i];
                        break;
                    }
                }
            }


            if (contentFrame) {
                console.log('找到contentFrame，准备在其中执行答题');

                try {

                    return executeInContentFrame(contentFrame);
                } catch (e) {
                    console.error('向contentFrame执行答题失败:', e);
                }
            } else {

                const iframes = document.querySelectorAll('iframe');
                console.log(`共找到${iframes.length}个iframe`);

                for (let i = 0; i < iframes.length; i++) {
                    try {
                        const iframe = iframes[i];
                        if (!iframe.contentDocument) continue;

                        const hasQuizElements =
                            iframe.contentDocument.querySelector('et-choice') ||
                            iframe.contentDocument.querySelector('et-tof') ||
                            iframe.contentDocument.querySelector('span.key') ||
                            iframe.contentDocument.querySelector('div.key') ||
                            iframe.contentDocument.querySelector('select[ng-model]') ||
                            iframe.contentDocument.querySelector('button');

                        if (hasQuizElements) {
                            console.log(`找到可能的答题iframe: ${iframe.name || iframe.id || i}`);
                            return executeInContentFrame(iframe);
                        }
                    } catch (e) {
                        console.log(`检查iframe ${i}失败:`, e);
                    }
                }

                console.log('未找到答题iframe，直接在当前窗口执行');
            }
        }
    }

    function executeInContentFrame(frame) {
        console.log('准备在iframe中执行答题');

        try {
            const scriptContent = `
            if (!window.weLearnHelperInjected) {
                window.weLearnHelperInjected = true;
                window.defaultAccuracyRate = ${window.defaultAccuracyRate};
                window.isAutoLoopActive = ${window.isAutoLoopActive};
                window.autoLoopTimeout = null;
                window.waitTimerActive = ${window.waitTimerActive};
                window.waitTimerInterval = null;
                window.defaultWaitTime = ${window.defaultWaitTime};
                window.autoNextEnabled = ${window.autoNextEnabled};
                window.autoSubmitEnabled = ${window.autoSubmitEnabled};

                try {
                    window.parent.postMessage({
                        action: 'iframeReady',
                        frameId: '${frame.id || frame.name || 'unknown'}'
                    }, '*');
                } catch (e) {
                    console.log('iframe通信错误，但继续执行:', e.message);
                }

                const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
                const createEvent = (type, options = {}) => new Event(type, {bubbles: true, cancelable: true, ...options});

                ${autoFillAnswers.toString()}
                ${autoSelectCorrectAnswers.toString()}
                ${autoSelectDropdownAnswers.toString()}
                ${autoMatchLines.toString()}
                ${submitAnswers.toString()}
                ${handleQuestion.toString()}
                ${handlePickerQuestions.toString()}

                window.addEventListener('message', function(event) {
                    try {
                        if (event.data && event.data.action === 'runQuizFunctions') {
                            console.log('iframe收到执行答题请求:', event.data.step);
                            const executeAsync = async () => {
                                try {
                                    switch(event.data.step) {
                                        case 'selectAnswers':
                                            await autoSelectCorrectAnswers();
                                            break;
                                        case 'fillAnswers':
                                            await autoFillAnswers();
                                            break;
                                        case 'selectDropdowns':
                                            await autoSelectDropdownAnswers();
                                            break;
                                        case 'matchLines':
                                            await autoMatchLines();
                                            break;
                                        case 'submitAnswers':
                                            await submitAnswers();
                                            break;
                                        case 'pickerQuestions':
                                            await handlePickerQuestions();
                                            break;
                                    }
                                    window.parent.postMessage({
                                        action: 'stepComplete',
                                        step: event.data.step
                                    }, '*');
                                } catch (error) {
                                    console.error('执行答题操作失败:', error);
                                    try {
                                        window.parent.postMessage({
                                            action: 'stepError',
                                            step: event.data.step,
                                            error: error.message
                                        }, '*');
                                    } catch (e) {
                                        console.log('发送错误消息失败:', e.message);
                                    }
                                }
                            };
                            executeAsync();
                        }
                    } catch (e) {
                        console.log('处理iframe消息时出错，但继续执行:', e.message);
                    }
                });
            }
        `;

            const script = document.createElement('script');
            script.textContent = scriptContent;

            try {
                frame.contentDocument.body.appendChild(script);
                frame.contentDocument.body.removeChild(script);
                console.log('已将答题脚本注入到iframe中');
            } catch (e) {
                console.log('注入脚本到iframe失败，但继续执行:', e.message);
            }

            return {
                autoSelectCorrectAnswers: () => sendCommandToIframe(frame, 'selectAnswers'),
                autoFillAnswers: () => sendCommandToIframe(frame, 'fillAnswers'),
                autoSelectDropdownAnswers: () => sendCommandToIframe(frame, 'selectDropdowns'),
                autoMatchLines: () => sendCommandToIframe(frame, 'matchLines'),
                submitAnswers: () => sendCommandToIframe(frame, 'submitAnswers'),
                handlePickerQuestions: () => sendCommandToIframe(frame, 'pickerQuestions')
            };
        } catch (e) {
            console.log('iframe操作失败，但继续执行:', e.message);
            return null;
        }
    }

    function handleIframeMessage(event) {
        if (event.data && event.data.action) {
            if (event.data.action === 'iframeReady') {
                console.log(`iframe已就绪: ${event.data.frameId}`);
            } else if (event.data.action === 'stepComplete') {
                console.log(`iframe完成步骤: ${event.data.step}`);
            } else if (event.data.action === 'stepError') {
                console.error(`iframe执行出错: ${event.data.error}`);
            }
        }
    }

    async function sendCommandToIframe(frame, step) {
        return new Promise((resolve, reject) => {
            let timeout;
            try {
                const frameDoc = frame.contentDocument || frame.contentWindow.document;
                const questionCount = frameDoc.querySelectorAll('et-choice[et-index], et-tof[et-index], span[autocapitalize="none"], textarea.blank, span.key, div.key, select[ng-model], et-matching[et-index]').length;

                const baseTimeout = 30000;
                const additionalTimePerTenQuestions = 30000;
                timeout = baseTimeout + Math.ceil(questionCount / 10) * additionalTimePerTenQuestions;

                console.log(`题目数量: ${questionCount}, 设置超时时间: ${timeout / 1000}秒`);
            } catch (e) {
                console.log('计算题目数量失败，使用默认超时时间60秒:', e.message);
                timeout = 60000;
            }

            let timeoutHandle;
            let isCompleted = false;

            const messageHandler = (event) => {
                try {
                    if (!event.data) return;

                    if (event.data.action === 'stepComplete' && event.data.step === step) {
                        isCompleted = true;
                        cleanup();
                        resolve();
                    } else if (event.data.action === 'stepError' && event.data.step === step) {
                        cleanup();
                        reject(new Error(event.data.error || '未知iframe错误'));
                    }
                } catch (e) {
                    console.log('处理iframe消息时出错，但继续执行:', e.message);
                }
            };

            const cleanup = () => {
                if (timeoutHandle) {
                    clearTimeout(timeoutHandle);
                    timeoutHandle = null;
                }
                try {
                    window.removeEventListener('message', messageHandler);
                } catch (e) {
                    console.log('清理事件监听器失败:', e.message);
                }
            };

            timeoutHandle = setTimeout(() => {
                if (!isCompleted) {
                    cleanup();
                    console.log(`向iframe发送${step}命令超时，但继续执行`);
                    resolve();
                }
            }, timeout);

            try {
                window.addEventListener('message', messageHandler);
            } catch (e) {
                console.log('添加消息监听器失败，但继续执行:', e.message);
            }

            try {
                frame.contentWindow.postMessage({
                    action: 'runQuizFunctions',
                    step: step
                }, '*');
                console.log(`已向iframe发送${step}命令`);
            } catch (e) {
                console.log('向iframe发送命令失败，但继续执行:', e.message);
                cleanup();
                resolve();
            }
        });
    }

    function createIntegratedUI() {
        const globalStyle = document.createElement('style');
        globalStyle.id = 'welearn-helper-style';
        globalStyle.textContent = `
      @keyframes wl-enter {
        from { opacity: 0; transform: translateY(-8px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      @keyframes wl-blink {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.25; }
      }
      @keyframes wl-pop {
        from { opacity: 0.4; transform: translateY(2px); }
        to { opacity: 1; transform: none; }
      }

      #welearnHelperPanel {
        /* 纯白 / 纯黑：完全不透明，没有边框、没有模糊、没有发光、没有文字阴影。
           层级只靠填充深浅（白 → 灰 → 黑）建立。 */
        --lg-tint: #ffffff;
        --lg-tint-raise: #f4f4f4;
        --lg-tint-press: #e6e6e6;
        --lg-fg: #000000;
        --lg-muted: rgb(0 0 0 / 0.52);
        position: fixed;
        top: 20px;
        left: 20px;
        z-index: 10000;
        width: 300px;
        box-sizing: border-box;
        color: var(--lg-fg);
        background-color: var(--lg-tint);
        border-radius: 28px;
        box-shadow:
          0 18px 44px -18px rgb(0 0 0 / 0.20),
          0 4px 12px -6px rgb(0 0 0 / 0.10);
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-size: 14px;
        line-height: 1.4;
        text-shadow: none;
        max-height: calc(100vh - 40px);
        overflow-x: hidden;
        overflow-y: auto;
        animation: wl-enter 0.32s cubic-bezier(0.2, 0.8, 0.2, 1) both;
      }
      .lg-glass, .lg-surface {
        position: relative;
        background-color: var(--lg-tint-raise);
      }
      .lg-glass {
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        transition: transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1),
                    background-color 0.18s cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      .lg-glass:not(.wl-btn-primary)[data-pressed] { background-color: var(--lg-tint-press); }
      .lg-glass:active { transform: scale(0.97); }

      .wl-header {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 14px 14px 12px 18px;
      }
      .wl-title {
        flex: 1;
        font-size: 15px;
        font-weight: 600;
        letter-spacing: 0.2px;
        white-space: nowrap;
      }
      .wl-icon-btn {
        flex: 0 0 auto;
        width: 30px;
        height: 30px;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: 0;
        border-radius: 50%;
        color: var(--lg-fg);
        background-color: #f0f0f0;
      }
      .wl-icon-btn:hover { transform: scale(1.06); }

      .wl-content {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 14px;
      }
      .wl-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        min-height: 46px;
        padding: 0 8px 0 16px;
        box-sizing: border-box;
        border-radius: 999px;
      }
      .wl-label { font-size: 13.5px; font-weight: 500; white-space: nowrap; }
      .wl-controls { display: flex; align-items: center; gap: 8px; }
      .wl-unit { font-size: 12.5px; color: var(--lg-muted); }

      .wl-input {
        height: 32px;
        padding: 0 14px;
        border: 0;
        border-radius: 999px;
        color: var(--lg-fg);
        font: inherit;
        font-size: 13.5px;
        font-weight: 600;
        text-align: center;
        outline: none;
        background-color: #ffffff;
        -moz-appearance: textfield;
      }
      .wl-input::-webkit-outer-spin-button,
      .wl-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
      .wl-input-sm { width: 62px; }
      .wl-input-time { width: 78px; }

      .wl-switch { position: relative; display: inline-flex; align-items: center; cursor: pointer; }
      .wl-switch input { position: absolute; opacity: 0; width: 0; height: 0; }
      .wl-switch-track { width: 46px; height: 28px; border-radius: 999px; background-color: #e2e2e2; }
      .wl-switch-knob {
        position: absolute;
        top: 2px;
        left: 2px;
        width: 22px;
        height: 22px;
        border-radius: 50%;
        background: #ffffff;
        box-shadow: none;
        transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), background 0.22s ease;
      }
      .wl-switch input:checked + .wl-switch-track { background-color: #000000; }
      .wl-switch-knob { text-shadow: none; }
      .wl-switch input:checked + .wl-switch-track .wl-switch-knob {
        transform: translateX(18px);
        background: #ffffff;
      }
      .wl-switch input:focus-visible + .wl-switch-track {
        outline: 2px solid rgb(0 0 0 / 0.55);
        outline-offset: 2px;
      }

      .wl-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      .wl-btn {
        height: 46px;
        padding: 0 16px;
        border: 0;
        border-radius: 999px;
        font: inherit;
        font-size: 13.5px;
        font-weight: 600;
        white-space: nowrap;
        color: var(--lg-fg);
      }
      .wl-btn-primary {
        background-color: #000000;
        color: #ffffff;
        text-shadow: none;
        box-shadow: none;
      }
      .wl-btn-primary:active { transform: scale(0.97); }

      .wl-countdown {
        min-width: 58px;
        text-align: right;
        font-size: 13px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        color: var(--lg-muted);
      }
      .status-update { animation: wl-pop 0.28s ease-out; }
      .wl-flash { color: var(--lg-fg); }

      .wl-loop-status {
        display: none;
        align-items: center;
        justify-content: center;
        gap: 8px;
        height: 34px;
        border-radius: 999px;
        font-size: 12.5px;
        font-weight: 500;
        color: var(--lg-fg);
      }
      .wl-loop-status::before {
        content: "";
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #000000;
        animation: wl-blink 1.2s ease-in-out infinite;
      }

      /* 计时读数：纯黑大字，等宽数字，不靠任何阴影或发光 */
      .wl-stats {
        display: none;
        flex-direction: column;
        gap: 14px;
        padding: 16px;
        border-radius: 22px;
        background-color: var(--lg-tint-raise);
      }
      .wl-stat-label {
        font-size: 11px;
        font-weight: 500;
        letter-spacing: 0.3px;
        color: var(--lg-muted);
      }
      .wl-stat-value {
        display: flex;
        align-items: baseline;
        margin-top: 1px;
        white-space: nowrap;
        color: var(--lg-fg);
      }
      .wl-stat-num {
        font-size: 30px;
        font-weight: 600;
        letter-spacing: -0.8px;
        font-variant-numeric: tabular-nums;
      }
      .wl-stat-unit {
        font-size: 12px;
        font-weight: 500;
        color: var(--lg-muted);
        margin: 0 5px 0 1px;
      }
      .wl-stat-unit:last-child { margin-right: 0; }

      @media (max-width: 768px) {
        #welearnHelperPanel { width: calc(100% - 40px); }
      }
    `;

        document.head.appendChild(globalStyle);

        const mainPanel = document.createElement('div');
        mainPanel.id = 'welearnHelperPanel';

        const titleBar = document.createElement('div');
        titleBar.className = 'wl-header';

        const title = document.createElement('span');
        title.className = 'wl-title';
        title.textContent = 'Welearn助手';

        const minimizeBtn = document.createElement('button');
        minimizeBtn.type = 'button';
        minimizeBtn.className = 'wl-icon-btn lg-glass';
        minimizeBtn.title = '最小化';
        minimizeBtn.setAttribute('aria-label', '最小化');
        const minusIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></svg>';
        const plusIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
        minimizeBtn.innerHTML = minusIcon;
        minimizeBtn.onclick = () => {
            const body = document.getElementById('welearnHelperContent');
            if (!body) return;
            if (body.style.display === 'none') {
                body.style.display = 'flex';
                minimizeBtn.innerHTML = minusIcon;
            } else {
                body.style.display = 'none';
                minimizeBtn.innerHTML = plusIcon;
            }
            // 尺寸变了，边缘光图要按新尺寸重画，否则会被拉伸
            requestAnimationFrame(() => paintAllRims());
        };

        titleBar.appendChild(title);
        titleBar.appendChild(minimizeBtn);
        mainPanel.appendChild(titleBar);

        const content = document.createElement('div');
        content.id = 'welearnHelperContent';
        content.className = 'wl-content';

        const accuracyContainer = document.createElement('div');
        accuracyContainer.className = 'wl-row lg-surface';
        const accuracyLabel = document.createElement('span');
        accuracyLabel.className = 'wl-label';
        accuracyLabel.textContent = '正确率';
        const accuracyInput = document.createElement('input');
        accuracyInput.id = 'accuracyInput';
        accuracyInput.className = 'wl-input wl-input-sm lg-glass';
        accuracyInput.type = 'number';
        accuracyInput.min = '0';
        accuracyInput.max = '100';
        accuracyInput.value = defaultAccuracyRate.toString();
        accuracyInput.addEventListener('change', function () {
            const newRate = parseInt(this.value, 10);
            if (!isNaN(newRate) && newRate >= 0 && newRate <= 100) {
                defaultAccuracyRate = newRate;
            } else {
                this.value = defaultAccuracyRate.toString();
            }
        });
        const accuracyControls = document.createElement('div');
        accuracyControls.className = 'wl-controls';
        const percentLabel = document.createElement('span');
        percentLabel.className = 'wl-unit';
        percentLabel.textContent = '%';
        accuracyControls.append(accuracyInput, percentLabel);
        accuracyContainer.append(accuracyLabel, accuracyControls);
        content.appendChild(accuracyContainer);

        const autoNextContainer = document.createElement('div');
        autoNextContainer.className = 'wl-row lg-surface';
        const autoNextLabel = document.createElement('span');
        autoNextLabel.className = 'wl-label';
        autoNextLabel.textContent = '自动跳转下一章';
        const autoNextCheckbox = document.createElement('input');
        autoNextCheckbox.type = 'checkbox';
        autoNextCheckbox.id = 'autoNextCheckbox';
        autoNextCheckbox.checked = window.autoNextEnabled;
        const autoNextSwitch = document.createElement('label');
        autoNextSwitch.className = 'wl-switch';
        const autoNextTrack = document.createElement('span');
        autoNextTrack.className = 'wl-switch-track lg-glass';
        const autoNextKnob = document.createElement('span');
        autoNextKnob.className = 'wl-switch-knob';
        autoNextTrack.appendChild(autoNextKnob);
        autoNextSwitch.append(autoNextCheckbox, autoNextTrack);
        autoNextCheckbox.addEventListener('change', function () {
            window.autoNextEnabled = this.checked;
        });
        autoNextContainer.append(autoNextLabel, autoNextSwitch);
        content.appendChild(autoNextContainer);

        const autoSubmitContainer = document.createElement('div');
        autoSubmitContainer.className = 'wl-row lg-surface';
        const autoSubmitLabel = document.createElement('span');
        autoSubmitLabel.className = 'wl-label';
        autoSubmitLabel.textContent = '自动提交答案';
        const autoSubmitCheckbox = document.createElement('input');
        autoSubmitCheckbox.type = 'checkbox';
        autoSubmitCheckbox.id = 'autoSubmitCheckbox';
        autoSubmitCheckbox.checked = window.autoSubmitEnabled;
        const autoSubmitSwitch = document.createElement('label');
        autoSubmitSwitch.className = 'wl-switch';
        const autoSubmitTrack = document.createElement('span');
        autoSubmitTrack.className = 'wl-switch-track lg-glass';
        const autoSubmitKnob = document.createElement('span');
        autoSubmitKnob.className = 'wl-switch-knob';
        autoSubmitTrack.appendChild(autoSubmitKnob);
        autoSubmitSwitch.append(autoSubmitCheckbox, autoSubmitTrack);
        autoSubmitCheckbox.addEventListener('change', function () {
            window.autoSubmitEnabled = this.checked;
            const frames = document.getElementsByTagName('iframe');
            for (const frame of frames) {
                try {
                    frame.contentWindow.postMessage({
                        action: 'updateAutoSubmit',
                        enabled: this.checked
                    }, '*');
                } catch (e) { /* 忽略 */ }
            }
        });
        autoSubmitContainer.append(autoSubmitLabel, autoSubmitSwitch);
        content.appendChild(autoSubmitContainer);

        const buttonContainer = document.createElement('div');
        buttonContainer.className = 'wl-actions';
        const autoAnswerButton = document.createElement('button');
        autoAnswerButton.id = 'autoAnswerButton';
        autoAnswerButton.className = 'wl-btn wl-btn-primary lg-glass';
        autoAnswerButton.textContent = '一键全自动';
        autoAnswerButton.onclick = async function () {
            await runAutoAnswerProcess(false);
        };
        const autoLoopButton = document.createElement('button');
        autoLoopButton.id = 'autoLoopButton';
        autoLoopButton.className = 'wl-btn wl-btn-secondary lg-glass';
        autoLoopButton.textContent = '开始自动挂机';
        autoLoopButton.onclick = async function () {
            await toggleAutoLoop();
        };
        buttonContainer.append(autoAnswerButton, autoLoopButton);
        content.appendChild(buttonContainer);

        const timerContainer = document.createElement('div');
        timerContainer.id = 'waitTimerContainer';
        timerContainer.className = 'wl-row lg-surface';
        const timeLabel = document.createElement('span');
        timeLabel.className = 'wl-label';
        timeLabel.textContent = '刷时长';
        const timeInput = document.createElement('input');
        timeInput.id = 'waitTimeInput';
        timeInput.className = 'wl-input wl-input-time lg-glass';
        timeInput.type = 'number';
        timeInput.min = '1';
        timeInput.max = '3600';
        timeInput.value = defaultWaitTime.toString();
        timeInput.addEventListener('change', function () {
            const newTime = parseInt(this.value, 10);
            if (!isNaN(newTime) && newTime > 0) {
                defaultWaitTime = newTime;
                const countdownDisplay = document.getElementById('countdownDisplay');
                if (countdownDisplay) {
                    const originalText = countdownDisplay.textContent;
                    countdownDisplay.textContent = '已保存';
                    countdownDisplay.classList.add('wl-flash');
                    setTimeout(() => {
                        if (countdownDisplay) {
                            countdownDisplay.textContent = originalText;
                            countdownDisplay.classList.remove('wl-flash');
                        }
                    }, 1000);
                }
            }
        });
        const timerControls = document.createElement('div');
        timerControls.className = 'wl-controls';
        const secondsLabel = document.createElement('span');
        secondsLabel.className = 'wl-unit';
        secondsLabel.textContent = '秒';
        const statusDisplay = document.createElement('span');
        statusDisplay.id = 'countdownDisplay';
        statusDisplay.className = 'wl-countdown';
        statusDisplay.textContent = '未开始';
        timerControls.append(timeInput, secondsLabel, statusDisplay);
        timerContainer.append(timeLabel, timerControls);
        content.appendChild(timerContainer);

        const loopStatus = document.createElement('div');
        loopStatus.id = 'loopStatusIndicator';
        loopStatus.className = 'wl-loop-status lg-surface';
        loopStatus.textContent = '自动挂机中';
        loopStatus.style.display = 'none';
        content.appendChild(loopStatus);

        const statsPanel = document.createElement('div');
        statsPanel.id = 'wlStats';
        statsPanel.className = 'wl-stats';
        [['本次共刷', 'wlSessionValue'], ['本页已过', 'wlPageValue']].forEach(function (item) {
            const block = document.createElement('div');
            block.className = 'wl-stat-block';
            const label = document.createElement('div');
            label.className = 'wl-stat-label';
            label.textContent = item[0];
            const value = document.createElement('div');
            value.className = 'wl-stat-value';
            value.id = item[1];
            block.append(label, value);
            statsPanel.appendChild(block);
        });
        content.appendChild(statsPanel);

        mainPanel.appendChild(content);

        // 换章后本页计时重新起算
        const contentFrameEl = document.getElementById('contentFrame');
        if (contentFrameEl) {
            contentFrameEl.addEventListener('load', resetPageClock);
        }

        let isDragging = false;
        let currentX;
        let currentY;
        let initialX;
        let initialY;
        let xOffset = 0;
        let yOffset = 0;

        titleBar.addEventListener('mousedown', dragStart);
        document.addEventListener('mousemove', drag);
        document.addEventListener('mouseup', dragEnd);

        function dragStart(e) {
            initialX = e.clientX - xOffset;
            initialY = e.clientY - yOffset;

            if (e.target === titleBar || e.target === title) {
                isDragging = true;
                titleBar.style.cursor = 'grabbing';
            }
        }

        function drag(e) {
            if (isDragging) {
                e.preventDefault();
                currentX = e.clientX - initialX;
                currentY = e.clientY - initialY;

                xOffset = currentX;
                yOffset = currentY;

                setTranslate(currentX, currentY, mainPanel);
            }
        }

        function setTranslate(xPos, yPos, el) {
            el.style.transform = `translate3d(${xPos}px, ${yPos}px, 0)`;
        }

        function dragEnd() {
            initialX = currentX;
            initialY = currentY;
            isDragging = false;
            titleBar.style.cursor = 'grab';
        }

        return mainPanel;
    }

    async function executeWaitTimer(callback) {
        const timeInput = document.getElementById('waitTimeInput');
        const countdownDisplay = document.getElementById('countdownDisplay');


        let waitTime = parseInt(timeInput?.value || defaultWaitTime);
        if (isNaN(waitTime) || waitTime < 1) {
            waitTime = defaultWaitTime;
            if (timeInput) timeInput.value = defaultWaitTime.toString();
        } else {

            defaultWaitTime = waitTime;
        }


        if (waitTime <= 0) {
            if (typeof callback === 'function') callback();
            return;
        }


        if (countdownDisplay) {
            countdownDisplay.textContent = waitTime + ' 秒';
            countdownDisplay.style.color = 'var(--lg-fg)';
            countdownDisplay.style.display = 'block';
        }


        if (waitTimerInterval) {
            clearInterval(waitTimerInterval);
        }


        waitTimerActive = true;
        let remainingTime = waitTime;

        return new Promise(resolve => {
            waitTimerInterval = setInterval(() => {
                remainingTime--;

                if (countdownDisplay) {
                    countdownDisplay.textContent = remainingTime + ' 秒';


                    if (remainingTime <= 10 && remainingTime > 0) {
                        countdownDisplay.style.color = 'var(--lg-muted)';
                        countdownDisplay.style.transform = 'scale(1.05)';
                    } else {
                        countdownDisplay.style.transform = 'scale(1)';
                    }
                }


                if (remainingTime <= 0) {
                    clearInterval(waitTimerInterval);
                    waitTimerInterval = null;
                    waitTimerActive = false;

                    if (countdownDisplay) {
                        countdownDisplay.textContent = '完成!';
                        countdownDisplay.style.color = 'var(--lg-fg)';
                        countdownDisplay.classList.add('status-update');


                        setTimeout(() => {
                            if (countdownDisplay) {
                                countdownDisplay.textContent = '未开始';
                                countdownDisplay.style.color = 'var(--lg-muted)';
                                countdownDisplay.classList.remove('status-update');
                            }
                        }, 3000);
                    }


                    if (typeof callback === 'function') callback();
                    resolve();
                }
            }, 1000);
        });
    }

    function cancelWaitTimer() {
        if (waitTimerInterval) {
            clearInterval(waitTimerInterval);
            waitTimerInterval = null;
        }

        waitTimerActive = false;

        const countdownDisplay = document.getElementById('countdownDisplay');
        if (countdownDisplay) {
            countdownDisplay.textContent = '已取消';
            countdownDisplay.style.color = 'var(--lg-muted)';
            countdownDisplay.classList.add('status-update');


            setTimeout(() => {
                if (countdownDisplay) {
                    countdownDisplay.textContent = '未开始';
                    countdownDisplay.style.color = 'var(--lg-muted)';
                    countdownDisplay.classList.remove('status-update');
                }
            }, 3000);
        }
    }

    function addButton() {

        if (window !== window.top) {
            console.log('当前在iframe中，不添加按钮');
            return;
        }


        removeExistingButtons();



        const uiPanel = createIntegratedUI();
        document.body.appendChild(uiPanel);


        updateButtonsState();
    }

    function updateButtonsState() {
        const loopButton = document.getElementById('autoLoopButton');
        if (!loopButton) return;
        if (isAutoLoopActive) {
            loopButton.textContent = '停止自动挂机';
            loopButton.className = 'wl-btn wl-btn-primary lg-glass';
        } else {
            loopButton.textContent = '开始自动挂机';
            loopButton.className = 'wl-btn wl-btn-secondary lg-glass';
        }
        showLoopStatus(isAutoLoopActive);
    }

    function showLoopStatus(isActive) {
        const statusIndicator = document.getElementById('loopStatusIndicator');
        if (!statusIndicator) return;
        statusIndicator.style.display = isActive ? 'flex' : 'none';
    }

    /* ---------- 计时读数 ---------- */
    let statsTimer = null;
    let sessionStartAt = 0;
    let pageStartAt = Date.now() - (window.performance && typeof performance.now === 'function'
        ? Math.floor(performance.now()) : 0);
    const statRefs = { session: null, page: null };

    function padNum(value, len) {
        let text = String(value);
        while (text.length < len) text = '0' + text;
        return text;
    }

    function buildStatValue(el, units) {
        if (!el) return null;
        el.textContent = '';
        const refs = [];
        units.forEach(function (unit) {
            const num = document.createElement('span');
            num.className = 'wl-stat-num';
            num.textContent = unit === '秒' ? '00.00' : '00';
            const suffix = document.createElement('span');
            suffix.className = 'wl-stat-unit';
            suffix.textContent = unit;
            el.append(num, suffix);
            refs.push(num);
        });
        return refs;
    }

    function paintStats() {
        const now = Date.now();
        if (statRefs.session && sessionStartAt) {
            const total = Math.max(0, now - sessionStartAt) / 1000;
            statRefs.session[0].textContent = padNum(Math.floor(total / 3600), 2);
            statRefs.session[1].textContent = padNum(Math.floor((total % 3600) / 60), 2);
            statRefs.session[2].textContent = padNum((total % 60).toFixed(2), 5);
        }
        if (statRefs.page) {
            statRefs.page[0].textContent = padNum((Math.max(0, now - pageStartAt) / 1000).toFixed(2), 5);
        }
    }

    function startStats() {
        sessionStartAt = Date.now();
        statRefs.session = buildStatValue(document.getElementById('wlSessionValue'), ['小时', '分钟', '秒']);
        statRefs.page = buildStatValue(document.getElementById('wlPageValue'), ['秒']);
        paintStats();
        const panel = document.getElementById('wlStats');
        if (panel) panel.style.display = 'flex';
        if (statsTimer) clearInterval(statsTimer);
        statsTimer = setInterval(paintStats, 100);
    }

    function stopStats() {
        if (statsTimer) {
            clearInterval(statsTimer);
            statsTimer = null;
        }
        paintStats();
    }

    function resetPageClock() {
        pageStartAt = Date.now();
    }

    async function toggleAutoLoop() {
        if (!isAutoLoopActive) {

            isAutoLoopActive = true;


            updateButtonsState();


            showLoopStatus(true);


            startStats();


            await runAutoAnswerProcess(true);
        } else {

            stopAutoLoop();
        }
    }

    function stopAutoLoop() {
        console.log('停止自动挂机');
        isAutoLoopActive = false;


        stopStats();


        if (autoLoopTimeout) {
            clearTimeout(autoLoopTimeout);
            autoLoopTimeout = null;
        }


        cancelWaitTimer();


        updateButtonsState();


        showLoopStatus(false);
    }

    async function runAutoAnswerProcess(isLoop) {
        if (!isLoop && isAutoLoopActive) {
            console.log('自动挂机已激活，单次执行被忽略');
            return;
        }

        try {
            const answerButton = document.getElementById('autoAnswerButton');

            if (isLoop) {
                if (answerButton) {
                    answerButton.textContent = '等待中...';
                    answerButton.style.backgroundColor = '';
                }

                await executeWaitTimer(() => {
                    if (answerButton) {
                        answerButton.textContent = '开始答题...';
                    }
                });

                if (!isAutoLoopActive) return;
            }

            if (answerButton) {
                answerButton.textContent = '检测环境...';
                answerButton.style.backgroundColor = '';
            }

            const iframeFunctions = await ensureCorrectContext();


            const selectAnswersFn = iframeFunctions ? iframeFunctions.autoSelectCorrectAnswers : autoSelectCorrectAnswers;
            const fillAnswersFn = iframeFunctions ? iframeFunctions.autoFillAnswers : autoFillAnswers;
            const selectDropdownsFn = iframeFunctions ? iframeFunctions.autoSelectDropdownAnswers : autoSelectDropdownAnswers;
            const matchLinesFn = iframeFunctions ? iframeFunctions.autoMatchLines : autoMatchLines;
            const submitAnswersFn = iframeFunctions ? iframeFunctions.submitAnswers : submitAnswers;
            const handlePickerQuestionsFn = iframeFunctions ? iframeFunctions.handlePickerQuestions : handlePickerQuestions;

            let hasQuestions = false;

            let doc = document;
            const contentFrame = document.getElementById('contentFrame');
            if (contentFrame && contentFrame.contentDocument) {
                doc = contentFrame.contentDocument;
            }

            const questionSelectors = [
                'et-choice[et-index]',
                'et-tof[et-index]',
                'div[data-controltype="choice"]',
                'div.white_frame_normal_choice',
                'div[data-score]',
                'ul[data-itemtype="options"]',

                'span[autocapitalize="none"]',
                'textarea.blank',
                'span.key',
                'div.key',
                'input[data-itemtype="input"]',
                'textarea[data-itemtype="input"]',
                'textarea[data-itemtype="textarea"]',

                'select[ng-model]',

                'et-matching[et-index]',
                'span.blank[ng-attr-tabindex]',
            ];

            const checkForQuestions = (document) => {
                for (const selector of questionSelectors) {
                    const elements = document.querySelectorAll(selector);
                    if (elements.length > 0) {
                        console.log(`找到题目类型 ${selector}:`, elements.length);
                        return true;
                    }
                }
                return false;
            };

            hasQuestions = checkForQuestions(doc);

            if (!hasQuestions) {
                const iframes = document.getElementsByTagName('iframe');
                for (const iframe of iframes) {
                    try {
                        if (iframe.contentDocument) {
                            hasQuestions = checkForQuestions(iframe.contentDocument);
                            if (hasQuestions) {
                                doc = iframe.contentDocument;
                                break;
                            }
                        }
                    } catch (e) {
                        console.log('检查iframe失败:', e);
                    }
                }
            }

            if (answerButton) {
                answerButton.textContent = '检测题目...';
            }

            const hasChoiceQuestions = (
                doc.querySelectorAll('et-choice[et-index], et-tof[et-index], div[data-controltype="choice"], div.white_frame_normal_choice, div[data-score], ul[data-itemtype="options"]').length > 0
            ) || (
                    window.frames['contentFrame']?.document.querySelectorAll('et-choice[et-index], et-tof[et-index], div[data-controltype="choice"], div.white_frame_normal_choice, div[data-score], ul[data-itemtype="options"]').length > 0
                );

            if (hasChoiceQuestions) {
                hasQuestions = true;
                await selectAnswersFn();
                console.log('选择题和判断题处理完成');
                await sleep(1000);
            }

            if (answerButton) {
                answerButton.textContent = '检测填空题...';
            }
            const hasBlankQuestions = (doc.querySelectorAll('span[autocapitalize="none"], textarea.blank, span.key, div.key, input[data-solution], textarea[data-solution]').length > 0) ||
                (window.frames['contentFrame']?.document.querySelectorAll('span[autocapitalize="none"], textarea.blank, span.key, div.key, input[data-solution], textarea[data-solution]').length > 0);
            if (hasBlankQuestions) {
                hasQuestions = true;
                await fillAnswersFn();
                console.log('填空题处理完成');
                await sleep(1000);
            }

            if (answerButton) {
                answerButton.textContent = '检测下拉框...';
            }
            const hasDropdowns = (doc.querySelectorAll('select[ng-model]').length > 0) ||
                (window.frames['contentFrame']?.document.querySelectorAll('select[ng-model]').length > 0);
            if (hasDropdowns) {
                hasQuestions = true;
                await selectDropdownsFn();
                console.log('下拉框处理完成');
                await sleep(1000);
            }

            if (answerButton) {
                answerButton.textContent = '检测连线题...';
            }
            const hasMatchingQuestions = (doc.querySelectorAll('et-matching[et-index]').length > 0) ||
                (window.frames['contentFrame']?.document.querySelectorAll('et-matching[et-index]').length > 0);
            if (hasMatchingQuestions) {
                hasQuestions = true;
                await matchLinesFn();
                console.log('连线题处理完成');
                await sleep(1000);
            }

            if (answerButton) {
                answerButton.textContent = '检测单元测试...';
            }
            const hasUnitTest = (doc.querySelectorAll('span.unittestresult').length > 0) ||
                (window.frames['contentFrame']?.document.querySelectorAll('span.unittestresult').length > 0);
            if (hasUnitTest) {
                hasQuestions = true;
                await handleUnitTestAnswers();
                console.log('单元测试题处理完成');
                await sleep(1000);
            }

            const hasTabExercise = (doc.querySelectorAll('li[ng-click*="tab.go"]').length > 0) ||
                (window.frames['contentFrame']?.document.querySelectorAll('li[ng-click*="tab.go"]').length > 0);

            if (hasTabExercise) {
                hasQuestions = true;
                if (answerButton) {
                    answerButton.textContent = '处理标签页练习...';
                }
                await handleTabExercises();
                console.log('标签页练习处理完成');
                await sleep(1000);
            }


            if (answerButton) {
                answerButton.textContent = '检测选择框题目...';
            }
            const hasPickerQuestions = (doc.querySelectorAll('span.blank[ng-attr-tabindex]').length > 0) ||
                (window.frames['contentFrame']?.document.querySelectorAll('span.blank[ng-attr-tabindex]').length > 0);
            if (hasPickerQuestions) {
                hasQuestions = true;
                await handlePickerQuestions();
                console.log('选择框题目处理完成');
                await sleep(1000);
            }

            if (!hasQuestions) {
                console.log('未找到需要处理的题目，准备跳转到下一章节...');
                if (answerButton) {
                    answerButton.textContent = window.autoNextEnabled ? '跳转中...' : '已完成';
                    answerButton.style.backgroundColor = '';
                }
                if (window.autoNextEnabled) {
                    await autoNextSection();
                }
            } else {

                await sleep(2000);

                if (answerButton) {
                    answerButton.textContent = window.autoSubmitEnabled ? '提交中...' : '已完成';
                }

                let submitResult = false;
                if (window.autoSubmitEnabled) {
                    submitResult = await submitAnswersFn();
                } else {
                    console.log('自动提交已禁用，跳过提交');
                }

                if (!submitResult) {
                    if (answerButton) {
                        answerButton.textContent = window.autoNextEnabled ? '跳转中...' : '已完成';
                        answerButton.style.backgroundColor = '';
                    }
                    if (window.autoNextEnabled) {
                        await autoNextSection();
                    }
                }
            }

            if (isLoop && isAutoLoopActive) {
                if (answerButton) {
                    answerButton.textContent = '准备下一轮...';
                    answerButton.style.backgroundColor = '';
                }

                console.log('等待页面加载，准备下一轮答题...');
                autoLoopTimeout = setTimeout(async () => {
                    console.log('开始下一轮答题');
                    if (isAutoLoopActive) {
                        await runAutoAnswerProcess(true);
                    }
                }, 3000);
            } else {
                if (answerButton) {
                    answerButton.textContent = '已完成';
                    answerButton.style.backgroundColor = '';

                    setTimeout(() => {
                        if (answerButton && !isAutoLoopActive) {
                            answerButton.textContent = '一键全自动';
                            answerButton.style.backgroundColor = '';
                        }
                    }, 3000);
                }
            }
        } catch (error) {
            console.error('自动化流程出错:', error);

            const answerButton = document.getElementById('autoAnswerButton');
            if (answerButton) {
                answerButton.textContent = '出错了!';
                answerButton.style.backgroundColor = '';
            }

            if (isLoop && isAutoLoopActive) {
                console.log('自动挂机出错，10秒后重试...');
                autoLoopTimeout = setTimeout(async () => {
                    console.log('重新开始挂机');
                    if (isAutoLoopActive) {
                        await runAutoAnswerProcess(true);
                    }
                }, 10000);
            } else {
                setTimeout(() => {
                    if (answerButton && !isAutoLoopActive) {
                        answerButton.textContent = '一键全自动';
                        answerButton.style.backgroundColor = '';
                    }
                }, 5000);
            }
        }
    }

    function removeExistingButtons() {

        const welearnPanel = document.getElementById('welearnHelperPanel');
        if (welearnPanel && welearnPanel.parentNode) {
            welearnPanel.parentNode.removeChild(welearnPanel);
        }


        const oldElements = [
            document.getElementById('autoAnswerButton'),
            document.getElementById('autoLoopButton'),
            document.getElementById('autoAnswerButtonContainer'),
            document.getElementById('autoAnswerInfoText'),
            document.getElementById('loopStatusIndicator'),
            document.getElementById('waitTimerContainer')
        ];

        oldElements.forEach(element => {
            if (element && element.parentNode) {
                element.parentNode.removeChild(element);
            }
        });


        const allFixedElements = document.querySelectorAll('*[style*="position: fixed"], *[style*="position:fixed"]');
        for (const element of allFixedElements) {

            const computedStyle = window.getComputedStyle(element);
            const top = parseInt(computedStyle.top);
            const left = parseInt(computedStyle.left);


            if (top <= 50 && left <= 300 && !element.closest('#welearnHelperPanel') &&
                (element.tagName === 'BUTTON' ||
                    element.tagName === 'DIV' ||
                    element.id.includes('auto') ||
                    element.id.includes('button') ||
                    (element.textContent && (
                        element.textContent.includes('一键') ||
                        element.textContent.includes('全自动') ||
                        element.textContent.includes('自动') ||
                        element.textContent.includes('挂机') ||
                        element.textContent.includes('答题') ||
                        element.textContent.includes('提交')
                    ))
                )) {
                console.log('强制移除外部元素:', element.tagName, element.id || element.className, element.textContent?.substring(0, 20));
                if (element.parentNode) {
                    element.parentNode.removeChild(element);
                }
            }
        }


        const loopStyle = document.getElementById('loopStatusStyle');
        if (loopStyle && loopStyle.parentNode) {
            loopStyle.parentNode.removeChild(loopStyle);
        }


        cancelWaitTimer();

        console.log('移除已存在的UI元素');
    }

    function clearExternalButtons() {

        const allButtons = document.querySelectorAll('button');
        allButtons.forEach(button => {

            if (button.closest('#welearnHelperPanel')) {
                return;
            }


            if (button.textContent && (
                button.textContent.includes('一键') ||
                button.textContent.includes('全自动') ||
                button.textContent.includes('自动') ||
                button.textContent.includes('挂机') ||
                button.textContent === '一键全自动' ||
                button.textContent === '开始自动挂机' ||
                button.textContent === '停止自动挂机'
            )) {
                console.log('强制移除外部按钮:', button.textContent);
                if (button.parentNode) {
                    button.parentNode.removeChild(button);
                }
            }
        });


        const containers = document.querySelectorAll('div[style*="position: fixed"], div[style*="position:fixed"]');
        containers.forEach(container => {

            if (container.id === 'welearnHelperPanel' || container.closest('#welearnHelperPanel')) {
                return;
            }


            const style = window.getComputedStyle(container);
            const top = parseInt(style.top);
            const left = parseInt(style.left);


            if (top <= 50 && left <= 50) {

                const innerButtons = container.querySelectorAll('button');
                if (innerButtons.length > 0) {
                    console.log('移除外部按钮容器:', container.id || container.className);
                    if (container.parentNode) {
                        container.parentNode.removeChild(container);
                    }
                }
            }
        });


        const buttonContainer = document.getElementById('autoAnswerButtonContainer');
        if (buttonContainer) {
            console.log('移除autoAnswerButtonContainer');
            buttonContainer.parentNode.removeChild(buttonContainer);
        }
    }

    window.addEventListener('beforeunload', () => {
        stopAutoLoop();
    });

    let observer;

    function setupObserver() {

        if (observer) {
            observer.disconnect();
        }


        observer = new MutationObserver((mutations) => {

            clearExternalButtons();


            const hasPanel = document.getElementById('welearnHelperPanel');
            const hasButton = document.getElementById('autoAnswerButton');


            if ((!hasPanel || !hasButton) && window === window.top) {
                console.log('DOM变化检测到面板或按钮不存在，添加面板');

                removeExistingButtons();

                addButton();
            }


            setTimeout(clearExternalButtons, 100);
        });


        if (window === window.top) {
            observer.observe(document.body, {
                childList: true,
                subtree: true
            });


            clearExternalButtons();
        }
    }

    function setupPageListeners() {

        window.removeEventListener('load', handlePageLoad);


        window.addEventListener('load', handlePageLoad);


        if (window === window.top) {

            let lastUrl = window.location.href;
            const checkURLChange = () => {
                if (lastUrl !== window.location.href) {
                    console.log('URL已变化，重新添加按钮');
                    lastUrl = window.location.href;


                    setTimeout(() => {
                        removeExistingButtons();
                        addButton();
                    }, 1000);
                }
            };


            setInterval(checkURLChange, 1000);
        }
    }

    function handlePageLoad() {
        console.log('页面加载完成，检查按钮');

        if (window === window.top) {
            removeExistingButtons();
            addButton();
        }
    }

    function initialize() {
        if (window.weLearnHelperInitialized) {
            console.log('助手已初始化，跳过');
            return;
        }

        window.weLearnHelperInitialized = true;
        window.isTransitioning = false;
        console.log('初始化WeLearn助手');


        if (window === window.top) {
            let lastTransitionTime = 0;
            const TRANSITION_COOLDOWN = 5000;

            window.addEventListener('message', function (event) {
                if (event.data && event.data.action === 'nextSection') {
                    const currentTime = Date.now();
                    if (currentTime - lastTransitionTime < TRANSITION_COOLDOWN) {
                        console.log('跳转冷却中，忽略重复请求');
                        return;
                    }


                    if (!window.autoNextEnabled) {
                        console.log('自动跳转已禁用，忽略跳转请求');
                        return;
                    }

                    console.log('收到iframe的跳转请求');
                    lastTransitionTime = currentTime;

                    try {
                        if (typeof NextSCO === 'function' && !window.isTransitioning) {
                            window.isTransitioning = true;
                            NextSCO();
                            resetPageClock();
                            console.log('成功执行NextSCO');
                            setTimeout(() => {
                                window.isTransitioning = false;
                            }, 5000);
                        }
                    } catch (e) {
                        console.error('执行NextSCO失败:', e);
                        window.isTransitioning = false;
                    }
                }
            });
        }

        if (window === window.top) {
            removeExistingButtons();
            addButton();
            setupObserver();
            setupPageListeners();
        }
    }

    initialize();

    async function simulateHTML5DragDrop(sourceElement, targetElement) {
        if (!sourceElement || !targetElement) return;

        console.log('使用HTML5拖放API模拟拖拽');

        try {

            const dragStartEvent = new DragEvent('dragstart', {
                bubbles: true,
                cancelable: true,
                dataTransfer: new DataTransfer()
            });


            dragStartEvent.dataTransfer.setData('text/plain', 'dragged');


            sourceElement.dispatchEvent(dragStartEvent);
            await new Promise(resolve => setTimeout(resolve, 200));


            const dragOverEvent = new DragEvent('dragover', {
                bubbles: true,
                cancelable: true,
                dataTransfer: dragStartEvent.dataTransfer
            });
            targetElement.dispatchEvent(dragOverEvent);
            await new Promise(resolve => setTimeout(resolve, 200));


            const dropEvent = new DragEvent('drop', {
                bubbles: true,
                cancelable: true,
                dataTransfer: dragStartEvent.dataTransfer
            });
            targetElement.dispatchEvent(dropEvent);


            const dragEndEvent = new DragEvent('dragend', {
                bubbles: true,
                cancelable: true,
                dataTransfer: dragStartEvent.dataTransfer
            });
            sourceElement.dispatchEvent(dragEndEvent);

            console.log('HTML5拖放事件序列完成');
        } catch (e) {
            console.error('HTML5拖放模拟失败:', e);
        }
    }

    async function simulateMouseDrag(sourceElement, targetElement, coords) {
        if (!sourceElement || !targetElement) return;

        console.log('使用增强的鼠标事件模拟拖拽');

        const { fromX, fromY, toX, toY } = coords;


        const dragVisual = document.createElement('div');
        dragVisual.style.cssText = `
      position: fixed;
      pointer-events: none;
      z-index: 10000;
      transition: all 0.15s cubic-bezier(0.4, 0, 0.2, 1);
      opacity: 0;
      background: rgba(255, 255, 255, 0.95);
      border: 2px solid #111111;
      border-radius: 6px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2),
                  0 8px 24px rgba(0, 0, 0, 0.15);
      padding: 8px;
      transform-origin: center center;
      backdrop-filter: blur(4px);
      will-change: transform, opacity;
    `;


        if (sourceElement.tagName.toLowerCase() === 'circle') {
            dragVisual.style.width = '24px';
            dragVisual.style.height = '24px';
            dragVisual.style.borderRadius = '50%';
            dragVisual.style.background = '#111111';
            dragVisual.style.border = '2px solid rgba(255, 255, 255, 0.8)';
            dragVisual.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.3), inset 0 1px 2px rgba(255, 255, 255, 0.8)';
        } else {
            dragVisual.innerHTML = sourceElement.innerHTML;
            dragVisual.style.width = sourceElement.offsetWidth + 'px';
            dragVisual.style.height = sourceElement.offsetHeight + 'px';

            dragVisual.style.background = '#ffffff';
        }

        document.body.appendChild(dragVisual);

        try {

            requestAnimationFrame(() => {
                dragVisual.style.opacity = '1';
                dragVisual.style.transform = 'scale(1.05) translateY(-2px)';
            });


            const mouseDownEvent = new MouseEvent('mousedown', {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX: fromX,
                clientY: fromY,
                button: 0
            });
            sourceElement.dispatchEvent(mouseDownEvent);


            dragVisual.style.left = `${fromX}px`;
            dragVisual.style.top = `${fromY}px`;


            const dx = toX - fromX;
            const dy = toY - fromY;
            const distance = Math.sqrt(dx * dx + dy * dy);
            const curvatureHeight = -Math.min(distance * 0.3, 100);

            const controlX = (fromX + toX) / 2;
            const controlY = Math.min(fromY, toY) + curvatureHeight;


            const steps = 30;
            const stepDuration = 12;

            for (let i = 1; i <= steps; i++) {
                const progress = i / steps;
                const ease = easeInOutCubic(progress);


                const t = ease;
                const moveX = Math.pow(1 - t, 2) * fromX + 2 * (1 - t) * t * controlX + Math.pow(t, 2) * toX;
                const moveY = Math.pow(1 - t, 2) * fromY + 2 * (1 - t) * t * controlY + Math.pow(t, 2) * toY;


                const rotation = Math.sin(progress * Math.PI) * 2;


                const scale = 1.05 - Math.abs(progress - 0.5) * 0.1;


                dragVisual.style.transform = `
          translate3d(${moveX - dragVisual.offsetWidth / 2}px,
                     ${moveY - dragVisual.offsetHeight / 2}px,
                     0)
          scale(${scale})
          rotate(${rotation}deg)
        `;


                const shadowBlur = 12 - Math.abs(progress - 0.5) * 8;
                const shadowOpacity = 0.2 + Math.abs(progress - 0.5) * 0.1;
                dragVisual.style.boxShadow = `
          0 ${shadowBlur}px ${shadowBlur * 2}px rgba(0, 0, 0, ${shadowOpacity}),
          0 ${shadowBlur / 2}px ${shadowBlur}px rgba(0, 0, 0, 0.18)
        `;


                const mouseMoveEvent = new MouseEvent('mousemove', {
                    bubbles: true,
                    cancelable: true,
                    view: window,
                    clientX: moveX,
                    clientY: moveY,
                    button: 0
                });
                document.elementFromPoint(moveX, moveY)?.dispatchEvent(mouseMoveEvent);

                await new Promise(resolve => setTimeout(resolve, stepDuration));
            }


            const mouseUpEvent = new MouseEvent('mouseup', {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX: toX,
                clientY: toY,
                button: 0
            });


            dragVisual.style.transition = 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)';
            dragVisual.style.transform = 'scale(0.8) translateY(10px)';
            dragVisual.style.opacity = '0';

            targetElement.dispatchEvent(mouseUpEvent);


            await new Promise(resolve => setTimeout(resolve, 200));
            document.body.removeChild(dragVisual);


            targetElement.style.transition = 'transform 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275)';
            targetElement.style.transform = 'scale(1.1)';
            await new Promise(resolve => setTimeout(resolve, 100));
            targetElement.style.transform = '';

            console.log('增强的鼠标拖拽事件序列完成');
        } catch (e) {
            console.error('增强的鼠标拖拽模拟失败:', e);

            if (document.body.contains(dragVisual)) {
                document.body.removeChild(dragVisual);
            }
        }
    }


    function easeInOutCubic(t) {
        return t < 0.5
            ? 4 * t * t * t
            : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }


    function bezierPoint(t, p0, p1, p2) {
        const oneMinusT = 1 - t;
        return Math.pow(oneMinusT, 2) * p0 + 2 * oneMinusT * t * p1 + Math.pow(t, 2) * p2;
    }


    async function simulateDragDrop(sourceElement, targetElement, coords) {
        if (!sourceElement || !targetElement) return;

        console.log('使用增强的组合事件模拟拖拽');

        const { fromX, fromY, toX, toY } = coords;

        try {

            sourceElement.style.transition = 'transform 0.2s ease-out';
            sourceElement.style.transform = 'scale(1.05)';

            sourceElement.dispatchEvent(new MouseEvent('mousedown', {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX: fromX,
                clientY: fromY
            }));

            await new Promise(resolve => setTimeout(resolve, 100));

            const dragStartEvent = new Event('dragstart', { bubbles: true, cancelable: true });
            sourceElement.dispatchEvent(dragStartEvent);


            const steps = 20;
            const controlX = (fromX + toX) / 2;
            const controlY = Math.min(fromY, toY) - 40;

            for (let i = 1; i <= steps; i++) {
                const t = i / steps;
                const moveX = bezierPoint(t, fromX, controlX, toX);
                const moveY = bezierPoint(t, fromY, controlY, toY);

                document.dispatchEvent(new MouseEvent('mousemove', {
                    bubbles: true,
                    cancelable: true,
                    view: window,
                    clientX: moveX,
                    clientY: moveY
                }));

                await new Promise(resolve => setTimeout(resolve, 15));
            }


            targetElement.style.transition = 'transform 0.2s ease-out';
            targetElement.style.transform = 'scale(1.1)';

            targetElement.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
            await new Promise(resolve => setTimeout(resolve, 100));

            targetElement.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
            sourceElement.dispatchEvent(new Event('dragend', { bubbles: true, cancelable: true }));

            targetElement.dispatchEvent(new MouseEvent('mouseup', {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX: toX,
                clientY: toY
            }));


            sourceElement.style.transform = '';
            targetElement.style.transform = '';

            console.log('增强的组合拖拽事件序列完成');
        } catch (e) {
            console.error('增强的组合拖拽模拟失败:', e);

            sourceElement.style.transform = '';
            targetElement.style.transform = '';
        }
    }

    async function handleTabNavigation(retryCount = 3) {
        for (let attempt = 1; attempt <= retryCount; attempt++) {
            try {

                let doc = document;
                if (window !== window.top) {
                    doc = document;
                } else {
                    const contentFrame = document.getElementById('contentFrame');
                    if (contentFrame && contentFrame.contentDocument) {
                        doc = contentFrame.contentDocument;
                    }
                }


                if (attempt > 1) {
                    console.log(`第${attempt}次尝试查找标签页...`);
                    await sleep(1000 * attempt);
                }


                const headerTabSelectors = [
                    'ul.headerTab.center',
                    'ul[header][class*="headerTab"][class*="center"]',
                    'ul[class*="headerTab"][class*="center"]',
                    'et-tab ul[header]'
                ];

                let headerTab = null;
                for (const selector of headerTabSelectors) {
                    headerTab = doc.querySelector(selector);
                    if (headerTab) {
                        console.log(`找到headerTab，使用选择器: ${selector}`);
                        break;
                    }
                }

                if (!headerTab) {
                    console.log('未找到headerTab center标签');
                    return false;
                }


                const tabSelectors = [
                    'li[ng-click*="tab.go"]',
                    'li[count]',
                    'li[ng-class*="tab.active"]'
                ];

                let tabElements = [];
                for (const selector of tabSelectors) {
                    const elements = headerTab.querySelectorAll(selector);
                    if (elements.length > 0) {
                        tabElements = Array.from(elements);
                        console.log(`找到标签页元素，使用选择器: ${selector}`);
                        break;
                    }
                }

                if (tabElements.length === 0) {
                    console.log('未找到标签页元素');
                    return false;
                }


                const tabInfo = tabElements.map(tab => {
                    const info = {
                        element: tab,
                        goNumber: -1,
                        activeNumber: -1,
                        count: -1
                    };


                    const ngClickAttr = tab.getAttribute('ng-click');
                    if (ngClickAttr) {
                        const goMatch = ngClickAttr.match(/tab\.go\((\d+)\)/);
                        if (goMatch) {
                            info.goNumber = parseInt(goMatch[1]);
                        }
                    }


                    const ngClassAttr = tab.getAttribute('ng-class');
                    if (ngClassAttr) {
                        const activeMatch = ngClassAttr.match(/tab\.active === (\d+)/);
                        if (activeMatch) {
                            info.activeNumber = parseInt(activeMatch[1]);
                        }
                    }


                    const countAttr = tab.getAttribute('count');
                    if (countAttr) {
                        info.count = parseInt(countAttr);
                    }

                    return info;
                });


                const lastTab = tabInfo.reduce((prev, current) => {

                    if (current.goNumber > prev.goNumber) return current;
                    if (current.goNumber < prev.goNumber) return prev;


                    if (current.activeNumber > prev.activeNumber) return current;
                    if (current.activeNumber < prev.activeNumber) return prev;


                    if (current.count > prev.count) return current;
                    return prev;
                });

                if (lastTab.element) {
                    console.log(`找到最后的标签页:`, {
                        goNumber: lastTab.goNumber,
                        activeNumber: lastTab.activeNumber,
                        count: lastTab.count
                    });


                    const isCurrentTab = lastTab.element.classList.contains('active');
                    if (!isCurrentTab) {
                        console.log('尝试点击最后的标签页');


                        const triggerClick = async () => {

                            if (typeof angular !== 'undefined') {
                                try {
                                    const scope = angular.element(lastTab.element).scope();
                                    if (scope && scope.tab && typeof scope.tab.go === 'function') {
                                        await new Promise(resolve => {
                                            scope.$apply(() => {
                                                scope.tab.go(lastTab.goNumber);
                                                resolve();
                                            });
                                        });
                                        return true;
                                    }
                                } catch (e) {
                                    console.log('Angular触发失败:', e);
                                }
                            }


                            try {
                                const events = [
                                    new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
                                    new MouseEvent('mouseup', { bubbles: true, cancelable: true }),
                                    new MouseEvent('click', { bubbles: true, cancelable: true }),
                                    new Event('focus', { bubbles: true, cancelable: true })
                                ];

                                for (const event of events) {
                                    lastTab.element.dispatchEvent(event);
                                    await sleep(100);
                                }
                                return true;
                            } catch (e) {
                                console.log('事件触发失败:', e);
                            }


                            try {
                                lastTab.element.click();
                                return true;
                            } catch (e) {
                                console.log('直接点击失败:', e);
                                return false;
                            }
                        };


                        const clickResult = await triggerClick();
                        if (clickResult) {
                            await sleep(1000);
                            return true;
                        }
                    } else {
                        console.log('已经在最后的标签页');
                        return true;
                    }
                }

                return false;
            } catch (error) {
                console.error(`第${attempt}次尝试出错:`, error);
                if (attempt < retryCount) {
                    continue;
                }
            }
        }

        console.error(`在${retryCount}次尝试后仍未能成功处理标签页`);
        return false;
    }

    async function handleTabExercises() {
        console.log('开始处理带标签页的练习题目');

        try {

            const headerTabResult = await handleTabNavigation();
            if (headerTabResult) {
                console.log('成功处理headerTab navigation');
                await sleep(1000);
            }


            const tabElements = document.querySelectorAll('li[ng-click*="tab.go"]');
            if (tabElements.length === 0) {
                console.log('未找到标签页元素');
                return false;
            }

            console.log(`找到${tabElements.length}个标签页`);


            for (let i = 0; i < tabElements.length; i++) {
                const tab = tabElements[i];
                console.log(`切换到第${i + 1}个标签页`);


                try {
                    tab.click();
                    await sleep(1000);


                    if (typeof angular !== 'undefined') {
                        const scope = angular.element(tab).scope();
                        if (scope) {
                            scope.$apply();
                        }
                    }


                    await sleep(2000);


                    await autoSelectCorrectAnswers();
                    await autoFillAnswers();
                    await autoSelectDropdownAnswers();
                    await autoMatchLines();
                    await handleUnitTestAnswers();


                    if (i === tabElements.length - 1) {
                        console.log('到达最后一个标签页,准备提交答案');
                        await sleep(1000);

                        if (window.autoSubmitEnabled) {
                            console.log('准备提交答案');
                            const submitResult = await submitAnswers();
                            if (submitResult && !window.autoNextEnabled) {
                                return true;
                            }
                        } else {
                            console.log('自动提交已禁用，跳过提交');
                        }
                    } else {
                        await sleep(1000);
                    }
                } catch (error) {
                    console.error(`处理第${i + 1}个标签页时出错:`, error);
                }
            }

            return true;
        } catch (error) {
            console.error('处理标签页练习题目时出错:', error);
            return false;
        }
    }

    async function handlePickerQuestions() {
        console.log('开始处理选择框题目');
        let answered = false;

        try {
            let doc = document;
            if (window !== window.top) {
                doc = document;
            } else {
                const contentFrame = document.getElementById('contentFrame');
                if (contentFrame && contentFrame.contentDocument) {
                    doc = contentFrame.contentDocument;
                }
            }


            const blankElements = Array.from(doc.querySelectorAll('span.blank[ng-attr-tabindex]'));
            const totalQuestions = blankElements.length;
            console.log('找到空白框数量:', totalQuestions);

            if (totalQuestions === 0) return false;


            const correctCount = Math.ceil((totalQuestions * window.defaultAccuracyRate) / 100);
            const wrongCount = totalQuestions - correctCount;
            console.log(`总题目: ${totalQuestions}, 正确数: ${correctCount}, 错误数: ${wrongCount}`);


            let allAnswers = [];
            if (wrongCount > 0) {
                for (const blank of blankElements) {
                    const keySpan = blank.closest('et-blank')?.querySelector('span[ng-if="blank.hasKey"]');
                    if (keySpan) {
                        allAnswers.push({
                            blank: blank,
                            answer: keySpan.textContent.trim()
                        });
                    }
                }


                if (allAnswers.length < 2) {
                    console.log('答案数量不足，无法实现错误率要求');
                    return false;
                }


                if (wrongCount >= 2) {

                    for (let i = allAnswers.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [allAnswers[i], allAnswers[j]] = [allAnswers[j], allAnswers[i]];
                    }


                    const swapCount = Math.min(wrongCount, Math.floor(allAnswers.length / 2));
                    for (let i = 0; i < swapCount * 2; i += 2) {
                        const temp = allAnswers[i].answer;
                        allAnswers[i].answer = allAnswers[i + 1].answer;
                        allAnswers[i + 1].answer = temp;
                    }
                }
            }


            for (let i = 0; i < blankElements.length; i++) {
                const blankElement = blankElements[i];
                try {

                    const existingPicker = doc.querySelector('div.optionsPicker.visible');
                    if (existingPicker) {
                        const closeButton = existingPicker.querySelector('a.close');
                        if (closeButton) {
                            closeButton.click();
                            await sleep(500);
                        }
                    }

                    console.log(`准备处理第${i + 1}个空白框`);

                    if (!isElementVisible(blankElement)) {
                        console.log('空白框不可见，跳过');
                        continue;
                    }


                    async function enhancedClick(element) {
                        try {
                            element.click();
                            await sleep(200);

                            const rect = element.getBoundingClientRect();
                            const centerX = rect.left + rect.width / 2;
                            const centerY = rect.top + rect.height / 2;

                            const eventTypes = ['mouseenter', 'mouseover', 'mousedown', 'mouseup', 'click'];
                            for (const eventType of eventTypes) {
                                const event = new Event(eventType, {
                                    bubbles: true,
                                    cancelable: true
                                });

                                Object.defineProperties(event, {
                                    clientX: { value: centerX },
                                    clientY: { value: centerY },
                                    screenX: { value: centerX },
                                    screenY: { value: centerY }
                                });

                                element.dispatchEvent(event);
                                await sleep(50);
                            }

                            ['focus', 'focusin'].forEach(eventType => {
                                const event = new Event(eventType, {
                                    bubbles: true,
                                    cancelable: true
                                });
                                element.dispatchEvent(event);
                            });
                            await sleep(100);

                            if (typeof angular !== 'undefined') {
                                const scope = angular.element(element).scope();
                                if (scope && scope.blank) {
                                    if (typeof scope.blank.click === 'function') {
                                        scope.blank.click();
                                    }
                                    if (typeof scope.blank.focus === 'function') {
                                        scope.blank.focus();
                                    }
                                    scope.$apply();
                                }
                            }

                            const parentWrapper = element.closest('span.wrapper');
                            if (parentWrapper) {
                                parentWrapper.click();
                                await sleep(100);
                            }

                            const etBlank = element.closest('et-blank');
                            if (etBlank) {
                                etBlank.click();
                                await sleep(100);
                            }

                        } catch (e) {
                            console.error('增强点击失败:', e);
                        }
                    }

                    await enhancedClick(blankElement);
                    await sleep(500);


                    let optionsPicker = null;
                    let optionsWrapper = null;
                    let attempts = 0;
                    const maxAttempts = 5;

                    while (!optionsWrapper && !optionsPicker && attempts < maxAttempts) {
                        optionsPicker = doc.querySelector('div.optionsPicker.visible');
                        optionsWrapper = doc.querySelector('div.optionsWrapper')
                        if (!optionsPicker && !optionsWrapper) {
                            console.log(`等待选择框出现，尝试 ${attempts + 1}/${maxAttempts}`);
                            attempts++;
                            if (attempts > 2) {
                                await enhancedClick(blankElement);
                            }
                            await sleep(500);
                        }
                    }

                    if (!optionsPicker && !optionsWrapper) {
                        console.log('选择框未出现，跳过当前空白框');
                        continue;
                    }


                    let targetAnswer;
                    if (wrongCount > 0 && allAnswers.length > 0) {

                        const answerObj = allAnswers.find(a => a.blank === blankElement);
                        if (answerObj) {
                            targetAnswer = answerObj.answer;
                            console.log('使用交换后的答案:', targetAnswer);
                        } else {

                            const keySpan = blankElement.closest('et-blank')?.querySelector('span[ng-if="blank.hasKey"]');
                            targetAnswer = keySpan ? keySpan.textContent.trim() : null;
                            console.log('使用原始答案:', targetAnswer);
                        }
                    } else {

                        const keySpan = blankElement.closest('et-blank')?.querySelector('span[ng-if="blank.hasKey"]');
                        targetAnswer = keySpan ? keySpan.textContent.trim() : null;
                        console.log('使用原始答案:', targetAnswer);
                    }

                    if (!targetAnswer) {
                        console.log('未找到答案，跳过当前空白框');
                        continue;
                    }


                    let optionsList = null;
                    let options = [];

                    try {

                        if (!doc) {
                            console.log('文档对象不存在，跳过当前空白框');
                            continue;
                        }


                        optionsPicker = doc.querySelector('div.optionsPicker.visible');
                        optionsWrapper = doc.querySelector('div.optionsWrapper');

                        console.log('选择框状态:', {
                            hasOptionsPicker: !!optionsPicker,
                            hasOptionsWrapper: !!optionsWrapper
                        });


                        if (optionsPicker && optionsPicker.querySelector) {
                            console.log('从optionsPicker中查找选项列表');
                            const pickerList = optionsPicker.querySelector('ul');
                            if (pickerList && pickerList.querySelectorAll) {
                                const pickerOptions = pickerList.querySelectorAll('li[ng-click*="options.toggle"]');
                                if (pickerOptions && pickerOptions.length > 0) {
                                    optionsList = pickerList;
                                    options = Array.from(pickerOptions);
                                    console.log('在optionsPicker中找到', options.length, '个选项');
                                }
                            }
                        }


                        if ((!optionsList || options.length === 0) && optionsWrapper && optionsWrapper.querySelector) {
                            console.log('从optionsWrapper中查找选项列表');
                            const wrapperList = optionsWrapper.querySelector('ul');
                            if (wrapperList && wrapperList.querySelectorAll) {
                                const wrapperOptions = wrapperList.querySelectorAll('li[ng-click*="options.toggle"]');
                                if (wrapperOptions && wrapperOptions.length > 0) {
                                    optionsList = wrapperList;
                                    options = Array.from(wrapperOptions);
                                    console.log('在optionsWrapper中找到', options.length, '个选项');
                                }
                            }
                        }


                        if (!optionsList || options.length === 0) {
                            console.log('尝试从整个文档中查找选项列表');
                            try {
                                const lists = doc.querySelectorAll('.optionsPicker.visible ul, .optionsWrapper ul');
                                if (lists && lists.length > 0) {
                                    for (const list of lists) {
                                        if (list && list.querySelectorAll) {
                                            const docOptions = list.querySelectorAll('li[ng-click*="options.toggle"]');
                                            if (docOptions && docOptions.length > 0) {
                                                optionsList = list;
                                                options = Array.from(docOptions);
                                                console.log('在文档中找到', options.length, '个选项');
                                                break;
                                            }
                                        }
                                    }
                                }
                            } catch (e) {
                                console.error('从文档查找选项时出错:', e);
                            }
                        }

                        if (!optionsList || options.length === 0) {
                            console.log('未找到有效的选项列表或选项为空，跳过当前空白框');
                            continue;
                        }

                        console.log(`最终找到 ${options.length} 个选项`);
                        let optionFound = false;

                        for (const option of options) {
                            if (!option || !option.getAttribute) continue;
                            try {
                                const ngClickAttr = option.getAttribute('ng-click');
                                const toggleMatch = ngClickAttr.match(/toggle\('([^']+)'\)/);

                                if (!toggleMatch) continue;

                                const optionValue = toggleMatch[1];
                                console.log('检查选项:', optionValue);

                                if (optionValue === targetAnswer) {
                                    console.log('找到匹配选项:', optionValue);

                                    option.click();
                                    await sleep(300);

                                    if (typeof angular !== 'undefined') {
                                        const scope = angular.element(option).scope();
                                        if (scope?.options?.toggle) {
                                            scope.options.toggle(optionValue);
                                            scope.$apply();
                                        }
                                    }

                                    optionFound = true;
                                    answered = true;
                                    await sleep(500);
                                    break;
                                }
                            } catch (e) {
                                console.error('处理选项时出错:', e);
                            }
                        }

                        if (!optionFound) {
                            console.log('未找到匹配选项');
                        }

                        if (optionsPicker) {
                            const closeButton = optionsPicker.querySelector('a.close');
                            if (closeButton) {
                                closeButton.click();
                                await sleep(800);
                            }
                        }

                    } catch (error) {
                        console.error('处理空白框时出错:', error);
                    }
                } catch (error) {
                    console.error('处理空白框时出错:', error);
                }
            }
        } catch (error) {
            console.error('处理选择框题目时出错:', error);
        }

        return answered;
    }


    async function _0x42fd(_0x456def) {
        if (!_0x456def) return;

        try {

            _0x456def.click();


            const _0x789abc = new Event('click', {
                bubbles: true,
                cancelable: true
            });
            _0x456def.dispatchEvent(_0x789abc);


            if (typeof angular !== 'undefined') {
                try {
                    const _0x123def = angular.element(_0x456def).scope();
                    if (_0x123def) {
                        if (_0x123def.blank) {
                            console.log(decodeURIComponent('%E6%89%BE%E5%88%B0blank%20scope:'), _0x123def.blank);
                            if (_0x123def.blank.tabIndex) {
                                console.log(decodeURIComponent('%E5%BD%93%E5%89%8DtabIndex:'), _0x123def.blank.tabIndex);
                            }
                        }
                        _0x123def.$apply();
                    }
                } catch (_0x234567) {
                    console.log(decodeURIComponent('%E8%A7%A6%E5%8F%91%E4%BA%8B%E4%BB%B6%E5%A4%B1%E8%B4%A5:'), _0x234567);
                }
            }


            ['mousedown', 'mouseup', 'focus'].forEach(_0x345678 => {
                try {
                    const _0x456789 = new Event(_0x345678, {
                        bubbles: true,
                        cancelable: true
                    });
                    _0x456def.dispatchEvent(_0x456789);
                } catch (_0x567890) {
                    console.log(decodeURIComponent('%E8%A7%A6%E5%8F%91') + _0x345678 + decodeURIComponent('%E4%BA%8B%E4%BB%B6%E5%A4%B1%E8%B4%A5:'), _0x567890);
                }
            });

        } catch (_0x678901) {
            console.log(decodeURIComponent('%E7%82%B9%E5%87%BB%E4%BA%8B%E4%BB%B6%E6%89%A7%E8%A1%8C%E5%A4%B1%E8%B4%A5:'), _0x678901);
            throw _0x678901;
        }
    }


    window.clickElement = _0x42fd;


})();
