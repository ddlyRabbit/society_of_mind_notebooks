"""Actual native foreground recording + HOME/background rollover on a disposable Android emulator.
Requires a Debug Notebooks APK already installed and ADB/CDP access. No actual user microphone.
"""
from pathlib import Path
import json, os, subprocess, time, urllib.request, urllib.parse
import websocket
APP="co.societyofmind.notebooks"
def adb(*args):return subprocess.check_output(["adb",*args],text=True,timeout=25).strip()
adb("shell","pm","grant",APP,"android.permission.RECORD_AUDIO")
sdk=int(adb("shell","getprop","ro.build.version.sdk"))
if sdk>=33:adb("shell","pm","grant",APP,"android.permission.POST_NOTIFICATIONS")
adb("shell","am","start","-W","-n",APP+"/.MainActivity")
for _ in range(100):
 try:
  pid=adb("shell","pidof",APP).split()[0]
  adb("forward","tcp:9327","localabstract:webview_devtools_remote_"+pid)
  rows=json.load(urllib.request.urlopen("http://127.0.0.1:9327/json/list",timeout=2))
  target=next(x for x in rows if x.get("type")=="page" and x.get("url","").startswith("https://localhost"));break
 except Exception:time.sleep(.3)
else:raise RuntimeError("Actual native WebView unavailable")
u=urllib.parse.urlsplit(target["webSocketDebuggerUrl"]);url=urllib.parse.urlunsplit((u.scheme,"127.0.0.1:9327",u.path,u.query,""))
connection=websocket.create_connection(url,timeout=50,suppress_origin=True);serial=0
def run(stage):
 global serial
 serial+=1
 expression="globalThis.__meetingNativeStage="+json.dumps(stage)+";"+Path(__file__).with_name("meeting-native-probe.js").read_text()
 connection.send(json.dumps({"id":serial,"method":"Runtime.evaluate","params":{"expression":expression,"awaitPromise":True,"returnByValue":True,"userGesture":True}}))
 while True:
  r=json.loads(connection.recv())
  if r.get("id")==serial:break
 if "error" in r or "exceptionDetails" in r.get("result",{}):raise RuntimeError(str(r))
 result=r["result"]["result"].get("value");assert result["ok"],result
 print(stage,json.dumps(result),flush=True);return result
try:
 run("start")
 adb("shell","input","keyevent","KEYCODE_HOME")
 time.sleep(18)
 service=adb("shell","dumpsys","activity","services",APP)
 assert "MeetingRecorderService" in service and ("isForeground=true" in service or "foregroundId=8213" in service),service
 notification=adb("shell","dumpsys","notification")
 assert "notebooks_meeting_recording_v1" in notification,"Persistent recording notification absent"
 adb("shell","am","start","-W","-n",APP+"/.MainActivity")
 time.sleep(2)
 run("background");run("pause");time.sleep(.8);run("resume");time.sleep(3);run("stop");run("purge")
 print("PASS actual Android native meeting foreground service, background chunk, pause/resume, private scope and purge")
finally:
 try:run("stop")
 except Exception:pass
 connection.close()
 subprocess.run(["adb","forward","--remove","tcp:9327"],check=False)
