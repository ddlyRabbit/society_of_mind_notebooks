#pragma once
#include <QObject>
#include <QTimer>
#include <functional>
#include <time.h>

// Local to the tablet, outside the synced library. Only a digit count reaches QML.
class ScreenLock : public QObject {
 Q_OBJECT
 Q_PROPERTY(bool blanking READ blanking NOTIFY changed)
 Q_PROPERTY(QString stage READ stage NOTIFY changed)
 Q_PROPERTY(bool configured READ configured NOTIFY changed)
 Q_PROPERTY(bool covered READ covered NOTIFY changed)
 Q_PROPERTY(int digits READ digits NOTIFY changed)
 Q_PROPERTY(int minutes READ minutes NOTIFY changed)
 Q_PROPERTY(QString message READ message NOTIFY changed)
 Q_PROPERTY(int waitSeconds READ waitSeconds NOTIFY changed)
public:
 using Clock = std::function<qint64(clockid_t)>;
 explicit ScreenLock(const QString &dir, Clock clock = {});
 bool blanking() const { return flash_.isActive(); }
 QString stage() const { return stage_; }
 bool configured() const { return !record_.isEmpty(); }
 bool covered() const { return !stage_.isEmpty(); }
 int digits() const { return entered_.size(); }
 int minutes() const { return minutes_; }
 QString message() const { return message_; }
 int waitSeconds() const { return wait_; }
 Q_INVOKABLE void settings();
 Q_INVOKABLE void digit(int n);
 Q_INVOKABLE void erase();
 Q_INVOKABLE void cancel();
 Q_INVOKABLE void changePin();
 Q_INVOKABLE void disable();
 Q_INVOKABLE void setMinutes(int n);
 Q_INVOKABLE void lock();
 void checkTime();
 Q_INVOKABLE void activity();
signals:
 void changed();
 void conceal();
protected:
 bool eventFilter(QObject *,QEvent *) override;
private:
 void show(const QString &stage,const QString &message={});
 bool save(const QByteArray &record,int minutes,int failures);
 void submit();
 void updateWait();
 QString path_,stage_,message_;
 QByteArray record_,entered_,first_;
 int minutes_=5,failures_=0,wait_=0;
 qint64 last_=0,offset_=0,retry_=0;
 Clock clock_;
 QTimer timer_,flash_;
};
