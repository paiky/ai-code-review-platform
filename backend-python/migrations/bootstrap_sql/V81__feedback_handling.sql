ALTER TABLE review_item_feedbacks ADD COLUMN record_only TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE review_item_feedbacks ADD COLUMN handling_version INT NOT NULL DEFAULT 0;
