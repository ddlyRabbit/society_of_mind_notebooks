"""Cuts the reMarkable demo to a fast film for the home page.
Run: python3 remarkable-cut.py <the long recording, 24 frames a second> <output folder>
Every action stays. The waiting between them goes, and typing and drawing run faster.
Prints when each of the six points starts, for films.json."""
import subprocess,sys
SRC,OUT=sys.argv[1:3];FPS,W,H=30,960,1280
# (from, to, seconds in the film). A wait longer than its time keeps its start and its last
# moment, where the finger lands. The picture stands still in between, so the cut can't be seen.
T=1/1.25  # screen changes
P=[('Cross-platform sync',[(0,1.58,.95),(1.58,1.92,T),(1.92,3.29,.65),(3.29,3.58,T),(3.58,7.79,1.5),(7.79,9,.6),(9,9.29,T),(9.29,11,.65),(11,11.29,T),(11.29,13.29,.65)]),
('PDF annotation',[(13.29,13.58,T),(13.58,16.08,.85),(16.08,16.42,T),(16.42,17.33,.35),(17.33,18.96,1.05),(18.96,20.79,.65),(20.79,21.08,T),(21.08,21.88,.45),(21.88,22.21,T),(22.21,23.79,.65),(23.79,24.08,T),(24.08,25.71,.55),(25.71,26,T),(26,27,1),(27,28.5,.5),(28.5,29.08,.4)]),
('Meetings',[(29.08,29.38,T),(29.38,30.58,.65),(30.58,30.88,T),(30.88,32.58,.6),(32.58,32.88,T),(32.88,38.88,2.5),(38.88,39.21,T),(39.21,44.21,1.7),(44.21,44.5,T),(44.5,45.29,.3),(45.29,45.58,T),(45.58,46.38,.4)]),
('Organise',[(46.38,46.71,T),(46.71,47.88,.55),(47.88,48.21,T),(48.21,49.71,.55),(49.71,50,T),(50,51.21,.45),(51.21,51.5,T),(51.5,52.04,.3),(52.04,54.88,1.6),(54.88,56.29,.5),(56.29,56.58,T),(56.58,58.08,.75),(58.08,58.38,T),(58.38,60.21,.55),(60.21,61.17,.85),(61.17,63.25,.95)]),
('Write',[(63.25,63.54,T),(63.54,65.75,.6),(65.75,66.04,T),(66.04,67.04,.25),(67.04,71.38,1.9),(71.38,72,.15),(72,76.67,1.6),(76.67,77.29,.15),(77.29,81.46,1.8),(81.46,83.38,.6),(83.38,83.67,T),(83.67,84.17,.35),(84.17,84.54,.4),(84.54,85.25,.55),(85.25,85.54,T),(85.54,86.54,.6),(86.54,86.83,T),(86.83,87.96,.5),(87.96,88.25,T),(88.25,89.25,1.1),(89.25,89.58,T),(89.58,90.96,.5)]),
('Focus',[(90.96,91.25,T),(91.25,93.62,.95),(93.62,94.62,.85),(94.62,96.25,.55),(96.25,97.25,.85),(97.25,99.12,.6),(99.12,99.2,T),(99.2,100.54,.6),(100.54,100.83,T),(100.83,104.8,1.9)])]
TAIL=.5
take=[];clock=0;starts=[]
def play(a,b,secs):
    """Source seconds a to b in so many seconds of film."""
    global clock
    end=clock+secs
    while len(take)/FPS<end-1e-9:take.append(a+(b-a)*max(0,len(take)/FPS-clock)/secs)
    clock=end
for name,parts in P:
    starts.append(round(clock,2))
    for a,b,d in parts:
        if d==T:play(a,b,(b-a)*T)
        elif d>=(b-a) or (b-a)/d<=1.6 or b-a>2 and d>1.5 and (a,b) in ((67.04,71.38),(72,76.67),(77.29,81.46),(52.04,54.88)):play(a,b,d)
        else:  # a wait
            tail=min(TAIL,d*.6);play(a,a+(d-tail),d-tail);play(b-tail*1.15,b,tail)
print('seconds',round(clock,2),'points',starts)
frames=[min(2515,int(t*24+.5)) for t in take];assert all(x<=y for x,y in zip(frames,frames[1:])),'A cut goes backwards'
size=W*H*3//2
read=subprocess.Popen(['ffmpeg','-v','error','-i',SRC,'-vf',f'scale={W}:{H}:flags=lanczos,format=yuv420p','-f','rawvideo','-'],stdout=subprocess.PIPE)
raw=['-f','rawvideo','-pix_fmt','yuv420p','-s',f'{W}x{H}','-r',str(FPS),'-i','-']
mp4=subprocess.Popen(['ffmpeg','-v','error','-y',*raw,'-c:v','libx264','-preset','slow','-crf','12','-g','60','-pix_fmt','yuv420p','-movflags','+faststart','-an',OUT+'/film-remarkable.mp4'],stdin=subprocess.PIPE)
at=-1;pic=None
for want in frames:
    while at<want:pic=read.stdout.read(size);at+=1
    mp4.stdin.write(pic)
mp4.stdin.close();mp4.wait();read.kill()
