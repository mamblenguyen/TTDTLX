-- Trạng thái quan tâm Zalo OA do n8n báo (API 8): lần đầu quan tâm, lần bỏ quan tâm gần nhất, lần báo gần nhất
ALTER TABLE `zalo_contacts`
  ADD COLUMN `followed_at` DATETIME(3) NULL,
  ADD COLUMN `unfollowed_at` DATETIME(3) NULL,
  ADD COLUMN `follow_updated_at` DATETIME(3) NULL;
