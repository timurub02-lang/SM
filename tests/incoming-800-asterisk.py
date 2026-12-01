"""Exercise the shipped contexts on a private Asterisk using Local channels only."""
import json
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import wave


def wait_for(check, seconds=15):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if check():
            return
        time.sleep(0.1)
    raise RuntimeError("Timed out waiting for fixture")


def main():
    if {name for _, name in socket.if_nameindex()} != {"lo"}:
        raise RuntimeError("Run in a private network namespace with only loopback")
    root = Path(__file__).resolve().parents[1]
    pbx = root / "scripts/pbx"
    with tempfile.TemporaryDirectory(prefix="asterisk800-") as temp:
        work = Path(temp)
        sounds = work / "sounds/custom"
        sounds.mkdir(parents=True)
        (work / "documentation").symlink_to("/usr/share/asterisk/documentation", target_is_directory=True)
        with wave.open(str(sounds / "crm800-greeting.wav"), "wb") as wav:
            wav.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
            wav.writeframes(bytes(32000))
        queue = Path(sys.argv[1]) if len(sys.argv)>1 else work / "queue.sqlite"
        cfg = Path(sys.argv[2]) if len(sys.argv)>2 else work / "pbx.json"
        if len(sys.argv)==1:
            cfg.write_text(json.dumps({"node":"fixture", "routes":{"mtt":"+78000000002","megafon":"+78000000001"}}))
        agi = work / "capture"
        agi.write_text('#!/bin/sh\nexec /usr/bin/python3 "' + str(pbx / "crm-incoming-800.py") +
                       '" "$@" --config "' + str(cfg) + '" --db "' + str(queue) + '"\n')
        agi.chmod(0o755)
        contexts = (pbx / "crm-incoming-800.extensions.conf").read_text()
        contexts = contexts.replace("/usr/local/libexec/crm-incoming-800.py", str(agi))
        (work / "extensions.conf").write_text("[general]\nstatic=yes\n" + contexts +
            "\n[fixture]\nexten => mtt,1,Set(CALLERID(num)=79990000801)\n same => n,Goto(crm800-mtt,s,1)\n"
            "exten => megafon,1,Set(CALLERID(num)=79990000802)\n same => n,Goto(crm800-megafon,s,1)\n")
        (work / "modules.conf").write_text("[modules]\nautoload=no\n" +
            "".join("load => " + name + ".so\n" for name in
                    ("pbx_config","res_speech","res_agi","app_stack","app_playback","format_wav","codec_ulaw",
                     "res_timing_timerfd","func_callerid","res_clioriginate","bridge_simple")))
        (work / "logger.conf").write_text("[logfiles]\nconsole => notice,warning,error,verbose\n")
        conf = work / "asterisk.conf"
        modules = next(p.parent for p in Path("/usr/lib").glob("**/asterisk/modules/res_agi.so"))
        conf.write_text("[directories]\nastmoddir => " + str(modules) + "\n" +
            "".join(name + " => " + str(work) + "\n" for name in ("astetcdir","astvarlibdir","astdbdir","astdatadir",
                                                                  "astspooldir","astrundir","astlogdir","astagidir","astkeydir"))+
            "[options]\nverbose=4\n")
        exe = shutil.which("asterisk") or "/usr/sbin/asterisk"
        command = [exe, "-C", str(conf)]
        def cli(text):
            return subprocess.run(command+["-s",str(work/"asterisk.ctl"),"-rx",text], capture_output=True,
                                  text=True, timeout=5).stdout
        with (work / "asterisk.log").open("w+") as log:
            proc = subprocess.Popen(command+["-f","-n","-vvv"],stdout=log,stderr=subprocess.STDOUT)
            try:
                wait_for(lambda: (work/"asterisk.ctl").exists() and "fully booted" in cli("core waitfullybooted").lower())
                for route, app in (("mtt","Wait 3"),("megafon","Hangup")):
                    cli("channel originate Local/"+route+"@fixture/n application "+app)
                    def captured():
                        if not queue.exists():
                            return False
                        with sqlite3.connect(queue) as db:
                            return db.execute("SELECT count(*) FROM queue WHERE json_extract(payload,'$.route')=?",
                                              (route,)).fetchone()[0] == 1
                    wait_for(captured)
                wait_for(lambda: "0 active channels" in cli("core show channels"))
                with sqlite3.connect(queue) as db:
                    rows = db.execute("SELECT json_extract(payload,'$.route'),json_extract(payload,'$.phone'),state FROM queue ORDER BY 1").fetchall()
                assert rows == [("megafon","+79990000802","pending"),("mtt","+79990000801","pending")], rows
                log.flush()
                log.seek(0)
                output=log.read()
                assert "Playing 'custom/crm800-greeting" in output, "Greeting did not play"
                print("Both private Local channels saved once; normal playback and early hangup passed.")
            except Exception:
                log.flush()
                log.seek(0)
                print(log.read()[-6000:],file=sys.stderr)
                raise
            finally:
                if proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait()


if __name__ == "__main__":
    main()
