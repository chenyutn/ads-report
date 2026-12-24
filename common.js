/* 兩頁共用：登入、Google Ads 連線、品牌選單。改這裡，報表下載和追蹤碼檢查會一起變 */
var CLIENT_ID='685479749051-0qvlmm3dnlj9q6otvf91kj0rrm31o51s.apps.googleusercontent.com';
/* 登入服務（Apps Script）：保管長期鑰匙，讓登入一次可用 7 天 */
var BACKEND='https://script.google.com/macros/s/AKfycbzESTIq9-CKoDsu3UbSOMT359sQLWa-yjKX31E5T0X0x9b6opn1G33ralalFVclumYW/exec';
var API='https://googleads.googleapis.com/v26/',SESS_KEY='ads_sess',TOK_KEY='ads_tok',PICK_KEY='ads_pick',CAT_KEY='ads_cat';
var REDIRECT=location.origin+location.pathname.replace(/[^\/]*$/,''),PAGE=document.body.dataset.page; /* report 或 gtm */
var token='',tokenExp=0,refreshing=null,groups=[],chosen=new Set(ls(PICK_KEY)||[]),busy=false,stopped=false,pk={st:'out',msg:'',term:'',open:{}};
function $(id){return document.getElementById(id)}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function ls(k,v){try{if(v===undefined)return JSON.parse(localStorage.getItem(k)||'null');if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v))}catch(e){return null}}
function say(t,c){$('status').textContent=t;$('status').className='full '+(c||'muted')}
function sleep(ms){return new Promise(function(r){setTimeout(r,ms)})}
async function pool(list,n,fn,halt){var i=0;await Promise.all(Array.from({length:Math.min(n,list.length)},async function(){while(i<list.length&&!(halt&&stopped))await fn(list[i++])}))}
/* 帶人到還沒填的那一列 */
function need(id,msg){var r=$(id);r.scrollIntoView({behavior:'smooth',block:'center'});r.classList.remove('flash');void r.offsetWidth;r.classList.add('flash');hint=!!msg;say(msg,'err')}
/* 開始動手改了，就把提醒收掉 */
var hint=false;['input','click'].forEach(function(t){document.addEventListener(t,function(e){if(hint&&e.target.closest('.sheet')){hint=false;say('')}},true)});

/* ---------- Google Ads ---------- */
async function api(path,body,mgr,again){await ensureToken();var used=token,h={Authorization:'Bearer '+token};if(body)h['Content-Type']='application/json';if(mgr)h['login-customer-id']=String(mgr);
  var r=await fetch(API+path,{method:body?'POST':'GET',headers:h,body:body?JSON.stringify(body):undefined}),t=await r.text(),j=null;try{j=JSON.parse(t)}catch(e){}
  if(r.status===401&&!again){if(token===used){tokenExp=0;ls(TOK_KEY,null)}return api(path,body,mgr,true)}
  if(!r.ok){if(r.status===401)relogin();var e=((Array.isArray(j)?j[0]:j)||{}).error||{};var d=(e.details||[]).flatMap(function(x){return x.errors||[]}).map(function(x){return x.message})[0]||e.message||t.slice(0,150);throw new Error('（'+r.status+'）'+d)}
  return j}
async function search(id,mgr,q){return((await api('customers/'+id+'/googleAds:searchStream',{query:q},mgr))||[]).flatMap(function(x){return x.results||[]})}
/* 看得到的帳戶。同一個分頁 30 分鐘內記住，切換兩頁時不用重等 */
async function loadCatalog(force){var s=session(),c=null;try{c=JSON.parse(sessionStorage.getItem(CAT_KEY)||'null')}catch(e){}
  if(!force&&c&&c.sid===s.sid&&Date.now()-c.at<18e5){groups=c.g;pk.bad=c.bad;pk.st='ok';renderPicker();return}
  pk.st='load';renderPicker();
  var ids=((await api('customers:listAccessibleCustomers')).resourceNames||[]).map(function(x){return x.split('/').pop()}),solo=[],gs=[],bad=0;
  await pool(ids,5,async function(id){try{var c=(await search(id,null,'SELECT customer.id, customer.manager, customer.descriptive_name, customer.status FROM customer LIMIT 1'))[0].customer;
      if(!c.manager){if(c.status==='ENABLED')solo.push({id:id,mgr:null,name:c.descriptiveName||id});return}
      var k=await search(id,null,"SELECT customer_client.id, customer_client.descriptive_name FROM customer_client WHERE customer_client.manager = FALSE AND customer_client.status = 'ENABLED'");
      if(k.length)gs.push({id:id,name:c.descriptiveName||id,accts:k.map(function(x){return{id:String(x.customerClient.id),mgr:id,name:x.customerClient.descriptiveName||String(x.customerClient.id)}}).sort(byName)})
    }catch(e){if(e.login)throw e;bad++}});
  gs.sort(byName);if(solo.length)gs.push({id:'solo',name:'直接給你權限的帳戶',accts:solo.sort(byName)});
  groups=gs;pk.bad=bad;pk.st='ok';try{sessionStorage.setItem(CAT_KEY,JSON.stringify({sid:s.sid,at:Date.now(),g:gs,bad:bad}))}catch(e){}renderPicker()}
function byName(a,b){return a.name.localeCompare(b.name)}

/* ---------- 品牌選單（兩頁共用選擇） ---------- */
function picked(){var seen={},out=[];groups.forEach(function(g){g.accts.forEach(function(a){if(chosen.has(a.id)&&!seen[a.id]){seen[a.id]=1;out.push(a)}})});return out}
function pickedText(){var left=picked().map(function(a){return a.id}),n=left.length,names=[];
  groups.slice().sort(function(a,b){return b.accts.length-a.accts.length}).forEach(function(g){if(g.accts.length&&g.id!=='solo'&&g.accts.every(function(a){return chosen.has(a.id)})&&g.accts.some(function(a){return left.indexOf(a.id)>=0})){names.push(g.name);left=left.filter(function(i){return!g.accts.some(function(a){return a.id===i})})}});
  picked().forEach(function(a){if(left.indexOf(a.id)>=0)names.push(a.name)});return names.slice(0,2).join('、')+(names.length>2?' 等 '+names.length+' 項':'')+(n>1?'（'+n+' 個帳戶）':'')}
function renderPicker(){var b=$('picker');
  if(pk.st==='out')b.innerHTML='<p style="margin:0 0 10px">'+(pk.msg?'<span class="err">'+esc(pk.msg)+'</span>':'登入後，這裡會列出你看得到的品牌。')+'</p><button id="signin" class="primary">用公司帳號登入 Google Ads</button><p class="muted" style="margin:8px 0 0">登入一次可用 7 天，兩頁共用。登入憑證由工具管理者的 Google 帳號代為保管，按「登出」會立刻刪除。</p>';
  else if(pk.st==='load')b.innerHTML='<span class="muted">正在找你看得到的品牌，第一次大約要 10 秒…</span>';
  else if(pk.st==='err')b.innerHTML='<p class="err" style="margin:0 0 8px">'+esc(pk.msg)+'</p><button data-act="reload">再試一次</button>';
  else if(!groups.length)b.innerHTML='這個帳號看不到任何 Google Ads 帳戶。請換一個帳號，或請管理者開權限。 <button data-act="switch">換帳號</button>';
  else{if(!$('pkList')){b.innerHTML='<div class="pk-top"><input type="search" id="pkFind" placeholder="搜尋品牌、帳戶名稱或編號" aria-label="搜尋品牌或帳戶"><span id="pkN" class="muted"></span><button class="link" data-act="clear">全部取消</button><button class="link" data-act="reload">重新整理名單</button></div><div class="pk-list" id="pkList"></div>'+(pk.bad?'<p class="muted" style="margin:6px 0 0">有 '+pk.bad+' 個帳戶讀不到，通常是已停用。</p>':'');
      /* 上次選過的排最前面 */
      groups.sort(function(x,y){var f=function(g){return g.accts.some(function(a){return chosen.has(a.id)})?0:g.id==='solo'?2:1};return f(x)-f(y)||byName(x,y)});if(groups.length===1)pk.open[groups[0].id]=1;$('pkFind').value=pk.term}
    renderList()}
  if($('signin'))$('signin').onclick=signin;changed()}
function renderList(){var t=pk.term.toLowerCase(),has=function(x){return x.name.toLowerCase().indexOf(t)>=0||String(x.id).indexOf(t.replace(/-/g,''))>=0&&/\d/.test(t)},h='';
  groups.forEach(function(g){var whole=!t||has(g),k=whole?g.accts:g.accts.filter(has);if(!k.length)return;var n=g.accts.filter(function(a){return chosen.has(a.id)}).length,open=pk.open[g.id]||(t&&!whole);
    h+='<div class="g'+(n?' on':'')+'"><label><input type="checkbox" data-g="'+esc(g.id)+'"'+(n===g.accts.length?' checked':'')+(n&&n<g.accts.length?' data-half':'')+'><b>'+esc(g.name)+'</b> <span class="muted">'+(n&&n<g.accts.length?'選了 '+n+' / ':'')+g.accts.length+' 個帳戶</span></label>'+(g.accts.length>1?'<button class="link" data-o="'+esc(g.id)+'">'+(open?'收起':'只選部分帳戶')+'</button>':'')+'</div>';
    if(open)h+='<div class="kids">'+k.map(function(a){return'<label><input type="checkbox" data-a="'+esc(a.id)+'"'+(chosen.has(a.id)?' checked':'')+'>'+esc(a.name)+' <span class="muted">'+esc(a.id)+'</span></label>'}).join('')+'</div>'});
  $('pkList').innerHTML=h||'<p class="muted" style="padding:0 12px">找不到「'+esc(pk.term)+'」，換個關鍵字試試。</p>';[].forEach.call($('pkList').querySelectorAll('[data-half]'),function(x){x.indeterminate=true});
  $('pkN').textContent=picked().length?'已選 '+picked().length+' 個帳戶':'打勾選一個或多個品牌'}
function setPick(ids,on){ids.forEach(function(i){on?chosen.add(i):chosen.delete(i)});ls(PICK_KEY,[...chosen]);var k=document.activeElement&&document.activeElement.dataset||{};renderList();var q=k.g?'[data-g="'+k.g+'"]':k.a?'[data-a="'+k.a+'"]':'';if(q&&$('pkList').querySelector(q))$('pkList').querySelector(q).focus({preventScroll:true});changed()}
$('picker').addEventListener('change',function(e){var d=e.target.dataset;if(d.g)setPick(groups.filter(function(g){return g.id===d.g})[0].accts.map(function(a){return a.id}),e.target.checked);else if(d.a)setPick([d.a],e.target.checked)});
$('picker').addEventListener('input',function(e){if(e.target.id==='pkFind'){pk.term=e.target.value.trim();renderList()}});
$('picker').addEventListener('click',function(e){var d=e.target.dataset;if(d.o){pk.open[d.o]=!pk.open[d.o];renderList()}else if(d.act==='clear')setPick([...chosen],false);else if(d.act==='switch')signin();else if(d.act==='reload')start(true)});
/* 每頁自己定義 refresh()：更新底部那句話 */
function changed(){$('r_brand').classList.toggle('todo',!picked().length);if(window.refresh)refresh()}

/* ---------- 登入 ---------- */
async function backend(body){var r=await fetch(BACKEND,{method:'POST',body:JSON.stringify(body)});/* 不加 Content-Type，避免瀏覽器先送預檢 */
  try{return JSON.parse(await r.text())}catch(e){throw new Error('登入服務沒有回應，請稍後再試。')}}
function setToken(at,exp){token=at;tokenExp=Date.now()+(Number(exp||3600)-120)*1000;ls(TOK_KEY,{t:token,exp:tokenExp})}
function session(){var s=ls(SESS_KEY);return s&&s.sid&&s.until>Date.now()?s:null}
function showWho(){var s=session(),d=s&&new Date(s.until);$('who').innerHTML=s?'<span>'+esc(s.email||'已登入')+'<br>'+(d.getMonth()+1)+'/'+d.getDate()+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')+' 前免重新登入</span><button id="switch">換帳號</button><button id="signout">登出</button>':'還沒登入';
  if(s){$('switch').onclick=signin;$('signout').onclick=signout}}
function clearLogin(msg){ls(SESS_KEY,null);ls(TOK_KEY,null);try{sessionStorage.removeItem(CAT_KEY)}catch(e){}token='';tokenExp=0;groups=[];pk.st='out';pk.msg=msg||'';showWho();renderPicker()}
function relogin(msg){msg=msg||'登入已失效，請重新登入。';clearLogin(msg);var e=new Error(msg);e.login=1;throw e}
function ensureToken(){if(token&&tokenExp>Date.now())return Promise.resolve();
  if(!refreshing)refreshing=(async function(){var tk=ls(TOK_KEY);if(tk&&tk.exp>Date.now()){token=tk.t;tokenExp=tk.exp;return}
    var s=ls(SESS_KEY);if(!s||!s.sid)relogin('請先登入。');if(s.until<=Date.now())relogin('登入已滿 7 天，請重新登入。');
    var j=await backend({action:'refresh',sid:s.sid});if(!j.ok){if(j.relogin)relogin(j.error);throw new Error(j.error||'更新登入失敗')}setToken(j.access_token,j.expires_in)})().finally(function(){refreshing=null});
  return refreshing}
function signin(){if(busy)return;var st=(PAGE==='gtm'?'gtm_':'rep_')+Math.random().toString(36).slice(2),s=ls(SESS_KEY);try{sessionStorage.setItem('ads_oauth_state',st)}catch(e){}
  /* 整頁跳轉，公司電腦擋彈出視窗時也能用 */
  var p={client_id:CLIENT_ID,redirect_uri:REDIRECT,response_type:'code',scope:'openid email https://www.googleapis.com/auth/adwords',access_type:'offline',prompt:'consent select_account',state:st};if(s&&s.email)p.login_hint=s.email;
  location.href='https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams(p)}
async function signout(){if(busy)return;var s=ls(SESS_KEY);clearLogin('已登出，兩頁都一起登出了。');try{if(s&&s.sid)await backend({action:'logout',sid:s.sid})}catch(e){}}
async function start(force){showWho();if(!session()){if(ls(SESS_KEY))clearLogin('登入已滿 7 天，請重新登入。');else renderPicker();return}
  try{await loadCatalog(force)}catch(e){if(!e.login){pk.st='err';pk.msg='讀不到帳戶名單：'+e.message;renderPicker()}}}
/* 兩頁都用同一個登入回來的網址；從追蹤碼檢查登入的（gtm_ 開頭），轉回那一頁 */
async function boot(){var h=new URLSearchParams(location.hash.slice(1)),q=new URLSearchParams(location.search),er=q.get('error')||h.get('error'),code=q.get('code');
  if(PAGE==='report'&&(q.get('state')||h.get('state')||'').indexOf('gtm_')===0){location.replace('gtm.html'+location.search+location.hash);return}
  if(er||code)history.replaceState(null,'',location.pathname);
  if(er)pk.msg=er==='access_denied'?'你在 Google 登入頁按了「取消」，或這個帳號沒有權限。請再登入一次並按「允許」。':'登入沒有完成：'+er;
  else if(code)try{var st='';try{st=sessionStorage.getItem('ads_oauth_state')}catch(e){}if(!st||q.get('state')!==st)throw new Error('登入資料對不上，請再登入一次。');
    pk.st='load';renderPicker();var j=await backend({action:'exchange',code:code,redirect_uri:REDIRECT});if(!j.ok)throw new Error('登入沒有完成：'+(j.error||''));
    var old=ls(SESS_KEY);if(old&&old.sid&&old.sid!==j.sid)backend({action:'logout',sid:old.sid}).catch(function(){});
    ls(SESS_KEY,{sid:j.sid,email:j.email,until:j.until});setToken(j.access_token,j.expires_in)}catch(e){pk.st='out';pk.msg=e.message}
  await start()}
window.addEventListener('beforeunload',function(e){if(busy){e.preventDefault();e.returnValue=''}});
