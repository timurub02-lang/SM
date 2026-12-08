import assert from 'node:assert/strict';
import {browserPath,browserUpgrade} from '../scripts/cdek-history/browser-proxy.mjs';
assert.equal(browserPath('/browser/vnc.html?autoconnect=true'),'/vnc.html');
assert.equal(browserPath('/browser/app/ui.js'),'/app/ui.js');
for(const p of ['/browser/../secret','/browser/%2e%2e/secret','/browser/','/other','/browser/package.json'])assert.equal(browserPath(p),null);
let response='';const socket={end:x=>response=x};
browserUpgrade({url:'/browser/websockify',headers:{origin:'https://wrong.test'}},socket,Buffer.alloc(0),false);assert.match(response,/403/);
process.env.CDEK_BROWSER_ORIGIN='https://crm.test';response='';browserUpgrade({url:'/browser/websockify',headers:{origin:'https://wrong.test'}},socket,Buffer.alloc(0),true);assert.match(response,/403/);
console.log('PASS browser proxy fixed paths, credentials and origin gate');
