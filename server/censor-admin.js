import {readFile} from 'node:fs/promises';
import {createHash,timingSafeEqual} from 'node:crypto';

// The Windows fork stays loopback-only by default. A separately configured
// container can authorize parent controls across its bridge using HTTP Basic.
export async function createCensorAdmin(env=process.env){
 let password='';
 if(env.CENSOR_ADMIN_PASSWORD_FILE){
  password=(await readFile(env.CENSOR_ADMIN_PASSWORD_FILE,'utf8')).trim();
  if(password.length<12||password.length>256)throw Error('Parent password file must contain 12–256 characters.');
 }
 const digest=value=>createHash('sha256').update(value).digest();
 const expected=digest('parent:'+password);
 function allowed(req){
  if(!password)return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)&&!req.headers['x-forwarded-for'];
  const header=String(req.headers.authorization||'');
  if(!/^Basic [A-Za-z0-9+/]+=*$/.test(header)||header.length>2048)return false;
  const value=Buffer.from(header.slice(6),'base64').toString('utf8');
  return timingSafeEqual(expected,digest(value));
 }
 function challenge(res){res.writeHead(401,{'WWW-Authenticate':'Basic realm="Home Cable parent controls", charset="UTF-8"','Cache-Control':'no-store','Content-Type':'application/json'});res.end(JSON.stringify({error:'Use Parent sign-in to unlock Censor Mode settings.'}));}
 return {configured:!!password,allowed,challenge};
}
