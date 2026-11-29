-- One row split in two parts that add up to its amount (-4590), and one split in three (-2500).
INSERT INTO transaction_parts (user_id,transaction_id,seq,amount_cents,category) VALUES ('u-aino','t-01',0,-3000,'groceries');
INSERT INTO transaction_parts (user_id,transaction_id,seq,amount_cents,category) VALUES ('u-aino','t-01',1,-1590,'restaurants');
INSERT INTO transaction_parts (user_id,transaction_id,seq,amount_cents,category) VALUES ('u-aino','t-04',0,-1500,'restaurants');
INSERT INTO transaction_parts (user_id,transaction_id,seq,amount_cents,category) VALUES ('u-aino','t-04',1,-700,'groceries');
INSERT INTO transaction_parts (user_id,transaction_id,seq,amount_cents,category) VALUES ('u-aino','t-04',2,-300,'subscriptions');
