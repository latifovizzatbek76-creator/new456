
const express = require('express');
const cors    = require('cors');
const fs      = require('fs');
const path    = require('path');
const TG      = require('node-telegram-bot-api');
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const { v4: uuid } = require('uuid');

const app = express();
app.use(cors());
app.use(express.json());

const BOT_TOKEN  = process.env.BOT_TOKEN  || '8689660532:AAHIM02AE0B7tEn3yz3j44_h1-55PrtYEpo';
const ADMIN_ID   = process.env.ADMIN_ID   || '7943361979';
const SECRET     = process.env.SECRET     || 'bekmedia2024';
const PAYME_ID   = process.env.PAYME_ID   || '64abec0fe4e564c98284a599';
const PAYME_KEY  = process.env.PAYME_KEY  || 'wEA&fZWxW#N5BHB4DNGP#WzQ8C@28ZW5zZEc';
const PORT       = process.env.PORT       || 3000;
const FB_APP_ID  = process.env.FB_APP_ID  || '2178808456246842';
const FB_SECRET  = process.env.FB_SECRET  || '915cf01f3d113bc932677d84f4f93e25';
const APP_URL    = process.env.APP_URL    || ''+(APP_URL)+'';
const DB_FILE    = path.join(__dirname, 'data.json');

// ── DATABASE ──────────────────────────────────
function rdb() {
  try { return JSON.parse(fs.readFileSync(DB_FILE,'utf8')); } catch(e){}
  return { users:[], integrations:[], leads:[], transactions:[], uid:1, iid:1, lid:1, tid:1 };
}
function wdb(d) { fs.writeFileSync(DB_FILE, JSON.stringify(d,null,2)); }

const DB = {
  addUser(o) {
    const d = rdb();
    const u = {
      id:d.uid++, ...o,
      token: uuid().replace(/-/g,'').slice(0,20),
      plan:'free', plan_leads:1000, plan_used:0, plan_expires:null,
      balance:0, tg_id:null, tg_connected:false, status:'active',
      leads_today:0, leads_week:0, leads_month:0, leads_total:0,
      created_at: new Date().toISOString()
    };
    d.users.push(u); wdb(d); return u;
  },
  getUser(f,v)     { return rdb().users.find(u => u[f]===v) || null; },
  updateUser(id,o) {
    const d=rdb(), i=d.users.findIndex(u=>u.id===id);
    if(i>=0){ d.users[i]={...d.users[i],...o}; wdb(d); return d.users[i]; }
    return null;
  },
  allUsers() { return rdb().users; },
  safe(u) { if(!u)return null; const{password:_,...s}=u; return s; },

  addInteg(o) {
    const d=rdb();
    const it={id:d.iid++,...o, webhook_token:uuid().replace(/-/g,'').slice(0,24),
      status:'active', leads_today:0, leads_total:0, last_lead:null,
      created_at:new Date().toISOString()};
    d.integrations.push(it); wdb(d); return it;
  },
  getInteg(f,v)     { return rdb().integrations.find(i=>i[f]===v)||null; },
  updateInteg(id,o) { const d=rdb(),i=d.integrations.findIndex(x=>x.id===id); if(i>=0){d.integrations[i]={...d.integrations[i],...o};wdb(d);} },
  userIntegs(uid)   { return rdb().integrations.filter(i=>i.user_id===uid); },
  allIntegs()       { return rdb().integrations; },
  deleteInteg(id)   { const d=rdb(); d.integrations=d.integrations.filter(i=>i.id!==id); wdb(d); },

  addLead(o) {
    const d=rdb();
    const l={id:d.lid++,...o, delivered:0, error:null, created_at:new Date().toISOString()};
    d.leads.push(l);
    const ui=d.users.findIndex(u=>u.id===o.user_id);
    if(ui>=0){d.users[ui].leads_today++;d.users[ui].leads_week++;d.users[ui].leads_month++;d.users[ui].leads_total++;d.users[ui].plan_used++;}
    const ii=d.integrations.findIndex(i=>i.id===o.integ_id);
    if(ii>=0){d.integrations[ii].leads_today++;d.integrations[ii].leads_total++;d.integrations[ii].last_lead=new Date().toISOString();}
    wdb(d); return l;
  },
  updateLead(id,o) { const d=rdb(),i=d.leads.findIndex(l=>l.id===id); if(i>=0){d.leads[i]={...d.leads[i],...o};wdb(d);} },
  userLeads(uid)   { return rdb().leads.filter(l=>l.user_id===uid).reverse().slice(0,50); },
  allLeads()       { const d=rdb(); return d.leads.map(l=>{const u=d.users.find(u=>u.id===l.user_id);return{...l,user_name:u?.name};}).reverse().slice(0,200); },
  stats(uid)       { const u=rdb().users.find(u=>u.id===uid); return{today:u?.leads_today||0,week:u?.leads_week||0,month:u?.leads_month||0,total:u?.leads_total||0}; },
  adminStats() {
    const d=rdb(), today=new Date().toISOString().slice(0,10);
    return { users:d.users.length, integrations:d.integrations.length, leads:d.leads.length,
      today:d.leads.filter(l=>l.created_at.startsWith(today)).length,
      delivered:d.leads.filter(l=>l.delivered).length,
      revenue:d.transactions.filter(t=>t.status==='paid').reduce((s,t)=>s+t.amount,0) };
  },
  addTxn(o)       { const d=rdb(),t={id:d.tid++,...o,created_at:new Date().toISOString()};d.transactions.push(t);wdb(d);return t; },
  getTxn(f,v)     { return rdb().transactions.find(t=>t[f]===v)||null; },
  updateTxn(id,o) { const d=rdb(),i=d.transactions.findIndex(t=>t.id===id);if(i>=0){d.transactions[i]={...d.transactions[i],...o};wdb(d);} },
};

// ── TELEGRAM BOT ──────────────────────────────
let bot = null;
try {
  bot = new TG(BOT_TOKEN, { polling:true });
  bot.on('polling_error', e => console.log('Bot xato:', e.message));
  console.log('Bot ishga tushdi');
} catch(e) { console.log('Bot ulanmadi:', e.message); }

const MENU = { reply_markup:{ keyboard:[[{text:'Statistika'},{text:'Tariflar'}],[{text:'Sessiyalar'}]], resize_keyboard:true }};

if(bot) {
// Bot guruhga qoshilganda chat ID avtomatik aniqlanadi
bot.on('my_chat_member', (msg) => {
  const chat = msg.chat;
  const status = msg.new_chat_member && msg.new_chat_member.status;
  if(chat.type !== 'private' && (status === 'member' || status === 'administrator')) {
    const id = String(chat.id);
    const title = chat.title || 'Guruh';
    const txt = 'BekMedia Bot ulandi! Guruh Chat ID: ' + id + '. Bu ID ni integratsiyaga kiriting.';
    bot.sendMessage(id, txt).catch(function(){});
    bot.sendMessage(ADMIN_ID, 'Bot guruhga qoshildi: ' + title + ' | ID: ' + id).catch(function(){});
  }
});

bot.onText(/\/start(.*)/, function(msg, match) {
  const chatId = String(msg.chat.id);
  const param  = (match[1] || '').trim();
  if(param) {
    const u = DB.getUser('token', param);
    if(u) {
      DB.updateUser(u.id, {tg_id:chatId, tg_connected:true});
      bot.sendMessage(chatId, 'Salom, ' + u.name + '! Kabinetingiz ulandi. Lidlar shu yerga keladi!', MENU).catch(function(){});
      bot.sendMessage(ADMIN_ID, u.name + ' botni uladi.').catch(function(){});
      return;
    }
  }
  bot.sendMessage(chatId, 'BekMedia Leads Platform. Bolimni tanlang!', MENU).catch(function(){});
});

bot.on('message', function(msg) {
  if(msg.chat.type !== 'private') {
    const t = msg.text || '';
    if(t === '/id' || t === '/chatid') {
      bot.sendMessage(String(msg.chat.id), 'Guruh Chat ID: ' + msg.chat.id).catch(function(){});
    }
    return;
  }
  const chatId = String(msg.chat.id);
  const text = msg.text || '';
  if(text.startsWith('/')) return;
  const u = DB.getUser('tg_id', chatId);
  if(!u) { bot.sendMessage(chatId, 'Saytdan royxatdan oting va botni ulang.', MENU).catch(function(){}); return; }
  if(text === 'Statistika') {
    const st = DB.stats(u.id);
    bot.sendMessage(chatId, 'Statistika: Bugun: ' + st.today + ' Hafta: ' + st.week + ' Oy: ' + st.month + ' Jami: ' + st.total, MENU).catch(function(){});
  } else if(text === 'Tariflar') {
    bot.sendMessage(chatId, 'Tariflar: Bepul-1000 Pro-49000som Biznes-69000som Korporativ-89000som Sayt: ' + APP_URL, MENU).catch(function(){});
  } else if(text === 'Sessiyalar') {
    bot.sendMessage(chatId, 'Vaqt: ' + new Date().toLocaleString('ru-RU'), MENU).catch(function(){});
  } else {
    bot.sendMessage(chatId, 'Bolimni tanlang:', MENU).catch(function(){});
  }
});

// ── DELIVER LEAD ──────────────────────────────
async function deliverLead(lead, integ, user) {
  const now = new Date().toLocaleString('ru-RU', {timeZone:'Asia/Tashkent'});
  const msg =
    'Nomi: ' + integ.name + '\n' +
    'Malumotlar:\n' +
    (lead.region    ? '  Hudud: '   + lead.region    + '\n' : '') +
    (lead.full_name ? '  Ism: '     + lead.full_name + '\n' : '') +
    (lead.phone     ? '  Telefon: ' + lead.phone     + '\n' : '') +
    (lead.comment   ? '  Izoh: '    + lead.comment   + '\n' : '') +
    (lead.phone2    ? '  Tel 2: '   + lead.phone2    + '\n' : '') +
    'Manba: ' + (integ.source==='instagram'?'Instagram':'Facebook') + '\n' +
    'Sana: ' + now;

  let ok = false, err = null;
  try {
    if(integ.dest_type === 'telegram') {
      const dest = integ.dest_group_id || user.tg_id;
      if(dest) { await bot.sendMessage(dest, msg); await bot.sendMessage(dest, 'Telegram uchun tayyor'); ok=true; }
      else err = 'Telegram ulanmagan';
    }
  } catch(e) { err = e.message; }
  DB.updateLead(lead.id, {delivered:ok?1:0, error:err});
  return ok;
}

// ── MIDDLEWARE ────────────────────────────────
const auth = (req,res,next) => {
  const t = req.headers.authorization?.split(' ')[1];
  if(!t) return res.json({ok:false, error:'Token kerak'});
  try { req.uid = jwt.verify(t, SECRET).uid; next(); }
  catch { res.json({ok:false, error:'Token yaroqsiz'}); }
};
const adminAuth = (req,res,next) => {
  const t = req.headers.authorization?.split(' ')[1];
  t === 'admin_' + ADMIN_ID ? next() : res.json({ok:false, error:'Ruxsat yoq'});
};

// ── AUTH ──────────────────────────────────────
app.post('/api/auth/register', async (req,res) => {
  try {
    const {name, phone, password, business} = req.body;
    if(!name || !phone || !password) return res.json({ok:false, error:'Barcha maydonlarni toldiring'});
    if(DB.getUser('phone', phone)) return res.json({ok:false, error:'Bu telefon allaqachon royxatdan otgan'});
    const hash = await bcrypt.hash(password, 10);
    const u = DB.addUser({name, phone, business:business||'', password:hash});
    const token = jwt.sign({uid:u.id}, SECRET, {expiresIn:'30d'});
    if(bot) bot.sendMessage(ADMIN_ID, 'Yangi royxatdan otish!\n' + name + '\n' + phone).catch(()=>{});
    res.json({ok:true, token, user:DB.safe(u)});
  } catch(e) { res.json({ok:false, error:e.message}); }
});

app.post('/api/auth/login', async (req,res) => {
  try {
    const {phone, password} = req.body;
    const u = DB.getUser('phone', phone);
    if(!u) return res.json({ok:false, error:'Foydalanuvchi topilmadi'});
    if(!await bcrypt.compare(password, u.password)) return res.json({ok:false, error:'Notogri parol'});
    const token = jwt.sign({uid:u.id}, SECRET, {expiresIn:'30d'});
    if(u.tg_id && bot) {
      bot.sendMessage(u.tg_id, 'Hisobingizga kirish amalga oshirildi!\nVaqt: ' + new Date().toLocaleString('ru-RU')).catch(()=>{});
    }
    res.json({ok:true, token, user:DB.safe(u)});
  } catch(e) { res.json({ok:false, error:e.message}); }
});

app.get('/api/me', auth, (req,res) => {
  const u = DB.getUser('id', req.uid);
  if(!u) return res.json({ok:false});
  res.json({ok:true, user:DB.safe(u)});
});

app.post('/api/profile', auth, (req,res) => {
  const u = DB.updateUser(req.uid, req.body);
  res.json({ok:true, user:DB.safe(u)});
});

app.post('/api/profile/password', auth, async (req,res) => {
  const {current, newpass} = req.body;
  const u = DB.getUser('id', req.uid);
  if(!await bcrypt.compare(current, u.password)) return res.json({ok:false, error:'Joriy parol notogri'});
  DB.updateUser(req.uid, {password: await bcrypt.hash(newpass, 10)});
  res.json({ok:true});
});

app.get('/api/bot-link', auth, (req,res) => {
  const u = DB.getUser('id', req.uid);
  res.json({ok:true, link:'https://t.me/lidbekmedia_bot?start=' + u.token, token:u.token});
});

app.post('/api/bot-disconnect', auth, (req,res) => {
  DB.updateUser(req.uid, {tg_id:null, tg_connected:false});
  res.json({ok:true});
});

// ── INTEGRATIONS ──────────────────────────────
app.get('/api/integrations', auth, (req,res) => res.json({ok:true, integrations:DB.userIntegs(req.uid)}));

app.post('/api/integrations', auth, (req,res) => {
  const {name, source, dest_type, dest_group_id, dest_sheets_url} = req.body;
  if(!name) return res.json({ok:false, error:'Nom kerak'});
  const it = DB.addInteg({user_id:req.uid, name, source:source||'facebook', dest_type:dest_type||'telegram', dest_group_id:dest_group_id||null, dest_sheets_url:dest_sheets_url||null});
  res.json({ok:true, integration:it});
});

app.put('/api/integrations/:id', auth, (req,res) => {
  const it = DB.getInteg('id', +req.params.id);
  if(!it || it.user_id!==req.uid) return res.json({ok:false, error:'Topilmadi'});
  DB.updateInteg(it.id, req.body); res.json({ok:true});
});

app.delete('/api/integrations/:id', auth, (req,res) => {
  const it = DB.getInteg('id', +req.params.id);
  if(!it || it.user_id!==req.uid) return res.json({ok:false, error:'Topilmadi'});
  DB.deleteInteg(it.id); res.json({ok:true});
});

app.post('/api/integrations/:id/toggle', auth, (req,res) => {
  const it = DB.getInteg('id', +req.params.id);
  if(!it || it.user_id!==req.uid) return res.json({ok:false, error:'Topilmadi'});
  DB.updateInteg(it.id, {status: it.status==='active'?'paused':'active'});
  res.json({ok:true});
});

app.post('/api/integrations/:id/test', auth, async (req,res) => {
  const it = DB.getInteg('id', +req.params.id);
  if(!it || it.user_id!==req.uid) return res.json({ok:false, error:'Topilmadi'});
  const u = DB.getUser('id', req.uid);
  const lead = DB.addLead({user_id:req.uid, integ_id:it.id, full_name:'Test Foydalanuvchi', phone:'+998901234567', region:'Toshkent', comment:'Bu test lead', phone2:'', source:it.source||'facebook'});
  const ok = await deliverLead(lead, it, u);
  res.json({ok, delivered:ok});
});

// ── WEBHOOK ───────────────────────────────────
app.get('/webhook/:token', (req,res) => {
  const it = DB.getInteg('webhook_token', req.params.token);
  if(!it) return res.status(404).send('Not found');
  const {['hub.mode']:mode, ['hub.challenge']:challenge, ['hub.verify_token']:verify} = req.query;
  if(mode==='subscribe' && verify===it.webhook_token) return res.send(challenge);
  res.status(403).send('Forbidden');
});

app.post('/webhook/:token', async (req,res) => {
  const it = DB.getInteg('webhook_token', req.params.token);
  if(!it || it.status!=='active') return res.json({ok:false});
  const u = DB.getUser('id', it.user_id);
  if(!u || u.plan_used>=u.plan_leads) return res.json({ok:false, error:'Limit'});
  let full_name='', phone='', phone2='', region='', comment='';
  const body = req.body;
  if(body.entry) {
    const fd = body.entry[0]?.changes?.[0]?.value?.field_data || [];
    fd.forEach(f => {
      const v=(f.values||[])[0]||'', fn=f.name.toLowerCase();
      if(fn.includes('name')) full_name=v;
      else if(fn.includes('phone')){ if(!phone) phone=v; else phone2=v; }
      else if(fn.includes('region')) region=v;
      else if(fn.includes('comment')) comment=v;
    });
  } else {
    full_name=body.name||body.full_name||''; phone=body.phone||'';
    phone2=body.phone2||''; region=body.region||''; comment=body.comment||'';
  }
  const lead = DB.addLead({user_id:u.id, integ_id:it.id, full_name, phone, phone2, region, comment, source:it.source||'facebook'});
  await deliverLead(lead, it, u);
  res.json({ok:true});
});

app.post('/api/lead', async (req,res) => {
  const {webhook_token,...data} = req.body;
  const it = DB.getInteg('webhook_token', webhook_token);
  if(!it) return res.json({ok:false, error:'Token topilmadi'});
  const u = DB.getUser('id', it.user_id);
  const lead = DB.addLead({user_id:u.id, integ_id:it.id, ...data, source:it.source||'facebook'});
  const ok = await deliverLead(lead, it, u);
  res.json({ok, leadId:lead.id});
});

// ── REPORTS ───────────────────────────────────
app.get('/api/reports', auth, (req,res) => {
  const integs = DB.userIntegs(req.uid);
  const report = integs.map(it => {
    const leads = rdb().leads.filter(l=>l.integ_id===it.id);
    return {id:it.id, name:it.name, total:it.leads_total, today:it.leads_today, delivered:leads.filter(l=>l.delivered).length, dest_type:it.dest_type, status:it.status};
  });
  res.json({ok:true, stats:DB.stats(req.uid), integrations:report});
});

app.get('/api/leads', auth, (req,res) => res.json({ok:true, leads:DB.userLeads(req.uid)}));

// ── PAYME ─────────────────────────────────────
const PLANS = {
  free:      {name:'Bepul',        price:0,     leads:1000},
  pro:       {name:'Professional', price:49000,  leads:5000},
  business:  {name:'Biznes',       price:69000,  leads:10000},
  corporate: {name:'Korporativ',   price:89000,  leads:999999},
};

app.post('/api/payment/create', auth, (req,res) => {
  const {plan} = req.body;
  const p = PLANS[plan];
  if(!p || p.price===0) return res.json({ok:false, error:'Notogri tarif'});
  const txn = DB.addTxn({user_id:req.uid, plan, amount:p.price*100, status:'pending', payme_id:null, create_time:null});
  const params = Buffer.from(JSON.stringify({m:PAYME_ID, ac:{order_id:txn.id}, a:p.price*100, l:'uz'})).toString('base64');
  res.json({ok:true, url:'https://checkout.paycom.uz/'+params, txnId:txn.id});
});

app.post('/api/payme', (req,res) => {
  const expected = 'Basic ' + Buffer.from('Paycom:'+PAYME_KEY).toString('base64');
  if(req.headers.authorization !== expected) return res.json({error:{code:-32504,message:{ru:'Nedostatochno prav',uz:'Ruxsat yoq',en:'Permission denied'}}});
  const {method, params, id} = req.body;
  const ok  = r => res.json({jsonrpc:'2.0', id, result:r});
  const err = (c,m) => res.json({jsonrpc:'2.0', id, error:{code:c, message:{ru:m,uz:m,en:m}}});
  if(method==='CheckPerformTransaction') {
    const txn = DB.getTxn('id', +params.account?.order_id);
    if(!txn) return err(-31050,'Buyurtma topilmadi');
    if(txn.amount !== params.amount) return err(-31001,'Summa mos kelmaydi');
    ok({allow:true});
  } else if(method==='CreateTransaction') {
    const txn = DB.getTxn('payme_id',params.id) || DB.getTxn('id',+params.account?.order_id);
    if(!txn) return err(-31050,'Buyurtma topilmadi');
    DB.updateTxn(txn.id, {payme_id:params.id, status:'created', create_time:params.time});
    ok({create_time:params.time, transaction:String(txn.id), state:1});
  } else if(method==='PerformTransaction') {
    const txn = DB.getTxn('payme_id', params.id);
    if(!txn) return err(-31003,'Topilmadi');
    const pt = Date.now();
    DB.updateTxn(txn.id, {status:'paid', perform_time:pt});
    const p = PLANS[txn.plan];
    if(p) {
      const exp = new Date(); exp.setMonth(exp.getMonth()+1);
      DB.updateUser(txn.user_id, {plan:txn.plan, plan_leads:p.leads, plan_used:0, plan_expires:exp.toISOString()});
      const u = DB.getUser('id', txn.user_id);
      if(u?.tg_id && bot) bot.sendMessage(u.tg_id, 'Tolov qabul qilindi! Tarif: ' + p.name + '. Lidlar: ' + p.leads + '/oy').catch(()=>{});
    }
    ok({transaction:String(txn.id), perform_time:pt, state:2});
  } else if(method==='CancelTransaction') {
    const txn = DB.getTxn('payme_id', params.id);
    if(!txn) return err(-31003,'Topilmadi');
    const ct = Date.now();
    DB.updateTxn(txn.id, {status:'cancelled', cancel_time:ct, reason:params.reason});
    ok({transaction:String(txn.id), cancel_time:ct, state:txn.status==='paid'?-2:-1});
  } else if(method==='CheckTransaction') {
    const txn = DB.getTxn('payme_id', params.id);
    if(!txn) return err(-31003,'Topilmadi');
    ok({create_time:txn.create_time||0, perform_time:txn.perform_time||0, cancel_time:txn.cancel_time||0, transaction:String(txn.id), state:txn.status==='paid'?2:txn.status==='cancelled'?-1:1, reason:txn.reason||null});
  } else if(method==='GetStatement') {
    const txns = rdb().transactions.filter(t=>t.payme_id&&t.create_time>=params.from&&t.create_time<=params.to);
    ok({transactions:txns.map(t=>({id:t.payme_id,time:t.create_time,amount:t.amount,account:{order_id:t.id},create_time:t.create_time,perform_time:t.perform_time||0,cancel_time:t.cancel_time||0,transaction:String(t.id),state:t.status==='paid'?2:-1,reason:t.reason||null}))});
  } else {
    err(-32601,'Metod topilmadi');
  }
});

// ── ADMIN ─────────────────────────────────────
app.get('/api/admin/stats',        adminAuth, (req,res) => res.json({ok:true, ...DB.adminStats()}));
app.get('/api/admin/users',        adminAuth, (req,res) => res.json({ok:true, users:DB.allUsers().map(DB.safe)}));
app.get('/api/admin/leads',        adminAuth, (req,res) => res.json({ok:true, leads:DB.allLeads()}));
app.get('/api/admin/integrations', adminAuth, (req,res) => res.json({ok:true, integrations:DB.allIntegs()}));

app.post('/api/admin/user/:id/plan', adminAuth, (req,res) => {
  const {plan, leads} = req.body;
  DB.updateUser(+req.params.id, {plan, plan_leads:leads||1000, plan_used:0});
  res.json({ok:true});
});

app.post('/api/admin/broadcast', adminAuth, async (req,res) => {
  const {message} = req.body;
  const users = DB.allUsers().filter(u=>u.tg_id&&u.status==='active');
  let sent = 0;
  for(const u of users) {
    try { if(bot) await bot.sendMessage(u.tg_id, message); sent++; } catch(e){}
  }
  res.json({ok:true, sent});
});

// ── FACEBOOK OAUTH ────────────────────────────
app.get('/auth/facebook', auth, (req, res) => {
  const scope = 'leads_retrieval,pages_show_list,pages_read_engagement,ads_management,ads_read';
  const redirect = encodeURIComponent(APP_URL + '/auth/facebook/callback');
  const state = Buffer.from(String(req.uid)).toString('base64');
  res.redirect(
    'https://www.facebook.com/v20.0/dialog/oauth' +
    '?client_id=' + FB_APP_ID +
    '&redirect_uri=' + redirect +
    '&scope=' + scope +
    '&state=' + state
  );
});

app.get('/auth/facebook/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if(error || !code) return res.redirect('/?fb_error=cancelled');
  const uid = parseInt(Buffer.from(state, 'base64').toString());
  try {
    const axios = require('axios');
    // Exchange code for token
    const tokenRes = await axios.get('https://graph.facebook.com/v20.0/oauth/access_token', {
      params: {
        client_id: FB_APP_ID,
        client_secret: FB_SECRET,
        redirect_uri: APP_URL + '/auth/facebook/callback',
        code
      }
    });
    const accessToken = tokenRes.data.access_token;

    // Get long-lived token
    const longRes = await axios.get('https://graph.facebook.com/v20.0/oauth/access_token', {
      params: {
        grant_type: 'fb_exchange_token',
        client_id: FB_APP_ID,
        client_secret: FB_SECRET,
        fb_exchange_token: accessToken
      }
    });
    const longToken = longRes.data.access_token;

    // Get user's pages
    const pagesRes = await axios.get('https://graph.facebook.com/v20.0/me/accounts', {
      params: { access_token: longToken, fields: 'id,name,access_token,leadgen_forms{id,name}' }
    });
    const pages = pagesRes.data.data || [];

    // Subscribe webhook for each page
    for(const page of pages) {
      try {
        await axios.post(
          'https://graph.facebook.com/v20.0/' + page.id + '/subscribed_apps',
          { subscribed_fields: 'leadgen' },
          { params: { access_token: page.access_token } }
        );
      } catch(e) { console.log('Subscribe error:', e.message); }
    }

    DB.saveFbToken(uid, longToken, pages);

    // Notify user via bot
    const u = DB.getUser('id', uid);
    if(u?.tg_id && bot) {
      bot.sendMessage(u.tg_id,
        'Facebook ulandi! ' + pages.length + ' ta sahifa topildi. Lidlar avtomatik keladi.'
      ).catch(()=>{});
    }

    res.redirect('/?fb_success=1');
  } catch(e) {
    console.error('FB OAuth error:', e.message);
    res.redirect('/?fb_error=' + encodeURIComponent(e.message));
  }
});

// Facebook Lead Webhook (platform-level)
app.get('/webhook/facebook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if(mode === 'subscribe' && token === 'bekmedia_webhook_2024') {
    return res.send(challenge);
  }
  res.status(403).send('Forbidden');
});

app.post('/webhook/facebook', async (req, res) => {
  const body = req.body;
  res.sendStatus(200); // Always respond quickly
  if(body.object !== 'page') return;

  for(const entry of (body.entry || [])) {
    const pageId = entry.id;
    const changes = entry.changes || [];

    for(const change of changes) {
      if(change.field !== 'leadgen') continue;
      const leadId = change.value?.leadgen_id;
      const formId = change.value?.form_id;
      if(!leadId) continue;

      // Find which user owns this page
      const allUsers = DB.allUsers().filter(u => u.fb_token && u.fb_pages);
      let ownerUser = null, pageToken = null;

      for(const u of allUsers) {
        try {
          const pages = JSON.parse(u.fb_pages || '[]');
          const page = pages.find(p => p.id === pageId);
          if(page) { ownerUser = u; pageToken = page.access_token; break; }
        } catch(e) {}
      }

      if(!ownerUser || !pageToken) continue;

      try {
        const axios = require('axios');
        // Get lead data
        const leadRes = await axios.get(
          'https://graph.facebook.com/v20.0/' + leadId,
          { params: { access_token: pageToken, fields: 'field_data,created_time,form_id' } }
        );
        const fieldData = leadRes.data.field_data || [];
        let full_name='', phone='', phone2='', region='', comment='';
        fieldData.forEach(f => {
          const v = (f.values || [])[0] || '';
          const fn = f.name.toLowerCase();
          if(fn.includes('name') || fn.includes('ism')) full_name = v;
          else if(fn.includes('phone') || fn.includes('telefon')) { if(!phone) phone=v; else phone2=v; }
          else if(fn.includes('region') || fn.includes('hudud')) region = v;
          else if(fn.includes('comment') || fn.includes('izoh')) comment = v;
        });

        // Find matching integration or create lead for first active integration
        const userIntegs = DB.userIntegs(ownerUser.id).filter(i=>i.status==='active');
        const integ = userIntegs.find(i=>i.fb_form_id===formId) || userIntegs[0];

        if(integ && ownerUser.plan_used < ownerUser.plan_leads) {
          const lead = DB.addLead({
            user_id: ownerUser.id, integ_id: integ.id,
            full_name, phone, phone2, region, comment, source: 'facebook'
          });
          await deliverLead(lead, integ, ownerUser);
        }
      } catch(e) { console.error('Lead fetch error:', e.message); }
    }
  }
});

// Get user's FB pages/forms
app.get('/api/fb/pages', auth, async (req, res) => {
  const u = DB.getUser('id', req.uid);
  if(!u?.fb_token) return res.json({ok:false, error:'Facebook ulanmagan'});
  try {
    const pages = JSON.parse(u.fb_pages || '[]');
    res.json({ok:true, pages, connected:u.fb_connected});
  } catch(e) { res.json({ok:false, error:e.message}); }
});

// Disconnect Facebook
app.post('/api/fb/disconnect', auth, (req, res) => {
  DB.updateUser(req.uid, {fb_token:null, fb_pages:null, fb_connected:false});
  res.json({ok:true});
});

// ── FRONTEND ──────────────────────────────────

const _HTML = "<!DOCTYPE html>\n<html lang=\"uz\">\n<head>\n<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>BekMedia Platform</title>\n<style>\n*{margin:0;padding:0;box-sizing:border-box}\n:root{--bg:#0d1117;--bg2:#161b22;--bg3:#1c2333;--green:#00b894;--green2:#00cba9;--red:#e74c3c;--text:#e6edf3;--text2:#8b949e;--border:rgba(255,255,255,.1)}\nbody{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:var(--bg);color:var(--text);min-height:100vh}\n.hidden{display:none!important}\n.auth-page{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;background:radial-gradient(ellipse at top,rgba(0,184,148,.08) 0%,transparent 60%)}\n.auth-box{width:100%;max-width:400px;background:var(--bg2);border:1px solid var(--border);border-radius:16px;padding:36px}\n.auth-logo{font-size:22px;font-weight:800;margin-bottom:24px}\n.auth-logo span{color:var(--green)}\n.auth-title{font-size:20px;font-weight:700;margin-bottom:4px}\n.auth-sub{font-size:13px;color:var(--text2);margin-bottom:24px}\n.fg{margin-bottom:14px}\n.fg label{display:block;font-size:12px;color:var(--text2);margin-bottom:6px;font-weight:500;text-transform:uppercase;letter-spacing:.4px}\n.fg input,.fg select{width:100%;background:var(--bg3);border:1px solid var(--border);border-radius:9px;padding:12px 14px;color:var(--text);font-size:14px;font-family:inherit;outline:none;transition:border-color .2s}\n.fg input:focus,.fg select:focus{border-color:var(--green)}\n.fg select option{background:var(--bg2)}\n.btn-main{width:100%;background:var(--green);color:#fff;border:none;padding:13px;border-radius:10px;font-size:15px;font-weight:600;cursor:pointer;font-family:inherit;transition:all .2s;margin-top:4px}\n.btn-main:hover{background:var(--green2)}\n.btn-main:disabled{opacity:.6;cursor:not-allowed}\n.auth-switch{text-align:center;font-size:14px;color:var(--text2);margin-top:18px}\n.auth-switch a{color:var(--green);font-weight:600;cursor:pointer}\n.err{background:rgba(231,76,60,.1);border:1px solid rgba(231,76,60,.3);border-radius:8px;padding:10px 13px;font-size:13px;color:var(--red);margin-bottom:14px;display:none}\n.err.on{display:block}\n.suc{background:rgba(0,184,148,.1);border:1px solid rgba(0,184,148,.3);border-radius:8px;padding:10px 13px;font-size:13px;color:var(--green);margin-bottom:14px;display:none}\n.suc.on{display:block}\n.app{display:flex;min-height:100vh}\n.sidebar{width:250px;background:var(--bg2);border-right:1px solid var(--border);position:fixed;top:0;left:0;height:100vh;display:flex;flex-direction:column;z-index:50}\n.sb-head{padding:18px 16px;border-bottom:1px solid var(--border)}\n.sb-logo{font-size:18px;font-weight:800}\n.sb-logo span{color:var(--green)}\n.sb-nav{flex:1;padding:12px 8px;overflow-y:auto}\n.nav-item{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:9px;cursor:pointer;color:var(--text2);font-size:14px;font-weight:500;transition:all .15s;margin-bottom:2px}\n.nav-item:hover{background:var(--bg3);color:var(--text)}\n.nav-item.active{background:rgba(0,184,148,.15);color:var(--green)}\n.nav-item .ic{font-size:17px;width:22px;text-align:center}\n.sb-foot{padding:12px;border-top:1px solid var(--border)}\n.sb-user{display:flex;align-items:center;gap:10px;padding:10px;border-radius:9px;background:var(--bg3);margin-bottom:8px}\n.sb-av{width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,var(--green),#27ae60);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;flex-shrink:0}\n.sb-name{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.sb-plan{font-size:11px;color:var(--green)}\n.logout-btn{width:100%;background:rgba(231,76,60,.1);color:var(--red);border:1px solid rgba(231,76,60,.2);padding:8px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit}\n.main{margin-left:250px;flex:1;display:flex;flex-direction:column}\n.topbar{background:var(--bg2);border-bottom:1px solid var(--border);padding:0 24px;height:56px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:40}\n.tb-title{font-size:16px;font-weight:700}\n.content{padding:20px 24px;flex:1}\n.card{background:var(--bg2);border:1px solid var(--border);border-radius:12px;margin-bottom:16px;overflow:hidden}\n.card-head{padding:14px 18px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between}\n.card-head h3{font-size:14px;font-weight:700;display:flex;align-items:center;gap:8px}\n.card-body{padding:18px}\n.stats-row{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:16px}\n.stat{background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:18px}\n.stat-icon{font-size:24px;margin-bottom:8px}\n.stat-num{font-size:28px;font-weight:800;line-height:1}\n.stat-label{font-size:12px;color:var(--text2);margin-top:4px}\n.badge{display:inline-flex;align-items:center;padding:3px 9px;border-radius:100px;font-size:11px;font-weight:600}\n.b-green{background:rgba(0,184,148,.15);color:var(--green)}\n.b-red{background:rgba(231,76,60,.1);color:var(--red)}\n.b-gray{background:var(--bg3);color:var(--text2)}\n.b-yellow{background:rgba(243,156,18,.1);color:#f39c12}\ntable{width:100%;border-collapse:collapse}\nth{font-size:11px;color:var(--text2);font-weight:600;text-transform:uppercase;letter-spacing:.5px;padding:9px 14px;text-align:left;border-bottom:1px solid var(--border)}\ntd{padding:11px 14px;font-size:13px;border-bottom:1px solid rgba(255,255,255,.04)}\ntr:last-child td{border-bottom:none}\n.integ-card{background:var(--bg3);border:1px solid var(--border);border-radius:10px;padding:14px;margin-bottom:10px}\n.integ-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}\n.integ-status{font-size:11px;font-weight:700;padding:3px 10px;border-radius:100px}\n.integ-status.active{background:rgba(0,184,148,.15);color:var(--green)}\n.integ-status.paused{background:rgba(243,156,18,.1);color:#f39c12}\n.integ-name{font-size:15px;font-weight:700;margin-bottom:6px}\n.integ-meta{font-size:12px;color:var(--text2)}\n.integ-actions{display:flex;gap:6px}\n.ic-btn{width:32px;height:32px;border-radius:8px;border:1px solid var(--border);background:var(--bg2);display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:14px;transition:all .15s}\n.ic-btn:hover{border-color:var(--green)}\n.modal-ov{display:none;position:fixed;inset:0;background:rgba(0,0,0,.75);backdrop-filter:blur(8px);z-index:999;align-items:center;justify-content:center;padding:20px}\n.modal-ov.open{display:flex}\n.modal{background:var(--bg2);border:1px solid var(--border);border-radius:16px;padding:28px;width:100%;max-width:460px}\n.modal-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:20px}\n.modal-title{font-size:17px;font-weight:700}\n.modal-close{width:30px;height:30px;background:var(--bg3);border:none;border-radius:7px;color:var(--text2);font-size:18px;cursor:pointer;font-family:inherit;display:flex;align-items:center;justify-content:center}\n.mfield{margin-bottom:14px}\n.mfield label{display:block;font-size:12px;color:var(--text2);margin-bottom:6px;font-weight:500}\n.mfield input,.mfield select{width:100%;background:var(--bg3);border:1px solid var(--border);border-radius:9px;padding:11px 14px;color:var(--text);font-size:14px;font-family:inherit;outline:none;transition:border-color .2s}\n.mfield input:focus,.mfield select:focus{border-color:var(--green)}\n.mfield select option{background:var(--bg2)}\n.dest-opts{display:flex;flex-direction:column;gap:8px;margin:8px 0}\n.dest-opt{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:9px;border:1.5px solid var(--border);cursor:pointer;transition:all .2s}\n.dest-opt:hover,.dest-opt.sel{border-color:var(--green)}\n.dest-opt.sel{background:rgba(0,184,148,.08)}\n.do-icon{font-size:22px;width:32px;text-align:center}\n.do-title{font-size:13px;font-weight:600}\n.do-sub{font-size:11px;color:var(--text2)}\n.do-check{margin-left:auto;width:18px;height:18px;border-radius:50%;border:1.5px solid var(--border);display:flex;align-items:center;justify-content:center;font-size:10px;transition:all .2s}\n.dest-opt.sel .do-check{background:var(--green);border-color:var(--green);color:#fff}\n.modal-btns{display:flex;gap:8px;margin-top:20px}\n.m-btn{flex:1;padding:11px;border-radius:9px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit;transition:all .2s;border:1px solid var(--border);background:transparent;color:var(--text)}\n.m-btn.primary{background:var(--green);border-color:var(--green);color:#fff}\n.plan-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}\n.plan-card{background:var(--bg3);border:1.5px solid var(--border);border-radius:14px;padding:20px;position:relative;transition:all .2s}\n.plan-card.current{border-color:var(--green)}\n.plan-current-tag{position:absolute;top:-11px;right:12px;background:var(--green);color:#fff;font-size:10px;font-weight:700;padding:3px 10px;border-radius:100px}\n.plan-name{font-size:17px;font-weight:700;margin-bottom:4px}\n.plan-price{font-size:30px;font-weight:800;margin:10px 0 4px}\n.plan-price span{font-size:14px;font-weight:500;color:var(--text2)}\n.plan-leads{font-size:12px;color:var(--text2);margin-bottom:14px}\n.plan-btn{width:100%;padding:10px;border-radius:9px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit;border:1px solid var(--border);background:transparent;color:var(--text);transition:all .2s}\n.plan-btn:hover{border-color:var(--green);color:var(--green)}\n.plan-card.current .plan-btn{background:rgba(0,184,148,.1);border-color:var(--green);color:var(--green);cursor:default}\n.sfield{margin-bottom:14px}\n.sfield label{display:block;font-size:12px;color:var(--text2);margin-bottom:6px;font-weight:500}\n.sfield input{width:100%;background:var(--bg3);border:1px solid var(--border);border-radius:9px;padding:12px 14px;color:var(--text);font-size:14px;font-family:inherit;outline:none;transition:border-color .2s}\n.sfield input:focus{border-color:var(--green)}\n.sfield input:disabled{opacity:.5;cursor:not-allowed}\n.save-btn{background:var(--green);color:#fff;border:none;padding:11px 24px;border-radius:9px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit;transition:all .2s}\n.save-btn:hover{background:var(--green2)}\n.tg-btn{display:inline-flex;align-items:center;gap:6px;background:rgba(41,182,246,.1);border:1px solid rgba(41,182,246,.2);color:#29b6f6;padding:9px 16px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;text-decoration:none}\n.toast{position:fixed;bottom:20px;right:20px;z-index:9999;background:var(--bg2);border:1px solid var(--border);color:var(--text);padding:12px 18px;border-radius:10px;font-size:13px;font-weight:500;display:none;align-items:center;gap:8px;box-shadow:0 8px 24px rgba(0,0,0,.3)}\n.toast.show{display:flex}\n/* CONN PAGE */\n.conn-platform{background:var(--bg3);border:1.5px solid var(--border);border-radius:10px;padding:16px;cursor:pointer;transition:all .2s}\n.conn-platform:hover{border-color:var(--green)}\n.conn-platform.disabled{opacity:.5;cursor:not-allowed}\n@media(max-width:768px){\n  .sidebar{transform:translateX(-250px)}\n  .sidebar.open{transform:translateX(0)}\n  .main{margin-left:0}\n  .stats-row{grid-template-columns:1fr 1fr}\n  .plan-grid{grid-template-columns:1fr}\n}\n</style>\n</head>\n<body>\n\n<!-- LOGIN -->\n<div id=\"pg-login\" class=\"auth-page\">\n  <div class=\"auth-box\">\n    <div class=\"auth-logo\">Bek<span>Media</span></div>\n    <div class=\"auth-title\">Xush kelibsiz</div>\n    <div class=\"auth-sub\">Kabinetingizga kiring</div>\n    <div class=\"err\" id=\"lerr\"></div>\n    <div class=\"fg\"><label>Telefon</label><input id=\"l-phone\" placeholder=\"+998901234567\" type=\"tel\"></div>\n    <div class=\"fg\"><label>Parol</label><input id=\"l-pass\" placeholder=\"Parolingiz\" type=\"password\"></div>\n    <button class=\"btn-main\" id=\"l-btn\" onclick=\"doLogin()\">Kirish</button>\n    <div class=\"auth-switch\">Akkaunt yo'qmi? <a onclick=\"show('pg-reg')\">Ro'yxatdan o'ting</a></div>\n    <div style=\"text-align:center;margin-top:10px\"><a onclick=\"showAdminLogin()\" style=\"font-size:12px;color:var(--text2);cursor:pointer\">Admin kirish</a></div>\n  </div>\n</div>\n\n<!-- REGISTER -->\n<div id=\"pg-reg\" class=\"auth-page hidden\">\n  <div class=\"auth-box\">\n    <div class=\"auth-logo\">Bek<span>Media</span></div>\n    <div class=\"auth-title\">Ro'yxatdan o'ting</div>\n    <div class=\"auth-sub\">Bepul hisob \u2014 7 kun sinov</div>\n    <div class=\"err\" id=\"rerr\"></div>\n    <div class=\"suc\" id=\"rsuc\"></div>\n    <div class=\"fg\"><label>Ism Familiya</label><input id=\"r-name\" placeholder=\"Sardor Toshmatov\"></div>\n    <div class=\"fg\"><label>Telefon</label><input id=\"r-phone\" placeholder=\"+998901234567\" type=\"tel\"></div>\n    <div class=\"fg\"><label>Biznes turi</label>\n      <select id=\"r-biz\">\n        <option value=\"\">Tanlang...</option>\n        <option>Beauty salon / Klinika</option>\n        <option>Ta'lim markazi</option>\n        <option>Fitnes / Sport</option>\n        <option>Qurilish / Uy-joy</option>\n        <option>Onlayn savdo</option>\n        <option>Restoran / Cafe</option>\n        <option>Boshqa</option>\n      </select>\n    </div>\n    <div class=\"fg\"><label>Parol</label><input id=\"r-pass\" placeholder=\"Parol o'rnating\" type=\"password\"></div>\n    <button class=\"btn-main\" id=\"r-btn\" onclick=\"doRegister()\">Ro'yxatdan o'tish</button>\n    <div class=\"auth-switch\">Akkaunt bormi? <a onclick=\"show('pg-login')\">Kirish</a></div>\n  </div>\n</div>\n\n<!-- ADMIN -->\n<div id=\"pg-admin\" class=\"auth-page hidden\">\n  <div class=\"auth-box\">\n    <div class=\"auth-logo\">Admin</div>\n    <div class=\"err\" id=\"aerr\"></div>\n    <div class=\"fg\"><label>Parol</label><input id=\"a-pass\" placeholder=\"Admin paroli\" type=\"password\"></div>\n    <button class=\"btn-main\" onclick=\"doAdminLogin()\">Kirish</button>\n    <div class=\"auth-switch\"><a onclick=\"show('pg-login')\" style=\"cursor:pointer\">Orqaga</a></div>\n  </div>\n</div>\n\n<!-- APP -->\n<div id=\"pg-app\" class=\"app hidden\">\n  <div class=\"sidebar\" id=\"sb\">\n    <div class=\"sb-head\"><div class=\"sb-logo\">Bek<span>Media</span></div></div>\n    <div class=\"sb-nav\" id=\"sb-nav\"></div>\n    <div class=\"sb-foot\">\n      <div class=\"sb-user\">\n        <div class=\"sb-av\" id=\"sb-av\">U</div>\n        <div style=\"flex:1;overflow:hidden\">\n          <div class=\"sb-name\" id=\"sb-name\">\u2014</div>\n          <div class=\"sb-plan\" id=\"sb-plan\">Bepul</div>\n        </div>\n      </div>\n      <button class=\"logout-btn\" onclick=\"logout()\">Chiqish</button>\n    </div>\n  </div>\n  <div class=\"main\">\n    <div class=\"topbar\"><div class=\"tb-title\" id=\"pg-title\">Dashboard</div></div>\n    <div class=\"content\" id=\"content\"></div>\n  </div>\n</div>\n\n<div class=\"modal-ov\" id=\"modal\"><div class=\"modal\" id=\"mbox\"></div></div>\n<div class=\"toast\" id=\"toast\"></div>\n\n<script>\nvar $ = function(id){return document.getElementById(id);};\nvar CU = null, isAdmin = false;\nvar PLANS = {free:'Bepul',pro:'Professional',business:'Biznes',corporate:'Korporativ'};\n\nfunction show(id){\n  ['pg-login','pg-reg','pg-admin','pg-app'].forEach(function(p){var el=$(p);if(el)el.classList.add('hidden');});\n  var el=$(id);if(el)el.classList.remove('hidden');\n}\nfunction toast(msg,type){\n  if(!type)type='ok';\n  var t=$('toast');\n  t.innerHTML=(type==='ok'?'OK: ':'ERR: ')+msg;\n  t.classList.add('show');\n  setTimeout(function(){t.classList.remove('show');},3000);\n}\nfunction openModal(html){$('mbox').innerHTML=html;$('modal').classList.add('open');}\nfunction closeModal(){$('modal').classList.remove('open');}\n$('modal').addEventListener('click',function(e){if(e.target===$('modal'))closeModal();});\n\nfunction api(url,opts){\n  if(!opts)opts={};\n  var token=localStorage.getItem('bm_token');\n  var adm=localStorage.getItem('bm_admin')==='1';\n  var h={'Content-Type':'application/json'};\n  if(adm) h.Authorization='Bearer admin_7943361979';\n  else if(token) h.Authorization='Bearer '+token;\n  return fetch(url,Object.assign({},opts,{headers:h,body:opts.body?JSON.stringify(opts.body):undefined}))\n    .then(function(r){return r.json();})\n    .catch(function(){return {ok:false,error:'Server xatosi'};});\n}\n\nfunction doRegister(){\n  var name=$('r-name').value.trim(),phone=$('r-phone').value.trim();\n  var biz=$('r-biz').value,pass=$('r-pass').value.trim();\n  $('rerr').classList.remove('on');$('rsuc').classList.remove('on');\n  if(!name||!phone||!pass){$('rerr').textContent='Barcha maydonlarni toldiring';$('rerr').classList.add('on');return;}\n  $('r-btn').disabled=true;$('r-btn').textContent='Yuklanmoqda...';\n  api('/api/auth/register',{method:'POST',body:{name:name,phone:phone,business:biz,password:pass}}).then(function(r){\n    $('r-btn').disabled=false;$('r-btn').textContent=\"Ro'yxatdan o'tish\";\n    if(r.ok){$('rsuc').textContent='Muvaffaqiyatli! Kiring...';$('rsuc').classList.add('on');setTimeout(function(){show('pg-login');},1500);}\n    else{$('rerr').textContent=r.error||'Xato yuz berdi';$('rerr').classList.add('on');}\n  });\n}\n\nfunction doLogin(){\n  var phone=$('l-phone').value.trim(),pass=$('l-pass').value.trim();\n  $('lerr').classList.remove('on');\n  if(!phone||!pass){$('lerr').textContent='Telefon va parol kiriting';$('lerr').classList.add('on');return;}\n  $('l-btn').disabled=true;$('l-btn').textContent='Yuklanmoqda...';\n  api('/api/auth/login',{method:'POST',body:{phone:phone,password:pass}}).then(function(r){\n    $('l-btn').disabled=false;$('l-btn').textContent='Kirish';\n    if(r.ok){localStorage.setItem('bm_token',r.token);localStorage.removeItem('bm_admin');CU=r.user;initApp();}\n    else{$('lerr').textContent=r.error||'Xato';$('lerr').classList.add('on');}\n  });\n}\n\nfunction showAdminLogin(){show('pg-admin');}\nfunction doAdminLogin(){\n  var pass=$('a-pass').value.trim();\n  if(pass==='bekmedia2024'||pass==='admin2024'){\n    localStorage.setItem('bm_token','admin_7943361979');\n    localStorage.setItem('bm_admin','1');\n    isAdmin=true;CU={id:0,name:'Admin',plan:'admin',plan_leads:999999,plan_used:0};\n    initApp();\n  }else{$('aerr').textContent=\"Notogri parol\";$('aerr').classList.add('on');}\n}\n\nfunction logout(){localStorage.clear();location.reload();}\n\nfunction boot(){\n  var token=localStorage.getItem('bm_token');\n  var adm=localStorage.getItem('bm_admin')==='1';\n  if(!token){show('pg-login');return;}\n  if(adm){isAdmin=true;CU={id:0,name:'Admin',plan:'admin',plan_leads:999999,plan_used:0};initApp();return;}\n  api('/api/me').then(function(r){\n    if(r.ok){CU=r.user;initApp();}\n    else{localStorage.clear();show('pg-login');}\n  });\n}\n\nfunction initApp(){\n  show('pg-app');\n  $('sb-av').textContent=(CU.name||'U')[0].toUpperCase();\n  $('sb-name').textContent=CU.name||'\u2014';\n  $('sb-plan').textContent=PLANS[CU.plan]||CU.plan;\n  if(isAdmin){renderAdminNav();loadView('a-home');}\n  else{renderClientNav();loadView('c-home');}\n}\n\nfunction renderClientNav(){\n  var items=[\n    {id:'c-home',icon:'[D]',label:'Bosh sahifa'},\n    {id:'c-int',icon:'[I]',label:'Integratsiyalar'},\n    {id:'c-conn',icon:'[C]',label:'Ulanishlar'},\n    {id:'c-rep',icon:'[R]',label:'Hisobotlar'},\n    {id:'c-plans',icon:'[$]',label:'Tariflar'},\n    {id:'c-set',icon:'[S]',label:'Sozlamalar'},\n  ];\n  $('sb-nav').innerHTML=items.map(function(i){\n    return '<div class=\"nav-item\" id=\"nav-'+i.id+'\" onclick=\"loadView(\\''+i.id+'\\',this)\"><div class=\"ic\">'+i.icon+'</div>'+i.label+'</div>';\n  }).join('');\n}\n\nfunction renderAdminNav(){\n  var items=[\n    {id:'a-home',icon:'[D]',label:'Dashboard'},\n    {id:'a-users',icon:'[U]',label:'Foydalanuvchilar'},\n    {id:'a-leads',icon:'[L]',label:'Lidlar'},\n    {id:'a-bc',icon:'[B]',label:'Xabar yuborish'},\n  ];\n  $('sb-nav').innerHTML=items.map(function(i){\n    return '<div class=\"nav-item\" id=\"nav-'+i.id+'\" onclick=\"loadView(\\''+i.id+'\\',this)\"><div class=\"ic\">'+i.icon+'</div>'+i.label+'</div>';\n  }).join('');\n}\n\nfunction loadView(name,el){\n  document.querySelectorAll('.nav-item').forEach(function(i){i.classList.remove('active');});\n  var navEl=el||$('nav-'+name);if(navEl)navEl.classList.add('active');\n  var T={'c-home':'Bosh sahifa','c-int':'Integratsiyalar','c-conn':'Ulanishlar','c-rep':'Hisobotlar','c-plans':'Tariflar','c-set':'Sozlamalar','a-home':'Dashboard','a-users':'Foydalanuvchilar','a-leads':'Lidlar','a-bc':'Xabar yuborish'};\n  $('pg-title').textContent=T[name]||name;\n  if(name==='c-home') vHome();\n  else if(name==='c-int') vInt();\n  else if(name==='c-conn') vConn();\n  else if(name==='c-rep') vRep();\n  else if(name==='c-plans') vPlans();\n  else if(name==='c-set') vSet();\n  else if(name==='a-home') vAdminHome();\n  else if(name==='a-users') vAdminUsers();\n  else if(name==='a-leads') vAdminLeads();\n  else if(name==='a-bc') vAdminBc();\n}\n\n// \u2500\u2500 DASHBOARD \u2500\u2500\nfunction vHome(){\n  api('/api/reports').then(function(r){\n    var s=r.stats||{};\n    var pct=Math.min(100,Math.round((CU.plan_used||0)/(CU.plan_leads||1000)*100));\n    var integs=(r.integrations||[]);\n    var integHtml=integs.length===0?\n      '<div style=\"text-align:center;color:var(--text2);padding:20px\">Hali integratsiya yoq. <a onclick=\"loadView(\\'c-int\\')\" style=\"color:var(--green);cursor:pointer\">Yarating</a></div>':\n      integs.map(function(i){return '<div style=\"display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid var(--border)\"><div><div style=\"font-size:13px;font-weight:600\">'+i.name+'</div><div style=\"font-size:11px;color:var(--text2)\">'+i.total+' lid</div></div><span class=\"badge b-green\">Faol</span></div>';}).join('');\n\n    $('content').innerHTML=\n      '<div class=\"card\" style=\"background:linear-gradient(135deg,rgba(0,184,148,.15),rgba(0,184,148,.05));border-color:rgba(0,184,148,.3)\"><div class=\"card-body\">'+\n        '<div style=\"font-size:11px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:.6px;margin-bottom:8px\">TARIF QOLDIGHI</div>'+\n        '<div style=\"display:flex;justify-content:space-between;margin-bottom:8px\"><div style=\"font-size:26px;font-weight:800\">'+((CU.plan_leads||1000)-(CU.plan_used||0))+' <span style=\"font-size:14px;color:var(--text2)\">lid qoldi</span></div><div style=\"font-size:13px;color:var(--text2)\">'+(CU.plan_used||0)+'/'+(CU.plan_leads||1000)+'</div></div>'+\n        '<div style=\"height:8px;background:var(--bg3);border-radius:4px;overflow:hidden\"><div style=\"height:100%;width:'+pct+'%;background:'+(pct>80?'#e74c3c':'var(--green)')+';border-radius:4px\"></div></div>'+\n      '</div></div>'+\n      '<div class=\"stats-row\">'+\n        '<div class=\"stat\"><div class=\"stat-icon\">D</div><div class=\"stat-num\">'+(s.today||0)+'</div><div class=\"stat-label\">Bugun</div></div>'+\n        '<div class=\"stat\"><div class=\"stat-icon\">H</div><div class=\"stat-num\">'+(s.week||0)+'</div><div class=\"stat-label\">Hafta</div></div>'+\n        '<div class=\"stat\"><div class=\"stat-icon\">O</div><div class=\"stat-num\">'+(s.month||0)+'</div><div class=\"stat-label\">Oy</div></div>'+\n        '<div class=\"stat\"><div class=\"stat-icon\">J</div><div class=\"stat-num\">'+(s.total||0)+'</div><div class=\"stat-label\">Jami</div></div>'+\n      '</div>'+\n      '<div class=\"card\"><div class=\"card-head\"><h3>Integratsiyalar</h3></div><div class=\"card-body\">'+integHtml+'</div></div>';\n  });\n}\n\n// \u2500\u2500 INTEGRATSIYALAR \u2500\u2500\nvar _dt='telegram';\nfunction vInt(){\n  api('/api/integrations').then(function(r){\n    var its=r.integrations||[];\n    var html='<div style=\"display:flex;justify-content:space-between;align-items:center;margin-bottom:16px\"><div style=\"font-size:14px;color:var(--text2)\">Jami: '+its.length+' ta</div><button onclick=\"openNewInteg()\" style=\"background:var(--green);color:#fff;border:none;padding:10px 18px;border-radius:9px;font-size:14px;font-weight:600;cursor:pointer\">+ Yangi integratsiya</button></div>';\n    if(its.length){\n      html+=its.map(function(it){\n        return '<div class=\"integ-card\"><div class=\"integ-head\"><span class=\"integ-status '+it.status+'\">'+(it.status==='active'?'Faol':'Pauza')+'</span><div class=\"integ-actions\"><div class=\"ic-btn\" onclick=\"toggleIt('+it.id+')\" title=\"Pauza/Start\">||</div><div class=\"ic-btn\" onclick=\"testIt('+it.id+')\" title=\"Test\">T</div><div class=\"ic-btn\" onclick=\"delIt('+it.id+')\" title=\"Ochirish\">X</div></div></div><div class=\"integ-name\">'+it.name+'</div><div class=\"integ-meta\">'+(it.source==='instagram'?'Instagram':'Facebook')+' => '+(it.dest_type==='sheets'?'Google Sheets':it.dest_group_id?'Telegram Guruh':'Telegram')+'</div><div class=\"integ-meta\" style=\"margin-top:4px\">Webhook: <code style=\"background:var(--bg);padding:2px 6px;border-radius:4px;color:var(--green);font-size:11px\">'+it.webhook_token+'</code></div></div>';\n      }).join('');\n    }else{\n      html+='<div style=\"text-align:center;color:var(--text2);padding:40px\">Hali integratsiya yoq</div>';\n    }\n    $('content').innerHTML=html;\n  });\n}\n\nfunction openNewInteg(){\n  openModal(\n    '<div class=\"modal-head\"><div class=\"modal-title\">+ Yangi integratsiya</div><button class=\"modal-close\" onclick=\"closeModal()\">X</button></div>'+\n    '<div class=\"mfield\"><label>Nom</label><input id=\"mi-name\" placeholder=\"Masalan: Fitnes forma\"></div>'+\n    '<div class=\"mfield\"><label>Manba</label><select id=\"mi-src\"><option value=\"facebook\">Facebook</option><option value=\"instagram\">Instagram</option></select></div>'+\n    '<div class=\"mfield\"><label>Yetkazish joyi</label>'+\n      '<div class=\"dest-opts\">'+\n        '<div class=\"dest-opt sel\" onclick=\"sDest(this,\\'telegram\\')\"><div class=\"do-icon\">TG</div><div><div class=\"do-title\">Telegram shaxsiy</div><div class=\"do-sub\">Lidlar chatga</div></div><div class=\"do-check\">ok</div></div>'+\n        '<div class=\"dest-opt\" onclick=\"sDest(this,\\'group\\')\"><div class=\"do-icon\">GR</div><div><div class=\"do-title\">Telegram guruh</div><div class=\"do-sub\">Jamoaviy chat</div></div><div class=\"do-check\"></div></div>'+\n        '<div class=\"dest-opt\" onclick=\"sDest(this,\\'sheets\\')\"><div class=\"do-icon\">SH</div><div><div class=\"do-title\">Google Sheets</div><div class=\"do-sub\">Jadval</div></div><div class=\"do-check\"></div></div>'+\n      '</div>'+\n    '</div>'+\n    '<div id=\"mi-extra\"></div>'+\n    '<div class=\"modal-btns\"><button class=\"m-btn\" onclick=\"closeModal()\">Bekor</button><button class=\"m-btn primary\" onclick=\"createIt()\">Yaratish</button></div>'\n  );\n  _dt='telegram';\n}\nfunction sDest(el,type){\n  _dt=type;\n  document.querySelectorAll('.dest-opt').forEach(function(o){o.classList.remove('sel');o.querySelector('.do-check').textContent='';});\n  el.classList.add('sel');el.querySelector('.do-check').textContent='ok';\n  var ex=$('mi-extra');\n  if(type==='group') ex.innerHTML='<div class=\"mfield\"><label>Guruh Chat ID</label><input id=\"mi-dest\" placeholder=\"-1001234567890\"></div>';\n  else if(type==='sheets') ex.innerHTML='<div class=\"mfield\"><label>Google Sheets Webhook URL</label><input id=\"mi-dest\" placeholder=\"https://script.google.com/...\"></div>';\n  else ex.innerHTML='';\n}\nfunction createIt(){\n  var name=$('mi-name').value.trim();\n  if(!name){toast('Nom kiriting','err');return;}\n  var body={name:name,source:$('mi-src').value,dest_type:_dt};\n  var destEl=$('mi-dest');\n  if(destEl&&_dt==='group') body.dest_group_id=destEl.value.trim();\n  else if(destEl&&_dt==='sheets') body.dest_sheets_url=destEl.value.trim();\n  api('/api/integrations',{method:'POST',body:body}).then(function(r){\n    if(r.ok){closeModal();toast('Integratsiya yaratildi!');vInt();}\n    else toast(r.error,'err');\n  });\n}\nfunction toggleIt(id){api('/api/integrations/'+id+'/toggle',{method:'POST'}).then(function(){toast('Holat ozgartirildi!');vInt();});}\nfunction testIt(id){toast('Test yuborilmoqda...');api('/api/integrations/'+id+'/test',{method:'POST'}).then(function(r){toast(r.delivered?'Test lid yetkazildi!':'Yetkazilmadi','err');});}\nfunction delIt(id){if(!confirm('Ochirmoqchimisiz?'))return;api('/api/integrations/'+id,{method:'DELETE'}).then(function(){toast('Ochirildi!');vInt();});}\n\n// \u2500\u2500 ULANISHLAR (CONNECTIONS) \u2500\u2500\nfunction vConn(){\n  var urlP=new URLSearchParams(window.location.search);\n  if(urlP.get('fb_success')) toast('Facebook muvaffaqiyatli ulandi!');\n  if(urlP.get('fb_error')) toast('Facebook xato: '+urlP.get('fb_error'),'err');\n  if(urlP.get('fb_success')||urlP.get('fb_error')) window.history.replaceState({},'','/');\n\n  api('/api/bot-link').then(function(lr){\n    api('/api/fb/pages').then(function(fbR){\n      var pages=fbR.pages||[];\n      var fbSection;\n      if(pages.length){\n        var rows=pages.map(function(p){\n          return '<tr><td><span style=\"display:flex;align-items:center;gap:6px\"><span style=\"width:22px;height:22px;background:#1877f2;border-radius:5px;display:flex;align-items:center;justify-content:center;font-size:12px;color:#fff;font-weight:700\">f</span> Facebook</span></td><td><strong>'+p.name+'</strong></td><td><span class=\"badge b-green\">Ulangan</span></td><td><button onclick=\"fbDisconnect()\" style=\"background:none;border:1px solid var(--border);color:var(--red);padding:5px 10px;border-radius:7px;font-size:11px;cursor:pointer;font-family:inherit\">Uzish</button></td></tr>';\n        }).join('');\n        fbSection='<table><thead><tr><th>Manba</th><th>Sahifa nomi</th><th>Holat</th><th>Amal</th></tr></thead><tbody>'+rows+'</tbody></table>';\n      }else{\n        fbSection='<div style=\"text-align:center;padding:32px\">'+\n          '<div style=\"font-size:40px;margin-bottom:12px\">F</div>'+\n          '<div style=\"font-size:15px;font-weight:600;margin-bottom:6px\">Facebook ulanmagan</div>'+\n          '<div style=\"font-size:13px;color:var(--text2);margin-bottom:20px\">Facebook akkauntingizni ulab, Lead Ads formalaringizdan lidlar oling</div>'+\n          '<button onclick=\"fbConnect()\" style=\"background:#1877f2;color:#fff;border:none;padding:12px 28px;border-radius:10px;font-size:14px;font-weight:600;cursor:pointer\">Facebook bilan ulash</button>'+\n        '</div>';\n      }\n\n      var tgStatus=CU.tg_connected?'<span class=\"badge b-green\">Ulangan</span>':'<span class=\"badge b-gray\">Ulanmagan</span>';\n      var tgLink=lr.link||'https://t.me/lidbekmedia_bot';\n\n      $('content').innerHTML=\n        '<div style=\"display:flex;justify-content:space-between;align-items:center;margin-bottom:16px\">'+\n          '<div><div style=\"font-size:18px;font-weight:700\">Ulanishlar</div><div style=\"font-size:13px;color:var(--text2)\">Lid manbalari va yetkazish kanallarini boshqaring</div></div>'+\n          '<button onclick=\"openConnModal()\" style=\"background:var(--green);color:#fff;border:none;padding:10px 18px;border-radius:9px;font-size:14px;font-weight:600;cursor:pointer\">+ Profil ulash</button>'+\n        '</div>'+\n\n        '<div class=\"card\">'+\n          '<div class=\"card-head\"><h3>Facebook Lead Ads ('+pages.length+')</h3></div>'+\n          '<div class=\"card-body\">'+fbSection+'</div>'+\n        '</div>'+\n\n        '<div class=\"card\">'+\n          '<div class=\"card-head\"><h3>Telegram Bot</h3></div>'+\n          '<div class=\"card-body\">'+\n            '<div style=\"display:flex;align-items:center;justify-content:space-between;padding:14px;background:var(--bg3);border-radius:10px;flex-wrap:wrap;gap:10px\">'+\n              '<div style=\"display:flex;align-items:center;gap:12px\">'+\n                '<div style=\"font-size:32px\">BOT</div>'+\n                '<div><div style=\"font-size:14px;font-weight:600\">@lidbekmedia_bot</div><div style=\"font-size:12px;color:var(--text2)\">Lidlar Telegram chatga yetkaziladi</div></div>'+\n              '</div>'+\n              '<div style=\"display:flex;align-items:center;gap:8px\">'+tgStatus+\n                '<a href=\"'+tgLink+'\" target=\"_blank\" class=\"tg-btn\">Ulash</a>'+\n              '</div>'+\n            '</div>'+\n            (CU.tg_connected?'<div style=\"margin-top:10px;display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:rgba(0,184,148,.08);border:1px solid rgba(0,184,148,.2);border-radius:9px\"><div style=\"font-size:13px\">Ulangan. Lidlar chatga tushadi.</div><button onclick=\"disconnectTg()\" style=\"background:none;border:1px solid var(--border);color:var(--text2);padding:6px 12px;border-radius:7px;font-size:12px;cursor:pointer;font-family:inherit\">Uzish</button></div>':'')+\n          '</div>'+\n        '</div>'+\n\n        '<div class=\"card\">'+\n          '<div class=\"card-head\"><h3>Google Sheets</h3><span class=\"badge b-gray\">Tez orada</span></div>'+\n          '<div class=\"card-body\"><div style=\"text-align:center;padding:20px;opacity:.5\"><div style=\"font-size:32px;margin-bottom:8px\">GS</div><div style=\"font-size:13px;color:var(--text2)\">Google Sheets integratsiyasi tez orada</div></div></div>'+\n        '</div>';\n    });\n  });\n}\n\nfunction fbConnect(){window.location.href='/auth/facebook';}\nfunction fbDisconnect(){api('/api/fb/disconnect',{method:'POST'}).then(function(){toast('Facebook uzildi');vConn();});}\nfunction disconnectTg(){api('/api/bot-disconnect',{method:'POST'}).then(function(){CU.tg_connected=false;toast('Uzildi');vConn();});}\n\nfunction openConnModal(){\n  openModal(\n    '<div class=\"modal-head\"><div class=\"modal-title\">+ Profil ulash</div><button class=\"modal-close\" onclick=\"closeModal()\">X</button></div>'+\n    '<div style=\"font-size:13px;color:var(--text2);margin-bottom:16px\">Qaysi platformani ulash?</div>'+\n    '<div style=\"display:grid;grid-template-columns:1fr 1fr;gap:10px\">'+\n      '<div class=\"conn-platform\" onclick=\"fbConnect();closeModal()\">'+\n        '<div style=\"display:flex;align-items:center;gap:8px;margin-bottom:6px\">'+\n          '<div style=\"width:28px;height:28px;background:#1877f2;border-radius:6px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:14px\">f</div>'+\n          '<div style=\"font-size:14px;font-weight:600\">Facebook</div>'+\n          '<span style=\"background:rgba(52,152,219,.1);color:#3498db;font-size:9px;font-weight:700;padding:2px 6px;border-radius:4px\">OAuth</span>'+\n        '</div>'+\n        '<div style=\"font-size:12px;color:var(--text2)\">Facebook Lead Ads orqali lidlar</div>'+\n      '</div>'+\n      '<div class=\"conn-platform disabled\" onclick=\"toast(\\'Tez orada!\\')\">'+\n        '<div style=\"display:flex;align-items:center;gap:8px;margin-bottom:6px\">'+\n          '<div style=\"width:28px;height:28px;background:#34a853;border-radius:6px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:14px\">G</div>'+\n          '<div style=\"font-size:14px;font-weight:600\">Google Sheets</div>'+\n          '<span style=\"background:rgba(52,152,219,.1);color:#3498db;font-size:9px;font-weight:700;padding:2px 6px;border-radius:4px\">OAuth</span>'+\n        '</div>'+\n        '<div style=\"font-size:12px;color:var(--text2)\">Jadvalga avtomatik yozish</div>'+\n      '</div>'+\n      '<div class=\"conn-platform\" onclick=\"loadView(\\'c-int\\');closeModal()\">'+\n        '<div style=\"display:flex;align-items:center;gap:8px;margin-bottom:6px\">'+\n          '<div style=\"width:28px;height:28px;background:var(--bg);border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:14px\">TG</div>'+\n          '<div style=\"font-size:14px;font-weight:600\">Telegram bot</div>'+\n          '<span style=\"background:rgba(52,152,219,.1);color:#3498db;font-size:9px;font-weight:700;padding:2px 6px;border-radius:4px\">Token</span>'+\n        '</div>'+\n        '<div style=\"font-size:12px;color:var(--text2)\">Guruh yoki chatga yetkazish</div>'+\n      '</div>'+\n      '<div class=\"conn-platform disabled\" onclick=\"toast(\\'Tez orada!\\')\">'+\n        '<div style=\"display:flex;align-items:center;gap:8px;margin-bottom:6px\">'+\n          '<div style=\"width:28px;height:28px;background:var(--bg);border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:14px\">B</div>'+\n          '<div style=\"font-size:14px;font-weight:600\">Bitrix24</div>'+\n          '<span style=\"background:rgba(52,152,219,.1);color:#3498db;font-size:9px;font-weight:700;padding:2px 6px;border-radius:4px\">Webhook</span>'+\n        '</div>'+\n        '<div style=\"font-size:12px;color:var(--text2)\">CRM portalga ulash</div>'+\n      '</div>'+\n    '</div>'\n  );\n}\n\n// \u2500\u2500 HISOBOTLAR \u2500\u2500\nfunction vRep(){\n  api('/api/reports').then(function(r){\n    var s=r.stats||{};\n    var its=r.integrations||[];\n    $('content').innerHTML=\n      '<div class=\"stats-row\">'+\n        '<div class=\"stat\"><div class=\"stat-num\">'+(s.today||0)+'</div><div class=\"stat-label\">Bugun</div></div>'+\n        '<div class=\"stat\"><div class=\"stat-num\">'+(s.week||0)+'</div><div class=\"stat-label\">Hafta</div></div>'+\n        '<div class=\"stat\"><div class=\"stat-num\">'+(s.month||0)+'</div><div class=\"stat-label\">Oy</div></div>'+\n        '<div class=\"stat\"><div class=\"stat-num\">'+(s.total||0)+'</div><div class=\"stat-label\">Jami</div></div>'+\n      '</div>'+\n      '<div class=\"card\"><div class=\"card-head\"><h3>Integratsiyalar samaradorligi</h3></div><div class=\"card-body\">'+\n        (its.length?its.map(function(i){return '<div style=\"background:var(--bg3);border-radius:9px;padding:14px;margin-bottom:8px\"><div style=\"display:flex;justify-content:space-between;margin-bottom:8px\"><div style=\"font-size:14px;font-weight:600\">'+i.name+'</div><div style=\"font-size:14px;font-weight:700;color:var(--green)\">100%</div></div><div style=\"height:6px;background:var(--bg);border-radius:3px;overflow:hidden\"><div style=\"height:100%;width:100%;background:var(--green);border-radius:3px\"></div></div><div style=\"font-size:12px;color:var(--text2);margin-top:6px\">'+i.total+' lid</div></div>';}).join(''):'<div style=\"text-align:center;color:var(--text2);padding:20px\">Hali yoq</div>')+\n      '</div></div>';\n  });\n}\n\n// \u2500\u2500 TARIFLAR \u2500\u2500\nfunction vPlans(){\n  var pd=[\n    {key:'free',name:'Bepul',desc:'Boshlash uchun',price:'Bepul',leads:1000},\n    {key:'pro',name:'Professional',desc:\"O'sayotgan bizneslar\",price:'49 000',leads:5000},\n    {key:'business',name:'Biznes',desc:'Barqaror bizneslar',price:'69 000',leads:10000},\n    {key:'corporate',name:'Korporativ',desc:'Katta biznes',price:'89 000',leads:null},\n  ];\n  $('content').innerHTML=\n    '<div style=\"background:linear-gradient(135deg,var(--green),#27ae60);border-radius:14px;padding:20px;margin-bottom:16px;color:#fff\"><div style=\"font-size:12px;opacity:.8;margin-bottom:4px\">BALANSINGIZ</div><div style=\"font-size:36px;font-weight:800\">'+(CU.balance||0)+' som</div></div>'+\n    '<div class=\"plan-grid\">'+pd.map(function(p){\n      var cur=CU.plan===p.key;\n      return '<div class=\"plan-card'+(cur?' current':'')+'\">'+\n        (cur?'<div class=\"plan-current-tag\">Joriy</div>':'')+\n        '<div class=\"plan-name\">'+p.name+'</div>'+\n        '<div style=\"font-size:12px;color:var(--text2);margin-bottom:10px\">'+p.desc+'</div>'+\n        '<div class=\"plan-price\">'+p.price+(p.price!=='Bepul'?'<span> som</span>':'')+'</div>'+\n        '<div class=\"plan-leads\">'+(p.leads?p.leads.toLocaleString()+' lid/oy':'Cheksiz')+'</div>'+\n        '<button class=\"plan-btn\" '+(cur?'disabled':'onclick=\"buyPlan(\\''+p.key+'\\')\"')+'>'+(cur?'Faol':'Sotib olish')+'</button>'+\n      '</div>';\n    }).join('')+'</div>';\n}\nfunction buyPlan(plan){\n  api('/api/payment/create',{method:'POST',body:{plan:plan}}).then(function(r){\n    if(r.ok) window.open(r.url,'_blank');\n    else toast(r.error,'err');\n  });\n}\n\n// \u2500\u2500 SOZLAMALAR \u2500\u2500\nfunction vSet(){\n  api('/api/bot-link').then(function(lr){\n    $('content').innerHTML=\n      '<div class=\"card\"><div class=\"card-head\"><h3>Profil</h3></div><div class=\"card-body\">'+\n        '<div class=\"sfield\"><label>Ism</label><input id=\"sf-name\" value=\"'+(CU.name||'')+'\"></div>'+\n        '<div class=\"sfield\"><label>Telefon</label><input id=\"sf-phone\" value=\"'+(CU.phone||'')+'\"></div>'+\n        '<button class=\"save-btn\" onclick=\"savePr()\">Saqlash</button>'+\n      '</div></div>'+\n      '<div class=\"card\"><div class=\"card-head\"><h3>Parol</h3></div><div class=\"card-body\">'+\n        '<div class=\"sfield\"><label>Joriy parol</label><input id=\"sf-cur\" type=\"password\"></div>'+\n        '<div class=\"sfield\"><label>Yangi parol</label><input id=\"sf-new\" type=\"password\"></div>'+\n        '<button class=\"save-btn\" onclick=\"changePas()\">Ozgartirish</button>'+\n      '</div></div>'+\n      '<div class=\"card\"><div class=\"card-head\"><h3>Telegram Bot</h3></div><div class=\"card-body\">'+\n        '<div class=\"sfield\"><label>Telegram ID</label><input value=\"'+(CU.tg_id||'')+'\" disabled></div>'+\n        '<div style=\"margin-top:12px\">'+(CU.tg_connected?'<span class=\"badge b-green\">Ulangan</span>':'<span class=\"badge b-gray\">Ulanmagan</span>')+'</div>'+\n        '<div style=\"margin-top:12px\"><a href=\"'+(lr.link||'https://t.me/lidbekmedia_bot')+'\" target=\"_blank\" class=\"tg-btn\">Botni ulash</a></div>'+\n      '</div></div>';\n  });\n}\nfunction savePr(){api('/api/profile',{method:'POST',body:{name:$('sf-name').value,phone:$('sf-phone').value}}).then(function(r){if(r.ok){CU=r.user;toast('Saqlandi!');$('sb-name').textContent=CU.name;}else toast(r.error,'err');});}\nfunction changePas(){var cur=$('sf-cur').value,np=$('sf-new').value;if(!cur||!np){toast('Parollarni kiriting','err');return;}api('/api/profile/password',{method:'POST',body:{current:cur,newpass:np}}).then(function(r){if(r.ok)toast('Parol ozgartirildi!');else toast(r.error,'err');});}\n\n// \u2500\u2500 ADMIN \u2500\u2500\nfunction vAdminHome(){\n  api('/api/admin/stats').then(function(r){\n    $('content').innerHTML=\n      '<div class=\"stats-row\">'+\n        '<div class=\"stat\"><div class=\"stat-num\">'+(r.users||0)+'</div><div class=\"stat-label\">Foydalanuvchilar</div></div>'+\n        '<div class=\"stat\"><div class=\"stat-num\">'+(r.today||0)+'</div><div class=\"stat-label\">Bugungi lidlar</div></div>'+\n        '<div class=\"stat\"><div class=\"stat-num\">'+(r.leads||0)+'</div><div class=\"stat-label\">Jami lidlar</div></div>'+\n        '<div class=\"stat\"><div class=\"stat-num\">'+(r.delivered||0)+'</div><div class=\"stat-label\">Yetkazildi</div></div>'+\n      '</div>';\n  });\n}\nfunction vAdminUsers(){\n  api('/api/admin/users').then(function(r){\n    var rows=(r.users||[]).map(function(u){return '<tr><td><strong>'+u.name+'</strong></td><td>'+u.phone+'</td><td><span class=\"badge b-green\">'+u.plan+'</span></td><td>'+(u.leads_total||0)+'</td><td>'+(u.tg_connected?'<span class=\"badge b-green\">OK</span>':'<span class=\"badge b-gray\">-</span>')+'</td><td><button onclick=\"adPlan('+u.id+',\\''+u.plan+'\\')\" style=\"background:var(--bg3);border:1px solid var(--border);color:var(--text2);padding:5px 10px;border-radius:7px;font-size:11px;cursor:pointer;font-family:inherit\">Tarif</button></td></tr>';}).join('');\n    $('content').innerHTML='<div class=\"card\"><div class=\"card-head\"><h3>Foydalanuvchilar ('+(r.users||[]).length+')</h3></div><table><thead><tr><th>Ism</th><th>Telefon</th><th>Tarif</th><th>Lidlar</th><th>TG</th><th>Amal</th></tr></thead><tbody>'+rows+'</tbody></table></div>';\n  });\n}\nfunction adPlan(id,cur){\n  openModal('<div class=\"modal-head\"><div class=\"modal-title\">Tarif ozgartirish</div><button class=\"modal-close\" onclick=\"closeModal()\">X</button></div><div class=\"mfield\"><label>Tarif</label><select id=\"aup\"><option value=\"free\" '+(cur==='free'?'selected':'')+'>Bepul (1,000)</option><option value=\"pro\" '+(cur==='pro'?'selected':'')+'>Professional (5,000)</option><option value=\"business\" '+(cur==='business'?'selected':'')+'>Biznes (10,000)</option><option value=\"corporate\" '+(cur==='corporate'?'selected':'')+'>Korporativ</option></select></div><div class=\"modal-btns\"><button class=\"m-btn\" onclick=\"closeModal()\">Bekor</button><button class=\"m-btn primary\" onclick=\"saveAdPlan('+id+')\">Saqlash</button></div>');\n}\nfunction saveAdPlan(id){\n  var plan=$('aup').value;\n  var leads={free:1000,pro:5000,business:10000,corporate:999999}[plan];\n  api('/api/admin/user/'+id+'/plan',{method:'POST',body:{plan:plan,leads:leads}}).then(function(){closeModal();toast('Tarif yangilandi!');vAdminUsers();});\n}\nfunction vAdminLeads(){\n  api('/api/admin/leads').then(function(r){\n    var rows=(r.leads||[]).map(function(l){return '<tr><td><strong>'+(l.full_name||'\u2014')+'</strong></td><td style=\"color:var(--green)\">'+(l.phone||'\u2014')+'</td><td>'+(l.user_name||'\u2014')+'</td><td style=\"font-size:11px;color:var(--text2)\">'+(l.created_at||'').slice(0,16)+'</td><td><span class=\"badge '+(l.delivered?'b-green':'b-red')+'\">'+(l.delivered?'OK':'X')+'</span></td></tr>';}).join('');\n    $('content').innerHTML='<div class=\"card\"><div class=\"card-head\"><h3>Lidlar ('+(r.leads||[]).length+')</h3></div><table><thead><tr><th>Ism</th><th>Telefon</th><th>Foydalanuvchi</th><th>Sana</th><th>Holat</th></tr></thead><tbody>'+rows+'</tbody></table></div>';\n  });\n}\nfunction vAdminBc(){\n  $('content').innerHTML='<div class=\"card\" style=\"max-width:500px\"><div class=\"card-head\"><h3>Xabar yuborish</h3></div><div class=\"card-body\"><div class=\"sfield\"><label>Xabar</label><textarea id=\"bc-msg\" style=\"width:100%;background:var(--bg3);border:1px solid var(--border);border-radius:9px;padding:12px 14px;color:var(--text);font-size:14px;font-family:inherit;outline:none;resize:vertical;min-height:100px\"></textarea></div><button class=\"save-btn\" onclick=\"sendBc()\">Yuborish</button></div></div>';\n}\nfunction sendBc(){\n  var msg=$('bc-msg').value.trim();\n  if(!msg){toast('Xabar kiriting','err');return;}\n  api('/api/admin/broadcast',{method:'POST',body:{message:msg}}).then(function(r){if(r.ok)toast(r.sent+' ta foydalanuvchiga yuborildi!');else toast(r.error,'err');});\n}\n\nboot();\n</script>\n</body>\n</html>\n";


app.get('*', (req,res) => {
  res.setHeader('Content-Type','text/html;charset=utf-8');
  res.send(_HTML);
});

app.listen(PORT, () => console.log('BekMedia: http://localhost:' + PORT));
}
