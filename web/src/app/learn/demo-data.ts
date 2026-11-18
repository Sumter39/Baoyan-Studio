/** 课程学习演示数据（前端原型）：不读库、不调用大模型；掌握状态与复习排期均为静态演示口径 */

export type MasteryState = "mastered" | "learning" | "new";

export type DemoPoint = {
  id: string;
  title: string;
  oneLiner: string;
  bullets: string[];
  confuse: string;
  /** 前置知识点 id（点击跳转）；缺省时不渲染前置格 */
  prereqId?: string;
  mastery: MasteryState;
  /** 掌握判定依据（知识卡上 tooltip 展示） */
  masteryBasis: string;
  source: { file: string; page: number; snippet: string; highlight: string };
};

export type DemoSec = {
  id: string;
  title: string;
  points: DemoPoint[];
};

export type DemoChapter = {
  id: string;
  title: string;
  summary: string;
  sections: DemoSec[];
};

export type DemoQuestionType = "单选" | "多选" | "填空" | "简答";

export type DemoQuestion = {
  id: string;
  pointId: string;
  type: DemoQuestionType;
  stem: string;
  options?: string[];
  /** 单选为选项下标，多选为下标数组 */
  answer?: number | number[];
  /** 填空题关键词（宽松匹配，输入包含任一即算对） */
  keywords?: string[];
  keyPoints?: string[];
  explanation: string;
  page: number;
};

export type DemoAttempt = {
  questionId: string;
  correct: boolean;
  when: string;
};

/** 复习队列项：普通闪卡或关联到某道到期错题的知识点 */
export type DemoReviewItem = {
  pointId: string;
  dueLabel: string;
  wrongQuestionId?: string;
};

export type DemoCitation = {
  pointId: string;
  label: string;
  page: number;
  /** 引用对应的原文片段（hover 展示） */
  snippet: string;
};

export type DemoQa = {
  id: string;
  role: "user" | "assistant";
  text: string;
  citations?: DemoCitation[];
  /** 回复附带的动作直达（如「考考我」→ 去自测） */
  action?: "quiz";
};

/** 课件文件类型：阅读器按 kind 渲染 PDF 页卡或 PPTX 幻灯 */
export type DemoFileKind = "pdf" | "pptx";

export type DemoCourse = {
  id: string;
  name: string;
  school: string;
  major: string;
  status: "ready" | "outline";
  updated: string;
  files: { name: string; pages: number; kind: DemoFileKind }[];
  chapters: DemoChapter[];
  questions: DemoQuestion[];
  attempts: DemoAttempt[];
  review: DemoReviewItem[];
  qa: DemoQa[];
};

/** 跨课程的学习统计（演示口径） */
export const demoStudy = {
  streak: 12,
  weekHeat: [2, 3, 5, 4, 1, 2, 0],
};

export const demoCourses: DemoCourse[] = [
  {
    id: "1",
    name: "数据结构与算法",
    school: "示例大学",
    major: "计算机科学与技术 · 学硕",
    status: "ready",
    updated: "3 天前",
    files: [
      { name: "数据结构课件-01绪论.pdf", pages: 24, kind: "pdf" },
      { name: "数据结构课件-02线性表.pdf", pages: 36, kind: "pdf" },
      { name: "数据结构课件-03树与图.pdf", pages: 42, kind: "pdf" },
      { name: "数据结构课件-04排序.pdf", pages: 20, kind: "pdf" },
      { name: "数据结构专题-排序算法串讲.pptx", pages: 12, kind: "pptx" },
    ],
    chapters: [
      {
        id: "c1",
        title: "线性表",
        summary: "顺序存储与链式存储的取舍，栈、队列的典型应用与边界条件。",
        sections: [
          {
            id: "s1",
            title: "1.1 线性表的存储",
            points: [
              {
                id: "p1",
                title: "顺序表与链表的取舍",
                oneLiner: "顺序表随机访问 O(1)、插入删除 O(n)；链表相反。",
                bullets: [
                  "查询密集、数据量稳定时用顺序表",
                  "频繁在中间插入删除时用链表",
                  "链表每个结点有指针开销，缓存局部性差",
                ],
                confuse: "头插法建表得到逆序链表，尾插法保持原序",
                mastery: "mastered",
                masteryBasis: "复习记得 ×2 · 自测答对",
                source: {
                  file: "数据结构课件-02线性表.pdf",
                  page: 12,
                  snippet:
                    "顺序表支持按下标随机访问，时间复杂度 O(1)；在第 i 个位置插入或删除元素需移动元素，平均移动 n/2 个。链表插入删除只需修改相邻结点的指针，但按下标访问需要从头遍历。",
                  highlight: "平均移动 n/2 个",
                },
              },
            ],
          },
          {
            id: "s2",
            title: "1.2 栈与队列",
            points: [
              {
                id: "p2",
                title: "栈与递归的对应关系",
                oneLiner: "递归调用的现场保存本质上就是一个系统栈。",
                bullets: [
                  "函数调用压栈保存返回地址与局部变量",
                  "递归深度过大导致栈溢出",
                  "尾递归可改写为循环以消除栈增长",
                ],
                confuse: "递归与栈的转换方向：手工模拟递归时先压后序",
                mastery: "mastered",
                masteryBasis: "复习记得 ×2",
                source: {
                  file: "数据结构课件-02线性表.pdf",
                  page: 27,
                  snippet:
                    "系统用栈保存函数调用的返回地址、参数和局部变量。递归函数每深入一层就压入一个栈帧，返回时弹出，因此递归的深度受栈空间限制。",
                  highlight: "每深入一层就压入一个栈帧",
                },
              },
              {
                id: "p3",
                title: "循环队列的判空与判满",
                oneLiner: "少用一个存储单元，用 (rear+1)%n == front 判满。",
                bullets: [
                  "front == rear 判空",
                  "(rear+1)%n == front 判满，牺牲一个空位",
                  "队列长度 = (rear-front+n)%n",
                ],
                confuse: "判满条件与长度公式中 n 的取值（容量还是最大下标）",
                mastery: "learning",
                masteryBasis: "复习记得 ×1 · 还差一次稳定回忆",
                source: {
                  file: "数据结构课件-02线性表.pdf",
                  page: 33,
                  snippet:
                    "为区分队空与队满，循环队列通常少用一个元素空间：队空条件为 front==rear，队满条件为 (rear+1)%MaxSize==front。",
                  highlight: "(rear+1)%MaxSize==front",
                },
              },
            ],
          },
        ],
      },
      {
        id: "c2",
        title: "树与二叉树",
        summary: "二叉树遍历、二叉搜索树性质与平衡调整的基本思路。",
        sections: [
          {
            id: "s3",
            title: "2.1 二叉树遍历",
            points: [
              {
                id: "p4",
                title: "三种遍历的递归定义",
                oneLiner: "先序根左右、中序左根右、后序左右根。",
                bullets: [
                  "先序第一个结点是根",
                  "中序序列可区分左右子树",
                  "后序最后一个结点是根",
                ],
                confuse: "由先序+中序还原二叉树时，左右子树区间的切分",
                mastery: "mastered",
                masteryBasis: "自测答对 · 复习记得 ×1",
                source: {
                  file: "数据结构课件-03树与图.pdf",
                  page: 9,
                  snippet:
                    "先序遍历的顺序为根、左子树、右子树；中序遍历为左子树、根、右子树；后序遍历为左子树、右子树、根。三种遍历的递归结构相同，区别仅在访问根的时机。",
                  highlight: "区别仅在访问根的时机",
                },
              },
              {
                id: "p5",
                title: "二叉搜索树的性质",
                oneLiner: "左子树全部小于根、右子树全部大于根，中序序列递增。",
                bullets: [
                  "查找、插入、删除平均 O(log n)",
                  "退化成链时最坏 O(n)",
                  "删除有两个孩子的结点用后继替换",
                ],
                confuse: "删除结点时用前驱还是后继替换，两种都可但要保持一致",
                prereqId: "p4",
                mastery: "mastered",
                masteryBasis: "复习记得 ×3",
                source: {
                  file: "数据结构课件-03树与图.pdf",
                  page: 17,
                  snippet:
                    "二叉搜索树中，任一结点左子树的所有关键字小于该结点，右子树的所有关键字大于该结点，因此中序遍历得到递增序列。",
                  highlight: "中序遍历得到递增序列",
                },
              },
            ],
          },
        ],
      },
      {
        id: "c3",
        title: "图",
        summary: "图的存储结构选择，以及最短路与拓扑排序的适用条件。",
        sections: [
          {
            id: "s4",
            title: "3.1 图的存储",
            points: [
              {
                id: "p6",
                title: "邻接矩阵与邻接表",
                oneLiner: "稠密图用矩阵，稀疏图用邻接表。",
                bullets: [
                  "矩阵空间 O(n²)，判断两点相邻 O(1)",
                  "邻接表空间 O(n+e)，遍历邻点高效",
                  "无向图矩阵对称，可只存一半",
                ],
                confuse: "邻接表中边结点数量的计算（无向图每条边存两次）",
                mastery: "mastered",
                masteryBasis: "自测答对 · 复习记得 ×2",
                source: {
                  file: "数据结构课件-03树与图.pdf",
                  page: 31,
                  snippet:
                    "邻接矩阵适合稠密图，可在 O(1) 时间判断两顶点是否相邻；邻接表适合稀疏图，空间与边数成正比，但判断相邻需遍历链表。",
                  highlight: "空间与边数成正比",
                },
              },
              {
                id: "p7",
                title: "Dijkstra 算法的适用条件",
                oneLiner: "只适用于非负权图，每次贪心确定一个最短距离。",
                bullets: [
                  "贪心基础：已确定的最短距离不会再变小",
                  "负权边会破坏该假设，应改用 Bellman-Ford",
                  "配合优先队列可达 O((n+e)log n)",
                ],
                confuse: "Dijkstra 与 Prim 的相似结构，区别在于距离定义",
                prereqId: "p6",
                mastery: "learning",
                masteryBasis: "上次自测答错 · 已入错题",
                source: {
                  file: "数据结构课件-03树与图.pdf",
                  page: 38,
                  snippet:
                    "Dijkstra 算法每轮从未确定集合中选出距离最小的顶点，并以其为基础松弛邻边。该过程要求边权非负，否则已确定的距离可能被后续路径更新。",
                  highlight: "要求边权非负",
                },
              },
            ],
          },
        ],
      },
      {
        id: "c4",
        title: "排序",
        summary: "比较类排序的时间复杂度、稳定性与典型应用。",
        sections: [
          {
            id: "s5",
            title: "4.1 快速排序",
            points: [
              {
                id: "p8",
                title: "快速排序的分治与退化",
                oneLiner: "以基准划分左右区间，平均 O(n log n)，有序输入且取端点基准时退化为 O(n²)。",
                bullets: [
                  "划分过程原地交换，平均空间 O(log n)",
                  "不稳定排序",
                  "随机化或三数取中可缓解退化",
                ],
                confuse: "划分后基准的最终位置与递归区间边界",
                mastery: "new",
                masteryBasis: "尚未开始 · 复习一次「记得」后计入进度",
                source: {
                  file: "数据结构课件-04排序.pdf",
                  page: 6,
                  snippet:
                    "快速排序通过一趟划分将序列分为两部分，左侧不大于基准、右侧不小于基准。当每次划分极不均衡时，递归深度退化为 n，时间复杂度升至 O(n²)。",
                  highlight: "时间复杂度升至 O(n²)",
                },
              },
            ],
          },
        ],
      },
    ],
    questions: [
      {
        id: "q1",
        pointId: "p1",
        type: "单选",
        stem: "下列场景中，最适合使用链表而不是顺序表的是？",
        options: [
          "需要频繁按下标随机读取元素",
          "主要在尾部追加元素",
          "需要频繁在序列中间插入和删除",
          "数据量固定且只做只读遍历",
        ],
        answer: 2,
        explanation:
          "链表在已知位置插入删除只需改指针，O(1)；顺序表需要移动元素，平均 O(n)。随机读取则相反。",
        page: 12,
      },
      {
        id: "q2",
        pointId: "p4",
        type: "单选",
        stem: "对二叉搜索树进行中序遍历，得到的序列具有什么性质？",
        options: ["无序序列", "递增序列", "递减序列", "与插入顺序相同"],
        answer: 1,
        explanation: "中序顺序为左子树、根、右子树，结合 BST 的大小关系可得全局递增。",
        page: 17,
      },
      {
        id: "q3",
        pointId: "p7",
        type: "简答",
        stem: "简述 Dijkstra 算法为什么不能处理负权边。",
        keyPoints: [
          "算法贪心地认为已确定的距离不会再被更新",
          "负权边可能让后发现的路径更短，破坏贪心前提",
          "含负权边时应改用 Bellman-Ford",
        ],
        explanation:
          "Dijkstra 每轮选出距离最小的未确定顶点并认为其最短距离已确定；负权边会使该假设失效。",
        page: 38,
      },
      {
        id: "q4",
        pointId: "p6",
        type: "多选",
        stem: "关于图的存储结构，下列说法正确的有？",
        options: [
          "邻接矩阵判断两点是否相邻为 O(1)",
          "邻接表的空间与边数成正比",
          "邻接矩阵的空间为 O(n+e)",
          "无向图的邻接表中每条边存两次",
        ],
        answer: [0, 1, 3],
        explanation: "邻接矩阵的空间是 O(n²)，与边数无关；其余说法均正确。",
        page: 31,
      },
      {
        id: "q5",
        pointId: "p3",
        type: "填空",
        stem: "循环队列少用一个存储单元判满：队满条件为 (rear + 1) % ____ == front。",
        keywords: ["maxsize", "容量", "max_size"],
        explanation: "少用一个单元后，MaxSize 即容量；判满条件为 (rear+1)%MaxSize==front。",
        page: 33,
      },
    ],
    attempts: [
      { questionId: "q2", correct: true, when: "3 天前" },
      { questionId: "q1", correct: false, when: "2 天前" },
      { questionId: "q4", correct: true, when: "昨天" },
      { questionId: "q3", correct: false, when: "昨天" },
      { questionId: "q5", correct: false, when: "今天" },
    ],
    review: [
      { pointId: "p8", dueLabel: "今天" },
      { pointId: "p1", dueLabel: "明天", wrongQuestionId: "q1" },
      { pointId: "p3", dueLabel: "明天" },
      { pointId: "p2", dueLabel: "3 天后" },
      { pointId: "p7", dueLabel: "4 天后", wrongQuestionId: "q3" },
    ],
    qa: [
      { id: "qa1", role: "user", text: "顺序表和链表到底怎么选？" },
      {
        id: "qa2",
        role: "assistant",
        text: "看操作分布：查询密集、数据量稳定用顺序表（随机访问 O(1)）；频繁在中间插入删除用链表（改指针 O(1)，但按下标访问要遍历）。",
        citations: [
          {
            pointId: "p1",
            label: "1.1 顺序表与链表的取舍",
            page: 12,
            snippet: "顺序表支持按下标随机访问，时间复杂度 O(1)；……链表插入删除只需修改相邻结点的指针。",
          },
        ],
      },
      { id: "qa3", role: "user", text: "Dijkstra 为什么不能处理负权边？" },
      {
        id: "qa4",
        role: "assistant",
        text: "它每轮贪心确定一个最短距离；负权边可能让之后发现的路径更短，贪心前提失效，含负权边时应改用 Bellman-Ford。",
        citations: [
          {
            pointId: "p7",
            label: "3.1 Dijkstra 算法的适用条件",
            page: 38,
            snippet: "该过程要求边权非负，否则已确定的距离可能被后续路径更新。",
          },
        ],
      },
    ],
  },
  {
    id: "2",
    name: "操作系统",
    school: "示例大学",
    major: "计算机科学与技术 · 学硕",
    status: "outline",
    updated: "昨天",
    files: [{ name: "操作系统课件-进程与内存.pdf", pages: 58, kind: "pdf" }],
    chapters: [
      {
        id: "c1",
        title: "进程管理",
        summary: "进程与线程的区别，死锁的产生条件与处理策略。",
        sections: [
          {
            id: "s1",
            title: "1.1 进程与线程",
            points: [
              {
                id: "p1",
                title: "进程与线程的区别",
                oneLiner: "进程是资源分配单位，线程是 CPU 调度单位，同进程线程共享地址空间。",
                bullets: [
                  "进程有独立地址空间，线程共享",
                  "线程切换开销小于进程切换",
                  "线程崩溃可能影响同进程其他线程",
                ],
                confuse: "「资源分配单位」与「调度单位」的归属",
                mastery: "mastered",
                masteryBasis: "复习记得 ×2 · 自测答对",
                source: {
                  file: "操作系统课件-进程与内存.pdf",
                  page: 8,
                  snippet:
                    "进程是系统进行资源分配和调度的基本单位；引入线程后，线程成为 CPU 调度的基本单位，进程则作为资源分配的基本单位。",
                  highlight: "线程成为 CPU 调度的基本单位",
                },
              },
            ],
          },
          {
            id: "s2",
            title: "1.2 死锁",
            points: [
              {
                id: "p2",
                title: "死锁的四个必要条件",
                oneLiner: "互斥、占有并等待、不可剥夺、循环等待，四者同时成立才可能死锁。",
                bullets: [
                  "破坏任一条件即可预防死锁",
                  "资源有序分配用于破坏循环等待",
                  "死锁检测与恢复属于事后策略",
                ],
                confuse: "必要条件与充分条件的区别：四条件同时成立只是可能死锁",
                prereqId: "p1",
                mastery: "learning",
                masteryBasis: "复习记得 ×1 · 上次自测答错",
                source: {
                  file: "操作系统课件-进程与内存.pdf",
                  page: 21,
                  snippet:
                    "产生死锁的四个必要条件为：互斥条件、请求并保持条件、不可剥夺条件和循环等待条件。只要破坏其中任意一个，死锁就不会发生。",
                  highlight: "破坏其中任意一个",
                },
              },
            ],
          },
        ],
      },
      {
        id: "c2",
        title: "内存管理",
        summary: "分页与分段的组织方式、地址转换与碎片问题。",
        sections: [
          {
            id: "s3",
            title: "2.1 分页与分段",
            points: [
              {
                id: "p3",
                title: "分页与分段的区别",
                oneLiner: "分页是物理划分、大小固定；分段是逻辑划分、长度可变。",
                bullets: [
                  "页表完成页号到物理块的映射",
                  "段表记录段长与基址，便于共享与保护",
                  "分页产生内部碎片，分段产生外部碎片",
                ],
                confuse: "内部碎片与外部碎片的归属（页内 / 段间）",
                mastery: "learning",
                masteryBasis: "上次自测答错 · 已入错题",
                source: {
                  file: "操作系统课件-进程与内存.pdf",
                  page: 40,
                  snippet:
                    "分页存储管理将内存划分为大小相等的块，按页为单位分配，存在内部碎片；分段按程序逻辑单位划分，段长可变，容易产生外部碎片。",
                  highlight: "分页产生内部碎片",
                },
              },
            ],
          },
        ],
      },
    ],
    questions: [
      {
        id: "q1",
        pointId: "p1",
        type: "单选",
        stem: "在引入线程的操作系统中，CPU 调度的基本单位是？",
        options: ["进程", "线程", "程序", "作业"],
        answer: 1,
        explanation: "引入线程后，进程是资源分配单位，线程是 CPU 调度单位。",
        page: 8,
      },
      {
        id: "q2",
        pointId: "p3",
        type: "简答",
        stem: "分页和分段分别产生什么类型的碎片？为什么？",
        keyPoints: [
          "分页产生内部碎片：最后一页通常装不满",
          "分段产生外部碎片：段长不定，段间空隙难以利用",
          "分页大小固定便于管理，分段符合程序逻辑便于共享",
        ],
        explanation: "分页按固定大小分配，最后一页浪费内部空间；分段按逻辑长度分配，段之间留下不连续的小块。",
        page: 40,
      },
      {
        id: "q3",
        pointId: "p2",
        type: "多选",
        stem: "下列做法中，能破坏死锁形成条件的有？",
        options: [
          "资源有序分配，破坏循环等待",
          "进程一次性申请全部所需资源，破坏占有并等待",
          "死锁发生后再检测并恢复",
          "缩短进程持有资源的时间",
        ],
        answer: [0, 1],
        explanation: "检测与恢复属于事后策略，不破坏形成条件；缩短持锁时间不能保证破坏任一必要条件。",
        page: 21,
      },
      {
        id: "q4",
        pointId: "p2",
        type: "填空",
        stem: "死锁的四个必要条件：互斥、占有并等待、不可剥夺、____。",
        keywords: ["循环等待"],
        explanation: "四个必要条件是互斥、占有并等待、不可剥夺、循环等待。",
        page: 21,
      },
    ],
    attempts: [
      { questionId: "q1", correct: true, when: "今天" },
      { questionId: "q2", correct: false, when: "昨天" },
      { questionId: "q3", correct: false, when: "2 天前" },
    ],
    review: [
      { pointId: "p2", dueLabel: "今天", wrongQuestionId: "q3" },
      { pointId: "p3", dueLabel: "明天", wrongQuestionId: "q2" },
      { pointId: "p1", dueLabel: "3 天后" },
    ],
    qa: [
      { id: "qa1", role: "user", text: "进程和线程最本质的区别是什么？" },
      {
        id: "qa2",
        role: "assistant",
        text: "进程是资源分配单位，有独立地址空间；线程是 CPU 调度单位，同进程线程共享地址空间，切换开销更小。",
        citations: [
          {
            pointId: "p1",
            label: "1.1 进程与线程的区别",
            page: 8,
            snippet: "引入线程后，线程成为 CPU 调度的基本单位，进程则作为资源分配的基本单位。",
          },
        ],
      },
      { id: "qa3", role: "user", text: "死锁的四个必要条件，破坏哪个最常用？" },
      {
        id: "qa4",
        role: "assistant",
        text: "互斥、占有并等待、不可剥夺、循环等待四者同时成立才可能死锁。工程上最常用资源有序分配来破坏循环等待。",
        citations: [
          {
            pointId: "p2",
            label: "1.2 死锁的四个必要条件",
            page: 21,
            snippet: "只要破坏其中任意一个，死锁就不会发生。",
          },
        ],
      },
    ],
  },
];

export function courseById(id: string) {
  return demoCourses.find((c) => c.id === id);
}

export function findPoint(course: DemoCourse, id: string) {
  for (const chapter of course.chapters) {
    for (const section of chapter.sections) {
      const point = section.points.find((p) => p.id === id);
      if (point) return { chapter, section, point };
    }
  }
  return null;
}

export function flatPoints(course: DemoCourse) {
  return course.chapters.flatMap((chapter) =>
    chapter.sections.flatMap((section) =>
      section.points.map((point) => ({ chapter, section, point })),
    ),
  );
}

export function courseStats(course: DemoCourse) {
  const points = flatPoints(course);
  const wrong = wrongQuestions(course.questions, course.attempts).length;
  return {
    chapters: course.chapters.length,
    points: points.length,
    pages: course.files.reduce((n, f) => n + f.pages, 0),
    mastered: points.filter((p) => p.point.mastery === "mastered").length,
    learning: points.filter((p) => p.point.mastery === "learning").length,
    wrong,
  };
}

/** 错题本 = 最近一次作答答错的题（不单独存错题表，由作答记录派生） */
export function wrongQuestions(questions: DemoQuestion[], attempts: DemoAttempt[]) {
  const last = new Map<string, boolean>();
  for (const a of attempts) last.set(a.questionId, a.correct);
  return questions.filter((q) => last.get(q.id) === false);
}
