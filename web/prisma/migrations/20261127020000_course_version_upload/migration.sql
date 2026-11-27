-- 旧链的非空 init 种子实际是直接上传的正文，改为显式 upload 动作
UPDATE "LearnCourseVersion"
SET "action" = 'upload'
WHERE "action" = 'init' AND "words" > 0;