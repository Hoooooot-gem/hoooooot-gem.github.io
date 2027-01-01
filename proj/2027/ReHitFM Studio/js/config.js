/* 夜航电台 · 直播间配置
 * 所有界面文案均为中文；此文件集中放电台信息、音频元素清单与推子曲线。
 */
window.FM = window.FM || {};

FM.STORAGE_KEY = 'fm-studio-settings-v1';

FM.DEFAULT_SETTINGS = {
  stationName: '夜航电台',
  frequency: 'FM 98.7',
  callsign: 'YE-987',
  hostName: '阿夜',
  showName: '午夜航班',
};

/* 类别：台呼 / 飞镖 / 广告 / 报时 / 音乐 */
FM.CATEGORIES = {
  id:      { label: '台呼', color: '#ffb020' },
  sweeper: { label: '飞镖', color: '#b388ff' },
  ad:      { label: '广告', color: '#ff5c7a' },
  time:    { label: '报时', color: '#38bdf8' },
  music:   { label: '音乐', color: '#2fd158' },
};

/* 内置音频元素：顺序即热键墙顺序，键位 1-9,0 */
FM.BUILTIN = [
  { id: 'id1',    file: '台呼1.mp3', title: '台呼 1',       cat: 'id' },
  { id: 'id2',    file: '台呼2.mp3', title: '台呼 2',       cat: 'id' },
  { id: 'id3',    file: '台呼3.mp3', title: '台呼 3',       cat: 'id' },
  { id: 'id4',    file: '台呼4.mp3', title: '台呼 4',       cat: 'id' },
  { id: 'id5',    file: '台呼5.mp3', title: '台呼 5',       cat: 'id' },
  { id: 'id6',    file: '台呼6.mp3', title: '台呼 6',       cat: 'id' },
  { id: 'id9',    file: '0九点.mp3', title: '九点整点台呼', cat: 'id' },
  { id: 'time1',  file: '报时.mp3',  title: '整点报时',     cat: 'time' },
  { id: 'sweep1', file: '飞镖1.mp3', title: '飞镖 1',       cat: 'sweeper' },
  { id: 'ad1',    file: 'AD.mp3',    title: '广告',         cat: 'ad' },
];

FM.HOTKEY_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

/* 设备通道：话筒 1 / 播出电脑 / 热键 / 主输出 */
FM.CHANNELS = [
  { id: 'mic',    label: '话筒 1',   sub: '主播话筒',  hasKnob: true },
  { id: 'pc',     label: '播出电脑', sub: '主播出',    hasKnob: false },
  { id: 'cart',   label: '热键',     sub: '即时播出',  hasKnob: false },
  { id: 'master', label: '主输出',   sub: '总音量',    hasKnob: false },
];

/* 推子行程 → dB 曲线：0 为 -∞，0.75 为 0 dB（单位增益），1.0 为 +10 dB */
FM.FADER_CURVE = [
  [0.00, -Infinity],
  [0.05, -70],
  [0.12, -50],
  [0.22, -35],
  [0.35, -22],
  [0.50, -12],
  [0.65, -5],
  [0.75, 0],
  [0.88, 5],
  [1.00, 10],
];

FM.DEFAULT_FADERS = {
  mic: 0,
  pc: 0.75,
  cart: 0.75,
  master: 0.75,
  cats: { id: 0.75, sweeper: 0.75, ad: 0.75, time: 0.75, music: 0.75 },
};

FM.DEFAULT_MIC_GAIN_DB = 12;   // 话筒增益旋钮默认 +12 dB
FM.MIC_GAIN_RANGE = [0, 30];   // 0 ~ +30 dB
FM.PTT_POSITION = 0.78;        // 按住空格时话筒推子临时推到的位置（约 +1 dB）

FM.AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'webm'];
