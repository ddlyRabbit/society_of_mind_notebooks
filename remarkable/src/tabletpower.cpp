#include "tabletpower.h"
#include "screenlock.h"
#include <QDBusConnection>
#include <QDBusMessage>
#include <QDBusPendingReply>
#include <QDir>
#include <QGuiApplication>
#include <QQuickWindow>
#include <QSocketNotifier>
#include <array>
#include <fcntl.h>
#include <linux/input.h>
#include <unistd.h>

namespace {
const QString service="org.freedesktop.login1",path="/org/freedesktop/login1",manager="org.freedesktop.login1.Manager";
}
TabletPower::TabletPower(ScreenLock &lock,QQuickWindow *window):lock_(lock){
 connect(qApp,&QGuiApplication::applicationStateChanged,this,[this](Qt::ApplicationState state){
  if(state!=Qt::ApplicationActive)lock_.lock();
  else lock_.checkTime();
 });
 connect(window,&QQuickWindow::frameSwapped,this,[this]{
  // Leave time for the panel to settle after the white keypad frame.
  if(sleeping_&&!lock_.blanking()&&delay_.isValid()&&release_.remainingTime()>450)release_.start(450);
 },Qt::QueuedConnection);
 release_.setSingleShot(true);
 connect(&release_,&QTimer::timeout,this,[this]{delay_={};});
 if(QDBusConnection::systemBus().connect(service,path,manager,"PrepareForSleep",this,SLOT(prepareForSleep(bool))))inhibit();
 watchButtons();
}
void TabletPower::inhibit(){
 auto call=QDBusMessage::createMethodCall(service,path,manager,"Inhibit");
 call<<QString("sleep")<<QString("Notebooks")<<QString("Clear the notebook from the display")<<QString("delay");
 auto *watcher=new QDBusPendingCallWatcher(QDBusConnection::systemBus().asyncCall(call),this);
 connect(watcher,&QDBusPendingCallWatcher::finished,this,[this](QDBusPendingCallWatcher *done){
  QDBusPendingReply<QDBusUnixFileDescriptor> reply=*done;
  if(!sleeping_&&!reply.isError())delay_=reply.value();
  done->deleteLater();
 });
}
void TabletPower::prepareForSleep(bool sleeping){
 sleeping_=sleeping;
 if(sleeping){
  lock_.lock();
  // Never hold up suspend indefinitely if the display stops submitting frames.
  release_.start(2000);
 }else{
  release_.stop();
  delay_={};
  lock_.lock();
  inhibit();
 }
}
void TabletPower::watchButtons(){
 // Some images deliver the power key directly, without a login1 session.
 // Subscribe only to sleep/power switches. Do not grab the input device.
 const QDir input("/dev/input");
 for(const auto &name:input.entryList({"event*"},QDir::System|QDir::Files|QDir::NoSymLinks)){
  int fd=::open(input.filePath(name).toLocal8Bit().constData(),O_RDONLY|O_NONBLOCK|O_CLOEXEC|O_NOFOLLOW);
  if(fd<0)continue;
  std::array<unsigned char,KEY_MAX/8+1> keys{},wanted{};
  for(int code:{KEY_POWER,KEY_SLEEP,KEY_SUSPEND})wanted[code/8]|=1<<(code%8);
  bool found=false;
  if(ioctl(fd,EVIOCGBIT(EV_KEY,keys.size()),keys.data())>=0)
   for(size_t i=0;i<keys.size();++i)if(keys[i]&wanted[i])found=true;
  input_mask mask{EV_KEY,sizeof(wanted),reinterpret_cast<quintptr>(wanted.data())};
  if(!found||ioctl(fd,EVIOCSMASK,&mask)<0){::close(fd);continue;}
  auto *notifier=new QSocketNotifier(fd,QSocketNotifier::Read,this);
  connect(notifier,&QObject::destroyed,[fd]{::close(fd);});
  connect(notifier,&QSocketNotifier::activated,this,[this,notifier,fd]{
   input_event events[16];
   const auto n=::read(fd,events,sizeof(events));
   if(n<=0){
    if(n==0||(errno!=EAGAIN&&errno!=EINTR))notifier->setEnabled(false);
    return;
   }
   for(int i=0;i<int(n/sizeof(input_event));++i){
    const auto &e=events[i];
    if(e.type==EV_KEY&&e.value==1&&(e.code==KEY_POWER||e.code==KEY_SLEEP||e.code==KEY_SUSPEND))lock_.lock();
   }
  });
 }
}
