import {env} from 'cloudflare:workers';
export function database(){if(!env.DB)throw new Error('Account storage is unavailable. Please try again shortly.');return env.DB;}
export async function hash(value:string){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
export type Session={token_hash:string;username:string;hn_cookie:string;expires:number};
export async function session(req:Request){const token=req.headers.get('cookie')?.match(/(?:^|;\s*)hacx_session=([a-f0-9]{64})(?:;|$)/)?.[1];if(!token)return null;return database().prepare('SELECT * FROM sessions WHERE token_hash = ? AND expires > ?').bind(await hash(token),Date.now()).first<Session>();}
export function requireOrigin(req:Request){const origin=req.headers.get('origin');if(!origin||origin!==new URL(req.url).origin)throw new Error('Please refresh Hacx and try again.');if(!req.headers.get('content-type')?.includes('application/json'))throw new Error('Expected JSON.');}
export function cookie(req:Request,value:string,maxAge:number){return `hacx_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${new URL(req.url).protocol==='https:'?'; Secure':''}`;}
export async function hnFetch(path:string,hnCookie?:string,body?:URLSearchParams){
 const url=new URL(path,'https://news.ycombinator.com/');if(url.origin!=='https://news.ycombinator.com')throw new Error('Invalid HN destination.');
 return fetch(url,{method:body?'POST':'GET',headers:{...(hnCookie?{cookie:hnCookie}:{}),...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{}),'User-Agent':'Hacx/1.0 (user-directed Hacker News client)'},body,redirect:'manual',signal:AbortSignal.timeout(20000)});
}
export function apiError(e:unknown,status=400){return Response.json({error:e instanceof Error?e.message:'Please try again.'},{status,headers:{'Cache-Control':'no-store'}});}
