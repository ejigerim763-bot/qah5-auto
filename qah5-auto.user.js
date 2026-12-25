// ==UserScript==
// @name         Bai · 智慧树问答(qah5) 自动回答
// @namespace    bai.qah5.auto
// @author       Mike
// @version      1.4.0
// @description  自动进入答题页 → 按题目关键词生成对应回答 → 每题只提交一次 → 累计 100 次自动停止
// @match        https://qah5.zhihuishu.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  if (window.__BAI_QAH5__) return;
  window.__BAI_QAH5__ = true;

  /* 题目详情默认用 window.open 开新标签页；改成当前标签页内跳转，脚本才能接着操作 */
  try {
    const nativeOpen = window.open;
    window.open = function (url) {
      try {
        if (url && /qah5\.zhihuishu\.com|#\/web\/|#\/appClient\//.test(String(url))) {
          location.href = String(url);
          return null;
        }
      } catch (e) {}
      return nativeOpen.apply(this, arguments);
    };
  } catch (e) {}

  /* ===================== 0. 基础工具 ===================== */
  const TAG = '[Bai]';
  const log = (...a) => console.log(TAG, ...a);
  const warn = (...a) => console.warn(TAG, ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const safeParse = (s, d = null) => { try { return JSON.parse(s); } catch (e) { return d; } };
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '').trim();
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const rand = ([a, b]) => a + Math.random() * (b - a);
  const sleepRand = ([a, b]) => sleep(rand([a, b]));

  const vis = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
  };

  function hash32(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  async function waitFor(fn, timeout = 8000, interval = 150) {
    const t0 = Date.now();
    for (;;) {
      let v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() - t0 > timeout) return null;
      await sleep(interval);
    }
  }

  /* ===================== 1. 配置与状态 ===================== */
  function readLS(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  const CFG = Object.assign({
    targetCount: 100,
    clickDelay: [900, 2200],     // 两个问题之间的停顿
    afterSubmit: [700, 1600],    // 提交后停顿
    editorTimeout: 9000,         // 等待答题输入框出现的时长
    submitTimeout: 9000,         // 等待提交结果的时长
    autoStart: true,             // 打开页面自动开始
    panel: true,                 // 右下角状态面板
    cardSelectors: [
      '.question-item', '.questionItem', '.qa-item', '.qaItem',
      '.question-list-item', '.question-list .item', '.list-item', '.listItem',
      '[class*="question-item"]', '[class*="questionItem"]',
      '[class*="question_list"] li', '[class*="questionList"] li'
    ]
  }, safeParse(readLS('bai_qah5_cfg'), {}) || {});

  const SKEY = 'bai_qah5_state_v3';
  const state = Object.assign(
    { answered: {}, skipped: {}, count: 0, running: false, stopped: false, stopReason: '' },
    safeParse(readLS(SKEY), {}) || {}
  );
  const persist = () => { try { localStorage.setItem(SKEY, JSON.stringify(state)); } catch (e) {} };

  let hint = '';
  let userStopped = false;

  /* ===================== 2. 回答生成器（按题目关键词组织答案） ===================== */
  const TOPICS = [
    {
      k: ['呼吸', '岔气'],
      pts: [
        '运动时呼吸要有节奏：低强度可鼻吸口呼，强度升高后可口鼻同时呼吸，保证供氧。',
        '耐力运动常用“两步一吸、两步一呼”或“三步一吸、三步一呼”，随速度调整，不要忽快忽慢。',
        '力量训练时发力呼气、还原吸气，避免憋气，防止血压骤然升高。',
        '呼吸要深长均匀，尽量用腹式呼吸；出现岔气时放慢速度、加深呼吸，并用手按压疼痛部位。'
      ],
      tail: '把呼吸节奏跑顺了，能减少岔气和供氧不足，运动状态也会更稳定。'
    },
    {
      k: ['热身', '准备活动'],
      pts: [
        '运动前先做5到10分钟低强度有氧，如快走、慢跑，让心率和肌肉温度逐渐升高。',
        '再做动态拉伸和关节活动，重点活动肩、腰、髋、膝、踝，动作由慢到快、幅度由小到大。',
        '热身要结合即将进行的项目，比如跑步前活动踝膝、打球前活动手腕和肩部，做到微微出汗即可。',
        '避免一上来就长时间静态拉伸，以免降低肌肉力量；热身结束后尽快进入正式运动。'
      ],
      tail: '充分的热身能提高身体温度、润滑关节，明显降低运动损伤的风险。'
    },
    {
      k: ['拉伸', '放松', '酸痛'],
      pts: [
        '运动后先慢走几分钟让心率逐渐下降，再做5到10分钟静态拉伸，每个动作保持15到30秒。',
        '拉伸以有轻微牵拉感为宜，不要弹震，避免拉伤，重点拉伸本次运动用到的肌群。',
        '补充水分和营养、适当按摩或用泡沫轴放松，并保证充足睡眠，有助于缓解延迟性肌肉酸痛。',
        '恢复期可以安排散步、游泳等低强度活动，避免连续进行高强度训练。'
      ],
      tail: '做好拉伸和放松，能让肌肉更快恢复，也能减少第二天的酸痛和僵硬。'
    },
    {
      k: ['补水', '脱水', '水分', '电解质'],
      pts: [
        '运动前两小时可以饮水300到500毫升；运动中每15到20分钟小口补水100到150毫升。',
        '出汗较多时要补充含电解质的淡盐水或运动饮料，不要一次大量饮用冰水。',
        '运动后根据出汗量和体重变化继续补水，保持尿液呈淡黄色为宜。',
        '高温环境下要增加补水和休息次数，避免脱水引起头晕、恶心和心率升高。'
      ],
      tail: '补水要少量多次、提前进行，等到口渴才喝往往已经有些脱水了。'
    },
    {
      k: ['营养', '饮食', '吃什么', '补充营养'],
      pts: [
        '运动前1到2小时可吃香蕉、面包、粥等易消化的碳水化合物，避免空腹或吃得太饱。',
        '运动后30到60分钟内补充碳水化合物和蛋白质，如牛奶、鸡蛋、瘦肉、全麦面包，帮助肌肉恢复。',
        '日常饮食要均衡，保证蛋白质、维生素和矿物质，少油少盐少糖。',
        '运动前避免油腻、辛辣和大量产气食物，运动后不要立刻大量进食。'
      ],
      tail: '吃对了时间和种类，运动效果和恢复速度都会更好。'
    },
    {
      k: ['拉伤', '肌肉拉伤'],
      pts: [
        '立即停止运动，避免继续牵拉受伤部位；急性期24到48小时内冰敷，每次15到20分钟。',
        '加压包扎并抬高患肢，减少肿胀；24小时内不要热敷、按摩或涂抹活血药。',
        '疼痛缓解后进行轻柔的拉伸和力量恢复练习，循序渐进，不要急于恢复高强度运动。',
        '严重拉伤、肿胀明显或活动受限时，要及时就医检查。'
      ],
      tail: '拉伤恢复要有耐心，过早恢复大强度运动容易反复受伤。'
    },
    {
      k: ['关节', '扭伤', '损伤', '伤害', '受伤', '护具'],
      pts: [
        '运动前充分热身和动态拉伸，运动时动作规范，必要时佩戴护具。',
        '量力而行、循序渐进，避免突然增加运动强度和时间，疲劳时及时休息。',
        '出现关节疼痛应立即停止运动，急性期遵循RICE原则：休息、冰敷、加压、抬高。',
        '严重扭伤、肿胀或关节变形要及时就医，恢复期在医生指导下做康复训练。'
      ],
      tail: '预防永远比治疗重要，规范动作和充分热身是保护关节的关键。'
    },
    {
      k: ['姿势', '劳损', '动作'],
      pts: [
        '运动时保持腰背挺直、核心收紧，避免含胸驼背和膝关节内扣。',
        '跑步时身体稍前倾，落脚点在身体重心下方，步幅不要过大。',
        '力量训练先掌握标准动作，再逐渐增加重量，避免代偿发力。',
        '长时间保持同一姿势要适当活动，出现酸痛及时休息和拉伸。'
      ],
      tail: '动作规范既能提高锻炼效果，也能避免肌肉和关节的慢性劳损。'
    },
    {
      k: ['心血管', '心脏', '血压', '心率', '靶心率'],
      pts: [
        '有氧运动能增强心肺功能、改善血管弹性，降低静息心率和血压。',
        '运动强度以中等强度为宜，最大心率可用220减年龄估算，靶心率一般为最大心率的60%到80%。',
        '心脏病患者运动前应咨询医生，选择散步、太极拳等低强度项目，避免憋气和突然剧烈运动。',
        '运动中出现胸闷、胸痛、心悸、头晕，应立即停止并就医。'
      ],
      tail: '规律的中等强度有氧运动，对心血管系统的益处最明显也最安全。'
    },
    {
      k: ['中暑', '高温', '热相关'],
      pts: [
        '避免在一天中最热的时段长时间运动，尽量选择清晨或傍晚。',
        '穿透气浅色衣物，运动中少量多次补水和电解质，注意休息。',
        '出现头晕、恶心、乏力等中暑先兆，应立即转移到阴凉通风处，补充水分并降温。',
        '严重中暑出现高热、意识模糊，要立即拨打急救电话。'
      ],
      tail: '高温天运动要量力而行，防暑降温和补水电电解质缺一不可。'
    },
    {
      k: ['过量', '过度运动', '运动过度'],
      pts: [
        '运动过量容易造成肌肉酸痛、关节劳损，增加运动损伤的风险。',
        '长期过量训练会使免疫力下降、睡眠变差、疲劳积累，甚至诱发心血管意外。',
        '运动量增加要循序渐进，每周留出足够的恢复时间，避免连续高强度训练。',
        '出现持续疲劳、安静心率升高、食欲下降时，应减少运动量并充分休息。'
      ],
      tail: '运动不是越多越好，适量、规律、能恢复才是关键。'
    },
    {
      k: ['疲劳'],
      pts: [
        '合理安排运动量和休息，避免连续高强度训练，保证每天7到8小时睡眠。',
        '运动中出现动作变形、反应变慢、心率异常升高时，应及时停止。',
        '运动后做好拉伸和放松，补充营养和水分，保证充足睡眠。',
        '疲劳持续不缓解时减少运动量，必要时就医检查。'
      ],
      tail: '运动不是越多越好，适量、规律、能恢复才是关键。'
    },
    {
      k: ['头晕', '恶心', '胸闷', '不适', '症状'],
      pts: [
        '立即停止运动，到阴凉通风处坐下或平卧，解开衣领，保持呼吸通畅。',
        '适量补充温水或淡盐水，注意保暖，观察症状是否缓解。',
        '如果伴有胸闷、胸痛、意识模糊或症状持续不缓解，应立即拨打急救电话。',
        '恢复后不要马上继续剧烈运动，要查明原因，必要时就医。'
      ],
      tail: '运动中身体发出的信号要重视，宁可停下休息，也不要硬撑。'
    },
    {
      k: ['心态', '动力', '坚持', '习惯', '兴趣'],
      pts: [
        '设定具体可行的小目标，记录运动进度，逐步养成习惯。',
        '选择自己感兴趣的项目，或者和朋友一起运动，互相督促。',
        '把运动安排进固定日程，从每天10到20分钟开始，循序渐进。',
        '遇到瓶颈时调整项目和时间，不要因为一次中断就放弃。'
      ],
      tail: '能长期坚持的运动才是最好的运动，关键是把它变成生活的一部分。'
    },
    {
      k: ['体质', '运动项目', '选择', '适合'],
      pts: [
        '根据年龄、体能和健康状况选择项目，初学者从低强度有氧开始。',
        '有慢性病或关节问题的人应先咨询医生，避免剧烈运动和憋气动作。',
        '运动量循序渐进，每周3到5次、每次30分钟左右，中等强度为宜。',
        '运动后关注身体反应，出现不适及时调整。'
      ],
      tail: '适合自己的运动才能长期坚持，也才能真正起到强身健体的作用。'
    },
    {
      k: ['风险', '评估', '预防'],
      pts: [
        '运动前评估自身健康状况、场地、天气和装备情况。',
        '做好准备活动，掌握正确动作，量力而行、循序渐进。',
        '了解常见运动损伤的处理方法，必要时佩戴护具、结伴运动。',
        '身体不适、疲劳或患病时不要勉强运动。'
      ],
      tail: '把风险想在前面，才能把运动带来的好处落到实处。'
    },
    {
      k: ['久坐', '办公室', '工作', '平衡'],
      pts: [
        '每小时起身活动3到5分钟，做颈肩腰的拉伸，如颈部侧屈、耸肩、扩胸、体转。',
        '利用碎片时间快走、爬楼梯，上下班多走路。',
        '每周安排3次以上中等强度运动，如快走、慢跑、游泳、骑行。',
        '坐姿保持腰背挺直，屏幕与眼睛平齐，避免长时间低头。'
      ],
      tail: '工作和运动并不冲突，规律安排反而能提高精力和工作效率。'
    },
    {
      k: ['卫生', '熬夜', '吸烟', '生活'],
      pts: [
        '运动前后注意洗手，运动后及时更换干爽衣物，避免着凉。',
        '运动场地和器材要保持清洁，不共用毛巾、水杯。',
        '饭后不宜立即剧烈运动，运动后不要马上洗冷水澡。',
        '保证充足睡眠和规律作息，运动时穿合适的运动服和运动鞋。'
      ],
      tail: '良好的运动卫生习惯，能减少疾病和意外的发生。'
    },
    {
      k: ['医务监督', '自我监督', '监督'],
      pts: [
        '自我监督包括主观感觉（睡眠、食欲、疲劳感、精神状态）和客观指标（心率、体重、血压）。',
        '每天早晨测安静心率，若比平时明显升高，说明可能疲劳或生病，应减少运动量。',
        '运动后心率恢复快、睡眠好、食欲正常，说明运动量合适。',
        '出现持续疲劳、失眠、食欲下降等情况，要调整运动计划。'
      ],
      tail: '学会自我监督，才能把运动量控制在安全有效的范围内。'
    },
    {
      k: ['健康', '定义'],
      pts: [
        '健康不仅是没有疾病，而是身体、心理和社会适应三方面都处于良好状态。',
        '它包括身体健康、心理健康、社会适应良好和道德健康。',
        '健康需要合理膳食、适量运动、规律作息和良好心态。',
        '保持健康要从小事做起，长期坚持。'
      ],
      tail: '健康是长期管理的结果，每一个小习惯都在起作用。'
    },
    {
      k: ['体育课'],
      pts: [
        '体育课能增强体质、掌握运动技能、培养意志品质和团队合作精神。',
        '上体育课要穿运动服和运动鞋，认真做准备活动，听从老师安排。',
        '运动中量力而行，身体不适及时报告老师。',
        '课后做好放松和拉伸，养成终身锻炼的习惯。'
      ],
      tail: '认真上好每一节体育课，是形成运动习惯的好起点。'
    },
    {
      k: ['运动不足', '缺乏运动'],
      pts: [
        '运动不足会增加肥胖、心血管疾病、糖尿病等慢性病风险。',
        '长期缺乏运动还会导致肌肉力量下降、骨质疏松和免疫力降低。',
        '每周至少进行150分钟中等强度有氧运动，或75分钟高强度运动。',
        '从改变一个小习惯开始，逐步建立健康的生活方式。'
      ],
      tail: '动起来永远不晚，关键是先从每天的一点活动量开始。'
    },
    {
      k: ['强度', '频率', '时间', '运动量'],
      pts: [
        '每周至少150分钟中等强度有氧运动，或75分钟高强度运动。',
        '每次30到60分钟，包括热身、正式运动和放松三部分。',
        '中等强度表现为呼吸加快、微微出汗，能说话但不能唱歌。',
        '循序渐进，逐渐增加运动时间和强度，避免突然加量。'
      ],
      tail: '掌握好运动的强度、时间和频率，才能既有效又安全。'
    }
  ];

  function shuffle(arr, rnd) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function genAnswer(seedStr, questionText) {
    const q = String(questionText || '').replace(/\s+/g, ' ').trim().replace(/[?？。.!！]+$/g, '');
    const rnd = mulberry32(hash32(String(seedStr || q || 'seed')));
    const matched = TOPICS.filter((t) => t.k.some((k) => q.includes(k)));
    const points = [];
    const seen = new Set();
    for (const t of matched) {
      const arr = shuffle(t.pts, rnd);
      const take = matched.length === 1 ? 3 : 2;
      for (const p of arr.slice(0, take)) {
        if (!seen.has(p)) { seen.add(p); points.push(p); }
      }
      if (points.length >= 4) break;
    }
    const generic = [
      '运动前先评估身体状态，做好5到10分钟热身，让心率和肌肉温度逐渐升高。',
      '运动中掌握正确动作和呼吸节奏，量力而行、循序渐进，注意补水与休息。',
      '运动后做5到10分钟拉伸放松，及时补充水分和营养，保证睡眠。',
      '出现疼痛、头晕、胸闷等不适要立即停止运动，必要时就医。'
    ];
    for (const g of shuffle(generic, rnd)) {
      if (points.length >= 3) break;
      if (!seen.has(g)) { seen.add(g); points.push(g); }
    }
    const leadTpl = [
      `关于“${q}”，可以从以下几个方面来做：`,
      `“${q}”这个问题，我的建议是：`,
      `针对“${q}”，我总结了几点：`,
      `${q}，关键在于方法得当、循序渐进：`
    ];
    const lead = leadTpl[Math.floor(rnd() * leadTpl.length)];
    const body = points.slice(0, 4).map((p, i) => (i + 1) + '. ' + p).join('\n');
    const tails = matched.length
      ? matched.map((t) => t.tail).filter(Boolean)
      : ['做到以上几点，既能提高运动效果，也能减少运动损伤。'];
    const tail = tails[Math.floor(rnd() * tails.length)];
    return lead + '\n' + body + '\n' + tail;
  }

  /* ===================== 3. DOM 定位 ===================== */
  const BUTTON_TEXTS = {
    answer: ['写回答', '我要回答', '去回答', '参与回答', '我来回答', '开始回答', '回答', '答题'],
    submit: ['立即发布', '提交回答', '提交答案', '提交', '发布回答', '发布', '发表', '发送', '完成提交'],
    back: ['返回列表', '返回上一页', '返回', '‹'],
    more: ['加载更多', '查看更多', '下一页', '更多']
  };

  function depth(el) {
    let d = 0;
    while (el && el.parentElement) { d++; el = el.parentElement; }
    return d;
  }

  function findButton(texts, root = document) {
    const sel = 'button, a, [role="button"], .el-button, .ant-btn, span, div, li';
    const cands = $$(sel, root)
      .filter(vis)
      .filter((el) => {
        const t = norm(el.textContent);
        if (!t || t.length > 12) return false;
        return texts.some((x) => t === norm(x));
      });
    if (cands.length) {
      cands.sort((a, b) => depth(b) - depth(a));
      const hit = cands[0];
      return hit.closest('button, a, [role="button"], .el-button, .ant-btn') || hit;
    }
    const loose = $$('button, a, [role="button"], .el-button, .ant-btn', root)
      .filter(vis)
      .filter((el) => {
        const t = norm(el.textContent);
        return t && t.length <= 16 && texts.some((x) => t.includes(norm(x)));
      });
    return loose[0] || null;
  }

  function dedupeOuter(list) {
    return list.filter((el, i) => !list.some((o, j) => j !== i && o !== el && o.contains(el)));
  }

  function getCardsBySelectors() {
    if (!/\/web\/home\//.test(location.hash)) return [];
    for (const sel of CFG.cardSelectors) {
      let found = [];
      try { found = $$(sel).filter(vis).filter((el) => norm(el.textContent).length >= 6); } catch (e) { continue; }
      if (found.length) return dedupeOuter(found);
    }
    return [];
  }

  function cardsFromAnswerButtons() {
    const btns = $$('button, a, [role="button"], .el-button, .ant-btn, span, div')
      .filter(vis)
      .filter((el) => {
        const t = norm(el.textContent);
        return t && t.length <= 10 && /^(写回答|我要回答|去回答|参与回答|我来回答|开始回答|回答|答题)$/.test(t);
      });
    const out = [];
    for (const b of btns) {
      let n = b;
      for (let i = 0; i < 8 && n && n.parentElement; i++) {
        n = n.parentElement;
        const txt = norm(n.textContent);
        if (txt.length >= 12 && txt.length <= 500) { out.push(n); break; }
      }
    }
    return dedupeOuter(out);
  }

  function getCards() {
    if (!/\/web\/home\//.test(location.hash)) return [];
    const a = getCardsBySelectors();
    if (a.length) return a;
    return cardsFromAnswerButtons();
  }

  function cardKey(el) {
    // 优先用题目标题做 key：列表里的“N回答/围观”数字会变，不能用整卡文本
    const titleEl = el.querySelector && el.querySelector('.question-content');
    if (titleEl) {
      const t = norm(titleEl.textContent);
      if (t) return 'q:' + hash32(t);
    }
    const attrs = ['data-id', 'data-question-id', 'data-questionid', 'data-qid', 'data-key', 'data-uid', 'id'];
    for (const a of attrs) {
      const v = el.getAttribute && el.getAttribute(a);
      if (v && /^[A-Za-z0-9_-]{4,64}$/.test(v)) return 'a:' + v;
    }
    const inner = $$('[data-id],[data-question-id],[data-qid]', el)[0];
    if (inner) {
      for (const a of attrs) {
        const v = inner.getAttribute && inner.getAttribute(a);
        if (v && /^[A-Za-z0-9_-]{4,64}$/.test(v)) return 'a:' + v;
      }
    }
    const link = el.querySelector && el.querySelector('a[href*="question"],a[href*="detail"],a[href*="answer"]');
    if (link) {
      const h = link.getAttribute('href') || '';
      if (h) return 'h:' + hash32(h);
    }
    return 't:' + hash32(norm(el.textContent).slice(0, 300));
  }

  function findEditor() {
    const sels = ['textarea', '.ql-editor', '.el-textarea__inner', '[contenteditable="true"]', '.ant-input', '.ProseMirror'];
    for (const s of sels) {
      const els = $$(s).filter(vis).filter((el) => {
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
          return !el.readOnly && !el.disabled;
        }
        return true;
      });
      if (els.length) return els[els.length - 1];
    }
    return null;
  }

  async function clickEl(el) {
    if (!el) return false;
    try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
    await sleep(80);
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      try {
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window }));
      } catch (e) {}
    }
    try { el.click(); } catch (e) {}
    await sleep(120);
    return true;
  }

  async function setAnswer(el, text) {
    try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
    try { el.focus(); } catch (e) {}
    await sleep(120);
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(el, text); else el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    el.textContent = '';
    let inserted = false;
    try {
      document.execCommand('selectAll', false, null);
      document.execCommand('delete', false, null);
      inserted = document.execCommand('insertText', false, text);
    } catch (e) { inserted = false; }
    if (!inserted || norm(el.textContent).length < 10) {
      el.textContent = text;
      try {
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      } catch (e) {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
    }
    return true;
  }

  function hasToast(re) {
    const nodes = $$('.el-message, .el-message-box, .ant-message, .ant-message-notice, [class*="toast"], [class*="Toast"], [class*="message"]');
    return nodes.some((n) => vis(n) && re.test(n.textContent || ''));
  }

  function findConfirm() {
    const sels = [
      '.el-message-box__btns .el-button--primary',
      '.el-message-box__btns button',
      '.ant-modal-confirm-btns .ant-btn-primary',
      '.ant-modal-footer .ant-btn-primary',
      '[class*="dialog"] [class*="primary"]',
      '[class*="modal"] [class*="primary"]'
    ];
    for (const s of sels) {
      const el = $$(s).filter(vis).pop();
      if (el) return el;
    }
    return findButton(['确定', '确认'], document);
  }

  async function tryClickTab() {
    const names = ['待回答', '未回答', '全部问题', '问题列表', '去回答', '开始答题', '答题', '问答'];
    const cands = $$('a, button, [role="tab"], li, .el-tabs__item, .ant-tabs-tab')
      .filter(vis)
      .filter((el) => {
        const t = norm(el.textContent);
        return t && t.length <= 6 && names.some((x) => t === norm(x));
      });
    if (!cands.length) return false;
    await clickEl(cands[0]);
    return true;
  }

  /* ===================== 4. 页面动作 ===================== */
  async function loadMore() {
    const btn = findButton(BUTTON_TEXTS.more);
    if (btn) { await clickEl(btn); await sleep(1100); return true; }
    let moved = false;
    const scrollers = [document.scrollingElement, ...$$('.el-scrollbar__wrap, [class*="scroll"]')].filter(Boolean);
    for (const s of scrollers) {
      if (!s || !s.scrollHeight) continue;
      const before = s.scrollTop;
      s.scrollTop = s.scrollHeight;
      if (s.scrollTop > before) moved = true;
    }
    const y0 = window.scrollY;
    window.scrollTo(0, document.body.scrollHeight);
    if (window.scrollY > y0) moved = true;
    await sleep(900);
    return moved;
  }

  function findAnswerBtn() {
    const el = document.querySelector('.my-answer-btn');
    return el && vis(el) ? el : null;
  }

  async function openCard(card) {
    const titleEl = card.querySelector('.question-content span, .question-content, .question-title') ||
      findButton(BUTTON_TEXTS.answer, card) || card;
    if (titleEl.tagName === 'A' && titleEl.getAttribute('target')) {
      titleEl.setAttribute('target', '_self');
    }
    await clickEl(titleEl);
  }

  async function returnToList(listHash) {
    await sleep(400);
    for (let i = 0; i < 4; i++) {
      if (/\/web\/home\//.test(location.hash) && getCards().length) return true;
      if (listHash && location.hash === listHash && getCards().length) return true;
      const backBtn = findButton(BUTTON_TEXTS.back);
      if (backBtn) await clickEl(backBtn);
      else history.back();
      await sleep(700);
    }
    if (listHash && location.hash !== listHash) {
      try { location.hash = listHash; } catch (e) {}
      await sleep(900);
    }
    return getCards().length > 0;
  }

  async function answerOne(card, key, title) {
    const listHash = location.hash;
    await openCard(card);

    // 详情页加载：有“我来回答”按钮、或已出现输入框、或已进入详情路由并渲染出回答区
    const ready = await waitFor(() => {
      if (findEditor()) return 'editor';
      if (findAnswerBtn()) return 'btn';
      if (/questionDetail/.test(location.hash) && document.querySelector('.answer-box')) return 'detail';
      return null;
    }, CFG.editorTimeout, 200);

    if (!ready) {
      warn('没能进入题目详情页，跳过：', title);
      await returnToList(listHash);
      return false;
    }

    if (!findEditor()) {
      // 详情数据异步加载，“我来回答”按钮可能晚几百毫秒出现，给它 3 秒
      const btn = await waitFor(() => findAnswerBtn(), 3000, 200);
      if (!btn) {
        warn('该题已答过或当前不可回答：', title);
        await returnToList(listHash);
        return 'already';
      }
      await clickEl(btn);
    }

    const editor = await waitFor(() => findEditor(), CFG.editorTimeout, 200);
    if (!editor) {
      warn('没找到答题输入框，跳过：', title);
      await returnToList(listHash);
      return false;
    }

    const text = genAnswer(key + '|' + title, title);
    await setAnswer(editor, text);
    await sleep(rand([300, 700]));

    const submit = findButton(BUTTON_TEXTS.submit);
    if (!submit) {
      warn('没找到提交按钮，跳过：', title);
      await returnToList(listHash);
      return false;
    }
    await clickEl(submit);
    await sleep(600);

    const confirm = findConfirm();
    if (confirm) { await clickEl(confirm); await sleep(400); }

    const outcome = await waitFor(() => {
      if (hasToast(/失败|错误|异常|不能为空|请(先|勿|输入)|审核未通过/)) return 'fail';
      if (hasToast(/成功|已提交|提交完成|发布完成|发布成功/)) return 'ok';
      if (!findEditor()) return 'ok'; // 发布后弹窗关闭即成功
      const head = (document.body.innerText || '').slice(0, 1500);
      if (/重新登录|登录已失效|请先登录/.test(head)) return 'login';
      return null;
    }, CFG.submitTimeout, 250);

    if (outcome === 'login') { stop('登录态失效，请重新登录后点击开始'); return false; }
    if (outcome === 'fail') { warn('提交被拒绝：', title); await returnToList(listHash); return false; }
    if (!outcome) { warn('提交后编辑器仍在，判定失败：', title); await returnToList(listHash); return false; }

    await sleepRand(CFG.afterSubmit);
    await returnToList(listHash);
    return 'ok';
  }

  /* ===================== 5. 主循环 ===================== */
  let running = false;

  function setHint(s) { hint = s || ''; updatePanel(); }

  function stop(reason) {
    running = false;
    userStopped = true;
    state.running = false;
    if (reason) state.stopReason = reason;
    hint = '';
    persist();
    updatePanel();
    log('已停止：', reason || '手动停止');
  }

  function finish(reason) {
    running = false;
    state.running = false;
    state.stopReason = reason;
    if (state.count >= CFG.targetCount) state.stopped = true;
    hint = '';
    persist();
    updatePanel();
    log('结束：', reason);
  }

  async function run() {
    if (running) return;
    if (state.count >= CFG.targetCount) {
      state.stopped = true; persist(); updatePanel();
      log('已达到目标 ' + CFG.targetCount + ' 次，不再执行。');
      return;
    }
    running = true;
    userStopped = false;
    state.running = true;
    state.stopped = false;
    state.stopReason = '';
    hint = '';
    persist();
    updatePanel();
    log('启动，当前进度', state.count + '/' + CFG.targetCount);

    let emptyRounds = 0;
    while (running && state.count < CFG.targetCount) {
      let cards = getCards();
      if (!cards.length) {
        if (!/\/web\/home\//.test(location.hash)) await returnToList('');
        if (findEditor()) await returnToList('');
        await waitFor(() => getCards().length > 0, 3000, 300);
        cards = getCards();
      }
      if (!cards.length) {
        emptyRounds++;
        setHint('等待题目出现…扫描 ' + emptyRounds + ' 轮');
        if (emptyRounds === 1 || emptyRounds % 3 === 0) await loadMore();
        if (emptyRounds % 4 === 2) await tryClickTab();
        if (emptyRounds >= 60) { finish('3 分钟内未发现题目卡片，请在控制台运行 __baiScan() 查看页面结构'); break; }
        await sleep(1200);
        continue;
      }
      emptyRounds = 0;
      setHint('');

      let target = null;
      for (const c of cards) {
        const k = cardKey(c);
        if (!state.answered[k] && !state.skipped[k]) { target = c; break; }
      }

      if (!target) {
        const more = await loadMore();
        if (more) { await sleep(1500); continue; }
        if (Object.keys(state.skipped).length) {
          log('重置跳过列表，重试一轮');
          state.skipped = {};
          persist();
          continue;
        }
        finish('题目已全部答过，没有新题');
        break;
      }

      const key = cardKey(target);
      const titleEl = target.querySelector('.question-content');
      const title = norm(titleEl ? titleEl.textContent : target.textContent).slice(0, 200);
      log('开始回答：', key, '|', title);

      const res = await answerOne(target, key, title);
      if (res === 'ok') {
        state.count += 1;
        state.answered[key] = Date.now();
        delete state.skipped[key];
        persist();
        updatePanel();
        log('完成', state.count + '/' + CFG.targetCount);
        if (state.count >= CFG.targetCount) {
          finish('已完成 ' + CFG.targetCount + ' 次，自动停止');
          break;
        }
      } else if (res === 'already') {
        state.answered[key] = Date.now();
        delete state.skipped[key];
        persist();
        updatePanel();
        log('已答过，标记：', key);
      } else {
        state.skipped[key] = Date.now();
        persist();
        log('跳过：', key);
      }
      await sleepRand(CFG.clickDelay);
    }

    running = false;
    state.running = false;
    persist();
    updatePanel();
  }

  function resetAll() {
    state.answered = {};
    state.skipped = {};
    state.count = 0;
    state.running = false;
    state.stopped = false;
    state.stopReason = '';
    hint = '';
    persist();
    updatePanel();
    log('已重置计数与已答记录');
  }

  /* ===================== 6. 状态面板 ===================== */
  function updatePanel() {
    const el = document.getElementById('bai-panel');
    if (!el) return;
    const s = el.querySelector('.bai-status');
    if (s) {
      s.textContent = '进度 ' + state.count + '/' + CFG.targetCount +
        '｜' + (running ? '运行中' : '已停止') +
        '｜已答 ' + Object.keys(state.answered).length +
        '｜跳过 ' + Object.keys(state.skipped).length +
        (hint ? '｜' + hint : '') +
        (state.stopReason ? '｜' + state.stopReason : '');
    }
  }

  function makePanel() {
    if (!CFG.panel || document.getElementById('bai-panel') || !document.body) return;
    const box = document.createElement('div');
    box.id = 'bai-panel';
    box.style.cssText = [
      'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483647',
      'background:#0f172a', 'color:#e2e8f0', 'border:1px solid #334155',
      'border-radius:10px', 'padding:10px 12px', 'min-width:260px', 'max-width:360px',
      'font:12px/1.6 system-ui,-apple-system,"Microsoft YaHei",sans-serif',
      'box-shadow:0 8px 28px rgba(0,0,0,.35)'
    ].join(';');
    box.innerHTML =
      '<div style="font-weight:600;margin-bottom:4px">Bai · qah5 自动回答 v1.4.0</div>' +
      '<div class="bai-status" style="opacity:.9;margin-bottom:8px">就绪</div>' +
      '<div style="display:flex;gap:6px">' +
      '<button class="bai-go" style="flex:1;padding:4px 8px;border-radius:6px;border:1px solid #475569;background:#1d4ed8;color:#fff;cursor:pointer">开始</button>' +
      '<button class="bai-stop" style="flex:1;padding:4px 8px;border-radius:6px;border:1px solid #475569;background:#334155;color:#e2e8f0;cursor:pointer">停止</button>' +
      '<button class="bai-reset" style="flex:1;padding:4px 8px;border-radius:6px;border:1px solid #475569;background:#334155;color:#e2e8f0;cursor:pointer">重置</button>' +
      '<button class="bai-diag" style="flex:1;padding:4px 8px;border-radius:6px;border:1px solid #475569;background:#334155;color:#e2e8f0;cursor:pointer">诊断</button>' +
      '</div>';
    document.body.appendChild(box);
    box.querySelector('.bai-go').addEventListener('click', () => run());
    box.querySelector('.bai-stop').addEventListener('click', () => stop('手动停止'));
    box.querySelector('.bai-reset').addEventListener('click', () => {
      if (confirm('重置会清空已答记录和计数，确定？')) resetAll();
    });
    box.querySelector('.bai-diag').addEventListener('click', () => { window.__baiScan(); });
    updatePanel();
  }

  /* ===================== 7. 自诊断 ===================== */
  window.__baiScan = function () {
    const report = {
      scriptLoaded: true,
      version: '1.4.0',
      url: location.href,
      hash: location.hash,
      readyState: document.readyState,
      iframes: $$('iframe').length,
      cardsBySelector: getCardsBySelectors().length,
      cardsByButton: cardsFromAnswerButtons().length,
      editor: !!findEditor(),
      buttons: $$('button, a, [role="button"], .el-button, .ant-btn')
        .filter(vis)
        .map((e) => norm(e.textContent))
        .filter((t) => t && t.length <= 12 && /回答|答题|提交|发布|返回|加载/.test(t))
        .slice(0, 40),
      items: $$('[class*="item"],[class*="card"],[class*="question"],[class*="list"]')
        .filter(vis)
        .slice(0, 30)
        .map((e) => ({ tag: e.tagName, cls: String(e.className).slice(0, 80), txt: norm(e.textContent).slice(0, 40) }))
    };
    console.log(TAG, '扫描结果：', report);
    try { console.log(TAG, JSON.stringify(report, null, 2)); } catch (e) {}
    return report;
  };

  /* ===================== 8. 网络探针（调试 / API 备用） ===================== */
  const NET = [];
  window.__baiNet = NET;
  const pushNet = (rec) => { NET.push(rec); if (NET.length > 300) NET.shift(); };

  if (window.fetch) {
    const of = window.fetch;
    window.fetch = async function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      let body = '';
      try { body = init && typeof init.body === 'string' ? init.body : ''; } catch (e) {}
      const res = await of.apply(this, arguments);
      try {
        res.clone().text().then((text) => pushNet({ t: Date.now(), src: 'fetch', url, method, body, res: text.slice(0, 120000) })).catch(() => {});
      } catch (e) {}
      return res;
    };
  }

  const XO = XMLHttpRequest.prototype.open;
  const XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__bai = { method: String(method).toUpperCase(), url: String(url) };
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    if (this.__bai) {
      const meta = this.__bai;
      this.addEventListener('load', () => {
        try {
          pushNet({ t: Date.now(), src: 'xhr', url: meta.url, method: meta.method, body: typeof body === 'string' ? body : '', res: String(this.responseText || '').slice(0, 120000) });
        } catch (e) {}
      });
    }
    return XS.apply(this, arguments);
  };

  window.__baiLearn = function () {
    const submits = NET.filter((n) => /POST|PUT|PATCH/.test(n.method) && n.body && safeParse(n.body) && /(answer|reply|content|question|submit)/i.test(n.url + n.body));
    const lists = NET.filter((n) => /(list|page|query|question)/i.test(n.url) && n.res && /"id"|"questionId"|"title"|"content"/.test(n.res));
    console.log(TAG, '候选提交请求（最近 8 条）:');
    submits.slice(-8).forEach((n, i) => console.log(i, n.method, n.url, '\nBODY:', n.body.slice(0, 400), '\nRES:', n.res.slice(0, 200)));
    console.log(TAG, '候选列表请求（最近 8 条）:');
    lists.slice(-8).forEach((n, i) => console.log(i, n.method, n.url, '\nRES:', n.res.slice(0, 400)));
    return { submits, lists };
  };

  window.__baiPost = async function (spec) {
    const b = JSON.parse(JSON.stringify(spec.bodyTemplate || {}));
    const setPath = (obj, path, value) => {
      const parts = String(path || '').split('.');
      let cur = obj;
      for (let i = 0; i < parts.length - 1; i++) {
        if (cur[parts[i]] == null) cur[parts[i]] = {};
        cur = cur[parts[i]];
      }
      cur[parts[parts.length - 1]] = value;
    };
    setPath(b, spec.idField || 'questionId', spec.id);
    setPath(b, spec.answerField || 'content', spec.answer);
    const res = await fetch(spec.url, {
      method: spec.method || 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(b)
    });
    return res.text();
  };

  /* ===================== 9. 启动 ===================== */
  function watchDom() {
    if (!window.MutationObserver || !document.body) return;
    let timer = null;
    const ob = new MutationObserver(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        if (running || userStopped || state.stopped || state.count >= CFG.targetCount) return;
        if (getCards().length) {
          log('检测到题目列表，自动开始');
          run();
        }
      }, 1200);
    });
    ob.observe(document.body, { childList: true, subtree: true });
  }

  function boot() {
    if (!/(^|\.)qah5\.zhihuishu\.com$/.test(location.hostname)) return;
    state.running = false;
    persist();
    makePanel();
    updatePanel();
    watchDom();
    if (CFG.autoStart && state.count < CFG.targetCount && !state.stopped) {
      log('自动启动，目标', CFG.targetCount, '，当前', state.count);
      setTimeout(() => { run(); }, 1500);
    } else {
      log('已就绪，当前进度', state.count + '/' + CFG.targetCount, '。点击面板“开始”运行。');
    }
  }

  window.__baiCount = function () {
    return {
      cards: getCards().length,
      editor: !!findEditor(),
      status: (document.querySelector('#bai-panel .bai-status') || {}).textContent || '',
      host: location.host
    };
  };

  window.BAI = { run, stop, resetAll, state, CFG, genAnswer, learn: window.__baiLearn, scan: window.__baiScan };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
