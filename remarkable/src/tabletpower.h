#pragma once
#include <QDBusUnixFileDescriptor>
#include <QObject>
#include <QTimer>
class QQuickWindow;
class ScreenLock;

// Only attached on the tablet. The SDK's offscreen runtime has no power service.
class TabletPower : public QObject {
 Q_OBJECT
public:
 TabletPower(ScreenLock &lock,QQuickWindow *window);
private slots:
 void prepareForSleep(bool sleeping);
private:
 void inhibit();
 void watchButtons();
 ScreenLock &lock_;
 QDBusUnixFileDescriptor delay_;
 QTimer release_;
 bool sleeping_=false;
};
