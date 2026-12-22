-- Starter community spaces so Connect isn't empty on day one.
INSERT INTO conversations (id, kind, space_id, created_at) VALUES
 ('c_sp_newhere','space','sp_newhere',1766000000000),
 ('c_sp_comingout','space','sp_comingout',1766000000000),
 ('c_sp_books','space','sp_books',1766000000000),
 ('c_sp_food','space','sp_food',1766000000000),
 ('c_sp_fitness','space','sp_fitness',1766000000000),
 ('c_sp_work','space','sp_work',1766000000000),
 ('c_sp_fashion','space','sp_fashion',1766000000000),
 ('c_sp_faith','space','sp_faith',1766000000000);
INSERT INTO spaces (id, name, description, emoji, color, conv_id, created_at) VALUES
 ('sp_newhere','New here','Say hi, ask anything, find your first plan.','👋','#ff4fa3','c_sp_newhere',1766000000000),
 ('sp_comingout','Coming out','A gentle space to talk about coming out, at any pace.','🌱','#3ddc84','c_sp_comingout',1766000000000),
 ('sp_books','Book club','One book a month, one chai-fuelled discussion.','📚','#3ee0ff','c_sp_books',1766000000000),
 ('sp_food','Foodies','Street food walks, rooftop dinners and recipes.','🍜','#ffb03c','c_sp_food',1766000000000),
 ('sp_fitness','Move together','Walks, runs, yoga and gym buddies.','🏃','#d4ff3a','c_sp_fitness',1766000000000),
 ('sp_work','Queer at work','Careers, jobs, workplace advice and referrals.','💼','#6b8cff','c_sp_work',1766000000000),
 ('sp_fashion','Serve looks','Fits, thrift hauls, drag and designers.','👗','#b69cff','c_sp_fashion',1766000000000),
 ('sp_faith','Faith and meaning','Spirituality, meditation and life lessons. All paths welcome.','🕊️','#ffd23c','c_sp_faith',1766000000000);
