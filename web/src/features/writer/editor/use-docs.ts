import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { toast } from "@/lib/toast";
import { clearDraft, saveDraft } from "@/lib/draft-store";
import { canonDocDiffers, diffDocBlocks } from "@/lib/doc-html";
import { deleteDoc as deleteDocRequest, docAction, restoreDoc, saveDoc } from "@/lib/writer/client";
import { type ChatMsg } from "@/lib/ai/agent/types";
import { assetUrl, type SessionChip } from "@/components/chat/composer";
import { fileUrl } from "@/components/preview/file-preview";
import { parseAttachments, toView } from "@/lib/ai/session-attachments-shared";
import {
  ACTION_LABEL,
  defaultTitle,
  sceneMeta,
  INTERVIEW_DURATIONS,
  INTERVIEW_LANGS,
  clampInterviewSpeed,
  type CommitRow,
  type DocRow,
  type WriterSceneKey,
} from "@/lib/writer";

type DocSessionsDeps = {
  savedIdRef: { current: number | null };
  headRef: { current: { docId: number; commitId: number | null } | null };
  pendingRestoreRef: { current: WriterSceneKey | null };
  savedId: number | null;
  scene: WriterSceneKey;
  sceneKey: string;
  meta: { needAdvisor: boolean; needTarget: boolean };
  advisor: { name: string } | null;
  target: { school: string } | null;
  major: { majorName?: string; majorCode?: string } | null;
  advisorId: number | null;
  targetId: number | null;
  majorId: number | null;
  title: string;
  content: string;
  messages: ChatMsg[];
  commits: CommitRow[] | null;
  headId: number | null;
  docs: DocRow[] | null;
  docEditing: boolean;
  docDirty: boolean;
  speed: Record<"中文" | "英文", number>;
  duration: string;
  language: string;
  role: string;
  recommenderTitle: string;
  recommender: string;
  level: string;
  expIds: number[];
  awdIds: number[];
  approved: string[];
  toolFacts: string;
  effectiveMailIds: number[];
  useMaterials: boolean;
  useMajorCascade: boolean;
  spectateId: number | null;
  rememberDoc: (docScene: string, id: number) => void;
  loadDocs: (retry?: number) => void;
  loadCommits: (docId: number) => void;
  setScene: Dispatch<SetStateAction<WriterSceneKey>>;
  setAdvisorId: Dispatch<SetStateAction<number | null>>;
  setTargetId: Dispatch<SetStateAction<number | null>>;
  setTitle: Dispatch<SetStateAction<string>>;
  setTitleDirty: Dispatch<SetStateAction<boolean>>;
  setContent: Dispatch<SetStateAction<string>>;
  setSavedId: Dispatch<SetStateAction<number | null>>;
  setMessages: Dispatch<SetStateAction<ChatMsg[]>>;
  setExpIds: Dispatch<SetStateAction<number[]>>;
  setAwdIds: Dispatch<SetStateAction<number[]>>;
  setMailIds: Dispatch<SetStateAction<number[] | null>>;
  setMajorId: Dispatch<SetStateAction<number | null>>;
  setSelSchool: Dispatch<SetStateAction<string>>;
  setSelCollege: Dispatch<SetStateAction<string>>;
  setSelMajorSchool: Dispatch<SetStateAction<string>>;
  setSelMajorCollege: Dispatch<SetStateAction<string>>;
  setApproved: Dispatch<SetStateAction<string[]>>;
  setToolFacts: Dispatch<SetStateAction<string>>;
  setDuration: Dispatch<SetStateAction<string>>;
  setLanguage: Dispatch<SetStateAction<string>>;
  setSpeed: Dispatch<SetStateAction<Record<"中文" | "英文", number>>>;
  setRole: Dispatch<SetStateAction<string>>;
  setRecommenderTitle: Dispatch<SetStateAction<string>>;
  setRecommender: Dispatch<SetStateAction<string>>;
  setLevel: Dispatch<SetStateAction<string>>;
  setCommits: Dispatch<SetStateAction<CommitRow[] | null>>;
  setHeadId: Dispatch<SetStateAction<number | null>>;
  setSessionChips: Dispatch<SetStateAction<SessionChip[]>>;
};

export function useDocSessions(deps: DocSessionsDeps) {
  const {
    savedIdRef,
    headRef,
    pendingRestoreRef,
    savedId,
    scene,
    meta,
    advisor,
    target,
    major,
    advisorId,
    targetId,
    majorId,
    title,
    content,
    messages,
    commits,
    headId,
    docs,
    docEditing,
    docDirty,
    speed,
    duration,
    language,
    role,
    recommenderTitle,
    recommender,
    level,
    expIds,
    awdIds,
    approved,
    toolFacts,
    effectiveMailIds,
    useMaterials,
    useMajorCascade,
    spectateId,
    rememberDoc,
    loadDocs,
    loadCommits,
    setSessionChips,
    setScene,
    setAdvisorId,
    setTargetId,
    setTitle,
    setTitleDirty,
    setContent,
    setSavedId,
    setMessages,
    setExpIds,
    setAwdIds,
    setMailIds,
    setMajorId,
    setSelSchool,
    setSelCollege,
    setSelMajorSchool,
    setSelMajorCollege,
    setApproved,
    setToolFacts,
    setDuration,
    setLanguage,
    setSpeed,
    setRole,
    setRecommenderTitle,
    setRecommender,
    setLevel,
    setCommits,
    setHeadId,
  } = deps;
  // —— 保存 / 加载 / 删除 / 新建 ——
  const save = async (): Promise<boolean> => {
    if (!content.trim()) return false;
    // 手动编辑入档：连续编辑算同一次——上一条消息已是本事件行且 HEAD 还是编辑节点时复用它，
    // 服务端把新内容并进 HEAD；正文与 HEAD 规范块序列相同（改了又改回）则不插行，图谱也不出节点。
    // 连续编辑合并为一个图谱节点：紧邻的上一次编辑已插过标记行时不再重复（一次连续编辑 = 一节点 = 一标记）
    const headCommit = (commits ?? []).find((c) => c.id === headId);
    const headContent = headCommit?.content;
    // 有无 diff 与加减数同源：都按规范块序列的块级 diff 判定/计算，随请求上送服务端存储
    const changed = headContent == null || canonDocDiffers(headContent, content);
    const lastMsg = messages[messages.length - 1];
    const consecutive =
      changed && lastMsg?.role === "system" && lastMsg.content === "邮件已手动编辑" && headCommit?.action === "save";
    const msgs: ChatMsg[] = changed && !consecutive
      ? [...messages, { role: "system", at: new Date().toISOString(), content: "邮件已手动编辑" }]
      : messages;
    // diff 基线：并入连续编辑 = 该编辑链开始前的版本（HEAD 编辑节点的父），否则 = HEAD
    const baseCommit =
      consecutive && headCommit?.parentId != null
        ? (commits ?? []).find((c) => c.id === headCommit.parentId)
        : headCommit;
    const hunks = baseCommit ? diffDocBlocks(baseCommit.content, content) : [];
    const res = await saveDoc({
      id: savedId,
      scene,
      title: title || defaultTitle(scene, {
        advisorName: advisor?.name,
        school: target?.school,
        majorName: major?.majorName || major?.majorCode || undefined,
        recommender: recommender || undefined,
      }),
      content,
      messages: msgs,
      messageIndex: changed ? msgs.slice(-40).length - 1 : undefined,
      patch: hunks,
      additions: hunks.filter((h) => h.type === "add").length,
      deletions: hunks.filter((h) => h.type === "del").length,
      recordCommit: changed,
      facts: {
        expIds: useMaterials ? expIds : [],
        awdIds: useMaterials ? awdIds : [],
        mailIds: scene === "reply" ? effectiveMailIds : [],
        majorId: useMajorCascade ? majorId : undefined,
        approved,
        toolFacts,
        duration,
        language,
        speed,
        role,
        recommender,
        recommenderTitle,
        level,
      },
      advisorId: meta.needAdvisor ? advisorId : null,
      targetId: meta.needTarget ? targetId : null,
    });
    if (res.ok) {
      toast.success("邮件已保存");
      // 落库后草稿即过时，清掉
      if (savedId !== null) void clearDraft(`statement-doc-${savedId}`);
      setMessages(msgs);
      savedIdRef.current = res.doc.id;
      setSavedId(res.doc.id);
      rememberDoc(res.doc.scene, res.doc.id);
      void loadDocs();
      void loadCommits(res.doc.id);
      return true;
    }
    toast.error(res.error ?? "保存失败");
    return false;
  };

  // —— 切换会话/板块时的未保存改动：存为草稿（服务端专用草稿库，不进正文与版本链），
  //     回到该会话时静默载入并回到编辑态（savedId effect）——既不默认丢失也不默认入档 ——
  const stashDraft = () => {
    if (savedId === null || !docEditing || !docDirty) return;
    void saveDraft(`statement-doc-${savedId}`, { content });
    toast("未保存的修改已存为草稿", { duration: 4000 });
  };


  const loadDoc = (d: DocRow) => {
    // 显式载入（点击/自动落会话）即恢复意图终结：此后 scene 以本会话为准
    pendingRestoreRef.current = null;
    // 此刻 content 还是旧会话的：先把未保存改动存为草稿，再替换（回到该会话时由 savedId effect 静默恢复）
    stashDraft();
    const next = sceneMeta(d.scene).key;
    setScene(next);
    // 会话载入同步对齐 URL，避免旧导航晚到把最后一次场景选择改回去。
    if (new URLSearchParams(window.location.search).get("scene") !== next) {
      window.history.replaceState(null, "", `/statement?scene=${next}`);
    }
    rememberDoc(next, d.id);
    setAdvisorId(d.advisorId);
    setTargetId(d.targetId);
    setTitle(d.title);
    setTitleDirty(true);
    setContent(d.content);
    savedIdRef.current = d.id;
    headRef.current = null;
    setSavedId(d.id);
    void loadCommits(d.id);
    const rawMsgs = JSON.parse(d.messages || "[]") as unknown;
    const msgs: ChatMsg[] = Array.isArray(rawMsgs)
      ? (rawMsgs as ChatMsg[]).filter(
          (m: ChatMsg) => m && (m.role === "user" || m.role === "assistant" || m.role === "system") && typeof m.content === "string",
        )
      : [];
    // 会话附件栏 + 历史气泡显图：aKeys 是消息级附件标识，存活的图片条目展开成 asset URL（清空的省略）
    const entries = parseAttachments(d.attachments);
    const entryByKey = new Map(entries.map((e) => [e.key, e]));
    setSessionChips(toView(entries));
    setMessages(
      msgs.map((m) => {
        if (m.role !== "user" || !m.aKeys?.length) return m;
        const imgs = m.aKeys
          .filter((k) => k.image && !entryByKey.get(k.key)?.cleared)
          .map((k) => (k.assetPath ? assetUrl(k.assetPath) : k.id != null ? fileUrl(k.id) : null))
          .filter((u): u is string => !!u);
        return imgs.length ? { ...m, images: imgs } : m;
      }),
    );
    const f = JSON.parse(d.facts || "{}");
    setExpIds(f.expIds ?? []);
    setAwdIds(f.awdIds ?? []);
    setMailIds(Array.isArray(f.mailIds) ? (f.mailIds as number[]).filter(Number.isInteger) : null);
    setMajorId(typeof f.majorId === "number" ? f.majorId : null);
    setSelMajorSchool("");
    setSelMajorCollege("");
    setApproved(f.approved ?? []);
    setToolFacts(typeof f.toolFacts === "string" ? f.toolFacts : "");
    if (typeof f.duration === "string" && INTERVIEW_DURATIONS.includes(f.duration)) setDuration(f.duration);
    if (typeof f.language === "string" && INTERVIEW_LANGS.includes(f.language)) setLanguage(f.language);
    if (f.speed && typeof f.speed === "object") {
      const zh = Number((f.speed as Record<string, unknown>)["中文"]);
      const en = Number((f.speed as Record<string, unknown>)["英文"]);
      setSpeed((p) => ({
        中文: Number.isFinite(zh) ? clampInterviewSpeed(zh) : p["中文"],
        英文: Number.isFinite(en) ? clampInterviewSpeed(en) : p["英文"],
      }));
    }
    // 身份/职称/层次允许自定义（下拉可采纳输入值），恢复时非空才覆盖（新会话四框从空开始）
    if (typeof f.role === "string" && f.role.trim()) setRole(f.role);
    if (typeof f.recommenderTitle === "string" && f.recommenderTitle.trim()) setRecommenderTitle(f.recommenderTitle);
    if (typeof f.recommender === "string") setRecommender(f.recommender);
    if (typeof f.level === "string" && f.level.trim()) setLevel(f.level);
  };

  const deleteDoc = async (id: number) => {
    await deleteDocRequest(id);
    if (savedId === id) {
      savedIdRef.current = null;
      headRef.current = null;
      setSavedId(null);
    }
    void loadDocs();
  };

  // 存档：会话从侧栏消失，只在 AI 中心存档管理可见/恢复（恢复不经侧栏）
  const archiveDoc = async (id: number) => {
    await docAction(id, "archive");
    void loadDocs();
  };

  // 行内重命名：列表条目直接改标题；若正在编辑当前会话，顶栏标题同步
  const renameDoc = async (id: number, title: string) => {
    const t = title.trim();
    if (!t) return;
    await docAction(id, "rename", { title: t });
    if (savedId === id) {
      setTitle(t);
      setTitleDirty(true);
    }
    void loadDocs();
  };

  const pinDoc = async (id: number, pin: boolean) => {
    await docAction(id, pin ? "pin" : "unpin");
    void loadDocs();
  };

  const newDoc = () => {
    if (spectateId !== null) return; // 观战中不允许开新对话（等生成结束自动退出观战）
    stashDraft();
    localStorage.removeItem(`statement-doc-${scene}`);
    setContent("");
    savedIdRef.current = null;
    headRef.current = null;
    setSavedId(null);
    setCommits(null);
    setHeadId(null);
    setMessages([]);
    setSessionChips([]);
    setApproved([]);
    setToolFacts("");
    setExpIds([]);
    setAwdIds([]);
    setMailIds(null);
    setTitleDirty(false);
    // 新对话不继承任何目标：右侧学校/学院/导师与目标院校全部清空，由用户重新选
    setAdvisorId(null);
    setSelSchool("");
    setSelCollege("");
    setSelMajorSchool("");
    setSelMajorCollege("");
    setMajorId(null);
    setTargetId(null);
    setRole("");
    setRecommenderTitle("");
    setRecommender("");
    setLevel("");
    setTitle(defaultTitle(scene, {}));
  };

  // 进入某板块（首进 / 换场景）自动落到该板块的最近一条未存档会话；没有历史就给全新空会话
  // （级联同样清空）。仅在场景变化时动作：清单刷新（置顶/重命名/生成落库）不打扰当前会话，
  // 「开启新对话」后的空会话因此得以保留。
  const prevSceneRef = useRef<WriterSceneKey | null>(null);
  useEffect(() => {
    if (!docs) return;
    // 挂载恢复意图还没落地（当帧 scene 仍是旧值——hydration 期 setScene 被吞）：先把 scene 推向
    // 意图场景并等下一帧，绝不用旧场景抢跑「自动落最近会话」
    if (pendingRestoreRef.current !== null && pendingRestoreRef.current !== scene) {
      setScene(pendingRestoreRef.current);
      return;
    }
    if (pendingRestoreRef.current !== null && pendingRestoreRef.current === scene) pendingRestoreRef.current = null;
    // 连点时 URL 可能已走到下一场景；旧 render 的自动落会话不能把 URL 写回旧场景。
    const urlScene = new URLSearchParams(window.location.search).get("scene");
    if (urlScene && sceneMeta(urlScene).key !== scene) return;
    const sceneChanged = prevSceneRef.current !== scene;
    prevSceneRef.current = scene;
    if (!sceneChanged) return;
    const cur = savedId !== null ? docs.find((d) => d.id === savedId) : undefined;
    if (cur && cur.scene === scene) return;
    // 刷新后 savedId 为空：优先回到记住的那条（ls 按场景存当前会话 id），没有再落「最近一条」
    const rememberedId = Number(localStorage.getItem(`statement-doc-${scene}`) ?? 0) || null;
    const remembered = rememberedId
      ? docs.find((d) => d.id === rememberedId && d.scene === scene && !d.archivedAt)
      : undefined;
    const latest = docs
      .filter((d) => d.scene === scene && !d.archivedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (remembered) loadDoc(remembered);
    else if (latest) loadDoc(latest);
    else newDoc();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, docs]);

  // —— 版本图谱：恢复正文到目标节点（对话不动，恢复本身也记一条 commit）——
  /** 恢复目标的展示文案：顺恢复链找到内容源头——源头是编辑节点写「编辑」，
      是对话/初始节点写生成指令；取不到就返回 null（不兜底塞内容） */
  const restoreTargetText = (c: CommitRow): string | null => {
    let node = c;
    while (node.action === "restore" && node.parentId != null) {
      const p = (commits ?? []).find((x) => x.id === node.parentId);
      if (!p) break;
      node = p;
    }
    if (node.action === "save") return ACTION_LABEL.save;
    if (node.messageIndex != null) {
      const user = messages[node.messageIndex - 1];
      if (user?.role === "user" && user.content.trim()) {
        const text = user.content.replace(/\s+/g, " ").trim();
        return text.length > 42 ? `${text.slice(0, 42)}…` : text;
      }
    }
    return null;
  };
  const restoreCommit = async (c: CommitRow) => {
    if (!savedId) return;
    // 恢复入档：对话里插一条事件行并挂到恢复节点（对比框 = 恢复前 → 恢复到的版本）。
    // 加减数与 patch 由客户端按规范块序列算好上送；恢复到内容一致的版本 = 无 diff，HEAD 指回目标即可不记节点
    const head = (commits ?? []).find((x) => x.id === headId);
    const hunks = diffDocBlocks(head?.content ?? "", c.content);
    const msgs: ChatMsg[] = [...messages, { role: "system", at: new Date().toISOString(), content: "邮件已恢复" }];
    const res = await restoreDoc(
      savedId,
      c.id,
      { patch: hunks, additions: hunks.filter((h) => h.type === "add").length, deletions: hunks.filter((h) => h.type === "del").length },
      msgs,
      msgs.slice(-40).length - 1,
    );
    if (res.ok && res.unchanged) {
      void loadCommits(savedId); // 内容一致：HEAD 指回目标即可（图谱上不新增节点）
      return;
    }
    if (res.ok) {
      setContent(res.doc.content);
      setMessages(msgs);
      void clearDraft(`statement-doc-${savedId}`); // 恢复覆盖了未保存草稿，作废
      void loadDocs();
      void loadCommits(savedId);
    } else {
      toast.error(res.error ?? "恢复失败");
    }
  };

  // 图谱节点跳回产出该版的那轮对话
  const jumpToMessage = (index: number) => {
    document.querySelector(`[data-mi="${index}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return { save, stashDraft, loadDoc, deleteDoc, archiveDoc, renameDoc, pinDoc, newDoc, restoreTargetText, restoreCommit, jumpToMessage };
}
