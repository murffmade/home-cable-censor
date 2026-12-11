import {readFile} from 'node:fs/promises';
import {isIP} from 'node:net';
export async function loadLanAccess(file){
 try{const policy=JSON.parse(await readFile(file,'utf8'));if(typeof policy.enabled!=='boolean'||!Array.isArray(policy.rokuAddresses)||policy.rokuAddresses.some(ip=>!isIP(ip)))throw Error('Invalid LAN access settings.');return policy;}catch(e){if(e.code==='ENOENT')return {enabled:false,rokuAddresses:[]};throw e;}
}
export function lanRequestAllowed(req,url,policy){
 if(!policy.enabled)return true;
 const ip=String(req.socket.remoteAddress||'').replace(/^::ffff:/,'');
 if(['127.0.0.1','::1'].includes(ip))return true;
 if(!policy.rokuAddresses.includes(ip)||req.headers.origin)return false;
 if(req.method==='POST')return ['/api/playback','/api/playback/release','/api/watch-progress','/api/antenna/tune'].includes(url.pathname);
 if(!['GET','HEAD'].includes(req.method))return false;
 return ['/api/guide','/api/tune','/api/server-info','/api/on-demand','/api/on-demand/channels','/api/watch-progress','/api/playback/status','/api/antenna'].includes(url.pathname)||/^\/api\/(streams|channel-logos|weather\/video|promos\/video)\//.test(url.pathname)||/^\/api\/media\/[^/]+\/subtitles\//.test(url.pathname)||url.pathname.startsWith('/media/');
}
