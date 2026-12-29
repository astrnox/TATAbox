/**
 * ============================================================
 * TATABOX — 练习模式模块
 * 支持 MTF（多重判断）题型的专项练习，含筛选、答题、计分、
 * 收藏、错题管理和数据持久化
 * ============================================================
 */

'use strict';

const PracticeModuleGroups = [
  {
    id: 'module1',
    label: '模块一',
    subjects: ['生物化学', '分子生物学', '细胞生物学']
  },
  {
    id: 'module2',
    label: '模块二',
    subjects: ['植物学', '植物生理学', '微生物学']
  },
  {
    id: 'module3',
    label: '模块三',
    subjects: ['动物学', '动物生理学', '生态学']
  },
  {
    id: 'module4',
    label: '模块四',
    subjects: ['遗传学', '进化生物学', '演化生物学', '生物信息学', '群体遗传学']
  }
];

const DIFFICULTY_OPTIONS = [
  { value: 'easy', label: '基础' },
  { value: 'medium', label: '进阶' },
  { value: 'hard', label: '挑战' }
];

const TARGET_OPTIONS = [
  { value: 'high_school', label: '高考' },
  { value: 'competition', label: '竞赛' },
  { value: 'both', label: '共通' }
];

// 题目来源选项（练习页「题目来源」筛选；'all' 为不限制哨兵）
const SOURCE_OPTIONS = [
  { value: 'all', label: '全部来源' },
  { value: 'cnbo', label: 'CnBO 联赛真题' },
  { value: 'ibo', label: 'IBO 真题' },
  { value: 'original', label: '原创题' },
  { value: 'gaokao', label: '高考真题' },
  { value: 'school', label: '校考/模拟题' },
  { value: 'other', label: '其他来源' }
];

const QUESTION_COUNT_OPTIONS = [5, 10, 20, 50];

const PracticeState = {
  allQuestions: [],
  logicData: [],           // 逻辑推理题库
  logicLoaded: false,      // 逻辑推理题是否已加载
  leagueData: [],          // 真题池（resource/all.json 联赛 + resource/ibo.json IBO）
  leagueLoaded: false,     // 联赛真题是否已加载
  leagueError: null,       // 真题池加载失败信息（用于重试提示）
  filteredQuestions: [],
  currentSet: [],
  currentIndex: 0,
  userAnswers: {},
  submitted: false,
  // P1-2：M/H 自评标记、单题耗时（秒）、当前题开始时间；P1-3：已做指纹
  selfMarks: {},
  questionTiming: {},
  _questionStartedAt: 0,
  _questionStartIndex: -1,
  timingResults: {},
  favorites: new Set(),
  wrongMarked: new Set(),
  totalScore: 0,
  totalAnswered: 0,
  moduleStats: {},
  startTime: 0,
  started: false,
  selectedModules: ['module1', 'module2', 'module3', 'module4'],
  selectedDifficulties: ['easy', 'medium', 'hard'],
  selectedCategory: 'all',  // 'all' | 'basic' | 'logic' | 'ggbo'
  tagsFilter: [],           // 专题题池标签过滤（如代谢网络 #/practice?tags=...）
  selectedSources: [],      // 题目来源多选（空 = 全部）：cnbo/ibo/original/gaokao/school/other
  selectedTargets: ['high_school', 'competition', 'both'], // 目标群体：高考/竞赛/重叠
  questionCount: 10,
  redoMode: false,
  conceptFilter: null,      // 来自知识图谱的专项概念过滤
  kgSource: null,           // 知识图谱来源信息
  kgCategory: null          // 知识图谱来源的学科分类（如"植物学"），用于精确过滤
};

let practiceStylesInjected = false;

/**
 * 带超时与自动重试的 JSON 拉取：首次访问 CDN/静态代理冷加载常较慢甚至超时。
 * 超时后取消挂起请求、短暂退避重试一次（CDN/HTTP 缓存往往已预热），
 * 避免练习/逻辑题库首次加载失败后整页不可用。
 */
