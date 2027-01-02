#include "screenlock.h"
#include <QFile>
#include <QTemporaryDir>
#include <QDebug>

void testScreenLock(){
 QTemporaryDir dir;
 qint64 active=0,asleep=0;
 const auto clock=[&](clockid_t id){return active+(id==CLOCK_BOOTTIME?asleep:0);};
 const auto enter=[](ScreenLock &lock,const char *pin){while(*pin)lock.digit(*pin++-'0');};
 const auto check=[](bool ok,const char *why){if(!ok)qFatal("Screen lock: %s",why);};
 const auto path=dir.filePath("screen-pin");
 {
  ScreenLock lock(dir.path(),clock);
  active+=3600000;lock.checkTime();
  check(!lock.covered()&&!lock.configured(),"off by default");
  lock.settings();enter(lock,"024681");enter(lock,"024682");
  check(!lock.configured()&&lock.stage()=="new","mismatch must start again");
  enter(lock,"024681");enter(lock,"024681");
  check(lock.configured()&&lock.minutes()==5,"enable PIN");
  QFile pin(path);
  check(pin.open(QIODevice::ReadOnly)&&!pin.readAll().contains("024681")&&!(pin.permissions()&(QFile::ReadGroup|QFile::ReadOther)),"private verifier");
  lock.setMinutes(1);lock.cancel();
  active+=59000;lock.activity();active+=59000;lock.checkTime();
  check(!lock.covered(),"activity extends idle deadline");
  active+=1000;lock.activity();
  check(lock.stage()=="unlock","input after timeout cannot bypass lock");
 }
 {
  ScreenLock lock(dir.path(),clock);
  lock.cancel();lock.settings();lock.disable();lock.setMinutes(30);lock.changePin();
  check(lock.stage()=="unlock"&&lock.minutes()==1,"restart locked and protected");
  for(int i=0;i<5;i++)enter(lock,"123456");
  enter(lock,"024681");
  check(lock.stage()=="unlock"&&lock.waitSeconds()>=30,"throttle repeated attempts");
 }
 {
  ScreenLock lock(dir.path(),clock);
  check(lock.waitSeconds()>=30,"restart keeps penalty");
  active+=30000;lock.checkTime();enter(lock,"024681");
  check(!lock.covered(),"correct PIN");
  lock.settings();lock.disable();check(lock.stage()=="verify","settings require current PIN");
  enter(lock,"024681");lock.changePin();enter(lock,"987654");enter(lock,"987654");lock.cancel();
  asleep+=800;lock.activity();
  check(lock.stage()=="unlock","missed suspend locks before first input");
 }
 {
  ScreenLock lock(dir.path(),clock);
  enter(lock,"024681");check(lock.covered(),"old PIN retired");
  enter(lock,"987654");lock.settings();enter(lock,"987654");lock.disable();
  check(!lock.covered()&&!QFile::exists(path),"verified removal");
  lock.lock();check(lock.stage()=="cover","sleep hides notes even without PIN");
 }
 QFile broken(path);check(broken.open(QIODevice::WriteOnly),"create fixture");broken.write("PIN1");broken.close();
 ScreenLock lock(dir.path(),clock);lock.cancel();lock.lock();
 check(lock.stage()=="error","damaged PIN fails closed");
 qInfo()<<"PIN persistence, inactivity, missed suspend, retry delay and corrupt state passed.";
}
