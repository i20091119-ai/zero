-- 조퇴 기록
CREATE TABLE IF NOT EXISTS leaves (
  id                 TEXT PRIMARY KEY,           -- QR 확인용 추측 불가 토큰
  serial             TEXT NOT NULL UNIQUE,       -- 발급번호 YYYYMMDD-NNN
  leave_date         TEXT NOT NULL,              -- YYYY-MM-DD (KST)
  leave_time         TEXT NOT NULL,              -- HH:MM (KST)
  grade              INTEGER NOT NULL,
  class_no           INTEGER NOT NULL,
  student_no         INTEGER NOT NULL,
  name               TEXT NOT NULL,
  reason_type        TEXT NOT NULL,              -- 질병, 병원 진료, 가정 사정, 학교 행사·대회, 기타
  reason_detail      TEXT NOT NULL DEFAULT '',
  guardian_name      TEXT NOT NULL DEFAULT '',
  guardian_relation  TEXT NOT NULL DEFAULT '',
  guardian_contacted INTEGER NOT NULL DEFAULT 0,
  return_method      TEXT NOT NULL DEFAULT '',   -- 보호자 동반 / 단독 귀가 / 기타
  teacher            TEXT NOT NULL DEFAULT '',
  note               TEXT NOT NULL DEFAULT '',
  printed_count      INTEGER NOT NULL DEFAULT 0,
  canceled           INTEGER NOT NULL DEFAULT 0,
  cancel_reason      TEXT NOT NULL DEFAULT '',
  created_at         TEXT NOT NULL               -- ISO8601 UTC
);

CREATE INDEX IF NOT EXISTS idx_leaves_date    ON leaves (leave_date);
CREATE INDEX IF NOT EXISTS idx_leaves_student ON leaves (grade, class_no, student_no);
CREATE INDEX IF NOT EXISTS idx_leaves_name    ON leaves (name);
