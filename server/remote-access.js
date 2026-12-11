import http from 'node:http';
import path from 'node:path';
import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {viewerCatalog,viewerItemAllowed,viewerSlots} from './viewer-access.js';
import {onDemandDetails,onDemandChannel,onDemandChannelMedia} from './on-demand.js';
import {sendJson} from './json-response.js';
import {startLocalAccess} from './local-access.js';
const derive=promisify(scrypt),days=30*86400000;
const cookieName='__Host-homecable';
const digest=value=>createHash('sha256').update(value).digest('hex');
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const local=req=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
export async function passwordHash(password){const salt=randomBytes(16).toString('hex');return salt+':'+(await derive(password,salt,64,{N:32768,maxmem:64*1024*1024})).toString('hex');}
async function matches(password,stored){const [salt,hash]=stored.split(':');const actual=await derive(password,salt,64,{N:32768,maxmem:64*1024*1024});const expected=Buffer.from(hash,'hex');return actual.length===expected.length&&timingSafeEqual(actual,expected);}
function reply(res,status,body,headers={}){res.writeHead(status,{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin',...headers});res.end(body);}
const json=(res,status,value)=>reply(res,status,JSON.stringify(value),{'Content-Type':'application/json'});
function page(title,content){return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} · Home Cable</title><style>body{margin:0;background:#0d1c26;color:#edf2ec;font:16px system-ui;min-height:100dvh;display:grid;place-items:center}main{box-sizing:border-box;width:min(100%,480px);padding:28px}h1{font-size:30px}p{line-height:1.6;color:#bdcbd1}label{display:grid;gap:8px;margin:20px 0}input,button,select{box-sizing:border-box;width:100%;font:inherit;border-radius:10px;padding:15px;border:1px solid #51636b}input,select{background:#1c313d;color:white}button{background:#f2d17a;color:#14212a;font-weight:700;cursor:pointer}a{color:#f2d17a}.notice{padding:14px;background:#253c40;border-radius:10px;overflow-wrap:anywhere}small{display:block;color:#bdcbd1;line-height:1.6}hr{border:0;border-top:1px solid #3d515c;margin:32px 0}</style><main><small>HOME CABLE · PRIVATE ACCESS TELEVISION</small><h1>${escape(title)}</h1>${content}</main></html>`;}
function html(res,status,content){reply(res,status,content,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"});}
async function form(req){let text='';for await(const chunk of req){text+=chunk;if(text.length>8192)throw Error('Form too large.');}return new URLSearchParams(text);}
export async function createRemoteAccess({dataDir,upstreamPort,port=8790,now=Date.now,getLibrary=()=>({media:[],channels:[]}),localAccessFactory=startLocalAccess,decorateProgress=value=>value}){
 await mkdir(dataDir,{recursive:true});const file=path.join(dataDir,'remote-access.json');
 let config={enabled:false,publicOrigin:'',users:[],sessions:[]};
 try{const saved=JSON.parse(await readFile(file,'utf8'));if(!Array.isArray(saved.users)||!Array.isArray(saved.sessions))throw Error('Invalid remote access settings.');config=saved;}catch(e){if(e.code!=='ENOENT')throw e;}
 let writes=Promise.resolve(),authRunning=0;const attempts=new Map(),grants=new Map(),csrf=randomBytes(32).toString('hex'),dummy=await passwordHash(randomBytes(32).toString('hex'));
 function save(){const snapshot=JSON.stringify(config,null,2);const next=writes.then(async()=>{await writeFile(file+'.tmp',snapshot,{mode:0o600});await rename(file+'.tmp',file);});writes=next.catch(()=>{});return next;}
 function activeSession(req){const bearer=/^Bearer ([a-f0-9]{64})$/.exec(String(req.headers.authorization||''));const token=bearer?.[1]||String(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);if(!token||!/^[a-f0-9]{64}$/.test(token))return null;return config.sessions.find(s=>s.hash===digest(token)&&s.expires>now()&&config.users.some(u=>u.username===s.username));}
 function setup(message='',selectedAccount=''){
  return page('Remote access',`${message?`<p class="notice">${escape(message)}</p>`:''}<p>Create a sign-in for each person who will use Home Cable while traveling. Passwords stay on this PC as secure hashes.</p><p>${config.enabled?'Remote access is enabled.':'Remote access is not published yet.'}${config.publicOrigin?`<br><a href="${escape(config.publicOrigin)}">${escape(config.publicOrigin)}</a>`:''}</p><p>Accounts: ${config.users.map(u=>escape(u.username)+' ('+(u.role==='viewer'?'Kids · watch only':'Parent · full access')+')').join(', ')||'None yet'}</p><form method="post" action="/remote-access/account"><input type="hidden" name="csrf" value="${csrf}"><label>Account name<input name="username" value="${escape(selectedAccount)}" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="80" required></label><label>Account type<select name="role"><option value="viewer" ${!selectedAccount||config.users.find(u=>u.username===selectedAccount)?.role==='viewer'?'selected':''}>Kids · watch only</option><option value="admin" ${selectedAccount&&config.users.find(u=>u.username===selectedAccount)?.role!=='viewer'?'selected':''}>Parent · full access</option></select></label><label>Password (at least 12 characters)<input type="password" name="password" autocomplete="new-password" minlength="12" maxlength="256" required></label><label>Confirm password<input type="password" name="confirm" autocomplete="new-password" minlength="12" maxlength="256" required></label><button>Save account</button><small>Saving an existing account changes its password and signs its devices out. Kids accounts cannot change settings or access Mature or Hidden channels and their videos. Parent accounts have full access.</small></form><hr><form method="post" action="/remote-access/settings"><input type="hidden" name="csrf" value="${csrf}"><label>Secure website address<input name="origin" type="url" placeholder="https://home-cable.example.ts.net" value="${escape(config.publicOrigin)}" required></label><label><span><input style="width:auto" type="checkbox" name="enabled" ${config.enabled?'checked':''}> Enable remote sign-in</span></label><button>Save remote access</button></form><hr><form method="post" action="/remote-access/revoke"><input type="hidden" name="csrf" value="${csrf}"><button>Sign out all remote devices</button></form><p>Keep this PC awake and connected to the internet while traveling.</p>`);
 }
 function kidsSetup(message=''){
  const kids=config.users.filter(u=>u.role==='viewer');
  return page('Kids accounts',`${message?`<p class="notice">${escape(message)}</p>`:''}<p>Each child gets a separate sign-in. These accounts can watch unrestricted channels and their movies and episodes. They cannot change anything or access Mature or Hidden content.</p><p>${kids.length} kids account${kids.length===1?'':'s'} saved${kids.length?': '+kids.map(u=>escape(u.username)).join(', '):''}.</p><form method="post" action="/remote-access/kids-account"><input type="hidden" name="csrf" value="${csrf}"><label>Child’s account name<input name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="80" required></label><label>Password (at least 12 characters)<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></label><label>Confirm password<input name="confirm" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></label><button>Save kids account</button></form><p>Repeat for each of your four kids. Saving an existing kids account resets its password. Parent accounts cannot be changed from this page.</p><a href="/remote-access">All account settings</a>`);
 }
 function familyPage(message=''){return kidsSetup(message).replace('action="/remote-access/kids-account"','action="/family/kids-account"').replace('<a href="/remote-access">All account settings</a>','<a href="/">Back to Home Cable</a>');}
 async function saveAccount(input,kidsOnly){
  const username=input.get('username')?.trim().toLowerCase(),password=input.get('password')||'';
  if(kidsOnly&&config.users.some(u=>u.username===username&&u.role!=='viewer'))throw Error('That name belongs to a parent account. Choose a different name for the child.');
  const role=kidsOnly?'viewer':input.get('role')||config.users.find(u=>u.username===username)?.role||'admin';if(!['admin','viewer'].includes(role))throw Error('Choose an account type.');
  if(!username||!/^[a-z0-9@._+ -]{1,80}$/.test(username))throw Error('Use letters, numbers, spaces, or an email address for the account name.');
  if(password.length<12||password.length>256)throw Error('Use a password between 12 and 256 characters.');
  if(password!==input.get('confirm'))throw Error('Passwords do not match.');
  if(!config.users.some(u=>u.username===username)&&config.users.length>=10)throw Error('Up to 10 accounts are supported.');
  const hash=await passwordHash(password);config.users=[...config.users.filter(u=>u.username!==username),{username,hash,role}];config.sessions=config.sessions.filter(s=>s.username!==username);attempts.delete(username);await save();
 }
 async function handleLocal(req,res,url){
  if(!url.pathname.startsWith('/remote-access'))return false;
  if(!local(req)||req.headers['x-forwarded-for']||!['localhost','127.0.0.1','[::1]'].includes(String(req.headers.host||'').replace(/:\d+$/,''))){json(res,403,{error:'Open remote access settings on the server PC at localhost.'});return true;}
  if(req.method==='GET'&&url.pathname==='/remote-access'){html(res,200,setup('',config.users.some(u=>u.username===url.searchParams.get('account'))?url.searchParams.get('account'):''));return true;}
  if(req.method==='GET'&&url.pathname==='/remote-access/kids'){html(res,200,kidsSetup());return true;}
  if(req.method!=='POST'||req.headers.origin!==`http://${req.headers.host}`){json(res,403,{error:'Origin rejected.'});return true;}
  try{
   const input=await form(req);if(input.get('csrf')!==csrf)throw Error('Reload this page and try again.');
   if(['/remote-access/account','/remote-access/kids-account'].includes(url.pathname)){
    const kidsOnly=url.pathname==='/remote-access/kids-account';
    await saveAccount(input,kidsOnly);
    html(res,200,kidsOnly?kidsSetup('Kids account saved. Add the next child below, or close this page when all four are saved.'):setup('Account saved. You can now add the other account or close this page.'));return true;
   }
   if(url.pathname==='/remote-access/settings'){
    const origin=new URL(input.get('origin'));if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('Enter the HTTPS website address without a path.');
    if(input.has('enabled')&&!config.users.length)throw Error('Create at least one account first.');
    config.publicOrigin=origin.origin;config.enabled=input.has('enabled');if(!config.enabled)config.sessions=[];await save();html(res,200,setup('Remote access settings saved.'));return true;
   }
   if(url.pathname==='/remote-access/revoke'){config.sessions=[];await save();html(res,200,setup('All remote devices signed out.'));return true;}
   json(res,404,{error:'Unknown setting.'});return true;
  }catch(e){html(res,400,url.pathname==='/remote-access/kids-account'?kidsSetup(e.message):setup(e.message));return true;}
 }
 const handler=async(req,res)=>{
  try{
   if(!config.enabled&&!req.homeCableLocal||!config.users.length||!config.publicOrigin){html(res,503,page('Remote access is off','<p>Enable remote access on the home PC to continue.</p>'));return;}
   const origin=new URL(config.publicOrigin);
   if(req.headers.host!==origin.host){json(res,403,{error:'Unknown website address.'});return;}
   const url=new URL(req.url,origin);
   const nativeLogin=url.pathname==='/api/roku/login';
   if(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==origin.origin&&!(req.headers.origin===undefined&&(nativeLogin||activeSession(req)))){json(res,403,{error:'Origin rejected.'});return;}
   if(url.pathname.startsWith('/remote-access')||url.pathname.startsWith('/api/server/')){json(res,404,{error:'Not available remotely.'});return;}
   if(url.pathname==='/remote/login'||nativeLogin){
    if(req.method==='GET'){html(res,200,page('Welcome home','<p>Sign in to watch your home channels.</p><form method="post" action="/remote/login"><label>Account name<input name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="80" required></label><label>Password<input type="password" name="password" autocomplete="current-password" maxlength="256" required></label><button>Sign in</button><small>You’ll stay signed in on this device for up to 30 days.</small></form>'));return;}
    if(req.method!=='POST'){json(res,405,{error:'Expected POST.'});return;}
    const input=await form(req),username=(input.get('username')||'').trim().toLowerCase(),password=input.get('password')||'';
    for(const [key,entry]of attempts)if(entry.until<=now())attempts.delete(key);
    const attempt=attempts.get(username)||{count:0,until:now()+15*60000},global=attempts.get('*')||{count:0,until:now()+15*60000};
    if(attempt.count>=8||global.count>=100||authRunning>=4){if(nativeLogin)json(res,429,{error:'Too many attempts. Try again in 15 minutes.'});else html(res,429,page('Please wait','<p>Too many sign-in attempts. Try again in 15 minutes.</p><a href="/remote/login">Back to sign in</a>'));return;}
    attempt.count++;global.count++;attempts.set(username,attempt);attempts.set('*',global);
    const user=config.users.find(u=>u.username===username);let valid=false;
    authRunning++;try{valid=await matches(password.slice(0,256),user?.hash||dummy);}finally{authRunning--;}
    if(!user||!valid){if(nativeLogin)json(res,401,{error:'Account name or password was incorrect.'});else html(res,401,page('Try again','<p>The account name or password was incorrect.</p><a href="/remote/login">Back to sign in</a>'));return;}
    attempts.delete(username);const token=randomBytes(32).toString('hex');config.sessions=config.sessions.filter(s=>s.expires>now()).slice(-99);config.sessions.push({hash:digest(token),username,expires:now()+days});await save();
    if(nativeLogin){json(res,200,{token,username,role:user.role||'admin'});return;}
    reply(res,303,'',{'Location':'/','Set-Cookie':`${cookieName}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${days/1000}`});return;
   }
   const session=activeSession(req);
   if(!session){if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/media/'))json(res,401,{error:'Please sign in to Home Cable.'});else reply(res,303,'',{'Location':'/remote/login'});return;}
   const viewer=config.users.find(u=>u.username===session.username)?.role==='viewer';
   const catalog=viewer?viewerCatalog(getLibrary()):null;
   if(url.pathname==='/family'||url.pathname==='/family/kids-account'){
    if(viewer){json(res,403,{error:'Only a parent account can manage family sign-ins.'});return;}
    if(req.method==='GET'&&url.pathname==='/family'){html(res,200,familyPage());return;}
    if(req.method!=='POST'){json(res,405,{error:'Expected POST.'});return;}
    try{const input=await form(req);if(input.get('csrf')!==csrf)throw Error('Reload this page and try again.');await saveAccount(input,true);html(res,200,familyPage('Kids account saved. Add the next child below.'));}catch(e){html(res,400,familyPage(e.message));}return;
   }
   if(url.pathname==='/api/remote-session'){json(res,200,{remote:true,username:session.username,role:viewer?'viewer':'admin',connection:req.homeCableLocal?'home':'remote'});return;}
   if(url.pathname==='/remote/logout'&&req.method==='POST'){config.sessions=config.sessions.filter(s=>s!==session);await save();reply(res,200,'',{'Set-Cookie':`${cookieName}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`});return;}
   let proxyPath=req.url,playbackBody,playingItem;
   if(viewer){
    const read=['GET','HEAD'].includes(req.method);
    if(!read&&!['/api/playback','/api/playback/release','/api/watch-progress'].includes(url.pathname)){json(res,403,{error:'This account can watch only.'});return;}
    if(read){
     if(['/','/index.html','/kids.html'].includes(url.pathname))proxyPath='/kids.html';
     else if(url.pathname==='/api/catalog-revision'){json(res,200,{revision:catalog.revision});return;}
     else if(['/api/library','/api/channel-catalog'].includes(url.pathname)){sendJson(res,200,catalog,{cache:true});return;}
     else if(url.pathname==='/api/guide'){json(res,200,{now:now()/1000,connection:req.homeCableLocal?'home':'remote',channels:catalog.channels.map(c=>({...c,slots:viewerSlots(getLibrary(),c.id,now()/1000,12)}))});return;}
     else if(url.pathname==='/api/tune'){const channel=catalog.channels.find(c=>c.id===url.searchParams.get('channel'));if(!channel){json(res,404,{error:'Channel not available.'});return;}const slot=viewerSlots(getLibrary(),channel.id,now()/1000,1)[0];json(res,200,{channel,current:slot?.id==='unavailable'?null:slot||null,retryAt:slot?.id==='unavailable'?slot.end:null});return;}
     else if(url.pathname==='/api/watch-progress'){if(!viewerItemAllowed(catalog,url.searchParams.get('id'))){json(res,404,{error:'Not available.'});return;}}
     else if(url.pathname==='/api/on-demand/channels'){const data=onDemandChannel(catalog,url.searchParams.get('channelId'));json(res,data?200:404,data||{error:'Not available.'});return;}
     else if(url.pathname==='/api/on-demand'){const media=url.searchParams.has('channelId')?onDemandChannelMedia(catalog,url.searchParams.get('channelId')):catalog.media;const details=decorateProgress(onDemandDetails(media||[],url.searchParams.get('id')));json(res,details?200:404,details||{error:'Not available.'});return;}
     else{
      const stream=/^\/api\/streams\/([a-f0-9-]{36})\//.exec(url.pathname),subtitle=/^\/api\/media\/([^/]+)\/subtitles\/[a-f0-9]{20}\.(vtt|srt)$/.exec(url.pathname);
      const grant=grants.get(session.hash+'|'+(stream?stream[1]:url.pathname));
      const permitted=stream?grant&&viewerItemAllowed(catalog,grant):subtitle?catalog.media.some(m=>m.id===decodeURIComponent(subtitle[1])):url.pathname.startsWith('/media/')?catalog.media.some(m=>m.url===url.pathname):grant?viewerItemAllowed(catalog,grant):['/kids-app.js','/kids-app.css','/vendor/hls.min.js'].includes(url.pathname);
      if(!permitted){json(res,403,{error:'Not available for this account.'});return;}
     }
    }
   }
   if(req.method==='POST'&&['/api/playback','/api/playback/release','/api/watch-progress'].includes(url.pathname)){
    let body='';for await(const chunk of req){body+=chunk;if(body.length>16000)throw Error('Request too large.');}
    const input=JSON.parse(body);if(url.pathname==='/api/watch-progress'&&viewer&&!viewerItemAllowed(catalog,input.itemId||input.itemid)){json(res,403,{error:'Not available.'});return;}input.clientId=`remote:${digest(session.username).slice(0,12)}:${String(input.clientId||'').slice(0,64)}`;if(url.pathname==='/api/playback'){if(viewer&&!viewerItemAllowed(catalog,input.itemId)){json(res,403,{error:'Not available for this account.'});return;}playingItem=input.itemId;input.quality=input.quality==='home'?'home':input.quality==='travel'?'travel':req.homeCableLocal?'home':'travel';if(input.quality==='travel')input.force=true;}
    playbackBody=JSON.stringify(input);
   }
   const headers={...req.headers,host:`127.0.0.1:${upstreamPort}`};
   for(const key of Object.keys(headers))if(key.startsWith('x-forwarded-')||key.startsWith('tailscale-')||['forwarded','x-home-cable-token','cookie','authorization','connection','upgrade','te','trailer'].includes(key))delete headers[key];
   if(playbackBody){delete headers['transfer-encoding'];headers['content-length']=Buffer.byteLength(playbackBody);headers['content-type']='application/json';}
   if(viewer&&playingItem)headers['accept-encoding']='identity';
   if(headers.origin)headers.origin=`http://127.0.0.1:${upstreamPort}`;
   const upstream=http.request({host:'127.0.0.1',port:upstreamPort,path:proxyPath,method:req.method,headers},response=>{
    if(viewer&&playingItem){let body='';response.on('data',chunk=>{body+=chunk;if(body.length>64000)response.destroy();});response.on('end',()=>{try{const plan=JSON.parse(body);if(response.statusCode===200){if(grants.size>1000)grants.clear();if(plan.sessionId)grants.set(session.hash+'|'+plan.sessionId,playingItem);if(plan.url?.startsWith('/'))grants.set(session.hash+'|'+new URL(plan.url,origin).pathname,playingItem);}reply(res,response.statusCode,body,{'Content-Type':'application/json'});}catch{json(res,502,{error:'Could not prepare playback.'});}});}
    else{res.writeHead(response.statusCode,{...response.headers,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'});response.pipe(res);}response.on('error',()=>res.destroy());});
   upstream.on('error',()=>{if(!res.headersSent)json(res,502,{error:'Home Cable is restarting. Please try again.'});else res.destroy();});
   res.on('close',()=>upstream.destroy());if(playbackBody)upstream.end(playbackBody);else req.pipe(upstream);
  }catch{if(!res.headersSent)json(res,400,{error:'Could not process this request.'});else res.destroy();}
 };
 const gateway=http.createServer(handler);let localGateway;
 gateway.requestTimeout=30000;gateway.headersTimeout=15000;
 return {handleLocal,get publicOrigin(){return config.publicOrigin;},get localAddress(){return localGateway?.address||null;},async listen(){await new Promise((resolve,reject)=>{gateway.once('error',reject);gateway.listen(port,'127.0.0.1',resolve);});try{localGateway=await localAccessFactory({dataDir,handler});}catch(e){console.error('Direct home access unavailable:',e.message);}return gateway.address().port;},async close(){gateway.closeAllConnections();await Promise.all([new Promise(resolve=>gateway.close(resolve)),localGateway?.close()]);await writes;}};
}
