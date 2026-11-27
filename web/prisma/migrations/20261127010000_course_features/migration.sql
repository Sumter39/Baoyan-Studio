-- 课件生成元数据
ALTER TABLE "LearnFile" ADD COLUMN "meta" JSONB;
ALTER TABLE "LearnFile" ADD COLUMN "generatedAt" DATETIME;

-- 课程主页状态
ALTER TABLE "LearnCourse" ADD COLUMN "pinned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LearnCourse" ADD COLUMN "archivedAt" DATETIME;

-- 跨浏览器偏好
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- 题集
CREATE TABLE "LearnQuestion" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "courseId" INTEGER NOT NULL,
    "chapterId" INTEGER,
    "sourceVersionId" INTEGER,
    "sourceChapterTitle" TEXT NOT NULL DEFAULT '',
    "sourceQuote" TEXT NOT NULL DEFAULT '',
    "type" TEXT NOT NULL,
    "stem" TEXT NOT NULL,
    "options" JSONB,
    "answer" JSONB NOT NULL,
    "explanation" TEXT NOT NULL DEFAULT '',
    "difficulty" INTEGER NOT NULL DEFAULT 2,
    "tags" JSONB,
    "source" TEXT NOT NULL DEFAULT 'ai',
    "sourceRunId" TEXT,
    "sourceThreadId" INTEGER,
    "fingerprint" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LearnQuestion_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "LearnCourse" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LearnQuestion_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "LearnChapter" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "LearnPracticeSession" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "courseId" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "filter" JSONB,
    "questionIds" JSONB NOT NULL,
    "total" INTEGER NOT NULL DEFAULT 0,
    "correct" INTEGER NOT NULL DEFAULT 0,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    CONSTRAINT "LearnPracticeSession_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "LearnCourse" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "LearnAttempt" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "sessionId" INTEGER,
    "questionId" INTEGER NOT NULL,
    "answer" JSONB NOT NULL,
    "correct" BOOLEAN NOT NULL,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearnAttempt_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "LearnPracticeSession" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LearnAttempt_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "LearnQuestion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "LearnWrongState" (
    "questionId" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "courseId" INTEGER NOT NULL,
    "wrongCount" INTEGER NOT NULL DEFAULT 0,
    "correctStreak" INTEGER NOT NULL DEFAULT 0,
    "lastWrongAt" DATETIME,
    "lastCorrectAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'active',
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LearnWrongState_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "LearnQuestion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LearnWrongState_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "LearnCourse" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "LearnFavorite" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "courseId" INTEGER NOT NULL,
    "questionId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearnFavorite_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "LearnCourse" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LearnFavorite_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "LearnQuestion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "LearnQuestion_courseId_chapterId_status_idx" ON "LearnQuestion"("courseId", "chapterId", "status");
CREATE INDEX "LearnQuestion_sourceRunId_idx" ON "LearnQuestion"("sourceRunId");
CREATE UNIQUE INDEX "LearnQuestion_courseId_fingerprint_key" ON "LearnQuestion"("courseId", "fingerprint");
CREATE INDEX "LearnPracticeSession_courseId_startedAt_idx" ON "LearnPracticeSession"("courseId", "startedAt");
CREATE INDEX "LearnAttempt_questionId_createdAt_idx" ON "LearnAttempt"("questionId", "createdAt");
CREATE UNIQUE INDEX "LearnAttempt_sessionId_questionId_key" ON "LearnAttempt"("sessionId", "questionId");
CREATE INDEX "LearnWrongState_courseId_status_lastWrongAt_idx" ON "LearnWrongState"("courseId", "status", "lastWrongAt");
CREATE INDEX "LearnFavorite_courseId_createdAt_idx" ON "LearnFavorite"("courseId", "createdAt");
CREATE UNIQUE INDEX "LearnFavorite_questionId_key" ON "LearnFavorite"("questionId");
