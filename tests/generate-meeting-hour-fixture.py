"""Deterministic 60-minute synthetic benchmark fixture; no participant/user audio.
Requires ffmpeg with flite. 240 independent 15s mono PCM clips, same-format
native/web playback, exact reference transcript + source/speaker/timestamps.
This is a repeatable controlled benchmark, NOT a physical device performance claim.
"""
import argparse,json,subprocess,wave,hashlib
from pathlib import Path
ap=argparse.ArgumentParser();ap.add_argument('output',type=Path);ap.add_argument('--minutes',type=int,default=60);opts=ap.parse_args()
if not 1<=opts.minutes<=60:raise SystemExit('Use 1–60 minutes')
out=opts.output;out.mkdir(parents=True,exist_ok=True)
voices=[('slt','Alice'),('rms','Bob'),('awb','Priya'),('kal','Ravi')]
topics=['camera calibration','prototype testing','battery telemetry','data archive','software migration','motor controller','document scanner','navigation model','quality checks','training logs','network interface','sensor board','lab schedule','safety review','design report']
days=['Monday','Tuesday','Wednesday','Thursday','Friday']
patterns=[
 lambda who,topic,day,n:f'We reviewed the {topic}. We decided to approve the revised plan. {who} will send the report by {day}.',
 lambda who,topic,day,n:f'The {topic} is still being discussed. Nobody agreed to purchase new equipment yet. Could we review the missing record?',
 lambda who,topic,day,n:f'For the {topic}, {who} will prepare the next test by {day}. We need to document the results. The budget is unchanged.',
 lambda who,topic,day,n:f'The team discussed the {topic}. We decided not to replace the existing design. Please share the notes after the meeting.',
 lambda who,topic,day,n:f'We have a new proposal for the {topic}. No decision was made. {who} will draft two alternatives by {day}.',
 lambda who,topic,day,n:f'The {topic} testing is complete. {who} will review the results. Do we have all the required data?']
refs=[]
for n in range(opts.minutes*4):
 voice,who=voices[n%len(voices)];topic=topics[(n//4)%len(topics)];day=days[(n//5)%len(days)];text=patterns[n%len(patterns)](who,topic,day,n)
 f=out/f'clip-{n:03}.wav'
 subprocess.run(['ffmpeg','-y','-v','error','-f','lavfi','-i',f"flite=text='{text}':voice={voice}",'-af','apad=whole_dur=15','-t','15','-ar','16000','-ac','1','-c:a','pcm_s16le',str(f)],check=True)
 with wave.open(str(f)) as w:assert w.getframerate()==16000 and w.getnchannels()==1 and w.getnframes()==240000
 refs.append({'path':f.name,'startMs':n*15000,'durationMs':15000,'speaker':who,'syntheticVoice':voice,'text':text,'sha256':hashlib.sha256(f.read_bytes()).hexdigest()})
(out/'reference.json').write_text(json.dumps({'format':'16000Hz mono PCM16, independent 15s clips','durationMs':opts.minutes*60000,'references':refs,'noteEvidenceExample':{'items':[{'id':'typed-contradiction','pageId':'page1','type':'typed','text':'We decided not to approve the revised plan.'},{'id':'ink-action','pageId':'page2','type':'handwritten','text':'Ravi will draft the test plan by Wednesday.','reviewed':True,'startMs':45000}]}},indent=2))
print(f'{len(refs)} clips, {opts.minutes} minutes, {sum((out/r["path"]).stat().st_size for r in refs)} bytes')
