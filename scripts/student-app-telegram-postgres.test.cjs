// O'quvchi ilovasi Telegram ichida (@Domworkuz_bot): parolsiz kirish, ulash, tabrik, "Darslarim" tugmasi, dars eslatmasi.
// Sun'iy ma'lumot, haqiqiy CRM va Telegram'ga murojaat yo'q.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Pool}=require('pg');
const express=require('express');
const store=require('../server/services/domworkBot/store');
const queue=require('../server/services/domworkBot/queue');
const groups=require('../server/services/domworkGroups');
const app=require('../server/services/domworkBot/studentApp');
const {createHandler}=require('../server/services/domworkBot/handlers');
const {signToken,JWT_SECRET}=require('../server/middleware/auth');
const {sign,TOKEN}=require('./domwork-miniapp.test.cjs');
const url=process.env.PAYROLL_TEST_DATABASE_URL;
if(url){const u=new URL(url);if(u.hostname!=='127.0.0.1'||!/^\/payroll_test_[a-z0-9]+$/.test(u.pathname))throw Error('Only disposable loopback DBs');}
test('student app inside Telegram — synthetic data, no Telegram calls',{skip:!url},async t=>{
 const pool=new Pool({connectionString:url});
 const initData=(id,at=Date.now())=>sign({auth_date:String(Math.floor(at/1000)),user:JSON.stringify({id,first_name:'Tg',username:'u'+id})});
 const closed=new Set();
 const crm={
  findSessionByJti:async jti=>(await pool.query('SELECT * FROM sessions WHERE jti=$1',[jti])).rows[0]||null,
  createSession:s=>pool.query('INSERT INTO sessions(id,user_id,jti,user_agent,ip) VALUES(gen_random_uuid()::text,$1,$2,$3,$4)',[s.userId,s.jti,s.userAgent,s.ip]),
  deleteSessionByJti:jti=>pool.query('DELETE FROM sessions WHERE jti=$1',[jti]),
  getStudentPublicId:async s=>s.serialCode||s.id};
 const jwt=require('jsonwebtoken');
 const web=express();web.use(express.json());
 web.use('/api/student-app',require('../server/routes/studentApp')({pool,crm,token:TOKEN,signToken,jwtSecret:JWT_SECRET,
  gate:{isClosed:async(_,id)=>closed.has(id),MSG:'Kurs yakunlangan'},
  authRequired:(req,res,next)=>{try{req.user=jwt.verify((req.get('Authorization')||'').slice(7),JWT_SECRET);next();}catch{res.status(401).json({error:'x'});}}}));
 web.use('/api/miniapp',require('../server/routes/miniapp')({pool,token:TOKEN,authRequired:(q,r,n)=>n(),getSalesManagerIdForUser:async()=>null}));
 const server=web.listen(0),base=`http://127.0.0.1:${server.address().port}/api`;
 const post=async(path,{id,token,body={},data,ua='Mozilla/5.0 (Linux; Android 14)'}={})=>{
  const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','User-Agent':ua,...(data===null?{}:{'X-Telegram-Init-Data':data??initData(id)}),...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  return {status:r.status,body:await r.json()};
 };
 const login=(id,o={})=>post('/student-app/telegram',{id,...o});
 const linkOf=async id=>(await pool.query('SELECT account_kind,account_id,phone FROM domwork_bot_links WHERE telegram_id=$1',[String(id)])).rows[0];
 const outbox=async tid=>(await pool.query('SELECT unique_key,target_id,role,method,payload FROM domwork_bot_outbox WHERE target_id=$1 ORDER BY not_before,created_at,unique_key',[String(tid)])).rows;
 const tx=fn=>queue.transaction(pool,fn);
 const handler=createHandler({crm:{}});let updateId=1000;
 const bot=(id,message)=>{const update={update_id:++updateId,message:{message_id:1,from:{id,first_name:'Tg'},chat:{id,type:'private'},...message}};return queue.receive(pool,update).then(()=>queue.processOne(pool,handler));};
 const addStudent=(id,name,phone,extra={},cols={})=>pool.query('INSERT INTO students(id,name,phone,subject,extra_data,lesson_day_of_week,lesson_time) VALUES($1,$2,$3,$4,$5,$6,$7)',
  [id,name,phone,cols.subject||'russian',JSON.stringify({passwordHash:'hash',paidAmount:100,login:phone,...extra}),cols.day??1,'19:00']);
 const settings=async()=>(await store.settings(pool)).data;
 try{
  await pool.query(`CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,phone TEXT,disabled_at TIMESTAMPTZ);
   CREATE TABLE hr_employees(id TEXT PRIMARY KEY,name TEXT,login TEXT,role TEXT,status TEXT,lang TEXT,dual_role BOOLEAN,phone TEXT);
   CREATE TABLE user_sales_manager_links(user_id TEXT PRIMARY KEY,manager_id TEXT);
   CREATE TABLE students(id TEXT PRIMARY KEY,name TEXT,phone TEXT,subject TEXT,extra_data JSONB,teacher_id TEXT,assistant_teacher_id TEXT,group_name TEXT,lesson_day_of_week INTEGER,lesson_time TEXT,lesson_duration INTEGER);
   CREATE TABLE leads(id TEXT PRIMARY KEY,name TEXT NOT NULL,phone TEXT DEFAULT '',phone2 TEXT DEFAULT '',email TEXT DEFAULT '',manager_id TEXT DEFAULT '',
    source TEXT,language TEXT NOT NULL,date TEXT,external_id TEXT,status TEXT,lead_type TEXT,comments TEXT DEFAULT '[]',attachments TEXT DEFAULT '[]',
    created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW(),deleted_at TIMESTAMPTZ,extra_data JSONB DEFAULT '{}');
   CREATE TABLE lead_audit(id BIGSERIAL PRIMARY KEY,lead_id TEXT,action TEXT,actor_id TEXT,actor_name TEXT,snapshot JSONB,created_at TIMESTAMPTZ DEFAULT NOW());
   CREATE TABLE sessions(id TEXT,user_id TEXT,jti TEXT PRIMARY KEY,user_agent TEXT DEFAULT '',ip TEXT DEFAULT '',created_at TIMESTAMPTZ DEFAULT NOW(),last_seen TIMESTAMPTZ DEFAULT NOW());
   CREATE TABLE mobile_content(singleton INTEGER PRIMARY KEY,data JSONB);CREATE TABLE json_data(key TEXT PRIMARY KEY,data JSONB);
   CREATE TABLE student_lesson_progress(student_id TEXT PRIMARY KEY,data JSONB,updated_at TIMESTAMPTZ DEFAULT NOW());
   INSERT INTO users VALUES('admin','Boss','admin@x','admin','+998901111111',NULL);`);
  await addStudent('old','Aziza Eski','+998901000001');
  await groups.initSchema(pool);await store.initSchema(pool);
  await pool.query(`UPDATE domwork_bot_settings SET data=data||'{"funnelEnabled":true,"remindersEnabled":true}'::jsonb WHERE singleton=1`);

  await t.test('launch: students that already exist are never congratulated; the lesson reminder switch is on once',async()=>{
   assert.equal((await pool.query("SELECT welcome FROM domwork_student_app WHERE student_id='old'")).rows[0].welcome,'skipped');
   assert.equal((await settings()).lessonReminderEnabled,true);
   await pool.query(`UPDATE domwork_bot_settings SET data=data||'{"lessonReminderEnabled":false}'::jsonb WHERE singleton=1`);
   await addStudent('mid','Oraliq','+998901000009');await store.initSchema(pool); // server qayta ishga tushdi
   assert.equal((await settings()).lessonReminderEnabled,false);
   assert.equal((await pool.query("SELECT 1 FROM domwork_student_app WHERE student_id='mid'")).rows.length,0);
   await pool.query("DELETE FROM students WHERE id='mid'");
   await pool.query(`UPDATE domwork_bot_settings SET data=data||'{"lessonReminderEnabled":true}'::jsonb WHERE singleton=1`);
  });
  await t.test('no signature, a forged user or stale data never opens an account',async()=>{
   await pool.query("INSERT INTO domwork_bot_links(telegram_id,account_kind,account_id,phone) VALUES('9001','student','old','998901000001')");
   assert.equal((await login(9001,{data:null})).status,401);
   assert.equal((await login(0,{data:initData(1).replace('%22id%22%3A1','%22id%22%3A9001')})).status,401);
   assert.equal((await login(0,{data:initData(9001,Date.now()-25*3600000)})).status,401);
   assert.equal((await pool.query('SELECT COUNT(*) FROM sessions')).rows[0].count,'0');
  });
  let token;
  await t.test('a linked student enters without a password; reopening keeps the same session',async()=>{
   const a=await login(9001);assert.equal(a.status,200);assert.equal(a.body.state,'ok');token=a.body.token;
   assert.deepEqual({id:a.body.student.id,name:a.body.student.name,lang:a.body.student.lang},{id:'old',name:'Aziza Eski',lang:'russian'});
   const payload=jwt.verify(token,JWT_SECRET);assert.equal(payload.id,'old');assert.equal(payload.role,'student');
   assert.ok(!JSON.stringify(a.body).includes('hash'));
   const s=(await pool.query('SELECT user_id,user_agent FROM sessions')).rows;assert.equal(s.length,1);assert.match(s[0].user_agent,/^\[Telegram\] Mozilla/);
   const b=await login(9001,{token});assert.equal(b.body.keep,true);assert.equal(b.body.token,undefined);
   assert.equal((await pool.query('SELECT COUNT(*) FROM sessions')).rows[0].count,'1');
   assert.equal((await pool.query("SELECT opens FROM domwork_student_app WHERE student_id='old'")).rows[0].opens,2);
  });
  await t.test('a token about to expire is replaced; at most two Telegram sessions stay, other devices are untouched',async()=>{
   await crm.createSession({userId:'old',jti:'web',userAgent:'Chrome',ip:''});
   const near=jwt.sign({id:'old',role:'student',jti:'near'},JWT_SECRET,{expiresIn:'3h'});await crm.createSession({userId:'old',jti:'near',userAgent:'[Telegram] x',ip:''});
   const r=await login(9001,{token:near});assert.ok(r.body.token);assert.equal(await crm.findSessionByJti('near'),null);
   for(let i=0;i<4;i++)await login(9001);
   const agents=(await pool.query("SELECT user_agent FROM sessions WHERE user_id='old'")).rows.map(x=>x.user_agent);
   assert.equal(agents.filter(x=>x.startsWith('[Telegram]')).length,2);assert.ok(agents.includes('Chrome'));
  });
  await t.test('a stolen or foreign token does not help another Telegram account',async()=>{
   await addStudent('s2','Bekzod','+998901000002');await pool.query("INSERT INTO domwork_bot_links(telegram_id,account_kind,account_id,phone) VALUES('9002','student','s2','998901000002')");
   const r=await login(9002,{token});assert.equal(r.body.student.id,'s2');assert.ok(r.body.token);
  });
  await t.test('frozen student may enter like with a password; a finished course shows the closed screen',async()=>{
   await pool.query(`UPDATE students SET extra_data=extra_data||'{"frozen":true}'::jsonb WHERE id='s2'`);
   assert.equal((await login(9002)).body.state,'ok');
   closed.add('s2');const r=await login(9002);assert.deepEqual(r.body,{state:'closed',message:'Kurs yakunlangan'});closed.delete('s2');
   await pool.query(`UPDATE students SET extra_data=extra_data-'frozen' WHERE id='s2'`);
  });
  await t.test('guests, leads with an unverified phone and staff get no account',async()=>{
   assert.deepEqual((await login(9100)).body,{state:'unlinked',staff:false,lead:false});
   // Landing formasida boshqa o'quvchining raqami yozilgan lid: raqam tasdiqlanmagan.
   await pool.query("INSERT INTO leads(id,name,phone,language,status) VALUES('L1','Begona','+998901000002','russian','tolov-yopildi')");
   await pool.query("INSERT INTO domwork_bot_links(telegram_id,account_kind,account_id,phone) VALUES('9101','lead','L1','')");
   await pool.query("INSERT INTO domwork_bot_visitors(telegram_id,first_name,lead_id,phone,phone_purpose) VALUES('9101','Begona','L1','998901000002','call:typed')");
   const r=await login(9101);assert.equal(r.body.state,'unlinked');assert.equal(r.body.lead,true);assert.equal((await linkOf(9101)).account_kind,'lead');
   await pool.query("INSERT INTO domwork_bot_links(telegram_id,account_kind,account_id,phone) VALUES('9102','user','admin','998901111111')");
   assert.equal((await login(9102)).body.staff,true);
  });
  await t.test('a lead who shared a verified contact becomes a student: linked automatically, never over another Telegram',async()=>{
   await pool.query("INSERT INTO domwork_bot_visitors(telegram_id,first_name,phone,phone_purpose) VALUES('9103','Dilnoza','998901000003','call')");
   assert.equal((await login(9103)).body.state,'unlinked');
   await addStudent('s3','Dilnoza Karimova','+998 90 100 00 03');
   const r=await login(9103);assert.equal(r.body.student.id,'s3');assert.deepEqual(await linkOf(9103),{account_kind:'student',account_id:'s3',phone:'998901000003'});
   await pool.query("INSERT INTO domwork_bot_visitors(telegram_id,first_name,phone,phone_purpose) VALUES('9104','Ikkinchi','998901000003','call')");
   assert.equal((await login(9104)).body.state,'unlinked');assert.equal(await linkOf(9104),undefined);
  });
  await t.test('new student gets one congratulation with the app button, then the menu and the chat button',async()=>{
   await tx(db=>app.welcomeNew(db));await tx(db=>app.welcomeNew(db));
   const rows=await outbox(9103),hello=rows.find(x=>x.unique_key==='student-welcome:s3:app');
   assert.match(hello.payload.text,/Tabriklaymiz, Dilnoza! Siz Domwork o‘quvchisisiz/);assert.equal(hello.role,'student');
   assert.deepEqual(hello.payload.reply_markup.inline_keyboard[0][0].web_app,{url:'https://myhomework.uz/student/v2/?tg=1'});
   assert.match(hello.payload.reply_markup.inline_keyboard[1][0].url,/Domwork\.apk$/);
   const menu=rows.find(x=>x.unique_key==='student-welcome:s3:menu').payload.reply_markup.keyboard;
   assert.deepEqual(menu[0],[{text:'📚 Darslarim',style:'primary'}]);assert.equal(menu.flat().length,9);
   const button=rows.filter(x=>x.method==='setChatMenuButton');assert.equal(button.length,1);
   assert.deepEqual(button[0].payload.menu_button,{type:'web_app',text:'Darslarim',web_app:{url:'https://myhomework.uz/student/v2/?tg=1'}});
   assert.equal(rows.filter(x=>x.unique_key.startsWith('student-welcome')).length,2);
   assert.equal((await outbox(9001)).filter(x=>x.unique_key.startsWith('student-welcome')).length,0);
  });
  await t.test('student whose Telegram is not verified is asked to confirm the phone; no account data is sent',async()=>{
   await pool.query("INSERT INTO leads(id,name,phone,language,status) VALUES('L4','Jasur Lid','+998901000004','russian','tolov-yopildi')");
   await pool.query("INSERT INTO domwork_bot_links(telegram_id,account_kind,account_id,phone) VALUES('9105','lead','L4','')");
   await pool.query("INSERT INTO domwork_bot_visitors(telegram_id,first_name,lead_id) VALUES('9105','Jas','L4')");
   await addStudent('s4','Jasur Toshmatov','+998901000004',{leadRef:{lang:'russian',id:'L4'}});
   await tx(db=>app.welcomeNew(db));await tx(db=>app.welcomeNew(db));
   const rows=await outbox(9105);assert.equal(rows.length,1);assert.match(rows[0].payload.text,/Tabriklaymiz, Jas!/);assert.ok(!/Toshmatov|998/.test(JSON.stringify(rows[0].payload)));
   assert.equal((await login(9105)).body.state,'unlinked');
   // "Raqamimni yuborish": kontakt botga keladi, shundan keyin ilova ochiladi.
   await bot(9105,{contact:{user_id:9105,phone_number:'998901000004'}});
   assert.equal((await login(9105)).body.student.id,'s4');
   const after=await outbox(9105);assert.ok(after.some(x=>x.payload.reply_markup?.inline_keyboard?.[0]?.[0]?.web_app));assert.ok(after.some(x=>x.method==='setChatMenuButton'));
  });
  await t.test('the app learns why a shared phone did not work',async()=>{
   await bot(9106,{text:'/start'});await bot(9106,{contact:{user_id:9106,phone_number:'998909999999'}});
   const first=(await login(9106)).body;assert.equal(first.problem,'not-found');assert.ok(Math.abs(Date.now()-first.problemAt)<60000);
   await bot(9106,{contact:{user_id:9106,phone_number:'998909999999'}}); // qayta bosdi: javob yangi ekani vaqtidan bilinadi
   assert.ok((await login(9106)).body.problemAt>first.problemAt);
   await bot(9107,{text:'/start'});await bot(9107,{contact:{user_id:9107,phone_number:'998901000003'}}); // s3 boshqa Telegramga ulangan
   assert.match((await login(9107)).body.problem,/boshqa Telegram/);assert.equal(await linkOf(9107),undefined);
   await bot(9108,{contact:{user_id:1,phone_number:'998901000001'}}); // begona kontakt
   assert.equal((await login(9108)).body.state,'unlinked');
  });
  await t.test('password login inside Telegram links the account once; busy Telegram or student is never replaced',async()=>{
   await addStudent('s5','Malika','+79990000005');await crm.createSession({userId:'s5',jti:'pw',userAgent:'x',ip:''});
   const pw=jwt.sign({id:'s5',role:'student',jti:'pw'},JWT_SECRET,{expiresIn:'7d'});
   assert.equal((await post('/student-app/telegram/link',{id:9110})).status,401);
   assert.equal((await post('/student-app/telegram/link',{id:9110,token:pw,data:null})).status,401);
   const r=await post('/student-app/telegram/link',{id:9110,token:pw});assert.deepEqual(r.body,{ok:true,linked:true});
   assert.equal((await login(9110)).body.student.id,'s5');
   assert.equal((await post('/student-app/telegram/link',{id:9110,token:pw})).body.linked,true);
   const mine=await outbox(9110);assert.equal(mine.filter(x=>/Tabriklaymiz/.test(x.payload.text||'')).length,1);assert.ok(!/Ilovaga qayting/.test(JSON.stringify(mine)));
   await tx(db=>app.welcomeNew(db));assert.equal((await outbox(9110)).filter(x=>x.unique_key.startsWith('student-welcome')).length,0);
   assert.equal((await post('/student-app/telegram/link',{id:9111,token:pw})).status,409); // o'quvchi boshqa Telegramda
   await addStudent('s6','Nodir','+79990000006');await crm.createSession({userId:'s6',jti:'pw6',userAgent:'x',ip:''});
   const pw6=jwt.sign({id:'s6',role:'student',jti:'pw6'},JWT_SECRET,{expiresIn:'7d'});
   assert.equal((await post('/student-app/telegram/link',{id:9102,token:pw6})).status,409); // xodim Telegrami
   assert.equal((await linkOf(9102)).account_kind,'user');
   // Xodim Telegramida parol bilan kirilgan o'quvchi ochiq qoladi; ikki farzandli oilada qo'lda tanlangan hisob ham.
   assert.equal((await login(9102,{token:pw6})).body.student.id,'s6');
   assert.equal((await login(9110,{token:pw6,body:{manual:true}})).body.student.id,'s6');
   assert.equal((await login(9110,{token:pw6})).body.student.id,'s5');
  });
  await t.test('bot: «Darslarim» answers with an app button; /ilova works for anyone; existing linked students get the chat button quietly',async()=>{
   await tx(db=>app.backfillMenus(db));await tx(db=>app.backfillMenus(db));
   let rows=await outbox(9001);assert.equal(rows.length,1);assert.equal(rows[0].method,'setChatMenuButton');
   await bot(9001,{text:'📚 Darslarim'});
   rows=await outbox(9001);assert.equal(rows.filter(x=>x.method==='setChatMenuButton').length,1);const m=rows.filter(x=>x.method==='sendMessage').at(-1);
   assert.deepEqual(m.payload.reply_markup.inline_keyboard[0][0],{text:'📚 Darslarimni ochish',style:'primary',web_app:{url:'https://myhomework.uz/student/v2/?tg=1'}});
   await bot(9120,{text:'/ilova'});rows=await outbox(9120);assert.equal(rows.length,1);assert.ok(rows[0].payload.reply_markup.inline_keyboard[0][0].web_app);assert.equal(rows[0].role,'');
  });
  await t.test('10:00 reminder: only on video days, for an unfinished video lesson, at most three times per lesson',async()=>{
   const lessons=Array.from({length:8},(_,i)=>({id:'l'+(i+1),courseId:'c',name:(i+1)+'-dars'}));
   const content=Object.fromEntries(lessons.map(l=>[l.id,{videoUrl:'https://v',vocabulary:Array(22).fill({}),homeworkParts:[{id:'a',kind:'matching',title:'x'},{id:'b',kind:'pronunciation',title:'y'}]}]));
   await pool.query('INSERT INTO mobile_content VALUES(1,$1)',[JSON.stringify({courses:[{id:'c',lang:'russian'}],lessons,lessonContents:content})]);
   await pool.query("INSERT INTO json_data VALUES('liveGrades','{}')");
   const full={videoWatch:true,slidesWatch:true,vocabList:true,vocabPractice:true,homeworkParts:{a:true}};
   const progress=n=>JSON.stringify(Object.fromEntries(lessons.slice(0,n).map(l=>[l.id,full])));
   await pool.query('INSERT INTO student_lesson_progress(student_id,data) VALUES($1,$2),($3,$4)',['old',progress(6),'s2',progress(7)]);
   const s=await settings(),at=(date,hour=10)=>({clock:{date,hour,minute:1,day:new Date(date+'T00:00:00Z').getUTCDay()||7},now:new Date(date+'T05:01:00Z')});
   const run=(x,over={})=>tx(db=>app.remindLessons(db,{...s,...over},x.clock,x.now));
   const mine=async()=>(await outbox(9001)).filter(x=>x.unique_key.startsWith('lesson-open'));
   assert.equal(await run(at('2027-01-04')),0); // dushanba — jonli dars kuni
   assert.equal(await run(at('2027-01-05',11)),0);assert.equal(await run(at('2027-01-05'),{lessonReminderEnabled:false}),0);
   await run(at('2027-01-05'));await run(at('2027-01-05'));
   let rows=await mine();assert.equal(rows.length,1);assert.equal(rows[0].payload.text,'Aziza, <b>7-dars</b> ochiq: video, 22 ta so‘z va vazifa.');
   assert.deepEqual(rows[0].payload.reply_markup.inline_keyboard[0][0],{text:'▶️ 7-darsni ochish',style:'primary',web_app:{url:'https://myhomework.uz/student/v2/dars/l7?tg=1'}});
   assert.equal((await outbox(9002)).filter(x=>x.unique_key.startsWith('lesson-open')).length,0); // videodarsi tugagan, navbat jonli darsda
   await run(at('2027-01-07'));await run(at('2027-01-09'));await run(at('2027-01-12'));assert.equal((await mine()).length,3);
   await pool.query("UPDATE student_lesson_progress SET data=$1 WHERE student_id='s2'",[JSON.stringify({...JSON.parse(progress(6)),l7:{vocabList:true}})]);
   await run(at('2027-01-14'));const second=(await outbox(9002)).filter(x=>x.unique_key.startsWith('lesson-open'));
   assert.equal(second.length,1);assert.match(second[0].payload.text,/7-dars<\/b> tugallanmagan/);assert.equal((await mine()).length,3);
  });
  await t.test('an active student who taps the old lead lesson goes to the main app and is not counted as a lead',async()=>{
   assert.deepEqual((await post('/miniapp/open',{id:9001})).body,{studentApp:true});
   assert.equal((await pool.query("SELECT 1 FROM domwork_miniapp_progress WHERE telegram_id='9001'")).rows.length,0);
   const lead=await post('/miniapp/open',{id:9130});assert.equal(lead.status,200);assert.equal(lead.body.studentApp,undefined);
  });
 }finally{server.close();await pool.end();}
});
