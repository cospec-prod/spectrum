-- SAMPLE DATA FOR LOCAL TESTING ONLY. Do not run on the live database:
-- these counsellors are made up. Add real, verified counsellors through the admin API.
INSERT OR IGNORE INTO counsellors (id,name,role,kind,years,languages,price,rating,bio,slots,created_at) VALUES
 ('co_demo1','Dr Ananya Rao (sample)','Clinical psychologist','personal',9,'English, Hindi',120000,4.9,'Sample profile for testing.','["Today 7 pm","Tomorrow 11 am","Sat 4 pm"]',1766000000000),
 ('co_demo2','Kabir Mehta (sample)','Relationship counsellor','relationship',11,'English, Hindi',150000,4.9,'Sample profile for testing.','["Today 9 pm","Sun 10 am"]',1766000000000),
 ('co_demo3','Sana Qureshi (sample)','Career coach','career',7,'English, Urdu',80000,4.8,'Sample profile for testing.','["Tomorrow 6 pm","Fri 8 pm"]',1766000000000);
