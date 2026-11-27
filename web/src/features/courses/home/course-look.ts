import {
  Atom,
  Binary,
  BookCopy,
  BookOpenText,
  Bot,
  BrainCircuit,
  Building2,
  Cable,
  ChartNoAxesColumnIncreasing,
  ChartPie,
  ChartScatter,
  CircuitBoard,
  CloudSun,
  CodeXml,
  Cog,
  Compass,
  Component,
  Computer,
  Cpu,
  Database,
  DraftingCompass,
  Dna,
  Factory,
  Files,
  FlaskConical,
  GitBranch,
  Globe2,
  GraduationCap,
  Gauge,
  HardHat,
  Landmark,
  Languages,
  Layers3,
  Leaf,
  LibraryBig,
  Microscope,
  Mountain,
  Network,
  NotebookTabs,
  Orbit,
  Pickaxe,
  Pill,
  Rocket,
  ShieldCheck,
  Sigma,
  Telescope,
  Waves,
  Zap,
  type LucideIcon,
} from "lucide-react";

export type CourseLook = {
  icon: LucideIcon;
  ground: string;
  ink: string;
  edge: string;
};

export type CourseLookEntry = CourseLook & {
  id: string;
  label: string;
};

export const COURSE_LOOKS: CourseLookEntry[] = [
  { id: "cpu", label: "计算机组成", icon: Cpu, ground: "#edf3f9", ink: "#4a7196", edge: "#b3c3d3" },
  { id: "computer", label: "操作系统", icon: Computer, ground: "#ecf7f7", ink: "#3f7d80", edge: "#acd0d0" },
  { id: "network", label: "计算机网络", icon: Network, ground: "#edf4f0", ink: "#3f725c", edge: "#aec4bb" },
  { id: "algorithm", label: "数据结构与算法", icon: GitBranch, ground: "#f8f2e8", ink: "#96733d", edge: "#d3c4ae" },
  { id: "math", label: "数学", icon: Sigma, ground: "#f6f1e7", ink: "#8a6a3c", edge: "#d8c8aa" },
  { id: "statistics", label: "概率与统计", icon: ChartNoAxesColumnIncreasing, ground: "#fff6e5", ink: "#a7742c", edge: "#e6cf9f" },
  { id: "ai", label: "人工智能", icon: BrainCircuit, ground: "#fbefef", ink: "#a45f64", edge: "#dfb9bc" },
  { id: "language", label: "语言与阅读", icon: Languages, ground: "#eef3fb", ink: "#526f9d", edge: "#bcc9df" },
  { id: "database", label: "存储与数据库", icon: Database, ground: "#eaf5ef", ink: "#39715a", edge: "#a9cbb9" },
  { id: "humanities", label: "历史与政治", icon: Landmark, ground: "#f1f1f4", ink: "#626b7a", edge: "#bdc1c7" },
  { id: "science", label: "理化生", icon: Atom, ground: "#edf7fa", ink: "#39758b", edge: "#acd0dc" },
  { id: "economics", label: "经济与金融", icon: ChartPie, ground: "#fbf0e8", ink: "#9a643d", edge: "#dfbfa8" },
  { id: "code", label: "编程与开发", icon: CodeXml, ground: "#eef2f6", ink: "#52677d", edge: "#bdcbd8" },
  { id: "books", label: "通用书籍", icon: BookOpenText, ground: "#edf3f9", ink: "#4a7196", edge: "#b3c3d3" },
  { id: "files", label: "通用文件", icon: Files, ground: "#f0f1f4", ink: "#626b7a", edge: "#bdc1c7" },
  { id: "notes", label: "笔记与资料", icon: NotebookTabs, ground: "#f8f2e8", ink: "#96733d", edge: "#d3c4ae" },
  { id: "library", label: "书库与课程", icon: LibraryBig, ground: "#edf4f0", ink: "#3f725c", edge: "#aec4bb" },
  { id: "education", label: "教育与学业", icon: GraduationCap, ground: "#fbefef", ink: "#a45f64", edge: "#dfb9bc" },
  { id: "engineering", label: "工程与组件", icon: Component, ground: "#fbf0e8", ink: "#9a643d", edge: "#dfbfa8" },
  { id: "cables", label: "连接与通信", icon: Cable, ground: "#ecf7f7", ink: "#3f7d80", edge: "#acd0d0" },
  { id: "book", label: "通用文档", icon: BookCopy, ground: "#f0f1f4", ink: "#626b7a", edge: "#bdc1c7" },
  { id: "physics", label: "物理", icon: Orbit, ground: "#eef0fb", ink: "#566a9a", edge: "#bcc6e2" },
  { id: "chemistry", label: "化学", icon: FlaskConical, ground: "#edf8f3", ink: "#3f7b61", edge: "#afd2bf" },
  { id: "biology", label: "生物", icon: Dna, ground: "#fbefef", ink: "#a45f64", edge: "#dfb9bc" },
  { id: "medicine", label: "医学与健康", icon: Pill, ground: "#ecf7fb", ink: "#3f748b", edge: "#acd0dc" },
  { id: "astronomy", label: "天文", icon: Telescope, ground: "#edf1f7", ink: "#4b6485", edge: "#bdc9d8" },
  { id: "earth", label: "地球科学", icon: Mountain, ground: "#eef5ee", ink: "#55745a", edge: "#bdd0bf" },
  { id: "geography", label: "地理与空间", icon: Globe2, ground: "#ecf7f6", ink: "#3f7d76", edge: "#acd0cb" },
  { id: "mechanics", label: "力学与机械", icon: Cog, ground: "#f1f2f4", ink: "#5e6672", edge: "#c5c9cf" },
  { id: "civil", label: "土木工程", icon: HardHat, ground: "#fff6e5", ink: "#a7742c", edge: "#e6cf9f" },
  { id: "aerospace", label: "航空航天", icon: Rocket, ground: "#fbefea", ink: "#a15f48", edge: "#dfbfb2" },
  { id: "electrical", label: "电气工程", icon: Zap, ground: "#fff8df", ink: "#9a742c", edge: "#e6d69c" },
  { id: "electronic", label: "电子工程", icon: CircuitBoard, ground: "#edf7f0", ink: "#3f7656", edge: "#afd2bd" },
  { id: "control", label: "自动控制", icon: Gauge, ground: "#edf3fb", ink: "#526f9d", edge: "#bcc9df" },
  { id: "surveying", label: "测绘工程", icon: DraftingCompass, ground: "#f7f1e8", ink: "#8a6a3c", edge: "#d8c8aa" },
  { id: "materials", label: "材料科学", icon: Layers3, ground: "#eef0f3", ink: "#5c6a7a", edge: "#c2cbd4" },
  { id: "chemicalEngineering", label: "化学工程", icon: Factory, ground: "#fbf0e8", ink: "#9a643d", edge: "#dfbfa8" },
  { id: "environment", label: "环境科学", icon: Leaf, ground: "#edf6ef", ink: "#4c7657", edge: "#b7d1bf" },
  { id: "biotech", label: "生物技术", icon: Microscope, ground: "#edf7fa", ink: "#39758b", edge: "#acd0dc" },
  { id: "dataScience", label: "数据科学", icon: ChartScatter, ground: "#fbefef", ink: "#a45f64", edge: "#dfb9bc" },
  { id: "robotics", label: "机器人与智能系统", icon: Bot, ground: "#edf3f9", ink: "#4a7196", edge: "#b3c3d3" },
  { id: "security", label: "网络与信息安全", icon: ShieldCheck, ground: "#eaf5ef", ink: "#39715a", edge: "#a9cbb9" },
  { id: "logic", label: "数理逻辑", icon: Binary, ground: "#f6f1e7", ink: "#8a6a3c", edge: "#d8c8aa" },
  { id: "architecture", label: "建筑学", icon: Building2, ground: "#f1f1f4", ink: "#626b7a", edge: "#bdc1c7" },
  { id: "navigation", label: "导航与定位", icon: Compass, ground: "#ecf7f7", ink: "#3f7d80", edge: "#acd0d0" },
  { id: "geology", label: "地质学", icon: Pickaxe, ground: "#f7f0e8", ink: "#8a6547", edge: "#d8c0aa" },
  { id: "weather", label: "大气与气象", icon: CloudSun, ground: "#eef5fb", ink: "#4f7696", edge: "#bfd0e0" },
  { id: "marine", label: "海洋科学", icon: Waves, ground: "#ecf8fa", ink: "#357888", edge: "#afd4dc" },
];

export type CourseSubject = {
  id: string;
  label: string;
  field: "理科" | "工科" | "交叉" | "通用";
  aliases: string[];
  examples: string[];
  lookId: string;
};

export const COURSE_SUBJECTS: CourseSubject[] = [
  { id: "calculus", label: "高等数学", field: "理科", aliases: ["高等数学", "微积分", "数学分析", "导数", "极限"], examples: ["高等数学（上）", "微积分期中复习", "数学分析习题"], lookId: "math" },
  { id: "linearAlgebra", label: "线性代数", field: "理科", aliases: ["线性代数", "矩阵论", "向量空间", "特征值"], examples: ["线性代数期中速览", "矩阵与特征值", "向量空间练习"], lookId: "math" },
  { id: "discreteMath", label: "离散数学", field: "理科", aliases: ["离散数学", "数理逻辑", "图论", "集合论"], examples: ["离散数学笔记", "图论基础", "数理逻辑复习"], lookId: "logic" },
  { id: "probability", label: "概率论与数理统计", field: "理科", aliases: ["概率论", "数理统计", "随机过程", "贝叶斯"], examples: ["概率论与数理统计：期末重点", "随机过程", "贝叶斯推断"], lookId: "statistics" },
  { id: "operationsResearch", label: "运筹学", field: "交叉", aliases: ["运筹学", "优化理论", "线性规划", "排队论"], examples: ["运筹学题库", "最优化方法", "线性规划应用"], lookId: "statistics" },
  { id: "numericalAnalysis", label: "数值分析", field: "理科", aliases: ["数值分析", "计算方法", "数值逼近", "误差分析"], examples: ["数值计算方法", "数值分析实验", "误差与稳定性"], lookId: "math" },
  { id: "physics", label: "普通物理", field: "理科", aliases: ["大学物理", "普通物理", "力学", "热学"], examples: ["大学物理（一）", "普通物理复习", "力学基础", "基础力学"], lookId: "physics" },
  { id: "electromagnetism", label: "电磁学", field: "理科", aliases: ["电磁学", "电动力学", "电磁场", "麦克斯韦"], examples: ["电磁学重点", "电动力学笔记", "电磁场理论"], lookId: "physics" },
  { id: "quantum", label: "量子力学", field: "理科", aliases: ["量子力学", "量子物理", "波函数", "薛定谔"], examples: ["量子力学导论", "波函数与算符", "量子物理习题"], lookId: "physics" },
  { id: "optics", label: "光学", field: "理科", aliases: ["光学", "波动光学", "几何光学", "干涉", "衍射"], examples: ["光学原理", "光的干涉与衍射", "波动光学复习"], lookId: "physics" },
  { id: "thermodynamics", label: "热力学与统计物理", field: "理科", aliases: ["热力学", "统计物理", "热学", "熵"], examples: ["热力学基础", "统计物理笔记", "热学定律"], lookId: "physics" },
  { id: "inorganicChemistry", label: "无机化学", field: "理科", aliases: ["无机化学", "元素化学", "配位化学"], examples: ["无机化学笔记", "元素周期律", "配位化合物"], lookId: "chemistry" },
  { id: "organicChemistry", label: "有机化学", field: "理科", aliases: ["有机化学", "有机合成", "官能团", "烃"], examples: ["有机化学反应", "官能团总结", "有机合成路线"], lookId: "chemistry" },
  { id: "physicalChemistry", label: "物理化学", field: "理科", aliases: ["物理化学", "化学热力学", "化学动力学", "电化学"], examples: ["物理化学（热力学）", "化学动力学", "电化学基础"], lookId: "chemistry" },
  { id: "analyticalChemistry", label: "分析化学", field: "理科", aliases: ["分析化学", "仪器分析", "色谱", "滴定"], examples: ["分析化学实验", "仪器分析", "色谱与滴定"], lookId: "chemistry" },
  { id: "biology", label: "普通生物学", field: "理科", aliases: ["普通生物学", "细胞生物学", "细胞", "组织学"], examples: ["普通生物学导论", "细胞结构", "细胞生物学笔记"], lookId: "biology" },
  { id: "genetics", label: "遗传学", field: "理科", aliases: ["遗传学", "基因", "DNA", "染色体"], examples: ["遗传学规律", "基因表达", "DNA 复制"], lookId: "biology" },
  { id: "ecology", label: "生态学", field: "理科", aliases: ["生态学", "生态系统", "种群", "群落"], examples: ["生态学原理", "种群与群落", "生态系统"], lookId: "environment" },
  { id: "microbiology", label: "微生物学", field: "理科", aliases: ["微生物学", "细菌", "真菌", "病毒"], examples: ["微生物学实验", "细菌与真菌", "病毒结构"], lookId: "biotech" },
  { id: "biochemistry", label: "生物化学", field: "交叉", aliases: ["生物化学", "代谢", "蛋白质", "酶"], examples: ["生物化学代谢", "蛋白质结构", "酶动力学"], lookId: "biotech" },
  { id: "computerOrganization", label: "计算机组成原理", field: "工科", aliases: ["计算机组成", "组成原理", "体系结构", "CPU", "处理器"], examples: ["计算机组成原理：高频难点", "CPU 与指令系统", "计算机体系结构"], lookId: "cpu" },
  { id: "operatingSystem", label: "操作系统", field: "工科", aliases: ["操作系统", "进程", "线程", "Linux", "Windows"], examples: ["操作系统：进程与线程", "Linux 系统基础", "进程调度"], lookId: "computer" },
  { id: "network", label: "计算机网络", field: "工科", aliases: ["计算机网络", "通信", "TCP", "IP", "网络"], examples: ["计算机网络：TCP/IP 核心", "网络协议", "数据通信"], lookId: "network" },
  { id: "dataStructure", label: "数据结构", field: "工科", aliases: ["数据结构", "树", "图", "队列", "栈"], examples: ["数据结构：算法复杂度", "二叉树", "图与队列"], lookId: "algorithm" },
  { id: "algorithm", label: "算法设计与分析", field: "工科", aliases: ["算法", "排序", "查找", "复杂度", "动态规划"], examples: ["算法设计与分析", "排序算法", "动态规划"], lookId: "algorithm" },
  { id: "database", label: "数据库系统", field: "工科", aliases: ["数据库", "SQL", "存储", "数据管理", "S11"], examples: ["S11：存储管理", "数据库系统概论", "SQL 与索引"], lookId: "database" },
  { id: "softwareEngineering", label: "软件工程", field: "工科", aliases: ["软件工程", "软件开发", "需求分析", "软件测试"], examples: ["软件工程实践", "需求与测试", "软件开发流程"], lookId: "code" },
  { id: "compiler", label: "编译原理", field: "工科", aliases: ["编译原理", "编译器", "词法分析", "语法分析"], examples: ["编译原理笔记", "词法与语法分析", "编译器设计"], lookId: "code" },
  { id: "programming", label: "程序设计", field: "工科", aliases: ["程序设计", "编程", "C语言", "C++", "Python", "Java"], examples: ["Python 程序设计", "C++ 编程基础", "Java 语言"], lookId: "code" },
  { id: "ai", label: "人工智能与机器学习", field: "交叉", aliases: ["人工智能", "机器学习", "深度学习", "神经网络", "AI", "ML"], examples: ["机器学习导论", "ML_Lec4_决策树", "深度学习", "神经网络基础"], lookId: "ai" },
  { id: "dataScience", label: "数据科学", field: "交叉", aliases: ["数据科学", "大数据", "数据挖掘", "可视化", "数据建模"], examples: ["数据科学基础", "大数据分析", "数据可视化"], lookId: "dataScience" },
  { id: "electrical", label: "电路与电气", field: "工科", aliases: ["电路分析", "电工学", "电路", "电机", "电力系统"], examples: ["电路分析基础", "电机与拖动", "电力系统分析"], lookId: "electrical" },
  { id: "electronics", label: "电子技术", field: "工科", aliases: ["模拟电子", "数字电子", "电子电路", "放大器", "逻辑门"], examples: ["模拟电子技术", "数字电子技术", "放大与逻辑门"], lookId: "electronic" },
  { id: "signals", label: "信号与系统", field: "工科", aliases: ["信号与系统", "数字信号", "傅里叶", "采样"], examples: ["信号与系统复习", "数字信号处理", "傅里叶变换"], lookId: "electronic" },
  { id: "control", label: "自动控制", field: "工科", aliases: ["自动控制", "控制工程", "控制系统", "反馈", "PID"], examples: ["自动控制原理", "控制系统建模", "反馈与 PID"], lookId: "control" },
  { id: "robotics", label: "机器人与智能系统", field: "交叉", aliases: ["机器人", "机器人学", "运动规划", "SLAM", "智能系统"], examples: ["机器人学导论", "运动规划", "SLAM 与导航"], lookId: "robotics" },
  { id: "security", label: "网络与信息安全", field: "工科", aliases: ["信息安全", "网络安全", "密码学", "加密", "安全协议"], examples: ["信息安全基础", "密码学", "网络安全协议"], lookId: "security" },
  { id: "mechanics", label: "理论力学与材料力学", field: "工科", aliases: ["理论力学", "材料力学", "静力学", "动力学", "强度"], examples: ["理论力学复习", "材料力学重点", "静力学与动力学"], lookId: "mechanics" },
  { id: "mechanicalDesign", label: "机械设计", field: "工科", aliases: ["机械设计", "机械原理", "机械制图", "齿轮", "轴承"], examples: ["机械设计基础", "机械制图", "齿轮与轴承"], lookId: "mechanics" },
  { id: "civil", label: "土木工程", field: "工科", aliases: ["土木工程", "结构力学", "混凝土", "钢结构", "岩土"], examples: ["土木工程概论", "结构力学", "混凝土与钢结构"], lookId: "civil" },
  { id: "materials", label: "材料科学与工程", field: "工科", aliases: ["材料科学", "材料工程", "金属材料", "高分子", "复合材料"], examples: ["材料科学基础", "金属材料", "高分子材料"], lookId: "materials" },
  { id: "chemicalEngineering", label: "化学工程", field: "工科", aliases: ["化工原理", "化学工程", "反应工程", "传递过程", "分离工程"], examples: ["化工原理", "反应工程基础", "传递与分离"], lookId: "chemicalEngineering" },
  { id: "environment", label: "环境科学与工程", field: "工科", aliases: ["环境工程", "环境科学", "给排水", "大气污染", "水处理"], examples: ["环境工程导论", "水处理技术", "大气污染控制"], lookId: "environment" },
  { id: "aerospace", label: "航空航天", field: "工科", aliases: ["航空航天", "飞行器", "空气动力学", "推进", "航天"], examples: ["飞行器设计基础", "空气动力学", "航天器推进"], lookId: "aerospace" },
  { id: "surveying", label: "测绘与空间信息", field: "工科", aliases: ["测绘工程", "测量学", "地理信息系统", "GIS", "遥感"], examples: ["测量学基础", "GIS 原理", "遥感与测绘"], lookId: "surveying" },
  { id: "architecture", label: "建筑学", field: "工科", aliases: ["建筑学", "建筑设计", "建筑构造", "城市规划"], examples: ["建筑设计基础", "建筑构造", "城市规划原理"], lookId: "architecture" },
  { id: "astronomy", label: "天文学", field: "理科", aliases: ["天文学", "天体物理", "宇宙", "恒星", "星系"], examples: ["天文学导论", "天体物理", "宇宙与星系"], lookId: "astronomy" },
  { id: "earthScience", label: "地球科学", field: "理科", aliases: ["地球科学", "地球物理", "地壳", "板块"], examples: ["地球科学概论", "地球物理", "地壳与板块"], lookId: "earth" },
  { id: "geography", label: "地理科学", field: "理科", aliases: ["地理科学", "自然地理", "人文地理", "地理"], examples: ["自然地理", "人文地理", "地理科学导论"], lookId: "geography" },
  { id: "geology", label: "地质学", field: "理科", aliases: ["地质学", "矿物", "岩石", "构造地质"], examples: ["地质学基础", "矿物与岩石", "构造地质"], lookId: "geology" },
  { id: "weather", label: "大气科学", field: "理科", aliases: ["大气科学", "气象学", "天气", "气候", "气象"], examples: ["气象学", "天气与气候", "大气科学基础"], lookId: "weather" },
  { id: "marine", label: "海洋科学", field: "理科", aliases: ["海洋科学", "海洋", "海流", "潮汐", "海洋化学"], examples: ["海洋科学导论", "海流与潮汐", "海洋化学"], lookId: "marine" },
  { id: "medicine", label: "基础医学", field: "理科", aliases: ["基础医学", "解剖学", "生理学", "病理学", "医学"], examples: ["人体解剖学", "生理学基础", "病理学"], lookId: "medicine" },
  { id: "language", label: "大学英语", field: "通用", aliases: ["英语", "语文", "阅读", "写作", "语言", "长难句"], examples: ["英语阅读：长难句突破", "大学英语写作", "语文阅读"], lookId: "language" },
];

export const FALLBACK_LOOK_IDS = [
  "books", "files", "notes", "library", "education", "cables", "engineering", "code",
  "cpu", "computer", "network", "algorithm", "math", "statistics", "ai", "language",
  "database", "humanities", "science", "economics", "book", "physics", "chemistry",
  "biology", "medicine", "astronomy", "earth", "geography", "mechanics", "civil",
  "aerospace", "electrical", "electronic", "control", "surveying", "materials",
  "chemicalEngineering", "environment", "biotech", "dataScience", "robotics", "security",
  "logic", "architecture", "navigation", "geology", "weather", "marine",
];

const LOOK_BY_ID = new Map(COURSE_LOOKS.map((look) => [look.id, look]));
export const MATCH_THRESHOLD = 0.14;

type Vector = Map<string, number>;

export function normalizeCourseName(name: string) {
  return name.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function tokenizeCourseName(name: string) {
  const normalized = normalizeCourseName(name);
  const tokens: string[] = [];
  for (const word of normalized.match(/[a-z0-9]{2,}/g) ?? []) tokens.push(`w:${word}`);
  for (const sequence of normalized.match(/[\u3400-\u9fff]+/g) ?? []) {
    if (sequence.length === 1) tokens.push(`c:${sequence}`);
    for (let i = 0; i < sequence.length - 1; i++) tokens.push(`c:${sequence.slice(i, i + 2)}`);
  }
  return tokens;
}

function termFrequency(tokens: string[]) {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  return new Map([...counts].map(([token, count]) => [token, 1 + Math.log(count)]));
}

const subjectDocuments = COURSE_SUBJECTS.map((subject) => tokenizeCourseName([subject.label, ...subject.aliases, ...subject.examples].join(" ")));
const documentFrequency = new Map<string, number>();
for (const tokens of subjectDocuments) {
  for (const token of new Set(tokens)) documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
}
const inverseDocumentFrequency = new Map(
  [...documentFrequency].map(([token, count]) => [token, Math.log((COURSE_SUBJECTS.length + 1) / (count + 1)) + 1]),
);

function vectorize(tokens: string[]): Vector {
  const vector: Vector = new Map();
  for (const [token, tf] of termFrequency(tokens)) {
    vector.set(token, tf * (inverseDocumentFrequency.get(token) ?? 1));
  }
  return vector;
}

function cosineSimilarity(left: Vector, right: Vector) {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (const value of left.values()) leftNorm += value * value;
  for (const value of right.values()) rightNorm += value * value;
  for (const [token, value] of left) dot += value * (right.get(token) ?? 0);
  if (!leftNorm || !rightNorm) return 0;
  return dot / Math.sqrt(leftNorm * rightNorm);
}

const subjectVectors = subjectDocuments.map(vectorize);

export function hashCourseName(name: string) {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function matchCourseLook(name: string) {
  const queryName = name.trim() || "未命名课程";
  const normalized = normalizeCourseName(queryName);
  const tokens = tokenizeCourseName(queryName);
  const queryVector = vectorize(tokens);
  const exactSubject = COURSE_SUBJECTS.find((subject) => [subject.label, ...subject.aliases].some((alias) => normalizeCourseName(alias) === normalized));
  const ranked = COURSE_SUBJECTS.map((subject, index) => ({
    subject,
    score: exactSubject?.id === subject.id ? 1 : cosineSimilarity(queryVector, subjectVectors[index]),
  })).sort((a, b) => b.score - a.score);
  const topMatches = ranked.slice(0, 3);
  const best = topMatches[0];
  const hash = hashCourseName(queryName);
  if (best.score >= MATCH_THRESHOLD) {
    return {
      look: LOOK_BY_ID.get(best.subject.lookId)!,
      subject: best.subject,
      score: best.score,
      topMatches,
      tokens,
      hash,
      fallbackIndex: null,
      method: exactSubject ? "alias" as const : "tfidf" as const,
    };
  }
  const fallbackIndex = hash % FALLBACK_LOOK_IDS.length;
  return {
    look: LOOK_BY_ID.get(FALLBACK_LOOK_IDS[fallbackIndex])!,
    subject: null,
    score: best.score,
    topMatches,
    tokens,
    hash,
    fallbackIndex,
    method: "fallback" as const,
  };
}

export function getCourseLook(name: string): CourseLook {
  return matchCourseLook(name).look;
}
