#include "linuxpen.h"
#include <QGuiApplication>
#include <QDir>
#include <QFile>
#include <QSaveFile>
#include <QJsonDocument>
#include <QCryptographicHash>
#include <QMouseEvent>
#include <QCoreApplication>
#include <QFileInfo>
#include <fcntl.h>
#include <unistd.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <cerrno>
#include <array>
namespace {
bool bit(const unsigned long *b,int code){constexpr int n=8*sizeof(unsigned long);return (b[code/n]>>(code%n))&1ul;}
QVector<QPointF> targets(){return {{.15,.17},{.85,.17},{.15,.83},{.85,.83}};}
bool foreground(QQuickWindow *w){return w&&w->isVisible()&&(w->isActive()||(QGuiApplication::platformName()=="epaper"&&!QGuiApplication::focusWindow()&&QGuiApplication::applicationState()!=Qt::ApplicationSuspended));}
}
LinuxPen::LinuxPen(const QString &dir,QObject *p):QObject(p),config_(dir+"/pen-calibration.json"){
 // The desktop test application must never open arbitrary host input devices.
 if(QGuiApplication::platformName()=="epaper")discover();
}
LinuxPen::~LinuxPen(){if(notifier_)notifier_->setEnabled(false);if(fd_>=0)::close(fd_);}
void LinuxPen::discover(){
 QDir d("/dev/input");for(auto name:d.entryList({"event*"},QDir::System|QDir::Files|QDir::NoDotAndDotDot|QDir::NoSymLinks)){
  auto path=d.filePath(name).toLocal8Bit();int fd=::open(path.constData(),O_RDONLY|O_NONBLOCK|O_CLOEXEC|O_NOFOLLOW);if(fd<0)continue;struct stat st{};
  // Inspect capabilities only; close immediately unless the node is an
  // absolute pressure digitizer with explicit pen/tool and contact events.
  constexpr int bits=8*sizeof(unsigned long);
  std::array<unsigned long,(ABS_MAX+bits)/bits> abs{};std::array<unsigned long,(KEY_MAX+bits)/bits> keys{};
  input_absinfo x{},y{},pressure{};char rawName[128]{};
  bool ok=fstat(fd,&st)==0&&S_ISCHR(st.st_mode)&&ioctl(fd,EVIOCGBIT(EV_ABS,sizeof(abs)),abs.data())>=0&&ioctl(fd,EVIOCGBIT(EV_KEY,sizeof(keys)),keys.data())>=0&&bit(abs.data(),ABS_X)&&bit(abs.data(),ABS_Y)&&bit(abs.data(),ABS_PRESSURE)&&bit(keys.data(),BTN_TOUCH)&&(bit(keys.data(),BTN_TOOL_PEN)||bit(keys.data(),BTN_TOOL_RUBBER))&&ioctl(fd,EVIOCGABS(ABS_X),&x)==0&&ioctl(fd,EVIOCGABS(ABS_Y),&y)==0&&ioctl(fd,EVIOCGABS(ABS_PRESSURE),&pressure)==0&&x.maximum>x.minimum&&y.maximum>y.minimum&&pressure.maximum>pressure.minimum;
  if(!ok){::close(fd);continue;}ioctl(fd,EVIOCGNAME(sizeof(rawName)-1),rawName);
  auto key=QString("%1:%2:%3:%4:%5:%6:%7").arg(QString::fromLocal8Bit(rawName)).arg(x.minimum).arg(x.maximum).arg(y.minimum).arg(y.maximum).arg(pressure.minimum).arg(pressure.maximum);
  deviceKey_=QString::fromLatin1(QCryptographicHash::hash(key.toUtf8(),QCryptographicHash::Sha256).toHex());
  fd_=fd;model_=std::make_unique<PenModel>(x.minimum,x.maximum,y.minimum,y.maximum,pressure.minimum,pressure.maximum);
  for(int code:{ABS_TILT_X,ABS_TILT_Y}){
   input_absinfo axis{};
   if(bit(abs.data(),code)&&ioctl(fd,EVIOCGABS(code),&axis)==0)
    model_->setTiltAxis(code,axis.minimum,axis.maximum,axis.value);
  }
  load();status_=calibrated()?"Marker calibrated":"Tap the four targets with your Marker";
  notifier_=new QSocketNotifier(fd_,QSocketNotifier::Read,this);connect(notifier_,&QSocketNotifier::activated,this,&LinuxPen::readEvents);emit changed();return;
 }
 status_="No pressure digitizer found. Standard Qt input only.";emit changed();
}
void LinuxPen::setProximity(bool value){if(proximity_==value)return;proximity_=value;emit proximityChanged();}
void LinuxPen::attachWindow(QQuickWindow *w){
 if(window_)window_->removeEventFilter(this);window_=w;if(!w)return;
 w->installEventFilter(this);
 connect(w,&QWindow::activeChanged,this,[this]{if(window_&&!foreground(window_)){if(contact_){contact_=false;emit penCancelled();}sampleActive_=false;suppressTouch_=false;setProximity(false);if(model_)model_->reset();}});
}
bool LinuxPen::eventFilter(QObject *object,QEvent *event){
 if(object!=window_||!available()||!calibrated())return QObject::eventFilter(object,event);
 // Prevent new palm contacts from reaching scroll/toolbar handlers whenever
 // the digitizer indicates Marker proximity. Retain each rejected touch
 // sequence until its end; never swallow a previously accepted release.
 if(event->type()==QEvent::TouchBegin)suppressTouch_=proximity_||contact_;
 if(event->type()==QEvent::TouchBegin||event->type()==QEvent::TouchUpdate||event->type()==QEvent::TouchEnd||event->type()==QEvent::TouchCancel){
  const bool suppress=suppressTouch_;if(event->type()==QEvent::TouchEnd||event->type()==QEvent::TouchCancel)suppressTouch_=false;
  if(suppress){event->accept();return true;}
 }
 return QObject::eventFilter(object,event);
}
void LinuxPen::load(){QFile f(config_);if(f.open(QIODevice::ReadOnly)&&f.size()<4096){auto o=QJsonDocument::fromJson(f.readAll()).object();if(o["digitizer"].toString()==deviceKey_)transform_.load(o["affine"].toArray());}}
void LinuxPen::save(){QDir().mkpath(QFileInfo(config_).absolutePath());QSaveFile f(config_);if(f.open(QIODevice::WriteOnly)&&f.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner)){auto bytes=QJsonDocument(QJsonObject{{"digitizer",deviceKey_},{"affine",transform_.values()}}).toJson(QJsonDocument::Compact);if(f.write(bytes)==bytes.size()&&f.commit())return;}status_="Calibration works this session; save failed.";}
void LinuxPen::beginCalibration(){if(!available())return;transform_=PenCalibration();samples_.clear();sampleActive_=false;status_="Tap the four targets with your Marker";emit changed();}
void LinuxPen::readEvents(){
 if(fd_<0||!model_)return;std::array<input_event,32> buffer{};
 for(int batch=0;batch<32;batch++){
  auto n=::read(fd_,buffer.data(),sizeof(buffer));if(n<0&&(errno==EAGAIN||errno==EWOULDBLOCK))break;
  if(n<=0||n%sizeof(input_event)!=0){if(n<0&&errno==EINTR)continue;notifier_->setEnabled(false);::close(fd_);fd_=-1;status_="Marker input disconnected";contact_=false;sampleActive_=false;setProximity(false);emit penCancelled();emit changed();return;}
  for(size_t i=0;i<size_t(n)/sizeof(input_event);i++){
   auto frame=model_->handle(buffer[i]);
   if(buffer[i].type==EV_SYN&&(buffer[i].code==SYN_REPORT||buffer[i].code==SYN_DROPPED))setProximity(foreground(window_)&&model_->inProximity());
   if(frame.phase==PenFrame::None)continue;
   // Only accept ink while our own full-screen app is active; never record
   // any input from other applications or take over the kernel input node.
   if(!foreground(window_))continue;
   if(frame.phase==PenFrame::Cancel){sampleActive_=false;contact_=false;emit penCancelled();continue;}
   if(!calibrated()){
    if(frame.phase==PenFrame::Press){sample_=frame.raw;sampleActive_=true;}
    else if(frame.phase==PenFrame::Release&&sampleActive_){sampleActive_=false;samples_.append(sample_);if(samples_.size()==4){if(transform_.fit(samples_,targets())){status_="Marker calibrated";save();}else{samples_.clear();status_="Calibration did not line up. Please try again.";}}emit changed();}
    continue;
   }
   auto point=transform_.map(frame.raw);
   if(frame.phase==PenFrame::Press){if(point.x()>=0&&point.x()<=1&&point.y()>=0&&point.y()<=1){contact_=true;emit penPressed(point,frame.pressure,frame.eraser,frame.tilt);}}
   else if(frame.phase==PenFrame::Move&&contact_)emit penMoved(point,frame.pressure,frame.tilt);
   else if(frame.phase==PenFrame::Release&&contact_){contact_=false;emit penReleased();}
  }
 }
}
void LinuxPen::mouseInApp(QQuickWindow *window,const QPointF &norm,int phase){
 if(!available()||!calibrated()||!window||window!=window_||!foreground(window))return;
 // Synthesize application-local pointer events only for controls outside page
 // ink. This is never an OS-wide input injection or global accessibility hook.
 QPointF p(qBound(0.,norm.x(),1.)*window->width(),qBound(0.,norm.y(),1.)*window->height());auto global=window->mapToGlobal(p.toPoint());
 if(phase==0&&!mouseDown_){mouseDown_=true;QMouseEvent e(QEvent::MouseButtonPress,p,p,global,Qt::LeftButton,Qt::LeftButton,Qt::NoModifier);QCoreApplication::sendEvent(window,&e);}
 else if(phase==1&&mouseDown_){QMouseEvent e(QEvent::MouseMove,p,p,global,Qt::NoButton,Qt::LeftButton,Qt::NoModifier);QCoreApplication::sendEvent(window,&e);}
 else if(phase==3&&mouseDown_){mouseDown_=false;QEvent e(QEvent::UngrabMouse);QCoreApplication::sendEvent(window,&e);}
 else if(phase==2&&mouseDown_){mouseDown_=false;QMouseEvent e(QEvent::MouseButtonRelease,p,p,global,Qt::LeftButton,Qt::NoButton,Qt::NoModifier);QCoreApplication::sendEvent(window,&e);}
}
