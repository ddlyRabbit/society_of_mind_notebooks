#include "screenlock.h"
#include <QDir>
#include <QFile>
#include <QGuiApplication>
#include <QKeyEvent>
#include <QMouseEvent>
#include <QSaveFile>
#include <QWindow>
#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <openssl/rand.h>

namespace {
qint64 milliseconds(clockid_t id){
 timespec now{};
 clock_gettime(id,&now);
 return qint64(now.tv_sec)*1000+now.tv_nsec/1000000;
}
bool validTime(int n){return n==1||n==5||n==15||n==30;}
QByteArray derive(const QByteArray &pin,const QByteArray &salt){
 QByteArray hash(32,Qt::Uninitialized);
 if(PKCS5_PBKDF2_HMAC(pin.constData(),pin.size(),reinterpret_cast<const unsigned char*>(salt.constData()),
    salt.size(),210000,EVP_sha256(),hash.size(),reinterpret_cast<unsigned char*>(hash.data()))!=1)return {};
 return hash;
}
void wipe(QByteArray &a){if(!a.isEmpty())OPENSSL_cleanse(a.data(),a.size());a.clear();}
int penalty(int failures){return failures<5?0:30*(1<<qMin(4,failures-5));}
}

ScreenLock::ScreenLock(const QString &dir,Clock clock)
 :path_(dir+"/screen-pin"),clock_(clock?clock:milliseconds){
 last_=clock_(CLOCK_BOOTTIME);
 offset_=last_-clock_(CLOCK_MONOTONIC);
 flash_.setSingleShot(true);
 connect(&flash_,&QTimer::timeout,this,&ScreenLock::changed);
 QFile file(path_);
 if(file.open(QIODevice::ReadOnly)){
  // Fixed-size, versioned format. Reject incomplete records instead of starting unlocked.
  const auto data=file.read(55);
  if(data.size()==54&&data.startsWith("PIN1")&&validTime(data[4])&&quint8(data[5])<=9){
   minutes_=data[4]; failures_=data[5]; record_=data.mid(6);
   retry_=last_+penalty(failures_)*1000;
   updateWait();
   show("unlock");
  }else show("error");
 }else if(file.exists()||QFileInfo(path_).isSymLink())show("error");
 connect(&timer_,&QTimer::timeout,this,&ScreenLock::checkTime);
 timer_.start(1000);
 qApp->installEventFilter(this);
}
bool ScreenLock::save(const QByteArray &record,int minutes,int failures){
 QSaveFile file(path_);
 const auto data=QByteArray("PIN1")+char(minutes)+char(failures)+record;
 if(!QDir().mkpath(QFileInfo(path_).absolutePath())||!file.open(QIODevice::WriteOnly)
    ||!file.setPermissions(QFile::ReadOwner|QFile::WriteOwner)||file.write(data)!=data.size()||!file.commit())return false;
 minutes_=minutes; failures_=failures; record_=record;
 return true;
}
void ScreenLock::show(const QString &stage,const QString &message){
 wipe(entered_);
 if(stage!="confirm")wipe(first_);
 stage_=stage; message_=message;
 emit changed();
}
void ScreenLock::lock(){
 // Two separate opaque frames invert every pixel, even on partial-update panels.
 flash_.start(450);
 if(stage_=="error")emit changed();
 else show(configured()?"unlock":"cover");
 emit conceal();
}
void ScreenLock::settings(){
 if(!covered())show(configured()?"verify":"new");
}
void ScreenLock::cancel(){
 if(blanking())return;
 if(stage_=="cover"||stage_=="new"||stage_=="confirm"||stage_=="verify"||stage_=="manage")show({});
}
void ScreenLock::changePin(){if(stage_=="manage")show("new");}
void ScreenLock::disable(){
 if(stage_!="manage")return;
 if(!QFile::remove(path_)){show("manage","Could not remove PIN. Try again.");return;}
 record_.clear(); minutes_=5; show({});
}
void ScreenLock::setMinutes(int n){
 if(stage_!="manage"||!validTime(n))return;
 last_=clock_(CLOCK_BOOTTIME);
 show("manage",save(record_,n,0)?QString():"Could not save the new time.");
}
void ScreenLock::erase(){if(!entered_.isEmpty()){entered_.chop(1);emit changed();}}
void ScreenLock::digit(int n){
 if(blanking()||n<0||n>9||wait_||(stage_!="new"&&stage_!="confirm"&&stage_!="unlock"&&stage_!="verify"))return;
 message_.clear();
 entered_.append(char('0'+n));
 if(entered_.size()==6)submit();
 else emit changed();
}
void ScreenLock::submit(){
 if(stage_=="new"){
  first_.swap(entered_);show("confirm");return;
 }
 if(stage_=="confirm"){
  if(first_!=entered_){show("new","PINs didn’t match. Start again.");return;}
  QByteArray salt(16,Qt::Uninitialized);
  const auto hash=RAND_bytes(reinterpret_cast<unsigned char*>(salt.data()),salt.size())==1?derive(entered_,salt):QByteArray();
  if(hash.isEmpty()||!save(salt+hash,minutes_,0)){show("new","Could not save your PIN. Try again.");return;}
  last_=clock_(CLOCK_BOOTTIME);
  show("manage","PIN saved.");return;
 }
 const auto hash=derive(entered_,record_.left(16));
 if(hash.size()!=32||CRYPTO_memcmp(hash.constData(),record_.constData()+16,32)!=0){
  failures_=qMin(9,failures_+1);
  save(record_,minutes_,failures_);
  retry_=clock_(CLOCK_BOOTTIME)+penalty(failures_)*1000;
  updateWait();
  show(stage_,"Incorrect PIN. Try again.");return;
 }
 if(failures_)save(record_,minutes_,0);
 failures_=0;last_=clock_(CLOCK_BOOTTIME);
 show(stage_=="verify"?"manage":"");
}
void ScreenLock::updateWait(){
 const int seconds=int(qMax<qint64>(0,retry_-clock_(CLOCK_BOOTTIME)+999)/1000);
 if(wait_!=seconds){wait_=seconds;emit changed();}
}
void ScreenLock::checkTime(){
 const auto now=clock_(CLOCK_BOOTTIME),offset=now-clock_(CLOCK_MONOTONIC);
 // BOOTTIME counts suspended time. Check before accepting input as well as on each tick.
 const bool resumed=offset-offset_>50;
 offset_=offset;
 if(resumed||(now-last_>=minutes_*60000LL&&(configured()||covered()))){
  last_=now;
  if(resumed||!covered()||stage_=="manage"||stage_=="verify"||stage_=="new"||stage_=="confirm"||digits())lock();
 }
 if(wait_)updateWait();
}
void ScreenLock::activity(){
 checkTime();
 last_=clock_(CLOCK_BOOTTIME);
}
bool ScreenLock::eventFilter(QObject *receiver,QEvent *event){
 if(!receiver->isWindowType())return false;
 switch(event->type()){
 case QEvent::KeyPress:
  switch(static_cast<QKeyEvent*>(event)->key()){
  case Qt::Key_WakeUp:case Qt::Key_PowerOff:case Qt::Key_PowerDown:case Qt::Key_Sleep:case Qt::Key_Suspend:
   lock();return true;
  }
  activity();return covered();
 case QEvent::ShortcutOverride:case QEvent::KeyRelease:case QEvent::Shortcut:
  return covered();
 case QEvent::MouseMove:
  if(static_cast<QMouseEvent*>(event)->buttons()==Qt::NoButton)break;
  [[fallthrough]];
 case QEvent::MouseButtonPress:case QEvent::MouseButtonRelease:case QEvent::TouchBegin:
 case QEvent::TouchUpdate:case QEvent::TouchEnd:case QEvent::TabletPress:case QEvent::TabletMove:
 case QEvent::TabletRelease:case QEvent::Wheel:
  activity();break;
 default:break;
 }
 return false;
}
