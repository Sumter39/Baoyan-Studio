PRAGMA foreign_keys=OFF;

CREATE TABLE "new_LearnChatThread" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "courseId" INTEGER NOT NULL,
    "title" TEXT NOT NULL DEFAULT '新对话',
    "attachments" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LearnChatThread_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "LearnCourse" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO "new_LearnChatThread" ("id", "courseId", "title", "attachments", "createdAt", "updatedAt")
SELECT "id", "courseId", "title", "attachments", "createdAt", "updatedAt"
FROM "LearnChatThread";

DROP TABLE "LearnChatThread";
ALTER TABLE "new_LearnChatThread" RENAME TO "LearnChatThread";

CREATE TABLE "new_LearnChatMessage" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "courseId" INTEGER NOT NULL,
    "contextChapterId" INTEGER,
    "threadId" INTEGER,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "meta" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearnChatMessage_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "LearnCourse" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LearnChatMessage_contextChapterId_fkey" FOREIGN KEY ("contextChapterId") REFERENCES "LearnChapter" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LearnChatMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "LearnChatThread" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO "new_LearnChatMessage" ("id", "courseId", "contextChapterId", "threadId", "role", "content", "meta", "createdAt")
SELECT "id", "courseId", "chapterId", "threadId", "role", "content", "meta", "createdAt"
FROM "LearnChatMessage";

DROP TABLE "LearnChatMessage";
ALTER TABLE "new_LearnChatMessage" RENAME TO "LearnChatMessage";

CREATE INDEX "LearnChatMessage_threadId_id_idx" ON "LearnChatMessage"("threadId", "id");
CREATE INDEX "LearnChatMessage_contextChapterId_id_idx" ON "LearnChatMessage"("contextChapterId", "id");

PRAGMA foreign_keys=ON;
