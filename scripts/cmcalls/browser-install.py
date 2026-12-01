#!/usr/bin/python3
"""Run only on isolated VM106 with the verified source directory as argument."""
from pathlib import Path
import subprocess, sys, tarfile, time, shutil
from diagnostic import identity
identity()
channels=subprocess.check_output(['/usr/sbin/asterisk','-rx','core show channels count'],text=True)
if not channels.startswith('0 active channels\n0 active calls'):
    raise SystemExit('Active calls: installation deferred')
source=Path(sys.argv[1])
backup=Path('/root')/('cmcalls-browser-before-'+str(int(time.time())))
backup.mkdir(mode=0o700)
with tarfile.open(backup/'config.tgz','w:gz') as archive:
    for p in ['/etc/asterisk','/etc/nftables.conf','/usr/local/lib/cmcalls']:
        archive.add(p)
subprocess.run(['systemctl','stop','cmcalls-worker'],check=True)
Path('/etc/asterisk/http.conf').write_text('[general]\nenabled=yes\nbindaddr=10.21.106.2\nbindport=8088\n')
p=Path('/etc/asterisk/pjsip.conf');s=p.read_text()
if '[cmcalls-ws]' not in s:
    p.write_text(s+'\n[cmcalls-ws]\ntype=transport\nprotocol=ws\nbind=10.21.106.2\n')
Path('/etc/asterisk/rtp.conf').write_text('[general]\nrtpstart=30000\nrtpend=30199\nicesupport=yes\nstrictrtp=yes\n[ice_host_candidates]\n10.21.106.2 => 185.162.93.10\n')
shutil.copyfile(source/'extensions.conf','/etc/asterisk/extensions.conf')
shutil.copyfile(source/'worker.py','/usr/local/lib/cmcalls/worker.py')
# The private guest already has this dedicated table; replace only that table.
rules='''table inet cmcalls_filter {
 chain input { type filter hook input priority 0; policy drop; iifname "lo" accept; ct state established,related accept; ip saddr 10.20.0.10 tcp dport 8088 accept; udp dport 30000-30199 accept; }
 chain forward { type filter hook forward priority 0; policy drop; }
 chain output { type filter hook output priority 0; policy drop; oifname "lo" accept; ct state established,related accept; ip daddr 10.20.0.10 tcp dport 443 accept; }
}
'''
subprocess.run(['nft','-c','-f','-'],input='delete table inet cmcalls_filter\n'+rules,text=True,check=True)
Path('/etc/nftables.conf').write_text('#!/usr/sbin/nft -f\n'+rules)
subprocess.run(['nft','-f','-'],input='delete table inet cmcalls_filter\n'+rules,text=True,check=True)
subprocess.run(['systemctl','restart','asterisk'],check=True)
subprocess.run(['systemctl','start','cmcalls-worker'],check=True)
print('Installed on verified CMCalls VM106; trunk unchanged')
