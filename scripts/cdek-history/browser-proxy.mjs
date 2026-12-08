import http from 'node:http';
export function browserPath(url){
 const path=url.split('?')[0];
 if(!path.startsWith('/browser/')||path.includes('..')||/%|\\/.test(path))return null;
 const relative=path.slice('/browser'.length);
 return relative==='/vnc.html'||relative==='/websockify'||/^\/(app|core|vendor)\/[a-zA-Z0-9_./-]+$/.test(relative)?relative:null;
}
export function browserHttp(req,res){
 const path=browserPath(req.url||'');
 if(req.method!=='GET'||!path||path==='/websockify'){res.writeHead(404);res.end();return;}
 const upstream=http.request({hostname:'127.0.0.1',port:6080,path,method:'GET',headers:{host:'127.0.0.1:6080'}},reply=>{
  res.writeHead(reply.statusCode||502,{'Content-Type':reply.headers['content-type']||'application/octet-stream','Cache-Control':'no-store','X-Frame-Options':'SAMEORIGIN','Content-Security-Policy':"frame-ancestors 'self'",'X-Content-Type-Options':'nosniff'});reply.pipe(res);
 });
 upstream.setTimeout(10000,()=>upstream.destroy());upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.on('aborted',()=>upstream.destroy());upstream.end();
}
export function browserUpgrade(req,socket,head,authorized){
 if(!authorized||browserPath(req.url||'')!=='/websockify'||!process.env.CDEK_BROWSER_ORIGIN||req.headers.origin!==process.env.CDEK_BROWSER_ORIGIN){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
 const upstream=http.request({hostname:'127.0.0.1',port:6080,path:'/websockify',headers:{host:'127.0.0.1:6080',upgrade:'websocket',connection:'Upgrade','sec-websocket-key':req.headers['sec-websocket-key'],'sec-websocket-version':'13',...(req.headers['sec-websocket-protocol']?{'sec-websocket-protocol':req.headers['sec-websocket-protocol']}:{}),origin:'http://127.0.0.1:18770'}});
 upstream.on('upgrade',(reply,remote,buffer)=>{
  remote.setTimeout(0);
  socket.write('HTTP/1.1 101 Switching Protocols\r\n'+Object.entries(reply.headers).map(([k,v])=>k+': '+v+'\r\n').join('')+'\r\n');
  if(buffer.length)socket.write(buffer);if(head.length)remote.write(head);
  socket.pipe(remote);remote.pipe(socket);
  // Reconnect through CRM authentication every five minutes; the browser session remains intact.
  const timer=setTimeout(()=>{socket.destroy();remote.destroy();},300000);
  const close=()=>{clearTimeout(timer);socket.destroy();remote.destroy();};socket.on('error',close);remote.on('error',close);socket.on('end',close);remote.on('end',close);socket.on('close',close);remote.on('close',close);
 });
 upstream.setTimeout(10000,()=>upstream.destroy());
 upstream.on('response',()=>socket.destroy());upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());upstream.end();
}
